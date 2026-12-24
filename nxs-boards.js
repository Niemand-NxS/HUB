/* Rekordlisten für HUB und Profil */
const TIME=t=>Math.floor(t/60)+':'+(t%60).toFixed(3).padStart(6,'0'),MIN=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0'),PTS=t=>Math.round(t).toLocaleString('de-DE'),SC=t=>Math.round(t)+' / 100';
const BOARDS={
Ideallinie:[['Waldpark','ideallinie-waldpark',1,TIME],['Küstenring','ideallinie-kuestenring',1,TIME],['Alpenpass','ideallinie-alpenpass',1,TIME],['Nürburgring GP','ideallinie-nuerburgring-gp',1,TIME],['Nordschleife','ideallinie-nordschleife',1,TIME]],
surfer:[['Endlos · Alle Zonen','surfer-e',0,PTS],['Staubgürtel','surfer-z0',0,PTS],['Eisfeld','surfer-z1',0,PTS],['Glutzone','surfer-z2',0,PTS],['Trümmerfeld','surfer-z3',0,PTS],['Amethyst-Nebel','surfer-z4',0,PTS],['Sporengarten','surfer-z5',0,PTS],['Dünenring','surfer-z6',0,PTS]],
'Zug-Sim':[['Birkenau → Seeblick','zugsim-birkenau',0,SC],['Talwacht → Klammbrück','zugsim-klamm',0,SC],['Möwenbucht → Leuchtturm','zugsim-kueste',0,SC],['Waldkreuz → Hochmark','zugsim-hochwald',0,SC]],
Atemius:[['Überlebenszeit','atemius-ueberleben',0,MIN]],
'ATEMIUS-Core':[['Überlebenszeit','atemius-core-ueberleben',0,MIN]],
'Neon-Flight':[['Endlos','neonflight-endlos',0,PTS]]};
