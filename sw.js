/* NxS HUB – Service Worker: zeigt Push-Benachrichtigungen für neue Updates. Die Push-Nachricht selbst hat keinen Inhalt,
   den Text holt sich das Gerät aus Firestore (hubUpdates). */
var FS = 'https://firestore.googleapis.com/v1/projects/hub-infos/databases/(default)/documents:runQuery?key=AIzaSyCiMQjFS-J8J8yQKyBiod51qoAEccQjCGM';
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('push', function (e) {
  e.waitUntil((async function () {
    var title = 'Neues im NxS HUB', body = 'Es gibt ein Update.';
    try {
      var r = await fetch(FS, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'hubUpdates' }], orderBy: [{ field: { fieldPath: 'ts' }, direction: 'DESCENDING' }], limit: 1 } }) });
      var j = await r.json(), f = j[0] && j[0].document && j[0].document.fields;
      if (f) {
        var g = function (k) { return f[k] && (f[k].stringValue || '') || ''; };
        title = (g('gt') || 'NxS HUB') + (g('v') ? ' ' + (/^v/i.test(g('v')) ? g('v') : 'v' + g('v')) : '') + ' – Update';
        body = g('text').slice(0, 160) || body;
      }
    } catch (x) { }
    await self.registration.showNotification(title, { body: body, icon: 'icons/icon-192.png', badge: 'icons/favicon-32.png', tag: 'nxs-update', renotify: true, data: { url: 'updates.html' } });
  })());
});
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var url = new URL((e.notification.data && e.notification.data.url) || 'updates.html', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (cs) {
    for (var i = 0; i < cs.length; i++) if (cs[i].url.indexOf(self.registration.scope) === 0 && 'focus' in cs[i]) { cs[i].navigate(url); return cs[i].focus(); }
    return self.clients.openWindow(url);
  }));
});
