// ================= Logik: was beide Ansichten gemeinsam haben =================
// Gebraucht von src/ansicht.js (Original) und src/gelb/gelb.js (gelbe Variante). N ist der Zustand der jeweiligen Ansicht.

// ---------- Kürzel und kurze Texte ----------
const NCODE={amsterdam:'AMS',wien:'VIE','london lgw':'LGW','london gatwick':'LGW','london ltn':'LTN','london luton':'LTN','london stn':'STN','london stansted':'STN','london lcy':'LCY','london city':'LCY','london lhr':'LHR','london heathrow':'LHR',eindhoven:'EIN',rotterdam:'RTM',manchester:'MAN',bristol:'BRS',birmingham:'BHX',edinburgh:'EDI',newcastle:'NCL',leeds:'LBA',liverpool:'LPL',glasgow:'GLA',belfast:'BFS',hamburg:'HAM','düsseldorf':'DUS',frankfurt:'FRA',berlin:'BER','münchen':'MUC','köln':'CGN',hannover:'HAJ','brüssel':'BRU',antwerpen:'ANR',dublin:'DUB',kopenhagen:'CPH',billund:'BLL',helsinki:'HEL',stockholm:'ARN','göteborg':'GOT',oslo:'OSL',warschau:'WAW','tel aviv':'TLV','zürich':'ZRH',genf:'GVA',palma:'PMI',mallorca:'PMI',paris:'CDG'};
const nCode=p=>NCODE[String(p||'').toLowerCase().trim()]||null;
const nKurz=p=>nCode(p)||String(p||'').slice(0,3).toUpperCase();
const nOrt=p=>String(p||'').replace(/\s+[A-Z]{3}$/,'');              // „London LGW“ → „London“
const NRAD='<svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3.2"/><path stroke-linejoin="round" d="M10.3 2.8h3.4l.5 2.6 1.7.7 2.2-1.5 2.4 2.4-1.5 2.2.7 1.7 2.6.5v3.4l-2.6.5-.7 1.7 1.5 2.2-2.4 2.4-2.2-1.5-1.7.7-.5 2.6h-3.4l-.5-2.6-1.7-.7-2.2 1.5-2.4-2.4 1.5-2.2-.7-1.7-2.6-.5v-3.4l2.6-.5.7-1.7L3.5 7l2.4-2.4 2.2 1.5 1.7-.7z" transform="translate(1.2 1.2) scale(.9)"/></svg>';
// Nur sichere Zuordnungen zeigen, lieber keinen Flieger als einen falschen. Kurz vor Innsbruck reicht die Schätzung:
// Wer mit passender Airline und Zeit ins Inntal fliegt, will auch hierher.
const nTreu=p=>!!p&&(sure(p)||p.d<70&&!p.ground);
const nP=f=>f&&f.p&&f.p.fl===f&&nTreu(f.p)?f.p:null;
const nAmZiel=f=>!!(f&&f.kind==='dep'&&f.p&&!f.p.ghost&&f.p.ground&&f.p.d>15&&nFrei(f));   // Abflug, der am Ziel schon am Boden steht
const nAus=f=>/annul|gestrichen|cancel/i.test(f.info||'');
const nVollP=c=>(Math.max(0,Math.min(1,(Date.now()-c.open)/(c.close-c.open)))*100).toFixed(1)+'%';   // wie viel vom Check-in ist vorbei?
const nMin=m=>m<1?'jetzt':m<59.5?`${Math.round(m)} min`:`${Math.floor(Math.round(m)/60)}:${String(Math.round(m)%60).padStart(2,'0')} h`;
const nBis=t=>Math.max(0,Math.ceil((t-Date.now())/60000));            // volle Minuten bis zu einem Zeitpunkt

// ---------- Wo ist der Flieger? Ort statt Kilometer ----------
// Orte im Inntal von West nach Ost (Name, Breite, Länge)
const NTAL=[['Landeck',47.140,10.565],['Imst',47.245,10.738],['Silz',47.267,10.931],['Telfs',47.307,11.072],['Zirl',47.273,11.241],['Hall',47.281,11.507],['Wattens',47.294,11.590],['Schwaz',47.346,11.710],['Jenbach',47.391,11.772],['Rattenberg',47.439,11.894],['Wörgl',47.489,12.067],['Kufstein',47.583,12.169]];
const nKmO=lon=>(lon-apt.lon)*Math.cos(apt.lat*R)*111.2;                // Kilometer östlich (+) bzw. westlich (−) von INN
function nImTal(la,lo,alt,breit=12){                                   // im Tal = höchstens 12 km neben der Linie Landeck–Kufstein und unter 5000 m
 if(alt!=null&&alt>5000)return false;
 const c=Math.cos(47.3*R)*111.2,P=NTAL.map(o=>[o[2]*c,o[1]*111.2]),x=lo*c,y=la*111.2;
 if(lo<10.5||lo>12.25)return false;
 for(let i=1;i<P.length;i++){const [ax,ay]=P[i-1],[bx,by]=P[i],l=(bx-ax)**2+(by-ay)**2,t=Math.max(0,Math.min(1,((x-ax)*(bx-ax)+(y-ay)*(by-ay))/l));if(Math.hypot(x-ax-t*(bx-ax),y-ay-t*(by-ay))<breit)return true}
 return false;
}
const nM=ft=>ft==null?null:ft*0.3048;
function nBei(la,lo){                                                  // Ort nur im Inntal, sonst „unterwegs“: andere Städte sind selbst Flugziele und verwirren
 if(dist(apt.lat,apt.lon,la,lo)<5)return 'über Innsbruck';
 let b=null,bd=16;if(nImTal(la,lo))for(const o of NTAL){const d=dist(o[1],o[2],la,lo);if(d<bd){bd=d;b=o[0]}}
 return b?'bei '+b:'unterwegs';
}
function nWo(p){
 if(p.ghost)return 'Signal weg seit '+hm(p.lastSeen||p.lostAt);
 if(p.ground)return p.d<8?'am Boden in Innsbruck':groundTxt(p).replace(/\s+[A-Z]{3}$/,'');
 return nBei(...livePos(p));
}
// Selbst beobachtete Landung – nur von heute: Gemerktes von gestern trägt dieselbe Flugnummer und Uhrzeit
// Endanflug: tief und auf Innsbruck zu. Reißt das Signal ab (meist auf den letzten 4 km), geht es mit dem letzten Tempo bis zur Bahn weiter.
// u = Anteil des Restwegs (1 → 0), at = Landezeit, da = ist unten. Alle Ansichten rechnen damit, deshalb zeigen sie dasselbe.
const PISTE=[[47.2588,11.3309],[47.2616,11.3570]];                        // Enden der Bahn 08 und 26
function nEnd(p){
 if(!data||p.ground||p.trk==null||!(p.d<8)||!(p.gs>60)||p.alt==null||nM(p.alt)>1400||p.vr>200||!p.fl||p.fl.kind==='dep'||Math.cos((bearing(p.lat,p.lon,apt.lat,apt.lon)-p.trk)*R)<=.8)return null;
 const now=Date.now(),z=PISTE[p.lon<apt.lon?0:1],d=Math.max(.3,dist(p.lat,p.lon,z[0],z[1])),v=p.gs*1.852/3600,alter=posAge(p),u=Math.max(0,1-alter*v/d),at=now+(d/v-alter)*1000;return{u,at,da:u<=.01,z};
}
function nEndPos(p){                                                    // Ort im Endanflug, nach dem Aufsetzen rollt er noch 1,5 km aus
 const e=nEnd(p);if(!e)return null;if(!e.da)return[e.z[0]+(p.lat-e.z[0])*e.u,e.z[1]+(p.lon-e.z[1])*e.u];
 const a=e.z,b=e.z===PISTE[0]?PISTE[1]:PISTE[0],r=.12+.66*Math.min(1,(Date.now()-e.at)/30000);return[a[0]+(b[0]-a[0])*r,a[1]+(b[1]-a[1])*r];
}
// ---------- Die Zuordnung kommt fertig vom Server ----------
// Er weiß, welches Flugzeug welchen Flug fliegt und wann es gelandet oder gestartet ist. Hier wird nur angezeigt und nichts gemerkt, deshalb zeigen alle Geräte dasselbe.
function zuSetzen(){
 const b=data&&data.board;if(!b)return;const gilt=ZU&&ZU.day===b.day&&Date.now()-ZU.at<5*60000,by=new Map(planes.map(p=>[p.hex,p]));   // ohne frische Zuordnung lieber keine
 for(const f of b.arrivals)f.kind='arr';for(const f of b.departures)f.kind='dep';
 for(const f of [...b.arrivals,...b.departures]){f.p=null;f.zu=null;f.an=null}if(!gilt)return;
 for(const f of [...b.arrivals,...b.departures]){
  const id=fid(f),z=f.zu=ZU.f[id]||null;if(f.kind==='dep'&&ZU.u&&ZU.u[id])f.an=findFlight(ZU.u[id]);   // an = die Ankunft, mit der das Flugzeug für diesen Abflug kommt
  if(!z||!z.hex||ZU.p[z.hex]!==id)continue;let p=by.get(z.hex);
  if(!p){                                                               // gerade kein Signal: letzte bekannte Stelle blass zeigen, höchstens 15 Minuten
   const t=ZUR.find(t=>t.hex===z.hex);if(!t||data.generated-t.at>15*60||z.land||f.kind==='dep'&&!(z.weg&&t.at>z.weg-180))continue;   // vor dem Start ist die letzte Stelle noch die vom Herflug
   p={...t,d:dist(t.lat,t.lon,apt.lat,apt.lon),seen:Math.round(data.generated-t.at),ghost:true,lostAt:t.at,lastSeen:t.at,genAt:t.at,c:{k:f.kind}};delete p.tr;planes.push(p);
  }
  if(f.kind==='dep'&&z.ziel){const l=!p.ground&&placeLL(f.place);p.ghost=false;if(!p.ground)Object.assign(p,{ground:true,alt:0,gs:0,vr:0});if(l){p.lat=l[0];p.lon=l[1];p.d=dist(l[0],l[1],apt.lat,apt.lon)}}   // am Ziel gelandet: steht dort, auch wenn das Signal kurz vorher abgerissen ist
  // Eben gelandet: Der Server gibt das Flugzeug gleich dem Rückflug. Seine letzte Position stammt aber noch vom Anflug oder vom Ausrollen und gehört zur Ankunft, sonst sähe es nach einem Start aus
  const h=f.kind==='dep'&&!z.weg&&b.arrivals.find(a=>a.zu&&a.zu.hex===z.hex&&a.zu.land),g=h&&data.generated-(p.seen||0)<h.zu.land+480?h:f;
  g.p=p;p.fl=g;p.c={k:g.kind};
 }
}
// Minuten bis zur Landung. Auf dem letzten Stück aus Entfernung und Tempo: dort ist das genauer als jede Tafelzeit.
function nEta(p){
 const q=nEnd(p);if(q)return Math.max(0,(q.at-Date.now())/60000);const e=arrEta(p);if(e==null||p.trk==null||!(p.gs>60)||p.d>30)return e;
 const [la,lo]=livePos(p),d=dist(la,lo,apt.lat,apt.lon),hin=Math.cos((bearing(la,lo,apt.lat,apt.lon)-p.trk)*R),m=d/(Math.min(p.gs,200)*1.852/60);
 return hin>.85&&m<5?m:e;
}
const nGel=a=>{const t=a.zu&&a.zu.land?a.zu.land*1000:0;return t&&t<=Date.now()&&Math.abs(t-fTime(a))<3*3600e3?t:0};   // Landezeit laut Server
// Ankunft, immer mit einer Zeit: „landet 17:07“. Ändert sich etwas, steht einfach die neue Zeit da.
// {zeit, t: Text, wo: Ort, lauf: ist unterwegs (farbig), da: gelandet, m: Minuten, p: Flugzeug}
function nAnk(a){
 if(!a)return null;
 const land=/gelandet\s*(\d{1,2}:\d{2})?/i.exec(a.info||''),P=nP(a),p=P&&!P.ghost?P:null,luft=p&&!p.ground,now=Date.now();
 const mit=(o,zeit)=>({zeit,t:(o.da?'gelandet ':'landet ')+hmMs(zeit),wo:'',lauf:false,p:P,m:o.da?null:Math.max(0,(zeit-now)/60000),spaet:!o.da&&!o.lauf&&nSpaet(a),...o});
 const en=luft&&nEnd(p),gel=land&&land[1]?tOf(land[1]):nGel(a);
 if(en&&en.da)return mit({da:true},gel||en.at);                          // Signal kurz vor der Bahn weg: er ist unten, überall gleich angezeigt
 if(luft&&p.d>5&&!((land||gel)&&posAge(p)>40)){const e=nEta(p);return mit({wo:nWo(p),lauf:true},e==null?fTime(a):now+Math.max(0,e)*60000)}
 if(land||nGel(a))return mit({da:true},gel||fTime(a));
 if(luft)return mit({t:'landet gerade',lauf:true,m:0},now);
 if(nAus(a))return{zeit:fTime(a),t:'gestrichen',wo:'',lauf:false,aus:true,p:null,m:null};
 const T=fTime(a),s=PT[fid(a)],spaet=T<now-60000;
 if(p)return mit({wo:nWo(p),lauf:p.gs>3,...(spaet?{t:'noch nicht da',m:null}:{})},T);
 if(s&&s[0]*1000<now)return mit({wo:'in '+nOrt(a.place)+' gestartet',lauf:true,...(spaet?{t:'landet gleich',m:0}:{})},T);
 if(P)return mit({wo:nWo(P),...(spaet?{t:'noch nicht da',m:null}:{})},T);
 return mit(spaet?{t:'noch nicht da',m:null}:{},T);
}
// Abflug ist weg: laut Tafel oder weil sein Flieger schon in der Luft ist (die Tafel hinkt ein paar Minuten nach)
const nFrei=f=>/gestar ?tet|abgeflogen/i.test(f.info||'')||!!(f.kind==='dep'&&f.zu&&f.zu.weg)||!!(f.kind==='dep'&&nP(f)&&!f.p.ghost&&!f.p.ground&&f.p.gs>80);
// Was macht der Flieger gerade? Steigflug, unterwegs, Sinkflug, Landeanflug, gelandet: für beide Richtungen gleich gerechnet
function nPhase(f){
 const p=f&&nP(f),dep=f&&f.kind==='dep';if(!p||p.ghost||dep&&!nFrei(f))return null;
 if(p.ground)return nAmZiel(f)?{t:'gelandet '+hmMs(f.zu&&f.zu.ziel?f.zu.ziel*1000:Date.now()),da:true}:!dep&&p.d>15?{t:p.gs>45?'startet':p.gs>3?'rollt zum Start':'noch am Boden'}:null;
 if(!dep&&nAnk(f).da)return null;                                        // steht schon als gelandet da, auch wenn das letzte Signal noch aus der Luft ist
 const l=placeLL(f.place),dl=l?dist(p.lat,p.lon,l[0],l[1]):null,hin=dep?dl:p.d,her=dep?p.d:dl,vr=p.vr||0;
 if(hin!=null&&hin<45&&nM(p.alt)<3800&&vr<300&&(her==null||her>hin))return{t:'im Landeanflug'};
 if(vr<-300&&(hin==null||hin<450))return{t:'im Sinkflug'};
 if(vr>300&&(her==null||her<350))return{t:'im Steigflug'};
 return{t:'unterwegs'};
}
const nSicht=f=>{const p=nP(f);return !!p&&!p.ghost&&p.lat!=null};   // gerade am Radar zu sehen
// Der Flieger zu einem Abflug, nur wenn es sicher derselbe ist. Ist der Abflug schon weg, kann es nicht der sein, der erst später landet.
const nPaar=f=>{const a=f&&f.an;return a&&!(nFrei(f)&&!/gelandet/i.test(a.info||'')&&fTime(a)>fTime(f))?a:null};
const nAbT=f=>(nFrei(f)?'weg ':'Abflug ')+hmMs(fTime(f));
const nNeu=f=>Math.abs(fTime(f)-tOf(f.time))>=60000&&TIME_RE.test(f.info||'')&&!/gestar ?tet|abgeflogen|gelandet/i.test(f.info);   // andere Zeit als geplant
const nSpaet=f=>!!f&&(/verspätet|delayed/i.test(f.info||'')||f.kind==='dep'&&nNeu(f)&&fTime(f)-tOf(f.time)>=5*60000);   // steht so auf der Flugtafel, oder die neue Abflugzeit ist später
const nMeld=f=>(f.info||'').replace(/gestar tet/i,'gestartet').replace(/zur passkontrolle/i,'zur Passkontrolle').replace(nNeu(f)?TIME_RE:'','').trim();   // Meldung des Flughafens; eine neue Zeit steht vorne, nicht hier
const nZeitT=f=>nNeu(f)&&!nAus(f)?`${hmMs(fTime(f))}<s>${esc(f.time)}</s>`:hmMs(tOf(f.time));   // Zeit einer Zeile auf der Flugtafel: die neue groß, die alte klein durchgestrichen
const nAltNeu=(alt,neu)=>`${alt!==neu?`<s>${esc(alt)}</s> `:''}${neu}`,nAbf=f=>'Abflug '+nAltNeu(nNeu(f)?f.time:hmMs(fTime(f)),hmMs(fTime(f)));   // alte Zeit durchgestrichen, daneben die neue; „verspätet“ steht immer für sich
const nOhne=w=>!w.da&&!w.aus&&!w.p&&w.m!=null&&w.m<120;                // landet bald, aber noch kein Flieger zugeordnet
const nEng=(f,w)=>w&&!w.da&&!w.aus&&fTime(f)-w.zeit<25*60000;           // Flieger landet so spät, dass sich der Abflug kaum ausgeht

// ---------- Check-in: was ist offen, was kommt ----------
function nSet(id,h){if(N.html[id]===h)return;N.html[id]=h;const e=$('#'+id),y=e.scrollTop;e.innerHTML=h;e.scrollTop=y}
const nZu=x=>nAus(x.f)||nFrei(x.f)||x.c.s==='done';
function nStand(){
 const L=deps().map(f=>({f,c:ciOf(f),a:nPaar(f)})),off=L.filter(x=>!nZu(x)&&x.c.s!=='todo').sort((a,b)=>a.c.close-b.c.close),bald=L.filter(x=>!nZu(x)&&x.c.s==='todo').sort((a,b)=>a.c.open-b.c.open);
 const an=((data.board||{}).arrivals||[]).map(a=>({a,w:nAnk(a)})).filter(x=>!x.w.da&&!x.w.aus&&x.w.m!=null).sort((x,y)=>x.w.zeit-y.w.zeit);
 const jetzt=Date.now(),halt=off.length<=3?5:off.length<=5?3:off.length<=8?2:1,eben=L.filter(x=>!nAus(x.f)&&!nFrei(x.f)&&x.c.s==='done'&&jetzt-x.c.close<halt*60000).sort((a,b)=>a.c.close-b.c.close);   // gerade geschlossen: bleibt noch kurz stehen, je mehr offen ist, desto kürzer
 return{L,off,bald,an,eben};
}
// Lücken, in denen kein Check-in offen ist (ab 20 Minuten)
function nLuecken(L){
 const I=L.filter(x=>!nAus(x.f)).map(x=>[x.c.open,x.c.close]).sort((a,b)=>a[0]-b[0]),G=[];let e=null;
 for(const [a,b] of I){if(e!=null&&a-e>=20*60000)G.push([e,a]);e=Math.max(e??0,b)}
 return G;
}
// Wie viele Check-ins sind wann gleichzeitig offen? Stufen {a: von, b: bis, n: Anzahl}, auch die leeren dazwischen
function nStufen(L){
 L=L.filter(x=>!nAus(x.f));const K=[...new Set(L.flatMap(x=>[x.c.open,x.c.close]))].sort((p,q)=>p-q),S=[];
 for(let i=1;i<K.length;i++){const m=(K[i-1]+K[i])/2,n=L.filter(x=>x.c.open<=m&&x.c.close>m).length,v=S[S.length-1];if(v&&v.n===n)v.b=K[i];else S.push({a:K[i-1],b:K[i],n})}
 return S;
}
function nUhr(){const B=data&&data.board;if(!data)return '';const alt=Date.now()/1000-(B&&B.fetched||data.generated);return alt>1500&&new Date().getHours()>=5?'Stand '+hm(B&&B.fetched||data.generated):hmMs(Date.now())}
const nGestern=()=>{const d=data&&data.board&&data.board.day;return !!d&&d<viennaDay()};   // Flugtafel noch vom Vortag
// Der passende Flieger in zwei, drei Wörtern, für enge Zeilen und die Tafel
function nKommt(a,w){
 if(!w)return '';if(w.aus)return 'Flieger gestrichen';if(w.da)return 'Flieger da';if(w.spaet)return 'verspätet '+hmMs(w.zeit);const p=nPhase(a);
 return p&&p.t==='im Landeanflug'?p.t:/^landet \d/.test(w.t)?'landet '+hmMs(w.zeit):w.t;
}

// ---------- Radar: das Inntal von der Seite (links Westen, rechts Osten) ----------
// ---------- Inntal von der Seite, lebendig ----------
// Alles bleibt stehen und wird nur bewegt: nTal() plant alle 2 s (wer ist da, wohin mit der Schrift), tBild() zeichnet jedes Bild dazwischen.
// Ist kein Flieger da, steht das Bild still und nennt den nächsten Flug.
const RUHIG=matchMedia('(prefers-reduced-motion:reduce)');
const TPL='M24 .9C22.4-1.9 18.6-3.6 14-3.6L-13-3.6L-20.4-12.6L-24.6-12.6L-21.4-3.2L-25.6-2.2C-21 .8-15.6 3.4-10 3.4L15 3.4C19.4 3.4 23 2.8 24 .9Z',TFL='M5.6 1L-9.4 6.6L-13 6.6L-4.6.6Z',TTW='M7.6 3.2L1 3.2L-.4 4.4L-.4 6L1 7L7 7Q8.6 5.2 7.6 3.2Z',TLW='M-17.6-2.6L-25-5L-27.2-5L-23.4-1.8Z';
const NACH=60000;                                                       // so lange steht „Gelandet“ noch im Bild, dann geht es zurück auf die Karte
const ALT=120;                                                          // Positionen von früher zählen nicht, etwa wenn die App lange zu war
const T={F:new Map(),sp:64,top:4200,W:0,H:0,el:null,raf:0,last:0,demo:0};
const TVOR=['Telfs','Schwaz','Imst','Kufstein','Hall','Zirl','Landeck','Rattenberg','Wattens','Jenbach','Wörgl','Silz'];
const tX=k=>T.W/2+Math.sign(k)*(Math.abs(k)/T.sp)**T.ex*T.half,tY=m=>Math.max(T.ob,T.fl-(Math.max(581,m)-581)/(T.top-581)*(T.fl-T.ob-10));
const nZahl=n=>String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g,'\u202f');
function tDemo(t){                                                      // Vorführung im Zeitraffer: eine Landung, danach ein Start
 const L=[],u=Math.min(1,t/34),km=62*(1-u)**1.12;
 if(t<44)L.push({hex:'demo1',k:'arr',name:'LGW U2 8693',zeit:Date.now(),km:t<34?km:0,m:t<34?Math.min(4000,581+km*56):581,gs:t<34?138+150*Math.min(1,km/45):60,vr:-900,ost:false,eta:km/5.4,boden:t>=34});
 if(t>46&&t<76){const s=t-49,k=s<0?0:-62*(s/27)**1.35;L.push({hex:'demo2',k:'dep',name:'AMS HV 6602',km:k,m:s<0?581:581+Math.min(3900,s*150),gs:s<0?60+30*(s+3):150+Math.max(0,s)*7,vr:s<0?0:2400,ost:false,boden:s<0,roll:s<0})}
 return t>=78?null:L;
}
function tJetzt(){                                                      // wer ist gerade im Bild
 if(T.demo){const L=tDemo((performance.now()-T.demo)/1000);if(L)return L;T.demo=0}
 const now=Date.now(),L=[];
 for(const p of planes){
  const k=kindOf(p);const S=nSteig(p);if(k==='oth'||p.ghost||posAge(p)>(S||k==='dep'&&p.ground?200:ALT))continue;
  const f=T.F.get(p.hex),name=nKurz(p.fl.place)+' '+p.fl.flights[0];
  if(p.ground){
   if(!(p.d<8))continue;
   if(k==='dep'){if(p.gs>2||/gate geschl/i.test(p.fl.info||''))L.push({hex:p.hex,p,k,name,km:0,m:581,gs:p.gs,vr:0,ost:f?f.ost:p.trk==null||Math.sin(p.trk*R)>=0,boden:true,roll:true})}
   else{const w=nAnk(p.fl),z=w&&w.da?w.zeit:null;if(f&&(!f.land||now-f.landT<NACH)||z&&now-z<NACH&&now>=z)L.push({hex:p.hex,p,k,name,km:0,m:581,gs:p.gs||0,vr:0,ost:f?f.ost:false,boden:true,zeit:z||now})}
   continue;
  }
  if(p.alt==null)continue;
  const e=k==='arr'&&nEnd(p),w=k==='arr'&&!e?nAnk(p.fl):null;
  if(w&&w.da){if(now-w.zeit<NACH&&now>=w.zeit)L.push({hex:p.hex,p,k,name,km:0,m:581,gs:0,vr:0,ost:f?f.ost:false,boden:true,zeit:w.zeit});continue}   // unten, das letzte Signal war noch in der Luft
  if(e){if(e.da&&now-e.at>NACH)continue;const km=nKmO(p.lon)*e.u;L.push({hex:p.hex,p,k,name,km,m:581+(nM(p.alt)-581)*e.u,gs:p.gs,vr:p.vr,ost:nKmO(p.lon)<0,eta:Math.max(0,(e.at-now)/60000),boden:e.da,...(e.da?{zeit:e.at}:{})});continue}
  const [la,lo]=livePos(p),dt=Math.min(25,posAge(p)),m=Math.max(590,nM(S?S.alt:p.alt+(p.vr||0)/60*dt));if(!nImTal(la,lo,nM(p.alt)))continue;
  const km=nKmO(lo),quer=S||p.trk==null||Math.abs(Math.sin(p.trk*R))<.5;
  L.push({hex:p.hex,p,k,name,km,m,gs:p.gs,vr:p.vr,ost:quer?(k==='arr')!==(km>0):Math.sin(p.trk*R)>=0,eta:k==='arr'?nEta(p):null});
 }
 for(const a of data&&data.board&&data.board.arrivals||[]){              // eben gelandet, sein Signal ist schon weg
  const w=nAnk(a),h=a.zu&&a.zu.hex;if(!w||!w.da||!h||now-w.zeit>=NACH||now<w.zeit||L.some(q=>q.hex===h))continue;
  const f=T.F.get(h);L.push({hex:h,p:null,k:'arr',name:nKurz(a.place)+' '+a.flights[0],km:0,m:581,gs:0,vr:0,ost:f?f.ost:false,boden:true,zeit:w.zeit});
 }
 return L;
}
const tE=(n,a,h)=>{const e=document.createElementNS('http://www.w3.org/2000/svg',n);for(const k in a)e.setAttribute(k,a[k]);if(h!=null)e.innerHTML=h;return e};
function tNeu(f){                                                       // die Teile eines Fliegers, einmal angelegt
 const c=f.k==='arr'?'var(--arr)':'var(--dep)',id='tl'+f.hex;
 f.g=tE('g',{class:'tf '+f.k});
 f.g.innerHTML=`<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${c}" stop-opacity="0"/><stop offset=".35" stop-color="${c}" stop-opacity=".45"/><stop offset="1" stop-color="${c}" stop-opacity=".95"/></linearGradient></defs><path class="sp" fill="none" stroke="url(#${id})" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/><path class="ziel" fill="none" stroke="${c}" stroke-width="2" stroke-dasharray="2 7" stroke-linecap="round"/><line class="lot" stroke="${c}" stroke-width="1.5" stroke-dasharray="1 4" stroke-linecap="round"/><circle class="fuss" r="3.5" fill="${c}"/><g class="lauf">${Array.from({length:9},(_,i)=>`<circle r="2.8" fill="${c}" style="animation-delay:${(i*.09).toFixed(2)}s"/>`).join('')}</g>
<g class="fz" data-hex="${esc(f.hex)}"><path class="licht" d="M23 1.4L104 -11L104 26Z" fill="url(#tL${f.k})"/><g class="rad" stroke="${c}" stroke-width="1.6" fill="${c}"><path d="M15.5 3L16 8M-3.6 4L-3.6 8.4" fill="none"/><circle cx="16" cy="8.6" r="1.7" stroke="none"/><circle cx="-3.6" cy="9" r="2" stroke="none"/></g><path d="${TLW}" fill="${c}"/><path d="${TPL}" fill="${c}"/><path d="${TTW}" fill="${c}" stroke="var(--bg)" stroke-width=".9"/><path d="${TFL}" fill="${c}" stroke="var(--bg)" stroke-width=".9"/><path d="M19.6-1.5L16.4-1.5" stroke="var(--bg)" stroke-width="1.3" stroke-linecap="round"/><circle class="blitz" cx="-23.2" cy="-13.6" r="2.1"/><circle class="blitz b2" cx="-12" cy="7.4" r="1.7"/><circle r="30" fill="transparent"/></g>
<g class="tx"><rect class="lb" x="-8" y="-26" height="70"/><text class="z t1" font-size="${T.eng?24:30}" font-weight="700" fill="${c}" stroke="var(--bg)" stroke-width="5" paint-order="stroke"></text><text class="t2" y="19" font-size="16" fill="var(--ink)" stroke="var(--bg)" stroke-width="4" paint-order="stroke"></text><text class="t3" y="36" font-size="14" fill="var(--mute)" stroke="var(--bg)" stroke-width="4" paint-order="stroke"></text></g>`;
 for(const k of['sp','ziel','lot','fuss','lauf','fz','licht','rad','tx','lb','t1','t2','t3'])f['$'+k]=f.g.querySelector('.'+k);
 f.$lg=f.g.querySelector('linearGradient');f.$li=[...f.$lauf.children];
 T.$F.append(f.g);
}
function tWelle(k){                                                     // Aufsetzen oder Abheben: Lichtkante läuft die Bahn entlang, INN leuchtet kurz
 if(RUHIG.matches)return;
 const c=k==='arr'?'var(--arr)':'var(--dep)',g=tE('g',{class:'twe',transform:`translate(${T.W/2} ${T.fl})`},`<rect class="w1" x="-150" y="-2" width="300" height="4" fill="${c}"/><rect class="w2" x="-22" y="0" width="44" height="25" fill="${c}"/><path class="w3" d="M-60 0A60 60 0 0 1 60 0" fill="none" stroke="${c}" stroke-width="2" vector-effect="non-scaling-stroke"/>`);
 T.$W.append(g);setTimeout(()=>g.remove(),2600);
}
function nTal(){
 const el=$('#nTal'),breit=N.form==='breit',W=Math.round(el.clientWidth-(N.form==='schmal'?0:breit?40:56));if(W<200)return;
 const eng=W<600,H=N.beide?Math.round(Math.max(130,Math.min(N.radH-190,N.talH?N.talH*innerHeight/N.z:Math.max(180,Math.min(300,N.radH*.42))))):N.form==='schmal'?(N.pfad&&tJetzt().length>1?360:264):Math.max(150,Math.min(460,N.radH-(breit?20:80)));
 if(!T.el||T.el.parentElement!==el||T.W!==W||T.H!==H){
  T.W=W;T.H=H;T.fl=H-34;T.ob=breit&&!N.beide?70:30;T.eng=eng;T.half=W/2-(eng?10:24);T.ex=eng?.75:1;T.big=eng?1.05:Math.max(1.2,Math.min(1.7,H/165));
  T.el=tE('svg',{role:'img',viewBox:`0 0 ${W} ${H}`});
  T.el.innerHTML=`<defs>${['arr','dep'].map(k=>`<linearGradient id="tL${k}" x1="0" x2="1"><stop offset="0" stop-color="var(--li${k})" stop-opacity=".5"/><stop offset="1" stop-color="var(--li${k})" stop-opacity="0"/></linearGradient>`).join('')}<clipPath id="tOben"><rect width="${W}" height="${T.fl}"/></clipPath></defs>
<g class="wel" clip-path="url(#tOben)">${[0,1,2].map(i=>`<circle cx="${W/2}" cy="${T.fl}" r="${Math.round(W/2)}" fill="none" stroke="var(--mute)" stroke-width="1.5" vector-effect="non-scaling-stroke" style="transform-origin:${W/2}px ${T.fl}px;animation-delay:${-i*2.6}s"/>`).join('')}</g>
<g class="orte">${NTAL.map(o=>`<g data-o="${o[0]}"><line y2="6" stroke="var(--ink)" stroke-width="2"/><text y="23" text-anchor="middle" font-size="15" fill="var(--ink)">${o[0]}</text></g>`).join('')}</g>
<line x2="${W}" y1="${T.fl}" y2="${T.fl}" stroke="var(--ink)" stroke-width="2"/><rect x="${W/2-22}" y="${T.fl}" width="44" height="25" fill="var(--ink)"/><g class="wv"></g><text x="${W/2}" y="${T.fl+18}" text-anchor="middle" font-size="16" font-weight="700" fill="var(--bg)">INN</text><g class="tfs"></g>
<g class="frei" text-anchor="middle"><g class="wart" fill="var(--dep)" transform="translate(${W/2} ${(T.fl-10.6*T.big).toFixed(1)}) scale(${T.big})" display="none"><path d="M15.5 3L16 8M-3.6 4L-3.6 8.4" stroke="var(--dep)" stroke-width="1.6" fill="none"/><circle cx="16" cy="8.6" r="1.7"/><circle cx="-3.6" cy="9" r="2"/><path d="${TLW}"/><path d="${TPL}"/><path d="${TTW}" stroke="var(--bg)" stroke-width=".9"/><path d="${TFL}" stroke="var(--bg)" stroke-width=".9"/><path d="M19.6-1.5L16.4-1.5" stroke="var(--bg)" stroke-width="1.3" stroke-linecap="round"/></g><text class="f1" x="${W/2}" y="${Math.round(T.fl/2-8+(H<200?6:0))}" font-size="16" fill="var(--mute)" stroke="var(--bg)" stroke-width="6" paint-order="stroke"></text><text class="z f2" x="${W/2}" y="${Math.round(T.fl/2+22+(H<200?6:0))}" font-size="${eng?22:30}" font-weight="700" fill="var(--ink)" stroke="var(--bg)" stroke-width="6" paint-order="stroke"></text><text class="f3" x="${W/2}" y="${Math.round(T.fl/2+48+(H<200?6:0))}" font-size="${eng?14:16}" fill="var(--mute)" stroke="var(--bg)" stroke-width="6" paint-order="stroke"></text></g><text class="dem" x="${N.form==='schmal'?20:breit?W:0}" y="${breit?18:14}" ${breit?'text-anchor="end"':''} font-size="14" fill="var(--mute)"></text>`;
  el.replaceChildren(T.el);T.$O=[...T.el.querySelectorAll('.orte>g')];T.$F=T.el.querySelector('.tfs');T.$W=T.el.querySelector('.wv');T.$f1=T.el.querySelector('.f1');T.$f2=T.el.querySelector('.f2');T.$wa=T.el.querySelector('.wart');T.$f3=T.el.querySelector('.f3');T.$d=T.el.querySelector('.dem');T.ort='';
  for(const f of T.F.values())tNeu(f);
 }
 T.zu=0;tPlan();
 if(RUHIG.matches){for(const f of T.F.values())f.dx=null;tBild(performance.now(),true)}else if(T.F.size&&!T.raf){T.last=performance.now();T.raf=requestAnimationFrame(tBild)}else if(!T.F.size)tOrte();
}
function tPlan(){
 const now=Date.now(),L=tJetzt(),da=new Set(L.map(q=>q.hex));
 for(const q of L){
  let f=T.F.get(q.hex);
  if(!f){f={hex:q.hex,k:q.k,name:q.name,km:q.km,m:q.m,gs:q.gs||0,nei:0,ost:q.ost,an:now,roll:q.roll};if(q.k==='dep'&&!q.boden&&Math.abs(q.km)<9&&q.m<2200){f.km=0;f.m=581;f.boden=true}T.F.set(q.hex,f);tNeu(f)}
  // Einmal gelandet bleibt gelandet. Nur eine Position von nach der Landung hebt ihn wieder hoch (Durchstarten)
  if(f.land&&!q.boden&&!T.demo){if(!q.p||now-posAge(q.p)*1000<f.landT+15000){f.weg=0;continue}f.land=f.landT=f.zeit=0;f.g.classList.remove('da')}
  f.q=q;f.weg=0;
  if(q.zeit&&f.k==='arr'&&q.boden)f.zeit=q.zeit;
  const tr=q.p?(TRAIL.get(q.p.hex)||[]).filter(t=>t[3]!=null&&t[3]>0&&nImTal(t[0],t[1],nM(t[3]))).map(t=>[nKmO(t[1]),nM(t[3])]):f.tr||[];
  f.tr=q.p?(q.k==='arr'?tr.slice(-16):tr):tr;
 }
 for(const f of T.F.values())if(!da.has(f.hex)){
  // Signal knapp vor der Bahn weg = gelandet (tief im Tal reißt es oft ab); sonst ist er aus dem Bild geflogen
  if(f.k==='arr'&&!f.q.boden&&!f.land&&Math.abs(f.km)<8&&f.m<1400)f.q={...f.q,km:0,m:581,gs:0,boden:true,p:null};
  if(!f.weg&&(!f.land||now-f.landT>(f.q.p===undefined?9000:NACH)))f.weg=now;
  if(f.weg&&now-f.weg>900){f.g.remove();T.F.delete(f.hex)}else if(f.weg)f.g.classList.add('weg');
 }
 // Kamera: sind alle Flieger nah bei Innsbruck, rückt das Bild heran
 const K=[...T.F.values()].filter(f=>!f.weg),nah=K.length&&K.every(f=>Math.abs(f.q.km)<=(T.nah?25:20)&&f.q.m<(T.nah?2700:2400));T.nah=nah;T.spZ=nah?26:64;T.topZ=nah?2700:4200;
 T.el.classList.toggle('leer',!T.F.size);
 T.el.setAttribute('aria-label','Inntal von der Seite, links Westen, rechts Osten'+K.map(f=>'. '+f.name+(f.q.p&&!f.q.boden?' '+nBei(...livePos(f.q.p)):'')).join(''));
 const d=T.demo?'Vorführung im Zeitraffer':'';if(T.$d.textContent!==d)T.$d.textContent=d;
 if(!T.F.size){
  const b=data&&data.board||{},A=(b.arrivals||[]).map(a=>({a,w:nAnk(a)})).filter(x=>!x.w.da&&!x.w.aus&&x.w.m!=null&&x.w.zeit>now-60000).sort((x,y)=>x.w.zeit-y.w.zeit)[0],
   // Ein verspäteter Abflug steht noch da und kommt als Nächster dran; ist sein Flieger noch gar nicht gelandet, zählt erst die Landung
   zD=f=>{const a=nPaar(f),w=a&&nAnk(a);return Math.max(now,fTime(f),w&&!w.da?w.zeit+25*60000:0)},D=(b.departures||[]).filter(f=>!nFrei(f)&&!nAus(f)&&fTime(f)>now-3*3600e3).map(f=>({f,z:zD(f)})).sort((x,y)=>x.z-y.z||fTime(x.f)-fTime(y.f))[0];
  const ank=A&&(!D||A.w.zeit<=D.z),f=ank?A.a:D&&D.f,z=f&&(ank?A.w.zeit:D.z),m=z&&(z-now)/60000,spaet=!!f&&!ank&&m<1&&tOf(f.time)<now-60000,s=f?`${nKurz(f.place)} ${f.flights[0]} ${ank?'landet':'startet'} ${spaet?(/gate geschl|letzter aufruf/i.test(f.info||'')||now-tOf(f.time)<20*60000?'gleich':'verspätet'):m<6?m<1?'jetzt':'in '+nMin(m):'um '+hmMs(z)}`:'';
  // Sein Flugzeug ist gelandet und noch nicht weg: es steht hier, auch wenn es am Boden kein Signal sendet
  const da=hierSteht(),hier=da.length>0,h3=da.length?'Hier stehen: '.replace('stehen',da.length>1?'stehen':'steht')+da.slice(0,T.eng?3:5).map(f=>nKurz(f.place)+' '+f.flights[0]).join(', ')+(da.length>(T.eng?3:5)?' …':''):'';if(T.$f3.textContent!==h3)T.$f3.textContent=h3;const wd=hier?'':'none';if(T.$wa.getAttribute('display')!==wd)hier?T.$wa.removeAttribute('display'):T.$wa.setAttribute('display','none');
  const a=!f?'Gerade kein Flieger im Inntal':spaet?`Sollte schon um ${esc(f.time)} starten:`:'Gerade kein Flieger im Inntal. Als Nächstes:';if(T.$f1.textContent!==a)T.$f1.textContent=a;if(T.$f2.textContent!==s)T.$f2.textContent=s;
 }
 tSchrift();
}
function tSchrift(){                                                    // Schrift dorthin, wo Platz ist; bleibt möglichst auf ihrer Seite
 const BX=[[T.W/2-26,T.fl-2,T.W/2+26,T.fl+26]];if(N.form==='breit')BX.push([0,0,130,44],[T.W-430,0,T.W,48]);
 if(T.demo)BX.push(N.form==='breit'?[T.W-190,0,T.W,24]:[0,0,190,20]);
 const P=[...T.F.values()].filter(f=>!f.weg);for(const f of P)f.zx=tX(f.km),f.zy=Math.min(tY(f.m),T.fl-11*T.big);
 for(const f of P)BX.push([f.zx-26*T.big,f.zy-13*T.big,f.zx+26*T.big,f.zy+9*T.big]);
 const kasten=N.pfad==='gelb/',weit=(r,p)=>Math.hypot(Math.max(r[0]-p.zx,0,p.zx-r[2]),Math.max(r[1]-p.zy,0,p.zy-r[3])),LN=[];for(const f of P){                                         // Spur, Weg voraus und Lichtkegel möglichst nicht überschreiben
  const s=f.ost?1:-1,S=f.land||f.boden?[]:[...(f.k==='dep'?[[T.W/2,T.fl]]:[]),...(f.tr||[]).filter(([a])=>(f.k==='arr')===(Math.abs(a)>Math.abs(f.km))).map(([a,b])=>[tX(a),tY(b)]),[f.zx,f.zy]];
  for(let i=1;i<S.length;i++){const [a,b]=S[i-1],[c,d]=S[i],n=Math.max(1,Math.min(40,Math.ceil(Math.hypot(c-a,d-b)/12)));for(let k=0;k<n;k++)LN.push([a+(c-a)*k/n,b+(d-b)*k/n])}   // die ganze Linie, nicht nur ihre Punkte: im Funkloch liegen die weit auseinander
  if(f.k==='arr'&&!f.land)for(let i=1;i<14;i++)LN.push([tX(f.km*(1-i/14)),tY(f.m+(581-f.m)*i/14)]);else if(f.k==='dep'&&!f.boden)for(let i=1;i<6;i++)LN.push([f.zx+s*(30+i*16),f.zy-6*i]);
  if(T.fl-f.zy>34&&!f.land)for(let y=f.zy+16;y<T.fl-6;y+=14)LN.push([f.zx,y]);
  if(f.m<3000&&!f.land)for(let i=1;i<6;i++)LN.push([f.zx+s*(26+i*14)*T.big,f.zy+i*2]);
 }
 for(const f of P){
  tText(f);const w=Math.max(f.$t1.getComputedTextLength(),f.$t2.getComputedTextLength(),f.$t3.getComputedTextLength())+2,o=26*T.big+8,vor=f.ost?1:-1;
  const h0=-14*T.big-44,C=(f.k==='arr'?[[0,h0,'m'],[-vor,32],[vor,h0],[-vor,h0],[vor,46],[0,9*T.big+32,'m'],[1.2*vor,30-f.zy],[2.6*vor,h0+14],[2.6*vor,46]]:[[0,h0,'m'],[vor,38],[-vor,h0],[vor,h0],[-vor,60],[0,9*T.big+32,'m'],[-2.2*vor,h0],[-2.2*vor,30]]).map(([s,y,m],i)=>({i,x:m?-w/2:s>0?o*Math.abs(s):-o*Math.abs(s)-w,y}));
  const frei=c=>{const x=f.zx+c.x,y=f.zy+c.y,r=[x,y-24,x+w,y+(f.$t3.textContent?40:23)];return r[0]>(kasten?10:4)&&r[2]<T.W-(kasten?10:4)&&r[1]>2&&r[3]<T.fl-1&&!BX.some(b=>!(r[2]<b[0]||r[0]>b[2]||r[3]<b[1]||r[1]>b[3]))&&r};
  const F=C.map(c=>({c,r:frei(c)})).filter(q=>q.r);for(const q of F)q.n=LN.filter(([a,b])=>a>q.r[0]-4&&a<q.r[2]+4&&b>q.r[1]&&b<q.r[3]).length+Math.max(0,Math.abs(q.c.y)-85)/20+(P.some(p=>p!==f&&weit(q.r,p)<weit(q.r,f)+30)?60:0);   // nie näher an einem anderen Flieger als am eigenen
  F.sort((a,b)=>a.n-b.n||a.c.i-b.c.i);const alt=F.find(q=>q.c.i===f.ci),c=(alt&&alt.n<=F[0].n+1?alt:F[0]||{}).c;f.$tx.style.opacity=c?1:0;
  if(c){f.$lb.setAttribute('width',(w+16).toFixed(1));f.$lb.setAttribute('height',f.$t3.textContent?70:52);BX.push(frei(c));f.ci=c.i;f.zdx=c.x;f.zdy=c.y;if(f.dx==null){f.dx=c.x;f.dy=c.y}}
 }
}
// Countdown bis zur Landung: die letzten drei Minuten auf die Sekunde, davor ganze Minuten. Überall derselbe Text
const tRest=r=>r<1?'':r<180?`${Math.floor(r/60)}:${String(Math.floor(r%60)).padStart(2,'0')} min`:nMin(r/60);
function tText(f){                                                     // oben Ort und was er macht, darunter die Flugnummer. So ist auch bei mehreren Fliegern klar, wer landet und wer steigt
 const q=f.q,now=Date.now(),[ort,...nr]=f.name.split(' ');let a='',b='',tut='';
 if(f.k==='arr'){
  if(f.land){a='gelandet';tut='um '+hmMs(f.zeit||f.landT)}
  else{const s=q.eta==null?null:Math.max(0,q.eta*60);if(s!=null){const z=now+s*1000;f.lz=f.lz==null||Math.abs(f.lz-z)>9000?z:f.lz+(z-f.lz)*.05;if(T.demo)f.lz=z;const r=Math.max(0,(f.lz-now)/1000);tut=r<1?'landet jetzt':'landet';a=tRest(r)}else{a='kommt';tut=q.p?nBei(...livePos(q.p)):''}}
 }else a=f.boden||q.boden?tRollt(q.gs).replace(/^./,x=>x.toLowerCase()):f.m<1500?'startet':'steigt';
 if(!f.boden&&!f.land)b=`${nZahl(Math.round(f.m/10)*10)} m, ${Math.round(f.gs*1.852/5)*5} km/h`;
 a=(ort+' '+a).trim();const c=nr.join(' ').replace(/\s0+(?=\d)/,' ')+(tut?', '+tut:'');if(f.$t2.textContent!==c)f.$t2.textContent=c;
 if(f.$t1.textContent!==a)f.$t1.textContent=a;if(f.$t3.textContent!==b)f.$t3.textContent=b;
}
const tRollt=v=>v>35?'Startet':v>2?'Rollt zum Start':'Startet gleich';
function tOrte(){                                                       // Orte folgen der Kamera, überlappende bleiben weg
 const k=[T.sp.toFixed(2),T.W].join();if(k===T.ort)return;T.ort=k;const R1=[[T.W/2-32,T.W/2+32]],an={};
 for(const n of TVOR){const o=NTAL.find(o=>o[0]===n),x=tX(nKmO(o[2])),w=n.length*7.8/2+(T.eng?5:12);an[n]={x,s:x>-2&&x<T.W+2&&!R1.some(r=>x-w<r[1]&&x+w>r[0])};if(an[n].s)R1.push([x-w,x+w])}
 for(const g of T.$O){const {x,s}=an[g.dataset.o],w=g.dataset.o.length*4.3;g.setAttribute('transform',`translate(${x.toFixed(1)} ${T.fl})`);g.style.opacity=s?1:0;g.lastChild.setAttribute('x',(Math.max(w+2,Math.min(T.W-w-2,x))-x).toFixed(1))}
}
function tBild(t,starr){
 T.raf=0;if(!T.el||!T.el.isConnected||!T.el.clientWidth&&!T.el.getBoundingClientRect().width)return;
 const dt=starr?9:Math.min(.12,Math.max(0,(t-T.last)/1000));T.last=t;const now=Date.now(),zu=(ta)=>1-Math.exp(-dt/ta);
 if(!starr&&T.F.size){const L=new Map(tJetzt().map(q=>[q.hex,q]));for(const f of T.F.values()){const q=L.get(f.hex);if(q&&!(f.land&&!q.boden))f.q=q}}
 T.sp+=(T.spZ-T.sp)*zu(1.1);T.top+=(T.topZ-T.top)*zu(1.1);if(Math.abs(T.sp-T.spZ)<.05){T.sp=T.spZ;T.top=T.topZ}tOrte();
 if(t-T.zu>450||starr){T.zu=t;tSchrift()}
 for(const f of T.F.values()){
  const q=f.q,arr=f.k==='arr',ta=T.demo?.12:q.boden&&arr?.9:1.3;
  f.km+=(q.km-f.km)*zu(ta);f.m+=(q.m-f.m)*zu(ta);f.gs+=((q.gs||0)-f.gs)*zu(1);f.ost=q.ost;
  const amBoden=f.m<612&&Math.abs(f.km)<2.5;
  if(arr&&q.boden&&!f.land&&amBoden){f.land=t;f.landT=now;f.g.classList.add('da');if(now-f.an>1500||T.demo)tWelle('arr')}
  if(!arr){if(q.boden)f.boden=true;else if(f.boden&&f.m>600){f.boden=false;tWelle('dep')}}
  const x=tX(f.km),y=Math.min(tY(f.m),T.fl-(f.land||f.boden?10.6:9)*T.big);f.x=x;f.y=y;
  // Neigung: im Sinkflug leicht nach vorn, kurz vor der Bahn Nase hoch, beim Start steil
  const zn=f.land||f.boden?0:arr?(f.m<700?-5:f.m<1300?-1:3):f.m<1600?-13:-8;f.nei+=(zn-f.nei)*zu(.7);
  f.$fz.setAttribute('transform',`translate(${x.toFixed(3)} ${y.toFixed(3)}) scale(${f.ost?T.big:-T.big} ${T.big}) rotate(${f.nei.toFixed(3)})`);
  f.$licht.style.opacity=arr&&!f.land&&f.m<3000?1:!arr&&f.m<2200?.9:0;f.$rad.style.opacity=f.land||f.boden||arr&&f.m<1350||!arr&&f.m<800?1:0;
  // Spur
  if(!q.p&&T.demo&&!f.land&&!q.boden){f.tr=f.tr||[];const l=f.tr[f.tr.length-1];if(!l||Math.abs(l[0]-f.km)>1.2)f.tr.push([f.km,f.m])}
  const P=(f.tr||[]).filter(a=>arr?Math.abs(a[0])>=Math.abs(f.km)+.4:Math.abs(a[0])<=Math.abs(f.km)-.2).map(([a,b])=>[tX(a),tY(b)]).filter(a=>arr||Math.abs(a[0]-T.W/2)<Math.abs(x-T.W/2)-24*T.big);if(!arr&&!f.boden)P.unshift([T.W/2,T.fl]);   // was unter dem Rumpf liegt, gehört nicht zur Spur: sonst knickt sie am Heck
  const hk=(f.ost?-1:1)*22*T.big;if(!f.land)f.$sp.setAttribute('d',P.length?'M'+rund([...P,[x+hk,y+(arr?-1:2)]],8).map(([a,b])=>a.toFixed(3)+' '+b.toFixed(3)).join('L'):'');
  if(P.length&&!f.land){f.$lg.setAttribute('x1',P[0][0]);f.$lg.setAttribute('y1',P[0][1]);f.$lg.setAttribute('x2',x);f.$lg.setAttribute('y2',y+.1)}
  // Weg vor ihm: Ankunft bis zur Bahn, Abflug eine Minute voraus
  let z='';if(arr&&!f.land&&!q.boden)z='M'+Array.from({length:17},(_,i)=>{const a=f.km*(1-i/16),b=f.m+(581-f.m)*i/16;return tX(a).toFixed(3)+' '+Math.min(tY(b),T.fl-2).toFixed(3)}).join('L');
  else if(!arr&&!f.boden){const s=f.ost?1:-1,v=f.gs*1.852/60*.8;f.vr=f.vr==null?q.vr||0:f.vr+((q.vr||0)-f.vr)*zu(2.5);z=`M${(x+s*30*T.big).toFixed(3)} ${(y-7).toFixed(3)}L${tX(f.km+s*v+s*2).toFixed(3)} ${tY(f.m+Math.max(0,f.vr)*.3048*.8).toFixed(3)}`}
  f.$ziel.setAttribute('d',z);
  // Lot zum Boden
  const lot=!f.land&&!f.boden&&T.fl-y>34;f.$lot.style.opacity=lot?.7:0;f.$fuss.style.opacity=lot?1:0;for(const [k,v]of[['x1',x],['x2',x],['y1',y+12*T.big],['y2',T.fl-3]])f.$lot.setAttribute(k,v.toFixed(3));f.$fuss.setAttribute('cx',x.toFixed(3));f.$fuss.setAttribute('cy',T.fl);
  // Lauflicht zur Bahn, sobald es ernst wird (beim Start von der Bahn weg)
  const nah=arr?!f.land&&Math.abs(f.km)<22&&f.m<2600:f.boden?q.gs>35:f.m<2000,s=arr?(f.km>0?1:-1):(f.ost?1:-1),x0=T.W/2,le=arr?Math.min(Math.abs(x-x0)-34,T.eng?130:260):T.eng?130:240;f.$lauf.classList.toggle('an',nah&&le>40);
  if(nah&&le>40)f.$li.forEach((c,i)=>{const u=arr?1-i/8:i/8;c.setAttribute('cx',(x0+s*(28+u*le)).toFixed(1));c.setAttribute('cy',T.fl)});
  // Schrift
  tText(f);if(f.dx!=null){const g=starr?1:zu(.35);f.dx+=(f.zdx-f.dx)*g;f.dy+=(f.zdy-f.dy)*g;if(f.t1l!==f.$t1.textContent){f.t1l=f.$t1.textContent;f.t1w=f.$t1.getComputedTextLength()}const w=f.t1w;f.$tx.setAttribute('transform',`translate(${Math.max(4,Math.min(T.W-Math.max(w,60)-4,x+f.dx)).toFixed(3)} ${(y+f.dy).toFixed(3)})`)}
 }
 if(!starr&&(T.F.size||T.sp!==T.spZ))T.raf=requestAnimationFrame(tBild);
}

// ---------- Wetter ----------
const NWMO={0:'klar',1:'klar',2:'leicht bewölkt',3:'bewölkt',45:'Nebel',48:'Nebel',51:'Nieseln',53:'Nieseln',55:'Nieseln',56:'Eisregen',57:'Eisregen',61:'Regen',63:'Regen',65:'starker Regen',66:'Eisregen',67:'Eisregen',71:'Schnee',73:'Schnee',75:'starker Schnee',77:'Schnee',80:'Regen',81:'Regen',82:'starker Regen',85:'Schnee',86:'starker Schnee',95:'Gewitter',96:'Gewitter',99:'Gewitter'};
const NNASS=c=>c>=45?(NWMO[c]||'').replace('starker ',''):'';
const NWIND=d=>['Nord','Nordost','Ost','Südost','Süd','Südwest','West','Nordwest'][Math.round(d/45)%8];
const nGrad=t=>String(Math.round(t)).replace('-','−');
async function nWetterHolen(){
 if(N.form==='schmal'||document.hidden||N.wetterT&&Date.now()-N.wetterT<15*60000)return;N.wetterT=Date.now();
 try{
  const r=await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${apt.lat}&longitude=${apt.lon}&current=temperature_2m,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m&hourly=temperature_2m,weather_code&timeformat=unixtime&timezone=Europe%2FVienna&forecast_days=2`);if(!r.ok)return;
  const j=await r.json(),h={};j.hourly.time.forEach((t,i)=>{h[t*1000]={t:nGrad(j.hourly.temperature_2m[i]),c:j.hourly.weather_code[i]}});
  N.wetter={at:Date.now(),c:j.current,h};nZeichne();
 }catch(e){}                                                      // ohne Wetter geht es auch
}

// ---------- Einstellungen: Bausteine ----------
const NKREUZ='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/></svg>';
const nWahl=(k,v,o)=>`<div class="nwa" role="group">${o.map(([w,t])=>`<button data-w="${k}" data-v="${w}" aria-pressed="${String(w)===String(v)}">${t}</button>`).join('')}</div>`;
const nAb=(t,x)=>`<section><h3>${t}</h3>${x}</section>`,nFe=(t,k,x)=>`<div class="fe"><span>${t}${k?`<small>${k}</small>`:''}</span>${x}</div>`,nWe=(n,t,k)=>`<button class="we" data-e="${n}"><span>${t}<small>${k}</small></span><i aria-hidden="true"></i></button>`;
function nMelHtml(){
 const mel=melAn(),nt=NT.err||(ntPerm()==='denied'?'Vom Browser gesperrt. In den Website-Einstellungen erlauben.':mel&&!MEL.push?'Dieser Browser meldet nur, solange Bandplan offen ist.':'Kommen auch, wenn Bandplan zu ist. „Heute“ endet um Mitternacht.');
 return nAb('Meldungen',`<small>${esc(nt)}</small>`+nFe('Meldungen schicken','',nWahl('mel_wie',mel?MEL.wie:'aus',[['aus','Aus'],['heute','Heute'],['immer','Immer']]))+(mel?nFe('Check-in öffnet','',nWahl('mel_auf',MEL.auf,[[1,'An'],[0,'Aus']]))+nFe('Bevor ein Check-in schließt','',nWahl('mel_zu',MEL.zu,[[0,'Aus'],[5,'5 min'],[10,'10 min'],[15,'15 min'],[20,'20 min']]))+nFe('Flieger landet','Wenn er am Boden ist oder so lange vorher',nWahl('mel_land',MEL.land,[[0,'Aus'],[1,'Gelandet'],[5,'5 min'],[10,'10 min'],[15,'15 min']])):''));
}
async function nWaehleGem(k,v){                                          // Einstellungen, die in jeder Ansicht gleich sind. true = schon fertig gezeichnet
 if(k==='netz'){NETZ.wahl=v;store.set('srcpos',v);LIVE.ac=null;LIVE.weiter=0;laden().then(nQuellen);nQuellen();return true}
 else if(k.startsWith('mel_'))await melStell(k.slice(4),v);
 else if(k==='umkreis'){st.range=+v;store.set('range',st.range);SZ.an=true;if(KARTE.clientWidth)setRange(st.range);syncLeise()}
 else if(k==='andere'){andereZeigen(v==='1');syncLeise()}
 else if(k==='thema'){N.thema=v;store.set('neuThema',v);nThema()}
 else if(k==='wach'){N.wach=v==='1';store.set('neuWach',N.wach);nWach()}
 else if(k==='voll'){try{if(v==='1')await document.documentElement.requestFullscreen();else if(document.fullscreenElement)await document.exitFullscreen()}catch(e){}}
}
// Am Handy bleibt die Leiste unten auch bei offenen Einstellungen stehen: noch einmal aufs Zahnrad (oder auf einen Bereich) schließt sie wieder, ohne zu speichern
const nOffen=()=>!$('#nEin').hidden||!$('#nQu').hidden||$('#settings').classList.contains('on');
function nFensterZu(){$('#nEin').hidden=$('#nQu').hidden=true;$('#settings').classList.remove('on')}
// Name und Wohnort: Offenlegung nach § 25 Mediengesetz für kleine private Websites
const nLink=(u,t)=>`<a href="${u}" target="_blank" rel="noopener">${t}</a>`;
const nUeber=([datei,schrift])=>`<div class="cr"><p><b>Bandplan</b> ${FASSUNG}<br>Philipp Pfitscher, Innsbruck. Privates Hobbyprojekt, nicht kommerziell, kein Angebot des Flughafens oder einer Airline. Alle Angaben ohne Gewähr.</p>
<p><b>Datenschutz:</b> Keine Cookies, keine Besuchsmessung. Einstellungen bleiben auf diesem Gerät, die Check-in-Zeiten liegen zusätzlich auf dem Server von Bandplan. Wie bei jedem Aufruf im Internet sehen die beteiligten Dienste deine IP-Adresse: GitHub (Website), Cloudflare (Server), am Computer Open-Meteo (Wetter) und adsb.lol, falls der Server ausfällt. Tritt ein Fehler auf, geht nur der Fehlertext an den Server. Schaltest du Meldungen ein, merkt sich der Server die Zustelladresse deines Browsers, bis du sie ausschaltest („Heute“: bis Mitternacht). Zugestellt werden sie verschlüsselt über den Dienst des Browsers, bei Chrome Google.</p>
<p><b>Quellen:</b> Flugtafel ${nLink('https://www.innsbruck-airport.com/','Flughafen Innsbruck')}. Flugzeugpositionen ${nLink('https://adsb.fi/','adsb.fi')} (rund um den Flughafen), ${nLink('https://flyitalyadsb.com/','FlyItalyADSB')} (${nLink('https://creativecommons.org/licenses/by-sa/4.0/','CC BY-SA 4.0')}) und ${nLink('https://adsb.lol/','adsb.lol')} (${nLink('https://opendatacommons.org/licenses/odbl/1-0/','ODbL 1.0')}). Zeiten an anderen Flughäfen: deren öffentliche Flugtafeln (Wien, London Gatwick, Amsterdam Schiphol, Düsseldorf, Brüssel, Rotterdam, Hamburg, Helsinki, Stockholm, Göteborg), sonst ${nLink('https://aerodatabox.com/','AeroDataBox')}. Wetter ${nLink('https://open-meteo.com/','Open-Meteo')} (CC BY 4.0). Karte ${nLink('https://www.naturalearthdata.com/','Natural Earth')} (gemeinfrei). Schrift ${nLink(datei,schrift)} (SIL Open Font License).</p></div>`;

// ---------- Datenquellen: welches Radarnetz, und wie es den Quellen gerade geht ----------
const NNETZ={auto:'Beide Radarnetze zusammen. Fällt eines aus, läuft das andere allein weiter.',fia:'Unser Hauptnetz allein, zum Testen.',lol:'Das Zusatznetz allein, zum Testen. Es sperrt uns manchmal für eine Minute.'};
function nQuellen(){
 const bx=$('#nQu');if(bx.hidden)return;const S=LIVE.stand,da=LIVE.ok&&Date.now()-LIVE.at<60000,vor=s=>s<90?`vor ${Math.max(0,Math.round(s))} s`:`vor ${Math.round(s/60)} min`,nun=Date.now()/1000,B=data&&data.board;
 const netz=(n,aus)=>{const x=(LIVE.nets||{})[n];return aus?['aus','abgewählt']:!x||x.n==null?['naja','noch keine Daten']:x.pause?['naja',`kurz gesperrt, noch ${x.pause} s`]:[x.alter>90?'naja':'gut',`${x.n} Flieger, ${vor(x.alter)}`]};
 const pf=S?S.partner.fehler.filter(e=>!/^adsb|^FlyItaly/.test(e)):[];
 const L=[['Server',...(da?['gut','antwortet']:['fehlt',LIVE.ok===false?LIVE.fehler:'wird geladen'])],
  ...(da?[['FlyItaly',...netz('FlyItalyADSB',NETZ.wahl==='lol')],['adsb.lol',...netz('adsb.lol',NETZ.wahl==='fia')],
  ['Verfolgung',...(!S||nun-S.verfolgt>400?['naja','steht gerade']:S.fehler?['naja',S.fehler]:['gut',LIVE.trk?`${LIVE.trk} ${LIVE.trk===1?'Flieger':'Flieger'} im Blick`:'bereit, gerade keiner unterwegs'])]]:[]),
  ['Flugtafel',...(!B?['fehlt','keine']:[nun-B.fetched>1200&&+hm(nun).slice(0,2)>=5?'naja':'gut',`Stand ${hm(B.fetched)}${B.via==='github'?', Ersatzweg über GitHub':''}`])],
  ['Partnerflughäfen',...(!S?['naja','unbekannt']:pf.length?['naja',pf.map(e=>e.split(':')[0]).join(', ')+' antwortet nicht']:['gut','alle erreichbar'])]];
 bx.querySelector('.in').innerHTML=`<section><h3>Radar</h3><div class="fe"><span><small>${NNETZ[NETZ.wahl]}</small></span>${nWahl('netz',NETZ.wahl,[['auto','Automatisch'],['fia','Nur FlyItaly'],['lol','Nur adsb.lol']])}</div></section><section><h3>Zustand gerade</h3>${L.map(([n,k,t])=>`<div class="zs"><span>${n}</span><em class="${k}">${esc(t)}</em></div>`).join('')}</section>`;
}
// Hell oder Dunkel fest einstellen: die Farbregeln der App hängen am Gerät, hier werden sie umgeschaltet
const NMED=[];
function nThema(){
 if(!NMED.length)for(const s of document.styleSheets){let r;try{r=s.cssRules}catch(e){continue}for(const x of r)if(x.media&&/prefers-color-scheme/.test(x.media.mediaText))NMED.push([x,x.media.mediaText])}
 for(const [x,m] of NMED)x.media.mediaText=N.thema==='auto'?m:/dark/.test(m)===(N.thema==='dunkel')?'all':'not all';
 document.documentElement.style.colorScheme=N.thema==='auto'?'light dark':N.thema==='dunkel'?'dark':'light';
}
let nLock=null;
async function nWach(){try{if((N.wach||N.tafel)&&!document.hidden&&navigator.wakeLock){if(!nLock||nLock.released)nLock=await navigator.wakeLock.request('screen')}else if(nLock){const l=nLock;nLock=null;await l.release()}}catch(e){}}
// Landung melden, nur wenn der Server es nicht tut – je Flug einmal
function nLandCheck(){
 if(!melAn()||MEL.push||!MEL.land||!data||!data.board)return;
 for(const a of data.board.arrivals||[]){const w=nAnk(a),g=MEL.land===1;if(!w||w.aus||(g?!w.da||Date.now()-w.zeit>15*60000:w.da||w.m==null||w.m>MEL.land))continue;meldeSelbst('land:'+a.flights[0]+'@'+a.time+'@'+(data.board.day||''),g?`${nKurz(a.place)} ist gelandet`:w.m<1?`${nKurz(a.place)} landet jetzt`:`${nKurz(a.place)} landet in ${nMin(w.m)}`,`${a.flights[0]} um ${hmMs(w.zeit)}`)}
}
// Auto zeigt das Inntal, sobald dort ein Flieger zu sehen ist: ein Abflug ab dem ersten Signal am Boden, eine Ankunft im Tal oder 6 min vor der Landung. Auf allen Geräten gleich
function nTalAktiv(){
 if(T.demo)return true;const b=data&&data.board;if(!b)return false;const now=Date.now(),A=tJetzt(),L=A.filter(q=>q.k!=='dep'||!q.p||q.boden||q.m<3000&&nImTal(...livePos(q.p),null,6));let an=L.length>0;const unten=an&&L.every(q=>q.k==='arr'&&q.boden);
 if(!an)an=planes.some(p=>{if(kindOf(p)!=='arr'||p.ghost||p.ground||posAge(p)>ALT||(nAnk(p.fl)||{}).da)return false;const e=nEta(p);return e!=null&&e<6});           // gleich im Tal
 if(an){N.talBis=unten?0:now+20000;N.talWer=L.map(q=>q.hex)}
 // Nach einer Landung oder wenn ein Abflug aus dem Tal hinaus ist (über 3000 m oder seitlich weg), sofort zurück auf die Karte. Nur wenn sein Signal stockt, kurz warten
 else if((N.talWer||[]).some(h=>planes.some(p=>p.hex===h&&!p.ghost&&!p.ground&&posAge(p)<60)))N.talBis=0;
 return an||now<N.talBis;
}
