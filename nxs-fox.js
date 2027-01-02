/* Fuchs-Maskottchen (Test). An: ?fuchs=1, aus: ?fuchs=0. Am PC folgt er dem Mauszeiger, am Handy fliegt er frei. */
(function () {
  'use strict';
  var LS = window.localStorage, q = new URLSearchParams(location.search).get('fuchs');
  try { if (q === '1') LS.setItem('nxs_fox', '1'); if (q === '0') LS.removeItem('nxs_fox'); if (LS.getItem('nxs_fox') !== '1') return; } catch (e) { if (q !== '1') return; }
  var calm = matchMedia('(prefers-reduced-motion:reduce)').matches, mouse = matchMedia('(pointer:fine)').matches;
  var el = document.createElement('div'); el.id = 'fox'; el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<style>#fox{position:fixed;left:0;top:0;width:46px;height:46px;pointer-events:none;z-index:60;will-change:transform}#fox svg{display:block;overflow:visible}' +
    '#fox *{transform-box:fill-box}#fox .ear,#fox .head,#fox .tail,#fox .body{transition:transform .35s cubic-bezier(.34,1.56,.64,1)}' +
    '#fox .ear{transform-origin:50% 100%}#fox .head{transform-origin:50% 70%}#fox .tail{transform-origin:10% 90%;animation:fxtail 1.6s ease-in-out infinite}@keyframes fxtail{50%{transform:rotate(14deg)}}' +
    '#fox .eo{transform-origin:center;transition:transform .12s}#fox .happy,#fox .zu{display:none}' +
    '#fox.blink .eo{transform:scaleY(.1)}#fox.freude .eo,#fox.schlaf .eo{display:none}#fox.freude .happy{display:block}#fox.schlaf .zu{display:block}' +
    '#fox.neugier .head{transform:rotate(-14deg)}#fox.neugier .eo{transform:scale(1.35)}#fox.traurig .ear.a{transform:rotate(-55deg)}#fox.traurig .ear.b{transform:rotate(55deg)}#fox.traurig .head{transform:translateY(3px)}' +
    '#fox.liest .head{transform:translateY(3px) rotate(8deg)}#fox.flitzt .ear.a{transform:rotate(-30deg)}#fox.flitzt .ear.b{transform:rotate(30deg)}#fox.schlaf .head{transform:translateY(5px) rotate(10deg)}#fox.schlaf .tail{animation-duration:4s}</style>' +
    '<svg viewBox="0 0 64 64" width="46" height="46">' +
    '<g class="tail"><path d="M40 52C58 56 66 40 58 30C57 40 50 44 40 43Z" fill="#e07a35"/><path d="M58 30C62 35 63 41 60 45C56 43 55 37 58 30Z" fill="#fbf4ea"/></g>' +
    '<g class="body"><path d="M20 38h22c4 8 3 17-2 20H22c-5-3-6-12-2-20Z" fill="#e07a35"/><path d="M26 44h10c1 6-1 11-5 13-4-2-6-7-5-13Z" fill="#fbf4ea"/></g>' +
    '<g class="head"><path class="ear a" d="M12 24 14 4l15 13Z" fill="#c9652a"/><path class="ear b" d="M50 24 48 4 33 17Z" fill="#c9652a"/>' +
    '<path d="M8 25C13 15 22 13 31 13s18 2 23 12C50 37 40 45 31 45S12 37 8 25Z" fill="#ea8a42"/><path d="M8 25c8 0 16 5 23 10 7-5 15-10 23-10-4 12-14 20-23 20S12 37 8 25Z" fill="#fbf4ea"/>' +
    '<ellipse class="eo" cx="22" cy="26" rx="2.6" ry="3.2" fill="#2b1a10"/><ellipse class="eo" cx="40" cy="26" rx="2.6" ry="3.2" fill="#2b1a10"/>' +
    '<path class="happy" d="M18 27q4-6 8 0M36 27q4-6 8 0" fill="none" stroke="#2b1a10" stroke-width="2.4" stroke-linecap="round"/><path class="zu" d="M18 26q4 3 8 0M36 26q4 3 8 0" fill="none" stroke="#2b1a10" stroke-width="2.2" stroke-linecap="round"/>' +
    '<ellipse cx="31" cy="39" rx="3.4" ry="2.6" fill="#2b1a10"/></g></svg>';
  function start() {
    document.body.appendChild(el);
    var x = innerWidth - 80, y = innerHeight - 110, tx = x, ty = y, mood = '', until = 0, last = Date.now(), flip = 1, roam = 0, hop = 0;
    function feel(m, ms) { mood = m; until = Date.now() + (ms || 900); el.className = m; }
    function awake() { last = Date.now(); if (mood === 'schlaf') feel('', 0); }
    addEventListener('pointermove', function (e) { awake(); if (mouse && e.pointerType === 'mouse') { tx = e.clientX + 16; ty = e.clientY + 14; } }, true);
    addEventListener('pointerdown', function (e) { awake(); if (!mouse) { tx = e.clientX - 23; ty = e.clientY - 60; roam = Date.now() + 2500; } }, true);
    addEventListener('click', function (e) {
      var t = e.target.closest ? e.target : null; if (!t) return;
      hop = Date.now();
      if (t.closest('#vote [data-v="-1"]')) feel('traurig', 1600);
      else if (t.closest('#vote,.fav,#da,.play,a.slide b')) feel('freude', 1600);
      else if (t.closest('a.card')) feel('neugier', 1400);
      else feel('freude', 600);
    }, true);
    addEventListener('pointerover', function (e) { if (e.target.closest && e.target.closest('.card,.slide') && Date.now() > until) feel('neugier', 1000); }, true);
    addEventListener('input', function () { awake(); feel('liest', 1200); }, true);
    addEventListener('scroll', function () { awake(); if (Date.now() > until || mood === 'flitzt') feel('flitzt', 350); }, { passive: true, capture: true });
    (function blink() { setTimeout(function () { if (!mood) { el.classList.add('blink'); setTimeout(function () { el.classList.remove('blink'); }, 140); } blink(); }, 2200 + Math.random() * 3000); })();
    var prev = 0;
    (function frame(t) {
      requestAnimationFrame(frame);
      var n = Date.now(), dt = Math.min((t - prev) / 1000, 0.05) || 0.016; prev = t;
      if (mood && mood !== 'schlaf' && n > until) { mood = ''; el.className = ''; }
      if (!mood && n - last > 20000) { mood = 'schlaf'; el.className = mood; }
      // über der offenen Infoseite bleiben
      var dlg = document.querySelector('dialog[open]'), host = dlg || document.body; if (el.parentNode !== host) host.appendChild(el);
      if (!mouse && mood !== 'schlaf' && !calm && n > roam) { roam = n + 2000 + Math.random() * 2500; tx = 10 + Math.random() * (innerWidth - 70); ty = 60 + Math.random() * (innerHeight - 140); }
      var k = 1 - Math.exp(-dt * (mouse ? 9 : 1.6)), ox = x;
      if (calm) { tx = innerWidth - 62; ty = innerHeight - 70; }
      x += (Math.max(0, Math.min(tx, innerWidth - 48)) - x) * k; y += (Math.max(0, Math.min(ty, innerHeight - 48)) - y) * k;
      if (Math.abs(x - ox) > 0.4) flip = x > ox ? -1 : 1;
      var bob = calm ? 0 : Math.sin(t / (mouse ? 420 : 260)) * (mouse ? 1.5 : 5), h = (n - hop) / 380;
      if (h >= 0 && h < 1 && !calm) bob -= Math.sin(h * Math.PI) * 16;
      el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + (y + bob).toFixed(1) + 'px) scaleX(' + flip + ') rotate(' + Math.max(-12, Math.min(12, -Math.abs(x - ox) * 1.4)) + 'deg)';
    })(0);
  }
  if (document.body) start(); else addEventListener('DOMContentLoaded', start);
})();
