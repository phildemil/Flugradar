// Simulierter Samstag: voller Winterflugplan (23.1.2027, 48 Umläufe), dazu fremde Flieger, Funklöcher und Verspätungen.
// Prüft, ob die Zuordnung Flugzeug ↔ Flug stimmt. Aufruf: npm run samstag [Anzahl Tage]. Bricht mit Fehler ab, wenn sie schlechter wird.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const hier=path.dirname(new URL(import.meta.url).pathname),tmp=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'bp-')),'w.mjs');
fs.writeFileSync(tmp,fs.readFileSync(path.join(hier,'../worker/worker.js'),'utf8').replace('export class Tracker','class Tracker').replace('export default {','const HAUPT = {')+'\nexport { zuordnen, zuAus, OBS_APT, PLACE_IATA, flugKey };');
const W=await import(pathToFileURL(tmp));
const STEP=+(process.env.STEP||30000);const day='2027-01-23',ms=s=>Date.parse(day+'T'+s+':00+01:00'),hm=t=>new Date(t).toLocaleTimeString('de-AT',{timeZone:'Europe/Vienna'}).slice(0,5);
// [Ankunft, Abflug, Ort, Typ, an INN, ab INN, Ort des Abflugs falls anders]
export const U=`U2 8693|U2 8694|London LGW|A320|09:55|10:50
U2 8699|U2 8700|London LGW|A320|16:15|17:15
BA 2618|BA 2619|London LGW|A320|11:25|12:15
BA 2634|BA 2635|London LGW|A320|13:05|13:55
BA 2620|BA 2621|London LGW|A320|15:35|16:35
BA 2622|BA 2623|London LGW|A320|17:45|18:35
ZT 553|ZT 554|London LGW|A321|12:40|13:40
BY 4636|BY 4637|London LGW|B38M|09:25|10:35
BY 4656|BY 5631|London LGW|B738|09:35|10:55|London STN
BY 4674|BY 4675|London LGW|B738|17:25|18:40
LS 1485|LS 1486|London STN|B738|15:05|16:05
BY 5630|BY 4657|London STN|B738|16:35|17:45|London LGW
LS 939|LS 940|Manchester|B738|12:15|13:15
LS 1733|LS 1734|Manchester|B738|18:50|19:50
BY 2660|BY 1641|Manchester|B738|10:10|11:25|Edinburgh
BY 2604|BY 2605|Manchester|B38M|17:00|18:10
BY 1640|BY 2661|Edinburgh|B738|18:20|19:30|Manchester
LS 787|LS 788|Edinburgh|B738|17:50|18:50
BY 1638|BY 1639|Newcastle|B38M|09:05|10:15
BY 1674|BY 1675|Newcastle|B38M|10:35|11:50
LS 1333|LS 1334|Birmingham|B738|12:55|13:55
BY 7652|BY 7653|Birmingham|B38M|08:50|10:00
BY 7648|BY 7649|Birmingham|B38M|16:10|17:20
LS 1841|LS 1842|Bristol|B738|12:05|13:05
OR 5676|OR 5677|Dublin|B738|17:15|18:25
HV 6609|HV 6610|Amsterdam|B738|08:35|09:25
HV 6601|HV 6923|Amsterdam|B738|09:00|09:50|Rotterdam
HV 6924|HV 6602|Rotterdam|B738|14:20|15:10|Amsterdam
HV 6605|HV 6606|Amsterdam|B738|17:10|18:00
OS 0322|OS 0323|Amsterdam|A320|14:05|15:05
HV 6685|HV 6686|Eindhoven|B738|08:25|09:15
HV 6833|HV 6834|Rotterdam|B738|08:35|09:25
HV 6831|HV 6832|Rotterdam|B738|11:30|12:25
OS 0903|OS 0904|Wien|E195|10:30|11:10
OS 0105|OS 0106|Wien|E195|14:00|15:15
OS 0676|OS 0677|Warschau|E195|13:35|14:35
OS 0988|OS 0989|Kopenhagen|A320|09:45|10:45
OS 0986|OS 0987|Kopenhagen|A320|13:50|15:15
OS 0300|OS 0301|Brüssel|A320|14:55|16:00
EW 5063|EW 5062|Kopenhagen|A320|13:15|14:05
EW 5064|EW 5065|Stockholm|A320|15:50|16:50
EW 7278|EW 7279|Hamburg|A320|10:50|11:40
D8 9716|D8 9717|Kopenhagen|B738|15:50|16:50
SK 7581|SK 7582|Kopenhagen|A20N|07:30|08:30
SK 7515|SK 7516|Göteborg|A20N|11:45|12:40
SK 7905|SK 7906|Stockholm|A20N|11:20|12:20
SK 7943|SK 7944|Stockholm|A20N|12:05|13:05
AY 1493|AY 1494|Helsinki|A320|07:50|08:50
AY 1491|AY 1492|Helsinki|A320|13:45|14:45`.split('\n').map(z=>{const[a,d,o,ty,an,ab,o2]=z.split('|');return{a,d,o,o2:o2||o,ty,an,ab}});
const ICA={U2:'EZY',BA:'EFW',ZT:'AWC',BY:'TOM',LS:'EXS',OR:'TFL',HV:'TRA',OS:'AUA',EW:'EWG',D8:'NSZ',SK:'SAS',AY:'FIN'},NUM=new Set(['SK','AY','OR','D8']);   // diese fliegen meist mit der Flugnummer als Rufzeichen
const INN=[47.2602,11.344],AP={...W.OBS_APT,STN:[51.885,.235]};
const rng=s=>()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
const di=(a,b)=>{const r=Math.PI/180,x=Math.sin((b[0]-a[0])*r/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin((b[1]-a[1])*r/2)**2;return 12742*Math.asin(Math.sqrt(x))},br=(a,b)=>{const r=Math.PI/180,y=Math.sin((b[1]-a[1])*r)*Math.cos(b[0]*r),x=Math.cos(a[0]*r)*Math.sin(b[0]*r)-Math.sin(a[0]*r)*Math.cos(b[0]*r)*Math.cos((b[1]-a[1])*r);return(Math.atan2(y,x)/r+360)%360};
export function tag(seed,{wissenA=.3,wissenD=.75,adb=.35,start=.6,fremd=22,spaet=1}={}){
 const R=rng(seed),n=()=>Math.sqrt(-2*Math.log(R()+1e-9))*Math.cos(6.283*R()),abc='ABCDEFGHJKLMNPQRSTUVWXYZ',cs=(al,nr)=>NUM.has(al)&&R()<.85?ICA[al]+nr:ICA[al]+(1+Math.floor(R()*98))+abc[Math.floor(R()*24)]+(R()<.6?abc[Math.floor(R()*24)]:'');
 const X=[],F=[];let h=0x400100;
 const weg=(P,t0,t1)=>{const s=[0];for(let i=1;i<P.length;i++)s.push(s[i-1]+di(P[i-1],P[i]));const L=s[s.length-1];return t=>{const u=Math.max(0,Math.min(1,(t-t0)/(t1-t0))),q=u*L;let i=1;while(i<P.length-1&&s[i]<q)i++;const v=(q-s[i-1])/(s[i]-s[i-1]||1),p=[P[i-1][0]+(P[i][0]-P[i-1][0])*v,P[i-1][1]+(P[i][1]-P[i-1][1])*v];return{p,trk:br(p,P[i]),L,q}}};
 const hoehe=(q,L,hz,h0,h1)=>Math.min(36000,h0+q*230,h1+(L-q)*(hz?150:190));
 for(const u of U){
  const al=u.a.split(' ')[0],o=W.PLACE_IATA[u.o.toLowerCase()],z=W.PLACE_IATA[u.o2.toLowerCase()],hex=(h+=97).toString(16),reg='G-'+hex.slice(-4).toUpperCase();
  const d=n()*8+(R()<.4*spaet?-Math.log(R()+1e-6)*18:0),ost=R()<.8,via=ost?[[47.62,12.0],[47.39,11.775],[47.297,11.59]]:[[47.35,10.6],[47.29,11.0]];
  const P=[AP[o],...via,INN],L=P.slice(1).reduce((s,p,i)=>s+di(P[i],p),0),dau=(L/760*60+8)*60000,land=ms(u.an)+d*60000,ab=land-dau,start_=Math.max(ms(u.ab)+R()*6*60000,land+(32+R()*12)*60000);
  const viaR=R()<.6?[[47.297,11.59],[47.5,11.9]]:[[47.29,11.0],[47.5,10.6]],P2=[INN,...viaR,AP[z]],L2=P2.slice(1).reduce((s,p,i)=>s+di(P2[i],p),0),an2=start_+(L2/760*60+8)*60000;
  const c1=cs(al,u.a.split(' ')[1].replace(/^0+/,'')),c2=cs(al,u.d.split(' ')[1].replace(/^0+/,''));
  X.push({hex,reg,ty:u.ty,al,u,c1,c2,ab,land,start:start_,an2,w1:weg(P,ab,land),w2:weg(P2,start_,an2),o,z,k1:R()<wissenA,k2:R()<wissenD,abriss:R()<.6?3500+R()*1200:0,boden:R()<.7,erst:900+R()*2500,ad:R()<adb,bd:R()<start&&!['BY','LS','OR','ZT','D8','SK','AY'].includes(al),meld:60000+R()*180000,meld2:120000+R()*240000,lag:R()*1e4});
 }
 // Fremde: gleiche Airlines, andere Ziele, viele davon im Sinkflug nahe Innsbruck vorbei
 const Z={SZG:[47.793,13.004],VRN:[45.396,10.888],MUC:[48.354,11.786],GVA:[46.238,6.109],FDH:[47.671,9.511],TRN:[45.2,7.65]},AL=['U2','BY','LS','HV','OS','BA'],Q={U2:'LGW',BY:'MAN',LS:'BHX',HV:'AMS',OS:'VIE',BA:'LGW'};
 for(let i=0;i<fremd;i++){const al=AL[Math.floor(R()*AL.length)],k=['SZG','VRN','MUC','SZG','VRN','GVA','FDH','TRN'][Math.floor(R()*8)],P=[AP[Q[al]],k==='VRN'?[47.2+R()*.6,11+R()*.9]:k==='SZG'?[47.6+R()*.5,11.4+R()*1]:null,Z[k]].filter(Boolean),L=P.slice(1).reduce((s,p,i)=>s+di(P[i],p),0),t1=ms('07:30')+R()*11*3600e3,hex=(h+=97).toString(16);X.push({fremd:k,hex,reg:'G-'+hex.slice(-4).toUpperCase(),ty:{HV:'B738',LS:'B738',BY:'B738',OS:'E195'}[al]||'A320',al,c1:cs(al,'123'),ab:t1-(L/760*60+8)*60000,land:t1,w1:weg(P,t1-(L/760*60+8)*60000,t1),k1:R()<.18,o:Q[al],lag:R()*1e4})}
 return{X,R};
}
const ICO={LGW:'EGKK',AMS:'EHAM',VIE:'LOWW'};
export function tafel(X,t){                                              // so steht es auf der Flugtafel
 const A=[],D=[];for(const x of X){if(x.fremd)continue;const u=x.u,dl=(x.land-ms(u.an))/6e4,dd=(x.start-ms(u.ab))/6e4;
  A.push({time:u.an,status:'',flights:[u.a],airline:'',type:u.ty,place:u.o,past:false,info:t>x.land+x.meld?'gelandet '+hm(x.land):t>x.ab+12*6e4&&Math.abs(dl)>=5?'erwartet '+hm(x.land+(x.meld-150000)):''});
  D.push({time:u.ab,status:'',flights:[u.d],airline:'',type:u.ty,place:u.o2,past:false,info:t>x.start+x.meld2?'gestartet '+hm(x.start):t>x.start-8*6e4?'Gate geschlossen':t>x.start-25*6e4?'einsteigen':dd>12&&t>x.land-20*6e4?'verspätet '+hm(x.start):''})}
 const s=(a,b)=>a.time<b.time?-1:a.time>b.time?1:0;return{day,fetched:t/1000-40,arrivals:A.sort(s),departures:D.sort(s)};
}
export function funk(X,t,z,letzt){                                       // was der Beobachter gerade kennt
 const T={},regs=new Set(z?Object.values(z.m).map(o=>o.reg):[]);
 for(const x of X){
  let a=null,kn=null;const hz=di([0,0],[0,0]);
  if(t>=x.ab-9*6e4&&t<x.ab){if(x.k1&&x.lag<7000)a={lat:AP[x.o][0],lon:AP[x.o][1],alt:0,ground:true,gs:t>x.ab-4*6e4?14:0,trk:null,vr:0,cs:x.c1}}
  else if(t>=x.ab&&t<x.land){const w=x.w1(t),v=x.w1(t+3e4),H=y=>Math.min(36000,1500+y.q*230,1950+(y.L-y.q)*(x.fremd?165:150));a={lat:w.p[0],lon:w.p[1],alt:Math.round(H(w)),ground:false,gs:H(w)<8000?190:H(w)<20000?330:440,trk:w.trk,vr:Math.round((H(v)-H(w))*2),cs:x.c1};if(!x.fremd&&x.abriss&&w.L-w.q<40&&a.alt<x.abriss)a=null}
  else if(!x.fremd&&t>=x.land&&t<x.land+4*6e4){if(!x.boden)a={lat:INN[0],lon:INN[1]-.01,alt:0,ground:true,gs:12,trk:90,vr:0,cs:x.c1}}
  else if(!x.fremd&&t>=x.start&&t<x.an2+3*6e4){const w=x.w2(t),v=x.w2(t+3e4),H=y=>Math.min(36000,1900+y.q*230,300+(y.L-y.q)*190);if(t>=x.an2)a={lat:AP[x.z][0],lon:AP[x.z][1],alt:0,ground:true,gs:12,trk:10,vr:0,cs:x.c2};else{a={lat:w.p[0],lon:w.p[1],alt:Math.round(H(w)),ground:false,gs:H(w)<8000?210:H(w)<20000?340:445,trk:w.trk,vr:Math.round((H(v)-H(w))*2),cs:x.c2};if(a.alt-1900<x.erst)a=null}}
  const ab=t>=x.land&&!x.fremd,c=ab?x.c2:x.c1;if(a){const d=di([a.lat,a.lon],INN),be=ab?x.k2:x.k1;
   if(be)kn=ab?['D','',x.z,3,null]:['A',ICO[x.o]||'',x.o,3,null];if(!ab&&x.ad)kn=['A','',x.o,3,W.flugKey(x.u.a)];
   if(!kn&&!(d<105&&!a.ground)&&!regs.has(x.reg)&&!(letzt[x.hex]&&letzt[x.hex].a.cs===a.cs))a=null;}
  if(a){const at=t/1000-x.lag/1000;letzt[x.hex]={a:{...a,hex:x.hex,reg:x.reg,type:x.ty,at},kn:kn||(letzt[x.hex]&&letzt[x.hex].a.cs===a.cs?letzt[x.hex].kn:null)}}
  const l=letzt[x.hex];if(l&&t/1000-l.a.at<1500)T[x.hex]={...l,p:[]};
 }return T;
}
export function lauf(seed,opt={},bis=null){
 const{X}=tag(seed,opt),letzt={},bound={};let z=null,cpu=0,n=0;const E={};
 const wahr={};for(const x of X)if(!x.fremd){wahr['arr:'+x.u.a+'@'+x.u.an]=x;wahr['dep:'+x.u.d+'@'+x.u.ab]=x}
 let board=null,bt=0,mx=0;
 for(let t=ms('05:30');t<=(bis||ms('21:30'));t+=STEP){
  if(t-bt>=60000){board=tafel(X,t);bt=t}
  for(const x of X)if(!x.fremd&&x.bd&&t>x.ab+(6*6e4)&&!bound[x.hex]){bound[x.hex]=1;bound[W.flugKey(x.u.a)+'@'+day]={hex:x.hex,cs:x.c1,reg:x.reg,ap:x.o,t}}
  const B=Object.fromEntries(Object.entries(bound).filter(([k])=>k.includes('@'))),T=funk(X,t,z,letzt),c=performance.now();z=W.zuordnen(z,{board,trk:T,bound:B,snap:{flights:X.filter(x=>!x.fremd&&x.bd&&t>x.ab+4*6e4).map((x,i)=>({ap:x.o,key:W.flugKey(x.u.a),sched:new Date(ms(x.u.an)-(x.land-x.ab)).toISOString(),dep:new Date(x.ab+((x.hex.charCodeAt(5)*7+i)%19-9)*6e4).toISOString(),depKind:'Start'}))},adb:{},now:t});cpu+=performance.now()-c;n++;mx=Math.max(mx,Object.values(T).filter(q=>!q.a.ground&&t/1000-q.a.at<60).length);
  if(opt.hook)opt.hook(t,{X,z,T,board});
  for(const[id,o]of Object.entries(z.m)){const x=wahr[id];if(!x)continue;const e=E[id]||(E[id]={});if(o.hex===x.hex){if(!e.gut)e.gut=t;e.jetzt=1}else{e.falsch=(e.falsch||0)+STEP/1000;e.wer=o.hex;e.how=o.how;e.jetzt=0;e.wann=e.wann||t}}
 }
 return{X,E,wahr,z,cpu:cpu/n,mx,board,T:letzt};
}
if(process.argv[1].endsWith('samstag.mjs')){
 const N=+(process.argv[2]||4),opt=JSON.parse(process.argv[3]||'{}');const S={A:0,D:0,Ag:0,Dg:0,Af:0,Df:0,frueh:[],cpu:0,mx:0};const Fe=[];
 for(let s=+(process.env.VON||1);s<+(process.env.VON||1)+N;s++){const r=lauf(s,opt);S.cpu=Math.max(S.cpu,r.cpu);S.mx=Math.max(S.mx,r.mx);for(const[id,x]of Object.entries(r.wahr)){const k=id[0]==='a'?'A':'D',e=r.E[id]||{};S[k]++;if(e.gut){S[k+'g']++;if(k==='A')S.frueh.push((x.land-e.gut)/6e4)}if(e.falsch>45){S[k+'f']++;Fe.push(`Tag ${s} ${id} → ${(q=>q?(q.fremd?'FREMD nach '+q.fremd:q.u.a+'/'+q.u.d):'?')(r.X.find(q=>q.hex===e.wer))} (${e.how}) ${Math.round(e.falsch/60)} min ab ${hm(e.wann)}`)}}}
 S.frueh.sort((a,b)=>a-b);console.log(`${N} Samstage, je ${U.length} Umläufe`);console.log('Ankünfte erkannt',(100*S.Ag/S.A).toFixed(1)+'%','falsch',S.Af,'| Abflüge erkannt',(100*S.Dg/S.D).toFixed(1)+'%','falsch',S.Df,'| Minuten vor Landung (Median)',S.frueh[S.frueh.length>>1]?.toFixed(0),'| ms je Lauf',S.cpu.toFixed(2),'| max Flieger zugleich',S.mx);console.log(Fe.slice(0,40).join('\n'));
 const gut=S.Ag/S.A>=.94&&S.Dg/S.D>=.98&&S.Df===0&&S.Af<=2*N;if(!gut){console.error('Zuordnung schlechter als erlaubt: Ankünfte ≥ 94 %, Abflüge ≥ 98 %, kein falscher Abflug, höchstens 2 falsche Ankünfte je Tag');process.exit(1)}
}
