/* NxS Chat – Freunde-Chat und Sprachanruf für alle NxS-Spiele und den HUB.
   Freundschaften: Firebase (HUB-Konto). Chat: MQTT (Nachrichten werden gespeichert, bis der Freund sie abholt).
   Anrufe: Verbindungsaufbau über MQTT, Audio über WebRTC. Verlauf: localStorage (gilt für alle NxS-Spiele). */
(function () {
  'use strict';
  if (window.NXChat || window !== window.top) return;

  var NET = window.NXS_NET || { cf: '', d: function () { return null; }, set: function () { }, useCf: function () { return false; }, mq: function (u) { return u.slice(); }, isRelay: function () { return false; } };   // nxs-net.js (Cloudflare-Weg), fehlt es: nur direkt

  var K = 'AIzaSyCiMQjFS-J8J8yQKyBiod51qoAEccQjCGM';
  var FS = 'https://firestore.googleapis.com/v1/projects/hub-infos/databases/(default)/documents/';
  var HUB = 'https://niemand-nxs.github.io/HUB/';
  var DIRECT = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081'];
  var MQTT_JS = 'https://cdn.jsdelivr.net/npm/mqtt@5.10.1/dist/mqtt.min.js';
  var ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' },
    { urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443', 'turns:openrelay.metered.ca:443?transport=tcp'], username: 'openrelayproject', credential: 'openrelayproject' }];
  var T = 'nxs-hub/v1/';
  var LS; try { LS = localStorage; LS.getItem('x'); } catch (e) { LS = { getItem: function () { return null; }, setItem: function () { }, removeItem: function () { } }; }

  var SS; try { SS = sessionStorage; SS.getItem('x'); } catch (e) { SS = { getItem: function () { return null; }, setItem: function () { }, removeItem: function () { } }; }
  var GAME = (function () {
    var p = location.pathname.split('/').filter(Boolean)[0] || '';
    return /^hub$/i.test(p) || !p ? 'HUB' : decodeURIComponent(p).slice(0, 24);
  })();

  /* ---------- Hilfsfunktionen ---------- */
  function cnt(k) { try { if (NET.count) NET.count(k); } catch (e) { } }
  function jp(s, d) { try { return JSON.parse(s); } catch (e) { return d; } }
  function rid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function now() { return Date.now(); }
  function h(tag, a) {
    var e = document.createElement(tag), i, c;
    for (var k in (a || {})) { if (k === 'class') e.className = a[k]; else if (k === 'text') e.textContent = a[k]; else if (k.slice(0, 2) === 'on') e[k] = a[k]; else e.setAttribute(k, a[k]); }
    for (i = 2; i < arguments.length; i++) { c = arguments[i]; if (c != null) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }
    return e;
  }
  var IC = {
    chat: '<path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-4 3v-3H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/>',
    phone: '<path d="M6.6 3.5 9 3l1.6 4-1.7 1.2a11 11 0 0 0 5.9 5.9L16 12.4l4 1.6-.5 2.4a2 2 0 0 1-2 1.6A15 15 0 0 1 3 5.5a2 2 0 0 1 1.6-2z"/>',
    hang: '<path d="M3 14c5-4 13-4 18 0l-1.6 2.6-3.4-1.3v-2.6a11 11 0 0 0-7 0v2.6l-3.4 1.3z"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    micoff: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M4 4l16 16"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    cc: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 10h4M13 10h4M7 14h2M11 14h6"/>',
    send: '<path d="M4 12 20 4l-4 16-4-6z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>'
  };
  function icon(n, fill) { var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '18'); s.setAttribute('height', '18'); s.setAttribute('fill', fill ? 'currentColor' : 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.innerHTML = IC[n]; return s; }

  /* ---------- Konto (gemeinsam mit allen NxS-Spielen) ---------- */
  function ld() { return jp(LS.getItem('nxs_auth') || 'null', null); }
  function svAuth(a) { try { LS.setItem('nxs_auth', JSON.stringify(a)); } catch (e) { } }
  var tokBusy = null;
  function tok() {
    var a = ld(); if (!a || !a.rt) return Promise.resolve(null);
    if (a.idt && a.exp > now() + 60000) return Promise.resolve(a);
    if (tokBusy) return tokBusy;
    tokBusy = fetch('https://securetoken.googleapis.com/v1/token?key=' + K, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(a.rt) })
      .then(function (r) { if (!r.ok) throw 0; return r.json(); })
      .then(function (j) { a.idt = j.id_token; a.rt = j.refresh_token || a.rt; a.exp = now() + (+j.expires_in || 3600) * 1000; svAuth(a); return a; })
      .catch(function () { return null; })
      .then(function (r) { tokBusy = null; return r; });
    return tokBusy;
  }
  var DOC = 'projects/hub-infos/databases/(default)/documents/';
  var NOR = { ok: false, status: 0, json: function () { return Promise.resolve({}); } };
  function fsr(path, o) {
    o = o || {};
    return tok().then(function (a) {
      if (!a) return NOR;
      var u = (path[0] === ':' ? FS.slice(0, -1) + path : FS + path) + (path.indexOf('?') < 0 ? '?' : '&') + 'key=' + K;
      return fetch(u, { method: o.m || 'GET', headers: { Authorization: 'Bearer ' + a.idt, 'Content-Type': 'application/json' }, body: o.b ? JSON.stringify(o.b) : undefined }).catch(function () { return NOR; });
    });
  }
  function sv(x) { return { stringValue: x }; }
  function fv(d, k) { return d && d.fields && d.fields[k] && d.fields[k].stringValue || ''; }
  function runQ(coll, field, vals) {
    var f = vals.length > 1 ? { fieldFilter: { field: { fieldPath: field }, op: 'IN', value: { arrayValue: { values: vals.map(sv) } } } } : { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: sv(vals[0]) } };
    return fsr(':runQuery', { m: 'POST', b: { structuredQuery: { from: [{ collectionId: coll }], where: f, limit: 20 } } })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (a) { return (Array.isArray(a) ? a : []).filter(function (x) { return x.document; }).map(function (x) { return x.document; }); });
  }

  /* ---------- Speicher ---------- */
  var DB = { c: {}, g: {} };
  var saveT = 0;
  function load() { var d = jp(LS.getItem('nxs_chat') || 'null', null); DB = d && d.c ? d : { c: {}, g: {} }; if (!DB.g) DB.g = {}; }
  function st(m) { return m.s != null ? m.s : (m.q ? 0 : 2); }   // 0 nicht gesendet, 1 in Warteschlange (Broker), 2 angekommen, 3 gelesen
  function setS(m, s) { if (st(m) < s) { m.s = s; delete m.q; save(); render(); } }
  function mergeInto(a, b) {   // b (gespeichert, evtl. von einem anderen Tab) in a einfügen
    if (!b || !b.c) return a;
    for (var k in b.c) {
      var ca = a.c[k], cb = b.c[k];
      if (!ca) { a.c[k] = cb; continue; }
      var by = {}; ca.m.forEach(function (m) { by[m.i] = m; });
      cb.m.forEach(function (m) { var x = by[m.i]; if (!x) { ca.m.push(m); by[m.i] = m; } else { if (st(m) > st(x)) x.s = st(m); if (m.a && (!x.a || m.a.length > x.a.length)) x.a = m.a; } });
      ca.dl = Object.assign({}, cb.dl || {}, ca.dl || {}); ca.m = ca.m.filter(function (m) { return !ca.dl[m.i]; });   // gelöschte Nachrichten bleiben gelöscht
      ca.m.sort(function (p, q) { return p.ts - q.ts; });
      ca.r = Math.max(ca.r || 0, cb.r || 0);
    }
    for (var g in (b.g || {})) if (!a.g[g] && !(a.gd && a.gd[g]) && !(b.gd && b.gd[g])) a.g[g] = b.g[g];
    a.gd = Object.assign({}, b.gd || {}, a.gd || {});
    for (var d in a.gd) { delete a.g[d]; delete a.c['g:' + d]; }
    return a;
  }
  function save() { clearTimeout(saveT); saveT = setTimeout(function () { try { DB = mergeInto(DB, jp(LS.getItem('nxs_chat') || 'null', null)); LS.setItem('nxs_chat', JSON.stringify(DB)); } catch (e) { } }, 300); }
  function conv(k) { return DB.c[k] || (DB.c[k] = { m: [], r: 0 }); }
  function unread(k) { var c = DB.c[k]; if (!c) return 0; var n = 0; for (var i = 0; i < c.m.length; i++) if (c.m[i].f !== me.uid && c.m[i].ts > c.r) n++; return n; }
  function totalUnread() { var n = 0; for (var k in DB.c) n += unread(k); return n; }
  function markRead(k) { var c = conv(k), l = c.m[c.m.length - 1]; if (view.v === 'conv' && view.k === k && view.ur === undefined) view.ur = c.r || 0; var t = l ? l.ts : now(); if (c.r !== t) { c.r = t; save(); } sendRead(k); }
  function sendRead(k) {   // Lesebestätigung an den Absender (nur 1:1)
    if (k.indexOf('g:') === 0 || !me) return;
    var c = DB.c[k]; if (!c) return;
    var l = null; for (var i = c.m.length - 1; i >= 0; i--) if (c.m[i].f !== me.uid) { l = c.m[i]; break; }
    if (!l || c.rs === l.i || (c.r || 0) < l.ts) return;
    post(k, 'r' + me.uid.slice(0, 6), { k: 'read', i: l.i }, function (ok) { if (ok) { c.rs = l.i; save(); } });
  }

  /* ---------- Zustand ---------- */
  var me = null;            // {uid, name}
  var friends = {};         // uid -> {name}
  var pres = {};            // uid -> {o, g, t}
  var client = null, mqttOk = false, brokerIx = 0, fails = 0, curUrl = '';
  var peers = {};           // uid -> WebRTC (nur für Anrufe)
  var reqs = [];            // eingehende Freundschaftsanfragen
  var call = null;          // {fid, state: out|in|on, t0, muted, stream, lost, resume}
  var view = { v: 'list', k: null };
  var open = false;
  var replyTo = null;       // {k, i, n, x}: Nachricht, auf die gerade geantwortet wird
  var selId = null;         // angetippte Nachricht (zeigt Antworten / Kopieren / Löschen)
  var timers = [];

  function online(u) { var p = pres[u]; return !!(p && p.o && now() - p.t < 75000); }
  function nameOf(u) { return friends[u] ? friends[u].name : (knownNames[u] || 'Spieler'); }
  var knownNames = {};
  function groupMembers(g) { return DB.g[g] ? DB.g[g].mem : []; }
  function isMemberOf(g, u) { var m = groupMembers(g); for (var i = 0; i < m.length; i++) if (m[i].u === u) return true; return false; }

  /* ---------- MQTT ---------- */
  function loadMqtt() {
    return new Promise(function (res, rej) {
      if (window.mqtt) return res();
      var s = document.createElement('script'); s.src = MQTT_JS; s.onload = res; s.onerror = rej; document.head.appendChild(s);
    });
  }
  function pub(to, obj) {      // Signale (Anruf): schnell, nicht gespeichert
    if (!client || !mqttOk) return false;
    obj.f = me.uid; obj.n = me.name;
    try { client.publish(T + 'u/' + to, JSON.stringify(obj), { qos: 0 }); return true; } catch (e) { return false; }
  }
  var PERSIST = { msg: 1, ack: 1, read: 1, ginv: 1, gleave: 1 }, fsSent = {};
  function mailPost(to, id, obj, cb) {   // Briefkasten im Firestore: bleibt liegen, bis der Empfänger ihn abholt
    var key = to + '/' + id; if (obj.k === 'msg' && fsSent[key]) { if (cb) cb(true); return; }
    obj.f = me.uid; obj.n = me.name;
    fsr('mail/' + to + '/m/' + encodeURIComponent(id), { m: 'PATCH', b: { fields: { f: sv(me.uid), k: sv(obj.k), p: sv(JSON.stringify(obj)), ts: { timestampValue: new Date().toISOString() } } } }).then(function (r) {
      if (r.ok) { fsSent[key] = 1; if (cb) cb(true); }
    });
  }
  function post(to, id, obj, cb) { // Nachrichten: Firestore-Briefkasten und MQTT (QoS 1, gespeichert); cb(ok) kommt, sobald einer der beiden Server die Nachricht angenommen hat
    var viaMq = false;
    obj.f = me.uid; obj.n = me.name;
    if (PERSIST[obj.k]) mailPost(to, (obj.k === 'msg' ? 'm_' : obj.k === 'ack' ? 'a_' : obj.k === 'read' ? 'r_' : 'x_') + id, JSON.parse(JSON.stringify(obj)), cb);
    if (client && mqttOk) {
      try { client.publish(T + 'm/' + to + '/' + id, JSON.stringify(obj), { qos: 1, retain: true }, function (err) { if (cb) cb(!err); }); viaMq = true; } catch (e) { }
    }
    return viaMq || !!PERSIST[obj.k];
  }
  function clearTopic(topic) { try { client.publish(topic, '', { qos: 1, retain: true }); } catch (e) { } }
  function subPresence() {
    if (!client || !mqttOk) return;
    var ids = {}, u, g;
    for (u in friends) ids[u] = 1;
    for (g in DB.g) DB.g[g].mem.forEach(function (m) { ids[m.u] = 1; });
    delete ids[me.uid];
    Object.keys(ids).forEach(function (u) { client.subscribe(T + 'p/' + u, { qos: 0 }); });
  }
  var lastSwitch = 0;
  function beat() {
    if (!client || !mqttOk) return;
    if (NET.isRelay(curUrl) && NET.d('mq') === true && now() - lastSwitch > 120000) {   // direkte Verbindung geht: vom Relay dorthin wechseln
      lastSwitch = now(); brokerIx = 0; var old = client; client = null; mqttOk = false; try { old.end(true); } catch (e) { } setTimeout(connectMqtt, 300); return;
    }
    var vis = document.visibilityState === 'visible', g = GAME;
    if (vis) { try { LS.setItem('nxs_vis', JSON.stringify({ g: GAME, t: now() })); } catch (e) { } }
    else { var v = jp(LS.getItem('nxs_vis') || 'null', null); if (v && now() - v.t < 40000) return; g = ''; }   // ein sichtbarer Tab meldet das Spiel
    try { client.publish(T + 'p/' + me.uid, JSON.stringify({ o: 1, g: g, t: now() }), { qos: 0, retain: true }); } catch (e) { }
  }
  function connectMqtt() {
    loadMqtt().then(function () {
      if (!me) return;
      var list = NET.mq(DIRECT), url = curUrl = list[brokerIx % list.length];
      client = window.mqtt.connect(url, { clientId: 'nxs' + me.uid.slice(0, 8) + rid(), clean: true, reconnectPeriod: 4000, connectTimeout: 8000, keepalive: 30 });
      var c = client;
      c.on('connect', function () {
        if (c !== client) return;
        mqttOk = true; fails = 0; if (!NET.isRelay(curUrl)) NET.set('mq', true);
        c.subscribe(T + 'u/' + me.uid, { qos: 0 }); c.subscribe(T + 'm/' + me.uid + '/+', { qos: 1 });
        subPresence(); beat(); resumeCall(); flushQueues(); renderBtn(); pullMail();
      });
      c.on('message', function (topic, buf) {
        if (!buf || !buf.length) return;
        var o = jp(String(buf), null); if (!o) return;
        if (topic.indexOf(T + 'p/') === 0) { var u = topic.slice((T + 'p/').length); pres[u] = { o: o.o, g: String(o.g || '').slice(0, 24), t: o.t || 0 }; onPresence(u); return; }
        if (topic === T + 'u/' + me.uid) handle(String(o.f || ''), o);
        else if (topic.indexOf(T + 'm/' + me.uid + '/') === 0) { handle(String(o.f || ''), o, topic); }
      });
      var bad = function () { mqttOk = false; if (c !== client) return; if (++fails >= 3) { fails = 0; brokerIx++; if (!NET.isRelay(curUrl)) NET.set('mq', false); try { c.end(true); } catch (e) { } client = null; setTimeout(connectMqtt, 1000); } renderBtn(); };
      c.on('close', bad); c.on('error', function () { });
    }).catch(function () { setTimeout(connectMqtt, 10000); });
  }

  /* ---------- Nachrichten ---------- */
  function addMsg(k, m, fromOther) {
    var c = conv(k);
    if (c.dl && c.dl[m.i]) return false;
    for (var i = c.m.length - 1; i >= 0 && i > c.m.length - 80; i--) if (c.m[i].i === m.i) return false;
    c.m.push(m); c.m.sort(function (a, b) { return a.ts - b.ts; });
    if (c.m.length > 150) c.m.splice(0, c.m.length - 150);
    save();
    if (fromOther) {
      if (open && view.v === 'conv' && view.k === k && document.visibilityState === 'visible') markRead(k);
      else toast(k, m);
    }
    render();
    return true;
  }
  function handle(from, o, topic, viaFs) {
    if (!from || from === me.uid) { if (topic) clearTopic(topic); return; }
    var fr = !!friends[from], k = o.k;
    if (o.n) knownNames[from] = String(o.n).slice(0, 24);
    if (topic && (+o.ts || 0) && now() - o.ts > 30 * 864e5) { clearTopic(topic); return; }
    if (k === 'msg') {
      var text = String(o.x || '').slice(0, 1000), id = String(o.i || '').slice(0, 24), key = null;
      if (text && id) {
        if (o.g) { if (isMemberOf(o.g, from)) key = 'g:' + o.g; } else if (fr) key = from;
        if (key) { var nm = { i: id, f: from, n: nameOf(from), ts: Math.min(+o.ts || now(), now()), x: text }; if (o.r && typeof o.r === 'object' && o.r.i) nm.r = { i: String(o.r.i).slice(0, 24), n: String(o.r.n || '').slice(0, 24), x: String(o.r.x || '').slice(0, 90) }; addMsg(key, nm, true); }
      }
      if (key && (topic || viaFs)) { post(from, 'a' + id + '_' + me.uid.slice(0, 6), { k: 'ack', i: id }); }
    } else if (k === 'ack') {
      markDelivered(String(o.i || ''), from);
    } else if (k === 'read') {
      if (fr) readUpTo(from, String(o.i || ''));
    } else if (k === 'ginv') {
      if (fr && o.g && Array.isArray(o.mem)) {
        var g = String(o.g).slice(0, 24);
        if (!DB.g[g]) { DB.g[g] = { name: String(o.gn || 'Gruppe').slice(0, 24), mem: o.mem.slice(0, 12).map(function (m) { return { u: String(m.u), n: String(m.n || '').slice(0, 24) }; }) }; save(); subPresence(); toast('g:' + g, { n: 'Neue Gruppe', x: DB.g[g].name }); render(); }
      }
    } else if (k === 'gleave') {
      if (DB.g[o.g] && isMemberOf(o.g, from)) { DB.g[o.g].mem = DB.g[o.g].mem.filter(function (m) { return m.u !== from; }); save(); render(); }
    } else if (fr && call && call.fid === from) {
      if (k === 'cap') onCap(o);
      else if (k === 'sig') onSig(from, o);
      else if (k === 'callok') onCallOk(from);
      else if (k === 'callno') { if (call.state !== 'on') endCall(o.b ? 'Besetzt' : 'Abgelehnt'); }
      else if (k === 'bye') endCall('Aufgelegt');
      else if (k === 'call') onCall(from, o);
    } else if (fr && k === 'call') onCall(from, o);
    if (topic) clearTopic(topic);
  }
  function markDelivered(id, from) {
    for (var k in DB.c) {
      var m = DB.c[k].m;
      for (var i = m.length - 1; i >= 0; i--) if (m[i].i === id && m[i].f === me.uid) {
        if (k.indexOf('g:') === 0) {
          var a = m[i].a || (m[i].a = []); if (a.indexOf(from) < 0) a.push(from);
          if (a.length >= groupMembers(k.slice(2)).length - 1) setS(m[i], 2); else { if (st(m[i]) < 1) m[i].s = 1; save(); render(); }
        } else setS(m[i], 2);
        return;
      }
    }
  }
  function readUpTo(from, id) {
    var c = DB.c[from]; if (!c) return;
    var idx = -1; for (var i = 0; i < c.m.length; i++) if (c.m[i].i === id) { idx = i; break; }
    if (idx < 0) return;
    for (var j = 0; j <= idx; j++) if (c.m[j].f === me.uid) setS(c.m[j], 3);
  }
  var pulling = false, frOk = false, pullT = 0;
  function pullMail() {   // Briefkasten leeren: Nachrichten abholen, einsortieren, vom Server löschen
    if (!me || !frOk || pulling) return; pulling = true; pullT = now();
    fsr('mail/' + me.uid + '/m?pageSize=100').then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      var docs = j && j.documents || [];
      docs.sort(function (a, b) { return String(fv(a, 'ts') || a.createTime).localeCompare(String(fv(b, 'ts') || b.createTime)); });
      docs.forEach(function (d) {
        var o = jp(fv(d, 'p'), null), from = fv(d, 'f');
        if (o && o.k && from && from === o.f && now() - (+o.ts || now()) < 30 * 864e5) { try { handle(from, o, null, true); } catch (e) { } }
      });
      return Promise.all(docs.map(function (d) { return tok().then(function (a) { return a && fetch('https://firestore.googleapis.com/v1/' + d.name + '?key=' + K, { method: 'DELETE', headers: { Authorization: 'Bearer ' + a.idt } }).catch(function () { }); }); }));
    }).catch(function () { }).then(function () { pulling = false; });
  }
  var lastSend = 0;
  function sendText(k, text) {
    text = text.trim().slice(0, 1000); if (!text || now() - lastSend < 250) return; lastSend = now();
    cnt('ev_msg'); var m = { i: rid(), f: me.uid, n: me.name, ts: now(), x: text, s: 0 };
    if (replyTo && replyTo.k === k) m.r = { i: replyTo.i, n: replyTo.n, x: replyTo.x };
    replyTo = null;
    addMsg(k, m, false);
    deliver(k, m);
  }
  function deliver(k, m) {
    if (k.indexOf('g:') === 0) {
      var g = k.slice(2);
      groupMembers(g).forEach(function (mm) { if (mm.u !== me.uid) post(mm.u, m.i, { k: 'msg', g: g, i: m.i, ts: m.ts, x: m.x, r: m.r }, function (ok) { if (ok) setS(m, 1); }); });
    } else post(k, m.i, { k: 'msg', i: m.i, ts: m.ts, x: m.x, r: m.r }, function (ok) { if (ok) setS(m, 1); });
  }
  function flushQueues() {   // noch nicht bestätigte Nachrichten erneut einstellen
    for (var k in DB.c) {
      DB.c[k].m.forEach(function (m) { var s = st(m); if (m.f === me.uid && s < 2 && (s === 0 || now() - m.ts > 15000)) deliver(k, m); });
      sendRead(k);
    }
  }
  function onPresence(u) { renderBtn(); if (open) render(); }

  /* ---------- Text-Anruf: Gesprochenes wird in Text umgewandelt und beim anderen angezeigt ---------- */
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition, recog = null, capQ = 0, capT = 0;
  function capAdd(me_, x, fin, q) {
    if (!call) return; var L = call.cap || (call.cap = []), last = null;
    for (var i = L.length - 1; i >= 0 && i > L.length - 6; i--) if (L[i].me === me_) { if (!L[i].fin) last = L[i]; break; }
    if (last) { last.x = x; last.fin = fin; } else L.push({ me: me_, x: x, fin: fin });
    if (L.length > 60) L.shift();
    if (open) render();
  }
  function onCap(o) {
    var x = String(o.x || '').slice(0, 300); if (!x) return;
    capAdd(false, x, !!o.fin);
  }
  function sendCap(x, fin) { if (call && call.fid) pub(call.fid, { k: 'cap', x: x, fin: fin ? 1 : 0 }); }
  function startSpeech() {
    if (!call || !call.txt || call.muted || recog) return;
    if (!SR) { if (!call.noSR) { call.noSR = 1; flash('Dein Browser kann Sprache nicht in Text umwandeln – du siehst nur, was der andere sagt.'); } return; }
    var r = new SR(); recog = r; r.lang = navigator.language || 'de-DE'; r.continuous = true; r.interimResults = true;
    r.onresult = function (e) {
      var txt = '', fin = false;
      for (var i = e.resultIndex; i < e.results.length; i++) { txt += e.results[i][0].transcript; if (e.results[i].isFinal) fin = true; }
      txt = txt.trim(); if (!txt) return;
      capAdd(true, txt, fin);
      if (fin) { clearTimeout(capT); capT = 0; sendCap(txt, true); }
      else if (!capT) capT = setTimeout(function () { capT = 0; sendCap(txt, false); }, 350);
    };
    r.onerror = function (e) { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { stopSpeech(); if (call) { call.muted = true; render(); } flash('Mikrofon nicht erlaubt'); } };
    r.onend = function () { if (recog === r) { recog = null; if (call && call.txt && !call.muted && call.state === 'on') setTimeout(startSpeech, 250); } };
    try { r.start(); } catch (e) { recog = null; }
  }
  function stopSpeech() { var r = recog; recog = null; clearTimeout(capT); capT = 0; if (r) { try { r.onend = null; r.stop(); } catch (e) { } } }
  function capEl() {
    var el = h('div', { class: 'cap' }), L = call.cap || [];
    if (!L.length) el.append(h('div', { class: 'note', text: SR ? 'Sprich einfach – dein Text erscheint hier und beim anderen. (Die Spracherkennung läuft über den Dienst deines Browsers.)' : 'Hier erscheint, was der andere sagt.' }));
    L.forEach(function (l) { el.append(h('div', { class: 'cl' + (l.me ? ' me' : '') + (l.fin ? '' : ' live') }, h('b', { text: l.me ? 'Du' : nameOf(call.fid) }), h('span', { text: l.x }))); });
    setTimeout(function () { el.scrollTop = el.scrollHeight; }, 0);
    return el;
  }

  /* ---------- WebRTC ---------- */
  function peer(fid) {
    if (peers[fid]) return peers[fid];
    var pc = new RTCPeerConnection({ iceServers: (NET.iceNow ? NET.iceNow() : ICE) });
    var P = { pc: pc, fid: fid, polite: me.uid > fid, making: false, ignore: false, q: [], audio: null };
    peers[fid] = P;
    pc.onicecandidate = function (e) { if (e.candidate) pub(fid, { k: 'sig', c: e.candidate }); };
    pc.onnegotiationneeded = function () {
      P.making = true;
      pc.createOffer().then(function (o) { return pc.setLocalDescription(o); }).then(function () { pub(fid, { k: 'sig', d: pc.localDescription }); }).catch(function () { }).then(function () { P.making = false; });
    };
    pc.ontrack = function (e) {
      unlockAudio(); P.audio = AUD;
      AUD.removeAttribute('src'); AUD.srcObject = e.streams[0] || new MediaStream([e.track]);
      var pl = AUD.play(); if (pl && pl.catch) pl.catch(function () { if (call) { call.needTap = true; render(); } });
    };
    pc.onconnectionstatechange = function () {
      var s = pc.connectionState;
      if (s === 'failed' || s === 'closed') { dropPeer(fid); if (call && call.fid === fid && call.state === 'on') lostCall(); }
      else if (s === 'disconnected') { if (call && call.fid === fid && call.state === 'on') lostCall(); }
      else if (s === 'connected' && call && call.fid === fid) { call.lost = 0; call.conn = 1; if (!call.t0) call.t0 = now(); render(); }
    };
    return P;
  }
  function dropPeer(fid) { var P = peers[fid]; if (!P) return; delete peers[fid]; try { P.pc.close(); } catch (e) { } if (P.audio) { try { P.audio.srcObject = null; } catch (e) { } } }
  function onSig(fid, o) {
    if (!window.RTCPeerConnection) return;
    var P = peer(fid), pc = P.pc;
    function flushQ() { var q = P.q; P.q = []; q.forEach(function (c) { pc.addIceCandidate(c).catch(function () { }); }); }
    if (o.d) {
      var col = o.d.type === 'offer' && (P.making || pc.signalingState !== 'stable');
      P.ignore = !P.polite && col; if (P.ignore) return;
      pc.setRemoteDescription(o.d).then(function () {
        flushQ();
        if (o.d.type === 'offer') return pc.createAnswer().then(function (an) { return pc.setLocalDescription(an); }).then(function () { pub(fid, { k: 'sig', d: pc.localDescription }); });
      }).catch(function () { });
    } else if (o.c) {
      if (!pc.remoteDescription) P.q.push(o.c); else pc.addIceCandidate(o.c).catch(function () { });
    }
  }

  /* ---------- Anruf ---------- */
  var AUD = null;
  function unlockAudio() {      // muss in einem Klick passieren (Safari/iOS)
    try {
      if (!AUD) { AUD = document.createElement('audio'); AUD.setAttribute('playsinline', ''); AUD.autoplay = true; root.appendChild(AUD); }
      if (!AUD.srcObject) { AUD.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='; var p = AUD.play(); if (p && p.catch) p.catch(function () { }); }
      ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume();
    } catch (e) { }
  }
  var ringT = 0, ac = null, ringI = 0;
  function ringStart() {
    ringStop();
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      var beep = function () { var o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine'; o.frequency.value = 520; g.gain.value = 0.05; o.connect(g); g.connect(ac.destination); o.start(); setTimeout(function () { o.frequency.value = 660; }, 180); setTimeout(function () { try { o.stop(); } catch (e) { } }, 380); };
      beep(); ringI = setInterval(beep, 1800);
    } catch (e) { }
  }
  function ringStop() { clearInterval(ringI); ringI = 0; }
  function mic() {
    if (call && call.stream) return Promise.resolve(call.stream);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return Promise.reject();
    return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false }).then(function (s) { if (call) call.stream = s; return s; });
  }
  function attachMic(fid) {
    return mic().then(function (s) {
      var P = peer(fid);
      s.getTracks().forEach(function (t) { if (!P.pc.getSenders().some(function (x) { return x.track === t; })) P.pc.addTrack(t, s); });
    });
  }
  function startCall(fid, txt) {
    if (call) return;
    unlockAudio();
    if (!online(fid)) { flash('Der Freund ist nicht online.'); return; }
    if (!txt && !window.RTCPeerConnection) { flash('Dein Browser unterstützt keine Anrufe.'); return; }
    cnt(txt ? 'ev_tcall' : 'ev_call'); call = { fid: fid, state: 'out', t0: 0, muted: false, txt: !!txt };
    pub(fid, txt ? { k: 'call', t: 1 } : { k: 'call' });
    clearTimeout(ringT); ringT = setTimeout(function () { if (call && call.state === 'out') { pub(fid, { k: 'bye' }); endCall('Keine Antwort', true); } }, 40000);
    render(); renderBtn();
  }
  function onCall(from, o) {
    if (call) {
      if (call.fid === from && o.r && (call.state === 'on' || call.resume)) {
        if (call.resume && me.uid > from) return;           // der mit der kleineren Kennung nimmt an
        dropPeer(from); call.state = 'on'; call.lost = 0; call.t0 = call.t0 || now(); acceptNow(from); return;
      }
      pub(from, { k: 'callno', b: 1 }); return;
    }
    if (o.r) { var s = jp(SS.getItem('nxs_call') || 'null', null); if (s && s.fid === from && now() - s.t < 30000) { call = { fid: from, state: 'on', t0: s.t0 || now(), muted: false }; acceptNow(from); return; } return; }
    if (document.visibilityState !== 'visible') return;
    call = { fid: from, state: 'in', t0: 0, muted: false, txt: !!o.t };
    ringStart(); clearTimeout(ringT); ringT = setTimeout(function () { if (call && call.state === 'in') endCall('Verpasst', false); }, 40000);
    render(); renderBtn();
  }
  function acceptNow(fid) {
    if (call && call.txt) { call.conn = true; startSpeech(); pub(fid, { k: 'callok', t: 1 }); render(); renderBtn(); return; }
    attachMic(fid).then(function () { pub(fid, { k: 'callok' }); render(); renderBtn(); }).catch(function () { pub(fid, { k: 'callno' }); endCall('Mikrofon nicht erlaubt', false); });
  }
  function acceptCall() { if (!call || call.state !== 'in') return; unlockAudio(); ringStop(); clearTimeout(ringT); call.state = 'on'; call.t0 = now(); acceptNow(call.fid); render(); renderBtn(); }
  function declineCall() { if (!call) return; pub(call.fid, { k: 'callno' }); endCall('', false); }
  function onCallOk(fid) {
    if (!call || call.fid !== fid) return;
    clearTimeout(ringT); call.state = 'on'; call.lost = 0; call.t0 = call.t0 || now();
    if (call.txt) { call.conn = true; startSpeech(); render(); renderBtn(); return; }
    attachMic(fid).then(function () { render(); renderBtn(); }).catch(function () { pub(fid, { k: 'bye' }); endCall('Mikrofon nicht erlaubt', false); });
  }
  function lostCall() {
    if (!call || call.lost) return; call.lost = now(); render();
    setTimeout(function () { if (call && call.lost && now() - call.lost >= 19000) endCall('Verbindung verloren', false); }, 20000);
  }
  function hangup() { if (!call) return; pub(call.fid, { k: 'bye' }); endCall('', false); }
  function endCall(msg, remote) {
    if (!call) return;
    var fid = call.fid, P = peers[fid];
    ringStop(); clearTimeout(ringT); stopSpeech();
    if (call.stream) call.stream.getTracks().forEach(function (t) { t.stop(); });
    if (P) { try { P.pc.getSenders().forEach(function (s) { if (s.track) P.pc.removeTrack(s); }); } catch (e) { } if (P.audio) P.audio.srcObject = null; }
    SS.removeItem('nxs_call');
    call = null;
    if (msg) flash(msg + (msg === 'Aufgelegt' ? '' : ''));
    render(); renderBtn();
  }
  function toggleMute() { if (call && call.txt) { call.muted = !call.muted; if (call.muted) stopSpeech(); else startSpeech(); render(); return; } if (!call || !call.stream) return; call.muted = !call.muted; call.stream.getAudioTracks().forEach(function (t) { t.enabled = !call.muted; }); render(); }
  function resumeCall() {
    if (call) return;
    var s = jp(SS.getItem('nxs_call') || 'null', null);
    if (!s || !friends[s.fid] || now() - s.t > 8000) return;
    call = { fid: s.fid, state: 'out', t0: s.t0 || 0, muted: false, resume: 1 };
    pub(s.fid, { k: 'call', r: 1 });
    clearTimeout(ringT); ringT = setTimeout(function () { if (call && call.state === 'out') endCall('Anruf beendet', false); }, 15000);
    render(); renderBtn();
  }
  function callBeat() { if (call && call.state === 'on' && !call.txt) { try { SS.setItem('nxs_call', JSON.stringify({ fid: call.fid, t: now(), t0: call.t0 })); } catch (e) { } } if (call) tickCall(); }

  /* ---------- Oberfläche (Shadow DOM) ---------- */
  var host, root, btn, badge, panel, toastEl, bar, posS = jp(LS.getItem('nxs_chat_pos') || 'null', null) || { s: 'r', y: 0.55 };
  var CSS = ':host{all:initial;--bg:#eceae6;--dbg:#fff;--fg:#161719;--mute:#5b5e63;--soft:#dedbd5;--c1:#c4763c;--c2:#d98a4b;--drop:#d6d3ce;--ora:#c9661f;--on:#4f8a5b}@media(prefers-color-scheme:dark){:host{--bg:#121315;--dbg:#000;--fg:#efeeeb;--mute:#9da0a6;--soft:#222428;--drop:#2d2f34;--ora:#e8904a;--on:var(--on)}}*{box-sizing:border-box;font-family:Barlow,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;-webkit-tap-highlight-color:transparent}' +
    '#b{position:fixed;width:34px;height:76px;color:var(--ora);display:flex;align-items:center;justify-content:center;cursor:pointer;touch-action:none;user-select:none;z-index:2;outline:none;transition:scale .4s cubic-bezier(.34,1.56,.64,1)}' +
    '#b>svg.liq{position:absolute;inset:0;width:34px;height:76px;overflow:visible;fill:var(--drop);filter:drop-shadow(0 2px 5px rgba(0,0,0,.22));transition:fill .25s}#b.l>svg.liq{transform:scaleX(-1)}' +
    '#b>svg:not(.liq){position:relative;margin-left:8px}#b.l>svg:not(.liq){margin:0 8px 0 0}#b:hover{scale:1.08 1}#b:active{scale:.94 1.04}#b:hover>svg.liq{filter:drop-shadow(0 2px 8px rgba(0,0,0,.3))}#b:focus-visible>svg.liq{stroke:var(--fg);stroke-width:2}' +
    '#b.free{width:46px;height:46px;border-radius:50%;background:var(--drop);box-shadow:0 8px 20px rgba(0,0,0,.3)}#b.free>svg.liq{display:none}#b.free>svg:not(.liq){margin:0}#b.c>svg.liq{fill:#6fae7d}' +
    '#b.snap{transition:left .45s cubic-bezier(.34,1.56,.64,1),top .45s cubic-bezier(.34,1.56,.64,1),scale .4s cubic-bezier(.34,1.56,.64,1)}#p.on~#b{visibility:hidden}' +
    '#n{position:absolute;top:8px;left:0;min-width:16px;height:16px;border-radius:8px;background:var(--c2);color:#161719;font-size:10px;line-height:16px;text-align:center;padding:0 4px;display:none}' +
    '#p{position:fixed;background:var(--bg);color:var(--fg);border:1px solid var(--soft);border-radius:16px;box-shadow:0 10px 32px rgba(0,0,0,.28);display:none;flex-direction:column;overflow:hidden;z-index:1;font-size:14px}' +
    '#b::after{content:"";position:absolute;top:-12px;bottom:-12px;left:-18px;right:0}#b.l::after{left:0;right:-18px}#b.free::after{inset:-10px}' +
    '#p.full>*{zoom:1.22}' +
    '#p.full{border:0;border-radius:0;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);box-sizing:border-box}#b.l #n{left:auto;right:0}#p.on{display:flex}#p{transition:box-shadow .3s}' +
    '.hd{display:flex;align-items:center;gap:6px;padding:8px 10px;border-bottom:1px solid var(--soft);min-height:44px}.hd b{flex:1;font-family:Barlow Condensed,Barlow,sans-serif;font-size:19px;letter-spacing:.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.hd small{display:block;font-weight:400;color:var(--mute);font-size:11px}' +
    'button{background:none;border:0;color:inherit;cursor:pointer;padding:6px;border-radius:8px;display:inline-flex;align-items:center;gap:6px;font-size:13px}button:hover{background:var(--soft)}button{font-weight:500}' +
    '.tabs{display:flex;border-bottom:1px solid var(--soft)}.tabs button{flex:1;justify-content:center;border-radius:0;padding:9px;color:var(--mute)}.tabs button.a{color:var(--fg);box-shadow:inset 0 -2px var(--fg)}' +
    '.bd{flex:1;overflow:auto;min-height:0}.row{display:flex;align-items:center;gap:10px;padding:9px 12px;cursor:pointer}.row:hover{background:var(--soft)}' +
    '.av{width:34px;height:34px;border-radius:50%;background:var(--soft);display:flex;align-items:center;justify-content:center;font-weight:600;position:relative;flex:none}.av i{position:absolute;right:-1px;bottom:-1px;width:10px;height:10px;border-radius:50%;background:var(--on);border:2px solid var(--bg)}' +
    '.mid{flex:1;min-width:0}.mid b{display:block;font-weight:600;font-family:Barlow Condensed,Barlow,sans-serif;font-size:16px;letter-spacing:.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.mid small{display:block;color:var(--mute);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:12px}' +
    '.ub{background:var(--c2);color:#161719;border-radius:9px;font-size:11px;padding:1px 6px}.sec{padding:10px 12px 2px;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.1em;color:var(--mute)}' +
    '.msgs{padding:10px;display:flex;flex-direction:column;gap:6px}.m{max-width:82%;padding:6px 10px;border-radius:12px;background:var(--soft);word-wrap:break-word;overflow-wrap:anywhere;white-space:pre-wrap;line-height:1.35}.m.me{align-self:flex-end;background:var(--fg);color:var(--bg)}.m.me small{color:var(--bg)}.m small{display:block;font-size:10px;color:var(--mute);margin-bottom:1px}.m.q{opacity:.6}' +
    '.m .tx a{color:inherit;text-decoration:underline}.m .mt{display:block;text-align:right;font-size:10px;opacity:.65;margin-top:2px;line-height:1.2}.m .mt .tk{margin-left:4px;opacity:.9}.m.sel{outline:2px solid var(--c1);outline-offset:1px}.m.hl{animation:nxhl 1.4s}@keyframes nxhl{0%,60%{outline:2px solid var(--c2);outline-offset:2px}100%{outline:2px solid transparent}}' +
    '.m{cursor:pointer}.qt{border-left:3px solid var(--c2);padding:2px 8px;margin:0 0 4px;border-radius:4px;background:rgba(127,127,127,.16);font-size:12px;line-height:1.3;overflow:hidden;min-width:0}.qt b{display:block;font-size:11px}.qt span{display:block;opacity:.8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.act{display:flex;gap:6px;margin:-2px 0 2px}.act.me{align-self:flex-end}.act button{border:1px solid var(--soft);background:var(--bg);color:var(--fg);border-radius:999px;padding:3px 10px;font:inherit;font-size:12px;cursor:pointer}.act button:hover{border-color:var(--mute)}' +
    '.dsep,.newsep{display:flex;justify-content:center;margin:6px 0 2px}.dsep span{background:var(--soft);color:var(--mute);font-size:11px;padding:2px 10px;border-radius:999px}.newsep{border-top:1px solid var(--c2);margin-top:10px;position:relative}.newsep span{position:relative;top:-9px;background:var(--bg);color:var(--c2);font-size:11px;padding:0 8px}' +
    '.rb{display:flex;align-items:center;gap:6px;padding:6px 8px 0;border-top:1px solid var(--soft)}.rb .qt{flex:1;margin:0}.rb button{border:0;background:transparent;color:var(--mute);cursor:pointer;padding:4px}.tm{font-size:11px;color:var(--mute);align-self:flex-start;margin:2px 6px 0 0}' +
    '.in textarea{flex:1;min-width:0;background:var(--soft);border:1px solid var(--soft);border-radius:8px;color:var(--fg);padding:8px 12px;font:inherit;font-size:16px;line-height:1.3;outline:0;resize:none;max-height:110px;display:block}.in textarea:focus{border-color:var(--c1)}.in{align-items:flex-end}' +
    '.in{display:flex;gap:6px;padding:8px;border-top:1px solid var(--soft)}.in input{flex:1;min-width:0;background:var(--soft);border:1px solid var(--soft);border-radius:18px;color:var(--fg);padding:8px 12px;font-size:16px;outline:0}.in input:focus{border-color:var(--c1)}.in input{border-radius:8px}' +
    '.go{background:var(--fg);color:var(--bg);font-weight:600;justify-content:center;border-radius:6px}.go:hover{background:var(--fg);opacity:.85}.red{background:#b4513a;color:#fff}.red:hover{background:#c4604a}' +
    '.cb{display:flex;align-items:center;gap:6px;padding:8px 12px;background:var(--soft)}.cb.ring{box-shadow:inset 3px 0 var(--c2)}.cb.live{box-shadow:inset 3px 0 var(--on)}.cb .mid b{font-size:15px}.tools{display:flex;gap:6px;padding:8px 10px;border-bottom:1px solid var(--soft)}.tools button{border:1px solid var(--soft)}.tk{font-size:10px;color:var(--mute);margin-left:6px}.tk.r{opacity:1;font-weight:700}.tk.w{opacity:1;color:var(--c2);font-weight:700}.stl{align-self:flex-end;font-size:11px;color:var(--mute);margin:-3px 4px 2px;text-align:right}.m.me .tk{color:var(--bg);opacity:.45}.m.me .tk.r{opacity:1;font-weight:700}.m.me .tk.w{opacity:1}.note{font-size:12px;color:var(--mute);line-height:1.4}.empty{padding:22px 16px;text-align:center;color:var(--mute);line-height:1.5}.empty a{color:var(--c1)}' +
    '.call{padding:16px;text-align:center}.call h3{margin:8px 0 2px;font-size:17px}.call p{margin:0 0 14px;color:var(--mute)}.acts{display:flex;gap:10px;justify-content:center}.acts button{padding:10px 14px;border-radius:22px}' +
    '.fld{padding:10px 12px;display:flex;flex-direction:column;gap:8px}.fld input[type=text]{background:var(--soft);border:1px solid var(--soft);border-radius:8px;color:var(--fg);padding:8px 10px;font-size:16px}.chk{display:flex;gap:8px;align-items:center;padding:4px 0}' +
    '#t{position:fixed;max-width:240px;background:var(--bg);color:var(--fg);border:1px solid var(--soft);border-radius:10px;padding:7px 10px;font-size:13px;box-shadow:0 4px 16px rgba(0,0,0,.45);display:none;cursor:pointer;z-index:3}#t b{display:block;font-size:12px;color:var(--mute)}#t span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '#cb{position:fixed;background:var(--bg);color:var(--fg);border:1px solid var(--on);border-radius:20px;padding:4px 6px 4px 12px;font-size:13px;display:none;align-items:center;gap:6px;box-shadow:0 4px 16px rgba(0,0,0,.45);z-index:3}#cb.in2{border-color:var(--c1)}#cb button{padding:6px 10px;border-radius:16px}' +
    '.tabs button.a{color:var(--fg)}.atts{display:flex;gap:6px;flex-wrap:wrap}.atts button{border:1px solid var(--soft);padding:7px 10px}.fld textarea{background:var(--soft);border:1px solid var(--soft);border-radius:8px;color:var(--fg);padding:8px 10px;font-size:16px;resize:vertical;min-height:90px}.thumbs{display:flex;gap:6px;flex-wrap:wrap}.th{position:relative;width:82px;height:62px;border-radius:8px;overflow:hidden;background:var(--soft)}.th img,.th video{width:100%;height:100%;object-fit:cover}.th button{position:absolute;top:2px;right:2px;width:20px;height:20px;padding:0;border-radius:50%;background:var(--bg);justify-content:center}.th button svg{width:12px;height:12px}#rc{position:fixed;left:50%;bottom:14px;transform:translateX(-50%);background:var(--bg);color:var(--fg);border:1px solid var(--c2);border-radius:20px;padding:4px 6px 4px 12px;display:flex;align-items:center;gap:8px;font-size:13px;box-shadow:0 4px 16px rgba(0,0,0,.45);z-index:3}#rc i{width:9px;height:9px;border-radius:50%;background:#d33}#rc button{padding:6px 10px;border-radius:16px;background:var(--fg);color:var(--bg)}' +
    '.cbs{display:flex;gap:2px}.cap{flex:none;height:150px;overflow:auto;padding:8px 12px;border-bottom:1px solid var(--soft);display:flex;flex-direction:column;gap:5px}.cl{font-size:14px;line-height:1.35}.cl b{font-size:11px;color:var(--mute);display:block}.cl.me{text-align:right}.cl.live span{opacity:.55}';

  /* In Spielen nur zeigen, wenn ein Start-/Pausenmenü offen ist (abschaltbar im Profil). */
  var gated = !/\/HUB(\/|$)/i.test(location.pathname), sawMenu = false, gateT0 = Date.now(), shown = true;
  var MENU = /pause|menu|start|title|lobby|overlay|screen|setting|game-?over|result|home|modal|dialog|popup/i, NOMENU = /pad|hud|touch|control|joystick|vignette|damage|fade|flash|crosshair|nxs/i;
  function visibleMenu(e) {
    var s = getComputedStyle(e); if (s.display === 'none' || s.visibility !== 'visible') return false;
    var r = e.getBoundingClientRect(), w = Math.min(r.right, innerWidth) - Math.max(r.left, 0), ht = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
    if (w <= 0 || ht <= 0 || w * ht < innerWidth * innerHeight * 0.18) return false;
    for (var n = e; n && n.nodeType === 1; n = n.parentElement) if (+getComputedStyle(n).opacity < 0.1) return false;
    /* mindestens ein sichtbarer, klickbarer Knopf (Container selbst dürfen pointer-events:none haben) */
    return [].some.call(e.querySelectorAll('button,input,select,a[href],[role=button],.btn'), function (k) { var c = getComputedStyle(k); return c.visibility === 'visible' && c.pointerEvents !== 'none' && k.getClientRects().length > 0; });
  }
  function menuOpen() {
    var all = document.querySelectorAll('div,section,dialog,main,aside,nav');
    for (var i = 0; i < all.length && i < 3000; i++) {
      var e = all[i], name = e.id + ' ' + (typeof e.className === 'string' ? e.className : '');
      if (e.tagName !== 'DIALOG' && (!MENU.test(name) || NOMENU.test(name))) continue;
      if (visibleMenu(e)) return true;
    }
    return false;
  }
  function gate() {
    var mode = 'pause'; try { mode = LS.getItem('nxs_chat_mode') || 'pause'; } catch (e) { }
    var m = !gated || mode === 'always' || !!call;
    if (!m) { m = menuOpen(); if (m) sawMenu = true; else if (!sawMenu && Date.now() - gateT0 > 10000) m = true; /* Spiel ohne erkennbares Menü */ }
    if (m === shown) return; shown = m;
    btn.style.display = m ? '' : 'none';
    if (!m) { toastEl.style.display = 'none'; if (open) toggle(false); }
  }

  function mount() {
    if (!document.querySelector('link[href*="family=Barlow"]')) { var fl = document.createElement('link'); fl.rel = 'stylesheet'; fl.href = 'https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;600&family=Barlow+Condensed:wght@700&display=swap'; document.head.appendChild(fl); }
    host = document.createElement('div'); host.id = 'nxs-chat-host';
    host.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;z-index:2147483000';
    root = host.attachShadow({ mode: 'open' });
    root.appendChild(h('style', { text: CSS }));
    badge = h('span', { id: 'n' });
    btn = h('div', { id: 'b', role: 'button', 'aria-label': 'NxS Chat und Feedback', tabindex: '0' }, icon('chat'), badge);
    panel = h('div', { id: 'p' });
    toastEl = h('div', { id: 't' });
    bar = h('div', { id: 'cb' });
    var NS = 'http://www.w3.org/2000/svg', liq = document.createElementNS(NS, 'svg'), drop = document.createElementNS(NS, 'path');
    liq.setAttribute('class', 'liq'); liq.setAttribute('viewBox', '0 0 34 76'); liq.setAttribute('aria-hidden', 'true');
    drop.setAttribute('d', 'M34 0C34 18 4 17 4 38C4 59 34 58 34 76Z'); liq.appendChild(drop); btn.insertBefore(liq, btn.firstChild);
    root.append(panel, btn, toastEl, bar);
    root.addEventListener('keydown', function (e) { if (e.key === 'Escape' && open) toggle(false); });
    ['keydown', 'keyup', 'keypress', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchend', 'wheel', 'contextmenu', 'dblclick'].forEach(function (ev) { host.addEventListener(ev, function (e) { e.stopPropagation(); }, { passive: true }); });
    (document.body || document.documentElement).appendChild(host);
    drag();
    place();
    addEventListener('resize', place);
    if (gated) { gate(); setInterval(gate, 350); }
  }
  var full = false; try { full = LS.getItem('nxs_chat_full') === '1'; } catch (e) { }
  function toggleFull() {
    stopMorph();
    var a = panel.getBoundingClientRect();
    full = !full; try { LS.setItem('nxs_chat_full', full ? '1' : '0'); } catch (e) { }
    place(); render();
    if (!panel.animate || (window.matchMedia && matchMedia('(prefers-reduced-motion:reduce)').matches)) return;
    var b = panel.getBoundingClientRect(), px = function (r) { return { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', borderRadius: r.width >= innerWidth ? '0px' : '16px' }; };
    panel.animate([px(a), px(b)], { duration: 480, easing: 'cubic-bezier(.32,.72,0,1)' });
  }
  var BS = 34, BH = 76;   // Breite und Höhe des Tropfens am Rand
  function place() {
    var W = innerWidth, H = innerHeight, y = clamp(posS.y * H, 8, H - BH - 8), x = posS.s === 'l' ? 0 : W - BS;
    btn.classList.toggle('l', posS.s === 'l');
    btn.style.left = x + 'px'; btn.style.top = y + 'px';
    var M = W < 520 ? 14 : 22;   // Abstand des Fensters zum Rand
    var pw = full ? W : Math.min(340, W - 2 * M), ph = full ? H : Math.min(470, H - 2 * M);
    panel.classList.toggle('full', full);
    panel.style.width = pw + 'px'; panel.style.height = ph + 'px';
    panel.style.left = (full ? 0 : posS.s === 'l' ? M : W - pw - M) + 'px';   // der Knopf wird selbst zum Fenster
    panel.style.top = (full ? 0 : clamp(y + BH / 2 - ph / 2, M, H - ph - M)) + 'px';
    var cbx = posS.s === 'l' ? x : null;
    bar.style.top = clamp(y + BH + 6, 8, H - 44) + 'px';
    if (posS.s === 'l') { bar.style.left = '6px'; bar.style.right = 'auto'; } else { bar.style.right = '6px'; bar.style.left = 'auto'; }
    toastEl.style.top = clamp(y + 16, 8, H - 60) + 'px';
    if (posS.s === 'l') { toastEl.style.left = (x + BS + 8) + 'px'; toastEl.style.right = 'auto'; } else { toastEl.style.right = (W - x + 8) + 'px'; toastEl.style.left = 'auto'; }
  }
  function drag() {
    var sx, sy, ox, oy, moved, id;
    btn.addEventListener('pointerdown', function (e) { id = e.pointerId; sx = e.clientX; sy = e.clientY; var r = btn.getBoundingClientRect(); ox = r.left; oy = r.top; moved = false; btn.classList.remove('snap'); try { btn.setPointerCapture(id); } catch (x) { } });
    btn.addEventListener('pointermove', function (e) {
      if (id == null) return; var dx = e.clientX - sx, dy = e.clientY - sy;
      if (!moved && Math.hypot(dx, dy) < 6) return; if (!moved) { moved = true; btn.classList.add('free'); ox = sx - 23; oy = sy - 23; }
      btn.style.left = clamp(ox + dx, 0, innerWidth - 46) + 'px'; btn.style.top = clamp(oy + dy, 0, innerHeight - 46) + 'px';
    });
    function end(e) {
      if (id == null) return; id = null;
      if (moved) { var r = btn.getBoundingClientRect(); posS = { s: r.left + r.width / 2 < innerWidth / 2 ? 'l' : 'r', y: clamp((r.top - 15) / innerHeight, 0.02, 0.88) }; try { LS.setItem('nxs_chat_pos', JSON.stringify(posS)); } catch (x) { } btn.classList.add('snap'); btn.classList.remove('free'); place(); setTimeout(function () { btn.classList.remove('snap'); }, 500); }
      else toggle();
    }
    btn.addEventListener('pointerup', end); btn.addEventListener('pointercancel', function () { id = null; btn.classList.remove('free'); place(); });
    btn.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
  }
  function toggle(v) {
    open = v == null ? !open : v;
    btn.classList.toggle('on', open);
    toastEl.style.display = 'none';
    if (open) { cnt('ev_chat'); place(); refreshFriends(); if (view.v === 'conv') markRead(view.k); }
    render(); renderBtn();
    morph(open);
  }
  /* FLIP-Morph: das Fenster wächst aus dem Knopf heraus und zieht sich wieder in ihn zurück.
     Es wird beschnitten statt skaliert, damit Schrift und Ecken nie verzerren. Mitten drin umkehrbar. */
  var mo = null;
  function stopMorph() {
    if (!mo) return;
    mo.a.forEach(function (x) { x.onfinish = null; x.cancel(); }); mo = null;
    panel.style.boxShadow = panel.style.pointerEvents = '';
  }
  function morph(show) {
    var still = !panel.animate || !shown || (window.matchMedia && matchMedia('(prefers-reduced-motion:reduce)').matches);
    if (still) { stopMorph(); panel.classList.toggle('on', show); return; }
    panel.style.pointerEvents = show ? '' : 'none';
    if (mo) { mo.show = show; mo.a.forEach(function (x) { x.playbackRate = show ? 1 : -1.3; x.play(); }); return; }
    if (show === panel.classList.contains('on')) return;
    panel.classList.add('on');
    var p = panel.getBoundingClientRect(), bx = parseFloat(btn.style.left), by = parseFloat(btn.style.top);
    var left = bx + BS / 2 < p.left + p.width / 2;   // Seite des Fensters, auf der der Knopf sitzt
    var il = left ? 0 : p.width - BS, it = clamp(by - p.top, 0, p.height - BH);
    var o = { duration: 760, easing: 'linear', fill: 'both' };
    panel.style.boxShadow = 'none';
    var drop = getComputedStyle(host).getPropertyValue('--drop').trim() || '#d6d3ce';
    var round = left ? '0px 38px 38px 0px' : '38px 0px 0px 38px';
    var bg = getComputedStyle(panel).backgroundColor, end = full ? '0px' : '16px';
    // Zwischenschritt: der Tropfen löst sich vom Rand und wird eine runde Perle, erst dann geht das Fenster auf
    var D = 58, cl = clamp((left ? 20 : innerWidth - 20 - D) - p.left, 0, p.width - D), ct = clamp(by + BH / 2 - D / 2 - p.top, 0, p.height - D);
    var cut = function (t, l, w, ht, r) { return 'inset(' + t + 'px ' + (p.width - l - w) + 'px ' + (p.height - t - ht) + 'px ' + l + 'px round ' + r + ')'; };
    var a = [panel.animate([
      { transform: 'translate(' + (bx - p.left - il) + 'px,' + (by - p.top - it) + 'px)', backgroundColor: drop, borderColor: drop, clipPath: cut(it, il, BS, BH, round), easing: 'cubic-bezier(.4,0,.2,1)' },
      { offset: 0.34, transform: 'translate(0px,0px)', backgroundColor: drop, borderColor: drop, clipPath: cut(ct, cl, D, D, '29px 29px 29px 29px'), easing: 'cubic-bezier(.45,0,.15,1)' },
      { offset: 0.75, backgroundColor: bg },
      { transform: 'translate(0px,0px)', backgroundColor: bg, clipPath: cut(0, 0, p.width, p.height, end + ' ' + end + ' ' + end + ' ' + end) }], o)];
    [].forEach.call(panel.children, function (c) {
      a.push(c.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 0, transform: 'translateY(10px)', offset: 0.46 }, { opacity: 1, transform: 'none', offset: 0.9 }, { opacity: 1, transform: 'none' }], o));
    });
    mo = { a: a, show: show };
    a[0].onfinish = function () { var s = mo.show; stopMorph(); if (!s) panel.classList.remove('on'); };
    if (!show) { panel.style.pointerEvents = 'none'; a.forEach(function (x) { x.currentTime = o.duration; x.playbackRate = -1.3; x.play(); }); }
  }
  var toastT = 0;
  function toast(k, m) {
    if (open || !shown) return;
    var title = k.indexOf('g:') === 0 ? (DB.g[k.slice(2)] ? DB.g[k.slice(2)].name : 'Gruppe') + ' · ' + (m.n || '') : (m.n || nameOf(k));
    toastEl.textContent = ''; toastEl.append(h('b', { text: title }), h('span', { text: String(m.x || '') }));
    toastEl.style.display = 'block'; toastEl.onclick = function () { view = { v: 'conv', k: k }; toggle(true); };
    clearTimeout(toastT); toastT = setTimeout(function () { toastEl.style.display = 'none'; }, 5000);
    renderBtn();
  }
  function flash(text) { toastEl.textContent = ''; toastEl.append(h('span', { text: text })); toastEl.style.display = 'block'; toastEl.onclick = function () { toastEl.style.display = 'none'; }; clearTimeout(toastT); toastT = setTimeout(function () { toastEl.style.display = 'none'; }, 4000); }
  function fmt(ms) { var s = Math.floor(ms / 1000), m = Math.floor(s / 60); s %= 60; return m + ':' + (s < 10 ? '0' : '') + s; }
  function reqCount() { return reqs.length; }
  function callInfo() {
    var nm = nameOf(call.fid);
    var st = call.state === 'in' ? nm + (call.txt ? ' ruft per Text an' : ' ruft an') : call.state === 'out' ? 'Rufe ' + nm + ' …' : nm + (call.txt ? ' · Text · ' + fmt(call.t0 ? now() - call.t0 : 0) : call.lost ? ' · Verbindung …' : !call.conn ? ' · verbinde …' : ' · ' + fmt(call.t0 ? now() - call.t0 : 0));
    var acts = [];
    if (call.state === 'in') acts.push(h('button', { class: 'go', onclick: acceptCall }, icon('phone'), 'Annehmen'), h('button', { class: 'red', onclick: declineCall, title: 'Ablehnen' }, icon('hang')));
    else { if (call.state === 'on') acts.push(h('button', { onclick: toggleMute, title: 'Stumm' }, icon(call.muted ? 'micoff' : 'mic'))); acts.push(h('button', { class: 'red', onclick: hangup, title: 'Auflegen' }, icon('hang'))); }
    return { st: st, acts: acts };
  }
  function callBanner() {
    var c = callInfo(), el = h('div', { class: 'cb ' + (call.state === 'in' ? 'ring' : 'live') }, h('div', { class: 'mid' }, h('b', { text: c.st })));
    if (call.needTap) el.append(h('button', { onclick: function () { var P = peers[call.fid]; if (P && P.audio) P.audio.play().then(function () { call.needTap = false; render(); }).catch(function () { }); }, text: 'Ton an' }));
    c.acts.forEach(function (a) { el.append(a); });
    return el;
  }
  function renderBtn() {
    var n = totalUnread() + reqCount();
    badge.textContent = n > 9 ? '9+' : n; badge.style.display = n ? 'block' : 'none';
    btn.classList.toggle('u', n > 0); btn.classList.toggle('c', !!(call && call.state === 'on'));
    bar.textContent = '';
    if (call && !open) {
      var c = callInfo();
      bar.style.display = 'flex'; bar.className = call.state === 'in' ? 'in2' : '';
      bar.append(h('span', { text: c.st })); c.acts.forEach(function (a) { bar.append(a); });
    } else bar.style.display = 'none';
  }
  function tickCall() {
    renderBtn();
    if (!open || !call) return;
    var old = panel.querySelector('.cb'); if (old) old.replaceWith(callBanner());
  }
  function av(u, isG) { var a = h('div', { class: 'av', text: (isG ? '#' : (nameOf(u)[0] || '?')).toUpperCase() }); if (!isG && online(u)) a.appendChild(h('i')); return a; }
  function fsButton() {
    var b = h('button', { onclick: toggleFull, 'aria-label': full ? 'Vollbild verlassen' : 'Vollbild', title: full ? 'Vollbild verlassen' : 'Vollbild' });
    b.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + (full ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5') + '"/></svg>';
    return b;
  }
  function header(title, sub, left, right) { return h('div', { class: 'hd' }, left || null, h('b', {}, title, sub ? h('small', { text: sub }) : null), right || null, fsButton(), h('button', { onclick: function () { toggle(false); }, 'aria-label': 'Schließen' }, icon('x'))); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtT(ts) { var d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function dayKey(ts) { var d = new Date(ts); return d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate(); }
  function dayLabel(ts) {
    var d = new Date(ts), n = new Date(), y = new Date(now() - 86400000);
    if (dayKey(ts) === dayKey(n.getTime())) return 'Heute';
    if (dayKey(ts) === dayKey(y.getTime())) return 'Gestern';
    try { return d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short', year: d.getFullYear() === n.getFullYear() ? undefined : 'numeric' }); } catch (e) { return d.toLocaleDateString(); }
  }
  function fmtList(ts) { return dayKey(ts) === dayKey(now()) ? fmtT(ts) : (dayKey(ts) === dayKey(now() - 86400000) ? 'Gestern' : pad(new Date(ts).getDate()) + '.' + pad(new Date(ts).getMonth() + 1) + '.'); }
  function lastTs(k) { var c = DB.c[k]; return c && c.m.length ? c.m[c.m.length - 1].ts : 0; }
  function linkify(el, text) {   // http(s)-Links klickbar machen, Zeilenumbrüche bleiben (white-space: pre-wrap)
    var re = /(https?:\/\/[^\s<]+)/g, last = 0, m;
    while ((m = re.exec(text))) {
      var u = m[1].replace(/[.,;:!?)\]]+$/, ''); if (m.index > last) el.append(text.slice(last, m.index));
      el.append(h('a', { href: u, target: '_blank', rel: 'noopener noreferrer', text: u, onclick: function (e) { e.stopPropagation(); } }));
      last = m.index + u.length; re.lastIndex = last;
    }
    if (last < text.length) el.append(text.slice(last));
  }
  function delMsg(k, id) { var c = conv(k); (c.dl = c.dl || {})[id] = 1; c.m = c.m.filter(function (m) { return m.i !== id; }); if (replyTo && replyTo.i === id) replyTo = null; selId = null; save(); render(); }
  function copyMsg(text) {
    var done = function () { flash('Kopiert'); };
    try { navigator.clipboard.writeText(text).then(done, function () { flash('Kopieren nicht möglich'); }); } catch (e) { flash('Kopieren nicht möglich'); }
  }
  function lastText(k) { var c = DB.c[k]; if (!c || !c.m.length) return ''; var l = c.m[c.m.length - 1]; return (l.f === me.uid ? 'Du: ' : '') + l.x; }
  /* ---------- Feedback: Bug melden, Vorschläge ---------- */
  var FBC = [
    { k: 'bug', t: 'Bug melden', d: 'Etwas funktioniert nicht richtig (mit Screenshot oder Video)' },
    { k: 'feature', t: 'Feature-Vorschlag', d: 'Eine Idee für ein Spiel oder den HUB' },
    { k: 'game', t: 'Neues Spiel vorschlagen', d: 'Was soll NxS als Nächstes bauen?' },
    { k: 'other', t: 'Sonstiges', d: 'Lob, Fragen, alles andere' }];
  var ERRS = [];
  addEventListener('error', function (e) { ERRS.push(String(e.message || 'Fehler').slice(0, 160) + (e.filename ? ' @' + String(e.filename).split('/').pop() + ':' + e.lineno : '')); if (ERRS.length > 6) ERRS.shift(); });
  addEventListener('unhandledrejection', function (e) { var r = e.reason; ERRS.push('Promise: ' + String(r && r.message || r).slice(0, 160)); if (ERRS.length > 6) ERRS.shift(); });
  var fb = null, rec = null, recEl = null, isAdm;
  var MAXV = 4200000, MAXI = 3;
  function fbNew(cat) { fb = { cat: cat, title: '', text: '', media: [], busy: '', msg: '' }; view = { v: 'fbf' }; render(); }
  function fbUrl(m) { if (!m.url) m.url = URL.createObjectURL(m.blob); return m.url; }
  function blobJpeg(src, w, hh) {   // Bild (Bitmap/Video/Canvas) verkleinert als JPEG unter ~440 KB
    return new Promise(function (res, rej) {
      var sc = Math.min(1, 1280 / Math.max(w, hh)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * sc)); c.height = Math.max(1, Math.round(hh * sc));
      c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
      var q = 0.78, go = function () { c.toBlob(function (b) { if (!b) return rej(new Error('toBlob')); if (b.size > 440000 && q > 0.3) { q -= 0.12; return go(); } res(b); }, 'image/jpeg', q); }; go();
    });
  }
  function addMedia(kind, blob, name) {
    if (kind === 'image' && fb.media.filter(function (m) { return m.kind === 'image'; }).length >= MAXI) { fb.msg = 'Maximal ' + MAXI + ' Bilder.'; return; }
    if (kind === 'video') { if (fb.media.some(function (m) { return m.kind === 'video'; })) { fb.msg = 'Nur ein Video möglich.'; return; } if (blob.size > MAXV) { fb.msg = 'Video zu groß (max. 4 MB, ca. 30 s).'; return; } }
    fb.media.push({ kind: kind, blob: blob, name: name || kind, mime: blob.type || (kind === 'video' ? 'video/webm' : 'image/jpeg') }); fb.msg = '';
  }
  function hideUi(v) { host.style.visibility = v ? 'hidden' : ''; }
  function screenshot() {
    if (!fb || fb.busy) return;
    var md = navigator.mediaDevices, canvasFallback = function () {
      var best = null; [].forEach.call(document.querySelectorAll('canvas'), function (c) { if (!best || c.width * c.height > best.width * best.height) best = c; });
      if (!best || best.width < 50) { fb.msg = 'Screenshot nicht möglich – füge stattdessen ein Bild über „Datei“ hinzu.'; return Promise.resolve(); }
      return blobJpeg(best, best.width, best.height).then(function (b) { addMedia('image', b, 'Spielbild'); }).catch(function () { fb.msg = 'Screenshot nicht möglich – füge stattdessen ein Bild über „Datei“ hinzu.'; });
    };
    var fin = function () { fb.busy = ''; hideUi(false); render(); };
    fb.busy = 'Screenshot …'; render();
    if (!md || !md.getDisplayMedia) return void canvasFallback().then(fin);
    var stream;
    md.getDisplayMedia({ video: true, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include' }).then(function (s) {
      stream = s; hideUi(true);
      var v = document.createElement('video'); v.muted = true; v.srcObject = s; v.playsInline = true;
      return v.play().then(function () { return new Promise(function (r) { setTimeout(r, 450); }); }).then(function () { return blobJpeg(v, v.videoWidth, v.videoHeight); });
    }).then(function (b) { addMedia('image', b, 'Screenshot'); }, function (e) { if (e && e.name === 'NotAllowedError') { fb.msg = 'Screenshot abgebrochen.'; return; } return canvasFallback(); })
      .then(function () { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); fin(); });
  }
  function videoRec() {
    if (!fb || fb.busy || !window.MediaRecorder || !navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) return;
    if (fb.media.some(function (m) { return m.kind === 'video'; })) { fb.msg = 'Nur ein Video möglich.'; return render(); }
    navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15 }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include' }).then(function (s) {
      var mt = ['video/webm;codecs=vp8', 'video/webm', 'video/mp4'].filter(function (t) { try { return MediaRecorder.isTypeSupported(t); } catch (e) { return false; } })[0] || '';
      var mr = new MediaRecorder(s, mt ? { mimeType: mt, videoBitsPerSecond: 700000 } : { videoBitsPerSecond: 700000 }), chunks = [], size = 0, t0 = now();
      rec = { mr: mr, s: s };
      mr.ondataavailable = function (e) { if (e.data && e.data.size) { chunks.push(e.data); size += e.data.size; if (size > MAXV - 150000) stopRec(); } };
      mr.onstop = function () {
        clearInterval(rec && rec.iv); s.getTracks().forEach(function (t) { t.stop(); }); if (recEl) { recEl.remove(); recEl = null; } rec = null;
        var b = new Blob(chunks, { type: (mr.mimeType || 'video/webm').split(';')[0] });
        if (fb) { if (b.size) addMedia('video', b, 'Video'); view = { v: 'fbf' }; } open = true; stopMorph(); panel.classList.add('on'); btn.classList.add('on'); render(); renderBtn();
      };
      s.getVideoTracks()[0].addEventListener('ended', stopRec);
      mr.start(1000);
      open = false; stopMorph(); panel.classList.remove('on'); btn.classList.remove('on');
      recEl = h('div', { id: 'rc' }, h('i'), h('span', { text: '0:00' }), h('button', { text: 'Stopp', onclick: stopRec })); root.append(recEl);
      rec.iv = setInterval(function () { var el = now() - t0; if (recEl) recEl.querySelector('span').textContent = fmt(el); if (el > 30000) stopRec(); }, 500);
      renderBtn();
    }, function () { fb.msg = 'Aufnahme abgebrochen.'; render(); });
  }
  function stopRec() { try { if (rec && rec.mr.state !== 'inactive') rec.mr.stop(); } catch (e) { } }
  function pickFiles() {
    var i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*,video/*'; i.multiple = true;
    i.onchange = function () {
      var fs = [].slice.call(i.files || []), p = Promise.resolve(); fb.busy = 'Lade …'; render();
      fs.forEach(function (f) {
        p = p.then(function () {
          if (/^video\//.test(f.type)) { addMedia('video', f, f.name); return; }
          if (!/^image\//.test(f.type)) return;
          return createImageBitmap(f).then(function (bm) { return blobJpeg(bm, bm.width, bm.height); }).then(function (b) { addMedia('image', b, f.name); }).catch(function () { fb.msg = 'Bild konnte nicht gelesen werden.'; });
        });
      });
      p.then(function () { fb.busy = ''; render(); });
    }; i.click();
  }
  function b64(blob) { return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(String(r.result).split(',')[1] || ''); }; r.onerror = rej; r.readAsDataURL(blob); }); }
  function fbSend() {
    if (!fb || fb.busy) return;
    var text = fb.text.trim(); if (!text) { fb.msg = 'Bitte beschreibe kurz dein Anliegen.'; return render(); }
    var id = rid(), chunks = [];
    fb.media.forEach(function (m, it) { var n = Math.max(1, Math.ceil(m.blob.size / 450000)); for (var c = 0; c < n; c++) chunks.push({ it: it, m: m, c: c, n: n }); });
    var f = { uid: sv(me.uid), name: sv(me.name || ''), cat: sv(fb.cat), title: sv(fb.title.trim().slice(0, 80)), text: sv(text.slice(0, 2000)), game: sv(GAME), url: sv(location.href.split('#')[0].slice(0, 300)), ua: sv(navigator.userAgent.slice(0, 300)), scr: sv(innerWidth + 'x' + innerHeight + '@' + (window.devicePixelRatio || 1)), err: sv(fb.cat === 'bug' ? ERRS.join('\n').slice(0, 1900) : ''), t: { timestampValue: new Date().toISOString() }, media: { integerValue: String(chunks.length) } };
    fb.busy = 'Sende …'; fb.msg = ''; render();
    fsr('feedback?documentId=' + id, { m: 'POST', b: { fields: f } }).then(function (r) {
      if (!r.ok) throw new Error(r.status === 0 ? 'Keine Verbindung' : r.status === 403 ? 'Nicht erlaubt (Regeln noch nicht aktiv?)' : 'Fehler ' + r.status);
      var p = Promise.resolve(), done = 0;
      chunks.forEach(function (ck) {
        p = p.then(function () { return b64(ck.m.blob.slice(ck.c * 450000, (ck.c + 1) * 450000)); }).then(function (d) {
          return fsr('feedback/' + id + '/media?documentId=' + ck.it + '_' + ck.c, { m: 'POST', b: { fields: { item: { integerValue: String(ck.it) }, kind: sv(ck.m.kind), mime: sv(ck.m.mime), idx: { integerValue: String(ck.c) }, n: { integerValue: String(ck.n) }, data: sv(d) } } });
        }).then(function (r) { if (!r.ok) throw new Error('Anhang konnte nicht gesendet werden'); fb.busy = 'Sende … ' + (++done) + '/' + chunks.length; render(); });
      });
      return p;
    }).then(function () {
      fb.media.forEach(function (m) { if (m.url) URL.revokeObjectURL(m.url); }); cnt('ev_fb'); fb = null; view = { v: 'fb', ok: 'Danke! Deine Nachricht ist angekommen.' }; render();
    }, function (e) { fb.busy = ''; fb.msg = (e && e.message || 'Senden fehlgeschlagen') + ' – versuche es später nochmal.'; render(); });
  }
  function tabsEl(a) {
    return h('div', { class: 'tabs' },
      h('button', { class: a === 'c' ? 'a' : '', text: 'Chat', onclick: function () { if (view.v !== 'list') toList(); } }),
      h('button', { class: a === 'f' ? 'a' : '', text: 'Feedback', onclick: function () { view = { v: 'fb' }; render(); } }));
  }
  addEventListener('nxs-cheats', function () { if (open && view && view.v === 'fb' && !view.cat) render(); });
  function renderFbMenu() {
    panel.append(header('NxS Chat', 'Feedback')); panel.append(tabsEl('f'));
    var b = h('div', { class: 'bd' }); panel.append(b);
    if (view.ok) b.append(h('div', { class: 'note', style: 'padding:10px 14px;color:var(--on)', text: view.ok }));
    if (isAdm === undefined) fsr('hubUsers/' + me.uid).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) { var was = isAdm; isAdm = !!(d && d.fields && d.fields.admin && d.fields.admin.booleanValue); try { if (isAdm) LS.setItem('nxs_adm', '1'); else LS.removeItem('nxs_adm'); } catch (e) { } if (isAdm && was === undefined && view.v === 'fb') render(); });
    if (isAdm && window.NXS_NET && NXS_NET.hasCheats && NXS_NET.hasCheats()) b.append(h('div', { class: 'row', onclick: function () { toggle(false); NXS_NET.openCheats(); } }, h('div', { class: 'mid' }, h('b', { text: 'Cheat-Panel' }), h('small', { text: 'Admin-Cheats für dieses Spiel' }))));
    if (isAdm) b.append(h('div', { class: 'row', onclick: function () { window.open(HUB + 'admin.html', '_blank', 'noopener'); } }, h('div', { class: 'mid' }, h('b', { text: 'Admin-Bereich' }), h('small', { text: 'Spiele, Feedback, Besucherzahlen' }))));
    FBC.forEach(function (c) { b.append(h('div', { class: 'row', onclick: function () { fbNew(c.k); } }, h('div', { class: 'mid' }, h('b', { text: c.t }), h('small', { text: c.d })))); });
  }
  function renderFbForm() {
    var c = FBC.filter(function (x) { return x.k === fb.cat; })[0];
    panel.append(header(c.t, GAME, h('button', { onclick: function () { view = { v: 'fb' }; render(); }, 'aria-label': 'Zurück' }, icon('back'))));
    var f = h('div', { class: 'fld' });
    var ti = h('input', { type: 'text', maxlength: '80', placeholder: fb.cat === 'game' ? 'Name / Idee des Spiels' : 'Titel (optional)', 'data-f': 't', autocomplete: 'off' }); ti.value = fb.title; ti.oninput = function () { fb.title = ti.value; };
    var tx = h('textarea', { rows: '5', maxlength: '2000', 'data-f': 'x', placeholder: fb.cat === 'bug' ? 'Was ist passiert? Was hast du gemacht, was hätte passieren sollen?' : fb.cat === 'game' ? 'Worum geht es in dem Spiel? Was soll es können?' : fb.cat === 'feature' ? 'Beschreibe deine Idee …' : 'Deine Nachricht …' }); tx.value = fb.text; tx.oninput = function () { fb.text = tx.value; };
    f.append(ti, tx);
    var can = navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia, ab = h('div', { class: 'atts' });
    ab.append(h('button', { text: 'Screenshot', onclick: screenshot }));
    if (can && window.MediaRecorder && fb.cat === 'bug') ab.append(h('button', { text: 'Video aufnehmen', onclick: videoRec }));
    ab.append(h('button', { text: 'Datei …', onclick: pickFiles }));
    f.append(ab);
    if (fb.media.length) {
      var th = h('div', { class: 'thumbs' });
      fb.media.forEach(function (m, i) {
        var e = m.kind === 'image' ? h('img', { src: fbUrl(m), alt: m.name }) : h('video', { src: fbUrl(m), muted: '', playsinline: '', preload: 'metadata' });
        th.append(h('div', { class: 'th' }, e, h('button', { 'aria-label': 'Entfernen', onclick: function () { if (m.url) URL.revokeObjectURL(m.url); fb.media.splice(i, 1); render(); } }, icon('x'))));
      });
      f.append(th);
    }
    if (fb.busy) f.append(h('div', { class: 'note', text: fb.busy }));
    if (fb.msg) f.append(h('div', { class: 'note', style: 'color:var(--c2)', text: fb.msg }));
    f.append(h('button', { class: 'go', text: fb.busy ? fb.busy : 'Absenden', onclick: fbSend }));
    f.append(h('div', { class: 'note', text: 'Gesendet werden auch dein Name, das Spiel, Browser und Bildschirmgröße' + (fb.cat === 'bug' ? ' und die letzten Fehlermeldungen' : '') + '.' }));
    panel.append(h('div', { class: 'bd' }, f));
    var af = view._af && panel.querySelector('[data-f="' + view._af + '"]'); if (af) { af.focus(); try { af.setSelectionRange(af.value.length, af.value.length); } catch (e) { } }
  }

  function toList() { view = { v: 'list', k: null }; render(); }
  function render() {
    if (!panel) return;
    renderBtn();
    if (!open) return;
    var keep = panel.querySelector('input,textarea'), val = keep ? keep.value : '', hadFocus = keep && root.activeElement === keep, bd = panel.querySelector('.bd'), top = bd ? bd.scrollTop : 0;
    view._top = top; view._bot = bd ? bd.scrollHeight - top - bd.clientHeight < 40 : true;
    var ae = root.activeElement; view._af = ae && ae.getAttribute && ae.getAttribute('data-f');
    panel.textContent = '';
    if (!me) { panel.append(header('NxS Chat'), h('div', { class: 'empty' }, 'Melde dich im HUB an, um mit deinen Freunden zu chatten und sie anzurufen.', h('br'), h('br'), h('a', { href: HUB, target: '_blank', rel: 'noopener', text: 'Zum HUB' }))); return; }
    if (view.v === 'fb') return renderFbMenu();
    if (view.v === 'fbf' && fb) return renderFbForm();
    if (view.v === 'conv') return renderConv(val, hadFocus);
    if (view.v === 'newg') return renderNewG();
    if (view.v === 'add') return renderAdd(val, hadFocus);
    panel.append(header('NxS Chat', mqttOk ? 'verbunden' : 'verbinde …'), tabsEl('c'));
    if (call) { panel.append(callBanner()); if (call.txt && call.state === 'on') panel.append(capEl()); }
    panel.append(h('div', { class: 'tools' },
      h('button', { onclick: function () { view = { v: 'add', msg: '' }; render(); } }, icon('plus'), 'Freund'),
      h('button', { onclick: function () { view = { v: 'newg', sel: {} }; render(); } }, icon('plus'), 'Gruppe')));
    var b = h('div', { class: 'bd' }); panel.appendChild(b);
    var ids = Object.keys(friends), gs = Object.keys(DB.g);
    if (reqs.length) {
      b.append(h('div', { class: 'sec', text: 'Anfragen' }));
      reqs.forEach(function (r) { b.append(h('div', { class: 'row', style: 'cursor:default' }, h('div', { class: 'mid' }, h('b', { text: r.name }), h('small', { text: 'möchte dein Freund sein' })), h('button', { class: 'go', text: 'Annehmen', onclick: function () { acceptReq(r); } }), h('button', { onclick: function () { declineReq(r); }, 'aria-label': 'Ablehnen' }, icon('x')))); });
    }
    if (!ids.length && !gs.length && !reqs.length) { b.append(h('div', { class: 'empty', text: 'Noch keine Freunde. Tippe oben auf „Freund“ und gib den Namen deines Freundes ein.' })); return; }
    if (gs.length) {
      b.append(h('div', { class: 'sec', text: 'Gruppen' }));
      gs.forEach(function (g) { var k = 'g:' + g, u = unread(k); b.append(h('div', { class: 'row', onclick: function () { view = { v: 'conv', k: k }; markRead(k); render(); } }, av(g, true), h('div', { class: 'mid' }, h('b', { text: DB.g[g].name }), h('small', { text: lastText(k) || (DB.g[g].mem.length + ' Mitglieder') })), lastTs(k) ? h('span', { class: 'tm', text: fmtList(lastTs(k)) }) : null, u ? h('span', { class: 'ub', text: u }) : null)); });
    }
    if (ids.length) b.append(h('div', { class: 'sec', text: 'Freunde' }));
    ids.sort(function (a, c) { return (unread(c) - unread(a)) || ((online(c) ? 1 : 0) - (online(a) ? 1 : 0)) || nameOf(a).localeCompare(nameOf(c)); });
    ids.forEach(function (u) {
      var un = unread(u), on = online(u);
      b.append(h('div', { class: 'row', onclick: function () { view = { v: 'conv', k: u }; markRead(u); render(); } }, av(u), h('div', { class: 'mid' }, h('b', { text: nameOf(u) }), h('small', { text: lastText(u) || (on ? 'online' + (pres[u].g ? ' in ' + pres[u].g : '') : 'offline') })), lastTs(u) ? h('span', { class: 'tm', text: fmtList(lastTs(u)) }) : null, un ? h('span', { class: 'ub', text: un }) : null,
        h('button', { title: 'Anrufen', style: on && !call ? '' : 'opacity:.35', onclick: function (e) { e.stopPropagation(); startCall(u); } }, icon('phone')),
        h('button', { title: 'Text-Anruf (Sprache wird in Text umgewandelt)', style: on && !call ? '' : 'opacity:.35', onclick: function (e) { e.stopPropagation(); startCall(u, true); } }, icon('cc'))));
    });
    if (top) b.scrollTop = top;
  }
  function stLabel(k, m) {
    var s = st(m), g = k.indexOf('g:') === 0;
    if (s === 0) return 'Wird gesendet … (noch nicht auf dem Server)';
    if (s === 1) {
      if (g) { var n = (m.a || []).length, t = groupMembers(k.slice(2)).length - 1; return n ? 'Angekommen bei ' + n + ' von ' + t + ' – der Rest liegt auf dem Server' : 'Auf dem Server – wird zugestellt, sobald die Mitglieder online kommen'; }
      return online(k) ? 'Auf dem Server – wird gleich zugestellt' : 'Auf dem Server – wird zugestellt, sobald ' + nameOf(k) + ' online kommt';
    }
    return s === 3 ? 'Gelesen' : 'Angekommen auf dem Gerät' + (g ? '' : ' von ' + nameOf(k));
  }
  function renderConv(val, hadFocus) {
    var k = view.k, isG = k.indexOf('g:') === 0, g = isG ? k.slice(2) : null;
    var title = isG ? (DB.g[g] ? DB.g[g].name : 'Gruppe') : nameOf(k);
    var sub = isG ? (DB.g[g] ? DB.g[g].mem.map(function (m) { return m.n; }).join(', ') : '') : (online(k) ? 'online' + (pres[k].g ? ' in ' + pres[k].g : '') : 'offline');
    var right = isG ? h('button', { onclick: function () { leaveG(g); }, title: 'Gruppe verlassen' }, 'Verlassen') : h('span', { class: 'cbs' }, h('button', { onclick: function () { startCall(k, true); }, title: 'Text-Anruf', style: online(k) && !call ? '' : 'opacity:.35' }, icon('cc')), h('button', { onclick: function () { startCall(k); }, title: 'Anrufen', style: online(k) && !call ? '' : 'opacity:.35' }, icon('phone')));
    panel.append(header(title, sub, h('button', { onclick: toList, 'aria-label': 'Zurück' }, icon('back')), right));
    if (call) { panel.append(callBanner()); if (call.txt && call.state === 'on') panel.append(capEl()); }
    var b = h('div', { class: 'bd' }), list = h('div', { class: 'msgs' });
    var c = conv(k);
    if (!c.m.length) list.append(h('div', { class: 'empty', text: 'Noch keine Nachrichten.' }));
    var lastMine = -1; c.m.forEach(function (m, ix) { if (m.f === me.uid) lastMine = ix; });
    var ur = view.ur || 0, divDone = false, prevDay = 0;
    c.m.forEach(function (m, ix) {
      var mine = m.f === me.uid;
      if (dayKey(m.ts) !== prevDay) { prevDay = dayKey(m.ts); list.append(h('div', { class: 'dsep' }, h('span', { text: dayLabel(m.ts) }))); }
      if (!divDone && !mine && m.ts > ur && view.ur !== undefined && c.m.some(function (x) { return x.f !== me.uid && x.ts > ur; })) { divDone = true; list.append(h('div', { class: 'newsep', id: 'nxs-new' }, h('span', { text: 'Neue Nachrichten' }))); }
      var tx = h('div', { class: 'tx' }); linkify(tx, m.x);
      var quote = m.r ? h('div', { class: 'qt', onclick: function (e) { e.stopPropagation(); jumpTo(m.r.i); } }, h('b', { text: m.r.n || 'Nachricht' }), h('span', { text: m.r.x })) : null;
      var tick = mine ? h('span', { class: 'tk' + (st(m) === 3 ? ' r' : st(m) === 0 ? ' w' : ''), text: st(m) === 0 ? '!' : st(m) >= 2 ? '✓✓' : '✓' }) : null;
      var el = h('div', { class: 'm' + (mine ? ' me' : '') + (selId === m.i ? ' sel' : ''), 'data-i': m.i, onclick: function () { var bd = panel.querySelector('.bd'); view.sc = bd ? bd.scrollTop : null; selId = selId === m.i ? null : m.i; render(); } },
        (isG && !mine) ? h('small', { text: m.n || 'Spieler' }) : null, quote, tx, h('span', { class: 'mt' }, fmtT(m.ts), tick));
      list.append(el);
      if (selId === m.i) {
        list.append(h('div', { class: 'act' + (mine ? ' me' : '') },
          h('button', { text: 'Antworten', onclick: function () { replyTo = { k: k, i: m.i, n: mine ? 'Du' : (m.n || nameOf(m.f)), x: m.x.replace(/\s+/g, ' ').slice(0, 90) }; selId = null; view.sc = null; render(); var t = panel.querySelector('textarea'); if (t) t.focus(); } }),
          h('button', { text: 'Kopieren', onclick: function () { copyMsg(m.x); selId = null; view.sc = null; render(); } }),
          h('button', { text: 'Löschen', onclick: function () { view.sc = null; delMsg(k, m.i); } })));
      }
      if (mine && ix === lastMine) list.append(h('div', { class: 'stl', text: stLabel(k, m) }));
    });
    b.append(list); panel.append(b);
    if (replyTo && replyTo.k === k) panel.append(h('div', { class: 'rb' }, h('div', { class: 'qt' }, h('b', { text: 'Antwort an ' + replyTo.n }), h('span', { text: replyTo.x })), h('button', { 'aria-label': 'Antwort abbrechen', onclick: function () { replyTo = null; render(); } }, icon('x'))));
    var inp = h('textarea', { rows: '1', maxlength: '1000', placeholder: 'Nachricht …', autocomplete: 'off' }); inp.value = val || '';
    var grow = function () { inp.style.height = 'auto'; inp.style.height = Math.min(inp.scrollHeight, 110) + 'px'; };
    var send = function () { var t = inp.value; if (t.trim()) { inp.value = ''; grow(); sendText(k, t); } };
    inp.onkeydown = function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } };
    inp.oninput = grow;
    panel.append(h('div', { class: 'in' }, inp, h('button', { class: 'go', onclick: function () { send(); inp.focus(); }, 'aria-label': 'Senden' }, icon('send'))));
    grow();
    if (view.sc != null) { b.scrollTop = view.sc; view.sc = null; }
    else if (view.ur === undefined || view.ur === null) b.scrollTop = b.scrollHeight;
    else if (view._bot !== false) { var nw = b.querySelector('#nxs-new'); if (!view._seen && nw) { b.scrollTop = Math.max(0, nw.offsetTop - 40); view._seen = true; } else b.scrollTop = b.scrollHeight; }
    else b.scrollTop = view._top || 0;
    if (hadFocus) inp.focus();
  }
  function jumpTo(id) {
    var el = panel.querySelector('.msgs [data-i="' + String(id).replace(/"/g, '') + '"]');
    if (!el) { flash('Nachricht nicht mehr vorhanden'); return; }
    el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('hl'); setTimeout(function () { el.classList.remove('hl'); }, 1400);
  }
  function renderAdd(val, hadFocus) {
    panel.append(header('Freund hinzufügen', null, h('button', { onclick: toList, 'aria-label': 'Zurück' }, icon('back'))));
    var f = h('div', { class: 'fld' }), inp = h('input', { type: 'text', maxlength: '24', placeholder: 'Name des Freundes', autocomplete: 'off', autocapitalize: 'none' }); inp.value = val || '';
    var go = function () { var n = inp.value.trim(); if (n) addFriend(n); };
    inp.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); go(); } };
    f.append(inp, h('button', { class: 'go', text: 'Anfrage senden', onclick: go }));
    if (view.msg) f.append(h('div', { class: 'note', text: view.msg }));
    f.append(h('div', { class: 'note', text: 'Dein Freund muss mindestens einmal im HUB oder in einem NxS-Spiel angemeldet gewesen sein.' }));
    panel.append(h('div', { class: 'bd' }, f));
    if (hadFocus || !val) inp.focus();
  }
  function renderNewG() {
    panel.append(header('Neue Gruppe', null, h('button', { onclick: toList, 'aria-label': 'Zurück' }, icon('back'))));
    var b = h('div', { class: 'bd' }), f = h('div', { class: 'fld' });
    var nameI = h('input', { type: 'text', maxlength: '24', placeholder: 'Gruppenname' });
    f.append(nameI);
    var ids = Object.keys(friends);
    if (!ids.length) f.append(h('div', { class: 'empty', text: 'Du brauchst zuerst Freunde.' }));
    ids.forEach(function (u) { var cb = h('input', { type: 'checkbox' }); cb.checked = !!view.sel[u]; cb.onchange = function () { view.sel[u] = cb.checked; }; f.append(h('label', { class: 'chk' }, cb, nameOf(u))); });
    f.append(h('button', { class: 'go', text: 'Gruppe erstellen', onclick: function () {
      var sel = ids.filter(function (u) { return view.sel[u]; });
      if (!sel.length) { flash('Wähle mindestens einen Freund.'); return; }
      createG(nameI.value.trim() || 'Gruppe', sel);
    } }));
    b.append(f); panel.append(b);
  }
  function createG(name, sel) {
    var g = rid(), mem = [{ u: me.uid, n: me.name }].concat(sel.map(function (u) { return { u: u, n: nameOf(u) }; }));
    DB.g[g] = { name: name.slice(0, 24), mem: mem }; save(); subPresence();
    sel.forEach(function (u) { post(u, 'g' + g, { k: 'ginv', g: g, gn: DB.g[g].name, mem: mem }); });
    view = { v: 'conv', k: 'g:' + g }; render();
  }
  function leaveG(g) {
    if (!DB.g[g]) return;
    DB.g[g].mem.forEach(function (m) { if (m.u !== me.uid) post(m.u, 'l' + g + me.uid.slice(0, 4), { k: 'gleave', g: g }); });
    delete DB.g[g]; delete DB.c['g:' + g]; (DB.gd = DB.gd || {})[g] = 1; save(); toList(); renderBtn();
  }

  /* ---------- Freunde (Firebase) ---------- */
  function cap(n) { return n.charAt(0).toUpperCase() + n.slice(1).toLowerCase(); }
  function addFriend(name) {
    var say = function (t) { view = { v: 'add', msg: t }; render(); };
    var vars = [name, name.toLowerCase(), name.toUpperCase(), cap(name)].filter(function (x, i, a) { return a.indexOf(x) === i; });
    say('Suche …');
    runQ('hubUsers', 'name', vars).then(function (docs) {
      docs = docs.filter(function (d) { return d.name.split('/').pop() !== me.uid; });
      if (!docs.length) return say('Kein Spieler mit diesem Namen gefunden.');
      var ex = docs.filter(function (d) { return fv(d, 'name') === name; }), pick = ex.length === 1 ? ex[0] : docs.length === 1 ? docs[0] : null;
      if (!pick) return say('Mehrere Spieler heißen so. Schreibe den Namen genau mit Groß- und Kleinschreibung.');
      var o = pick.name.split('/').pop(), on = fv(pick, 'name') || 'Spieler';
      if (friends[o]) return say('Ihr seid schon befreundet.');
      var back = reqs.filter(function (r) { return r.from === o; })[0];
      if (back) return acceptReq(back).then(function () { say(on + ' ist jetzt dein Freund.'); });
      return fsr('friendRequests/' + me.uid + '_' + o + '?currentDocument.exists=false', { m: 'PATCH', b: { fields: { from: sv(me.uid), fromName: sv(me.name), to: sv(o), created: { timestampValue: new Date().toISOString() } } } })
        .then(function (r) { say(r.status === 409 ? 'Die Anfrage ist schon gesendet.' : r.ok ? 'Anfrage an ' + on + ' gesendet.' : 'Das hat nicht geklappt.'); });
    });
  }
  function acceptReq(r) {
    var ts = { timestampValue: new Date().toISOString() };
    return fsr(':commit', { m: 'POST', b: { writes: [
      { update: { name: DOC + 'hubUsers/' + me.uid + '/friends/' + r.from, fields: { name: sv(r.name), since: ts } } },
      { update: { name: DOC + 'hubUsers/' + r.from + '/friends/' + me.uid, fields: { name: sv(me.name), since: ts } } },
      { delete: DOC + 'friendRequests/' + r.id }] } }).then(function (x) { if (x.ok) { frT = 0; refreshFriends(); } });
  }
  function declineReq(r) { fsr('friendRequests/' + r.id, { m: 'DELETE' }).then(function () { reqs = reqs.filter(function (x) { return x !== r; }); render(); }); }

  /* ---------- Freunde laden / Start ---------- */
  var frT = 0;
  function refreshFriends() {
    if (!me || now() - frT < 20000) return; frT = now();
    fsr('hubUsers/' + me.uid + '/friends?pageSize=300').then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j) return;
      var f = {}; (j.documents || []).forEach(function (d) { f[d.name.split('/').pop()] = { name: (fv(d, 'name') || 'Spieler').slice(0, 24) }; });
      friends = f; frOk = true; subPresence(); render(); renderBtn(); pullMail();
    });
    runQ('friendRequests', 'to', [me.uid]).then(function (docs) {
      reqs = docs.map(function (d) { return { id: d.name.split('/').pop(), from: fv(d, 'from'), name: (fv(d, 'fromName') || 'Spieler').slice(0, 24) }; }).filter(function (r) { return r.from && !friends[r.from]; });
      render(); renderBtn();
    });
  }
  function ensureName() {   // damit Freunde dich über den Namen finden
    try { if (sessionStorage.getItem('nxs_nm') === me.name) return; } catch (e) { }
    fsr('hubUsers/' + me.uid + '?updateMask.fieldPaths=name', { m: 'PATCH', b: { fields: { name: sv(me.name) } } }).then(function (r) { if (r.ok) try { sessionStorage.setItem('nxs_nm', me.name); } catch (e) { } });
  }
  function init() {
    var a = ld(); me = a && a.uid ? { uid: a.uid, name: String(a.name || 'Spieler').slice(0, 16) } : null;
    load();
    if (!host) mount();
    if (me) { ensureName(); refreshFriends(); connectMqtt(); }
    renderBtn(); render();
  }
  function start() {
    init();
    timers.push(setInterval(beat, 25000), setInterval(function () { refreshFriends(); }, 90000), setInterval(callBeat, 1000), setInterval(flushQueues, 30000), setInterval(function () { if (now() - pullT > (mqttOk ? 45000 : 7000)) pullMail(); }, 3000));
    addEventListener('storage', function (e) {
      if (e.key === 'nxs_chat') { load(); render(); renderBtn(); }
      if (e.key === 'nxs_auth') { var a = ld(), u = a && a.uid; if ((me && me.uid) !== u) { try { client && client.end(true); } catch (x) { } client = null; mqttOk = false; friends = {}; frOk = false; pres = {}; frT = 0; init(); } }
    });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') { beat(); pullMail(); if (open && view.v === 'conv') { markRead(view.k); renderBtn(); } } });
    addEventListener('pagehide', function () { if (document.visibilityState === 'visible' && client && mqttOk) { try { client.publish(T + 'p/' + me.uid, JSON.stringify({ o: 0, g: '', t: now() }), { qos: 0, retain: true }); } catch (e) { } } if (call && call.state === 'on') { try { SS.setItem('nxs_call', JSON.stringify({ fid: call.fid, t: now(), t0: call.t0 })); } catch (e) { } } });
  }
  window.NXChat = { open: function () { toggle(true); }, close: function () { toggle(false); }, version: 1 };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
