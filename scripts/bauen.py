#!/usr/bin/env python3
"""Baut aus src/ die fertige Website: eine einzige index.html, damit nie alte und neue Teile gemischt geladen werden.
Aufruf: python3 scripts/bauen.py <ausgabeordner>. Bricht mit Fehler ab, wenn etwas fehlt; dann wird nichts veröffentlicht."""
import base64, hashlib, json, pathlib, re, shutil, sys

WURZEL = pathlib.Path(__file__).resolve().parent.parent
SRC, ZIEL = WURZEL / 'src', pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else WURZEL / 'site')
lies = lambda n: (SRC / n).read_text(encoding='utf-8')


def ersetze(text, marke, inhalt):
    if text.count(marke) != 1:
        sys.exit(f'bauen: {marke} kommt {text.count(marke)}-mal vor, erwartet ist genau einmal')
    return text.replace(marke, inhalt)


regeln = json.loads((WURZEL / 'rules.json').read_text(encoding='utf-8'))
for name, r in {'default': regeln['default'], **regeln['airlines']}.items():
    if not 0 < r['close'] < r['open'] <= 600:
        sys.exit(f'bauen: rules.json, {name}: open muss größer als close sein (Minuten vor Abflug)')
regeln.pop('_hinweis', None)

# Die Seite liegt unter gelb/ (so ist sie auf den Geräten abgelegt), / leitet dorthin weiter
skript = '{\n' + lies('kern.js') + 'const GNAH=' + lies('geo_nah.json').strip() + ';\n' + ''.join(map(lies, ('radar.js', 'logik.js', 'lage.js', 'ansicht.js', 'start.js'))) + '}\n'
skript = ersetze(skript, '/*REGELN*/{}', json.dumps(regeln, ensure_ascii=False, separators=(',', ':')))
stil, inhalt, seite = lies('ansicht.css'), ersetze(lies('ansicht.html'), '{{FENSTER}}', lies('fenster.html')), lies('seite.html')
bau = hashlib.sha256((skript + stil + inhalt + seite).encode()).hexdigest()[:12]
skript = ersetze(skript, '/*BAU*/', bau)
if '</script' in skript.lower():
    sys.exit('bauen: „</script“ im Skript würde die Seite zerreißen')
skripthash = 'sha256-' + base64.b64encode(hashlib.sha256(skript.encode()).digest()).decode()
for marke, wert in {'STIL': stil, 'INHALT': inhalt, 'SKRIPTHASH': skripthash, 'SKRIPT': skript}.items():
    seite = ersetze(seite, '{{' + marke + '}}', wert)
if re.search(r'\{\{[A-Z]+\}\}', seite):
    sys.exit('bauen: Platzhalter übrig')
weiter = '<!DOCTYPE html><html lang="de"><meta charset="utf-8"><title>Bandplan</title><meta name="robots" content="noindex"><meta http-equiv="refresh" content="1;url=gelb/"><script>location.replace("gelb/"+location.search)</script><p><a href="gelb/">Weiter zu Bandplan</a></p></html>\n'
(ZIEL / 'gelb').mkdir(parents=True, exist_ok=True)
for ort, text in {'gelb/index.html': seite, 'index.html': weiter, 'neu.html': weiter, 'gelb/fassung.json': json.dumps({'bau': bau}), 'fassung.json': json.dumps({'bau': bau})}.items():   # die äußere fassung.json lesen alte, noch offene Seiten: Sie laden sich neu und landen hier
    (ZIEL / ort).write_text(text, encoding='utf-8', newline='\n')
print(f'gebaut: {len(seite) // 1024} KB, Bau {bau}')
for n in ('geo.json', 'robots.txt', 'sw.js', 'rules.json', 'symbol.png', 'symbol-klein.png'):   # rules.json liest auch der Server (Meldungen)
    shutil.copy(WURZEL / n, ZIEL / n)
shutil.copytree(WURZEL / 'fonts', ZIEL / 'fonts', dirs_exist_ok=True)
