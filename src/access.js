// Cloudflare Access check for the leads panel.
// Access sits in front of /admin/* at the edge; this second check in the Worker means the panel
// stays closed on any hostname Access does not cover (workers.dev, preview URLs) and if Access is
// misconfigured. Fails closed: without ACCESS_TEAM_DOMAIN and ACCESS_AUD nothing is served.
//
//   ACCESS_TEAM_DOMAIN  e.g. "craftframe.cloudflareaccess.com"
//   ACCESS_AUD          the Application Audience (AUD) tag of the Access application

let certs = { url: null, keys: null, at: 0 };

function b64url(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(s + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function keys(url) {
  if (certs.url === url && certs.keys && Date.now() - certs.at < 3600e3) return certs.keys;
  const r = await fetch(url);
  if (!r.ok) throw new Error("certs " + r.status);
  const { keys: jwks } = await r.json();
  const out = {};
  for (const k of jwks || []) {
    if (k.kty !== "RSA") continue;
    out[k.kid] = await crypto.subtle.importKey("jwk", k, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  }
  certs = { url, keys: out, at: Date.now() };
  return out;
}

export async function accessUser(request, env) {
  const team = env.ACCESS_TEAM_DOMAIN, aud = env.ACCESS_AUD;
  if (!team || !aud) return { ok: false, reason: "not_configured" };
  const token = request.headers.get("cf-access-jwt-assertion") ||
    (request.headers.get("cookie") || "").match(/(?:^|;\s*)CF_Authorization=([^;]+)/)?.[1];
  if (!token) return { ok: false, reason: "no_token" };
  try {
    const [h, p, s] = token.split(".");
    const header = JSON.parse(new TextDecoder().decode(b64url(h)));
    const payload = JSON.parse(new TextDecoder().decode(b64url(p)));
    const base = team.startsWith("http") ? team.replace(/\/$/, "") : "https://" + team;
    const key = (await keys(base + "/cdn-cgi/access/certs"))[header.kid];
    if (!key || header.alg !== "RS256") return { ok: false, reason: "bad_key" };
    const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(s), new TextEncoder().encode(h + "." + p));
    if (!valid) return { ok: false, reason: "bad_signature" };
    const now = Date.now() / 1000;
    const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!auds.includes(aud)) return { ok: false, reason: "bad_aud" };
    if (payload.exp && payload.exp < now) return { ok: false, reason: "expired" };
    if (payload.nbf && payload.nbf > now + 60) return { ok: false, reason: "not_yet" };
    return { ok: true, email: payload.email || null };
  } catch (e) {
    return { ok: false, reason: "invalid" };
  }
}
