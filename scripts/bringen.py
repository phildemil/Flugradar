#!/usr/bin/env python3
"""Bringt die gebaute App (oder eine einzelne Datei) zum eigenen Server. Läuft nur in den GitHub-Läufen dieses Projekts:
Der Lauf weist sich mit einem von GitHub unterschriebenen Zettel aus, ein Schlüssel ist nicht nötig.
Aufruf: python3 scripts/bringen.py <ordner oder datei>"""
import json, os, pathlib, sys, time, urllib.request

SERVER, ZIEL = "https://flugradar.phildemil.workers.dev", pathlib.Path(sys.argv[1])


def zettel():
    r = urllib.request.Request(os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"] + "&audience=bandplan", headers={"Authorization": "Bearer " + os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]})
    return json.load(urllib.request.urlopen(r, timeout=20))["value"]


def bringe(name, inhalt, ausweis):
    for versuch in range(3):
        try:
            r = urllib.request.Request(SERVER + "/_neu?datei=" + name, data=inhalt, method="PUT", headers={"Authorization": "Bearer " + ausweis, "User-Agent": "bandplan-lauf", "Content-Type": "application/octet-stream"})
            return json.load(urllib.request.urlopen(r, timeout=30))["ok"]
        except OSError as e:
            if versuch == 2:
                sys.exit(f"{name}: {e}")
            time.sleep(5)


dateien = sorted(p for p in ZIEL.rglob("*") if p.is_file()) if ZIEL.is_dir() else [ZIEL]
name = lambda p: p.relative_to(ZIEL).as_posix() if ZIEL.is_dir() else p.name
spaet = [p for p in dateien if p.name == "fassung.json"]                 # sagt den offenen Apps „neu laden“: erst, wenn die neue Seite überall angekommen ist
Z = zettel(); stand = {name(p): bringe(name(p), p.read_bytes(), Z) for p in dateien if p not in spaet}
if spaet:
    if "neu" in stand.values():
        time.sleep(70); Z = zettel()
    stand.update({name(p): bringe(name(p), p.read_bytes(), Z) for p in spaet})
print("\n".join(f"{v}: {k}" for k, v in stand.items()))
