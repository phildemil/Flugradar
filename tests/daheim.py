#!/usr/bin/env python3
"""Test des Skripts für zu Hause: Server, adsb.fi und adsb.lol sind nachgestellt. adsb.fi bremst nach zwei Abfragen, adsb.lol muss übernehmen, und die Sperre muss beim Server ankommen."""
import http.server, json, os, pathlib, subprocess, sys, tempfile, threading, time

ZAHL, FUNK = {'fi': 0, 'lol': 0}, []


class Netz(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def antwort(self, o, s=200, kopf=()):
        b = json.dumps(o).encode(); self.send_response(s); [self.send_header(*k) for k in kopf]; self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)

    def flieger(self, lon): return {'now': time.time() * 1000, 'ac': [{'hex': '405a46', 'flight': 'EFW1LC ', 'r': 'G-EUUX', 't': 'A320', 'lat': 47.26, 'lon': lon, 'alt_baro': 'ground', 'gs': 12, 'seen_pos': 0.2}, {'hex': '999999', 'lat': 47.2, 'lon': 11.3, 'seen_pos': 0}]}

    def do_GET(self):
        p = self.path
        if p.startswith('/state'): return self.antwort({'board': {'day': '2026-12-24', 'departures': []}, 'zu': {}})
        if p.startswith('/suche'): return self.antwort({'fragen': [{'ort': 'INN', 'lat': 47.26, 'lon': 11.34, 'dist': 20, 'takt': 4, 'vergleich': 5}], 'netze': ['adsb.fi', 'adsb.lol'], 'hex': ['405a46'], 'cs': [], 'reg': []})
        if p.startswith('/fi/lat/47.2600/lon/11.3400/dist/20'):
            ZAHL['fi'] += 1; return self.antwort({}, 429, [('Retry-After', '900')]) if ZAHL['fi'] > 2 else self.antwort(self.flieger(11.34 + ZAHL['fi'] / 1000))
        if p == '/lol/point/47.2600/11.3400/20': ZAHL['lol'] += 1; return self.antwort(self.flieger(11.35))
        self.antwort({}, 404)

    def do_POST(self):
        j = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        if self.path == '/code': return self.antwort({'schluessel': 'k' * 64})
        FUNK.append((self.headers['Authorization'], j)); self.antwort({'ok': True})


s = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Netz); threading.Thread(target=s.serve_forever, daemon=True).start(); u = f'http://127.0.0.1:{s.server_port}'
with tempfile.TemporaryDirectory() as d:
    d = pathlib.Path(d); (d / 'code.txt').write_text('test\n'); umgebung = {**os.environ, 'BANDPLAN': u, 'ADSBFI': u + '/fi', 'ADSBLOL': u + '/lol', 'OPENSKY': u + '/os', 'MESSUNG': str(d / 'm.json'), 'BANDPLAN_CODE': str(d / 'code.txt'), 'no_proxy': '*'}
    r = subprocess.run([sys.executable, str(pathlib.Path(__file__).parent.parent / 'scripts/opensky_messung.py'), 'messen'], env=umgebung, capture_output=True, text=True, timeout=90); z = json.loads((d / 'm.json').read_text())
    fi, lol = (z['funk']['netze'][k] for k in ('adsb.fi', 'adsb.lol')); von = [j['netz'] for _, j in FUNK if j['ac']]; letzte = FUNK[-1][1]['netze']
    pruefung = {'läuft ohne Fehler': r.returncode == 0 and not r.stderr, 'adsb.fi: nach der Sperre keine Abfrage mehr': ZAHL['fi'] == 3 and len(fi['sperren']) == 1 and fi['sperren'][0][1:] == [429, 900] and fi['pause'] > time.time() + 700, 'adsb.lol übernimmt, höchstens alle 10 s': 4 <= ZAHL['lol'] <= 8 and lol['sperren'] == [],
                'beide schicken': {'adsb.fi', 'adsb.lol'} <= set(von), 'nur der Gesuchte': all(a['hex'] == '405a46' for _, j in FUNK for a in j['ac']), 'Sperre gemeldet': len(letzte['adsb.fi']['sperren']) == 1, 'mit Schlüssel': all(k == 'Bearer ' + 'k' * 64 for k, _ in FUNK)}
    for k, ok in pruefung.items(): print('ok ' if ok else 'FEHLER', k)
    if not all(pruefung.values()): print(ZAHL, von, z['funk'], r.stderr[-1500:]); sys.exit(1)
