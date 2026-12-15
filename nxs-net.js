/* NxS-Net – Verbindungsweg für alle NxS-Seiten.
   Reihenfolge: erst über den Cloudflare-Relay (cloudflare/worker.js), im Hintergrund wird die direkte Verbindung getestet.
   Klappt sie, wird ab dann direkt verbunden, sonst bleibt der Relay. Fällt der gewählte Weg aus, wird der andere versucht.
   Ohne eingetragene CF-Adresse ist alles aus und es wird nur direkt verbunden. */
(function () {
  'use strict';
  if (window.NXS_NET) return;
  var CF = 'https://nxs-relay.lia-clu.workers.dev';   // z. B. 'https://relay.deine-domain.de' (leer = aus)

  var TTL_OK = 30 * 60000, TTL_NO = 10 * 60000, LSK = 'nxs_net';
  var PROBE = { fb: 'https://securetoken.googleapis.com/', peer: 'https://0.peerjs.com/' };
  var HOSTS = { 'firestore.googleapis.com': '/fs', 'identitytoolkit.googleapis.com': '/idt', 'securetoken.googleapis.com': '/sts' };
  var MQ = { 'broker.emqx.io': 'emqx', 'broker.hivemq.com': 'hivemq', 'test.mosquitto.org': 'mosq' };
  try { localStorage.removeItem(LSK); } catch (e) { }   // bei jedem Seitenstart neu testen: alte Ergebnisse aus einem anderen Spiel oder Netz gelten nicht
  var rawFetch = window.fetch ? window.fetch.bind(window) : null, probing = {};

  function rd() { try { return JSON.parse(localStorage.getItem(LSK) || '{}') || {}; } catch (e) { return {}; } }
  function wr(o) { try { localStorage.setItem(LSK, JSON.stringify(o)); } catch (e) { } }
  function set(kind, v) { var o = rd(); o[kind] = [v ? 1 : 0, Date.now()]; wr(o); }
  function d(kind) {   // true: direkt erreichbar, false: nicht erreichbar, null: unbekannt
    var e = rd()[kind]; if (!e) return null;
    if (Date.now() - e[1] > (e[0] ? TTL_OK : TTL_NO)) return null;
    return !!e[0];
  }
  function test(kind) {
    if (probing[kind]) return probing[kind];
    var p;
    if (kind === 'mq') {
      p = new Promise(function (ok) {
        try {
          var ws = new WebSocket('wss://broker.emqx.io:8084/mqtt', 'mqtt'), t = setTimeout(function () { try { ws.close(); } catch (e) { } ok(false); }, 6000);
          ws.onopen = function () { clearTimeout(t); try { ws.close(); } catch (e) { } ok(true); };
          ws.onerror = function () { clearTimeout(t); ok(false); };
        } catch (e) { ok(false); }
      });
    } else {
      p = new Promise(function (ok) {
        var t = setTimeout(function () { ok(false); }, 6000);
        rawFetch(PROBE[kind], { mode: 'no-cors', cache: 'no-store' }).then(function () { clearTimeout(t); ok(true); }, function () { clearTimeout(t); ok(false); });
      });
    }
    probing[kind] = p.then(function (v) { set(kind, v); delete probing[kind]; return v; });
    return probing[kind];
  }
  function useCf(kind) {   // true: über den Relay verbinden
    if (!CF) return false;
    var v = d(kind);
    if (v === null) test(kind);   // direkte Verbindung im Hintergrund testen
    return v !== true;
  }
  function mq(urls) {   // Broker-Liste: je Broker Relay und direkt, die bevorzugte Variante zuerst
    if (!CF) return urls.slice();
    var cf = useCf('mq'), out = [];
    urls.forEach(function (u) {
      var m = /^wss:\/\/([^:\/]+)/.exec(u), k = m && MQ[m[1]];
      if (!k) { out.push(u); return; }
      var r = CF.replace(/^http/, 'ws') + '/mqtt/' + k;
      if (cf) out.push(r, u); else out.push(u, r);
    });
    return out;
  }
  function peer() {   // PeerJS-Optionen für den Relay oder null für direkt
    if (!CF) return null;
    return { host: CF.replace(/^https?:\/\//, ''), port: 443, secure: true, path: '/peer/' };
  }

  window.NXS_NET = { cf: CF, d: d, test: test, set: set, useCf: useCf, mq: mq, peer: peer, isRelay: function (u) { return !!CF && String(u).indexOf(CF.replace(/^http/, 'ws')) === 0; } };

  // fetch für die Firebase-Adressen: erst Relay, sonst direkt (und umgekehrt, wenn der gewählte Weg ausfällt)
  if (CF && rawFetch) {
    window.fetch = function (i, o) {
      var u = typeof i === 'string' ? i : '', m = /^https:\/\/([^\/]+)(\/.*)$/.exec(u), alt = m && HOSTS[m[1]] ? CF + HOSTS[m[1]] + m[2] : null;
      if (!alt) return rawFetch(i, o);
      // Fehlerseiten (Relay gesperrt, Cloudflare-Fehler, Filter-Hinweisseite) sind kein JSON: dann gilt der Weg als ausgefallen
      var okRes = function (r) { return r.status === 204 || /json/i.test(r.headers.get('content-type') || ''); };
      var via = function (url) { return rawFetch(url, o).then(function (r) { if (!okRes(r)) throw new Error('kein JSON'); return r; }); };
      if (useCf('fb')) return via(alt).catch(function () { return via(i).catch(function () { return rawFetch(alt, o); }); });
      return via(i).catch(function () { set('fb', false); return via(alt).catch(function () { return rawFetch(i, o); }); });
    };
  }

  /* Update-Hinweis: prüft alle 3 Minuten, ob die Seite auf dem Server neu ist, und bietet "Neu laden" an (nie automatisch, damit kein Spielstand verloren geht) */
  function watchUpdate() {
    if (window !== window.top || !/^https?:$/.test(location.protocol) || !rawFetch) return;
    var base = null, shown = false;
    function sig(r) { return (r.headers.get('etag') || '') + '|' + (r.headers.get('last-modified') || ''); }
    function banner() {
      if (shown) return; shown = true;
      var b = document.createElement('div'), dark = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches;
      b.setAttribute('role', 'status');
      b.style.cssText = 'position:fixed;left:50%;top:calc(10px + env(safe-area-inset-top,0px));transform:translateX(-50%);z-index:2147483646;display:flex;gap:10px;align-items:center;max-width:92vw;padding:8px 8px 8px 14px;border-radius:999px;font:500 14px/1.3 Barlow,system-ui,sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.25);background:' + (dark ? '#eceae6' : '#121315') + ';color:' + (dark ? '#121315' : '#eceae6');
      var t = document.createElement('span'); t.textContent = 'Neue Version verfügbar';
      var go = document.createElement('button'); go.textContent = 'Neu laden';
      go.style.cssText = 'border:0;border-radius:999px;padding:6px 14px;font:inherit;font-weight:600;cursor:pointer;background:#c8a27b;color:#121315';
      go.onclick = function () { location.reload(); };
      var x = document.createElement('button'); x.textContent = '×'; x.setAttribute('aria-label', 'Schließen');
      x.style.cssText = 'border:0;background:transparent;color:inherit;font:inherit;font-size:18px;cursor:pointer;padding:0 8px';
      x.onclick = function () { b.remove(); };
      b.append(t, go, x); (document.body || document.documentElement).appendChild(b);
    }
    function check() {
      if (shown) return Promise.resolve();
      return rawFetch(location.pathname, { method: 'HEAD', cache: 'no-store' }).then(function (r) {
        if (!r.ok) return;
        var v = sig(r); if (v === '|') return;
        if (base === null) base = v; else if (v !== base) banner();
      }, function () { });
    }
    check();
    setInterval(check, 180000);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') check(); });
    window.NXS_NET.checkUpdate = check;
  }
  watchUpdate();
})();
