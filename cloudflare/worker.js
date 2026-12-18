// NxS Relay – Cloudflare Worker. Leitet Firebase, MQTT und PeerJS weiter, falls ein Netzwerk (z. B. Schule)
// die direkten Adressen blockiert. Wird von nxs-net.js immer zuerst benutzt; die direkte Verbindung wird nebenbei getestet.
//   /fs /idt /sts   -> Firestore, Anmeldung, Token (HTTP)
//   /identitytoolkit.googleapis.com/... /securetoken.googleapis.com/...  -> Firebase-Auth-SDK (Emulator-Schreibweise)
//   /.ws /.lp /.json -> Firebase Realtime Database (europe-west1)
//   /mqtt/emqx|hivemq|mosq -> MQTT über WebSocket
//   /peer/...        -> PeerJS-Server (Signalisierung)
//   /push/key|sub|unsub|send -> Web-Push-Benachrichtigungen (ohne Inhalt, VAPID); braucht einen KV-Speicher mit dem Namen KV
//   /turn            -> TURN-Zugangsdaten (Cloudflare Realtime TURN), damit WebRTC auch hinter Firewalls Spieler verbindet
const SHORT = { fs: 'firestore.googleapis.com', idt: 'identitytoolkit.googleapis.com', sts: 'securetoken.googleapis.com' };
const ALLOWED = new Set(Object.values(SHORT));
const RTDB = 'hub-infos-default-rtdb.europe-west1.firebasedatabase.app';
const MQ = { emqx: 'https://broker.emqx.io:8084/mqtt', hivemq: 'https://broker.hivemq.com:8884/mqtt', mosq: 'https://test.mosquitto.org:8081' };
const ORIGINS = ['https://niemand-nxs.github.io', 'https://hockeygames79.github.io'];

export default {
  async fetch(req, env) {
    const u = new URL(req.url), parts = u.pathname.split('/').filter(Boolean), k = parts[0] || '', rest = parts.slice(1);
    const origin = req.headers.get('Origin') || '';
    if (!ORIGINS.includes(origin)) return new Response('Forbidden', { status: 403 });
    const cors = {
      'Access-Control-Allow-Origin': origin, 'Vary': 'Origin',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': req.headers.get('Access-Control-Request-Headers') || 'Content-Type,Authorization',
      'Access-Control-Max-Age': '86400'
    };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    if (k === 'turn') {   // TURN-Zugangsdaten von Cloudflare (Realtime TURN); braucht die Variablen TURN_KEY_ID und TURN_KEY_API_TOKEN
      if (env && env.TURN_ICE) {   // fertige ICE-Server-Liste eines anderen Anbieters (z. B. Metered) als JSON, als Secret gespeichert
        let ice = []; try { ice = JSON.parse(env.TURN_ICE); } catch (e) { }
        return new Response(JSON.stringify({ iceServers: Array.isArray(ice) ? ice : (ice.iceServers || []) }), { headers: { ...cors, 'Content-Type': 'application/json' } });
      }
      if (!env || !env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return new Response('{"iceServers":[]}', { headers: { ...cors, 'Content-Type': 'application/json' } });
      const r = await fetch('https://rtc.live.cloudflare.com/v1/turn/keys/' + env.TURN_KEY_ID + '/credentials/generate-ice-servers', {
        method: 'POST', headers: { Authorization: 'Bearer ' + env.TURN_KEY_API_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ ttl: 86400 })
      });
      return new Response(r.body, { status: r.status, headers: { ...cors, 'Content-Type': 'application/json' } });
    }

    if (k === 'push') return push(req, env, rest[0], cors);

    const ws = req.headers.get('Upgrade') === 'websocket';
    let target = null;   // vollständige Ziel-URL
    if (k === 'mqtt') {
      target = MQ[rest[0]];
      if (!target) return new Response('Not found', { status: 404 });
      if (!ws) return new Response('WebSocket erwartet', { status: 426 });
    } else if (k === 'peer') target = 'https://0.peerjs.com/' + rest.join('/') + u.search;
    else if (SHORT[k]) target = 'https://' + SHORT[k] + '/' + rest.join('/') + u.search;
    else if (ALLOWED.has(k)) target = 'https://' + k + '/' + rest.join('/') + u.search;
    else if (k.startsWith('.')) target = 'https://' + RTDB + u.pathname + u.search;
    if (!target) return new Response('Not found', { status: 404 });

    if (ws) return fetch(new Request(target, req));   // WebSocket durchreichen (Antwort ist die 101-Verbindung)
    const h = new Headers();
    for (const n of ['Content-Type', 'Authorization', 'X-Firebase-Locale', 'X-Client-Version']) if (req.headers.get(n)) h.set(n, req.headers.get(n));
    const res = await fetch(target, { method: req.method, headers: h, body: ['GET', 'HEAD'].includes(req.method) ? undefined : req.body });
    const out = new Headers(cors);
    out.set('Content-Type', res.headers.get('Content-Type') || 'application/json');
    return new Response(res.body, { status: res.status, headers: out });
  }
};

// ---------- Web-Push (ohne Nachrichteninhalt: das Gerät holt sich den Text selbst aus Firestore) ----------
const FSK = 'AIzaSyCiMQjFS-J8J8yQKyBiod51qoAEccQjCGM';
const b64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const enc = (o) => b64u(new TextEncoder().encode(JSON.stringify(o)));
const jres = (o, status, cors) => new Response(JSON.stringify(o), { status: status || 200, headers: { ...cors, 'Content-Type': 'application/json' } });

async function vapidKeys(env) {
  let v = await env.KV.get('vapid', 'json');
  if (!v) {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
    v = { priv: await crypto.subtle.exportKey('jwk', kp.privateKey), pub: b64u(await crypto.subtle.exportKey('raw', kp.publicKey)) };
    await env.KV.put('vapid', JSON.stringify(v));
  }
  return v;
}
async function vapidAuth(endpoint, v) {
  const data = enc({ typ: 'JWT', alg: 'ES256' }) + '.' + enc({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'mailto:nxs-hub@users.noreply.github.com' });
  const key = await crypto.subtle.importKey('jwk', v.priv, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(data));
  return 'vapid t=' + data + '.' + b64u(sig) + ', k=' + v.pub;
}
async function isAdmin(token) {   // prüft das Firebase-Token und das Feld admin in hubUsers/<uid>
  if (!token) return false;
  const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + FSK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: token }) });
  if (!r.ok) return false;
  const uid = ((await r.json()).users || [])[0]?.localId; if (!uid) return false;
  const d = await fetch('https://firestore.googleapis.com/v1/projects/hub-infos/databases/(default)/documents/hubUsers/' + uid + '?key=' + FSK, { headers: { Authorization: 'Bearer ' + token } });
  if (!d.ok) return false;
  return !!((await d.json()).fields?.admin?.booleanValue);
}
async function push(req, env, act, cors) {
  if (!env || !env.KV) return jres({ error: 'KV fehlt (siehe cloudflare/README.md)' }, 501, cors);
  if (act === 'key' && req.method === 'GET') return jres({ key: (await vapidKeys(env)).pub }, 200, cors);
  if (req.method !== 'POST') return new Response('Not found', { status: 404, headers: cors });
  let b = {}; try { b = await req.json(); } catch (e) { }
  if (act === 'sub' || act === 'unsub') {
    const ep = String(b.endpoint || '');
    if (!/^https:\/\/[^\s]{10,600}$/.test(ep)) return jres({ error: 'endpoint' }, 400, cors);
    const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ep)))].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 40);
    if (act === 'sub') await env.KV.put('sub:' + h, '1', { metadata: { e: ep } }); else await env.KV.delete('sub:' + h);
    return jres({ ok: 1 }, 200, cors);
  }
  if (act === 'send') {
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
    if (!(await isAdmin(token))) return jres({ error: 'nur Admins' }, 403, cors);
    const v = await vapidKeys(env), l = await env.KV.list({ prefix: 'sub:', limit: 20, cursor: b.cursor || undefined });
    let sent = 0, removed = 0;
    await Promise.all(l.keys.map(async (k) => {
      const ep = k.metadata && k.metadata.e; if (!ep) return;
      try {
        const r = await fetch(ep, { method: 'POST', headers: { TTL: '86400', Urgency: 'normal', Authorization: await vapidAuth(ep, v) } });
        if (r.status === 404 || r.status === 410) { await env.KV.delete(k.name); removed++; } else if (r.ok) sent++;
      } catch (e) { }
    }));
    return jres({ sent, removed, cursor: l.list_complete ? null : l.cursor, done: l.list_complete }, 200, cors);
  }
  return new Response('Not found', { status: 404, headers: cors });
}
