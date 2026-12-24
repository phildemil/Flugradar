// ================= Kern: Daten holen, Zeiten rechnen, flache Karte =================
// Der Server liefert alles fertig: Flugtafel, Flieger mit Spur und die Zuordnung Flugzeug ↔ Flug. Hier wird nur gerechnet, was angezeigt wird.
const FASSUNG='3.32 · 24.12.2026';                                       // bei jeder Änderung erhöhen
const SERVER='https://flugradar.phildemil.workers.dev';
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nf=n=>Math.round(n).toLocaleString('de-AT');
const nn=v=>typeof v==='number'&&isFinite(v)?v:null;
const store={get(k,d){try{const v=localStorage.getItem('flugradar_'+k);return v==null?d:JSON.parse(v)}catch(e){return d}},set(k,v){try{localStorage.setItem('flugradar_'+k,JSON.stringify(v))}catch(e){}},del(k){try{localStorage.removeItem('flugradar_'+k)}catch(e){}}};
async function holeJson(url,frist=15000,init={}){const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(frist),...init});if(!r.ok)throw new Error('HTTP '+r.status);return r.json()}
const netzFehler=e=>e.name==='TypeError'||e.name==='AbortError'||e.name==='TimeoutError'?'nicht erreichbar':e.message||String(e);

// ---------- Fehler: ein kaputtes Fenster darf die anderen nicht anhalten ----------
// Fehler beim Zeichnen gehen kurz an den Server (nur Text, Stelle und Fassung), damit sie auffallen und behoben werden können.
const GEMELDET=new Set();
function melde(e,wo=''){
 const t=String(e&&e.message||e).slice(0,300),s=String(e&&e.stack||'').split('\n').slice(1,3).map(x=>x.trim().replace(/https?:\/\/[^\s)]*\//g,'')).join(' < ');console.error(wo,e);
 if(GEMELDET.has(t+wo)||GEMELDET.size>9)return;GEMELDET.add(t+wo);
 fetch(SERVER+'/fehler',{method:'POST',body:JSON.stringify({t,wo:(wo+' '+s).trim(),v:FASSUNG.split(' ')[0],f:document.body.dataset.form||''}),keepalive:true}).catch(()=>{});
}
const sicher=(wo,f)=>{try{return f()}catch(e){melde(e,wo)}};
addEventListener('error',e=>{if(e.error)melde(e.error,'Seite')});
addEventListener('unhandledrejection',e=>melde(e.reason,'Abruf'));

// ---------- Laufschrift: Text bricht nie um; passt er nicht in seinen Platz, läuft er langsam durch ----------
const tk=t=>`<span class="tk"><span>${esc(t)}</span></span>`;
function laufschriften(){
 document.querySelectorAll('.tk:not(.ok)').forEach(b=>{
  if(!b.offsetParent)return;b.classList.add('ok');                       // gerade unsichtbar: später nochmal
  const sp=b.firstElementChild;if(!sp||sp.scrollWidth<=b.clientWidth+1||matchMedia('(prefers-reduced-motion:reduce)').matches)return;
  const h=sp.innerHTML,len=sp.textContent.length;sp.innerHTML=h+'<i class="tsep"> · </i>'+h+'<i class="tsep"> · </i>';b.style.setProperty('--dur',Math.max(6,len*.45)+'s');b.classList.add('run');
 });
}
let tkWartet=false;
new MutationObserver(()=>{if(!tkWartet){tkWartet=true;requestAnimationFrame(()=>{tkWartet=false;laufschriften()})}}).observe(document.body,{childList:true,subtree:true});

// ---------- Zeiten: immer Wiener Zeit, auch wenn das Gerät woanders steht ----------
const TZ='Europe/Vienna';
const fmtHM=new Intl.DateTimeFormat('de-AT',{timeZone:TZ,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const fmtParts=new Intl.DateTimeFormat('en-US',{timeZone:TZ,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
const hmMs=ms=>fmtHM.format(new Date(ms)),hm=t=>hmMs(t*1000);
function tzOff(ms){const p=fmtParts.formatToParts(new Date(ms)),g=t=>+p.find(x=>x.type===t).value;return Date.UTC(g('year'),g('month')-1,g('day'),g('hour'),g('minute'),g('second'))-ms}
function viennaDay(ms=Date.now()){const p=fmtParts.formatToParts(new Date(ms)),g=t=>p.find(x=>x.type===t).value;return`${g('year')}-${g('month')}-${g('day')}`}
const TOF=new Map();
function tOf(t){                                                        // „17:20“ am Tag der Tafel → Zeitpunkt in ms
 const day=(data&&data.board&&data.board.day)||viennaDay(),k=day+t;let v=TOF.get(k);if(v!==undefined)return v;
 const [h,mi]=String(t).split(':').map(Number),[y,mo,d]=day.split('-').map(Number),u=Date.UTC(y,mo-1,d,h||0,mi||0);
 v=u-tzOff(u);v=u-tzOff(v);                                             // zweimal: stimmt auch an Tagen mit Zeitumstellung
 if(TOF.size>2000)TOF.clear();TOF.set(k,v);return v;
}

// ---------- Rechnen auf der Erdkugel ----------
const R=Math.PI/180;
const dist=(a,b,c,d)=>{const x=Math.sin((c-a)*R/2)**2+Math.cos(a*R)*Math.cos(c*R)*Math.sin((d-b)*R/2)**2;return 12742*Math.asin(Math.sqrt(x))};
const bearing=(a,b,c,d)=>{const y=Math.sin((d-b)*R)*Math.cos(c*R),x=Math.cos(a*R)*Math.sin(c*R)-Math.sin(a*R)*Math.cos(c*R)*Math.cos((d-b)*R);return(Math.atan2(y,x)/R+360)%360};
const adiff=(a,b)=>{const d=Math.abs(a-b)%360;return d>180?360-d:d};

// ---------- Zustand ----------
const apt={icao:'LOWI',iata:'INN',name:'Innsbruck',lat:47.2602,lon:11.3439};
let data=null,loadErr='',planes=[],GEO=null;                            // data = {generated, source, aircraft, board}
const st={sel:null,selF:null,range:store.get('range',100),others:store.get('others2',false)};   // sel = gewähltes Flugzeug (hex), selF = gewählter Flug
let lastSel=null;
// Fremde Flieger ein- oder ausblenden. War einer davon angetippt, verschwindet mit ihm auch sein Fenster, und die Karte richtet sich wieder selbst ein
function andereZeigen(v){
 st.others=v;store.set('others2',v);if(v||!st.sel)return;const p=planes.find(x=>x.hex===st.sel);if(p&&kindOf(p)!=='oth')return;
 st.sel=st.selF=lastSel=MINI=null;SZ.an=true;SZ.vor=0;
}
const NETZ={wahl:['fia','lol'].includes(store.get('srcpos'))?store.get('srcpos'):'auto'};
const fid=f=>f?`${f.kind}:${f.flights[0]}@${f.time}`:null;
function findFlight(id){const b=data&&data.board;return b&&id?[...b.arrivals,...b.departures].find(f=>fid(f)===id)||null:null}

// ---------- Flugspuren ----------
// TRK: vom Server verfolgte Innsbruck-Flüge (hex → Rufzeichen), ihre Spur beginnt am Abflughafen. Bei den anderen reicht sie 25 Minuten zurück.
const TRAIL=new Map(),TRK=new Map();let spurVon=0,spurAt=0;
function spurMerken(){
 if(!data||data.generated===spurVon)return;spurVon=data.generated;const t=data.generated*1000;
 for(const a of data.aircraft){
  if(a.lat==null||(a.ground&&!TRK.has(a.hex)))continue;
  let tr=TRAIL.get(a.hex);if(!tr){tr=[];TRAIL.set(a.hex,tr)}const l=tr[tr.length-1];
  if(l&&dist(l[0],l[1],a.lat,a.lon)<=(a.ground?.06:.4))continue;
  if(l&&a.trk!=null&&dist(l[0],l[1],a.lat,a.lon)<15&&adiff(bearing(l[0],l[1],a.lat,a.lon),a.trk)>100)continue;   // älterer Stand aus einer anderen Quelle liegt hinter dem Flieger: sonst entsteht ein Zickzack
  tr.push([a.lat,a.lon,t,a.ground?0:a.alt]);
 }
 for(const [h,tr] of TRAIL){while(tr.length&&t-tr[0][2]>(TRK.has(h)?8*60:25)*60000)tr.shift();if(!tr.length)TRAIL.delete(h)}
}
// Kommt eine ältere Antwort nach einer neueren (andere Cloudflare-Stelle), behält jeder Flieger seinen frischeren Standort
function nieZurueck(j){
 const g=nn(j.generated),o=LIVE.gen;if(!g||!o||!LIVE.ac||Math.abs(g-o)>300)return;
 const G=Math.max(g,o),L=j.aircraft,m=new Map();for(const a of L){a.seen=(a.seen||0)+G-g;m.set(a.hex,a)}
 for(const a of LIVE.ac){
  if(!a.hex||a.lat==null)continue;const t=(a.seen||0)+G-o,n=m.get(a.hex);
  if(n){if(t<n.seen-1)Object.assign(n,{lat:a.lat,lon:a.lon,alt:a.alt,gs:a.gs,trk:a.trk,vr:a.vr,ground:a.ground,seen:t})}
  else if(g<o-3&&t<120)L.push({...a,seen:t});
 }
 j.generated=G;
}
// Verfolgte Innsbruck-Flüge zu den Fliegern im Umkreis mischen, einmal pro Minute mit der ganzen Spur
function verfolgteMischen(j){
 if(!j.trk)return;let G=nn(j.generated)||Math.floor(Date.now()/1000);const L=j.aircraft,nt=Math.max(0,...j.trk.map(t=>t.at||0));
 if(nt>G&&nt<G+300){for(const a of L)a.seen=(a.seen||0)+nt-G;G=j.generated=nt}   // verfolgte Positionen sind oft frischer als der Rest: gemeinsamer Zeitstempel ist der neueste
 const ix=new Map(L.map((a,i)=>[a.hex,i]));
 for(const t of j.trk){
  const eigen=t.kn||ZU&&ZU.p&&ZU.p[t.hex],seen=Math.max(0,G-t.at),i=ix.get(t.hex),a={...t,seen},tr=t.tr;delete a.tr;delete a.at;
  if(i==null){if(seen<=(a.ground?300:a.alt<4500&&dist(a.lat,a.lon,apt.lat,apt.lon)<9?200:90))L.push({...a,far:true})}         // älter: Signal weg, dann steht der Flieger blass an der letzten Stelle
  else{const o=L[i];L[i]={...(seen<(o.seen||0)-2?{...o,...a}:o),kn:a.kn}}
  if(eigen&&TRK.get(t.hex)!==t.cs){TRK.set(t.hex,t.cs);TRAIL.delete(t.hex)}
  if(tr&&tr.length&&eigen){const S=tr.map(p=>[p[0],p[1],p[2]*1000,p[3]]),e=S[S.length-1][2];TRAIL.set(t.hex,[...S,...(TRAIL.get(t.hex)||[]).filter(p=>p[2]>e+4000)])}
 }
 const da=new Set(j.trk.map(t=>t.hex));for(const h of TRK.keys())if(!da.has(h))TRK.delete(h);
}

// ---------- Laden: alle 15 Sekunden der fertige Stand vom Server ----------
const LIVE={at:0,ok:null,fehler:'',gen:0,ac:null,nets:null,stand:null,trk:null,weiter:0,laeuft:false,tafel:0};
let ZU=null,ZUR=[],PT={};                                               // Zuordnung, verfolgte Flieger und Zeiten der Partnerflughäfen vom Server
async function laden(){
 if(document.hidden||LIVE.laeuft||Date.now()<LIVE.weiter)return;LIVE.laeuft=true;let j=null;
 try{
  const spur=Date.now()-spurAt>55000;j=await holeJson(SERVER+'/state?t='+Date.now()+(NETZ.wahl==='auto'?'':'&net='+NETZ.wahl)+(spur?'&tr=1':''),20000);
  if(!Array.isArray(j.aircraft)||!j.board&&!j.aircraft.length)throw new Error('leere Antwort');if(spur&&j.trk)spurAt=Date.now();
 }catch(e){j=null;LIVE.ok=false;LIVE.fehler=netzFehler(e);LIVE.weiter=Date.now()+30000}
 LIVE.laeuft=false;
 if(!j)return notfall();
 sicher('Daten',()=>{
  if(j.zu)ZU={...j.zu,at:Date.now()};ZUR=j.trk||[];PT=j.pt||{};verfolgteMischen(j);nieZurueck(j);
  Object.assign(LIVE,{at:Date.now(),ok:true,fehler:'',ac:j.aircraft,gen:nn(j.generated)||Math.floor(Date.now()/1000),nets:j.nets,stand:j.stand,trk:j.trk?j.trk.length:null});loadErr='';
  data={generated:LIVE.gen,source:j.source,aircraft:LIVE.ac,board:tafelOk(j.board)||(data&&data.board)||null};vorbereiten();airlinesMerken();
 });
 render();
}
const tafelOk=b=>b&&Array.isArray(b.arrivals)&&Array.isArray(b.departures)&&b.arrivals.length+b.departures.length?b:null;
// Der Server antwortet nicht: Flugtafel von der eigenen Website (nur wenn sie von heute ist), Flieger direkt vom zweiten Radarnetz. Ohne Zuordnung.
async function notfall(){
 if(data&&Date.now()-LIVE.at<120000)return;loadErr='Server '+LIVE.fehler;
 let b=null,ac=null,gen=Math.floor(Date.now()/1000);
 try{b=tafelOk((await holeJson('data/state.json?t='+Date.now())).board);if(b&&b.day!==viennaDay())b=null}catch(e){}
 try{
  const j=await holeJson(`https://api.adsb.lol/v2/point/${apt.lat}/${apt.lon}/250`,8000);gen=Math.floor((nn(j.now)||Date.now())/1000);
  ac=(j.ac||[]).filter(a=>nn(a.lat)!=null&&nn(a.lon)!=null).map(a=>{const ground=a.alt_baro==='ground';return{hex:a.hex||'',cs:(a.flight||'').trim().toUpperCase(),reg:a.r||'',type:a.t||'',lat:a.lat,lon:a.lon,alt:ground?0:nn(a.alt_baro)??nn(a.alt_geom),ground,gs:Math.round(nn(a.gs)||0),trk:nn(a.track)??nn(a.true_heading),vr:Math.round(nn(a.baro_rate)??nn(a.geom_rate)??0),seen:nn(a.seen_pos)||0}});
 }catch(e){}
 if(b||ac)data={generated:ac?gen:data?data.generated:gen,source:ac?'adsb.lol direkt':'',aircraft:ac||[],board:b&&!(data&&data.board&&data.board.fetched>b.fetched)?b:data&&data.board||null};
 if(data)sicher('Daten',vorbereiten);render();
}
async function karteLaden(){if(GEO)return;try{GEO=await (await fetch('geo.json')).json();render()}catch(e){setTimeout(karteLaden,60000)}}

// ---------- Flieger und Flüge zusammenführen ----------
function vorbereiten(){
 spurMerken();const vor=st.sel?planes.find(x=>x.hex===st.sel&&!x.ghost):null;if(vor)lastSel=vor;
 planes=data.aircraft.filter(x=>x.lat!=null).map(x=>({...x,d:dist(x.lat,x.lon,apt.lat,apt.lon),fl:null,c:{k:null}}));
 zuSetzen();planes=planes.filter(p=>!p.far||p.fl);                       // weit weg: nur Flieger, die zu einem unserer Flüge gehören
 // Der gewählte Flieger sendet nicht mehr: höchstens 15 Minuten nach der letzten Position blass stehen lassen, statt kommentarlos zu verschwinden
 if(st.sel&&!planes.some(x=>x.hex===st.sel)&&lastSel&&lastSel.hex===st.sel){const weg=lastSel.lostAt||lastSel.genAt||data.generated;if(data.generated-weg<=15*60)planes.push({...lastSel,ghost:true,lostAt:weg,lastSeen:lastSel.lastSeen||lastSel.genAt})}
 for(const p of planes)if(!p.ghost)p.genAt=data.generated;
 if(st.selF){const f=findFlight(st.selF),h=f&&f.p?f.p.hex:null;if(h!==st.sel&&(h||!planes.some(x=>x.hex===st.sel))){const neu=!st.sel;st.sel=h;if(h&&neu)insBild(f.p)}}
 if(st.sel&&!st.selF){const p=planes.find(x=>x.hex===st.sel);if(p&&p.fl)st.selF=fid(p.fl)}
}

// ---------- Zeiten eines Flugs ----------
// Steht hinter der Meldung eine Zeit, ist es immer die neue Flugzeit: „verspätet 11:20“ wird später zu „einsteigen 11:20“ (Birmingham am 23.12.). Ohne Zeit gilt der Plan.
const TIME_RE=/(\d{1,2}:\d{2})/;
function fTime(f){
 const m=TIME_RE.exec(f.info||'');if(m&&!(f.kind==='dep'&&/einsteigen|boarding|aufruf|gate/i.test(f.info)&&tOf(m[1])<tOf(f.time)))return tOf(m[1]);
 // Abflug noch am Gate, Planzeit schon vorbei: er startet frühestens dann, als die Tafel das zuletzt gesagt hat
 const bf=data&&data.board&&data.board.fetched?data.board.fetched*1000:0;
 return f.kind==='dep'&&bf&&/gate|einsteigen|boarding|check-in/i.test(f.info||'')&&tOf(f.time)<bf?bf:tOf(f.time);
}
// Minuten bis zur Landung aus Strecke und Tempo, mit Zuschlag für Sinkflug und den langen Bogen durchs Tal (aus 30 km dauert es oft 10 bis 15 min)
const etaMin=p=>p.gs>60?p.d/(p.gs*1.852)*60+Math.min(12,p.d/12+Math.min(4,p.d/4)):null;
const ageMin=()=>data?Math.max(0,(Date.now()/1000-data.generated)/60):0;
// Kurz nach dem Start ist ein Flieger noch langsam: weit weg und noch unter der Reiseflughöhe zählt die übliche Reisegeschwindigkeit
const reise=p=>{const v=/^(AT4|AT7|DH8|SF34|SB20|D328)/.test(p.type||'')?270:430;return p.d>200&&p.alt!=null&&p.alt<25000&&p.gs<v?{...p,gs:v}:p};
function arrEta(p){                                                     // die Tafelzeit gilt, solange sie möglich ist und nicht weit hinter der Schätzung liegt
 if(!p||!p.fl||p.ground||p.ghost)return null;
 const be=(fTime(p.fl)-Date.now())/60000,lb=p.d/10-ageMin(),e=etaMin(reise(p)),m=e==null?null:e-ageMin();return be>=lb&&(m==null||be<=m+15)?be:m;
}
const etaTxt=p=>{const e=arrEta(p);if(e==null)return null;const be=(fTime(p.fl)-Date.now())/60000;return(Math.abs(e-be)>3?'laut Radar ':'')+(e<1.5?'Landung':`~${Math.round(e)} min`)};

// ---------- Orte ----------
const COUNTRIES=[['DEUTSCHLAND',48.75,10.6],['ÖSTERREICH',47.1,13.1],['ITALIEN',45.95,11.2],['SCHWEIZ',46.85,9.3],['FRANKREICH',47.0,3.5],
 ['TSCHECHIEN',49.8,15.2],['SLOWENIEN',46.15,14.8],['KROATIEN',45.4,16.2],['UNGARN',47.2,19.2],['NIEDERLANDE',52.3,5.6],['BELGIEN',50.6,4.7],
 ['GROSSBRITANNIEN',52.6,-1.6],['POLEN',52.0,19.4],['DÄNEMARK',56.0,9.3],['SPANIEN',40.3,-3.7]];
const PLACES={london:[51.4,-0.3],'london lgw':[51.15,-0.18],'london gatwick':[51.15,-0.18],'london ltn':[51.87,-0.37],'london luton':[51.87,-0.37],'london stn':[51.885,0.235],'london stansted':[51.885,0.235],'london lhr':[51.47,-0.45],'london heathrow':[51.47,-0.45],'london city':[51.505,0.05],'london lcy':[51.505,0.05],bristol:[51.38,-2.72],manchester:[53.35,-2.27],birmingham:[52.45,-1.75],edinburgh:[55.95,-3.36],
 glasgow:[55.87,-4.43],leeds:[53.87,-1.66],newcastle:[55.04,-1.69],liverpool:[53.33,-2.85],'east midlands':[52.83,-1.33],
 southampton:[50.95,-1.36],exeter:[50.73,-3.41],belfast:[54.66,-6.22],dublin:[53.42,-6.27],aberdeen:[57.2,-2.2],cardiff:[51.4,-3.34],
 norwich:[52.68,1.28],bournemouth:[50.78,-1.84],doncaster:[53.48,-1.01],humberside:[53.57,-0.35],jersey:[49.21,-2.2],
 amsterdam:[52.31,4.76],rotterdam:[51.96,4.44],eindhoven:[51.45,5.37],'brüssel':[50.9,4.48],'bruessel':[50.9,4.48],brussels:[50.9,4.48],
 antwerpen:[51.19,4.46],luxemburg:[49.63,6.21],wien:[48.11,16.57],graz:[46.99,15.44],'düsseldorf':[51.29,6.77],hamburg:[53.63,9.99],
 berlin:[52.37,13.5],frankfurt:[50.03,8.57],'köln':[50.87,7.14],hannover:[52.46,9.69],bremen:[53.05,8.79],'münster':[52.13,7.68],
 stuttgart:[48.69,9.22],kopenhagen:[55.62,12.65],billund:[55.74,9.15],aalborg:[57.09,9.85],stockholm:[59.65,17.92],
 'göteborg':[57.66,12.28],oslo:[60.19,11.1],helsinki:[60.32,24.96],tallinn:[59.41,24.83],riga:[56.92,23.97],warschau:[52.17,20.97],
 paris:[49.0,2.55],'zürich':[47.46,8.55],genf:[46.24,6.11],rom:[41.8,12.25],neapel:[40.88,14.29],palma:[39.55,2.74],
 'tel aviv':[32.0,34.88]};
// Welcher Ort ist gemeint? Der längste passende Name gewinnt: „London LGW“ → Gatwick, nicht die Stadtmitte
const ORT=new Map();
function placeLL(pl){
 const t=(pl||'').toLowerCase();if(ORT.has(t))return ORT.get(t);let b=null;
 for(const k in PLACES)if((!b||k.length>b.length)&&new RegExp('(^|[^a-zäöüß])'+k+'($|[^a-zäöüß])').test(t))b=k;
 ORT.set(t,b?PLACES[b]:null);return ORT.get(t);
}
// Nur am Rufzeichen erkannt, der zweite Beleg fehlt noch: überall mit Fragezeichen
const offenZu=f=>{const z=f&&f.zu;return !!z&&(z.how==='est'||z.how==='kn'&&!z.fest&&!z.land&&!z.weg)},frag=p=>offenZu(p.fl)?' ?':'';
const pName=p=>p.cs||p.reg||p.hex;                                      // Flieger ohne Flugnummer: Rufzeichen, sonst Kennzeichen
const groundTxt=p=>{const l=p.fl&&placeLL(p.fl.place),o=l&&dist(l[0],l[1],p.lat,p.lon)<30?p.fl.place:'';return(p.gs>45?'startet':p.gs>3?'rollt':'steht')+(o?' in '+o:' am Boden, '+nf(p.d)+' km entfernt')};
// Wie sicher ist die Zuordnung? Der Server sagt dazu, woran er den Flieger erkannt hat (est = nur geschätzt)
const sure=p=>!!(p&&p.fl&&p.fl.zu&&p.fl.zu.how!=='est');
const HOW_TXT={cs:'✓ Flugnummer im Rufzeichen',uml:'✓ dasselbe Flugzeug ist vorher hier gelandet',pre:'✓ Kennzeichen vom Abflughafen',obs:'✓ beim Start am Abflughafen gesehen',kn:'✓ Rufzeichen, Startzeit und Kurs passen',sel:'✓ Start dort am Radar gesehen, jetzt im Sinkflug auf Innsbruck',est:'geschätzt aus Airline, Richtung und Zeit'};

// ---------- Check-in: Regeln (rules.json) und eigene Zeiten ----------
const RULES=/*REGELN*/{};
let OVR={airlines:{},hidden:[],removed:{},...store.get('rules_override',{})};   // eigene Zeiten, ausgeblendete und entfernte Airlines; auf allen Geräten gleich
let SEEN=store.get('airlines_seen',{});                                 // {Kürzel:{name,first,last}}: jede Airline, die je auf der Abflugtafel stand
const airlineOf=f=>(/^([A-Z0-9]{2})\s/.exec(f.flights[0]||'')||[])[1]||'';
const allDeps=()=>(data&&data.board&&data.board.departures)||[];
function airlinesMerken(){
 const t=viennaDay();let neu=false;
 for(const f of allDeps()){const c=airlineOf(f);if(!c)continue;const s=SEEN[c];if(!s||s.last!==t||s.name!==f.airline){SEEN[c]={name:f.airline,first:s?s.first:t,last:t};neu=true}}
 if(neu)store.set('airlines_seen',SEEN);
}
const entfernt=c=>!!OVR.removed[c]&&!(SEEN[c]&&SEEN[c].last>OVR.removed[c]);   // fliegt sie an einem späteren Tag wieder, ist sie von selbst zurück
const deps=()=>allDeps().filter(f=>{const c=airlineOf(f);return !OVR.hidden.includes(c)&&!entfernt(c)});
function ciOf(f){                                                       // {std, open, close, s: todo | open | soon | done}
 const c=airlineOf(f),a=RULES.airlines[c]||{},o=OVR.airlines[c]||{},x=(RULES.flights||{})[(f.flights[0]||'').replace(/\s+/g,' ')]||{},w=k=>x[k]??o[k]??a[k]??RULES.default[k];
 const std=tOf(f.time),open=Math.max(std-w('open')*60000,tOf(RULES.airportOpensAt)),close=std-w('close')*60000,now=Date.now();
 return{std,open,close,s:now>=close?'done':now>=open?close-now<=20*60000?'soon':'open':'todo'};
}

// ---------- Einstellungen für alle Geräte: ansehen darf sie jeder, ändern nur, wer den Code kennt ----------
const SYNC={t:+store.get('sync_t',0)||0};
const schluessel=()=>store.get('schluessel','');
const syncPaket=o=>({rules:{airlines:o.airlines,hidden:o.hidden,removed:o.removed},range:[50,100,200,1000].includes(st.range)?st.range:store.get('range',100),others:st.others,basis:SYNC.t});
function syncNehmen(j){
 if(!j||!j.t)return;SYNC.t=j.t;store.set('sync_t',j.t);
 if(j.rules){OVR={airlines:j.rules.airlines||{},hidden:j.rules.hidden||[],removed:j.rules.removed||{}};store.set('rules_override',OVR)}
 if([50,100,200,1000].includes(j.range)&&j.range!==store.get('range',100)){store.set('range',j.range);if(st.range){st.range=j.range;setRange(st.range)}}
 if(typeof j.others==='boolean')andereZeigen(j.others)
}
async function syncHolen(){if(document.hidden)return;try{const j=await holeJson(SERVER+'/settings');if(j.t>SYNC.t){syncNehmen(j);render()}}catch(e){}}
// Speichert beim Server. Rückgabe: true, 'code' (Code fehlt oder stimmt nicht mehr), 'neu' (anderes Gerät war schneller) oder ein Fehlertext
async function syncSenden(o){
 const s=schluessel();if(!s)return 'code';
 try{
  const r=await fetch(SERVER+'/settings',{method:'POST',headers:{Authorization:'Bearer '+s},body:JSON.stringify(syncPaket(o)),signal:AbortSignal.timeout(12000)}),j=await r.json().catch(()=>({}));
  if(r.ok){syncNehmen(j);return true}if(r.status===401||r.status===428){store.del('schluessel');return 'code'}if(r.status===409){syncNehmen(j.stand);return 'neu'}
  return 'Nicht gespeichert: '+(j.error||'HTTP '+r.status);
 }catch(e){return 'Nicht gespeichert: Server '+netzFehler(e)}
}
let syncTm=0;const syncLeise=()=>{clearTimeout(syncTm);if(schluessel())syncTm=setTimeout(()=>syncSenden(OVR),1500)};   // kleine Dinge wie der Kartenausschnitt: nur mitschicken, wenn das Gerät angemeldet ist
// Fragt nach dem Code. Beim allerersten Mal wird er hier festgelegt. Rückgabe: true, sobald das Gerät angemeldet ist
let codeFertig=null;
async function codeFragen(aendern){
 const bx=$('#nCode'),q=s=>bx.querySelector(s);let gesetzt=true;
 try{gesetzt=(await holeJson(SERVER+'/code',12000,{method:'POST',body:'{"frage":1}'})).gesetzt}catch(e){return false}
 q('h2').textContent=!gesetzt?'Code festlegen':aendern?'Code ändern':'Code eingeben';
 q('.er').textContent=!gesetzt?'Noch gibt es keinen. Denk dir einen aus, mindestens 4 Zeichen. Danach kann nur noch, wer ihn kennt, Zeiten und Airlines ändern. Ansehen geht weiter ohne Code.':aendern?'Danach müssen sich alle Geräte mit dem neuen Code anmelden.':'Zum Ändern braucht dieses Gerät einmal den Code.';
 q('.c2').hidden=!(gesetzt&&aendern);q('.c1 span').textContent=gesetzt&&aendern?'Bisheriger Code':'Code';q('form').reset();q('.fm').textContent='';bx.hidden=false;q('input').focus();
 return new Promise(f=>{codeFertig=ok=>{codeFertig=null;bx.hidden=true;f(ok)}});
}
$('#nCode').addEventListener('submit',async e=>{
 e.preventDefault();const [a,b]=[...e.target.querySelectorAll('input')],zwei=!$('#nCode .c2').hidden,m=$('#nCode .fm');m.textContent='';
 try{
  const r=await fetch(SERVER+'/code',{method:'POST',body:JSON.stringify({code:a.value,...(zwei?{neu:b.value}:{})}),signal:AbortSignal.timeout(12000)}),j=await r.json().catch(()=>({}));
  if(r.ok&&j.schluessel){store.set('schluessel',j.schluessel);if(codeFertig)codeFertig(true)}else{m.textContent=j.error||'Das hat nicht geklappt';a.select()}
 }catch(x){m.textContent='Server '+netzFehler(x)}
});
$('#nCode').addEventListener('click',e=>{if((e.target.id==='nCode'||e.target.closest('.zu'))&&codeFertig)codeFertig(false)});

// ---------- Fenster „Zeiten pro Airline“ ----------
const zZeiten=()=>$('#settings'),zMeldung=t=>{$('#smsg').textContent=t};
function openSettings(neu=OVR){
 const d=RULES.default,heute=new Set(allDeps().map(airlineOf)),weg=Object.keys(neu.removed).filter(entfernt),C=new Set([...Object.keys(RULES.airlines),...Object.keys(SEEN),...Object.keys(neu.airlines),...neu.hidden,...heute]);C.delete('');for(const c of weg)C.delete(c);
 $('#sbody').innerHTML=[...C].sort().map(c=>{
  const a=RULES.airlines[c]||{},o=neu.airlines[c]||{},s=SEEN[c]||{},aus=neu.hidden.includes(c);
  const info=[heute.has(c)?'heute auf der Tafel':s.last?'zuletzt '+s.last.split('-').reverse().join('.'):'',s.first===viennaDay()&&!RULES.airlines[c]&&!neu.airlines[c]?'neu, Standardzeiten, bitte prüfen':'',o.open!=null||o.close!=null?'eigene Werte':''].filter(Boolean).join(' · ');
  return `<tr data-c="${esc(c)}"${aus?' class="off"':''}><td><label class="rel"><input type="checkbox" data-k="rel"${aus?'':' checked'} aria-label="${esc(c)} relevant"> <b>${esc(c)}</b> <span class="nm">${esc(a.name||s.name||'')}</span></label><small>${esc(info)}</small></td>
<td><input type="number" min="0" max="600" step="5" data-k="open" value="${esc(o.open??a.open??d.open)}" aria-label="${esc(c)} öffnet Minuten vor Abflug"></td><td><input type="number" min="0" max="300" step="5" data-k="close" value="${esc(o.close??a.close??d.close)}" aria-label="${esc(c)} schließt Minuten vor Abflug"></td>
<td><button class="btn sm" data-del="${esc(c)}" title="Aus der Liste entfernen, kommt von selbst zurück, wenn die Airline wieder fliegt">Entfernen</button></td></tr>`}).join('')+
  `<tr><td colspan="4"><small>Häkchen weg: Diese Airline zählt nicht, ihre Abflüge erscheinen nicht im Check-in. „Entfernen“: Die Airline kommt nicht mehr. Steht sie wieder auf der Tafel, ist sie von selbst zurück. Neue Airlines bekommen die Standardzeiten ${esc(d.open)} bis ${esc(d.close)} min. Früheste Öffnung ${esc(RULES.airportOpensAt)}.</small>${weg.length?`<small>Entfernt: ${weg.map(c=>`<button class="lnk" data-undel="${esc(c)}">${esc(c)} zurückholen</button>`).join(' ')}</small>`:''}</td></tr>`;
 $('#sCode').hidden=!schluessel();zMeldung('');zZeiten().classList.add('on');
}
function zLesen(){
 const out={airlines:{},hidden:[],removed:{...OVR.removed}},d=RULES.default;
 document.querySelectorAll('#sbody tr[data-c]').forEach(tr=>{
  const c=tr.dataset.c,a=RULES.airlines[c]||{},q=k=>tr.querySelector(`[data-k=${k}]`),o=q('open').valueAsNumber,z=q('close').valueAsNumber,ov={};if(!q('rel').checked)out.hidden.push(c);
  if(o>=0&&o!==(a.open??d.open))ov.open=o;if(z>=0&&z!==(a.close??d.close))ov.close=z;   // nur, was von der Regel abweicht
  if(Object.keys(ov).length)out.airlines[c]=ov;
 });
 return out;
}
const zFalsch=o=>{for(const c of new Set([...Object.keys(o.airlines)])){const v={...RULES.default,...RULES.airlines[c],...o.airlines[c]};if(v.open<=v.close)return `${c}: Der Check-in muss öffnen, bevor er schließt.`}return ''};
async function zSpeichern(neu,ok){
 const f=zFalsch(neu);if(f){zMeldung(f);return false}zMeldung('Speichert …');let r=await syncSenden(neu);
 if(r==='code'){if(!await codeFragen()){zMeldung('Nicht geändert, dafür braucht es den Code.');return false}r=await syncSenden(neu)}
 if(r==='neu'){openSettings();zMeldung('Auf einem anderen Gerät geändert. Hier ist der neue Stand, bitte noch einmal ändern.');render();return false}
 if(r!==true){zMeldung(r==='code'?'Der Code wurde nicht angenommen.':r);return false}
 openSettings();zMeldung(ok);render();return true;
}
zZeiten().addEventListener('click',async e=>{
 const t=s=>e.target.closest(s);let x;
 if(e.target.id==='settings'||t('#sClose')){zZeiten().classList.remove('on');return}
 if(t('#sSave'))return zSpeichern(zLesen(),'Gespeichert, gilt auf allen Geräten.');
 if(t('#sReset'))return zSpeichern({airlines:{},hidden:[],removed:{}},'Startwerte wiederhergestellt.');
 if(t('#sCode'))return void(await codeFragen(true)&&zMeldung('Code geändert.'));
 if(x=t('[data-del]')){const c=x.dataset.del,n=zLesen();n.removed[c]=viennaDay();delete n.airlines[c];n.hidden=n.hidden.filter(q=>q!==c);if(await zSpeichern(n,c+' entfernt.')){delete SEEN[c];store.set('airlines_seen',SEEN);openSettings();zMeldung(c+' entfernt.')}return}
 if(x=t('[data-undel]')){const c=x.dataset.undel,n=zLesen();delete n.removed[c];n.hidden=n.hidden.filter(q=>q!==c);await zSpeichern(n,c+' ist wieder da.')}
});
$('#sbody').addEventListener('change',async e=>{if(e.target.dataset.k!=='rel')return;const b=e.target;if(!await zSpeichern(zLesen(),b.checked?'Zählt wieder.':'Ausgeblendet.')&&b.isConnected)b.checked=!b.checked});
document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;if(codeFertig)codeFertig(false);else zZeiten().classList.remove('on')});

// ---------- Meldungen: der Server schickt sie, also auch wenn Bandplan zu ist. Kann der Browser das nicht, meldet die offene Seite selbst ----------
const MEL={wie:'aus',tag:'',auf:1,zu:10,land:0,push:false,...store.get('melden',{})},NT={done:store.get('notified',{}),err:''};
const ntPerm=()=>'Notification' in window?Notification.permission:'unsupported';
const melAn=()=>ntPerm()==='granted'&&(MEL.wie==='immer'||MEL.wie==='heute'&&MEL.tag===viennaDay());
async function ntReg(){if(!('serviceWorker' in navigator))return null;try{await navigator.serviceWorker.register('sw.js');return await navigator.serviceWorker.ready}catch(e){return null}}
async function ntShow(titel,body,tag){
 const o={body,tag,renotify:true,vibrate:[300,120,300],lang:'de',icon:'symbol.png',badge:'symbol-klein.png'},r=await ntReg();
 try{if(r)await r.showNotification(titel,o);else new Notification(titel,o)}catch(e){NT.err='Meldung konnte nicht angezeigt werden'}
}
async function ntErlaubt(){                                             // fragt den Browser, falls nötig
 if(ntPerm()==='unsupported')NT.err='Dieser Browser kann keine Meldungen zeigen.';else if((ntPerm()==='granted'?'granted':await Notification.requestPermission())!=='granted')NT.err='Nicht erlaubt. In den Website-Einstellungen des Browsers erlauben.';
 return !NT.err;
}
async function melSenden(test){                                         // meldet dieses Gerät beim Server an, mit neuen Wünschen oder wieder ab
 const an=melAn(),r=await ntReg();if(!r||!r.pushManager){if(an)throw new Error('kein Push');return}
 let a=await r.pushManager.getSubscription();const schick=o=>holeJson(SERVER+'/push',15000,{method:'POST',body:JSON.stringify({abo:a,...o})});
 if(!an){if(a){await schick({aus:1}).catch(()=>{});await a.unsubscribe()}return}
 if(!a)a=await r.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:(await holeJson(SERVER+'/push')).key});
 await schick({auf:MEL.auf,zu:MEL.zu,land:MEL.land,tag:MEL.wie==='heute'?MEL.tag:'',wo:N.pfad||'',test:test?1:0});
}
async function melStell(k,v){
 NT.err='';if(k==='wie'){if(v!=='aus'&&!await ntErlaubt())v='aus';MEL.wie=v;MEL.tag=viennaDay()}else if(k)MEL[k]=+v;
 try{await melSenden(k==='wie');MEL.push=melAn()}catch(e){MEL.push=false}
 store.set('melden',MEL);
}
function meldeSelbst(id,titel,text){if(NT.done[id])return;NT.done[id]=Date.now();store.set('notified',NT.done);ntShow(titel,text,id)}
function ntCheck(){
 if(!melAn()||MEL.push||!data||!data.board)return;const now=Date.now(),tag='@'+(data.board.day||'');
 for(const [k,t] of Object.entries(NT.done))if(now-t>24*3600e3)delete NT.done[k];
 for(const f of deps()){
  if(/annul|gestrichen|cancel/i.test(f.info||''))continue;const c=ciOf(f),n=f.flights[0]||'',id=n+'@'+f.time+tag,rest=c.close-now;
  if(MEL.auf&&now>=c.open&&now-c.open<5*60000)meldeSelbst('auf:'+id,`${nKurz(f.place)} ist offen`,`${n}, bis ${hmMs(c.close)}`);
  if(MEL.zu&&rest>0&&rest<=MEL.zu*60000)meldeSelbst('zu:'+id,`${nKurz(f.place)} schließt in ${Math.max(1,Math.round(rest/60000))} min`,`${n}, bis ${hmMs(c.close)}`);
 }
}
if(MEL.wie!=='aus'&&ntPerm()==='granted')setTimeout(()=>melStell(),3000);   // die Zustelladresse kann sich ändern: bei jedem Öffnen kurz auffrischen

// ---------- Hinweis, wenn etwas nicht aktuell ist ----------
function warnen(){
 const b=$('#staleBoard'),B=data&&data.board,alt=B&&B.fetched?(Date.now()/1000-B.fetched)/60:null;let t='';
 if(LIVE.ok===false&&Date.now()-LIVE.at>120000)t='Der Server ist gerade nicht erreichbar. '+(B?'Die Flugtafel ist von '+hm(B.fetched)+' Uhr, Flieger sind nicht zugeordnet.':'Es wird weiter versucht.');
 else if(alt>20&&(h=>h>=5&&h<23)(+hmMs(Date.now()).slice(0,2)))t=`Die Flugtafel ist von ${hm(B.fetched)} Uhr. „gelandet“, „gestartet“ und Zeiten können veraltet sein.`;
 b.hidden=!t;if(b.textContent!==t)b.textContent=t;
}

// ================= Flache Karte =================
// Natural-Earth-Daten (geo.json), azimutal um den Flughafen gelegt (km), frei zoom- und verschiebbar
const COL={arr:'var(--arr)',dep:'var(--dep)',oth:'var(--oth)'};
const kindOf=p=>p.fl&&(p.c.k==='arr'||p.c.k==='dep')&&nTreu(p)?p.c.k:'oth';   // farbig sind nur Flieger, die sicher zu einem Flug der Tafel gehören
const PLANE='M0 -6C1 -6 1.4 -5 1.4 -4L1.4 -1.2L6 1.6L6 3L1.4 1.8L1.1 4.4L2.6 5.6L2.6 6.4L0 5.8L-2.6 6.4L-2.6 5.6L-1.1 4.4L-1.4 1.8L-6 3L-6 1.6L-1.4 -1.2L-1.4 -4C-1.4 -5 -1 -6 0 -6Z';
const view={cx:0,cy:0,u:1};   // Mitte in km (Ost/Süd positiv), u = km pro Bildschirmpixel
let VW=400,VH=400,KM=null;    // Kartengröße in px, Geodaten in km
const KARTE=$('#scopeBox');
const MASS={k:1,lab:6.9,schrift:'Barlow,sans-serif',schmal:'"Barlow Condensed",sans-serif'};   // k = Vergrößerung der Karte am Bildschirm, lab = Breite eines Buchstabens; jede Ansicht hat ihre Schrift
function km(lat,lon){const d=dist(apt.lat,apt.lon,lat,lon),b=bearing(apt.lat,apt.lon,lat,lon)*R;return[Math.sin(b)*d,-Math.cos(b)*d]}
function buildKm(){
 if(!GEO||KM)return;
 const conv=lines=>(lines||[]).map(ln=>{const a=new Float32Array(ln.length*2);let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;ln.forEach((p,i)=>{const [x,y]=km(p[1],p[0]);a[2*i]=x;a[2*i+1]=y;x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y)});return{a,bb:[x0,y0,x1,y1]}});
 KM={land:conv(GEO.land),coast:conv(GEO.coast),lakes:conv(GEO.lakes),borders:conv(GEO.borders),cities:(GEO.cities||[]).map(c=>{const [x,y]=km(c[2],c[1]);return{n:c[0],x,y}})};
}
const px=x=>(x-view.cx)/view.u+VW/2, py=y=>(y-view.cy)/view.u+VH/2;
function geoPath(list,close){
 const vx0=view.cx-VW/2*view.u,vx1=view.cx+VW/2*view.u,vy0=view.cy-VH/2*view.u,vy1=view.cy+VH/2*view.u;
 let d='';
 for(const {a,bb} of list){
  if(bb[2]<vx0||bb[0]>vx1||bb[3]<vy0||bb[1]>vy1)continue;
  for(let i=0;i<a.length;i+=2)d+=(i?'L':'M')+px(a[i]).toFixed(1)+' '+py(a[i+1]).toFixed(1);
  if(close)d+='Z';
 }
 return d;
}
// Nicht über den Kartenbereich hinaus (Daten reichen ~500 km um den Flughafen)
const MAPLIM=2700; // ganz Europa (Kartendaten reichen etwa so weit)
function clampView(){
 view.u=Math.min(view.u,MAPLIM/(Math.max(VW,VH)/2));
 const hx=VW/2*view.u,hy=VH/2*view.u;
 view.cx=Math.max(-MAPLIM+hx,Math.min(MAPLIM-hx,view.cx));
 view.cy=Math.max(-MAPLIM+hy,Math.min(MAPLIM-hy,view.cy));
}
const nMitte=weg=>$('#nMap').classList.toggle('weg',weg);
const verschoben=()=>!SZ.an;
// Die Karte rückt von selbst das ins Bild, was zählt: Innsbruck und die Flieger in der Nähe, sonst alle, die gerade fliegen, sonst den eingestellten Umkreis.
// Beim Öffnen immer, danach nur, solange niemand selbst schiebt, vergrößert oder einen Flieger wählt. Der Knopf zum Zentrieren schaltet es wieder ein
const SZ={an:true,vor:0,raf:0};
// Eine Regel für alle Ansichten (2D, 3D, Inntal):
// 1. Wer in Innsbruck steht, ist kein Flieger auf der Karte, sondern steht als Schild unter INN. Das gilt auch, wenn er am Boden nichts sendet.
// 2. Ein Flieger am Boden erscheint nur, solange er wirklich rollt oder gerade erst gelandet ist.
// 3. Im Bild ist, wer näher als 90 km fliegt. Ist keiner so nah, sind es alle, die gerade fliegen
const parkt=p=>p.ground&&p.d<15&&!(p.gs>3&&posAge(p)<60)&&!(p.fl&&p.fl.kind==='arr'&&Date.now()-nAnk(p.fl).zeit<NACH);
const hierSteht=()=>((data&&data.board&&data.board.departures)||[]).filter(f=>{if(nFrei(f)||nAus(f))return false;const z=f.zu,a=nPaar(f),p=z&&planes.find(p=>p.hex===z.hex);return !!(z&&z.hex&&z.how!=='est'&&!z.weg||a&&nAnk(a).da)&&!(p&&!p.ghost&&(!p.ground||!parkt(p)))}).sort((a,b)=>fTime(a)-fTime(b));
const hierText=()=>{const L=hierSteht();return [...L.slice(0,3).map(f=>nKurz(f.place)+' '+f.flights[0]+' steht'),...(L.length>3?[`und ${L.length-3} weitere`]:[])]};
const imBild=()=>{const L=planes.filter(p=>kindOf(p)!=='oth'&&!p.ghost&&!p.ground),nah=L.filter(p=>p.d<90);return nah.length?nah:L};
function szene(){
 const neu=Date.now()-SZ.vor>5000;SZ.vor=Date.now();if(neu&&!st.sel)SZ.an=true;if(!SZ.an||st.sel||!KARTE.clientWidth)return;
 VW=KARTE.clientWidth;VH=KARTE.clientHeight||400;const F=imBild(),halb=Math.min(VW,VH)/2-14;
 let z;if(!F.length)z={cx:0,cy:0,u:(store.get('range',100)||100)/halb};
 else{const P=[[0,0],...F.map(p=>km(...livePos(p)))],X=P.map(q=>q[0]),Y=P.map(q=>q[1]),x0=Math.min(...X),x1=Math.max(...X),y0=Math.min(...Y),y1=Math.max(...Y),rx=VW<520?150:300,ry=170;
  z={cx:(x0+x1)/2,cy:(y0+y1)/2,u:Math.max((x1-x0)/Math.max(80,VW-rx),(y1-y0)/Math.max(80,VH-ry),32/halb)}}
 const raus=F.some(p=>{const [a,b]=km(...livePos(p)),x=px(a),y=py(b);return x<50||y<60||x>VW-90||y>VH-40}),da=Math.abs(z.u/view.u-1)<.45&&Math.hypot(z.cx-view.cx,z.cy-view.cy)<.22*Math.min(VW,VH)*view.u;
 if(neu||matchMedia('(prefers-reduced-motion:reduce)').matches){if(neu||raus||!da)Object.assign(view,z);return}
 if(!raus&&da||SZ.raf)return;const v={...view},t0=performance.now(),S=t=>{const k=Math.min(1,Math.max(0,(t-t0)/900)),e=k*k*(3-2*k);if(!SZ.an||document.hidden){SZ.raf=0;return}view.cx=v.cx+(z.cx-v.cx)*e;view.cy=v.cy+(z.cy-v.cy)*e;view.u=v.u*(z.u/v.u)**e;renderScope();SZ.raf=k<1?requestAnimationFrame(S):0};SZ.raf=requestAnimationFrame(S);
}
function setRange(r){const s=KARTE;VW=s.clientWidth||400;VH=s.clientHeight||400;view.cx=0;view.cy=0;view.u=r/(Math.min(VW,VH)/2-14)}
let BUBS=[];
// Schlichte Beschriftung: nur die Flugnummer neben dem Flieger. Überlappt sie überall, bleibt sie weg
// (außer beim ausgewählten Flieger). Die Beschriftung ist genauso anklickbar wie der Flieger.
function label(x,y,anc,txt,force){
 const w=txt.length*MASS.lab+6;
 // Plätze rund um den Flieger: rechts/links, dann darüber/darunter versetzt. Der ausgewählte Flieger
 // bekommt seine Beschriftung immer – notfalls am ersten Platz, auch wenn dort schon etwas steht.
 // Steht die Nummer versetzt, verbindet eine feine Linie sie mit ihrem Flieger.
 const op=anc==='end'?'start':'end';
 const cand=[[anc,0],[op,0],[anc,-17],[anc,17],[op,-17],[op,17],[anc,-34],[anc,34],[op,-34],[op,34]];
 const rect=([a,dy])=>{const bx=Math.max(4,Math.min(VW-w-4,a==='end'?x-16-w:x+16));return{r:[bx,y+dy-11,bx+w,y+dy+6],a,dy}};
 let c=cand.map(rect).find(({r})=>r[1]>=2&&r[3]<=VH-2&&!BUBS.some(b=>!(r[2]<b[0]||r[0]>b[2]||r[3]<b[1]||r[1]>b[3])));
 if(!c&&force)c=rect(cand[0]);
 if(!c)return '';
 const r=c.r;BUBS.push(r);
 const lx=c.a==='end'?r[2]-2:r[0]+2,ly=r[1]+8;
 const lead=c.dy?`<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${lx.toFixed(1)}" y2="${ly.toFixed(1)}" stroke="var(--mapink)" stroke-width="1" opacity=".45"/>`:'';
 return `${lead}<rect x="${r[0].toFixed(1)}" y="${(r[1]-1).toFixed(1)}" width="${w.toFixed(1)}" height="19" fill="transparent" class="lbr"/><text x="${(r[0]+3).toFixed(1)}" y="${(r[1]+14).toFixed(1)}" font-size="${force?14:13}" font-weight="700" fill="var(--mapink)" stroke="var(--land)" stroke-width="3.5" stroke-linejoin="round" paint-order="stroke" class="lab">${esc(txt)}</text>`;
}
// Weiches Gleiten: zwischen zwei Datenständen rechnen wir die Position aus Tempo und Kurs weiter (höchstens 60 s, nahe Innsbruck 25 s).
// Weicht der neue Stand ab, fährt der Flieger etwas schneller oder langsamer, bis es passt – er springt nicht und fliegt nie rückwärts.
const posAge=p=>Math.max(0,Date.now()/1000-((p.ghost?data.generated:p.genAt||data.generated)-(p.seen||0)));   // Alter der Position in Sekunden
// Nach dem Abheben ist fast zwei Minuten lang kein Signal zu empfangen. Bis dahin fliegt er weiter, wie es dort alle tun: das Tal entlang, mit gleichem Tempo, gut 3000 Fuß je Minute hinauf
const TALWEG={w:[[47.2588,11.331],[47.263,11.232],[47.268,11.217],[47.274,11.195],[47.279,11.179],[47.292,11.133],[47.301,11.109],[47.334,11.071]],o:[[47.2616,11.357],[47.275,11.45],[47.29,11.55],[47.31,11.66],[47.35,11.76]]};
function nSteig(p){
 if(!data||p.ghost||p.ground||p.trk==null||!(p.gs>90)||p.alt==null||p.alt>9000||!(p.d<11)||!(p.vr>-300)||!p.fl||p.fl.kind!=='dep'||!nFrei(p.fl))return null;const t=posAge(p);if(t<6||t>200)return null;
 const W=TALWEG[Math.sin(p.trk*R)<0?'w':'o'],km=(a,b)=>dist(a[0],a[1],b[0],b[1]),weg=dist(p.lat,p.lon,W[0][0],W[0][1])+.05;let i=0;W.forEach((q,k)=>{if(km(q,W[0])<=weg)i=k});
 let a=[p.lat,p.lon],w=p.gs*.92*1.852/3600*t,k=i+1,g=p.trk;for(;k<W.length;k++){const d=km(a,W[k]);g=bearing(a[0],a[1],W[k][0],W[k][1]);if(d>=w)break;w-=d;a=W[k]}
 const c=Math.cos(a[0]*R)*111.2;return{la:a[0]+w*Math.cos(g*R)/111.2,lo:a[1]+w*Math.sin(g*R)/c,trk:g,alt:Math.min(11000,p.alt+Math.max(2600,Math.min(3400,p.vr>800?p.vr:3200))/60*t)};
}
const GLA=new Map();
function livePos(p){
 if(!p.ghost){const e=nEndPos(p);if(e)return e}
 if(p.ghost||p.ground||p.trk==null||!(p.gs>30)||!data)return[p.lat,p.lon];
 const n=Date.now(),v=p.gs*1.852/3600,gerade=Math.cos((bearing(p.lat,p.lon,apt.lat,apt.lon)-p.trk)*R)>.97,w=v*Math.min(p.d<15&&!gerade?25:60,posAge(p)),S=nSteig(p),t=(S?S.trk:p.trk)*R,s=Math.sin(t),c=Math.cos(t),cl=Math.cos(p.lat*R)*111.2;
 const la=S?S.la:p.lat+w*c/111.2,lo=S?S.lo:p.lon+w*s/cl,o=GLA.get(p.hex);
 if(!o||n-o.n>4000||dist(o.la,o.lo,la,lo)>25){GLA.set(p.hex,{la,lo,n});return[la,lo]}
 const dt=(n-o.n)/1000;if(dt<=0)return[o.la,o.lo];
 const x=(lo-o.lo)*cl,y=(la-o.la)*111.2,l=x*s+y*c,q=x*c-y*s,a=Math.max(v*dt*.3,v*dt+(l-v*dt)*(1-Math.exp(-dt/5))),b=q*(1-Math.exp(-dt/3));
 o.la+=(a*c-b*s)/111.2;o.lo+=(a*s+b*c)/cl;o.n=n;return[o.la,o.lo];
}
// Runde Linie durch alle Punkte statt gerader Stücke mit Ecken. s: Abstand der Zwischenpunkte, ende: Richtung am letzten Punkt
function rund(P,s,ende){
 if(P.length<3&&!ende)return P;const l=P.slice(1).map((q,i)=>Math.hypot(q[0]-P[i][0],q[1]-P[i][1])||1e-6),T=P.map((q,i)=>{if(ende&&i===P.length-1)return q.map((v,k)=>k<2?ende[k]:(v-P[i-1][k])/l[i-1]);const a=Math.max(0,i-1),b=Math.min(P.length-1,i+1);return q.map((v,k)=>(P[b][k]-P[a][k])/((i?l[i-1]:0)+(l[i]||0)))}),A=[P[0]];
 for(let i=0;i<l.length;i++){const n=Math.max(1,Math.min(24,Math.ceil(l[i]/s)));for(let j=1;j<=n;j++){const u=j/n,v=1-u;A.push(j===n?P[i+1]:P[i].map((a,k)=>(1+2*u)*v*v*a+u*v*v*l[i]*T[i][k]+u*u*(3-2*u)*P[i+1][k]-u*u*v*l[i]*T[i+1][k]))}}
 return A;
}
// Spurpunkte, die schon vor dem gezeichneten Flieger liegen, weglassen: sonst läuft die Linie über ihn hinaus und zurück
function trailBis(p,la,lo){
 const tr=TRAIL.get(p.hex)||[];if(p.trk==null||p.ground)return tr;let n=tr.length;const s=Math.sin(p.trk*R),c=Math.cos(p.trk*R),k=Math.cos(la*R);
 while(n>0){const x=(tr[n-1][1]-lo)*k*111.2,y=(tr[n-1][0]-la)*111.2;if(x*s+y*c>0&&Math.hypot(x,y)<15)n--;else break}
 return n<tr.length?tr.slice(0,n):tr;
}
let rafPending=false;
function renderScopeSoon(){if(!rafPending){rafPending=true;requestAnimationFrame(()=>{rafPending=false;renderScope()})}}
function renderScope(){
 const svg=$('#scope');if(!KARTE.clientWidth)return;
 if(KARTE.clientWidth!==VW||KARTE.clientHeight!==VH){const keep=view.u*Math.min(VW,VH);VW=KARTE.clientWidth;VH=KARTE.clientHeight;view.u=keep/Math.min(VW,VH)}
 buildKm();clampView();nMitte(verschoben());svg.setAttribute('viewBox',`0 0 ${VW} ${VH}`);
 let h=`<rect width="${VW}" height="${VH}" fill="${KM?'var(--sea)':'var(--land)'}"/>`;
 if(KM){
  h+=`<path d="${geoPath(KM.land,true)}" fill="var(--land)" fill-rule="evenodd"/>`;
  h+=`<path d="${geoPath(KM.coast,false)}" fill="none" stroke="var(--geo)" stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round"/>`;
  h+=`<path d="${geoPath(KM.lakes,true)}" fill="var(--sea)" fill-rule="evenodd" stroke="var(--geo)" stroke-width=".8" stroke-linejoin="round"/>`;
  h+=`<path d="${geoPath(KM.borders,false)}" fill="none" stroke="var(--geo)" stroke-width="1" stroke-dasharray="5 4" stroke-linecap="round"/>`;
  h+=nNahKarte();
 }
 // Distanzringe um den Flughafen
 const ax=px(0),ay=py(0);
 const ks=nSperr(),KN=[ks,nSperr('.mctl')].filter(Boolean),li=ks?ks[0]+4:20,RINGS=[[0,VH-44,li+210,VH],...KN];   // Maßstab und Knöpfe freihalten
 for(const r of [25,50,100,200,400,800,1600]){
  const rp=r/view.u;if(rp<30||rp>Math.hypot(VW,VH))continue;
  h+=`<circle cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" r="${rp.toFixed(1)}" fill="none" stroke="var(--geo)" stroke-width="1" stroke-dasharray="3 5"/>`;
  const ly=ay-rp;if(ly>12&&ly<VH-12&&ax>20&&ax<VW-20){const t=`${r} km`,w=t.length*6.4+10;RINGS.push([ax-w/2,ly-9,ax+w/2,ly+9]);h+=`<text x="${ax.toFixed(1)}" y="${(ly+4.5).toFixed(1)}" font-size="12" text-anchor="middle" class="mapt" fill="var(--geotxt)" stroke="var(--land)" stroke-width="5" paint-order="stroke">${t}</text>`}
 }
 // Ländernamen groß und blass: zeigen auf einen Blick, aus welcher Richtung ein Flieger kommt
 const CTRY=[];
 for(const [n,la,lo] of COUNTRIES){
  const fs=VW<500?13:15,w=n.length*fs*.78,[kx,ky]=km(la,lo),x=px(kx),y=py(ky);
  if(x-w/2<8||x+w/2>VW-8||y<30||y>VH-40)continue;          // nur ganz sichtbar
  const r=[x-w/2,y-fs,x+w/2,y+3];if(RINGS.some(b=>!(r[2]<b[0]||r[0]>b[2]||r[3]<b[1]||r[1]>b[3])))continue;
  CTRY.push(r);
  h+=`<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" font-size="${VW<500?13:15}" font-weight="600" letter-spacing="3" fill="var(--ctry)" class="mapt" style="font-weight:600">${n}</text>`;
 }
 // Orte: die größten zuerst, ohne Überlappung – beim Hineinzoomen erscheinen mehr
 if(KM){
  // Ortsnamen weichen den Fliegern und ihren Nummern aus (die sind wichtiger)
  const PL=[];for(const p of planes){if(kindOf(p)==='oth'&&!st.others)continue;const [kx,ky]=km(p.lat,p.lon),x=px(kx),y=py(ky);if(x>0&&y>0&&x<VW&&y<VH)PL.push([x-95,y-16,x+95,y+16])}
  const placed=[[ax-20,ay-20,ax+20,ay+20],...RINGS,...CTRY,...PL];let n=0;
  for(const c of KM.cities){
   if(n>=12)break;
   const x=px(c.x),y=py(c.y);if(x<6||y<14||x>VW-60||y>VH-6)continue;
   if(Math.hypot(c.x,c.y)<4)continue;
   const w=c.n.length*7.4+10,bx=[x-4,y-18,x+w,y+6];
   if(placed.some(p=>!(bx[2]<p[0]||bx[0]>p[2]||bx[3]<p[1]||bx[1]>p[3])))continue;
   placed.push(bx);n++;
   h+=`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.5" fill="var(--panel)" stroke="var(--geotxt)" stroke-width="1.2"/><text x="${(x+5).toFixed(1)}" y="${(y-3).toFixed(1)}" class="mapt" font-size="12.5" fill="var(--geotxt)">${esc(c.n)}</text>`;
  }
 }
 // Maßstab, links bündig mit den Knöpfen; Norden ist immer oben
 const nice=[1,2,5,10,20,25,50,100,200,500,1000,2000],want=view.u*90,sb=nice.find(v=>v>=want)||2000,sl=sb/view.u;
 h+=`<g transform="translate(${li} ${VH-16})" stroke="var(--mapink2)"><path d="M1 -8V0H${sl.toFixed(1)}V-8" fill="none" stroke="var(--land)" stroke-width="5"/><path d="M1 -8V0H${sl.toFixed(1)}V-8" fill="none" stroke-width="1.6"/><text x="${(sl+8).toFixed(1)}" y="1" font-size="13" class="mapt" fill="var(--mapink2)" stroke="var(--land)" stroke-width="4" paint-order="stroke">${sb} km</text></g>`;
 // Flughafen über die Spuren, aber unter die Flieger zeichnen, damit Flieger direkt nach dem Start anklickbar bleiben
 const INNZ=`<g transform="translate(${ax.toFixed(1)} ${ay.toFixed(1)})"><circle r="15" fill="var(--mapink)" stroke="var(--panel)" stroke-width="2.5"/><text y="4.5" font-size="12" text-anchor="middle" fill="var(--panel)" font-weight="700">INN</text></g>`;
 if(!data)h+=INNZ;
 if(data){
  const items=[],m=22;
  for(const p of planes){
   const k=kindOf(p);
   const [la,lo]=livePos(p),[kx,ky]=km(la,lo);let x=px(kx),y=py(ky);
   const out=x<m||y<m||x>VW-m||y>VH-m;
   if(k==='oth'?!st.others||out:parkt(p)&&st.sel!==p.hex)continue;
   if(out){ // an den Rand setzen, Richtung vom Kartenmittelpunkt
    const cx=VW/2,cy=VH/2,dx=x-cx,dy=y-cy,t=Math.min((VW/2-m)/Math.abs(dx||1e-9),(VH/2-m)/Math.abs(dy||1e-9));x=cx+dx*t;y=cy+dy*t;for(const[i,q]of KN.entries())if(x>q[0]-14&&x<q[2]+14&&y>q[1]-14&&y<q[3]+14){if(!i&&q[2]-x<x-q[0]+60)x=q[2]+22;else y=q[3]+20}
   }
   items.push({p,k,x,y,out,dx:x-VW/2,dy:y-VH/2});
  }
  items.sort((a,b)=>(b.k==='oth')-(a.k==='oth'));{const Q=items.filter(q=>q.k!=='oth').sort((a,b)=>a.x-b.x);for(let n=0;n<4;n++)for(let i=0;i<Q.length;i++)for(let j=i+1;j<Q.length;j++){const a=Q[i],b=Q[j],dx=b.x-a.x,dy=b.y-a.y,l=Math.hypot(dx,dy);if(l>=25)continue;const w=(25-l)/2+.2,ux=l>2?dx/l:1,uy=l>2?dy/l:0;a.x-=ux*w;b.x+=ux*w;a.y-=uy*w;b.y+=uy*w}}
  for(const {p,k,x,y,out} of items)if(k==='arr'&&!out&&!p.ground&&st.sel===p.hex)h+=`<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${ax.toFixed(1)}" y2="${ay.toFixed(1)}" stroke="var(--arr)" stroke-width="1.6" stroke-dasharray="3 4" stroke-linecap="round" opacity=".85"/>`;
  for(const {p,k,x,y,out} of items){
   let tr=trailBis(p,...livePos(p));const full=TRK.has(p.hex);if((out&&!full)||!tr||tr.length<2||(p.ground&&!full))continue;
   const ab=k==='dep'&&dist(tr[0][0],tr[0][1],apt.lat,apt.lon);if(ab>2&&ab<45)tr=[[apt.lat,apt.lon],...tr];   // das erste Signal kommt oft erst im Steigflug: die Spur beginnt trotzdem in Innsbruck, wie in 3D
   const z=[x,y],w=(p.trk||0)*R,hx=Math.sin(w),hy=-Math.cos(w);let P=[];for(const [la,lo] of tr){const [kx,ky]=km(la,lo),q=[px(kx),py(ky)],l=P[P.length-1];if(!l||Math.hypot(q[0]-l[0],q[1]-l[1])>4)P.push(q)}
   if(!out){while(P.length>1&&Math.hypot(P[P.length-1][0]-x,P[P.length-1][1]-y)<26)P.pop();P.push(p.ground||p.trk==null?z:[x-hx*9,y-hy*9])}   // läuft in Flugrichtung ins Heck
   P=rund(P,7,out||p.ground||p.trk==null?null:[hx,hy]);if(P.length<2)continue;const id='sp'+p.hex.replace(/\W/g,''),d='M'+P.map(q=>q[0].toFixed(1)+' '+q[1].toFixed(1)).join('L'),br=st.sel===p.hex?5:4;
   // wie im Inntal: am Flieger kräftig, nach hinten schwächer
   h+=`<defs><radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${Math.round(Math.max(VW,VH)*.6)}"><stop offset="0" stop-color="${COL[k]}" stop-opacity=".95"/><stop offset="1" stop-color="${COL[k]}" stop-opacity="${k==='oth'?.15:.35}"/></radialGradient></defs><g class="spur" fill="none" stroke-linejoin="round" stroke-linecap="round"><path d="${d}" stroke="var(--land)" stroke-width="${br+3}" opacity=".7"/><path class="sl" d="${d}" stroke="url(#${id})" stroke-width="${br}"/></g>`;
  }
  h+=INNZ;
  const hier=hierText(),hb=Math.max(0,...hier.map(t=>t.length))*6.9;if(ax>0&&ay>0&&ax<VW&&ay<VH)hier.forEach((t,i)=>{h+=`<text x="${ax.toFixed(1)}" y="${(ay+33+i*16).toFixed(1)}" text-anchor="middle" font-size="12.5" class="mapt hier" fill="var(--mapink)" stroke="var(--land)" stroke-width="4" paint-order="stroke">${esc(t)}</text>`});
  const labels=[];BUBS=[[ax-19,ay-19,ax+19,ay+19],...(hier.length?[[ax-hb/2,ay+19,ax+hb/2,ay+24+hier.length*16]]:[]),...RINGS]; // Flughafen-Symbol, Ringbeschriftung, Knöpfe freihalten
  for(const {x,y} of items)BUBS.push([x-11,y-11,x+11,y+11]);           // Flieger selbst nicht überdecken
  for(const {p,k,x,y,out,dx,dy} of items){
   const sel=st.sel===p.hex,c=COL[k],rot=out?Math.atan2(dx,-dy)/R:(p.trk||0);
   h+=`<g class="pt ${k}" data-hex="${esc(p.hex)}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})" style="cursor:pointer"${p.ghost?' opacity=".45"':''}><circle r="18" fill="transparent"/>`;
   if(sel)h+=`<circle r="17" fill="none" stroke="var(--mapink)" stroke-width="2" stroke-dasharray="5 3"/>`;
   if(!out&&k!=='oth'&&!p.ground&&p.trk!=null&&!((TRAIL.get(p.hex)||[]).length>=2))h+=`<path d="M0 10V42" stroke="${c}" stroke-width="3" stroke-linecap="round" opacity=".35" transform="rotate(${rot.toFixed(0)})"/>`;   // Schweif: woher er kommt
   h+=out?`<path d="M0 -9L7.5 6L-7.5 6Z" fill="${c}" stroke="var(--mapink)" stroke-width="1.4" stroke-linejoin="round" transform="rotate(${rot.toFixed(0)})"/>`
         :`<path class="fp" d="${PLANE}" fill="${c}" stroke="var(--bg)" stroke-width="1" stroke-linejoin="round" paint-order="stroke" transform="rotate(${rot.toFixed(0)}) scale(${k==='oth'?1.2:1.9})"/>`;
   h+=`</g>`;
   if(k!=='oth'||sel){
    const l1=nName(p)+frag(p);
    const anc=x>VW*.6?'end':'start';
    labels.push({sel,p,s:()=>`<g class="pt ${k}" data-hex="${esc(p.hex)}" style="cursor:pointer"${p.ghost?' opacity=".55"':''}>${label(x,y,anc,l1,sel)}</g>`});
   }
  }
  // ausgewählter Flieger zuerst, damit seine Beschriftung sicher Platz bekommt
  labels.sort((a,b)=>b.sel-a.sel);
  h+=labels.map(l=>l.s()).join('');
 }
 svg.innerHTML=h;
}
// Zoomen und Verschieben (Maus, Mausrad, Touch mit zwei Fingern)
function zoomAt(f,sx,sy){
 const nu=Math.min(20,Math.max(.03,view.u*f));
 const kx=view.cx+(sx-VW/2)*view.u,ky=view.cy+(sy-VH/2)*view.u;
 view.u=nu;view.cx=kx-(sx-VW/2)*nu;view.cy=ky-(sy-VH/2)*nu;
 st.range=0;SZ.an=false;renderScopeSoon();
}
{
 const box=KARTE,pts=new Map();let moved=0,last=null;
 const pos=e=>{const r=box.getBoundingClientRect();return[(e.clientX-r.left)/MASS.k,(e.clientY-r.top)/MASS.k]};
 box.addEventListener('wheel',e=>{if(e.target.closest('#rinfo'))return;e.preventDefault();zoomAt(Math.exp(e.deltaY*.0015),VW/2,VH/2)},{passive:false}); // Mitte bleibt fix
 box.addEventListener('pointerdown',e=>{if(e.target.closest('#rinfo'))return;box.setPointerCapture(e.pointerId);pts.set(e.pointerId,pos(e));moved=0;last=null;box.classList.add('drag')});
 box.addEventListener('pointermove',e=>{
  if(!pts.has(e.pointerId))return;
  const prev=pts.get(e.pointerId),cur=pos(e);pts.set(e.pointerId,cur);
  if(pts.size===1){view.cx-=(cur[0]-prev[0])*view.u;view.cy-=(cur[1]-prev[1])*view.u;moved+=Math.hypot(cur[0]-prev[0],cur[1]-prev[1]);if(moved>6)SZ.an=false;st.range=0;renderScopeSoon()}
  else if(pts.size===2){
   const [a,b]=[...pts.values()],d=Math.hypot(a[0]-b[0],a[1]-b[1]),mx=(a[0]+b[0])/2,my=(a[1]+b[1])/2;
   if(last){view.cx-=(mx-last.mx)*view.u;view.cy-=(my-last.my)*view.u;zoomAt(last.d/d,mx,my)}
   last={d,mx,my};moved+=10;
  }
 });
 const end=e=>{pts.delete(e.pointerId);last=null;if(!pts.size)box.classList.remove('drag')};
 box.addEventListener('pointerup',e=>{
  const wasClick=moved<6&&pts.size===1;end(e);
  if(wasClick){const t=document.elementFromPoint(e.clientX,e.clientY)?.closest('.pt');if(t)waehle(t.dataset.hex);else if(st.sel||st.selF){st.sel=null;st.selF=null;render()}}
 });
 box.addEventListener('pointercancel',end);
 // Eine Leiste für beide Karten. Zentrieren ist nur da, solange die Karte verschoben oder vergrößert ist
 const drei=()=>N.bild==='3d',klick=(id,f)=>$(id).addEventListener('click',()=>{N.tipp=Date.now();f()});
 klick('#zin',()=>drei()?dNaeher(1.5):zoomAt(1/1.5,VW/2,VH/2));klick('#zout',()=>drei()?dNaeher(1/1.5):zoomAt(1.5,VW/2,VH/2));
 klick('#zhome',()=>{if(drei())return dZurueck();st.range=store.get('range',100)||100;st.sel=st.selF=null;SZ.an=true;SZ.vor=0;szene();render();renderScope()});
 window.addEventListener('resize',renderScopeSoon);
}
setInterval(()=>{if(!document.hidden&&KARTE.clientWidth&&!KARTE.classList.contains('drag'))sicher('Karte',renderScope)},1000);
// Kartenausschnitt so wählen, dass die ganze Strecke zu sehen ist: Spur, Flieger, Innsbruck und der andere Ort. dazu = andere Flieger, die sonst unter den Knöpfen lägen
function fitTrack(p,dazu){
 if(!p||!VW)return;const P=[[0,0],km(p.lat,p.lon),...(dazu||[]).map(o=>km(...livePos(o)))],ll=p.fl&&placeLL(p.fl.place);
 for(const t of TRAIL.get(p.hex)||[])P.push(km(t[0],t[1]));if(ll)P.push(km(ll[0],ll[1]));
 const X=P.map(q=>q[0]),Y=P.map(q=>q[1]),x0=Math.min(...X),x1=Math.max(...X),y0=Math.min(...Y),y1=Math.max(...Y);
 // Platz, den das Infofenster verdeckt, freihalten (Handy: unten oder oben, breit: seitlich)
 const b=$('#rinfo'),on=b.classList.contains('on'),wide=VW>=520,side=on&&wide?b.offsetWidth+16:0,low=on&&!wide?b.offsetHeight+14:0,L=b.classList.contains('sl'),top=b.classList.contains('top');
 view.u=Math.min(20,Math.max(.03,(x1-x0)/Math.max(80,VW-(wide?90:70)-Math.max(side,wide?62:62)),(y1-y0)/Math.max(80,VH-90-low)));
 const q=nSperr(),ob=q?q[3]+22:0;if(q&&!low)view.u=Math.min(20,Math.max(.03,(x1-x0)/Math.max(80,VW-150-side),(y1-y0)/Math.max(80,VH-ob-44)));view.cx=(x0+x1)/2+(side?(L?-1:1)*side/2:0)*view.u;view.cy=(y0+y1)/2+(top?-1:1)*low/2*view.u-(q&&!low?(ob-44)/2*view.u:0);if(q&&!dazu){const D=planes.filter(o=>{if(o===p||kindOf(o)==='oth'||o.lat==null)return false;const [a,b]=km(...livePos(o)),x=px(a),y=py(b);return x>q[0]-16&&x<q[2]+16&&y>-60&&y<q[3]+16});if(D.length)return fitTrack(p,D)}st.range=0;SZ.an=false;renderScope();
}
// Nah an den Flieger heran: am Boden so weit, dass man das Rollen sieht
function zoomPlane(p){
 if(!p||!VW)return;const [kx,ky]=km(...livePos(p));view.cx=kx;view.cy=ky;view.u=(p.ground?2.5:25)/(Math.min(VW,VH)/2);st.range=0;SZ.an=false;justSel=true;placeInfo(p);renderScope();
}
function insBild(p){
 if(!p||!VW)return;const [kx,ky]=km(p.lat,p.lon),x=px(kx),y=py(ky);
 if(x<40||y<40||x>VW-70||y>VH-40){view.cx=kx;view.cy=ky;st.range=0}
}
function waehle(hex){                                                   // Flieger auf der Karte angetippt
 if(st.sel===hex)st.sel=st.selF=null;else{st.sel=hex;const p=planes.find(x=>x.hex===hex);st.selF=p&&p.fl?fid(p.fl):null;if(p){insBild(p);justSel=true}}
 render();
}

// ---------- Infofenster zum gewählten Flieger ----------
let justSel=false,MINI=null;                                            // MINI: am Handy beim Ansehen der Strecke nur Titel und Knöpfe
function renderInfo(){
 const box=$('#rinfo'),p=st.sel&&planes.find(x=>x.hex===st.sel);if(!p){if(box.className){box.className='';box.innerHTML=''}return}
 const f=p.fl,k=kindOf(p),mini=VW<520&&MINI===p.hex&&TRK.has(p.hex),how=f&&f.zu&&(f.zu.how==='kn'&&offenZu(f)?'noch nicht bestätigt. Rufzeichen, Flughafen und Uhrzeit passen, Kennzeichen oder Start fehlen noch':HOW_TXT[f.zu.how]),e=k==='arr'&&etaTxt(p);if(MINI!==p.hex)MINI=null;
 const weg=f?(f.kind==='arr'?`${esc(f.place)} → INN`:`INN → ${esc(f.place)}`):p.rt?`Meist ${esc(p.rt[3]||p.rt[0])} → ${esc(p.rt[4]||p.rt[1])}`:'Strecke unbekannt';
 box.className='on'+(mini?' mini':'');
 box.innerHTML=`<h3><span>${esc(f?f.flights[0]:pName(p))}</span><button id="rclose" aria-label="Schließen">${NKREUZ}</button></h3><div class="weg">${weg}</div>${p.ghost?`<p>Seit ${hm(p.lastSeen||p.lostAt)} kein Signal, ${p.alt>2500||p.d>60?'er ist weiter unterwegs':p.alt!=null&&p.alt<1500&&p.d<40?'vermutlich gelandet oder im Tal nicht zu empfangen':'Ursache unklar'}. Zu sehen ist die letzte bekannte Stelle.</p>`:''}<dl>
  ${f?`<dt>Tafel</dt><dd>${esc([f.time,f.info].filter(Boolean).join(' · '))}</dd>`:''}${how?`<dt>Erkannt</dt><dd>${esc(how)}</dd>`:''}
  <dt>Distanz</dt><dd>${nf(p.d)} km</dd>${e?`<dt>Landung</dt><dd>${esc(e.replace(/^(laut Radar )(.*)$/,'$2 $1').replace('Landung','jetzt').trim())}</dd>`:''}
  <dt>Höhe</dt><dd>${p.ground?'am Boden'+(p.d>15?', '+esc(groundTxt(p)):''):p.alt!=null?`${nf(p.alt*0.3048)} m`:'unbekannt'}${!p.ground&&Math.abs(p.vr||0)>300?(p.vr>0?' · steigt':' · sinkt'):''}${p.gs&&!p.ground?` · ${nf(p.gs*1.852)} km/h`:''}</dd>
  <dt>Flieger</dt><dd>${esc([p.cs,p.type,p.reg].filter(Boolean).join(' · ')||'unbekannt')}</dd></dl>
  ${f&&TRK.has(p.hex)?'<div class="rbs"><button data-fit="all">Ganze Strecke</button><button data-fit="near">Zum Flieger</button><button data-fit="info" class="mi1">Details</button></div>':''}<div class="rfoot">Stand ${hm(data.generated)} · <a href="https://adsb.lol/?icao=${encodeURIComponent(p.hex)}" target="_blank" rel="noopener">live auf adsb.lol</a></div>`;
 placeInfo(p);
}
// Fenster auf die Seite legen, auf der der Flieger nicht ist. Nur direkt nach dem Antippen rückt die Karte ein Stück, falls es ihn sonst verdeckt
function placeInfo(p){
 const box=$('#rinfo');box.classList.remove('top','sl','sr');
 if(!p||!VW)return;
 const [kx,ky]=km(p.lat,p.lon),x=px(kx),y=py(ky);
 // breite Karte: Fenster seitlich neben den Flieger; schmale Karte (Handy): oben oder unten
 if(VW>=520)box.classList.add(x>VW/2?'sl':'sr');else box.classList.toggle('top',y>VH/2);
 if(!justSel)return;justSel=false;
 const sb=KARTE.getBoundingClientRect(),r=box.getBoundingClientRect(),pad=26;
 const L=(r.left-sb.left)/MASS.k-pad,Rr=(r.right-sb.left)/MASS.k+pad,T=(r.top-sb.top)/MASS.k-pad,B=(r.bottom-sb.top)/MASS.k+pad;
 if(x<L||x>Rr||y<T||y>B)return;                       // Flieger frei – Karte bleibt stehen
 if(VW>=520){const dx=box.classList.contains('sl')?Rr-x:L-x;view.cx-=dx*view.u}  // ein Stück zur Seite
 else{const dy=box.classList.contains('top')?B-y:T-y;view.cy-=dy*view.u}       // ein Stück nach oben/unten
 st.range=0;renderScopeSoon();
}
$('#rinfo').addEventListener('click',e=>{
 e.stopPropagation();if(e.target.closest('#rclose')){st.sel=st.selF=null;render();return}
 const b=e.target.closest('[data-fit]'),p=b&&planes.find(x=>x.hex===st.sel);if(!p)return;const w=b.dataset.fit;MINI=w==='info'?null:p.hex;renderInfo();if(w==='all')fitTrack(p);else if(w==='near')zoomPlane(p);
});

// ---------- Kleiner Radar unter einer Zeile (Handy): nur dieser eine Flieger ----------
function zeichneMini(el,f){
 const p=f.p;if(!p||!p.lat)return;buildKm();
 const W=Math.max(240,Math.round((el.parentElement.clientWidth||320)-18)),H=Math.round(Math.min(260,Math.max(190,W*.55))),ll=placeLL(f.place),pl=ll&&km(ll[0],ll[1]),k=f.kind,col=COL[k];
 const pp=km(...livePos(p)),spur=TRAIL.get(p.hex)||[],pts=[[0,0],pp,...spur.filter(t=>p.d>70||dist(apt.lat,apt.lon,t[0],t[1])<90).map(t=>km(t[0],t[1]))];   // kurz vor Innsbruck größer zeigen, ohne die ganze Strecke
 const xs=pts.map(q=>q[0]),ys=pts.map(q=>q[1]);
 const cx=(Math.min(...xs)+Math.max(...xs))/2,cy=(Math.min(...ys)+Math.max(...ys))/2;
 const u=Math.max((Math.max(...xs)-Math.min(...xs))/(W-90),(Math.max(...ys)-Math.min(...ys))/(H-80),30/Math.min(W,H));
 const X=x=>(x-cx)/u+W/2,Y=y=>(y-cy)/u+H/2;
 const gp=(list,close)=>{const x0=cx-W/2*u,x1=cx+W/2*u,y0=cy-H/2*u,y1=cy+H/2*u;let d='';
  for(const {a,bb} of list){if(bb[2]<x0||bb[0]>x1||bb[3]<y0||bb[1]>y1)continue;
   for(let i=0;i<a.length;i+=2)d+=(i?'L':'M')+X(a[i]).toFixed(1)+' '+Y(a[i+1]).toFixed(1);if(close)d+='Z'}return d};
 let h=`<rect width="${W}" height="${H}" fill="${KM?'var(--sea)':'var(--land)'}"/>`;
 if(KM){
  h+=`<path d="${gp(KM.land,true)}" fill="var(--land)" fill-rule="evenodd"/>`;
  h+=`<path d="${gp(KM.coast,false)}" fill="none" stroke="var(--geo)" stroke-width="1"/>`;
  h+=`<path d="${gp(KM.lakes,true)}" fill="var(--sea)" stroke="var(--geo)" stroke-width=".7"/>`;
  h+=`<path d="${gp(KM.borders,false)}" fill="none" stroke="var(--geo)" stroke-width=".9" stroke-dasharray="5 4"/>`;
 }
 // Eine Linie, eine Bedeutung: durchgezogen = schon geflogen (Spur), gestrichelt = Reststrecke ab dem Flieger
 // (Ankunft bzw. ankommendes Flugzeug: bis INN; Abflug: zum Ziel). Ohne Flieger: gestrichelt nur die Richtung ab INN.
 const dash=(x1,y1,x2,y2,c)=>`<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${c}" stroke-width="1.8" stroke-dasharray="6 5" opacity=".8"/>`;
 if(!p.ground||p.d>15&&k==='arr')h+=k==='arr'?dash(X(pp[0]),Y(pp[1]),X(0),Y(0),col):pl?dash(X(pp[0]),Y(pp[1]),X(pl[0]),Y(pl[1]),col):'';
 if(pl){
  const ox=X(pl[0]),oy=Y(pl[1]);
  if(ox>8&&ox<W-8&&oy>8&&oy<H-8){h+=`<circle cx="${ox.toFixed(1)}" cy="${oy.toFixed(1)}" r="5" fill="${COL[k]}" stroke="var(--panel)" stroke-width="2"/>`;}
 }
 // INN
 h+=`<circle cx="${X(0).toFixed(1)}" cy="${Y(0).toFixed(1)}" r="13" fill="var(--ink)"/><text x="${X(0).toFixed(1)}" y="${(Y(0)+4).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="800" fill="var(--panel)" class="mapt">INN</text>`;
 if(spur.length>1)h+=`<path d="${spur.map((t,i)=>{const [a,b]=km(t[0],t[1]);return (i?'L':'M')+X(a).toFixed(1)+' '+Y(b).toFixed(1)}).join('')}L${X(pp[0]).toFixed(1)} ${Y(pp[1]).toFixed(1)}" fill="none" stroke="${col}" stroke-width="2.4" opacity=".45" stroke-linecap="round" stroke-linejoin="round"/>`;
 const x=X(pp[0]),y=Y(pp[1]);
 h+=`<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${p.trk||0}) scale(2.3)"${p.ghost?' opacity=".5"':''}><path d="${PLANE}" fill="${col}" stroke="var(--panel)" stroke-width=".7"/></g>`;
 const t1=nName(p)+frag(p);
 const t2=p.ghost?`Signal weg seit ${hm(p.lastSeen)}`:[p.ground?(p.d>15?groundTxt(p):'am Boden'):p.alt!=null?nf(p.alt*0.3048)+' m':'',nf(p.d)+' km'].filter(Boolean).join(' · ');
 // Beschriftung rechts, links, darüber oder darunter – dort, wo sie INN, das Signal-Schild und den Rand nicht berührt
 const lw=Math.max(t1.length*8.4,t2.length*6.9),ix=X(0),iy=Y(0);
 const cand=[['start',x+20,y-4],['end',x-20,y-4],['middle',x,y-30],['middle',x,y+30]];
 const box=([a,tx,ty])=>{const l=a==='start'?tx:a==='end'?tx-lw:tx-lw/2;return [l,ty-14,l+lw,ty+20]};
 const bad=b=>b[0]<4||b[2]>W-4||b[1]<36||b[3]>H-4||!(b[2]<ix-16||b[0]>ix+16||b[3]<iy-16||b[1]>iy+16);
 const [anc,tx,ty]=cand.find(c=>!bad(box(c)))||cand[x<W-150?0:1];
 const lab=(t,yy,fs,fw,c)=>`<text x="${tx.toFixed(1)}" y="${yy.toFixed(1)}" text-anchor="${anc}" font-size="${fs}" font-weight="${fw}" fill="${c}" stroke="var(--panel)" stroke-width="3.5" paint-order="stroke" class="mapt">${esc(t)}</text>`;
 h+=lab(t1,ty,14,800,'var(--mapink)')+lab(t2,ty+16,12,600,'var(--mapink2)');
 // Rechts oben steht nur etwas, wenn das Signal alt ist
 const age=p.ghost?Date.now()/1000-(p.lastSeen||0):Math.max(0,Date.now()/1000-data.generated)+(p.seen||0),sig=p.ghost||age>120?`Kein Signal seit ${Math.max(1,Math.round(age/60))} min`:age>45?`Stand vor ${Math.round(age)} s`:'';
 if(sig)h+=`<text x="${W-12}" y="24" text-anchor="end" font-size="13" font-weight="600" fill="var(--mapink2)" stroke="var(--panel)" stroke-width="4" paint-order="stroke" class="mapt">${esc(sig)}</text>`;
 const alt=el.querySelector('svg');if(alt){alt.setAttribute('viewBox',`0 0 ${W} ${H}`);alt.innerHTML=h}else el.innerHTML=`<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="Karte ${esc(f.flights[0])}">${h}</svg>`;
}
const zeichneMinis=()=>document.querySelectorAll('.mm[data-mmf]').forEach(el=>{const f=findFlight(el.dataset.mmf);if(f)zeichneMini(el,f)});
