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

skript = '{\n' + lies('kern.js') + 'const GNAH=' + lies('geo_nah.json').strip() + ';\n' + lies('radar.js') + lies('ansicht.js') + '}\n'
skript = ersetze(skript, '/*REGELN*/{}', json.dumps(regeln, ensure_ascii=False, separators=(',', ':')))
stil, inhalt, rahmen = lies('grund.css') + lies('ansicht.css'), lies('ansicht.html'), lies('seite.html')
bau = hashlib.sha256((skript + stil + inhalt + rahmen).encode()).hexdigest()[:12]
skript = ersetze(skript, '/*BAU*/', bau)
if '</script' in skript.lower():
    sys.exit('bauen: „</script“ im Skript würde die Seite zerreißen')

seite = ersetze(rahmen, '{{STIL}}', stil)
seite = ersetze(seite, '{{INHALT}}', inhalt)
seite = ersetze(seite, '{{SKRIPTHASH}}', 'sha256-' + base64.b64encode(hashlib.sha256(skript.encode()).digest()).decode())
seite = ersetze(seite, '{{SKRIPT}}', skript)
if re.search(r'\{\{[A-Z]+\}\}', seite):
    sys.exit('bauen: Platzhalter übrig')

ZIEL.mkdir(parents=True, exist_ok=True)
(ZIEL / 'index.html').write_text(seite, encoding='utf-8', newline='\n')
(ZIEL / 'fassung.json').write_text(json.dumps({'bau': bau}), encoding='utf-8')
(ZIEL / 'neu.html').write_text('<!DOCTYPE html><meta charset="utf-8"><title>Bandplan</title><meta name="robots" content="noindex"><meta http-equiv="refresh" content="0;url=./"><p><a href="./">Bandplan ist umgezogen</a></p>\n', encoding='utf-8')   # alte Lesezeichen
for n in ('geo.json', 'robots.txt', 'sw.js', 'rules.json', 'symbol.png', 'symbol-klein.png'):   # rules.json liest auch der Server (Meldungen)
    shutil.copy(WURZEL / n, ZIEL / n)
shutil.copytree(WURZEL / 'fonts', ZIEL / 'fonts', dirs_exist_ok=True)
print(f'gebaut: {len(seite) // 1024} KB, Bau {bau}')
