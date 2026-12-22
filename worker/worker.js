// Flugradar INN – Cloudflare Worker
// Holt bei Bedarf frische Flugzeugpositionen (adsb.lol) und die Innsbrucker Flughafentafel
// und gibt beides als JSON an die App. Zwischenspeicher: Positionen 15 s, Tafel 60 s – so werden die Quellen
// höchstens alle paar Sekunden gefragt, egal wie viele Geräte die App offen haben.
// Daten: adsb.lol unter ODbL 1.0, adsb.fi nur privat/nicht-kommerziell, Tafel © Flughafen Innsbruck.

const APT = { icao: 'LOWI', iata: 'INN', name: 'Innsbruck', lat: 47.2602, lon: 11.3439 };
const RADIUS_NM = 250;
const BOARD_URL = 'https://www.innsbruck-airport.com/';
const UA = 'Mozilla/5.0 (compatible; flugradar; +https://github.com/phildemil/Flugradar)';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8',
};

const ws = s => (s || '').replace(/\s+/g, ' ').trim();
const num = v => (typeof v === 'number' && isFinite(v) ? v : null);

function slim(a) {
  const lat = num(a.lat), lon = num(a.lon);
  if (lat == null || lon == null) return null;
  const ground = a.alt_baro === 'ground';
  const alt = ground ? 0 : (num(a.alt_baro) ?? num(a.alt_geom));
  const trk = [a.track, a.true_heading, a.mag_heading].map(num).find(v => v != null) ?? null;
  const vr = num(a.baro_rate) ?? num(a.geom_rate) ?? 0;
  return {
    hex: a.hex || '', cs: (a.flight || '').trim().toUpperCase(), reg: a.r || '', type: a.t || '', desc: a.desc || '',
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
      if (host && [401, 403, 429].includes(r.status)) PS.wait[host] = Date.now() + Math.max(60, e.retry) * 1000;
      throw e;
    }
    return r.json();
  })();
  GJ.set(url, { t: now, p }); p.catch(() => GJ.delete(url));
  if (GJ.size > 80) GJ.delete(GJ.keys().next().value);
  return p;
}

// Zwei freie Netze: FlyItalyADSB (Schlüssel, 30 Abfragen/min, liefert auch die beobachtete Strecke je Rufzeichen) und adsb.lol (ohne Schlüssel, nur ~500 am Tag je IP).
// adsb.lol wird deshalb nur alle 30 s dazugeholt, solange FlyItalyADSB läuft – fällt eines aus, macht das andere allein weiter.
const FIA = { key: '' };
const fiaUrl = (la, lo, km) => 'https://api.flyitalyadsb.com/v2/lat/' + la + '/lon/' + lo + '/dist/' + Math.min(500, Math.ceil(km)) + '?fields=light&with=route';
const srcHost = u => u.includes('api.adsb.lol') ? 'adsb.lol' : u.includes('api.flyitalyadsb.com') ? 'FlyItalyADSB' : '';
const SOURCES = [
  ['FlyItalyADSB', fiaUrl(APT.lat, APT.lon, RADIUS_NM * 1.852)],
  ['adsb.lol', 'https://api.adsb.lol/v2/point/' + APT.lat + '/' + APT.lon + '/' + RADIUS_NM],
];
const PS = { good: null, goodAt: 0, last: {}, wait: Object.fromEntries(SOURCES.map(x => [x[0], 0])) };
const tSec = n => n > 1e11 ? Math.floor(n / 1000) : Math.floor(n);
async function positions(errors) {
  const t0 = Date.now(), F = PS.last.FlyItalyADSB, fiaOk = !!FIA.key && !!F && t0 - F.t < 40000 && t0 >= PS.wait.FlyItalyADSB;
  const res = await Promise.all(SOURCES.map(async ([name, url]) => {
    if (name === 'FlyItalyADSB' && !FIA.key) return null;
    const L = PS.last[name], keep = L && t0 - L.t < 60000 ? L.v : null, second = name === 'adsb.lol' && fiaOk;
    if (second && L && t0 - L.t < 30000) return L.v;
    if (t0 < PS.wait[name]) { errors.push(second ? 'adsb.lol macht Pause, FlyItalyADSB läuft weiter' : name + ': Pause nach Sperre (noch ' + Math.ceil((PS.wait[name] - t0) / 1000) + ' s)'); return keep; }
    const ask = (async () => {
      try {
        const j = await getJSON(url), ac = (j.ac || j.aircraft || []).map(slim).filter(Boolean);
        if (ac.length) { const v = { name, aircraft: ac, at: tSec(num(j.now) || Date.now()) }; PS.last[name] = { t: Date.now(), v }; return v; }
        errors.push(name + ': leere Antwort');
      } catch (e) { errors.push(second && (e.status === 429 || e.status === 403) ? 'adsb.lol macht Pause, FlyItalyADSB läuft weiter' : name + ': ' + e.message + (e.status === 429 || e.status === 403 ? ' (Pause 60 s)' : '')); }
      return keep;
    })();
    return second ? Promise.race([ask, new Promise(r => setTimeout(() => r(keep), 1200))]) : ask;   // auf das zweite Netz nicht lange warten
  }));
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
// Einzelne Flugzeuge weltweit: bei FlyItalyADSB bis zu 50 in einer Abfrage; adsb.lol nur, wenn das nicht geht
async function hexList(ids, errors, noFia) {
  if (!ids.length) return [];
  if (!noFia && FIA.key && Date.now() >= PS.wait.FlyItalyADSB) {
    try { const j = await getJSON('https://api.flyitalyadsb.com/v2/icao/' + ids.slice().sort().join(',') + ',?fields=light&with=route'); return (j.ac || []).map(slim).filter(Boolean); }
    catch (e) { errors.push('FlyItalyADSB: ' + e.message); }
  }
  const out = [];
  await Promise.all(ids.slice(0, 12).map(async h => {
    try { const j = await getJSON('https://api.adsb.lol/v2/hex/' + h); for (const a of (j.ac || [])) { const s = slim(a); if (s) out.push(s); } }
    catch (e) { errors.push('adsb.lol ' + h + ': ' + e.message); }
  }));
  return out;
}
// Flugzeuge rund um mehrere Punkte (Radius R in NM), nur bestimmte Airlines. Nahe Punkte teilen sich eine Abfrage (bis 500 km).
async function areaList(pts, pre, R, errors, noFia) {
  const m = new Map(), km = R * 1.852, near = s => pts.some(p => distKm(p[0], p[1], s.lat, s.lon) <= km), take = s => { if (s && s.cs && (!pre || pre.has(s.cs.slice(0, 3))) && near(s)) m.set(s.hex || s.cs, s); };
  let rest = pts.slice();
  if (!noFia && FIA.key && Date.now() >= PS.wait.FlyItalyADSB) {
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
const qPts = u => (u.searchParams.get('pts') || '').split('|').map(s => s.split(',').map(Number))
  .filter(p => p.length === 2 && p.every(isFinite) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180).slice(0, 8).map(([la, lo]) => [Math.round(la * 10) / 10, Math.round(lo * 10) / 10]);   // gerundet: bessere Zwischenspeicher-Treffer
const qPre = u => new Set((u.searchParams.get('pre') || '').toUpperCase().split(',').filter(x => /^[A-Z]{3}$/.test(x)).slice(0, 12));
const qIds = (u, k, n) => [...new Set((u.searchParams.get(k) || '').toLowerCase().split(',').filter(h => /^[0-9a-f]{6}$/.test(h)))].slice(0, n);

// Flughafentafel mit HTMLRewriter lesen – gleiche Felder wie scripts/update.py
// Adresse der Tafel liegt im Speicher. Abgefragt wird nur zentral im Beobachter (alle 2 min, rund um Start und Landung jede Minute, nachts nicht), nie durch Seitenaufrufe
const CFG = { board: null, wait: 0 };
async function boardUrl(env) { if (!CFG.board && env.SETTINGS) { try { CFG.board = (await env.SETTINGS.get('board_url')) || null; } catch (e) {} } return CFG.board || BOARD_URL; }
async function board(errors, env) {
  let res;
  if (Date.now() < CFG.wait) { errors.push('Flugtafel: Pause nach Fehler, Stand kommt über GitHub'); return null; }
  try {
    res = await fetch(await boardUrl(env), { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: AbortSignal.timeout(7000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
  } catch (e) { CFG.wait = Date.now() + 300000; errors.push('Flugtafel: ' + e.message); return null; }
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
  if (!b.arrivals.length && !b.departures.length) errors.push('Flugtafel: keine Flüge gefunden (Seitenaufbau geändert?)');
  return b;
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


// Zeitgesteuert (Cron alle 10 min): stößt den GitHub-Job „Flugdaten aktualisieren“ an, damit die Flugtafel auch dann
// frisch bleibt, wenn der Flughafen den Worker abweist (HTTP 403) – GitHub führt den eigenen 5-min-Zeitplan nur alle
// paar Stunden aus. Läuft nur, wenn das Secret GH_TOKEN gesetzt ist (Fine-grained Token, nur Repo Flugradar,
// Berechtigung „Actions: Read and write“), und nur 5–23 Uhr Wiener Zeit.
async function kickGithub(env) {
  if (!env.GH_TOKEN) return 'kein GH_TOKEN';
  const hr = +new Date().toLocaleString('en-GB', { timeZone: 'Europe/Vienna', hour: '2-digit', hour12: false });
  if (hr < 5 || hr >= 23) return 'Nachtruhe';
  const r = await fetch('https://api.github.com/repos/phildemil/Flugradar/actions/workflows/update.yml/dispatches', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.GH_TOKEN, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'flugradar-worker' },
    body: JSON.stringify({ ref: 'main' }),
  });
  return 'GitHub ' + r.status;
}


// ---- Schiphol (AMS): Abflüge nach INN mit Flugnummer und Flugzeugkennzeichen (offizielle Flight API, kostenlos) ----
// Daten höchstens 24 h aufbewahren (Bedingung der API): hier nur 60 s im Speicher des Workers.
let AMS_TOK = { t: '', exp: 0 }, AMS_CACHE = { at: 0, body: '' };
async function amsToken(env) {
  if (AMS_TOK.t && Date.now() < AMS_TOK.exp - 60000) return AMS_TOK.t;
  const r = await fetch('https://api.auth.schiphol.nl/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'client_credentials', audience: 'https://api.schiphol.nl/public', client_id: env.SCHIPHOL_ID, client_secret: env.SCHIPHOL_SECRET }),
  });
  if (!r.ok) throw new Error('Token HTTP ' + r.status + ' ' + (await r.text()).slice(0, 200));
  const j = await r.json();
  AMS_TOK = { t: j.access_token, exp: Date.now() + (j.expires_in || 1800) * 1000 };
  return AMS_TOK.t;
}
async function amsFlights(env) {
  if (Date.now() - AMS_CACHE.at < 60000 && AMS_CACHE.body) return AMS_CACHE.body;
  const tok = await amsToken(env), out = [];
  for (const day of [0, 1]) {
    const d = new Date(Date.now() + day * 86400000 + 3600000).toISOString().slice(0, 10);
    for (let page = 0; page < 4; page++) {
      const r = await fetch('https://api.schiphol.nl/public/public-flights/v4/flights?flightDirection=D&route=INN&scheduleDate=' + d + '&page=' + page, {
        headers: { Authorization: 'Bearer ' + tok, Accept: 'application/json', app_id: env.SCHIPHOL_ID },
      });
      if (!r.ok) throw new Error('Flights HTTP ' + r.status + ' ' + (await r.text()).slice(0, 200));
      const j = await r.json(), fl = j.flights || [];
      for (const f of fl) out.push({ no: f.flightName, reg: f.aircraftRegistration || null, t: f.scheduleDateTime, off: f.actualOffBlockTime || null, st: (f.publicFlightState && f.publicFlightState.flightStates) || [], main: f.mainFlight || null, op: f.isOperationalFlight });
      if (fl.length < 20) break;
    }
  }
  AMS_CACHE = { at: Date.now(), body: JSON.stringify({ generated: Math.floor(Date.now() / 1000), source: 'Schiphol Flight API', flights: out }) };
  return AMS_CACHE.body;
}


// ---- Gegenstellen: Abflüge anderer Flughäfen nach Innsbruck, einheitlich (Stufe 2 des Tagesplans) ----
const ICAO2IATA = { EZY: 'U2', EJU: 'U2', EZS: 'DS', BAW: 'BA', EFW: 'BA', CFE: 'BA', TRA: 'HV', EWG: 'EW', EWL: 'EW', AUA: 'OS', LOT: 'LO', KLM: 'KL', DLH: 'LH', JAF: 'TB' };
function londonToUtcMs(date, hhmm) {
  const [h, m] = hhmm.split(':').map(Number), [y, mo, d] = date.split('-').map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, m);
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(guess));
  const g = k => +p.find(x => x.type === k).value;
  const asLocal = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'));
  return guess - (asLocal - guess);
}
// ---- Wien (VIE): Tagesliste der Abflüge mit echten Startzeiten; nur Flüge nach Innsbruck werden behalten ----
async function viennaDepartures() {
  const r = await fetch('https://viennaairport.com/jart/prj3/va/data/flights/out.json', { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(8000), cf: { cacheTtl: 30, cacheEverything: true } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json(), out = [];
  for (const x of (j.monitor && j.monitor.departure) || []) {
    if (!(x.destinations || []).some(d => d.iataCode === 'INN')) continue;
    const m = /^([A-Z0-9]{2})\s*0*(\d+[A-Z]?)$/.exec(String(x.fn || '').trim()); if (!m) continue;
    const air = x.status && x.status.code === 'AIR';
    out.push({ ap: 'VIE', key: m[1] + m[2], sched: x.scheduledatetime, dep: air && x.actualdatetime ? x.actualdatetime : null, depKind: 'Start', status: (x.status && x.status.description) || '', type: x.aircraft && x.aircraft.type });
  }
  return out;
}

// ---- Düsseldorf (DUS): offene Flugtafel-Schnittstelle, gefiltert auf Innsbruck (interne Flughafen-Nr. 790), ganzer Tag ----
async function dusDepartures() {
  const d0 = new Date(Date.now() - 24 * 3600e3).toISOString().slice(0, 10), d1 = new Date(Date.now() + 36 * 3600e3).toISOString().slice(0, 10);
  const q = new URLSearchParams({ lang: 'de', arrival: 'false', offset: '0', codeshare: 'true', showDetails: 'false', count: '50', destination: '790', flightStartTime: d0 + 'T00:00:00+01:00', flightEndTime: d1 + 'T23:59:00+01:00' });
  const r = await fetch('https://www.dus.com/api/sitecore/flightapi/SearchFlightsWithOutParams?' + q, { headers: { 'User-Agent': UA, Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' }, signal: AbortSignal.timeout(8000), cf: { cacheTtl: 30, cacheEverything: true } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json(); if (j.hasError) throw new Error((j.data && j.data.errorMessage) || 'Fehler');
  const out = [];
  for (const f of (j.data && j.data.flights) || []) {
    const m = /^([A-Z0-9]{2})\s*0*(\d+[A-Z]?)$/.exec(String(f.flightNumber || '').trim()); if (!m) continue;
    const up = f.status && f.status.code === 'S' && f.actualTime;
    out.push({ ap: 'DUS', key: m[1] + m[2], sched: new Date(f.scheduledTime).toISOString(), dep: up ? new Date(f.actualTime).toISOString() : null, depKind: 'Start', status: (f.status && f.status.description) || '' });
  }
  return out;
}

// ---- YAFT: Flugzeuge, die gerade bei Innsbruck starten oder anfliegen – mit Kennung, Kennzeichen und letzter Position ----
async function yaftInn(env) {
  const H = { headers: { Authorization: 'Bearer ' + env.YAFT_KEY, Accept: 'application/json', 'User-Agent': 'Bandplan-INN/1.0 (privates Hobbyprojekt)' }, cf: { cacheTtl: 10, cacheEverything: true } };
  const r = await fetch('https://yaft.live/api/v1/airport/INN', H);
  if (!r.ok) throw new Error('YAFT HTTP ' + r.status);
  const j = await r.json(), seen = new Set(), act = [];
  for (const [kind, list] of [['dep', j.departures || []], ['arr', j.arrivals || []]])
    for (const d of list) if ((d.kind === 'adsb' || d.kind === 'predicted') && d.flightStatus === 'active' && d.cs && d.icao && !seen.has(d.icao)) { seen.add(d.icao); act.push({ kind, d }); }
  const planes = [];
  await Promise.all(act.slice(0, 12).map(async ({ kind, d }) => {
    try {
      const rr = await fetch('https://yaft.live/api/v1/flight/' + encodeURIComponent(d.cs), H); if (!rr.ok) return;
      const f = await rr.json(), i = (f.detail && f.detail.info) || {}, pts = (f.route && f.route.points) || [];
      if (String(i.icao || '').toUpperCase() !== String(d.icao).toUpperCase() || !pts.length) return;
      const a = pts[pts.length - 1], b = pts.length > 1 ? pts[pts.length - 2] : null;
      const trk = b ? Math.round(brg(b[0], b[1], a[0], a[1])) : null;
      const vr = b && a[5] > b[5] ? Math.round((a[3] - b[3]) / ((a[5] - b[5]) / 60)) : 0;
      planes.push({ hex: String(i.icao).toLowerCase(), cs: i.cs || d.cs, reg: i.reg || d.reg || '', type: i.type || '', desc: i.typeName || '', lat: +a[0].toFixed(4), lon: +a[1].toFixed(4), alt: Math.round(a[3]), ground: !!a[2] || !!i.ground, gs: Math.round(a[4] || 0), trk, vr,
        seen: Math.max(0, Math.round(Date.now() / 1000 - (i.lastPositionTs || a[5]))), src: 'yaft', kind, dep: i.dep || d.actual || null, depIata: i.depIata || null, arrIata: i.arrIata || i.knownArrIata || null, op: d.opIcao || '' });
    } catch (e) {}
  }));
  return { generated: Math.floor(Date.now() / 1000), planes };
}

// ---- Rotterdam (RTM): offene Tagesliste der Abflüge mit tatsächlicher Abrollzeit; nur Flüge nach Innsbruck ----
async function rtmDepartures() {
  const d = new Date().toISOString().slice(0, 10);
  const r = await fetch('https://data.rotterdamthehagueairport.nl/api/v1/operational-information/public/flights/' + d + '?movement_type=D&day_min=-1&day_max=1', { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(8000), cf: { cacheTtl: 30, cacheEverything: true } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json(), out = [];
  for (const f of Array.isArray(j) ? j : []) {
    if (!f.arrivalAirport || f.arrivalAirport.airportIATA !== 'INN') continue;
    const m = /^([A-Z0-9]{2})\s*0*(\d+[A-Z]?)$/.exec(String(f.flightNumber || '').trim()); if (!m || !f.sobt) continue;
    out.push({ ap: 'RTM', key: m[1] + m[2], sched: new Date(f.sobt).toISOString(), dep: f.aobt ? new Date(f.aobt).toISOString() : null, depKind: 'Pushback', status: f.aobt ? 'Pushback' : '' });
  }
  return out;
}

// ---- Brüssel (BRU): Liste der Flüge nach Innsbruck + je Flug Detailabfrage (Status, tatsächliche Startzeit, Kennzeichen) ----
const BRU_API = 'https://digitalservices-webapi.brusselsairport.be/api/v1';
const BRU_MEM = new Map();
async function bruJson(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(7000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
async function bruDetail(id) {
  const c = BRU_MEM.get(id), now = Date.now();
  if (c && (c.done || now - c.t < 60000)) return c.v;
  const r = ((await bruJson(BRU_API + '/ffp/flights/' + encodeURIComponent(id))).results || [])[0] || {};
  const t = r.departure_flight && r.departure_flight.take_off_time;
  const done = r.status === 'DEPARTED' && t && t.actual_take_off_time;
  let reg = '';
  if (done) { try { reg = (((await bruJson(BRU_API + '/ffp/flights/' + encodeURIComponent(id) + '/aircrafts')).results || [])[0] || {}).registration_number || ''; } catch (e) {} }
  const v = { status: r.status || '', dep: done ? t.actual_take_off_time : null, reg };
  BRU_MEM.set(id, { t: now, done: !!done, v });
  if (BRU_MEM.size > 80) BRU_MEM.delete(BRU_MEM.keys().next().value);
  return v;
}
async function bruDepartures() {
  const d0 = new Date(Date.now() - 24 * 3600e3).toISOString().slice(0, 10), d1 = new Date(Date.now() + 36 * 3600e3).toISOString().slice(0, 10);
  const j = await bruJson(BRU_API + '/flights?from=' + d0 + 'T00:00:00.000Z&until=' + d1 + 'T23:59:00.000Z&sortByScheduleTime=asc&size=30&page=0&direction=DEPARTURE&alwaysSearchNames=true&alsoSearchViaAirports=true&text=Innsbruck');
  const out = [], now = Date.now();
  for (const f of j.flights || []) {
    if (!f.airport || f.airport.iata !== 'INN') continue;
    const o = f.operatingFlightIdentification || {}, m = /^([A-Z0-9]{2})\s*0*(\d+[A-Z]?)$/.exec(String(o.flightNumber || '').trim()); if (!m) continue;
    const st = Date.parse(f.scheduleTime), e = { ap: 'BRU', key: m[1] + m[2], sched: new Date(st).toISOString(), dep: null, depKind: 'Start', status: '' };
    if (now - st < 8 * 3600e3 && st - now < 3 * 3600e3 && o.flightId) {
      try { const v = await bruDetail(o.flightId); e.status = v.status; e.dep = v.dep; if (v.reg) e.reg = v.reg; } catch (er) {}
    }
    out.push(e);
  }
  return out;
}

// ---- Ankünfte der Gegenstellen: Flüge von Innsbruck mit tatsächlicher Landezeit (VIE, DUS, RTM, BRU) ----
async function partnerArrivals() {
  const out = [], errors = [];
  const key = s => { const m = /^([A-Z0-9]{2})\s*0*(\d+[A-Z]?)$/.exec(String(s || '').trim()); return m ? m[1] + m[2] : null; };
  const vie = fetch('https://viennaairport.com/jart/prj3/va/data/flights/inc.json', { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(8000), cf: { cacheTtl: 30, cacheEverything: true } })
    .then(async r => { if (!r.ok) throw new Error('HTTP ' + r.status); const j = await r.json();
      for (const x of (j.monitor && j.monitor.departure) || []) {
        if (!(x.origins || []).some(o => o.iataCode === 'INN')) continue; const k = key(x.fn); if (!k) continue;
        out.push({ ap: 'VIE', key: k, sched: x.scheduledatetime, land: x.status && /^landed/i.test(x.status.description || '') && x.actualdatetime ? x.actualdatetime : null, kind: 'Landung' });
      } }).catch(e => errors.push('VIE-Ankunft: ' + (e.message || e)));
  const dus = (async () => {
    const d0 = new Date(Date.now() - 24 * 3600e3).toISOString().slice(0, 10), d1 = new Date(Date.now() + 36 * 3600e3).toISOString().slice(0, 10);
    const q = new URLSearchParams({ lang: 'de', arrival: 'true', offset: '0', codeshare: 'true', showDetails: 'false', count: '50', destination: '790', flightStartTime: d0 + 'T00:00:00+01:00', flightEndTime: d1 + 'T23:59:00+01:00' });
    const r = await fetch('https://www.dus.com/api/sitecore/flightapi/SearchFlightsWithOutParams?' + q, { headers: { 'User-Agent': UA, Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' }, signal: AbortSignal.timeout(8000), cf: { cacheTtl: 30, cacheEverything: true } });
    if (!r.ok) throw new Error('HTTP ' + r.status); const j = await r.json(); if (j.hasError) throw new Error('Fehler');
    for (const f of (j.data && j.data.flights) || []) {
      const k = key(f.flightNumber); if (!k || !f.scheduledTime) continue;
      const ld = f.status && f.status.publicStatus && /gelandet/i.test(f.status.publicStatus.name || '') && f.actualTime;
      out.push({ ap: 'DUS', key: k, sched: new Date(f.scheduledTime).toISOString(), land: ld ? new Date(f.actualTime).toISOString() : null, kind: 'Landung' });
    }
  })().catch(e => errors.push('DUS-Ankunft: ' + (e.message || e)));
  const rtm = (async () => {
    const d = new Date().toISOString().slice(0, 10);
    const r = await fetch('https://data.rotterdamthehagueairport.nl/api/v1/operational-information/public/flights/' + d + '?movement_type=A&day_min=-1&day_max=1', { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(8000), cf: { cacheTtl: 30, cacheEverything: true } });
    if (!r.ok) throw new Error('HTTP ' + r.status); const j = await r.json();
    for (const f of Array.isArray(j) ? j : []) {
      if (!f.departureAirport || f.departureAirport.airportIATA !== 'INN') continue; const k = key(f.flightNumber); if (!k || !f.sibt) continue;
      out.push({ ap: 'RTM', key: k, sched: new Date(f.sibt).toISOString(), land: f.aibt ? new Date(f.aibt).toISOString() : null, kind: 'Gate' });
    }
  })().catch(e => errors.push('RTM-Ankunft: ' + (e.message || e)));
  const bru = (async () => {
    const d0 = new Date(Date.now() - 24 * 3600e3).toISOString().slice(0, 10), d1 = new Date(Date.now() + 36 * 3600e3).toISOString().slice(0, 10);
    const j = await bruJson(BRU_API + '/flights?from=' + d0 + 'T00:00:00.000Z&until=' + d1 + 'T23:59:00.000Z&sortByScheduleTime=asc&size=30&page=0&direction=ARRIVAL&alwaysSearchNames=true&alsoSearchViaAirports=true&text=Innsbruck');
    const now = Date.now();
    for (const f of j.flights || []) {
      if (!f.airport || f.airport.iata !== 'INN') continue; const o = f.operatingFlightIdentification || {}, k = key(o.flightNumber); if (!k) continue;
      const st = Date.parse(f.scheduleTime), e = { ap: 'BRU', key: k, sched: new Date(st).toISOString(), land: null, kind: 'Landung' };
      if (Math.abs(now - st) < 6 * 3600e3 && o.flightId) {
        try {
          const c = BRU_MEM.get('A' + o.flightId);
          let land = c && c.v;
          if (land === undefined || (!land && now - c.t > 60000)) {
            const r = ((await bruJson(BRU_API + '/ffp/flights/' + encodeURIComponent(o.flightId))).results || [])[0] || {};
            const lt = (r.arrival_flight && r.arrival_flight.landing_time) || {};
            land = lt.actual_landing_time || null; BRU_MEM.set('A' + o.flightId, { t: now, done: !!land, v: land });
          }
          e.land = land || null;
        } catch (er) {}
      }
      out.push(e);
    }
  })().catch(e => errors.push('BRU-Ankunft: ' + (e.message || e)));
  const ham = hamArrivals().then(l => { for (const f of l) out.push(f); }).catch(e => errors.push('HAM-Ankunft: ' + (e.message || e)));
  const hel = helArrivals().then(l => { for (const f of l) out.push(f); }).catch(e => errors.push('HEL-Ankunft: ' + (e.message || e)));
  const swa = ['ARN', 'GOT'].map(a => swedaviaFlights('arrivals', a).then(l => { for (const f of l) out.push(f); }).catch(e => errors.push(a + '-Ankunft: ' + (e.message || e))));
  await Promise.all([vie, dus, rtm, bru, ham, hel, ...swa]);
  return { arrivals: out, errors };
}

// ---- Hamburg (HAM): offene Tagesliste (ganze Woche) mit tatsächlicher Start- bzw. Ankunftszeit; nur Flüge von/nach Innsbruck ----
async function hamFlights(dir) {
  const r = await fetch('https://www.hamburg-airport.de/service/flightdata/' + dir, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(9000), cf: { cacheTtl: 60, cacheEverything: true } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
const hamKey = s => { const m = /^([A-Z0-9]{2})\s*0*(\d+[A-Z]?)$/.exec(String(s || '').trim()); return m ? m[1] + m[2] : null; };
async function hamDepartures() {
  const out = [], now = Date.now();
  for (const f of await hamFlights('departures')) {
    if (f.destinationAirport3LCode !== 'INN' || !f.plannedDepartureTime) continue;
    const k = hamKey(f.flightnumber), st = Date.parse(f.plannedDepartureTime); if (!k || Math.abs(now - st) > 40 * 3600e3) continue;
    out.push({ ap: 'HAM', key: k, sched: new Date(st).toISOString(), dep: f.actualDepartureTime ? new Date(f.actualDepartureTime).toISOString() : null, depKind: 'Start', status: f.flightStatusDeparture || '' });
  }
  return out;
}
async function hamArrivals() {
  const out = [], now = Date.now();
  for (const f of await hamFlights('arrivals')) {
    if (f.originAirport3LCode !== 'INN' || !f.plannedArrivalTime) continue;
    const k = hamKey(f.flightnumber), st = Date.parse(f.plannedArrivalTime); if (!k || Math.abs(now - st) > 40 * 3600e3) continue;
    out.push({ ap: 'HAM', key: k, sched: new Date(st).toISOString(), land: f.actualArrivalTime ? new Date(f.actualArrivalTime).toISOString() : null, kind: 'Landung' });
  }
  return out;
}

// ---- Helsinki (HEL): offene Finavia-Liste (ganze Woche); Abflug = Off-Block (Pushback), Ankunft = tatsächliche Landung; nur Flüge von/nach Innsbruck ----
async function helFlights() {
  const r = await fetch('https://www.finavia.fi/en/api/flights/all/hel/now', { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(9000), cf: { cacheTtl: 60, cacheEverything: true } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json(); if (!j || !Array.isArray(j.dep) || !Array.isArray(j.arr)) throw new Error('unerwartetes Format');
  return j;
}
async function helDepartures() {
  const out = [], now = Date.now();
  for (const f of (await helFlights()).dep) {
    if (!f.destinationAirport || f.destinationAirport.iataCode !== 'INN') continue;
    const k = hamKey(String(f.flightNumbers || '').split(',')[0]), st = Date.parse(f.scheduled); if (!k || !st || Math.abs(now - st) > 40 * 3600e3) continue;
    out.push({ ap: 'HEL', key: k, sched: new Date(st).toISOString(), dep: f.statusCode === 'DEP' && f.offBlockTime ? new Date(f.offBlockTime).toISOString() : null, depKind: 'Pushback', status: f.statusText || '' });
  }
  return out;
}
async function helArrivals() {
  const out = [], now = Date.now();
  for (const f of (await helFlights()).arr) {
    if (!f.originAirport || f.originAirport.iataCode !== 'INN') continue;
    const k = hamKey(String(f.flightNumbers || '').split(',')[0]), st = Date.parse(f.scheduled); if (!k || !st || Math.abs(now - st) > 40 * 3600e3) continue;
    out.push({ ap: 'HEL', key: k, sched: new Date(st).toISOString(), land: f.statusCode === 'LAN' && f.actualTime ? new Date(f.actualTime).toISOString() : null, kind: 'Landung' });
  }
  return out;
}

// ---- Stockholm Arlanda (ARN) und Göteborg (GOT): offene Swedavia-Tagesliste (UTC-Datum), Abflug = Off-Block, Ankunft = Landung; nur Flüge von/nach Innsbruck ----
async function swedaviaDay(dir, ap, day) {
  const r = await fetch('https://www.swedavia.com/services/publicflightsboard/v3/' + dir + '/en/' + ap + '/' + day, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(9000), cf: { cacheTtl: 60, cacheEverything: true } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json(); if (!j || !Array.isArray(j.flights)) throw new Error('unerwartetes Format');
  return j.flights;
}
async function swedaviaFlights(dir, ap) {
  const out = [], now = Date.now();
  for (const day of [new Date(now - 24 * 3600e3).toISOString().slice(0, 10), new Date(now).toISOString().slice(0, 10)]) {
    for (const f of await swedaviaDay(dir, ap, day)) {
      if (!f.epiAirport || f.epiAirport.cityCode !== 'INN') continue;
      const t = dir === 'departures' ? f.departureTime : f.arrivalTime, k = hamKey(f.flightId), st = t && Date.parse(t.scheduledUtc);
      if (!k || !st || Math.abs(now - st) > 40 * 3600e3) continue;
      const lg = (f.locationAndStatus && f.locationAndStatus.flightLegStatus) || '';
      if (dir === 'departures') out.push({ ap, key: k, sched: new Date(st).toISOString(), dep: lg === 'ACT' && t.actualUtc ? t.actualUtc : null, depKind: 'Pushback', status: (f.locationAndStatus && f.locationAndStatus.flightLegStatusEnglish) || '' });
      else out.push({ ap, key: k, sched: new Date(st).toISOString(), land: lg === 'LAN' && t.actualUtc ? t.actualUtc : null, kind: 'Landung' });
    }
  }
  return out;
}

// ---- AeroDataBox (über RapidAPI, Gratis-Tarif: 400 Einheiten je Zeitraum, 2 je Abfrage): eine Tafel für Innsbruck liefert beide Enden aller Flüge ----
// Nur für Flughäfen ohne eigene Liste. Läuft ausschließlich im Zeitplan (nie durch Seitenaufrufe), Daten höchstens 36 h gespeichert (erlaubt: 7 Tage).
const ADB_OWN = new Set(['LGW', 'AMS', 'VIE', 'DUS', 'RTM', 'BRU', 'HAM', 'HEL', 'ARN', 'GOT']);   // eigene Liste vorhanden: dafür keine Abfrage verbrauchen
const ADB_GONE = /^(Departed|EnRoute|Approaching|Arrived|Diverted)$/;
function adbParse(j) {
  const out = {}, t = (m, k) => { const u = m && m[k] && m[k].utc, v = u ? Date.parse(String(u).replace(' ', 'T')) : NaN; return isFinite(v) ? new Date(v).toISOString() : null; };
  for (const dir of ['arrivals', 'departures']) for (const f of (j && j[dir]) || []) {
    const D = f.departure || {}, A = f.arrival || {}, o = dir === 'arrivals' ? D : A, ap = o.airport && o.airport.iata, key = hamKey(f.number);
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
async function adbLoad(env) { try { const s = JSON.parse((await env.SETTINGS.get('adb')) || '{}'); adbEcht(s.flights, s.ok || Date.now()); return s; } catch (e) { return {}; } }
// Fehlt bei einem Flug ohne eigene Liste gerade eine Zeit, die es inzwischen geben müsste?
function adbNeeds(flights, now) {
  return Object.values(flights || {}).filter(f => {
    if (ADB_OWN.has(f.ap)) return false;
    const m = 60000, sd = Date.parse(f.sd), sa = Date.parse(f.eta || f.sa);
    return f.dir === 'A' ? !f.dep && now > sd + 20 * m && now < Date.parse(f.sa) + 60 * m : !f.land && now > sa + 15 * m && now < sa + 150 * m;
  });
}
async function adbTick(env) {
  if (!env.AERODATABOX_KEY || !env.SETTINGS) return 'kein Schlüssel';
  const s = await adbLoad(env), now = Date.now(), loc = ms => new Date(ms).toLocaleString('sv-SE', { timeZone: 'Europe/Vienna' }), day = loc(now).slice(0, 10), hour = +loc(now).slice(11, 13);
  if (s.day !== day) { s.day = day; s.n = 0; }
  if (s.left != null && s.left < 10 && now < (s.reset || 0)) return 'Kontingent aufgebraucht';
  const wd = new Date(day + 'T12:00:00Z').getUTCDay(), cap = wd === 6 ? 13 : wd === 0 || wd === 5 ? 6 : 4, gap = now - (s.last || 0);   // Samstag ist der Hauptflugtag
  if (s.n >= cap || hour < 6 || hour > 22) return 'Pause';
  const need = adbNeeds(s.flights, now);
  if (!(gap > 6 * 3600e3 || (need.length && gap > 30 * 60000))) return 'nichts zu tun';
  s.n++; s.last = now; await env.SETTINGS.put('adb', JSON.stringify(s));   // vor der Abfrage zählen, damit ein Fehler nicht zu Wiederholungen führt
  try {
    const w = ms => loc(ms).slice(0, 16).replace(' ', 'T');
    const r = await fetch('https://aerodatabox.p.rapidapi.com/flights/airports/iata/INN/' + w(now - 5 * 3600e3) + '/' + w(now + 6.5 * 3600e3) + '?withLeg=true&direction=Both&withCancelled=true&withCodeshared=false&withCargo=false&withPrivate=false', { headers: { 'X-RapidAPI-Key': env.AERODATABOX_KEY.trim(), 'X-RapidAPI-Host': 'aerodatabox.p.rapidapi.com' }, signal: AbortSignal.timeout(25000) });
    const left = parseInt(r.headers.get('x-ratelimit-api-units-remaining'), 10), rs = parseInt(r.headers.get('x-ratelimit-api-units-reset'), 10);
    if (isFinite(left)) s.left = left; if (isFinite(rs)) s.reset = now + rs * 1000;
    if (!r.ok && r.status !== 204) throw new Error('HTTP ' + r.status);
    s.flights = { ...(s.flights || {}), ...(r.status === 204 ? {} : adbEcht(adbParse(await r.json()), now)) }; s.err = null; s.ok = now;
  } catch (e) { s.err = e.name === 'TimeoutError' ? 'keine Antwort' : String(e.message || e).slice(0, 80); }
  for (const [k, f] of Object.entries(s.flights || {})) if (now - Date.parse(f.sd) > 36 * 3600e3) delete s.flights[k];
  await env.SETTINGS.put('adb', JSON.stringify(s));
  return s.err || Object.keys(s.flights).length + ' Flüge, Rest ' + s.left;
}
// Ergänzt nur, was die eigenen Listen nicht haben
function adbMerge(s, flights, arrivals) {
  const day = x => x.key + '@' + (x.sched || '').slice(0, 10), hf = new Set(flights.map(day)), ha = new Set(arrivals.map(day));
  for (const f of Object.values(s.flights || {})) {
    if (f.dir === 'A' && !hf.has(f.key + '@' + f.sd.slice(0, 10))) flights.push({ ap: f.ap, key: f.key, sched: f.sd, dep: f.dep, depKind: f.dk, status: f.st, reg: f.reg, src: 'AeroDataBox', ...(f.hex ? { hex: f.hex, obsCs: f.cs, obsReg: f.reg } : {}) });
    if (f.dir === 'D' && !ha.has(f.key + '@' + f.sa.slice(0, 10))) arrivals.push({ ap: f.ap, key: f.key, sched: f.sa, land: f.land, kind: f.lk, src: 'AeroDataBox' });
  }
}

async function partnerList(env) {
  const out = [], errors = [];
  const lgw = lgwDepartures().then(list => {
    for (const f of list) {
      const m = /^([A-Z]{2,3}|[A-Z][0-9])(\d{1,4}[A-Z]?)$/.exec(f.flight); if (!m) continue;
      const al = ICAO2IATA[m[1]] || m[1];
      out.push({ ap: 'LGW', key: al + m[2].replace(/^0+/, ''), sched: new Date(londonToUtcMs(f.date, f.sched)).toISOString(), dep: f.departed ? new Date(londonToUtcMs(f.date, f.departed)).toISOString() : null, depKind: 'Start', status: f.status, reg: null });
    }
  }).catch(e => errors.push('LGW: ' + (e.message || e)));
  const ams = amsFlights(env).then(body => {
    for (const f of JSON.parse(body).flights || []) {
      const m = /^([A-Z0-9]{2})\s*(\d{1,4}[A-Z]?)$/.exec(String(f.no || '').replace(/\s+/g, ' ').trim()); if (!m) continue;
      out.push({ ap: 'AMS', key: m[1] + m[2].replace(/^0+/, ''), sched: f.t || null, dep: f.off || null, depKind: 'Pushback', status: [].concat(f.st || []).join(', '), reg: f.reg || null });
    }
  }).catch(e => errors.push('AMS: ' + (e.message || e)));
  const vie = viennaDepartures().then(l => { for (const f of l) out.push(f); }).catch(e => errors.push('VIE: ' + (e.message || e)));
  const dus = dusDepartures().then(l => { for (const f of l) out.push(f); }).catch(e => errors.push('DUS: ' + (e.message || e)));
  const rtm = rtmDepartures().then(l => { for (const f of l) out.push(f); }).catch(e => errors.push('RTM: ' + (e.message || e)));
  const bru = bruDepartures().then(l => { for (const f of l) out.push(f); }).catch(e => errors.push('BRU: ' + (e.message || e)));
  const ham = hamDepartures().then(l => { for (const f of l) out.push(f); }).catch(e => errors.push('HAM: ' + (e.message || e)));
  const hel = helDepartures().then(l => { for (const f of l) out.push(f); }).catch(e => errors.push('HEL: ' + (e.message || e)));
  const swa = ['ARN', 'GOT'].map(a => swedaviaFlights('departures', a).then(l => { for (const f of l) out.push(f); }).catch(e => errors.push(a + ': ' + (e.message || e))));
  await Promise.all([lgw, ams, vie, dus, rtm, bru, ham, hel, ...swa]);
  const adb = env.SETTINGS ? await adbLoad(env) : {};
  if (adb.err) errors.push('AeroDataBox: ' + adb.err);
  adbMerge(adb, out, []);
  try {
    if (env.SETTINGS) {
      const obs = await obsLoad(env), have = new Set(out.map(f => f.key + '@' + (f.sched || '').slice(0, 10)));
      for (const [k, v] of Object.entries(obs.deps || {})) if (!have.has(k)) out.push({ ap: v.ap, key: k.split('@')[0], sched: v.sched, dep: v.dep, depKind: v.kind, status: v.st || '', reg: null });
      for (const f of out) { const b = (obs.bound || {})[f.key + '@' + (f.sched || '').slice(0, 10)]; if (b) { f.hex = b.hex; f.obsCs = b.cs; f.obsReg = b.reg; } }
    }
  } catch (e) { errors.push('Verlauf: ' + e.message); }
  let arrivals = [];
  try { const pa = await partnerArrivals(); arrivals = pa.arrivals; for (const e of pa.errors) errors.push(e); } catch (e) { errors.push('Ankünfte: ' + (e.message || e)); }
  adbMerge(adb, out.slice(), arrivals);
  return { generated: Math.floor(Date.now() / 1000), flights: out, arrivals, errors, adb: { stand: adb.ok || null, rest: adb.left == null ? null : adb.left } };
}

// ---- Fertiger Stand der Partnerdaten: sofort ausliefern, im Hintergrund erneuern; fällt ein Flughafen aus, bleibt sein letzter guter Stand (höchstens 3 h) ----
const SNAP = { at: 0, val: null, busy: 0 };
async function snapPrev(env) {
  if (!SNAP.val && env.SETTINGS) { try { const v = JSON.parse((await env.SETTINGS.get('snap')) || 'null'); if (v && v.generated) { SNAP.val = v; SNAP.at = v.generated * 1000; } } catch (e) {} }
  return SNAP.val;
}
function snapKeep(val, prev, now) {
  const ok = { ...((prev && prev.okAt) || {}) }, bad = new Set();
  val.errors = val.errors.map(e => {
    const m = /^([A-Z]{3})(-Ankunft)?: /.exec(e); if (!m) return e;
    const id = m[1] + (m[2] || ''); bad.add(id);
    if (!prev || !ok[id] || now - ok[id] > 3 * 3600e3) return e;
    const list = m[2] ? 'arrivals' : 'flights', day = x => x.key + '@' + (x.sched || '').slice(0, 10);
    const old = (prev[list] || []).filter(x => x.ap === m[1] && !x.src), ok2 = new Set(old.map(day));
    val[list] = val[list].filter(x => !(x.ap === m[1] && ok2.has(day(x)))).concat(old);   // eigener letzter Stand geht vor Ersatzquelle
    return e + ' (zeige letzten Stand)';
  });
  for (const a of ['LGW', 'AMS', 'VIE', 'DUS', 'RTM', 'BRU', 'HAM', 'HEL', 'ARN', 'GOT']) for (const id of [a, a + '-Ankunft']) if (!bad.has(id)) ok[id] = now;
  val.okAt = ok; return val;
}
async function snapBuild(env, store) {
  const prev = await snapPrev(env), val = snapKeep(await partnerList(env), prev, Date.now());
  SNAP.val = val; SNAP.at = Date.now();
  if (store && env.SETTINGS) await env.SETTINGS.put('snap', JSON.stringify(val));
  return val;
}
async function snapGet(env, ctx) {
  const v = await snapPrev(env), now = Date.now();
  if (!v || now - SNAP.at > 20 * 60000) return snapBuild(env, false);
  if (now - SNAP.at > 50000 && now - SNAP.busy > 20000) { SNAP.busy = now; ctx.waitUntil(snapBuild(env, false).catch(() => {}).then(() => { SNAP.busy = 0; })); }
  return v;
}

// ---- YAFT: Flugnummer → Flugzeug (Kennung, Kennzeichen, Status) für mehrere Flüge auf einmal ----
async function yaftFlight(env, id) {
  const r = await fetch('https://yaft.live/api/v1/flight/' + id, { headers: { Authorization: 'Bearer ' + env.YAFT_KEY, Accept: 'application/json', 'User-Agent': 'Bandplan-INN/1.0 (privates Hobbyprojekt)' }, cf: { cacheTtl: 30, cacheEverything: true } });
  if (!r.ok) return null;
  const j = await r.json(), i = (j.detail && j.detail.info) || null;
  if (!i || !i.icao) return null;
  const bo = {};
  for (const [k, v] of Object.entries(j.boards || {})) bo[k] = { ap: v.airport, sched: v.scheduled, act: v.actual, est: v.estimated, st: v.statusText };
  return { hex: String(i.icao).toLowerCase(), cs: i.cs || '', reg: i.reg || '', type: i.type || '', status: i.status || '', ground: !!i.ground, dep: i.dep || null, schedDep: i.schedDep || null, arr: i.arr || null, touchdown: i.touchdown || null, depIata: i.depIata || null, arrIata: i.arrIata || i.knownArrIata || i.estArrIata || null, eta: i.etaMinutes == null ? null : i.etaMinutes, pct: i.percentComplete == null ? null : i.percentComplete, lpt: i.lastPositionTs || null, board: bo };
}

// ---- Startbeobachtung: Meldet ein Abflughafen „gestartet“, wird das Flugzeug rund um den Flughafen gesucht und mit der Flugnummer verknüpft ----
const OBS_APT = { LGW: [51.1481, -0.1903], VIE: [48.1103, 16.5697], DUS: [51.2895, 6.7668], BRU: [50.9014, 4.4844], HAM: [53.6304, 9.9882], BHX: [52.4539, -1.7480], HEL: [60.3172, 24.9633], ARN: [59.6519, 17.9186], GOT: [57.6628, 12.2798], MAN: [53.3537, -2.2750], EDI: [55.9500, -3.3725], BRS: [51.3827, -2.7191], NCL: [55.0375, -1.6917], LTN: [51.8747, -0.3683], STN: [51.8850, 0.2350], LCY: [51.5053, 0.0553], DUB: [53.4213, -6.2701], EIN: [51.4501, 5.3745], RTM: [51.9569, 4.4372], AMS: [52.3086, 4.7639], CPH: [55.6180, 12.6560], WAW: [52.1657, 20.9671], BLL: [55.7403, 9.1518] }, OBS_INN = [47.2602, 11.344];
const OBS_ICAO = { U2: ['EZY', 'EJU'], DS: ['EZS'], BA: ['BAW', 'EFW', 'CFE', 'SHT'], HV: ['TRA'], EW: ['EWG', 'EWL', 'EWE'], OS: ['AUA'], TB: ['JAF'], LS: ['EXS'], BY: ['TOM'], OR: ['TFL'], D8: ['NSZ', 'IBK', 'NOZ', 'NAX'], SK: ['SAS', 'SZS'], AY: ['FIN'], ZT: ['AWC'] };
const RAD = Math.PI / 180;
function distKm(a, b, c, d) { const p = (c - a) * RAD, q = (d - b) * RAD, x = Math.sin(p / 2) ** 2 + Math.cos(a * RAD) * Math.cos(c * RAD) * Math.sin(q / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); }
function brg(a, b, c, d) { const y = Math.sin((d - b) * RAD) * Math.cos(c * RAD), x = Math.cos(a * RAD) * Math.sin(c * RAD) - Math.sin(a * RAD) * Math.cos(c * RAD) * Math.cos((d - b) * RAD); return (Math.atan2(y, x) / RAD + 360) % 360; }
const adiffW = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
async function obsLoad(env) { try { return JSON.parse((await env.SETTINGS.get('obs')) || '{}'); } catch (e) { return {}; } }
// Vergleich der beiden Wege zur Tafel (Test): [Zeit, Antwortzeit direkt in ms, Alter des GitHub-Standes in s, Flüge mit anderem Stand, Fehler direkt] – landet in /obs unter „bt“
async function boardTest(env, obs) {
  const list = obs.bt || [], t = Date.now(), hr = +new Date(t).toLocaleString('en-GB', { timeZone: 'Europe/Vienna', hour: '2-digit', hour12: false });
  if (hr < 5 || hr >= 23 || (list.length && t / 1000 - list[list.length - 1][0] < 240)) return;
  const e = [], tk = await trkGet(env, false).catch(() => null), da = tk && tk.b && t / 1000 - tk.b.fetched < 600, b = da ? tk.b : await board(e, env), ms = da ? 0 : Date.now() - t;   // der Beobachter hat sie meist schon
  if (b && (b.arrivals.length || b.departures.length)) obs.board = b; obs.boardErr = e[0] || null;   // bei Fehlern bleibt der letzte Stand, die App nimmt dann den neueren von GitHub
  let age = null, diff = null;
  try {
    const r = await fetch('https://phildemil.github.io/Flugradar/data/state.json?x=' + t, { signal: AbortSignal.timeout(8000) }), g = (await r.json()).board;
    if (g) { age = Math.round(Date.now() / 1000 - g.fetched); if (b) { const m = x => new Map(['arrivals', 'departures'].flatMap(k => x[k].map(f => [k + f.flights[0], f.time + f.info]))), A = m(b), G = m(g); diff = [...A].filter(([k, v]) => G.get(k) !== v).length; } }
  } catch (er) {}
  obs.bt = list.concat([[Math.round(t / 1000), ms, age, diff, e[0] || null]]).slice(-300);
}
// ---- Rufzeichen mitschreiben (Beobachtung, wirkt noch nicht auf die Zuordnung) ----
// Das Rufzeichen sendet jeder Flieger selbst. Die Tafel nennt Flugnummer und Uhrzeit („gelandet 17:07“). Passt genau EIN Flieger der Airline
// zu dieser Uhrzeit im An- oder Abflug von INN, gehört sein Rufzeichen zu dieser Flugnummer. Sonst wird nichts notiert.
const CS_ICAO = { U2: ['EZY', 'EJU', 'EZS'], EC: ['EJU'], DS: ['EZS'], BA: ['BAW', 'EFW', 'CFE', 'SHT'], HV: ['TRA'], EW: ['EWG', 'EWL', 'EWE'], OS: ['AUA'], TB: ['JAF'], LS: ['EXS'], BY: ['TOM'], X3: ['TUI'], OR: ['TFL'], AY: ['FIN'], SK: ['SAS', 'SZS'], LH: ['DLH', 'CLH'], EN: ['DLA'], LO: ['LOT'], KL: ['KLM', 'KLC'], W6: ['WZZ', 'WUK', 'WMT'], FR: ['RYR'], LX: ['SWR'], '6H': ['ISR'], LG: ['LGL'], D8: ['NSZ', 'IBK', 'NOZ', 'NAX'], DY: ['NOZ', 'NAX'], ZT: ['AWC'] };
const CS_FAM = { A20N: 'A320', A21N: 'A321', A19N: 'A319', B38M: 'B738', E295: 'E195', E290: 'E190' };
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
    const d = distKm(a.lat, a.lon, OBS_INN[0], OBS_INN[1]); if (d > 111 || a.ground || a.alt > 5000 + d * 200) continue;
    if (a.rt && a.rt[2] >= 3 && a.rt[0] !== APT.icao && a.rt[1] !== APT.icao && !/^LOI/.test(a.rt[0]) && !/^LOI/.test(a.rt[1])) continue;   // fliegt regelmäßig woanders hin
    const q = a.trk == null || d < 15 ? null : Math.round(adiffW(a.trk, brg(a.lat, a.lon, OBS_INN[0], OBS_INN[1])));   // 0 = genau auf INN zu, 180 = genau weg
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
    for (const [t, d, alt, vr, q] of n.s) {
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
async function csWatch(env, obs) {
  const now = Date.now(), b = obs.board, hr = +new Date(now).toLocaleString('en-GB', { timeZone: 'Europe/Vienna', hour: '2-digit', hour12: false });
  if (hr < 5 || hr >= 23) { obs.near = {}; return; }
  const near = obs.near || (obs.near = {});
  csSample(near, await areaList([OBS_INN], null, 60, []), now);
  if (!b || !b.day) return;
  let log = null, adb = null, neu = 0;
  for (const [k, kind] of [['arrivals', 'A'], ['departures', 'D']]) for (const f of b[k]) {
    const m = /(gelandet|gestartet)\s+(\d{1,2}:\d{2})/i.exec(f.info || ''), key = hamKey(f.flights[0]); if (!m || !key) continue;
    const T = viennaMs(b.day, m[2]); if (now - T > 80 * 60000 || now < T) continue;
    if (!log) { try { log = JSON.parse((await env.SETTINGS.get('cslog')) || '{}'); } catch (e) { return; } }
    const L = log[key] || []; if (L.some(x => x[0] === b.day)) continue;
    const c = csMatch(near, f, kind, T); if (!c) continue;
    if (!adb) adb = (await adbLoad(env)).flights || {};
    const o = Object.values(adb).find(x => x.key === key && x.dir === kind && x.sd.slice(0, 10) === b.day);
    log[key] = L.concat([[b.day, c.n.cs, c.n.r || '', c.n.ty || '', kind, m[2], c.off, (o && o.cs) || '']]).slice(-14); neu++;   // Tag, Rufzeichen, Kennzeichen, Typ, An/Ab, Zeit, Abweichung min, Rufzeichen laut AeroDataBox
  }
  if (neu) await env.SETTINGS.put('cslog', JSON.stringify(log));
}
// ---- Innsbruck-Rufzeichen: welche Rufzeichen flogen in den letzten Wochen von oder nach INN? (Flughistorie von FlyItalyADSB, 1-mal je Tag geholt) ----
async function csiLoad(env) { try { return JSON.parse((await env.SETTINGS.get('csi')) || '{}'); } catch (e) { return {}; } }
async function csiUpdate(env) {
  if (!FIA.key) return;
  const c = await csiLoad(env), now = Date.now(), d = c.d || (c.d = {}), miss = [];
  for (let i = 1; i <= 6; i++) { const day = new Date(now - i * 86400e3).toISOString().slice(0, 10); if (i === 1 && new Date(now).getUTCHours() < 3) continue; for (const k of ['A', 'D']) if (!d[day + k]) miss.push([day, k]); }
  if (!miss.length || now - (c.t || 0) < 240000) return;
  c.t = now;
  for (const [day, k] of miss.slice(0, 2)) {
    try {
      const r = await fetch('https://api.flyitalyadsb.com/v2/flights/airport/INN?type=' + (k === 'A' ? 'arrivals' : 'departures') + '&date=' + day, { headers: { 'X-Api-Key': FIA.key, 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) continue;
      const L = (await r.json()).flights || [];
      d[day + k] = L.map(f => { const o = (k === 'A' ? f.from : f.to) || {}; return [String(f.callsign || '').trim(), o.airport || '', o.iata || '']; }).filter(x => /^[A-Z]{3}\d/.test(x[0]) && x[1] && x[1] !== APT.icao);
    } catch (e) {}
  }
  for (const k of Object.keys(d)) if (now - Date.parse(k.slice(0, 10)) > 28 * 86400e3) delete d[k];
  await env.SETTINGS.put('csi', JSON.stringify(c));
}
function csiMap(c) {   // Rufzeichen → { k: A/D, ic, ia, n }; fliegt eines uneinheitlich, zählt die häufigste Strecke
  const m = new Map();
  for (const [key, L] of Object.entries((c && c.d) || {})) for (const [cs, ic, ia] of L) { const o = m.get(cs) || m.set(cs, {}).get(cs), id = key.slice(10) + ic; (o[id] = o[id] || { k: key.slice(10), ic, ia, n: 0 }).n++; }
  return new Map([...m].map(([cs, o]) => [cs, Object.values(o).sort((a, b) => b.n - a.n)[0]]));
}
const PLACE_IATA = { amsterdam: 'AMS', wien: 'VIE', 'london lgw': 'LGW', 'london gatwick': 'LGW', eindhoven: 'EIN', rotterdam: 'RTM', manchester: 'MAN', bristol: 'BRS', birmingham: 'BHX', edinburgh: 'EDI', newcastle: 'NCL', hamburg: 'HAM', 'düsseldorf': 'DUS', 'brüssel': 'BRU', antwerpen: 'ANR', dublin: 'DUB', 'london ltn': 'LTN', 'london luton': 'LTN', 'london stn': 'STN', 'london stansted': 'STN', 'london lcy': 'LCY', 'london city': 'LCY', kopenhagen: 'CPH', billund: 'BLL', helsinki: 'HEL', stockholm: 'ARN', 'göteborg': 'GOT', warschau: 'WAW', 'tel aviv': 'TLV' };

// ---- Zuordnung: welches Flugzeug fliegt welchen Flug? Einmal zentral für alle Geräte ----
// Merkt sich zu jedem Flug der Tafel das Flugzeug, die Landung und den Start, aber nur für den Tag der Tafel: morgen fliegt dieselbe Nummer mit einem
// anderen Flugzeug. Die App zeigt das Ergebnis nur noch an. Grundsatz: lieber kein Flugzeug als ein falsches.
// Beweis (how): obs beim Start gesehen, pre Kennzeichen vom Startflughafen, cs Rufzeichen = Flugnummer, kn Rufzeichen bekannt, uml Umlauf, est Ausschluss
const ZU_RANG = { obs: 1, cs: 2, pre: 3, uml: 3, kn: 4, est: 9 }, ZU_M = 60000;
const zuId = (k, f) => (k === 'A' ? 'arr:' : 'dep:') + f.flights[0] + '@' + f.time;
const zuWeg = f => /annul|gestrichen|cancel/i.test(f.info || '');
const zuReg = r => String(r || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
function zuPaare(b, pT) {   // Umlauf: Ankunft → Abflug. Sicher bei fortlaufender Nummer oder wenn es keine zweite Möglichkeit gibt
  const al = f => String(f.flights[0] || '').split(' ')[0], nr = f => +String(f.flights[0] || '').split(' ')[1], A = (b.arrivals || []).filter(f => !zuWeg(f)).sort((x, y) => pT(x) - pT(y)), D = (b.departures || []).filter(f => !zuWeg(f));
  const ok = (a, d) => al(a) === al(d) && pT(d) >= pT(a) + 25 * ZU_M && pT(d) <= pT(a) + 180 * ZU_M, out = new Map(), fertig = new Set();
  for (const a of A) { const d = D.find(d => !out.has(d) && ok(a, d) && nr(d) === nr(a) + 1); if (d) { out.set(d, { a, sicher: true }); fertig.add(a); } }
  for (const a of A) {
    if (fertig.has(a)) continue; const c = D.filter(d => !out.has(d) && ok(a, d)).sort((x, y) => pT(x) - pT(y)); if (!c.length) continue;
    out.set(c[0], { a, sicher: c.length === 1 && !A.some(x => x !== a && !fertig.has(x) && ok(x, c[0])) });
  }
  return out;
}
function zuordnen(z, q) {
  const { board: b, trk, bound, snap, adb, now } = q; if (!b || !b.day) return z;
  if (!z || z.day !== b.day) z = { day: b.day, m: {}, log: [] };
  const m = z.m, zt = {}, V = s => zt[s] || (zt[s] = viennaMs(b.day, s)), T = f => { const x = /(\d{1,2}:\d{2})/.exec(f.info || ''); return V(x ? x[1] : f.time); }, pT = f => V(f.time);
  const icao = f => { const x = /^([A-Z0-9]{2})\s/.exec((f.flights[0] || '') + ' '); return (x && CS_ICAO[x[1]]) || []; }, ort = f => PLACE_IATA[String(f.place || '').toLowerCase().trim()], ll = f => OBS_APT[ort(f)];
  const nummer = (p, f) => (f.flights || []).some(n => { const x = /^([A-Z0-9]{2})\s*0*(\d+)([A-Z]?)$/.exec(String(n).trim()); return x && (CS_ICAO[x[1]] || []).some(i => p.cs === i + x[2] + x[3]); });
  const P = Object.entries(trk || {}).filter(([, x]) => x.a).map(([hex, x]) => { const a = x.a, d = distKm(a.lat, a.lon, OBS_INN[0], OBS_INN[1]); return { ...a, hex, kn: x.kn, d, age: now / 1000 - a.at, zu: a.trk == null || d < 3 ? null : adiffW(a.trk, brg(a.lat, a.lon, OBS_INN[0], OBS_INN[1])) }; }), by = new Map(P.map(p => [p.hex, p]));
  const sag = s => { z.log = z.log.concat([new Date(now).toLocaleTimeString('de-AT', { timeZone: 'Europe/Vienna' }) + ' ' + s]).slice(-60); };
  const merk = (id, p, how) => {
    const o = m[id]; if (o && o.hex === p.hex) { if (ZU_RANG[how] < ZU_RANG[o.how]) o.how = how; if (p.cs) o.cs = p.cs; if (p.reg) o.reg = p.reg; return o; }
    if (o && ZU_RANG[o.how] < ZU_RANG[how]) return o;                                    // Besseres bleibt
    for (const [k, v] of Object.entries(m)) if (k !== id && v.hex === p.hex && k.slice(0, 3) === id.slice(0, 3) && !v.land && !v.ziel && !(k[0] === 'd' && v.weg)) { if (ZU_RANG[v.how] <= ZU_RANG[how]) return o || null; delete m[k]; sag(k + ' frei'); }   // ein Flugzeug fliegt nur einen Flug
    sag(id + ' → ' + (p.reg || p.hex) + ' (' + how + ')'); return m[id] = { hex: p.hex, cs: p.cs || '', reg: p.reg || '', how, t: Math.round(now / 1000) };
  };
  const nie = z.nie || (z.nie = {}), raus = (id, hex, wort, nieMehr) => { sag(id + ' ' + wort + ' ' + ((m[id] || {}).reg || hex)); delete m[id]; if (nieMehr) nie[id + hex] = 1; };   // nie = dieses Flugzeug war es nachweislich nicht
  const frei = (p, k) => !Object.entries(m).some(([id, v]) => v.hex === p.hex && id.startsWith(k) && (!v.land && !v.ziel || p.at < (v.land || v.ziel) + 1800));   // eben gelandet: die letzte Stelle gehört noch zu diesem Flug, nicht zum nächsten aus demselben Ort
  const ank = p => now + (p.d * 1.1 / 800 * 60 + (p.ground ? 22 : 10)) * ZU_M, start = p => now - p.age * 1000 - (p.d * 1.05 / 800 * 60 + 5) * ZU_M;   // geschätzte Landung bzw. geschätzter Start
  const quer = (p, f, ab) => { const l = ll(f); return !!l && p.d > ab && distKm(l[0], l[1], p.lat, p.lon) > 120 && adiffW(brg(OBS_INN[0], OBS_INN[1], p.lat, p.lon), brg(OBS_INN[0], OBS_INN[1], l[0], l[1])) > 45; };
  const okA = (p, f, zeit = true) => {
    const off = (ank(p) - T(f)) / ZU_M;
    if (p.ground) { if (p.d <= 15) return Math.abs(now - T(f)) < 60 * ZU_M; const l = ll(f); return (!l || distKm(l[0], l[1], p.lat, p.lon) < 25) && (!zeit || off > -100 && off < 75); }
    if (p.d < 60 && p.vr > 500 && p.zu != null && p.zu > 100) return false;              // steigt und fliegt weg: ein Abflug
    if (p.d > 120 && p.zu != null && p.zu > 50) { const l = ll(f); if (l && distKm(l[0], l[1], p.lat, p.lon) > 150) return false; }   // unterwegs, aber nicht Richtung Innsbruck
    return !quer(p, f, 150) && !(zeit && p.d > 150 && Math.abs(off) > 60);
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
  for (const f of A) {
    const id = zuId('A', f), k = hamKey(f.flights[0]), inf = f.info || ''; if (zuWeg(f)) { delete m[id]; continue; }
    const g = /gelandet\s*(\d{1,2}:\d{2})?/i.exec(inf), nah = x => Math.abs(Date.parse(x) - pT(f)) < 6 * 3600e3; let o = m[id];
    const B = Bo.find(([x, v]) => x.split('@')[0] === k && now - v.t < 12 * 3600e3 && Math.abs(v.t - T(f)) < 8 * 3600e3);
    if (g && !o && B) merk(id, { hex: B[1].hex, cs: B[1].cs, reg: B[1].reg }, 'obs');      // schon gelandet, beim Start aber gesehen: für den Rückflug trotzdem merken
    if (!g && !(o && o.land)) {
      const S = ((snap && snap.flights) || []).find(x => x.key === k && x.reg && nah(x.sched)), X = Object.values(adb || {}).find(x => x.key === k && x.dir === 'A' && x.hex && nah(x.sa) && x.dep && Date.parse(x.dep) <= now); let p;
      if (B) o = merk(id, { hex: B[1].hex, cs: B[1].cs, reg: B[1].reg }, 'obs');
      if (p = P.find(p => nummer(p, f) && okA(p, f))) o = merk(id, p, 'cs');
      if (S && (p = P.find(p => zuReg(p.reg) === zuReg(S.reg) && okA(p, f, false)))) o = merk(id, p, 'pre');
      if (p = P.find(p => p.kn && p.kn[0] === 'A' && p.kn[4] === k && okA(p, f))) o = merk(id, p, 'kn');
      if (X && (p = by.get(X.hex)) && okA(p, f)) o = merk(id, p, 'kn');
      // Passt nicht mehr, oder vorbeigeflogen (war nah und entfernt sich wieder): loslassen
      if (o && o.how !== 'obs' && (p = by.get(o.hex))) {
        if (!p.ground && p.d > 3) o.dm = Math.min(o.dm || 9999, Math.round(p.d));
        if (p.age < 90 && !p.ground && (p.d > Math.max(85, o.dm + 30) && p.zu > 100 || p.d > 60 && p.alt < 8000 && p.vr <= 0 && distKm((ll(f) || [0, 0])[0], (ll(f) || [0, 0])[1], p.lat, p.lon) > 150)) raus(id, p.hex, 'vorbeigeflogen', 1);
        else if (p.age < 90 && (!okA(p, f, false) || o.how === 'kn' && !p.ground && !(p.kn && p.kn[4]) && (ank(p) - T(f)) / ZU_M < -45)) raus(id, p.hex, 'verworfen');
      }
    }
  }
  const offenA = () => A.filter(f => !zuWeg(f) && !/gelandet/i.test(f.info || '') && !m[zuId('A', f)]);
  eindeutig(offenA(), 'arr', 'kn', (p, f) => { if (!p.kn || p.kn[0] !== 'A' || p.kn[4] || !icao(f).includes(p.cs.slice(0, 3)) || (ort(f) ? p.kn[2] !== ort(f) : !p.kn[2]) || !okA(p, f)) return null; const off = (ank(p) - T(f)) / ZU_M; return off > (p.ground ? -70 : -45) && off < 75 ? Math.abs(off) : null; }, 20);   // in der Luft so viel zu früh: dann ist es ein anderer Flug
  const fam = x => CS_FAM[x] || x, typ = (p, f) => !p.type || !f.type || fam(p.type) === fam(f.type) || p.type.slice(0, 3) === String(f.type).slice(0, 3);
  eindeutig(offenA(), 'arr', 'est', (p, f) => { if (p.ground || p.age > 120 || p.d > 70 || p.alt > 15500 || p.kn && p.kn[2] && ort(f) && p.kn[2] !== ort(f) || !(p.vr < -150) || p.zu == null || p.zu > 60 || !icao(f).includes((p.cs || '').slice(0, 3)) || !typ(p, f)) return null; const off = Math.abs(now + (p.d / (Math.max(p.gs, 120) * 1.852 / 60) + 2) * ZU_M - T(f)) / ZU_M; return off < 20 ? off : null; }, 99);
  for (const f of A) {                                                                    // Landung: Tafel, am Boden gesehen, oder Signal kurz vor der Bahn abgerissen
    const o = m[zuId('A', f)]; if (!o) continue; const g = /gelandet\s*(\d{1,2}:\d{2})/i.exec(f.info || ''), p = by.get(o.hex);
    if (g) {                                                                              // Tafel sagt gelandet: war dieses Flugzeug da überhaupt in der Nähe?
      const L = V(g[1]) / 1000; if (!o.land && p && !p.ground && Math.abs(L - p.at) < 1500 && p.d > 40 + Math.max(0, L - p.at) * 0.25) { raus(zuId('A', f), p.hex, 'war zur Landung woanders:', 1); continue; }
      o.land = Math.round(L); o.lq = 'Tafel'; continue;
    } if (!p || o.lq === 'Tafel') continue;
    if (o.lq === 'Signal' && !p.ground && p.age < 40 && p.at > o.land + 20 && p.at < o.land + 480) { delete o.land; delete o.lq; sag(zuId('A', f) + ' doch noch in der Luft'); }
    if (o.land) continue;
    if (p.ground && p.d < 8) { o.land = Math.round(p.at); o.lq = 'Boden'; }
    else if (!p.ground && p.age > 45 && p.d < 8 && p.alt < 4500 && !(p.vr > 200)) { const l = p.at + p.d / (Math.max(p.gs || 0, 90) * 1.852 / 3600); if (l * 1000 <= now) { o.land = Math.round(l); o.lq = 'Signal'; } }
    if (o.land) sag(zuId('A', f) + ' gelandet (' + o.lq + ')');
  }
  // ----- Abflüge -----
  const paar = zuPaare(b, pT);
  for (const f of D) {
    const id = zuId('D', f), k = hamKey(f.flights[0]); if (zuWeg(f)) { delete m[id]; continue; } let o = m[id], p;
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
// Kurzfassung für die App; p = welchen Flug ein Flugzeug gerade fliegt
function zuAus(z, now) {
  if (!z) return null; const f = {}, p = {}; for (const [id, o] of Object.entries(z.m)) { const { t, dm, ...r } = o; f[id] = r; if (!o.hex) continue; const alt = p[o.hex], w = id[0] === 'd' ? (o.ziel && now / 1000 - o.ziel > 300 ? 0 : o.weg ? 3 : 1) : o.land ? (now / 1000 - o.land < 300 ? 1.5 : 0) : 2; if (w && (!alt || w > alt[1])) p[o.hex] = [id, w]; }
  return { day: z.day, f, p: Object.fromEntries(Object.entries(p).map(([h, v]) => [h, v[0]])) };
}
// ---- Beobachter (Durable Object): verfolgt die Innsbruck-Flüge vom Einschalten des Transponders bis nach der Landung und zeichnet die Spur auf ----
// Fragt gezielt nach Rufzeichen und Kennzeichen (bis 50 je Abfrage, weltweit, auch am Boden) – läuft unabhängig davon, ob die App offen ist.
const TK = { tick: 15000 };
const regForms = x => /^N\d/.test(x) ? [x] : [x.replace(/^([DGFI]|[A-Z0-9]{2})/, '$1-'), x];   // Kennzeichen mit und ohne Bindestrich abfragen
function csKeys(log) {   // mitgeschriebene Landungen/Starts: Rufzeichen → Flugnummer, nur wenn eindeutig und an mindestens 2 Tagen gesehen
  const m = new Map();
  for (const [key, L] of Object.entries(log || {})) for (const x of L) { const o = m.get(x[1]) || m.set(x[1], {}).get(x[1]), id = x[4] + key; o[id] = (o[id] || 0) + (x[7] === x[1] ? 2 : 1); }
  return new Map([...m].filter(([, o]) => Object.keys(o).length === 1 && Object.values(o)[0] >= 2).map(([cs, o]) => [cs, Object.keys(o)[0]]));
}
function tkWanted(board, csi, adb, snap, near, now, keys, zu) {   // Eintrag: [A/D, ICAO, IATA, wie oft gesehen, Flugnummer falls bekannt]
  const cs = new Map(), regs = new Map(), al = f => { const m = /^([A-Z0-9]{2})\s/.exec((f.flights[0] || '') + ' '); return (m && CS_ICAO[m[1]]) || []; };
  for (const [k, kind] of [['arrivals', 'A'], ['departures', 'D']]) for (const f of (board && board[k]) || []) {
    const inf = f.info || '', m = /(\d{1,2}:\d{2})/.exec(inf), T = viennaMs(board.day, m ? m[1] : f.time), M = 60000;
    if (/annul|gestrichen|cancel/i.test(inf)) continue;
    if (kind === 'A' ? /gelandet/i.test(inf) ? now - T > 10 * M : now - T > 120 * M || T - now > 300 * M : /gestartet/i.test(inf) ? now - T > 240 * M : T - now > 60 * M || now - T > 180 * M) continue;
    const ap = PLACE_IATA[String(f.place || '').toLowerCase().trim()], ic = al(f), key = hamKey(f.flights[0]);
    for (const [c, o] of csi) if (o.k === kind && ic.includes(c.slice(0, 3)) && (!ap || o.ia === ap)) { const y = keys && keys.get(c); cs.set(c, [kind, o.ic, o.ia, o.n, y && y[0] === kind ? y.slice(1) : null]); }
    const x = Object.values(adb || {}).find(q => q.key === key && q.dir === kind && Math.abs(Date.parse(kind === 'A' ? q.sa : q.sd) - T) < 6 * 3600e3);
    if (x && x.cs) { const y = cs.get(x.cs); cs.set(x.cs, [kind, (y && y[1]) || '', x.ap, (y && y[3]) || 0, key]); }   // AeroDataBox nennt das Rufzeichen zur Flugnummer
    if (kind === 'A') { const s = ((snap && snap.flights) || []).find(q => q.key === key && q.reg && Math.abs(Date.parse(q.sched) - T) < 6 * 3600e3); if (s) regs.set(s.reg.replace(/-/g, ''), ['A', '', s.ap, 0, key]); }   // Kennzeichen vom Abflughafen
    for (const n of Object.values(near || {})) if (ic.includes(n.cs.slice(0, 3)) && !cs.has(n.cs)) cs.set(n.cs, null);   // im Anflug gesehen, Strecke noch unbekannt
  }
  // Schon zugeordnete Flugzeuge über ihr Kennzeichen weiterverfolgen, egal mit welchem Rufzeichen: Ankünfte bis zur Landung, danach denselben Flieger als Abflug
  if (zu && board && zu.day === board.day) for (const [k, kind] of [['arrivals', 'A'], ['departures', 'D']]) for (const f of board[k] || []) {
    const o = zu.m[zuId(kind, f)]; if (!o || !o.reg || o.land || o.ziel || kind === 'D' && now - viennaMs(board.day, f.time) > 300 * 60000) continue;
    regs.set(zuReg(o.reg), [kind, '', PLACE_IATA[String(f.place || '').toLowerCase().trim()] || '', 0, hamKey(f.flights[0]), 1]);
  }
  return { cs, regs };
}
function tkPoint(tr, a, t) {   // Punkt anhängen, Geraden ausdünnen
  const p = [a.lat, a.lon, t, a.ground ? 0 : a.alt], P = tr.p, l = P[P.length - 1], v = P[P.length - 2];
  if (l && (t <= l[2] || distKm(l[0], l[1], p[0], p[1]) < (a.ground ? 0.05 : 0.3))) return;
  if (l && v && t - v[2] < 75 && !a.ground && adiffW(brg(v[0], v[1], l[0], l[1]), brg(l[0], l[1], p[0], p[1])) < 2 && Math.abs(p[3] - v[3]) < 2500) P[P.length - 1] = p; else P.push(p);
  if (P.length > 500) P.splice(1, 1);
}
export class Tracker {
  constructor(state, env) { this.s = state; this.env = env; this.T = null; this.c = { at: 0, csiAt: 0, n: 0 }; }
  async load() { if (!this.T) this.T = (await this.s.storage.get('tr')) || { t: {}, at: 0 }; return this.T; }
  async fetch(req) {
    const T = await this.load(), u = new URL(req.url), full = u.searchParams.get('tr') === '1', now = Math.floor(Date.now() / 1000);
    if (!(await this.s.storage.getAlarm())) await this.s.storage.setAlarm(Date.now() + 500);
    const trk = Object.values(T.t).filter(x => now - x.a.at < 1500).map(x => ({ ...x.a, kn: x.kn, ...(full ? { tr: x.p } : {}) }));
    return new Response(JSON.stringify({ at: T.at, trk, zu: zuAus(T.z, now * 1000), ...(T.b ? { b: T.b } : {}), ...(u.searchParams.get('log') ? { log: (T.z && T.z.log) || [] } : {}), info: { tafel: { um: T.bAt || 0, heute: T.bN || null, fehler: T.bErr || null }, gesucht: T.w || 0, naechster: T.next || 0, fehler: T.err || null, verbraucht: T.used || null } }), { headers: { 'Content-Type': 'application/json' } });
  }
  // Flugtafel: eine Abfrage für alle Geräte
  async tafel(now) {
    const T = this.T, hr = +new Date(now).toLocaleString('en-GB', { timeZone: 'Europe/Vienna', hour: '2-digit', hour12: false }); if (hr < 5 || hr >= 23) return;
    const nah = b => ['arrivals', 'departures'].some(k => (b[k] || []).some(f => { if (/gelandet|gestartet|annul|gestrichen|cancel/i.test(f.info || '')) return false; const m = /(\d{1,2}:\d{2})/.exec(f.info || ''), t = viennaMs(b.day, m ? m[1] : f.time); return Math.abs(t - now) < 10 * 60000 || t < now && now - t < 90 * 60000; }));
    if (now - (T.bAt || 0) < (T.b && T.b.day && nah(T.b) ? 55000 : 115000)) return;
    T.bAt = now; const e = [], b = await board(e, this.env), d = new Date(now).toLocaleDateString('sv-SE', { timeZone: 'Europe/Vienna' }); T.bErr = e[0] || null; T.bN = { d, n: (T.bN && T.bN.d === d ? T.bN.n : 0) + 1 };
    if (b && (b.arrivals.length || b.departures.length)) T.b = b;
  }
  async alarm() {
    let next = 60000;
    try { next = await this.tick(); } catch (e) { (await this.load()).err = String(e.message || e).slice(0, 120); }
    this.T.next = next; await this.s.storage.setAlarm(Date.now() + next);
  }
  async tick() {
    const env = this.env, T = await this.load(), now = Date.now(), c = this.c; FIA.key = (env.FLYITALY_KEY || '').trim();
    if (!FIA.key) return 600000;
    const js = async k => { try { return JSON.parse((await env.SETTINGS.get(k)) || '{}'); } catch (e) { return {}; } };
    if (now - c.at > 60000) { const o = await js('obs'); c.board = o.board; c.near = o.near; c.adb = (await js('adb')).flights; c.snap = await js('snap'); c.bound = o.bound; c.at = now; }
    await this.tafel(now).catch(e => { T.bErr = String(e.message || e).slice(0, 80); }); if (T.b && (!c.board || (T.b.fetched || 0) > (c.board.fetched || 0))) c.board = T.b;
    if (!c.csi || now - c.csiAt > 600000) { c.csi = csiMap(await csiLoad(env)); c.keys = csKeys(await js('cslog')); c.csiAt = now; }
    const w = c.board && c.board.day ? tkWanted(c.board, c.csi, c.adb, c.snap, c.near, now, c.keys, T.z) : { cs: new Map(), regs: new Map() };
    for (const x of Object.values(T.t)) if (x.a.cs && now / 1000 - x.a.at < 1200 && !w.cs.has(x.a.cs)) w.cs.set(x.a.cs, x.kn);
    T.w = w.cs.size + w.regs.size;
    for (const [h, x] of Object.entries(T.t)) if (now / 1000 - x.a.at > 1500) delete T.t[h];
    if (!T.w) { T.z = zuordnen(T.z, { board: c.board, trk: T.t, bound: c.bound, snap: c.snap, adb: c.adb, now }); T.at = Math.floor(now / 1000); await this.s.storage.put('tr', T); return 120000; }
    const L = [...w.cs.keys()].sort((a, b) => ((w.cs.get(b) || [])[3] || 0) - ((w.cs.get(a) || [])[3] || 0)).slice(0, 150), jobs = [];
    for (let i = 0; i < L.length; i += 50) jobs.push('callsign/' + L.slice(i, i + 50).join(','));
    if (w.regs.size && c.n++ % 2 === 0) jobs.push('reg/' + [...w.regs.keys()].slice(0, 25).flatMap(regForms).join(','));
    let err = null;
    await Promise.all(jobs.map(async j => {
      const r = await fetch('https://api.flyitalyadsb.com/v2/' + j + ',?fields=light', { headers: { 'X-Api-Key': FIA.key, 'User-Agent': UA }, signal: AbortSignal.timeout(8000) }).catch(e => { err = e.name; return null; });
      if (!r || r.status === 404) return; if (!r.ok) { err = 'HTTP ' + r.status; return; }
      T.used = +r.headers.get('x-fia-used-month') || T.used;
      const J = await r.json(), at0 = tSec(num(J.now) || now);
      for (const raw of J.ac || []) {
        const a = slim(raw); if (!a || !a.hex) continue;
        const at = at0 - (a.seen || 0); if (at0 - at > 300) continue;
        const k1 = w.cs.get(a.cs) || null, k2 = w.regs.get((a.reg || '').replace(/-/g, '')) || null, kn = k2 && !(k1 && k1[4]) && (k2[5] || !(a.ground === false && !k1)) ? k2 : k1, o = T.t[a.hex];
        if (o && o.a.cs !== a.cs && a.cs && o.a.cs && at - o.a.at > 0) delete T.t[a.hex];   // neues Rufzeichen: neuer Flug, neue Spur
        const x = T.t[a.hex] || (T.t[a.hex] = { p: [], a: null, kn }); if (x.a && at < x.a.at) continue;
        delete a.seen; delete a.desc; x.a = { ...a, at }; x.kn = kn || x.kn; tkPoint(x, a, at);
      }
    }));
    // Im Inntal reißt das eine Netz oft ab: nahe Flieger ohne frisches Signal beim zweiten Netz nachfragen, höchstens alle 28 s
    const still = Object.values(T.t).filter(x => x.a && !x.a.ground && x.kn && now / 1000 - x.a.at > 25 && now / 1000 - x.a.at < 600 && distKm(x.a.lat, x.a.lon, OBS_INN[0], OBS_INN[1]) < 75).slice(0, 4);
    if (still.length && now - (c.lolAt || 0) > 28000) {
      c.lolAt = now;
      for (const s of await hexList(still.map(x => x.a.hex), [], true).catch(() => [])) { const x = T.t[s.hex], at = now / 1000 - (s.seen || 0); if (!x || at < x.a.at + 3 || s.cs && x.a.cs && s.cs !== x.a.cs) continue; const { seen, desc, rt, ...a } = s; x.a = { ...x.a, ...a, at }; tkPoint(x, a, at); }
    }
    T.z = zuordnen(T.z, { board: c.board, trk: T.t, bound: c.bound, snap: c.snap, adb: c.adb, now });
    T.err = err; T.at = Math.floor(now / 1000); await this.s.storage.put('tr', T);
    return err === 'HTTP 429' ? 60000 : TK.tick * Math.max(1, Math.ceil(jobs.length / 2));
  }
}
async function trkGet(env, full, log) {
  if (!env.TRACK) return null;
  const r = await env.TRACK.get(env.TRACK.idFromName('inn')).fetch('https://t/get?' + (full ? 'tr=1' : '') + (log ? '&log=1' : '')); return r.json();
}
async function observeStarts(env) {
  if (!env.SETTINGS) return 'kein Speicher';
  const obs = await obsLoad(env); obs.bound = obs.bound || {}; obs.deps = obs.deps || {};
  const now = Date.now(), pl = await snapBuild(env, true);
  for (const f of pl.flights) if (f.dep && f.sched && !(f.src && (obs.deps[f.key + '@' + f.sched.slice(0, 10)] || {}).kind === 'Start')) obs.deps[f.key + '@' + f.sched.slice(0, 10)] = { ap: f.ap, dep: f.dep, sched: f.sched, kind: f.depKind, st: f.status };
  for (const [k, v] of Object.entries(obs.deps)) if (now - Date.parse(v.dep) > 36 * 3600e3) delete obs.deps[k];
  for (const [k, v] of Object.entries(obs.bound)) if (now - v.t > 36 * 3600e3) delete obs.bound[k];
  const taken = new Set(Object.values(obs.bound).map(v => v.hex)), log = [];
  const todo = Object.entries(obs.deps).filter(([k, v]) => OBS_APT[v.ap] && v.kind === 'Start' && !obs.bound[k] && now - Date.parse(v.dep) <= 30 * 60000 && now - Date.parse(v.dep) >= -60000);
  const cache = {};
  for (const [k, v] of todo) {
    const al = /^([A-Z0-9]{2})/.exec(k)[1], icaos = OBS_ICAO[al];
    if (!icaos) { log.push(k + ': Airline unbekannt'); continue; }
    const [la, lo] = OBS_APT[v.ap];
    if (!cache[v.ap]) { try { cache[v.ap] = await areaList([[la, lo]], null, 120, log); } catch (e) { cache[v.ap] = null; log.push(v.ap + ': ' + e.message); } }
    const ac = cache[v.ap]; if (!ac) continue;
    const el = (now - Date.parse(v.dep)) / 60000, toInn = brg(la, lo, OBS_INN[0], OBS_INN[1]);
    let c = ac.filter(a => a.cs && icaos.includes(a.cs.slice(0, 3)) && !taken.has(a.hex) && !a.ground && a.alt != null && a.alt > 500
      && adiffW(brg(la, lo, a.lat, a.lon), toInn) <= 50 && (a.trk == null || adiffW(a.trk, toInn) <= 70)
      && distKm(la, lo, a.lat, a.lon) <= el * 14 + 25 && distKm(la, lo, a.lat, a.lon) >= Math.max(0, el * 3 - 10));
    c = c.filter(a => !(a.rt && a.rt[2] >= 3 && a.rt[0] !== APT.icao && a.rt[1] !== APT.icao && !/^LOI/.test(a.rt[0]) && !/^LOI/.test(a.rt[1])));   // fliegt laut Netz regelmäßig woanders hin
    if (c.length > 1) { const z = c.filter(a => a.rt && a.rt[1] === APT.icao); if (z.length === 1) c = z; }   // mehrere Kandidaten: nur einer fliegt diese Strecke regelmäßig
    if (c.length === 1) { obs.bound[k] = { hex: c[0].hex, cs: c[0].cs, reg: c[0].reg, ap: v.ap, t: now }; taken.add(c[0].hex); log.push(k + ' → ' + c[0].cs); }
    else log.push(k + ': ' + c.length + ' Kandidaten');
  }
  try { await boardTest(env, obs); } catch (e) {}
  try { await csWatch(env, obs); } catch (e) { log.push('Rufzeichen: ' + (e.message || e)); }
  obs.last = now; obs.log = (obs.log || []).concat(log.map(x => new Date(now).toLocaleString('sv-SE', { timeZone: 'Europe/Vienna' }).slice(5, 16) + ' ' + x)).slice(-80);   // Verlauf, um Fehlgriffe nachzusehen
  await env.SETTINGS.put('obs', JSON.stringify(obs));
  return log.join('; ') || 'nichts zu tun';
}

// ---- Einstellungen für alle Geräte (Cloudflare KV) ----
const COLK = ['flight', 'dest', 'open', 'close', 'status', 'inb', 'bags', 'std', 'airline', 'info'];
const ACODE = /^[A-Z0-9]{2,3}$/;
function cleanSettings(x) {
  const n = (v, a, b) => (typeof v === 'number' && isFinite(v) && v >= a && v <= b ? Math.round(v) : undefined);
  const out = { rules: { airlines: {}, hidden: [], removed: {} }, cols: { order: [], hidden: [] } };
  const r = (x && x.rules) || {};
  for (const [c, v] of Object.entries(r.airlines || {})) {
    if (!ACODE.test(c) || !v) continue;
    const o = {}, a = n(v.open, 0, 600), b = n(v.close, 0, 300);
    if (a !== undefined) o.open = a;
    if (b !== undefined) o.close = b;
    if (Object.keys(o).length) out.rules.airlines[c] = o;
  }
  out.rules.hidden = (Array.isArray(r.hidden) ? r.hidden : []).filter(c => ACODE.test(c)).slice(0, 100);
  for (const [c, d] of Object.entries(r.removed || {})) if (ACODE.test(c) && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(d))) out.rules.removed[c] = String(d);
  const k = (x && x.cols) || {};
  out.cols.order = (Array.isArray(k.order) ? k.order : []).filter(c => COLK.includes(c));
  out.cols.hidden = (Array.isArray(k.hidden) ? k.hidden : []).filter(c => COLK.includes(c));
  const BCK = ['time', 'flight', 'place', 'airline', 'type', 'live', 'tafel'], bc = (x && x.bcols) || {};
  out.bcols = {};
  for (const kd of ['arr', 'dep']) {
    const q = bc[kd] || {};
    out.bcols[kd] = { order: (Array.isArray(q.order) ? q.order : []).filter(c => BCK.includes(c)), hidden: (Array.isArray(q.hidden) ? q.hidden : []).filter(c => BCK.includes(c)) };
  }
  out.ciView = x && x.ciView === 'gantt' ? 'gantt' : 'table';
  out.range = [50, 100, 200, 1000].includes(x && x.range) ? x.range : 100;
  out.others = !!(x && x.others);
  return out;
}


// ---- Gatwick: Abflüge nach Innsbruck laut Flughafen-Website (robots.txt erlaubt alles) ----
async function lgwDepartures() {
  const u = 'https://www.gatwickairport.com/on/demandware.store/Sites-Gatwick-Site/en_GB/LiveFlights-FetchFlights?page=1&terminal=&destination=D&search=Innsbruck';
  const r = await fetch(u, { headers: { 'User-Agent': 'Bandplan-INN/1.0 (privates Hobbyprojekt)' }, cf: { cacheTtl: 60, cacheEverything: true } });
  if (!r.ok) throw new Error('Gatwick HTTP ' + r.status);
  const html = await r.text();
  const out = [];
  for (const m of html.matchAll(/<tr class="flight-line[^"]*" id="([A-Z0-9]+)_(\d{4}-\d{2}-\d{2})_D">([\s\S]*?)<\/tr>/g)) {
    const cells = [...m[3].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(x => x[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
    const st = (cells.find(c => /^(Departed|Boarding|Gate|Delayed|On time|Cancelled|Go to|Final|Check|Landed)/i.test(c)) || '');
    out.push({ flight: m[1], date: m[2], sched: cells[1] || '', dest: cells[2] || '', status: st, departed: (/^Departed\s+(\d{1,2}:\d{2})/i.exec(st) || [])[1] || null });
  }
  return out;
}
export default {
  async scheduled(event, env, ctx) {
    FIA.key = (env.FLYITALY_KEY || '').trim();
    ctx.waitUntil(kickGithub(env).then(r => console.log('cron', r)));
    ctx.waitUntil(adbTick(env).then(r => console.log('adb', r)).catch(e => console.log('adb-Fehler', e.message)));
    ctx.waitUntil(csiUpdate(env).catch(e => console.log('csi-Fehler', e.message)));
    ctx.waitUntil(trkGet(env, false).then(r => console.log('Beobachter', JSON.stringify(r && r.info))).catch(e => console.log('Beobachter-Fehler', e.message)));   // hält den Beobachter am Laufen
    ctx.waitUntil(observeStarts(env).then(r => console.log('obs', r)).catch(e => console.log('obs-Fehler', e.message)));
  },
  async fetch(request, env, ctx) {
    FIA.key = (env.FLYITALY_KEY || '').trim();
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const url = new URL(request.url);
    if (url.pathname === '/ams') {
      try { return new Response(await amsFlights(env), { headers: { ...CORS, 'Cache-Control': 'no-store' } }); }
      catch (e) { return new Response(JSON.stringify({ error: String(e.message || e) }), { status: 502, headers: CORS }); }
    }
    if (url.pathname === '/settings') {
      if (!env.SETTINGS) return new Response(JSON.stringify({ error: 'kein Speicher' }), { status: 502, headers: CORS });
      if (request.method === 'POST') {
        const txt = await request.text();
        if (txt.length > 20000) return new Response(JSON.stringify({ error: 'zu gross' }), { status: 413, headers: CORS });
        let j; try { j = JSON.parse(txt); } catch (e) { return new Response(JSON.stringify({ error: 'kein JSON' }), { status: 400, headers: CORS }); }
        const out = cleanSettings(j); out.t = Date.now();
        await env.SETTINGS.put('s', JSON.stringify(out));
        return new Response(JSON.stringify(out), { headers: { ...CORS, 'Cache-Control': 'no-store' } });
      }
      return new Response((await env.SETTINGS.get('s')) || '{}', { headers: { ...CORS, 'Cache-Control': 'no-store' } });
    }
    if (url.pathname === '/lgw') {
      try { return new Response(JSON.stringify({ airport: 'LGW', flights: await lgwDepartures() }), { headers: { ...CORS, 'Cache-Control': 'no-store' } }); }
      catch (e) { return new Response(JSON.stringify({ error: String(e.message || e) }), { status: 502, headers: CORS }); }
    }
    if (url.pathname === '/partners') {
      return new Response(JSON.stringify(await snapGet(env, ctx)), { headers: { ...CORS, 'Cache-Control': 'no-store' } });
    }
    if (url.pathname === '/yaft') {
      // Offizielle YAFT-API mit persönlichem Schlüssel (600 Abfragen/min), nur lesend und nur bekannte Pfade, kurz zwischengespeichert.
      const p = url.searchParams.get('p') || '';
      if (!env.YAFT_KEY) return new Response(JSON.stringify({ error: 'kein Schlüssel' }), { status: 502, headers: CORS });
      if (!/^(airport\/[A-Z]{3,4}|flight\/[A-Za-z0-9]{3,8}|regnr\/[A-Za-z0-9-]{3,8})$/.test(p)) return new Response(JSON.stringify({ error: 'Pfad nicht erlaubt' }), { status: 400, headers: CORS });
      try {
        const r = await fetch('https://yaft.live/api/v1/' + p, { headers: { Authorization: 'Bearer ' + env.YAFT_KEY, Accept: 'application/json', 'User-Agent': 'Bandplan-INN/1.0 (privates Hobbyprojekt)' }, cf: { cacheTtl: 20, cacheEverything: true } });
        return new Response(await r.text(), { status: r.status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      } catch (e) { return new Response(JSON.stringify({ error: String(e.message || e) }), { status: 502, headers: CORS }); }
    }
    if (url.pathname === '/yaftinn') {
      if (!env.YAFT_KEY) return new Response(JSON.stringify({ error: 'kein Schlüssel' }), { status: 502, headers: CORS });
      try { return new Response(JSON.stringify(await cached('yinn', 10, () => yaftInn(env), ctx)), { headers: { ...CORS, 'Cache-Control': 'no-store' } }); }
      catch (e) { return new Response(JSON.stringify({ error: String(e.message || e) }), { status: 502, headers: CORS }); }
    }
    if (url.pathname === '/yaftf') {
      if (!env.YAFT_KEY) return new Response(JSON.stringify({ error: 'kein Schlüssel' }), { status: 502, headers: CORS });
      const ids = [...new Set((url.searchParams.get('ids') || '').split(',').filter(x => /^[A-Za-z0-9]{3,8}$/.test(x)))].slice(0, 16);
      const out = {};
      await Promise.all(ids.map(async id => { try { const v = await yaftFlight(env, id); if (v) out[id] = v; } catch (e) {} }));
      return new Response(JSON.stringify({ generated: Math.floor(Date.now() / 1000), flights: out }), { headers: { ...CORS, 'Cache-Control': 'no-store' } });
    }
    if (url.pathname === '/cslog') return new Response((await env.SETTINGS.get('cslog')) || '{}', { headers: { ...CORS, 'Cache-Control': 'no-store' } });
    if (url.pathname === '/trk') return new Response(JSON.stringify(await trkGet(env, url.searchParams.get('tr') === '1', url.searchParams.get('log') === '1')), { headers: { ...CORS, 'Cache-Control': 'no-store' } });
    if (url.pathname === '/obs') {
      if (!env.SETTINGS) return new Response(JSON.stringify({ error: 'kein Speicher' }), { status: 502, headers: CORS });
      let obs = await obsLoad(env);
      if (url.searchParams.get('run') === '1' && Date.now() - (obs.last || 0) > 60000) { try { await observeStarts(env); obs = await obsLoad(env); } catch (e) { obs.error = String(e.message || e); } }
      return new Response(JSON.stringify({ bound: obs.bound || {}, deps: obs.deps || {}, last: obs.last || 0, log: obs.log || [], bt: obs.bt || [], error: obs.error || null }), { headers: { ...CORS, 'Cache-Control': 'no-store' } });
    }
    if (url.pathname === '/robots.txt') return new Response('User-agent: *\nAllow: /state\nAllow: /hex\nAllow: /area\nAllow: /ams\nAllow: /settings\nDisallow: /\n', { headers: { 'Content-Type': 'text/plain' } });
    // /area?pts=lat,lon|lat,lon&pre=EZY,TRA: Flugzeuge rund um bis zu 8 Punkte (Startflughäfen und Strecke, Radius r NM, max. 120), nur die
    // angegebenen Airlines – damit Anflüge nach INN schon ab dem Start (London, Amsterdam …) sichtbar sind.
    if (url.pathname === '/area') {
      const R = Math.min(120, Math.max(20, +url.searchParams.get('r') || 60)), errors = [];   // Radius in NM
      return new Response(JSON.stringify({ generated: Math.floor(Date.now() / 1000), aircraft: await areaList(qPts(url), qPre(url), R, errors), errors }), { headers: { ...CORS, 'Cache-Control': 'no-store' } });
    }
    // /hex?ids=abc123,def456: einzelne Flugzeuge nach Kennung, auch weit außerhalb des Umkreises (z. B. Abflug
    // nach Edinburgh eine Stunde nach dem Start). Höchstens 12 Kennungen, je 10 s zwischengespeichert.
    if (url.pathname === '/hex') {
      const errors = [];
      return new Response(JSON.stringify({ generated: Math.floor(Date.now() / 1000), aircraft: await hexList(qIds(url, 'ids', 40), errors), errors }), { headers: { ...CORS, 'Cache-Control': 'no-store' } });
    }
    if (url.pathname !== '/state') {
      return new Response(JSON.stringify({ ok: true, hint: '/state liefert Positionen und Flughafentafel für INN' }), { headers: CORS });
    }
    const [posAll, brdW] = await Promise.all([
      cached('pos', 12, () => { const e = []; return positions(e).then(v => ({ ...v, errs: e })); }, ctx),
      cached('board', 20, () => obsLoad(env).then(o => ({ b: o.board || null, errs: o.boardErr ? [o.boardErr] : [] })), ctx),
    ]);
    // ?net=fia oder ?net=lol: nur dieses eine Netz zeigen (zum Vergleichen)
    const net = { fia: 'FlyItalyADSB', lol: 'adsb.lol' }[url.searchParams.get('net')] || null, nowMs = Date.now(), nets = {};
    for (const [n] of SOURCES) { const L = PS.last[n]; nets[n] = { n: L ? L.v.aircraft.length : null, alter: L ? Math.round((nowMs - L.t) / 1000) : null, pause: Math.max(0, Math.ceil((PS.wait[n] - nowMs) / 1000)) }; }
    const one = net && PS.last[net], pos = !net ? posAll : { ...posAll, source: net, at: one ? one.v.at : Math.floor(nowMs / 1000), aircraft: one && nowMs - one.t < 120000 ? one.v.aircraft : [] };
    const errors = [...pos.errs, ...brdW.errs];
    // Ein Paket: ?hex=… (verfolgte Flieger außerhalb des Umkreises) und ?pts=…&pre=…&r=… (Startflughäfen) kommen gleich mit
    const have = new Set(pos.aircraft.map(a => a.hex)), P = qPts(url), PR = qPre(url);
    const [far, area] = await Promise.all([hexList(qIds(url, 'hex', 40).filter(h => !have.has(h)), errors, net === 'adsb.lol').catch(() => []), P.length && PR.size ? areaList(P, PR, Math.min(120, Math.max(20, +url.searchParams.get('r') || 60)), errors, net === 'adsb.lol').catch(() => null) : null]);
    const full = url.searchParams.get('tr') === '1', tk = net === 'adsb.lol' ? null : await cached('trk' + full, full ? 12 : 8, () => trkGet(env, full), ctx).catch(() => null);   // verfolgte Innsbruck-Flüge, mit tr=1 samt ganzer Spur
    const brd = tk && tk.b && (!brdW.b || tk.b.fetched > (brdW.b.fetched || 0)) ? tk.b : brdW.b;
    const out = {
      _lizenz: 'Positionen: FlyItalyADSB (flyitalyadsb.com, CC BY-SA 4.0), adsb.lol (ODbL 1.0). Flugtafel: Flughafen Innsbruck.',
      generated: pos.at, source: pos.source, airport: APT, aircraft: [...pos.aircraft, ...far.filter(a => !have.has(a.hex))], ...(area ? { area } : {}), ...(tk && tk.trk ? { trk: tk.trk } : {}), ...(tk && tk.zu ? { zu: tk.zu } : {}), nets, v: 2, board: brd, errors,
    };
    return new Response(JSON.stringify(out), { headers: { ...CORS, 'Cache-Control': 'no-store' } });
  },
};
