# NxS Relay (Cloudflare Worker)

Die Seiten laufen weiter auf GitHub Pages. Die Verbindungen gehen zuerst über diesen Worker. Nebenbei testet `nxs-net.js`, ob die direkte Verbindung (Firebase, MQTT, PeerJS) geht.
Klappt sie, wird ab dann (und beim nächsten Laden) direkt verbunden, sonst bleibt der Worker. Fällt der gewählte Weg aus, wird der andere versucht.

1. Cloudflare-Konto → Workers & Pages → Create → Worker, Inhalt von `worker.js` einfügen, Deploy.
   (Oder: `npx wrangler deploy` in diesem Ordner.)
2. Im Worker unter Settings → Domains & Routes eine eigene Domain/Subdomain anhängen, z. B. `relay.deine-domain.de`
   (`*.workers.dev` wird von Filtern oft blockiert).
3. In `nxs-net.js` (HUB) die Konstante `CF` auf `https://relay.deine-domain.de` setzen. Das ist die einzige Stelle: alle Spiele laden die Datei vom HUB.
