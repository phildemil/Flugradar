// Server-Test: der echte Worker läuft in der echten Cloudflare-Laufzeit (miniflare), nur das Internet ist nachgestellt.
// Aufruf: npm test. Die Uhr des Servers steht auf Montag, 21.12.2026, 17:04 Uhr Wiener Zeit und läuft ab da normal.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const SEITE = 'https://phildemil.github.io', START = Date.parse('2026-12-21T17:04:00+01:00'), versatz = START - Date.now();
const jetzt = () => Math.floor((Date.now() + versatz) / 1000), warte = ms => new Promise(r => setTimeout(r, ms));
const AN = [['U2 8697', 'London LGW', 'A320', '14:30', 'gelandet 14:18'], ['U2 8699', 'London LGW', 'A320', '17:20', 'erwartet 17:12'], ['OS 0107', 'Wien', 'E195', '18:10', ''], ['TB 2063', 'Brüssel', 'E295', '18:40', '']];
const AB = [['U2 8698', 'London LGW', 'A320', '15:15', 'gestartet 15:27'], ['EW 9715', 'Düsseldorf', 'A320', '16:35', 'gestartet 16:38'], ['U2 8700', 'London LGW', 'A320', '18:00', ''], ['OS 0108', 'Wien', 'E195', '18:50', '']];
const zeile = ([nr, ort, typ, zeit, info]) => `<div class="flights-line"><span class="flights-time">${zeit}</span><span class="flights-status ok"></span><span class="flights-flightnumber-text">${nr}</span><span class="flight-airline">Test Air (${typ})</span><span class="flights-airport">${ort}</span><span class="flights-info">${info}</span></div>`;
const TAFEL = `<html><body><select class="flight_plan_day"><option value="2026-12-21" selected>heute</option><option value="2026-12-22">morgen</option></select><div class="flights-overview" data-updated="1"><div class="flights-lines arrivals">${AN.map(zeile).join('')}</div><div class="flights-lines departures">${AB.map(zeile).join('')}</div></div></body></html>`;
const flieger = (hex, flight, r, t, lat, lon, alt, gs, track, rate) => ({ hex, flight, r, t, lat, lon, alt_baro: alt, gs, track, baro_rate: rate, seen_pos: 2, seen: 1 });
const HIMMEL = [flieger('400a01', 'EZY58JX', 'G-EZAA', 'A320', 47.392, 11.775, 9900, 262, 235, -900), flieger('440a04', 'AUA107', 'OE-LWA', 'E195', 48.12, 15.9, 21000, 400, 262, 1500)];
const REGELN = JSON.parse(fs.readFileSync(new URL('../rules.json', import.meta.url), 'utf8'));
const VERZ = { v: 2, tage: ['2026-12-19', '2026-12-20'], f: [['A', '2026-12-19', 600, 'EZY21NY', 'LGW', 'a', 'G-A', 490, 510], ['A', '2026-12-20', 610, 'EZY21NY', 'LGW', 'b', 'G-B', 490, 510], ['D', '2026-12-20', 650, 'EZY35HY', 'LGW', 'b', 'G-B', 640, 650], ['A', '2026-12-20', 900, 'EZY9XX', 'LGW', 'c', 'G-C', 800, 810]], x: { '2026-12-19': { LGW: 'EZY9XX EZY77CD' }, '2026-12-20': { LGW: 'EZY77CD EZY21NY' } } };
const netz = { push: [], push404: false, tafelAus: false, wienAus: false, anfragen: [], github: 0 };

function internet(req) {
  const u = new URL(req.url), J = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', ...h } }); netz.anfragen.push(u.host + u.pathname);
  if (u.host === 'tafel.test' || u.host === 'www.innsbruck-airport.com') return netz.tafelAus ? new Response('nein', { status: 403 }) : new Response(TAFEL, { headers: { 'content-type': 'text/html' } });
  if (u.host === 'api.flyitalyadsb.com') {
    if (u.pathname.startsWith('/v2/flights/')) return J({ flights: u.search.includes('arrivals') ? [{ callsign: 'EZY58JX', from: { airport: 'EGKK', iata: 'LGW' } }, { callsign: 'EZY58JX', from: { airport: 'EGKK', iata: 'LGW' } }] : [] });
    const cs = /callsign\/([^?]*)/.exec(u.pathname), rg = /reg\/([^?]*)/.exec(u.pathname), will = x => cs ? cs[1].includes(x.flight) : rg ? rg[1].includes(x.r) : true;
    return J({ now: jetzt(), ac: HIMMEL.filter(will) }, 200, { 'x-fia-used-month': '123' });
  }
  if (u.host === 'token.actions.githubusercontent.com') return J({ keys: [netz.jwk] });
  if (u.host === 'planedata.io') return J({ arrivals: [] });
  if (u.host === 'api.adsb.lol') return J({ now: jetzt() * 1000, ac: [] });
  if (u.host === 'raw.githubusercontent.com' && u.pathname === '/phildemil/Flugradar/rufzeichen/rufzeichen.json') return J(VERZ);
  if (u.host === 'viennaairport.com') return netz.wienAus ? new Response('', { status: 500 }) : J({ monitor: { departure: u.pathname.endsWith('out.json') ? [{ fn: 'OS 107', destinations: [{ iataCode: 'INN' }], scheduledatetime: '2026-12-21T17:05:00+01:00', actualdatetime: '2026-12-21T16:52:00+01:00', status: { code: 'AIR', description: 'departed' } }] : [] } });
  if (u.host === 'www.gatwickairport.com') return new Response('<tr class="flight-line" id="EZY8699_2026-12-21_D"><td></td><td>14:10</td><td>Innsbruck</td><td>Departed 14:21</td></tr>');
  if (u.host === 'www.dus.com') return J({ data: { flights: [] } });
  if (u.host === 'digitalservices-webapi.brusselsairport.be') return J({ flights: [] });
  if (u.host === 'fcm.googleapis.com') return netz.push404 ? new Response(null, { status: 410 }) : req.arrayBuffer().then(b => { netz.push.push({ url: req.url, kopf: Object.fromEntries(req.headers), body: Buffer.from(b) }); return new Response(null, { status: 201 }); });
  if (u.pathname === '/Flugradar/rules.json') return J(REGELN);
  if (u.host === 'phildemil.github.io') return J({ board: { fetched: jetzt(), day: '2026-12-21', updated: null, arrivals: [{ time: '18:10', status: '', flights: ['OS 0107'], airline: '', type: 'E195', place: 'Wien', info: 'über GitHub', past: false }], departures: [] } });
  if (u.host === 'api.github.com') { netz.github++; return new Response(null, { status: 204 }); }
  netz.unbekannt = (netz.unbekannt || []).concat(u.host); return new Response('', { status: 404 });
}

let mf, basis;
const hol = async (pfad, init) => { const r = await mf.dispatchFetch('http://w' + pfad, init), t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) {} return { s: r.status, j, h: r.headers }; };
const post = (pfad, o, kopf = {}) => hol(pfad, { method: 'POST', body: JSON.stringify(o), headers: { Origin: SEITE, ...kopf } });
async function bis(f, sek = 20) { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > sek * 1000) return v; await warte(250); } }

before(async () => {
  const uhr = `const ECHT = Date, VERSATZ = ${versatz}; globalThis.Date = class extends ECHT { constructor(...a) { if (a.length) super(...a); else super(ECHT.now() + VERSATZ); } static now() { return ECHT.now() + VERSATZ; } };\n`;
  const code = uhr + fs.readFileSync(new URL('../worker/worker.js', import.meta.url), 'utf8').replaceAll('storage.setAlarm(', 'storage.setAlarm(-VERSATZ + ').replace('TAKT = 15000, RUNDE = 180000', 'TAKT = 700, RUNDE = 1500').replace('now - (T.bAt || 0) <', 'now - (T.bAt || 0) < 0 *').replace('Date.now() + 300000; errors', 'Date.now() + 300; errors').replace('now / 1000 - ((T.b && T.b.fetched) || 0) > 360', 'now / 1000 - ((T.b && T.b.fetched) || 0) > 1');
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: code, compatibilityDate: '2025-12-01', kvNamespaces: ['SETTINGS'], durableObjects: { TRACK: { className: 'Tracker', useSQLite: true } }, bindings: { FLYITALY_KEY: 'test', GH_TOKEN: 'test' }, outboundService: internet }));
  basis = await mf.getKVNamespace('SETTINGS'); await basis.put('board_url', 'https://tafel.test/plan');
  await hol('/state');   // weckt den Tracker
});
after(() => mf.dispose());

test('Flugtafel kommt an, mit Flugnummer, Ort, Typ und Meldung', async () => {
  const j = await bis(async () => { const { j } = await hol('/state'); return j && j.board && j; });
  assert.equal(j.board.day, '2026-12-21'); assert.equal(j.board.arrivals.length, 4); assert.equal(j.board.departures.length, 4);
  assert.deepEqual({ ...j.board.arrivals[1], past: undefined }, { time: '17:20', status: 'ok', flights: ['U2 8699'], airline: 'Test Air', type: 'A320', place: 'London LGW', info: 'erwartet 17:12', past: undefined });
});
test('der Ersatzweg über GitHub liest dieselbe Tafel genauso', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-')); fs.writeFileSync(path.join(d, 't.html'), TAFEL); execFileSync('python3', [new URL('../scripts/tafel.py', import.meta.url).pathname, d, path.join(d, 't.html')]);
  const a = JSON.parse(fs.readFileSync(path.join(d, 'state.json'))).board, { j } = await hol('/state'); for (const k of ['day', 'arrivals', 'departures']) assert.deepEqual(a[k], j.board[k], k);
});
test('Flugzeug und Flug werden zugeordnet, Umlauf und Zeiten der Partnerflughäfen stimmen', async () => {
  const j = await bis(async () => { const { j } = await hol('/state?tr=1'); return j && j.zu && j.zu.p['440a04'] && j.zu.p['400a01'] && j.pt['arr:OS 0107@18:10'] && j; });
  assert.ok(j, 'keine Zuordnung nach 20 s'); assert.equal(j.zu.p['440a04'], 'arr:OS 0107@18:10'); assert.equal(j.zu.p['400a01'], 'arr:U2 8699@17:20');
  assert.equal(j.zu.u['dep:U2 8700@18:00'], 'arr:U2 8699@17:20'); assert.equal(j.pt['arr:OS 0107@18:10'][0], Date.parse('2026-12-21T16:52:00+01:00') / 1000);
  assert.ok(j.trk.find(x => x.hex === '400a01').tr.length >= 1);
  const S = (await hol('/stand')).j.sicht.L.filter(x => x[1] === '400a01'); assert.equal(S.length, 1, 'jeder Flieger wird beim Auftauchen genau einmal notiert'); assert.equal(S[0][3], false); assert.ok(S[0][5] < 40);
});
test('nur bekannte Adressen werden abgefragt, und nur Partner, die heute auf der Tafel stehen', () => {
  assert.equal(netz.unbekannt, undefined); assert.ok(!netz.anfragen.some(a => /hamburg|finavia|swedavia|rotterdam|schiphol/.test(a)));
});
test('Zeiten von Schiphol verlassen den Server nicht (Nutzungsbedingungen)', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bp-')), 'w.mjs'); fs.writeFileSync(f, fs.readFileSync(new URL('../worker/worker.js', import.meta.url), 'utf8').replace('export class Tracker', 'class Tracker').replace('export default {', 'const HAUPT = {') + '\nexport { partnerZeiten };');
  const { partnerZeiten } = await import(f), b = { day: '2026-12-21', arrivals: [{ flights: ['HV 6601'], time: '08:25', place: 'Amsterdam' }, { flights: ['OS 0105'], time: '14:00', place: 'Wien' }], departures: [] };
  const L = [{ ap: 'AMS', key: 'HV6601', sched: '2026-12-21T07:05:00+01:00', dep: '2026-12-21T07:14:00+01:00', depKind: 'Pushback' }, { ap: 'VIE', key: 'OS105', sched: '2026-12-21T13:05:00+01:00', dep: '2026-12-21T13:12:00+01:00', depKind: 'Start' }];
  assert.deepEqual(Object.keys(partnerZeiten(b, { flights: L, arrivals: [] }, START)), ['arr:OS 0105@14:00']);
});
test('in Cloudflare KV wird nichts mehr geschrieben', async () => { assert.deepEqual((await basis.list()).keys.map(k => k.name), ['board_url']); });
test('andere Websites dürfen den Server im Browser nicht benutzen', async () => {
  const r = await hol('/state'); assert.equal(r.h.get('access-control-allow-origin'), SEITE);
  assert.equal((await post('/settings', {}, { Origin: 'https://boese.example' })).s, 403);
});
test('alte Adressen mit Schlüsseln dahinter gibt es nicht mehr', async () => { for (const p of ['/yaft?p=airport/INN', '/ams', '/lgw', '/hex?ids=400a01', '/obs?run=1', '/yaftinn']) { const r = await hol(p); assert.equal(r.s, 401, p); assert.equal(r.j, null, p); } });
test('Einstellungen: lesen frei, ändern nur mit Code, nichts wird überschrieben', async () => {
  const neu = { rules: { airlines: { OS: { open: 111, close: 30 }, kaputt: { open: 5 } }, hidden: ['LS', '<b>'], removed: {} }, range: 200, others: true };
  assert.equal((await post('/settings', neu)).s, 428); assert.equal((await post('/code', { frage: 1 })).j.gesetzt, false); assert.equal((await post('/code', { code: '12' })).s, 400);
  const a = await post('/code', { code: 'geheim7' }); assert.equal(a.s, 200); assert.match(a.j.schluessel, /^[0-9a-f]{64}$/);
  const mit = { Authorization: 'Bearer ' + a.j.schluessel }; assert.equal((await post('/settings', neu, { Authorization: 'Bearer ' + '0'.repeat(64) })).s, 401);
  const s = await post('/settings', neu, mit); assert.equal(s.s, 200); assert.deepEqual(s.j.rules, { airlines: { OS: { open: 111, close: 30 } }, hidden: ['LS'], removed: {} });
  assert.equal((await hol('/settings')).j.rules.airlines.OS.open, 111);
  assert.equal((await post('/settings', { ...neu, basis: 5 }, mit)).s, 409); assert.equal((await post('/settings', { ...neu, basis: s.j.t }, mit)).s, 200);
  assert.equal((await post('/code', { code: 'geheim7' })).j.schluessel, a.j.schluessel);
  const b = await post('/code', { code: 'geheim7', neu: 'anders99' }); assert.notEqual(b.j.schluessel, a.j.schluessel); assert.equal((await post('/settings', neu, mit)).s, 401);
  await basis.put('code_zuruecksetzen', '1'); assert.equal((await post('/code', { frage: 1 })).j.gesetzt, false); assert.equal((await post('/code', { code: 'neuer1' })).s, 200);
  for (let i = 0; i < 8; i++) assert.equal((await post('/code', { code: 'falsch' + i })).s, 403); assert.equal((await post('/code', { code: 'neuer1' })).s, 429);
});
// ---- Tor und Ablage. Die Regel „ohne Code keine Daten“ wird mit dem fertigen Zustand nach dem Umzug geprüft (ohne die alte Adresse) ----
test('neue Fassung: nur mit gültigem Zettel von einem Lauf dieses Projekts', async () => {
  const b = x => Buffer.from(JSON.stringify(x)).toString('base64url'), P = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  netz.jwk = { ...await crypto.subtle.exportKey('jwk', P.publicKey), kid: 'a' }; const gut = { iss: 'https://token.actions.githubusercontent.com', aud: 'bandplan', repository: 'phildemil/Flugradar', workflow_ref: 'phildemil/Flugradar/.github/workflows/update.yml@refs/heads/main', exp: jetzt() + 300 };
  const zettel = async (z = {}, kopf = { alg: 'RS256', kid: 'a' }) => { const t = b(kopf) + '.' + b({ ...gut, ...z }); return t + '.' + Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', P.privateKey, Buffer.from(t))).toString('base64url'); };
  const neu = (t, d, inhalt = 'neu') => hol('/_neu?datei=' + encodeURIComponent(d), { method: 'PUT', body: inhalt, headers: { Authorization: 'Bearer ' + t } });
  for (const z of [{ repository: 'fremd/Flugradar' }, { aud: 'x' }, { exp: 1 }, { iss: 'https://x' }, { workflow_ref: gut.workflow_ref.replace('update', 'anders') }, { workflow_ref: gut.workflow_ref.replace('main', 'andere') }]) assert.equal((await neu(await zettel(z), 'gelb/index.html')).s, 403, JSON.stringify(z));
  assert.equal((await neu('', 'gelb/index.html')).s, 403); assert.equal((await neu((await zettel()).slice(0, -9) + 'AAAAAAAAA', 'gelb/index.html')).s, 403); assert.equal((await neu(await zettel({}, { alg: 'none', kid: 'a' }), 'gelb/index.html')).s, 403);
  for (const d of ['../x.html', 'a/b/c.html', 'board_url', 'x.exe', '']) assert.equal((await neu(await zettel(), d)).s, 400, d);
  assert.equal(await basis.get('seite/gelb/index.html'), null); const Z = await zettel(); assert.equal((await neu(Z, 'gelb/index.html', '<p>Die App</p>')).j.ok, 'neu'); assert.equal((await neu(Z, 'gelb/index.html', '<p>Die App</p>')).j.ok, 'unverändert');
  for (const [d, x] of [['geo.json', '{"g":1}'], ['sw.js', '//sw']]) assert.equal((await neu(Z, d, x)).s, 200); assert.equal(await basis.get('board_url'), 'https://tafel.test/plan');
});
test('Tor: ohne Code weder App noch Daten, eigener Code und Gästecode, geänderter Code sperrt aus', async () => {
  const roh = (p, init = {}) => mf.dispatchFetch('http://w' + p, { redirect: 'manual', ...init }), rein = (code, nach = '/', origin = 'http://w') => roh('/zugang', { method: 'POST', body: new URLSearchParams({ code, nach }).toString(), headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' } }), keks = r => (r.headers.get('set-cookie') || '').split(';')[0], mit = c => ({ headers: { Cookie: c } });
  await basis.put('code_zuruecksetzen', '1'); await post('/code', { frage: 1 }); const S = (await post('/code', { code: 'meiner77' })).j.schluessel, eigen = { Authorization: 'Bearer ' + S };
  for (const p of ['/', '/gelb/', '/gelb/index.html', '/index.html', '/geo.json', '/sw.js', '/gibtsnicht']) { const r = await roh(p); assert.equal(r.status, 401, p); assert.doesNotMatch(await r.text(), /Die App|"g":1|sw$/); }
  for (const c of ['bp=a.9999999999.' + '0'.repeat(64), 'bp=x', 'bp=a.1.' + 'f'.repeat(64)]) assert.equal((await roh('/', mit(c))).status, 401, c);
  assert.equal((await rein('falsch')).status, 403); assert.equal((await rein('meiner77', '/', 'https://boese.example')).status, 403);
  const r = await rein('meiner77', '/?tafel'), c = keks(r); assert.equal(r.status, 303); assert.equal(r.headers.get('location'), '/?tafel'); assert.match(r.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Lax/); for (const n of ['https://boese.example', '//boese.example', '/\\boese']) assert.equal((await rein('meiner77', n)).headers.get('location'), '/', n);
  assert.equal(await (await roh('/', mit(c))).text(), '<p>Die App</p>'); assert.equal((await roh('/geo.json', mit(c))).status, 200); assert.equal((await roh('/gibtsnicht.js', mit(c))).status, 404);
  assert.equal((await post('/code', { gast: 'besuch1' })).s, 401); assert.equal((await post('/code', { gast: 'kurz' }, eigen)).s, 400); assert.equal((await post('/code', { gast: 'meiner77' }, eigen)).s, 400); assert.equal((await post('/code', { gast: 'besuch1' }, eigen)).j.gast, true);
  const g = keks(await rein('besuch1')); assert.match(g, /^bp=g\./); assert.equal((await roh('/', mit(g))).status, 200); assert.equal((await post('/code', { code: 'besuch1' })).s, 403, 'mit dem Gästecode kann man nichts ändern');
  assert.equal((await roh('/', mit(g.replace('bp=g', 'bp=a')))).status, 401, 'ein Gast macht sich nicht zum Besitzer'); await post('/code', { gast: 'besuch2' }, eigen); await warte(1700); assert.equal((await roh('/', mit(g))).status, 401, 'neuer Gästecode: alter Gast draußen'); assert.equal((await roh('/', mit(c))).status, 200);
  const g2 = keks(await rein('besuch2')); await post('/code', { code: 'meiner77', neu: 'meiner88' }); await warte(1700); assert.equal((await roh('/', mit(c))).status, 401); assert.equal((await roh('/', mit(g2))).status, 200, 'Gäste betrifft es nicht'); assert.equal((await rein('besuch2')).status, 303);
});
test('Fehler von Geräten werden gesammelt, ohne Angaben zum Gerät', async () => {
  assert.equal((await post('/fehler', { t: 'a is not defined', v: '3.0', wo: 'ansicht:12', f: 'schmal', geraet: 'Handy' })).s, 204); await hol('/fehler', { method: 'POST', body: 'kein json', headers: { Origin: SEITE } });
  const F = (await hol('/stand')).j.fehler; assert.equal(Object.keys(F).length, 1); assert.deepEqual(Object.keys(F['a is not defined']).sort(), ['erst', 'f', 'letzt', 'n', 'v', 'wo']);
});
test('fällt ein Partnerflughafen aus, bleibt sein letzter Stand', async () => {
  netz.wienAus = true; const j = await bis(async () => { const { j } = await hol('/state'); return j.stand.partner.fehler.some(e => /^VIE: HTTP 500/.test(e)) && j; }); netz.wienAus = false;
  assert.ok(j); assert.match(j.stand.partner.fehler.find(e => e.startsWith('VIE:')), /letzten Stand/); assert.ok(j.pt['arr:OS 0107@18:10']);
});
test('antwortet der Flughafen nicht, kommt die Tafel über GitHub, danach wieder direkt', async () => {
  netz.tafelAus = true; const j = await bis(async () => { const { j } = await hol('/state'); return j.board.via === 'github' && j; }); assert.ok(j); assert.equal(j.board.arrivals[0].info, 'über GitHub'); assert.equal(netz.github, 1);
  netz.tafelAus = false; assert.ok(await bis(async () => (await hol('/state')).j.board.via === 'direkt'));
});
// ---- Meldungen aufs Handy: hier spielt der Test den Browser, entschlüsselt die Nachricht und prüft die Unterschrift des Servers ----
const S = crypto.subtle, u8 = s => new Uint8Array(Buffer.from(s, 'base64url')), b64 = b => Buffer.from(b).toString('base64url'), te = s => new TextEncoder().encode(s);
async function geraet(name) {
  const k = await S.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']), auth = crypto.getRandomValues(new Uint8Array(16)), pub = new Uint8Array(await S.exportKey('raw', k.publicKey));
  return { k, auth, pub, abo: { endpoint: 'https://fcm.googleapis.com/fcm/send/' + name, keys: { p256dh: b64(pub), auth: b64(auth) } } };
}
async function auspacken(g, body) {
  const hkdf = async (salt, ikm, info, n) => new Uint8Array(await S.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await S.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), n * 8));
  const salz = body.subarray(0, 16), as = body.subarray(21, 86), geheim = await S.deriveBits({ name: 'ECDH', public: await S.importKey('raw', as, { name: 'ECDH', namedCurve: 'P-256' }, false, []) }, g.k.privateKey, 256);
  assert.equal(body.readUInt32BE(16), 4096); assert.equal(body[20], 65);
  const ikm = await hkdf(g.auth, geheim, Buffer.concat([te('WebPush: info\0'), g.pub, as]), 32), cek = await hkdf(salz, ikm, te('Content-Encoding: aes128gcm\0'), 16), iv = await hkdf(salz, ikm, te('Content-Encoding: nonce\0'), 12);
  const klar = Buffer.from(await S.decrypt({ name: 'AES-GCM', iv }, await S.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), body.subarray(86))); assert.equal(klar.at(-1), 2); return JSON.parse(klar.subarray(0, -1).toString());
}
test('Meldungen: anmelden, verschlüsselt und unterschrieben zustellen, jede nur einmal, abmelden', async () => {
  const g = await geraet('handy1'), { key } = (await hol('/push')).j, meine = () => netz.push.filter(x => x.url === g.abo.endpoint); assert.equal(u8(key).length, 65);
  assert.equal((await post('/push', { abo: g.abo, zu: 20, land: 10, tag: '2026-12-21', wo: 'gelb/', test: 1 })).s, 200);
  await bis(async () => meine().length >= 3); await warte(2500); const L = meine(), M = await Promise.all(L.map(x => auspacken(g, x.body))), t = Object.fromEntries(M.map(m => [m.g, m]));
  assert.deepEqual(M.map(m => m.g).sort(), ['an', 'land', 'zu'], JSON.stringify(M));
  assert.deepEqual(t.an, { t: 'Meldungen sind an', b: 'Bis heute um Mitternacht', g: 'an', u: 'gelb/' }); assert.match(t.zu.t, /^LGW schließt in 1[4-6] min$/); assert.equal(t.zu.b, 'U2 8700, bis 17:20');
  assert.match(t.land.t, /^LGW landet in [678] min$/); assert.match(t.land.b, /^U2 8699 um 17:1[123], weiter als U2 8700, Check-in bis 17:20$/);
  const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(L[0].kopf.authorization), [h, p, sig] = jwt.split('.'), P = JSON.parse(Buffer.from(p, 'base64url')); assert.equal(k, key); assert.equal(P.aud, 'https://fcm.googleapis.com'); assert.ok(P.exp - jetzt() < 86400 && P.exp > jetzt());
  assert.ok(await S.verify({ name: 'ECDSA', hash: 'SHA-256' }, await S.importKey('raw', u8(key), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']), u8(sig), te(h + '.' + p)), 'Unterschrift stimmt nicht');
  assert.equal(L[0].kopf['content-encoding'], 'aes128gcm'); assert.equal(L[0].kopf.urgency, 'high');
  const st = await hol('/stand'); assert.equal(st.j.meldungen.geraete, 1); assert.ok(!JSON.stringify(st.j).includes('handy1'), 'die Zustelladresse bleibt am Server');
  await post('/push', { abo: g.abo, aus: 1 }); assert.equal((await hol('/stand')).j.meldungen.geraete, 0);
});
test('Meldungen: nur bekannte Zustelldienste, verschwundene und abgelaufene Geräte werden vergessen', async () => {
  const g = await geraet('handy2'), falsch = e => ({ abo: { ...g.abo, endpoint: e } });
  for (const e of ['https://boese.example/x', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.boese.example/x', 'https://fcm.googleapis.com:8080/x', 'kaputt']) assert.equal((await post('/push', falsch(e))).s, 400, e);
  assert.equal((await post('/push', { abo: { ...g.abo, keys: { p256dh: 'AAAA', auth: 'AAAA' } } })).s, 400); assert.equal((await post('/push', { abo: g.abo }, { Origin: 'https://boese.example' })).s, 403);
  netz.push404 = true; assert.equal((await post('/push', { abo: g.abo, zu: 10, test: 1 })).s, 502); netz.push404 = false; assert.equal((await hol('/stand')).j.meldungen.geraete, 0);
  await post('/push', { abo: g.abo, zu: 10, tag: '2026-12-20' }); assert.ok(await bis(async () => (await hol('/stand')).j.meldungen.geraete === 0), 'von gestern: muss weg sein');
});
test('beim Start gesehen, fliegt aber woandershin: loslassen, der richtige Flieger bekommt den Flug', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bp-')), 'w.mjs'); fs.writeFileSync(f, fs.readFileSync(new URL('../worker/worker.js', import.meta.url), 'utf8').replace('export class Tracker', 'class Tracker').replace('export default {', 'const HAUPT = {') + '\nexport { zuordnen };');
  const { zuordnen } = await import(f), um = h => Date.parse(`2026-12-23T${h}:00+01:00`), id = 'arr:U2 8693@10:00', kn = ['A', 'EGKK', 'LGW', 5, null];
  const board = { day: '2026-12-23', arrivals: [{ time: '10:00', flights: ['U2 8693'], place: 'London LGW', type: 'A320', info: 'erwartet 09:30' }], departures: [] }, bound = { 'U28693@2026-12-23': { hex: '408052', cs: 'EZY13GR', reg: 'G-UZLV', ap: 'LGW', t: um('08:02') } };
  const lauf = (z, zeit, falsch, echt) => zuordnen(z, { board, bound, snap: { flights: [] }, adb: {}, now: um(zeit), trk: { 408052: { a: { cs: 'EZY13GR', reg: 'G-UZLV', type: 'A320', alt: 37000, ground: false, gs: 430, vr: 0, at: um(zeit) / 1000 - 5, ...falsch } }, 407793: { kn, a: { cs: 'EZY21NY', reg: 'G-UZLA', type: 'A320', alt: 37000, ground: false, gs: 450, vr: 0, at: um(zeit) / 1000 - 5, ...echt } } } });
  let z = lauf(null, '08:06', { lat: 51.25, lon: 0.6, trk: 110 }, { lat: 51.2, lon: 1.2, trk: 110 }); assert.equal(z.m[id].reg, 'G-UZLV', 'gleich nach dem Start spricht noch nichts dagegen');
  z = lauf(z, '08:40', { lat: 48.6, lon: -3, trk: 206 }, { lat: 50, lon: 7, trk: 135 }); assert.equal(z.m[id].reg, 'G-UZLA'); assert.equal(z.m[id].how, 'kn');
  z = lauf(z, '08:41', { lat: 48.5, lon: -3.1, trk: 95, at: um('08:35') / 1000 }, { lat: 49.9, lon: 7.2, trk: 135 }); assert.equal(z.m[id].reg, 'G-UZLA', 'der falsche kommt auch später nicht zurück');
  const nur = (z, zeit, a) => { z = zuordnen(z, { board, bound, snap: { flights: [] }, adb: {}, now: um(zeit), trk: { 408052: { kn: ['A', '', 'LGW', 0, 'U28693', 1], a: { cs: 'EZY13GR', reg: 'G-UZLV', type: 'A320', alt: 36000, ground: false, gs: 430, vr: 0, at: um(zeit) / 1000 - 5, ...a } } } }); return z; };
  const los = nur(null, '08:06', { lat: 51.25, lon: 0.6, trk: 110 }), kopie = () => JSON.parse(JSON.stringify(los));
  z = nur(kopie(), '08:50', { lat: 49, lon: 8.5, trk: 135 }); assert.equal(z.m[id].reg, 'G-UZLV', 'auf dem Weg hierher bleibt er');
  assert.equal(nur(nur(z, '09:10', { lat: 47.9, lon: 11.2, trk: 150, alt: 14000, vr: -1200 }), '09:20', { lat: 47.5, lon: 11.9, trk: 200, alt: 9500, vr: -800 }).m[id].reg, 'G-UZLV', 'auch im Bogen übers Unterinntal');
  z = nur(kopie(), '09:10', { lat: 48.3, lon: 11.3, trk: 80, alt: 6000, vr: -900 }); assert.equal(z.m[id], undefined, 'sinkt nach München'); assert.equal(nur(z, '09:20', { lat: 48.35, lon: 11.78, alt: 0, ground: true, gs: 10 }).m[id], undefined);
  z = nur(nur(kopie(), '09:15', { lat: 47.4, lon: 10.8, trk: 170 }), '09:25', { lat: 46.0, lon: 11, trk: 175, alt: 12000, vr: -1500 }); assert.equal(z.m[id], undefined, 'fliegt über uns weg nach Verona'); assert.equal(nur(z, '09:35', { lat: 45.4, lon: 10.9, alt: 0, ground: true, gs: 10 }).m[id], undefined);
});
test('die Tafel am Abflughafen geht vor: wer nur von früheren Tagen bekannt ist, muss zur gemeldeten Abflugzeit passen', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bp-')), 'w.mjs'); fs.writeFileSync(f, fs.readFileSync(new URL('../worker/worker.js', import.meta.url), 'utf8').replace('export class Tracker', 'class Tracker').replace('export default {', 'const HAUPT = {') + '\nexport { zuordnen };');
  const { zuordnen } = await import(f), um = h => Date.parse(`2026-12-23T${h}:00+01:00`), id = 'arr:U2 8693@10:00', kn = ['A', 'EGKK', 'LGW', 5, null], board = { day: '2026-12-23', arrivals: [{ time: '10:00', flights: ['U2 8693'], place: 'London LGW', type: 'A320', info: 'erwartet 09:30' }], departures: [] };
  const lauf = (z, zeit, start, a) => zuordnen(z, { board, bound: {}, adb: {}, now: um(zeit), snap: { flights: start ? [{ ap: 'LGW', key: 'U28693', sched: '2026-12-23T07:00:00.000Z', dep: new Date(um(start)).toISOString(), depKind: 'Start' }] : [] }, trk: { 407793: { kn, a: { cs: 'EZY21NY', reg: 'G-UZLA', type: 'A320', alt: 37000, ground: false, gs: 450, vr: 0, at: um(zeit) / 1000 - 5, ...a } } } }).m[id];
  const nah = { lat: 51.0, lon: 1.0, trk: 115 }, halb = { lat: 50, lon: 7, trk: 135 }, dort = { lat: 51.15, lon: -0.18, alt: 0, ground: true, gs: 0 };
  assert.equal(lauf(null, '08:42', '07:58', halb).reg, 'G-UZLA', 'Start 07:58 gemeldet, nach 44 Minuten bei Köln: passt'); assert.equal(lauf(null, '08:42', '07:58', nah), undefined, 'nach 44 Minuten erst am Ärmelkanal: später gestartet, also ein anderer');
  assert.equal(lauf(null, '08:42', '08:35', halb), undefined, 'schon bei Köln, obwohl der Flug erst vor 7 Minuten gestartet ist'); assert.equal(lauf(null, '08:42', '07:58', dort), undefined, 'steht noch in Gatwick'); assert.equal(lauf(null, '08:42', null, halb).reg, 'G-UZLA', 'ohne Meldung bleibt der bekannte Flieger');
  const z = zuordnen(null, { board, bound: {}, adb: {}, now: um('08:10'), snap: { flights: [] }, trk: { 407793: { kn, a: { cs: 'EZY21NY', reg: 'G-UZLA', type: 'A320', at: um('08:10') / 1000 - 5, ...dort } } } }); assert.equal(z.m[id].reg, 'G-UZLA'); assert.equal(lauf(z, '08:25', '07:58', dort), undefined, 'Start gemeldet, steht aber noch da: loslassen');
});
test('Anflug aus London im weiten Bogen über Osten (U2 8695 am 23.12., echte Spur): der bestätigte Flieger bleibt durchgehend zugeordnet', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bp-')), 'w.mjs'); fs.writeFileSync(f, fs.readFileSync(process.env.WORKER || new URL('../worker/worker.js', import.meta.url), 'utf8').replace('export class Tracker', 'class Tracker').replace('export default {', 'const HAUPT = {') + '\nexport { zuordnen, brg };');
  const { zuordnen, brg } = await import(f), um = h => Date.parse(`2026-12-23T${h}:00+01:00`), id = 'arr:U2 8695@15:00', board = { day: '2026-12-23', arrivals: [{ time: '15:00', flights: ['U2 8695'], place: 'London LGW', type: 'A320', info: 'erwartet 14:35' }], departures: [] };
  const S = [['14:02', 49.481, 9.656, 34075], ['14:04', 49.3, 9.969, 31750], ['14:06', 49.119, 10.279, 30975], ['14:08', 48.931, 10.578, 30100], ['14:10', 48.783, 10.813, 26700], ['14:11', 48.695, 10.95, 24250], ['14:12', 48.611, 11.081, 22350], ['14:14', 48.492, 11.281, 20075], ['14:16', 48.354, 11.52, 20000], ['14:17', 48.267, 11.663, 20000], ['14:19', 48.143, 11.714, 18700], ['14:21', 47.955, 11.774, 16325]], bound = { 'U28695@2026-12-23': { hex: '407f5f', cs: 'EZY68KZ', reg: 'G-EJCO', ap: 'LGW', t: um('13:15') } }; let z = null;
  for (let i = 0; i < S.length - 1; i++) { const [t, lat, lon, alt] = S[i], n = S[i + 1]; z = zuordnen(z, { board, bound, adb: {}, now: um(t), snap: { flights: [] }, trk: { '407f5f': { kn: ['A', 'EGKK', 'LGW', 5, 'U28695'], a: { cs: 'EZY68KZ', reg: 'G-EJCO', type: 'A320', lat, lon, alt, ground: false, gs: 400, vr: -1000, trk: brg(lat, lon, n[1], n[2]), at: um(t) / 1000 - 5 } } } }); assert.equal(z.m[id]?.reg, 'G-EJCO', t); }
  const weg = zuordnen(z, { board, bound: {}, adb: {}, now: um('14:30'), snap: { flights: [] }, trk: { '407f5f': { kn: ['A', 'EGKK', 'LGW', 5, 'U28695'], a: { cs: 'EZY68KZ', reg: 'G-EJCO', type: 'A320', lat: 48.35, lon: 11.78, alt: 0, ground: true, gs: 5, vr: 0, trk: null, at: um('14:30') / 1000 - 5 } } } }); assert.equal(weg.m[id], undefined, 'landet er doch in München, wird er losgelassen');
});
test('Positionen von zu Hause: nur mit Schlüssel, nur zugeordnete Flieger, nur frisch und nah', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bp-')), 'w.mjs'); fs.writeFileSync(f, fs.readFileSync(new URL('../worker/worker.js', import.meta.url), 'utf8').replace('export default {', 'const HAUPT = {'));
  const { Tracker } = await import(f), k = 'a'.repeat(64), W = Object.create(Tracker.prototype), s = Date.now() / 1000; W.c = {}; W.L = { get: async () => ({ hash: 'x', schluessel: k }), put: async () => {} }; W.T = { t: {}, z: { day: '2026-12-23', m: { 'dep:U2 8696@16:00': { hex: '407f5f' } } } };
  const schick = (ac, key = k) => W.funk(new Request('http://w/funk', { method: 'POST', body: JSON.stringify({ ac }), headers: { Authorization: 'Bearer ' + key } })), a = { hex: '407f5f', flight: 'EZY84VV', r: 'G-EJCO', t: 'A320', lat: 47.2604, lon: 11.3459, alt_baro: 'ground', gs: 129, track: 261, at: s - 2 };
  assert.equal((await schick([a], 'b'.repeat(64)))[1], 401); assert.equal((await schick([a]))[0].n, 1); assert.equal(W.T.t['407f5f'].a.ground, true); assert.equal(W.T.t['407f5f'].a.cs, 'EZY84VV');
  assert.equal((await schick([a, { ...a, hex: '999999' }, { ...a, at: s - 300 }, { ...a, lat: 48.3, at: s }]))[0].n, 0); assert.equal((await schick([{ ...a, alt_baro: 2400, lon: 11.33, at: s }]))[0].n, 1); assert.equal(W.T.t['407f5f'].a.ground, false); assert.equal(W.T.t['407f5f'].p.length, 2);
  const q = Object.values(W.c.woher)[0]; assert.equal(q.zuhause.n, 2); assert.equal(q.zuhause.erste[2], true, 'zuerst am Boden'); assert.equal(q.zuhause.luft[3], 2400); W.woher('407f5f', 'bisher', s + 60, false, { lat: 47.27, lon: 11.2, alt: 7000 }); assert.equal(q.bisher.luft[3], 7000);
});
test('Suchliste für zu Hause: Innsbruck rund um Start und Landung, Abflughäfen bis zum Abheben', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bp-')), 'w.mjs'); fs.writeFileSync(f, fs.readFileSync(new URL('../worker/worker.js', import.meta.url), 'utf8').replace('export default {', 'const HAUPT = {'));
  const { Tracker } = await import(f), k = 'a'.repeat(64), um = h => Date.parse(`2026-12-23T${h}:00+01:00`), W = Object.create(Tracker.prototype), orte = (h, d = {}) => W.suche(um(h), d).fragen.map(x => x.ort + x.takt).join();
  const board = { day: '2026-12-23', arrivals: [{ time: '15:00', flights: ['U2 8695'], place: 'London LGW', info: '' }], departures: [{ time: '16:00', flights: ['U2 8696'], place: 'London LGW', info: '' }] }, w = { cs: new Map([['EZY68KZ', ['A', 'EGKK', 'LGW', 5, 'U28695']], ['AUA1M', ['A', 'LOWW', 'VIE', 5, null]], ['EZY11AA', null]]), regs: new Map() };
  W.c = { w }; W.L = { get: async () => ({ hash: 'x', schluessel: k }), put: async () => {} }; W.T = { b: board, t: {}, z: { day: '2026-12-23', m: {} } };
  assert.equal(orte('09:00'), '', 'noch lange nicht dran'); assert.equal(orte('13:00'), 'LGW30'); assert.deepEqual(W.suche(um('13:00'), {}).cs, ['EZY68KZ'], 'nur was von dort zu uns kommt'); assert.equal(orte('13:00', { 'U28695@2026-12-23': { kind: 'Start', dep: '2026-12-23T12:30:00+01:00' } }), '', 'längst gestartet');
  const s = Date.now() / 1000, a = { hex: '407f5f', flight: 'EZY68KZ', r: 'G-EJCO', t: 'A320', lat: 51.15, lon: -0.18, alt_baro: 'ground', gs: 12, at: s - 2 }, schick = ac => W.funk(new Request('http://w/funk', { method: 'POST', body: JSON.stringify({ ac }), headers: { Authorization: 'Bearer ' + k } }));
  assert.equal((await schick([a, { ...a, hex: '111111', flight: 'EZY99ZZ' }, { ...a, hex: '222222', flight: 'EZY11AA' }, { ...a, hex: '333333', lat: 53.35, lon: -2.27 }]))[0].n, 1, 'nur der Gesuchte, nur an seinem Flughafen'); assert.equal(W.T.t['407f5f'].kn[4], 'U28695');
  const x = W.T.t['407f5f'].a, id = 'arr:U2 8695@15:00'; W.T.z.m[id] = { hex: '407f5f', how: 'kn' }; x.at = um('13:00') / 1000; assert.equal(orte('13:01'), 'LGW30', 'rollt noch'); Object.assign(x, { ground: false, alt: 9000 }); assert.equal(orte('13:01'), '', 'in der Luft');
  Object.assign(x, { lat: 47.4, lon: 11.9, at: um('14:50') / 1000 }); assert.equal(orte('14:51'), 'INN4', 'im Anflug'); W.T.z.m[id].land = um('14:52') / 1000; assert.equal(orte('14:53'), 'INN4'); assert.equal(orte('14:55'), '', 'gelandet');
  W.T.z.m['dep:U2 8696@16:00'] = { hex: '407f5f' }; assert.equal(orte('15:50'), ''); assert.equal(orte('15:58'), 'INN4'); board.departures[0].info = 'Gate geschlossen'; assert.equal(orte('15:45'), 'INN4'); W.T.z.m['dep:U2 8696@16:00'].weg = um('16:02') / 1000; assert.equal(orte('16:04'), 'INN4'); assert.equal(orte('16:06'), '');
});
test('Neues Rufzeichen: das Kennzeichen aus der Startliste erkennt den Flieger schon am Stand', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bp-')), 'w.mjs'); fs.writeFileSync(f, fs.readFileSync(new URL('../worker/worker.js', import.meta.url), 'utf8').replace('export class Tracker', 'class Tracker').replace('export default {', 'const HAUPT = {') + '\nexport { vorabFragen, fidsDazu, zuordnen, tkWanted };');
  const { vorabFragen, fidsDazu, zuordnen, tkWanted } = await import(f), um = h => Date.parse(`2026-12-23T${h}:00+01:00`), id = 'arr:U2 6643@10:20', b = { day: '2026-12-23', arrivals: [{ time: '10:20', flights: ['U2 6643'], place: 'Birmingham', type: 'A320', info: '' }], departures: [] }, snap = { flights: [{ ap: 'BHX', key: 'U26643', sched: '2026-12-23T07:15:00Z', dep: null, reg: null }] }, obs = {};
  assert.deepEqual(vorabFragen(b, null, obs, snap, um('07:30')), [], 'zu früh'); assert.deepEqual(vorabFragen(b, null, obs, snap, um('07:55')), ['BHX']);
  obs.fids = { BHX: { v: um('07:55'), t: um('07:55'), L: [{ key: 'U26643', reg: 'G-UZHX', ziel: 'INN', soll: um('08:15'), start: null }, { key: 'U26645', reg: 'G-UZAA', ziel: 'GVA', soll: um('08:10'), start: null }] } }; fidsDazu(snap, obs, b); assert.equal(snap.flights[0].reg, 'G-UZHX'); assert.equal(snap.flights.length, 1); assert.deepEqual(vorabFragen(b, null, obs, snap, um('08:30')), [], 'Kennzeichen bekannt');
  const w = tkWanted(b, new Map(), {}, snap, {}, um('08:00'), new Map(), null, {}); assert.equal(w.regs.get('GUZHX')[2], 'BHX', 'wird gesucht');
  const a = (reg, hex) => [hex, { kn: null, a: { cs: 'EZY77QQ', reg, type: 'A320', lat: 52.4539, lon: -1.748, alt: 0, ground: true, gs: 0, vr: 0, trk: null, at: um('08:05') / 1000 } }], z = zuordnen(null, { board: b, bound: {}, adb: {}, now: um('08:05'), snap, trk: Object.fromEntries([a('G-UZAA', '400001'), a('G-UZHX', '400002')]) }); assert.equal(z.m[id].hex, '400002'); assert.equal(z.m[id].how, 'pre');
});
test('Rufzeichen allein beweist nichts: bestätigt erst durch Kennzeichen, Startzeit samt Kurs oder Sinkflug', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bp-')), 'w.mjs'); fs.writeFileSync(f, fs.readFileSync(new URL('../worker/worker.js', import.meta.url), 'utf8').replace('export class Tracker', 'class Tracker').replace('export default {', 'const HAUPT = {') + '\nexport { zuordnen, vorabFragen };');
  const { zuordnen, vorabFragen } = await import(f), um = h => Date.parse(`2026-12-24T${h}:00+01:00`), id = 'arr:U2 8695@11:45', b = { day: '2026-12-24', arrivals: [{ time: '11:45', flights: ['U2 8695'], place: 'London LGW', type: 'A320', info: '' }], departures: [] };
  const lauf = (z, h, a, snap = { flights: [] }) => zuordnen(z, { board: b, bound: {}, adb: {}, now: um(h), snap, trk: { '407f63': { kn: ['A', 'EGKK', 'LGW', 5, 'U28695'], a: { cs: 'EZY68KZ', reg: 'G-EJCK', type: 'A320', gs: 0, vr: 0, trk: null, alt: 0, ground: true, lat: 51.1481, lon: -0.1903, at: um(h) / 1000, ...a } } } });
  let z = lauf(null, '09:50', {}); assert.equal(z.m[id].how, 'kn'); assert.ok(!z.m[id].fest, 'steht nur da');
  assert.deepEqual(vorabFragen(b, z, {}, { flights: [] }, um('09:50')), ['LGW'], 'Kennzeichen wird nachgefragt'); assert.deepEqual(vorabFragen(b, z, {}, { flights: [] }, um('09:50'), false), [], 'nur wenn das Kontingent reicht');
  const mit = lauf(structuredClone(z), '09:52', {}, { flights: [{ ap: 'LGW', key: 'U28695', sched: '2026-12-24T08:55:00Z', dep: null, reg: 'G-EJCK' }] }); assert.equal(mit.m[id].how, 'pre', 'Kennzeichen stimmt');
  const S = { flights: [{ ap: 'LGW', key: 'U28695', sched: '2026-12-24T08:55:00Z', dep: '2026-12-24T09:00:00Z', depKind: 'Start', reg: null }] }, flug = { ground: false, alt: 30000, gs: 440, lat: 49.8, lon: 3.6 };
  z = lauf(z, '10:32', { ...flug, trk: 20 }, S); assert.ok(!(z.m[id] || {}).fest, 'falscher Kurs'); z = lauf(z, '10:33', { ...flug, trk: 118 }, S); assert.equal(z.m[id].fest, 1, 'Startzeit und Kurs passen');
});
test('Startwache: gesucht wird vor dem Abheben und nach der Startmeldung, bis der Flieger mit Rufzeichen am Radar ist', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bp-')), 'w.mjs'); fs.writeFileSync(f, fs.readFileSync(new URL('../worker/worker.js', import.meta.url), 'utf8').replace('export default {', 'const HAUPT = {'));
  const { Tracker } = await import(f), um = h => Date.parse(`2026-12-23T${h}+01:00`), id = 'dep:OS 0106@15:15', echt = globalThis.fetch, W = Object.create(Tracker.prototype); let ac = [], n = 0; W.c = {}; W.L = { get: async () => ({}), put: async () => {} };
  globalThis.fetch = async () => { n++; return new Response(JSON.stringify({ now: Date.now(), ac }), { headers: { 'content-type': 'application/json' } }); };
  const lauf = async (zeit, info, weg, t = {}) => { W.T = { t, z: { day: '2026-12-23', m: { [id]: { hex: '440823', reg: 'OE-LWG', ...(weg ? { weg: um(weg) / 1000 } : {}) } } } }; const r = await W.startwache({ day: '2026-12-23', departures: [{ time: '15:15', flights: ['OS 0106'], place: 'Wien', info }] }, um(zeit), um(zeit) / 1000); return [r, W.T.t['440823']?.a?.alt]; };
  try {
    assert.equal((await lauf('14:40:00', ''))[0], false, 'noch lange nicht dran'); assert.equal((await lauf('15:01:00', 'Gate geschlossen'))[0], true);
    ac = [{ hex: '440823', flight: '', r: 'OE-LWG', t: 'E195', lat: 47.271, lon: 11.439, alt_baro: 9275, gs: 274, track: 60, baro_rate: 2500, seen_pos: 1 }]; await new Promise(r => setTimeout(r, 20));
    const [r] = await lauf('15:36:11', 'gestartet 15:31', '15:31:00'); assert.equal(r, true, 'Start gemeldet, aber noch nicht am Radar: weitersuchen');
    assert.equal((await lauf('15:36:30', 'gestartet 15:31', '15:31:00', { '440823': { p: [], kn: null, a: { cs: 'AUA10X', ground: false, alt: 10225, at: um('15:36:27') / 1000 } } }))[0], false, 'mit Rufzeichen da: fertig'); assert.equal((await lauf('15:50:00', 'gestartet 15:31', '15:31:00'))[0], false, 'nach 15 Minuten aufgeben'); assert.ok(n >= 1 && n <= 2, 'nur gefragt, wenn es nötig ist');
  } finally { globalThis.fetch = echt; }
});
test('Rufzeichen-Verzeichnis: wer regelmäßig nach Innsbruck flog, zählt; wer ebenso oft woandershin flog, nicht', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bp-')), 'w.mjs'); fs.writeFileSync(f, fs.readFileSync(new URL('../worker/worker.js', import.meta.url), 'utf8').replace('export class Tracker', 'class Tracker').replace('export default {', 'const HAUPT = {') + '\nexport { verzLesen, csiMap, tkWanted };');
  const { verzLesen, csiMap, tkWanted } = await import(f), v = verzLesen(VERZ); assert.deepEqual(v.inn, { EZY21NY: ['LGW', 2] }, 'EZY9XX flog einmal her und einmal woandershin'); assert.equal(v.weg.LGW, 'EZY77CD'); assert.equal(v.bis, '2026-12-20');
  const m = csiMap({ d: { '2026-12-21A': [['EZY21NY', 'EGKK', 'LGW']] } }, v); assert.equal(m.get('EZY21NY').n, 3); assert.equal(csiMap(null, null).size, 0);
  const w = tkWanted({ day: '2026-12-22', arrivals: [{ time: '10:00', flights: ['U2 8693'], place: 'London LGW', info: '' }], departures: [] }, m, {}, null, {}, Date.parse('2026-12-22T07:30:00+01:00'), new Map(), null, {}); assert.deepEqual(w.cs.get('EZY21NY').slice(0, 1).concat(w.cs.get('EZY21NY')[2]), ['A', 'LGW'], 'wird schon vor dem Start gesucht');
});
test('Amsterdam nennt das Flugzeug Stunden vorher (HV 6609 am 23.12.): erst zeigen, wenn es dort steht, und nicht sperren, wenn es vorher noch woandershin fliegt', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bp-')), 'w.mjs'); fs.writeFileSync(f, fs.readFileSync(new URL('../worker/worker.js', import.meta.url), 'utf8').replace('export class Tracker', 'class Tracker').replace('export default {', 'const HAUPT = {') + '\nexport { zuordnen };');
  const { zuordnen } = await import(f), um = h => Date.parse(`2026-12-23T${h}:00+01:00`), id = 'arr:HV 6609@18:00', board = { day: '2026-12-23', arrivals: [{ time: '18:00', flights: ['HV 6609'], place: 'Amsterdam', type: 'B738', info: '' }], departures: [] };
  const lauf = (z, zeit, a, dep) => zuordnen(z, { board, bound: {}, adb: {}, now: um(zeit), snap: { flights: [{ ap: 'AMS', key: 'HV6609', reg: 'PH-HXB', sched: new Date(um('16:20')).toISOString(), ...(dep ? { dep: new Date(um(dep)).toISOString(), depKind: 'Start' } : {}) }] }, trk: { '48520a': { kn: ['A', '', 'AMS', 0, 'HV6609', 1], a: { cs: 'TRA6412', reg: 'PH-HXB', type: 'B738', at: um(zeit) / 1000 - 5, ground: false, alt: 26800, gs: 290, vr: -2000, trk: 291, ...a } } } });
  const hin = { lat: 52.24, lon: 6.74 }, dort = { lat: 52.31, lon: 4.76, ground: true, alt: 0, gs: 0, trk: null, vr: 0 };
  let z = lauf(null, '13:00', hin); assert.equal(z.m[id], undefined, 'noch auf dem Weg nach Amsterdam'); z.nie = { [id + '48520a']: 1 };   // so stand es nach der alten Regel im Speicher
  z = lauf(z, '13:30', dort); assert.equal(z.m[id], undefined, 'steht schon in Amsterdam, aber noch drei Stunden bis zum Abflug'); z = lauf(z, '15:25', dort); assert.equal(z.m[id].reg, 'PH-HXB', 'eine Stunde vorher'); assert.equal(z.m[id].how, 'pre');
  z = lauf(z, '15:50', { lat: 52.6, lon: 3.2, trk: 280, alt: 20000, vr: 1800, cs: 'TRA21K' }); assert.equal(z.m[id], undefined, 'fliegt vorher noch eine andere Runde');
  z = lauf(z, '16:05', dort); assert.equal(z.m[id].reg, 'PH-HXB', 'wieder da: gilt wieder'); z = lauf(z, '16:40', { lat: 51.6, lon: 5.9, trk: 140, alt: 22000, vr: 1800, cs: 'TRA36F' }, '16:25'); assert.equal(z.m[id].reg, 'PH-HXB', 'gestartet, zu uns');
});
test('Birmingham, 23.12.: die Tafel sagt 10:40, der Flieger landet um 10:05 und wird trotzdem erkannt', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bp-')), 'w.mjs'); fs.writeFileSync(f, fs.readFileSync(new URL('../worker/worker.js', import.meta.url), 'utf8').replace('export class Tracker', 'class Tracker').replace('export default {', 'const HAUPT = {') + '\nexport { zuordnen };');
  const { zuordnen } = await import(f), um = h => Date.parse(`2026-12-23T${h}:00+01:00`), id = 'arr:U2 6643@10:20', F = (n, time, place, info = '', type = 'A20N') => ({ flights: [n], time, place, info, type });
  const plan = (info, mehr = []) => ({ day: '2026-12-23', arrivals: [F('U2 6643', '10:20', 'Birmingham', info), F('U2 2281', '10:55', 'Manchester'), F('U2 8697', '14:00', 'London LGW'), ...mehr], departures: [F('U2 6644', '11:05', 'Birmingham'), F('U2 2282', '11:35', 'Manchester')] });
  const man = { kn: ['A', '', 'MAN', 0, 'U22281', 1], a: { cs: 'EZY62VD', reg: 'G-UZHI', type: 'A20N', lat: 48.4, lon: 11.1, alt: 25900, ground: false, gs: 421, trk: 150, vr: -1300 } }, bhx = a => ({ kn: null, a: { cs: 'EZY15DC', reg: 'G-UZHX', type: 'A20N', ground: false, ...a } });
  const lauf = (z, zeit, info, a, mehr, ohneMan) => zuordnen(z, { board: plan(info, mehr), bound: {}, adb: {}, now: um(zeit), snap: { flights: [] }, trk: { ...(ohneMan ? {} : { 407568: { ...man, a: { ...man.a, at: um(zeit) / 1000 - 5 } } }), '40772d': bhx({ at: um(zeit) / 1000 - 5, ...a }) } });
  const weit = { lat: 47.45, lon: 11.95, alt: 11500, gs: 260, trk: 245, vr: -900 }, tal = { lat: 47.29, lon: 11.55, alt: 5000, gs: 150, trk: 260, vr: -900 }, bahn = { lat: 47.265, lon: 11.3879, alt: 2150, gs: 0, trk: null, vr: -800 };
  let z = lauf(null, '09:58', 'verspätet 10:40', weit); assert.equal(z.m[id], undefined, 'noch nicht im Inntal: nicht schätzen'); z = lauf(z, '10:01', 'verspätet 10:40', tal); assert.equal(z.m[id]?.reg, 'G-UZHX', 'die geplante Zeit zählt auch'); assert.equal(z.m['arr:U2 2281@10:55'].reg, 'G-UZHI');
  z = lauf(z, '10:05', 'verspätet 10:40', bahn); z = lauf(z, '10:07', 'verspätet 10:40', { ...bahn, at: um('10:05') / 1000 }); assert.ok(z.m[id].land, 'gelandet, auch wenn die Tafel noch 10:40 sagt'); assert.equal(z.m['dep:U2 6644@11:05'].reg, 'G-UZHX', 'und er ist der Flieger für den Rückflug');
  assert.equal(lauf(null, '09:35', '', tal).m[id]?.reg, 'G-UZHX', '45 Minuten zu früh, aber schon vor der Bahn'); assert.equal(lauf(null, '09:35', '', weit).m[id], undefined, 'weiter weg reicht das nicht');
  assert.deepEqual(Object.keys(lauf(null, '10:32', '', tal, [], true).m), [], 'Birmingham und Manchester kommen gleich gut in Frage: lieber keiner'); assert.equal(lauf(null, '10:02', '', { ...tal, cs: 'RYR1AB' }).m[id], undefined, 'andere Airline');
  z = lauf(null, '10:09', 'gelandet 10:06', { ...bahn, at: um('10:05') / 1000 }); assert.equal(z.m[id].reg, 'G-UZHX', 'erst nach der Meldung der Tafel erkannt'); assert.equal(z.m[id].lq, 'Tafel');
});
test('Flughafen ohne Tafel: eigene Startliste, zugeordnet erst im Sinkflug auf Innsbruck', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bp-')), 'w.mjs'); fs.writeFileSync(f, fs.readFileSync(new URL('../worker/worker.js', import.meta.url), 'utf8').replace('export class Tracker', 'class Tracker').replace('export default {', 'const HAUPT = {') + '\nexport { zuordnen, eigenOffen, ebenGestartet, OBS_APT };');
  const { zuordnen, eigenOffen, ebenGestartet, OBS_APT } = await import(f), um = h => Date.parse(`2026-12-23T${h}:00+01:00`), id = 'arr:U2 6643@10:20', F = (n, time, place, info = '') => ({ flights: [n], time, place, info, type: 'A20N' });
  const board = { day: '2026-12-23', arrivals: [F('U2 6643', '10:20', 'Birmingham', 'verspätet 10:40'), F('U2 8697', '14:00', 'London LGW')], departures: [] };
  assert.deepEqual(eigenOffen(board, null, um('08:25')).map(x => x[1]), ['BHX'], 'Gatwick hat eine eigene Liste'); assert.equal(eigenOffen(board, null, um('07:30')).length, 0); assert.equal(eigenOffen(board, { day: '2026-12-23', m: { [id]: { how: 'kn' } } }, um('08:25')).length, 1, 'nur von früheren Tagen bekannt: trotzdem beim Start nachsehen'); assert.equal(eigenOffen(board, { day: '2026-12-23', m: { [id]: { how: 'obs' } } }, um('08:25')).length, 0, 'beim Start erkannt: fertig');
  const st = a => ebenGestartet({ lat: 52.35, lon: -1.5, alt: 6000, vr: 2200, trk: 130, ground: false, ...a }, OBS_APT.BHX); assert.ok(st({})); assert.ok(!st({ vr: -900 }), 'landet dort'); assert.ok(!st({ alt: 31000 }), 'fliegt nur darüber'); assert.ok(!st({ ground: true, alt: 0 }));
  const eigen = { '40772d': { ap: 'BHX', t: um('08:15'), cs: 'EZY15DC' }, '4408aa': { ap: 'BHX', t: um('08:12'), cs: 'EZY77AB' } }, P = (cs, a) => ({ kn: null, a: { cs, reg: cs, type: 'A20N', ground: false, gs: 440, ...a } });
  const lauf = (zeit, a, b, e = eigen) => zuordnen(null, { board, bound: {}, adb: {}, eigen: e, now: um(zeit), snap: { flights: [] }, trk: { '40772d': P('EZY15DC', { at: um(zeit) / 1000 - 5, ...a }), ...(b ? { '4408aa': P('EZY77AB', { at: um(zeit) / 1000 - 5, ...b }) } : {}) } }).m[id];
  const mitte = { lat: 50.4, lon: 6.5, alt: 37000, vr: 0, trk: 135 }, sinkt = { lat: 48.45, lon: 10.95, alt: 27000, vr: -1500, trk: 150 };
  assert.equal(lauf('09:10', mitte), undefined, 'unterwegs ist das Ziel noch offen'); assert.equal(lauf('09:44', sinkt).how, 'sel'); assert.equal(lauf('09:44', sinkt, { lat: 47.6, lon: 11.2, alt: 36000, vr: 0, trk: 170 }).reg, 'EZY15DC', 'wer hoch über uns weiterfliegt, zählt nicht');
  assert.equal(lauf('09:44', sinkt, null, {}), undefined, 'ohne gesehenen Start erst kurz vor der Landung'); assert.equal(lauf('09:44', { ...sinkt, trk: 95 }), undefined, 'sinkt nach München'); assert.equal(lauf('09:44', sinkt, { ...sinkt, lat: 48.6 }), undefined, 'zwei von dort im Sinkflug: lieber keiner');
});
test('Start in Birmingham (echte Startliste vom 23.12.): wenige Minuten nach dem Abheben steht fest, wer nach Innsbruck fliegt', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bp-')), 'w.mjs'); fs.writeFileSync(f, fs.readFileSync(new URL('../worker/worker.js', import.meta.url), 'utf8').replace('export class Tracker', 'class Tracker').replace('export default {', 'const HAUPT = {') + '\nexport { startWahl, fidsLesen, fidsFrei, zuordnen, partnerZeiten };');
  const { startWahl, fidsLesen, fidsFrei, zuordnen, partnerZeiten } = await import(f), um = h => Date.parse(`2026-12-23T${h}:00+01:00`), F = (n, time, place, info = '') => ({ flights: [n], time, place, info, type: 'A20N' });
  const roh = JSON.parse(fs.readFileSync(new URL('./faelle/startliste_bhx.json', import.meta.url), 'utf8')), L = fidsLesen(roh), b = { day: '2026-12-23', arrivals: [F('U2 6643', '10:20', 'Birmingham'), F('U2 8697', '14:00', 'London LGW')], departures: [] };
  assert.deepEqual(L.find(q => q.key === 'U26643'), { key: 'U26643', cs: '', hex: null, reg: '', ziel: 'INN', soll: um('08:15'), start: null }); const g = L.find(q => q.reg === 'G-UZHX'); assert.equal(g.hex, '40772d'); assert.equal(g.ziel, null); assert.equal(g.start, um('08:30'));
  const E = { '40772d': { ap: 'BHX', t: um('08:31'), cs: 'EZY15DC', reg: 'G-UZHX', type: 'A20N' }, 406670: { ap: 'BHX', t: um('08:12'), cs: 'EZY12WU', reg: 'G-EZUW', type: 'A320' }, '407f79': { ap: 'BHX', t: um('08:04'), cs: 'EZY648G', reg: 'G-UJEA', type: 'A20N' } }, pos = (cs, lat, lon, trk, zeit) => ({ a: { cs, lat, lon, trk, alt: 21000, gs: 400, vr: 1800, ground: false, at: um(zeit) / 1000 - 5 } });
  const wer = (zeit, trk, obs, weg) => startWahl(b, null, trk, { eigen: E, bound: {}, ...obs }, um(zeit), weg), los = pos('EZY15DC', 52.15, -0.75, 118, '08:38'), alle = { '40772d': los, 406670: pos('EZY12WU', 52.4, 1.5, 95, '08:38') };
  assert.deepEqual(wer('08:34', { '40772d': pos('EZY15DC', 52.35, -1.5, 130, '08:34') }), { binden: [], fragen: ['BHX'] }, 'eben abgehoben: jetzt nach der Startliste fragen');
  let w = wer('08:38', alle, { fids: { BHX: { t: um('08:37'), v: um('08:37'), L } } }); assert.equal(w.binden.length, 1, '8 Minuten nach dem Start'); assert.equal(w.binden[0].reg, 'G-UZHX'); assert.equal(w.binden[0].key, 'U26643@2026-12-23');
  assert.deepEqual(wer('08:38', { '40772d': pos('EZY15DC', 51.8, -1.9, 185, '08:38') }, { fids: { BHX: { t: um('08:37'), v: um('08:37'), L } } }).binden, [], 'fliegt nach Süden, Richtung Alicante');
  const F2 = { fids: { BHX: { t: um('08:37'), v: um('08:37'), L } } }, E2 = { '4408aa': { ap: 'BHX', t: um('08:29'), cs: 'EZY77CD', type: 'A20N' } }, beide = { ...alle, '4408aa': pos('EZY77CD', 52.1, -0.6, 118, '08:38') };
  assert.deepEqual(wer('08:38', beide, { ...F2, eigen: { ...E, ...E2 } }).binden, [], 'zwei in dieselbe Richtung: keiner'); assert.equal(wer('08:38', beide, { ...F2, eigen: { ...E, ...E2 } }, { BHX: 'EZY1AA EZY77CD' }).binden[0].reg, 'G-UZHX', 'der andere fliegt sonst immer woandershin: scheidet aus');
  const auch = L.map(q => q.key === 'U26603' ? { ...q, ziel: 'MUC' } : q); assert.deepEqual(wer('08:38', alle, { fids: { BHX: { t: um('08:37'), v: um('08:37'), L: auch } } }).binden, [], 'es könnte auch der Flug nach München sein: lieber keiner');
  const direkt = L.map(q => q.key === 'U26643' ? { ...q, hex: '40772d', reg: 'G-UZHX', cs: 'EZY15DC', start: um('08:30') } : q); w = wer('08:33', {}, { eigen: {}, fids: { BHX: { t: um('08:32'), v: um('08:32'), L: direkt } } }); assert.equal(w.binden[0].hex, '40772d', 'steht direkt in der Startliste');
  assert.deepEqual(wer('08:45', {}, { eigen: {} }).fragen, ['BHX'], 'am Radar nichts gesehen: die Liste fragen'); assert.deepEqual(wer('07:40', {}, { eigen: {} }).fragen, []);
  const bound = { 'U26643@2026-12-23': { hex: '40772d', cs: 'EZY15DC', reg: 'G-UZHX', ap: 'BHX', t: um('08:31'), start: 1 } }, z = zuordnen(null, { board: b, trk: { '40772d': { kn: null, ...los } }, bound, snap: { flights: [] }, adb: {}, eigen: E, now: um('08:39') }); assert.equal(z.m['arr:U2 6643@10:20'].how, 'obs'); assert.deepEqual(partnerZeiten(b, { flights: [], arrivals: [] }, um('08:39'), bound), { 'arr:U2 6643@10:20': [um('08:31') / 1000] });
  const reset = Date.parse('2027-01-21T21:34:00+01:00'); assert.equal(fidsFrei({ left: 374, reset }, um('12:00')), 4, 'Mittwoch'); const sa = fidsFrei({ left: 374, reset }, um('12:00') + 3 * 864e5); assert.ok(sa >= 14 && sa <= 18, 'Samstag: ' + sa); assert.equal(fidsFrei({ left: 374, reset, fTag: '2026-12-23', f: 4 }, um('12:00')), 0);
});
test('Meldungen: Check-in-Zeiten, Einstellungen und Texte', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bp-')), 'w.mjs'); fs.writeFileSync(f, fs.readFileSync(new URL('../worker/worker.js', import.meta.url), 'utf8').replace('export class Tracker', 'class Tracker').replace('export default {', 'const HAUPT = {') + '\nexport { meldungen, meldText };');
  const { meldungen, meldText } = await import(f), F = (n, time, place, info = '') => ({ flights: [n], time, place, info }), T = { t: {}, z: { m: { 'arr:OS 0678@13:35': { land: Date.parse('2026-12-21T13:31:00+01:00') / 1000 } } } }, um = h => Date.parse(`2026-12-21T${h}:00+01:00`);
  const b = { day: '2026-12-21', departures: [F('OS 0677', '14:35', 'Warschau'), F('LS 1842', '13:05', 'Bristol', 'Neue Zeit 15:00'), F('U2 8694', '06:30', 'London LGW'), F('EW 1', '12:00', 'Hamburg', 'annulliert'), F('SK 7944', '13:05', 'Stockholm')], arrivals: [F('OS 0678', '13:35', 'Warschau'), F('LS 1841', '11:50', 'Bristol')] };
  const E = meldungen(b, T, REGELN, { airlines: { SK: { close: 50 } }, hidden: ['LS'] }, um('13:32')), e = id => E.find(x => x.id === id), z = id => new Date(e(id).t).toLocaleTimeString('de-AT', { timeZone: 'Europe/Vienna' }).slice(0, 5);
  assert.equal(z('auf:dep:OS 0677@14:35'), '12:35'); assert.equal(z('zu:dep:OS 0677@14:35'), '14:05'); assert.equal(z('auf:dep:U2 8694@06:30'), '05:00', 'nicht vor 5 Uhr'); assert.equal(z('zu:dep:SK 7944@13:05'), '12:15', 'eigene Zeit aus den Einstellungen');
  assert.ok(!E.some(x => /LS 1842|EW 1/.test(x.id)), 'ausgeblendet oder gestrichen'); assert.equal(e('land:arr:LS 1841@11:50'), undefined, 'ohne Signal keine Landung ankündigen'); assert.equal(e('da:arr:OS 0678@13:35').da, true);
  const x = { land: 1 }; assert.deepEqual(meldText('land', [e('da:arr:OS 0678@13:35')], um('13:32'), x), { g: 'land', t: 'WAW ist gelandet', b: 'OS 0678 um 13:31, weiter als OS 0677, Check-in bis 14:05' });
  assert.deepEqual(meldText('auf', [e('auf:dep:OS 0677@14:35')], um('12:35'), x), { g: 'auf', t: 'WAW ist offen', b: 'OS 0677, bis 14:05' });
  assert.deepEqual(meldText('auf', [e('auf:dep:OS 0677@14:35'), e('auf:dep:SK 7944@13:05')], um('12:35'), x), { g: 'auf', t: 'Offen: WAW, ARN', b: 'ARN SK 7944 bis 12:15\nWAW OS 0677 bis 14:05' });
});
test('Der Plan kommt fertig gerechnet, das Widget muss nur anzeigen', async () => {
  const { j } = await hol('/plan'), c = j.checkins.find(x => x.flug === 'U2 8700'); assert.equal(j.tag, '2026-12-21'); assert.equal(j.hinweis, null); assert.equal(j.checkins.length, 4);
  assert.deepEqual({ ...c, ab: 0, bis: 0 }, { flug: 'U2 8700', code: 'LGW', ort: 'London LGW', ab: 0, bis: 0, abUhr: '15:40', bisUhr: '17:20', abflug: '18:00', text: 'landet 17:12', art: 'kommt' });
  assert.equal(c.bis, Date.parse('2026-12-21T17:20:00+01:00')); assert.equal(j.checkins.find(x => x.flug === 'OS 108').abUhr, '16:59', 'die eigene Einstellung von oben (111 min) gilt'); assert.ok(j.checkins.every((x, i, L) => !i || L[i - 1].ab <= x.ab));
});
test('nach Mitternacht holt der Server den neuen Tag, danach ist bis 5 Uhr Ruhe', async () => {
  const alt = TAFEL, neu = TAFEL.replace('"2026-12-21" selected', '"2026-12-21"').replace('"2026-12-22"', '"2026-12-22" selected'), v = Date.parse('2026-12-22T00:21:00+01:00') - Date.now(); let seite = alt, n = 0;
  const code = `const ECHT = Date, VERSATZ = ${v}; globalThis.Date = class extends ECHT { constructor(...a) { if (a.length) super(...a); else super(ECHT.now() + VERSATZ); } static now() { return ECHT.now() + VERSATZ; } };\n` + fs.readFileSync(new URL('../worker/worker.js', import.meta.url), 'utf8').replaceAll('storage.setAlarm(', 'storage.setAlarm(-VERSATZ + ').replace('TAKT = 15000, RUNDE = 180000', 'TAKT = 300, RUNDE = 9e9').replace('nacht ? 290000', 'nacht ? 200').replace('return 120000;', 'return 300;');
  const m = new Miniflare(convertV4MiniflareOptions({ modules: true, script: code, compatibilityDate: '2025-12-01', kvNamespaces: ['SETTINGS'], durableObjects: { TRACK: { className: 'Tracker', useSQLite: true } }, bindings: { FLYITALY_KEY: 'test' }, outboundService: q => new URL(q.url).host.includes('innsbruck') ? (n++, new Response(seite, { headers: { 'content-type': 'text/html' } })) : new Response('{}', { headers: { 'content-type': 'application/json' } }) }));
  const tag = async () => { const j = await (await m.dispatchFetch('http://w/state')).json(); return j.board && j.board.day; };
  try { assert.ok(await bis(async () => await tag() === '2026-12-21')); assert.ok(await bis(() => n >= 3), 'versucht es weiter, solange noch der alte Tag dasteht'); seite = neu; assert.ok(await bis(async () => await tag() === '2026-12-22'), 'der neue Tag fehlt'); await warte(500); const k = n; await warte(1500); assert.equal(n, k, 'nachts keine weiteren Abfragen'); } finally { await m.dispose(); }
});
test('BA 2622 am 24.12. (echte Spur): der dort gestartete Flieger zählt, nicht BA 936 aus Heathrow, der nur vorbeikommt', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bp-')), 'w.mjs'); fs.writeFileSync(f, fs.readFileSync(process.env.WORKER || new URL('../worker/worker.js', import.meta.url), 'utf8').replace('export class Tracker', 'class Tracker').replace('export default {', 'const HAUPT = {') + '\nexport { startsBeobachten, zuordnen, knVon };');
  const { startsBeobachten, zuordnen, knVon } = await import(f), t = 1798123166, id = 'arr:BA 2622@17:15', b = { day: '2026-12-24', arrivals: [{ time: '17:15', flights: ['BA 2622'], place: 'London LGW', type: 'A320', info: 'erwartet 17:05' }], departures: [] };
  const echt = { p: [[51.156, -0.172, 1798122088, 0], [51.156, -0.173, 1798122102, 0], [51.156, -0.173, 1798122116.8, 0], [51.155, -0.173, 1798122132, 0], [51.154, -0.173, 1798122148, 0], [51.154, -0.173, 1798122257, 0], [51.153, -0.172, 1798122269.7, 0], [51.153, -0.172, 1798122285, 0], [51.152, -0.169, 1798122330, 0], [51.152, -0.168, 1798122882, 0], [51.151, -0.168, 1798122896.7, 0], [51.145, -0.215, 1798122965, 1275], [51.142, -0.231, 1798122980, 1875], [51.138, -0.27, 1798123013, 2975], [51.138, -0.291, 1798123028, 3500], [51.144, -0.312, 1798123044, 3825], [51.154, -0.325, 1798123060, 4050], [51.17, -0.332, 1798123075, 4300], [51.187, -0.324, 1798123090, 4525], [51.199, -0.304, 1798123105, 4725], [51.204, -0.273, 1798123120, 4775], [51.203, -0.243, 1798123135, 4800], [51.206, -0.211, 1798123150, 5000], [51.214, -0.14, 1798123184, 5425], [51.217, -0.103, 1798123199, 5650], [51.214, -0.069, 1798123214, 6000], [51.208, 0.004, 1798123245, 6750], [51.207, 0.072, 1798123275, 8275], [51.206, 0.109, 1798123291, 9475], [51.199, 0.266, 1798123353, 11800], [51.194, 0.39, 1798123398, 13750]], kn: ['A', '', 'LGW', 11, null] }, S = { flights: [{ ap: 'LGW', key: 'BA2622', sched: '2026-12-24T14:15:00Z', dep: '2026-12-24T14:35:00Z', depKind: 'Start' }] };
  echt.a = { cs: 'EFW1LC', reg: 'G-EUUX', type: 'A320', lat: 51.21, lon: -0.17, alt: 5600, ground: false, gs: 260, vr: 1500, trk: 60, at: t - 5 };
  const altF = globalThis.fetch, altD = Date.now, ba936 = { hex: '4075ff', flight: 'BAW936', r: 'G-NEOR', t: 'A21N', lat: 51.27, lon: 0.5, alt_baro: 17425, gs: 420, track: 95, baro_rate: 2000, seen_pos: 1, seen: 1 }; Date.now = () => t * 1000; globalThis.fetch = async () => new Response(JSON.stringify({ now: t * 1000, ac: [ba936] }), { headers: { 'content-type': 'application/json' } });
  try {
    const obs = {}; await startsBeobachten(obs, S, {}, { '405a46': echt }); assert.equal(obs.bound['BA2622@2026-12-24'].reg, 'G-EUUX', obs.log.join());
    const ohne = {}; await startsBeobachten(ohne, S, {}, {}); assert.equal(ohne.bound['BA2622@2026-12-24'], undefined, 'lieber keiner als ein falscher');
  } finally { globalThis.fetch = altF; Date.now = altD; }
  // schon falsch zugeordnet: von selbst wieder los, und die echte Maschine übernimmt
  const spaet = 1798125046, a = (cs, reg, x) => ({ cs, reg, type: 'A320', ground: false, at: spaet - 3, ...x }), falsch = { hex: '4075ff', cs: 'BAW936', reg: 'G-NEOR', how: 'obs', t };
  const z = zuordnen({ day: b.day, m: { [id]: falsch }, log: [] }, { board: b, bound: { 'BA2622@2026-12-24': { hex: '4075ff', cs: 'BAW936', reg: 'G-NEOR', ap: 'LGW', t: t * 1000 } }, adb: {}, now: spaet * 1000, snap: S, trk: { '4075ff': { p: [], kn: ['A', '', 'LGW', 0, 'BA2622', 1], a: a('BAW936', 'G-NEOR', { lat: 51.107, lon: 6.588, alt: 11225, gs: 366, trk: 54, vr: -1408 }) }, '405a46': { p: [], kn: ['A', '', 'LGW', 11, null], a: a('EFW1LC', 'G-EUUX', { lat: 50.552, lon: 5.981, alt: 39000, gs: 481, trk: 104, vr: 64 }) } } });
  assert.equal(z.m[id].reg, 'G-EUUX'); assert.equal(z.m[id].fest, 1, 'Startzeit und Kurs passen');
  const w = { cs: new Map([['EFW1LC', ['A', '', 'LGW', 11, null]]]), regs: new Map([['GEUUX', ['A', '', 'LGW', 0, 'BA2622', 1]], ['GNEOR', ['A', '', 'LGW', 0, 'BA2622', 1]]]) }; assert.equal(knVon(w, { cs: 'EFW1LC', reg: 'G-EUUX', ground: false })[3], 11); assert.equal(knVon(w, { cs: 'BAW936', reg: 'G-NEOR', ground: false })[3], 0, 'die eigene Zuordnung ist kein Beleg');
});
test('Brüssel am 25.12. (echte Spur): einmal losgerollt, bleibt es dabei, auch wenn das Bodensignal minutenlang fehlt', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bp-')), 'w.mjs'); fs.writeFileSync(f, fs.readFileSync(process.env.WORKER || new URL('../worker/worker.js', import.meta.url), 'utf8').replace('export class Tracker', 'class Tracker').replace('export default {', 'const HAUPT = {') + '\nexport { zuordnen, zuAus };');
  const { zuordnen, zuAus } = await import(f), D = 'dep:TB 2064@09:10', L = 1798182660, b = { day: '2026-12-25', arrivals: [{ time: '08:15', flights: ['TB 2063'], place: 'Brüssel', type: 'E295', info: 'gelandet 08:11' }], departures: [{ time: '09:10', flights: ['TB 2064'], place: 'Brüssel', type: 'E295', info: 'Gate geschlossen' }] };
  const P = [[47.2582, 11.3498, 1798185752, 0], [47.2583, 11.3498, 1798185800, 0], [47.2586, 11.3494, 1798185934, 2], [47.259, 11.3524, 1798186226, 12]];
  let z = { day: b.day, m: { 'arr:TB 2063@08:15': { hex: '449683', cs: 'JAF5MG', reg: 'OO-ETC', how: 'obs', land: L } }, log: [] };
  const schritt = (la, lo, at, gs, now) => { z = zuordnen(z, { board: b, bound: {}, adb: {}, snap: { flights: [] }, now: now * 1000, trk: { 449683: { p: [[47.27, 11.45, L - 60, 2400]], kn: null, a: { cs: 'JAF2DJ', reg: 'OO-ETC', type: 'E295', lat: la, lon: lo, alt: 0, ground: true, gs, vr: 0, trk: 80, at } } } }); return zuAus(z, now * 1000, b).f[D]; };
  assert.equal(schritt(47.2595, 11.352, L + 200, 14, L + 201).fahrt, undefined, 'Hereinrollen nach der Landung zählt nicht');
  const R = P.map(p => schritt(p[0], p[1], p[2], p[3], p[2] + 2)); assert.equal(R[0].fahrt, undefined); assert.equal(R[1].fahrt, undefined, 'ein paar Meter Messfehler sind kein Rollen'); assert.equal(R[2].fahrt, P[2][2], 'zurückgeschoben'); assert.equal(R[3].fahrt, P[3][2]); assert.equal(R[3].st, undefined);
  assert.equal(schritt(47.2586, 11.3494, P[2][2], 2, P[2][2] + 260).fahrt, P[3][2], 'ohne neues Signal bleibt es dabei');
});
test('EW 7278 am 25.12. (echte Spur): zweimal durchgestartet, dann nach München: bleibt immer derselbe Flieger, und das Ausweichen wird gesagt', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bp-')), 'w.mjs'); fs.writeFileSync(f, fs.readFileSync(process.env.WORKER || new URL('../worker/worker.js', import.meta.url), 'utf8').replace('export class Tracker', 'class Tracker').replace('export default {', 'const HAUPT = {') + '\nexport { zuordnen, zuAus, landung };');
  const { zuordnen, zuAus, landung } = await import(f), P = [[48.6886,11.6262,1798205248,27525],[48.5376,11.6648,1798205318,26350],[48.4209,11.6944,1798205373,25375],[48.2698,11.7325,1798205446,22925],[48.1368,11.766,1798205511,20750],[48.0009,11.7999,1798205580,18725],[47.8848,11.8288,1798205642,17000],[47.773,11.8565,1798205703,15725],[47.6562,11.8852,1798205765,13600],[47.5497,11.9134,1798205827,12150],[47.4524,11.9405,1798205889,10800],[47.4114,11.9521,1798205918,10400],[47.3907,11.9542,1798205934,10175],[47.3866,11.9531,1798205937,10150],[47.3687,11.9395,1798205952,10025],[47.3569,11.9235,1798205967,9950],[47.346,11.9028,1798205983,9825],[47.3381,11.8728,1798206004,9600],[47.3235,11.7773,1798206076,8625],[47.3108,11.6896,1798206148,7150],[47.299,11.6098,1798206222,5750],[47.2902,11.5514,1798206284,4800],[47.2814,11.4922,1798206350,3850],[47.2768,11.4612,1798206384,3325],[47.2747,11.4493,1798206396,3150],[47.2708,11.4335,1798206415,2900],[47.2685,11.4203,1798206430,2700],[47.2671,11.4092,1798206440,2525],[47.2597,11.3364,1798206511,3350],[47.2571,11.3074,1798206540,5400],[47.2576,11.2999,1798206548,5900],[47.261,11.2739,1798206576,7250],[47.2621,11.2679,1798206582,7425],[47.2756,11.2109,1798206638,9625],[47.2876,11.1618,1798206684,10575],[47.2884,11.1576,1798206687,10575],[47.2871,11.1395,1798206702,10600],[47.2857,11.1354,1798206704,10600],[47.2832,11.1306,1798206708,10600],[47.2771,11.1232,1798206717,10575],[47.2735,11.1206,1798206720,10600],[47.2697,11.1189,1798206724,10600],[47.2657,11.1181,1798206728,10625],[47.2619,11.1181,1798206732,10625],[47.2577,11.119,1798206736,10625],[47.2538,11.1207,1798206740,10600],[47.2498,11.1235,1798206744,10600],[47.2436,11.1307,1798206752,10600],[47.2407,11.1358,1798206756,10600],[47.2391,11.1401,1798206760,10600],[47.2377,11.1454,1798206764,10600],[47.2371,11.1504,1798206768,10600],[47.237,11.161,1798206778,10625],[47.2373,11.1684,1798206782,10625],[47.2379,11.1757,1798206788,10600],[47.2384,11.18,1798206793,10600],[47.2394,11.1868,1798206796,10600],[47.2408,11.1946,1798206802,10625],[47.2533,11.2607,1798206848,10600],[47.2726,11.371,1798206922,10600],[47.2741,11.3776,1798206929,10600],[47.2777,11.3903,1798206936,10600],[47.3078,11.4804,1798207004,10600],[47.3387,11.5728,1798207074,10600],[47.3717,11.6735,1798207148,10600],[47.4037,11.7692,1798207220,9875],[47.4136,11.7988,1798207244,9500],[47.4163,11.8204,1798207259,9250],[47.4117,11.8393,1798207271,9125],[47.3985,11.8558,1798207287,9125],[47.3838,11.8619,1798207300,9100],[47.3683,11.8654,1798207314,9075],[47.3566,11.8634,1798207324,9100],[47.3448,11.8529,1798207339,9100],[47.3367,11.8378,1798207352,9100],[47.3313,11.8209,1798207365,9075],[47.3301,11.8155,1798207368,9075],[47.3196,11.7508,1798207422,8175],[47.3077,11.6696,1798207488,6800],[47.2941,11.5778,1798207562,5225],[47.2836,11.5068,1798207630,3975],[47.2733,11.4382,1798207704,2850],[47.2649,11.383,1798207762,2525],[47.2642,11.3791,1798207766,2725],[47.263,11.3706,1798207774,3250],[47.2623,11.3667,1798207778,3500],[47.2614,11.3627,1798207782,3750],[47.2601,11.3591,1798207786,4025],[47.2529,11.3497,1798207800,4950],[47.2501,11.3485,1798207804,5200],[47.2474,11.3481,1798207808,5400],[47.2443,11.3489,1798207812,5625],[47.2404,11.3514,1798207818,5900],[47.2364,11.357,1798207824,6275],[47.2348,11.3613,1798207828,6475],[47.2339,11.3659,1798207832,6675],[47.2336,11.3711,1798207836,6875],[47.234,11.3754,1798207840,7050],[47.235,11.3796,1798207844,7175],[47.2367,11.3835,1798207848,7350],[47.2445,11.3906,1798207862,7900],[47.2494,11.3941,1798207870,8200],[47.2516,11.3969,1798207874,8300],[47.2534,11.4,1798207878,8450],[47.255,11.4037,1798207882,8625],[47.2575,11.4116,1798207890,9100],[47.2596,11.4194,1798207898,9575],[47.2634,11.4306,1798207910,9975],[47.2716,11.4533,1798207933,10625],[47.277,11.4669,1798207947,10975],[47.2853,11.4787,1798207960,11325],[47.3325,11.5411,1798208026,13050],[47.3612,11.5791,1798208064,13700],[47.3726,11.593,1798208078,13925],[47.3826,11.5983,1798208091,14100],[47.3948,11.5969,1798208104,14325],[47.4655,11.5724,1798208176,15000],[47.4698,11.5714,1798208180,15000],[47.4776,11.572,1798208188,15000],[47.4806,11.5731,1798208191,15000],[47.542,11.6091,1798208259,15000],[47.6094,11.6501,1798208331,15000],[47.6759,11.6906,1798208402,15000],[47.7368,11.7278,1798208468,15000],[47.797,11.7648,1798208531,14325],[47.8589,11.8028,1798208599,13200],[47.9258,11.8438,1798208670,12000],[47.9869,11.8815,1798208734,10925],[48.0466,11.9182,1798208795,9950],[48.1096,11.9573,1798208860,8925],[48.1589,11.9886,1798208911,7775]], id = 'arr:EW 7278@15:05', F = { time: '15:05', flights: ['EW 7278'], place: 'Hamburg', type: 'A319', info: 'erwartet 15:15' }, b = { day: '2026-12-25', arrivals: [F], departures: [] }, R = Math.PI / 180;
  const kurs = (p, q) => (Math.atan2(Math.sin((q[1] - p[1]) * R) * Math.cos(q[0] * R), Math.cos(p[0] * R) * Math.sin(q[0] * R) - Math.sin(p[0] * R) * Math.cos(q[0] * R) * Math.cos((q[1] - p[1]) * R)) / R + 360) % 360;
  let z = { day: b.day, m: { [id]: { hex: '3c5ee8', cs: 'EWG4UW', reg: 'D-AGWH', how: 'obs' } }, log: [] }, erst = 0;
  const schritt = (p, o) => { z = zuordnen(z, { board: b, bound: {}, adb: {}, snap: { flights: [] }, now: (p[2] + 3) * 1000, trk: { '3c5ee8': { p: P.filter(q => q[2] <= p[2]), kn: ['A', '', 'HAM', 6, null], a: { cs: 'EWG4UW', reg: 'D-AGWH', type: 'A319', lat: p[0], lon: p[1], alt: p[3], ground: false, gs: 220, at: p[2], ...o } } } }); return z.m[id]; };
  for (let i = 1; i < P.length; i++) { const v = P[i - 1], p = P[i], o = schritt(p, { trk: kurs(v, p), vr: (p[3] - v[3]) / Math.max(1, p[2] - v[2]) * 60 }); assert.equal(o && o.reg, 'D-AGWH', 'verloren bei ' + new Date(p[2] * 1000).toISOString() + z.log.join()); assert.equal(o.land, undefined, 'nicht gelandet'); if (o.aus && !erst) erst = p[2]; if (!o.aus) assert.equal(erst, 0, 'einmal erkannt, bleibt es dabei'); }
  const um = new Date(erst * 1000).toISOString().slice(11, 16); assert.ok(um >= '14:15' && um <= '14:23', 'erkannt um ' + um); assert.equal(z.m[id].aus, 'München'); assert.equal(landung(F, { z, t: {} }, () => 0, 0), null, 'keine Landung ankündigen');
  const e = P[P.length - 1][2]; schritt([48.354, 11.79, e + 600, 0], { ground: true, gs: 10, vr: 0, trk: 80 }); assert.equal(z.m[id].unten, 1); assert.equal(zuAus(z, (e + 603) * 1000, b).f[id].aus, 'München');
  schritt([48.2, 11.75, e + 7200, 9000], { trk: 195, vr: 1500 }); assert.equal(z.m[id].aus, undefined, 'startet dort wieder zu uns');
});
test('Startlisten: Flughäfen ohne Kennzeichen vor dem Start werden nicht mehr vorab gefragt', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bp-')), 'w.mjs'); fs.writeFileSync(f, fs.readFileSync(process.env.WORKER || new URL('../worker/worker.js', import.meta.url), 'utf8').replace('export class Tracker', 'class Tracker').replace('export default {', 'const HAUPT = {') + '\nexport { vorabFragen };');
  const { vorabFragen } = await import(f), um = h => Date.parse(`2026-12-24T${h}:00+01:00`), b = { day: '2026-12-24', arrivals: [{ time: '11:45', flights: ['U2 8695'], place: 'London LGW', info: '' }], departures: [] }, frag = o => vorabFragen(b, null, o, { flights: [] }, um('09:50'));
  assert.deepEqual(frag({}), ['LGW']); assert.deepEqual(frag({ vorab: { LGW: { leer: 1, t: um('08:00') } } }), []); assert.deepEqual(frag({ vorab: { LGW: { leer: 0, t: um('08:00') } } }), ['LGW']); assert.deepEqual(frag({ vorab: { LGW: { leer: 1, t: um('08:00') - 15 * 864e5 } } }), ['LGW'], 'nach zwei Wochen neuer Versuch');
});
test('Flugplan ergänzt nur, was auf der Tafel fehlt und wovon die andere Hälfte dort steht', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bp-')), 'w.mjs'); fs.writeFileSync(f, fs.readFileSync(new URL('../worker/worker.js', import.meta.url), 'utf8').replace('export class Tracker', 'class Tracker').replace('export default {', 'const HAUPT = {') + '\nexport { ausFlugplan, checkins };'); const { ausFlugplan, checkins } = await import(f), F = JSON.parse(fs.readFileSync(new URL('./faelle/flugplan.json', import.meta.url), 'utf8')), um = (d, t) => Date.parse(d + 'T' + t + ':00+01:00');
  const neu = (b, t, z) => { const r = ausFlugplan(b, F.plan, z, um(b.day, t)); return [...r.arrivals, ...r.departures].filter(x => x.plan).map(x => x.time + ' ' + x.flights[0] + ' ' + x.place); };
  assert.deepEqual(neu(F.sa, '12:00'), ['17:20 BY 7649 Birmingham', '19:30 BY 1675 Newcastle'], '26.12.: genau die zwei, die auf der Tafel fehlten'); assert.deepEqual(neu(F.fr, '08:00'), [], '25.12.: vieles stand im Plan und flog nicht');
  assert.deepEqual(neu(F.sa, '18:30'), ['19:30 BY 1675 Newcastle'], 'nie aufgetaucht: wieder weg'); assert.equal(neu(F.sa, '18:30', { f: { 'dep:BY 7649@17:20': { hex: 'x', weg: 1 } } }).length, 2, 'gestartet bleibt');
  const aus = { ...F.sa, arrivals: F.sa.arrivals.map(a => a.flights[0] === 'BY 1674' ? { ...a, info: 'annulliert' } : a) }; assert.deepEqual(neu(aus, '12:00'), ['17:20 BY 7649 Birmingham'], 'kommt der eine nicht, geht der andere nicht');
  const r = ausFlugplan(F.sa, F.plan, null, um('2026-12-26', '12:00')); assert.deepEqual(r.flugplan, { stand: '14.12.2026', dazu: 2 }); assert.equal(checkins(r, { airportOpensAt: '05:00', default: { open: 150, close: 40 }, airlines: {} }, {}).length, F.sa.departures.length, 'Leerflüge haben keinen Check-in'); assert.deepEqual(r.departures.map(x => x.time), r.departures.map(x => x.time).sort()); assert.equal(ausFlugplan(F.sa, null, null, 0).departures.length, F.sa.departures.length);
});
test('planedata.io: Start dort gesehen und hierher unterwegs bestätigt ein Rufzeichen, findet unbekannte und wirft falsche hinaus', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bp-')), 'w.mjs'); fs.writeFileSync(f, fs.readFileSync(process.env.WORKER || new URL('../worker/worker.js', import.meta.url), 'utf8').replace('export class Tracker', 'class Tracker').replace('export default {', 'const HAUPT = {') + '\nexport { pdLesen, zuordnen, tkWanted };');
  const { pdLesen, zuordnen, tkWanted } = await import(f), jetzt = 1798125914000, id = 'arr:BA 2622@17:15', b = { day: '2026-12-24', arrivals: [{ time: '17:15', flights: ['BA 2622'], place: 'London LGW', type: 'A320', info: 'erwartet 17:05' }], departures: [] };
  const zeile = { callsign: 'EFW1LC', icao24: '405a46', reg: 'G-EUUX', origin: { icao: 'EGKK', iata: 'LGW', how: 'ground' }, destination: { icao: 'LOWI', iata: 'INN', how: 'history', seen: 9 }, status: 'active', takeoff_at: 1798122941, eta: 1798128067 };   // so stand es am 24.12. um 16:25 dort
  const pd = pdLesen({ arrivals: [{ ...zeile, callsign: 'PIZ42', status: 'lost' }, zeile, { ...zeile, callsign: 'EFW9ZZ', icao24: '400000', origin: { iata: 'LGW', how: 'history' } }] }, jetzt); assert.deepEqual(pd.map(e => e.cs), ['EFW1LC'], 'nur wer dort gesehen wurde'); assert.deepEqual(pdLesen({}, jetzt), []);
  assert.deepEqual(tkWanted(b, new Map(), {}, null, {}, jetzt, new Map(), null, {}, pd).cs.get('EFW1LC'), ['A', 'EGKK', 'LGW', 9, null], 'wird gesucht, auch wenn wir das Rufzeichen nicht kennen');
  const S = { flights: [] }, a = { type: 'A320', ground: false, alt: 39000, gs: 490, vr: 0, trk: 118, at: jetzt / 1000 - 3 }, trk = { '405a46': { p: [], kn: ['A', 'EGKK', 'LGW', 9, null], a: { ...a, cs: 'EFW1LC', reg: 'G-EUUX', lat: 49.84, lon: 8.81 } }, '400001': { p: [], kn: null, a: { ...a, cs: 'EFW7XY', reg: 'G-XXXX', lat: 49.5, lon: 8.2 } } };
  const lauf = (z, pd) => zuordnen(z, { board: b, bound: {}, adb: {}, now: jetzt, snap: S, trk, pd }).m[id];
  assert.ok(!lauf(null, []).fest, 'ohne zweiten Beleg offen'); assert.equal(lauf(null, pd).fest, 1, 'bestätigt');
  const falsch = { day: b.day, m: { [id]: { hex: '400001', cs: 'EFW7XY', reg: 'G-XXXX', how: 'obs' } }, log: [] }; assert.equal(lauf(structuredClone(falsch), []).reg, 'G-XXXX'); assert.equal(lauf(structuredClone(falsch), pd).reg, 'G-EUUX', 'die falsche fliegt hinaus');
});
test('adsb.lol bremst: die Pause wird jedes Mal länger, nach einer guten Antwort beginnt sie wieder bei einer Minute', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bp-')), 'w.mjs'); fs.writeFileSync(f, fs.readFileSync(process.env.WORKER || new URL('../worker/worker.js', import.meta.url), 'utf8').replace('export class Tracker', 'class Tracker').replace('export default {', 'const HAUPT = {') + '\nexport { getJSON, PS };');
  const { getJSON, PS } = await import(f), altF = globalThis.fetch, altD = Date.now; let t = 1.8e12, status = 429; const u = 'https://api.adsb.lol/v2/point/1/2/3', pausen = [];
  Date.now = () => t; globalThis.fetch = async () => new Response('{}', { status });
  try {
    for (let i = 0; i < 6; i++) { await getJSON(u).catch(() => {}); pausen.push((PS.wait['adsb.lol'] - t) / 1000); t = PS.wait['adsb.lol'] + 1; }
    assert.deepEqual(pausen, [60, 120, 240, 480, 900, 900]); status = 200; await getJSON(u); t += 20000; status = 429; await getJSON(u).catch(() => {}); assert.equal((PS.wait['adsb.lol'] - t) / 1000, 60);
  } finally { globalThis.fetch = altF; Date.now = altD; }
});
