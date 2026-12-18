#!/usr/bin/env python3
"""Baut geo.json (Hintergrundkarte fürs Radar) aus Natural Earth (gemeinfrei).

Einmalig ausführen, Ergebnis liegt im Repo:
  python3 scripts/build_geo.py <ordner-mit-natural-earth-geojson> geo.json
Benötigt: shapely
"""
import json, sys, os
from shapely.geometry import shape, box, mapping
from shapely.ops import unary_union

SRC, OUT = sys.argv[1], sys.argv[2]
LAT0, LON0 = 47.2602, 11.3439
BB = box(4.0, 42.6, 18.8, 51.9)          # reicht für 460 km um Innsbruck
TOL = 0.006                               # Vereinfachung in Grad (~500 m)
DE = {"Munich":"München","Vienna":"Wien","Venice":"Venedig","Milan":"Mailand","Bolzano":"Bozen","Zurich":"Zürich",
      "Prague":"Prag","Turin":"Turin","Trento":"Trient","Merano":"Meran","Brescia":"Brescia","Nuremberg":"Nürnberg",
      "Ljubljana":"Ljubljana","Basel":"Basel","Geneva":"Genf","Bern":"Bern","Florence":"Florenz","Genoa":"Genua",
      "Padua":"Padua","Bologna":"Bologna","Verona":"Verona","Linz":"Linz","Graz":"Graz","Salzburg":"Salzburg",
      "Innsbruck":"Innsbruck","Stuttgart":"Stuttgart","Augsburg":"Augsburg","Regensburg":"Regensburg",
      "Klagenfurt":"Klagenfurt","Udine":"Udine","Trieste":"Triest","Zagreb":"Zagreb","Bergamo":"Bergamo",
      "Vaduz":"Vaduz","St. Gallen":"St. Gallen","Konstanz":"Konstanz","Ulm":"Ulm","Kempten":"Kempten",
      "Bregenz":"Bregenz","Lucerne":"Luzern","Lugano":"Lugano","Como":"Como","Treviso":"Treviso",
      "Frankfurt":"Frankfurt","Würzburg":"Würzburg","Freiburg":"Freiburg","Strasbourg":"Straßburg","Brno":"Brünn"}

def load(name):
    return json.load(open(os.path.join(SRC, name), encoding="utf-8"))["features"]

def coords(geom, kind):
    """Liste von Ringen/Linien als [[lon,lat],...] mit 3 Nachkommastellen."""
    out = []
    g = geom.intersection(BB).simplify(TOL, preserve_topology=True)
    if g.is_empty:
        return out
    parts = getattr(g, "geoms", [g])
    for p in parts:
        if p.geom_type == "Polygon":
            rings = [p.exterior] + list(p.interiors)
            out += [[[round(x, 3), round(y, 3)] for x, y in r.coords] for r in rings if len(r.coords) > 3]
        elif p.geom_type == "LineString":
            if len(p.coords) > 1:
                out.append([[round(x, 3), round(y, 3)] for x, y in p.coords])
        elif hasattr(p, "geoms"):
            out += coords(p, kind)
    return out

res = {"_quelle": "Natural Earth (gemeinfrei), naturalearthdata.com", "sea": [], "lakes": [], "rivers": [], "borders": [], "cities": []}

# Meer = Rechteck minus Land
land = unary_union([shape(f["geometry"]) for f in load("ne_10m_land.geojson") if shape(f["geometry"]).intersects(BB)])
res["sea"] = coords(BB.difference(land), "poly")

seen = set()
for fn in ("ne_10m_lakes.geojson", "ne_10m_lakes_europe.geojson"):
    for f in load(fn):
        g = shape(f["geometry"])
        if not g.intersects(BB) or g.area < 0.002:      # nur größere Seen
            continue
        key = round(g.centroid.x, 2), round(g.centroid.y, 2)
        if key in seen:
            continue
        seen.add(key)
        res["lakes"] += coords(g, "poly")

for fn in ("ne_10m_rivers_lake_centerlines.geojson", "ne_10m_rivers_europe.geojson"):
    for f in load(fn):
        pr = f["properties"]
        if (pr.get("scalerank") or 99) > 9:
            continue
        g = shape(f["geometry"])
        if g.intersects(BB):
            res["rivers"] += coords(g, "line")

for f in load("ne_10m_admin_0_boundary_lines_land.geojson"):
    g = shape(f["geometry"])
    if g.intersects(BB):
        res["borders"] += coords(g, "line")

for f in load("ne_10m_populated_places_simple.geojson"):
    p = f["properties"]
    lon, lat = p["longitude"], p["latitude"]
    if not BB.contains(shape(f["geometry"])):
        continue
    pop = p.get("pop_max") or 0
    name = p.get("name")
    if pop >= 150000 or name in DE:
        res["cities"].append([DE.get(name, name), round(lon, 3), round(lat, 3), int(pop)])
# Kleinere Orte rund um Innsbruck (nicht in Natural Earth), Koordinaten Ortszentrum
for name, lat, lon in [("Kufstein",47.583,12.169),("Schwaz",47.350,11.708),("Wörgl",47.489,12.067),("Landeck",47.140,10.567),
        ("Imst",47.245,10.740),("Lienz",46.829,12.769),("Garmisch",47.492,11.096),("Brixen",46.716,11.657),("Bruneck",46.796,11.936),
        ("Sterzing",46.894,11.431),("Meran",46.671,11.159),("Kitzbühel",47.446,12.392),("Reutte",47.484,10.719),("Seefeld",47.330,11.188),
        ("Zell am See",47.324,12.797),("Mittenwald",47.443,11.262),("Telfs",47.307,11.072),("Hall",47.283,11.506)]:
    if not any(c[0] == name for c in res["cities"]):
        res["cities"].append([name, lon, lat, 20000])
res["cities"].sort(key=lambda c: -c[3])

json.dump(res, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print({k: len(v) for k, v in res.items() if isinstance(v, list)}, os.path.getsize(OUT) // 1024, "KB")
