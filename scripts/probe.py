import json,time,urllib.request
UA={"User-Agent":"flugradar-probe (private, non-commercial)"}
def get(url):
    try:
        with urllib.request.urlopen(urllib.request.Request(url,headers=UA),timeout=40) as r:return r.status,r.read()
    except Exception as e:
        b=b""
        try:b=e.read()
        except Exception:pass
        return getattr(e,"code",0) or 0,(str(e)[:80].encode()+b[:200])
now=int(time.time())
for kind in("arrival","departure"):
    url=f"https://opensky-network.org/api/flights/{kind}?airport=LOWI&begin={now-6*3600}&end={now}"
    st,b=get(url);print(kind,"http",st,"bytes",len(b))
    if st==200:
        j=json.loads(b);print(" Eintraege",len(j))
        for f in j[:60]:
            print("  ",f.get("icao24"),(f.get("callsign") or "").strip(),"von",f.get("estDepartureAirport"),"nach",f.get("estArrivalAirport"),"ab",time.strftime("%H:%M",time.gmtime(f["firstSeen"])),"an",time.strftime("%H:%M",time.gmtime(f["lastSeen"])))
    else:print(b[:300])
    time.sleep(2)
