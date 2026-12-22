#!/usr/bin/env python3
"""Browser-Test der fertigen Website: alle Bereiche auf vier Bildschirmgrößen, mit gespeicherten Beispieltagen statt echter Daten.
Aufruf: python3 tests/seite.py <gebauter Ordner> [Bilderordner]. Bricht mit Fehler ab bei Skriptfehlern, Abgeschnittenem oder verbotenen Abrufen."""
import datetime as dt, json, pathlib, sys
from playwright.sync_api import sync_playwright

ORDNER, BILDER = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else None
FAELLE = pathlib.Path(__file__).parent / 'faelle'
HTML, GEO = (ORDNER / 'index.html').read_text(encoding='utf-8'), (ORDNER / 'geo.json').read_bytes()
GROESSEN = {'Handy': (390, 844), 'Handy klein': (360, 700), 'Tablet': (820, 1100), 'Laptop': (1636, 925), 'Großer Schirm': (2632, 1299)}
FEHLER = []
RUHE = '*,*::before,*::after{animation:none!important;transition:none!important}'
# Steht etwas seitlich über den Rand oder ist Text abgeschnitten? (Laufschriften und die Karte dürfen das)
RAND = """()=>{const W=innerWidth,o=[],wo=e=>e.tagName.toLowerCase()+'.'+String(e.className.baseVal??e.className).split(' ').join('.')+' „'+(e.textContent||'').trim().slice(0,30)+'“';
document.querySelectorAll('#neu *,.nfe:not([hidden]) *,#settings.on *').forEach(e=>{if(e instanceof SVGElement||!e.offsetParent||e.closest('.scope,.tk,#nLauf,#nDrei,.voll'))return;const r=e.getBoundingClientRect();if(!r.width||!r.height)return;
if(r.right>W+1||r.left<-1)o.push('über den Rand: '+wo(e));if(!e.children.length&&e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).display!=='inline'&&getComputedStyle(e).overflow!=='visible')o.push('abgeschnitten: '+wo(e))});return [...new Set(o)].slice(0,5)}"""


def oeffne(b, fall, groesse, server='gut', ls=None, extra=''):
    F, vp = json.loads((FAELLE / f'{fall}.json').read_text()), GROESSEN[groesse]; T = F['t']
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
            if n == '': return route.fulfill(status=200, content_type='text/html', body=HTML)
            if n == 'geo.json': return route.fulfill(status=200, content_type='application/json', body=GEO)
            if n == 'data/state.json': return js(dict(board={**F['board'], 'via': None}))
            if n.startswith('fonts/'): return route.fulfill(status=200, content_type='font/woff2', body=(ORDNER / n).read_bytes())
            return js({}) if n == 'fassung.json' else route.abort()
        if 'open-meteo' in u: return js(dict(current=dict(temperature_2m=-2.3, weather_code=3, wind_speed_10m=11.5, wind_direction_10m=265, wind_gusts_10m=38), hourly=dict(time=[T - T % 3600 - 14 * 3600 + i * 3600 for i in range(48)], temperature_2m=[-4 + (i % 24) / 6 for i in range(48)], weather_code=[3] * 48)))
        if 'api.adsb.lol' in u: return js(dict(now=T * 1000, ac=[dict(hex='abc123', flight='AUA1 ', lat=47.5, lon=11.9, alt_baro=9000, gs=250, track=230)]))
        if pg.zustand['server'] == 'weg': return route.abort()
        if '/state' in u: return js(dict(v=3, generated=T, source='FlyItalyADSB + adsb.lol', aircraft=[dict(hex='fremd1', cs='DLH9AB', reg='D-AIAB', type='A320', lat=47.6, lon=11.6, alt=34000, ground=False, gs=430, trk=170, vr=0, seen=3)], trk=[{k: v for k, v in x.items() if k != 'tr' or 'tr=1' in u} for x in F['trk']], zu=F['zu'], pt={}, board=F['board'], errors=[],
                                         nets={'FlyItalyADSB': dict(n=23, alter=6, pause=0), 'adsb.lol': dict(n=19, alter=20, pause=0)}, stand=dict(verfolgt=T - 6, gesucht=9, fehler=None, tafel=dict(weg='direkt'), partner=dict(um=T - 60, fehler=[]))))
        return js({})
    pg.route('**/*', netz); pg.goto('http://app/'); pg.clock.pause_at(dt.datetime.fromtimestamp(T + 3, dt.timezone.utc)); pg.wait_for_timeout(150); lauf(pg, 3000); pg.add_style_tag(content=RUHE); lauf(pg, 2000)
    return c, pg


# Check-in-Tafel: jeder Check-in genau einmal, alles im Bild, alle Zeilen gleich hoch
TAFEL_OK = r"""(()=>{const Z=[...document.querySelectorAll('#nTf li')],F=[],n=Z.map(z=>z.children[1].textContent);if(!Z.length)F.push('leer');if(new Set(n).size!==n.length)F.push('doppelt');
const h=Z.map(z=>z.getBoundingClientRect());if(Math.max(...h.map(r=>r.height))-Math.min(...h.map(r=>r.height))>1)F.push('verschieden hoch');if(h.some(r=>r.bottom>innerHeight||r.right>innerWidth))F.push('nicht alles im Bild');
for(const z of Z)for(const e of z.children){const g=document.createRange();g.selectNodeContents(e);const r=g.getBoundingClientRect(),x=e.nextElementSibling;if(r.right>(x?x.getBoundingClientRect().left:z.getBoundingClientRect().right)+1)F.push('ragt hinaus: '+e.textContent)}return F.slice(0,5)})()"""
# Browser mit Meldungen, nachgestellt: merkt sich, was an den Server geht und was die Seite selbst zeigt
PUSH = """window.geschickt=[];window.gezeigt=[];window.weg=0;window.Notification=class{static permission='granted';static async requestPermission(){return 'granted'}};let abo=null;
const reg={showNotification:async t=>{gezeigt.push(t)},pushManager:{getSubscription:async()=>abo,subscribe:async()=>abo={endpoint:'https://fcm.googleapis.com/x',toJSON(){return{endpoint:this.endpoint,keys:{}}},unsubscribe:async()=>{abo=null;weg++}}}};
Object.defineProperty(navigator,'serviceWorker',{value:{register:async()=>reg,ready:Promise.resolve(reg)}});const altF=window.fetch;window.fetch=(u,o)=>{if(String(u).endsWith('/push')&&o&&o.method==='POST')geschickt.push(JSON.parse(o.body));return altF(u,o)}"""


def lauf(pg, ms): pg.clock.run_for(ms); pg.wait_for_timeout(50)


# Alle Knöpfe sehen gleich aus: gleicher Rahmen, eckig, gleich hoch, Gewähltes gleich hinterlegt, Knöpfe am Radar bündig mit Überschrift und Rand
STIL = r"""(()=>{const F=[],sicht=e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden',nam=e=>(e.id||e.className||e.tagName)+' „'+(e.textContent||e.getAttribute('aria-label')||'').trim().slice(0,18)+'“';
const probe=(v,f)=>{const d=document.createElement('i');d.style[f]=`var(--${v})`;document.body.append(d);const c=getComputedStyle(d)[f];d.remove();return c},kante=probe('kante','color'),ink=probe('ink','color'),wahl=probe('wahl','backgroundColor'),kh=document.body.dataset.form==='schmal'?40:36;
for(const e of document.querySelectorAll('button,input:not([type=checkbox]),.numsch,.nwa,.mctl')){if(!sicht(e))continue;const c=getComputedStyle(e);
 if(['Top','Right','Bottom','Left'].every(x=>parseFloat(c['border'+x+'Width'])>0)){
  if(c.borderTopLeftRadius!=='0px')F.push('rund: '+nam(e));if(![kante,ink].includes(c.borderTopColor))F.push('anderer Rahmen: '+nam(e)+' '+c.borderTopColor);
  const fest=e.matches('.btn,.los,.nfe input')?44:e.closest('.nfe,#settings')?40:kh;if(Math.abs(e.offsetHeight-fest)>1)F.push(`Höhe ${e.offsetHeight} statt ${fest}: `+nam(e))}
 if((e.getAttribute('aria-pressed')==='true'||e.getAttribute('aria-current')==='page')&&c.backgroundColor!==wahl)F.push('gewählt sieht anders aus: '+nam(e)+' '+c.backgroundColor)}
const r=q=>{const e=[...document.querySelectorAll(q)].find(sicht);return e&&e.getBoundingClientRect()},u=r('#nRad h2'),l=r('.nart'),st=r('.fen.eck[data-p=radar]')&&r('#nStift'),K=[r('.mctl'),r('.nzen')].filter(Boolean);
if(u&&l&&Math.abs(u.left-l.left)>1.5)F.push(`Umschalter nicht bündig: ${u.left} ${l.left}`);for(const k of K)if(st&&Math.abs(k.right-st.right)>1.5)F.push(`Knöpfe rechts nicht bündig: ${k.right} ${st.right}`);
return [...new Set(F)].slice(0,6)})()"""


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


def blick(pg, name):
    pruefe(name, not pg.fehler, pg.fehler[:2]); pg.fehler.clear(); r = pg.evaluate(RAND); pruefe(name, not r, r); r = pg.evaluate(STIL); pruefe(name, not r, r)
    if BILDER: BILDER.mkdir(parents=True, exist_ok=True); pg.screenshot(path=str(BILDER / (name.replace(' ', '_') + '.png')))


with sync_playwright() as p:
    b = p.chromium.launch()
    for g, vp in GROESSEN.items():
        for fall in ('wt_1704', 'sa_1220', 'wt_2056'):
            n = f'{g} {fall}'; print(n); schmal = vp[0] < 900; c, pg = oeffne(b, fall, g, ls={'neuHandyAuto': True}); blick(pg, n + ' Check-in')
            if fall == 'wt_1704':
                t = pg.inner_text('#nCi' if schmal else '#nCiL'); pruefe(n, 'U2 8700' in t and '17:20' in t and 'bei Hall' in t, 'Check-in zeigt U2 8700 bis 17:20 nicht richtig: ' + t[:200].replace('\n', ' '))
            if klick(pg, '[data-fr=ci]'):
                h = pg.evaluate("[...document.querySelectorAll('.nz.zu')].map(e=>Math.round(e.getBoundingClientRect().height))"); pruefe(n, not h or max(h) - min(h) <= 2, f'frühere Zeilen verschieden hoch {h}'); blick(pg, n + ' frühere')
            if klick(pg, '#nListe .nz .voll'): blick(pg, n + ' Details')
            if schmal and klick(pg, '[data-mini]'): blick(pg, n + ' kleiner Radar')
            if schmal: klick(pg, '.nnav [data-n=ra]', 2500); blick(pg, n + ' Radar')
            for a in ('tal', 'karte'):
                if klick(pg, f'#nRad [data-radar={a}]', 1500): blick(pg, n + ' ' + a)
            for a in ('3d', '2d'):
                if klick(pg, f'.nart [data-art="{a}"]', 1200): blick(pg, n + ' Karte ' + a)
            if tippe_flieger(pg): blick(pg, n + ' angetippt'); pruefe(n, pg.is_visible('#rinfo.on'), 'kein Infofenster nach dem Antippen'); klick(pg, '#rclose')
            if klick(pg, '[data-flug]', 1500): blick(pg, n + ' gewählt'); klick(pg, '[data-fit=near]'); klick(pg, '#rclose')
            if schmal:
                for a in ('ra', 'fl'): klick(pg, f'.nnav [data-n={a}]')
                blick(pg, n + ' Ankünfte'); klick(pg, '#nFl [data-fl=dep]'); blick(pg, n + ' Abflüge')
            klick(pg, '.nnav [data-n=ein]') or klick(pg, '.nrd[data-n=ein]'); blick(pg, n + ' Einstellungen'); pruefe(n, 'Philipp Pfitscher' in pg.inner_text('#nEin') and 'ODbL' in pg.inner_text('#nEin'), 'Impressum oder Quellen fehlen')
            klick(pg, '[data-e=quellen]'); blick(pg, n + ' Datenquellen'); pg.keyboard.press('Escape'); klick(pg, '.nnav [data-n=ein]') or klick(pg, '.nrd[data-n=ein]'); klick(pg, '[data-e=zeiten]'); blick(pg, n + ' Zeiten'); klick(pg, '#sClose'); pruefe(n, not pg.is_visible('#settings'), 'Zeiten lassen sich nicht schließen')
            pg.keyboard.press('Escape')
            if not schmal:
                oben = "['#nRad .nko .numsch','#nKopf .nrd','#nStift'].map(q=>Math.round(document.querySelector(q).getBoundingClientRect().top))"
                klick(pg, '#nStift'); o = pg.evaluate(oben); pruefe(n, len(set(o)) == 1, f'beim Bearbeiten nicht auf einer Höhe {o}'); blick(pg, n + ' Fenster anpassen')
                klick(pg, '[data-aus=tag]'); klick(pg, '[data-her=tag]'); klick(pg, '[data-fertig]'); blick(pg, n + ' danach')
                klick(pg, '.nrd[data-n=ein]'); klick(pg, '[data-w=tafel][data-v="1"]'); blick(pg, n + ' Tafel'); t = pg.evaluate(TAFEL_OK); pruefe(n, not t, f'Tafel: {t}'); klick(pg, '[data-tafel]'); pruefe(n, pg.is_visible('#nRad') and not pg.is_visible('#nTf'), 'Tafel lässt sich nicht schließen')
            fremd = {a for a in pg.abrufe if not any(x in a for x in ('http://app/', 'flugradar.phildemil.workers.dev', 'api.open-meteo.com'))}; pruefe(n, not fremd, f'unerwartete Abrufe {fremd}'); c.close()

    print('Meldungen'); c, pg = oeffne(b, 'wt_1704', 'Handy', extra=PUSH); klick(pg, '.nnav [data-n=ein]'); pruefe('Meldungen', not pg.is_visible('[data-w=mel_zu]'), 'ausgeschaltet: keine weiteren Knöpfe'); klick(pg, '[data-w=mel_wie][data-v=heute]', 500); klick(pg, '[data-w=mel_land][data-v="1"]', 500); blick(pg, 'Meldungen an')
    G = pg.evaluate('geschickt'); pruefe('Meldungen', len(G) == 2 and G[0]['test'] == 1 and G[1]['test'] == 0 and G[1]['land'] == 1 and G[1]['zu'] == 10 and G[1]['tag'] == '2026-12-21' and G[1]['abo']['endpoint'] == 'https://fcm.googleapis.com/x', f'Anmeldung falsch: {G}')
    pruefe('Meldungen', pg.evaluate('gezeigt') == [], 'der Server schickt, die Seite darf nicht doppelt melden'); klick(pg, '[data-w=mel_wie][data-v=aus]', 500); pruefe('Meldungen', pg.evaluate('geschickt').pop().get('aus') == 1 and pg.evaluate('weg') == 1, 'Abmeldung fehlt'); c.close()
    c, pg = oeffne(b, 'wt_1704', 'Handy', ls={'melden': dict(wie='immer', auf=1, zu=20, land=10)}, extra=PUSH.replace('pushManager:', 'ohne:')); lauf(pg, 35000); G = pg.evaluate('gezeigt'); pruefe('Meldungen ohne Push', any(x.startswith('LGW schließt in 1') for x in G) and len(G) == len(set(G)), f'die offene Seite meldet nicht selbst: {G}'); c.close()

    print('Zuordnung ohne Signal'); c, pg = oeffne(b, 'wt_1704', 'Handy'); lauf(pg, 1000)
    pg.evaluate("Date.now=(o=>()=>o()+200000)(Date.now)"); lauf(pg, 20000); blick(pg, 'Flieger ohne Signal'); c.close()

    print('Ein Fenster ist kaputt'); c, pg = oeffne(b, 'wt_1704', 'Laptop', extra="const alt=SVGElement.prototype.getBoundingClientRect;Object.defineProperty(SVGTextContentElement.prototype,'getComputedTextLength',{value(){throw new Error('Test-Absturz')}})")
    klick(pg, '#nRad [data-radar=tal]', 1500); t = pg.inner_text('#nFa'); pruefe('kaputtes Fenster', 'Ankünfte' in t and 'London' in t and '17:0' in pg.inner_text('#nKopf'), 'die anderen Fenster stehen'); pruefe('kaputtes Fenster', any(a.startswith('POST') and a.endswith('/fehler') for a in pg.abrufe), 'Fehler wurde nicht gemeldet'); c.close()

    print('Server fällt aus'); c, pg = oeffne(b, 'wt_1704', 'Handy', server='weg'); lauf(pg, 5000); t = pg.inner_text('#nCi'); pruefe('Server weg', 'U2 8700' in t and 'nicht erreichbar' in t, t[:200])
    pg.zustand['server'] = 'gut'; lauf(pg, 45000); t = pg.inner_text('#nCi'); pruefe('Server wieder da', 'nicht erreichbar' not in t and 'bei Hall' in t, t[:300]); pruefe('Server weg', not pg.fehler, pg.fehler[:2]); c.close()
    b.close()
print(f'{len(FEHLER)} Fehler'); sys.exit(1 if FEHLER else 0)
