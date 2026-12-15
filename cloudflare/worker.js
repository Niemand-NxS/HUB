// NxS Relay – Cloudflare Worker. Leitet Firebase, MQTT und PeerJS weiter, falls ein Netzwerk (z. B. Schule)
// die direkten Adressen blockiert. Wird von nxs-net.js immer zuerst benutzt; die direkte Verbindung wird nebenbei getestet.
//   /fs /idt /sts   -> Firestore, Anmeldung, Token (HTTP)
//   /identitytoolkit.googleapis.com/... /securetoken.googleapis.com/...  -> Firebase-Auth-SDK (Emulator-Schreibweise)
//   /.ws /.lp /.json -> Firebase Realtime Database (europe-west1)
//   /mqtt/emqx|hivemq|mosq -> MQTT über WebSocket
//   /peer/...        -> PeerJS-Server (Signalisierung)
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
      if (!env || !env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return new Response('{"iceServers":[]}', { headers: { ...cors, 'Content-Type': 'application/json' } });
      const r = await fetch('https://rtc.live.cloudflare.com/v1/turn/keys/' + env.TURN_KEY_ID + '/credentials/generate-ice-servers', {
        method: 'POST', headers: { Authorization: 'Bearer ' + env.TURN_KEY_API_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ ttl: 86400 })
      });
      return new Response(r.body, { status: r.status, headers: { ...cors, 'Content-Type': 'application/json' } });
    }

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
