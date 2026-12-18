#!/usr/bin/env python3
"""Baut geo.json (Hintergrundkarte fürs Radar) aus Natural Earth (gemeinfrei).

Rund um Innsbruck fein (1:10 Mio.), im restlichen Europa gröber (1:50 Mio.).
Einmalig ausführen, das Ergebnis liegt im Repo:
  python3 scripts/build_geo.py <ordner-mit-natural-earth-geojson> geo.json
Benötigt: shapely
"""
import json, os, sys
from shapely.geometry import shape, box
from shapely.ops import unary_union

SRC, OUT = sys.argv[1], sys.argv[2]
NEAR = box(4.0, 42.6, 18.8, 51.9)        # fein: ~500 km um Innsbruck
EU = box(-32.0, 17.0, 54.0, 74.0)        # grob: Europa, Nordafrika, Naher Osten
FAR = EU.difference(NEAR)
TOL_NEAR, TOL_FAR = 0.006, 0.03          # Vereinfachung in Grad

DE = {"Munich":"München","Vienna":"Wien","Venice":"Venedig","Milan":"Mailand","Bolzano":"Bozen","Zurich":"Zürich",
      "Prague":"Prag","Trento":"Trient","Nuremberg":"Nürnberg","Geneva":"Genf","Florence":"Florenz","Genoa":"Genua",
      "Padua":"Padua","Trieste":"Triest","Lucerne":"Luzern","Strasbourg":"Straßburg","Brno":"Brünn",
      "Rome":"Rom","Warsaw":"Warschau","Belgrade":"Belgrad","Bucharest":"Bukarest","Athens":"Athen","Copenhagen":"Kopenhagen",
      "Brussels":"Brüssel","Lisbon":"Lissabon","Kiev":"Kiew","Kyiv":"Kiew","Moscow":"Moskau","Naples":"Neapel",
      "Cologne":"Köln","Algiers":"Algier","Cairo":"Kairo","Sofia":"Sofia","Minsk":"Minsk","Vilnius":"Vilnius",
      "Riga":"Riga","Tallinn":"Tallinn","Reykjavík":"Reykjavík","Reykjavik":"Reykjavík","Valletta":"Valletta",
      "Nicosia":"Nikosia","Tripoli":"Tripolis","Damascus":"Damaskus","Beirut":"Beirut","Seville":"Sevilla",
      "Saint Petersburg":"St. Petersburg","Gothenburg":"Göteborg","Antwerp":"Antwerpen","The Hague":"Den Haag",
      "Hanover":"Hannover","Thessaloniki":"Thessaloniki","Krakow":"Krakau","Kraków":"Krakau","Wroclaw":"Breslau",
      "Wrocław":"Breslau","Gdansk":"Danzig","Gdańsk":"Danzig","Bratislava":"Pressburg"}
NEAR_NAMES = {"Bolzano","Trento","Verona","Bergamo","Brescia","Salzburg","Linz","Graz","Klagenfurt","Udine","Treviso",
              "Vaduz","St. Gallen","Konstanz","Ulm","Kempten","Bregenz","Lucerne","Lugano","Como","Regensburg","Augsburg",
              "Ljubljana","Basel","Bern","Freiburg","Würzburg","Rosenheim","Chur","Padua"}
SMALL = [("Kufstein",47.583,12.169),("Schwaz",47.350,11.708),("Wörgl",47.489,12.067),("Landeck",47.140,10.567),
         ("Imst",47.245,10.740),("Lienz",46.829,12.769),("Garmisch",47.492,11.096),("Brixen",46.716,11.657),
         ("Bruneck",46.796,11.936),("Sterzing",46.894,11.431),("Meran",46.671,11.159),("Kitzbühel",47.446,12.392),
         ("Reutte",47.484,10.719),("Seefeld",47.330,11.188),("Zell am See",47.324,12.797),("Mittenwald",47.443,11.262),
         ("Telfs",47.307,11.072),("Hall",47.283,11.506)]


def load(name):
    return json.load(open(os.path.join(SRC, name), encoding="utf-8"))["features"]


def coords(g, area, tol):
    g = g.intersection(area)
    if g.is_empty:
        return []
    g = g.simplify(tol, preserve_topology=True)
    out = []
    for p in getattr(g, "geoms", [g]):
        if p.geom_type == "Polygon":
            for r in [p.exterior] + list(p.interiors):
                if len(r.coords) > 3:
                    out.append([[round(x, 3), round(y, 3)] for x, y in r.coords])
        elif p.geom_type == "LineString":
            if len(p.coords) > 1:
                out.append([[round(x, 3), round(y, 3)] for x, y in p.coords])
        elif hasattr(p, "geoms"):
            out += coords(p, area, tol)
    return out


def both(fn10, fn50, key=None, min_area=0, max_rank=99):
    """Fein innerhalb NEAR aus 1:10, grob außerhalb aus 1:50."""
    res = []
    for fn, area, tol in ((fn10, NEAR, TOL_NEAR), (fn50, FAR, TOL_FAR)):
        if not fn:
            continue
        geoms = []
        for f in load(fn):
            if (f["properties"].get("scalerank") or 0) > max_rank:
                continue
            g = shape(f["geometry"])
            if g.intersects(area) and (not min_area or g.area >= min_area):
                geoms.append(g)
        if key == "union":
            res += coords(unary_union(geoms), area, tol)
        else:
            for g in geoms:
                res += coords(g, area, tol)
    return res


res = {"_quelle": "Natural Earth (gemeinfrei), naturalearthdata.com"}
res["land"] = both("ne_10m_land.geojson", "ne_50m_land.geojson", key="union")       # nur Fläche, ohne Rand
res["coast"] = both("ne_10m_coastline.geojson", "ne_50m_coastline.geojson")          # Küstenlinie als Strich
res["lakes"] = both("ne_10m_lakes.geojson", "ne_50m_lakes.geojson", min_area=0.002)
res["rivers"] = both("ne_10m_rivers_lake_centerlines.geojson", "ne_50m_rivers_lake_centerlines.geojson", max_rank=9)
res["rivers"] += coords(unary_union([shape(f["geometry"]) for f in load("ne_10m_rivers_europe.geojson")
                                     if (f["properties"].get("scalerank") or 99) <= 9]), NEAR, TOL_NEAR)
res["borders"] = both("ne_10m_admin_0_boundary_lines_land.geojson", "ne_50m_admin_0_boundary_lines_land.geojson")

cities = []
for f in load("ne_10m_populated_places_simple.geojson"):
    p = f["properties"]
    pt = shape(f["geometry"])
    if not EU.contains(pt):
        continue
    name, pop = p.get("name"), int(p.get("pop_max") or 0)
    near = NEAR.contains(pt)
    if (near and (pop >= 150000 or name in NEAR_NAMES or name in DE)) or (not near and (pop >= 900000 or p.get("adm0cap") == 1)):
        cities.append([DE.get(name, name), round(pt.x, 3), round(pt.y, 3), pop])
for name, lat, lon in SMALL:
    if not any(c[0] == name for c in cities):
        cities.append([name, lon, lat, 20000])
cities.sort(key=lambda c: -c[3])
res["cities"] = cities

json.dump(res, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print({k: len(v) for k, v in res.items() if isinstance(v, list)}, os.path.getsize(OUT) // 1024, "KB")
