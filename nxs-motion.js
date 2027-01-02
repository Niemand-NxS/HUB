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
