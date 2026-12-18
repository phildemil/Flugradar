# Check-in INN

Arbeitsansicht für die Gepäckannahme am Flughafen Innsbruck: wann bei jedem Abflug die Annahme
öffnet und schließt (Zeitleiste + Liste), dazu Ankünfte/Abflüge laut Flughafen und ein schlichtes Radar.

Check-in-Zeiten pro Airline stehen in `rules.json` (Minuten vor planmäßigem Abflug). In der App
lassen sie sich pro Gerät anpassen.

**App:** https://phildemil.github.io/Flugradar/

## So funktioniert's

Alles läuft auf GitHub, ohne eigenen Server und ohne weitere Konten:

- `.github/workflows/update.yml` startet etwa alle 5 Minuten (GitHub kann Zeitpläne verzögern).
- `scripts/update.py` holt die Daten und schreibt `data/state.json`.
- Der Workflow veröffentlicht `index.html` und `data/state.json` auf GitHub Pages.
- Die App lädt `data/state.json` jede Minute neu.

Einstellung: Settings → Pages → Source muss auf **GitHub Actions** stehen.

## Datenquellen

- Flugtafel: Startseite von [innsbruck-airport.com](https://www.innsbruck-airport.com/)
- Positionen: [adsb.lol](https://adsb.lol) (ODbL), Ersatz [adsb.fi](https://adsb.fi)
- Routen und Flughäfen: [VRS standing data](https://github.com/vradarserver/standing-data) (CC0), einmal täglich
- Radar-Hintergrund (`geo.json`): [Natural Earth](https://www.naturalearthdata.com/) (gemeinfrei), erzeugt mit `scripts/build_geo.py`

## Wichtig: Zeitplan

GitHub startet den 5-Minuten-Zeitplan nur zuverlässig, wenn die `cron:`-Zeile in
`.github/workflows/update.yml` zuletzt von einem echten Benutzer geändert wurde (nicht von einer App/einem Bot).
Diese Zeile deshalb nur selbst im GitHub-Editor ändern.

## Lizenzen

- Code: privat, ohne Lizenz.
- Zusammengestellte Daten (`data/state.json`): ODbL 1.0 (wegen der adsb.lol-Daten).
- Schriften in `fonts/`: SIL Open Font License 1.1.
