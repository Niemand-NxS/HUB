/* NxS Bewegung: Mikro-Animationen und FLIP für HUB, Profil und Updates */
(function () {
  'use strict';
  var EZ = 'cubic-bezier(.32,.72,0,1)';
  var calm = window.matchMedia && matchMedia('(prefers-reduced-motion:reduce)').matches;
  var st = document.createElement('style');
  st.textContent =
    'button,a.play,.btn,select,input,header a{transition:background-color .25s,color .25s,border-color .25s,box-shadow .3s,opacity .25s,scale .3s ' + EZ + ',translate .3s ' + EZ + '}' +
    'button:active,a.play:active,.btn:active{scale:.95}' +
    '.card,.g,.u,.kpi div{transition:translate .45s ' + EZ + ',scale .3s ' + EZ + '}.card:active,.g:active{scale:.98}' +
    '@media(hover:hover){.card:hover,.g:hover{translate:0 -3px}a.play:hover,.btn:hover,.pri:hover,#vote button:hover{translate:0 -2px}header a:hover{translate:0 -1px}}' +
    'input:focus,select:focus{box-shadow:0 0 0 3px color-mix(in srgb,currentColor 12%,transparent)}' +
    'h3,.meta span{text-wrap:balance}' +
    '.nm-tabs{position:relative}.nm-tabs>button{box-shadow:none!important}' +
    '.nm-ind{position:absolute;left:0;top:0;height:2px;width:0;border-radius:2px;background:currentColor;pointer-events:none;transition:transform .45s ' + EZ + ',width .45s ' + EZ + '}' +
    '@media(prefers-reduced-motion:reduce){*,*::before,*::after{transition-duration:0s!important}.card:hover,.g:hover{translate:none}}';
  /* NxS: Grau mit dezenten orangen Details */
  st.textContent += ':root{--ora:#c9661f}@media(prefers-color-scheme:dark){:root{--ora:#e8904a}}' +
    '.nm-ind{background:var(--ora)}header a:hover,.meta a:hover,footer a:hover{color:var(--ora)}' +
    'input:focus,select:focus{box-shadow:0 0 0 2px color-mix(in srgb,var(--ora) 55%,transparent)}' +
    '#updl .dot,.u .new{background:var(--ora)}::selection{background:color-mix(in srgb,var(--ora) 30%,transparent)}';
  document.head.appendChild(st);

  /* Unterstrich der Reiter gleitet zum gewählten Eintrag */
  function indicator(group) {
    if (group._nm) return; group._nm = 1;
    var ind = document.createElement('i'); ind.className = 'nm-ind'; ind.setAttribute('aria-hidden', 'true');
    group.classList.add('nm-tabs'); group.appendChild(ind);
    function move() {
      var b = group.querySelector('button[aria-pressed="true"],button.a');
      if (!b || !b.offsetWidth) { ind.style.width = '0'; return; }
      ind.style.width = b.offsetWidth + 'px';
      ind.style.transform = 'translate(' + b.offsetLeft + 'px,' + (b.offsetTop + b.offsetHeight) + 'px)';
    }
    new MutationObserver(move).observe(group, { subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'class', 'hidden'] });
    if (window.ResizeObserver) new ResizeObserver(move).observe(group);
    move();
  }

  /* FLIP: Karten gleiten beim Filtern, Suchen und Favorisieren an ihren neuen Platz */
  var ITEMS = '.grid>li,.sgrid>li,.gl>.g';
  var first = null;
  function visible(e) { return e.offsetParent !== null; }
  function snapshot() {
    if (calm || first || !Element.prototype.animate) return;
    first = new Map();
    document.querySelectorAll(ITEMS).forEach(function (e) { if (visible(e)) first.set(e, e.getBoundingClientRect()); });
    requestAnimationFrame(play);
  }
  function play() {
    var was = first; first = null;
    var changed = false, now = [];
    document.querySelectorAll(ITEMS).forEach(function (e) {
      if (!visible(e)) return;
      var r = e.getBoundingClientRect(), o = was.get(e);
      if (!o || Math.abs(o.left - r.left) > 1 || Math.abs(o.top - r.top) > 1) changed = true;
      now.push([e, o, r]);
    });
    if (!changed && now.length === was.size) return;
    now.forEach(function (x) {
      var e = x[0], o = x[1], r = x[2];
      var onScreen = r.top < innerHeight && r.bottom > 0, wasOn = o && o.top < innerHeight && o.bottom > 0;
      if (!onScreen && !wasOn) return;
      e.classList.add('in');
      e.animate(o ? [{ transform: 'translate(' + (o.left - r.left) + 'px,' + (o.top - r.top) + 'px)' }, { transform: 'none' }]
        : [{ opacity: 0, transform: 'scale(.92)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: EZ });
    });
  }
  window.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('[data-f],[data-v],.fav')) snapshot(); }, true);
  window.addEventListener('input', function (e) { if (e.target.matches && e.target.matches('#q,#gs,#fo')) snapshot(); }, true);

  /* kleiner Hüpfer beim Bewerten und Favorisieren */
  window.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.fav,#vote button');
    if (b && !calm && b.animate) b.animate([{ scale: 1 }, { scale: 1.25 }, { scale: .94 }, { scale: 1 }], { duration: 420, easing: EZ });
  });

  function init() { document.querySelectorAll('.tabs').forEach(indicator); }
  init();
  window.addEventListener('DOMContentLoaded', init);
  new MutationObserver(init).observe(document.body || document.documentElement, { childList: true, subtree: true });
})();

// Saisonmuster: dezent, grau, in den Hintergrund eingewebt. Vorschau: ?season=winter|fruehling|sommer|herbst|xmas|silvester|halloween|ostern
(function () {
  var d = new Date(), m = d.getMonth() + 1, t = d.getDate(), y = d.getFullYear();
  var a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30,
    l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7, n = Math.floor((a + 11 * h + 22 * l) / 451), em = Math.floor((h + l - 7 * n + 114) / 31), ed = (h + l - 7 * n + 114) % 31 + 1;
  var diff = Math.round((new Date(y, m - 1, t) - new Date(y, em - 1, ed)) / 864e5);
  var s = (m === 12 && t <= 26) ? 'xmas' : (m === 12 && t >= 27) || (m === 1 && t === 1) ? 'silvester' : (m === 10 && t >= 24) ? 'halloween' : (diff >= -7 && diff <= 1) ? 'ostern'
    : m === 12 || m <= 2 ? 'winter' : m <= 5 ? 'fruehling' : m <= 8 ? 'sommer' : 'herbst';
  var P = {
    // Formen liegen um den Nullpunkt, ungefähr 28 Einheiten groß
    flake: '<path id="f" d="M0 0V-14M0-9l-4-4M0-9l4-4"/>',
    winter: function () { var o = ''; for (var i = 0; i < 6; i++) o += '<path transform="rotate(' + i * 60 + ')" d="M0 0V-14M0-8l-4-4M0-8l4-4"/>'; return o; },
    tree: '<path d="M0-14l8 10h-4l7 9H-11l7-9h-4zM0 5v7"/>',
    burst: function () { var o = ''; for (var i = 0; i < 10; i++) o += '<path transform="rotate(' + i * 36 + ')" d="M0-6V-14"/>'; return o + '<circle r="1.5"/>'; },
    bat: '<path d="M0-3q2-4 3 0q6-5 12-2q-4 2-3 7q-4-3-6 1q-3-3-6 2q-3-5-6-2q-2-4-6-1q1-5-3-7q6-3 12 2q1-4 3 0z"/>',
    pumpkin: '<ellipse cy="2" rx="13" ry="10"/><ellipse cy="2" rx="6" ry="10"/><path d="M0-8q0-5 5-6"/>',
    egg: '<path d="M0-14c6 0 10 10 10 16a10 11 0 0 1-20 0c0-6 4-16 10-16zM-9-1l4 3 5-4 5 4 4-3"/>',
    flower: function () { var o = ''; for (var i = 0; i < 5; i++) o += '<ellipse transform="rotate(' + i * 72 + ')" cy="-8" rx="4.5" ry="6.5"/>'; return o + '<circle r="2.5"/>'; },
    sun: function () { var o = '<circle r="6"/>'; for (var i = 0; i < 8; i++) o += '<path transform="rotate(' + i * 45 + ')" d="M0-10V-14"/>'; return o; },
    wave: '<path d="M-14 0q3.500-6 7 0t7 0t7 0t7 0"/>',
    leaf: '<path d="M0-14C11-7 11 5 0 11C-11 5-11-7 0-14zM0-9V15M0-2l5-4M0 4l-5-4"/>'
  };
  var KIND = { winter: ['winter', 'winter'], xmas: ['winter', 'tree'], silvester: ['burst', 'winter'], halloween: ['pumpkin', 'bat'], ostern: ['egg', 'flower'], fruehling: ['flower', 'leaf'], sommer: ['sun', 'wave'], herbst: ['leaf', 'leaf'] };
  var q = new URLSearchParams(location.search).get('season'); if (KIND[q]) s = q;
  var get = function (k) { return typeof P[k] === 'function' ? P[k]() : P[k]; };
  // [x, y, Drehung, Größe, Form] – am Kachelrand bleibt Platz, damit nichts abgeschnitten wird
  var g = [[34, 40, 0, 1, 0], [128, 24, 25, .6, 1], [196, 78, -15, .9, 0], [92, 100, 15, .75, 1], [36, 162, -30, .65, 0], [150, 158, 10, 1.05, 1], [210, 208, 35, .6, 0], [88, 212, -10, .8, 1]]
    .map(function (p) { return '<g transform="translate(' + p[0] + ' ' + p[1] + ') rotate(' + p[2] + ') scale(' + p[3] + ')">' + get(KIND[s][p[4]]) + '</g>'; }).join('');
  var url = 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" fill="none" stroke="#000" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">' + g + '</svg>') + '")';
  var st = document.createElement('style');
  st.textContent = 'body::before{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;background:#808080;opacity:.24;-webkit-mask:' + url + ' 0 0/240px 240px;mask:' + url + ' 0 0/240px 240px}';
  document.head.appendChild(st);
})();
