#!/usr/bin/env python3
"""Baut die Testseite neu.html aus index.html und den Dateien in neu/.
Daten, Zuordnung und Karte bleiben dieselben wie in der App, nur die Darstellung ist neu.
Aufruf: python3 scripts/neu_bauen.py index.html neu.html"""
import sys, pathlib
src, ziel = sys.argv[1:3]
N = pathlib.Path(__file__).resolve().parent.parent / 'neu'
h = pathlib.Path(src).read_text(encoding='utf-8')
def r(a, b):
    global h
    if h.count(a) != 1: sys.exit(f'neu_bauen: Stelle {h.count(a)}-mal gefunden: {a[:70]}')
    h = h.replace(a, b)
teil = lambda n: (N / n).read_text(encoding='utf-8')
# Höhe in der Spur behalten (für die Ansicht von der Seite)
r("const S=tr.map(p=>[p[0],p[1],p[2]*1000])", "const S=tr.map(p=>[p[0],p[1],p[2]*1000,p[3]])")
r("  tr.push([a.lat,a.lon,t]);", "  tr.push([a.lat,a.lon,t,a.ground?0:a.alt]);")
r("fetch('index.html?v='+Date.now()", "fetch('neu.html?v='+Date.now()")
r("function render(){\n", "function renderAlt(){\n")
# Erinnerung vor dem Schließen: Minuten einstellbar
r("const NT_MIN=10;", "let NT_MIN=store.get('neuVor',10);")
# Zuordnung kommt vom Server: nichts mehr auf dem Gerät merken, nur zur Not selbst rechnen
r("function trkMerge(j){\n", "function trkMerge(j){\n if(j.zu)ZU={...j.zu,at:Date.now()};ZUR=j.trk||[];\n")
r(" matchBoard();\n learnLandings();\n", " const zentral=zuSetzen();if(!zentral){matchBoard();learnLandings()}\n")
r(" rememberMatches();\n", " if(zentral)STICKY={};else rememberMatches();\n")
r("let LANDED=store.get('landed',{});", "let LANDED={};")
r("let DLAND=store.get('dland',{});", "let DLAND={};")
r("let STICKY=store.get('sticky2',{});", "let STICKY={};")
h = h.replace("store.set('landed',LANDED)", "0").replace("store.set('dland',DLAND)", "0").replace("store.set('sticky2',STICKY)", "0")
r("const howOf=p=>{const f=p&&p.fl;if(!f)return null;", "const howOf=p=>{const f=p&&p.fl;if(!f)return null;if(f.zu&&f.p===p)return f.zu.how;")
r("function livePos(p){\n", "function livePos(p){\n if(!p.ghost){const e=nEndPos(p);if(e)return e}\n")
# Umschalter über der Karte: Orte, Flugnummern und Randpfeile weichen ihm aus
r('const RINGS=[[0,0,54,54],[VW-62,0,VW,168],[0,VH-38,210,VH]];', 'const RINGS=[[0,0,54,54],[VW-62,0,VW,168],[0,VH-38,210,VH]];{const q=nSperr();if(q)RINGS.push(q)}')
r("x=cx+dx*t;y=cy+dy*t;\n   }", "x=cx+dx*t;y=cy+dy*t;const q=nSperr();if(q&&x>q[0]-14&&x<q[2]+14&&y>q[1]-14&&y<q[3]+14){if(q[2]-x<x-q[0]+60)x=q[2]+22;else y=q[3]+20}\n   }")
# Stehen zwei Flieger am selben Fleck, rücken sie nebeneinander; der angeklickte ist hell, die anderen treten zurück
r("  items.sort((a,b)=>(b.k==='oth')-(a.k==='oth'));", "  items.sort((a,b)=>(b.k==='oth')-(a.k==='oth'));{const Q=items.filter(q=>q.k!=='oth').sort((a,b)=>a.x-b.x);for(let n=0;n<4;n++)for(let i=0;i<Q.length;i++)for(let j=i+1;j<Q.length;j++){const a=Q[i],b=Q[j],dx=b.x-a.x,dy=b.y-a.y,l=Math.hypot(dx,dy);if(l>=25)continue;const w=(25-l)/2+.2,ux=l>2?dx/l:1,uy=l>2?dy/l:0;a.x-=ux*w;b.x+=ux*w;a.y-=uy*w;b.y+=uy*w}}")
# Angeklickter Flug: Innsbruck, Strecke und Flieger ganz im Bild, frei von den Knöpfen
r(" view.cx=(x0+x1)/2+(side?(L?-1:1)*side/2:26)*view.u;view.cy=(y0+y1)/2+(top?-1:1)*low/2*view.u;st.range=0;renderScope();", " const q=nSperr(),ob=q?q[3]+22:0;if(q&&!low)view.u=Math.min(20,Math.max(.03,(x1-x0)/Math.max(80,VW-150-side),(y1-y0)/Math.max(80,VH-ob-44)));view.cx=(x0+x1)/2+(side?(L?-1:1)*side/2:26)*view.u;view.cy=(y0+y1)/2+(top?-1:1)*low/2*view.u-(q&&!low?(ob-44)/2*view.u:0);if(q&&!dazu){const D=planes.filter(o=>{if(o===p||kindOf(o)==='oth'||o.lat==null)return false;const [a,b]=km(...livePos(o)),x=px(a),y=py(b);return x>q[0]-16&&x<q[2]+16&&y>-60&&y<q[3]+16});if(D.length)return fitTrack(p,D)}st.range=0;renderScope();")
r("function fitTrack(p){\n if(!p||!VW)return;const P=[[0,0],km(p.lat,p.lon)],", "function fitTrack(p,dazu){                                               // dazu: andere Flieger, die sonst unter den Knöpfen lägen\n if(!p||!VW)return;const P=[[0,0],km(p.lat,p.lon),...(dazu||[]).map(o=>km(...livePos(o)))],")
# Flugzeuge auf der flachen Karte: kleiner, ohne weißen Rand
h = h.replace('fill="${c}" stroke="#fff" stroke-width="1.1" stroke-linejoin="round" paint-order="stroke" transform="rotate(${rot.toFixed(0)}) scale(${k===\'oth\'?1.3:2.4})"/>', 'fill="${c}" stroke="var(--bg)" stroke-width="1" stroke-linejoin="round" paint-order="stroke" transform="rotate(${rot.toFixed(0)}) scale(${k===\'oth\'?1.2:1.9})"/>')
i = h.index('<path d="${PLANE}" fill="none" stroke="${k===\'oth\'?'); j = h.index('/>', i) + 2; h = h[:i] + h[j:]
# Feine Karte rund um Innsbruck
r('''  h+=`<path d="${geoPath(KM.borders,false)}" fill="none" stroke="var(--geo)" stroke-width="1" stroke-dasharray="5 4" stroke-linecap="round"/>`;\n''', '''  h+=`<path d="${geoPath(KM.borders,false)}" fill="none" stroke="var(--geo)" stroke-width="1" stroke-dasharray="5 4" stroke-linecap="round"/>`;\n  h+=nNahKarte();\n''')
start = "requestAnimationFrame(()=>{setRange(st.range||100);render()});load().then(()=>loadLive());\n}\n</script>"
r(start, 'const GNAH=' + teil('geo_nah.json') + ';\n' + teil('radar.js') + teil('ansicht.js') + "requestAnimationFrame(()=>render());load().then(()=>loadLive());\n}\n</script>")
i = h.index('<button id="toMap"></button>')
h = h[:i] + '<style>\n' + teil('ansicht.css') + '</style>\n' + teil('ansicht.html') + h[i:]
# Flache Karte: zwei Finger wie bei Fotos, was unter den Fingern liegt, bleibt dort
r("   if(last)zoomAt(last.d/d,VW/2,VH/2); // Zoomen um die Kartenmitte\n", "   if(last){view.cx-=(mx-last.mx)*view.u;view.cy-=(my-last.my)*view.u;zoomAt(last.d/d,mx,my)}\n")
r('<title>', '<meta name="robots" content="noindex">\n<title>Neu · ')
pathlib.Path(ziel).write_text(h, encoding='utf-8')
print('neu.html', len(h))
