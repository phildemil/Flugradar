// Bandplan – Server (Cloudflare Worker + Durable Object „Tracker“)
//
//   Tracker (gibt es genau einmal)   holt Flugtafel, Radar und die Zeiten der Partnerflughäfen, ordnet Flugzeug und Flug zu, merkt sich alles
//   Worker (jede Anfrage)            liefert der App den fertigen Stand, fragt für die Karte zusätzlich die Flieger im Umkreis ab
//
//   Tor                              ohne Code gibt es weder die App noch Daten. Zwei Codes: der eigene (alles) und ein Gästecode (nur ansehen), beide in der App geändert
//   Ablage (KV „seite/…“)            die gebaute App, das Rufzeichen-Verzeichnis und die Ersatz-Tafel, abgelegt von den GitHub-Läufen dieses Projekts
//
// Adressen: / (die App), POST /zugang (Anmelden), PUT /_neu (nur GitHub-Läufe), GET /state, GET /plan (fertig gerechnete Check-ins, z. B. für das Widget), GET/POST /settings, GET/POST /push (Meldungen aufs Handy), POST /code, POST /fehler, GET /stand (Zustand und Protokolle zur Fehlersuche, ohne Schiphol-Daten)
// Quellen: FlyItalyADSB (CC BY-SA 4.0), adsb.lol (ODbL 1.0), Flughafen Innsbruck, Listen der Partnerflughäfen, AeroDataBox.
// Schlüssel stehen nur als Secrets bei Cloudflare, nie hier.

const APT = { icao: 'LOWI', iata: 'INN', name: 'Innsbruck', lat: 47.2602, lon: 11.3439 };
const RADIUS_NM = 250;
const BOARD_URL = 'https://www.innsbruck-airport.com/';
const SEITE = 'https://phildemil.github.io';                                     // UMZUG: die bisherige Adresse. Solange sie läuft, bleiben die Daten auch ohne Code offen
const UA = 'Mozilla/5.0 (compatible; flugradar; +https://github.com/phildemil/Flugradar)';
const CORS = { 'Access-Control-Allow-Origin': SEITE, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
const json = (o, status = 200) => new Response(typeof o === 'string' ? o : JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

const ws = s => (s || '').replace(/\s+/g, ' ').trim();
const num = v => (typeof v === 'number' && isFinite(v) ? v : null);
const kurzFehler = e => (e && (e.name === 'TimeoutError' || e.name === 'AbortError') ? 'keine Antwort' : String((e && e.message) || e).slice(0, 90));
const wien = ms => new Date(ms).toLocaleString('sv-SE', { timeZone: 'Europe/Vienna' });   // „2026-12-22 21:46:05“
const wienStd = ms => +wien(ms).slice(11, 13);
const flugKey = s => { const m = /^([A-Z0-9]{2})\s*0*(\d+[A-Z]?)$/.exec(String(s || '').trim()); return m ? m[1] + m[2] : null; };   // „OS 0105“ → „OS105“
async function holeJson(url, kopf = {}, frist = 9000) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json', ...kopf }, signal: AbortSignal.timeout(frist) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

// ---- Positionen: zwei freie Radarnetze ----
function slim(a) {
  const lat = num(a.lat), lon = num(a.lon);
  if (lat == null || lon == null) return null;
  const ground = a.alt_baro === 'ground';
  const alt = ground ? 0 : (num(a.alt_baro) ?? num(a.alt_geom));
  const trk = [a.track, a.true_heading, a.mag_heading].map(num).find(v => v != null) ?? null;
  const vr = num(a.baro_rate) ?? num(a.geom_rate) ?? 0;
  return {
    hex: a.hex || '', cs: /^[A-Z0-9-]{2,8}$/i.test((a.flight || '').trim()) ? a.flight.trim().toUpperCase() : '', reg: a.r || '', type: a.t || '', desc: a.desc || '',
    lat: +lat.toFixed(4), lon: +lon.toFixed(4), alt: alt == null ? null : Math.round(alt), ground,
    gs: Math.round(num(a.gs) || 0), trk: trk == null ? null : Math.round(trk), vr: Math.round(vr),
    seen: Math.round(num(a.seen_pos) ?? num(a.seen) ?? 0),
    ...(a.route && a.route.from && a.route.to ? { rt: [a.route.from, a.route.to, num(a.route.count) || 1, a.route.from_iata || '', a.route.to_iata || ''] } : {}),   // vom Netz beobachtete Strecke dieses Rufzeichens (7 Tage)
  };
}

const GJ = new Map();   // gleiche Abfrage innerhalb von 12 s nur einmal an die Quelle (auch parallel); bei Sperre keine weiteren Abfragen
async function getJSON(url) {
  const now = Date.now(), c = GJ.get(url);
  if (c && now - c.t < 12000) return c.p;
  const host = srcHost(url);
  if (host && now < PS.wait[host]) { const e = new Error('Pause nach Sperre'); e.status = 0; throw e; }
  const p = (async () => {
    // cf.cacheTtl: Cloudflare merkt sich die Antwort pro Standort kurz – weniger Abfragen bei der Quelle
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json', ...(host === 'FlyItalyADSB' ? { 'X-Api-Key': FIA.key } : {}) }, signal: AbortSignal.timeout(6000), cf: { cacheTtl: 10, cacheEverything: true } });
    if (!r.ok) {
      const e = new Error('HTTP ' + r.status); e.status = r.status; e.retry = +r.headers.get('retry-after') || 0;
      if (host && [401, 403, 429].includes(r.status)) PS.wait[host] = Date.now() + Math.max(host === 'adsb.lol' ? Math.min(900, 60 * 2 ** PS.nein++) : 60, e.retry) * 1000;   // adsb.lol bremst: jedes Mal doppelt so lange in Ruhe lassen, höchstens 15 min
      throw e;
    }
    if (host === 'adsb.lol') PS.nein = 0;
    return r.json();
  })();
  GJ.set(url, { t: now, p }); p.catch(() => GJ.delete(url));
  if (GJ.size > 80) GJ.delete(GJ.keys().next().value);
  return p;
}

// FlyItalyADSB (Schlüssel, 30 Abfragen/min, liefert auch die beobachtete Strecke je Rufzeichen) trägt die Karte allein. adsb.lol erlaubt nur wenige Abfragen je Internetadresse, und die teilt sich
// dieser Server mit vielen fremden Projekten: Es springt hier nur ein, wenn FlyItalyADSB nicht antwortet. Im Alltag fragt es die Station zu Hause mit eigener Adresse (scripts/opensky_messung.py)
const FIA = { key: '' };
const fiaUrl = (la, lo, km) => 'https://api.flyitalyadsb.com/v2/lat/' + la + '/lon/' + lo + '/dist/' + Math.min(500, Math.ceil(km)) + '?fields=light&with=route';
const srcHost = u => u.includes('api.adsb.lol') ? 'adsb.lol' : u.includes('api.flyitalyadsb.com') ? 'FlyItalyADSB' : '';
const SOURCES = [
  ['FlyItalyADSB', fiaUrl(APT.lat, APT.lon, RADIUS_NM * 1.852)],
  ['adsb.lol', 'https://api.adsb.lol/v2/point/' + APT.lat + '/' + APT.lon + '/' + RADIUS_NM],
];
const PS = { nein: 0, good: null, goodAt: 0, last: {}, wait: Object.fromEntries(SOURCES.map(x => [x[0], 0])) };
const tSec = n => n > 1e11 ? Math.floor(n / 1000) : Math.floor(n);
async function positions(errors) {
  const t0 = Date.now(), res = [];
  for (const [name, url] of SOURCES) {
    if (name === 'FlyItalyADSB' && !FIA.key) continue;
    const L = PS.last[name], keep = L && t0 - L.t < 60000 ? L.v : null;
    if (t0 < PS.wait[name]) { errors.push(name + ': Pause nach Sperre (noch ' + Math.ceil((PS.wait[name] - t0) / 1000) + ' s)'); res.push(keep); continue; }
    try {
      const j = await getJSON(url), ac = (j.ac || j.aircraft || []).map(slim).filter(Boolean); if (!ac.length) throw new Error('leere Antwort');
      const v = { name, aircraft: ac, at: tSec(num(j.now) || Date.now()) }; PS.last[name] = { t: Date.now(), v }; res.push(v); break;   // das erste Netz, das antwortet, genügt
    } catch (e) { errors.push(name + ': ' + e.message); res.push(keep); }
  }
  const ok = res.filter(Boolean);
  if (ok.length) {
    const G = Math.max(...ok.map(l => l.at)), m = new Map();
    for (const l of ok) for (const a of l.aircraft) {
      const k = a.hex || a.cs, t = (a.seen || 0) + (G - l.at), o = m.get(k);
      if (t > 90) continue;
      if (!o || t < o.t) m.set(k, { a, t, rt: a.rt || (o && o.rt) }); else if (a.rt && !o.rt) o.rt = a.rt;
    }
    const v = { source: ok.map(l => l.name).join(' + '), aircraft: [...m.values()].map(x => ({ ...x.a, seen: x.t, ...(x.rt ? { rt: x.rt } : {}) })), at: G };
    PS.good = v; PS.goodAt = Date.now();
    return v;
  }
  if (PS.good && Date.now() - PS.goodAt < 180000) return { ...PS.good, stale: true };
  return { source: null, aircraft: [], at: Math.floor(Date.now() / 1000) };
}
// Einzelne Flugzeuge beim zweiten Netz nachfragen
async function hexList(ids) {
  const out = [];
  await Promise.all(ids.map(async h => { try { const j = await getJSON('https://api.adsb.lol/v2/hex/' + h); for (const a of (j.ac || [])) { const s = slim(a); if (s) out.push(s); } } catch (e) {} }));
  return out;
}
// Flugzeuge rund um mehrere Punkte (Radius R in NM), nur bestimmte Airlines. Nahe Punkte teilen sich eine Abfrage (bis 500 km).
async function areaList(pts, pre, R, errors) {
  const m = new Map(), km = R * 1.852, near = s => pts.some(p => distKm(p[0], p[1], s.lat, s.lon) <= km), take = s => { if (s && s.cs && (!pre || pre.has(s.cs.slice(0, 3))) && near(s)) m.set(s.hex || s.cs, s); };
  let rest = pts.slice();
  if (FIA.key && Date.now() >= PS.wait.FlyItalyADSB) {
    const jobs = [];
    while (rest.length && jobs.length < 4) {
      const reach = c => rest.filter(p => distKm(c[0], c[1], p[0], p[1]) <= 495 - km), c = rest.slice().sort((a, b) => reach(b).length - reach(a).length)[0], in1 = reach(c);
      jobs.push({ c, in1, d: km + Math.max(...in1.map(p => distKm(c[0], c[1], p[0], p[1]))) }); rest = rest.filter(p => !in1.includes(p));
    }
    await Promise.all(jobs.map(async q => {
      try { const j = await getJSON(fiaUrl(q.c[0], q.c[1], q.d)); for (const a of (j.ac || [])) if (!pre || pre.has((a.flight || '').trim().slice(0, 3))) take(slim(a)); }
      catch (e) { errors.push('FlyItalyADSB: ' + e.message); rest.push(...q.in1); }
    }));
  }
  await Promise.all(rest.map(async ([la, lo]) => {
    try { const j = await getJSON('https://api.adsb.lol/v2/point/' + la + '/' + lo + '/' + R); for (const a of (j.ac || [])) take(slim(a)); }
    catch (e) { errors.push('adsb.lol ' + la + ',' + lo + ': ' + e.message); }
  }));
  return [...m.values()];
}

// ---- Flugtafel mit HTMLRewriter lesen, gleiche Felder wie scripts/tafel.py ----
// Die Adresse liegt im Speicher (KV: board_url). Abgefragt wird nur zentral im Tracker, nie durch Seitenaufrufe
const CFG = { board: null, wait: 0 };
async function boardUrl(env) { if (!CFG.board && env.SETTINGS) { try { CFG.board = (await env.SETTINGS.get('board_url')) || null; } catch (e) {} } return CFG.board || BOARD_URL; }
async function board(errors, env) {
  let res;
  if (Date.now() < CFG.wait) { errors.push('Pause nach Fehler'); return null; }
  try {
    res = await fetch(await boardUrl(env), { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: AbortSignal.timeout(7000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
  } catch (e) { CFG.wait = Date.now() + 300000; errors.push(kurzFehler(e)); return null; }
  const b = { fetched: Math.floor(Date.now() / 1000) - (parseInt(res.headers.get('age'), 10) || 0), via: 'direkt', updated: null, day: null, arrivals: [], departures: [] };
  let cur = null, firstDay = null;
  const rw = new HTMLRewriter()
    .on('.flights-overview', { element(e) { const u = e.getAttribute('data-updated'); if (u && /^\d+$/.test(u)) b.updated = +u; } })
    .on('select.flight_plan_day option', { element(e) {
      const v = e.getAttribute('value'); if (firstDay == null) firstDay = v;
      if (e.hasAttribute('selected')) b.day = v;
    } });
  for (const kind of ['arrivals', 'departures']) {
    const base = `.flights-lines.${kind} .flights-line`;
    rw.on(base, { element(e) {
      cur = { kind, cls: (e.getAttribute('class') || '').split(/\s+/), time: '', status: '', nums: [], al: '', place: '', info: '' };
      b[kind].push(cur);
    } })
      .on(`${base} .flights-time`, { text(t) { if (cur) cur.time += t.text; } })
      .on(`${base} .flights-status`, { element(e) {
        if (cur) cur.status = (e.getAttribute('class') || '').split(/\s+/).filter(c => c && c !== 'flights-status' && c !== 'ps-1').join(' ');
      } })
      .on(`${base} .flights-flightnumber-text`, {
        element(e) { if (cur) cur.nums.push({ n: (e.getAttribute('class') || '').split(/\s+/).filter(Boolean).length, t: '' }); },
        text(t) { if (cur && cur.nums.length) cur.nums[cur.nums.length - 1].t += t.text; },
      })
      .on(`${base} .flight-airline`, { text(t) { if (cur) cur.al += t.text; } })
      .on(`${base} .flights-airport`, { text(t) { if (cur) cur.place += t.text + (t.lastInTextNode ? ' ' : ''); } })
      .on(`${base} .flights-info`, { text(t) { if (cur) cur.info += t.text + (t.lastInTextNode ? ' ' : ''); } });
  }
  await rw.transform(res).arrayBuffer();
  if (!b.day) b.day = firstDay;
  for (const kind of ['arrivals', 'departures']) {
    b[kind] = b[kind].map(x => {
      const m = /\d{1,2}:\d{2}/.exec(ws(x.time)); if (!m) return null;
      const nums = x.nums.slice().sort((a, c) => a.n - c.n).map(n => ws(n.t)).filter(Boolean);
      const al = ws(x.al), mm = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(al);
      return {
        time: m[0].padStart(5, '0'), status: x.status, flights: nums,
        airline: mm ? mm[1] : al, type: mm ? mm[2] : '',
        place: ws(x.place), info: ws(x.info), past: x.cls.includes('flights-line-old'),
      };
    }).filter(Boolean);
  }
  if (!b.arrivals.length && !b.departures.length) errors.push('keine Flüge gefunden (Seitenaufbau geändert?)');
  return b;
}

// ---- Flugplan (PDF des Flughafens, gelesen von scripts/flugplan.py): ergänzt, was auf der Tafel fehlt ----
// Nur wenn die eine Hälfte des Umlaufs auf der Tafel steht und die andere nicht: Was kommt, muss auch wieder weg. Fehlt beides, fliegt der Charter
// wohl nicht, dann bleibt er weg. Ergänzte Flüge tragen plan: 1 und stehen bei den Flügen als „nur laut Flugplan“.
// Einen Check-in haben sie nicht: Was der Flughafen nicht anzeigt, fliegt leer (26.12.2026: Newcastle, erster Umlauf der Saison)
function ausFlugplan(b, plan, z, now) {
  const wt = (new Date(b.day + 'T12:00Z').getUTCDay() + 6) % 7, V = t => viennaMs(b.day, t), neu = { arrivals: [], departures: [] };
  const hat = (k, al, n) => b[k].find(f => f.flights.some(x => { const [a, m] = x.split(' '); return a === al && +m === n; }));
  for (const p of (plan && plan.plan) || []) {
    if (p.von > b.day || p.bis < b.day || !p.tage.includes(wt) || p.ohne.includes(b.day.slice(5))) continue;
    const a = hat('arrivals', p.al, p.an), d = hat('departures', p.al, p.ab); if (!a === !d || zuWeg(a || d)) continue;
    const k = a ? 'departures' : 'arrivals', da = a || d, zeit = a ? p.abINN : p.anINN, t = V(zeit);
    if (b[k].some(f => f.place === da.place && f.flights.some(x => x.startsWith(p.al + ' ')) && Math.abs(V(f.time) - t) <= 90 * 60000)) continue;   // steht mit anderer Nummer da
    const nr = p.al + ' ' + String(a ? p.ab : p.an).padStart(4, '0'), o = ((z && z.f) || {})[(a ? 'dep:' : 'arr:') + nr + '@' + zeit] || {};
    if (now > t + (o.hex ? 180 : 60) * 60000 && !o.weg && !o.land) continue;                                                                       // ist nie aufgetaucht
    neu[k].push({ time: zeit, status: '', flights: [nr], airline: da.airline, type: da.type, place: da.place, info: '', past: false, plan: 1 });
  }
  const dazu = k => neu[k].length ? [...b[k], ...neu[k]].sort((x, y) => V(x.time) - V(y.time)) : b[k];
  return { ...b, arrivals: dazu('arrivals'), departures: dazu('departures'), flugplan: plan ? { stand: plan.stand, dazu: neu.arrivals.length + neu.departures.length } : null };
}

// Kleiner Zwischenspeicher im Speicher des Workers (die Cache-API wirkt auf workers.dev nicht).
const MEM = new Map();
// Liefert sofort den letzten Stand und holt im Hintergrund neu, wenn er älter als ttl ist (die Quellen sind von
// Cloudflare aus teils langsam). Ist er schon doppelt so alt, wartet die Anfrage bis zu 3 s auf den frischen, damit nicht
// ein selten benutzter Rechner minutenalte Positionen ausliefert. Es werden nur fertige Werte gespeichert –
// Workers erlauben nicht, einen laufenden Abruf mit anderen Anfragen zu teilen.
async function cached(key, ttl, make, ctx) {
  const e = MEM.get(key), now = Date.now();
  const refresh = async () => { const val = await make(); MEM.set(key, { at: Date.now(), val, busy: false }); return val; };
  if (!e || now - e.at >= ttl * 4000) return refresh();   // zu alt (z. B. Instanz lag lange still): frisch holen statt alten Stand liefern
  if (now - e.at >= ttl * 1000 && !(e.busy && now - e.busyAt < 20000)) {
    e.busy = true; e.busyAt = now;
    const neu = refresh().catch(() => { e.busy = false; return e.val; }); ctx.waitUntil(neu);
    if (now - e.at >= ttl * 2000) return Promise.race([neu, new Promise(f => setTimeout(() => f(e.val), 3000))]);
  }
  return e.val;
}

// GitHub-Lauf „Veröffentlichen“ anstoßen (Secret GH_TOKEN: nur dieses Repo, nur „Actions: Read and write“)
async function githubStart(env) {
  if (!env.GH_TOKEN) return 'kein GH_TOKEN';
  const r = await fetch('https://api.github.com/repos/phildemil/Flugradar/actions/workflows/update.yml/dispatches', {
    method: 'POST', body: JSON.stringify({ ref: 'main' }), signal: AbortSignal.timeout(9000),
    headers: { Authorization: 'Bearer ' + env.GH_TOKEN, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'flugradar-worker' },
  });
  return 'HTTP ' + r.status;
}

// ---- Partnerflughäfen: echte Startzeit dort (für Ankünfte bei uns) und echte Landezeit dort (für Abflüge von uns) ----
// Jede Funktion liefert nur Flüge von bzw. nach Innsbruck, alle in derselben Form:
//   ab: { ap, key, sched, dep, depKind: Start | Pushback, reg }     an: { ap, key, sched, land, kind: Landung | Gate }
const iso = t => new Date(t).toISOString();
const nah = t => Math.abs(Date.now() - t) <= 40 * 3600e3;
const tagUtc = stunden => iso(Date.now() + stunden * 3600e3).slice(0, 10);
const ICAO2IATA = { EZY: 'U2', EJU: 'U2', EZS: 'DS', BAW: 'BA', EFW: 'BA', CFE: 'BA', TRA: 'HV', EWG: 'EW', EWL: 'EW', AUA: 'OS', LOT: 'LO', KLM: 'KL', DLH: 'LH', JAF: 'TB' };

// Gatwick (LGW): Flugtafel der Website
function londonMs(date, hhmm) {
  const [h, m] = hhmm.split(':').map(Number), [y, mo, d] = date.split('-').map(Number), z = Date.UTC(y, mo - 1, d, h, m);
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(z)), g = k => +p.find(x => x.type === k).value;
  return z - (Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute')) - z);
}
async function lgwAb() {
  const r = await fetch('https://www.gatwickairport.com/on/demandware.store/Sites-Gatwick-Site/en_GB/LiveFlights-FetchFlights?page=1&terminal=&destination=D&search=Innsbruck', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const out = [];
  for (const m of (await r.text()).matchAll(/<tr class="flight-line[^"]*" id="([A-Z0-9]+)_(\d{4}-\d{2}-\d{2})_D">([\s\S]*?)<\/tr>/g)) {
    const z = [...m[3].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(x => ws(x[1].replace(/<[^>]+>/g, ''))), n = /^([A-Z]{2,3}|[A-Z][0-9])(\d{1,4}[A-Z]?)$/.exec(m[1]);
    if (!n || !/^\d{1,2}:\d{2}$/.test(z[1] || '')) continue;
    const ab = z.map(c => /^Departed\s+(\d{1,2}:\d{2})/i.exec(c)).find(Boolean);
    out.push({ ap: 'LGW', key: (ICAO2IATA[n[1]] || n[1]) + n[2].replace(/^0+/, ''), sched: iso(londonMs(m[2], z[1])), dep: ab ? iso(londonMs(m[2], ab[1])) : null, depKind: 'Start' });
  }
  return out;
}
// Schiphol (AMS): offizielle Flight API. Bedingungen: höchstens 24 h speichern, nicht an andere weitergeben. Deshalb hilft sie nur intern bei der Zuordnung,
// ihre Zeiten verlassen den Server nicht (siehe partnerZeiten und /stand)
let AMS_TOK = { t: '', exp: 0 };
async function amsToken(env) {
  if (AMS_TOK.t && Date.now() < AMS_TOK.exp - 60000) return AMS_TOK.t;
  const r = await fetch('https://api.auth.schiphol.nl/oauth/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, signal: AbortSignal.timeout(9000),
    body: new URLSearchParams({ grant_type: 'client_credentials', audience: 'https://api.schiphol.nl/public', client_id: env.SCHIPHOL_ID, client_secret: env.SCHIPHOL_SECRET }),
  });
  if (!r.ok) throw new Error('Anmeldung HTTP ' + r.status);
  const j = await r.json(); AMS_TOK = { t: j.access_token, exp: Date.now() + (j.expires_in || 1800) * 1000 };
  return AMS_TOK.t;
}
async function amsAb(env) {
  const kopf = { Authorization: 'Bearer ' + await amsToken(env), app_id: env.SCHIPHOL_ID }, out = [];
  for (const tag of [tagUtc(1), tagUtc(25)]) for (let seite = 0; seite < 4; seite++) {
    const L = (await holeJson('https://api.schiphol.nl/public/public-flights/v4/flights?flightDirection=D&route=INN&scheduleDate=' + tag + '&page=' + seite, kopf)).flights || [];
    for (const f of L) { const key = flugKey(f.flightName); if (key) out.push({ ap: 'AMS', key, sched: f.scheduleDateTime || null, dep: f.actualOffBlockTime || null, depKind: 'Pushback', reg: f.aircraftRegistration || null }); }
    if (L.length < 20) break;
  }
  return out;
}
// Wien (VIE): Tagesliste der Website
const vieListe = async (datei, ort) => (((await holeJson('https://viennaairport.com/jart/prj3/va/data/flights/' + datei + '.json')).monitor || {}).departure || []).filter(x => (x[ort] || []).some(o => o.iataCode === 'INN') && flugKey(x.fn));
const vieAb = async () => (await vieListe('out', 'destinations')).map(x => ({ ap: 'VIE', key: flugKey(x.fn), sched: x.scheduledatetime, dep: x.status && x.status.code === 'AIR' && x.actualdatetime || null, depKind: 'Start' }));
const vieAn = async () => (await vieListe('inc', 'origins')).map(x => ({ ap: 'VIE', key: flugKey(x.fn), sched: x.scheduledatetime, land: x.status && /^landed/i.test(x.status.description || '') && x.actualdatetime || null, kind: 'Landung' }));
// Düsseldorf (DUS): Flugtafel-Schnittstelle, 790 = Innsbruck
async function dusListe(an) {
  const q = new URLSearchParams({ lang: 'de', arrival: String(an), offset: '0', codeshare: 'true', showDetails: 'false', count: '50', destination: '790', flightStartTime: tagUtc(-24) + 'T00:00:00+01:00', flightEndTime: tagUtc(36) + 'T23:59:00+01:00' });
  const j = await holeJson('https://www.dus.com/api/sitecore/flightapi/SearchFlightsWithOutParams?' + q, { 'X-Requested-With': 'XMLHttpRequest' });
  if (j.hasError) throw new Error((j.data && j.data.errorMessage) || 'Fehler');
  return ((j.data && j.data.flights) || []).filter(f => flugKey(f.flightNumber) && f.scheduledTime);
}
const dusAb = async () => (await dusListe(false)).map(f => ({ ap: 'DUS', key: flugKey(f.flightNumber), sched: iso(f.scheduledTime), dep: f.status && f.status.code === 'S' && f.actualTime ? iso(f.actualTime) : null, depKind: 'Start' }));
const dusAn = async () => (await dusListe(true)).map(f => ({ ap: 'DUS', key: flugKey(f.flightNumber), sched: iso(f.scheduledTime), land: f.status && f.status.publicStatus && /gelandet/i.test(f.status.publicStatus.name || '') && f.actualTime ? iso(f.actualTime) : null, kind: 'Landung' }));
// Rotterdam (RTM): offene Tagesliste, Zeiten = Abrollen bzw. Andocken
async function rtmListe(art, ort) { const j = await holeJson('https://data.rotterdamthehagueairport.nl/api/v1/operational-information/public/flights/' + tagUtc(0) + '?movement_type=' + art + '&day_min=-1&day_max=1'); return (Array.isArray(j) ? j : []).filter(f => f[ort] && f[ort].airportIATA === 'INN' && flugKey(f.flightNumber)); }
const rtmAb = async () => (await rtmListe('D', 'arrivalAirport')).filter(f => f.sobt).map(f => ({ ap: 'RTM', key: flugKey(f.flightNumber), sched: iso(f.sobt), dep: f.aobt ? iso(f.aobt) : null, depKind: 'Pushback' }));
const rtmAn = async () => (await rtmListe('A', 'departureAirport')).filter(f => f.sibt).map(f => ({ ap: 'RTM', key: flugKey(f.flightNumber), sched: iso(f.sibt), land: f.aibt ? iso(f.aibt) : null, kind: 'Gate' }));
// Brüssel (BRU): Liste, dazu je Flug eine Detailabfrage (höchstens einmal pro Minute, fertige Flüge nie wieder)
const BRU_API = 'https://digitalservices-webapi.brusselsairport.be/api/v1', BRU_MEM = new Map();
async function bruFlug(id, an) {
  const k = (an ? 'A' : 'D') + id, c = BRU_MEM.get(k), now = Date.now(); if (c && (c.v || now - c.t < 60000)) return c.v;
  const r = ((await holeJson(BRU_API + '/ffp/flights/' + encodeURIComponent(id))).results || [])[0] || {}; let v = null;
  if (an) { const t = (r.arrival_flight && r.arrival_flight.landing_time) || {}; if (t.actual_landing_time) v = { t: t.actual_landing_time }; }
  else {
    const t = (r.departure_flight && r.departure_flight.take_off_time) || {};
    if (r.status === 'DEPARTED' && t.actual_take_off_time) { v = { t: t.actual_take_off_time, reg: null }; try { v.reg = (((await holeJson(BRU_API + '/ffp/flights/' + encodeURIComponent(id) + '/aircrafts')).results || [])[0] || {}).registration_number || null; } catch (e) {} }
  }
  BRU_MEM.set(k, { t: now, v }); if (BRU_MEM.size > 80) BRU_MEM.delete(BRU_MEM.keys().next().value);
  return v;
}
async function bruListe(an) {
  const j = await holeJson(BRU_API + '/flights?from=' + tagUtc(-24) + 'T00:00:00.000Z&until=' + tagUtc(36) + 'T23:59:00.000Z&sortByScheduleTime=asc&size=30&page=0&direction=' + (an ? 'ARRIVAL' : 'DEPARTURE') + '&alwaysSearchNames=true&alsoSearchViaAirports=true&text=Innsbruck'), out = [], now = Date.now();
  for (const f of j.flights || []) {
    const o = f.operatingFlightIdentification || {}, key = flugKey(o.flightNumber), t = Date.parse(f.scheduleTime); if (!f.airport || f.airport.iata !== 'INN' || !key || !t) continue;
    let v = null; if (o.flightId && now - t < 8 * 3600e3 && t - now < 3 * 3600e3) { try { v = await bruFlug(o.flightId, an); } catch (e) {} }
    out.push({ ap: 'BRU', key, sched: iso(t), ...(an ? { land: v && v.t || null, kind: 'Landung' } : { dep: v && v.t || null, depKind: 'Start', reg: v && v.reg || null }) });
  }
  return out;
}
// Hamburg (HAM) und Helsinki (HEL): Wochenlisten
const hamListe = async (art, ort) => (await holeJson('https://www.hamburg-airport.de/service/flightdata/' + art)).filter(f => f[ort] === 'INN' && flugKey(f.flightnumber));
const hamAb = async () => (await hamListe('departures', 'destinationAirport3LCode')).filter(f => nah(Date.parse(f.plannedDepartureTime))).map(f => ({ ap: 'HAM', key: flugKey(f.flightnumber), sched: iso(f.plannedDepartureTime), dep: f.actualDepartureTime ? iso(f.actualDepartureTime) : null, depKind: 'Start' }));
const hamAn = async () => (await hamListe('arrivals', 'originAirport3LCode')).filter(f => nah(Date.parse(f.plannedArrivalTime))).map(f => ({ ap: 'HAM', key: flugKey(f.flightnumber), sched: iso(f.plannedArrivalTime), land: f.actualArrivalTime ? iso(f.actualArrivalTime) : null, kind: 'Landung' }));
async function helListe(art, ort) { const j = await holeJson('https://www.finavia.fi/en/api/flights/all/hel/now'), k = f => flugKey(String(f.flightNumbers || '').split(',')[0]); if (!j || !Array.isArray(j[art])) throw new Error('unerwartetes Format'); return j[art].filter(f => f[ort] && f[ort].iataCode === 'INN' && k(f) && nah(Date.parse(f.scheduled))).map(f => ({ f, key: k(f), sched: iso(f.scheduled) })); }
const helAb = async () => (await helListe('dep', 'destinationAirport')).map(({ f, key, sched }) => ({ ap: 'HEL', key, sched, dep: f.statusCode === 'DEP' && f.offBlockTime ? iso(f.offBlockTime) : null, depKind: 'Pushback' }));
const helAn = async () => (await helListe('arr', 'originAirport')).map(({ f, key, sched }) => ({ ap: 'HEL', key, sched, land: f.statusCode === 'LAN' && f.actualTime ? iso(f.actualTime) : null, kind: 'Landung' }));
// Stockholm Arlanda (ARN) und Göteborg (GOT): Tageslisten von Swedavia (UTC-Datum)
async function swedavia(ap, an) {
  const out = [];
  for (const tag of [tagUtc(-24), tagUtc(0)]) {
    const j = await holeJson('https://www.swedavia.com/services/publicflightsboard/v3/' + (an ? 'arrivals' : 'departures') + '/en/' + ap + '/' + tag); if (!Array.isArray(j.flights)) throw new Error('unerwartetes Format');
    for (const f of j.flights) {
      const t = (an ? f.arrivalTime : f.departureTime) || {}, key = flugKey(f.flightId), st = Date.parse(t.scheduledUtc), lg = (f.locationAndStatus && f.locationAndStatus.flightLegStatus) || ''; if (!f.epiAirport || f.epiAirport.cityCode !== 'INN' || !key || !st || !nah(st)) continue;
      out.push({ ap, key, sched: iso(st), ...(an ? { land: lg === 'LAN' && t.actualUtc || null, kind: 'Landung' } : { dep: lg === 'ACT' && t.actualUtc || null, depKind: 'Pushback' }) });
    }
  }
  return out;
}
const PARTNER = {
  LGW: { ab: lgwAb }, AMS: { ab: amsAb }, VIE: { ab: vieAb, an: vieAn }, DUS: { ab: dusAb, an: dusAn }, RTM: { ab: rtmAb, an: rtmAn }, BRU: { ab: () => bruListe(false), an: () => bruListe(true) },
  HAM: { ab: hamAb, an: hamAn }, HEL: { ab: helAb, an: helAn }, ARN: { ab: () => swedavia('ARN', false), an: () => swedavia('ARN', true) }, GOT: { ab: () => swedavia('GOT', false), an: () => swedavia('GOT', true) },
};

// ---- AeroDataBox (über RapidAPI, Gratis-Tarif: 400 Einheiten je Zeitraum, 2 je Abfrage): eine Tafel für Innsbruck liefert beide Enden aller Flüge ----
// Nur für Flughäfen ohne eigene Liste, dafür eine Abfrage am Tag; der Rest des Kontingents geht an die Startlisten der Abflughäfen. Daten höchstens 36 h gespeichert (erlaubt: 7 Tage).
const ADB_GONE = /^(Departed|EnRoute|Approaching|Arrived|Diverted)$/;
function adbParse(j) {
  const out = {}, t = (m, k) => { const u = m && m[k] && m[k].utc, v = u ? Date.parse(String(u).replace(' ', 'T')) : NaN; return isFinite(v) ? new Date(v).toISOString() : null; };
  for (const dir of ['arrivals', 'departures']) for (const f of (j && j[dir]) || []) {
    const D = f.departure || {}, A = f.arrival || {}, o = dir === 'arrivals' ? D : A, ap = o.airport && o.airport.iata, key = flugKey(f.number);
    const sd = t(D, 'scheduledTime'), sa = t(A, 'scheduledTime'); if (!ap || !key || !sd || !sa || /^Cancel/i.test(f.status || '')) continue;
    const gone = ADB_GONE.test(f.status || ''), here = f.status === 'Arrived', ar = t(A, 'runwayTime'), end = ar || (here ? t(A, 'revisedTime') : null);
    const real = x => x && (!end || Date.parse(end) - Date.parse(x) > (Date.parse(sa) - Date.parse(sd)) * 0.5) ? x : null, dr = real(t(D, 'runwayTime'));   // unmögliche Startzeit (Flug hätte weniger als die halbe Planzeit gedauert) verwerfen
    out[(dir === 'arrivals' ? 'A' : 'D') + key + '@' + sd.slice(0, 10)] = {
      dir: dir === 'arrivals' ? 'A' : 'D', ap, key, sd, sa, st: f.status || '',
      dep: dr || (gone ? real(t(D, 'revisedTime')) : null), dk: dr ? 'Start' : 'Pushback',
      land: ar || (here ? t(A, 'revisedTime') : null), lk: ar ? 'Landung' : 'Gate', eta: t(A, 'revisedTime'),
      hex: gone && f.aircraft && /^[0-9A-F]{6}$/i.test(f.aircraft.modeS || '') ? f.aircraft.modeS.toLowerCase() : null, cs: f.callSign || null, reg: (f.aircraft && f.aircraft.reg) || null };
  }
  return out;
}
// runwayTime ist vor dem Flug nur eine Vorhersage. Als Start oder Landung zählt nur, was zum Abrufzeitpunkt schon vorbei war.
const adbEcht = (fl, at) => { for (const f of Object.values(fl || {})) { if (f.land && Date.parse(f.land) > at) f.land = null; if (f.dep && Date.parse(f.dep) > at) f.dep = null; } return fl; };
// Fehlt bei einem Flug ohne eigene Liste gerade eine Zeit, die es inzwischen geben müsste?
function adbNeeds(flights, now) {
  return Object.values(flights || {}).filter(f => {
    if (PARTNER[f.ap]) return false;
    const m = 60000, sd = Date.parse(f.sd), sa = Date.parse(f.eta || f.sa);
    return f.dir === 'A' ? !f.dep && now > sd + 20 * m && now < Date.parse(f.sa) + 60 * m : !f.land && now > sa + 15 * m && now < sa + 150 * m;
  });
}
async function adbTick(env, lager) {
  if (!env.AERODATABOX_KEY) return;
  const s = await lager.get('adb'), now = Date.now(), loc = wien, day = loc(now).slice(0, 10), hour = wienStd(now);
  if (s.day !== day) { s.day = day; s.n = 0; }
  if (s.left != null && s.left < 10 && now < (s.reset || 0)) return;               // Kontingent aufgebraucht
  const gap = now - (s.last || 0);
  if (s.n >= 1 || hour < 6 || hour > 22 || !(gap > 6 * 3600e3 || (adbNeeds(s.flights, now).length && gap > 30 * 60000))) return;
  s.n++; s.last = now; await lager.put('adb', s);                                  // vor der Abfrage zählen, damit ein Fehler nicht zu Wiederholungen führt
  try {
    const w = ms => loc(ms).slice(0, 16).replace(' ', 'T');
    const r = await fetch('https://aerodatabox.p.rapidapi.com/flights/airports/iata/INN/' + w(now - 5 * 3600e3) + '/' + w(now + 6.5 * 3600e3) + '?withLeg=true&direction=Both&withCancelled=true&withCodeshared=false&withCargo=false&withPrivate=false', { headers: { 'X-RapidAPI-Key': env.AERODATABOX_KEY.trim(), 'X-RapidAPI-Host': 'aerodatabox.p.rapidapi.com' }, signal: AbortSignal.timeout(25000) });
    const left = parseInt(r.headers.get('x-ratelimit-api-units-remaining'), 10), rs = parseInt(r.headers.get('x-ratelimit-api-units-reset'), 10);
    if (isFinite(left)) s.left = left; if (isFinite(rs)) s.reset = now + rs * 1000;
    if (!r.ok && r.status !== 204) throw new Error('HTTP ' + r.status);
    s.flights = { ...(s.flights || {}), ...(r.status === 204 ? {} : adbEcht(adbParse(await r.json()), now)) }; s.err = null; s.ok = now;
  } catch (e) { s.err = kurzFehler(e); }
  for (const [k, f] of Object.entries(s.flights || {})) if (now - Date.parse(f.sd) > 36 * 3600e3) delete s.flights[k];
  await lager.put('adb', s);
}
// Ergänzt nur, was die eigenen Listen nicht haben
function adbMerge(s, flights, arrivals) {
  const day = x => x.key + '@' + (x.sched || '').slice(0, 10), hf = new Set(flights.map(day)), ha = new Set(arrivals.map(day));
  for (const f of Object.values(s.flights || {})) {
    if (f.dir === 'A' && !hf.has(f.key + '@' + f.sd.slice(0, 10))) flights.push({ ap: f.ap, key: f.key, sched: f.sd, dep: f.dep, depKind: f.dk, reg: f.reg, src: 'AeroDataBox' });
    if (f.dir === 'D' && !ha.has(f.key + '@' + f.sa.slice(0, 10))) arrivals.push({ ap: f.ap, key: f.key, sched: f.sa, land: f.land, kind: f.lk, src: 'AeroDataBox' });
  }
}

// ---- Startbeobachtung: Meldet ein Abflughafen „gestartet“, wird das Flugzeug rund um den Flughafen gesucht und mit der Flugnummer verknüpft ----
const OBS_APT = { LGW: [51.1481, -0.1903], VIE: [48.1103, 16.5697], DUS: [51.2895, 6.7668], BRU: [50.9014, 4.4844], HAM: [53.6304, 9.9882], BHX: [52.4539, -1.7480], HEL: [60.3172, 24.9633], ARN: [59.6519, 17.9186], GOT: [57.6628, 12.2798], MAN: [53.3537, -2.2750], EDI: [55.9500, -3.3725], BRS: [51.3827, -2.7191], NCL: [55.0375, -1.6917], LTN: [51.8747, -0.3683], STN: [51.8850, 0.2350], LCY: [51.5053, 0.0553], DUB: [53.4213, -6.2701], EIN: [51.4501, 5.3745], RTM: [51.9569, 4.4372], AMS: [52.3086, 4.7639], CPH: [55.6180, 12.6560], WAW: [52.1657, 20.9671], BLL: [55.7403, 9.1518] };
const RAD = Math.PI / 180;
function distKm(a, b, c, d) { const p = (c - a) * RAD, q = (d - b) * RAD, x = Math.sin(p / 2) ** 2 + Math.cos(a * RAD) * Math.cos(c * RAD) * Math.sin(q / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); }
function brg(a, b, c, d) { const y = Math.sin((d - b) * RAD) * Math.cos(c * RAD), x = Math.cos(a * RAD) * Math.sin(c * RAD) - Math.sin(a * RAD) * Math.cos(c * RAD) * Math.cos((d - b) * RAD); return (Math.atan2(y, x) / RAD + 360) % 360; }
const adiffW = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
const andersWo = rt => !!rt && rt[2] >= 3 && rt[0] !== APT.icao && rt[1] !== APT.icao && !/^LOI/.test(rt[0]) && !/^LOI/.test(rt[1]);   // fliegt laut Netz regelmäßig woanders hin
// weg: Rufzeichen, die von dort in den letzten Wochen immer woandershin flogen. Geprüft an 13 Tagen im Dezember: Von 30 Rufzeichen, die zum ersten Mal nach Innsbruck flogen, stand keines in dieser Liste.
// Umgekehrt genügt „der Einzige am Stand ohne bekanntes Ziel“ nicht: Das war in 9 von 30 Fällen ein anderer. Deshalb schließt das Verzeichnis nur aus
const wegVon = (weg, ap, cs) => !!cs && (' ' + ((weg || {})[ap] || '') + ' ').includes(' ' + cs + ' ');
// Ein Rufzeichen aus Kürzel und Zahl nennt fast immer die Flugnummer: BAW936 ist BA 936 und sicher nicht BA 2622. Nur KLM vergibt andere Zahlen (KL 605 fliegt als KLM281)
const andereNummer = (key, cs) => { const x = /^(?!KL)[A-Z]{3}0*(\d+)$/.exec(cs || ''); return !!x && x[1] !== key.split('@')[0].slice(2); };
// British Airways fliegt ab Gatwick mit einem eigenen Kürzel. BAW und SHT gehören dort zu Fliegern aus Heathrow, die nur vorbeikommen
const KUERZEL = { 'LGW BA': ['EFW'] };
// Der beste Beleg: ein Flieger mit Rufzeichen für diese Strecke, der dort eben noch am Boden stand und jetzt in der Luft ist
function dortGestartet(ap, ic, trk, dep, now) {
  return Object.entries(trk || {}).filter(([, x]) => x.a && !x.a.ground && x.kn && x.kn[0] === 'A' && x.kn[2] === ap && x.kn[3] > 0 && ic.includes(String(x.a.cs).slice(0, 3)) && now / 1000 - x.a.at < 600
    && x.p.some(q => q[3] === 0 && q[2] * 1000 > dep - 45 * 60000 && distKm(q[0], q[1], ...OBS_APT[ap]) < 6) && x.p.some(q => q[3] > 0 && Math.abs(q[2] * 1000 - dep) < 15 * 60000)).map(([hex, x]) => ({ hex, cs: x.a.cs, reg: x.a.reg }));
}
async function startsBeobachten(obs, snap, weg, trk) {
  const now = Date.now(), log = [], cache = {}; obs.bound = obs.bound || {}; obs.deps = obs.deps || {};
  for (const f of snap.flights) if (f.dep && f.sched && !(f.src && (obs.deps[f.key + '@' + f.sched.slice(0, 10)] || {}).kind === 'Start')) obs.deps[f.key + '@' + f.sched.slice(0, 10)] = { ap: f.ap, dep: f.dep, sched: f.sched, kind: f.depKind };
  for (const [k, v] of Object.entries(obs.deps)) if (now - Date.parse(v.dep) > (v.ap === 'AMS' ? 20 : 36) * 3600e3) delete obs.deps[k];   // Schiphol erlaubt höchstens 24 h
  for (const [k, v] of Object.entries(obs.bound)) if (now - v.t > (v.ap === 'AMS' ? 20 : 36) * 3600e3) delete obs.bound[k];
  const taken = new Set(Object.values(obs.bound).filter(v => now - v.t < 3 * 3600e3).map(v => v.hex));   // nur eben erst Gestartete: morgen fliegt oft dasselbe Flugzeug dieselbe Strecke
  for (const [k, v] of Object.entries(obs.deps)) {
    const el = (now - Date.parse(v.dep)) / 60000; if (!OBS_APT[v.ap] || v.kind !== 'Start' || obs.bound[k] || el > 30 || el < -1) continue;
    const ic = KUERZEL[v.ap + ' ' + k.slice(0, 2)] || CS_ICAO[k.slice(0, 2)], [la, lo] = OBS_APT[v.ap]; if (!ic) { log.push(k + ': Airline unbekannt'); continue; }
    const dort = dortGestartet(v.ap, ic, trk, Date.parse(v.dep), now).filter(x => !taken.has(x.hex)); if (dort.length > 1) { log.push(k + ': ' + dort.length + ' von dort gestartet'); continue; }
    if (dort.length) { obs.bound[k] = { ...dort[0], ap: v.ap, t: now }; taken.add(dort[0].hex); log.push(k + ' → ' + dort[0].cs + ', dort gestanden und gestartet'); continue; }
    if (!cache[v.ap]) cache[v.ap] = await areaList([[la, lo]], null, 120, log).catch(e => { log.push(v.ap + ': ' + kurzFehler(e)); return []; });
    const hin = brg(la, lo, APT.lat, APT.lon);
    let c = cache[v.ap].filter(a => {
      if (!a.cs || !ic.includes(a.cs.slice(0, 3)) || taken.has(a.hex) || andereNummer(k, a.cs) || a.ground || a.alt == null || a.alt <= 500 || andersWo(a.rt) || wegVon(weg, v.ap, a.cs)) return false;
      const d = distKm(la, lo, a.lat, a.lon); return adiffW(brg(la, lo, a.lat, a.lon), hin) <= 50 && (a.trk == null || adiffW(a.trk, hin) <= 70) && d <= el * 14 + 25 && d >= Math.max(0, el * 3 - 10);
    });
    if (c.length > 1) { const z = c.filter(a => a.rt && a.rt[1] === APT.icao); if (z.length === 1) c = z; }   // mehrere Kandidaten: nur einer fliegt diese Strecke regelmäßig
    if (c.length === 1) { obs.bound[k] = { hex: c[0].hex, cs: c[0].cs, reg: c[0].reg, ap: v.ap, t: now }; taken.add(c[0].hex); log.push(k + ' → ' + c[0].cs); } else log.push(k + ': ' + c.length + ' Kandidaten');
  }
  obs.log = (obs.log || []).concat(log.map(x => wien(now).slice(5, 16) + ' ' + x)).slice(-80);
}
// ---- Starts an Flughäfen ohne lesbare Tafel (z. B. Birmingham, Manchester, Eindhoven) schon beim Abheben erkennen ----
// 1. Rund um die Startzeit wird der Umkreis des Flughafens angesehen: Wer dort knapp über dem Boden steigt, ist eben gestartet (obs.eigen).
// 2. Die Startliste dieses Flughafens von AeroDataBox sagt zu fast jedem dieser Flieger, wohin er fliegt (obs.fids). Wer woandershin fliegt, scheidet aus.
// 3. Bleibt genau einer übrig, der in unsere Richtung fliegt, ist es unserer. Das steht meist 6 bis 10 Minuten nach dem Abheben fest.
// Klappt das nicht, wird spätestens zugeordnet, wenn genau einer von dort zum Sinkflug auf Innsbruck ansetzt (how = sel).
const apVon = f => PLACE_IATA[String(f.place || '').toLowerCase().trim()], icVon = f => CS_ICAO[String(f.flights[0] || '').split(' ')[0]], abGeschaetzt = (b, f) => viennaMs(b.day, f.time) - (distKm(...OBS_APT[apVon(f)], APT.lat, APT.lon) / 12.8 + 35) * 60000;
function eigenOffen(b, z, now) {   // Ankünfte, für die sich das Hinsehen gerade lohnt: [Flug, Flughafen, Airline-Kürzel]
  return ((b && b.day && b.arrivals) || []).map(f => [f, apVon(f), icVon(f)]).filter(([f, ap, ic]) => {
    if (!ap || !ic || !OBS_APT[ap] || PARTNER[ap] && ap !== 'RTM' || zuWeg(f) || /gelandet/i.test(f.info || '')) return false; const o = z && z.day === b.day && z.m[zuId('A', f)]; if (o && (o.how === 'obs' || o.how === 'cs' || o.how === 'pre' || o.land)) return false;
    const ab = abGeschaetzt(b, f); return now > ab - 20 * 60000 && now < ab + 150 * 60000;
  });
}
const ebenGestartet = (a, [la, lo]) => { const d = distKm(la, lo, a.lat, a.lon); return !a.ground && a.alt != null && a.vr > 400 && d > 1.5 && d < 50 && a.alt < 2500 + d * 330 && (a.trk == null || adiffW(a.trk, brg(la, lo, a.lat, a.lon)) < 100); };
const eigenZiel = (b, e) => ((b && b.arrivals) || []).some(f => apVon(f) === e.ap && !/gelandet/i.test(f.info || '') && (icVon(f) || []).includes(e.cs.slice(0, 3)));
async function eigeneStarts(obs, b, z) {
  const now = Date.now(), E = obs.eigen || (obs.eigen = {}), O = eigenOffen(b, z, now); for (const [h, e] of Object.entries(E)) if (now - e.t > 6 * 3600e3) delete E[h];
  for (const ap of new Set(O.map(x => x[1]))) {
    const L = await areaList([OBS_APT[ap]], new Set(O.filter(x => x[1] === ap).flatMap(x => x[2])), 60, []).catch(() => []);
    for (const a of L) if (a.hex && !E[a.hex] && ebenGestartet(a, OBS_APT[ap])) E[a.hex] = { ap, t: now, cs: a.cs, reg: a.reg, type: a.type };
  }
}
// Wo liegen die anderen Ziele? Nur für die Richtung, ein halbes Grad genau reicht
const ZIEL = Object.fromEntries('ALC 38.3 -0.6,AGP 36.7 -4.5,PMI 39.6 2.7,IBZ 38.9 1.4,MAH 39.9 4.2,BCN 41.3 2.1,GRO 41.9 2.8,REU 41.1 1.2,VLC 39.5 -0.5,MJV 37.8 -1.1,MAD 40.5 -3.6,SVQ 37.4 -5.9,XRY 36.7 -6.1,BIO 43.3 -2.9,FAO 37 -8,LIS 38.8 -9.1,OPO 41.2 -8.7,GVA 46.2 6.1,ZRH 47.5 8.6,BSL 47.6 7.5,LYS 45.7 5.1,GNB 45.4 5.3,CMF 45.6 5.9,CDG 49 2.6,ORY 48.7 2.4,BVA 49.5 2.1,NCE 43.7 7.2,MRS 43.4 5.2,TLS 43.6 1.4,BOD 44.8 -0.7,LRH 46.2 -1.2,NTE 47.2 -1.6,AMS 52.3 4.8,EIN 51.5 5.4,RTM 52 4.4,BRU 50.9 4.5,DUS 51.3 6.8,CGN 50.9 7.1,HAM 53.6 10,BER 52.4 13.5,MUC 48.4 11.8,FRA 50 8.6,STR 48.7 9.2,FMM 48 10.2,FDH 47.7 9.5,NUE 49.5 11.1,LEJ 51.4 12.2,DRS 51.1 13.8,HAJ 52.5 9.7,BRE 53 8.8,SZG 47.8 13,VIE 48.1 16.6,GRZ 47 15.4,KLU 46.6 14.3,LNZ 48.2 14.2,MXP 45.6 8.7,LIN 45.5 9.3,BGY 45.7 9.7,TRN 45.2 7.7,VRN 45.4 10.9,VCE 45.5 12.4,TSF 45.7 12.2,BLQ 44.5 11.3,PSA 43.7 10.4,FLR 43.8 11.2,FCO 41.8 12.3,CIA 41.8 12.6,NAP 40.9 14.3,CTA 37.5 15.1,PMO 38.2 13.1,OLB 40.9 9.5,CAG 39.3 9.1,BRI 41.1 16.8,PRG 50.1 14.3,BUD 47.4 19.3,KRK 50.1 19.8,WAW 52.2 21,WMI 52.5 20.7,GDN 54.4 18.5,KTW 50.5 19.1,WRO 51.1 16.9,POZ 52.4 16.8,SPU 43.5 16.3,DBV 42.6 18.3,ZAG 45.7 16.1,ZAD 44.1 15.3,PUY 44.9 13.9,LJU 46.2 14.5,ATH 37.9 23.9,SKG 40.5 23,HER 35.3 25.2,CHQ 35.5 24.1,RHO 36.4 28.1,KGS 36.8 27.1,CFU 39.6 19.9,ZTH 37.8 20.9,LCA 34.9 33.6,PFO 34.7 32.5,IST 41.3 28.8,SAW 40.9 29.3,AYT 36.9 30.8,DLM 36.7 28.8,BJV 37.2 27.7,ADB 38.3 27.2,HRG 27.2 33.8,SSH 28 34.4,RMF 25.6 34.6,CAI 30.1 31.4,LXR 25.7 32.7,TLV 32 34.9,SOF 42.7 23.4,BOJ 42.6 27.5,OTP 44.6 26.1,CLJ 46.8 23.7,BEG 44.8 20.3,TIA 41.4 19.7,TGD 42.4 19.3,TIV 42.4 18.7,PRN 42.6 21,MLA 35.9 14.5,TUN 36.9 10.2,NBE 36.1 10.4,DJE 33.9 10.8,RAK 31.6 -8,AGA 30.3 -9.4,ESU 31.4 -9.7,FEZ 33.9 -5,TFS 28 -16.6,TFN 28.5 -16.3,LPA 27.9 -15.4,ACE 28.9 -13.6,FUE 28.5 -13.9,FNC 32.7 -16.8,SID 16.7 -22.9,BVC 16.1 -22.9,KEF 64 -22.6,OSL 60.2 11.1,TRF 59.2 10.3,BGO 60.3 5.2,TRD 63.5 10.9,TOS 69.7 18.9,ARN 59.7 17.9,GOT 57.7 12.3,CPH 55.6 12.7,BLL 55.7 9.2,AAL 57.1 9.8,HEL 60.3 25,RVN 66.6 25.8,KTT 67.7 24.8,IVL 68.6 27.4,KAO 66 29.2,DUB 53.4 -6.3,ORK 51.8 -8.5,SNN 52.7 -8.9,NOC 53.9 -8.8,BFS 54.7 -6.2,BHD 54.6 -5.9,EDI 56 -3.4,GLA 55.9 -4.4,ABZ 57.2 -2.2,INV 57.5 -4,NCL 55 -1.7,MAN 53.4 -2.3,LPL 53.3 -2.9,BHX 52.5 -1.7,BRS 51.4 -2.7,LGW 51.1 -0.2,LTN 51.9 -0.4,STN 51.9 0.2,LHR 51.5 -0.5,LCY 51.5 0.1,SOU 51 -1.4,SEN 51.6 0.7,EMA 52.8 -1.3,LBA 53.9 -1.7,JER 49.2 -2.2,GCI 49.4 -2.6,IOM 54.1 -4.6,EXT 50.7 -3.4,NQY 50.4 -5,CWL 51.4 -3.3'.split(',').map(x => { const [k, a, o] = x.split(' '); return [k, [+a, +o]]; }));
// Wer von den eben Gestarteten ist unserer? binden = sicher, fragen = Flughäfen, deren Startliste dafür gebraucht wird
function startWahl(b, z, trk, obs, now, weg) {
  const E = obs.eigen || {}, M = 60000, binden = [], fragen = new Set(), belegt = new Set(Object.values(obs.bound || {}).filter(v => now - v.t < 3 * 3600e3).map(v => v.hex));
  for (const [f, ap, ic] of eigenOffen(b, z, now)) {
    const k = flugKey(f.flights[0]), key = k + '@' + b.day; if (!k || (obs.bound || {})[key]) continue;
    const F = (obs.fids || {})[ap], L = F && now - F.t < 4 * 3600e3 ? F.L : [], ich = L.find(q => q.key === k), [la, lo] = OBS_APT[ap], hin = brg(la, lo, APT.lat, APT.lon), K = [];
    if (ich && ich.hex && ich.start) { binden.push({ key, hex: ich.hex, cs: ich.cs, reg: ich.reg, ap, t: ich.start, wie: 'steht so in der Startliste' }); continue; }
    for (const [h, e] of Object.entries(E)) {
      if (e.ap !== ap || belegt.has(h) || wegVon(weg, ap, e.cs) || !ic.includes(String(e.cs).slice(0, 3)) || !gleicherTyp(e.type, f.type) || e.t < (ich && ich.soll ? ich.soll : abGeschaetzt(b, f)) - 15 * M) continue;
      const q = L.find(q => q.hex === h); if (q && q.ziel && q.ziel !== APT.iata) continue;                         // fliegt laut Startliste woandershin
      const a = trk[h] && trk[h].a, d = a ? distKm(la, lo, a.lat, a.lon) : 0, neben = d >= 25 ? adiffW(brg(la, lo, a.lat, a.lon), hin) : null; if (d >= 60 && neben > 30) continue;   // fliegt sichtbar in eine andere Richtung
      K.push({ h, e, a, d, neben });
    }
    if (!K.length) { if (now > abGeschaetzt(b, f) + 25 * M && !(F && now - F.t < 25 * M)) fragen.add(ap); continue; }     // am Radar nichts gesehen: vielleicht weiß es die Liste
    if (!F || F.t < Math.max(...K.map(c => c.e.t)) + 4 * M) { fragen.add(ap); continue; }                                    // erst fragen, wenn der letzte Start dort schon eingetragen sein kann
    const c = K[0]; if (K.length > 1 || !(c.d >= 60) || c.neben > 20 || c.a.trk == null || adiffW(c.a.trk, brg(c.a.lat, c.a.lon, APT.lat, APT.lon)) > 40) continue;
    // Gibt es dort noch einen Flug derselben Airline ohne Flugzeug, der in dieselbe Richtung geht und jetzt dran wäre? Dann könnte es auch der sein
    const kurs = brg(la, lo, c.a.lat, c.a.lon), auch = L.some(q => !q.hex && q.key && q.key !== k && q.key.slice(0, 2) === k.slice(0, 2) && q.soll < c.e.t + 10 * M && q.soll > c.e.t - 180 * M && !(ZIEL[q.ziel] && adiffW(brg(la, lo, ...ZIEL[q.ziel]), kurs) > 20));
    if (auch) { if (now - F.t > 10 * M) fragen.add(ap); continue; }
    binden.push({ key, hex: c.h, cs: c.e.cs, reg: c.e.reg, ap, t: c.e.t, wie: 'der Einzige von dort in unsere Richtung' });
  }
  return { binden, fragen: [...fragen] };
}
// Startliste eines Flughafens: wer ist wann mit welchem Flugzeug wohin gestartet? 2 Einheiten je Abfrage, das Kontingent wird über den Monat verteilt, samstags am meisten
function fidsLesen(j) {
  return ((j && j.departures) || []).map(f => { const D = f.departure || {}, A = f.aircraft || {}, t = m => { const v = m && m.utc ? Date.parse(String(m.utc).replace(' ', 'T')) : NaN; return isFinite(v) ? v : null; }, x = ((f.arrival || {}).airport || {}).iata || null;
    return { key: flugKey(f.number), cs: f.callSign || '', hex: /^[0-9A-F]{6}$/i.test(A.modeS || '') ? A.modeS.toLowerCase() : null, reg: A.reg || '', ziel: x, soll: t(D.scheduledTime), start: t(D.runwayTime) || (/^(Departed|EnRoute|Approaching|Arrived)$/.test(f.status || '') ? t(D.revisedTime) : null) }; });
}
function fidsFrei(s, now) {   // wie viele Abfragen sind heute noch drin?
  const wd = new Date(wien(now).slice(0, 10) + 'T12:00:00Z').getUTCDay(), neu = !s.reset || now > s.reset, tage = neu ? 30 : Math.max(1, (s.reset - now) / 864e5), je = (neu ? 400 : s.left ?? 400) / 2 / tage;
  return Math.max(2, Math.floor(je * (wd === 6 ? 2.4 : wd === 0 ? 1.3 : wd === 5 ? 1 : 0.7))) - (s.fTag === wien(now).slice(0, 10) ? s.f || 0 : 0);
}
async function fidsHolen(env, lager, obs, ap) {
  const now = Date.now(), s = await lager.get('adb'), Q = obs.fids || (obs.fids = {}); if (!env.AERODATABOX_KEY || Q[ap] && now - Q[ap].v < 8 * 60000 || s.left != null && s.left < 6 && now < (s.reset || 0) || fidsFrei(s, now) <= 0) return false;
  const tag = wien(now).slice(0, 10); if (s.fTag !== tag) { s.fTag = tag; s.f = 0; } s.f++; Q[ap] = { t: 0, L: [], ...Q[ap], v: now }; await lager.put('adb', s);
  const tz = /^(BHX|MAN|BRS|EDI|NCL|LTN|STN|LCY|LGW|DUB)$/.test(ap) ? 'Europe/London' : ap === 'HEL' ? 'Europe/Helsinki' : 'Europe/Vienna', w = ms => new Date(ms).toLocaleString('sv-SE', { timeZone: tz }).slice(0, 16).replace(' ', 'T');
  const r = await fetch('https://aerodatabox.p.rapidapi.com/flights/airports/iata/' + ap + '/' + w(now - 4 * 3600e3) + '/' + w(now + 3600e3) + '?withLeg=true&direction=Departure&withCancelled=false&withCodeshared=false&withCargo=false&withPrivate=false', { headers: { 'X-RapidAPI-Key': env.AERODATABOX_KEY.trim(), 'X-RapidAPI-Host': 'aerodatabox.p.rapidapi.com' }, signal: AbortSignal.timeout(28000) });
  const left = parseInt(r.headers.get('x-ratelimit-api-units-remaining'), 10), rs = parseInt(r.headers.get('x-ratelimit-api-units-reset'), 10); if (isFinite(left)) s.left = left; if (isFinite(rs)) s.reset = now + rs * 1000;
  if (!r.ok && r.status !== 204) throw new Error('Startliste ' + ap + ': HTTP ' + r.status);
  const L = r.status === 204 ? [] : fidsLesen(await r.json()); Q[ap] = { t: now, v: now, L }; await lager.put('adb', s);
  const E = obs.eigen || (obs.eigen = {}); for (const q of L) if (q.hex && q.cs && q.start && !q.ziel && now - q.start < 4 * 3600e3 && !E[q.hex]) E[q.hex] = { ap, t: q.start, cs: q.cs, reg: q.reg, type: '' };   // am Radar übersehen, in der Liste ohne Ziel: auch ein Kandidat
  return true;
}
// Steht der Start bevor und ist noch kein Flugzeug bekannt (neues Rufzeichen oder noch keins gesendet)? Die Startliste dort nennt oft schon das Kennzeichen: Dann ist der Flieger am Stand eindeutig, ohne zu raten
function vorabFragen(b, z, obs, snap, now, genug = true) {   // genug: Kontingent reicht auch, um einen nur am Rufzeichen erkannten Flieger zu bestätigen
  const M = 60000, m = (z && b && z.day === b.day && z.m) || {}, out = new Set();
  for (const f of (b && b.day && b.arrivals) || []) {
    const ap = apVon(f), k = flugKey(f.flights[0]); if (!OBS_APT[ap] || !k || zuWeg(f) || /gelandet/i.test(f.info || '')) continue; const o = m[zuId('A', f)]; if (o && !(genug && o.how === 'kn' && !o.fest)) continue;
    const S = ((snap && snap.flights) || []).find(x => x.key === k && x.sched && Math.abs(Date.parse(x.sched) - viennaMs(b.day, f.time)) < 6 * 3600e3), ab = S ? Date.parse(S.sched) : abGeschaetzt(b, f), F = (obs.fids || {})[ap];
    const g = (obs.vorab || {})[ap]; if (g && g.leer >= 1 && now - g.t < 14 * 864e5) continue;   // diese Liste nennt vor dem Start keine Kennzeichen: Abfrage für andere Flüge aufheben
    if (S && (S.reg || S.dep) || now < ab - 25 * M || now > ab + 20 * M || F && now - F.v < 25 * M) continue; out.add(ap);
  }
  return [...out];
}
// Kennzeichen aus den Startlisten zu unseren Flügen dazuschreiben. Danach sucht der Server dieses Flugzeug, und das Skript zu Hause auch
function fidsDazu(snap, obs, b) {
  const L = snap.flights || (snap.flights = []);
  for (const f of (b && b.day && b.arrivals) || []) {
    const ap = apVon(f), k = flugKey(f.flights[0]), q = k && (((obs.fids || {})[ap] || {}).L || []).find(x => x.key === k && x.reg && x.soll && (!x.ziel || x.ziel === APT.iata) && Math.abs(x.soll - viennaMs(b.day, f.time)) < 6 * 3600e3); if (!q) continue;
    const S = L.find(x => x.key === k && x.sched && Math.abs(Date.parse(x.sched) - q.soll) < 6 * 3600e3); if (!S) L.push({ ap, key: k, sched: new Date(q.soll).toISOString(), dep: null, depKind: 'Start', reg: q.reg, src: 'Startliste' }); else if (!S.reg) S.reg = q.reg;
  }
}
async function startsErkennen(env, lager, obs, b, z, trk, snap) {
  const now = Date.now(), log = [], weg = (await lager.get('verz')).weg; let w = startWahl(b, z, trk, obs, now, weg);
  for (const ap of w.fragen) { const ok = await fidsHolen(env, lager, obs, ap).catch(e => { log.push(kurzFehler(e)); return false; }); if (ok) { log.push(ap + ': Startliste geholt, ' + obs.fids[ap].L.length + ' Flüge'); w = startWahl(b, z, trk, obs, now, weg); } }
  for (const x of w.binden) { obs.bound = obs.bound || {}; obs.bound[x.key] = { hex: x.hex, cs: x.cs, reg: x.reg, ap: x.ap, t: x.t, start: 1 }; log.push(x.key + ' → ' + (x.reg || x.cs) + ', ' + x.wie); }
  for (const ap of vorabFragen(b, z, obs, snap, now, fidsFrei(await lager.get('adb'), now) >= 1)) { if (fidsFrei(await lager.get('adb'), now) < 1) break; if (await fidsHolen(env, lager, obs, ap).catch(e => { log.push(kurzFehler(e)); return false; })) { const L = obs.fids[ap].L, V = L.filter(q => !q.start), g = (obs.vorab = obs.vorab || {})[ap] || { leer: 0 }; if (V.length >= 3) obs.vorab[ap] = { leer: V.some(q => q.reg) ? 0 : g.leer + 1, t: now }; log.push(ap + ': Startliste vor dem Start geholt, ' + V.length + ' stehen noch dort, ' + V.filter(q => q.reg).length + ' mit Kennzeichen, unsere: ' + (V.filter(q => q.ziel === APT.iata).map(q => q.key + ' ' + (q.reg || '?')).join(', ') || 'keine')); } }
  for (const [ap, F] of Object.entries(obs.fids || {})) if (now - F.v > 12 * 3600e3) delete obs.fids[ap];
  if (log.length) obs.log = (obs.log || []).concat(log.map(x => wien(now).slice(5, 16) + ' ' + x)).slice(-80);
}
// ---- Rufzeichen mitschreiben: nennt die Tafel „gelandet 17:07“ und passt genau EIN Flieger der Airline dazu, gehört sein Rufzeichen zu dieser Flugnummer ----
// Das hilft am nächsten Tag bei der Zuordnung (csKeys).
const CS_ICAO = { U2: ['EZY', 'EJU', 'EZS'], EC: ['EJU'], DS: ['EZS'], BA: ['BAW', 'EFW', 'CFE', 'SHT'], HV: ['TRA'], EW: ['EWG', 'EWL', 'EWE'], OS: ['AUA'], TB: ['JAF'], LS: ['EXS'], BY: ['TOM'], X3: ['TUI'], OR: ['TFL'], AY: ['FIN'], SK: ['SAS', 'SZS'], LH: ['DLH', 'CLH'], EN: ['DLA'], LO: ['LOT'], KL: ['KLM', 'KLC'], W6: ['WZZ', 'WUK', 'WMT'], FR: ['RYR'], LX: ['SWR'], '6H': ['ISR'], LG: ['LGL'], D8: ['NSZ', 'IBK', 'NOZ', 'NAX'], DY: ['NOZ', 'NAX'], ZT: ['AWC'] };
const CS_FAM = { A20N: 'A320', A21N: 'A321', A19N: 'A319', B38M: 'B738', E295: 'E195', E290: 'E190' };
// Schließt nur aus, was sicher nicht passt: Airbus statt Boeing oder Embraer. Airlines tauschen A319, A320 und A321 oft kurzfristig, und manche Kennung ist im Verzeichnis falsch eingetragen (easyJet als Cessna)
const TYPKLASSE = t => { const x = String(t || ''); return /^A(19N|20N|21N|31[89]|32[01])$/.test(x) ? 'A32' : /^B(73|3[789]M)/.test(x) ? 'B73' : /^(E1[79]|E2[79]|E75|E90|BCS)/.test(x) ? 'E' : /^(AT|DH8|SF34|SB20)/.test(x) ? 'P' : null; };
const gleicherTyp = (a, b) => { const x = TYPKLASSE(a), y = TYPKLASSE(b); return !x || !y || x === y; };
const VMS = new Map();
function viennaMs(day, hhmm) {   // merkt sich das Ergebnis: an einem vollen Samstag wird dieselbe Uhrzeit sonst hunderte Male je Durchlauf umgerechnet
  const k = day + hhmm; let v = VMS.get(k); if (v === undefined) { if (VMS.size > 3000) VMS.clear(); VMS.set(k, v = viennaMsNeu(day, hhmm)); } return v;
}
function viennaMsNeu(day, hhmm) {
  const [y, m, d] = day.split('-').map(Number), [h, i] = hhmm.split(':').map(Number), g = Date.UTC(y, m - 1, d, h, i);
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Vienna', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(g)), v = k => +p.find(x => x.type === k).value;
  return g - (Date.UTC(v('year'), v('month') - 1, v('day'), v('hour') % 24, v('minute')) - g);
}
function csSample(near, list, now) {
  for (const a of list) {
    if (!a.cs || a.alt == null || !a.hex) continue;
    const d = distKm(a.lat, a.lon, APT.lat, APT.lon); if (d > 111 || a.ground || a.alt > 5000 + d * 200) continue;
    if (andersWo(a.rt)) continue;
    const q = a.trk == null || d < 15 ? null : Math.round(adiffW(a.trk, brg(a.lat, a.lon, APT.lat, APT.lon)));   // 0 = genau auf INN zu, 180 = genau weg
    const n = near[a.hex + a.cs] || (near[a.hex + a.cs] = { h: a.hex, cs: a.cs, r: a.reg, ty: a.type, s: [] });
    n.s.push([Math.round(now / 1000) - (a.seen || 0), Math.round(d), a.alt, a.vr, q]);
  }
  for (const k of Object.keys(near)) { near[k].s = near[k].s.filter(x => now / 1000 - x[0] < 90 * 60); if (!near[k].s.length) delete near[k]; }
}
function csMatch(near, f, kind, T) {
  const al = /^([A-Z0-9]{2})\s/.exec(f.flights[0] + ' '), ic = al && CS_ICAO[al[1]]; if (!ic) return null;
  const c = [];
  for (const n of Object.values(near)) {
    if (!ic.includes(n.cs.slice(0, 3))) continue;
    let best = null;
    for (const [t, d, , vr, q] of n.s) {
      const est = kind === 'A' ? t + (d / 7 + 1) * 60 : t - (d / 8 + 1) * 60, off = Math.abs(est - T / 1000) / 60;
      if (kind === 'A' ? vr > 200 || t > T / 1000 + 120 : vr < -200 || t < T / 1000 - 60) continue;   // Anflug sinkt, Abflug steigt
      if (q != null && (kind === 'A' ? q > 75 : q < 80)) continue;
      if (off <= 6 && (best == null || off < best)) best = off;
    }
    if (best != null) c.push({ n, off: Math.round(best * 10) / 10 });
  }
  if (c.length > 1) { const fam = x => CS_FAM[x] || x, z = c.filter(x => fam(x.n.ty) === fam(f.type)); if (z.length === 1) return z[0]; }
  return c.length === 1 ? c[0] : null;
}
async function rufzeichenMerken(lager, obs, b) {
  const now = Date.now(), hr = wienStd(now); if (hr < 5 || hr >= 23) { obs.near = {}; return; }
  const near = obs.near || (obs.near = {}); csSample(near, await areaList([[APT.lat, APT.lon]], null, 60, []), now);
  if (!b || !b.day) return;
  const log = await lager.get('cslog'), adb = (await lager.get('adb')).flights || {}; let neu = 0;
  for (const [k, kind] of [['arrivals', 'A'], ['departures', 'D']]) for (const f of b[k]) {
    const m = /(gelandet|gestartet)\s+(\d{1,2}:\d{2})/i.exec(f.info || ''), key = flugKey(f.flights[0]); if (!m || !key) continue;
    const T = viennaMs(b.day, m[2]); if (now - T > 80 * 60000 || now < T) continue;
    const L = log[key] || []; if (L.some(x => x[0] === b.day)) continue;
    const c = csMatch(near, f, kind, T); if (!c) continue;
    const o = Object.values(adb).find(x => x.key === key && x.dir === kind && x.sd.slice(0, 10) === b.day);
    log[key] = L.concat([[b.day, c.n.cs, c.n.r || '', c.n.ty || '', kind, m[2], c.off, (o && o.cs) || '']]).slice(-14); neu++;   // Tag, Rufzeichen, Kennzeichen, Typ, An/Ab, Zeit, Abweichung min, Rufzeichen laut AeroDataBox
  }
  if (neu) await lager.put('cslog', log);
}
// ---- Innsbruck-Rufzeichen: welche Rufzeichen flogen in den letzten Wochen von oder nach INN? (Flughistorie von FlyItalyADSB, einmal je Tag geholt) ----
// ---- Rufzeichen-Verzeichnis (scripts/rufzeichen.py, jede Nacht neu im Zweig „rufzeichen“) ----
// inn: welche Rufzeichen flogen in den letzten sechs Wochen nach Innsbruck, und von wo? weg: welche flogen von denselben Flughäfen mit denselben Airlines immer woandershin?
// Beides ist nur ein Hinweis, bis der Start bestätigt ist: Ein Rufzeichen gehört zu einer Flugnummer, nicht zu einem Flugzeug, und bleibt meist die ganze Saison gleich.
const VERZ_URL = 'https://raw.githubusercontent.com/phildemil/Flugradar/rufzeichen/rufzeichen.json';
function verzLesen(j) {
  const I = {}, W = {}, inn = {}, weg = {};
  for (const [art, , , cs, ap] of j.f || []) if (art === 'A') { const o = I[cs] || (I[cs] = {}); o[ap] = (o[ap] || 0) + 1; }
  for (const x of Object.values(j.x || {})) for (const [ap, L] of Object.entries(x)) for (const cs of L.split(' ')) { const o = W[ap] || (W[ap] = {}); o[cs] = (o[cs] || 0) + 1; }
  for (const [cs, o] of Object.entries(I)) { const [ap, n] = Object.entries(o).sort((a, b) => b[1] - a[1])[0]; if (n > ((W[ap] || {})[cs] || 0)) inn[cs] = [ap, n]; }
  for (const [ap, o] of Object.entries(W)) weg[ap] = Object.keys(o).filter(cs => !(I[cs] || {})[ap]).join(' ');
  return { inn, weg, bis: (j.tage || []).at(-1) || '' };
}
async function verzHolen(lager, env) {
  const v = await lager.get('verz'), now = Date.now(); if (now - (v.t || 0) < (v.bis >= tagUtc(-24) ? 12 : 1) * 3600e3) return false;
  const neu = await ablage(env, 'rufzeichen.json', VERZ_URL).then(verzLesen).catch(e => ({ err: kurzFehler(e) })); await lager.put('verz', { ...v, err: null, ...neu, t: now }); return !neu.err;
}
async function csiUpdate(lager) {
  const c = await lager.get('csi'), now = Date.now(), d = c.d || (c.d = {}), miss = [];
  for (let i = 1; i <= 6; i++) { const day = tagUtc(-24 * i); if (i === 1 && new Date(now).getUTCHours() < 3) continue; for (const k of ['A', 'D']) if (!d[day + k]) miss.push([day, k]); }
  if (!FIA.key || !miss.length || now - (c.t || 0) < 240000) return false;
  c.t = now;
  for (const [day, k] of miss.slice(0, 2)) {
    try {
      const L = (await holeJson('https://api.flyitalyadsb.com/v2/flights/airport/INN?type=' + (k === 'A' ? 'arrivals' : 'departures') + '&date=' + day, { 'X-Api-Key': FIA.key })).flights || [];
      d[day + k] = L.map(f => { const o = (k === 'A' ? f.from : f.to) || {}; return [String(f.callsign || '').trim(), o.airport || '', o.iata || '']; }).filter(x => /^[A-Z]{3}\d/.test(x[0]) && x[1] && x[1] !== APT.icao);
    } catch (e) {}
  }
  for (const k of Object.keys(d)) if (now - Date.parse(k.slice(0, 10)) > 28 * 86400e3) delete d[k];
  await lager.put('csi', c); return true;
}
function csiMap(c, v) {   // Rufzeichen → { k: A/D, ic, ia, n }; fliegt eines uneinheitlich, zählt die häufigste Strecke. v = Rufzeichen-Verzeichnis
  const m = new Map(); for (const [cs, [ia, n]] of Object.entries((v && v.inn) || {})) m.set(cs, { ['A' + ia]: { k: 'A', ic: '', ia, n } });
  for (const [key, L] of Object.entries((c && c.d) || {})) for (const [cs, ic, ia] of L) { const o = m.get(cs) || m.set(cs, {}).get(cs), id = key.slice(10) + (ia || ic); (o[id] = o[id] || { k: key.slice(10), ic, ia, n: 0 }).n++; }
  return new Map([...m].map(([cs, o]) => [cs, Object.values(o).sort((a, b) => b.n - a.n)[0]]));
}
const PLACE_IATA = { amsterdam: 'AMS', wien: 'VIE', 'london lgw': 'LGW', 'london gatwick': 'LGW', eindhoven: 'EIN', rotterdam: 'RTM', manchester: 'MAN', bristol: 'BRS', birmingham: 'BHX', edinburgh: 'EDI', newcastle: 'NCL', hamburg: 'HAM', 'düsseldorf': 'DUS', 'brüssel': 'BRU', antwerpen: 'ANR', dublin: 'DUB', 'london ltn': 'LTN', 'london luton': 'LTN', 'london stn': 'STN', 'london stansted': 'STN', 'london lcy': 'LCY', 'london city': 'LCY', kopenhagen: 'CPH', billund: 'BLL', helsinki: 'HEL', stockholm: 'ARN', 'göteborg': 'GOT', warschau: 'WAW', 'tel aviv': 'TLV' };

// Welche Partnerflughäfen stehen heute auf der Tafel? Nur diese werden gefragt. null = nicht feststellbar, dann alle
function orteHeute(board, art) {
  const L = board && board[art]; if (!L || !L.length) return null;
  const o = L.map(f => PLACE_IATA[String(f.place || '').toLowerCase().trim()]); return o.includes(undefined) ? null : new Set(o);
}
// Alle Partnerdaten holen. Fällt ein Flughafen aus, bleibt sein letzter guter Stand (höchstens 3 h)
async function partnerHolen(env, lager, board) {
  const alt = await lager.get('snap'), now = Date.now(), okAt = { ...(alt.okAt || {}) }, flights = [], arrivals = [], errors = [], ab = orteHeute(board, 'arrivals'), an = orteHeute(board, 'departures');
  const frage = async (ap, id, hole, ziel, alte) => {
    try { ziel.push(...await hole(env)); okAt[id] = now; }
    catch (e) {
      const da = okAt[id] && now - okAt[id] <= 3 * 3600e3; if (da) ziel.push(...(alte || []).filter(x => x.ap === ap && !x.src));
      errors.push(id + ': ' + kurzFehler(e) + (da ? ' (zeige letzten Stand)' : ''));
    }
  };
  await Promise.all(Object.entries(PARTNER).flatMap(([ap, q]) => [(!ab || ab.has(ap)) && frage(ap, ap, q.ab, flights, alt.flights), q.an && (!an || an.has(ap)) && frage(ap, ap + '-Ankunft', q.an, arrivals, alt.arrivals)]));
  const adb = await lager.get('adb'); if (adb.err) errors.push('AeroDataBox: ' + adb.err);
  adbMerge(adb, flights, arrivals);
  const obs = await lager.get('obs'), da = new Set(flights.map(f => f.key + '@' + (f.sched || '').slice(0, 10)));
  for (const [k, v] of Object.entries(obs.deps || {})) if (!da.has(k)) flights.push({ ap: v.ap, key: k.split('@')[0], sched: v.sched, dep: v.dep, depKind: v.kind });   // schon von der Liste verschwunden, aber gesehen
  return { generated: Math.floor(now / 1000), flights, arrivals, errors, okAt };
}

// ---- Zuordnung: welches Flugzeug fliegt welchen Flug? Einmal zentral für alle Geräte ----
// Merkt sich zu jedem Flug der Tafel das Flugzeug, die Landung und den Start, aber nur für den Tag der Tafel: morgen fliegt dieselbe Nummer mit einem
// anderen Flugzeug. Die App zeigt das Ergebnis nur noch an. Grundsatz: lieber kein Flugzeug als ein falsches.
// Beweis (how): obs beim Start gesehen, pre Kennzeichen vom Startflughafen, cs Rufzeichen = Flugnummer, kn Rufzeichen bekannt, uml Umlauf, sel Start selbst gesehen und im Anflug, est Ausschluss
const ZU_RANG = { obs: 1, cs: 2, pre: 3, uml: 3, kn: 4, sel: 5, est: 9 }, ZU_M = 60000;
const zuId = (k, f) => (k === 'A' ? 'arr:' : 'dep:') + f.flights[0] + '@' + f.time;
const zuWeg = f => /annul|gestrichen|cancel/i.test(f.info || '');
const zuReg = r => String(r || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
function zuPaare(b, pT, alle) {   // Umlauf: Ankunft → Abflug. Sicher bei fortlaufender Nummer oder wenn es keine zweite Möglichkeit gibt. alle = auch gestrichene Flüge
  const al = f => String(f.flights[0] || '').split(' ')[0], nr = f => +String(f.flights[0] || '').split(' ')[1], A = (b.arrivals || []).filter(f => alle || !zuWeg(f)).sort((x, y) => pT(x) - pT(y)), D = (b.departures || []).filter(f => alle || !zuWeg(f));
  const ok = (a, d) => al(a) === al(d) && pT(d) >= pT(a) + 25 * ZU_M && pT(d) <= pT(a) + 180 * ZU_M, out = new Map(), fertig = new Set();
  for (const a of A) { const d = D.find(d => !out.has(d) && ok(a, d) && nr(d) === nr(a) + 1); if (d) { out.set(d, { a, sicher: true }); fertig.add(a); } }
  for (const a of A) {
    if (fertig.has(a)) continue; const c = D.filter(d => !out.has(d) && ok(a, d)).sort((x, y) => pT(x) - pT(y)); if (!c.length) continue;
    out.set(c[0], { a, sicher: c.length === 1 && !A.some(x => x !== a && !fertig.has(x) && ok(x, c[0])) });
  }
  return out;
}
// Wohin man ausweicht, wenn es in Innsbruck nicht geht
const AUSWEICH = [['München', 48.354, 11.786], ['Salzburg', 47.793, 13.004], ['Memmingen', 47.989, 10.24], ['Friedrichshafen', 47.671, 9.511], ['Zürich', 47.458, 8.548], ['Stuttgart', 48.69, 9.222], ['Nürnberg', 49.499, 11.078], ['Linz', 48.233, 14.187], ['Wien', 48.11, 16.57], ['Graz', 46.991, 15.44], ['Klagenfurt', 46.643, 14.338], ['Bozen', 46.46, 11.326], ['Verona', 45.396, 10.888], ['Venedig', 45.505, 12.352], ['Bergamo', 45.669, 9.704], ['Mailand', 45.63, 8.723]];
const ausweich = (p, km) => { const [d, n] = AUSWEICH.map(x => [distKm(x[1], x[2], p.lat, p.lon), x[0]]).sort((a, b) => a[0] - b[0])[0]; return d < km ? n : null; };
function zuordnen(z, q) {
  const { board: b, trk, bound, snap, adb, now, eigen = {}, pd = [] } = q; if (!b || !b.day) return z;
  if (!z || z.day !== b.day) z = { day: b.day, m: {}, log: [] };
  const m = z.m, zt = {}, V = s => zt[s] || (zt[s] = viennaMs(b.day, s)), T = f => { const x = /(\d{1,2}:\d{2})/.exec(f.info || ''); return V(x ? x[1] : f.time); }, pT = f => V(f.time);
  const icao = f => { const x = /^([A-Z0-9]{2})\s/.exec((f.flights[0] || '') + ' '); return (x && CS_ICAO[x[1]]) || []; }, ort = f => PLACE_IATA[String(f.place || '').toLowerCase().trim()], ll = f => OBS_APT[ort(f)];
  const nummer = (p, f) => (f.flights || []).some(n => { const x = /^([A-Z0-9]{2})\s*0*(\d+)([A-Z]?)$/.exec(String(n).trim()); return x && (CS_ICAO[x[1]] || []).some(i => p.cs === i + x[2] + x[3]); });
  const P = Object.entries(trk || {}).filter(([, x]) => x.a).map(([hex, x]) => { const a = x.a, d = distKm(a.lat, a.lon, APT.lat, APT.lon); return { ...a, hex, kn: x.kn, d, age: now / 1000 - a.at, zu: a.trk == null || d < 3 ? null : adiffW(a.trk, brg(a.lat, a.lon, APT.lat, APT.lon)) }; }), by = new Map(P.map(p => [p.hex, p]));
  const sag = s => { z.log = z.log.concat([new Date(now).toLocaleTimeString('de-AT', { timeZone: 'Europe/Vienna' }) + ' ' + s]).slice(-600); };
  const merk = (id, p, how) => {
    const o = m[id]; if (nie[id + p.hex]) return o || null; if (o && o.hex === p.hex) { if (ZU_RANG[how] < ZU_RANG[o.how]) o.how = how; if (p.cs) o.cs = p.cs; if (p.reg) o.reg = p.reg; return o; }
    if (o && ZU_RANG[o.how] < ZU_RANG[how]) return o;                                    // Besseres bleibt
    for (const [k, v] of Object.entries(m)) if (k !== id && v.hex === p.hex && k.slice(0, 3) === id.slice(0, 3) && !v.land && !v.ziel && !(k[0] === 'd' && v.weg)) { if (ZU_RANG[v.how] <= ZU_RANG[how]) return o || null; delete m[k]; sag(k + ' frei'); }   // ein Flugzeug fliegt nur einen Flug
    sag(id + ' → ' + (p.reg || p.hex) + ' (' + how + ')'); return m[id] = { hex: p.hex, cs: p.cs || '', reg: p.reg || '', how, t: Math.round(now / 1000) };
  };
  const nie = z.nie || (z.nie = {}), raus = (id, hex, wort, nieMehr) => { sag(id + ' ' + wort + ' ' + ((m[id] || {}).reg || hex)); delete m[id]; if (nieMehr) nie[id + hex] = 1; };   // nie = dieses Flugzeug war es nachweislich nicht
  const frei = (p, k) => !Object.entries(m).some(([id, v]) => v.hex === p.hex && id.startsWith(k) && (!v.land && !v.ziel || p.at < (v.land || v.ziel) + 1800));   // eben gelandet: die letzte Stelle gehört noch zu diesem Flug, nicht zum nächsten aus demselben Ort
  const ank = p => now + (p.d * 1.1 / 800 * 60 + (p.ground ? 22 : 10)) * ZU_M, start = p => now - p.age * 1000 - (p.d * 1.05 / 800 * 60 + 5) * ZU_M;   // geschätzte Landung bzw. geschätzter Start
  const quer = (p, f, ab) => { const l = ll(f); return !!l && p.d > ab && distKm(l[0], l[1], p.lat, p.lon) > 120 && adiffW(brg(APT.lat, APT.lon, p.lat, p.lon), brg(APT.lat, APT.lon, l[0], l[1])) > 45; };
  const okA = (p, f, zeit = true) => {
    const off = (ank(p) - T(f)) / ZU_M;
    if (p.ground) { if (p.d <= 15) return Math.abs(now - T(f)) < 60 * ZU_M; const l = ll(f); return (!l || distKm(l[0], l[1], p.lat, p.lon) < 25) && (!zeit || off > -100 && off < 75); }
    if (p.d < 60 && p.vr > 500 && p.zu != null && p.zu > 100) return false;              // steigt und fliegt weg: ein Abflug
    if (p.d > 120 && p.zu != null && p.zu > 50) { const l = ll(f); if (l && distKm(l[0], l[1], p.lat, p.lon) > 150) return false; }   // unterwegs, aber nicht Richtung Innsbruck
    return !quer(p, f, 150) && !(zeit && p.d > 150 && Math.abs(off) > 60);
  };
  // Die Tafel am Abflughafen geht vor: Meldet sie einen Start, muss jeder Flieger dazu passen, den der Server nur von früheren Tagen kennt
  const ab = new Map(), abflug = f => { if (!ab.has(f)) { const K = (f.flights || []).map(flugKey), S = ((snap && snap.flights) || []).find(x => K.includes(x.key) && x.dep && Math.abs(Date.parse(x.sched) - pT(f)) < 6 * 3600e3 && Date.parse(x.dep) <= now + ZU_M); ab.set(f, S ? Date.parse(S.dep) + (S.depKind === 'Pushback' ? 12 * ZU_M : 0) : null); } return ab.get(f); };
  const zumStart = (p, f) => {
    const t = abflug(f), l = ll(f); if (!t || !l) return true; const weit = distKm(l[0], l[1], p.lat, p.lon), um = p.at * 1000;
    if (p.ground) return p.d <= 15 || um - t < 20 * ZU_M; if (p.d < 100) return true;      // längst gemeldet und steht noch dort: der ist es nicht. Nahe bei uns verfälschen Bogen und Warteschleife die Rechnung
    const off = (um - t) / ZU_M - weit / 12.8 - 4; return off > -20 && off < 25;            // aus Strecke und Zeit zurückgerechnet: gestartet, als die Tafel es sagt?
  };
  const okD = (p, f) => {
    if (p.ground) return p.d < 15; if (quer(p, f, 50)) return false;
    const s = /(gestartet|abgeflogen)\s*(\d{1,2}:\d{2})/i.exec(f.info || ''); if (s) { const x = (now - p.age * 1000 - V(s[2])) / ZU_M; return x > p.d / 16 - 6 && x < p.d / 5 + 40; }
    if (T(f) - now > 25 * ZU_M || p.zu != null && p.d > 5 && p.zu < 70) return false; const o = (start(p) - T(f)) / ZU_M; return o > -12 && o < 60;
  };
  const eindeutig = (F, k, how, passt, abstand) => {                                     // gemeinsame Wahl: bestes Paar, und das zweitbeste muss deutlich schlechter sein
    const best = new Map(), sortiert = L => L.sort((x, y) => x.off - y.off);
    for (const p of P) { if (!frei(p, k)) continue; const c = sortiert(F.filter(f => !nie[zuId(k === 'arr' ? 'A' : 'D', f) + p.hex]).map(f => ({ f, p, off: passt(p, f) })).filter(x => x.off != null)); if (!c.length || c[1] && c[1].off - c[0].off < abstand) continue; (best.get(c[0].f) || best.set(c[0].f, []).get(c[0].f)).push(c[0]); }
    for (const [f, L] of best) { sortiert(L); if (L[1] && L[1].off - L[0].off < abstand) continue; merk(zuId(k === 'arr' ? 'A' : 'D', f), L[0].p, how); }
  };
  // ----- Ankünfte -----
  const A = b.arrivals || [], D = b.departures || [], Bo = Object.entries(bound || {});
  // Wer ist laut planedata.io dort gestartet und zu uns unterwegs? Nur wenn genau einer zu diesem Flug passt
  const laut = f => { const L = pd.filter(e => e.ap && e.ap === ort(f) && icao(f).includes(e.cs.slice(0, 3)) && !andereNummer(flugKey(f.flights[0]) || '', e.cs) && Math.abs(e.eta * 1000 - T(f)) < 45 * ZU_M && (!abflug(f) || Math.abs(e.ab * 1000 - abflug(f)) < 15 * ZU_M)); return L.length === 1 ? L[0] : null; };
  for (const f of A) {
    const id = zuId('A', f), k = flugKey(f.flights[0]), inf = f.info || ''; if (zuWeg(f)) { delete m[id]; continue; }
    const g = /gelandet\s*(\d{1,2}:\d{2})?/i.exec(inf), nah = x => Math.abs(Date.parse(x) - pT(f)) < 6 * 3600e3; let o = m[id];
    if (o && o.how === 'obs' && andereNummer(k, o.cs)) { raus(id, o.hex, 'ist ein anderer Flug:', 1); o = null; }
    const e = !g && !(o && o.land) && laut(f);
    if (e && o && o.hex !== e.hex && /^(obs|sel|est|kn)$/.test(o.how) && !pd.some(x => x.hex === o.hex) && !Object.entries(m).some(([i, v]) => i !== id && i[0] === 'a' && v.hex === e.hex)) { raus(id, o.hex, 'laut planedata.io ist es ' + (e.reg || e.cs) + ', nicht', 1); o = null; }
    const B = Bo.find(([x, v]) => !nie[id + v.hex] && x.split('@')[0] === k && !andereNummer(k, v.cs) && now - v.t < 12 * 3600e3 && Math.abs(v.t - T(f)) < 8 * 3600e3);
    if (g && !o && B) merk(id, { hex: B[1].hex, cs: B[1].cs, reg: B[1].reg }, 'obs');      // schon gelandet, beim Start aber gesehen: für den Rückflug trotzdem merken
    if (!g && !(o && o.land)) {
      const S = ((snap && snap.flights) || []).find(x => x.key === k && x.reg && nah(x.sched)), X = Object.values(adb || {}).find(x => x.key === k && x.dir === 'A' && x.hex && nah(x.sa) && x.dep && Date.parse(x.dep) <= now); let p;
      if (B) {                                                                            // beim Start gesehen gilt nur, solange er wirklich herkommt: gleiche Airline und Zeit reichen nicht, wenn er woanders hinfliegt
        const x = by.get(B[1].hex); if (!x || x.ground && x.d <= 15 || okA(x, f, false)) o = merk(id, { hex: B[1].hex, cs: B[1].cs, reg: B[1].reg }, 'obs');
      }
      if (p = P.find(p => nummer(p, f) && okA(p, f))) o = merk(id, p, 'cs');
      // Der Abflughafen nennt das Flugzeug oft Stunden vorher. Bis zum Abflug ist es noch auf anderen Strecken unterwegs: erst eine Stunde vorher zeigen, wenn es dort steht, und nichts daraus schließen, dass es woandershin fliegt
      const bis = S && !S.dep ? (Date.parse(S.sched) - now) / ZU_M : 0, vorher = bis > 15;
      if (S && (p = P.find(p => zuReg(p.reg) === zuReg(S.reg) && (p.ground ? p.d > 15 && bis < 60 : !vorher) && okA(p, f, false)))) { if (p.ground) delete nie[id + p.hex]; o = merk(id, p, 'pre'); }
      if (p = P.find(p => p.kn && p.kn[0] === 'A' && p.kn[4] === k && (bis < 60 || !p.ground) && okA(p, f) && zumStart(p, f))) o = merk(id, p, 'kn');
      if (X && (p = by.get(X.hex)) && okA(p, f)) o = merk(id, p, 'kn');
      // War schon tief im Anflug auf Innsbruck und ist nicht gelandet: Dann bleibt er dieser Flug, auch wenn er durchstartet, kreist oder ausweicht (EW 7278 am 25.12.). Wohin er ausweicht, steht in o.aus (1 = Ort noch offen)
      if (o && (p = by.get(o.hex))) {
        if (!p.ground && p.d < 15 && p.alt < 6000 && p.age < 90) o.tief = 1;
        if (o.tief) {
          const w = o.aus; if (p.ground) { if (p.d > 15) { o.aus = ausweich(p, 8) || o.aus || 1; o.unten = 1; } }
          else if (p.zu > 90 && p.d > 65 || w && !o.unten) { if (p.zu < 40 && p.d < 65) delete o.aus; else o.aus = p.alt < 9000 && ausweich(p, 30) || w || 1; }
          else if (o.unten && p.alt > 5000 && p.zu < 60) { delete o.aus; delete o.unten; }      // dort wieder gestartet und auf dem Weg zu uns
          if (o.aus !== w) sag(id + (o.aus ? ' weicht aus' + (o.aus === 1 ? '' : ' nach ' + o.aus) : ' kommt doch')); continue;
        }
      }
      // Passt nicht mehr, oder vorbeigeflogen (war nah und entfernt sich wieder): loslassen
      if (o && (p = by.get(o.hex)) && !(o.how === 'obs' && p.ground && p.d <= 15)) {
        if (!p.ground && p.d > 3) o.dm = Math.min(o.dm || 9999, Math.round(p.d));
        if (o.how === 'pre' && vorher && !p.ground) raus(id, p.hex, 'fliegt vorher noch etwas anderes:');
        else if (p.age < 90 && !p.ground && (p.d > Math.max(85, o.dm + 30) && p.zu > 100 || p.d > 60 && p.alt < 8000 && p.vr <= 0 && distKm((ll(f) || [0, 0])[0], (ll(f) || [0, 0])[1], p.lat, p.lon) > 150)) raus(id, p.hex, 'vorbeigeflogen', 1);
        else if (p.age < 90 && (o.how === 'kn' || o.how === 'est' || o.how === 'sel') && !zumStart(p, f)) raus(id, p.hex, 'passt nicht zur Abflugzeit:');
        // Anflüge aus London holen oft weit nach Osten aus (U2 8695 am 23.12.: bis nördlich von uns). Wer nach Rufzeichen und Herkunft unserer ist und laufend näher kommt, bleibt
        else if (!p.ground && p.kn && p.kn[0] === 'A' && p.kn[2] && p.kn[2] === ort(f) && (!p.kn[5] || p.kn[3] > 0) && p.d <= o.dm + 5 && (o.how === 'obs' || p.kn[4] === k)) continue;
        else if (p.age < 90 && (!okA(p, f, false) || o.how === 'kn' && !p.ground && !(p.kn && p.kn[4]) && (ank(p) - T(f)) / ZU_M < -45)) raus(id, p.hex, 'verworfen', o.how === 'obs' && (p.ground || p.d > 250));   // beim Start gesehen und dann woanders gelandet oder weit weg: der war es sicher nicht
      }
    }
  }
  const offenA = () => A.filter(f => !zuWeg(f) && !/gelandet/i.test(f.info || '') && !m[zuId('A', f)]);
  eindeutig(offenA(), 'arr', 'kn', (p, f) => { if (!p.kn || p.kn[0] !== 'A' || p.kn[4] || !icao(f).includes(p.cs.slice(0, 3)) || (ort(f) ? p.kn[2] !== ort(f) : !p.kn[2]) || !okA(p, f) || !zumStart(p, f)) return null; const off = (ank(p) - T(f)) / ZU_M; return off > (p.ground ? -70 : -45) && off < 75 ? Math.abs(off) : null; }, 20);   // in der Luft so viel zu früh: dann ist es ein anderer Flug
  const typ = (p, f) => gleicherTyp(p.type, f.type);
  // Kein Beweis, aber nur ein Flug kommt in Frage: richtige Airline, richtiger Typ, im Sinkflug zu uns. Die Tafel liegt manchmal weit daneben (Birmingham am 23.12.: 10:40 gemeldet, 10:05 gelandet).
  // Deshalb zählen gemeldete und geplante Zeit, und wer schon auf die Bahn zufliegt, darf bis zu einer Stunde daneben liegen
  const passtA = (p, f) => !(eigen[p.hex] && ort(f) && eigen[p.hex].ap !== ort(f)) && !(p.kn && p.kn[2] && ort(f) && p.kn[2] !== ort(f)) && icao(f).includes((p.cs || '').slice(0, 3)) && typ(p, f) && zumStart(p, f);
  const imAnflug = (d, h, w, grenze) => (p, f) => {
    if (p.ground || p.age > 120 || p.d > d || p.alt > h || !(p.vr < -150) || p.zu == null || p.zu > w || !passtA(p, f)) return null;
    const an = now + (p.d / (Math.max(p.gs, 120) * 1.852 / 60) + 2) * ZU_M, off = Math.min(Math.abs(an - T(f)), Math.abs(an - pT(f))) / ZU_M; return off < grenze ? off : null;
  };
  // Start am richtigen Flughafen selbst gesehen: Dann genügt schon der Beginn des Sinkflugs auf Innsbruck. Wer weiter nach Süden will, ist hier noch viel höher
  const sinkt = p => p.vr < -300 && p.alt < 16000 + p.d * 130, vonDort = (p, f) => eigen[p.hex] && eigen[p.hex].ap === ort(f) && distKm(...ll(f), p.lat, p.lon) > 150;
  eindeutig(offenA(), 'arr', 'sel', (p, f) => sinkt(p) && vonDort(p, f) ? imAnflug(230, 36000, 25, 60)(p, f) : null, 99);
  // Geschätzt wird nur noch, wer schon tief im Inntal auf unsere Bahn zufliegt: Der landet hier, offen ist nur noch die Flugnummer
  eindeutig(offenA(), 'arr', 'est', imAnflug(35, 10500, 35, 60), 99);
  // Die Tafel meldet die Landung, und genau ein passender Flieger ist da vor der Bahn verschwunden oder ausgerollt
  eindeutig(A.filter(f => !zuWeg(f) && /gelandet\s*\d/i.test(f.info || '') && !m[zuId('A', f)]), 'arr', 'est', (p, f) => {
    if (p.d > 8 || !p.ground && (p.alt > 4500 || p.vr > 200) || !passtA(p, f)) return null; const off = Math.abs(p.at * 1000 + (p.ground ? 0 : p.d / 4.4 * ZU_M) - T(f)) / ZU_M; return off < 6 ? off : null;
  }, 5);
  for (const f of A) {                                                                    // Landung: Tafel, am Boden gesehen, oder Signal kurz vor der Bahn abgerissen
    const o = m[zuId('A', f)]; if (!o) continue; const g = /gelandet\s*(\d{1,2}:\d{2})/i.exec(f.info || ''), p = by.get(o.hex);
    if (g) {                                                                              // Tafel sagt gelandet: war dieses Flugzeug da überhaupt in der Nähe?
      const L = V(g[1]) / 1000; if (!o.land && p && !p.ground && Math.abs(L - p.at) < 1500 && p.d > 40 + Math.max(0, L - p.at) * 0.25) { raus(zuId('A', f), p.hex, 'war zur Landung woanders:', 1); continue; }
      o.land = Math.round(L); o.lq = 'Tafel'; continue;
    } if (!p || o.lq === 'Tafel') continue;
    if (o.lq === 'Signal' && !p.ground && p.age < 40 && p.at > o.land + 20 && p.at < o.land + 480) { delete o.land; delete o.lq; sag(zuId('A', f) + ' doch noch in der Luft'); }
    if (o.land) continue;
    if (o.how === 'kn' && !o.fest && !p.ground) { const e = laut(f); if (e && e.hex === p.hex) { o.fest = 1; sag(zuId('A', f) + ' bestätigt: laut planedata.io in ' + e.ap + ' gestartet, unterwegs nach Innsbruck'); } }
    // Ein bekanntes Rufzeichen allein beweist nichts. Fest ist es erst mit einem zweiten Beleg: am Abflughafen gestartet, als die Tafel dort es sagte, und auf Kurs zu uns, oder schon im Sinkflug auf Innsbruck
    if (o.how === 'kn' && !o.fest && !p.ground && p.age < 90 && p.zu != null && p.zu < 35) { const l = ll(f), weg = l ? distKm(l[0], l[1], p.lat, p.lon) : 0; if (abflug(f) && zumStart(p, f) && weg > 80 || p.d < 150 && p.vr < -300) { o.fest = 1; sag(zuId('A', f) + ' bestätigt: ' + (p.d < 150 ? 'im Sinkflug auf Innsbruck' : 'Startzeit und Kurs passen')); } }
    if (p.ground && p.d < 8) { o.land = Math.round(p.at); o.lq = 'Boden'; }
    else if (!p.ground && p.age > 45 && p.d < 8 && p.alt < 4500 && !(p.vr > 200)) { const l = p.at + p.d / (Math.max(p.gs || 0, 90) * 1.852 / 3600); if (l * 1000 <= now) { o.land = Math.round(l); o.lq = 'Signal'; } }
    if (o.land) sag(zuId('A', f) + ' gelandet (' + o.lq + ')');
  }
  // Rollt er? Es zählt nur echte Bewegung: über 40 m von dort weg, wo er stand, oder mindestens 4 Knoten. Gemerkt wird, wann er sich zuletzt bewegt hat (o.fahrt).
  // So bleibt es in der App bei „rollt“, auch wenn das Bodensignal zwischendurch weg ist. Das Hereinrollen nach einer Landung zählt nicht (12 Minuten)
  const rollen = (o, p, ab) => {
    if (!p || !p.ground || p.at < ab || o.st && p.at <= o.st[2]) return; const l = ((trk[o.hex] || {}).p || []).filter(q => q[3] > 0).pop(); if (l && p.at < l[2] + 720) return;
    if (p.gs >= 4 || o.st && distKm(o.st[0], o.st[1], p.lat, p.lon) > 0.04) { o.fahrt = Math.round(p.at); o.st = null; } if (!o.st) o.st = [p.lat, p.lon, p.at]; else o.st[2] = p.at;
  };
  for (const f of A) { const o = m[zuId('A', f)], p = o && by.get(o.hex); if (p && !o.land && p.d > 15 && OBS_APT[apVon(f)]) rollen(o, p, abGeschaetzt(b, f) / 1000 - 600); }
  // ----- Abflüge -----
  const paar = zuPaare(b, pT);
  for (const f of D) {
    const id = zuId('D', f), k = flugKey(f.flights[0]); if (zuWeg(f)) { delete m[id]; continue; } let o = m[id], p;
    const u = paar.get(f), a = u && u.sicher ? m[zuId('A', u.a)] : null; if (o && o.weg) continue;
    if (a && a.land && a.hex) o = merk(id, a, 'uml');
    if (p = P.find(p => nummer(p, f) && okD(p, f))) o = merk(id, p, 'cs');
    if (!o && (p = P.find(p => p.kn && p.kn[0] === 'D' && p.kn[4] === k && okD(p, f)))) o = merk(id, p, 'kn');
  }
  const offenD = () => D.filter(f => !zuWeg(f) && !m[zuId('D', f)]);
  eindeutig(offenD(), 'dep', 'kn', (p, f) => p.kn && p.kn[0] === 'D' && !p.kn[4] && icao(f).includes(p.cs.slice(0, 3)) && (ort(f) ? p.kn[2] === ort(f) : p.kn[2]) && !p.ground && okD(p, f) ? Math.abs(start(p) - T(f)) / ZU_M : null, 20);
  eindeutig(offenD(), 'dep', 'est', (p, f) => { const s = /(gestartet|abgeflogen)\s*(\d{1,2}:\d{2})/i.exec(f.info || ''); if (!s || p.ground || p.d < 3 || p.d > 200 || p.gs < 120 || p.vr < -300 || p.zu == null || p.zu < 110 || p.kn && p.kn[2] && ort(f) && p.kn[2] !== ort(f) || !icao(f).includes((p.cs || '').slice(0, 3)) || !typ(p, f) || !okD(p, f)) return null; const off = Math.abs(p.at * 1000 - (p.d / 8 + 1) * ZU_M - V(s[2])) / ZU_M; return off < 6 ? off : null; }, 99);
  for (const f of D) {
    const o = m[zuId('D', f)]; if (!o) continue; const s = /(?:gestartet|abgeflogen)\s*(\d{1,2}:\d{2})/i.exec(f.info || ''), p = by.get(o.hex), u = paar.get(f), a = u && m[zuId('A', u.a)], gel = a && a.hex === o.hex && a.land || 0;
    if (!o.weg && p && p.d < 15) rollen(o, p, gel + 720);
    if (s) { o.weg = Math.round(V(s[1]) / 1000); o.wq = 'Tafel'; }
    else if (!o.weg && p && !p.ground && p.gs > 80 && p.at > gel + 480 && T(f) - now < 25 * ZU_M && !(p.zu != null && p.d > 8 && p.zu < 70)) { o.weg = Math.round(p.at - p.d / 8 * 60); o.wq = 'Radar'; sag(zuId('D', f) + ' gestartet (Radar)'); }
    if (p && p.cs && o.weg) o.cs = p.cs; if (o.weg && !o.ziel && p && p.d > 15) {                                              // am Ziel gelandet: am Boden gesehen, oder Signal knapp vor der Bahn abgerissen
      const l = ll(f), dz = l ? distKm(l[0], l[1], p.lat, p.lon) : 1e9, an = p.at + dz / (Math.max(p.gs || 0, 90) * 1.852 / 3600);
      if (p.ground) o.ziel = Math.round(p.at); else if (dz < 15 && p.alt < 4500 && p.age > 60 && !(p.vr > 200) && an * 1000 <= now) o.ziel = Math.round(an);
      if (o.ziel) sag(zuId('D', f) + ' am Ziel' + (p.ground ? '' : ' (Signal)'));
    }
  }
  return z;
}
// Echte Zeiten der Partnerflughäfen zu den Flügen der Tafel: „arr:…“ → Start dort, „dep:…“ → Landung dort, [Sekunden, 1 = nur am Gate]
// Zeiten in der Zukunft sind Vorhersagen und zählen nicht. Pushback: bis zum Abheben vergehen etwa 12 Minuten.
function partnerZeiten(b, snap, now, bound) {
  const out = {}, da = t => t && Date.parse(t) <= now + 60000 ? Date.parse(t) : null; if (!b || !b.day || !snap) return out;
  const finde = (f, L, t, passt) => { for (const n of f.flights || []) { const k = flugKey(n), e = k && (L || []).find(x => x.key === k && (x.ap !== 'AMS' || x.src) && da(x[t]) && passt(x, da(x[t]))); if (e) return e; } return null; };
  for (const f of b.arrivals || []) { const e = finde(f, snap.flights, 'dep', (x, t) => wien(t).slice(0, 10) === b.day); const v = !e && bound && bound[flugKey(f.flights[0]) + '@' + b.day]; if (e) out[zuId('A', f)] = [Math.round(da(e.dep) / 1000) + (e.depKind === 'Pushback' ? 720 : 0)]; else if (v && v.start) out[zuId('A', f)] = [Math.round(v.t / 1000)]; }
  for (const f of b.departures || []) { const m = /(\d{1,2}:\d{2})/.exec(f.info || ''), T = viennaMs(b.day, m ? m[1] : f.time), e = finde(f, snap.arrivals, 'land', x => { const v = Date.parse(x.sched) - T; return v > -40 * 60000 && v < 6 * 3600e3; }); if (e) out[zuId('D', f)] = [Math.round(da(e.land) / 1000), ...(e.kind === 'Gate' ? [1] : [])]; }
  return out;
}
// Kurzfassung für die App: f = je Flug Flugzeug, Landung, Start; p = welchen Flug ein Flugzeug gerade fliegt; u = Abflug → Ankunft mit demselben Flugzeug (nur wenn sicher)
function zuAus(z, now, b) {
  if (!z) return null; const f = {}, p = {}, s = now / 1000;
  for (const [id, o] of Object.entries(z.m)) {
    const r = { ...o }; delete r.t; delete r.dm; delete r.st; delete r.tief; f[id] = r; if (!o.hex) continue;
    const alt = p[o.hex], w = id[0] === 'd' ? (o.ziel && s - o.ziel > 300 ? 0 : o.weg ? 3 : 1) : o.land ? (s - o.land < 300 ? 1.5 : 0) : 2; if (w && (!alt || w > alt[1])) p[o.hex] = [id, w];
  }
  const u = b && b.day ? Object.fromEntries([...zuPaare(b, x => viennaMs(b.day, x.time), true)].filter(([, x]) => x.sicher).map(([d, x]) => [zuId('D', d), zuId('A', x.a)])) : {};
  return { day: z.day, f, p: Object.fromEntries(Object.entries(p).map(([h, v]) => [h, v[0]])), u };
}

// planedata.io: wer ist gerade nach Innsbruck unterwegs, und wo wurde er am Boden oder beim Abheben gesehen? Freie Schnittstelle ohne Schlüssel, für nicht kommerzielle Zwecke ausdrücklich erlaubt
// (planedata.io/terms, Nennung „Data: planedata.io“). Erlaubt sind 120 Abfragen je Minute, gebraucht wird eine alle anderthalb Minuten. Es zählt nur, wessen Start dort wirklich beobachtet wurde
function pdLesen(j, now) {
  return ((j && j.arrivals) || []).filter(a => a && a.icao24 && a.callsign && a.status === 'active' && a.origin && /^(ground|climb)$/.test(a.origin.how) && a.destination && a.destination.iata === APT.iata && a.takeoff_at > now / 1000 - 12 * 3600 && a.eta)
    .map(a => ({ hex: String(a.icao24).toLowerCase(), cs: String(a.callsign).trim(), reg: a.reg || '', ap: a.origin.iata || '', ic: a.origin.icao || '', ab: Math.round(a.takeoff_at), eta: Math.round(a.eta), n: a.destination.seen || 1 }));
}
const regForms = x => /^N\d/.test(x) ? [x] : [x.replace(/^([DGFI]|[A-Z0-9]{2})/, '$1-'), x];   // Kennzeichen mit und ohne Bindestrich abfragen
function csKeys(log) {   // mitgeschriebene Landungen/Starts: Rufzeichen → Flugnummer, nur wenn eindeutig. Ein Tag genügt: damit wird ein Flieger schon ab dem Einschalten des Transponders gezeigt, beim Start bestätigt oder ersetzt ihn die Startliste
  const m = new Map();
  for (const [key, L] of Object.entries(log || {})) for (const x of L) { const o = m.get(x[1]) || m.set(x[1], {}).get(x[1]), id = x[4] + key; o[id] = (o[id] || 0) + (x[7] === x[1] ? 2 : 1); }
  return new Map([...m].filter(([, o]) => Object.keys(o).length === 1 && Object.values(o)[0] >= 1).map(([cs, o]) => [cs, Object.keys(o)[0]]));
}
function tkWanted(board, csi, adb, snap, near, now, keys, zu, eigen, pd = []) {   // Eintrag: [A/D, ICAO, IATA, wie oft gesehen, Flugnummer falls bekannt]
  const cs = new Map(), regs = new Map(), al = f => { const m = /^([A-Z0-9]{2})\s/.exec((f.flights[0] || '') + ' '); return (m && CS_ICAO[m[1]]) || []; };
  for (const [k, kind] of [['arrivals', 'A'], ['departures', 'D']]) for (const f of (board && board[k]) || []) {
    const inf = f.info || '', m = /(\d{1,2}:\d{2})/.exec(inf), T = viennaMs(board.day, m ? m[1] : f.time), M = 60000;
    if (/annul|gestrichen|cancel/i.test(inf)) continue;
    if (kind === 'A' ? /gelandet/i.test(inf) ? now - T > 10 * M : now - T > 120 * M || T - now > 300 * M : /gestartet/i.test(inf) ? now - T > 240 * M : T - now > 60 * M || now - T > 180 * M) continue;
    const ap = PLACE_IATA[String(f.place || '').toLowerCase().trim()], ic = al(f), key = flugKey(f.flights[0]);
    for (const [c, o] of csi) if (o.k === kind && ic.includes(c.slice(0, 3)) && (!ap || o.ia === ap)) { const y = keys && keys.get(c); cs.set(c, [kind, o.ic, o.ia, o.n, y && y[0] === kind ? y.slice(1) : null]); }
    for (const [c, y] of keys || []) if (y[0] === kind && y.slice(1) === key) { const o = cs.get(c); cs.set(c, [kind, (o && o[1]) || '', (o && o[2]) || ap || '', (o && o[3]) || 0, key]); }   // dieses Rufzeichen flog die Flugnummer schon
    const x = Object.values(adb || {}).find(q => q.key === key && q.dir === kind && Math.abs(Date.parse(kind === 'A' ? q.sa : q.sd) - T) < 6 * 3600e3);
    if (x && x.cs) { const y = cs.get(x.cs); cs.set(x.cs, [kind, (y && y[1]) || '', x.ap, (y && y[3]) || 0, key]); }   // AeroDataBox nennt das Rufzeichen zur Flugnummer
    if (kind === 'A') { const s = ((snap && snap.flights) || []).find(q => q.key === key && q.reg && Math.abs(Date.parse(q.sched) - T) < 6 * 3600e3); if (s) regs.set(s.reg.replace(/-/g, ''), ['A', '', s.ap, 0, key]); }   // Kennzeichen vom Abflughafen
    if (kind === 'A') for (const e of pd) if (e.ap === ap && ic.includes(e.cs.slice(0, 3)) && !(cs.get(e.cs) || [])[3]) cs.set(e.cs, ['A', e.ic, e.ap, e.n, (cs.get(e.cs) || [])[4] || null]);   // laut planedata.io von dort hierher unterwegs
    for (const n of Object.values(near || {})) if (ic.includes(n.cs.slice(0, 3)) && !cs.has(n.cs)) cs.set(n.cs, null);   // im Anflug gesehen, Strecke noch unbekannt
  }
  for (const e of Object.values(eigen || {})) if (e.cs && now - e.t < 4 * 3600e3 && !cs.has(e.cs) && eigenZiel(board, e)) cs.set(e.cs, null);   // selbst gesehene Starts: Ziel noch offen
  // Schon zugeordnete Flugzeuge über ihr Kennzeichen weiterverfolgen, egal mit welchem Rufzeichen: Ankünfte bis zur Landung, danach denselben Flieger als Abflug
  if (zu && board && zu.day === board.day) for (const [k, kind] of [['arrivals', 'A'], ['departures', 'D']]) for (const f of board[k] || []) {
    const o = zu.m[zuId(kind, f)]; if (!o || !o.reg || o.land || o.ziel || kind === 'D' && now - viennaMs(board.day, f.time) > 300 * 60000) continue;
    regs.set(zuReg(o.reg), [kind, '', PLACE_IATA[String(f.place || '').toLowerCase().trim()] || '', 0, flugKey(f.flights[0]), 1]);
  }
  return { cs, regs };
}
// Passt ein gesehener Flieger zu dem, was gesucht wird? Rufzeichen mit Flugnummer geht vor, sonst das Kennzeichen
function knVon(w, a) { const k1 = w.cs.get(a.cs) || null, k2 = w.regs.get((a.reg || '').replace(/-/g, '')) || null; return k2 && !(k1 && k1[4]) && (k2[5] || !(a.ground === false && !k1)) ? (k2[5] && k1 && k1[3] ? [...k2.slice(0, 3), k1[3], ...k2.slice(4)] : k2) : k1; }
function tkPoint(tr, a, t) {   // Punkt anhängen, Geraden ausdünnen
  const p = [a.lat, a.lon, t, a.ground ? 0 : a.alt], P = tr.p, l = P[P.length - 1], v = P[P.length - 2];
  if (l && (t <= l[2] || distKm(l[0], l[1], p[0], p[1]) < (a.ground ? 0.05 : 0.3))) return;
  if (l && v && t - v[2] < 75 && !a.ground && adiffW(brg(v[0], v[1], l[0], l[1]), brg(l[0], l[1], p[0], p[1])) < 2 && Math.abs(p[3] - v[3]) < 2500) P[P.length - 1] = p; else P.push(p);
  if (P.length > 500) P.splice(1, 1);
}

// ---- Speicher des Trackers. Alles, was sich laufend ändert, liegt hier: 100.000 Schreibvorgänge am Tag sind frei (in Cloudflare KV nur 1.000) ----
class Lager {
  constructor(speicher) { this.s = speicher; this.m = {}; }
  get(k) { return this.m[k] || (this.m[k] = this.lade(k).catch(e => { delete this.m[k]; throw e; })); }   // alle bekommen dasselbe Objekt, auch wenn mehrere gleichzeitig fragen
  async lade(k) { return (await this.s.get(k)) || {}; }
  async put(k, v) { this.m[k] = Promise.resolve(v); await this.s.put(k, v); }
}

// ---- Tracker: verfolgt die Innsbruck-Flüge vom Einschalten des Transponders bis nach der Landung und zeichnet die Spur auf ----
// Läuft von selbst weiter, egal ob die App irgendwo offen ist (Wecker alle 15 s, wenn nichts zu tun ist alle 2 min).
const TAKT = 15000, RUNDE = 180000;
export class Tracker {
  constructor(state, env) {
    this.s = state; this.env = env; this.L = new Lager(state.storage); this.c = { csiAt: 0, n: 0, rundeAt: 0 };
    state.blockConcurrencyWhile(async () => { this.T = (await state.storage.get('tr')) || { t: {}, at: 0 }; });
  }
  async fetch(req) {
    const u = new URL(req.url), T = this.T, now = Date.now(), s = Math.floor(now / 1000);
    if (!(await this.s.storage.getAlarm()) || s - T.at > 600) await this.s.storage.setAlarm(now + 500);
    if (u.pathname === '/settings') return json(...await (req.method === 'POST' ? this.stelle(req) : [(await this.L.get('s')) || {}]));
    if (u.pathname === '/code') return json(...await this.code(await req.json().catch(() => ({})), (req.headers.get('Authorization') || '').replace(/^Bearer /, '')));
    if (u.pathname === '/tor') return json(await this.tor());
    if (u.pathname === '/plan') return json(await this.plan(now));
    if (u.pathname === '/push') return json(...await (req.method === 'POST' ? this.abo(await req.json().catch(() => ({}))) : this.pushSchluessel().then(v => [{ key: v.pub }])));
    if (u.pathname === '/suche') return json(this.suche(now, (await this.L.get('obs')).deps || {}));
    if (u.pathname === '/funk') return json(...await this.funk(req));
    if (u.pathname === '/fehler') { await this.fehler(await req.text()); return new Response(null, { status: 204, headers: CORS }); }
    const snap = await this.L.get('snap');
    if (u.pathname === '/stand') {
      const obs = await this.L.get('obs');
      return json({ jetzt: wien(now), stand: this.stand(snap), zuordnung: (T.z && T.z.log) || [], sicht: await this.L.get('sicht'), ersatz: await this.L.get('adb').then(a => ({ heute: a.day, abfragen: a.n, zuletzt: a.last && wien(a.last), rest: a.left, neu: a.reset && wien(a.reset), fehler: a.err, fluege: Object.fromEntries(Object.entries(a.flights || {}).filter(([, f]) => !PARTNER[f.ap]).map(([k, f]) => [k, [f.ap, f.st, f.dep, f.dk, f.land, f.hex, f.reg]])) })), starts: { eigen: obs.eigen || {}, bound: obs.bound || {}, deps: Object.fromEntries(Object.entries(obs.deps || {}).filter(([, v]) => v.ap !== 'AMS')), log: obs.log || [] }, zuhause: this.c.funk || null, gefragt: this.c.gefragt ? wien(this.c.gefragt) : null, woher: { ...(await this.L.get('woher')), ...(this.c.woher || {}) }, verzeichnis: await this.L.get('verz').then(v => ({ bis: v.bis, innsbruck: Object.keys(v.inn || {}).length, woanders: Object.values(v.weg || {}).join(' ').split(' ').length, geholt: v.t && wien(v.t), fehler: v.err })), rufzeichen: await this.L.get('cslog'), meldungen: await this.L.get('push').then(P => ({ geraete: Object.keys(P.a || {}).length, letzte: P.letzte || null, fehler: P.fehler || null })), fehler: await this.L.get('fehler') });
    }
    const full = u.searchParams.get('tr') === '1', zug = new Set(Object.values((T.z && T.z.m) || {}).map(o => o.hex)), trk = Object.values(T.t).filter(x => s - x.a.at < 1500 && (!x.a.ground || zug.has(x.a.hex) || distKm(x.a.lat, x.a.lon, APT.lat, APT.lon) < 15)).map(x => ({ ...x.a, kn: x.kn, ...(full ? { tr: x.p } : {}) }));
    return json({ at: T.at, trk, zu: zuAus(T.z, now, T.b), pt: partnerZeiten(T.b, snap, now, (await this.L.get('obs')).bound), b: T.b || null, stand: this.stand(snap) });
  }
  stand(snap) { const T = this.T; return { daheim: T.daheim || null, verfolgt: T.at, gesucht: T.w || 0, fehler: T.err || null, verbraucht: T.used || null, planedata: T.pd ? { um: Math.round(T.pd.t / 1000), n: T.pd.A.length, fehler: T.pd.err || null } : null, tafel: { um: Math.round((T.bAt || 0) / 1000), heute: T.bN || null, fehler: T.bErr || null, weg: (T.b && T.b.via) || null, github: T.gh || null }, partner: { um: snap.generated || 0, fehler: snap.errors || [] } }; }

  // ---- Einstellungen: lesen darf jeder, ändern nur, wer den Code kennt. Gespeichert ist nur ein Prüfwert des Codes, nie der Code selbst ----
  async pruefwert(salz, code) {
    const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
    return hexVon(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salz), iterations: 100000 }, k, 256));
  }
  // {code}: anmelden, beim allerersten Mal wird der Code damit festgelegt. {code, neu}: Code ändern, alle Geräte müssen sich neu anmelden
  async code(j, von) {
    const ok = x => typeof x === 'string' && x.length >= 4 && x.length <= 64, now = Date.now(); let z = await this.L.get('zugang');
    if (z.hash && await this.env.SETTINGS.get('code_zuruecksetzen')) { z = {}; await this.L.put('zugang', z); await this.env.SETTINGS.delete('code_zuruecksetzen'); }   // vergessen? Dieser Eintrag löscht ihn
    if (j.frage) return [{ gesetzt: !!z.hash }];
    if (j.gast !== undefined) {                                           // Gästecode festlegen, ändern oder mit '' abschalten. Alte Gäste sind damit draußen
      if (!z.hash || (von || '').length !== 64 || von !== z.schluessel) return [{ error: 'Code nötig' }, 401];
      if (j.gast === '') { delete z.gast; delete z.torG; } else if (typeof j.gast !== 'string' || j.gast.length < 6 || j.gast.length > 64) return [{ error: 'Der Gästecode braucht mindestens 6 Zeichen' }, 400];
      else { if (await this.pruefwert(z.salz, j.gast) === z.hash) return [{ error: 'Nimm für Gäste einen anderen Code als deinen eigenen' }, 400]; const salz = zufall(16); z.gast = { salz, hash: await this.pruefwert(salz, j.gast) }; z.torG = zufall(32); }
      await this.L.put('zugang', z); return [{ gast: !!z.gast }];
    }
    if (!ok(j.code)) return [{ error: 'Der Code braucht mindestens 4 Zeichen' }, 400];
    const setze = async c => { const salz = zufall(16); z = { ...(z.gast ? { gast: z.gast, torG: z.torG } : {}), salz, hash: await this.pruefwert(salz, c), schluessel: zufall(32), torA: zufall(32), seit: now }; await this.L.put('zugang', z); return [{ schluessel: z.schluessel }]; };
    if (!z.hash) return setze(j.code);
    z.falsch = (z.falsch || []).filter(t => now - t < 86400e3); if (z.falsch.filter(t => now - t < 15 * 60000).length >= 8 || z.falsch.length >= 60) return [{ error: 'Zu viele Versuche. In 15 Minuten geht es wieder.' }, 429];
    if (j.tor && z.gast && await this.pruefwert(z.gast.salz, j.code) === z.gast.hash) return [{ rolle: 'g' }];
    if (await this.pruefwert(z.salz, j.code) !== z.hash) { z.falsch.push(now); await this.L.put('zugang', z); return [{ error: 'Der Code stimmt nicht' }, 403]; }
    if (j.neu !== undefined) return ok(j.neu) ? setze(j.neu) : [{ error: 'Der neue Code braucht mindestens 4 Zeichen' }, 400];
    return [j.tor ? { rolle: 'a' } : { schluessel: z.schluessel }];
  }
  // Womit das Tor die Ausweise stempelt (nur intern): je Code ein eigenes Geheimnis. Ändert sich der Code, gilt kein alter Ausweis mehr
  async tor() { const z = await this.L.get('zugang'); if (z.hash && !z.torA) { z.torA = zufall(32); await this.L.put('zugang', z); } return z.hash ? { a: z.torA, g: z.torG || null, s: z.schluessel } : {}; }
  async stelle(req) {
    const z = await this.L.get('zugang'), s = (req.headers.get('Authorization') || '').replace(/^Bearer /, ''); if (!z.hash) return [{ error: 'Noch kein Code festgelegt' }, 428];
    if (s.length !== 64 || s !== z.schluessel) return [{ error: 'Code nötig' }, 401];
    const j = await req.json().catch(() => null), alt = await this.L.get('s'); if (!j) return [{ error: 'kein JSON' }, 400];
    if (alt.t && (j.basis || 0) < alt.t) return [{ error: 'Auf einem anderen Gerät geändert', stand: alt }, 409];   // nichts überschreiben, was dieses Gerät noch nicht kennt
    const neu = cleanSettings(j); neu.t = Date.now(); await this.L.put('s', neu); return [neu];
  }
  // ---- Welche Quelle sah einen Abflug zuerst? Getrennt für die bisherigen Netze und adsb.fi von zu Hause, ab der Landung davor. [Zeit der Position, Zeit des Empfangs, am Boden, Höhe ft] ----
  woher(hex, q, at, ground, a) {
    const z = this.T.z; if (!z || !z.m) return; const M = Object.entries(z.m), d = distKm(a.lat, a.lon, APT.lat, APT.lon), an = M.find(([k, v]) => k[0] === 'a' && v.hex === hex && (!v.land || at < v.land + 600));
    const e = an || d <= 45 && M.find(([k, v]) => k[0] === 'd' && v.hex === hex && !v.ziel); if (!e) return;   // Ankünfte: ab wann am Abflughafen gesehen, und wann hier am Boden (da)
    const W = this.c.woher || (this.c.woher = {}), k = z.day + ' ' + e[0], w = W[k] || (W[k] = {}), o = w[q] || (w[q] = { n: 0, erste: null, luft: null, zuletzt: 0 }); if (at <= o.zuletzt + 0.5) return;
    const p = [Math.round(at), Math.round(Date.now() / 1000), !!ground, ground ? 0 : a.alt]; o.n++; o.zuletzt = at; if (!o.erste) o.erste = p; if (!ground && !o.luft) o.luft = p; if (an) { if (ground && d < 15) o.da = o.da || p; else if (d < 45) o.tief = p; }
    if (p[1] - (this.c.woherT || 0) > 20 || o.n < 3) { this.c.woherT = p[1]; this.L.get('woher').then(alt => this.L.put('woher', Object.fromEntries(Object.entries({ ...alt, ...W }).slice(-120)))).catch(() => {}); }
  }
  // ---- Positionen rund um Innsbruck von zu Hause (scripts/opensky_messung.py fragt adsb.fi): dort hört eine Antenne direkt am Flughafen mit, auch beim Rollen und beim Start nach Westen ----
  // Was gefragt wird, bestimmt der Server (/suche), das Skript zu Hause führt es nur aus: Innsbruck alle 4 s rund um Start und Landung, die Abflughäfen unserer Ankünfte alle 30 s, bis der Flieger in der Luft gesehen wurde
  suche(now, deps) {
    const T = this.T, b = T.b, s = now / 1000, M = 60000, leer = { fragen: [], hex: [], cs: [], reg: [] }; if (!b || b.day !== wien(now).slice(0, 10)) return leer;
    const m = (T.z && T.z.day === b.day && T.z.m) || {}, w = this.c.w || { cs: new Map(), regs: new Map() }, zeit = f => { const x = /(\d{1,2}:\d{2})/.exec(f.info || ''); return viennaMs(b.day, x ? x[1] : f.time); };
    const ab = (b.departures || []).some(f => {
      const o = m[zuId('D', f)], i = f.info || '', t = zeit(f); if (!o || !o.hex || zuWeg(f)) return false; if (o.weg) return s < o.weg + 180; if (/gestar ?tet|abgeflogen/i.test(i)) return now < t + 15 * M;
      return now > t - 3 * M && now < t + 40 * M || /gate ?geschl/i.test(i) && now < t + 90 * M;
    }), an = (b.arrivals || []).some(f => {
      const o = m[zuId('A', f)], a = o && T.t[o.hex] && T.t[o.hex].a; if (!a || zuWeg(f)) return false; return o.land ? s < o.land + 120 : s - a.at < 600 && distKm(a.lat, a.lon, APT.lat, APT.lon) < 70;
    }), fern = new Map();
    for (const f of b.arrivals || []) {
      const ap = apVon(f), O = OBS_APT[ap], o = m[zuId('A', f)], a = o && T.t[o.hex] && T.t[o.hex].a; if (!O || zuWeg(f) || /gelandet/i.test(f.info || '') || o && o.land || a && !a.ground && s - a.at < 900) continue;   // schon in der Luft: ab hier verfolgen ihn die bisherigen Netze
      const D = deps[flugKey(f.flights[0]) + '@' + b.day], start = D && D.kind === 'Start' ? Date.parse(D.dep) : null, plan = abGeschaetzt(b, f), spaet = Math.max(0, zeit(f) - viennaMs(b.day, f.time));
      if (start ? now > start + 20 * M : now < plan - 50 * M || now > plan + spaet + 60 * M) continue; const q = Math.abs(now - (start || plan + spaet)); if (!(fern.get(ap) < q)) fern.set(ap, q);
    }
    const F = [...fern].sort((x, y) => x[1] - y[1]).slice(0, 8).map(([ap]) => ({ ort: ap, lat: OBS_APT[ap][0], lon: OBS_APT[ap][1], dist: 8, takt: 30, vergleich: 120 })); 
    // Immer nur ein Ort auf einmal: Zwei Abfragen kurz hintereinander lehnt adsb.fi ab, und dann ist zu Hause zehn Minuten Pause. Das Skript fragt alle 20 s neu nach, so lange bleibt es bei einem Ort.
    // Rund um Start und Landung ist Innsbruck dran, nur jedes vierte Mal ein Abflughafen
    this.c.gefragt = now; const runde = Math.floor(now / 20000), fragen = (ab || an) && !(F.length && runde % 4 === 3) ? [{ ort: APT.iata, lat: APT.lat, lon: APT.lon, dist: 20, takt: 4, vergleich: 20 }] : F.length ? [F[(ab || an ? Math.floor(runde / 4) : runde) % F.length]] : [];

    const will = L => [...L].filter(([, k]) => k && k[0] === 'A' && fern.has(k[2])).map(([x]) => x);
    return { fragen, netze: ['adsb.fi', 'adsb.lol'], hex: fragen.length ? [...new Set(Object.values(m).filter(o => !o.ziel).map(o => o.hex))] : [], cs: will(w.cs), reg: will(w.regs) };
  }
  // Nur mit Schlüssel, nur frische Meldungen. Rund um Innsbruck nur Flieger, die schon einem Flug zugeordnet sind, am Abflughafen auch die gesuchten Rufzeichen und Kennzeichen
  async funk(req) {
    const z = await this.L.get('zugang'), k = (req.headers.get('Authorization') || '').replace(/^Bearer /, ''); if (!z.hash || k.length !== 64 || k !== z.schluessel) return [{ error: 'Code nötig' }, 401];
    const j = await req.json().catch(() => null), T = this.T, s = Date.now() / 1000, H = new Set(Object.values((T.z && T.z.m) || {}).map(o => o.hex)); let n = 0; if (!j || !Array.isArray(j.ac)) return [{ error: 'kein JSON' }, 400];
    for (const raw of j.ac.slice(0, 60)) {
      const a = raw && slim(raw), at = num(raw && raw.at); if (!a || !a.hex || at == null || at > s + 5 || s - at > 60) continue;
      const kn = this.c.w ? knVon(this.c.w, a) : null, O = kn && kn[0] === 'A' && OBS_APT[kn[2]]; if (!(H.has(a.hex) && distKm(a.lat, a.lon, APT.lat, APT.lon) <= 45) && !(O && distKm(a.lat, a.lon, ...O) <= 35)) continue;
      this.woher(a.hex, j.netz === 'adsb.lol' ? 'zuhause lol' : 'zuhause', at, a.ground, a); const o = T.t[a.hex]; if (o && o.a && at < o.a.at + 1) continue; const alt = o && o.a, x = o || (T.t[a.hex] = { p: [], a: null, kn: null });
      if (alt && (alt.ground && at - alt.at > 1200 || a.cs && alt.cs && a.cs !== alt.cs)) x.p = [];   // neuer Flug, neue Spur
      x.a = { ...a, cs: a.cs || (alt && alt.cs) || '', reg: a.reg || (alt && alt.reg) || '', at }; for (const w of ['seen', 'desc', 'rt']) delete x.a[w]; if (O) x.kn = kn; tkPoint(x, x.a, at); n++;
    }
    if (j.netze && typeof j.netze === 'object') T.daheim = { t: Math.round(s), tag: wien(s * 1000).slice(0, 10), netze: Object.fromEntries(['adsb.fi', 'adsb.lol'].filter(k => j.netze[k]).map(k => { const q = j.netze[k], z = v => Math.max(0, Math.round(num(v) || 0)); return [k, { n: z(q.n), gut: z(q.gut), pause: z(q.pause), fehler: q.fehler ? String(q.fehler).slice(0, 40) : null, sperren: (Array.isArray(q.sperren) ? q.sperren : []).slice(-20).map(x => [z(x && x[0]), z(x && x[1]), z(x && x[2])]) }]; })) };   // wer hat wann gebremst?
    this.c.funk = { t: Math.round(s), n: ((this.c.funk || {}).n || 0) + n }; return [{ ok: true, n }];
  }
  // ---- Fehler, die auf einem Gerät passieren, kommen hier an (nur Text und Fassung, nichts über Gerät oder Person) ----
  async fehler(txt) {
    let j; try { j = JSON.parse(txt.slice(0, 2000)); } catch (e) { return; }
    const F = await this.L.get('fehler'), k = String(j.t || '').slice(0, 300), now = wien(Date.now()); if (!k) return;
    const o = F[k] || (F[k] = { n: 0, erst: now, v: '' }); if (o.n && now.slice(0, 16) === o.letzt) return;
    o.n++; o.letzt = now.slice(0, 16); o.v = String(j.v || '').slice(0, 20); o.wo = String(j.wo || '').slice(0, 200); o.f = String(j.f || '').slice(0, 20);
    const L = Object.entries(F).sort((a, b) => (b[1].letzt || '').localeCompare(a[1].letzt || '')); for (const [x] of L.slice(40)) delete F[x];
    await this.L.put('fehler', F);
  }

  // ---- Meldungen aufs Handy: Geräte an- und abmelden, zur richtigen Zeit schicken. Gespeichert ist nur die Zustelladresse des Browsers ----
  async pushSchluessel() {   // eigenes Schlüsselpaar des Servers, entsteht beim ersten Mal und bleibt
    const P = await this.L.get('push'); if (P.v) return P.v;
    const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']), v = { pub: b64u(await crypto.subtle.exportKey('raw', k.publicKey)), priv: await crypto.subtle.exportKey('jwk', k.privateKey) };
    if (!P.v) { P.v = v; await this.L.put('push', P); } return P.v;
  }
  async abo(j) {
    const x = aboPruefen(j), P = await this.L.get('push'), A = P.a || (P.a = {}), now = Date.now(); if (!x) return [{ error: 'Dieser Browser wird nicht unterstützt' }, 400];
    const id = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(x.e))).slice(0, 16), alt = A[id];
    if (j.aus) { delete A[id]; await this.L.put('push', P); return [{ ok: true }]; }
    if (!alt && Object.keys(A).length >= 40) return [{ error: 'Zu viele Geräte angemeldet' }, 429];
    A[id] = { ...x, seit: alt ? alt.seit : now, g: alt ? alt.g : {}, gd: alt ? alt.gd : '', f: 0, probe: alt ? alt.probe : 0 };
    if (j.test && now - (A[id].probe || 0) > 15000) { A[id].probe = now; await this.schicke(id, { t: 'Meldungen sind an', b: x.tag ? 'Bis heute um Mitternacht' : 'Jeden Tag', g: 'an' }); }
    await this.L.put('push', P); await this.s.storage.setAlarm(Date.now() + 500); return A[id] ? [{ ok: true }] : [{ error: 'Der Browser nimmt keine Meldungen an' }, 502];
  }
  async schicke(id, m) {   // true = zugestellt. Gibt es das Gerät nicht mehr, wird es vergessen
    const P = await this.L.get('push'), x = P.a[id], v = await this.pushSchluessel(); let e;
    try { const r = await pushSenden(x, x.wo ? { ...m, u: x.wo } : m, v); if (r.ok) { x.f = 0; P.letzte = wien(Date.now()); return true; } e = 'HTTP ' + r.status; if (r.status === 404 || r.status === 410) x.f = 99; } catch (q) { e = kurzFehler(q); }
    P.fehler = wien(Date.now()) + ' ' + e; if (++x.f > 30) delete P.a[id]; return false;
  }
  async regeln(now) {   // Check-in-Zeiten je Airline: dieselbe Datei wie in der App
    const c = this.c; if (c.regeln && now - c.regelnAt < 3600000) return c.regeln;
    const R = await ablage(this.env, 'rules.json', SEITE + '/Flugradar/rules.json?x=' + now).catch(() => null); if (R && R.default) { c.regeln = R; c.regelnAt = now; await this.L.put('regeln', R); }
    if (!c.regeln) { const alt = await this.L.get('regeln'); if (alt.default) { c.regeln = alt; c.regelnAt = now - 3300000; } } return c.regeln;
  }
  // Der Tag fertig gerechnet: Wer das abruft, muss nur noch anzeigen und nichts mehr über Airlines, Regeln oder Einstellungen wissen
  async plan(now) {
    const T = this.T, b = T.b, R = await this.regeln(now), heute = wien(now).slice(0, 10), z = ms => wien(ms).slice(11, 16), o = { tag: heute, stand: b ? b.fetched : null, hinweis: null, checkins: [] };
    if (!b || !R || b.day !== heute) { o.hinweis = 'Der Plan für heute kommt gleich'; return o; }
    const alt = now / 1000 - b.fetched, hr = wienStd(now); if (alt > 1200 && hr >= 5 && hr < 23) o.hinweis = 'Stand ' + z(b.fetched * 1000);
    const V = t => viennaMs(b.day, t), paar = new Map([...zuPaare(b, x => V(x.time))].filter(([, x]) => x.sicher).map(([d, x]) => [d, x.a]));
    o.checkins = checkins(b, R, (await this.L.get('s')).rules || {}).map(c => {
      const k = kommentar(c.f, paar.get(c.f), T, V, now); return { flug: flugKurz(c.f), code: PLACE_IATA[String(c.f.place || '').toLowerCase().trim()] || String(c.f.place || '').slice(0, 3).toUpperCase(), ort: c.f.place, ab: c.auf, bis: c.zu, abUhr: z(c.auf), bisUhr: z(c.zu), abflug: z(c.std), ...k };
    }).sort((x, y) => x.ab - y.ab || x.bis - y.bis); return o;
  }
  // Schickt, was jetzt fällig ist, und sagt, in wie vielen ms das Nächste ansteht
  async melden(now) {
    const P = await this.L.get('push'), d = wien(now).slice(0, 10), b = this.T.b, A = P.a || {}; let neu = false;
    for (const [id, x] of Object.entries(A)) { if (x.tag && x.tag < d) { delete A[id]; neu = true; } else if (x.gd !== d) { x.g = {}; x.gd = d; neu = true; } }
    const R = Object.keys(A).length && b && b.day === d ? await this.regeln(now) : null; if (!R) { if (neu) await this.L.put('push', P); return Infinity; }
    const E = meldungen(b, this.T, R, (await this.L.get('s')).rules || {}, now); let naechste = Infinity;
    await Promise.all(Object.entries(A).map(async ([id, x]) => {
      const dran = { auf: [], zu: [], land: [] };
      for (const e of E) {
        const von = e.k === 'auf' ? (x.auf ? e.t : null) : e.k === 'zu' ? (x.zu ? e.t - x.zu * 60000 : null) : !x.land ? null : x.land === 1 ? (e.da ? e.t : null) : e.da ? null : e.t - x.land * 60000;
        const ende = e.k === 'zu' || e.k === 'land' && !e.da ? e.t : e.t + (e.k === 'auf' ? 5 : 15) * 60000; if (von == null || x.g[e.id] || ende <= now || (e.k === 'auf' || e.da) && von < x.seit - 60000) continue;   // was vor dem Einschalten war, wird nicht nachgereicht
        if (von <= now) dran[e.k].push(e); else naechste = Math.min(naechste, von - now);
      }
      for (const [k, L] of Object.entries(dran)) if (L.length && A[id] && await this.schicke(id, meldText(k, L, now, x))) { for (const e of L) x.g[e.id] = 1; neu = true; } else if (L.length) neu = true;
    }));
    if (neu) await this.L.put('push', P); return naechste;
  }

  // ---- Flugtafel: eine Abfrage für alle Geräte, alle 2 min, rund um Start und Landung jede Minute. Nachts nur nach Mitternacht, bis der neue Tag da ist ----
  async tafel(now) {
    const T = this.T, hr = wienStd(now), nacht = hr < 5 || hr >= 23; if (nacht && (hr >= 23 || T.b && T.b.day === wien(now).slice(0, 10))) return;
    const bald = b => ['arrivals', 'departures'].some(k => (b[k] || []).some(f => { if (/gelandet|gestartet|annul|gestrichen|cancel/i.test(f.info || '')) return false; const m = /(\d{1,2}:\d{2})/.exec(f.info || ''), t = viennaMs(b.day, m ? m[1] : f.time); return Math.abs(t - now) < 10 * 60000 || t < now && now - t < 90 * 60000; }));
    if (now - (T.bAt || 0) < (nacht ? 290000 : T.b && T.b.day && bald(T.b) ? 55000 : 115000)) return;
    T.bAt = now; const e = [], b = await board(e, this.env), d = wien(now).slice(0, 10); T.bErr = e[0] || null; T.bN = { d, n: (T.bN && T.bN.d === d ? T.bN.n : 0) + 1 };
    if (b && (b.arrivals.length || b.departures.length)) T.b = ausFlugplan(b, await this.flugplan(now), T.z, now); else if (now / 1000 - ((T.b && T.b.fetched) || 0) > 360) await this.tafelErsatz(now);
  }
  async flugplan(now) { const c = this.c; if (now - (c.planAt || 0) > 3600000) { c.planAt = now; c.plan = await ablage(this.env, 'flugplan.json').catch(() => null) || c.plan; } return c.plan; }
  // Der Flughafen antwortet uns nicht: GitHub liest seine öffentliche Seite und legt den Stand auf unsere Website
  async tafelErsatz(now) {
    const T = this.T; if (now - (this.c.ghAt || 0) > 290000) { this.c.ghAt = now; T.gh = wien(now).slice(5, 16) + ' ' + await githubStart(this.env).catch(kurzFehler); }
    const g = (await ablage(this.env, 'data/state.json', SEITE + '/Flugradar/data/state.json?x=' + now)).board; if (g && (g.fetched || 0) > ((T.b && T.b.fetched) || 0)) T.b = ausFlugplan({ ...g, via: 'github' }, await this.flugplan(now), T.z, now);
  }

  // ---- Alle 3 Minuten: Partnerflughäfen, Startbeobachtung, Rufzeichen, AeroDataBox. Von 1 bis 5 Uhr Pause ----
  async runde() {
    const hr = wienStd(Date.now()), b = this.T.b; if (hr >= 1 && hr < 5) return;
    const obs = await this.L.get('obs'), snap = await partnerHolen(this.env, this.L, b); fidsDazu(snap, obs, b); await this.L.put('snap', snap);
    await startsBeobachten(obs, snap, (await this.L.get('verz')).weg, this.T.t); await eigeneStarts(obs, b, this.T.z).then(() => startsErkennen(this.env, this.L, obs, b, this.T.z, this.T.t, snap)).then(() => { fidsDazu(snap, obs, b); return this.L.put('snap', snap); }).catch(e => { obs.err = kurzFehler(e); }); await rufzeichenMerken(this.L, obs, b).catch(e => { obs.err = kurzFehler(e); }); await this.L.put('obs', obs);
    await adbTick(this.env, this.L); if (await csiUpdate(this.L) | await verzHolen(this.L, this.env)) this.c.csiAt = 0;
    await this.s.storage.setAlarm(Date.now() + 500);   // Neues gleich verwenden
  }

  async alarm() {
    let next = 60000; const T = this.T;
    try { next = await this.tick(); } catch (e) { T.err = kurzFehler(e); console.error('tick', e.stack || e); }
    next = Math.min(next, Math.max(1000, await this.melden(Date.now()).catch(e => { console.error('melden', e.stack || e); return Infinity; })));
    const now = Date.now(), c = this.c;
    if (now - c.rundeAt > RUNDE && !(c.rundeLauf && now - c.rundeAt < 600000)) { c.rundeAt = now; c.rundeLauf = this.runde().catch(e => console.error('runde', e.stack || e)).finally(() => { c.rundeLauf = null; }); this.s.waitUntil(c.rundeLauf); }   // läuft nebenher, die Verfolgung wartet nicht darauf
    await this.s.storage.setAlarm(Date.now() + next);
  }
  async tick() {
    const env = this.env, T = this.T, now = Date.now(), c = this.c, s = now / 1000; FIA.key = (env.FLYITALY_KEY || '').trim();
    if (!FIA.key) return 600000;
    await this.tafel(now).catch(e => { T.bErr = kurzFehler(e); });
    const board = T.b, obs = await this.L.get('obs'), snap = await this.L.get('snap'), adb = (await this.L.get('adb')).flights;
    const pd = await this.planedata(now, board);
    if (!c.csi || now - c.csiAt > 600000) { c.csi = csiMap(await this.L.get('csi'), await this.L.get('verz')); c.keys = csKeys(await this.L.get('cslog')); c.csiAt = now; }
    const w = board && board.day ? tkWanted(board, c.csi, adb, snap, obs.near, now, c.keys, T.z, obs.eigen, pd) : { cs: new Map(), regs: new Map() };
    for (const x of Object.values(T.t)) if (x.a.cs && s - x.a.at < 1200 && !w.cs.has(x.a.cs)) w.cs.set(x.a.cs, x.kn);
    T.w = w.cs.size + w.regs.size; c.w = w;
    for (const [h, x] of Object.entries(T.t)) if (s - x.a.at > 1500) delete T.t[h];
    const fertig = async () => { T.z = zuordnen(T.z, { board, trk: T.t, bound: obs.bound, eigen: obs.eigen, snap, adb, now, pd }); T.at = Math.floor(s); await this.s.storage.put('tr', T); };
    if (!T.w) { T.err = null; await fertig(); return 120000; }
    const L = [...w.cs.keys()].sort((a, b) => ((w.cs.get(b) || [])[3] || 0) - ((w.cs.get(a) || [])[3] || 0)).slice(0, 150), jobs = [];
    for (let i = 0; i < L.length; i += 50) jobs.push('callsign/' + L.slice(i, i + 50).join(','));
    if (w.regs.size && c.n++ % 2 === 0) jobs.push('reg/' + [...w.regs.keys()].slice(0, 25).flatMap(regForms).join(','));
    let err = null;
    await Promise.all(jobs.map(async j => {
      const r = await fetch('https://api.flyitalyadsb.com/v2/' + j + ',?fields=light', { headers: { 'X-Api-Key': FIA.key, 'User-Agent': UA }, signal: AbortSignal.timeout(8000) }).catch(e => { err = kurzFehler(e); return null; });
      if (!r || r.status === 404) return; if (!r.ok) { err = 'HTTP ' + r.status; return; }
      T.used = +r.headers.get('x-fia-used-month') || T.used;
      const J = await r.json(), at0 = tSec(num(J.now) || now);
      for (const raw of J.ac || []) {
        const a = slim(raw); if (!a || !a.hex) continue;
        const at = at0 - (a.seen || 0); if (at0 - at > 300) continue; this.woher(a.hex, 'bisher', at, a.ground, a);
        const kn = knVon(w, a), o = T.t[a.hex];
        if (o && o.a.cs !== a.cs && a.cs && o.a.cs && at - o.a.at > 0) delete T.t[a.hex];   // neues Rufzeichen: neuer Flug, neue Spur
        const x = T.t[a.hex] || (T.t[a.hex] = { p: [], a: null, kn }); if (x.a && at < x.a.at) continue;
        delete a.seen; delete a.desc; x.a = { ...a, at }; x.kn = kn || x.kn; tkPoint(x, a, at);
      }
    }));
    // Im Inntal reißt das eine Netz oft ab: nahe Flieger ohne frisches Signal beim zweiten Netz nachfragen, höchstens alle 28 s
    const still = Object.values(T.t).filter(x => x.a && !x.a.ground && x.kn && s - x.a.at > 25 && s - x.a.at < 600 && distKm(x.a.lat, x.a.lon, APT.lat, APT.lon) < 75).slice(0, 4);
    if (still.length && now - (c.lolAt || 0) > 28000 && !(c.funk && s - c.funk.t < 60)) {   // nur wenn die Station zu Hause gerade nichts liefert
      c.lolAt = now;
      for (const q of await hexList(still.map(x => x.a.hex))) { const x = T.t[q.hex], at = s - (q.seen || 0); if (!x || at < x.a.at + 3 || q.cs && x.a.cs && q.cs !== x.a.cs) continue; const a = { ...q }; delete a.seen; delete a.desc; delete a.rt; x.a = { ...x.a, ...a, at }; tkPoint(x, a, at); }
    }
    const wache = await this.startwache(board, now, s);
    await this.sichten(now); T.err = err; await fertig();
    return err === 'HTTP 429' ? 60000 : wache ? 12500 : TAKT * Math.max(1, Math.ceil(jobs.length / 2));
  }
  async planedata(now, b) {
    const P = this.T.pd || (this.T.pd = { t: 0, v: 0, A: [] });
    const lohnt = ((b && b.day && b.arrivals) || []).some(f => { const x = viennaMs(b.day, f.time) - now; return !zuWeg(f) && !/gelandet/i.test(f.info || '') && x < 4 * 3600e3 && x > -3 * 3600e3; });
    if (lohnt && now - P.v > (P.err ? 600000 : 90000)) {
      P.v = now; try { P.A = pdLesen(await holeJson('https://planedata.io/api/airports/INN/board'), now); P.t = now; P.err = null; } catch (e) { P.err = kurzFehler(e); }
    }
    return now - P.t < 600000 ? P.A : [];
  }
  // Steht ein Flieger vor dem Start, wird alle 12 s direkt die Umgebung der Bahn abgefragt. Beim Abheben kommt oft genau eine Position durch, noch ohne Rufzeichen, dann ist er fast zwei Minuten im Funkloch (Manchester am 23.12.: 11:50:09 und erst wieder 11:51:50)
  async startwache(board, now, s) {
    const T = this.T, m = (T.z && board && T.z.day === board.day && T.z.m) || {}, H = new Set();
    for (const f of (board && board.departures) || []) {
      const o = m[zuId('D', f)], i = f.info || ''; if (!o || !o.hex || o.ziel || zuWeg(f)) continue;
      // Meldet die Tafel den Start, bevor ihn das Radar sieht (OS 106 am 23.12.: 80 s vorher), wird weiter gesucht, bis er mit Rufzeichen da ist
      const da = T.t[o.hex] && T.t[o.hex].a; if (o.weg || /gestar ?tet|abgeflogen/i.test(i)) { if (!(da && !da.ground && da.cs && s - da.at < 40) && !(o.weg && s - o.weg > 900)) H.add(o.hex); continue; }
      const x = /(\d{1,2}:\d{2})/.exec(i), t = viennaMs(board.day, x ? x[1] : f.time);
      if (now > t - (/gate ?geschl|letzter/i.test(i) ? 20 : 3) * 60000 && now < t + 120 * 60000) H.add(o.hex);
    }
    if (!H.size) return false;
    const j = await getJSON('https://api.adsb.lol/v2/point/' + APT.lat + '/' + APT.lon + '/15').catch(() => null); if (!j) return true;
    for (const raw of j.ac || []) {
      const a = slim(raw); if (!a || !H.has(a.hex)) continue; const at = s - (a.seen || 0), o = T.t[a.hex]; this.woher(a.hex, 'bisher', at, a.ground, a); if (o && o.a && at < o.a.at + 2) continue;
      const x = o || (T.t[a.hex] = { p: [], a: null, kn: null }), b = { ...a, cs: a.cs || (o && o.a && o.a.cs) || '', reg: a.reg || (o && o.a && o.a.reg) || '' }; delete b.seen; delete b.desc; delete b.rt; if (!a.ground && a.gs > 80 && o && o.a && at - o.a.at > 480) x.p = [];   // neuer Flug, neue Spur
      x.a = { ...b, at }; tkPoint(x, x.a, at);
    }
    return true;
  }
  // Mitschreiben, wann ein Flieger rund um Innsbruck auftaucht, abhebt oder aufsetzt (Vergleich mit OpenSky, scripts/opensky_messung.py):
  // [Zeit der Position, Kennung, Rufzeichen, am Boden, Höhe m, km, Zeit des Empfangs]
  async sichten(now) {
    const Z = this.c.sicht || (this.c.sicht = {}), neu = [];
    for (const [hex, { a }] of Object.entries(this.T.t)) {
      const d = distKm(a.lat, a.lon, APT.lat, APT.lon), z = Z[hex]; if (d > 40 || z && a.at <= z[0]) continue;
      if (!z || a.at - z[0] > 300 || z[1] !== a.ground) neu.push([Math.round(a.at), hex, a.cs, a.ground, Math.round((a.alt || 0) * 0.3048), Math.round(d * 10) / 10, Math.round(now / 1000)]);
      Z[hex] = [a.at, a.ground];
    }
    if (neu.length) { const S = await this.L.get('sicht'); S.L = (S.L || []).concat(neu).slice(-400); await this.L.put('sicht', S); }
  }
}
// ---- Web Push (RFC 8291 und 8292): verschlüsselt für genau diesen Browser, zugestellt vom Dienst des Browsers (Chrome: Google). Kein Konto nötig ----
const PUSH_ZIEL = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), unb64 = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const bytes = (...L) => { const A = L.map(x => typeof x === 'string' ? new TextEncoder().encode(x) : new Uint8Array(x)), o = new Uint8Array(A.reduce((n, a) => n + a.length, 0)); let i = 0; for (const a of A) { o.set(a, i); i += a.length; } return o; };
function aboPruefen(j) {   // nur bekannte Zustelldienste, nur Schlüssel in der richtigen Länge
  try {
    const a = j.abo, u = new URL(a.endpoint), n = (v, L) => (L.includes(v) ? v : 0); if (u.protocol !== 'https:' || u.port || !PUSH_ZIEL.test(u.hostname) || a.endpoint.length > 1000) return null;
    if (unb64(a.keys.p256dh).length !== 65 || unb64(a.keys.auth).length !== 16) return null;
    return { e: a.endpoint, k: a.keys.p256dh, s: a.keys.auth, auf: j.auf ? 1 : 0, zu: n(j.zu, [5, 10, 15, 20]), land: n(j.land, [1, 5, 10, 15]), tag: /^\d{4}-\d{2}-\d{2}$/.test(j.tag) ? j.tag : '', wo: j.wo === 'gelb/' ? 'gelb/' : '' };
  } catch (e) { return null; }
}
async function pushPaket(x, text) {
  const K = { name: 'ECDH', namedCurve: 'P-256' }, S = crypto.subtle, ua = unb64(x.k), salz = crypto.getRandomValues(new Uint8Array(16)), eig = await S.generateKey(K, true, ['deriveBits']), pub = await S.exportKey('raw', eig.publicKey);
  const hkdf = async (salt, ikm, info, n) => S.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await S.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), n * 8);
  const ikm = await hkdf(unb64(x.s), await S.deriveBits({ name: 'ECDH', public: await S.importKey('raw', ua, K, false, []) }, eig.privateKey, 256), bytes('WebPush: info\0', ua, pub), 32);
  const cek = await hkdf(salz, ikm, bytes('Content-Encoding: aes128gcm\0'), 16), iv = await hkdf(salz, ikm, bytes('Content-Encoding: nonce\0'), 12);
  const inhalt = await S.encrypt({ name: 'AES-GCM', iv }, await S.importKey('raw', cek, 'AES-GCM', false, ['encrypt']), bytes(text, [2]));
  return bytes(salz, [0, 0, 16, 0, 65], pub, inhalt);
}
async function pushSenden(x, m, v) {
  const kopf = b64u(bytes('{"typ":"JWT","alg":"ES256"}')) + '.' + b64u(bytes(JSON.stringify({ aud: new URL(x.e).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SEITE + '/Flugradar/' })));
  const K = { name: 'ECDSA', namedCurve: 'P-256' }, sig = b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, await crypto.subtle.importKey('jwk', v.priv, K, false, ['sign']), bytes(kopf)));
  return fetch(x.e, { method: 'POST', body: await pushPaket(x, JSON.stringify(m)), headers: { 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '900', Urgency: 'high', Authorization: `vapid t=${kopf}.${sig}, k=${v.pub}` }, signal: AbortSignal.timeout(8000) });
}
const flugKurz = f => String(f.flights[0] || '').replace(/\s0+(?=\d)/, ' ');   // „OS 0677“ → „OS 677“, wie am Kofferanhänger
// Check-in-Zeiten aller Abflüge wie ciOf in der App: Einzelflug vor eigener Einstellung vor Airline vor Standard, nie vor dem Öffnen des Flughafens. Ausgeblendete Airlines fehlen
function checkins(b, R, S) {
  const V = z => viennaMs(b.day, z), L = [];
  for (const f of b.departures || []) {
    if (f.plan) continue;                                                 // fehlt auf der Tafel: fliegt leer weg, etwa beim ersten Umlauf der Saison
    const c = (/^([A-Z0-9]{2})\s/.exec(f.flights[0] || '') || [])[1] || ''; if ((S.hidden || []).includes(c) || (S.removed || {})[c] >= b.day) continue;
    const w = k => { for (const o of [(R.flights || {})[(f.flights[0] || '').replace(/\s+/g, ' ')], (S.airlines || {})[c], R.airlines[c], R.default]) if (o && o[k] != null) return o[k]; };
    const std = V(f.time); L.push({ f, id: zuId('D', f), std, auf: Math.max(std - w('open') * 60000, V(R.airportOpensAt)), zu: std - w('close') * 60000 });
  }
  return L;
}
// Der eine Satz neben einem Check-in: {text, art}. art: aus = gestrichen, spaet = Abflug verspätet, da = Flieger ist da, kommt = Flieger landet noch
function kommentar(f, a, T, V, now) {
  const inf = f.info || '', m = /gestar ?tet|abgeflogen/i.test(inf) ? null : /()(\d{1,2}:\d{2})/.exec(inf), uhr = ms => wien(ms).slice(11, 16); if (zuWeg(f)) return { text: 'gestrichen', art: 'aus' };
  if (m && V(m[2]) - V(f.time) >= 60000) return { text: 'Abflug ' + uhr(V(m[2])), art: 'spaet' }; if (/verspätet|delayed/i.test(inf)) return { text: 'verspätet', art: 'spaet' };
  if (!a) return { text: '', art: '' }; if (zuWeg(a)) return { text: 'Flieger gestrichen', art: 'aus' };
  const l = landung(a, T, V, now); if (l && l.da) return { text: 'Flieger da', art: 'da' }; const t = l ? l.t : V(a.time); return t < now - 60000 ? { text: 'noch nicht da', art: 'kommt' } : { text: 'landet ' + uhr(t), art: 'kommt' };
}
// Alles, was heute eine Meldung wert ist: {k: auf | zu | land, id, t: Zeitpunkt, f: Flug, ...}
function meldungen(b, T, R, S, now) {
  const E = [], V = z => viennaMs(b.day, z), ci = new Map();
  for (const { f, id, auf, zu } of checkins(b, R, S)) { ci.set(id, zu); if (!zuWeg(f)) E.push({ k: 'auf', id: 'auf:' + id, t: auf, zu, f }, { k: 'zu', id: 'zu:' + id, t: zu, f }); }
  const paar = new Map([...zuPaare(b, x => V(x.time))].filter(([, x]) => x.sicher).map(([d, x]) => [x.a, d]));
  for (const f of b.arrivals || []) {
    if (zuWeg(f)) continue; const d = paar.get(f), id = zuId('A', f), l = landung(f, T, V, now); if (l) E.push({ k: 'land', id: (l.da ? 'da:' : 'land:') + id, ...l, f, ...(d ? { d, zu: ci.get(zuId('D', d)) } : {}) });
  }
  return E;
}
// Landung {t, da}: laut Tafel oder Signal gelandet, sonst Tafelzeit und Schätzung aus Strecke und Tempo wie arrEta in der App. Ohne Signal und ohne Meldung der Tafel: nichts
function landung(f, T, V, now) {
  const inf = f.info || '', z = /(\d{1,2}:\d{2})/.exec(inf), o = T.z && T.z.m[zuId('A', f)], a = o && (T.t[o.hex] || {}).a; if (o && o.aus && !o.land && !/gelandet/i.test(inf)) return null;   // weicht aus: keine Landung ankündigen
  if (o && o.land) return { t: o.land * 1000, da: true }; if (/gelandet/i.test(inf)) return z ? { t: V(z[1]), da: true } : null;
  const t = V(z ? z[1] : f.time); if (!a || a.ground || now / 1000 - a.at > 300) return z ? { t, da: false } : null;
  const d = distKm(a.lat, a.lon, APT.lat, APT.lon), gs = d > 200 && a.alt != null && a.alt < 25000 ? Math.max(a.gs, /^(AT4|AT7|DH8|SF34|SB20|D328)/.test(a.type || '') ? 270 : 430) : a.gs, be = (t - now) / 60000;
  const e = gs > 60 ? d / (gs * 1.852) * 60 + Math.min(12, d / 12 + Math.min(4, d / 4)) : null; return { t: e == null || be >= d / 10 && be <= e + 15 ? t : now + e * 60000, da: false };
}
// Kurz und klar. Mehreres zur gleichen Zeit kommt in einer Meldung; je Art steht nur die neueste am Handy
function meldText(k, L, now, x) {
  const o = f => PLACE_IATA[String(f.place || '').toLowerCase().trim()] || f.place, n = f => f.flights[0], z = ms => wien(ms).slice(11, 16), min = e => Math.max(1, Math.round((e.t - now) / 60000)) + ' min', eins = L.length === 1 && L[0], orte = L.map(e => o(e.f)).join(', '); L.sort((p, q) => p.t - q.t);
  const zeilen = g => L.map(e => o(e.f) + ' ' + g(e)).join('\n'), weiter = e => (e.d ? `, weiter als ${n(e.d)}` + (e.zu > now ? `, Check-in bis ${z(e.zu)}` : '') : '');
  if (k === 'auf') return { g: k, t: eins ? `${orte} ist offen` : `Offen: ${orte}`, b: eins ? `${n(eins.f)}, bis ${z(eins.zu)}` : zeilen(e => `${n(e.f)} bis ${z(e.zu)}`) };
  if (k === 'zu') return { g: k, t: eins ? `${orte} schließt in ${min(eins)}` : `Schließt bald: ${orte}`, b: eins ? `${n(eins.f)}, bis ${z(eins.t)}` : zeilen(e => `${n(e.f)} bis ${z(e.t)}`) };
  if (x.land === 1) return { g: k, t: eins ? `${orte} ist gelandet` : `Gelandet: ${orte}`, b: eins ? `${n(eins.f)} um ${z(eins.t)}${weiter(eins)}` : zeilen(e => `${n(e.f)} um ${z(e.t)}`) };
  return { g: k, t: eins ? `${orte} landet in ${min(eins)}` : `Landen bald: ${orte}`, b: eins ? `${n(eins.f)} um ${z(eins.t)}${weiter(eins)}` : zeilen(e => `${n(e.f)} um ${z(e.t)}`) };
}
const hexVon = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''), zufall = n => hexVon(crypto.getRandomValues(new Uint8Array(n)));

// ---- Einstellungen auf erlaubte Werte begrenzen ----
const ACODE = /^[A-Z0-9]{2,3}$/;
function cleanSettings(x) {
  const n = (v, b) => (typeof v === 'number' && isFinite(v) && v >= 0 && v <= b ? Math.round(v) : undefined), r = (x && x.rules) || {}, out = { rules: { airlines: {}, hidden: [], removed: {} } };
  for (const [c, v] of Object.entries(r.airlines || {}).slice(0, 100)) {
    if (!ACODE.test(c) || !v) continue; const o = {}, a = n(v.open, 600), b = n(v.close, 300);
    if (a !== undefined) o.open = a; if (b !== undefined) o.close = b; if (Object.keys(o).length) out.rules.airlines[c] = o;
  }
  out.rules.hidden = (Array.isArray(r.hidden) ? r.hidden : []).filter(c => ACODE.test(c)).slice(0, 100);
  for (const [c, d] of Object.entries(r.removed || {}).slice(0, 100)) if (ACODE.test(c) && /^\d{4}-\d{2}-\d{2}$/.test(String(d))) out.rules.removed[c] = String(d);
  out.range = [50, 100, 200, 1000].includes(x && x.range) ? x.range : 100;
  out.others = !!(x && x.others);
  return out;
}

// ---- Ablage: die gebaute App und was GitHub-Läufe sonst liefern ----
const ablage = async (env, datei, sonst) => (await env.SETTINGS.get('seite/' + datei, 'json')) || (sonst ? holeJson(sonst, {}) : null);   // UMZUG: „sonst“ ist die bisherige Adresse
// Angenommen wird nur, was von den Läufen dieses Projekts kommt. Sie weisen sich mit einem von GitHub unterschriebenen Zettel aus (OIDC), einen Schlüssel braucht es dafür nicht
const PROJEKT = 'phildemil/Flugradar', AUSSTELLER = 'https://token.actions.githubusercontent.com', LAEUFE = ['update.yml', 'rufzeichen.yml'].map(w => `${PROJEKT}/.github/workflows/${w}@refs/heads/main`);
const text = b => new TextDecoder().decode(b), b64les = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function vomProjekt(request) {
  try {
    const [k, i, u] = (request.headers.get('Authorization') || '').replace(/^Bearer /, '').split('.'), kopf = JSON.parse(text(b64les(k))), z = JSON.parse(text(b64les(i))), s = Date.now() / 1000;
    if (kopf.alg !== 'RS256' || z.iss !== AUSSTELLER || z.aud !== 'bandplan' || z.repository !== PROJEKT || !LAEUFE.includes(z.workflow_ref) || !(z.exp > s)) return false;
    const w = (await holeJson(AUSSTELLER + '/.well-known/jwks', {})).keys.find(x => x.kid === kopf.kid); if (!w) return false;
    const key = await crypto.subtle.importKey('jwk', { kty: w.kty, n: w.n, e: w.e }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64les(u), new TextEncoder().encode(k + '.' + i));
  } catch (e) { return false; }
}
async function neueDatei(request, env, d) {
  if (request.method !== 'PUT' || !await vomProjekt(request)) return json({ error: 'nicht erlaubt' }, 403);
  if (!/^([a-z0-9-]+\/)?[A-Za-z0-9-]+\.(html|json|js|png|woff2|txt)$/.test(d)) return json({ error: 'ungültiger Name' }, 400);
  const b = await request.arrayBuffer(); if (!b.byteLength || b.byteLength > 3e6) return json({ error: 'ungültige Größe' }, 413);
  const h = hexVon(await crypto.subtle.digest('SHA-256', b)), alt = await env.SETTINGS.getWithMetadata('seite/' + d, 'stream'); if (alt.value) await alt.value.cancel(); if (alt.metadata && alt.metadata.h === h) return json({ ok: 'unverändert' });
  await env.SETTINGS.put('seite/' + d, b, { metadata: { h } }); return json({ ok: 'neu' });
}

// ---- Tor: ohne Code weder App noch Daten ----
// Nach dem Anmelden trägt der Browser ein Jahr lang einen Ausweis: Rolle, Ablauf, Stempel. Skripte in der Seite kommen nicht an ihn heran
const ART = { html: 'text/html; charset=utf-8', json: 'application/json; charset=utf-8', js: 'text/javascript; charset=utf-8', png: 'image/png', woff2: 'font/woff2', txt: 'text/plain; charset=utf-8' }, JAHR = 365 * 86400;
const seite = (inhalt, status, art, mehr = {}) => new Response(inhalt, { status, headers: { 'Content-Type': ART[art], 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', ...mehr } });
const stempel = async (g, t) => hexVon(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', new TextEncoder().encode(g), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), new TextEncoder().encode(t)));
const gleich = (a, b) => { let d = a.length ^ b.length; for (let i = 0; i < Math.min(a.length, b.length); i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return !d; };
let TOR = { t: 0, v: {} };
async function torWerte(env, frisch) { const n = Date.now(); if (n - TOR.t > (frisch ? 1500 : 20000)) TOR = { t: n, v: await tracker(env, '/tor').then(r => r.json()) }; return TOR.v; }
async function drin(request, env) {
  const [, r, bis, s] = /(?:^|;\s*)bp=([ag])\.(\d+)\.([0-9a-f]{64})/.exec(request.headers.get('Cookie') || '') || [], b = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
  for (const frisch of [false, true]) { const w = await torWerte(env, frisch); if (r && +bis > Date.now() / 1000 && w[r] && gleich(s, await stempel(w[r], r + '.' + bis)) || w.s && b.length === 64 && gleich(b, w.s)) return true; if (!r && b.length !== 64) return false; }
  return false;
}
const tuer = (nach, fehler, status) => seite(`<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bandplan</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#181a1b;color:#f3f4f2;font:18px/1.35 Verdana,sans-serif}form{width:min(340px,calc(100vw - 32px));display:grid;gap:14px}h1{margin:0;font-size:30px}label{font-size:16px}
input,button{width:100%;height:54px;border:0;border-radius:0;font:inherit;padding:0 14px}input{background:#2a2e30;color:#f3f4f2}button{background:#ffc905;color:#141414;font-weight:700;cursor:pointer}:focus-visible{outline:3px solid #fff;outline-offset:2px}p{margin:0;color:#ff9a94}
</style></head><body><form method="post" action="/zugang"><h1>Bandplan</h1><label for="c">Code</label><input id="c" name="code" type="password" autocomplete="current-password" required autofocus><input type="hidden" name="nach" value="${nach}">${fehler ? `<p role="alert">${fehler}</p>` : ''}<button>Öffnen</button></form></body></html>`, status, 'html');
const DATEN = ['/state', '/plan', '/settings', '/stand', '/push', '/code', '/fehler', '/suche', '/funk'];
async function tor(request, env, url) {
  const p = url.pathname, m = request.method, nach = x => /^\/(gelb\/)?(\?[a-z]{1,12})?$/.test(x || '') ? x : '/';
  if (p === '/robots.txt') return null;
  if (p === '/_neu') return neueDatei(request, env, url.searchParams.get('datei') || '');
  if (p === '/zugang') {
    if (m !== 'POST' || request.headers.get('Origin') !== url.origin) return seite('nicht erlaubt', 403, 'txt');
    const f = new URLSearchParams((await request.text()).slice(0, 2000)), z = nach(f.get('nach')), a = await tracker(env, '/code', { method: 'POST', body: JSON.stringify({ code: f.get('code') || '', tor: 1 }) }), j = await a.json();
    if (!j.rolle) return tuer(z, j.error || 'Der Code stimmt nicht', a.status);
    const bis = Math.round(Date.now() / 1000) + JAHR, w = (TOR.t = 0, await torWerte(env, true)); return seite('', 303, 'txt', { Location: z, 'Set-Cookie': `bp=${j.rolle}.${bis}.${await stempel(w[j.rolle] || zufall(32), j.rolle + '.' + bis)}; Path=/; Max-Age=${JAHR}; HttpOnly; Secure; SameSite=Lax` });
  }
  if (DATEN.includes(p)) {
    if (SEITE || m === 'POST' && ['/code', '/funk'].includes(p) && request.headers.get('Origin') == null || await drin(request, env)) return null;   // UMZUG: „SEITE ||“ fällt am Ende weg
    return new Response('{"error":"Zugang fehlt"}', { status: 401, headers: { 'Content-Type': ART.json, 'X-Zugang': 'fehlt' } });
  }
  if (m !== 'GET' && m !== 'HEAD') return seite('nicht erlaubt', 405, 'txt');
  if (!await drin(request, env)) return /\.[a-z0-9]+$/.test(p) ? seite('Zugang fehlt', 401, 'txt', { 'X-Zugang': 'fehlt' }) : tuer(nach(p + url.search), '', 401);
  const d = ['/', '/gelb/'].includes(p) ? 'gelb/index.html' : p.slice(1), art = d.split('.').pop(), b = ART[art] && await env.SETTINGS.get('seite/' + d, 'arrayBuffer');
  return b ? seite(b, 200, art, { 'Cache-Control': ['woff2', 'png'].includes(art) || d === 'geo.json' ? 'private, max-age=86400' : 'private, no-cache' }) : seite('gibt es nicht', 404, 'txt');
}

// ---- Eingang ----
const tracker = (env, pfad, init) => env.TRACK.get(env.TRACK.idFromName('inn')).fetch('https://t' + pfad, init);
export default {
  // Alle 5 Minuten: nur nachsehen, ob der Tracker läuft (ein Aufruf stellt seinen Wecker, falls er stehen geblieben ist)
  async scheduled(event, env, ctx) { ctx.waitUntil(tracker(env, '/get').then(r => r.arrayBuffer()).catch(e => console.error('Tracker', kurzFehler(e)))); },
  async fetch(request, env, ctx) {
    const url = new URL(request.url), p = url.pathname, post = request.method === 'POST'; FIA.key = (env.FLYITALY_KEY || '').trim();
    const t = await tor(request, env, url); if (t) return t;
    if (p === '/code') TOR.t = 0;                                         // vielleicht ein neuer Code: gleich die neuen Geheimnisse holen
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (p === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n');
    if (post) {
      const von = request.headers.get('Origin'); if (!([SEITE, url.origin].includes(von) && ['/settings', '/push', '/code', '/fehler'].includes(p)) && !(von == null && ['/code', '/funk'].includes(p))) return json({ error: 'nicht erlaubt' }, 403);
      const body = await request.text(); if (body.length > 60000) return json({ error: 'zu groß' }, 413);
      return tracker(env, p, { method: 'POST', body, headers: { Authorization: request.headers.get('Authorization') || '' } });
    }
    if (request.method !== 'GET') return json({ error: 'nicht erlaubt' }, 405);
    if (['/settings', '/push', '/plan', '/stand', '/suche'].includes(p)) return tracker(env, p);
    if (p !== '/state') return json({ error: 'gibt es nicht' }, 404);
    const full = url.searchParams.get('tr') === '1', now = Date.now(), nets = {};
    const [pos, tk] = await Promise.all([
      cached('pos', 12, () => { const e = []; return positions(e).then(v => ({ ...v, errs: e })); }, ctx),
      cached('trk' + full, full ? 12 : 8, () => tracker(env, '/get' + (full ? '?tr=1' : '')).then(r => r.json()), ctx).catch(() => null),
    ]);
    for (const [n] of SOURCES) { const L = PS.last[n]; nets[n] = { n: L ? L.v.aircraft.length : null, alter: L ? Math.round((now - L.t) / 1000) : null, pause: Math.max(0, Math.ceil((PS.wait[n] - now) / 1000)) }; }
    const { trk = null, zu = null, pt = {}, b = null, stand = null } = tk || {};
    return json({
      _lizenz: 'Positionen: FlyItalyADSB (flyitalyadsb.com, CC BY-SA 4.0), adsb.lol (ODbL 1.0), adsb.fi (nur privat). Flugtafel: Flughafen Innsbruck.',
      v: 3, generated: pos.at, source: pos.source, airport: APT, aircraft: pos.aircraft, trk, zu, pt, board: b, nets, stand, errors: tk ? pos.errs : [...pos.errs, 'Tracker antwortet nicht'],
    });
  },
};
