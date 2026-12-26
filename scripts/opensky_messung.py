#!/usr/bin/env python3
"""Läuft zu Hause (Home Assistant) und macht zweierlei:
1. Fragt adsb.fi und adsb.lol nach den Fliegern, die der Bandplan-Server gerade sucht, und schickt ihm ihre Positionen: in Innsbruck rund um Start und Landung, sonst dort, wo unsere Ankünfte starten.
   Bremst ein Netz (HTTP 403 oder 429), bleibt es in Ruhe und das andere übernimmt. Jede Sperre wird gezählt und dem Server gemeldet.
   Wo, wie oft und welches Netz zuerst, sagt der Server (/suche). Deshalb muss diese Datei bei Änderungen nicht mehr getauscht werden.
   adsb.fi ist für private, nicht kommerzielle Zwecke frei, adsb.lol steht unter der ODbL. Braucht den Bandplan-Code in der Datei bandplan_code.txt neben dem Skript.
2. Misst, ob OpenSky Abflüge in Innsbruck früher sieht als der Bandplan-Server.

  python3 opensky_messung.py messen    jede Minute aufrufen, dauert höchstens 52 s; fragt nur rund um einen Abflug
  python3 opensky_messung.py bericht   einmal abends (22:45), gibt einen kurzen Vergleich aus

Braucht nur Python 3 und Internet. Ohne Anmeldung erlaubt OpenSky 400 Abfragen am Tag, das reicht für etwa 15 Abflüge; das Skript hört bei 380 auf.
Mit dem eigenen OpenSky-Konto sind es 4000: dazu OPENSKY_ID und OPENSKY_SECRET (API-Client) als Umgebungsvariablen setzen, nie hier hineinschreiben.
Alles bleibt in der Datei opensky_messung.json neben dem Skript und wird nirgends hochgeladen."""
import json, math, os, sys, threading, time, urllib.error, urllib.parse, urllib.request
from datetime import datetime

SERVER = os.environ.get("BANDPLAN", "https://flugradar.phildemil.workers.dev")
OPENSKY = os.environ.get("OPENSKY", "https://opensky-network.org/api/states/all")
DATEI = os.environ.get("MESSUNG", os.path.join(os.path.dirname(os.path.abspath(__file__)), "opensky_messung.json"))
PAUSE = float(os.environ.get("PAUSE", "30"))
ANMELDUNG = os.environ.get("OPENSKY_ANMELDUNG", "https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token")
WER, GEHEIM = os.environ.get("OPENSKY_ID"), os.environ.get("OPENSKY_SECRET")
INN, KM, GRENZE = (47.2602, 11.3439), 40, 3800 if WER and GEHEIM else 380
MARKE = ["", 0]   # Zugangsmarke, nur im Speicher
UA = {"User-Agent": "Bandplan-INN/3 (privates Hobbyprojekt)", "Accept": "application/json"}
try:
    from zoneinfo import ZoneInfo
    WIEN = ZoneInfo("Europe/Vienna")
except Exception:
    WIEN = None   # dann gilt die Uhr des Geräts


SCHLUESSEL = []   # nach dem Anmelden: weist jede Abfrage bei unserem Server aus


def hole(url, frist=15, mehr=None, daten=None):
    zugang = {"Authorization": "Bearer " + SCHLUESSEL[0]} if url.startswith(SERVER) and SCHLUESSEL else {}   # nur an unseren Server
    with urllib.request.urlopen(urllib.request.Request(url, data=daten, headers={**UA, **zugang, **(mehr or {})}), timeout=frist) as r:
        return json.load(r), r.headers


def ausweis():
    if not (WER and GEHEIM):
        return {}
    if time.time() > MARKE[1]:
        d, _ = hole(ANMELDUNG, 10, None, urllib.parse.urlencode({"grant_type": "client_credentials", "client_id": WER, "client_secret": GEHEIM}).encode())
        MARKE[:] = [d["access_token"], time.time() + d.get("expires_in", 1800) - 60]
    return {"Authorization": "Bearer " + MARKE[0]}


def lade():
    try:
        with open(DATEI, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def sichere(z):   # erst daneben schreiben, dann tauschen: die Datei ist nie halb geschrieben
    for _ in range(5):   # der andere Faden schreibt vielleicht gerade hinein
        try:
            text = json.dumps(z, ensure_ascii=False)
            break
        except RuntimeError:
            time.sleep(0.05)
    else:
        return
    with open(DATEI + ".neu", "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(DATEI + ".neu", DATEI)


uhr = lambda t: datetime.fromtimestamp(t, WIEN).strftime("%H:%M:%S")
heute = lambda: datetime.fromtimestamp(time.time(), WIEN).strftime("%Y-%m-%d")


def km(a, b):
    x = (b[1] - a[1]) * math.cos(math.radians((a[0] + b[0]) / 2))
    return 111.2 * math.hypot(b[0] - a[0], x)


def zeitpunkt(tag, hhmm):
    j, m, t = map(int, tag.split("-"))
    h, mi = map(int, hhmm.split(":"))
    return datetime(j, m, t, h, mi, tzinfo=WIEN).timestamp()


def abfluege(z):
    """Abflüge von heute laut Bandplan, höchstens alle 2 Minuten neu geholt."""
    if time.time() - z.get("tafel_um", 0) > 110:
        d, _ = hole(SERVER + "/state")
        b, zu, L = d.get("board") or {}, (d.get("zu") or {}).get("f") or {}, []
        for f in b.get("departures") or []:
            info, nr = f.get("info") or "", f["flights"][0]
            if any(w in info.lower() for w in ("annul", "gestrichen", "cancel")):
                continue
            uhrzeit = next((w for w in info.replace(",", " ").split() if len(w) == 5 and w[2] == ":" and "einsteigen" not in info.lower()), f["time"])
            o = zu.get(f"dep:{nr}@{f['time']}") or {}
            L.append({"nr": nr, "ort": f.get("place"), "t": zeitpunkt(b["day"], uhrzeit), "zu": "geschl" in info.lower(), "hex": o.get("hex"), "weg": o.get("weg")})
        z["tafel_um"], z["abfluege"], z["tag"] = time.time(), L, b.get("day")
    return z.get("abfluege") or []


def faellig(L):   # steht gerade ein Abflug an?
    jetzt = time.time()
    for f in L:
        if f["weg"]:
            if jetzt < f["weg"] + 180:
                return True
        elif f["t"] - 180 <= jetzt <= f["t"] + 2400 or f["zu"] and jetzt <= f["t"] + 5400:
            return True
    return False


def frage(z):
    n = z.setdefault("abfragen", {})
    if n.get("tag") != heute():
        n.clear(); n.update(tag=heute(), n=0)
    if n["n"] >= GRENZE or time.time() < z.get("sperre", 0):
        return
    dl, dk = KM / 111.2, KM / 111.2 / math.cos(math.radians(INN[0])); n["n"] += 1
    try:
        d, kopf = hole(f"{OPENSKY}?lamin={INN[0]-dl:.3f}&lomin={INN[1]-dk:.3f}&lamax={INN[0]+dl:.3f}&lomax={INN[1]+dk:.3f}", 15, ausweis())
        z["rest"], z["fehler"] = kopf.get("X-Rate-Limit-Remaining"), None
    except urllib.error.HTTPError as e:
        z["fehler"] = f"HTTP {e.code}"
        if e.code == 429:
            z["sperre"] = time.time() + min(6 * 3600, int(e.headers.get("X-Rate-Limit-Retry-After-Seconds") or 600))
        return
    except Exception as e:
        z["fehler"] = type(e).__name__
        return
    jetzt, S = time.time(), z.setdefault("stand", {})
    for s in d.get("states") or []:
        if s[5] is None or s[6] is None:
            continue
        weit, t = km(INN, (s[6], s[5])), s[3] or s[4]
        alt = S.get(s[0])
        if weit > KM or alt and t <= alt[0]:
            continue
        if not alt or t - alt[0] > 300 or alt[1] != s[8]:   # neu, nach einer Lücke, abgehoben oder aufgesetzt
            z.setdefault("sicht", []).append([round(t), s[0], (s[1] or "").strip(), s[8], round(s[7] or 0), round(weit, 1), round(jetzt)])
        S[s[0]] = [t, s[8]]
    z["sicht"] = z.get("sicht", [])[-3000:]
    z["stand"] = {k: v for k, v in S.items() if jetzt - v[0] < 7200}


NETZE = {"adsb.fi": os.environ.get("ADSBFI", "https://opendata.adsb.fi/api/v3") + "/lat/{la:.4f}/lon/{lo:.4f}/dist/{r}",
         "adsb.lol": os.environ.get("ADSBLOL", "https://api.adsb.lol/v2") + "/point/{la:.4f}/{lo:.4f}/{r}"}
CODE = os.environ.get("BANDPLAN_CODE", os.path.join(os.path.dirname(os.path.abspath(__file__)), "bandplan_code.txt"))
FELDER = ("hex", "flight", "r", "t", "lat", "lon", "alt_baro", "alt_geom", "gs", "track", "true_heading", "baro_rate", "geom_rate")


def schluessel(z):   # den Code nur einmal einlösen, danach gilt der Schlüssel. Stimmt er nicht, 15 Minuten Ruhe
    if not z.get("schluessel"):
        if time.time() < z.get("code_pause", 0):
            raise PermissionError
        with open(CODE, encoding="utf-8") as f:
            code = f.read().strip()
        z["code_pause"] = time.time() + 900
        z["schluessel"] = hole(SERVER + "/code", 10, {"Content-Type": "application/json"}, json.dumps({"code": code}).encode())[0]["schluessel"]
        z["code_pause"] = 0
    SCHLUESSEL[:] = [z["schluessel"]]
    return z["schluessel"]


def umkreis(netz, f):   # nur Zahlen kommen in die Adresse
    return NETZE[netz].format(la=float(f["lat"]), lo=float(f["lon"]), r=min(25, max(1, int(f["dist"]))))


def netzstand(n, netz):   # Zähler je Netz, jeden Tag neu
    q = n.setdefault("netze", {}).setdefault(netz, {})
    if q.get("tag") != heute():
        q.update(tag=heute(), n=0, gut=0, sperren=[], fehler=None)
    return q


def gebremst(q, e):   # nicht nachbohren: so lange Ruhe, wie das Netz verlangt, sonst 10 Minuten
    try:
        warte = int(e.headers.get("Retry-After") or 0)
    except (TypeError, ValueError):
        warte = 0
    warte = min(6 * 3600, max(600, warte)); q["pause"] = time.time() + warte
    q["sperren"] = (q["sperren"] + [[round(time.time()), e.code, warte]])[-50:]


def melden(z, n, ac, netz=None):   # Positionen und Zustand der Netze an den Server
    stand = {k: {"n": q["n"], "gut": q["gut"], "sperren": q["sperren"][-20:], "pause": round(q.get("pause", 0)), "fehler": q["fehler"]} for k, q in ((k, netzstand(n, k)) for k in NETZE)}
    hole(SERVER + "/funk", 8, {"Content-Type": "application/json", "Authorization": "Bearer " + schluessel(z)}, json.dumps({"ac": ac, "netz": netz, "netze": stand}).encode())
    n["gemeldet"] = time.time()


def funken(z, ende):
    """Führt aus, was der Server wissen will (/suche): welche Umkreise, wie oft, welche Flieger. Je Netz höchstens eine Abfrage alle 1,2 s."""
    alt, S, geholt, dran, zuletzt = {}, {}, 0, {}, {}
    n = z.setdefault("funk", {})
    while time.time() < ende:
        t0 = time.time(); netz = None; beim_netz = False
        try:
            if t0 - geholt > 20:
                S, geholt = hole(SERVER + "/suche", 8)[0], t0
            F = S.get("fragen") or []
            if not F:
                return
            # Was ist als Nächstes dran? Das erste freie Netz fragt im Takt, das andere seltener zum Vergleich
            frei = [k for k in dict.fromkeys([*(S.get("netze") or []), *NETZE]) if k in NETZE and time.time() >= netzstand(n, k).get("pause", 0)]
            if not frei:
                if t0 - n.get("gemeldet", 0) > 60:
                    melden(z, n, [])
                return
            plan = []
            for f in F:
                for i, k in enumerate(frei):
                    takt = max(4 if k == "adsb.fi" else 10, float(f["takt"])) if i == 0 else float(f.get("vergleich") or 0)
                    if takt and (i == 0 or netzstand(n, k)["n"] < 400):
                        plan.append((max(dran.get((k, f["ort"]), 0), zuletzt.get(k, 0) + 1.2), k, f, takt))
            wann, netz, f, takt = min(plan, key=lambda p: p[0])
            if wann > t0:
                time.sleep(max(0.1, min(wann - t0, 5))); continue
            q = netzstand(n, netz); dran[(netz, f["ort"])] = t0 + takt; zuletzt[netz] = t0; q["n"] += 1
            beim_netz = True; d, _ = hole(umkreis(netz, f), 8); beim_netz = False; q["gut"] += 1; q["fehler"] = None
            jetzt = d["now"] / 1000 if d["now"] > 1e11 else d["now"]; ac = []
            for a in d.get("ac") or d.get("aircraft") or []:
                at = jetzt - (a.get("seen_pos") or 0)
                unser = a.get("hex") in S["hex"] or (a.get("flight") or "").strip() in S["cs"] or (a.get("r") or "").replace("-", "") in S["reg"]
                if unser and a.get("lat") is not None and at > alt.get((netz, a["hex"]), 0) + 1 and jetzt - at < 45:
                    alt[(netz, a["hex"])] = at; ac.append({**{k: a[k] for k in FELDER if k in a}, "at": round(at, 1)})
            if ac or t0 - n.get("gemeldet", 0) > 60:
                melden(z, n, ac, netz)
            if ac:
                n.update(zuletzt=round(time.time()), gesendet=n.get("gesendet", 0) + len(ac), fehler=None)
                O = n.setdefault("orte", {}); O[f["ort"]] = O.get(f["ort"], 0) + len(ac)
        except urllib.error.HTTPError as e:
            if beim_netz:
                q = netzstand(n, netz); q["fehler"] = f"HTTP {e.code}"
                if e.code in (403, 429):
                    gebremst(q, e)
                    try:
                        melden(z, n, [])
                    except Exception:
                        pass
            else:
                n["fehler"] = f"HTTP {e.code} {e.url.split('?')[0]}"
                if e.code == 401:
                    z.pop("schluessel", None)
                if e.code in (403, 429):
                    return
        except (FileNotFoundError, PermissionError) as e:
            n["fehler"] = "bandplan_code.txt fehlt" if isinstance(e, FileNotFoundError) else "Der Code in bandplan_code.txt stimmt nicht"
            return
        except Exception as e:
            if beim_netz:
                netzstand(n, netz)["fehler"] = type(e).__name__
            else:
                n["fehler"] = type(e).__name__
                time.sleep(2)


def messen():
    z = lade(); start = time.time()
    try:
        L = abfluege(z)
    except Exception as e:
        z["fehler"] = "Bandplan: " + type(e).__name__; L = z.get("abfluege") or []
    funk = threading.Thread(target=funken, args=(z, start + 50), daemon=True); funk.start()
    while faellig(L):
        frage(z); sichere(z)
        if time.time() - start + PAUSE > 45:
            break
        time.sleep(PAUSE)
    funk.join(max(0, start + 52 - time.time()))
    sichere(z)


def erste(sicht, hexid, boden, weg):   # erste Meldung dieses Flugzeugs rund um den Start: wann sie angekommen ist
    t = [e[6] for e in sicht if len(e) > 6 and e[1] == hexid and bool(e[3]) == boden and weg - 1500 <= e[0] <= weg + 900]
    return min(t) if t else None


def bericht():
    z = lade(); z["tafel_um"] = 0; L = abfluege(z)
    wir = (hole(SERVER + "/stand")[0].get("sicht") or {}).get("L") or []
    T = z.setdefault("tage", {})[z["tag"]] = []
    for f in L:
        if not f["weg"]:
            continue
        if not f["hex"]:
            T.append({"nr": f["nr"], "ort": f["ort"], "was": "kein Flugzeug zugeordnet"}); continue
        T.append({"nr": f["nr"], "ort": f["ort"], **{n + "_" + a: erste(s, f["hex"], b, f["weg"]) for n, s in (("os", z.get("sicht") or []), ("wir", wir)) for a, b in (("boden", True), ("luft", False))}})
    sichere(z)
    print(f"Abflüge in Innsbruck am {z['tag']}")
    for f in T:
        if "was" in f:
            print(f"{f['nr']} {f['ort']}: {f['was']}"); continue
        o, w = f["os_luft"], f["wir_luft"]
        u = "beide haben ihn nicht gesehen" if not o and not w else "nur Bandplan" if not o else "nur OpenSky" if not w else "gleich schnell" if abs(o - w) <= 30 else f"{'OpenSky' if o < w else 'Bandplan'} {abs(o - w)} s früher"
        am = lambda n: f"{uhr(f[n + '_boden'])} am Boden, " if f[n + "_boden"] else ""
        print(f"{f['nr']} {f['ort']}: {u}\n  OpenSky {am('os')}{uhr(o) + ' in der Luft' if o else 'nie in der Luft'}\n  Bandplan {am('wir')}{uhr(w) + ' in der Luft' if w else 'nie in der Luft'}")
    A = [f for t in z["tage"].values() for f in t if "was" not in f and (f["os_luft"] or f["wir_luft"])]
    fr = sum(1 for f in A if f["os_luft"] and (not f["wir_luft"] or f["os_luft"] < f["wir_luft"] - 30))
    sp = sum(1 for f in A if f["wir_luft"] and (not f["os_luft"] or f["wir_luft"] < f["os_luft"] - 30))
    bo = sum(1 for f in A if f["os_boden"] and not f["wir_boden"])
    print(f"Bisher {len(A)} Abflüge an {len(z['tage'])} Tagen: OpenSky {fr}-mal früher, Bandplan {sp}-mal früher, {len(A) - fr - sp}-mal gleich. Nur OpenSky sah ihn schon am Boden: {bo}-mal.")
    if z.get("funk"):
        for k, q in (z["funk"].get("netze") or {}).items():
            print(f"{k}: {q['n']} Abfragen heute, {len(q['sperren'])}-mal gebremst" + (" (" + ", ".join(uhr(x[0]) for x in q["sperren"][-5:]) + ")" if q["sperren"] else ""))
        print(f"Von daheim: {z['funk'].get('gesendet', 0)} Positionen an den Bandplan geschickt" + (" (" + ", ".join(f"{o} {n}" for o, n in z["funk"]["orte"].items()) + ")" if z["funk"].get("orte") else "") + (f", letzter Fehler: {z['funk']['fehler']}" if z["funk"].get("fehler") else ""))
    print(f"OpenSky-Abfragen heute: {z.get('abfragen', {}).get('n', 0)}, erlaubt {GRENZE + GRENZE // 19}" + (f", letzter Fehler: {z['fehler']}" if z.get("fehler") else ""))


if __name__ == "__main__":
    {"messen": messen, "bericht": bericht}.get(sys.argv[1] if len(sys.argv) > 1 else "", lambda: sys.exit(__doc__))()
