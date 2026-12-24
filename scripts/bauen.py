#!/usr/bin/env python3
"""Baut aus src/ die fertige Website: je Ansicht (Original, gelb/) eine einzige index.html, damit nie alte und neue Teile gemischt geladen werden.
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



def seite_bauen(ansicht, stil, inhalt, basis, kopf, titel, klasse, name):
    """Setzt eine Seite zusammen: Kern, Radar und Logik sind für alle Ansichten gleich, nur die Ansicht selbst ist verschieden."""
    skript = '{\n' + lies('kern.js') + 'const GNAH=' + lies('geo_nah.json').strip() + ';\n' + lies('radar.js') + lies('logik.js') + lies('lage.js') + ansicht + lies('start.js') + '}\n'
    skript = ersetze(skript, '/*REGELN*/{}', json.dumps(regeln, ensure_ascii=False, separators=(',', ':')))
    seite = lies('seite.html').replace('{{NAME}}', name)
    for marke, wert in {'BASIS': basis, 'KOPF': kopf, 'TITEL': titel, 'KLASSE': klasse}.items():
        seite = ersetze(seite, '{{' + marke + '}}', wert)
    inhalt = ersetze(inhalt, '{{FENSTER}}', lies('fenster.html'))
    bau = hashlib.sha256((skript + stil + inhalt + seite).encode()).hexdigest()[:12]
    skript = ersetze(skript, '/*BAU*/', bau)
    if '</script' in skript.lower():
        sys.exit('bauen: „</script“ im Skript würde die Seite zerreißen')
    seite = ersetze(ersetze(seite, '{{STIL}}', stil), '{{INHALT}}', inhalt)
    seite = ersetze(seite, '{{SKRIPTHASH}}', 'sha256-' + base64.b64encode(hashlib.sha256(skript.encode()).digest()).decode())
    seite = ersetze(seite, '{{SKRIPT}}', skript)
    if re.search(r'\{\{[A-Z]+\}\}', seite):
        sys.exit('bauen: Platzhalter übrig')
    return seite, bau


SEITEN = {'': seite_bauen(lies('ansicht.js'), lies('grund.css') + lies('ansicht.css'), lies('ansicht.html'), "'none'", '', 'Bandplan · INN', 'neu', 'Bandplan'),
          'gelb/': seite_bauen(lies('gelb/gelb.js'), lies('gelb/gelb.css'), lies('gelb/gelb.html'), "'self'", '<base href="../">\n', 'Bandplan gelb · INN', 'gelb', 'Bandplan gelb')}
ZIEL.mkdir(parents=True, exist_ok=True)
for ort, (seite, bau) in SEITEN.items():
    (ZIEL / ort).mkdir(exist_ok=True)
    (ZIEL / ort / 'index.html').write_text(seite, encoding='utf-8', newline='\n')
    (ZIEL / ort / 'fassung.json').write_text(json.dumps({'bau': bau}), encoding='utf-8')
    print(f'gebaut: {ort or "/"} {len(seite) // 1024} KB, Bau {bau}')
(ZIEL / 'neu.html').write_text('<!DOCTYPE html><meta charset="utf-8"><title>Bandplan</title><meta name="robots" content="noindex"><meta http-equiv="refresh" content="0;url=./"><p><a href="./">Bandplan ist umgezogen</a></p>\n', encoding='utf-8')   # alte Lesezeichen
for n in ('geo.json', 'robots.txt', 'sw.js', 'rules.json', 'symbol.png', 'symbol-klein.png'):   # rules.json liest auch der Server (Meldungen)
    shutil.copy(WURZEL / n, ZIEL / n)
shutil.copytree(WURZEL / 'fonts', ZIEL / 'fonts', dirs_exist_ok=True)
