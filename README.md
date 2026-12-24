# Bandplan INN

Check-in-Zeiten, Flugtafel und Radar für den Flughafen Innsbruck, gemacht für die Gepäckannahme: Wann öffnet und schließt welcher
Check-in, wo ist der Flieger dafür, wann landet er. Privates, nicht kommerzielles Hobbyprojekt.

**App:** https://phildemil.github.io/Flugradar/

## Aufbau

| Teil | Wo | Aufgabe |
|---|---|---|
| Website | `src/`, gebaut mit `scripts/bauen.py`, liegt auf GitHub Pages | zeigt an, rechnet nichts Wichtiges selbst |
| Server | `worker/worker.js`, läuft bei Cloudflare | holt alle Daten, ordnet Flugzeug und Flug zu, merkt sich alles |
| Ersatzweg | `scripts/tafel.py` in GitHub Actions | holt die Flugtafel, wenn der Server sie nicht bekommt |
| Messung | `scripts/opensky_messung.py`, läuft zu Hause | schickt Positionen von [adsb.fi](https://adsb.fi) und [adsb.lol](https://adsb.lol) an den Server, zählt Sperren und vergleicht nebenbei OpenSky |

Der Server besteht aus zwei Teilen in einer Datei. Den **Tracker** (Durable Object) gibt es genau einmal: Er arbeitet alle 15 Sekunden,
auch wenn niemand die App offen hat. Der **Worker** beantwortet nur die Anfragen der App (`/state` alle 15 Sekunden, `/settings`).
Alle Geräte bekommen dieselben fertigen Daten.

- `src/kern.js` Daten holen, Zeiten, flache Karte, Einstellungen
- `src/lage.js` die eine Liste, wer gerade da ist und was er macht. Alle Ansichten zeichnen nur diese Liste, keine entscheidet selbst
- `src/logik.js` Zustand der Flüge, Inntal, Wetter, Meldungen; `src/radar.js` 3D-Karte; `src/start.js` Start und Selbst-Aktualisierung
- `src/ansicht.js`, `src/ansicht.css`, `src/ansicht.html` wie alles aussieht: Kofferanhänger, Listen, Aufteilung für Handy und großen Schirm
- `src/seite.html`, `src/fenster.html` Gerüst und Fenster
- Die Seite liegt unter `/gelb/`, die Adresse `/` leitet dorthin weiter. `/gelb/?tafel` zeigt am großen Schirm alle Check-ins des Tages
- `rules.json` Check-in-Zeiten je Airline (Minuten vor dem planmäßigen Abflug)

## Ändern und veröffentlichen

```
npm install          # einmalig, dazu: pip install beautifulsoup4 lxml playwright
npm run alles        # Code prüfen, Server testen, drei Samstage simulieren, Website im Browser testen
```

Ein Push auf `main` läuft durch dieselben Prüfungen. Erst wenn alle bestehen, setzt GitHub den Zweig `live` auf diesen Stand und
veröffentlicht ihn. Schlägt eine fehl, bleibt die bisherige Website stehen. Der Server wird getrennt davon bei Cloudflare eingespielt.

Schlüssel stehen nur als Secrets bei Cloudflare: `FLYITALY_KEY`, `AERODATABOX_KEY`, `SCHIPHOL_ID`, `SCHIPHOL_SECRET`, `GH_TOKEN`
(nur dieses Projekt, nur „Actions“). Das Projekt ist öffentlich, hier darf nie einer hinein. `npm run stil` sucht danach.

**Code zum Ändern vergessen?** In Cloudflare KV (Speicher `SETTINGS`) einen Eintrag `code_zuruecksetzen` mit beliebigem Inhalt anlegen.
Beim nächsten Versuch in der App lässt sich ein neuer festlegen.

## Datenquellen

- Flugtafel: [Flughafen Innsbruck](https://www.innsbruck-airport.com/)
- Data: [planedata.io](https://planedata.io/) mit [The OpenSky Network](https://opensky-network.org/): wer wo gestartet und nach Innsbruck unterwegs ist (nicht kommerziell)
- Flugzeugpositionen: [FlyItalyADSB](https://flyitalyadsb.com/) (CC BY-SA 4.0), [adsb.lol](https://adsb.lol) (ODbL 1.0)
- Start- und Landezeiten an anderen Flughäfen: deren öffentliche Flugtafeln, sonst [AeroDataBox](https://aerodatabox.com/)
- Wetter: [Open-Meteo](https://open-meteo.com/) (CC BY 4.0)
- Karte (`geo.json`, `src/geo_nah.json`, erzeugt mit `scripts/build_geo*.py`): [Natural Earth](https://www.naturalearthdata.com/) (gemeinfrei)
- Schriften Barlow und B612 in `fonts/`: SIL Open Font License 1.1

Der Code ist öffentlich einsehbar, aber ohne Lizenz zur Weiterverwendung.
