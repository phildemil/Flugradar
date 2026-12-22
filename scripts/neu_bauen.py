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
start = "requestAnimationFrame(()=>{setRange(st.range||100);render()});load().then(()=>loadLive());\n}\n</script>"
r(start, teil('radar.js') + teil('ansicht.js') + "requestAnimationFrame(()=>render());load().then(()=>loadLive());\n}\n</script>")
i = h.index('<button id="toMap"></button>')
h = h[:i] + '<style>\n' + teil('ansicht.css') + '</style>\n' + teil('ansicht.html') + h[i:]
r('<title>', '<meta name="robots" content="noindex">\n<title>Neu · ')
pathlib.Path(ziel).write_text(h, encoding='utf-8')
print('neu.html', len(h))
