// ================= Ansicht: alles, was man sieht und antippt =================
// Farbregel: Orange kommt, Blau geht. Farbig ist nur, was gerade läuft – alles andere bleibt grau.
const N={zu:{},oben:store.get('neuOben',false),ticker:store.get('neuTicker',true),dyn:store.get('neuDyn',true),anp:false,talBis:0,tab:'ci',bild:store.get('neuArt','2d'),radar:store.get('neuRadar2')||(r=>r==='beide'&&store.get('neuTalAuto',true)?'auto':r)(store.get('neuRadar','beide')),fl:store.get('neuFl','arr'),liste:store.get('neuListe','ci'),thema:store.get('neuThema','auto'),wach:store.get('neuWach',false),tafel:/[?&]tafel/.test(location.search)||store.get('neuTafel',false),gross:store.get('neuGross',30),
 auf:null,mini:null,fr:{ci:false,arr:false,dep:false},html:{},mapInit:false,form:'schmal',wetter:null};
if(!['auto','beide','tal','karte'].includes(N.radar)){N.bild=N.radar;N.radar='karte'}if(N.bild!=='3d')N.bild='2d';   // gemerkt in einer älteren Version
if(innerWidth<900&&!store.get('neuHandyAuto',false)){store.set('neuHandyAuto',true);N.radar='auto';store.set('neuRadar2','auto')}   // am Handy gibt es „Auto“ erst seit 2.42: einmal darauf umstellen
const NCODE={amsterdam:'AMS',wien:'VIE','london lgw':'LGW','london gatwick':'LGW','london ltn':'LTN','london luton':'LTN','london stn':'STN','london stansted':'STN','london lcy':'LCY','london city':'LCY','london lhr':'LHR','london heathrow':'LHR',eindhoven:'EIN',rotterdam:'RTM',manchester:'MAN',bristol:'BRS',birmingham:'BHX',edinburgh:'EDI',newcastle:'NCL',leeds:'LBA',liverpool:'LPL',glasgow:'GLA',belfast:'BFS',hamburg:'HAM','düsseldorf':'DUS',frankfurt:'FRA',berlin:'BER','münchen':'MUC','köln':'CGN',hannover:'HAJ','brüssel':'BRU',antwerpen:'ANR',dublin:'DUB',kopenhagen:'CPH',billund:'BLL',helsinki:'HEL',stockholm:'ARN','göteborg':'GOT',oslo:'OSL',warschau:'WAW','tel aviv':'TLV','zürich':'ZRH',genf:'GVA',palma:'PMI',mallorca:'PMI',paris:'CDG'};
const nCode=p=>NCODE[String(p||'').toLowerCase().trim()]||null;
const nKurz=p=>nCode(p)||String(p||'').slice(0,3).toUpperCase();
const nCodeHtml=p=>{const c=nCode(p);return c?`<b class="z">${c}</b>`:`<b class="z lang">${esc(p)}</b>`};
const nOrt=p=>String(p||'').replace(/\s+[A-Z]{3}$/,'');              // „London LGW“ → „London“
const NPL='M0 -10C1.4 -10 2 -8.4 2 -6.8L2 -2L10 2.8L10 5.2L2 2.9L1.6 7.4L4.4 9.4L4.4 10.8L0 9.8L-4.4 10.8L-4.4 9.4L-1.6 7.4L-2 2.9L-10 5.2L-10 2.8L-2 -2L-2 -6.8C-2 -8.4 -1.4 -10 0 -10Z';
const NFARBE={arr:'var(--arr)',dep:'var(--dep)',still:'var(--mute)',hell:'currentColor'};
const nIc=(k,w=22,style='',f=k)=>`<svg class="nic" aria-hidden="true" width="${w}" height="${w}" viewBox="-11 -11 22 22"${style?` style="${style}"`:''}><path d="${NPL}" transform="rotate(${k==='dep'?0:180}) scale(.92)" fill="${NFARBE[f]}"/></svg>`;
const NRAD='<svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3.2"/><path stroke-linejoin="round" d="M10.3 2.8h3.4l.5 2.6 1.7.7 2.2-1.5 2.4 2.4-1.5 2.2.7 1.7 2.6.5v3.4l-2.6.5-.7 1.7 1.5 2.2-2.4 2.4-2.2-1.5-1.7.7-.5 2.6h-3.4l-.5-2.6-1.7-.7-2.2 1.5-2.4-2.4 1.5-2.2-.7-1.7-2.6-.5v-3.4l2.6-.5.7-1.7L3.5 7l2.4-2.4 2.2 1.5 1.7-.7z" transform="translate(1.2 1.2) scale(.9)"/></svg>';
// Nur sichere Zuordnungen zeigen, lieber keinen Flieger als einen falschen. Kurz vor Innsbruck reicht die Schätzung:
// Wer mit passender Airline und Zeit ins Inntal fliegt, will auch hierher.
const nTreu=p=>!!p&&(sure(p)||p.d<70&&!p.ground);
const nP=f=>f&&f.p&&f.p.fl===f&&nTreu(f.p)?f.p:null;
const nName=p=>p.fl?`${nCode(p.fl.place)||nOrt(p.fl.place)} ${p.fl.flights[0]}${nAmZiel(p.fl)?' gelandet':''}`:pName(p);
const nAmZiel=f=>!!(f&&f.kind==='dep'&&f.p&&!f.p.ghost&&f.p.ground&&f.p.d>15&&nFrei(f));   // Abflug, der am Ziel schon am Boden steht
const nAus=f=>/annul|gestrichen|cancel/i.test(f.info||'');
const nMin=m=>m<1?'jetzt':m<59.5?`${Math.round(m)} min`:`${Math.floor(Math.round(m)/60)}:${String(Math.round(m)%60).padStart(2,'0')} h`;
const nBis=t=>Math.max(0,Math.ceil((t-Date.now())/60000));            // volle Minuten bis zu einem Zeitpunkt

// ---------- Wo ist der Flieger? Ort statt Kilometer ----------
// Orte im Inntal von West nach Ost (Name, Breite, Länge)
const NTAL=[['Landeck',47.140,10.565],['Imst',47.245,10.738],['Silz',47.267,10.931],['Telfs',47.307,11.072],['Zirl',47.273,11.241],['Hall',47.281,11.507],['Wattens',47.294,11.590],['Schwaz',47.346,11.710],['Jenbach',47.391,11.772],['Rattenberg',47.439,11.894],['Wörgl',47.489,12.067],['Kufstein',47.583,12.169]];
const nKmO=lon=>(lon-apt.lon)*Math.cos(apt.lat*R)*111.2;                // Kilometer östlich (+) bzw. westlich (−) von INN
function nImTal(la,lo,alt){                                            // im Tal = höchstens 12 km neben der Linie Landeck–Kufstein und unter 5000 m
 if(alt!=null&&alt>5000)return false;
 const c=Math.cos(47.3*R)*111.2,P=NTAL.map(o=>[o[2]*c,o[1]*111.2]),x=lo*c,y=la*111.2;
 if(lo<10.5||lo>12.25)return false;
 for(let i=1;i<P.length;i++){const [ax,ay]=P[i-1],[bx,by]=P[i],l=(bx-ax)**2+(by-ay)**2,t=Math.max(0,Math.min(1,((x-ax)*(bx-ax)+(y-ay)*(by-ay))/l));if(Math.hypot(x-ax-t*(bx-ax),y-ay-t*(by-ay))<12)return true}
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
  f.p=p;p.fl=f;p.c={k:f.kind};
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
 const mit=(o,zeit)=>({zeit,t:(o.da?'gelandet ':'landet ')+hmMs(zeit),wo:'',lauf:false,p:P,m:o.da?null:Math.max(0,(zeit-now)/60000),...o});
 const en=luft&&nEnd(p),gel=land&&land[1]?tOf(land[1]):nGel(a);
 if(en&&en.da)return mit({da:true},gel||en.at);                          // Signal kurz vor der Bahn weg: er ist unten, überall gleich angezeigt
 if(luft&&p.d>5&&!(land&&posAge(p)>40)){const e=nEta(p);return mit({wo:nWo(p),lauf:true},e==null?fTime(a):now+Math.max(0,e)*60000)}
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
 if(!dep&&(nEnd(p)||{}).da)return null;
 const l=placeLL(f.place),dl=l?dist(p.lat,p.lon,l[0],l[1]):null,hin=dep?dl:p.d,her=dep?p.d:dl,vr=p.vr||0;
 if(hin!=null&&hin<45&&nM(p.alt)<3800&&vr<300&&(her==null||her>hin))return{t:'im Landeanflug'};
 if(vr<-300&&(hin==null||hin<450))return{t:'im Sinkflug'};
 if(vr>300&&(her==null||her<350))return{t:'im Steigflug'};
 return{t:'unterwegs'};
}
// Der Flieger zu einem Abflug, nur wenn es sicher derselbe ist. Ist der Abflug schon weg, kann es nicht der sein, der erst später landet.
const nPaar=f=>{const a=f&&f.an;return a&&!(nFrei(f)&&!/gelandet/i.test(a.info||'')&&fTime(a)>fTime(f))?a:null};
const nAbT=f=>(nFrei(f)?'weg ':'Abflug ')+hmMs(fTime(f));
const nNeu=f=>Math.abs(fTime(f)-tOf(f.time))>=60000&&/erwartet|verspätet|neue zeit|voraussichtlich/i.test(f.info||'');   // andere Zeit als geplant
const nEng=(f,w)=>w&&!w.da&&!w.aus&&fTime(f)-w.zeit<25*60000;           // Flieger landet so spät, dass sich der Abflug kaum ausgeht

// ---------- Check-in ----------
function nSet(id,h){if(N.html[id]===h)return;N.html[id]=h;const e=$('#'+id),y=e.scrollTop;e.innerHTML=h;e.scrollTop=y}
const nZu=x=>nAus(x.f)||nFrei(x.f)||x.c.s==='done';
function nStand(){
 const L=deps().map(f=>({f,c:ciOf(f),a:nPaar(f)})),off=L.filter(x=>!nZu(x)&&x.c.s!=='todo').sort((a,b)=>a.c.close-b.c.close),bald=L.filter(x=>!nZu(x)&&x.c.s==='todo').sort((a,b)=>a.c.open-b.c.open);
 const an=((data.board||{}).arrivals||[]).map(a=>({a,w:nAnk(a)})).filter(x=>!x.w.da&&!x.w.aus&&x.w.m!=null).sort((x,y)=>x.w.zeit-y.w.zeit);
 return{L,off,bald,an};
}
function nUhr(){const B=data&&data.board;if(!data)return '';const alt=Date.now()/1000-(B&&B.fetched||data.generated);return alt>1500&&new Date().getHours()>=5?'Stand '+hm(B&&B.fetched||data.generated):hmMs(Date.now())}
// Ein Block: links wohin, rechts wann – wie in den Zeilen der Liste. Unter einer Stunde Minuten, darüber die Uhrzeit.
function nBlock(o){
 const m=nBis(o.t),uhr=m>59,z=m<1?'jetzt':uhr?hmMs(o.t):String(m);
 const auch=o.auch.length?`auch ${o.auch.map(nKurz).join(', ')}`:'',f=o.nr||o.f;
 return `<div class="nb ${o.erst?'erst ':''}${o.k}${o.an?' an':''}${uhr?' uhr':''}${m<1?' jetzt':''}"${o.voll?` style="--voll:${o.voll}"`:''}>
<span class="o"><b>${o.wort}</b><span>${o.uhr||o.oben||auch}</span></span>
<span class="m"><span class="c">${nCodeHtml(o.f.place)}<span class="z">${esc(f.flights[0])}</span></span><span class="n z"><b>${z}</b>${uhr||m<1?'':'<i>min</i>'}</span></span>
<span class="u">${o.sym||''}<span>${o.rechts||(o.uhr||o.oben?auch:'')}</span><span>${uhr?'in '+nMin(m):(o.vor||'')+hmMs(o.t)}</span></span>${nVoll(`data-auf="${esc(o.id)}"`,`${o.wort} ${f.flights[0]} ${o.f.place} um ${hmMs(o.t)}, mehr Infos`)}</div>`;
}
const nVollP=c=>(Math.max(0,Math.min(1,(Date.now()-c.open)/(c.close-c.open)))*100).toFixed(1)+'%';
// Symbol „am Radar“: nur bei Fliegern, die gerade zu sehen sind. Nur dieses Symbol öffnet den Radar, alles andere klappt Infos auf.
const NRING='<svg aria-hidden="true" viewBox="-18 -18 36 36"><circle r="16" fill="none" stroke="currentColor" stroke-width="2"/><path d="'+NPL+'" transform="rotate(DREH) scale(.98)" fill="currentColor"/></svg>';
const nSicht=f=>{const p=nP(f);return !!p&&!p.ghost&&p.lat!=null};
const nKlein=()=>N.form==='schmal'&&N.tab!=='ra';
const nSym=(f,k='arr')=>{if(!nSicht(f))return '';const kl=nKlein(),id=fid(f),auf=kl&&N.mini===id;return `<button class="nrs ${k==='arr'&&f.p.ground&&!(f.p.gs>3)?'still':k}${auf?' offen':''}" ${kl?'data-mini':'data-flug'}="${esc(id)}"${kl?` aria-expanded="${auf}"`:''} aria-label="${esc(f.flights[0])} am Radar zeigen">${NRING.replace('DREH',k==='dep'?45:-45)}</button>`};
const NGROSS='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>';
// Kleiner Radar unter der Zeile: nur dieser eine Flieger, das Symbol in der Ecke öffnet die große Karte
const nMini=f=>f&&nKlein()&&N.mini===fid(f)&&nSicht(f)?`<div class="nmi"><div class="mm" data-mmf="${esc(fid(f))}"></div><button class="gross" data-flug="${esc(fid(f))}" aria-label="Auf der großen Karte zeigen">${NGROSS}</button></div>`:'';
const nVoll=(attr,txt,auf)=>`<button class="voll" ${attr} aria-label="${esc(txt)}"${auf==null?'':` aria-expanded="${auf}"`}></button>`;
// Klare Wörter: „Flieger“ ist immer die Maschine, die zu uns kommt, „Abflug“ immer der Abflug ab Innsbruck
function nFl(w,eng,kurz){
 if(!w)return '';if(w.aus)return 'Flieger gestrichen';if(w.da)return kurz?'Flieger da':'Flieger gelandet '+hmMs(w.zeit);
 if(!/^landet \d/.test(w.t))return 'Flieger '+w.t;
 return `Flieger ${kurz?'':'landet '}${eng?'erst ':''}${hmMs(w.zeit)}`;
}
const nGestern=()=>{const d=data&&data.board&&data.board.day;return !!d&&d<viennaDay()};   // Flugtafel noch vom Vortag
// Größer wird nur, was gleich passiert: Check-in schließt in 30 Minuten (einstellbar) oder öffnet in 10. Es bleibt aber eine
// Zeile mit demselben Aufbau, damit auch mehrere gleichzeitig Platz haben. Am großen Schirm stehen zusätzlich die nächsten
// drei Check-ins als Blöcke oben. Jeder Flieger kommt auf der Check-in-Seite genau einmal vor.
const NBALD=10;
const nOb=()=>N.form==='breit'&&N.oben;                                 // großer Schirm mit den Check-ins als große Blöcke oben (sonst links als Liste, wie am Laptop)
const nOben=S=>nOb()?[...S.off,...S.bald].slice(0,3):[];
function nKopf(){
 const B=data&&data.board,breit=nOb();
 if(!B)return `<div class="nb erst leer"><b>Check-in</b><p class="z">${loadErr?'Flugtafel nicht erreichbar':'Lade Flüge …'}</p></div>`;
 const S=nStand(),{L,off,bald}=S,H=[],uhr=breit?'':nUhr();
 for(const x of nOben(S)){                                         // Ein Flieger, ein Block, eine Farbe: die ankommende Maschine steht als Zeile im selben Block
  const {f,c,a}=x,zu=c.s!=='todo',w=nAnk(a),m=w&&w.zeit?nBis(w.zeit):null;
  H.push(`<div class="nbw ${zu?'zu':'auf'}"${zu?` style="--voll:${nVollP(c)}"`:''}>`+nBlock({k:zu?'zu':'auf',an:zu,wort:zu?'Check-in schließt':'Check-in öffnet',t:zu?c.close:c.open,f,vor:zu?'bis ':'ab ',uhr:'',auch:[],voll:zu?nVollP(c):null,id:fid(f),
   rechts:nNeu(f)?esc(nAbT(f).replace('Abflug','Abflug jetzt')):zu?'seit '+hmMs(c.open):'bis '+hmMs(c.close)})+
   (w?`<div class="nfl">${nSym(a)||nIc('arr',26,'','hell')}<b class="t">${esc(/^(bei|über) /.test(w.wo)?'Flieger '+w.wo:nFl(w,nEng(f,w)))}</b>${w.lauf&&w.m!=null&&m<60?`<b class="z">${nMin(m)}</b>`:''}${nVoll(`data-auf="${esc(fid(f))}"`,`${nFl(w)}, mehr Infos`)}</div>`:'')+'</div>');
 }
 if(!breit)H.push(`<div class="nruh"><h2 class="z">Check-in</h2><span>${uhr}</span>${N.form!=='schmal'?`<button class="nrd" data-n="ein" aria-label="Einstellungen">${NRAD}</button>`:''}</div>`);
 if(!off.length&&!bald.length){const alt=nGestern(),z=L.length?Math.max(...L.map(x=>x.c.close)):0;H.push(`<div class="nleer"><p class="z">${alt?'Der Plan für heute kommt noch':L.length?'Heute ist alles zu':'Heute kein Check-in'}</p><span>${alt?'Die Flugtafel ist noch von gestern':z?'seit '+hmMs(z):''}</span></div>`)}
 return H.join('')+(breit?nInfo():'');
}
function nZeile(x,art){                                                // art: 'zu' schließt bald, 'auf' öffnet gleich, sonst normale Zeile
 const {f,c,a}=x,id=fid(f),w=nAnk(a),aus=nAus(f),zu=nZu(x),s=art?'gr g'+art:zu?'zu':c.s==='todo'?'spaeter':'offen',m=nBis(c.close),weit=N.form==='breit',neu=nNeu(f)||/verspätet|delayed/i.test(f.info||'');
 const gm=t=>{const m=nBis(t);return m<1?'jetzt':`${m}<i>min</i>`};
 const r=art==='zu'?[gm(c.close),'bis '+hmMs(c.close)]:art==='auf'?[gm(c.open),'ab '+hmMs(c.open)]:aus?['gestrichen','']:nFrei(f)?['weg',hmMs(fTime(f))]:zu?['zu','seit '+hmMs(c.close)]:c.s==='todo'?['ab '+hmMs(c.open),'bis '+hmMs(c.close)]:m>59?['bis '+hmMs(c.close),'noch '+nMin(m)]:[nMin(m),'bis '+hmMs(c.close)];
 const abf=neu?(nNeu(f)?'Abflug jetzt '+hmMs(fTime(f)):'Abflug verspätet'):weit?nAbT(f):'',tal=w&&w.lauf&&/^(bei|über) /.test(w.wo);
 const h=`<div class="nz ${s}${N.auf===id?' auf':''}"${s==='offen'||art==='zu'?` style="--voll:${nVollP(c)}"`:''}>${nCodeHtml(f.place)}<span class="t"><span class="t1"><b>${esc(f.flights[0])}</b>${zu?(nFrei(f)&&nSicht(f)&&!f.p.ground?nSym(f,'dep'):''):nSym(a)}</span>${zu||!w?'':`<span class="w${w.lauf?'':' still'}">${N.dicht?esc(nKommt(a,w)):tk(tal?`Flieger ${w.wo}, landet ${hmMs(w.zeit)}`:nFl(w,nEng(f,w)))}</span>`}${abf&&!zu?`<span class="ab${neu?' neu':''}">${tk(abf)}</span>`:''}</span><span class="r"><b class="z">${r[0]}</b>${esc(r[1])}</span>${nVoll(`data-auf="${esc(id)}"`,`${f.flights[0]} ${f.place}, ${r.filter(Boolean).join(' ').replace('<i>',' ').replace('</i>','')}, mehr Infos`,N.auf===id)}</div>`;
 return h+nMini(zu?f:a)+(N.auf===id?nDetail(f,a,c):'');
}
// Der passende Flieger in zwei, drei Wörtern, für enge Zeilen und die Tafel
function nKommt(a,w){
 if(!w)return '';if(w.aus)return 'Flieger gestrichen';if(w.da)return 'Flieger da';const p=nPhase(a);
 return p&&p.t==='im Landeanflug'?p.t:/^landet \d/.test(w.t)?'landet '+hmMs(w.zeit):w.t;
}
// Alles Weitere zu einem Flug, erst beim Antippen
function nDetail(f,a,c){
 const w=nAnk(a),R1=[],z=(k,v)=>v&&R1.push(`<dt>${k}</dt><dd>${v}</dd>`),al=f&&(f.airline||(RULES.airlines[airlineOf(f)]||{}).name)||'';
 if(a){
  z('Flieger',esc(`${a.flights[0]} aus ${a.place}${a.type?', '+a.type:''}`));
  z(w.da?'Gelandet':'Landet',w.aus?'gestrichen':hmMs(w.zeit)+(hmMs(w.zeit)!==a.time?`, geplant ${esc(a.time)}`:'')+(w.wo?`, ${esc(w.wo)}`:''));
  if(f&&!w.aus&&!nAus(f)){const b=Math.round((fTime(f)-w.zeit)/60000);z('Am Boden',b>0?nMin(b):'geht sich nicht aus')}
 }
 if(f){
  if(c)z('Check-in',`${hmMs(c.open)} bis ${hmMs(c.close)}`);
  z('Abflug',`${hmMs(fTime(f))} nach ${esc(f.place)}${hmMs(fTime(f))!==f.time?`, geplant ${esc(f.time)}`:''}`);
  z('Airline',esc([al,a?'':f.type].filter(Boolean).join(', ')));
  if(f.flights.length>1)z('Auch',esc(f.flights.slice(1).join(', ')));
 }
 if(f&&f.info&&!nFrei(f)&&!nAus(f))z('Tafel',esc(f.info));
 {const P=f&&PT[fid(f)],D=f&&f.zu&&f.zu.ziel;if(P)z('Dort',`${hm(P[0])} ${P[1]?'am Gate':'gelandet'}`);else if(D)z('Dort',hm(D)+' gelandet, laut Radar')}
 {const h=f&&nPhase(f);if(h&&!h.da)z('Gerade',h.t+(nM(f.p.alt)>0?`, ${nZahl(Math.round(nM(f.p.alt)/10)*10)} m`:''))}
 const p=f&&nFrei(f)&&nSicht(f)?f:nSicht(a)?a:nSicht(f)?f:null,k=p===f?'dep':'arr';
 return `<div class="nde"><dl>${R1.join('')}</dl>${p?`<button class="nkn ${k}" data-flug="${esc(fid(p))}">${NRING.replace('DREH',k==='dep'?45:-45)}Am Radar zeigen</button>`:''}</div>`;
}
// Lücken, in denen kein Check-in offen ist (ab 20 Minuten)
function nLuecken(L){
 const I=L.filter(x=>!nAus(x.f)).map(x=>[x.c.open,x.c.close]).sort((a,b)=>a[0]-b[0]),G=[];let e=null;
 for(const [a,b] of I){if(e!=null&&a-e>=20*60000)G.push([e,a]);e=Math.max(e??0,b)}
 return G;
}
// Infos zu einem Block oben: ohne die Zeile zu wiederholen
function nDetailBlock(x){const g=x.f||x.a;return `<div class="nkz"><b class="z">${esc(nKurz(g.place))}</b><span>${esc(g.flights[0])}</span></div>`+nDetail(x.f,x.a,x.c)}
function nListe(){
 if(!data||!data.board)return '';
 const S=nStand(),{L,off,bald}=S,O=nOben(S),now=Date.now(),zeigen=x=>!O.includes(x),alt=L.filter(x=>nZu(x)&&zeigen(x)).map(x=>[nFrei(x.f)?fTime(x.f):x.c.close+9e8,x]).sort((a,b)=>b[0]-a[0]).map(x=>x[1]);   // wer noch da ist zuerst, dann der zuletzt Abgeflogene
 // Was oben in den Blöcken steht, kommt hier nur aufgeklappt noch einmal, sonst nicht
 const auf=O.filter(x=>N.auf===fid(x.f)).map(nDetailBlock).join('');
 if(N.liste==='reihe'){N.dicht=false;$('#nListe').classList.remove('dicht');return auf+nReihe(L)}
 const G=nLuecken(L).filter(g=>g[1]>now);const gr=(t,M,art,k='')=>M.length?`<h3 class="ngr">${t}${k?`<small>${k}</small>`:''}</h3>`+(art===null?'':M.map(x=>nZeile(x,art)).join('')):'',Z=off.filter(zeigen),P=bald.filter(zeigen),eilt=Z.filter(x=>nBis(x.c.close)<=N.gross),off2=Z.filter(x=>!eilt.includes(x)),gleich=P.filter(x=>nBis(x.c.open)<=NBALD),erkl='Balken voll = Check-in zu';
 N.dicht=N.form==='schmal'&&off.length>5;$('#nListe').classList.toggle('dicht',N.dicht);   // Handy an vollen Tagen: niedrigere Zeilen, damit alle Offenen auf einen Blick passen
 let h=auf+gr('Schließt bald',eilt,'zu',erkl)+gr('Öffnet gleich',gleich,'auf')+gr('Jetzt offen',off2,'',eilt.length?'':erkl)+gr('Später',P.filter(x=>!gleich.includes(x)),null);
 for(const x of bald){const g=G.find(g=>g[1]===x.c.open&&g[0]>now);if(g){h+=`<p class="npa">${hmMs(g[0])} bis ${hmMs(g[1])} nichts offen</p>`;G.splice(G.indexOf(g),1)}if(zeigen(x)&&!gleich.includes(x))h+=nZeile(x)}
 return h+(alt.length?`<button class="nmehr" data-fr="ci">${N.fr.ci?'Frühere ausblenden':alt.length===1?'1 früheren anzeigen':alt.length+' frühere anzeigen'}</button>${N.fr.ci?alt.map(x=>nZeile(x)).join(''):''}`:'');
}
// Alles der Reihe nach: öffnet, landet, schließt, fliegt – ein Ereignis pro Zeile
function nEreignisse(L){
 const now=Date.now(),E=[],paar=new Map(L.filter(x=>x.a).map(x=>[x.a,x]));
 for(const x of L){const {f,c}=x;if(nAus(f))continue;if(c.open>now)E.push([c.open,'auf','öffnet',x]);if(c.close>now&&!nFrei(f))E.push([c.close,'zu','schließt',x]);if(!nFrei(f)&&fTime(f)>now)E.push([fTime(f),'dep','Abflug',x])}
 for(const a of data.board.arrivals||[]){const w=nAnk(a);if(!w.da&&!w.aus&&w.m!=null)E.push([w.zeit,w.lauf?'arr':'still','landet',paar.get(a)||{f:null,a}])}
 return E.sort((a,b)=>a[0]-b[0]);
}
// Laufschrift neben „Radar“: was als Nächstes passiert, dahinter die zwei danach
function nLauf(){
 const el=$('#nLauf');if(!el)return;const an=N.ticker&&N.form!=='schmal'&&!(N.form==='breit'&&N.sicht!=='karte')&&!N.anp&&data&&data.board&&!nGestern(),E=an?nEreignisse(nStand().L).filter(e=>e[0]>Date.now()-60000).slice(0,3):[];el.hidden=!E.length;if(!E.length)return;
 const wann=t=>{const m=nBis(t);return m<1?'jetzt':m<60?'in '+m+' min':'um '+hmMs(t)},satz=([t,k,wort,x])=>{const a=x.a,f=x.f,nr=f?`${esc(nKurz(f.place))} ${esc(f.flights[0])}`:'';return wort==='landet'?`${nIc('arr',20,'',k)}${esc(nKurz(a.place))} ${esc(a.flights[0])} landet ${wann(t)}`:wort==='Abflug'?`${nIc('dep',20,'','dep')}${nr} fliegt ab ${wann(t)}`:`<i class="ma ${k}"></i>Check-in ${nr} ${wort} ${wann(t)}`};
 const h=`<span class="k"><em>Als Nächstes</em>${E.map(e=>`<b>${satz(e)}</b>`).join('<u>danach</u>')}</span>`,s=el.firstElementChild,key=E.map(e=>e[1]+e[0]).join()+el.clientWidth;
 if(N.laufH!==h||N.laufK!==key){N.laufH=h;s.innerHTML=h+h.replace('class="k"','class="k" aria-hidden="true"')}
 if(N.laufK!==key){N.laufK=key;s.style.setProperty('--w',el.clientWidth+'px');s.style.setProperty('--d',Math.max(14,s.firstElementChild.offsetWidth/42).toFixed(1)+'s')}
}
function nReihe(L){
 const E=nEreignisse(L);let gez=false;
 // Immer die Abflugnummer: so ist es überall derselbe Name für denselben Flieger
 return E.length?E.map(([t,k,wort,x])=>{const g=x.f||x.a,id=fid(g),de=id===N.auf&&!gez;if(de)gez=true;
  return `<div class="nev${de?' auf':''}${k==='zu'&&nBis(t)<=N.gross?' eilt':''}"><span class="z zt">${hmMs(t)}</span>${k==='auf'||k==='zu'?`<i class="ma ${k}"></i>`:wort==='landet'&&nSym(x.a)||nIc(k==='dep'?'dep':'arr',20,'',k)}<span class="tx"><b class="z">${esc(nKurz(g.place))}</b> ${wort}<small>${esc(g.flights[0])}</small></span><span class="r">${nMin(nBis(t))}</span>${nVoll(`data-auf="${esc(id)}"`,`${hmMs(t)} ${g.place} ${wort}, mehr Infos`,de)}</div>${wort==='landet'?nMini(x.a):''}${de?nDetail(x.f,x.a,x.c):''}`}).join(''):'<p class="nkeine">Heute kommt nichts mehr.</p>';
}

// ---------- Ankünfte und Abflüge ----------
function nFluege(kind){
 const b=data&&data.board;if(!b)return '';
 const now=Date.now(),nach=new Map((b.departures||[]).filter(nPaar).map(d=>[nPaar(d),d])),ciA=new Map(deps().map(f=>[f,ciOf(f)]));
 // Links die Planzeit, rechts die Meldung genau wie auf der Tafel des Flughafens. Nur wo die Tafel nichts meldet, steht der Check-in.
 const X=(kind==='arr'?b.arrivals:b.departures||[]).map(f=>{
  const T=(f.info||'').replace(/gestar tet/i,'gestartet').trim(),wichtig=nAus(f)||/versp|delay|umgeleitet|divert/i.test(T)||!/gelandet|gestartet|abgeflogen/i.test(T)&&fTime(f)-tOf(f.time)>=5*60000;
  if(kind==='arr'){const w=nAnk(f);return{f,t:tOf(f.time),alt:w.da&&now-w.zeit>10*60000||w.aus&&w.zeit<now,aus:w.aus,st:T||(w.da?'gelandet':''),wichtig,d:nach.get(f)||null,a:f}}
  const c=ciA.get(f),aus=nAus(f),weg=nFrei(f),luft=weg&&nSicht(f)&&(!f.p.ground||nAmZiel(f));
  return{f,luft:luft&&now-fTime(f)>10*60000,t:tOf(f.time),alt:weg&&!luft&&now-fTime(f)>10*60000||aus&&fTime(f)<now,aus,wichtig,ci:!T&&c&&(c.s==='open'||c.s==='soon'),st:T||(!c?'':c.s==='todo'?'Check-in ab '+hmMs(c.open):c.s==='done'?'Check-in zu':'Check-in bis '+hmMs(c.close)),d:f,a:nPaar(f),c};
 }).sort((x,y)=>x.t-y.t),alt=X.filter(x=>x.alt),fort=X.filter(x=>x.luft),weg=fort.length>2?fort:[],neu=X.filter(x=>!x.alt&&!weg.includes(x));   // sind viele schon unterwegs, stehen die nächsten Abflüge vorne
 const z=x=>{const id=fid(x.f),auf=N.auf===id;return `<div class="nfz${x.alt||x.aus?' alt':''}${x.wichtig?' wichtig':''}${x.ci?' lauf':''}${auf||(N.form!=='schmal'&&N.auf&&N.auf===fid(x.d))?' auf':''}"><b class="z">${hmMs(x.t)}</b><span class="t">${tk(x.f.place)}<small>${esc(x.f.flights[0])}</small></span><span class="s">${x.st?tk(x.st):''}${(p=>p?`<small class="ph">${p.t}</small>`:'')(x.alt?null:nPhase(x.f))}</span><span class="rs">${kind==='arr'||nFrei(x.f)?nSym(x.f,kind):''}</span>${nVoll(`data-det="${esc(id)}"`,`${hmMs(x.t)} ${x.f.place} ${x.f.flights[0]} ${x.st}, mehr Infos`,auf)}</div>${kind==='arr'||nFrei(x.f)?nMini(x.f):''}${auf&&!(kind==='dep'&&N.form!=='schmal')?nDetail(kind==='dep'?x.d:null,kind==='dep'?x.a:x.f,x.c):''}`};
 const S=`Stand ${hm(b.fetched||data.generated)}`,ne=N.form!=='schmal';
 return `<div class="fk"><h2 class="z">${kind==='arr'?'Ankünfte':'Abflüge'}</h2>${ne?`<span class="nst"><i>Tafel des Flughafens, </i>${S}</span>`:''}${alt.length?`<button class="nmehr" data-fr="${kind}">${N.fr[kind]?'Frühere ausblenden':alt.length===1?'1 früheren anzeigen':alt.length+' frühere anzeigen'}</button>`:''}</div>${ne?'':`<p class="nst">Tafel des Flughafens, ${S}</p>`}${N.fr[kind]?alt.map(z).join(''):''}${neu.map(z).join('')||(weg.length?'':'<p class="nkeine">Heute keine mehr.</p>')}${weg.length?`<h3 class="ngr">Schon unterwegs</h3>${weg.map(z).join('')}`:''}`;
}

// ---------- Radar: das Inntal von der Seite (links Westen, rechts Osten) ----------
// ---------- Inntal von der Seite, lebendig ----------
// Alles bleibt stehen und wird nur bewegt: nTal() plant alle 2 s (wer ist da, wohin mit der Schrift), tBild() zeichnet jedes Bild dazwischen.
// Ist kein Flieger da, steht das Bild still und nennt den nächsten Flug.
const RUHIG=matchMedia('(prefers-reduced-motion:reduce)');
const TPL='M24 .9C22.4-1.9 18.6-3.6 14-3.6L-13-3.6L-20.4-12.6L-24.6-12.6L-21.4-3.2L-25.6-2.2C-21 .8-15.6 3.4-10 3.4L15 3.4C19.4 3.4 23 2.8 24 .9Z',TFL='M5.6 1L-9.4 6.6L-13 6.6L-4.6.6Z',TTW='M7.6 3.2L1 3.2L-.4 4.4L-.4 6L1 7L7 7Q8.6 5.2 7.6 3.2Z',TLW='M-17.6-2.6L-25-5L-27.2-5L-23.4-1.8Z';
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
  const k=kindOf(p);if(k==='oth'||p.ghost)continue;
  const f=T.F.get(p.hex),name=nKurz(p.fl.place)+' '+p.fl.flights[0];
  if(p.ground){
   if(!(p.d<8))continue;
   if(k==='dep'){if(p.gs>35)L.push({hex:p.hex,p,k,name,km:0,m:581,gs:p.gs,vr:0,ost:f?f.ost:p.trk==null||Math.sin(p.trk*R)>=0,boden:true,roll:true})}
   else{const w=nAnk(p.fl),z=w&&w.da?w.zeit:null;if(f&&(!f.land||now-f.landT<90000)||z&&now-z<90000&&now>=z)L.push({hex:p.hex,p,k,name,km:0,m:581,gs:p.gs||0,vr:0,ost:f?f.ost:false,boden:true,zeit:z||now})}
   continue;
  }
  if(p.alt==null)continue;
  const e=k==='arr'&&nEnd(p);
  if(e){if(e.da&&now-e.at>90000)continue;const km=nKmO(p.lon)*e.u;L.push({hex:p.hex,p,k,name,km,m:581+(nM(p.alt)-581)*e.u,gs:p.gs,vr:p.vr,ost:nKmO(p.lon)<0,eta:Math.max(0,(e.at-now)/60000),boden:e.da,...(e.da?{zeit:e.at}:{})});continue}
  const [la,lo]=livePos(p),dt=Math.min(25,posAge(p)),m=Math.max(590,nM(p.alt+(p.vr||0)/60*dt));if(!nImTal(la,lo,nM(p.alt)))continue;
  const km=nKmO(lo),quer=p.trk==null||Math.abs(Math.sin(p.trk*R))<.5;
  L.push({hex:p.hex,p,k,name,km,m,gs:p.gs,vr:p.vr,ost:quer?(k==='arr')!==(km>0):Math.sin(p.trk*R)>=0,eta:k==='arr'?nEta(p):null});
 }
 return L;
}
const tE=(n,a,h)=>{const e=document.createElementNS('http://www.w3.org/2000/svg',n);for(const k in a)e.setAttribute(k,a[k]);if(h!=null)e.innerHTML=h;return e};
function tNeu(f){                                                       // die Teile eines Fliegers, einmal angelegt
 const c=f.k==='arr'?'var(--arr)':'var(--dep)',id='tl'+f.hex;
 f.g=tE('g',{class:'tf '+f.k});
 f.g.innerHTML=`<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${c}" stop-opacity="0"/><stop offset=".35" stop-color="${c}" stop-opacity=".45"/><stop offset="1" stop-color="${c}" stop-opacity=".95"/></linearGradient></defs><path class="sp" fill="none" stroke="url(#${id})" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/><path class="ziel" fill="none" stroke="${c}" stroke-width="2" stroke-dasharray="2 7" stroke-linecap="round"/><line class="lot" stroke="${c}" stroke-width="1.5" stroke-dasharray="1 4" stroke-linecap="round"/><circle class="fuss" r="3.5" fill="${c}"/><g class="lauf">${Array.from({length:9},(_,i)=>`<circle r="2.8" fill="${c}" style="animation-delay:${(i*.09).toFixed(2)}s"/>`).join('')}</g>
<g class="fz" data-hex="${esc(f.hex)}"><path class="licht" d="M23 1.4L104 -11L104 26Z" fill="url(#tL${f.k})"/><g class="rad" stroke="${c}" stroke-width="1.6" fill="${c}"><path d="M15.5 3L16 8M-3.6 4L-3.6 8.4" fill="none"/><circle cx="16" cy="8.6" r="1.7" stroke="none"/><circle cx="-3.6" cy="9" r="2" stroke="none"/></g><path d="${TLW}" fill="${c}"/><path d="${TPL}" fill="${c}"/><path d="${TTW}" fill="${c}" stroke="var(--bg)" stroke-width=".9"/><path d="${TFL}" fill="${c}" stroke="var(--bg)" stroke-width=".9"/><path d="M19.6-1.5L16.4-1.5" stroke="var(--bg)" stroke-width="1.3" stroke-linecap="round"/><circle class="blitz" cx="-23.2" cy="-13.6" r="2.1"/><circle class="blitz b2" cx="-12" cy="7.4" r="1.7"/><circle r="30" fill="transparent"/></g>
<g class="tx"><text class="z t1" font-size="${T.eng?28:32}" font-weight="700" fill="var(--ink)" stroke="var(--bg)" stroke-width="5" paint-order="stroke"></text><text class="t2" y="19" font-size="16" fill="var(--ink)" stroke="var(--bg)" stroke-width="4" paint-order="stroke"></text><text class="t3" y="36" font-size="14" fill="var(--mute)" stroke="var(--bg)" stroke-width="4" paint-order="stroke"></text></g>`;
 for(const k of['sp','ziel','lot','fuss','lauf','fz','licht','rad','tx','t1','t2','t3'])f['$'+k]=f.g.querySelector('.'+k);
 f.$lg=f.g.querySelector('linearGradient');f.$li=[...f.$lauf.children];f.$t2.textContent=f.name;
 T.$F.append(f.g);
}
function tWelle(k){                                                     // Aufsetzen oder Abheben: Lichtkante läuft die Bahn entlang, INN leuchtet kurz
 if(RUHIG.matches)return;
 const c=k==='arr'?'var(--arr)':'var(--dep)',g=tE('g',{class:'twe',transform:`translate(${T.W/2} ${T.fl})`},`<rect class="w1" x="-150" y="-2" width="300" height="4" fill="${c}"/><rect class="w2" x="-22" y="0" width="44" height="25" fill="${c}"/><path class="w3" d="M-60 0A60 60 0 0 1 60 0" fill="none" stroke="${c}" stroke-width="2" vector-effect="non-scaling-stroke"/>`);
 T.$W.append(g);setTimeout(()=>g.remove(),2600);
}
function nTal(){
 const el=$('#nTal'),breit=N.form==='breit',W=Math.round(el.clientWidth-(N.form==='schmal'?0:breit?40:56));if(W<200)return;
 const eng=W<600,H=N.beide?Math.round(Math.max(130,Math.min(N.radH-190,N.talH?N.talH*innerHeight/N.z:Math.max(180,Math.min(300,N.radH*.42))))):N.form==='schmal'?264:Math.max(150,Math.min(460,N.radH-(breit?20:80)));
 if(!T.el||T.el.parentElement!==el||T.W!==W||T.H!==H){
  T.W=W;T.H=H;T.fl=H-34;T.ob=breit&&!N.beide?70:30;T.eng=eng;T.half=W/2-(eng?10:24);T.ex=eng?.75:1;T.big=eng?1.05:Math.max(1.2,Math.min(1.7,H/165));
  T.el=tE('svg',{role:'img',viewBox:`0 0 ${W} ${H}`});
  T.el.innerHTML=`<defs>${['arr','dep'].map(k=>`<linearGradient id="tL${k}" x1="0" x2="1"><stop offset="0" stop-color="var(--li${k})" stop-opacity=".5"/><stop offset="1" stop-color="var(--li${k})" stop-opacity="0"/></linearGradient>`).join('')}<clipPath id="tOben"><rect width="${W}" height="${T.fl}"/></clipPath></defs>
<g class="wel" clip-path="url(#tOben)">${[0,1,2].map(i=>`<circle cx="${W/2}" cy="${T.fl}" r="${Math.round(W/2)}" fill="none" stroke="var(--mute)" stroke-width="1.5" vector-effect="non-scaling-stroke" style="transform-origin:${W/2}px ${T.fl}px;animation-delay:${-i*2.6}s"/>`).join('')}</g>
<g class="orte">${NTAL.map(o=>`<g data-o="${o[0]}"><line y2="6" stroke="var(--ink)" stroke-width="2"/><text y="23" text-anchor="middle" font-size="15" fill="var(--ink)">${o[0]}</text></g>`).join('')}</g>
<line x2="${W}" y1="${T.fl}" y2="${T.fl}" stroke="var(--ink)" stroke-width="2"/><rect x="${W/2-22}" y="${T.fl}" width="44" height="25" fill="var(--ink)"/><g class="wv"></g><text x="${W/2}" y="${T.fl+18}" text-anchor="middle" font-size="16" font-weight="700" fill="var(--bg)">INN</text><g class="tfs"></g>
<g class="frei" text-anchor="middle"><g class="wart" fill="var(--dep)" transform="translate(${W/2} ${(T.fl-10.6*T.big).toFixed(1)}) scale(${T.big})" display="none"><path d="M15.5 3L16 8M-3.6 4L-3.6 8.4" stroke="var(--dep)" stroke-width="1.6" fill="none"/><circle cx="16" cy="8.6" r="1.7"/><circle cx="-3.6" cy="9" r="2"/><path d="${TLW}"/><path d="${TPL}"/><path d="${TTW}" stroke="var(--bg)" stroke-width=".9"/><path d="${TFL}" stroke="var(--bg)" stroke-width=".9"/><path d="M19.6-1.5L16.4-1.5" stroke="var(--bg)" stroke-width="1.3" stroke-linecap="round"/></g><text class="f1" x="${W/2}" y="${Math.round(T.fl/2-8+(H<200?6:0))}" font-size="16" fill="var(--mute)" stroke="var(--bg)" stroke-width="6" paint-order="stroke"></text><text class="z f2" x="${W/2}" y="${Math.round(T.fl/2+22+(H<200?6:0))}" font-size="${eng?26:30}" font-weight="700" fill="var(--ink)" stroke="var(--bg)" stroke-width="6" paint-order="stroke"></text></g><text class="dem" x="${N.form==='schmal'?20:breit?W:0}" y="${breit?18:14}" ${breit?'text-anchor="end"':''} font-size="14" fill="var(--mute)"></text>`;
  el.replaceChildren(T.el);T.$O=[...T.el.querySelectorAll('.orte>g')];T.$F=T.el.querySelector('.tfs');T.$W=T.el.querySelector('.wv');T.$f1=T.el.querySelector('.f1');T.$f2=T.el.querySelector('.f2');T.$wa=T.el.querySelector('.wart');T.$d=T.el.querySelector('.dem');T.ort='';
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
  if(!f.weg&&(!f.land||now-f.landT>(f.q.p===undefined?9000:90000)))f.weg=now;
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
  const ank=A&&(!D||A.w.zeit<=D.z),f=ank?A.a:D&&D.f,z=f&&(ank?A.w.zeit:D.z),m=z&&(z-now)/60000,spaet=!!f&&!ank&&m<1&&tOf(f.time)<now-60000,s=f?`${nKurz(f.place)} ${f.flights[0]} ${ank?'landet':'startet'} ${spaet?(/gate geschl|letzter aufruf/i.test(f.info||'')||now-tOf(f.time)<20*60000?'gleich':'verspätet'):m<59.5?m<1?'jetzt':'in '+nMin(m):'um '+hmMs(z)}`:'';
  // Sein Flugzeug ist gelandet und noch nicht weg: es steht hier, auch wenn es am Boden kein Signal sendet
  const hier=!!f&&!ank&&m<30&&((f.zu&&f.zu.hex&&f.zu.how!=='est'&&!f.zu.weg)||(nAnk(nPaar(f))||{}).da),wd=hier?'':'none';if(T.$wa.getAttribute('display')!==wd)hier?T.$wa.removeAttribute('display'):T.$wa.setAttribute('display','none');
  const a=!f?'Gerade kein Flieger im Inntal':spaet?`Sollte schon um ${esc(f.time)} starten:`:'Gerade kein Flieger im Inntal. Als Nächstes:';if(T.$f1.textContent!==a)T.$f1.textContent=a;if(T.$f2.textContent!==s)T.$f2.textContent=s;
 }
 tSchrift();
}
function tSchrift(){                                                    // Schrift dorthin, wo Platz ist; bleibt möglichst auf ihrer Seite
 const BX=[[T.W/2-26,T.fl-2,T.W/2+26,T.fl+26]];if(N.form==='breit')BX.push([0,0,130,44],[T.W-430,0,T.W,48]);
 if(T.demo)BX.push(N.form==='breit'?[T.W-190,0,T.W,24]:[0,0,190,20]);
 const P=[...T.F.values()].filter(f=>!f.weg);for(const f of P)f.zx=tX(f.km),f.zy=Math.min(tY(f.m),T.fl-11*T.big);
 for(const f of P)BX.push([f.zx-26*T.big,f.zy-13*T.big,f.zx+26*T.big,f.zy+9*T.big]);
 const LN=[];for(const f of P){                                         // Spur, Weg voraus und Lichtkegel möglichst nicht überschreiben
  const s=f.ost?1:-1;for(const [a,b]of f.tr||[])if(!f.land&&(f.k==='arr')===(Math.abs(a)>Math.abs(f.km)))LN.push([tX(a),tY(b)]);
  if(f.k==='arr'&&!f.land)for(let i=1;i<14;i++)LN.push([tX(f.km*(1-i/14)),tY(f.m+(581-f.m)*i/14)]);else if(f.k==='dep'&&!f.boden)for(let i=1;i<6;i++)LN.push([f.zx+s*(30+i*16),f.zy-6*i]);
  if(T.fl-f.zy>34&&!f.land)for(let y=f.zy+16;y<T.fl-6;y+=14)LN.push([f.zx,y]);
  if(f.m<3000&&!f.land)for(let i=1;i<6;i++)LN.push([f.zx+s*(26+i*14)*T.big,f.zy+i*2]);
 }
 for(const f of P){
  tText(f);const w=Math.max(f.$t1.getComputedTextLength(),f.$t2.getComputedTextLength(),f.$t3.textContent?100:0)+2,o=26*T.big+8,vor=f.ost?1:-1;
  const h0=-14*T.big-44,C=(f.k==='arr'?[[0,h0,'m'],[-vor,32],[vor,h0],[-vor,h0],[vor,46],[0,9*T.big+32,'m'],[1.2*vor,30-f.zy],[2.6*vor,h0+14],[2.6*vor,46]]:[[0,h0,'m'],[vor,38],[-vor,h0],[vor,h0],[-vor,60],[0,9*T.big+32,'m'],[-2.2*vor,h0]]).map(([s,y,m],i)=>({i,x:m?-w/2:s>0?o*Math.abs(s):-o*Math.abs(s)-w,y}));
  const frei=c=>{const x=f.zx+c.x,y=f.zy+c.y,r=[x,y-24,x+w,y+(f.$t3.textContent?40:23)];return r[0]>4&&r[2]<T.W-4&&r[1]>2&&r[3]<T.fl-1&&!BX.some(b=>!(r[2]<b[0]||r[0]>b[2]||r[3]<b[1]||r[1]>b[3]))&&r};
  const F=C.map(c=>({c,r:frei(c)})).filter(q=>q.r);for(const q of F)q.n=LN.filter(([a,b])=>a>q.r[0]-4&&a<q.r[2]+4&&b>q.r[1]&&b<q.r[3]).length+Math.max(0,Math.abs(q.c.y)-85)/20;
  F.sort((a,b)=>a.n-b.n||a.c.i-b.c.i);const alt=F.find(q=>q.c.i===f.ci),c=(alt&&alt.n<=F[0].n+1?alt:F[0]||{}).c;f.$tx.style.opacity=c?1:0;
  if(c){BX.push(frei(c));f.ci=c.i;f.zdx=c.x;f.zdy=c.y;if(f.dx==null){f.dx=c.x;f.dy=c.y}}
 }
}
function tText(f){
 const q=f.q,now=Date.now();let a='',b='';
 if(f.k==='arr'){
  if(f.land){a='Gelandet '+hmMs(f.zeit||f.landT)}
  else{const s=q.eta==null?null:Math.max(0,q.eta*60);if(s!=null){const z=now+s*1000;f.lz=f.lz==null||Math.abs(f.lz-z)>9000?z:f.lz+(z-f.lz)*.05;if(T.demo)f.lz=z;const r=Math.max(0,(f.lz-now)/1000);a=r<1?'Jetzt':r<180?`${Math.floor(r/60)}:${String(Math.floor(r%60)).padStart(2,'0')} min`:nMin(r/60)}else a=q.p?nBei(...livePos(q.p)):''}
 }else a=f.boden||q.boden||f.m<1500?'Startet':'Steigflug';
 if(!f.boden&&!f.land)b=`${nZahl(Math.round(f.m/10)*10)} m, ${Math.round(f.gs*1.852/5)*5} km/h`;
 if(f.$t1.textContent!==a)f.$t1.textContent=a;if(f.$t3.textContent!==b)f.$t3.textContent=b;
}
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
  f.$fz.setAttribute('transform',`translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${f.ost?T.big:-T.big} ${T.big}) rotate(${f.nei.toFixed(2)})`);
  f.$licht.style.opacity=arr&&!f.land&&f.m<3000?1:!arr&&f.m<2200?.9:0;f.$rad.style.opacity=f.land||f.boden||arr&&f.m<1350||!arr&&f.m<800?1:0;
  // Spur
  if(!q.p&&T.demo&&!f.land&&!q.boden){f.tr=f.tr||[];const l=f.tr[f.tr.length-1];if(!l||Math.abs(l[0]-f.km)>1.2)f.tr.push([f.km,f.m])}
  const P=(f.tr||[]).filter(a=>arr?Math.abs(a[0])>=Math.abs(f.km)+.4:Math.abs(a[0])<=Math.abs(f.km)-.2).map(([a,b])=>[tX(a),tY(b)]);if(!arr&&!f.boden)P.unshift([T.W/2,T.fl]);
  const hk=(f.ost?-1:1)*22*T.big;if(!f.land)f.$sp.setAttribute('d',P.length?'M'+[...P,[x+hk,y+(arr?-1:2)]].map(([a,b])=>a.toFixed(1)+' '+b.toFixed(1)).join('L'):'');
  if(P.length&&!f.land){f.$lg.setAttribute('x1',P[0][0]);f.$lg.setAttribute('y1',P[0][1]);f.$lg.setAttribute('x2',x);f.$lg.setAttribute('y2',y+.1)}
  // Weg vor ihm: Ankunft bis zur Bahn, Abflug eine Minute voraus
  let z='';if(arr&&!f.land&&!q.boden)z='M'+Array.from({length:17},(_,i)=>{const a=f.km*(1-i/16),b=f.m+(581-f.m)*i/16;return tX(a).toFixed(1)+' '+Math.min(tY(b),T.fl-2).toFixed(1)}).join('L');
  else if(!arr&&!f.boden){const s=f.ost?1:-1,v=f.gs*1.852/60*.8;z=`M${(x+s*30*T.big).toFixed(1)} ${(y-7).toFixed(1)}L${tX(f.km+s*v+s*2).toFixed(1)} ${tY(f.m+Math.max(0,q.vr||0)*.3048*.8).toFixed(1)}`}
  f.$ziel.setAttribute('d',z);
  // Lot zum Boden
  const lot=!f.land&&!f.boden&&T.fl-y>34;f.$lot.style.opacity=lot?.7:0;f.$fuss.style.opacity=lot?1:0;for(const [k,v]of[['x1',x],['x2',x],['y1',y+12*T.big],['y2',T.fl-3]])f.$lot.setAttribute(k,v.toFixed(1));f.$fuss.setAttribute('cx',x.toFixed(1));f.$fuss.setAttribute('cy',T.fl);
  // Lauflicht zur Bahn, sobald es ernst wird (beim Start von der Bahn weg)
  const nah=arr?!f.land&&Math.abs(f.km)<22&&f.m<2600:f.boden||f.m<2000,s=arr?(f.km>0?1:-1):(f.ost?1:-1),x0=T.W/2,le=arr?Math.min(Math.abs(x-x0)-34,T.eng?130:260):T.eng?130:240;f.$lauf.classList.toggle('an',nah&&le>40);
  if(nah&&le>40)f.$li.forEach((c,i)=>{const u=arr?1-i/8:i/8;c.setAttribute('cx',(x0+s*(28+u*le)).toFixed(1));c.setAttribute('cy',T.fl)});
  // Schrift
  tText(f);if(f.dx!=null){const g=starr?1:zu(.35);f.dx+=(f.zdx-f.dx)*g;f.dy+=(f.zdy-f.dy)*g;const w=f.$t1.getComputedTextLength();f.$tx.setAttribute('transform',`translate(${Math.max(4,Math.min(T.W-Math.max(w,60)-4,x+f.dx)).toFixed(1)} ${(y+f.dy).toFixed(1)})`)}
 }
 if(!starr&&(T.F.size||T.sp!==T.spZ))T.raf=requestAnimationFrame(tBild);
}
function tVor(){T.demo=performance.now();for(const f of T.F.values())f.g.remove();T.F.clear();N.tab='ra';if(N.form==='schmal'){st.sel=st.selF=null;N.radar='auto'}else if(N.sicht==='karte'&&N.radar!=='auto')N.radar=N.hoch?'beide':'tal';render()}
function nRadarListe(){
 const b=data&&data.board;if(!b)return '';
 const now=Date.now(),A=(b.arrivals||[]).map(a=>({f:a,w:nAnk(a)})).filter(x=>!x.w.aus&&(!x.w.da||now-x.w.zeit<10*60000)&&x.w.zeit>now-90*60000).sort((x,y)=>(y.w.da?1:0)-(x.w.da?1:0)||x.w.zeit-y.w.zeit);
 const D=(b.departures||[]).filter(f=>nSicht(f)&&nPhase(f));
 const z=(k,f,g,u,r,still)=>{const id=fid(f),auf=N.auf===id;return `<div class="nrz${still?' still':''}"><span><span class="g z">${esc(g)}</span><span class="k">${esc(u)}</span></span>${nSym(f,k)||nIc(k,24,'',still?'still':k)}<span class="r z">${esc(r)}</span>${nVoll(`data-det="${esc(id)}"`,`${g}, ${u}, mehr Infos`,auf)}</div>${auf?nDetail(k==='dep'?f:null,k==='dep'?nPaar(f):f,k==='dep'?ciOf(f):null):''}`};
 const ra=A.map(({f,w})=>z('arr',f,w.da?'gelandet':w.wo&&w.wo!=='unterwegs'?w.wo:'aus '+nOrt(f.place),`${nCode(f.place)?nCode(f.place)+' ':''}${f.flights[0]}, ${w.t}`,w.da||w.m==null?'':w.m<60?nMin(w.m):hmMs(w.zeit),!w.lauf));
 const rd=D.map(f=>z('dep',f,nAmZiel(f)?'in '+nOrt(f.place):nWo(f.p)==='unterwegs'?'nach '+nOrt(f.place):nWo(f.p),`${nCode(f.place)?nCode(f.place)+' ':''}${f.flights[0]}, ${nPhase(f).t}`,nAmZiel(f)?'':'weg'));
 const i=A.findIndex(x=>!x.w.lauf&&!x.w.da);ra.splice(i<0?ra.length:i,0,...rd);
 return ra.length?ra.join(''):'<p class="nkeine">Heute kommt und geht nichts mehr.</p>';
}
// ---------- Computer: der ganze Tag ----------
// Jeder Flug ist ein Balken vom Öffnen bis zum Schließen, mit Landung und Abflug. Balken teilen sich Zeilen, wenn Platz ist:
// je höher der Stapel, desto mehr ist gleichzeitig los.
function nTag(){
 const b=data&&data.board;if(!b||N.form==='schmal')return '';
 const W=Math.max(400,$('#nTa').clientWidth-(N.form==='breit'?40:56));
 const L=nStand().L,mit=new Set(L.map(x=>x.a).filter(Boolean)),A=(b.arrivals||[]).filter(a=>!mit.has(a)).map(a=>({a})),X=[...L,...A].map(x=>({...x,w:nAnk(x.a)}));
 if(!X.length)return '';
 const h=3600e3,T=[];for(const x of X){if(x.c)T.push(x.c.open,x.c.close,fTime(x.f));if(x.w)T.push(x.w.zeit)}
 const now=Date.now(),t0=Math.floor((Math.min(...T)-15*60000)/(h/2))*(h/2),t1=Math.max(...T)+25*60000,px=t=>(t-t0)/(t1-t0)*W,pc=t=>((t-t0)/(t1-t0)*100).toFixed(2)+'%',da=now>t0&&now<t1;
 // Zeilen füllen
 let Z=[];const I=X.map(x=>{
  const lx=x.w&&!x.w.aus?px(x.w.zeit):null,o=x.c?px(x.c.open):(lx??px(x.w.zeit))+10,c=x.c?px(x.c.close):o+95,d=x.f?px(fTime(x.f)):c,g=x.f||x.a,nr=g.flights[0],kz=nKurz(g.place);
  // Platz links und rechts vom gelandeten Flieger, der breitere gewinnt; passt die Flugnummer nicht, dann nur ihre Ziffern oder nur der Ort
  const im=lx!=null&&lx>o-12&&lx<c+12,li=im?lx-11-(o+7):c-o-12,re=im?c-4-(lx+12):-1,pl=Math.max(li,re);let tx=li>=re?o+7:lx+12;
  const w=t=>kz.length*11.5+5+t.length*8,tn=pl>=w(nr)?nr:pl>=w(nr.replace(/^\S+\s*0*/,''))?nr.replace(/^\S+\s*0*/,''):'';
  if(!x.c&&lx!=null&&tx+w(tn)>W)tx=lx-14-w(tn);
  return{x,lx,o,c,d,tx,tn,a0:Math.min(o,tx,lx!=null?lx-10:o),a2:Math.max(x.c?c:tx+w(tn),lx!=null?lx+10:0)}}).sort((p,q)=>p.a0-q.a0);
 const pack=voll=>{Z=[];for(const i of I){i.a1=voll?i.a2:Math.max(i.a2,i.x.f?i.d+12:0);let n=Z.findIndex(e=>e<=i.a0-6);if(n<0)n=Z.push(0)-1;Z[n]=i.a1;i.n=n}},hd=N.form==='breit'?152:140,HZ=innerHeight/N.z;
 // An vollen Tagen (Samstag) zählt nur der Check-in: ohne die Linie bis zum Abflug passen viel mehr nebeneinander, und das Fenster wird höher
 pack(false);const voll=N.dyn&&Z.length*22+hd>HZ*.34;if(voll)pack(true);N.tagMin=Math.round(voll?Math.min(HZ*.42,Z.length*19+hd):Math.min(HZ*.34,Z.length*20+hd-12));   // so hoch, dass unten keine Zeile abgeschnitten ist
 N.tagZ=Z.length;const zh=Math.max(voll?17:20,Math.min(34,Math.floor(($('#nTa').clientHeight-hd)/Math.max(1,Z.length))));   // Zeilen passen sich der Höhe des Fensters an
 // Wie viele Check-ins sind gleichzeitig offen?
 const K=[...new Set(L.filter(x=>!nAus(x.f)).flatMap(x=>[x.c.open,x.c.close]))].sort((p,q)=>p-q),S=[];
 for(let i=1;i<K.length;i++){const m=(K[i-1]+K[i])/2,n=L.filter(x=>!nAus(x.f)&&x.c.open<=m&&x.c.close>m).length,v=S[S.length-1];if(v&&v.n===n)v.b=K[i];else S.push({a:K[i-1],b:K[i],n})}
 const max=Math.max(0,...S.map(s=>s.n)),sp=S.find(s=>s.n===max&&s.b>now),jetzt=S.find(s=>s.a<=now&&s.b>now),jn=jetzt?jetzt.n:0,lu=nLuecken(L).find(g=>g[1]>now);
 const info=[jn?`Jetzt ${jn} offen`:'Jetzt nichts offen',sp&&sp.a>now?`am meisten ${max} um ${hmMs(sp.a)}`:sp&&max>1?'gerade am meisten':'',lu?(lu[0]>now?`Lücke ${hmMs(lu[0])} bis ${hmMs(lu[1])}`:''):''].filter(Boolean).join(', ');
 let std='',wet='';const HW=N.form==='breit'&&N.wetter&&N.wetter.h;
 for(let t=Math.ceil(t0/h)*h;t<t1;t+=h){const frei=!da||Math.abs(px(t)-px(now))>34;if(frei)std+=`<span style="left:${pc(t)}">${+hmMs(t).slice(0,2)}</span>`;const w=HW&&HW[t];if(w&&frei&&(!da||t>now-h))wet+=`<span style="left:${pc(t)}">${w.t}°${NNASS(w.c)?' '+NNASS(w.c):''}</span>`}
 const ic=(x,k,f)=>nIc(k,18,`left:calc(${(x/W*100).toFixed(2)}% - 9px)`,f);
 const zeil=I.map(i=>{const {x}=i,{f,c,a,w}=x,g=f||a,s=!c?'nur':nZu(x)?'zu':c.s==='todo'?'spaeter':'offen',id=fid(g),weg=s==='zu'&&f&&(nFrei(f)||nAus(f)),alt=!f&&w.da||weg;
  const tt=[f&&c?`${f.flights[0]} nach ${f.place}: Check-in ${hmMs(c.open)} bis ${hmMs(c.close)}, ${nAbT(f)}`:'',a?`${a.flights[0]} aus ${a.place}: ${w.t}`:''].filter(Boolean).join(' · ');
  return `<button class="nba ${s}${alt?' alt':''}${N.auf&&N.auf===id?' auf':''}" ${f?`data-auf="${esc(id)}"`:`data-det="${esc(id)}"`} style="top:calc(${i.n}*var(--zh));left:${(i.a0/W*100).toFixed(2)}%;width:${((i.a1-i.a0)/W*100).toFixed(2)}%" title="${esc(tt)}"></button>`+
   `<span class="nbi ${s}${alt?' alt':''}" style="top:calc(${i.n}*var(--zh))">${f&&!nAus(f)?`<i class="li" style="left:${(Math.min(i.o,i.lx??i.o)/W*100).toFixed(2)}%;width:${((Math.max(voll?i.lx??i.c:i.d,i.c)-Math.min(i.o,i.lx??i.o))/W*100).toFixed(2)}%"></i>`:''}${c?`<em style="left:${pc(c.open)};width:${((i.c-i.o)/W*100).toFixed(2)}%"></em>`:''}<span class="na" style="left:${(i.tx/W*100).toFixed(2)}%"><b class="z">${esc(nKurz(g.place))}</b>${esc(i.tn)}</span>${a&&!w.aus?ic(i.lx,'arr',w.da||alt?'still':'arr'):''}${f&&!nAus(f)&&!voll?ic(i.d,'dep',nFrei(f)?'still':'dep'):''}</span>`}).join('');
 return `<div class="kopf"><h2 class="z">Der ganze Tag</h2><span class="inf">${info}</span><span class="leg">${nIc('arr',20)}Flieger landet</span><span class="leg"><i></i>Check-in</span>${voll?'':`<span class="leg">${nIc('dep',20)}Abflug</span>`}</div>
<div class="bahn"><div class="std">${std}${da?`<span class="j" style="left:${pc(now)}">${hmMs(now)}</span>`:''}</div>${wet?`<div class="std wet">${wet}</div>`:''}
<div class="dic" title="So viele Check-ins sind gleichzeitig offen">${S.filter(s=>s.n).map(s=>`<span class="${s.b<=now?'alt':s.a<=now?'jetzt':''}" style="left:${pc(s.a)};width:${((s.b-s.a)/(t1-t0)*100).toFixed(2)}%;--v:${(s.n/max).toFixed(2)}">${px(s.b)-px(s.a)>13?s.n:''}</span>`).join('')}</div>
<div class="zln${zh<28?' eng':''}" style="--zh:${zh}px;height:calc(${Z.length}*var(--zh))">${zeil}</div>${da?`<i class="jl" style="left:${pc(now)}"></i>`:''}</div>`;
}
// ---------- Check-in-Tafel: alle Check-ins des Tages auf einem Bild, für ein Display an der Wand ----------
// Jede Zeile sieht gleich aus und bleibt den ganzen Tag an ihrem Platz (sortiert nach dem Öffnen). Nichts bewegt sich, nur die Farbe zeigt, was offen ist.
function nTafel(){
 const B=data&&data.board,now=Date.now();if(!B)return `<div class="ko"><h2 class="z">Check-in</h2></div><p class="nkeine">${loadErr?'Flugtafel nicht erreichbar':'Lade Flüge …'}</p>`;
 const L=nStand().L.sort((x,y)=>x.c.open-y.c.open||x.c.close-y.c.close||x.c.std-y.c.std),n=Math.max(1,L.length),gz=Math.max(1,Math.min(innerWidth/1920,innerHeight/1080)),W=innerWidth-56,H=innerHeight-92*gz,zahl=L.filter(x=>!nAus(x.f)&&x.c.open<=now&&x.c.close>now).length;
 // So viele Spalten, dass die Schrift am größten wird. 1 em = 10 px bei normaler Größe
 const [em,sp]=[1,2,3,4].map(c=>[Math.min((H-14)/(Math.ceil(n/c)*5.1+3.2),(W-(c-1)*28)/c/55,19*gz),c]).sort((p,q)=>q[0]-p[0]||p[1]-q[1])[0],je=Math.ceil(n/sp),ho=Math.min((H-14)/em/je-3.2/je-.3,6.4);
 const zeile=({f,c,a})=>{
  const w=nAnk(a),aus=nAus(f),zu=c.close<=now,of=!aus&&!zu&&c.open<=now,gl=of&&nBis(c.close)<=10,spaet=!aus&&!zu&&(nNeu(f)?'Abflug '+hmMs(fTime(f)):/verspätet|delayed/i.test(f.info||'')?'verspätet':''),k=aus?'gestrichen':zu?'fertig':spaet||nKommt(a,w);
  return `<li class="${aus?'aus':zu?'fe':gl?'gl':of?'of':''}"><b class="z o">${esc(nKurz(f.place))}</b><span class="n">${esc(f.flights[0])}</span><span>${hmMs(c.open)}</span><b>${hmMs(c.close)}</b><span class="k${spaet||k==='im Landeanflug'?' w':''}">${esc(k)}</span></li>`};
 const teile=Array.from({length:sp},(_,i)=>L.slice(i*je,(i+1)*je)).filter(t=>t.length);
 const tag=new Intl.DateTimeFormat('de-AT',{timeZone:'Europe/Vienna',weekday:'long',day:'numeric',month:'long'}).format(new Date(tOf('12:00'))),alt=$('#staleBoard').textContent;
 return `<div class="ko" style="zoom:${gz.toFixed(3)}"><h2 class="z">Check-in</h2><span class="tag">${esc(tag)}</span>${alt?`<span class="alt">${esc(alt)}</span>`:`<span class="leg"><i class="of"></i>${zahl} offen</span><span class="leg"><i class="gl"></i>schließt gleich</span><span class="leg"><i></i>kommt noch</span>`}<b class="z uhr">${hmMs(now)}</b><button class="zu" data-tafel="aus" title="Zurück zur normalen Ansicht" aria-label="Zurück zur normalen Ansicht">${NKREUZ}</button></div>`+
  (L.length?`<div class="sp" style="font-size:${em.toFixed(2)}px;--ho:${ho.toFixed(2)}em;grid-template-columns:repeat(${teile.length},minmax(0,1fr))">${teile.map(t=>`<div><p><span>Flug</span><span>ab</span><span>bis</span></p><ol>${t.map(zeile).join('')}</ol></div>`).join('')}</div>`:'<p class="nkeine">Heute kein Check-in</p>');
}
// ---------- Uhr und Wetter (nur am Computer) ----------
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
function nWetter(){
 const w=N.wetter;if(!w||Date.now()-w.at>2*3600e3)return '';
 const c=w.c,h=3600e3,jetzt=NNASS(c.weather_code),nx=Object.entries(w.h).map(([t,x])=>[+t,x]).filter(([t])=>t>Date.now()&&t<Date.now()+10*h).sort((a,b)=>a[0]-b[0]).find(([,x])=>jetzt?NNASS(x.c)!==jetzt:NNASS(x.c));
 return `<b class="z">${nGrad(c.temperature_2m)}°</b><span>${NWMO[c.weather_code]||''}${nx?`, ab ${+hmMs(nx[0]).slice(0,2)} Uhr ${NWMO[nx[1].c].replace('starker ','')}`:''}<br>${c.wind_speed_10m<5?'kaum Wind':`${NWIND(c.wind_direction_10m)}wind ${Math.round(c.wind_speed_10m)} km/h`}${c.wind_gusts_10m>=35?`, Böen ${Math.round(c.wind_gusts_10m)}`:''}</span>`;
}
function nInfo(){
 const d=new Date().toLocaleDateString('de-AT',{timeZone:'Europe/Vienna',weekday:'long',day:'numeric',month:'long'}),u=nUhr();
 return `<div class="nin"><div class="o"><span>${d}</span><button class="nrd" data-n="ein" aria-label="Einstellungen">${NRAD}</button></div><b class="z uhr">${hmMs(Date.now())}</b><div class="wtr">${/^Stand/.test(u)?`<span>Flugtafel: ${u}</span>`:nWetter()}</div></div>`;
}
// ---------- Einstellungen ----------
const NKREUZ='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/></svg>';
const nWahl=(k,v,o)=>`<div class="nwa" role="group">${o.map(([w,t])=>`<button data-w="${k}" data-v="${w}" aria-pressed="${String(w)===String(v)}">${t}</button>`).join('')}</div>`;
function nEinst(){
 const bx=$('#nEin');if(bx.hidden)return;
 const ab=(t,x)=>`<section><h3>${t}</h3>${x}</section>`,fe=(t,k,x)=>`<div class="fe"><span>${t}${k?`<small>${k}</small>`:''}</span>${x}</div>`,we=(n,t,k)=>`<button class="we" data-e="${n}"><span>${t}<small>${k}</small></span><i aria-hidden="true"></i></button>`;
 const mel=melAn(),nt=NT.err||(ntPerm()==='denied'?'Vom Browser gesperrt. In den Website-Einstellungen erlauben.':mel&&!MEL.push?'Dieser Browser meldet nur, solange Bandplan offen ist.':'Kommen auch, wenn Bandplan zu ist. „Heute“ endet um Mitternacht.');
 const y=bx.querySelector('.blatt').scrollTop;
 bx.querySelector('.blatt').innerHTML=`<div class="ko"><h2 class="z">Einstellungen</h2><button class="zu" data-e="zu" aria-label="Schließen">${NKREUZ}</button></div>`+
 ab('Check-in',we('zeiten','Zeiten pro Airline','Wann öffnet und schließt es, welche Airlines zählen')+fe('Groß anzeigen, wenn er bald schließt','',nWahl('gross',N.gross,[[15,'15 min'],[30,'30 min'],[45,'45 min'],[60,'60 min']]))+fe('Liste zeigt','',nWahl('liste',N.liste,[['ci','Check-ins'],['reihe','Alles der Reihe nach']])))+
 ab('Meldungen',`<small>${esc(nt)}</small>`+fe('Meldungen schicken','',nWahl('mel_wie',mel?MEL.wie:'aus',[['aus','Aus'],['heute','Heute'],['immer','Immer']]))+(mel?fe('Check-in öffnet','',nWahl('mel_auf',MEL.auf,[[1,'An'],[0,'Aus']]))+fe('Bevor ein Check-in schließt','',nWahl('mel_zu',MEL.zu,[[0,'Aus'],[5,'5 min'],[10,'10 min'],[15,'15 min'],[20,'20 min']]))+fe('Flieger landet','Wenn er am Boden ist oder so lange vorher',nWahl('mel_land',MEL.land,[[0,'Aus'],[1,'Gelandet'],[5,'5 min'],[10,'10 min'],[15,'15 min']])):''))+
 ab('Radar',fe('Karte zeigt rundherum','',nWahl('umkreis',st.range,[[50,'50 km'],[100,'100 km'],[200,'200 km'],[1000,'Europa']]))+fe('Flieger auf der Karte','',nWahl('andere',st.others?1:0,[[0,'Nur Innsbruck'],[1,'Alle']]))+we('vor','Inntal-Vorführung','Eine Landung und ein Start im Zeitraffer'))+
 ab('Anzeige',fe('Farben','',nWahl('thema',N.thema,[['auto','Wie Gerät'],['hell','Hell'],['dunkel','Dunkel']]))+('wakeLock' in navigator?fe('Bildschirm','Bleibt an, solange Bandplan offen ist',nWahl('wach',N.wach?1:0,[[0,'Normal'],[1,'Immer an']])):'')+(N.form!=='schmal'&&document.fullscreenEnabled?fe('Fenster','',nWahl('voll',document.fullscreenElement?1:0,[[0,'Normal'],[1,'Vollbild']])):''))+
 (N.form!=='schmal'?ab('Ansicht am Computer',fe('Check-in-Tafel','Alle Check-ins des Tages auf einem Bild, ohne Bewegung. Für ein Display: Adresse mit ?tafel am Ende öffnen',nWahl('tafel',N.tafel?1:0,[[1,'An'],[0,'Aus']])))+ab('Fenster am Computer',`<small>Verschieben, Größe ändern und ausblenden: mit dem Stift rechts oben.</small>`+fe('Laufschrift „Als Nächstes“','',nWahl('ticker',N.ticker?1:0,[[1,'An'],[0,'Aus']]))+fe('Größe der Fenster','',nWahl('dyn',N.dyn?1:0,[[1,'Passt sich an'],[0,'Bleibt fest']]))+fe('Anordnung','',nWahl('anord',nOb()&&N.art!=='eigen'?'oben':N.art,[['standard','Standard'],['unter','Tag ganz unten'],...(N.form==='breit'?[['oben','Check-ins groß oben']]:[]),...(N.art==='eigen'?[['eigen','Eigene']]:[])]))+`<div class="fe"><span>Sichtbar</span><div class="nwa viel" role="group">${fAlle().map(p=>`<button data-w="fenster" data-v="${p}" aria-pressed="${!N.zu[p]}">${FEN[p][1]}</button>`).join('')}</div></div>`):'')+
 ab('Daten',we('quellen','Datenquellen','Woher Flieger und Flugtafel kommen, Zustand gerade'))+NUEBER;
 bx.querySelector('.blatt').scrollTop=y;
}
// Name und Wohnort: Offenlegung nach § 25 Mediengesetz für kleine private Websites
const nLink=(u,t)=>`<a href="${u}" target="_blank" rel="noopener">${t}</a>`;
const NUEBER=`<div class="cr"><p><b>Bandplan</b> ${FASSUNG}<br>Philipp Pfitscher, Innsbruck. Privates Hobbyprojekt, nicht kommerziell, kein Angebot des Flughafens oder einer Airline. Alle Angaben ohne Gewähr.</p>
<p><b>Datenschutz:</b> Keine Cookies, keine Besuchsmessung. Einstellungen bleiben auf diesem Gerät, die Check-in-Zeiten liegen zusätzlich auf dem Server von Bandplan. Wie bei jedem Aufruf im Internet sehen die beteiligten Dienste deine IP-Adresse: GitHub (Website), Cloudflare (Server), am Computer Open-Meteo (Wetter) und adsb.lol, falls der Server ausfällt. Tritt ein Fehler auf, geht nur der Fehlertext an den Server. Schaltest du Meldungen ein, merkt sich der Server die Zustelladresse deines Browsers, bis du sie ausschaltest („Heute“: bis Mitternacht). Zugestellt werden sie verschlüsselt über den Dienst des Browsers, bei Chrome Google.</p>
<p><b>Quellen:</b> Flugtafel ${nLink('https://www.innsbruck-airport.com/','Flughafen Innsbruck')}. Flugzeugpositionen ${nLink('https://flyitalyadsb.com/','FlyItalyADSB')} (${nLink('https://creativecommons.org/licenses/by-sa/4.0/','CC BY-SA 4.0')}) und ${nLink('https://adsb.lol/','adsb.lol')} (${nLink('https://opendatacommons.org/licenses/odbl/1-0/','ODbL 1.0')}). Zeiten an anderen Flughäfen: deren öffentliche Flugtafeln (Wien, London Gatwick, Amsterdam Schiphol, Düsseldorf, Brüssel, Rotterdam, Hamburg, Helsinki, Stockholm, Göteborg), sonst ${nLink('https://aerodatabox.com/','AeroDataBox')}. Wetter ${nLink('https://open-meteo.com/','Open-Meteo')} (CC BY 4.0). Karte ${nLink('https://www.naturalearthdata.com/','Natural Earth')} (gemeinfrei). Schrift ${nLink('fonts/OFL-Barlow.txt','Barlow')} (SIL Open Font License).</p></div>`;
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
let nVor=null;
function nEinAuf(auf){const b=$('#nEin');if(auf){nVor=document.activeElement;b.hidden=false;nEinst();b.querySelector('.zu').focus({preventScroll:true})}else if(!b.hidden){b.hidden=true;if(nVor&&nVor.isConnected)nVor.focus({preventScroll:true})}}
async function nWaehle(k,v){
 if(k==='liste'){N.liste=v;store.set('neuListe',v)}
 else if(k==='anord'){if(v!=='eigen'){if(N.form==='breit'){N.oben=v==='oben';store.set('neuOben',N.oben);if(v==='oben')v='standard'}store.del('neuAnord_'+fArt());store.del('neuTal_'+fArt());N.talH=0;if(v==='standard')store.del('neuFenster_'+fArt());else store.set('neuFenster_'+fArt(),{b:fVor(v),art:v});nBau()}}
 else if(k==='ticker'){N.ticker=v==='1';store.set('neuTicker',N.ticker)}
 else if(k==='dyn'){N.dyn=v==='1';store.set('neuDyn',N.dyn)}
 else if(k==='fenster'){N.zu[v]?fHer(v):fAus(v);return}
 else if(k==='gross'){N.gross=+v;store.set('neuGross',N.gross)}
 else if(k==='netz'){NETZ.wahl=v;store.set('srcpos',v);LIVE.ac=null;LIVE.weiter=0;laden().then(nQuellen);nQuellen();return}
 else if(k.startsWith('mel_'))await melStell(k.slice(4),v);
 else if(k==='umkreis'){st.range=+v;store.set('range',st.range);if(N.mapInit)setRange(st.range);syncLeise()}
 else if(k==='andere'){st.others=v==='1';store.set('others2',st.others);syncLeise()}
 else if(k==='thema'){N.thema=v;store.set('neuThema',v);nThema()}
 else if(k==='tafel'){nTafelAn(v==='1');if(v==='1')nEinAuf(false);return}
 else if(k==='wach'){N.wach=v==='1';store.set('neuWach',N.wach);nWach()}
 else if(k==='voll'){try{if(v==='1')await document.documentElement.requestFullscreen();else if(document.fullscreenElement)await document.exitFullscreen()}catch(e){}}
 nEinst();render();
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
document.addEventListener('visibilitychange',()=>{if(!document.hidden){nWach();nWetterHolen()}});
document.addEventListener('fullscreenchange',()=>nEinst());
// Landung melden, nur wenn der Server es nicht tut – je Flug einmal
function nLandCheck(){
 if(!melAn()||MEL.push||!MEL.land||!data||!data.board)return;
 for(const a of data.board.arrivals||[]){const w=nAnk(a),g=MEL.land===1;if(!w||w.aus||(g?!w.da||Date.now()-w.zeit>15*60000:w.da||w.m==null||w.m>MEL.land))continue;meldeSelbst('land:'+a.flights[0]+'@'+a.time+'@'+(data.board.day||''),g?`${nKurz(a.place)} ist gelandet`:w.m<1?`${nKurz(a.place)} landet jetzt`:`${nKurz(a.place)} landet in ${nMin(w.m)}`,`${a.flights[0]} um ${hmMs(w.zeit)}`)}
}
// ---------- Zeichnen und Bedienen ----------
// ---------- Computer: jedes Fenster frei verschieben und in der Größe ziehen ----------
// Der Platz ist ein Baum aus Reihen ('r', nebeneinander) und Spalten ('c', übereinander): {d,k:[Kinder],g:[Anteile]}, die Blätter sind die Fenster.
// So gibt es nie Lücken oder Überlappungen, und jede Kante zwischen zwei Fenstern lässt sich ziehen. Gemerkt je Bildschirmart.
const FEN={kopf:['#nKopf','Nächste Check-ins'],liste:['#nCiL','Check-ins'],radar:['#nRad','Radar'],ank:['#nFa','Ankünfte'],abf:['#nFd','Abflüge'],tag:['#nTa','Der ganze Tag']};
const fR=(k,g)=>({d:'r',k,g}),fC=(k,g)=>({d:'c',k,g}),fAlle=()=>nOb()?['kopf','liste','radar','ank','abf','tag']:['liste','radar','ank','abf','tag'];
const fArt=()=>N.form+(N.form==='breit'&&!N.oben?'L':'');                // jede Bildschirmart merkt sich ihre Aufteilung selbst
function fVor(art){                                                     // fertige Anordnungen
 if(nOb()){
  const kh=Math.min(.25,274*N.z/innerHeight),th=Math.min(.3,330*N.z/innerHeight),l=500*N.z/innerWidth,r=460*N.z/innerWidth;
  return fC(['kopf',art==='unter'?fR(['liste',fC(['radar',fR(['ank','abf'],[1,1])],[.56,.44])],[l,1-l]):fR(['liste','radar',fC(['ank','abf'],[1,1])],[l,1-l-r,r]),'tag'],[kh,1-kh-th,th]);
 }
 const l=N.form==='breit'?Math.min(.3,470*N.z/innerWidth):Math.min(.36,410/innerWidth);
 if(N.form==='breit'&&art!=='unter')return fR(['liste',fC(['radar',fR(['ank','abf'],[1,1]),'tag'],[.42,.32,.26])],[l,1-l]);
 return art==='unter'?fC([fR(['liste',fC(['radar',fR(['ank','abf'],[1,1])],[.52,.48])],[l,1-l]),'tag'],[.7,.3]):fR(['liste',fC(['radar',fR(['ank','abf'],[1,1]),'tag'],[.37,.35,.28])],[l,1-l]);
}
function fGlatt(n){                                                     // gleiche Richtung ineinander wird eine Ebene
 if(typeof n==='string')return n;const k=[],g=[];
 n.k.forEach((c,i)=>{c=fGlatt(c);if(typeof c!=='string'&&c.d===n.d){const s=c.g.reduce((a,b)=>a+b,0);c.k.forEach((x,j)=>{k.push(x);g.push(n.g[i]*c.g[j]/s)})}else{k.push(c);g.push(n.g[i])}});
 return k.length>1?{d:n.d,k,g}:k[0];
}
function fWeg(n,p){                                                     // Fenster herausnehmen, die Nachbarn übernehmen den Platz
 if(typeof n==='string')return n===p?null:n;const k=[],g=[];
 n.k.forEach((c,i)=>{c=fWeg(c,p);if(c){k.push(c);g.push(n.g[i])}});return k.length>1?{d:n.d,k,g}:k[0]||null;
}
const fNeben=(n,p,s,a=1,b=1)=>({d:s==='l'||s==='r'?'r':'c',k:s==='l'||s==='t'?[p,n]:[n,p],g:s==='l'||s==='t'?[a,b]:[b,a]});
const fRect=(n,O)=>typeof n==='string'?O[n]:n.k.map(c=>fRect(c,O)).reduce((a,b)=>{const x=Math.min(a[0],b[0]),y=Math.min(a[1],b[1]);return[x,y,Math.max(a[0]+a[2],b[0]+b[2])-x,Math.max(a[1]+a[3],b[1]+b[3])-y]});
// Fenster p neben z setzen. Es behält möglichst seine Größe; in derselben Reihe geben alle anderen gleichmäßig Platz her. O = Lage ohne p
function fEin(n,z,p,s,ich,O){
 const q=s==='l'||s==='r',gr=T=>Math.max(Math.min(fMin(p,q?0:1),T*.5),Math.min(T*.6,q?ich.width:ich.height));
 if(typeof n==='string'){if(n!==z)return n;const T=O[z][q?2:3],a=gr(T);return fNeben(n,p,s,a,T-a)}
 const i=n.k.indexOf(z);if(i<0||(n.d==='r')!==q)return{d:n.d,k:n.k.map(c=>fEin(c,z,p,s,ich,O)),g:n.g};
 const S=n.k.map(c=>fRect(c,O)[q?2:3]),L=S.reduce((a,b)=>a+b,0),a=gr(L),k=n.k.slice(),g=S.map(v=>v*(L-a)/L),x=s==='l'||s==='t'?i:i+1;k.splice(x,0,p);g.splice(x,0,a);return{d:n.d,k,g};
}
const fTausch=(n,a,b)=>typeof n==='string'?(n===a?b:n===b?a:n):{d:n.d,k:n.k.map(c=>fTausch(c,a,b)),g:n.g};
function fPruef(n,da=new Set()){                                        // Gemerktes prüfen: jedes Fenster genau einmal
 if(typeof n==='string')return fAlle().includes(n)&&!da.has(n)&&da.add(n)?n:null;
 if(!n||!Array.isArray(n.k)||!Array.isArray(n.g)||!/^[rc]$/.test(n.d))return null;
 const k=[],g=[];n.k.forEach((c,i)=>{c=fPruef(c,da);if(c){k.push(c);g.push(n.g[i]>0?+n.g[i]:.2)}});return k.length>1?{d:n.d,k,g}:k[0]||null;
}
// Ausgeblendete Fenster: N.zu = {Fenster:{b:Aufteilung davor, n:Nachbar, s:Seite, w, h}}. Sie liegen als Knopf in der Leiste unten.
const fBl=n=>typeof n==='string'?[n]:n.k.flatMap(fBl),fForm=n=>typeof n==='string'?n:n.d+'('+n.k.map(fForm).join()+')';
function fZurueck(alt,p,jetzt){                                         // an die alte Stelle setzen; was inzwischen in der Größe geändert wurde, bleibt
 if(alt===p)return p;if(typeof alt==='string'||!fBl(alt).includes(p))return jetzt;
 const i=alt.k.findIndex(c=>fBl(c).includes(p)),su=g=>g.reduce((a,b)=>a+b,0);
 if(alt.k[i]!==p){const k=jetzt.k.slice();k[i]=fZurueck(alt.k[i],p,k[i]);return{d:jetzt.d,k,g:jetzt.g.slice()}}
 const rest=alt.g.filter((_,x)=>x!==i);if(rest.length===1){const k=[jetzt];k.splice(i,0,p);return{d:alt.d,k,g:alt.g.slice()}}
 const k=jetzt.k.slice(),f=su(rest)/su(jetzt.g),g=jetzt.g.map(v=>v*f);k.splice(i,0,p);g.splice(i,0,alt.g[i]);return{d:alt.d,k,g};
}
const fOhne=()=>{let b=N.voll;for(const x in N.zu)b=fWeg(b,x);return fGlatt(JSON.parse(JSON.stringify(b)))};   // N.voll = ganze Aufteilung, solange nichts verschoben oder in der Größe geändert wurde
function fAus(p){
 const da=fBl(N.bau);if(da.length<2||!da.includes(p))return;const q=x=>$(`#nGr .fen[data-p=${x}]`).getBoundingClientRect(),r=q(p),alt=JSON.parse(JSON.stringify(N.bau));
 let v=null;(function f(n){if(typeof n==='string')return;const i=n.k.indexOf(p);if(i<0)return n.k.forEach(f);const c=n.k[i?i-1:1];v={n:fBl(c)[0],s:n.d==='r'?(i?'r':'l'):i?'b':'t'}})(alt);
 if(!Object.keys(N.zu).length)N.voll=alt;N.zu[p]={b:alt,...v,w:Math.round(r.width),h:Math.round(r.height)};N.bau=N.voll?fOhne():fGlatt(fWeg(N.bau,p));fMerk(N.voll);nBau();render();nEinst();const b=$(`#nZu [data-her=${p}]`);if(b)b.focus({preventScroll:true});
}
function fHer(p){
 const z=N.zu[p];if(!z||N.form==='schmal')return;delete N.zu[p];if(N.voll){N.bau=fOhne();fMerk(Object.keys(N.zu).length?N.voll:null);nBau();render();nEinst();return}const da=fBl(N.bau),G=$('#nGr').getBoundingClientRect();let alt=z.b,neu=null;
 for(const x of fBl(alt))if(x!==p&&!da.includes(x))alt=fWeg(alt,x);
 const ohne=fWeg(alt,p);if(ohne&&fForm(ohne)===fForm(N.bau))neu=fZurueck(alt,p,N.bau);else if(ohne&&fForm(fGlatt(ohne))===fForm(N.bau))neu=alt;
 else if(da.includes(z.n))neu=fEin(N.bau,z.n,p,z.s,{width:z.w,height:z.h},fLage(N.bau,0,0,G.width,G.height));else neu=fNeben(N.bau,p,'b',Math.max(fMin(p,1),Math.min(z.h,G.height*.4)),G.height);
 if(ohne&&(fForm(ohne)===fForm(N.bau)||fForm(fGlatt(ohne))===fForm(N.bau)))for(const x in N.zu)if(fBl(z.b).includes(x))N.zu[x].b=z.b;   // später Ausgeblendete kennen damit auch dieses Fenster wieder
 N.bau=fGlatt(neu);fMerk();nBau();render();nEinst();
}
function fAlt(){                                                        // Anordnung aus den ersten Versionen übernehmen
 const o=store.get('neuAnord_'+fArt(),null);if(!o||!o.z)return null;
 const S=z=>{const k=(o.z[z]||[]).map(p=>p==='tafel'?fR(['ank','abf'],[1,1]):p);return k.length?k.length>1?{d:z==='unten'?'r':'c',k,g:k.map(()=>1)}:k[0]:null};
 const l=S('links'),m=S('mitte'),r=S('rechts'),u=S('unten'),lw=o.w&&o.w.links||.27,rw=o.w&&o.w.rechts||.22,R=(L)=>{const x=L.filter(q=>q[0]);return x.length>1?{d:'r',k:x.map(q=>q[0]),g:x.map(q=>q[1])}:x.length?x[0][0]:null};
 let b;if(u&&l&&m&&o.u&&!o.u.l)b=R([[l,lw],[{d:'c',k:[R([[m,1-lw-rw],[r,rw]]),u],g:[.7,.3]},1-lw]]);else{const x=R([[l,lw],[m,1-lw-(r?rw:0)],[r,rw]]);b=x&&u?{d:'c',k:[x,u],g:[.7,.3]}:x||u}
 return b&&N.form==='breit'?{d:'c',k:['kopf',b],g:[.24,.76]}:b;
}
function fLad(){
 const s=store.get('neuFenster_'+fArt(),null);let b=fPruef(s&&s.b),art=s&&s.art||'eigen';N.zu={};N.voll=null;if(b&&s.zu)for(const p of fAlle())if(s.zu[p]&&s.zu[p].b&&!fBl(b).includes(p)){N.zu[p]=s.zu[p];N.voll=s.voll||null}
 if(!b&&(b=fPruef(fAlt())))art='eigen';
 if(!b){b=fVor('standard');art='standard'}else if(art==='unter')b=fVor('unter');
 const da=fBl(b);for(const p of fAlle())if(!da.includes(p)&&!N.zu[p])b={d:'c',k:[b,p],g:[.75,.25]};
 N.art=art;return fGlatt(b);
}
// Kleinste sinnvolle Größe [Breite, Höhe] je Fenster, für eine Gruppe zusammengerechnet
const FMIN={kopf:[400,120],liste:[350,150],radar:[320,200],ank:[250,110],abf:[250,110],tag:[430,170]};
const fMin=(n,x)=>typeof n==='string'?Math.round((n==='tag'&&x&&N.dyn?Math.max(FMIN.tag[1],N.tagMin||0):FMIN[n][x])*(N.form==='breit'&&n!=='kopf'?N.z:1)):n.k.map(c=>fMin(c,x)).reduce((a,b)=>(n.d==='r')===(x===0)?a+b+1:Math.max(a,b));
// Rechnet aus, wo jedes Fenster bei einer Anordnung läge (für die Vorschau)
function fLage(n,x,y,w,h,o={}){
 if(typeof n==='string'){o[n]=[x,y,w,h];return o}
 const r=n.d==='r',L=r?w:h,M=n.k.map(c=>fMin(c,r?0:1)),s=n.g.reduce((a,b)=>a+b,0);let S=n.g.map(g=>g/s*L);
 if(M.reduce((a,b)=>a+b,0)<=L)for(let q=0;q<4;q++){const fest=S.map((v,i)=>v<=M[i]),f=M.reduce((a,b,i)=>a+(fest[i]?b:0),0),g=n.g.reduce((a,b,i)=>a+(fest[i]?0:b),0);S=S.map((v,i)=>fest[i]?M[i]:n.g[i]/g*(L-f))}
 let p=r?x:y;n.k.forEach((c,i)=>{r?fLage(c,p,y,S[i],h,o):fLage(c,x,p,w,S[i],o);p+=S[i]});return o;
}
const fMerk=(voll=null)=>{N.art='eigen';N.voll=voll;store.set('neuFenster_'+fArt(),{b:N.bau,art:'eigen',zu:N.zu,voll})};
const FGRIFF='<svg width="22" height="10" viewBox="0 0 22 10" aria-hidden="true"><g fill="currentColor"><circle cx="3" cy="2" r="1.6"/><circle cx="11" cy="2" r="1.6"/><circle cx="19" cy="2" r="1.6"/><circle cx="3" cy="8" r="1.6"/><circle cx="11" cy="8" r="1.6"/><circle cx="19" cy="8" r="1.6"/></g></svg>';
// Leiste unten: nur beim Anpassen der Fenster, oder wenn das Fenster mit dem Zahnrad ausgeblendet ist
function nLeiste(){
 const L=$('#nZu'),gr=N.form!=='schmal',zu=gr?fAlle().filter(p=>N.zu[p]):[],rad=gr&&!!N.zu[nOb()?'kopf':'liste'];L.hidden=!gr||!N.anp&&!rad;if(L.hidden){L.innerHTML='';return}
 L.innerHTML=(N.anp?'<b>Fenster anpassen</b><span class="hilfe">Verschieben an den sechs Punkten, Größe am Strich dazwischen, ausblenden mit dem X.</span>':'')+(zu.length?`<span>Ausgeblendet</span>${zu.map(p=>`<button data-her="${p}" title="${FEN[p][1]} wieder anzeigen"><i aria-hidden="true">+</i>${FEN[p][1]}</button>`).join('')}`:'')+(N.anp?'<button class="fertig" data-fertig>Fertig</button>':`<button class="nrd" data-n="ein" aria-label="Einstellungen">${NRAD}</button>`);
}
function nTafelAn(an){if(an&&N.anp)nAnpassen(false);N.tafel=an;store.set('neuTafel',an);if(!an&&/[?&]tafel/.test(location.search))history.replaceState(null,'',location.pathname);N.html={};nWach();render();nEinst()}
function nAnpassen(an){if(N.anp===an||N.form==='schmal')return;N.anp=an;$('#nStift').setAttribute('aria-pressed',String(an));nBau();render()}
// ---------- Automatik: das Inntal erscheint nur, wenn dort bald ein Flieger zu sehen ist, und die Fenster teilen sich den Platz neu ----------
const nSanft='cubic-bezier(.3,.7,.2,1)';
// Am Handy hat nur eine Ansicht Platz: dort zählt erst, wer wirklich im Bild ist (oder in 6 min landet), sonst ist die Karte nützlicher
function nTalAktiv(){
 const eng=N.form==='schmal';
 if(T.demo)return true;const b=data&&data.board;if(!b)return false;const now=Date.now();let an=tJetzt().length>0;
 if(!an)an=planes.some(p=>{if(kindOf(p)!=='arr'||p.ghost||p.ground)return false;const e=nEta(p);return e!=null&&e<(eng?6:11)});           // gleich im Tal
 N.gate=N.gate||{};if(!an&&!eng)an=(b.departures||[]).some(f=>{if(nFrei(f)||nAus(f)||!/gate geschl/i.test(f.info||''))return false;const id=fid(f);return now-(N.gate[id]=N.gate[id]||now)<25*60000});   // Gate zu: startet gleich
 if(an)N.talBis=now+60000;return now<N.talBis;
}
// Höhe des Radars ändern: die Fenster darüber und darunter geben Platz her oder bekommen ihn. N.bau (die eigene Aufteilung) bleibt, wie sie ist
// So hoch wäre ein Fenster, damit alles hineinpasst (ohne aufgeklappte Infos)
const fWill=(n,O)=>{
 if(typeof n!=='string')return n.k.map(k=>fWill(k,O)).reduce((a,b)=>n.d==='r'?Math.max(a,b):a+b);
 const z=N.form==='breit'?N.z:1,e=$(FEN[n][0]);if(n==='tag')return(150+(N.tagZ||0)*(N.form==='breit'?32:30))*z;if(n==='kopf'||!e)return O[n][3];
 const R=[...e.querySelectorAll('.nfz,.nz,.nmehr,.npa,.ngr')].filter(x=>x.offsetParent),er=e.querySelector('.nfz,.nz');if(!er)return Math.min(O[n][3],150*z);const h=e.getBoundingClientRect().top-e.scrollTop,l=er.getBoundingClientRect(),kopf=l.top-(e.scrollHeight>e.clientHeight?h:e.getBoundingClientRect().top);
 return kopf+R.filter(x=>!x.closest('.fk')).reduce((a,x)=>a+x.getBoundingClientRect().height,0)+14;
};
function fDyn(ziel,O){
 const w=$('#nGr .fen[data-p=radar]');if(!w)return false;let e=w;while(e.parentElement&&e.parentElement.id!=='nGr'&&!e.parentElement.classList.contains('c'))e=e.parentElement;
 const c=e.parentElement;if(!c||c.id==='nGr')return false;const n=c._n,E=[...c.children].filter(x=>!x.classList.contains('tr')),i=E.indexOf(e),S=n.k.map(k=>fRect(k,O)[3]),M=n.k.map(k=>fMin(k,1)),ges=S.reduce((a,b)=>a+b,0);
 if(ziel==='frei'){                                                      // kein Inntal: jedes Fenster wird so hoch wie sein Inhalt, den Rest bekommt die Karte, mindestens aber knapp die Hälfte der Spalte
  const kart=Math.max(M[i],Math.min(S[i],ges*.46)),W=S.map((v,x)=>x===i?0:Math.max(M[x],fWill(n.k[x],O))),su=W.reduce((a,b)=>a+b,0),platz=ges-kart;
  if(su<=platz)S.forEach((v,x)=>{S[x]=x===i?ges-su:W[x]});                // alles passt: der Rest gehört der Karte
  else{const A=S.map((v,x)=>x===i?0:Math.min(v,W[x])),F=W.map((v,x)=>x===i?0:v-A[x]),f=F.reduce((a,b)=>a+b,0)||1,m=platz-A.reduce((a,b)=>a+b,0);S.forEach((v,x)=>{S[x]=x===i?kart:A[x]+m*F[x]/f})}   // sonst teilen sie sich den Rest, keines wird dabei kleiner als eingestellt
  ziel=null;
  const G=S.map(v=>(v/ges*100).toFixed(3));if(E.every((x,q)=>Math.abs(parseFloat(x.style.flexGrow)-G[q])<.4))return false;E.forEach((x,q)=>{x.style.flex=`${G[q]} 1 0px`});return true;
 }
 let d=ziel==null?0:ziel-S[i];if(d>0)d=Math.min(d,S.reduce((a,v,x)=>a+(x===i?0:Math.max(0,v-M[x])),0));else d=Math.max(d,Math.min(0,M[i]-S[i]));
 if(d>0){const F=S.map((v,x)=>x===i?0:Math.max(0,v-M[x])),f=F.reduce((a,b)=>a+b,0)||1;S.forEach((v,x)=>{S[x]=x===i?v+d:v-d*F[x]/f})}else if(d<0){const f=ges-S[i];S.forEach((v,x)=>{S[x]=x===i?v+d:v-d*v/f})}
 N.fertig=S[i];const G=S.map(v=>(v/ges*100).toFixed(3));if(E.every((x,q)=>Math.abs(parseFloat(x.style.flexGrow)-G[q])<.05))return false;
 E.forEach((x,q)=>{x.style.flex=`${G[q]} 1 0px`});return true;
}
function nMitlauf(ms){N.laeuft=performance.now()+ms;                                                  // während sich Fenster bewegen, zeichnet die Karte mit
 const bis=performance.now()+ms;N.lauf=(N.lauf||0)+1;const nr=N.lauf,z=()=>{if(nr!==N.lauf)return;if(performance.now()>=bis){$('#nGr').classList.remove('dyn');N.html.nTa=null;nZeichne();return}if(N.sicht!=='tal'&&N.bild==='2d')renderScope();requestAnimationFrame(z)};requestAnimationFrame(z);
}
function nBau(){
 const G=$('#nGr'),E=Object.fromEntries(Object.entries(FEN).map(([k,v])=>[k,$(v[0])]));
 if(N.form==='schmal'){
  if(E.tag.parentElement!==$('#nRa')||E.radar.parentElement!==$('#nRa')||E.liste.parentElement!==$('#nCi')||E.abf.parentElement!==$('#nFl')){$('#nCi').append(E.kopf,E.liste);$('#nRa').append(E.radar,E.tag,$('#nFl'));$('#nFl').append(E.ank,E.abf);E.kopf.style.zoom=E.kopf.style.gridTemplateColumns=''}
  G.replaceChildren();N.anp=false;$('#nStift').setAttribute('aria-pressed','false');nLeiste();return;
 }
 N.bau=fLad();N.html={};N.bauFuer=innerWidth+'x'+innerHeight;
 const Y=['liste','ank','abf','tag'].map(k=>[E[k],E[k].scrollTop]).concat([[$('#nListe'),$('#nListe').scrollTop]]);
 const passt=[fMin(N.bau,0)<=innerWidth,fMin(N.bau,1)<=innerHeight];
 const bau=(n,g)=>{
  const e=document.createElement(typeof n==='string'?'section':'div');e.style.flex=`${g} 1 0px`;if(passt[0])e.style.minWidth=fMin(n,0)+'px';if(passt[1])e.style.minHeight=fMin(n,1)+'px';
  if(typeof n==='string'){
   e.className='fen';e.dataset.p=n;e.setAttribute('aria-label',FEN[n][1]);e.innerHTML=`<button class="griff" title="${FEN[n][1]} verschieben" aria-label="${FEN[n][1]} verschieben">${FGRIFF}</button>${fBl(N.bau).length>1?`<button class="fx" data-aus="${n}" title="${FEN[n][1]} ausblenden" aria-label="${FEN[n][1]} ausblenden"><svg width="11" height="11" viewBox="0 0 11 11" aria-hidden="true"><path d="M1.5 1.5l8 8M9.5 1.5l-8 8" stroke="currentColor" stroke-width="2"/></svg></button>`:''}`;e.append(E[n]);
   if(n==='liste'&&!nOb())E.liste.prepend(E.kopf);
  }else{
   e.className='tei '+n.d;e._n=n;const su=n.g.reduce((a,b)=>a+b,0);n.k.forEach((c,i)=>{
    if(i){const t=document.createElement('div');t.className=n.d==='c'?'tr quer':'tr';t.innerHTML='<i></i>';t._n=n;t._i=i-1;t.tabIndex=N.anp?0:-1;t.setAttribute('role','separator');t.setAttribute('aria-orientation',n.d==='c'?'horizontal':'vertical');t.title='Ziehen ändert die Größe';e.append(t)}
    e.append(bau(c,(n.g[i]/su*100).toFixed(3)));
   });
  }
  return e;
 };
 const w=bau(N.bau,1);for(const p in N.zu)$('#nSeiten').append(E[p]);if(!nOb()&&N.zu.liste)E.liste.prepend(E.kopf);G.replaceChildren(w);for(const [e,y] of Y)e.scrollTop=y;                 // Listen bleiben, wo sie waren
 {let e=N.bau;while(typeof e!=='string')e=e.d==='r'?e.k[e.k.length-1]:e.k[0];$(`#nGr .fen[data-p=${e}]`).classList.add('eck')}   // Fenster rechts oben: dort sitzt der Stift
 nLeiste();
}
// Kante ziehen: verschiebt nur die Grenze zwischen den beiden Nachbarn
const fSpaeter=()=>{if(!N.trR)N.trR=requestAnimationFrame(()=>{N.trR=0;nZeichne()})};
function fKante(t){
 if(t.dataset.p==='tal'){const h0=$('#nTal').offsetHeight*(N.form==='breit'?N.z:1);return d=>{N.talH=Math.max(120,h0+d)/innerHeight;store.set('neuTal_'+fArt(),N.talH)}}
 // Wird ein Nachbar zu klein, gibt der übernächste Platz her
 const n=t._n,i=t._i,q=n.d==='c',E=[...t.parentElement.children].filter(e=>!e.classList.contains('tr')),S=E.map(e=>{const r=e.getBoundingClientRect();return q?r.height:r.width}),ges=S.reduce((a,b)=>a+b,0),min=n.k.map((c,x)=>Math.min(S[x],fMin(c,q?1:0)));
 return d=>{
  const s=S.slice(),plus=d>0?i:i+1,nehm=d>0?E.map((_,x)=>x).slice(i+1):E.map((_,x)=>x).slice(0,i+1).reverse();let r=Math.abs(d);
  for(const x of nehm){const z=Math.min(r,Math.max(0,s[x]-min[x]));s[x]-=z;s[plus]+=z;r-=z;if(r<=0)break}
  s.forEach((v,x)=>{n.g[x]=+(v/ges*100).toFixed(3);E[x].style.flex=`${n.g[x]} 1 0px`});
 };
}
$('#nGr').addEventListener('pointerdown',e=>{
 const t=e.target.closest('.tr'),g=e.target.closest('.griff')||!e.target.closest('button,a,input')&&e.target.closest('.nko,.fk,.nruh,.kopf');if(!N.anp||e.button)return;
 if(t){
  e.preventDefault();t.setPointerCapture(e.pointerId);t.classList.add('an');const q=t.classList.contains('quer'),s0=q?e.clientY:e.clientX,zieh=fKante(t),tal=t.dataset.p==='tal';
  const mv=e=>{zieh((q?e.clientY:e.clientX)-s0);fSpaeter()},up=()=>{t.removeEventListener('pointermove',mv);t.classList.remove('an');if(!tal)fMerk();nZeichne();nEinst()};
  t.addEventListener('pointermove',mv);t.addEventListener('pointerup',up,{once:true});t.addEventListener('pointercancel',up,{once:true});
 }else if(g){
  const G=$('#nGr'),w=g.closest('.fen'),p=w.dataset.p,x0=e.clientX,y0=e.clientY,id=e.pointerId,R=G.getBoundingClientRect(),alt=N.bau;let neu=null,weit=false,s,v,schl='';
  // gemessen wird an der Anordnung vor dem Ziehen, damit unter dem Zeiger nichts springt
  const L=[...G.querySelectorAll('.fen')].map(f=>({p:f.dataset.p,q:f.getBoundingClientRect()})),ich=L.find(f=>f.p===p).q;
  const zeig=b=>{const o=fLage(b,R.left,R.top,R.width,R.height);for(const f of L){const [x,y,w,h]=o[f.p];f.e.style.cssText=`left:${x+3}px;top:${y+3}px;width:${w-6}px;height:${h-6}px`}};
  const mv=e=>{
   if(e.pointerId!==id)return;
   if(!weit){
    if(Math.hypot(e.clientX-x0,e.clientY-y0)<6)return;weit=true;document.body.classList.add('nzieht');s=document.createElement('div');s.className='nzug';v=document.createElement('div');v.className='nvor';
    for(const f of L){f.e=document.createElement('div');f.e.textContent=FEN[f.p][1];if(f.p===p)f.e.className='zug';v.append(f.e)}zeig(alt);document.body.append(v,s);
   }
   e.preventDefault();const X=e.clientX,Y=e.clientY,rand=[['l',X-R.left],['r',R.right-X],['t',Y-R.top],['b',R.bottom-Y]].sort((a,b)=>a[1]-b[1])[0],ohne=fWeg(alt,p),nr=c=>c==='l'||c==='r';let text='',k='';neu=null;
   if(rand[1]<18){                                                      // ganz am Rand: über die volle Breite oder Höhe
    const c=rand[0],T=nr(c)?R.width:R.height,a=Math.max(fMin(p,nr(c)?0:1),Math.min(T*.4,nr(c)?ich.width:ich.height));k='rand'+c;neu=()=>fNeben(ohne,p,c,a,T-a);text=nr(c)?'über die ganze Höhe':'über die ganze Breite';
   }else{
    const f=L.find(({q})=>X>=q.left&&X<=q.right&&Y>=q.top&&Y<=q.bottom);
    if(f&&f.p!==p){
     const q=f.q,K=[['l',(X-q.left)/q.width],['r',(q.right-X)/q.width],['t',(Y-q.top)/q.height],['b',(q.bottom-Y)/q.height]].sort((a,b)=>a[1]-b[1])[0],c=K[1]>.34?'x':K[0],n=FEN[f.p][1];k=c+f.p;
     if(c==='x'){neu=()=>fTausch(alt,p,f.p);text='tauscht mit '+n}
     else{neu=()=>fEin(ohne,f.p,p,c,ich,fLage(ohne,0,0,R.width,R.height));text={l:'links neben ',r:'rechts neben ',t:'über ',b:'unter '}[c]+n}
    }
   }
   if(k!==schl){schl=k;neu=neu&&fGlatt(neu());mv.neu=neu;zeig(neu||alt)}
   s.textContent=FEN[p][1]+(text?' '+text:'');const sb=s.offsetWidth;s.style.transform=`translate(${Math.min(X+16,innerWidth-sb-8)}px,${Math.min(Y+18,innerHeight-50)}px)`;
  };
  const ende=e=>{
   if(e&&e.pointerId!==id)return;removeEventListener('pointermove',mv);removeEventListener('pointerup',ende);removeEventListener('pointercancel',weg);removeEventListener('keydown',esc_);if(!weit)return;
   s.remove();v.remove();document.body.classList.remove('nzieht');{const k=e=>{e.stopPropagation();e.preventDefault()};addEventListener('click',k,true);setTimeout(()=>removeEventListener('click',k,true),60)}   // das Loslassen ist kein Klick
   if(mv.neu){N.bau=mv.neu;fMerk();nBau();render();nEinst()}
  },weg=e=>{mv.neu=null;ende(e)},esc_=e=>{if(e.key==='Escape'){mv.neu=null;ende()}};
  addEventListener('pointermove',mv);addEventListener('pointerup',ende);addEventListener('pointercancel',weg);addEventListener('keydown',esc_);
 }
});
$('#nGr').addEventListener('dblclick',e=>{const t=N.anp&&e.target.closest('.tr[data-p=tal]');if(t){N.talH=0;store.del('neuTal_'+fArt());nZeichne()}});
$('#nGr').addEventListener('keydown',e=>{const t=e.target.closest('.tr'),d={ArrowLeft:-24,ArrowUp:-24,ArrowRight:24,ArrowDown:24}[e.key];if(!N.anp||!t||!d)return;e.preventDefault();fKante(t)(d);if(t.dataset.p!=='tal')fMerk();nZeichne()});
function nForm(){
 const w=innerWidth,h=innerHeight,quer=N.quer=w<900&&w>h&&h<560,f=w>=1700&&h>=800?'breit':w>=900?'mittel':'schmal';
 N.z=f==='breit'?Math.max(1,Math.min(2.4,w/2100,h/1120)):1;$('#neu').style.setProperty('--z',N.z.toFixed(3));
 if(f!==N.form){N.form=f;N.html={};N.talH=store.get('neuTal_'+fArt(),0);nBau()}else if(f!=='schmal'&&N.art!=='eigen'&&N.bauFuer!==w+'x'+h)nBau();
 if(f!=='schmal'){
  const O=fLage(N.bau,0,0,w,h-($('#nZu').offsetHeight||0)),basis=O.radar?O.radar[3]:0,braucht=(464+(f==='breit'?0:66))*N.z,auto=(N.radar==='beide'||N.radar==='auto')&&!N.anp,an=N.radar!=='auto'||nTalAktiv();let ziel=null;
  const allein=(($('#nGr .fen[data-p=radar]')||{}).parentElement||{classList:{contains(){}}}).classList.contains('c');if(N.radar==='karte'&&N.dyn&&!N.anp&&allein)ziel='frei';
  const moegl=Math.max(basis,Math.min(N.dyn&&!N.anp?braucht:0,h-fMin(N.bau,1)+fMin('radar',1)));   // so hoch kann er werden
  N.hoch=moegl>=(464+(f==='breit'?0:66)-(N.hoch?20:0))*N.z;
  // Inntal da: der Radar wird hoch genug für beides (geht das nicht, zeigt er nur das Inntal). Sonst bekommen die Karte und die anderen Fenster den Platz
  if(auto&&N.dyn&&basis)ziel=an?(N.hoch?Math.max(basis,braucht):null):allein?'frei':null;
  const vor=N.sicht;N.sicht=N.radar==='beide'||N.radar==='auto'?(!an&&!N.anp?'karte':N.hoch?'beide':'tal'):N.radar;
  const neu=N.erst===f+N.radar&&vor!==N.sicht&&(vor==='beide'||N.sicht==='beide')&&auto&&!RUHIG.matches;N.erst=f+N.radar;
  if(N.geht){if(performance.now()<N.geht&&N.sicht==='karte')N.sicht='beide';else N.geht=0}else if(neu&&N.sicht==='karte'){N.geht=performance.now()+640;N.sicht='beide';nTalWeg()}
  if(neu&&N.sicht==='beide'&&!N.geht)N.kommt=true;
  const G=$('#nGr'),ruhe=N.masse!==w+'x'+h+N.anp||RUHIG.matches;N.masse=w+'x'+h+N.anp;if(!ruhe)G.classList.add('dyn');if(fDyn(ziel,O)&&!ruhe||neu)nMitlauf(780);else if(!(N.laeuft>performance.now()))G.classList.remove('dyn');   // nur bei gleicher Fenstergröße sanft
  N.radH=Math.max(basis,typeof ziel==='number'?Math.min(ziel,N.fertig||ziel):0)/N.z;
  if(!nOb()){const K=$('#nKopf');K.style.zoom=K.style.gridTemplateColumns=''}else{const K=$('#nKopf'),b=K.parentElement.clientWidth,H=K.parentElement.clientHeight,m=Math.max(1,K.childElementCount),[zo,sp]=[4,3,2,1].filter(s=>s<=m).map(s=>[Math.min(b/(s*410),H/(Math.ceil(m/s)*272)),s]).sort((a,b)=>b[0]-a[0])[0]||[1,1];K.style.gridTemplateColumns=`repeat(${sp},minmax(0,1fr))`;K.style.zoom=Math.max(.4,zo).toFixed(3);N.kz=Math.max(.4,zo)}
  $('#neu').style.setProperty('--sz',(f==='breit'?($('#nGr .eck')||{dataset:{}}).dataset.p==='kopf'?N.kz:N.z:1).toFixed(3));   // die großen Blöcke wachsen mit ihrem Fenster
 }else N.hoch=false;
 if(f==='schmal'){                                                        // Auto: Inntal, solange dort ein Flieger ist, sonst die Karte. Ein angetippter Flieger bleibt auf der Karte, und beim Schieben springt nichts weg
  const vor=N.sicht,a=N.radar==='auto'||N.radar==='beide';
  N.sicht=!a?N.radar:st.sel&&planes.some(p=>p.hex===st.sel)?'karte':nTalAktiv()&&!(vor==='karte'&&N.tab==='ra'&&!T.demo&&Date.now()-(N.tipp||0)<20000)?'tal':'karte';
  if(a&&vor!==N.sicht&&N.tab==='ra'&&N.erst==='schmal'){$('#nRa').scrollTop=0;if(!RUHIG.matches)$(N.sicht==='tal'?'#nTal':'#nMap').animate([{opacity:0},{opacity:1}],{duration:450,easing:'ease-out'})}
  N.erst='schmal';
 }
 N.beide=N.sicht==='beide';
 $('#neu').className=[f,N.tab,N.sicht==='tal'?'':N.bild==='2d'?'karte':'drei',N.hoch?'hoch':'',N.fl==='dep'?'fdep':'farr',f==='schmal'?'':N.beide?'beide':'eins',N.anp?'anp':'',quer?'quer':'',f==='breit'&&!N.oben?'links':''].filter(Boolean).map(k=>'n-'+k).join(' ');
}
const nSperr=(k='.nart')=>{const n=$(k),b=$('#scopeBox');if(!n||!n.offsetWidth||!b)return null;const q=n.getBoundingClientRect(),e=b.getBoundingClientRect();return q.bottom<e.top||q.top>e.bottom?null:[q.left-e.left-4,q.top-e.top-4,q.right-e.left+4,q.bottom-e.top+4]};   // Platz der Knöpfe auf der Karte
// Inntal auf- und zuklappen
function nTalWeg(){const e=$('#nTal'),h=getComputedStyle(e).height;e.style.overflow='hidden';const a=e.animate([{height:h,opacity:1},{height:'0px',paddingTop:0,paddingBottom:0,opacity:0}],{duration:700,easing:nSanft,fill:'forwards'});setTimeout(()=>{nZeichne();a.cancel();e.style.overflow=''},690)}
function nTalKommt(){N.kommt=false;const e=$('#nTal'),h=getComputedStyle(e).height;e.style.overflow='hidden';e.animate([{height:'0px',paddingTop:0,paddingBottom:0,opacity:0},{height:h,opacity:1}],{duration:700,easing:nSanft}).finished.catch(()=>{}).then(()=>{e.style.overflow=''})}
function nZeichne(){
 sicher('Aufteilung',nForm);const F=N.form,gr=F!=='schmal',taf=N.tafel&&gr;document.body.dataset.form=F;$('#nTf').hidden=!taf;$('#nGr').hidden=taf;$('#nStift').hidden=taf;
 if(taf){sicher('Hinweis',warnen);$('#nZu').hidden=true;return sicher('Tafel',()=>nSet('nTf',nTafel()))}
 document.querySelectorAll('.nnav button').forEach(b=>b.dataset.n===N.tab?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));
 document.querySelectorAll('[data-radar]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.radar===(N.radar==='auto'||!gr&&N.radar==='beide'?'auto':N.radar==='beide'&&N.hoch?'beide':N.sicht))));document.querySelectorAll('.nart [data-art]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.art===N.bild)));
 document.querySelectorAll('[data-fl]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.fl===N.fl)));
 // Jedes Fenster für sich: Geht in einem etwas schief, laufen die anderen weiter
 const fe=(id,f)=>sicher(id,()=>nSet(id,f()));
 if(gr||N.tab==='ci'){fe('nKopf',nKopf);fe('nListe',nListe)}
 if(gr||N.tab==='ra')sicher('Radar',()=>{
  const drei=N.sicht!=='tal'&&N.bild!=='2d',karte=N.sicht!=='tal'&&!drei;
  if(drei)sicher('3D',dZeigen);
  if(N.sicht!=='karte'){if(data&&!N.geht)sicher('Inntal',nTal);if(N.kommt)nTalKommt();if(!gr)fe('nRl',nRadarListe)}
  if(karte){if(!N.mapInit&&KARTE.clientWidth){N.mapInit=true;setRange(st.range||100)}renderScope()}
 });
 sicher('Laufschrift',nLauf);if(gr){fe('nTa',nTag);if(N.tagMin!==N.tagAlt){N.tagAlt=N.tagMin;requestAnimationFrame(nZeichne)}}
 if((gr||N.tab==='fl')&&data){if(gr||N.fl==='arr')fe('nFa',()=>nFluege('arr'));if(gr||N.fl==='dep')fe('nFd',()=>nFluege('dep'))}
 if(N.mini)sicher('Mini',zeichneMinis);
}
function render(){nZeichne();sicher('Info',renderInfo);sicher('Hinweis',warnen);sicher('Meldung',()=>{ntCheck();nLandCheck()});sicher('Quellen',nQuellen)}
function nZeige(id){                                   // Flug am Radar zeigen: im Tal in der Inntal-Ansicht, sonst auf der Karte mit ganzer Strecke
 const f=findFlight(id),p=nP(f);
 if(!p){if(N.form==='schmal'&&N.tab!=='fl'){N.tab='ra';render()}return}
 N.tab='ra';
 if(!p.ground&&!p.ghost&&N.sicht==='tal'&&nImTal(p.lat,p.lon,nM(p.alt))){render();$('#nRa').scrollTop=0;return}
 nKarte(p);
}
function nKarte(p){N.tab='ra';if(N.form!=='schmal'&&N.zu.radar)fHer('radar');if(N.sicht==='tal'&&!(N.form==='schmal'&&N.radar!=='tal'))N.radar='karte';N.bild='2d';st.sel=p.hex;st.selF=p.fl?fid(p.fl):null;MINI=N.form==='schmal'?p.hex:null;render();$('#nRa').scrollTop=0;requestAnimationFrame(()=>{fitTrack(p)})}
function nAufklappen(id){
 N.auf=N.auf===id?null:id;
 if(N.auf&&N.form!=='schmal'){const x=nStand().L.find(x=>fid(x.f)===id);if(x&&nZu(x))N.fr.ci=true}
 render();
 if(N.auf&&N.form!=='schmal'){const e=$('#nListe .nz.auf,#nListe .nev.auf,#nListe .nkz');if(e){const d=e.nextElementSibling;(d&&d.classList.contains('nde')?d:e).scrollIntoView({block:'nearest'});e.scrollIntoView({block:'nearest'})}}
}
for(const k of['pointerdown','pointermove'])$('#nMap').addEventListener(k,e=>{if(k==='pointerdown'||e.buttons)N.tipp=Date.now()},{capture:true,passive:true});
document.querySelectorAll('.nrd').forEach(b=>b.innerHTML=NRAD);
$('#neu').addEventListener('click',e=>{
 const t=s=>e.target.closest(s);let x;
 if(x=t('#nTal [data-hex]')){const p=planes.find(p=>p.hex===x.dataset.hex);if(p)nKarte(p);return}
 if(x=t('[data-mini]')){N.mini=N.mini===x.dataset.mini?null:x.dataset.mini;render();const m=$('#neu .nmi');if(m)m.scrollIntoView({block:'nearest'});return}
 if(x=t('.gross')){const f=findFlight(x.dataset.flug);return f&&f.p?nKarte(f.p):undefined}
 if(x=t('[data-flug]'))return nZeige(x.dataset.flug);
 if(x=t('[data-det]')){const f=findFlight(x.dataset.det);return f&&f.kind==='dep'&&N.form!=='schmal'&&deps().includes(f)?nAufklappen(x.dataset.det):(N.auf=N.auf===x.dataset.det?null:x.dataset.det,render())}
 if(x=t('[data-auf]'))return nAufklappen(x.dataset.auf);
 if(x=t('[data-fr]')){N.fr[x.dataset.fr]=!N.fr[x.dataset.fr];return render()}
 if(x=t('.nart [data-art]')){N.bild=x.dataset.art;store.set('neuArt',N.bild);return render()}
 if(x=t('[data-radar]')){N.radar=x.dataset.radar;N.tipp=0;store.set('neuRadar2',N.form==='schmal'&&N.radar==='tal'?'auto':N.radar);if(N.radar!=='karte'){st.sel=null;st.selF=null}return render()}
 if(t('[data-fertig]'))return nAnpassen(false);
 if(t('#nStift'))return nAnpassen(!N.anp);if(t('[data-tafel]'))return nTafelAn(false);
 if(x=t('[data-aus]'))return fAus(x.dataset.aus);
 if(x=t('[data-her]'))return fHer(x.dataset.her);
 if(x=t('[data-fl]')){N.fl=x.dataset.fl;store.set('neuFl',N.fl);N.auf=N.mini=null;return render()}
 if(x=t('[data-n]')){if(x.dataset.n==='ein')return nEinAuf(true);if(N.tab!==x.dataset.n)N.auf=N.mini=null;if(N.form==='schmal'&&N.tab==='ra'){st.sel=st.selF=null;N.tipp=0;if(N.radar==='tal'&&x.dataset.n!=='ra')N.radar='auto'}N.tab=x.dataset.n;render()}
});
$('#nEin').addEventListener('click',e=>{
 if(e.target.id==='nEin')return nEinAuf(false);
 const w=e.target.closest('[data-w]');if(w)return nWaehle(w.dataset.w,w.dataset.v);
 const b=e.target.closest('[data-e]');if(!b)return;const k=b.dataset.e;
 if(k==='vor'){nEinAuf(false);tVor();return}
 if(k==='zu')nEinAuf(false);
 else if(k==='zeiten'){nEinAuf(false);openSettings()}
 else if(k==='quellen'){$('#nEin').hidden=true;$('#nQu').hidden=false;nQuellen();$('#nQu .zu').focus({preventScroll:true})}
});
document.querySelectorAll('.ko .zu').forEach(b=>{b.innerHTML=NKREUZ});
$('#nQu').addEventListener('click',e=>{const w=e.target.closest('[data-w]');if(w)return nWaehle(w.dataset.w,w.dataset.v);if(e.target.id==='nQu'||e.target.closest('.zu'))$('#nQu').hidden=true});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if($('#nEin').hidden&&$('#nQu').hidden)nAnpassen(false);nEinAuf(false);$('#nQu').hidden=true}});
nThema();nWach();nForm();
setInterval(()=>{if(!document.hidden)nZeichne()},2000);setInterval(()=>{if(!document.hidden&&N.mini)sicher('Mini',zeichneMinis)},1000);
setInterval(()=>{nWetterHolen();nLandCheck()},30000);setTimeout(nWetterHolen,1500);
if(/[?&]demo\b/.test(location.search))setTimeout(tVor,2500);           // …/?demo spielt die Vorführung ab

// ================= Start =================
// Neue Fassung veröffentlicht? Dann lädt sich die Seite selbst neu. Nicht, solange jemand Zeiten einträgt.
const BAU='/*BAU*/';
async function fassungPruefen(){
 if(document.hidden||BAU.startsWith('/')||$('#settings').classList.contains('on')||!$('#nCode').hidden||N.anp)return;
 try{const j=await holeJson('fassung.json?t='+Date.now());if(!j.bau||j.bau===BAU)return;const g=store.get('neugeladen',{});if(g.bau===j.bau&&Date.now()-g.t<20*60000)return;store.set('neugeladen',{bau:j.bau,t:Date.now()});location.reload()}catch(e){}
}
requestAnimationFrame(render);laden();karteLaden();
setInterval(laden,15000);setInterval(syncHolen,300000);setInterval(fassungPruefen,300000);setInterval(()=>{if(!document.hidden)render()},30000);setTimeout(syncHolen,1500);
document.addEventListener('visibilitychange',()=>{if(document.hidden)return;LIVE.weiter=0;laden();syncHolen();fassungPruefen()});   // zurück in der App: sofort frisch holen
let rzT=0;addEventListener('resize',()=>{clearTimeout(rzT);rzT=setTimeout(render,150)});
