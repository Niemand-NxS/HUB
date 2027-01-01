/* NxS HUB – gemeinsame Funktionen für Profil, Updates und HUB: Favoriten, Weiterspielen, Spielzeit, Sync mit dem Konto, Push. */
(function () {
  'use strict';
  if (window.NXU) return;
  var HUB = 'https://niemand-nxs.github.io/HUB/', CFW = 'https://nxs-relay.lia-clu.workers.dev';
  var K = 'AIzaSyCiMQjFS-J8J8yQKyBiod51qoAEccQjCGM', FS = 'https://firestore.googleapis.com/v1/projects/hub-infos/databases/(default)/documents';
  var LS; try { LS = localStorage; LS.getItem('x'); } catch (e) { LS = { getItem: function () { return null; }, setItem: function () { }, removeItem: function () { } }; }
  var SS; try { SS = sessionStorage; SS.getItem('x'); } catch (e) { SS = { getItem: function () { return null; }, setItem: function () { }, removeItem: function () { } }; }
  function jp(s, d) { try { var v = JSON.parse(s); return v == null ? d : v; } catch (e) { return d; } }
  function now() { return Date.now(); }
  var listeners = [];
  function emit() { listeners.forEach(function (f) { try { f(); } catch (e) { } }); }

  /* ---------- Favoriten, Weiterspielen, Spielzeit (lokal, gilt für alle NxS-Seiten) ---------- */
  function favs() { var a = jp(LS.getItem('nxs_fav'), []); return Array.isArray(a) ? a : []; }
  function isFav(k) { return favs().indexOf(k) >= 0; }
  function toggleFav(k) {
    var a = favs(), i = a.indexOf(k); if (i < 0) a.push(k); else a.splice(i, 1);
    try { LS.setItem('nxs_fav', JSON.stringify(a)); LS.setItem('nxs_fav_t', String(now())); } catch (e) { }
    emit(); sync(true); return i < 0;
  }
  function play() { var o = jp(LS.getItem('nxs_play'), {}); return o && typeof o === 'object' ? o : {}; }
  function recent(n) {
    var p = play();
    return Object.keys(p).filter(function (k) { return p[k] && p[k].l; }).sort(function (a, b) { return p[b].l - p[a].l; }).slice(0, n || 12).map(function (k) { return { k: k, l: p[k].l, s: p[k].s || 0, n: p[k].n || 0 }; });
  }
  function fmtDur(s) { s = Math.round(s || 0); if (s < 60) return s + ' Sek.'; var m = Math.round(s / 60); if (m < 60) return m + ' Min.'; var h = Math.floor(m / 60); return h + ' Std. ' + (m % 60 ? (m % 60) + ' Min.' : ''); }
  function ago(ts) {
    var d = (now() - ts) / 1000; if (d < 90) return 'gerade eben'; if (d < 3600) return 'vor ' + Math.round(d / 60) + ' Min.'; if (d < 86400) return 'vor ' + Math.round(d / 3600) + ' Std.';
    var t = Math.round(d / 86400); return t === 1 ? 'gestern' : 'vor ' + t + ' Tagen';
  }

  /* ---------- Konto ---------- */
  function auth() { return jp(LS.getItem('nxs_auth'), null); }
  var tokBusy = null;
  function tok() {
    var a = auth(); if (!a || !a.rt || !a.uid) return Promise.resolve(null);
    if (a.idt && a.exp > now() + 60000) return Promise.resolve(a);
    if (tokBusy) return tokBusy;
    tokBusy = fetch('https://securetoken.googleapis.com/v1/token?key=' + K, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(a.rt) })
      .then(function (r) { if (!r.ok) throw 0; return r.json(); })
      .then(function (j) { a.idt = j.id_token; a.rt = j.refresh_token || a.rt; a.exp = now() + (+j.expires_in || 3600) * 1000; try { LS.setItem('nxs_auth', JSON.stringify(a)); } catch (e) { } return a; })
      .catch(function () { return null; }).then(function (r) { tokBusy = null; return r; });
    return tokBusy;
  }

  /* ---------- Sync mit dem Konto (Firestore userPrefs/<uid>): neuere Favoriten gewinnen, Spielzeit nimmt je Spiel den größeren Wert ---------- */
  var syncT = 0, syncing = false;
  function sync(soon) {
    clearTimeout(syncT);
    if (soon) { syncT = setTimeout(function () { sync(false); }, 2500); return Promise.resolve(); }
    if (syncing) return Promise.resolve(); syncing = true;
    return tok().then(function (a) {
      if (!a) return;
      var url = FS + '/userPrefs/' + a.uid + '?key=' + K, H = { Authorization: 'Bearer ' + a.idt, 'Content-Type': 'application/json' };
      return fetch(url, { headers: H }).then(function (r) { return r.status === 404 ? {} : r.ok ? r.json() : null; }).then(function (doc) {
        if (doc === null) return;
        var rem = doc.fields && doc.fields.d ? jp(doc.fields.d.stringValue, {}) : {}, rt = doc.fields && doc.fields.t ? +doc.fields.t.integerValue : 0;
        var lt = +LS.getItem('nxs_fav_t') || 0, lf = favs(), changed = false, remoteNewer = rt > lt;
        if (remoteNewer && Array.isArray(rem.f)) { lf = rem.f.slice(0, 200); try { LS.setItem('nxs_fav', JSON.stringify(lf)); LS.setItem('nxs_fav_t', String(rt)); } catch (e) { } changed = true; lt = rt; }
        var lp = play(), rp = rem.p || {}, pushNeeded = remoteNewer ? false : (lt > rt);
        Object.keys(rp).forEach(function (k) { var r = rp[k] || {}, l = lp[k] || (lp[k] = {}); if ((r.s || 0) > (l.s || 0)) { l.s = r.s; changed = true; } if ((r.l || 0) > (l.l || 0)) { l.l = r.l; changed = true; } if ((r.n || 0) > (l.n || 0)) { l.n = r.n; changed = true; } });
        Object.keys(lp).forEach(function (k) { var r = rp[k] || {}; if ((lp[k].s || 0) > (r.s || 0) + 60 || (lp[k].l || 0) > (r.l || 0) + 600000) pushNeeded = true; });
        if (changed) { try { LS.setItem('nxs_play', JSON.stringify(lp)); } catch (e) { } emit(); }
        if (!pushNeeded && doc.fields) return;
        var keep = Object.keys(lp).sort(function (a, b) { return (lp[b].l || 0) - (lp[a].l || 0); }).slice(0, 60), pp = {}; keep.forEach(function (k) { pp[k] = lp[k]; });
        return fetch(url, { method: 'PATCH', headers: H, body: JSON.stringify({ fields: { d: { stringValue: JSON.stringify({ f: lf, p: pp }) }, t: { integerValue: String(lt || now()) } } }) });
      });
    }).catch(function () { }).then(function () { syncing = false; });
  }

  /* ---------- Spieleliste (aus dem HUB, mit den Änderungen aus dem Admin-Bereich) ---------- */
  function cfg() {
    var c = jp(LS.getItem('nxs_hubcfg'), null); if (c) return Promise.resolve(c);
    return Promise.all([fetch(FS + '/hubGames?pageSize=200&key=' + K).then(function (r) { return r.ok ? r.json() : {}; }), fetch(FS + '/hubConfig/main?key=' + K).then(function (r) { return r.ok ? r.json() : {}; })]).then(function (a) {
      var val = function (f) { return f == null ? undefined : f.stringValue != null ? f.stringValue : f.booleanValue != null ? f.booleanValue : f.integerValue != null ? +f.integerValue : f.arrayValue ? (f.arrayValue.values || []).map(val) : undefined; };
      var pd = function (d) { var o = {}; Object.keys(d.fields || {}).forEach(function (k) { o[k] = val(d.fields[k]); }); return o; }, G = {};
      (a[0].documents || []).forEach(function (d) { G[d.name.split('/').pop()] = pd(d); });
      var n = { games: G, config: a[1].fields ? pd(a[1]) : {} }; try { LS.setItem('nxs_hubcfg', JSON.stringify(n)); } catch (e) { } return n;
    }).catch(function () { return { games: {}, config: {} }; });
  }
  var glP = null;
  function games() {
    if (glP) return glP;
    var cached = jp(SS.getItem('nxs_gl'), null);
    var base = cached && now() - cached.t < 600000 ? Promise.resolve(cached.l) : fetch(HUB + 'index.html').then(function (r) { return r.text(); }).then(function (t) {
      var d = new DOMParser().parseFromString(t, 'text/html');
      var l = [].slice.call(d.querySelectorAll('.grid li')).map(function (li) {
        var a = li.querySelector('a.card'); if (!a) return null; var href = a.getAttribute('href'), im = a.querySelector('img'), sp = li.querySelector('.meta span');
        return { k: href.split('?')[0].split('/').filter(Boolean).pop().toLowerCase(), title: a.querySelector('h3').textContent, thumb: im ? new URL(im.getAttribute('src'), HUB).href : '', url: href, cat: sp ? sp.textContent : '' };
      }).filter(Boolean).concat([].slice.call(d.querySelectorAll('#scr li')).map(function (li) {
        var a = li.querySelector('a.card'); if (!a || !a.dataset.k) return null; var im = a.querySelector('.sth img');
        return { k: a.dataset.k.toLowerCase(), title: a.querySelector('h3').textContent, thumb: im ? new URL(im.getAttribute('src'), HUB).href : '', url: a.getAttribute('href'), cat: 'Scratch' };
      }).filter(Boolean));
      try { SS.setItem('nxs_gl', JSON.stringify({ t: now(), l: l })); } catch (e) { } return l;
    });
    glP = Promise.all([base, cfg()]).then(function (a) {
      var by = {}, G = a[1].games || {}, C = a[1].config || {};
      a[0].forEach(function (g) { by[g.k] = g; });
      Object.keys(G).forEach(function (k) { if (G[k].custom && !by[k]) by[k] = { k: k, title: G[k].title || k, thumb: '', url: G[k].url || '#', cat: '' }; });
      var L = Object.keys(by).map(function (k) { var g = Object.assign({}, by[k]), o = G[k] || {}; if (o.title) g.title = o.title; if (o.thumb) g.thumb = o.thumb; if (o.version) g.version = o.version; g.status = o.status || ''; return g; }).filter(function (g) { return g.status !== 'offline'; });
      var ord = C.order || [], ix = function (k) { var i = ord.indexOf(k); return i < 0 ? 1e6 : i; };
      return L.sort(function (x, y) { return ix(x.k) - ix(y.k); });
    }).catch(function () { return []; });
    return glP;
  }

  /* ---------- Updates ---------- */
  function latestUpdate() {   // neuester Zeitpunkt: eigene oder automatische Einträge
    var auto = fetch('https://raw.githubusercontent.com/Niemand-NxS/HUB/main/updates.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (a) { return a[0] ? a[0].ts : 0; }).catch(function () { return 0; });
    return Promise.all([ownUpdate().catch(function () { return 0; }), auto]).then(function (t) { return Math.max(+t[0] || 0, t[1]); });
  }
  function ownUpdate() {
    return fetch(FS + ':runQuery?key=' + K, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'hubUpdates' }], orderBy: [{ field: { fieldPath: 'ts' }, direction: 'DESCENDING' }], limit: 1 } }) })
      .then(function (r) { return r.json(); }).then(function (j) { var f = j[0] && j[0].document && j[0].document.fields; return f && f.ts ? +f.ts.integerValue : 0; }).catch(function () { return 0; });
  }
  function seenUpdates() { return +LS.getItem('nxs_upd_seen') || 0; }
  function markUpdatesSeen(ts) { try { LS.setItem('nxs_upd_seen', String(ts || now())); } catch (e) { } }

  /* ---------- Push ---------- */
  function b64uToU8(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); var r = atob(s + '==='.slice((s.length + 3) % 4)), u = new Uint8Array(r.length); for (var i = 0; i < r.length; i++) u[i] = r.charCodeAt(i); return u; }
  function pushSupported() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
  function pushState() {
    if (!pushSupported()) return Promise.resolve('unsupported');
    if (Notification.permission === 'denied') return Promise.resolve('denied');
    return navigator.serviceWorker.getRegistration(HUB).then(function (reg) { return reg ? reg.pushManager.getSubscription() : null; }).then(function (s) { return s ? 'on' : 'off'; }).catch(function () { return 'off'; });
  }
  function pushOn() {
    if (!pushSupported()) return Promise.reject(new Error('Dein Browser unterstützt keine Push-Nachrichten (auf dem iPhone: HUB zum Home-Bildschirm hinzufügen).'));
    return Notification.requestPermission().then(function (p) {
      if (p !== 'granted') throw new Error('Benachrichtigungen sind nicht erlaubt.');
      return navigator.serviceWorker.register(HUB + 'sw.js', { scope: HUB });
    }).then(function () { return navigator.serviceWorker.ready; }).then(function (reg) {
      return fetch(CFW + '/push/key').then(function (r) { return r.json(); }).then(function (j) {
        if (!j.key) throw new Error('Push-Server nicht eingerichtet.');
        return reg.pushManager.getSubscription().then(function (s) { return s || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToU8(j.key) }); });
      });
    }).then(function (sub) {
      return fetch(CFW + '/push/sub', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).then(function (r) { if (!r.ok) throw new Error('Push-Server nicht erreichbar.'); });
    });
  }
  function pushOff() {
    return navigator.serviceWorker.getRegistration(HUB).then(function (reg) { return reg ? reg.pushManager.getSubscription() : null; }).then(function (s) {
      if (!s) return; var ep = s.endpoint;
      return s.unsubscribe().then(function () { return fetch(CFW + '/push/unsub', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: ep }) }).catch(function () { }); });
    });
  }

  window.NXU = { HUB: HUB, CFW: CFW, favs: favs, isFav: isFav, toggleFav: toggleFav, play: play, recent: recent, fmtDur: fmtDur, ago: ago, auth: auth, tok: tok, sync: sync, games: games, latestUpdate: latestUpdate, seenUpdates: seenUpdates, markUpdatesSeen: markUpdatesSeen,
    pushSupported: pushSupported, pushState: pushState, pushOn: pushOn, pushOff: pushOff, onChange: function (f) { listeners.push(f); } };
  addEventListener('storage', function (e) { if (e.key === 'nxs_fav' || e.key === 'nxs_play') emit(); });
  setTimeout(function () { sync(false); }, 1200);
})();
