// Kleiner Proxy für die Flugradar-App (Vercel-Funktion).
// Holt Daten von den freien ADS-B-Diensten, die keine Browser-Abrufe (CORS) erlauben.
// Nur die unten genannten Server sind erlaubt – kein offener Proxy.
const ALLOW = new Set(['api.adsb.lol', 'api.airplanes.live', 'opendata.adsb.fi', 'api.adsbdb.com']);

module.exports = async (req, res) => {
  let url;
  try { url = new URL(String(req.query.u || '')); } catch (e) {
    res.status(400).json({ error: 'ungültige Adresse' }); return;
  }
  if (url.protocol !== 'https:' || !ALLOW.has(url.hostname)) {
    res.status(403).json({ error: 'Server nicht erlaubt' }); return;
  }
  const init = { method: req.method === 'POST' ? 'POST' : 'GET', headers: { accept: 'application/json', 'user-agent': 'flugradar-personal/1.0' } };
  if (init.method === 'POST') {
    init.headers['content-type'] = 'application/json';
    init.body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
  }
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 12000);
    const r = await fetch(url, { ...init, signal: ctrl.signal });
    clearTimeout(t);
    const body = await r.text();
    res.setHeader('content-type', r.headers.get('content-type') || 'application/json');
    res.setHeader('cache-control', 'no-store');
    res.status(r.status).send(body);
  } catch (e) {
    res.status(502).json({ error: 'Datenquelle nicht erreichbar' });
  }
};
