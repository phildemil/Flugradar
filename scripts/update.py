#!/usr/bin/env python3
"""Holt Flugdaten für die Flugradar-App und schreibt sie als data/state.json.

Läuft alle 5 Minuten in GitHub Actions. Quellen:
  - Positionen:  adsb.lol (Ersatz: adsb.fi), ODbL
  - Routen:      VRS standing data (github.com/vradarserver/standing-data), CC0
  - Flugtafel:   www.innsbruck-airport.com (Startseite)

Aufruf: python3 scripts/update.py <ausgabeordner>
Umgebung: VRS_DIR (Ordner mit routes/ und airports/), LOCAL_DIR (nur zum Testen:
liest adsblol.json und airport.html von dort statt aus dem Netz).
"""
import csv
import json
import os
import re
import sys
import time
import urllib.request

from bs4 import BeautifulSoup

AIRPORT = {"icao": "LOWI", "iata": "INN", "name": "Innsbruck", "lat": 47.2602, "lon": 11.3439}
RADIUS_NM = 250
BOARD_URL = "https://www.innsbruck-airport.com/"
UA = "Mozilla/5.0 (compatible; flugradar; +https://github.com/phildemil/Flugradar)"

VRS = os.environ.get("VRS_DIR", "vrs")
LOCAL = os.environ.get("LOCAL_DIR")
errors = []


def get(url, timeout=30):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def ws(s):
    return re.sub(r"\s+", " ", s or "").strip()


# ---------------------------------------------------------------- Positionen
def fetch_positions():
    if LOCAL:
        d = json.load(open(os.path.join(LOCAL, "adsblol.json")))
        return "adsb.lol", d.get("ac") or []
    lat, lon, nm = AIRPORT["lat"], AIRPORT["lon"], RADIUS_NM
    sources = [
        ("adsb.lol", f"https://api.adsb.lol/v2/point/{lat}/{lon}/{nm}"),
        ("adsb.fi", f"https://opendata.adsb.fi/api/v2/lat/{lat}/lon/{lon}/dist/{nm}"),
    ]
    for name, url in sources:
        try:
            d = json.loads(get(url))
            ac = d.get("ac") or d.get("aircraft") or []
            if ac:
                return name, ac
            errors.append(f"{name}: leere Antwort")
        except Exception as e:  # noqa: BLE001
            errors.append(f"{name}: {e}")
    return None, []


def num(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def slim(a):
    lat, lon = num(a.get("lat")), num(a.get("lon"))
    if lat is None or lon is None:
        return None
    ground = a.get("alt_baro") == "ground"
    alt = 0 if ground else (num(a.get("alt_baro")) if num(a.get("alt_baro")) is not None else num(a.get("alt_geom")))
    trk = next((num(a.get(k)) for k in ("track", "true_heading", "mag_heading") if num(a.get(k)) is not None), None)
    vr = num(a.get("baro_rate"))
    if vr is None:
        vr = num(a.get("geom_rate")) or 0
    o = {
        "hex": a.get("hex", ""),
        "cs": (a.get("flight") or "").strip().upper(),
        "reg": a.get("r") or "",
        "type": a.get("t") or "",
        "desc": a.get("desc") or "",
        "lat": round(lat, 4),
        "lon": round(lon, 4),
        "alt": None if alt is None else int(alt),
        "ground": ground,
        "gs": round(num(a.get("gs")) or 0),
        "trk": None if trk is None else round(trk),
        "vr": int(vr),
        "seen": round(num(a.get("seen_pos")) or num(a.get("seen")) or 0),
    }
    return o


# ---------------------------------------------------------------- Routen (VRS)
def load_routes(callsigns):
    prefixes = {cs[:3] for cs in callsigns if re.match(r"^[A-Z]{3}\d", cs)}
    routes = {}
    for p in sorted(prefixes):
        f = os.path.join(VRS, "routes", "schema-01", p[0], f"{p}-all.csv")
        if not os.path.exists(f):
            continue
        with open(f, encoding="utf-8-sig", newline="") as fh:
            for row in csv.DictReader(fh):
                cs = row.get("Callsign", "")
                if cs in callsigns and row.get("AirportCodes"):
                    routes[cs] = row["AirportCodes"].split("-")
    return routes


def load_airports(codes):
    out, cache = {}, {}
    for c in sorted(codes):
        if len(c) != 4:
            continue
        f = os.path.join(VRS, "airports", "schema-01", c[0], c[:2] + ".csv")
        if f not in cache:
            rows = {}
            if os.path.exists(f):
                with open(f, encoding="utf-8-sig", newline="") as fh:
                    for row in csv.DictReader(fh):
                        rows[row.get("Code", "")] = row
            cache[f] = rows
        row = cache[f].get(c)
        if row:
            out[c] = [row.get("IATA") or c, row.get("Location") or row.get("Name") or c]
    return out


# ---------------------------------------------------------------- Flugtafel
def fetch_board():
    try:
        html = open(os.path.join(LOCAL, "airport.html"), "rb").read() if LOCAL else get(BOARD_URL)
    except Exception as e:  # noqa: BLE001
        errors.append(f"Flugtafel: {e}")
        return None
    soup = BeautifulSoup(html, "lxml")
    ov = soup.select_one(".flights-overview")
    sel = soup.select_one("select.flight_plan_day option[selected]") or soup.select_one("select.flight_plan_day option")
    board = {
        "fetched": int(time.time()),
        "updated": int(ov["data-updated"]) if ov is not None and str(ov.get("data-updated", "")).isdigit() else None,
        "day": sel.get("value") if sel is not None else None,
        "arrivals": [],
        "departures": [],
    }
    for kind in ("arrivals", "departures"):
        for line in soup.select(f".flights-lines.{kind} .flights-line"):
            t = line.select_one(".flights-time")
            m = re.search(r"\d{1,2}:\d{2}", t.get_text(" ", strip=True) if t else "")
            if not m:
                continue
            st = line.select_one(".flights-status")
            status = " ".join(c for c in (st.get("class", []) if st else []) if c not in ("flights-status", "ps-1"))
            nums = line.select(".flights-flightnumber-text")
            # Hauptflugnummer (ohne Zusatzklasse) zuerst, Codeshares danach
            nums = sorted(nums, key=lambda x: len(x.get("class", [])))
            flights = [ws(n.get_text()) for n in nums if ws(n.get_text())]
            al = line.select_one(".flight-airline")
            al = ws(al.get_text(" ")) if al else ""
            mm = re.match(r"^(.*?)\s*\(([^)]*)\)\s*$", al)
            airline, actype = (mm.group(1), mm.group(2)) if mm else (al, "")
            place = line.select_one(".flights-airport")
            info = line.select_one(".flights-info")
            board[kind].append({
                "time": m.group(0).zfill(5),
                "status": status,
                "flights": flights,
                "airline": airline,
                "type": actype,
                "place": ws(place.get_text(" ")) if place else "",
                "info": ws(info.get_text(" ")) if info else "",
                "past": "flights-line-old" in line.get("class", []),
            })
    if not board["arrivals"] and not board["departures"]:
        errors.append("Flugtafel: keine Flüge gefunden (Seitenaufbau geändert?)")
    return board


# ---------------------------------------------------------------- Hauptteil
def main():
    out_dir = sys.argv[1] if len(sys.argv) > 1 else "site/data"
    os.makedirs(out_dir, exist_ok=True)

    src, raw = fetch_positions()
    aircraft = [a for a in (slim(x) for x in raw) if a]
    callsigns = {a["cs"] for a in aircraft if a["cs"]}
    try:
        routes = load_routes(callsigns)
    except Exception as e:  # noqa: BLE001
        errors.append(f"Routen: {e}")
        routes = {}
    codes = {AIRPORT["icao"]}
    for a in aircraft:
        r = routes.get(a["cs"])
        if r:
            a["route"] = r
            codes.update(r)
    airports = load_airports(codes)

    state = {
        "_lizenz": "Zusammenstellung unter ODbL 1.0. Positionen: adsb.lol (ODbL 1.0, https://adsb.lol), "
                   "ersatzweise adsb.fi (https://adsb.fi, nur private Nutzung). Routen/Flughäfen: VRS standing data (CC0). "
                   "Flugtafel: Flughafen Innsbruck (https://www.innsbruck-airport.com).",
        "generated": int(time.time()),
        "airport": AIRPORT,
        "radius_nm": RADIUS_NM,
        "source": src,
        "aircraft": aircraft,
        "airports": airports,
        "board": fetch_board(),
        "errors": errors,
    }
    with open(os.path.join(out_dir, "state.json"), "w", encoding="utf-8") as fh:
        json.dump(state, fh, ensure_ascii=False, separators=(",", ":"))
    b = state["board"] or {}
    print(f"{src}: {len(aircraft)} Flugzeuge, {len(routes)} mit Route; "
          f"Tafel: {len(b.get('arrivals', []))} an / {len(b.get('departures', []))} ab; Fehler: {errors}")


if __name__ == "__main__":
    main()
