#!/usr/bin/env python3
"""Liest den Saison-Flugplan (PDF) des Flughafens Innsbruck: welche Umläufe an welchen Tagen vorgesehen sind.
Auf der Flugtafel fehlt manchmal ein Flug, vor allem bei Chartern. Der Server vergleicht deshalb Tafel und Flugplan.
Unklare Zeilen bleiben weg. Braucht pdftotext (poppler-utils).
Aufruf: python3 scripts/flugplan.py <ausgabe.json> [pdf-datei zum Testen]"""
import calendar, datetime as dt, json, re, subprocess, sys, tempfile, urllib.parse, urllib.request

from tafel import UA, URL

TAGE = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]
MONAT = {"Jan": 1, "Feb": 2, "Mär": 3, "Mrz": 3, "Apr": 4, "Mai": 5, "Jun": 6, "Jul": 7, "Aug": 8, "Sep": 9, "Okt": 10, "Nov": 11, "Dez": 12}
DATUM = r"\d{2}\.\d{2}\.\d{2}(?!\d)|(?:" + "|".join(MONAT) + r")[a-z]*\.? ?\d{2}(?!\d)"
NUMMER = re.compile(r"(?<![\w/])([A-Z][A-Z0-9]{1,2}) (\d{1,4})/(\d{1,4})(?!\d)")
ZEIT = r"\d{2}[:.;]\d{2}|-"
ZEITEN = re.compile(rf"(?:\s({ZEIT}))\s+({ZEIT})\s+({ZEIT})\s+({ZEIT})\s*$")
KURZ = {"TOM": "BY", "TFL": "OR", "EZY": "U2", "CJ": "BA"}                # so steht die Airline auf der Tafel


def tag(s, ende=False):
    m = re.fullmatch(r"(\d{2})\.(\d{2})\.(\d{2})", s)
    try:
        if m:
            return dt.date(2000 + int(m[3]), int(m[2]), int(m[1]))
        mon, j = MONAT[s[:3]], 2000 + int(s[-2:])
        return dt.date(j, mon, calendar.monthrange(j, mon)[1] if ende else 1)
    except ValueError:
        return None


def lies(text):
    zeilen, plan, ort, raus = text.splitlines(), [], None, set()
    abschnitt = []

    def schluss():
        for z in abschnitt:
            z["ohne"] = sorted(raus)
        plan.extend(abschnitt); abschnitt.clear(); raus.clear()

    for i, z in enumerate(zeilen):
        if m := re.match(r"^\s?[A-ZÄÖÜ][A-ZÄÖÜ .\-]+\(([A-Z]{3})\)", z):
            schluss(); ort = m[1]; continue
        if "Flug-Nr." in z:
            schluss(); continue
        if abschnitt and (re.search(r"Anmerkung|streich|strich|keine Flüge|änderung", z)):   # Ausnahmen: an diesen Tagen sagt der Plan nichts Sicheres
            raus.update(f"{m[2]}-{m[1]}" for m in re.finditer(r"(\d{2})\.(\d{2})\.", z)); continue
        u = ZEITEN.search(z)
        if not u or not ort or "Bus" in z:
            continue
        # Bei zwei Zeiträumen stehen Wochentag und Nummer dazwischen in einer eigenen Zeile
        nah = [zeilen[k] for k in (i - 1, i + 1) if 0 <= k < len(zeilen) and not ZEITEN.search(zeilen[k]) and re.search(r"\b(" + "|".join(TAGE) + r")\b", zeilen[k])]
        kopf = z[:u.start()]
        woher = lambda f: f(kopf) or next((r for n in nah if (r := f(n))), None)
        wt = woher(lambda s: [TAGE.index(t) for t in re.findall(r"\b(" + "|".join(TAGE) + r")\b", s)])
        nr = woher(NUMMER.search)
        d = re.findall(DATUM, kopf)
        von, bis = (tag(d[0]), tag(d[0])) if len(d) == 1 and "nur am" in kopf else (tag(d[0]), tag(d[1], True)) if len(d) == 2 else (None, None)
        if not wt or not nr or not von or not bis or bis < von:
            continue
        a, b = nr[2], nr[3]
        b = a[:len(a) - len(b)] + b if len(b) < len(a) else b
        uhr = [None if t == "-" else re.sub("[.;]", ":", t) for t in u.groups()]
        if uhr[1] and uhr[2]:
            abschnitt.append({"al": KURZ.get(nr[1], nr[1]), "an": int(a), "ab": int(b), "ort": ort, "tage": wt, "von": str(von), "bis": str(bis), "anINN": uhr[1], "abINN": uhr[2]})
    schluss()
    return plan


def main():
    datei = sys.argv[2] if len(sys.argv) > 2 else None
    if not datei:
        hol = lambda u: urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": UA}), timeout=60).read()
        m = re.search(r'href="([^"]*Flugplan_Homepage[^"]*\.pdf)"', hol(URL).decode("utf-8", "replace"))
        if not m:
            sys.exit("Flugplan: kein PDF auf der Startseite gefunden")
        with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as t:
            t.write(hol(urllib.parse.urljoin(URL, m[1]))); datei = t.name
    text = subprocess.run(["pdftotext", "-layout", datei, "-"], capture_output=True, check=True, text=True).stdout
    plan, stand = lies(text), re.search(r"Stand: (\d{2}\.\d{2}\.\d{4})", text)
    if len(plan) < 50:
        sys.exit(f"Flugplan: nur {len(plan)} Umläufe gelesen, Aufbau geändert?")
    json.dump({"stand": stand[1] if stand else None, "plan": plan}, open(sys.argv[1], "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(f"Flugplan vom {stand[1] if stand else '?'}: {len(plan)} Umläufe")


if __name__ == "__main__":
    main()
