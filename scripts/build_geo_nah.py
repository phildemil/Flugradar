#!/usr/bin/env python3
"""Baut geo_nah.json: feine Karte rund um Innsbruck (Flüsse, Seen, Autobahnen und Hauptstraßen, bebaute Flächen) aus Natural Earth (gemeinfrei).
  python3 scripts/build_geo_nah.py <ordner-mit-natural-earth-geojson> geo_nah.json
Benötigt: shapely"""
import json, sys
from shapely.geometry import shape, box
from shapely.ops import linemerge, unary_union
SRC, OUT = sys.argv[1], sys.argv[2]
NAH = box(9.3, 46.0, 13.6, 48.7)          # rund 170 km um Innsbruck
lade = lambda n: json.load(open(f'{SRC}/{n}.geojson', encoding='utf-8'))['features']
def linien(g):
    if g.is_empty: return []
    if g.geom_type == 'LineString': return [g]
    return [x for y in getattr(g, 'geoms', []) for x in linien(y)]
def flaechen(g):
    if g.is_empty: return []
    if g.geom_type == 'Polygon': return [g]
    return [x for y in getattr(g, 'geoms', []) for x in flaechen(y)]
r3 = lambda c: [[round(x, 4), round(y, 4)] for x, y in c]
def L(n, ok, tol=.0012):
    a = []
    for f in lade(n):
        if not f['geometry'] or not ok(f['properties']): continue
        g = shape(f['geometry'])
        if g.intersects(NAH): a += linien(g.intersection(NAH))
    m = linemerge(unary_union(a)) if a else None
    return [r3(x.simplify(tol).coords) for x in linien(m)] if m else []
def F(n, tol=.0015, mn=0):
    a = []
    for f in lade(n):
        g = shape(f['geometry']).buffer(0) if f['geometry'] else None
        if g and g.intersects(NAH): a += [x for x in flaechen(g.intersection(NAH)) if x.area > mn]
    return [r3(x.simplify(tol).exterior.coords) for x in a if len(x.simplify(tol).exterior.coords) > 3]
o = dict(_quelle='Natural Earth (gemeinfrei), naturalearthdata.com',
         fluss=L('ne_10m_rivers_lake_centerlines', lambda p: True) + L('ne_10m_rivers_europe', lambda p: True),
         see=F('ne_10m_lakes_europe'), bahn=L('ne_10m_roads', lambda p: p.get('expressway') == 1 or p.get('type') == 'Major Highway'),
         strasse=L('ne_10m_roads', lambda p: not (p.get('expressway') == 1 or p.get('type') == 'Major Highway') and p.get('type') in ('Secondary Highway', 'Road')),
         ort=F('ne_10m_urban_areas', mn=.00002),
         # Piste 08/26: Enden aus der Luftfahrtveröffentlichung (2000 x 45 m)
         piste=[[11.3309, 47.2588], [11.3570, 47.2616]])
json.dump(o, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
import os; print({k: len(v) for k, v in o.items()}, os.path.getsize(OUT))
