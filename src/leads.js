// FN · leads in Cloudflare D1 (binding: DB)
// The table is created on first use, so no manual migration step is needed.

export const LEAD_COLS = [
  "email", "received_at", "source", "page", "angulo", "consent", "country",
  "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid",
];

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS leads (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     email TEXT NOT NULL,
     received_at TEXT NOT NULL,
     source TEXT, page TEXT, angulo TEXT, consent INTEGER, country TEXT,
     utm_source TEXT, utm_medium TEXT, utm_campaign TEXT, utm_content TEXT, utm_term TEXT, fbclid TEXT,
     UNIQUE (email, received_at)
   )`,
  `CREATE INDEX IF NOT EXISTS leads_received ON leads (received_at)`,
  `CREATE INDEX IF NOT EXISTS leads_email ON leads (email)`,
];

let ready = null;
export function ensureSchema(db) {
  if (!ready) ready = db.batch(SCHEMA.map((s) => db.prepare(s))).catch((e) => { ready = null; throw e; });
  return ready;
}

function row(lead) {
  return LEAD_COLS.map((c) => {
    const v = lead[c];
    if (c === "consent") return v === true ? 1 : v === false ? 0 : null;
    return v === undefined || v === null || v === "" ? null : String(v);
  });
}

const INSERT = `INSERT OR IGNORE INTO leads (${LEAD_COLS.join(",")}) VALUES (${LEAD_COLS.map(() => "?").join(",")})`;

export async function saveLead(db, lead) {
  await ensureSchema(db);
  await db.prepare(INSERT).bind(...row(lead)).run();
}

export async function saveMany(db, leads) {
  await ensureSchema(db);
  let added = 0;
  for (let i = 0; i < leads.length; i += 50) {
    const res = await db.batch(leads.slice(i, i + 50).map((l) => db.prepare(INSERT).bind(...row(l))));
    for (const r of res) added += (r.meta && r.meta.changes) || 0;
  }
  return added;
}

// Filters from the panel's query string
function where(q) {
  const w = [], b = [];
  if (q.get("q")) { w.push("email LIKE ?"); b.push("%" + q.get("q").toLowerCase() + "%"); }
  if (q.get("from")) { w.push("received_at >= ?"); b.push(q.get("from")); }
  if (q.get("to")) { w.push("received_at < date(?, '+1 day')"); b.push(q.get("to")); }
  for (const k of ["source", "utm_campaign", "utm_source"]) if (q.get(k)) { w.push(`${k} = ?`); b.push(q.get(k)); }
  return { sql: w.length ? " WHERE " + w.join(" AND ") : "", binds: b };
}

export async function listLeads(db, q, { limit = 200, offset = 0 } = {}) {
  await ensureSchema(db);
  const { sql, binds } = where(q);
  const [rows, total, unique, sources, campaigns] = await db.batch([
    db.prepare(`SELECT id, ${LEAD_COLS.join(",")} FROM leads${sql} ORDER BY received_at DESC, id DESC LIMIT ? OFFSET ?`).bind(...binds, limit, offset),
    db.prepare(`SELECT COUNT(*) AS n FROM leads${sql}`).bind(...binds),
    db.prepare(`SELECT COUNT(DISTINCT email) AS n FROM leads${sql}`).bind(...binds),
    db.prepare(`SELECT source AS v, COUNT(*) AS n FROM leads GROUP BY source ORDER BY n DESC LIMIT 30`),
    db.prepare(`SELECT utm_campaign AS v, COUNT(*) AS n FROM leads WHERE utm_campaign IS NOT NULL GROUP BY utm_campaign ORDER BY n DESC LIMIT 50`),
  ]);
  return {
    rows: rows.results,
    total: total.results[0].n,
    unique: unique.results[0].n,
    sources: sources.results,
    campaigns: campaigns.results,
  };
}

export async function* allLeads(db, q) {
  await ensureSchema(db);
  const { sql, binds } = where(q);
  for (let off = 0; ; off += 1000) {
    const { results } = await db.prepare(`SELECT ${LEAD_COLS.join(",")} FROM leads${sql} ORDER BY received_at DESC, id DESC LIMIT 1000 OFFSET ?`).bind(...binds, off).all();
    if (!results.length) return;
    yield results;
    if (results.length < 1000) return;
  }
}

/* ---------- CSV ---------- */

const cell = (v) => {
  if (v === null || v === undefined) return "";
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // no formulas when opened in Excel/Sheets
  return /[",\n\r;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
export const csvLine = (arr) => arr.map(cell).join(",") + "\r\n";

export function parseCSV(text) {
  const rows = []; let row = [], f = "", q = false;
  text = text.replace(/^﻿/, "");
  const sep = (text.split(/\r?\n/)[0].match(/;/g) || []).length > (text.split(/\r?\n/)[0].match(/,/g) || []).length ? ";" : ",";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { f += '"'; i++; }
      else if (c === '"') q = false;
      else f += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(f); f = ""; if (row.some((x) => x !== "")) rows.push(row); row = [];
    } else f += c;
  }
  row.push(f); if (row.some((x) => x !== "")) rows.push(row);
  return rows;
}

// Elementor "Submissions" export (or any CSV with an e-mail column and a date column)
export function leadsFromElementorCSV(text, source = "wordpress-elementor") {
  const rows = parseCSV(text);
  if (rows.length < 2) return { leads: [], skipped: 0, error: "empty" };
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const ei = head.findIndex((h) => /e-?mail/.test(h));
  const di = head.findIndex((h) => /created|^date$|^data$|submitted|enviado/.test(h));
  const ri = head.findIndex((h) => /referr?er|page|url/.test(h));
  if (ei < 0) return { leads: [], skipped: 0, error: "no_email_column" };
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const leads = []; let skipped = 0;
  for (const r of rows.slice(1)) {
    const email = String(r[ei] || "").trim().toLowerCase();
    if (!EMAIL.test(email)) { skipped++; continue; }
    let when = di >= 0 ? toISO(r[di]) : null;
    if (!when) when = "1970-01-01T00:00:00.000Z";
    let page = null, utm = {};
    if (ri >= 0 && r[ri]) {
      try {
        const u = new URL(r[ri]); page = u.pathname;
        for (const k of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid"]) if (u.searchParams.get(k)) utm[k] = u.searchParams.get(k).slice(0, 300);
      } catch {}
    }
    leads.push({ email, received_at: when, source, page, ...utm });
  }
  return { leads, skipped };
}

function toISO(s) {
  s = String(s || "").trim(); if (!s) return null;
  // dd/mm/yyyy [hh:mm[:ss]]
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return new Date(Date.UTC(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0))).toISOString();
  // "December 3, 2026 at 10:15 am" style
  const d = new Date(s.replace(" at ", " ").replace(/(\d)(am|pm)$/i, "$1 $2"));
  return isNaN(d) ? null : d.toISOString();
}
