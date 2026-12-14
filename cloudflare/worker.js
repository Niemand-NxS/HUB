// NxS Relay – Cloudflare Worker. Leitet Firebase-Aufrufe und MQTT-WebSockets weiter,
// falls das Netzwerk (z. B. Schule) die direkten Adressen blockiert.
// Aufrufe: /fs/... /idt/... /sts/... (HTTP) und /mqtt/emqx|hivemq|mosq (WebSocket)
const UP = { fs: 'https://firestore.googleapis.com', idt: 'https://identitytoolkit.googleapis.com', sts: 'https://securetoken.googleapis.com' };
const MQ = { emqx: 'https://broker.emqx.io:8084/mqtt', hivemq: 'https://broker.hivemq.com:8884/mqtt', mosq: 'https://test.mosquitto.org:8081' };
const ORIGINS = ['https://niemand-nxs.github.io', 'https://hockeygames79.github.io'];

export default {
  async fetch(req) {
    const u = new URL(req.url), parts = u.pathname.split('/').filter(Boolean), k = parts[0], rest = parts.slice(1);
    const origin = req.headers.get('Origin') || '';
    if (!ORIGINS.includes(origin)) return new Response('Forbidden', { status: 403 });
    const cors = {
      'Access-Control-Allow-Origin': origin, 'Vary': 'Origin',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': req.headers.get('Access-Control-Request-Headers') || 'Content-Type,Authorization',
      'Access-Control-Max-Age': '86400'
    };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    if (k === 'mqtt') {
      const t = MQ[rest[0]];
      if (!t) return new Response('Not found', { status: 404 });
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket erwartet', { status: 426 });
      return fetch(new Request(t, req));
    }

    const base = UP[k];
    if (!base) return new Response('Not found', { status: 404 });
    const h = new Headers();
    for (const n of ['Content-Type', 'Authorization']) if (req.headers.get(n)) h.set(n, req.headers.get(n));
    const res = await fetch(base + '/' + rest.join('/') + u.search, { method: req.method, headers: h, body: ['GET', 'HEAD'].includes(req.method) ? undefined : req.body });
    const out = new Headers(cors);
    out.set('Content-Type', res.headers.get('Content-Type') || 'application/json');
    return new Response(res.body, { status: res.status, headers: out });
  }
};
