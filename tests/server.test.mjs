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
const netz = { tafelAus: false, wienAus: false, anfragen: [], github: 0 };

function internet(req) {
  const u = new URL(req.url), J = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', ...h } }); netz.anfragen.push(u.host + u.pathname);
  if (u.host === 'tafel.test' || u.host === 'www.innsbruck-airport.com') return netz.tafelAus ? new Response('nein', { status: 403 }) : new Response(TAFEL, { headers: { 'content-type': 'text/html' } });
  if (u.host === 'api.flyitalyadsb.com') {
    if (u.pathname.startsWith('/v2/flights/')) return J({ flights: u.search.includes('arrivals') ? [{ callsign: 'EZY58JX', from: { airport: 'EGKK', iata: 'LGW' } }, { callsign: 'EZY58JX', from: { airport: 'EGKK', iata: 'LGW' } }] : [] });
    const cs = /callsign\/([^?]*)/.exec(u.pathname), rg = /reg\/([^?]*)/.exec(u.pathname), will = x => cs ? cs[1].includes(x.flight) : rg ? rg[1].includes(x.r) : true;
    return J({ now: jetzt(), ac: HIMMEL.filter(will) }, 200, { 'x-fia-used-month': '123' });
  }
  if (u.host === 'api.adsb.lol') return J({ now: jetzt() * 1000, ac: [] });
  if (u.host === 'viennaairport.com') return netz.wienAus ? new Response('', { status: 500 }) : J({ monitor: { departure: u.pathname.endsWith('out.json') ? [{ fn: 'OS 107', destinations: [{ iataCode: 'INN' }], scheduledatetime: '2026-12-21T17:05:00+01:00', actualdatetime: '2026-12-21T16:52:00+01:00', status: { code: 'AIR', description: 'departed' } }] : [] } });
  if (u.host === 'www.gatwickairport.com') return new Response('<tr class="flight-line" id="EZY8699_2026-12-21_D"><td></td><td>14:10</td><td>Innsbruck</td><td>Departed 14:21</td></tr>');
  if (u.host === 'www.dus.com') return J({ data: { flights: [] } });
  if (u.host === 'digitalservices-webapi.brusselsairport.be') return J({ flights: [] });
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
test('alte Adressen mit Schlüsseln dahinter gibt es nicht mehr', async () => { for (const p of ['/yaft?p=airport/INN', '/ams', '/lgw', '/hex?ids=400a01', '/obs?run=1', '/yaftinn']) assert.equal((await hol(p)).j.info?.startsWith('Bandplan'), true, p); });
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
