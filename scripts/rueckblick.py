"""Einmalige Prüfung: Hätte das Ausschlussverfahren am Stand an den letzten Tagen gestimmt?"""
import json, sys, glob, collections as C
Z = sorted((json.load(open(f)) for f in glob.glob("neu/*.json")), key=lambda z: z["tage"][0])
G = lambda cs: {"EJU": "EZY", "EZS": "EZY", "EFW": "BAW", "CFE": "BAW", "SHT": "BAW"}.get(cs[:3], cs[:3])
print([(z["tage"][0], len(z["f"]), len(z["alle"])) for z in Z])
def lauf(kennt, warte, nur_neu):
    erg = C.Counter(); bsp = []; vorlauf = []
    for i, z in enumerate(Z):
        if i < 7: continue
        weg = C.defaultdict(set); inn = set()
        for y in Z[:i]:
            for f in y["alle"]: weg[f[4]].add(f[3])
            for f in y["f"]:
                if f[0] == "A": inn.add((f[4], f[3]))
        A = [f for f in z["f"] if f[0] == "A" and f[8] is not None]
        for f in A:
            ap, cs, an, ab = f[4], f[3], f[7], f[8]
            if nur_neu and (ap, cs) in inn: continue
            andere = [g for g in z["alle"] + A if g is not f and g[4] == ap and G(g[3]) == G(cs) and g[8] is not None and not (g[3] in weg[ap]) and not (kennt and (ap, g[3]) in inn)]
            falsch = richtig = None; folge = [None, 0]
            for t in range(ab - 60, ab + 1):
                S = [g for g in andere if g[7] <= t <= g[8]] + ([f] if an <= t else [])
                w = S[0][3] if len(S) == 1 else None
                folge = [w, folge[1] + 1 if w == folge[0] else 1]
                if w and folge[1] > warte:
                    if w == cs and richtig is None: richtig = ab - t
                    if w != cs and falsch is None: falsch = ab - t
            k = "falsch" if falsch is not None else "richtig" if richtig is not None else "keiner"
            erg[k] += 1
            if k == "richtig": vorlauf.append(richtig)
            if k == "falsch" or nur_neu: bsp.append((z["tage"][0], ap, cs, k, falsch, richtig, [(g[3], g[7], g[8]) for g in andere if g[7] <= ab and g[8] >= ab - 60][:6]))
    vorlauf.sort(); print("kennt andere INN" if kennt else "ohne Verzeichnis", "warte", warte, "nur neue" if nur_neu else "alle", dict(erg), "Minuten vor dem Abheben (Mitte)", vorlauf[len(vorlauf) // 2] if vorlauf else None)
    return bsp
for w in (2, 5, 9):
    lauf(True, w, False); lauf(True, w, True)
for b in lauf(True, 5, False): print("FALSCH", b)
for b in lauf(True, 5, True): print("NEU", b)
Q = C.Counter(); 
for i, z in enumerate(Z):
    if i < 7: continue
    inn = {(f[4], f[3]) for y in Z[:i] for f in y["f"] if f[0] == "A"}
    for f in z["alle"]:
        if (f[4], f[3]) in inn: print("ANDERS", z["tage"][0], f)
print("Vorlauf bekannt:", sorted(f[8] - f[7] for z in Z for f in z["f"] if f[0] == "A" and f[8] is not None)[::20])
