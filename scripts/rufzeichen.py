#!/usr/bin/env python3
"""Rufzeichen-Verzeichnis: Welche Rufzeichen flogen von wo nach Innsbruck, und wann landeten sie? Damit erkennt der Server einen Flieger schon am Stand,
sobald er sein Rufzeichen sendet, auch wenn er die Flugnummer zum ersten Mal sieht. Quelle ist das offene Tagesarchiv von adsb.lol (ODbL 1.0).

  python3 rufzeichen.py tag 2026-12-19 > tag.json          einen Tag lesen (braucht `gh` mit GH_TOKEN; rund 4 GB laufen nur durch, nichts davon wird gespeichert)
  python3 rufzeichen.py fehlt alt.json                      welche der letzten 28 Tage fehlen noch? höchstens 20 auf einmal, als JSON-Liste
  python3 rufzeichen.py sammeln alt.json tag1.json … > neu.json   zusammenführen, älter als 42 Tage fällt weg

f: [Art A/D, Tag, Minuten seit Mitternacht (Wien) an der Bahn, Rufzeichen, Flughafen am anderen Ende, Kennung, Kennzeichen, dort: Rufzeichen eingeschaltet, dort: abgehoben].
x: je Tag und Flughafen die Flüge derselben Airlines, die woandershin gingen: für das Ausschlussverfahren am Stand. Nur Airlines der Flugtafel, keine Privatflüge."""
import gzip, json, math, os, re, subprocess, sys, tarfile
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

INN = (47.2602, 11.3439)
SERVER = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../worker/worker.js"), encoding="utf-8").read()
teil = lambda name: re.search(r"^const " + name + r" = \{(.*?)\};", SERVER, re.M | re.S).group(1)
AIRLINES = set(re.findall(r"'([A-Z]{3})'", teil("CS_ICAO")))   # dieselben Tabellen wie der Server
NAH = re.compile(b'"flight":"(?:' + "|".join(sorted(AIRLINES)).encode() + b")")   # nur Airlines der Flugtafel: alles andere gar nicht erst zerlegen
FLUGHAFEN = {k: (float(a), float(b)) for k, a, b in re.findall(r"([A-Z]{3}): \[(-?[\d.]+), (-?[\d.]+)\]", teil("OBS_APT"))}
def kurs(a, b):
    return math.degrees(math.atan2((b[1] - a[1]) * math.cos(math.radians((a[0] + b[0]) / 2)), b[0] - a[0])) % 360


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
        L.append((p[0] + t0, p[1], p[2], alt, p[7] if len(p) > 7 else None, cs if neu else None))
    return out + [(cs, L)] if L else out


def wien(t):
    z = datetime.fromtimestamp(t, ZoneInfo("Europe/Vienna"))
    return z.strftime("%Y-%m-%d"), z.hour * 60 + z.minute


def gelandet(L):   # letzter Punkt in der Luft nahe Innsbruck, bevor er am Boden ist oder das Signal lange fehlt. Danach steht er oft noch eine Stunde mit demselben Rufzeichen da
    t = None
    for x, y in zip(L, L[1:] + [None]):
        if x[3] not in (0, None) and km(x[1:3], INN) < 40:
            t = x[0]
            if y is None or y[3] == 0 or y[0] - x[0] > 600:
                break
    return t


def lies(roh):
    if not NAH.search(roh):
        return
    j = json.loads(roh)
    for cs, L in fluege(j):
        if not cs or cs[:3] not in AIRLINES or len(L) < 5:
            continue
        a, z = L[0], L[-1]
        d0, d1 = km(a[1:3], INN), km(z[1:3], INN)
        art = "A" if d0 > 80 and d1 < 40 else "D" if d1 > 80 and d0 < 40 else "X" if d0 > 80 else None
        if not art or art != "X" and not any(x[3] is not None and x[3] < 11500 and km(x[1:3], INN) < 35 for x in L):
            continue
        b = z if art == "D" else a
        ap, d = min(((k, km(b[1:3], v)) for k, v in FLUGHAFEN.items()), key=lambda q: q[1])
        if d > 40 or b[3] is None or b[3] > 9000:
            continue
        an = next((q[0] for q in L if q[5]), a[0])                                # Rufzeichen zum ersten Mal gesendet
        ab = next((q[0] for q in L if q[3] not in (0, None)), None)               # abgehoben
        if art == "X":                                                            # wirklich woandershin? Dort tief unten, in eine andere Richtung oder viel weiter weg als Innsbruck
            weit, hier = km(z[1:3], FLUGHAFEN[ap]), km(INN, FLUGHAFEN[ap])
            neben = abs((kurs(FLUGHAFEN[ap], z[1:3]) - kurs(FLUGHAFEN[ap], INN) + 180) % 360 - 180)
            if weit < 60 or ab is None or not (z[3] is not None and z[3] < 6000 and d1 > 100 or neben > 35 or weit > 1.25 * hier + 100):
                continue
            yield [art, wien(ab)[0], wien(ab)[1], cs, ap, j.get("icao"), j.get("r") or "", wien(an)[1], wien(ab)[1]]
            continue
        t = ab if art == "D" else gelandet(L)
        if not t:
            continue
        yield [art, *wien(t), cs, ap, j.get("icao"), j.get("r") or "", wien(an)[1], wien(ab)[1] if ab else None]


def lese_tag(tag):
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
    return {"v": 2, "tage": [tag], "f": sorted((f for f in E if f[0] != "X"), key=lambda x: x[1:3]), "alle": [f for f in E if f[0] == "X"]}


def lade(datei):
    try:
        with open(datei, encoding="utf-8") as f:
            z = json.load(f)
            return z if z.get("v") == 2 else {"tage": [], "f": [], "x": {}}   # anderer Aufbau: neu lesen
    except (OSError, ValueError):
        return {"tage": [], "f": [], "x": {}}


def sammeln(dateien):
    ab, tage, F, X = str(date.today() - timedelta(days=42)), set(), {}, {}
    for z in map(lade, dateien):
        tage |= set(z["tage"])
        for t, x in z.get("x", {}).items():
            X.setdefault(t, {}).update({k: set(v.split()) for k, v in x.items()})
        for f in z.get("alle", []):
            X.setdefault(f[1], {}).setdefault(f[4], set()).add(f[3])
        for f in z["f"]:
            F[f[0], f[1], f[3]] = f
    F = sorted((f for f in F.values() if f[1] >= ab), key=lambda x: x[1:3])
    wer = {(f[4], f[3][:3]) for f in F}                                            # welche Airline fliegt von wo nach Innsbruck? Nur deren andere Flüge zählen
    X = {t: {k: " ".join(sorted(c for c in v if (k, c[:3]) in wer)) for k, v in sorted(x.items())} for t, x in sorted(X.items()) if t >= ab}
    return {"v": 2, "quelle": "adsb.lol globe_history, ODbL 1.0", "tage": sorted(t for t in tage if t >= ab), "f": F, "x": {t: {k: v for k, v in x.items() if v} for t, x in X.items()}}


def fehlt(alt):
    da, heute = set(lade(alt)["tage"]), date.today()
    return [t for t in (str(heute - timedelta(days=i)) for i in range(1, 29)) if t not in da][:20]


if __name__ == "__main__":
    was, *rest = sys.argv[1:]
    print(json.dumps({"tag": lambda: lese_tag(*rest), "sammeln": lambda: sammeln(rest), "fehlt": lambda: fehlt(*rest)}[was](), ensure_ascii=False, separators=(",", ":")))
