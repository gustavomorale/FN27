// FN · Desafio Reset Metabólico · Cloudflare Worker
// Serve the static site from /public, handle the form endpoints and the private leads panel.
//
//   POST /api/lead     { email, consent, angulo, page, utm_* }  → D1 table "leads" (+ LEAD_WEBHOOK_URL if set)
//   POST /api/answers  { lugar, objetivo, utm_* }               → ANSWERS_WEBHOOK_URL
//   GET  /admin/leads                                            → leads panel (Cloudflare Access only)
//   GET  /api/admin/leads, /api/admin/leads.csv · POST /api/admin/import
//
// Webhook URLs, WEBHOOK_TOKEN and the Access settings are Cloudflare secrets/vars, never in page code.
// With no DB and no webhook, /api/lead answers OK without storing anything (test mode).

import { saveLead, saveMany, listLeads, allLeads, csvLine, leadsFromElementorCSV, LEAD_COLS } from "./leads.js";
import { accessUser } from "./access.js";
import { adminPage } from "./admin-page.js";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid"];

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function pick(src, keys) {
  const out = {};
  for (const k of keys) if (typeof src[k] === "string" && src[k].length <= 300) out[k] = src[k];
  return out;
}

async function post(target, body, env) {
  const headers = { "content-type": "application/json" };
  if (env.WEBHOOK_TOKEN) headers.authorization = `Bearer ${env.WEBHOOK_TOKEN}`;
  try {
    const r = await fetch(target, { method: "POST", headers, body: JSON.stringify(body) });
    if (!r.ok) console.error("webhook failed", r.status);
    return r.ok;
  } catch (e) {
    console.error("webhook error", e && e.message);
    return false;
  }
}

async function forward(target, body, env) {
  if (!target) return json({ ok: true, forwarded: false });
  return (await post(target, body, env)) ? json({ ok: true, forwarded: true }) : json({ ok: false, error: "upstream" }, 502);
}

const ADMIN_HEADERS = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "x-frame-options": "DENY", "referrer-policy": "no-referrer" };

async function admin(request, env, url) {
  const who = await accessUser(request, env);
  if (!who.ok) {
    if (who.reason === "not_configured") return new Response("Painel ainda não configurado (Cloudflare Access).", { status: 503, headers: ADMIN_HEADERS });
    return new Response("Acesso restrito.", { status: 403, headers: ADMIN_HEADERS });
  }
  if (!env.DB) return new Response("Banco de dados (D1) ainda não ligado.", { status: 503, headers: ADMIN_HEADERS });
  const p = url.pathname;

  if (p === "/admin" || p === "/admin/" || p === "/admin/leads" || p === "/admin/leads/") {
    return new Response(adminPage(who.email), { headers: { ...ADMIN_HEADERS, "content-type": "text/html; charset=utf-8" } });
  }
  if (p === "/api/admin/leads" && request.method === "GET") {
    const offset = Math.max(0, parseInt(url.searchParams.get("offset") || "0", 10) || 0);
    const data = await listLeads(env.DB, url.searchParams, { limit: 200, offset });
    return new Response(JSON.stringify(data), { headers: { ...ADMIN_HEADERS, "content-type": "application/json; charset=utf-8" } });
  }
  if (p === "/api/admin/leads.csv" && request.method === "GET") {
    const { readable, writable } = new TransformStream();
    const w = writable.getWriter(), enc = new TextEncoder();
    (async () => {
      await w.write(enc.encode("\uFEFF" + csvLine(LEAD_COLS)));
      for await (const batch of allLeads(env.DB, url.searchParams)) for (const r of batch) await w.write(enc.encode(csvLine(LEAD_COLS.map((c) => r[c]))));
      await w.close();
    })().catch((e) => { console.error("csv", e && e.message); w.abort(e); });
    const day = new Date().toISOString().slice(0, 10);
    return new Response(readable, { headers: { ...ADMIN_HEADERS, "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="leads-reset-metabolico-${day}.csv"` } });
  }
  if (p === "/api/admin/import" && request.method === "POST") {
    const origin = request.headers.get("origin");
    if (!origin || new URL(origin).host !== url.host) return json({ ok: false, error: "origin" }, 403);
    const text = await request.text();
    if (text.length > 20e6) return json({ ok: false, error: "too_large" }, 413);
    const { leads, skipped, error } = leadsFromElementorCSV(text);
    if (error) return json({ ok: false, error }, 400);
    const added = await saveMany(env.DB, leads);
    console.log("import", who.email, leads.length, added);
    return json({ ok: true, rows: leads.length, added, duplicates: leads.length - added, skipped });
  }
  return new Response("Not found", { status: 404, headers: ADMIN_HEADERS });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/admin") || url.pathname.startsWith("/api/admin/")) {
      try { return await admin(request, env, url); }
      catch (e) { console.error("admin", e && e.message); return new Response("Erro interno.", { status: 500, headers: ADMIN_HEADERS }); }
    }

    if (url.pathname === "/api/lead" || url.pathname === "/api/answers") {
      if (request.method !== "POST") return json({ ok: false, error: "method" }, 405);
      const origin = request.headers.get("origin");
      if (origin && new URL(origin).host !== url.host) return json({ ok: false, error: "origin" }, 403);

      let data;
      try { data = await request.json(); } catch { return json({ ok: false, error: "invalid_json" }, 400); }
      if (!data || typeof data !== "object") return json({ ok: false, error: "invalid_json" }, 400);

      // The iiii page is a 1:1 copy of the WordPress landing, whose form has no consent checkbox
      const iiii = data.form === "iiii";
      const meta = {
        received_at: new Date().toISOString(),
        country: (request.cf && request.cf.country) || null, // "onde você mora" sem perguntar
        source: iiii ? "fn-desafio-reset-iiii" : "fn-desafio-reset-v3",
      };

      if (url.pathname === "/api/lead") {
        const email = String(data.email || "").trim().toLowerCase();
        if (!EMAIL.test(email) || email.length > 254) return json({ ok: false, error: "email" }, 400);
        if (!iiii && data.consent !== true) return json({ ok: false, error: "consent" }, 400);
        const body = { email, consent: iiii ? null : true, ...pick(data, ["angulo", "page", ...UTM]), ...meta };

        // 1) our own database is the source of truth
        if (env.DB) {
          try {
            await saveLead(env.DB, body);
          } catch (e) {
            console.error("d1 save failed", e && e.message);
            // fall back to the webhook if there is one, otherwise ask the visitor to retry
            return env.LEAD_WEBHOOK_URL ? forward(env.LEAD_WEBHOOK_URL, body, env) : json({ ok: false, error: "store" }, 500);
          }
          // 2) optional copy to ManyChat / Make / e-mail tool, without making the visitor wait
          if (env.LEAD_WEBHOOK_URL) ctx.waitUntil(post(env.LEAD_WEBHOOK_URL, body, env));
          return json({ ok: true, stored: true });
        }
        return forward(env.LEAD_WEBHOOK_URL, body, env);
      }

      const body = { ...pick(data, ["lugar", "objetivo", ...UTM]), ...meta };
      return forward(env.ANSWERS_WEBHOOK_URL, body, env);
    }

    // Everything else is the static site
    return env.ASSETS.fetch(request);
  },
};
