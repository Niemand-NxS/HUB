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

  // ICE-Server für WebRTC (Spieler-zu-Spieler, Anrufe): TURN über Port 443/TCP kommt auch durch strenge Schul-Firewalls.
  // Der Worker liefert Cloudflare-TURN-Zugangsdaten (siehe cloudflare/README.md), sonst gelten die öffentlichen Server.
  var ICE_BASE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443', 'turns:openrelay.metered.ca:443?transport=tcp'], username: 'openrelayproject', credential: 'openrelayproject' }];
  var iceList = ICE_BASE.slice(), icePromise = null;
  function ice() {
    if (icePromise) return icePromise;
    icePromise = new Promise(function (ok) {
      if (!CF || !rawFetch) return ok(iceList);
      var t = setTimeout(function () { ok(iceList); }, 4000);
      rawFetch(CF + '/turn', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
        if (j && j.iceServers && j.iceServers.length) iceList = [].concat(j.iceServers, ICE_BASE);
        clearTimeout(t); ok(iceList);
      }).catch(function () { clearTimeout(t); ok(iceList); });
    });
    return icePromise;
  }

  // ===== Mehrspieler-Verbindung für PeerJS-Spiele: WebRTC (PeerJS) und MQTT über den Server gleichzeitig =====
  // Strenge Netze (Schule) blocken WebRTC zwischen Geräten. Dann läuft das Spiel über einen MQTT-Broker (wie in Mucoria).
  // Gleiche Schnittstelle wie PeerJS (Peer: on/connect/destroy/reconnect, Verbindung: on/once/send/close/open/peer).
  function Em() { this._h = {}; }
  Em.prototype.on = function (e, f) { (this._h[e] = this._h[e] || []).push(f); return this; };
  Em.prototype.once = function (e, f) { var s = this, w = function () { s.off(e, w); f.apply(s, arguments); }; return this.on(e, w); };
  Em.prototype.off = function (e, f) { var a = this._h[e]; if (a) { var i = a.indexOf(f); if (i >= 0) a.splice(i, 1); } return this; };
  Em.prototype.emit = function (e) { var a = (this._h[e] || []).slice(), args = [].slice.call(arguments, 1); for (var i = 0; i < a.length; i++) { try { a[i].apply(this, args); } catch (x) { if (window.console) console.error(x); } } };
  function rid() { return Math.random().toString(36).slice(2, 10); }
  var PT = 'nxs-p/v1/', BROKER = 'wss://broker.emqx.io:8084/mqtt';
  function loadMqtt() {
    return window.mqtt ? Promise.resolve(window.mqtt) : new Promise(function (ok, no) {
      var s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/mqtt@5.10.1/dist/mqtt.min.js';
      s.onload = function () { window.mqtt ? ok(window.mqtt) : no(new Error('mqtt')); }; s.onerror = function () { no(new Error('mqtt')); };
      document.head.appendChild(s);
    });
  }
  function brokerConnect(will) {
    return loadMqtt().then(function (m) {
      var list = mq([BROKER]), i = 0;
      return new Promise(function (ok, no) {
        (function next() {
          if (i >= list.length) return no(new Error('broker'));
          var url = list[i++], done = false, c = m.connect(url, { clientId: 'nxsp' + rid() + rid(), keepalive: 30, reconnectPeriod: 0, connectTimeout: 6000, clean: true, will: will });
          c.once('connect', function () { done = true; if (!window.NXS_NET.isRelay(url)) set('mq', true); ok(c); });
          var bad = function () { if (done) return; done = true; try { c.end(true); } catch (e) { } next(); };
          c.once('error', bad); c.once('close', bad);
        })();
      });
    });
  }

  function ShimConn(peer, remote, cid) {
    Em.call(this); this.peer = remote; this.open = false; this.cid = cid; this._p = peer; this._closed = false; this._rx = Date.now();
    var s = this; this._t = setInterval(function () { if (!s.open) return; s._p._pub(remote, { k: 'h', f: peer.id, i: cid }); if (Date.now() - s._rx > 12000) s._end(true); }, 3000);
  }
  ShimConn.prototype = Object.create(Em.prototype);
  ShimConn.prototype._opened = function () { if (this.open || this._closed) return; this.open = true; this._rx = Date.now(); this.emit('open'); };
  ShimConn.prototype.send = function (d) { if (this.open) this._p._pub(this.peer, { k: 'd', f: this._p.id, i: this.cid, d: d }); };
  ShimConn.prototype._end = function (notify) { if (this._closed) return; this._closed = true; this.open = false; clearInterval(this._t); if (notify) this._p._pub(this.peer, { k: 'x', f: this._p.id, i: this.cid }); delete this._p.conns[this.peer + ':' + this.cid]; this.emit('close'); };
  ShimConn.prototype.close = function () { this._end(true); };

  function ShimPeer(id) {
    Em.call(this); this.id = id || ('s' + rid()); this.named = !!id; this.destroyed = false; this.conns = {}; this.up = {}; this.c = null;
    this._boot();
  }
  ShimPeer.prototype = Object.create(Em.prototype);
  ShimPeer.prototype._boot = function () {
    var s = this, will = s.named ? { topic: PT + s.id + '/up', payload: '', retain: true, qos: 0 } : undefined;
    return brokerConnect(will).then(function (c) {
      if (s.destroyed) { try { c.end(true); } catch (e) { } return; }
      s.c = c;
      c.on('message', function (t, b) { s._msg(t, b); });
      c.on('close', function () { if (!s.destroyed && s.c === c) { s.c = null; s.emit('disconnected'); } });
      c.on('error', function () { });
      var go = function () { c.subscribe(PT + s.id + '/in', { qos: 0 }); s.emit('open', s.id); };
      if (!s.named) return go();
      c.subscribe(PT + s.id + '/up');
      var n = 0, iv = setInterval(function () {
        if (s.up[s.id]) { clearInterval(iv); c.unsubscribe(PT + s.id + '/up'); delete s.up[s.id]; s.emit('error', { type: 'unavailable-id' }); return; }
        if (++n >= 8) { clearInterval(iv); c.unsubscribe(PT + s.id + '/up'); c.publish(PT + s.id + '/up', '1', { retain: true, qos: 0 }); go(); }
      }, 150);
    }).catch(function (e) { s.emit('error', { type: 'network', message: String(e && e.message || e) }); });
  };
  ShimPeer.prototype.reconnect = function () { if (!this.destroyed && !this.c) this._boot(); };
  ShimPeer.prototype._pub = function (to, o) { if (this.c && this.c.connected) this.c.publish(PT + to + '/in', JSON.stringify(o), { qos: 0 }); };
  ShimPeer.prototype._msg = function (t, b) {
    var p = String(b), m;
    if (/\/up$/.test(t)) { this.up[t.slice(PT.length, -3)] = p; return; }
    try { m = JSON.parse(p); } catch (e) { return; }
    if (!m || !m.f) return;
    var key = m.f + ':' + m.i, c = this.conns[key];
    if (m.k === 'c') {
      if (c) return;
      c = this.conns[key] = new ShimConn(this, m.f, m.i); this.emit('connection', c);
      var s = this; setTimeout(function () { s._pub(m.f, { k: 'o', f: s.id, i: m.i }); c._opened(); }, 0);
    } else if (c) {
      c._rx = Date.now();
      if (m.k === 'o') c._opened(); else if (m.k === 'd') c.emit('data', m.d); else if (m.k === 'x') c._end(false);
    }
  };
  ShimPeer.prototype.connect = function (id) {
    var s = this, c = new ShimConn(s, id, rid()); s.conns[id + ':' + c.cid] = c;
    if (!s.c) { setTimeout(function () { s.emit('error', { type: 'network' }); }, 0); return c; }
    s.c.subscribe(PT + id + '/up'); var n = 0;
    var iv = setInterval(function () {
      if (s.destroyed || !s.c) { clearInterval(iv); return; }
      if (s.up[id]) { clearInterval(iv); s.c.unsubscribe(PT + id + '/up'); delete s.up[id]; s._pub(id, { k: 'c', f: s.id, i: c.cid }); return; }
      if (++n >= 12) { clearInterval(iv); s.c.unsubscribe(PT + id + '/up'); delete s.conns[id + ':' + c.cid]; clearInterval(c._t); s.emit('error', { type: 'peer-unavailable' }); }
    }, 150);
    return c;
  };
  ShimPeer.prototype.destroy = function () {
    if (this.destroyed) return; this.destroyed = true;
    for (var k in this.conns) try { this.conns[k]._end(true); } catch (e) { }
    var c = this.c; this.c = null;
    if (c) { if (this.named) try { c.publish(PT + this.id + '/up', '', { retain: true, qos: 0 }); } catch (e) { } setTimeout(function () { try { c.end(true); } catch (e) { } }, 150); }
  };

  // Eine Verbindung, die über WebRTC und MQTT gleichzeitig aufgebaut wird; benutzt wird der Weg, der zuerst offen ist (Client)
  // bzw. auf dem die erste Nachricht ankommt (Host).
  function DualConn(remote, isHost) {
    Em.call(this); this.peer = remote; this.open = false; this.cands = []; this.active = null; this.isHost = isHost; this._closed = false;
  }
  DualConn.prototype = Object.create(Em.prototype);
  DualConn.prototype._add = function (c, kind) {
    var d = this; c._k = kind; this.cands.push(c);
    var pick = function (x) { d.active = x; d.cands.forEach(function (o) { if (o !== x) try { o.close(); } catch (e) { } }); d.cands = [x]; };
    var opened = function () {
      if (d._closed) return;
      if (!d.isHost && !d.active) {
        // WebRTC (direkt, schneller) bevorzugen: kommt MQTT zuerst, kurz auf WebRTC warten
        if (c._k === 'sh' && d.cands.some(function (x) { return x._k === 'pj' && !x.open; })) {
          if (!d._w) d._w = setTimeout(function () { if (d.active || d._closed) return; var pj = d.cands.filter(function (x) { return x._k === 'pj' && x.open; })[0]; pick(pj || c); if (!d.open) { d.open = true; d.emit('open'); } }, 1500);
          return;
        }
        clearTimeout(d._w); pick(c);
      }
      if (!d.open) { d.open = true; d.emit('open'); }
    };
    if (c.open) setTimeout(opened, 0); else c.on('open', opened);
    c.on('data', function (m) {
      if (d._closed) return;
      if (!d.active) { d.active = c; d.cands.forEach(function (o) { if (o !== c) try { o.close(); } catch (e) { } }); d.cands = [c]; }
      if (c === d.active) d.emit('data', m);
    });
    c.on('close', function () {
      var i = d.cands.indexOf(c); if (i >= 0) d.cands.splice(i, 1);
      if (d._closed) return;
      if (c === d.active || (!d.cands.length)) { d._closed = true; d.open = false; d.emit('close'); }
    });
  };
  DualConn.prototype.send = function (m) { var c = this.active || (this.isHost ? null : this.cands.filter(function (x) { return x.open; })[0]); if (c && c.open) c.send(m); };
  DualConn.prototype.close = function () { if (this._closed) return; clearTimeout(this._w); this._closed = true; this.open = false; this.cands.forEach(function (c) { try { c.close(); } catch (e) { } }); this.emit('close'); };

  function DualPeer(id) { Em.call(this); this.id = id; this.destroyed = false; this.t = {}; this.inc = {}; this.pu = 0; }
  DualPeer.prototype = Object.create(Em.prototype);
  DualPeer.prototype._attach = function (kind, p) {
    var dp = this; this.t[kind] = p; if (!this.id) this.id = p.id;
    p.on('connection', function (c) {
      if (dp.destroyed) return;
      var d = dp.inc[c.peer];
      if (d && !d._closed) { d._add(c, kind); return; }
      d = dp.inc[c.peer] = new DualConn(c.peer, true); d._add(c, kind); dp.emit('connection', d);
    });
    p.on('disconnected', function () { p._down = true; if (!dp.destroyed && Object.keys(dp.t).every(function (k) { return dp.t[k]._down; })) dp.emit('disconnected'); });
    p.on('error', function (e) {
      if (dp.destroyed) return;
      if (e && e.type === 'peer-unavailable') { if (++dp.pu >= Object.keys(dp.t).length) { dp.pu = 0; dp.emit('error', e); } return; }
      if (Object.keys(dp.t).length < 2 || !e || e.type === 'unavailable-id') dp.emit('error', e);
    });
  };
  DualPeer.prototype.connect = function (id) {
    var d = new DualConn(id, false), t = this.t;
    Object.keys(t).forEach(function (k) { try { d._add(k === 'pj' ? t[k].connect(id, { reliable: true }) : t[k].connect(id), k); } catch (e) { } });
    return d;
  };
  DualPeer.prototype.reconnect = function () { var t = this.t; Object.keys(t).forEach(function (k) { t[k]._down = false; try { t[k].reconnect(); } catch (e) { } }); };
  DualPeer.prototype.destroy = function () { if (this.destroyed) return; this.destroyed = true; var t = this.t; Object.keys(t).forEach(function (k) { try { t[k].destroy(); } catch (e) { } }); };

  function pjOpen(id) {   // PeerJS: erst Relay, direkt wird getestet (siehe oben), der andere Weg als Ersatz
    var rel = peer(), order = !rel ? [null] : (d('peer') !== true ? [rel, null] : [null, rel]);
    if (rel && d('peer') === null) test('peer');
    var via = function (o) {
      return ice().then(function (l) {
        return new Promise(function (res, rej) {
          if (!window.Peer) return rej(new Error('PeerJS fehlt'));
          var opt = Object.assign({}, o || {}, { config: { iceServers: l } }), p = new window.Peer(id || undefined, opt), up = false;
          var to = setTimeout(function () { try { p.destroy(); } catch (e) { } rej(new Error('Server antwortet nicht')); }, 8000);
          p.on('open', function () { up = true; clearTimeout(to); res(p); });
          p.on('error', function (e) { if (up) return; clearTimeout(to); try { p.destroy(); } catch (x) { } rej(e); });
        });
      });
    }, last = null;
    return order.reduce(function (pr, o) {
      return pr.catch(function (e) { if (e && e.type === 'unavailable-id') throw e; if (e) last = e; return via(o).then(function (p) { if (!o && rel) set('peer', true); return p; }, function (er) { if (!o && rel) set('peer', false); throw er; }); });
    }, Promise.reject(null)).catch(function (e) { throw e || last || new Error('Verbindung fehlgeschlagen'); });
  }
  function openPeer(id) {   // -> Promise<DualPeer>
    return new Promise(function (ok, no) {
      var dp = new DualPeer(id), oks = 0, done = 0, unav = false, last = null, grace = false, fin = false, timer = null;
      function end(f) { if (fin) return; fin = true; clearTimeout(timer); f(); }
      function check() {
        if (fin) return;
        if (unav) return end(function () { dp.destroy(); no({ type: 'unavailable-id' }); });
        if (oks > 0 && (done === 2 || grace)) return end(function () { ok(dp); });
        if (done === 2) end(function () { dp.destroy(); no(last || new Error('Verbindung fehlgeschlagen')); });
      }
      function got(kind, pr) {
        pr.then(function (p) { if (dp.destroyed) { try { p.destroy(); } catch (e) { } return; } dp._attach(kind, p); oks++; if (oks === 1 && !fin) timer = setTimeout(function () { grace = true; check(); }, 2500); }, function (e) { last = e || last; if (e && e.type === 'unavailable-id') unav = true; }).then(function () { done++; check(); });
      }
      got('pj', pjOpen(id));
      var sp = new ShimPeer(id);
      got('sh', new Promise(function (res, rej) {
        sp.once('open', function () { res(sp); }); sp.once('error', function (e) { rej(e); });
      }));
    });
  }

  window.NXS_NET = { cf: CF, openPeer: openPeer, ice: ice, iceNow: function () { return iceList; }, d: d, test: test, set: set, useCf: useCf, mq: mq, peer: peer, isRelay: function (u) { return !!CF && String(u).indexOf(CF.replace(/^http/, 'ws')) === 0; } };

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
  /* Anonyme Besucherzähler (Zähler pro Tag und Spiel, keine Personendaten). Nur für Admins sichtbar. NXS_NET.count(feld, n) zählt Ereignisse. */
  var GAMEID = (location.pathname.split('/').filter(Boolean)[0] || 'hub').toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 24) || 'hub';
  var pend = {}, pendT = 0;
  function noTrack() { try { return window !== window.top || localStorage.getItem('nxs_notrack') || localStorage.getItem('nxs_adm') === '1'; } catch (e) { return false; } }
  function flushCount(ka) {
    clearTimeout(pendT); pendT = 0;
    var keys = Object.keys(pend); if (!keys.length) return;
    var day = new Date().toISOString().slice(0, 10).replace(/-/g, ''), tr = keys.map(function (k) { return { fieldPath: k, increment: { integerValue: String(pend[k]) } }; });
    pend = {};
    try {
      fetch('https://firestore.googleapis.com/v1/projects/hub-infos/databases/(default)/documents:commit?key=AIzaSyCiMQjFS-J8J8yQKyBiod51qoAEccQjCGM', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: !!ka,
        body: JSON.stringify({ writes: [{ update: { name: 'projects/hub-infos/databases/(default)/documents/stats/' + day + '_' + GAMEID, fields: { d: { stringValue: day }, g: { stringValue: GAMEID } } }, updateMask: { fieldPaths: ['d', 'g'] }, updateTransforms: tr }] })
      }).catch(function () { });
    } catch (e) { }
  }
  function count(k, n) {
    if (noTrack() || !/^[a-z][a-z0-9_]{0,15}$/.test(k)) return;
    pend[k] = (pend[k] || 0) + (n || 1);
    if (!pendT) pendT = setTimeout(flushCount, 4000);
  }
  function track() {
    try {
      var ls = localStorage, day = new Date().toISOString().slice(0, 10).replace(/-/g, ''), seen = {};
      try { seen = JSON.parse(ls.getItem('nxs_seen') || '{}'); } catch (e) { }
      var uniq = seen.d === day && seen.g && seen.g.indexOf(GAMEID) >= 0 ? 0 : 1;
      if (seen.d !== day) seen = { d: day, g: [] };
      if (uniq) seen.g.push(GAMEID);
      try { ls.setItem('nxs_seen', JSON.stringify(seen)); } catch (e) { }
      var ua = navigator.userAgent, lang = String(navigator.language || '').slice(0, 2).toLowerCase(), ref = document.referrer || '';
      count('v'); count('u', uniq); count('h' + String(new Date().getUTCHours()).padStart(2, '0'));
      if (uniq) {
        var first = !ls.getItem('nxs_first'); if (first) { try { ls.setItem('nxs_first', String(Date.now())); } catch (e) { } }
        count(first ? 'new' : 'ret');
        count(/Mobi|Android|iPhone|iPad/i.test(ua) ? 'mob' : 'dsk');
        count(/Edg\//.test(ua) || /Chrome|CriOS/.test(ua) ? 'b_chrome' : /Firefox|FxiOS/.test(ua) ? 'b_firefox' : /Safari/.test(ua) ? 'b_safari' : 'b_other');
        count(/Android/.test(ua) ? 'o_android' : /iPhone|iPad|iPod/.test(ua) ? 'o_ios' : /Windows/.test(ua) ? 'o_win' : /Mac/.test(ua) ? 'o_mac' : /Linux|CrOS/.test(ua) ? 'o_linux' : 'o_other');
        count(lang === 'de' ? 'l_de' : lang === 'en' ? 'l_en' : 'l_ot');
        count(!ref ? 'rf_dir' : /niemand-nxs\.github\.io/.test(ref) ? 'rf_hub' : 'rf_ext');
        if (ls.getItem('nxs_auth')) count('lg');
      }
      var errd = 0; addEventListener('error', function () { if (!errd) { errd = 1; count('err'); } });
      setInterval(function () { if (document.visibilityState === 'visible') count('t', 15); }, 15000);
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') flushCount(true); });
      addEventListener('pagehide', function () { flushCount(true); });
    } catch (e) { }
  }
  window.NXS_NET.count = count;
  /* Wartung/Offline: Admin kann ein Spiel im HUB sperren (hubGames/<spiel>.status) */
  function gate() {
    try {
      if (window !== window.top || GAMEID === 'hub') return;
      var ck = 'nxs_gate_' + GAMEID, c = null; try { c = JSON.parse(sessionStorage.getItem(ck) || 'null'); } catch (e) { }
      var show = function (o) {
        if (!o || (o.status !== 'maintenance' && o.status !== 'offline')) return;
        var adm = false; try { adm = localStorage.getItem('nxs_adm') === '1'; } catch (e) { }
        var off = o.status === 'offline', t = off ? 'Offline' : 'Wartung';
        var msg = o.note || (off ? 'Dieses Spiel ist im Moment nicht verfügbar.' : 'Dieses Spiel wird gerade repariert und ist gleich wieder da.');
        var b = document.createElement('div');
        if (adm) { b.style.cssText = 'position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:2147483600;background:#c8a27b;color:#121315;font:600 13px system-ui,sans-serif;padding:6px 14px;border-radius:999px'; b.textContent = t + ' (nur du als Admin kannst spielen)'; }
        else {
          b.style.cssText = 'position:fixed;inset:0;z-index:2147483600;background:#121315;color:#efeeeb;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;text-align:center;font:16px/1.5 system-ui,sans-serif';
          var h = document.createElement('div'); h.style.cssText = 'font-size:34px;font-weight:700'; h.textContent = t;
          var p = document.createElement('div'); p.style.cssText = 'max-width:34ch;opacity:.8'; p.textContent = msg;
          var a = document.createElement('a'); a.href = 'https://niemand-nxs.github.io/HUB/'; a.textContent = 'Zurück zum HUB'; a.style.cssText = 'margin-top:8px;background:#efeeeb;color:#121315;padding:10px 22px;border-radius:999px;text-decoration:none;font-weight:600';
          b.append(h, p, a);
        }
        var add = function () { (document.body || document.documentElement).appendChild(b); };
        if (document.body) add(); else document.addEventListener('DOMContentLoaded', add);
      };
      if (c && now2() - c.t < 60000) return show(c.o);
      fetch('https://firestore.googleapis.com/v1/projects/hub-infos/databases/(default)/documents/hubGames/' + encodeURIComponent(GAMEID) + '?key=AIzaSyCiMQjFS-J8J8yQKyBiod51qoAEccQjCGM')
        .then(function (r) { return r.ok ? r.json() : {}; }).then(function (j) {
          var f = j.fields || {}, o = { status: f.status && f.status.stringValue || '', note: f.note && f.note.stringValue || '' };
          try { sessionStorage.setItem(ck, JSON.stringify({ t: now2(), o: o })); } catch (e) { }
          show(o);
        }).catch(function () { });
    } catch (e) { }
  }
  function now2() { return Date.now(); }
  /* Weiterspielen und Spielzeit für das Profil (nur lokal im Browser; mit Konto wird es im Profil synchronisiert) */
  function playTrack() {
    try {
      if (window !== window.top || GAMEID === 'hub') return;
      var ls = localStorage, bump = function (sec, start) {
        var p = {}; try { p = JSON.parse(ls.getItem('nxs_play') || '{}') || {}; } catch (e) { }
        var e = p[GAMEID] || (p[GAMEID] = {}); e.l = Date.now(); e.s = (e.s || 0) + sec; if (start) e.n = (e.n || 0) + 1;
        try { ls.setItem('nxs_play', JSON.stringify(p)); } catch (x) { }
      };
      bump(0, true);
      setInterval(function () { if (document.visibilityState === 'visible') bump(15, false); }, 15000);
    } catch (e) { }
  }
  /* ---------- Admin-Cheats ----------
     Nur für Admins (hubUsers/<uid>.admin = true, wird beim Laden serverseitig geprüft). Öffnen über NxS Chat (Feedback-Tab, „Cheat-Panel“) oder Taste Ö.
     Spiele melden ihre Cheats mit NXS_NET.addCheat({name, group, type:'toggle'|'button'|'number', run(wert), get(), when(), min, max, step}).
     Ohne Admin passiert nichts: addCheat merkt sich die Einträge nur. */
  var CH = { list: [], adm: false, ui: null, errs: [] };
  addEventListener('error', function (e) { CH.errs.push(String(e.message || 'Fehler').slice(0, 200)); if (CH.errs.length > 12) CH.errs.shift(); });
  window.NXS_NET.addCheat = function (c) {
    if (!c || !c.name || typeof c.run !== 'function') return;
    CH.list = CH.list.filter(function (x) { return x.name !== c.name; }); c.type = c.type || 'button'; CH.list.push(c);
    if (CH.adm && CH.ui) CH.ui.rebuild();
    if (CH.adm && c.type === 'toggle') { var on = cheatSaved(c.name); if (on) { try { c.run(true); } catch (e) { } } }
  };
  window.NXS_NET.isAdmin = function () { return CH.adm; };
  window.NXS_NET.hasCheats = function () { return !!CH.ui; };
  window.NXS_NET.openCheats = function () { if (CH.ui) CH.ui.open(true); };
  function cheatSaved(n) { try { return (JSON.parse(localStorage.getItem('nxs_cheats') || '{}')[GAMEID] || {})[n]; } catch (e) { return undefined; } }
  function cheatSave(n, v) { try { var o = JSON.parse(localStorage.getItem('nxs_cheats') || '{}'); (o[GAMEID] = o[GAMEID] || {})[n] = v; localStorage.setItem('nxs_cheats', JSON.stringify(o)); } catch (e) { } }

  /* Spielgeschwindigkeit: virtuelle Uhr für requestAnimationFrame und performance.now */
  var TS = { k: 1, rb: 0, vb: 0, raf: null, pn: null };
  function vt(t) { return TS.vb + (t - TS.rb) * TS.k; }
  function setScale(k) {
    var real = TS.pn ? TS.pn.call(performance) : performance.now(), cur = TS.raf ? vt(real) : real;
    if (!TS.raf) { TS.raf = window.requestAnimationFrame; TS.pn = performance.now; TS.rb = real; TS.vb = real; cur = real;
      window.requestAnimationFrame = function (cb) { return TS.raf.call(window, function (t) { cb(vt(t)); }); };
      performance.now = function () { return vt(TS.pn.call(performance)); }; }
    TS.vb = cur; TS.rb = real; TS.k = k;
    if (k === 1) { window.requestAnimationFrame = TS.raf; performance.now = TS.pn; TS.raf = null; TS.pn = null; }
  }
  var fpsEl = null, fpsRaf = 0;
  function fpsToggle(on) {
    if (!on) { if (fpsEl) fpsEl.remove(); fpsEl = null; cancelAnimationFrame(fpsRaf); return; }
    fpsEl = document.createElement('div'); fpsEl.style.cssText = 'position:fixed;left:8px;top:8px;z-index:2147483000;background:rgba(18,19,21,.75);color:#efeeeb;font:12px/1.2 monospace;padding:3px 7px;border-radius:5px;pointer-events:none';
    (document.body || document.documentElement).appendChild(fpsEl);
    var n = 0, t0 = performance.now(), raf = TS.raf || window.requestAnimationFrame;
    (function loop() { n++; var t = performance.now(); if (t - t0 >= 500) { if (fpsEl) fpsEl.textContent = Math.round(n * 1000 / (t - t0)) + ' FPS'; n = 0; t0 = t; } fpsRaf = requestAnimationFrame(loop); })();
  }
  function builtin() {
    return [
      { name: 'Spielgeschwindigkeit', group: 'Allgemein', type: 'number', min: 0.25, max: 4, step: 0.25, get: function () { return TS.k; }, run: function (v) { setScale(+v || 1); } },
      { name: 'FPS anzeigen', group: 'Allgemein', type: 'toggle', run: fpsToggle },
      { name: 'Letzte Fehler zeigen', group: 'Allgemein', type: 'button', run: function () { alert(CH.errs.length ? CH.errs.join('\n') : 'Keine Fehler seit dem Laden.'); } }
    ];
  }
  function cheatUi() {
    var host = document.createElement('div'); host.style.cssText = 'all:initial;position:fixed;left:0;bottom:0;z-index:2147483200';
    var r = host.attachShadow({ mode: 'open' });
    r.innerHTML = '<style>*{box-sizing:border-box;font:13px/1.35 system-ui,sans-serif}.fab{position:fixed;left:10px;bottom:10px;background:rgba(27,28,31,.82);color:#efeeeb;border:1px solid #3a3c41;border-radius:999px;padding:6px 12px;cursor:pointer;opacity:.55}.fab:hover,.fab.on{opacity:1}'
      + '.pn{position:fixed;left:10px;bottom:48px;width:min(300px,calc(100vw - 20px));max-height:70vh;overflow:auto;background:#1b1c1f;color:#efeeeb;border:1px solid #3a3c41;border-radius:10px;padding:8px 10px;box-shadow:0 8px 28px rgba(0,0,0,.5);display:none}.pn.on{display:block}'
      + 'h4{margin:10px 0 4px;font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:#9da0a6}h4:first-child{margin-top:2px}.row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 0;border-bottom:1px solid #26282c}.row:last-child{border:0}'
      + 'button.b{background:#2b2d31;color:#efeeeb;border:1px solid #3a3c41;border-radius:6px;padding:3px 10px;cursor:pointer}button.b:hover{border-color:#9da0a6}.sw{width:34px;height:18px;border-radius:9px;background:#3a3c41;position:relative;cursor:pointer;flex:none}.sw::after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#efeeeb;transition:left .15s}.sw.on{background:#c8a27b}.sw.on::after{left:18px}'
      + 'select{background:#2b2d31;color:#efeeeb;border:1px solid #3a3c41;border-radius:6px;padding:2px 4px}.n{color:#9da0a6;font-size:11px;margin-top:6px}</style><button class="fab">Admin</button><div class="pn"></div>';
    var fab = r.querySelector('.fab'), pn = r.querySelector('.pn');
    fab.style.display = 'none'; /* geöffnet wird über NxS Chat (Feedback-Tab) oder Ö */
    ['keydown', 'keyup', 'keypress'].forEach(function (t) { host.addEventListener(t, function (e) { e.stopPropagation(); }); });
    function open(v) { var on = v === undefined ? !pn.classList.contains('on') : v; pn.classList.toggle('on', on); fab.classList.toggle('on', on); if (on && document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) { } } }
    fab.onclick = function () { open(); };
    function rebuild() {
      pn.textContent = ''; var xb = document.createElement('button'); xb.textContent = '\u2715'; xb.title = 'Schlie\u00dfen'; xb.setAttribute('aria-label', 'Schlie\u00dfen'); xb.style.cssText = 'position:sticky;top:0;float:right;z-index:2;width:28px;height:28px;padding:0;border:1px solid #3a3c41;border-radius:6px;background:#2b2d31;color:#efeeeb;font-size:14px;cursor:pointer'; xb.onclick = function () { open(false); }; pn.append(xb); var groups = {}, order = [];
      builtin().concat(CH.list).forEach(function (c) { var g = c.group || 'Dieses Spiel'; if (!groups[g]) { groups[g] = []; order.push(g); } groups[g].push(c); });
      order.sort(function (a, b) { return (a === 'Allgemein') - (b === 'Allgemein'); });
      order.forEach(function (g) {
        var h = document.createElement('h4'); h.textContent = g; pn.append(h);
        groups[g].forEach(function (c) {
          var row = document.createElement('div'), lab = document.createElement('span'), dis = c.when && !c.when(); row.className = 'row'; lab.textContent = c.name; if (dis) { row.style.opacity = '.45'; row.title = 'Gerade nicht möglich'; } row.append(lab);
          if (c.type === 'toggle') {
            var sw = document.createElement('div'), on = c.name === 'FPS anzeigen' ? !!fpsEl : !!cheatSaved(c.name); sw.className = 'sw' + (on ? ' on' : '');
            sw.onclick = function () { if (c.when && !c.when()) return; on = !on; sw.classList.toggle('on', on); cheatSave(c.name, on); try { c.run(on); } catch (e) { console.warn(e); } }; row.append(sw);
          } else if (c.type === 'number') {
            var sel = document.createElement('select'); for (var v = c.min; v <= c.max + 1e-9; v += c.step) { var o = document.createElement('option'); o.value = v; o.textContent = '×' + (Math.round(v * 100) / 100); sel.append(o); }
            sel.value = c.get ? c.get() : c.min; sel.onchange = function () { try { c.run(+sel.value); } catch (e) { console.warn(e); } }; row.append(sel);
          } else { var b = document.createElement('button'); b.className = 'b'; b.textContent = 'Los'; b.onclick = function () { if (c.when && !c.when()) return; try { c.run(); } catch (e) { console.warn(e); } }; row.append(b); }
          pn.append(row);
        });
      });
      var n = document.createElement('div'); n.className = 'n'; n.textContent = 'Nur für Admins sichtbar. Öffnen: NxS Chat → Feedback → Cheat-Panel, oder Taste Ö. Cheats gelten nur auf diesem Gerät.'; pn.append(n);
    }
    addEventListener('keydown', function (e) { if ((e.key === '\u00f6' || e.key === '\u00d6') && !e.ctrlKey && !e.metaKey && !e.altKey) { var t = (e.composedPath && e.composedPath()[0]) || e.target; if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return; e.preventDefault(); open(); } }, true);
    rebuild(); (document.body || document.documentElement).appendChild(host);
    return { rebuild: rebuild, open: open };
  }
  function checkAdmin() {
    try {
      if (window !== window.top || GAMEID === 'hub') return;
      var a = null; try { a = JSON.parse(localStorage.getItem('nxs_auth') || 'null'); } catch (e) { }
      if (!a || !a.uid || !a.rt) return;
      var done = function (ok) {
        try { ok ? localStorage.setItem('nxs_adm', '1') : localStorage.removeItem('nxs_adm'); sessionStorage.setItem('nxs_admchk', JSON.stringify({ t: Date.now(), u: a.uid, ok: ok })); } catch (e) { }
        if (!ok) return; CH.adm = true;
        var start = function () { CH.ui = cheatUi(); try { window.dispatchEvent(new Event('nxs-cheats')); } catch (e) { } CH.list.forEach(function (c) { if (c.type === 'toggle' && cheatSaved(c.name)) { try { c.run(true); } catch (e) { } } }); };
        if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
      };
      var c = null; try { c = JSON.parse(sessionStorage.getItem('nxs_admchk') || 'null'); } catch (e) { }
      if (c && c.u === a.uid && Date.now() - c.t < 600000) return done(!!c.ok);
      var ask = function (tok) {
        return fetch('https://firestore.googleapis.com/v1/projects/hub-infos/databases/(default)/documents/hubUsers/' + a.uid + '?key=AIzaSyCiMQjFS-J8J8yQKyBiod51qoAEccQjCGM', { headers: { Authorization: 'Bearer ' + tok } })
          .then(function (r) { return r.ok ? r.json() : {}; }).then(function (d) { done(!!(d.fields && d.fields.admin && d.fields.admin.booleanValue)); });
      };
      if (a.idt && a.exp > Date.now() + 60000) return ask(a.idt).catch(function () { });
      fetch('https://securetoken.googleapis.com/v1/token?key=AIzaSyCiMQjFS-J8J8yQKyBiod51qoAEccQjCGM', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(a.rt) })
        .then(function (r) { return r.ok ? r.json() : Promise.reject(); }).then(function (j) { a.idt = j.id_token; a.rt = j.refresh_token || a.rt; a.exp = Date.now() + (+j.expires_in || 3600) * 1000; try { localStorage.setItem('nxs_auth', JSON.stringify(a)); } catch (e) { } return ask(a.idt); }).catch(function () { });
    } catch (e) { }
  }
  playTrack();
  gate();
  setTimeout(checkAdmin, 800);
  setTimeout(function () { try { if (!noTrack()) track(); } catch (e) { } }, 1500);
  ice();   // TURN-Zugangsdaten schon beim Start holen
  watchUpdate();
})();

/* Handy-Fixes für alle Spiele (nicht im HUB): kein Doppeltipp-Zoom, nach dem Drehen neu an den Bildschirm anpassen */
(function () {
  'use strict';
  if (window.NXS_MOBILE || /\/HUB(\/|$)/i.test(location.pathname)) return;
  window.NXS_MOBILE = 1;
  var st = document.createElement('style');
  st.textContent = ':where(*){touch-action:manipulation}';   // ohne Vorrang: eigene Regeln der Spiele gewinnen
  (document.head || document.documentElement).appendChild(st);
  var timers = [];
  function refit() {   // direkt nach dem Drehen melden viele Handys noch die alten Maße, deshalb mehrmals nachmessen
    timers.forEach(clearTimeout);
    timers = [100, 350, 800].map(function (ms) {
      return setTimeout(function () {
        if (document.querySelector('canvas')) window.scrollTo(0, 0);
        window.dispatchEvent(new Event('resize'));
      }, ms);
    });
  }
  window.addEventListener('orientationchange', refit);
  if (window.screen && screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', refit);
})();
