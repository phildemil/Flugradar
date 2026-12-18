# Einmaliger Test: Gibt es die Tagesbahn der Flieger bei adsb.lol?
import json,gzip,math,time,urllib.request
UA={"User-Agent":"flugradar-probe (private, non-commercial; github.com/phildemil/Flugradar)"}
AP=json.load(open("worker/airports.json",encoding="utf-8"))
def get(url):
    try:
        with urllib.request.urlopen(urllib.request.Request(url,headers=UA),timeout=25) as r:
            b=r.read()
            if b[:2]==b"\x1f\x8b":b=gzip.decompress(b)
            return r.status,b
    except Exception as e:
        return getattr(e,"code",0) or 0,str(e)[:100].encode()
def hav(a,b,c,d):
    p=math.pi/180;x=math.sin((c-a)*p/2)**2+math.cos(a*p)*math.cos(c*p)*math.sin((d-b)*p/2)**2
    return 12742*math.asin(math.sqrt(x))
def near(lat,lon,m):
    a=min(AP,key=lambda a:hav(lat,lon,a[2],a[3]));d=hav(lat,lon,a[2],a[3])
    return (a[0],a[1],round(d,1)) if d<=m else None
res=[]
st,b=get("https://api.adsb.lol/v2/point/47.2602/11.3439/250")
res.append(f"point api: {st} {len(b)} bytes")
try:ac=json.loads(b)["ac"]
except Exception as e:ac=[];res.append("parse "+str(e))
cand=[a for a in ac if a.get("flight") and a.get("lat") is not None][:30]
res.append(f"aircraft {len(ac)}, probing {len(cand)}")
for a in cand:
    hx=a["hex"];line=f'{a["flight"].strip():8} {hx}'
    st,b=get(f"https://adsb.lol/data/traces/{hx[-2:]}/trace_full_{hx}.json")
    line+=f" http={st} bytes={len(b)}"
    if st==200:
        try:
            tr=json.loads(b);ts=tr["timestamp"];prev=None;n=len(tr["trace"])
            line+=f" pts={n} reg={tr.get('r')} type={tr.get('t')}"
            for p in tr["trace"]:
                g=p[3]=="ground"
                if prev is not None and prev[0] and not g:line+=f"\n   takeoff {time.strftime('%H:%M',time.gmtime(ts+p[0]))}Z {near(prev[1],prev[2],8)}"
                if prev is not None and not prev[0] and g:line+=f"\n   landing {time.strftime('%H:%M',time.gmtime(ts+p[0]))}Z {near(p[1],p[2],8)}"
                prev=(g,p[1],p[2])
            if n:line+=f"\n   first point: {time.strftime('%H:%M',time.gmtime(ts+tr['trace'][0][0]))}Z alt={tr['trace'][0][3]}"
        except Exception as e:line+=" parse-fehler "+str(e)
    res.append(line);time.sleep(0.4)
open("probe_out.txt","w",encoding="utf-8").write("\n".join(res)+"\n")
print("\n".join(res)[:5000])
