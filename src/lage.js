// ================= Die Lage: eine einzige Liste für alle Ansichten =================
// Hier und nur hier wird entschieden, welche unserer Flieger es gerade gibt und was sie machen. Inntal, 2D, 3D, Auto und der Bildausschnitt zeichnen diese Liste und entscheiden nichts selbst.
// Soll etwas zu sehen sein oder nicht, wird es hier geändert und gilt dann überall.
// Jeder Flieger hat genau einen Zustand:
//   steht     in Innsbruck, der Abflug kommt noch (auch ohne Signal am Boden)
//   dort      steht am Abflughafen, kommt erst
//   rollt     losgerollt und noch nicht abgehoben, hier oder am Abflughafen (dann mit weg:true). Die Tafel zählt hier nicht
//   fliegt    in der Luft: startet, unterwegs oder landet
//   gelandet  in Innsbruck, seit höchstens einer Minute
//   ziel      Abflug, am Ziel gelandet
// Aktiv heißt: rollt, fliegt oder gelandet. Wer aktiv ist, steht in jeder Ansicht, und 2D und 3D machen das Bild so groß, dass alle Aktiven darauf sind
const AKTIV=new Set(['rollt','fliegt','gelandet']);
const LAGE={L:[],t:0,d:null,p:null},LANDET=new Map();
const STUMM=200;                                                        // so viele Sekunden ohne Signal bleibt ein Flieger in unserer Nähe noch stehen, dann ist er überall weg
// Rollt er? Das entscheidet der Server an echter Bewegung und merkt sich die letzte (zu.fahrt). „Gate geschlossen“ auf der Tafel heißt nur, dass er bald dran ist: Da steht er oft noch minutenlang am Platz.
// Einmal losgerollt, bleibt es dabei, bis er abhebt, auch wenn das Signal am Boden abreißt oder er vor der Bahn wartet. Erst nach 20 Minuten ohne Bewegung steht er wieder. Dasselbe gilt am Abflughafen
const ROLLT=1200;
const rollt=p=>{const z=p.ground&&p.fl&&p.fl.zu;return !!z&&!!z.fahrt&&Date.now()/1000-z.fahrt<ROLLT&&!(p.fl.kind==='dep'&&nFrei(p.fl)&&posAge(p)>STUMM)};
function lage(){
 const now=Date.now();if(LAGE.d===data&&LAGE.p===planes&&now>=LAGE.t&&now-LAGE.t<300)return LAGE.L;
 const L=[],da=new Set(),b=data&&data.board||{},neu=(p,z,x={})=>{da.add(p.hex);L.push({hex:p.hex,p,f:p.fl,k:p.fl.kind,z,...x})};
 for(const p of planes){
  if(kindOf(p)==='oth'||p.ghost)continue;const f=p.fl,arr=f.kind==='arr',w=arr?nAnk(f):null,inn=p.d<15;
  if(arr&&w.da){if(now-w.zeit<NACH&&now>=w.zeit)neu(p,'gelandet',{zeit:w.zeit});continue}
  if(p.ground){
   if(!inn){if(!arr&&nFrei(f))neu(p,'ziel');else if(rollt(p))neu(p,'rollt',{weg:true});else neu(p,'dort')}
   else if(arr)neu(p,'gelandet',{zeit:now});
   else if(rollt(p))neu(p,'rollt');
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
const lageVon=p=>p&&lage().find(q=>q.p===p)||null,
 // was auf die Karten kommt: Wer am Ziel gelandet ist, geht uns nichts mehr an. Sind viele da, fehlen auch die, die am Abflughafen noch stehen
 karte=()=>lage().filter(q=>q.p&&q.z!=='ziel'),amBild=()=>karte().filter(q=>q.z!=='dort'||!vieleDa());
// Gate zu und kein Signal: Er kann noch stehen oder schon rollen. Das sagen wir so, statt „steht“ zu behaupten
const standWort=f=>/gate ?geschl/i.test(f.info||'')&&!(f.p&&posAge(f.p)<=STUMM)?'ohne Signal':'steht';
const hierBreit=H=>Math.max(0,...H.map(t=>t.length))*3.6;           // halbe Breite der Schilder unter INN: so viel bleibt frei
const hierText=()=>{const L=lage().filter(q=>q.z==='steht').map(q=>q.f);return vieleDa()&&L.length>1?[L.length+' noch hier']:[...L.slice(0,3).map(f=>nKurz(f.place)+' '+f.flights[0]+' '+standWort(f)),...(L.length>3?[`und ${L.length-3} weitere`]:[])]};
// Sekunden bis zur Landung, ruhig nachgeführt: überall dieselbe Zahl
function restSek(p){
 const e=p&&!p.ground?nEta(p):null;if(e==null)return null;const now=Date.now(),z=now+Math.max(0,e)*60000,o=LANDET.get(p.hex);
 const x=!o||Math.abs(o.z-z)>9000?z:now-o.t<250?o.z:o.z+(z-o.z)*.15;if(!o||x!==o.z)LANDET.set(p.hex,{z:x,t:now});return Math.max(0,(x-now)/1000);
}
// Countdown bis zur Landung: die letzten drei Minuten auf die Sekunde, davor ganze Minuten
const tRest=r=>r<1?'':r<180?`${Math.floor(r/60)}:${String(Math.floor(r%60)).padStart(2,'0')} min`:nMin(r/60);

// ================= Das Schild: Inhalt =================
// Was am Flieger steht, wird nur hier entschieden. Inntal, 2D, 3D, der Rand und „Außerhalb“ zeigen genau das und rechnen nichts selbst.
//   a  Ort und was er gerade macht, bei Ankünften die Zeit bis zur Landung
//   b  Flugnummer und Zusatz
//   c  Höhe und Tempo, nur in der Luft
//   k  Kurzform, wenn viele Flieger da sind: ein Abflug, der schon weg ist, zeigt nur seinen Ort
const hoeheM=p=>{const e=p.fl&&p.fl.kind==='arr'&&nEnd(p),S=e?null:nSteig(p);return e?581+(nM(p.alt)-581)*e.u:Math.max(590,nM(S?S.alt:(p.alt||0)+(p.vr||0)/60*Math.min(25,posAge(p))))};   // Höhe jetzt, in Metern
const nZahl=n=>String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g,'\u202f');
const luft=p=>p.ground||p.alt==null?'':`${nZahl(Math.round(hoeheM(p)/10)*10)} m, ${Math.round((p.gs||0)*1.852/5)*5} km/h`;
const PHASE={'im Steigflug':'steigt','im Sinkflug':'sinkt','im Landeanflug':'landet'};
function schild(p){
 const f=p.fl;if(!f)return{a:pName(p),b:luft(p)||'am Boden',c:''};
 const q=lageVon(p),z=q?q.z:'',arr=f.kind==='arr',ort=nOrt(f.place);let was='',zu='';
 if(arr&&nWeicht(f)&&f.zu.unten){was='ausgewichen';if(f.zu.aus!==1)zu='in '+f.zu.aus}
 else if(z==='rollt'){was=p.gs>35?'startet':p.gs>1||posAge(p)>60?'rollt':'wartet';if(q.weg)zu='in '+ort}
 else if(z==='dort'){was='steht';zu='in '+ort}
 else if(z==='ziel'){was='gelandet';zu='in '+ort}
 else if(z==='gelandet'||arr&&nAnk(f).da){was='gelandet';zu='um '+hmMs(q&&q.zeit||nAnk(f).zeit)}
 else if(p.ground&&(!z||z==='steht'))was='steht';
 else if(nWeicht(f)){was='weicht aus';if(f.zu.aus!==1)zu='nach '+f.zu.aus}
 else if(arr){const r=restSek(p);was=gKreist(p)?'kreist':gDurch(p)?'startet durch':r==null?'kommt':tRest(r);zu=was.endsWith('min')||was.endsWith('h')?'landet':was?'':'landet jetzt'}
 else{const w=nPhase(f);was=p.d<15&&hoeheM(p)<1500?'startet':PHASE[w&&w.t]||'unterwegs'}
 return{a:(nKurz(f.place)+' '+was).trim(),k:arr||z==='rollt'?'':nKurz(f.place),b:gNr(f)+frag(p)+(zu?', '+zu:''),c:/^(gelandet|steht|rollt|wartet)$/.test(was)?'':luft(p)};
}
// Wird es voll, zeigen nur die vier wichtigsten alle drei Zeilen, die anderen zwei. Wer noch am Abflughafen steht, hat immer zwei
function kurzeSchilder(){
 const L=amBild(),w=q=>q.k==='arr'?restSek(q.p)??5400:1200+Math.max(0,Date.now()-fTime(q.p.fl))/1000,A=L.filter(q=>q.z!=='dort').sort((x,y)=>w(x)-w(y)||(x.p.hex<y.p.hex?-1:1));
 return new Set([...L.filter(q=>q.z==='dort'),...(A.length>5?A.slice(4):[])].map(q=>q.p.hex));
}

// ================= Das Schild: Aussehen =================
// Auch das gibt es nur einmal: Ankunft schwarz mit gelber Schrift, Abflug weiß mit schwarzer. Maße, Zeilen und die Plätze rund um den Flieger gelten für alle Ansichten
const SCHILD={sz:[20,14,13],y:[22,40,56],h:[0,30,48,64],pad:8},MESS=document.createElement('canvas').getContext('2d');
function schildMass(q,s,stufe=0){                                     // Stufe 0: alle Zeilen, 1: ohne Höhe und Tempo, 2: nur die erste
 const Z=[stufe>1&&q.k||q.a,...(stufe>1?[]:[q.b]),...(stufe||!q.c?[]:[q.c])];let w=0;Z.forEach((t,i)=>{MESS.font=`${i?400:700} ${SCHILD.sz[i]}px ${MASS.schrift}`;w=Math.max(w,MESS.measureText(t).width)});
 return{Z,w:(Math.ceil(w)+2*SCHILD.pad+2)*s,h:SCHILD.h[Z.length]*s};
}
const schildSvg=(m,s)=>`<rect class="lb" width="${m.w.toFixed(1)}" height="${m.h.toFixed(1)}"/>`+m.Z.map((t,i)=>`<text class="t${i+1}" x="${SCHILD.pad*s}" y="${(SCHILD.y[i]*s).toFixed(1)}" font-size="${(SCHILD.sz[i]*s).toFixed(1)}">${esc(t)}</text>`).join('');
// Plätze: zuerst direkt daneben, darüber, darunter, dann weiter weg (mit feiner Linie zum Flieger)
function schildPlaetze({w,h},s,ab=15){
 const g=ab*s,f=42*s,F=100*s;return[[g,-h/2],[-g-w,-h/2],[g,-h-5*s],[-g-w,-h-5*s],[g,5*s],[-g-w,5*s],[-w/2,-h-g],[-w/2,g],[f,-h-f],[-f-w,-h-f],[f,f],[-f-w,f],[F,-h/2],[-F-w,-h/2],[-w/2,-h-F],[-w/2,F],[F,-h-F],[-F-w,-h-F],[F,F],[-F-w,F]].map(([x,y],i)=>({i,x,y,fern:i>7}));
}
const stoesst=(r,B,z=0)=>B.some(b=>!(r[2]+z<b[0]||r[0]-z>b[2]||r[3]+z<b[1]||r[1]-z>b[3]));
// Platz suchen: groß, dann kleiner, dann der nächste freie Fleck weiter weg. frei(r) sagt, ob dort etwas liegt. rang: je kleiner, desto besser
function schildPlatz(x,y,q,s,stufe,W,H,frei,ab){
 for(let n=stufe;n<3;n++){const m=schildMass(q,s,n),k=schildPlaetze(m,s,ab).find(k=>frei([x+k.x,y+k.y,x+k.x+m.w,y+k.y+m.h]));if(k)return{...k,m,n,rang:n*20+k.i}}
 for(const n of[1,2].filter(n=>n>=stufe)){
  const m=schildMass(q,s,n);let b=null,d=1e9;
  for(let Y=4;Y<=H-m.h-4;Y+=9*s)for(let X=4;X<=W-m.w-4;X+=12*s){const e=Math.hypot(Math.max(X-x,0,x-X-m.w),Math.max(Y-y,0,y-Y-m.h));if(e<d&&frei([X,Y,X+m.w,Y+m.h])){d=e;b=[X,Y]}}
  if(b)return{x:b[0]-x,y:b[1]-y,m,n,fern:true,rang:60+n};
 }
 const m=schildMass(q,s,2);return{x:Math.max(4,Math.min(W-m.w-4,x>W/2?x-m.w-15*s:x+15*s))-x,y:Math.max(4,Math.min(H-m.h-4,y-m.h/2))-y,m,n:2,fern:false,rang:99};
}
