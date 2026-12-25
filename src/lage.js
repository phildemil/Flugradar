// ================= Die Lage: eine einzige Liste für alle Ansichten =================
// Hier und nur hier wird entschieden, welche unserer Flieger es gerade gibt und was sie machen. Inntal, 2D, 3D, Auto und der Bildausschnitt zeichnen diese Liste und entscheiden nichts selbst.
// Soll etwas zu sehen sein oder nicht, wird es hier geändert und gilt dann überall.
// Jeder Flieger hat genau einen Zustand:
//   steht     in Innsbruck, der Abflug kommt noch (auch ohne Signal am Boden)
//   dort      steht am Abflughafen, kommt erst
//   rollt     bewegt sich am Boden, hier oder am Abflughafen (dann mit weg:true). Die Tafel zählt hier nicht
//   fliegt    in der Luft: startet, unterwegs oder landet
//   gelandet  in Innsbruck, seit höchstens einer Minute
//   ziel      Abflug, am Ziel gelandet
// Aktiv heißt: rollt, fliegt oder gelandet. Wer aktiv ist, steht in jeder Ansicht, und 2D und 3D machen das Bild so groß, dass alle Aktiven darauf sind
const AKTIV=new Set(['rollt','fliegt','gelandet']);
const LAGE={L:[],t:0,d:null,p:null},LANDET=new Map();
const STUMM=200;                                                        // so viele Sekunden ohne Signal bleibt ein Flieger in unserer Nähe noch stehen, dann ist er überall weg
// Fährt er, oder ist er eben noch gefahren und wartet jetzt vor der Bahn? „Gate geschlossen“ auf der Tafel heißt nur, dass er bald dran ist: Da steht er oft noch minutenlang am Platz.
// Das Hereinrollen nach der Landung zählt nicht
// Dasselbe Maß gilt am Abflughafen
function faehrt(p,ab){
 if(posAge(p)>STUMM)return false;const T=(TRAIL.get(p.hex)||[]).filter(q=>q[2]>ab),l=T[T.length-1],now=Date.now();
 return p.gs>1||!!l&&now-l[2]<8*60000&&T.some(q=>dist(q[0],q[1],l[0],l[1])>.05);
}
function bewegt(p){const a=nPaar(p.fl),w=a&&nAnk(a),ab=(w&&w.da?w.zeit:0)+12*60000;return Date.now()>ab&&faehrt(p,ab)}
function lage(){
 const now=Date.now();if(LAGE.d===data&&LAGE.p===planes&&now>=LAGE.t&&now-LAGE.t<300)return LAGE.L;
 const L=[],da=new Set(),b=data&&data.board||{},neu=(p,z,x={})=>{da.add(p.hex);L.push({hex:p.hex,p,f:p.fl,k:p.fl.kind,z,...x})};
 for(const p of planes){
  if(kindOf(p)==='oth'||p.ghost)continue;const f=p.fl,arr=f.kind==='arr',w=arr?nAnk(f):null,inn=p.d<15;
  if(arr&&w.da){if(now-w.zeit<NACH&&now>=w.zeit)neu(p,'gelandet',{zeit:w.zeit});continue}
  if(p.ground){
   if(!inn){if(!arr&&nFrei(f))neu(p,'ziel');else if(faehrt(p,0))neu(p,'rollt',{weg:true});else neu(p,'dort')}
   else if(arr)neu(p,'gelandet',{zeit:now});
   else if(bewegt(p))neu(p,'rollt');
   continue;
  }
  if(p.d<60&&posAge(p)>STUMM)continue;
  neu(p,'fliegt');
 }
 for(const a of b.arrivals||[]){                                         // eben gelandet, sein Signal ist schon weg: er steht noch kurz auf der Bahn
  const w=nAnk(a),h=a.zu&&a.zu.hex;if(!w||!w.da||!h||now-w.zeit>=NACH||now<w.zeit||da.has(h))continue;
  const [u,v]=PISTE;neu({hex:h,fl:a,c:{k:'arr'},ground:true,trk:260,gs:0,vr:0,alt:0,d:0,seen:0,genAt:data.generated,lat:v[0]+(u[0]-v[0])*.7,lon:v[1]+(u[1]-v[1])*.7},'gelandet',{zeit:w.zeit});
 }
 for(const f of (b.departures||[]).filter(f=>!nFrei(f)&&!nAus(f)).sort((x,y)=>fTime(x)-fTime(y))){
  const z=f.zu,a=nPaar(f),h=z&&z.hex||a&&a.zu&&a.zu.hex;if(!h||da.has(h)||!(z&&z.hex&&z.how!=='est'&&!z.weg&&(!f.p||f.p.d<15)||a&&nAnk(a).da))continue;da.add(h);L.push({hex:h,p:null,f,k:'dep',z:'steht'});
 }
 return Object.assign(LAGE,{L,t:now,d:data,p:planes}).L;
}
const aktive=()=>lage().filter(q=>q.p&&AKTIV.has(q.z)),imBild=()=>aktive().map(q=>q.p);
const lageVon=p=>p&&lage().find(q=>q.p===p)||null,amBild=()=>lage().filter(q=>q.p);
// Gate zu und kein Signal: Er kann noch stehen oder schon rollen. Das sagen wir so, statt „steht“ zu behaupten
const standWort=f=>/gate ?geschl/i.test(f.info||'')&&!(f.p&&posAge(f.p)<=STUMM)?'ohne Signal':'steht';
const hierBreit=H=>Math.max(0,...H.map(t=>t.length))*3.6;           // halbe Breite der Schilder unter INN: so viel bleibt frei
const hierText=()=>{const L=lage().filter(q=>q.z==='steht').map(q=>q.f);return [...L.slice(0,3).map(f=>nKurz(f.place)+' '+f.flights[0]+' '+standWort(f)),...(L.length>3?[`und ${L.length-3} weitere`]:[])]};
// Sekunden bis zur Landung, ruhig nachgeführt: überall dieselbe Zahl
function restSek(p){
 const e=p&&!p.ground?nEta(p):null;if(e==null)return null;const now=Date.now(),z=now+Math.max(0,e)*60000,o=LANDET.get(p.hex);
 const x=!o||Math.abs(o.z-z)>9000?z:now-o.t<250?o.z:o.z+(z-o.z)*.15;if(!o||x!==o.z)LANDET.set(p.hex,{z:x,t:now});return Math.max(0,(x-now)/1000);
}
// Countdown bis zur Landung: die letzten drei Minuten auf die Sekunde, davor ganze Minuten
const tRest=r=>r<1?'':r<180?`${Math.floor(r/60)}:${String(Math.floor(r%60)).padStart(2,'0')} min`:nMin(r/60);
// Zusatz hinter dem Namen auf den Karten: was er am Boden macht, und ein Fragezeichen, solange der zweite Beleg fehlt
const zusatz=p=>{const q=lageVon(p);return (q&&(q.z==='gelandet'||q.z==='ziel')?' gelandet':q&&q.z==='rollt'?' rollt':'')+frag(p)};
