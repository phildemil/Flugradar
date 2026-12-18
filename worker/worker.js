// Flugradar INN – Cloudflare Worker
// Holt bei Bedarf frische Flugzeugpositionen (adsb.lol, ersatzweise adsb.fi) und die Innsbrucker Flughafentafel
// und gibt beides als JSON an die App. Zwischenspeicher: Positionen 15 s, Tafel 60 s – so werden die Quellen
// höchstens alle paar Sekunden gefragt, egal wie viele Geräte die App offen haben.
// Daten: adsb.lol unter ODbL 1.0, adsb.fi nur privat/nicht-kommerziell, Tafel © Flughafen Innsbruck.

const APT = { icao: 'LOWI', iata: 'INN', name: 'Innsbruck', lat: 47.2602, lon: 11.3439 };
const RADIUS_NM = 250;
const BOARD_URL = 'https://www.innsbruck-airport.com/';
const UA = 'Mozilla/5.0 (compatible; flugradar; +https://github.com/phildemil/Flugradar)';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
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
  };
}

async function getJSON(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

async function positions(errors) {
  const src = [
    ['adsb.lol', `https://api.adsb.lol/v2/point/${APT.lat}/${APT.lon}/${RADIUS_NM}`],
    ['adsb.fi', `https://opendata.adsb.fi/api/v2/lat/${APT.lat}/lon/${APT.lon}/dist/${RADIUS_NM}`],
  ];
  for (const [name, url] of src) {
    try {
      const j = await getJSON(url);
      const ac = (j.ac || j.aircraft || []).map(slim).filter(Boolean);
      if (ac.length) return { source: name, aircraft: ac, at: Math.floor((num(j.now) || Date.now()) / 1000) };
      errors.push(name + ': leere Antwort');
    } catch (e) { errors.push(name + ': ' + e.message); }
  }
  return { source: null, aircraft: [], at: Math.floor(Date.now() / 1000) };
}

// Flughafentafel mit HTMLRewriter lesen – gleiche Felder wie scripts/update.py
async function board(errors) {
  let res;
  try {
    res = await fetch(BOARD_URL, { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: AbortSignal.timeout(7000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
  } catch (e) { errors.push('Flugtafel: ' + e.message); return null; }
  const b = { fetched: Math.floor(Date.now() / 1000), updated: null, day: null, arrivals: [], departures: [] };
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
      .on(`${base} .flights-airport`, { text(t) { if (cur) cur.place += ' ' + t.text; } })
      .on(`${base} .flights-info`, { text(t) { if (cur) cur.info += ' ' + t.text; } });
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
// Cloudflare aus teils langsam). Nur beim allerersten Aufruf wird gewartet. Es werden nur fertige Werte gespeichert –
// Workers erlauben nicht, einen laufenden Abruf mit anderen Anfragen zu teilen.
async function cached(key, ttl, make, ctx) {
  const e = MEM.get(key), now = Date.now();
  const refresh = async () => { const val = await make(); MEM.set(key, { at: Date.now(), val, busy: false }); return val; };
  if (!e) return refresh();
  if (now - e.at >= ttl * 1000 && !(e.busy && now - e.busyAt < 20000)) {
    e.busy = true; e.busyAt = now;
    ctx.waitUntil(refresh().catch(() => { e.busy = false; }));
  }
  return e.val;
}


// ---------- Tagesbahn (Trace) -> Start-/Landeflughafen ----------
// Flughäfen (OurAirports, gemeinfrei) werden beim Bau eingesetzt: [icao,iata,lat,lon,name,ort]
const AIRPORTS = /*AIRPORTS*/[]/*END*/;
const hav = (a, b, c, d) => { const p = Math.PI / 180, x = Math.sin((c - a) * p / 2) ** 2 + Math.cos(a * p) * Math.cos(c * p) * Math.sin((d - b) * p / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };
function nearApt(lat, lon, maxKm) {
  let best = null, bd = 1e9;
  for (const a of AIRPORTS) { const d = hav(lat, lon, a[2], a[3]); if (d < bd) { bd = d; best = a; } }
  return best && bd <= maxKm ? { icao: best[0], iata: best[1], name: best[4], place: best[5], km: +bd.toFixed(1) } : null;
}
// Liefert Legs: { kind:'takeoff'|'landing', t (Unix s), apt, sure } – sure=true, wenn Boden->Luft bzw. Luft->Boden aufgezeichnet wurde
function legsOf(tr) {
  const out = []; let prev = null; const ts = tr.timestamp;
  for (const p of tr.trace || []) {
    const t = ts + p[0], lat = p[1], lon = p[2], alt = p[3], gs = p[4] || 0;
    const g = alt === 'ground' || (typeof alt === 'number' && alt <= 0 && gs < 40);
    if (prev) {
      if (prev.g && !g) out.push({ kind: 'takeoff', t, apt: nearApt(prev.lat, prev.lon, 8), sure: true });
      else if (!prev.g && g) out.push({ kind: 'landing', t, apt: nearApt(lat, lon, 8), sure: true });
    } else if (!g && typeof alt === 'number' && alt < 4000) {
      out.push({ kind: 'takeoff', t, apt: nearApt(lat, lon, 25), sure: false }); // Aufzeichnung beginnt knapp über Boden
    }
    prev = { g, lat, lon };
  }
  return out;
}
async function readTrace(hex) {
  const r = await fetch(`https://adsb.lol/data/traces/${hex.slice(-2)}/trace_full_${hex}.json`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  let buf = new Uint8Array(await r.arrayBuffer());
  if (buf[0] === 0x1f && buf[1] === 0x8b) buf = new Uint8Array(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  return JSON.parse(new TextDecoder().decode(buf));
}
const TR = new Map(); // hex -> { at, legs|null, err }
async function traceFor(hex, ttl) {
  const e = TR.get(hex), now = Date.now();
  if (e && now - e.at < ttl * 1000) return e;
  try { const tr = await readTrace(hex); const v = { at: now, legs: legsOf(tr).slice(-6) }; TR.set(hex, v); return v; }
  catch (err) { const v = { at: now, legs: null, err: String(err.message || err) }; TR.set(hex, v); return v; }
}

// ---------- OpenSky: Landungen/Abflüge von LOWI mit Herkunft/Ziel (ohne Konto, höchstens alle 15 min) ----------
async function openSky(errors) {
  const now = Math.floor(Date.now() / 1000), out = [];
  for (const [kind, k] of [['arrival', 'a'], ['departure', 'd']]) {
    try {
      const r = await fetch(`https://opensky-network.org/api/flights/${kind}?airport=LOWI&begin=${now - 10 * 3600}&end=${now}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(9000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      for (const f of await r.json()) {
        const o = k === 'a' ? f.estDepartureAirport : f.estArrivalAirport;
        if (!o || o === 'LOWI') continue;
        const a = AIRPORTS.find(x => x[0] === o);
        out.push({ k, hex: f.icao24, cs: (f.callsign || '').trim(), t1: f.firstSeen, t2: f.lastSeen, o, i: a ? a[1] : '', p: a ? a[5] : '', n: a ? a[4] : '', la: a ? a[2] : null, lo: a ? a[3] : null });
      }
    } catch (e) { errors.push('OpenSky ' + kind + ': ' + e.message); }
  }
  return out;
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const url = new URL(request.url);
    if (url.pathname === '/robots.txt') return new Response('User-agent: *\nAllow: /state\nDisallow: /\n', { headers: { 'Content-Type': 'text/plain' } });
    if (url.pathname === '/trace') { // Testzugang: /trace?hex=4ca123
      const hex = (url.searchParams.get('hex') || '').toLowerCase();
      if (!/^[0-9a-f]{6}$/.test(hex)) return new Response(JSON.stringify({ error: 'hex fehlt' }), { headers: CORS });
      return new Response(JSON.stringify(await traceFor(hex, 60)), { headers: { ...CORS, 'Cache-Control': 'no-store' } });
    }
    if (url.pathname !== '/state') {
      return new Response(JSON.stringify({ ok: true, hint: '/state liefert Positionen und Flughafentafel für INN' }), { headers: CORS });
    }
    const [pos, osW, brdW] = await Promise.all([
      cached('pos', 12, () => { const e = []; return positions(e).then(v => ({ ...v, errs: e })); }, ctx),
      cached('os', 900, () => { const e = []; return openSky(e).then(v => ({ v, errs: e })); }, ctx),
      cached('board', 45, () => { const e = []; return board(e).then(b => ({ b, errs: e })); }, ctx),
    ]);
    // Bahnen: höchstens 8 neue pro Anfrage, nur Flieger im Umfeld (<150 km), Ergebnis 15 min gemerkt
    const near = pos.aircraft.filter(a => a.cs && hav(APT.lat, APT.lon, a.lat, a.lon) < 150 && (!TR.has(a.hex) || Date.now() - TR.get(a.hex).at > 900000)).slice(0, 8);
    if (near.length) ctx.waitUntil(Promise.all(near.map(a => traceFor(a.hex, 900))));
    for (const a of pos.aircraft) { const t = TR.get(a.hex); if (t && t.legs) a.legs = t.legs.map(l => ({ k: l.kind[0], t: l.t, s: l.sure ? 1 : 0, i: l.apt && l.apt.icao, a: l.apt && l.apt.iata })); }
    const brd = brdW.b, errors = [...pos.errs, ...brdW.errs, ...osW.errs];
    const out = {
      _lizenz: 'Positionen: adsb.lol (ODbL 1.0) bzw. adsb.fi (privat, nicht-kommerziell). Flugtafel: Flughafen Innsbruck.',
      generated: pos.at, source: pos.source, airport: APT, aircraft: pos.aircraft, os: osW.v, board: brd, errors,
    };
    return new Response(JSON.stringify(out), { headers: { ...CORS, 'Cache-Control': 'no-store' } });
  },
};
