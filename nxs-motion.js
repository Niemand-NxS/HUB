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
  // Szenen: Frühling = Äste wachsen von den Seiten, Sommer = warmes Licht, Herbst = bunte Blätter fallen
  var still = window.matchMedia && matchMedia('(prefers-reduced-motion:reduce)').matches;
  function layer(tag, css) { var e = document.createElement(tag); e.setAttribute('aria-hidden', 'true'); e.style.cssText = 'position:fixed;pointer-events:none;z-index:5;' + css; document.body.appendChild(e); return e; }
  if (s === 'fruehling') {
    var bloom = function (x, y, r, d, col) {
      var p = ''; for (var i = 0; i < 5; i++) p += '<ellipse transform="rotate(' + i * 72 + ')" cy="-7" rx="4.6" ry="6.6" fill="' + col + '"/>';
      return '<g transform="translate(' + x + ' ' + y + ') scale(' + r + ')"><g class="nb" style="animation-delay:' + d + 's">' + p + '<circle r="3" fill="#e8c262"/></g></g>';
    };
    var tw = function (d, w, del) { return '<path class="ng" pathLength="1" d="' + d + '" stroke-width="' + w + '" style="animation-delay:' + del + 's"/>'; };
    var green = function (x, y, a, d) { return '<g transform="translate(' + x + ' ' + y + ') rotate(' + a + ')"><path class="nb" style="animation-delay:' + d + 's" d="M0 0C7-9 20-8 26 0C20 8 7 9 0 0z" fill="#8fae72"/></g>'; };
    var branch = '<g fill="none" stroke="#7a6a5e" stroke-linecap="round">' + tw('M-6 70C50 78 80 120 130 128S205 118 245 145', 7, 0) + tw('M62 94C85 60 115 52 150 50', 4, .7) + tw('M122 127C135 165 160 190 192 196', 3.5, 1.1) + tw('M190 125C205 100 225 92 250 92', 2.5, 1.5) + '</g>' +
      green(96, 66, -30, 1.5) + green(160, 123, 25, 1.9) + green(150, 180, 60, 2.1) + green(40, 76, 55, 1.2) +
      bloom(150, 50, 1.2, 1.7, '#f0c4cf') + bloom(116, 56, .8, 1.5, '#fbe9ee') + bloom(245, 145, 1.1, 2.3, '#f0c4cf') + bloom(192, 196, 1.25, 2.4, '#fbe9ee') + bloom(250, 92, .85, 2.6, '#f0c4cf') + bloom(82, 110, .9, 1.4, '#fbe9ee') + bloom(205, 128, .7, 2.5, '#f0c4cf');
    var svg = function (vb, css, inner) { layer('div', css).innerHTML = '<svg viewBox="' + vb + '" width="100%" style="display:block;overflow:visible">' + inner + '</svg>'; };
    svg('0 0 270 220', 'left:0;top:12vh;width:min(30vw,300px)', branch);
    svg('0 0 270 220', 'right:0;top:48vh;width:min(30vw,300px);transform:scaleX(-1)', branch);
    var meadow = tw('M30 100Q26 70 34 48', 2.5, .4) + tw('M62 100Q70 80 66 66', 2.5, .8) + tw('M95 100Q92 88 100 78', 2.5, 1.1);
    var m2 = '<g fill="none" stroke="#8fae72" stroke-linecap="round">' + meadow + '</g>' + bloom(34, 46, 1.2, 1.4, '#f0c4cf') + bloom(66, 64, 1, 1.8, '#c9c2ea') + bloom(100, 76, .8, 2, '#f6dd9a');
    svg('0 0 130 100', 'left:0;bottom:0;width:min(20vw,150px)', m2);
    svg('0 0 130 100', 'right:0;bottom:0;width:min(20vw,150px);transform:scaleX(-1)', m2);
    var css = document.createElement('style');
    css.textContent = '.ng{stroke-dasharray:1;stroke-dashoffset:1;animation:ngrow 1.6s cubic-bezier(.4,0,.2,1) forwards}.nb{transform-box:fill-box;transform-origin:center;scale:0;animation:nbloom .7s cubic-bezier(.34,1.56,.64,1) forwards}@keyframes ngrow{to{stroke-dashoffset:0}}@keyframes nbloom{to{scale:1}}@media(prefers-reduced-motion:reduce){.ng{animation:none;stroke-dashoffset:0}.nb{animation:none;scale:1}}';
    document.head.appendChild(css);
  }
  if (s === 'sommer') {
    layer('div', 'inset:0;background:radial-gradient(120% 90% at 85% -10%,rgba(255,214,130,.9),rgba(255,226,170,.45) 40%,rgba(255,240,210,.25) 75%);mix-blend-mode:soft-light');
    layer('div', 'inset:0;background:radial-gradient(60% 50% at 90% -5%,rgba(255,220,140,.18),transparent 70%);mix-blend-mode:screen');
  }
  if (s === 'herbst' && !still) {
    var cv = layer('canvas', 'inset:0;width:100%;height:100%'), x = cv.getContext('2d'), W, H, COLS = ['#c4572f', '#d98a2b', '#b8342c', '#d6b13a', '#8f5a2c', '#7f8c3a'];
    var size = function () { var r = Math.min(2, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * r; cv.height = H * r; x.setTransform(r, 0, 0, r, 0, 0); };
    size(); addEventListener('resize', size);
    var make = function (top) { return { x: Math.random() * W, y: top ? -20 : Math.random() * H, s: .45 + Math.random() * .5, v: 22 + Math.random() * 30, a: Math.random() * 6.3, w: Math.random() * 2 - 1, p: Math.random() * 6.3, c: COLS[Math.random() * COLS.length | 0] }; };
    var L = []; for (var i = 0, N = Math.min(28, W / 38 | 0); i < N; i++) L.push(make(false));
    var leaf = new Path2D('M0-16C12-9 13 6 0 13C-13 6-12-9 0-16z'), vein = new Path2D('M0-11V19'), last = 0;
    requestAnimationFrame(function step(t) {
      var dt = Math.min(.05, (t - last) / 1000); last = t; x.clearRect(0, 0, W, H);
      L.forEach(function (f, i) {
        f.y += f.v * dt; f.p += dt * 1.4; f.x += Math.sin(f.p) * 28 * dt; f.a += f.w * dt;
        if (f.y > H + 20) L[i] = f = make(true);
        x.save(); x.translate(f.x, f.y); x.rotate(f.a); x.scale(f.s * (.4 + .6 * Math.abs(Math.cos(f.p * .8))), f.s);
        x.globalAlpha = .85; x.fillStyle = f.c; x.fill(leaf); x.strokeStyle = 'rgba(60,35,20,.45)'; x.lineWidth = 1.2; x.stroke(vein); x.restore();
      });
      requestAnimationFrame(step);
    });
  }
})();
