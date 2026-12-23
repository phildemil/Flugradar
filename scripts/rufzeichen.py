#!/usr/bin/env python3
"""Welche Rufzeichen flogen an einem Tag nach und von Innsbruck? Liest das offene Tagesarchiv von adsb.lol (ODbL 1.0) und schreibt je An- und Abflug eine Zeile.

  python3 rufzeichen.py 2026-12-19 > tag.json      braucht `gh` (Umgebungsvariable GH_TOKEN) und Internet, rund 4 GB Daten laufen nur durch, nichts wird gespeichert

Ausgabe: [Art A/D, Zeit an der Bahn (UTC-Sekunden), Rufzeichen, Kennung, Kennzeichen, Typ, erster bzw. letzter Ort (Breite, Länge, Höhe), Zeit dort, tiefste Höhe, kleinster Abstand km]"""
import gzip, json, math, re, subprocess, sys, tarfile

INN = (47.2602, 11.3439)
NAH = re.compile(rb",47\.[123]\d*,11\.[1-6]\d*,")   # irgendein Punkt im Inntal: alles andere gar nicht erst zerlegen
km = lambda a, b: math.hypot((a[0] - b[0]) * 111.2, (a[1] - b[1]) * 111.2 * math.cos(math.radians((a[0] + b[0]) / 2)))


def fluege(j):
    """Zerlegt eine Tagesspur in einzelne Flüge: neues Rufzeichen, lange Pause am Boden oder Marke „neuer Flug“."""
    t0, L, cs, out = j["timestamp"], [], None, []
    for p in j.get("trace", []):
        d = p[8] if len(p) > 8 and isinstance(p[8], dict) else {}
        neu = (d.get("flight") or "").strip()
        if L and (p[0] + t0 - L[-1][0] > 5400 or neu and cs and neu != cs or p[6] is not None and int(p[6]) & 2 and L[-1][3] in (0, None)):
            out.append((cs, L)); L = []; cs = None
        cs = neu or cs
        alt = 0 if p[3] == "ground" else p[3]
        L.append((p[0] + t0, p[1], p[2], alt, p[7] if len(p) > 7 else None))
    return out + [(cs, L)] if L else out


def lies(roh):
    if not NAH.search(roh):
        return
    j = json.loads(roh)
    for cs, L in fluege(j):
        n = [(km(x[1:3], INN), x) for x in L]
        tief = [(d, x) for d, x in n if d < 35 and x[3] is not None and x[3] < 11500]
        if not cs or not tief or len(L) < 5:
            continue
        a, z, d0, d1 = L[0], L[-1], n[0][0], n[-1][0]
        art = "A" if d0 > 80 and d1 < 40 else "D" if d1 > 80 and d0 < 40 else None
        if not art:
            continue
        x, b = (z, a) if art == "A" else (a, z)
        yield [art, round(x[0]), cs, j.get("icao"), j.get("r"), j.get("t"), [round(b[1], 3), round(b[2], 3), b[3]], round(b[0]), min(q[3] for _, q in tief), round(min(d for d, _ in n), 1)]


def main(tag):
    marke = f"v{tag.replace('-', '.')}-planes-readsb-prod-0"
    A = json.loads(subprocess.check_output(["gh", "api", f"repos/adsblol/globe_history_{tag[:4]}/releases/tags/{marke}"]))["assets"]
    A = sorted((a for a in A if ".tar" in a["name"]), key=lambda a: a["name"])
    print(marke, [(a["name"], round(a["size"] / 1e6)) for a in A], file=sys.stderr)
    p = subprocess.Popen(["bash", "-c", "set -e; for u in \"$@\"; do curl -sfL --retry 3 \"$u\"; done", "x", *[a["browser_download_url"] for a in A]], stdout=subprocess.PIPE)
    E, n = [], 0
    with tarfile.open(fileobj=p.stdout, mode="r|") as t:
        for m in t:
            if "trace_full_" not in m.name:
                continue
            roh = t.extractfile(m).read(); n += 1
            if roh[:2] == b"\x1f\x8b":
                roh = gzip.decompress(roh)
            try:
                E += lies(roh)
            except (ValueError, KeyError, TypeError, IndexError) as e:
                print(m.name, repr(e)[:80], file=sys.stderr)
    print(n, "Flugzeuge,", len(E), "Flüge", file=sys.stderr)
    print(json.dumps({"tag": tag, "f": sorted(E, key=lambda x: x[1])}, ensure_ascii=False, separators=(",", ":")))


if __name__ == "__main__":
    main(sys.argv[1])
