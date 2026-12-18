# NxS Relay (Cloudflare Worker)

Die Seiten laufen weiter auf GitHub Pages. Die Verbindungen gehen zuerst über diesen Worker. Nebenbei testet `nxs-net.js`, ob die direkte Verbindung (Firebase, MQTT, PeerJS) geht.
Klappt sie, wird ab dann (und beim nächsten Laden) direkt verbunden, sonst bleibt der Worker. Fällt der gewählte Weg aus, wird der andere versucht.

1. Cloudflare-Konto → Workers & Pages → Create → Worker, Inhalt von `worker.js` einfügen, Deploy.
   (Oder: `npx wrangler deploy` in diesem Ordner.)
2. Im Worker unter Settings → Domains & Routes eine eigene Domain/Subdomain anhängen, z. B. `relay.deine-domain.de`
   (`*.workers.dev` wird von Filtern oft blockiert).
3. In `nxs-net.js` (HUB) die Konstante `CF` auf `https://relay.deine-domain.de` setzen. Das ist die einzige Stelle: alle Spiele laden die Datei vom HUB.

## TURN für Spieler-zu-Spieler-Verbindungen (WebRTC)

Multiplayer in SnowBrawl, Ideallinie, RTG, Mucoria und die Anrufe laufen direkt zwischen den Geräten (WebRTC). Strenge Netze blocken das.
Ein TURN-Server leitet den Verkehr dann über Port 443/TCP, was fast immer erlaubt ist.

1. Cloudflare-Dashboard → Realtime → TURN Server → Create. Das gibt eine **Key ID** und ein **API Token**.
2. Im Worker unter Settings → Variables and Secrets zwei Einträge anlegen: `TURN_KEY_ID` (Text) und `TURN_KEY_API_TOKEN` (Secret).
3. Worker erneut deployen. Ohne diese Variablen nutzen die Spiele nur die öffentlichen Server (weniger zuverlässig).

### Alternative: Metered (oder ein anderer Anbieter)

1. Bei Metered: TURN Server → Credentials → Create Credential. Danach bei dem Eintrag „Get credential“ → „Show ICE Servers Array“ und das Array kopieren.
2. Im Worker unter Settings → Variables and Secrets ein **Secret** `TURN_ICE` anlegen, Wert: das kopierte Array (JSON, beginnt mit `[`).
3. Worker neu deployen. `TURN_ICE` hat Vorrang vor den Cloudflare-Variablen.

## Push-Benachrichtigungen (Updates)

Neue Updates aus dem Admin-Bereich können als Push-Nachricht an alle gehen, die sie im Profil eingeschaltet haben. Dafür braucht der Worker einen KV-Speicher:

1. Cloudflare-Dashboard → Storage & Databases → KV → Create Namespace (Name egal, z. B. `nxs-push`).
2. Im Worker unter Settings → Bindings → Add → KV Namespace: Variablenname **`KV`**, den Namespace auswählen.
   (Mit wrangler: in `wrangler.toml` den Block `[[kv_namespaces]]` ausfüllen.)
3. Worker mit der aktuellen `worker.js` neu deployen. Die Schlüssel (VAPID) legt der Worker beim ersten Aufruf selbst an.

Ohne KV bleibt alles andere unverändert, nur die Push-Schalter melden einen Fehler. Auf dem iPhone gibt es Push nur, wenn das HUB zum Home-Bildschirm hinzugefügt wurde.
