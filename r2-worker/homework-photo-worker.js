// Lotus EduNest: homework photo upload worker (Cloudflare Workers + R2).  web apps 1.8.4
//
//   POST /upload?sec=5TH-A&date=2026-12-07     body = the photo (image/jpeg, image/png or image/webp, at most 1.5 MB)
//        Authorization: Bearer <the teacher's Firebase login token>      -> { ok: true, url: "https://.../hw/5TH-A/2026-12-07/<random>.jpg" }
//   GET  /img/hw/...                           serves a photo from the bucket (only when PUBLIC_BASE is not set)
//
// Who may upload: a logged-in TEACHER (claim r = "t") of that section (claim s contains `sec`), from one of the Firebase projects in FIREBASE_PROJECTS.
// The photo gets a random, unguessable name; the link is stored in the homework (attachments) and only the section's parents / teachers ever see it.
//
// Settings (Cloudflare > Workers > this worker > Settings > Variables and Bindings):
//   HW_BUCKET         R2 bucket binding (required)
//   FIREBASE_PROJECTS the Firebase project id(s), comma separated, e.g.  edunest-60b0e   (required)
//   PUBLIC_BASE       optional. The bucket's public address (R2 > bucket > Settings > Public access / custom domain), e.g. https://photos.yourschool.org
//                     Set it: photos are served by R2 straight (no Worker request per view). Empty: this worker serves /img/... itself (Cloudflare caches it).
//   ALLOWED_ORIGINS   optional, comma separated web addresses of the apps (https://app.yourschool.org). Empty = any website may call /upload (a login token is still needed).
const MAX_BYTES = 1500 * 1024;
const JWKS = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let jwksCache = { at: 0, keys: null };

const b64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
const jparse = (s) => JSON.parse(new TextDecoder().decode(b64u(s)));
const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');

function cors(env, req) {
  const o = req.headers.get('Origin') || '', list = String(env.ALLOWED_ORIGINS || '').split(',').map((x) => x.trim().replace(/\/+$/, '')).filter(Boolean);
  const allow = !list.length ? '*' : (list.includes(o.replace(/\/+$/, '')) ? o : list[0]);
  return { 'Access-Control-Allow-Origin': allow, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
}
const json = (env, req, status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors(env, req) } });

async function keys() {
  if (jwksCache.keys && Date.now() - jwksCache.at < 3600e3) return jwksCache.keys;
  const r = await fetch(JWKS, { cf: { cacheTtl: 3600, cacheEverything: true } });
  if (!r.ok) throw new Error('keys');
  jwksCache = { at: Date.now(), keys: (await r.json()).keys || [] };
  return jwksCache.keys;
}

/// The Firebase ID token: RS256 signature (Google's public keys), issuer / audience = one of our projects, not expired. Returns its claims or null.
export async function verifyToken(token, env, now = Date.now()) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  let head, claims;
  try { head = jparse(parts[0]); claims = jparse(parts[1]); } catch { return null; }
  if (head.alg !== 'RS256' || !head.kid) return null;
  const projects = String(env.FIREBASE_PROJECTS || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!projects.includes(claims.aud) || claims.iss !== 'https://securetoken.google.com/' + claims.aud || !claims.sub) return null;
  const t = Math.floor(now / 1000);
  if (!(claims.exp > t) || !(claims.iat <= t + 60)) return null;
  const jwk = (await keys()).find((k) => k.kid === head.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64u(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
  return ok ? claims : null;
}

function kind(b) {                                                    // the real type from the first bytes, not from what the phone says
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ['jpg', 'image/jpeg'];
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return ['png', 'image/png'];
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return ['webp', 'image/webp'];
  return null;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env, req) });

    if (req.method === 'GET' && url.pathname.startsWith('/img/hw/')) {
      const key = decodeURIComponent(url.pathname.slice(5));
      if (!/^hw\/[A-Za-z0-9_-]{1,40}\/\d{4}-\d{2}-\d{2}\/[0-9a-f]{32}\.(jpg|png|webp)$/.test(key)) return new Response('Not found', { status: 404 });
      const o = await env.HW_BUCKET.get(key);
      if (!o) return new Response('Not found', { status: 404 });
      return new Response(o.body, { headers: { 'Content-Type': o.httpMetadata?.contentType || 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable', ETag: o.httpEtag, 'Access-Control-Allow-Origin': '*' } });
    }

    if (req.method === 'POST' && url.pathname === '/upload') {
      const sec = url.searchParams.get('sec') || '', date = url.searchParams.get('date') || '';
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(sec) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return json(env, req, 400, { error: 'Wrong class or date' });
      let claims = null;
      try { claims = await verifyToken((req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, ''), env); } catch { return json(env, req, 503, { error: 'Cannot check the login right now. Try again.' }); }
      if (!claims) return json(env, req, 401, { error: 'Please sign in again' });
      if (String(claims.r || '') !== 't' || !(Array.isArray(claims.s) ? claims.s : []).map(String).includes(sec)) return json(env, req, 403, { error: 'This is not your class' });
      const buf = new Uint8Array(await req.arrayBuffer());
      if (!buf.length) return json(env, req, 400, { error: 'Empty photo' });
      if (buf.length > MAX_BYTES) return json(env, req, 413, { error: 'The photo is too big (at most 1.5 MB)' });
      const k = kind(buf);
      if (!k) return json(env, req, 415, { error: 'Only JPEG, PNG or WebP photos' });
      const key = `hw/${sec}/${date}/${hex(16)}.${k[0]}`;
      await env.HW_BUCKET.put(key, buf, { httpMetadata: { contentType: k[1], cacheControl: 'public, max-age=31536000, immutable' }, customMetadata: { by: String(claims.sub).slice(0, 40) } });
      const base = String(env.PUBLIC_BASE || '').replace(/\/+$/, '') || url.origin + '/img';
      return json(env, req, 200, { ok: true, url: `${base}/${key}` });
    }
    return json(env, req, 404, { error: 'Not found' });
  },
};
