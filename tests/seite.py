#!/usr/bin/env python3
"""Browser-Test der fertigen Website: alle Bereiche auf vier Bildschirmgrößen, mit gespeicherten Beispieltagen statt echter Daten.
Aufruf: python3 tests/seite.py <gebauter Ordner> [Bilderordner]. Bricht mit Fehler ab bei Skriptfehlern, Abgeschnittenem oder verbotenen Abrufen."""
import datetime as dt, json, math, pathlib, re, sys
from playwright.sync_api import sync_playwright

ORDNER, BILDER = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else None
FAELLE = pathlib.Path(__file__).parent / 'faelle'
HTML, GEO = {'gelb/': (ORDNER / 'gelb/index.html').read_text(encoding='utf-8')}, (ORDNER / 'geo.json').read_bytes()
GROESSEN = {'Handy': (390, 844), 'Handy klein': (360, 700), 'Tablet': (820, 1100), 'Laptop': (1636, 925), 'Großer Schirm': (2632, 1299)}
FEHLER = []
RUHE = '*,*::before,*::after{animation:none!important;transition:none!important}'


def oeffne(b, fall, groesse, server='gut', ls=None, extra='', aendern=None, frage=''):
    F, vp = json.loads((FAELLE / f'{fall}.json').read_text()), GROESSEN[groesse]; T = F['t']
    if aendern: aendern(F)
    c = b.new_context(viewport=dict(width=vp[0], height=vp[1]), timezone_id='Asia/Tokyo', color_scheme='dark' if groesse in ('Handy', 'Laptop') else 'light', has_touch=vp[0] < 900, reduced_motion='reduce')   # Tokio: Zeiten müssen trotzdem Wiener Zeit sein
    pg = c.new_page(); pg.fehler, pg.abrufe, pg.zustand = [], [], {'server': server}
    pg.on('pageerror', lambda e: pg.fehler.append(str(e)[:300])); pg.on('console', lambda m: m.type == 'error' and 'Failed to load' not in m.text and 'ERR_FAILED' not in m.text and pg.fehler.append(m.text[:300]))
    for k, v in (ls or {}).items(): c.add_init_script(f"localStorage.setItem('flugradar_{k}',{json.dumps(json.dumps(v))})")
    if extra: c.add_init_script(extra)
    pg.clock.install(time=dt.datetime.fromtimestamp(T, dt.timezone.utc))

    def netz(route):
        q = route.request; u = q.url; pg.abrufe.append(q.method + ' ' + u.split('?')[0])
        js = lambda o, s=200: route.fulfill(status=s, content_type='application/json', headers={'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'}, body=json.dumps(o))
        if u.startswith('http://app/'):
            n = u.split('?')[0][11:]
            if n in HTML: return route.fulfill(status=200, content_type='text/html', body=HTML[n])
            if n == 'geo.json': return route.fulfill(status=200, content_type='application/json', body=GEO)
            if n == 'data/state.json': return js(dict(board={**F['board'], 'via': None}))
            if n.startswith('fonts/'): return route.fulfill(status=200, content_type='font/woff2', body=(ORDNER / n).read_bytes())
            return js({}) if n == 'fassung.json' else route.abort()
        if 'open-meteo' in u: return js(dict(current=dict(temperature_2m=-2.3, weather_code=3, wind_speed_10m=11.5, wind_direction_10m=265, wind_gusts_10m=38), hourly=dict(time=[T - T % 3600 - 14 * 3600 + i * 3600 for i in range(48)], temperature_2m=[-4 + (i % 24) / 6 for i in range(48)], weather_code=[3] * 48)))
        if 'api.adsb.lol' in u: return js(dict(now=T * 1000, ac=[dict(hex='abc123', flight='AUA1 ', lat=47.5, lon=11.9, alt_baro=9000, gs=250, track=230)]))
        if pg.zustand['server'] == 'weg': return route.abort()
        if '/state' in u: return js(dict(v=3, generated=F.get('um', T), source='FlyItalyADSB + adsb.lol', aircraft=[dict(hex='fremd1', cs='DLH9AB', reg='D-AIAB', type='A320', lat=47.6, lon=11.6, alt=34000, ground=False, gs=430, trk=170, vr=0, seen=3)], trk=[{k: v for k, v in x.items() if k != 'tr' or 'tr=1' in u} for x in F['trk']], zu=F['zu'], pt={}, board=F['board'], errors=[],
                                         nets={'FlyItalyADSB': dict(n=23, alter=6, pause=0), 'adsb.lol': dict(n=19, alter=20, pause=0)}, stand=dict(daheim=F.get('daheim'), verfolgt=T - 6, gesucht=9, fehler=None, tafel=dict(weg='direkt'), partner=dict(um=T - 60, fehler=[]))))
        return js({})
    pg.route('**/*', netz); pg.goto('http://app/gelb/' + frage); pg.clock.pause_at(dt.datetime.fromtimestamp(T + 3, dt.timezone.utc)); pg.wait_for_timeout(150); lauf(pg, 3000); pg.add_style_tag(content=RUHE); lauf(pg, 2000)
    return c, pg


# Browser mit Meldungen, nachgestellt: merkt sich, was an den Server geht und was die Seite selbst zeigt
PUSH = """window.geschickt=[];window.gezeigt=[];window.weg=0;window.Notification=class{static permission='granted';static async requestPermission(){return 'granted'}};let abo=null;
const reg={showNotification:async t=>{gezeigt.push(t)},pushManager:{getSubscription:async()=>abo,subscribe:async()=>abo={endpoint:'https://fcm.googleapis.com/x',toJSON(){return{endpoint:this.endpoint,keys:{}}},unsubscribe:async()=>{abo=null;weg++}}}};
Object.defineProperty(navigator,'serviceWorker',{value:{register:async()=>reg,ready:Promise.resolve(reg)}});const altF=window.fetch;window.fetch=(u,o)=>{if(String(u).endsWith('/push')&&o&&o.method==='POST')geschickt.push(JSON.parse(o.body));return altF(u,o)}"""


# Nichts über dem Rand, kein Text ragt aus seinem Kasten oder über den Nachbarn
AUGE = r"""(()=>{const F=[],n=e=>(e.className||e.tagName)+' „'+(e.textContent||'').trim().slice(0,24)+'“',t=e=>{const g=document.createRange();g.selectNodeContents(e);return g.getBoundingClientRect()};
for(const e of document.querySelectorAll('#app *,.nfe:not([hidden]) *,#settings.on *')){if(e.closest('svg,canvas,.scope')||!e.getClientRects().length)continue;const r=e.getBoundingClientRect();if(r.right>innerWidth+1||r.left<-1)F.push('über den Rand: '+n(e));if(e.children.length||!e.textContent.trim())continue;
 const a=t(e),k=(e.closest('.anh,.zl,.tl,button,dd,dt,section,header')||e).getBoundingClientRect(),s=e.nextElementSibling;if(a.right>k.right+1||a.left<k.left-1)F.push('ragt hinaus: '+n(e));if(!s||!s.getClientRects().length)continue;const u=t(s);if(u.width&&!(a.right<=u.left+1||a.left>=u.right-1||Math.min(a.bottom,u.bottom)-Math.max(a.top,u.top)<.4*Math.min(a.height,u.height))&&getComputedStyle(e).display!=='inline'&&e.tagName!=='B'||u.width&&e.className==='o'&&a.right>u.left&&Math.abs(a.top-u.top)<4&&a.left<u.left)F.push('übereinander: '+n(e)+' / '+n(s))}
const Z=[...document.querySelectorAll('.t-ci #band .gitter button,.t-ci #band .li:not(.alt) button,.t-ci #tag button')].filter(b=>b.getClientRects().length).map(b=>b.dataset.mehr);if(new Set(Z).size!==Z.length)F.push('ein Check-in steht doppelt da');return [...new Set(F)].slice(0,6)})()"""


def blick(pg, name):
    pg.evaluate('document.fonts.ready.then(()=>1)')
    pruefe(name, not pg.fehler, pg.fehler[:2]); pg.fehler.clear(); r = pg.evaluate(AUGE); pruefe(name, not r, r)
    if BILDER: BILDER.mkdir(parents=True, exist_ok=True); pg.screenshot(path=str(BILDER / (name.replace(' ', '_') + '.png')))


# Ein Flieger zieht östlich von Kufstein Warteschleifen: 1 Minute gerade, 1 Minute Kurve
def kreist(F):
    x = next(t for t in F['trk'] if 'arr:BA 2622' in str(F['zu']['p'].get(t['hex']))); la, lo, k, P = 47.52, 12.12, 60.0, []
    for i in range(40):
        for _ in range(15): k += 3 if i * 15 % 120 >= 60 else 0; la += .115 * math.cos(math.radians(k)) / 111.2; lo += .115 * math.sin(math.radians(k)) / 75
        P.append([la, lo, F['t'] - (39 - i) * 15, 9000])
    x.update(lat=la, lon=lo, trk=k % 360, alt=9000, gs=224, vr=0, at=F['t'] - 3, ground=False, tr=[[48.6, 11.0, F['t'] - 1500, 20000], [48.1, 11.6, F['t'] - 1000, 14000]] + P)


# U2 8699 kurz vor der Bahn, danach kein Signal mehr: 66 Sekunden später ist er unten, und der Server gibt das Flugzeug dem Rückflug U2 8700
def anflug(F):
    x = next(t for t in F['trk'] if 'arr:U2 8699' in str(F['zu']['p'].get(t['hex']))); x.update(lat=47.2674, lon=11.4114, trk=261, alt=2500, gs=149, vr=-832, at=F['t'] - 3, ground=False, tr=[[47.2674 + i * .0042, 11.4114 + i * .055, F['t'] - 3 - i * 50, 2500 + i * 700] for i in range(11, -1, -1)]); return x


def gelandet(F, x):
    A = F['zu']['p'][x['hex']]; D = next('dep:%s@%s' % (f['flights'][0], f['time']) for f in F['board']['departures'] if 'U2 8700' in f['flights']); F['zu']['f'][A]['land'] = F['t'] + 63; F['zu']['f'][D] = dict(F['zu']['f'][A], how='uml'); F['zu']['f'][D].pop('land'); F['zu']['p'][x['hex']] = D; return D


def lauf(pg, ms): pg.clock.run_for(ms); pg.wait_for_timeout(50)



def pruefe(name, ok, was=''):
    if not ok: FEHLER.append(f'{name}: {was}'); print('  FEHLER', name, was)


def klick(pg, s, ms=900):
    e = [x for x in pg.query_selector_all(s) if x.is_visible()]
    if not e: return False
    try: e[0].click(timeout=2500)
    except Exception as x: pruefe('Antippen von ' + s, False, 'liegt unter etwas anderem: ' + next((z.strip()[:150] for z in str(x).split('\n') if 'intercepts' in z), str(x)[:100])); return False
    lauf(pg, ms); return True


def tippe_flieger(pg):   # auf den ersten Flieger der flachen Karte tippen
    q = pg.evaluate("(()=>{const e=[...document.querySelectorAll('#scope .pt circle')].map(e=>e.getBoundingClientRect()).find(r=>{const t=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return t&&t.closest('.pt')});return e&&[e.x+e.width/2,e.y+e.height/2]})()")
    if q: pg.mouse.click(*q); lauf(pg, 1500)
    return bool(q)


with sync_playwright() as p:
    b = p.chromium.launch()
    print('Meldungen'); c, pg = oeffne(b, 'wt_1704', 'Handy', extra=PUSH); klick(pg, '#unten [data-ein]'); pruefe('Meldungen', not pg.is_visible('[data-w=mel_zu]'), 'ausgeschaltet: keine weiteren Knöpfe'); klick(pg, '[data-w=mel_wie][data-v=heute]', 500); klick(pg, '[data-w=mel_land][data-v="1"]', 500); blick(pg, 'Meldungen an')
    G = pg.evaluate('geschickt'); pruefe('Meldungen', len(G) == 2 and G[0]['test'] == 1 and G[1]['test'] == 0 and G[1]['land'] == 1 and G[1]['zu'] == 10 and G[1]['tag'] == '2026-12-21' and G[1]['abo']['endpoint'] == 'https://fcm.googleapis.com/x' and G[1]['wo'] == 'gelb/', f'Anmeldung falsch: {G}')
    pruefe('Meldungen', pg.evaluate('gezeigt') == [], 'der Server schickt, die Seite darf nicht doppelt melden'); klick(pg, '[data-w=mel_wie][data-v=aus]', 500); pruefe('Meldungen', pg.evaluate('geschickt').pop().get('aus') == 1 and pg.evaluate('weg') == 1, 'Abmeldung fehlt'); c.close()
    c, pg = oeffne(b, 'wt_1704', 'Handy', ls={'melden': dict(wie='immer', auf=1, zu=20, land=10)}, extra=PUSH.replace('pushManager:', 'ohne:')); lauf(pg, 35000); G = pg.evaluate('gezeigt'); pruefe('Meldungen ohne Push', any(x.startswith('LGW schließt in 1') for x in G) and len(G) == len(set(G)), f'die offene Seite meldet nicht selbst: {G}'); c.close()

    for g, vp in GROESSEN.items():
        for fall in ('wt_1704', 'sa_1220', 'wt_2056'):
            n = f'{g} {fall}'; print(n); schmal = vp[0] < 900; c, pg = oeffne(b, fall, g)
            for t in ('ci', 'arr', 'dep', 'radar') if schmal else ('alles', 'ci', 'arr', 'dep', 'radar'):
                klick(pg, f'[data-tab={t}]', 2500); blick(pg, f'{n} {t}')
            for a in ('tal', '2d', '3d', 'auto'): klick(pg, f'[data-radar="{a}"]', 1500); blick(pg, f'{n} Radar {a}')
            klick(pg, '[data-tab=radar]'); klick(pg, '[data-radar="2d"]', 1500)
            if tippe_flieger(pg): pruefe(n, pg.is_visible('#rinfo.on'), 'kein Infofenster nach dem Antippen'); blick(pg, n + ' angetippt'); klick(pg, '#rclose'); pruefe(n, not pg.is_visible('#rinfo.on'), 'das Infofenster geht nicht zu')
            klick(pg, '[data-tab=ci]' if schmal else '[data-tab=alles]'); klick(pg, '[data-fr=ci]'); blick(pg, n + ' Fertige'); klick(pg, '[data-mehr]'); blick(pg, n + ' mehr'); pruefe(n, pg.is_visible('#mehr dl'), 'Antippen zeigt nichts'); pg.keyboard.press('Escape'); pruefe(n, not pg.is_visible('#mehr'), 'Escape schließt nicht')
            klick(pg, '#app [data-ein]'); blick(pg, n + ' Einstellungen'); pruefe(n, 'Philipp Pfitscher' in pg.inner_text('#nEin') and 'ODbL' in pg.inner_text('#nEin'), 'Impressum oder Quellen fehlen'); pruefe(n, 'rundherum' not in pg.inner_text('#nEin'), 'zweite Regel für den Ausschnitt'); klick(pg, '[data-e=zeiten]'); blick(pg, n + ' Zeiten')
            klick(pg, '#unten [data-ein]') if schmal else klick(pg, '#sClose'); pruefe(n, not pg.is_visible('#settings') and not pg.is_visible('#nEin'), 'Einstellungen gehen nicht zu')
            fremd = {a for a in pg.abrufe if not any(x in a for x in ('http://app/', 'flugradar.phildemil.workers.dev', 'api.open-meteo.com'))}; pruefe(n, not fremd, f'unerwartete Abrufe {fremd}'); c.close()
    c, pg = oeffne(b, 'wt_1704', 'Handy'); t = pg.inner_text('#band'); pruefe('Anhänger', 'LGW\nU2 8700\nbis 17:20\nim Landeanflug' in t and 'ab 17:05' in t and 'kreist' not in t, 'Anhänger zeigen nicht das Richtige: ' + t[:200].replace('\n', ' ')); c.close()
    for g in ('Laptop', 'Großer Schirm'):   # ?tafel: alle Check-ins des Tages, alle im Bild
        n = f'Tafel {g}'; print(n); c, pg = oeffne(b, 'sa_1220', g, frage='?tafel'); blick(pg, n); h = pg.evaluate("[...document.querySelectorAll('#tag .tl[data-mehr]')].map(e=>e.getBoundingClientRect().bottom)"); pruefe(n, len(h) > 10 and max(h) <= GROESSEN[g][1], f'nicht alles im Bild: {len(h)} {h[-1:]}'); c.close()
    pruefe('Alte Adresse', 'gelb/' in (ORDNER / 'index.html').read_text() and 'gelb/' in (ORDNER / 'neu.html').read_text(), 'leitet nicht weiter')
    for fall in ('wt_1704', 'sa_1220'):   # Mehr zum Flug: bei jedem Flug dieselben Zeilen, Unsicheres steht da statt zu fehlen
        c, pg = oeffne(b, fall, 'Handy')
        for t, wohin, zeile in (('ci', 'nach ', 'Flieger'), ('arr', 'aus ', 'Weiter als'), ('dep', 'nach ', 'Flieger')):
            klick(pg, f'#unten [data-tab={t}]')
            for i in pg.evaluate("[...document.querySelectorAll('#haupt [data-mehr]')].filter(e=>e.getClientRects().length).map(e=>[e.dataset.mehr,e.textContent])"):
                x = pg.evaluate("i=>{document.querySelector('#haupt [data-mehr=\"'+i+'\"]').click();const r=[document.querySelector('.wer').innerText,document.querySelector('#mehr dl').innerText];document.querySelector('#mehr .zu').click();return r}", i[0])
                pruefe(f'Mehr {fall} {t}', wohin in x[0] and (zeile in x[1] or 'gestrichen' in x[1]), f'{i[0]}: {x}')
        c.close()
    print('Zentrieren: in der flachen Karte und in 3D gleich, nur da, wenn die Karte nicht in der Mitte ist')
    for g in ('Handy', 'Laptop'):
        c, pg = oeffne(b, 'wt_1704', g, ls={'neuBild': '2d'}); handy = g == 'Handy'
        if handy: klick(pg, '#unten [data-tab=radar]', 1500)
        for art in ('2d', '3d'):
            n = f'Zentrieren {g} {art}'
            klick(pg, f'[data-radar="{art}"]', 2500)
            da = lambda: pg.is_visible('#zhome'); feld = '#scopeBox' if art == '2d' else '#nDrei'; q = pg.evaluate("f=>{const r=document.querySelector(f).getBoundingClientRect();return [r.left+r.width*.5,r.top+r.height*.7]}", feld)
            pruefe(n, not da() and pg.is_visible('#zin') != handy, 'am Anfang falsche Knöpfe')
            pg.mouse.move(*q); pg.mouse.down(); pg.mouse.move(q[0] + 60, q[1] - 30, steps=6); pg.mouse.up(); lauf(pg, 1500); pruefe(n, da(), 'nach dem Verschieben fehlt der Knopf'); blick(pg, n)
            klick(pg, '#zhome', 1500); pruefe(n, not da(), 'nach dem Zentrieren ist der Knopf noch da')
            if not handy: klick(pg, '#zin', 1500); pruefe(n, da(), 'nach dem Vergrößern fehlt der Knopf'); klick(pg, '#zhome', 1500); pruefe(n, not da(), 'nach dem Zentrieren ist der Knopf noch da')
        c.close()
    def spaet(F): F['board']['departures'].append({**next(f for f in F['board']['departures'] if 'OS 0108' in f['flights']), 'flights': ['OS 0110'], 'time': '22:30', 'info': ''})   # letzter Check-in zu um 18:50, der nächste öffnet um 20:30
    c, pg = oeffne(b, 'wt_1704', 'Handy', aendern=spaet); t = pg.inner_text('#band'); pruefe('Pause', '18:50 bis 20:30 nichts offen' in t and t.index('nichts offen') < t.index('OS 110') and '1:40 h' in t, 'Pause zwischen den Check-ins fehlt: ' + t[-300:].replace('\n', ' ')); c.close()
    n = 'Landung'; print(n); H = {}; c, pg = oeffne(b, 'wt_1704', 'Handy', aendern=lambda F: H.update(F=F, x=anflug(F))); F = H['F']; tal = lambda: pg.is_visible('#nTal svg')
    klick(pg, '[data-tab=radar]', 1500); pruefe(n, tal(), 'im Anflug fehlt das Inntal'); T0, D, sah = F['t'], None, []
    while (t := pg.evaluate('Date.now()') / 1000 - T0) < 150:
        F['um'] = int(T0 + t); D = D or (gelandet(F, H['x']) if t > 70 else None); lauf(pg, 5000); w = pg.evaluate("h=>[...document.querySelectorAll('#nTal text,#scope text')].filter(e=>e.getClientRects().length&&(e.closest('[data-hex]')?.dataset.hex??h)===h).map(e=>e.textContent).join(' | ')", H['x']['hex']); t = pg.evaluate('Date.now()') / 1000 - T0
        if t > 66: sah.append(w)
        if 72 < t < 80 and BILDER: pg.screenshot(path=str(BILDER / (n.replace(' ', '_') + '.png')))
        if t > 66: pruefe(n, not any(k in w for k in ('estartet', 'Startet', 'Steigflug', 'km/h', ' min')), f'{t:.0f} s: {w}')
        if 72 < t < 100: pruefe(n, tal() and 'gelandet' in w.lower(), f'{t:.0f} s: „Gelandet“ fehlt: {w}')
        if t > 145: pruefe(n, not tal(), f'{t:.0f} s: noch immer das Inntal')
    c.close()
    n = 'Rückflug nach der Landung'; print(n); H = {}; c, pg = oeffne(b, 'wt_1704', 'Handy', aendern=lambda F: H.update(F=F, x=anflug(F))); F = H['F']; lauf(pg, 64000); gelandet(F, H['x'])
    for sek in (70, 80): F['um'] = F['t'] + sek; lauf(pg, 16000); t = pg.inner_text('#band').replace('\n', ' '); i = t.find('U2 8700'); pruefe(n, i >= 0 and re.search('(da seit|Flieger gelandet)', t[i:i + 60]), f'{sek} s: der Check-in fehlt oder kennt seinen Flieger nicht: {t[:160]}')
    c.close()
    n = 'Wieder geöffnet'; print(n); c, pg = oeffne(b, 'wt_1704', 'Handy'); klick(pg, '[data-tab=radar]', 1500); pruefe(n, tal(), 'im Anflug fehlt das Inntal')
    zu = "z=>{Object.defineProperty(document,'hidden',{value:z,configurable:true});document.dispatchEvent(new Event('visibilitychange'));return !!document.querySelector('#nTal').getClientRects().length}"; pg.evaluate(zu, True); pg.zustand['server'] = 'weg'; pg.clock.fast_forward(300000); pruefe(n, not pg.evaluate(zu, False), 'zeigt beim Öffnen noch den Anflug von vorhin')   # sofort, noch bevor neue Daten da sind; c.close()
    def verspaetet(F):                                                    # Flieger verspätet: das steht auch beim Check-in, nicht nur auf der Flugtafel. U2 8700 selbst ist noch pünktlich
        for f in F['board']['arrivals']:
            if 'BA 2622' in f['flights']: f['info'] = 'verspätet 18:25'
        for k, h in list(F['zu']['p'].items()):
            if h.startswith('arr:BA 2622'): del F['zu']['p'][k]; F['zu']['f'].pop(h)
        for f in F['board']['departures']:
            if 'BA 2623' in f['flights']: f['info'] = ''
    for g in ('Handy', 'Handy klein', 'Laptop'):
        n = f'Flieger verspätet {g}'; print(n); c, pg = oeffne(b, 'wt_1704', g, aendern=verspaetet); q = '#band [data-mehr*="BA 2623"]'; t = pg.inner_text(q).replace('\n', ' '); pruefe(n, 'verspätet' in t and '18:25' in t, t); blick(pg, n)
        pruefe(n, pg.evaluate("q=>[...document.querySelectorAll(q+' .k svg')].every(e=>e.getBoundingClientRect().width<=14)", q), 'Symbol zu groß')
        klick(pg, '#band [data-mehr*="BA 2623"]', 900); t = pg.inner_text('#mehr'); pruefe(n, 'noch nicht erkannt' in t, t[:200]); blick(pg, n + ' Mehr'); c.close()
    # Check-in U2 8700 schließt um 17:20: bei 4 offenen bleibt er noch 3 Minuten stehen, danach liegt er bei den früheren
    n = 'Gerade geschlossen'; print(n); H = {}; c, pg = oeffne(b, 'wt_1704', 'Handy', aendern=lambda F: H.update(F=F)); q = '#band .gitter'; T0 = H['F']['t']
    for ab, da in ((17 * 60 + 60, True), (17 * 60 + 215, False)):
        H['F']['um'] = int(T0 + ab); pg.clock.fast_forward(int((T0 + ab - pg.evaluate('Date.now()') / 1000) * 1000)); lauf(pg, 16000); t = pg.inner_text(q).replace('\n', ' '); u = pg.evaluate("new Date().toLocaleTimeString('de-AT',{timeZone:'Europe/Vienna'})"); pruefe(n, ('U2 8700' in t) == da and (not da or ('fertig seit 17:20' in t)), f'{u}: {t[:200]}')
        if da: blick(pg, n)
    c.close()
    # Jede Seite zeigt nur ihr Thema: bei den Abflügen und Ankünften steht nirgends der Check-in. „einsteigen 18:25“ = neue Abflugzeit 18:25, nicht die Einsteigezeit
    def einsteigen(F):
        for f in F['board']['departures']:
            if 'U2 8700' in f['flights']: f['info'] = 'einsteigen 18:25'
    n = 'Nur das Thema der Seite'; print(n); c, pg = oeffne(b, 'wt_1704', 'Handy', aendern=einsteigen); mal = blick
    t = pg.inner_text('#band [data-mehr*="U2 8700"]').replace('\n', ' '); pruefe(n, '18:00' in t and '18:25' in t and '18:50' not in t, 'Check-in, neue Abflugzeit: ' + t)
    for art in ('dep', 'arr'):
        klick(pg, f'#unten [data-tab={art}]')
        q = f'#{art}'; t = pg.inner_text(q); pruefe(n, len(t) > 40 and 'Check-in' not in t, f'{art}: {t[:300]}'); mal(pg, f'{n} {art}')
        if art == 'dep': z = pg.inner_text(f'{q} [data-mehr*="U2 8700"]').replace('\n', ' '); pruefe(n, z.startswith('18:25') and '18:00' in z and z.count('18:25') == 1 and 'einsteigen' in z, z)
        klick(pg, f'{q} [data-mehr*="U2 8"]'); t = pg.inner_text('#mehr'); pruefe(n, len(t) > 20 and 'Check-in' not in t, f'{art} Mehr: {t[:300]}'); mal(pg, f'{n} {art} Mehr')
        klick(pg, '#mehr .zu')
    c.close()
    # Das Handy verwirft im Hintergrund manchmal Bildspeicher (23.12., 10:50): Die Karte in 3D muss von selbst wiederkommen. Und die Spur eines Abflugs beginnt in 2D wie in 3D am Flughafen
    haken = "window.__C=[];const cE=document.createElement.bind(document);document.createElement=(t,...a)=>{const e=cE(t,...a);if(t==='canvas')__C.push(e);return e}"
    def steigt(F): x = next(t for t in F['trk'] if 'dep:EW 9715' in str(F['zu']['p'].get(t['hex']))); x.update(lat=47.62, lon=10.7, trk=315, alt=24000, vr=1800, at=F['t'] - 3, tr=[[47.31, 11.1, F['t'] - 200, 8000], [47.45, 10.9, F['t'] - 120, 15000], [47.62, 10.7, F['t'] - 3, 24000]])
    n = '3D nach Speicherverlust'; print(n); c, pg = oeffne(b, 'wt_1704', 'Handy', extra=haken, aendern=steigt)
    klick(pg, '#unten [data-tab=radar]'); klick(pg, '[data-radar="2d"]', 1500)
    weg = pg.evaluate("(()=>{const S=document.querySelector('#scope'),i=[...S.querySelectorAll('g')].find(g=>g.textContent==='INN').getAttribute('transform').match(/-?[\\d.]+/g).map(Number);return Math.min(...[...S.querySelectorAll('path.sl')].map(p=>p.getAttribute('d').match(/-?[\\d.]+/g).slice(0,2).map(Number)).map(q=>Math.hypot(q[0]-i[0],q[1]-i[1])))})()"); pruefe(n, weg < 2, f'die Spur beginnt {weg:.0f} Punkte neben dem Flughafen')
    klick(pg, '[data-radar="3d"]', 12000); probe = "(()=>{const c=document.querySelector('#nDrei canvas'),g=c.getContext('2d');return [[.04,.97],[.96,.97],[.5,.99]].map(([x,y])=>[...g.getImageData(c.width*x|0,c.height*y|0,1,1).data].join()).join(' ')})()"; vor = pg.evaluate(probe)
    pg.evaluate("[...__C,document.querySelector('#nDrei canvas')].forEach(c=>{c.width=c.width})"); lauf(pg, 6000); nach = pg.evaluate(probe); hell = lambda t: [[int(v) for v in q.split(',')] for q in t.split()]; pruefe(n, all(q[3] == 255 and max(q[:3]) > 12 for q in hell(nach)) and sum(all(abs(a - b) < 12 for a, b in zip(p, q)) for p, q in zip(hell(vor), hell(nach))) >= 2,   # an einem der drei Punkte darf gerade eine Linie der Karte liegen
        f'vorher {vor}, nachher {nach}'); blick(pg, n); c.close()
    # Start von Manchester am 23.12.: eine einzige Position beim Abheben, dann fast zwei Minuten Funkloch. Der Flieger bleibt sichtbar und steigt weiter, und alle Teile im Inntal bewegen sich ohne Rundungssprünge
    def abgehoben(F):
        k, z = next((k, z) for k, z in F['zu']['f'].items() if k.startswith('dep:EW 9715')); h = z['hex']; x = next(t for t in F['trk'] if t['hex'] == h); t = F['t'] - 5; z['weg'] = t; z.pop('ziel', None); F['zu']['p'][h] = k; x.update(lat=47.259, lon=11.332, alt=2000, gs=161, trk=261, vr=3000, at=t, ground=False, tr=[[47.259, 11.332, t, 2000]])
        F['aircraft'] = [a for a in F.get('aircraft', []) if a['hex'] != h]; F['trk'] = [x]
        for f in F['board']['departures']:
            if 'EW 9715' in f['flights']: f['info'] = 'Gate geschlossen'
    n = 'Funkloch nach dem Start'; print(n); c, pg = oeffne(b, 'wt_1704', 'Handy', aendern=abgehoben); klick(pg, '#unten [data-tab=radar]', 900); W = []
    for i in range(20): lauf(pg, 5000); W.append(pg.evaluate("(()=>{const g=document.querySelector('#nTal .fz');return g&&g.getClientRects().length?[...g.getAttribute('transform').match(/-?[\\d.]+/g).slice(0,2).map(Number),document.querySelector('#nTal .t3')?.textContent]:null})()"))
    hoch = [int(''.join(q for q in w[2].split(' m')[0] if q.isdigit())) for w in W if w and w[2]]; pruefe(n, all(W) and len(hoch) == 20 and hoch == sorted(hoch) and hoch[-1] - hoch[0] > 900, f'{W}'); blick(pg, n)
    c.close()
    # Auto: „Gate geschlossen“ allein ändert nichts, das erste Signal vom Abflug am Boden bringt das Inntal, am Handy und am Laptop gleich
    def rollt(F):
        abgehoben(F); F['rx'] = F['trk'][0]; F['rx'].update(lat=47.2595, lon=11.351, alt=0, gs=9, vr=0, ground=True, tr=[]); F['zu']['p'] and F['zu']['f'][F['zu']['p'][F['rx']['hex']]].pop('weg', None); F['trk'] = []; F['aircraft'] = []
    for g in ('Handy', 'Laptop'):
        n = f'Rollt zum Start {g}'; print(n); H = {}; c, pg = oeffne(b, 'wt_1704', g, aendern=lambda F: (H.update(F=F), rollt(F)))
        klick(pg, '#unten [data-tab=radar]' if g == 'Handy' else '[data-tab=radar]', 900)
        lauf(pg, 3000); im = "(()=>{const e=document.querySelector('#nTal svg');return !!e&&e.getClientRects().length>0})()"; pruefe(n, not pg.evaluate(im), 'Inntal schon ohne Signal')
        H['F']['rx'].update(at=H['F']['t'], gs=0); H['F']['trk'] = [H['F']['rx']]; lauf(pg, 16000); pruefe(n, not pg.evaluate(im), 'Inntal, obwohl er mit Signal noch am Platz steht')
        H['F']['rx'].update(gs=9, at=H['F']['t'] + 18); H['F']['zu']['f'][next(k for k in H['F']['zu']['f'] if k.startswith('dep:EW 9715'))]['fahrt'] = H['F']['t'] + 18; H['F']['um'] = H['F']['t'] + 18; lauf(pg, 20000); t = pg.evaluate("document.querySelector('#nTal .t1')?.textContent"); pruefe(n, pg.evaluate(im) and t == 'DUS rollt', f'kein Inntal beim ersten Signal: {t}'); blick(pg, n)
        x = H['F']['rx']; x.update(lat=47.256, lon=11.3, alt=4000, gs=165, vr=2500, trk=270, ground=False, at=H['F']['t'] + 28); lauf(pg, 16000); pruefe(n, pg.evaluate(im), 'im Steigflug über Zirl fehlt das Inntal')
        x.update(lat=47.2933, lon=11.128, alt=10025, trk=310, gs=240, at=H['F']['t'] + 46); H['F']['um'] = H['F']['t'] + 46; lauf(pg, 18000); pruefe(n, not pg.evaluate(im), 'aus dem Tal hinaus, aber noch immer das Inntal'); c.close()
    # Fremden Flieger antippen, dann „Nur Innsbruck“: sein Fenster muss mit ihm verschwinden. Ein eigener Flieger bleibt gewählt
    for g in ('Handy', 'Laptop'):
        n = f'Fremder ausgeblendet {g}'; print(n); c, pg = oeffne(b, 'wt_1704', g, ls={'others2': True}, aendern=lambda F: [t.update(lat=48.9, lon=9.2, alt=24000, tr=[]) for t in F['trk']])
        klick(pg, '#unten [data-tab=radar]' if g == 'Handy' else '[data-tab=radar]'); klick(pg, '[data-radar="2d"]', 1500)
        tipp = "o=>{const m=e=>{const r=e.getBoundingClientRect();return[r.x+r.width/2,r.y+r.height/2]},A=[...document.querySelectorAll('#scope .pt[transform]')],frei=e=>Math.min(...A.filter(x=>x!==e).map(x=>Math.hypot(m(x)[0]-m(e)[0],m(x)[1]-m(e)[1]))),e=A.filter(e=>e.classList.contains('oth')===o).sort((x,y)=>frei(y)-frei(x))[0],r=e.getBoundingClientRect(),v={bubbles:true,pointerId:1,button:0,clientX:r.x+r.width/2,clientY:r.y+r.height/2};for(const t of['pointerdown','pointerup','click'])e.dispatchEvent(new PointerEvent(t,v))}"
        auf = "(()=>{const e=document.querySelector('#rinfo');return e.getClientRects().length>0&&e.innerText.trim().length>0})()"; aus = "[...document.querySelectorAll('[data-w=andere]')].find(e=>e.dataset.v==='0')"
        lauf(pg, 400)
        pg.evaluate(tipp, True); lauf(pg, 1500); pruefe(n, pg.evaluate(auf), 'das Fenster geht nicht auf')
        pg.evaluate("[...document.querySelectorAll('button')].find(e=>/Einstellungen/.test(e.getAttribute('aria-label')||e.title||'')&&e.getClientRects().length).click()"); lauf(pg, 500); pg.evaluate(aus + '.click()'); lauf(pg, 1500)
        pruefe(n, not pg.evaluate(auf) and not pg.evaluate("document.querySelectorAll('#scope .pt.oth').length"), 'die Informationen stehen noch da: ' + str(pg.evaluate("[document.querySelector('#rinfo').innerText.slice(0,80),document.querySelectorAll('#scope .pt.oth').length]"))); c.close()
    # So viel ist los: die Welle steht ganz am Schluss, im Punkt steht die Zahl der offenen Anhänger, nichts ragt hinaus, die Stunden liegen nicht aufeinander
    for F, g in (('wt_1704', 'Handy'), ('sa_1220', 'Handy'), ('sa_1220', 'Handy klein'), ('sa_1220', 'Laptop')):
        n = f'Auslastung {F} {g}'; print(n); c, pg = oeffne(b, F, g)
        r = pg.evaluate("(()=>{const e=document.querySelector('.welle'),b=document.querySelector('#band');if(!e)return null;const B=[...e.querySelectorAll('.std span')].map(s=>s.getBoundingClientRect());return{schluss:b.lastElementChild===e,raus:b.scrollWidth>b.clientWidth+1,eng:B.some((q,i)=>i&&q.left<B[i-1].right+2),punkt:+(e.querySelector('i')||{}).textContent===document.querySelectorAll('.anh.offen,.anh.gleich').length}})()")
        pruefe(n, r == {'schluss': True, 'raus': False, 'eng': False, 'punkt': True}, f'Welle stimmt nicht: {r}'); pg.evaluate("document.querySelector('.welle').scrollIntoView({block:'end'})"); blick(pg, n); c.close()
    # Restzeit am Anhänger: nur in der letzten halben Stunde, und immer steht auch die Uhrzeit dabei
    for g in ('Handy', 'Handy klein', 'Laptop'):
        n = f'Restzeit {g}'; print(n); c, pg = oeffne(b, 'sa_1220', g)
        r = pg.evaluate("[...document.querySelectorAll('.anh.offen,.anh.gleich')].map(e=>[e.querySelector('.u').textContent.match(/\\d+:\\d+/)?.[0],e.querySelector('.bk').textContent])")
        soll = lambda u: (int(u[:2]) * 60 + int(u[3:])) - 740; pruefe(n, r and all(u and t == (f'{soll(u)} min' if soll(u) <= 30 else '') for u, t in r), f'Restzeit falsch: {r}'); c.close()
    # Einer steigt über Telfs, einer landet bei Hall: jedes Schild steht näher am eigenen Flieger als am anderen und sagt, was er macht
    def zwei(F):
        an = next(dict(t) for t in F['trk'] if t['hex'] in F['zu']['p'] and F['zu']['p'][t['hex']].startswith('arr')); abgehoben(F); t = F['t']
        F['trk'][0].update(lat=47.29, lon=11.09, alt=12800, gs=265, vr=2400, trk=290, ground=False, at=t); an.update(lat=47.275, lon=11.5, alt=4000, gs=135, vr=-800, trk=258, ground=False, at=t, tr=[]); F['trk'].append(an); F['aircraft'] = []
    for g in ('Handy', 'Laptop'):
        n = f'Steigt und landet {g}'; print(n); c, pg = oeffne(b, 'wt_1704', g, aendern=zwei)
        if g == 'Handy': klick(pg, '#unten [data-tab=radar]', 900)
        lauf(pg, 5000)
        r = pg.evaluate("(()=>{const m=e=>{const r=e.getBoundingClientRect();return[r.left,r.top,r.right,r.bottom]},F=[...document.querySelectorAll('#nTal .tf')].map(e=>({k:e.classList.contains('arr')?'arr':'dep',o:+e.querySelector('.tx').style.opacity,t:e.querySelector('.t1').textContent+' '+e.querySelector('.t2').textContent,s:m(e.querySelector('.tx .t1')),p:(q=>[(q[0]+q[2])/2,(q[1]+q[3])/2])(m(e.querySelector('.fz circle:last-child')))})),d=(s,p)=>Math.hypot(Math.max(s[0]-p[0],0,p[0]-s[2]),Math.max(s[1]-p[1],0,p[1]-s[3]));return F.map(f=>({k:f.k,t:f.t,o:f.o,ok:F.every(x=>x===f||d(f.s,f.p)<d(f.s,x.p))}))})()")
        pruefe(n, len(r) == 2 and all(f['ok'] and f['o'] and ('steigt' in f['t'] if f['k'] == 'dep' else 'landet' in f['t']) for f in r), f'Schilder falsch: {r}'); blick(pg, n); c.close()
    # Ausgewichen (EW 7278 am 25.12.): steht am Schild, bei der Ankunft und beim Check-in des Abflugs, der auf diesen Flieger wartet
    def weicht(unten):
        def f(F):
            x = anflug(F); x.update(lat=48.1, lon=11.95, alt=0 if unten else 8900, gs=0 if unten else 220, vr=0 if unten else -900, trk=23, ground=unten, at=F['t'] - 3, tr=[]); F['zu']['f'][F['zu']['p'][x['hex']]].update(aus='München', **({'unten': 1} if unten else {})); F['aircraft'] = []
        return f
    for g in ('Handy', 'Laptop'):
        for u in (False, True):
            n = f"{'Ausgewichen' if u else 'Weicht aus'} {g}"; print(n); c, pg = oeffne(b, 'wt_1704', g, aendern=weicht(u)); w = 'in München gelandet' if u else 'weicht nach München aus'; t = pg.inner_text('#band'); blick(pg, n + ' ci')
            pruefe(n, ('in München' if u else 'weicht aus') in t, f'Check-in sagt es nicht: {t[:300]!r}'); g == 'Handy' and klick(pg, '#unten [data-tab=arr]', 900); t = pg.inner_text('#arr'); pruefe(n, w in t, f'Ankünfte: {t[:300]!r}'); g == 'Handy' and klick(pg, '#unten [data-tab=radar]', 900)
            klick(pg, '[data-radar="2d"]', 2500); t = pg.evaluate("document.querySelector('#scope').textContent"); pruefe(n, ('LGW ausgewichen' if u else 'LGW weicht aus') in t, f'2D: {t[-300:]}'); blick(pg, n); c.close()
    # Zähler: wie viele Flüge heute und wie viele noch kommen, bei Ankünften und Abflügen. Gestrichene zählen nicht
    def einerAus(F): F['board']['departures'][-1]['info'] = 'annulliert'
    for fall in ('sa_1220', 'wt_1704'):
        for g in ('Handy', 'Handy klein', 'Laptop', 'Großer Schirm'):
            n = f'Zähler {fall} {g}'; print(n); c, pg = oeffne(b, fall, g, aendern=einerAus); B = json.loads((FAELLE / f'{fall}.json').read_text())['board']
            for k, wort, soll in (('arr', 'arrivals', len(B['arrivals'])), ('dep', 'departures', len(B['departures']) - 1)):
                klick(pg, f'#unten [data-tab={k}]' if g.startswith('Handy') else f'#oben [data-tab={k}]', 1200); t = pg.inner_text(f'#{k} .zahl'); m = re.fullmatch(r'(\d+) heute(?:, noch (\d+))?', t)
                pruefe(n, m and int(m[1]) == soll and (k == 'arr' or 0 <= sum(not re.search('gestar ?tet|abgeflogen', f.get('info') or '', re.I) for f in B['departures'][:-1]) - int(m[2] or 0) <= 2), f'{k}: {t!r}, erwartet {soll}'); blick(pg, f'{n} {k}')
            c.close()
    # „Am Radar zeigen“: der gewählte Flieger ist markiert, alle anderen treten zurück, bis man woanders hintippt. Auch einer, der schon in Innsbruck steht
    for g in ('Handy', 'Handy klein', 'Laptop'):
        for wo, luft in (('steht', False), ('fliegt', True)):
            n = f'Gewählt {wo} {g}'; print(n); c, pg = oeffne(b, 'sa_1220', g); g != 'Laptop' and klick(pg, '#unten [data-tab=arr]', 900); hex_ = None
            F = {x['hex']: x for x in json.loads((FAELLE / 'sa_1220.json').read_text())['trk']}
            for h in pg.evaluate("[...document.querySelectorAll('#arr [data-mehr]')].map(e=>e.dataset.mehr)"):
                pg.evaluate("h=>[...document.querySelectorAll('#arr [data-mehr]')].find(e=>e.dataset.mehr===h).click()", h); pg.wait_for_timeout(300); z = pg.query_selector('#mehr [data-zeig]')
                if z and (not F.get(z.get_attribute('data-zeig'), {}).get('ground')) == luft: hex_ = z.get_attribute('data-zeig'); z.click(); break
                pg.click('#mehr .zu')
            lauf(pg, 4000)
            r = pg.evaluate("()=>{const P=[...document.querySelectorAll('#scope g.pt[transform]')],q=e=>e.getBoundingClientRect(),k=q(document.querySelector('#rinfo')),S=[...document.querySelectorAll('#scope .schild .lb')].map(q);return{wahl:P.filter(e=>e.querySelector('.ring')).map(e=>e.dataset.hex),hell:P.filter(e=>!e.classList.contains('matt')).length,schild:S.length,drin:P.filter(e=>e.querySelector('.ring .fp,.fp')&&e.classList.contains('wahl')).length,unter:k.width?S.filter(b=>b.left<k.right-1&&b.right>k.left+1&&b.top<k.bottom-1&&b.bottom>k.top+1).length:0}}")
            pruefe(n, hex_ and r['wahl'] == [hex_] and r['hell'] == 1 and r['schild'] == 1 and r['drin'] == 1 and not r['unter'], f'nicht eindeutig markiert: {hex_} {r}'); blick(pg, n)
            klick(pg, '#uhr' if g != 'Laptop' else '#wann', 1500); r = pg.evaluate("[...document.querySelectorAll('#scope .ring,#scope .matt')].filter(e=>e.getClientRects().length).length"); pruefe(n, r == 0, f'Markierung bleibt nach dem Tippen woanders: {r}'); c.close()
    # Kärtchen am Band: in jeder Größe und bei jeder Meldung (verspäteter Abflug, verspäteter Flieger, ausgewichen) ragt nichts über den Rand
    def spaeter(art):
        def f(F):
            B = F['board']; plus = lambda z, m: '%02d:%02d' % divmod((int(z[:2]) * 60 + int(z[3:]) + m) % 1440, 60)
            if art == 'Abflug':
                for x in B['departures']: x['info'] = 'verspätet ' + plus(x['time'], 25)
            else:
                for x in B['arrivals']:
                    if 'gelandet' not in (x.get('info') or ''): x['info'] = 'erwartet ' + plus(x['time'], 45)
                if art == 'weg':
                    for k, o in F['zu']['f'].items():
                        if k.startswith('arr') and not o.get('land'): o.update(aus='Friedrichshafen', unten=1)
        return f
    for art in ('Abflug', 'Ankunft', 'weg'):
        for g in ('Handy', 'Handy klein', 'Laptop', 'Großer Schirm'):
            for d in (True, False):
                if d and g not in ('Handy', 'Handy klein'): continue
                n = f"Kärtchen {art} {g}{' dicht' if d else ''}"; print(n); c, pg = oeffne(b, 'sa_1220', g, aendern=spaeter(art))
                if d: pg.set_viewport_size(dict(width=GROESSEN[g][0], height=560)); lauf(pg, 3000)
                if art == 'weg' and d:
                    pg.evaluate("[...document.querySelectorAll('#band .k.rot')].forEach((e,i)=>e.textContent=['woanders','weicht aus','Durchstart','kreist','verspätet','gestrichen'][i%6])")   # alle Kurzformen einmal
                r = pg.evaluate("[...document.querySelectorAll('#band .anh')].flatMap(e=>{const b=e.getBoundingClientRect();return[...e.querySelectorAll('.o,.n,.u,.k,.bk')].filter(x=>{const g=document.createRange();g.selectNodeContents(x);const q=g.getBoundingClientRect();return q.width&&(q.right>b.right-3||q.left<b.left||q.bottom>b.bottom+1)}).map(x=>x.textContent)})")
                eng = pg.evaluate("!!document.querySelector('#band .gitter.dicht')"); pruefe(n, not r and (eng or not d), f'ragt über den Rand: {r}, dicht: {eng}'); blick(pg, n); c.close()
    # Samstag mit elf Fliegern: kein Schild liegt auf einem anderen, und jeder hat eines
    for g in ('Handy', 'Handy klein', 'Laptop'):
        n = f'Viele Schilder {g}'; print(n); c, pg = oeffne(b, 'sa_1220', g); g != 'Laptop' and klick(pg, '#unten [data-tab=radar]', 900); klick(pg, '[data-radar="2d"]', 3000)
        R = pg.evaluate("[...document.querySelectorAll('#scope .schild .lb')].map(e=>{const b=e.getBoundingClientRect();return[b.left,b.top,b.right,b.bottom]})"); U = [(p, q) for i, p in enumerate(R) for q in R[i + 1:] if p[0] < q[2] - 1 and q[0] < p[2] - 1 and p[1] < q[3] - 1 and q[1] < p[3] - 1]
        pruefe(n, len(R) >= 9 and not U, f'{len(R)} Schilder, übereinander: {U}')
        w = pg.evaluate("[...document.querySelectorAll('#scope g.pt')].filter(e=>e.querySelector(':scope>line')).length"); pruefe(n, w <= len(R) // 2, f'{w} von {len(R)} Schildern hängen an einer Linie statt am Flieger')
        if g != 'Laptop': pruefe(n, all(p[3] - p[1] < 32 for p in R), 'viele Flieger: Schilder sind nicht einzeilig'); blick(pg, n + ' 2d'); klick(pg, '[data-radar="3d"]', 9000); blick(pg, n + ' 3d'); c.close()
    # Einer rollt, einer landet (25.12., 15:08): jeder hat immer sein Schild, keines liegt auf einem anderen, egal wie weit der Anflug ist
    def rolltLandet(km, gs):
        def f(F):
            zwei(F); F['trk'][0].update(lat=47.2595, lon=11.351, alt=0, gs=gs, vr=0, ground=True, tr=[]); z = F['zu']['f'][F['zu']['p'][F['trk'][0]['hex']]]; z.pop('weg', None); z['fahrt'] = F['t'] - 5
            F['trk'][1].update(lat=47.26 + km * .0006, lon=11.344 + km * .0132, alt=round(1906 + km * 172), tr=[[47.26 + (km + i) * .0006, 11.344 + (km + i) * .0132, F['t'] - i * 14, round(1906 + (km + i) * 172)] for i in range(12, -1, -1)])
        return f
    for g in ('Handy', 'Handy klein', 'Laptop'):
        n = f'Rollt und landet {g}'; print(n)
        for km in (2, 4, 6, 9, 13, 18):
            for gs in (0, 12):
                c, pg = oeffne(b, 'wt_1704', g, aendern=rolltLandet(km, gs)); g != 'Laptop' and klick(pg, '#unten [data-tab=radar]', 900); lauf(pg, 4000)
                r = pg.evaluate("[...document.querySelectorAll('#nTal .tf')].map(e=>{const b=e.querySelector('.tx').getBoundingClientRect();return[+e.querySelector('.tx').style.opacity,b.left,b.top,b.right,b.bottom,e.querySelector('.t1').textContent]})")
                pruefe(n, len(r) == 2 and all(x[0] for x in r) and (r[0][3] <= r[1][1] + 1 or r[1][3] <= r[0][1] + 1 or r[0][4] <= r[1][2] + 1 or r[1][4] <= r[0][2] + 1), f'{km} km, {gs} kt: {r}')
                if km == 4: blick(pg, f'{n} {gs}')
                c.close()
    # Landet nur einer, zählt die große Zahl oben die letzten drei Minuten auf die Sekunde herunter, genau wie das Schild bei mehreren
    for g in ('Handy', 'Laptop'):
        n = f'Countdown {g}'; print(n); c, pg = oeffne(b, 'wt_1704', g, aendern=anflug); g == 'Handy' and klick(pg, '#unten [data-tab=radar]', 900); lauf(pg, 4000)
        z = lambda: re.search(r' (\d):(\d\d)\s*min$', pg.evaluate("document.querySelector('#nTal .t1').textContent").strip()); a = z(); lauf(pg, 5000); e = z(); s = lambda m: int(m[1]) * 60 + int(m[2]); pruefe(n, a and e and 3 <= s(a) - s(e) <= 8, f"zählt nicht herunter: {a and a[0]} dann {e and e[0]}"); blick(pg, n); c.close()
    # Wer in Innsbruck steht, steht in allen Ansichten unter INN und liegt nirgends als Flieger darauf. Der Rest des Bildes richtet sich nur nach denen, die fliegen
    def steht(F):
        abgehoben(F); x = F['trk'][0]; x.update(lat=47.2581, lon=11.3498, alt=0, gs=0, vr=0, ground=True, at=F['t'] - 350, tr=[]); F['zu']['f'][F['zu']['p'][x['hex']]].pop('weg', None); F['aircraft'] = []
        for f in F['board']['departures']:
            if 'EW 9715' in f['flights']: f['info'] = 'letzter Aufruf'
    for g in ('Handy', 'Handy klein', 'Laptop'):
        n = f'Steht in Innsbruck {g}'; print(n); c, pg = oeffne(b, 'wt_1704', g, aendern=steht); g != 'Laptop' and klick(pg, '#unten [data-tab=radar]', 900)
        klick(pg, '[data-radar="2d"]', 2500); t = pg.evaluate("[...document.querySelectorAll('#scope .hier')].map(e=>e.textContent).join()"); pruefe(n, 'EW 9715 steht' in t and not pg.evaluate("document.querySelectorAll('#scope .pt.dep .fp').length"), f'2D: {t!r}'); blick(pg, n + ' 2d')
        klick(pg, '[data-radar="3d"]', 9000); blick(pg, n + ' 3d'); klick(pg, '[data-radar="tal"]', 2500); t = pg.evaluate("document.querySelector('#nTal .f3').textContent"); pruefe(n, 'EW 9715' in t, f'Inntal: {t!r}')
        r = pg.evaluate("(()=>{const s=document.querySelector('#nTal svg').getBoundingClientRect();return ['f1','f2','f3'].map(k=>document.querySelector('#nTal .'+k).getBoundingClientRect()).every(q=>q.left>=s.left-1&&q.right<=s.right+1)})()"); pruefe(n, r, 'Inntal: Text ist abgeschnitten'); blick(pg, n + ' tal'); c.close()
    # Eine Lage, drei Ansichten: 2D und 3D zeichnen genau dieselben Flieger und dieselben Schilder unter INN, das Inntal nur welche davon. Geprüft wird, was wirklich gezeichnet ist
    def lande(F): x = anflug(F); gelandet(F, x)
    # Gate zu, aber kein Signal: „ohne Signal“, nicht „steht“, denn er kann schon rollen
    def stumm(F):
        steht(F)
        for f in F['board']['departures']:
            if 'EW 9715' in f['flights']: f['info'] = 'Gate geschlossen'
    for g in ('Handy', 'Laptop'):
        n = f'Gate zu ohne Signal {g}'; print(n); c, pg = oeffne(b, 'wt_1704', g, aendern=stumm); g != 'Laptop' and klick(pg, '#unten [data-tab=radar]', 900)
        klick(pg, '[data-radar="2d"]', 2500); t = pg.evaluate("[...document.querySelectorAll('#scope .hier')].map(e=>e.textContent).join()"); pruefe(n, 'EW 9715 ohne Signal' in t and 'EW 9715 steht' not in t, t)
        r = pg.evaluate("(()=>{const q=e=>e.getBoundingClientRect(),H=[...document.querySelectorAll('#scope .hier')].map(q);return [...document.querySelectorAll('#scope .mapt:not(.hier)')].filter(e=>H.some(h=>{const b=q(e);return b.right>h.left&&b.left<h.right&&b.bottom>h.top+2&&b.top<h.bottom-2})).map(e=>e.textContent)})()"); pruefe(n, not r, f'liegt unter dem Schild: {r}'); blick(pg, n); c.close()
    # Einmal losgerollt: ohne Signal bleibt es überall bei „rollt“, nirgends steht wieder „steht“ oder „ohne Signal“
    def rolltStumm(F):
        stumm(F); F['trk'][0].update(gs=12, at=F['t'] - 360); F['zu']['f'][F['zu']['p'][F['trk'][0]['hex']]]['fahrt'] = F['t'] - 360
    for g in ('Handy', 'Laptop'):
        n = f'Rollt ohne Signal {g}'; print(n); c, pg = oeffne(b, 'wt_1704', g, aendern=rolltStumm); klick(pg, '#unten [data-tab=radar]' if g == 'Handy' else '[data-tab=radar]', 900); lauf(pg, 3000)
        t = pg.evaluate("document.querySelector('#nTal .t1')?.textContent"); pruefe(n, t == 'DUS rollt', f'Auto zeigt nicht, dass er rollt: {t}'); blick(pg, n)
        klick(pg, '[data-radar="2d"]', 2500); t = pg.evaluate("document.querySelector('#scope').textContent"); pruefe(n, 'EW 9715' in t and 'EW 9715 steht' not in t and 'ohne Signal' not in t, f'2D: {t[-300:]}'); blick(pg, n + ' 2d'); c.close()
    LAGEN = [('wt_1704', None, 'wie er ist'), ('sa_1220', None, 'Samstag'), ('wt_1704', zwei, 'steigt und landet'), ('wt_1704', steht, 'steht'), ('wt_1704', anflug, 'Anflug'), ('wt_1704', lande, 'eben gelandet'), ('wt_1704', abgehoben, 'abgehoben'), ('wt_1704', lambda F: (abgehoben(F), F['trk'][0].update(lat=47.2595, lon=11.351, alt=0, gs=9, vr=0, ground=True, tr=[]), (lambda z: (z.pop('weg', None), z.update(fahrt=F['t'] - 5)))(F['zu']['f'][F['zu']['p'][F['trk'][0]['hex']]])), 'rollt'), ('wt_1704', rolltStumm, 'rollt, Signal seit sechs Minuten weg')]
    for F, ae, was in LAGEN:
        for g in ('Handy', 'Laptop'):
            n = f'Gleiche Lage {was} {g}'; print(n); c, pg = oeffne(b, F, g, **({'aendern': ae} if ae else {})); g == 'Handy' and klick(pg, '#unten [data-tab=radar]', 900); r = {}
            for a, q in (('2d', '#scope'), ('3d', '#nDrei'), ('tal', '#nTal'), ('2d', '#scope')):
                klick(pg, f'[data-radar="{a}"]', 3000); r[a] = [x for x in (pg.get_attribute(q, 'data-lage') or '').split(',') if x]
                if a != 'tal': r['h' + a] = pg.evaluate("[...document.querySelectorAll('#scope .hier')].map(e=>e.textContent).join()") if a == '2d' else pg.get_attribute(q, 'data-hier') or ''
            pruefe(n, r['2d'] == r['3d'] and r['h2d'] == r['h3d'] and set(r['tal']) <= set(r['2d']) and (r['2d'] or r['h2d']), f'Ansichten zeigen Verschiedenes: {r}'); c.close()
    # Jeder, der fliegt oder rollt, ist im Bild: einer kurz vor der Landung, einer weit weg, einer rollt in Amsterdam
    def weit(F):
        zwei(F); q = [t for t in F['trk'] if t['hex'] in F['zu']['p'] and F['zu']['p'][t['hex']].startswith('arr')]; assert q
        F['trk'][0].update(lat=51.6, lon=1.4, alt=36000, gs=440, vr=0, trk=300)
    for g in ('Handy', 'Handy klein', 'Laptop'):
        n = f'Alle im Bild {g}'; print(n); c, pg = oeffne(b, 'wt_1704', g, aendern=weit); g != 'Laptop' and klick(pg, '#unten [data-tab=radar]', 900)
        r = {}
        for a in ('2d', '3d'):
            klick(pg, f'[data-radar="{a}"]', 9000)
            r[a] = (pg.get_attribute('#scope' if a == '2d' else '#nDrei', 'data-aktiv') or '').split(','); blick(pg, n + ' ' + a)
        klick(pg, '[data-radar="tal"]', 3000); r['tal'] = pg.get_attribute('#nTal', 'data-lage').split(','); blick(pg, n + ' tal')
        # Ein Inhalt für alle: was am Flieger steht, ist im Inntal, unter „Außerhalb“, in 2D und in 3D dasselbe (nur die Sekunden laufen weiter)
        ohne = lambda x: re.sub(r'[\d:.,\s\u202f]+', '#', x); lies = lambda w: {h: [ohne(x) for x in L] for h, L in pg.evaluate("w=>[...document.querySelectorAll(w)].filter(e=>e.querySelector('.schild')).map(e=>[e.dataset.hex||e.querySelector('[data-hex]').dataset.hex,[...e.querySelectorAll('.schild text')].map(t=>t.textContent)])", w)}
        S = lies('#nTal .tf,#nTal .fern b'); klick(pg, '[data-radar="2d"]', 2500); Z = lies('#scope [data-hex]'); d3 = ohne(pg.evaluate("document.querySelector('#nDrei canvas').getAttribute('aria-label')"))
        pruefe(n, len(S) >= 2 and S.keys() <= Z.keys() and all(len(S[h]) >= 2 and S[h][:2] == Z[h][:2] and all(x in d3 for x in S[h][:2]) for h in S), f'Schilder zeigen Verschiedenes: {S} {Z} {d3}')
        pruefe(n, len(r['tal']) >= 2 and r['2d'] == r['3d'] == r['tal'], f'nicht jeder Aktive ist überall im Bild: {r}')
        c.close()
    # Außerhalb des Tals: Ankünfte nach Zeit, Abflüge extra, alles in geraden Spalten. Eine Ankunft, die erst vorbeifliegt, hat den Bogen zurück zur Bahn vor der Nase
    def vorbei(F):
        x = anflug(F); x.update(lat=47.449, lon=11.871, alt=11975, trk=117, gs=267, vr=-700, ground=False, at=F['t'], tr=[[47.6, 11.437, F['t'] - 230, 16350], [47.499, 11.73, F['t'] - 80, 12800]])
        for i, (h, s) in enumerate([(k, v) for k, v in F['zu']['p'].items() if v.startswith('arr') and k != x['hex']][:4]):
            t = next((t for t in F['trk'] if t['hex'] == h), None)
            if t: t.update(lat=49.5 + i * .9, lon=9 - i, alt=35000, gs=440, vr=0, trk=140, ground=False, at=F['t'], tr=[])
        return x
    for g in ('Handy', 'Handy klein', 'Laptop'):
        n = f'Vorbeiflug {g}'; print(n); c, pg = oeffne(b, 'wt_1704', g, aendern=vorbei); g != 'Laptop' and klick(pg, '#unten [data-tab=radar]', 900); klick(pg, '[data-radar="tal"]', 5000)
        r = pg.evaluate("[...document.querySelectorAll('#nTal .fern>div')].map(d=>[d.firstChild.textContent,[...d.querySelectorAll('b')].map(b=>[b.textContent,Math.round(b.getBoundingClientRect().left),Math.round(b.getBoundingClientRect().width)])])")
        pruefe(n, r and all(len({x[2] for x in L}) == 1 for _, L in r), f'keine geraden Spalten: {r}')
        zeit = [int(m[1] or 0) * 60 + int(m[2]) for _, L in r[:1] for x in L if (m := re.search(r'(?:(\d+):)?(\d+) (?:min|h)', x[0]))]; pruefe(n, r[0][0] == 'Kommen noch' and zeit == sorted(zeit), f'nicht nach Zeit: {r}')
        z = pg.evaluate("[...document.querySelectorAll('#nTal path')].map(p=>p.getAttribute('d')||'').filter(d=>(d.match(/L/g)||[]).length===24).map(d=>d.slice(1).split('L').map(p=>+p.split(' ')[0]))")
        pruefe(n, len(z) == 1 and max(z[0]) > z[0][0] > z[0][-1], f'kein Bogen zurück: {z}'); blick(pg, n); c.close()
    # Zugang: Gästecode festlegen, wenn das Gerät schon angemeldet ist
    for g in ('Handy', 'Laptop'):
        n = f'Gästecode {g}'; print(n); c, pg = oeffne(b, 'wt_1704', g, ls={'schluessel': 'a' * 64}); klick(pg, '#app [data-ein]'); klick(pg, '[data-e=gast]'); pruefe(n, pg.inner_text('#nCode h2') == 'Gästecode' and pg.inner_text('#nCode .los') == 'Speichern', 'falsches Fenster'); blick(pg, n); c.close()
    # Ein Abflug fehlt auf der Tafel und kommt aus dem Flugplan: überall als solcher zu erkennen
    def ausplan(F):
        D = F['board']['departures']
        D += [dict(time='19:10', status='', flights=['BY 1675'], airline='TUI Airways', type='B738', place='Newcastle', info='', past=False, plan=1), dict(time='20:30', status='', flights=['BY 7649'], airline='TUI Airways', type='B738', place='Birmingham', info='', past=False, plan=1)]
        D.sort(key=lambda f: f['time']); F['board']['flugplan'] = dict(stand='14.12.2026', dazu=2)
    for g in ('Handy', 'Handy klein', 'Laptop'):
        n = f'Laut Flugplan {g}'; print(n); c, pg = oeffne(b, 'wt_1704', g, aendern=ausplan); pruefe(n, 'NCL' not in pg.inner_text('#band') and 'BHX' not in pg.inner_text('#band'), 'Leerflug hat einen Check-in'); blick(pg, n)
        if g != 'Laptop': klick(pg, '#unten [data-tab=dep]', 900); pruefe(n, 'nur laut Flugplan' in pg.inner_text('#app'), 'Hinweis fehlt bei den Abflügen'); blick(pg, n + ' Abflüge')
        klick(pg, '#app [data-ein]'); klick(pg, '[data-e=quellen]'); pruefe(n, 'PDF vom 14.12.2026, 2 Flüge ergänzt' in pg.inner_text('#nQu'), pg.inner_text('#nQu')); c.close()
    # Am Computer in den Listen geblättert: Die Überschrift bleibt stehen, und nichts scheint durch
    for tab in ('alles', 'radar', 'arr', 'dep'):
        n = f'Geblättert {tab}'; print(n); c, pg = oeffne(b, 'sa_1220', 'Laptop'); klick(pg, f'[data-tab={tab}]', 900)
        for k in ('arr', 'dep'): klick(pg, f'[data-fr={k}]', 500)
        r = pg.evaluate("[...document.querySelectorAll('.tkopf')].filter(e=>e.getClientRects().length).map(e=>{let s=e.parentElement;while(s&&s.scrollHeight<=s.clientHeight+2)s=s.parentElement;if(!s)return[0,0];s.scrollTop=300;const a=e.getBoundingClientRect(),b=s.getBoundingClientRect(),x=document.elementFromPoint(a.left+20,a.top+a.height/2);return[s.scrollTop,Math.round(a.top-b.top),e.contains(x)]})")
        pruefe(n, r and any(x[0] > 50 for x in r) and all(x[0] < 1 or -1 <= x[1] <= 2 and x[2] for x in r), f'Überschrift ist weg: {r}'); blick(pg, n); c.close()
    # Datenquellen: was die Station zu Hause fragt und wer wann gebremst hat
    def daheim(F): t = F['t']; F['daheim'] = dict(t=t, tag='2026-12-21', netze={'adsb.fi': dict(n=210, gut=208, pause=t + 400, fehler='HTTP 429', sperren=[[t - 200, 429, 600]]), 'adsb.lol': dict(n=35, gut=35, pause=0, fehler=None, sperren=[])})
    for g in ('Handy', 'Laptop'):
        n = f'Datenquellen daheim {g}'; print(n); c, pg = oeffne(b, 'wt_1704', g, aendern=daheim); klick(pg, '#app [data-ein]'); klick(pg, '[data-e=quellen]'); t = pg.inner_text('#nQu'); pruefe(n, 'bremst, Pause bis 17:1' in t and '35 Abfragen heute, nie gebremst' in t, t); blick(pg, n); c.close()
    # Auto: bei 40 km noch die Karte mit allen, unter 25 km das Inntal
    def anflugkm(lon, alt):
        def f(F): x = anflug(F); x.update(lat=47.40 if lon > 11.8 else 47.29, lon=lon, alt=alt, trk=250, gs=200, ground=False, at=F['t'], tr=[])
        return f
    for g in ('Handy', 'Laptop'):
        for lon, alt, soll in ((11.92, 9000, False), (11.6, 5000, True)):
            n = f"Auto {'nah' if soll else 'weit'} {g}"; print(n); c, pg = oeffne(b, 'wt_1704', g, aendern=anflugkm(lon, alt)); g == 'Handy' and klick(pg, '#unten [data-tab=radar]', 900); klick(pg, '[data-radar="auto"]', 2500)
            pruefe(n, pg.evaluate("document.querySelector('#nTal').getClientRects().length>0") == soll, 'falsche Ansicht'); c.close()
    # Markiert, Tab eine Stunde im Hintergrund, inzwischen gelandet und ohne Signal: darf nicht an der alten Stelle stehen bleiben
    n = 'Markierter Flieger nach einer Stunde'; print(n); H = {}; c, pg = oeffne(b, 'wt_1704', 'Laptop', aendern=lambda F: H.update(F=F))
    klick(pg, '[data-radar="2d"]', 1500); hx = pg.evaluate("[...document.querySelectorAll('#scope .pt')].map(e=>e.dataset.hex)"); hx = next(h for h in hx if h in H['F']['zu']['p']); pg.evaluate("h=>{const e=document.querySelector('#scope .pt[data-hex=\"'+h+'\"]'),r=e.getBoundingClientRect(),o={bubbles:true,pointerId:1,button:0,clientX:r.x+r.width/2,clientY:r.y+r.height/2};for(const t of['pointerdown','pointerup','click'])e.dispatchEvent(new PointerEvent(t,o))}", hx); lauf(pg, 1500)
    H['F']['trk'] = [t for t in H['F']['trk'] if t['hex'] != hx]; H['F']['aircraft'] = [a for a in H['F'].get('aircraft', []) if a['hex'] != hx]
    zu = "z=>{Object.defineProperty(document,'hidden',{value:z,configurable:true});document.dispatchEvent(new Event('visibilitychange'))}"
    pg.evaluate(zu, True); pg.clock.fast_forward(3600000); pg.evaluate(zu, False); lauf(pg, 20000); pruefe(n, not pg.evaluate("h=>!!document.querySelector('#scope .pt[data-hex=\"'+h+'\"]')", hx), 'steht noch an der alten Stelle'); c.close()
    print('Warteschleife'); c, pg = oeffne(b, 'wt_1704', 'Laptop', aendern=kreist); t = pg.inner_text('#band') + pg.inner_text('#arr'); pruefe('Warteschleife', 'Flieger kreist' in t and 'kreist bei Kufstein' in t and pg.is_visible('#scopeBox'), 'wird nicht erkannt oder nicht auf der Karte gezeigt'); blick(pg, 'Warteschleife'); c.close()

    print('Zuordnung ohne Signal'); c, pg = oeffne(b, 'wt_1704', 'Handy'); lauf(pg, 1000)
    pg.evaluate("Date.now=(o=>()=>o()+200000)(Date.now)"); lauf(pg, 20000); blick(pg, 'Flieger ohne Signal'); c.close()

    print('Ein Fenster ist kaputt'); c, pg = oeffne(b, 'wt_1704', 'Laptop', extra="Object.defineProperty(SVGElement.prototype,'style',{get(){throw new Error('Test-Absturz')}})")
    klick(pg, '[data-radar=tal]', 1500); t = pg.inner_text('#arr'); pruefe('kaputtes Fenster', 'Ankünfte' in t and 'LGW' in t and 'U2 8700' in pg.inner_text('#band'), 'die anderen Fenster stehen'); pruefe('kaputtes Fenster', any(a.startswith('POST') and a.endswith('/fehler') for a in pg.abrufe), 'Fehler wurde nicht gemeldet'); c.close()

    print('Server fällt aus'); c, pg = oeffne(b, 'wt_1704', 'Handy', server='weg'); lauf(pg, 5000); t = pg.inner_text('#app'); pruefe('Server weg', 'U2 8700' in t and 'nicht erreichbar' in t, t[:200]); blick(pg, 'Server weg')
    pg.zustand['server'] = 'gut'; lauf(pg, 45000); t = pg.inner_text('#app'); pruefe('Server wieder da', 'nicht erreichbar' not in t and 'im Landeanflug' in t, t[:300]); pruefe('Server weg', not pg.fehler, pg.fehler[:2]); c.close()
    b.close()
print(f'{len(FEHLER)} Fehler'); sys.exit(1 if FEHLER else 0)
