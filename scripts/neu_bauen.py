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
# Feine Karte rund um Innsbruck
r('''  h+=`<path d="${geoPath(KM.borders,false)}" fill="none" stroke="var(--geo)" stroke-width="1" stroke-dasharray="5 4" stroke-linecap="round"/>`;\n''', '''  h+=`<path d="${geoPath(KM.borders,false)}" fill="none" stroke="var(--geo)" stroke-width="1" stroke-dasharray="5 4" stroke-linecap="round"/>`;\n  h+=nNahKarte();\n''')
start = "requestAnimationFrame(()=>{setRange(st.range||100);render()});load().then(()=>loadLive());\n}\n</script>"
r(start, 'const GNAH=' + teil('geo_nah.json') + ';\n' + teil('radar.js') + teil('ansicht.js') + "requestAnimationFrame(()=>render());load().then(()=>loadLive());\n}\n</script>")
i = h.index('<button id="toMap"></button>')
h = h[:i] + '<style>\n' + teil('ansicht.css') + '</style>\n' + teil('ansicht.html') + h[i:]
r('<title>', '<meta name="robots" content="noindex">\n<title>Neu · ')
pathlib.Path(ziel).write_text(h, encoding='utf-8')
print('neu.html', len(h))
