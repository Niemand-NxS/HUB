# NxS Relay (Cloudflare Worker)

Die Seiten laufen weiter auf GitHub Pages. Die Verbindungen gehen zuerst direkt zu Firebase und den MQTT-Brokern.
Schlägt das fehl (z. B. im Schulnetz), wird automatisch über diesen Worker versucht.

1. Cloudflare-Konto → Workers & Pages → Create → Worker, Inhalt von `worker.js` einfügen, Deploy.
   (Oder: `npx wrangler deploy` in diesem Ordner.)
2. Im Worker unter Settings → Domains & Routes eine eigene Domain/Subdomain anhängen, z. B. `relay.deine-domain.de`
   (`*.workers.dev` wird von Filtern oft blockiert).
3. In `nxs-net.js` (HUB) und in `nxs-chat.js` die Konstante `CF` auf `https://relay.deine-domain.de` setzen.
