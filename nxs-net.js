(function () {
  'use strict';
  /* --- NxS-Net: erst direkt, bei Fehler über den Cloudflare-Relay (cloudflare/worker.js) --- */
  var CF = 'https://nxs-relay.lia-clu.workers.dev'; // z. B. 'https://relay.deine-domain.de' (leer = aus)
  var CFMAP = { 'firestore.googleapis.com': '/fs', 'identitytoolkit.googleapis.com': '/idt', 'securetoken.googleapis.com': '/sts' };
  function cfOn() { try { return +localStorage.getItem('nxs_cf') > Date.now(); } catch (e) { return false; } }
  function cfSet(on) { try { if (on) localStorage.setItem('nxs_cf', Date.now() + 600000); else localStorage.removeItem('nxs_cf'); } catch (e) { } }
  if (CF && !window.__nxsNet) {
    window.__nxsNet = 1;
    var rawFetch = window.fetch.bind(window);
    window.fetch = function (i, o) {
      var u = typeof i === 'string' ? i : '', m = /^https:\/\/([^\/]+)(\/.*)$/.exec(u), alt = m && CFMAP[m[1]] ? CF + CFMAP[m[1]] + m[2] : null;
      if (!alt) return rawFetch(i, o);
      if (cfOn()) return rawFetch(alt, o).catch(function () { cfSet(0); return rawFetch(i, o); });
      var ctl = window.AbortController ? new AbortController() : null, tm = ctl && setTimeout(function () { ctl.abort(); }, 7000);
      var o2 = ctl && !(o && o.signal) ? Object.assign({}, o, { signal: ctl.signal }) : o;
      return rawFetch(i, o2).then(function (r) { clearTimeout(tm); return r; }, function () {
        clearTimeout(tm);
        return rawFetch(alt, o).then(function (r) { cfSet(1); return r; });
      });
    };
  }
})();
