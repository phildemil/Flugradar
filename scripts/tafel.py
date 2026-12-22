#!/usr/bin/env python3
"""Ersatzweg für die Flugtafel: liest die öffentliche Startseite des Flughafens Innsbruck und legt sie als data/state.json auf die Website.
Läuft beim Veröffentlichen, und wenn der Server den Flughafen nicht erreicht (dann stößt er den GitHub-Lauf alle 5 Minuten an).
Aufruf: python3 scripts/tafel.py <ausgabeordner> [html-datei zum Testen]"""
import json, os, re, sys, time, urllib.request

from bs4 import BeautifulSoup

URL = "https://www.innsbruck-airport.com/"
UA = "Mozilla/5.0 (compatible; flugradar; +https://github.com/phildemil/Flugradar)"


def text(e):
    return re.sub(r"\s+", " ", e.get_text(" ") if e is not None else "").strip()


def lies(html):
    s = BeautifulSoup(html, "lxml")
    ov = s.select_one(".flights-overview")
    tag = s.select_one("select.flight_plan_day option[selected]") or s.select_one("select.flight_plan_day option")
    tafel = {
        "fetched": int(time.time()),
        "updated": int(ov["data-updated"]) if ov is not None and str(ov.get("data-updated", "")).isdigit() else None,
        "day": tag.get("value") if tag is not None else None,
        "arrivals": [],
        "departures": [],
    }
    for art in ("arrivals", "departures"):
        for z in s.select(f".flights-lines.{art} .flights-line"):
            zeit = re.search(r"\d{1,2}:\d{2}", text(z.select_one(".flights-time")))
            if not zeit:
                continue
            st = z.select_one(".flights-status")
            nummern = sorted(z.select(".flights-flightnumber-text"), key=lambda x: len(x.get("class", [])))   # Hauptflugnummer (ohne Zusatzklasse) zuerst, dann Codeshares
            airline = text(z.select_one(".flight-airline"))
            typ = re.match(r"^(.*?)\s*\(([^)]*)\)\s*$", airline)
            tafel[art].append({
                "time": zeit.group(0).zfill(5),
                "status": " ".join(c for c in (st.get("class", []) if st else []) if c not in ("flights-status", "ps-1")),
                "flights": [text(n) for n in nummern if text(n)],
                "airline": typ.group(1) if typ else airline,
                "type": typ.group(2) if typ else "",
                "place": text(z.select_one(".flights-airport")),
                "info": text(z.select_one(".flights-info")),
                "past": "flights-line-old" in z.get("class", []),
            })
    return tafel


def main():
    ordner, datei = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None
    tafel, fehler = None, None
    try:
        html = open(datei, "rb").read() if datei else urllib.request.urlopen(urllib.request.Request(URL, headers={"User-Agent": UA}), timeout=30).read()
        tafel = lies(html)
        if not tafel["arrivals"] and not tafel["departures"]:
            fehler = "keine Flüge gefunden (Seitenaufbau geändert?)"
    except Exception as e:  # die Website wird auch ohne Tafel veröffentlicht
        fehler = str(e)
    os.makedirs(ordner, exist_ok=True)
    with open(os.path.join(ordner, "state.json"), "w", encoding="utf-8") as f:
        json.dump({"_quelle": "Flugtafel: Flughafen Innsbruck, " + URL, "board": tafel, "fehler": fehler}, f, ensure_ascii=False, separators=(",", ":"))
    print("Tafel:", f"{len(tafel['arrivals'])} an, {len(tafel['departures'])} ab" if tafel else "keine", "| Fehler:", fehler)


if __name__ == "__main__":
    main()
