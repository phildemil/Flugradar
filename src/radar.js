// ---------- Radar in 3D ----------
// Zeigt dieselben Flieger wie die flache Karte. dBild() zeichnet, die Landkarte darunter wird zwischengespeichert.
// Feine Karte rund um Innsbruck: Inn und andere Flüsse, Autobahnen, Straßen, bebaute Flächen, und die Landebahn in echter Lage und Länge
let GN=null;
function dNah(){if(GN||!apt)return GN;const k=l=>{const a=new Float32Array(l.length*2);let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;l.forEach((p,i)=>{const[x,y]=km(p[1],p[0]);a[2*i]=x;a[2*i+1]=y;x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y)});return{a,bb:[x0,y0,x1,y1]}};GN={};for(const n of['fluss','see','bahn','strasse','ort'])GN[n]=GNAH[n].map(k);GN.piste=PISTE.map(p=>{const[x,y]=km(p[0],p[1]);return[x,-y]});return GN}
function nNahKarte(){                                                   // dieselben Einzelheiten auf der flachen Karte, sobald man nahe genug ist
 const G=dNah(),u=view.u;if(!G||u>.9)return '';const nah=Math.min(1,(.9-u)/.35).toFixed(2),b=k=>Math.max(1,Math.min(4,k/u)).toFixed(1),[a,z]=G.piste,x=p=>px(p[0]).toFixed(1),y=p=>py(-p[1]).toFixed(1);
 return `<g opacity="${nah}"><path d="${geoPath(G.ort,true)}" fill="var(--geo)" fill-opacity=".28"/><path d="${geoPath(G.see,true)}" fill="var(--sea)"/><path d="${geoPath(G.fluss,false)}" fill="none" stroke="var(--river)" stroke-width="${b(.32)}" stroke-linejoin="round" stroke-linecap="round"/>${u<.45?`<path d="${geoPath(G.strasse,false)}" fill="none" stroke="var(--geo)" stroke-width="1"/>`:''}<path d="${geoPath(G.bahn,false)}" fill="none" stroke="var(--geo)" stroke-width="${b(.24)}" stroke-linejoin="round"/></g>${u<.12?`<path d="M${x(a)} ${y(a)}L${x(z)} ${y(z)}" stroke="var(--ink)" stroke-width="${Math.max(3,.045/u).toFixed(1)}"/>`:''}`;
}
const DR={mx:0,my:0,W:0,H:0,s:1,az:-46,ti:33,zo:1,dist:330,hand:false,F:new Map(),raf:0,last:0,plan:0,base:null,bk:'',hit:[],C:null};
const DPL=new Path2D('M0 -6C1 -6 1.4 -5 1.4 -4L1.4 -1.2L6 1.6L6 3L1.4 1.8L1.1 4.4L2.6 5.6L2.6 6.4L0 5.8L-2.6 6.4L-2.6 5.6L-1.1 4.4L-1.4 1.8L-6 3L-6 1.6L-1.4 -1.2L-1.4 -4C-1.4 -5 -1 -6 0 -6Z');
const dM=h=>String(Math.round(h/10)*10).replace(/\B(?=(\d{3})+$)/g,'\u202f')+' m';
function dFarben(){const c=getComputedStyle($('#nDrei')),v=n=>c.getPropertyValue(n).trim();DR.C={arr:v('--arr'),dep:v('--dep'),bg:v('--bg'),ink:v('--ink'),mute:v('--mute'),line:v('--line'),land:v('--land'),sea:v('--sea'),ctry:v('--ctry')||v('--geo'),soft:v('--soft'),river:v('--river')}}
function dDaten(){                                                      // Flieger mit Spur in km (Ost, Nord), Höhe in Metern
 const now=Date.now(),da=new Set();
 for(const {p,k,z,zeit} of amBild()){
  const w=k==='arr'?nAnk(p.fl):null,m=k==='arr'?(p.ground&&z!=='gelandet'?w&&w.m:null):Math.max(0,(now-fTime(p.fl))/60000);let f=DR.F.get(p.hex);da.add(p.hex);
  const tr=(TRAIL.get(p.hex)||[]).map(t=>{const[a,b]=km(t[0],t[1]);return[a,-b,t[3]==null?(p.alt||0)*.3048:t[3]*.3048,t[2]]});
  if(k==='dep'){const c=tr[0];if(!c||Math.hypot(c[0],c[1])>2&&Math.hypot(c[0],c[1])<45)tr.unshift([0,0,581,c?c[3]-Math.min(8,Math.hypot(c[0],c[1])/6)*60000:now-60000])}
  if(!f)DR.F.set(p.hex,f={hex:p.hex});
  const ru=rund(tr,1);Object.assign(f,{p,k,m:m==null?null:m,tr:ru,tr0:ru,name:nKurz(p.fl.place)+' '+p.fl.flights[0]+frag(p),kz:nKurz(p.fl.place),nr:p.fl.flights[0]+frag(p),ort:nOrt(p.fl.place),z,ph:k==='dep'?nPhase(p.fl):null,zeit:k==='arr'?(w?w.zeit:fTime(p.fl)):fTime(p.fl),am:p.ground&&z!=='gelandet',still:p.ground&&k==='arr'&&z!=='gelandet'&&z!=='rollt'});
  if(z==='gelandet'){const e=nEnd(p),[b,c]=PISTE;f.land=zeit;f.fest=e&&e.da?null:[c[0]+(b[0]-c[0])*.7,c[1]+(b[1]-c[1])*.7]}else f.land=0,f.fest=null;
 }
 for(const h of DR.F.keys())if(!da.has(h))DR.F.delete(h);
}
function dStand(f){                                                     // Ort jetzt, fortgeschrieben mit Kurs, Tempo und Steigrate
 if(f.fest&&f.land){const[x,s]=km(...f.fest);f.x=x;f.y=-s;f.h=581;f.zx=Math.sin(f.p.trk*R);f.zy=Math.cos(f.p.trk*R);return}
 const [la,lo]=livePos(f.p),e=f.k==='arr'&&nEnd(f.p),[x,s]=km(la,lo),dt=Math.min(40,posAge(f.p)),n=Date.now(),S=nSteig(f.p);f.x=x;f.y=-s;let h=f.am?0:Math.max(600,(S?S.alt:(f.p.alt||0)+(f.p.vr||0)/60*dt)*.3048);if(e)h=581+(nM(f.p.alt)-581)*e.u;
 f.h=f.hz&&n-f.hz<4000&&!f.am&&!(e&&e.da)&&Math.abs(h-f.h)<2500?f.h+(h-f.h)*(1-Math.exp((f.hz-n)/2500)):h;f.hz=n;   // Höhe ruhig nachführen
 const w=f.p.trk==null||f.am?0:1,zs=Math.sin((f.p.trk||0)*R),zc=Math.cos((f.p.trk||0)*R);let i=f.tr0.length;while(w&&i&&(f.tr0[i-1][0]-x)*zs+(f.tr0[i-1][1]+s)*zc>0&&Math.hypot(f.tr0[i-1][0]-x,f.tr0[i-1][1]+s)<15)i--;f.tr=i<f.tr0.length?f.tr0.slice(0,i):f.tr0;   // Spur endet am Flieger
 f.zx=Math.sin((f.p.trk||0)*R);f.zy=Math.cos((f.p.trk||0)*R);
}
const dHoehe=(f,m)=>{const T=Math.min(24,f.m||0);return m>=T?f.h:581+(f.h-581)*(m/Math.max(T,.1))**.95};   // erwartete Höhe m Minuten vor der Landung: gleich hoch bis etwa 24 Minuten davor, dann Sinkflug
const dGross=s=>(s=s.replace(/^im /,''),s[0].toUpperCase()+s.slice(1));
const dDa=f=>f.z==='rollt'&&f.p.d<15;                                                // rollt in Innsbruck zum Start
const dWort=f=>{const r=f.z==='fliegt'&&f.k==='arr'?restSek(f.p):null;return dDa(f)?tRollt(f.p.gs):f.land?'Gelandet '+hmMs(f.land):r!=null?tRest(r)||'Jetzt':f.k==='dep'?dGross(f.ph?f.ph.t:'unterwegs'):f.am?(f.z==='rollt'?'Rollt':'Steht'):f.m==null?nBei(...livePos(f.p)):nMin(f.m)};
const dUnter=f=>dDa(f)?'nach '+f.ort:f.land?'aus '+f.ort:f.am&&f.k==='dep'?'in '+f.ort:f.am?'noch in '+f.ort:(f.k==='dep'?'gestartet ':'landet ')+hmMs(f.zeit);
// Zeichenhelfer
const dT=(g,s,x,y,sz,o={})=>{const C=DR.C;g.font=`${o.w||400} ${sz*DR.s}px ${o.z?MASS.schmal:MASS.schrift}`;g.textAlign=o.an||'left';g.lineJoin='round';if(o.halo!==0){g.lineWidth=(o.hb||4.5)*DR.s;g.strokeStyle=o.hc||C.bg;g.strokeText(s,x,y)}g.fillStyle=o.c||C.ink;g.fillText(s,x,y);return g.measureText(s).width};
function dLinie(g,P){g.beginPath();P.forEach((p,i)=>i?g.lineTo(p[0],p[1]):g.moveTo(p[0],p[1]))}
function dSpur(g,P,col,b=2){                                          // nach hinten ausblendend
 if(P.length<2)return;const a=P[0],z=P[P.length-1],v=g.createLinearGradient(a[0],a[1],z[0]+.1,z[1]+.1);v.addColorStop(0,dDeck(col,.08));v.addColorStop(.6,dDeck(col,.6));v.addColorStop(1,col);
 g.strokeStyle=v;g.lineWidth=b*DR.s;g.lineCap=g.lineJoin='round';dLinie(g,P);g.stroke();
}
function dDeck(c,a){const m=/^#(..)(..)(..)$/.exec(c);return m?`rgba(${parseInt(m[1],16)},${parseInt(m[2],16)},${parseInt(m[3],16)},${a})`:c}
function dPunkte(g,P,col,t){if(P.length<2)return;g.save();g.setLineDash([.1,8*DR.s]);g.lineDashOffset=-t*.012*DR.s%(8.1*DR.s);g.lineCap='round';g.lineWidth=1.7*DR.s;g.strokeStyle=dDeck(col,.55);dLinie(g,P);g.stroke();g.restore()}
// Beschriftung ohne Überlappung. Sie soll ruhig stehen: Ein Name bleibt auf seinem Platz, solange dort frei ist, wechselt nur, wenn ein besserer
// Platz länger frei bleibt oder der alte wirklich verdeckt ist, und gleitet dann hinüber. Der eigene Flieger zählt nie als Hindernis.
const dSanft=tau=>RUHIG.matches?1:1-Math.exp(-(DR.dt||0)/tau),dPix=v=>Math.round(v*(DR.dpr||1))/(DR.dpr||1);
function dSchild(g,L,BX,drei){
 const s=DR.s,t=performance.now(),W=DR.W;if(DR.sperr)BX.push(DR.sperr);
 const FB=L.map(q=>[q.x-13*s,q.y-13*s,q.x+13*s,q.y+13*s]),stoss=(a,b,z)=>!(a[2]+z<b[0]||a[0]-z>b[2]||a[3]+z<b[1]||a[1]-z>b[3]);
 // Viele Flieger: nur die vier wichtigsten (als Nächstes am Landen, gerade gestartet) mit zweiter Zeile, die anderen nur mit Nummer; die Maus zeigt alles
 for(const q of L){const f=q.f,w=f.hex===DR.hov?-9:f.land||f.am?50:f.k==='arr'?f.m??90:20+Math.min(60,f.m||0);if(f.wi==null||Math.abs(w-f.wi)>1.5)f.wi=w}
 const R=[...L].sort((x,y)=>x.f.wi-y.f.wi||(x.f.hex<y.f.hex?-1:1)),viel=DR.viel=L.length>(DR.viel?4:5);
 for(const q of R){
  const f=q.f,eig=L.indexOf(q),kurz=(viel&&R.indexOf(q)>3||f.still)&&f.hex!==DR.hov,c=drei(f),a=dWort(f)+(c?', ':'');
  g.font=`${kurz?500:600} ${(kurz?13:14.5)*s}px ${MASS.schrift}`;const wb=g.measureText(f.name).width;g.font=`400 ${13*s}px ${MASS.schrift}`;const wa=g.measureText(a).width,wz=wa+g.measureText(c).width,wn=kurz?wb:Math.max(wb,wz);
  if(!f.sw||wn>f.sw||wn<f.sw-14*s)f.sw=wn+3*s;const w=f.sw;                              // Breite zittert nicht mit jeder Sekunde mit
  const h=(kurz?19:36)*s,K=[[17,kurz?5:-3,1],[-17,kurz?5:-3,-1],[17,22,1],[-17,22,-1],[0,-34,0],[0,32,0],[42,-40,1],[-42,-40,-1],[42,46,1],[-42,46,-1],[64,8,1],[-64,8,-1],[84,60,1],[-84,60,-1],[130,20,1],[-130,20,-1]].map(([x,y,d],i)=>{const X=q.x+x*s,Y=q.y+y*s,l=d>0?X:d<0?X-w:X-w/2;return{i,x:x*s,y:y*s,d,r:[l-4*s,Y-14*s,l+w+4*s,Y-14*s+h]}});
  const frei=(k,z)=>k.r[0]-z>4&&k.r[2]+z<W-4&&k.r[1]-z>3&&k.r[3]+z<DR.H-3&&!BX.some(b=>stoss(k.r,b,z))&&!FB.some((b,i)=>i!==eig&&stoss(k.r,b,z));
  const su=L.reduce((m,o)=>o!==q&&Math.hypot(o.x-q.x,o.y-q.y)<60*s?m+q.x-o.x:m,0);if(!su||Math.abs(su)>12*s)f.sei=Math.sign(su);
  const ko=k=>k.i+(f.sei&&k.d!==f.sei?7:0),best=K.filter(k=>frei(k,2*s)).sort((x,y)=>ko(x)-ko(y))[0];let k=f.sk==null?null:K[f.sk];
  if(!k){k=best||null;f.neu=true}
  else if(!frei(k,-3*s)){f.zu=f.zu||t;if(t-f.zu>350||DR.zieh){k=best||null;f.zu=0}}                 // verdeckt: kurz abwarten, dann ausweichen
  else{f.zu=0;if(best&&ko(best)+4<=ko(k)){f.bes=f.bes||t;if(t-f.bes>2500){k=best;f.bes=0}}else f.bes=0}   // besserer Platz: erst, wenn er frei bleibt
  f.sk=k?k.i:null;if(k){BX.push(k.r);f.zx0=k.x;f.zy0=k.y;f.za=k.d>0?0:k.d<0?1:.5;f.zl=k.i>5?1:0}else if(f.ax==null)continue;
  if(f.neu&&!(f.sa>.1)||f.ax==null){f.ax=f.zx0;f.ay=f.zy0;f.al=f.za;f.sl=f.zl;f.s2=kurz?0:1;f.sa=f.sa||0}f.neu=false;
  const e=dSanft(.16);f.ax+=(f.zx0-f.ax)*e;f.ay+=(f.zy0-f.ay)*e;f.al+=(f.za-f.al)*e;f.sl+=(f.zl-f.sl)*e;f.s2+=((kurz?0:1)-f.s2)*e;f.sa+=((k?1:0)-f.sa)*dSanft(.2);if(f.sa<.03)continue;
  const x=q.x+f.ax,y=q.y+f.ay,v=g.globalAlpha,o=g.textAlign;
  if(f.sl>.03){const d=f.al<.5?1:-1;g.globalAlpha=v*f.sa*f.sl;g.strokeStyle=dDeck(DR.C.mute,.45);g.lineWidth=s;dLinie(g,[[q.x+d*11*s,q.y+Math.sign(f.ay)*5*s],[x-d*4*s,y+(f.ay<0?6:-3)*s]]);g.stroke()}
  g.globalAlpha=v*f.sa;const Y=dPix(y);dT(g,f.name,dPix(x-wb*f.al),Y,kurz?13:14.5,{w:kurz?500:600,c:kurz?DR.C.mute:DR.C.ink,hb:3});
  if(f.s2>.03){g.globalAlpha=v*f.sa*f.s2;const x2=dPix(x-wz*f.al);dT(g,a,x2,Y+17*s,13,{hb:3,c:f.k==='arr'&&!f.land?DR.C.ink:DR.C.mute});if(c)dT(g,c,x2+wa,Y+17*s,13,{hb:3,c:DR.C.mute})}
  g.globalAlpha=v;g.textAlign=o;
 }
 BX.push(...FB);                                                       // Orte und Kilometer weichen den Fliegern aus
}
function dInn(g,x,y){const s=DR.s;g.fillStyle=DR.C.ink;g.fillRect(x-17*s,y-9.5*s,34*s,19*s);dT(g,'INN',x,y+4.7*s,13,{w:700,c:DR.C.bg,an:'center',halo:0})}
const dOrte=()=>{const m=new Map();for(const f of DR.F.values()){const l=placeLL(f.p.fl.place);if(l)m.set(f.ort,l)}for(const [n,a,b]of[['München',48.14,11.58],['Zürich',47.38,8.54],['Stuttgart',48.78,9.18],['Frankfurt',50.11,8.68],['Paris',48.86,2.35],['Prag',50.08,14.43],['Mailand',45.46,9.19]])if(!m.has(n))m.set(n,[a,b]);return[...m].map(([n,l])=>{const[x,y]=km(l[0],l[1]);return[n,x,-y]})};
function dRichtung(){                                                   // wohin schauen: mittlere Richtung der Flieger (weit entfernte zählen mehr, die nahen sind ohnehin im Bild), und wie einig sie sich sind
 let x=0,y=0,n=0,max=36;for(const f of dDrauf()){const d=Math.hypot(f.x,f.y);if(d<1)continue;x+=f.x;y+=f.y;n+=d;max=Math.max(max,d)}
 return n?{x:x/n,y:y/n,l:Math.hypot(x,y)/n,max}:{x:-.7,y:.7,l:1,max:700};
}
// ----- Blick von schräg oben -----
function dKamera(){
 const az=DR.az*R,ti=DR.ti*R,ds=DR.dist,f=DR.H*1.12,cx=DR.W/2,cy=DR.H*(.86-.16*Math.sin(ti)*1.0)-DR.H*.06,ca=Math.cos(az),sa=Math.sin(az),ct=Math.cos(ti),st=Math.sin(ti),hf=ds/30000*(DR.hk||1),nah=ds*.16;
 const cam=(x,y,z)=>{x-=DR.mx;y-=DR.my;const v=x*sa+y*ca+ds*ct,q=z*hf-ds*st;return[x*ca-y*sa,v*st+q*ct,v*ct-q*st]};
 const boden=(X,Y)=>{const k=(cy-Y)/f,v=Math.min(5*ds,ds*st*(ct+k*st)/Math.max(.02,st-k*ct)),c0=(X-cx)/f*(v*ct+ds*st*st),q=v-ds*ct;return[c0*ca+q*sa,q*ca-c0*sa]};   // Punkt am Boden unter dem Zeiger, von der Mitte aus
 const weit=2.2,rand=cy-f*st*(weit-ct)/(st*st+weit*ct);                         // oberhalb davon ist der Boden so fern, dass kleine Bewegungen riesig würden
 return{cam,nah,hf,boden,rand,pr:(x,y,z=0)=>{const c=cam(x,y,z),d=Math.max(c[2],nah);return[cx+c[0]/d*f,cy-c[1]/d*f,c[2]]}};
}
const dPaare=l=>{const o=[];for(let i=0;i<l.a.length;i+=2)o.push([l.a[i],-l.a[i+1]]);return o};
function dNahSchnitt(P,K,zu){                                           // Teile hinter der Kamera abschneiden
 const o=[];for(let i=zu?0:1;i<P.length;i++){const a=P[(i||P.length)-1],b=P[i],da=K.cam(a[0],a[1],0)[2]-K.nah,db=K.cam(b[0],b[1],0)[2]-K.nah;if(!zu&&i===1&&da>=0)o.push(a);if(da*db<0){const t=da/(da-db);o.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t])}if(db>=0)o.push(b)}
 return o;
}
// Dasselbe Flugzeugbild wie auf der flachen Karte, leicht in die Ebene gekippt. dx, dy = Richtung am Schirm: die Nase liegt immer auf der gezeichneten Linie
function dModell(g,x,y,dx,dy,col,gr){
 const q=.78,l=Math.hypot(dx,dy/q)||1,fx=dx/l,ft=-dy/q/l,s=DR.s*gr;g.save();g.transform(ft*s,q*fx*s,-fx*s,q*ft*s,x,y);g.lineJoin='round';
 g.lineWidth=1.3;g.strokeStyle=DR.C.bg;g.stroke(DPL);g.fillStyle=col;g.fill(DPL);g.restore();
}
// Orte und Kilometer erst nach den Fliegern schreiben, und nur wo Platz ist: nichts liegt übereinander
function dNamen(g,L,BX){
 if(DR.sperr)BX.push(DR.sperr);const s=DR.s,t=performance.now(),M=DR.nz||(DR.nz=new Map());
 for(const n of L){
  g.font=`400 ${n.sz*s}px ${MASS.schrift}`;const w=g.measureText(n.t).width,x0=n.an==='center'?n.x-w/2:n.x,b=[x0-5*s,n.y-n.sz*s,x0+w+5*s,n.y+5*s],k=N.bild+n.t;
  const will=!(b[0]<2||b[2]>DR.W-2||b[1]<2||b[3]>DR.H-2||BX.some(q=>!(b[2]<q[0]||b[0]>q[2]||b[3]<q[1]||b[1]>q[3])));let m=M.get(k);
  if(!m||t-m.t>1500)M.set(k,m={an:will,a:will?1:0,seit:0});m.t=t;
  if(will===m.an)m.seit=0;else{m.seit=m.seit||t;if(t-m.seit>(m.an?150:900)){m.an=will;m.seit=0}}        // weg geht schnell, wieder da erst, wenn der Platz frei bleibt
  m.a+=((m.an?1:0)-m.a)*dSanft(.15);if(will&&m.an)BX.push(b);if(m.a<.03)continue;const v=g.globalAlpha;g.globalAlpha=v*m.a;dT(g,n.t,n.x,n.y,n.sz,{c:DR.C.mute,an:n.an||'left',hc:n.hc});g.globalAlpha=v;
 }
}
function dBasis3(g){
 const {W,H,C}=DR,K=dKamera(),v=g.createLinearGradient(0,0,0,H);v.addColorStop(0,C.bg);v.addColorStop(.5,C.sea);v.addColorStop(1,C.sea);g.fillStyle=v;g.fillRect(0,0,W,H);
 if(!KM)return;const weg=(L,zu)=>{g.beginPath();for(const l of L){const q=dNahSchnitt(dPaare(l),K,zu);if(q.length<2)continue;q.forEach((p,i)=>{const s=K.pr(p[0],p[1]);i?g.lineTo(s[0],s[1]):g.moveTo(s[0],s[1])});if(zu)g.closePath()}};
 g.fillStyle=C.land;weg(KM.land,true);g.fill('evenodd');g.fillStyle=C.sea;weg(KM.lakes,true);g.fill();g.strokeStyle=C.ctry;g.lineWidth=DR.s;weg(KM.borders,false);g.stroke();
 const G=dNah();if(G&&DR.dist<330){                                   // nahe genug: Flüsse, Straßen, Orte
  const a=Math.min(1,(330-DR.dist)/120),sx=g.globalAlpha;g.globalAlpha=a*.55;g.fillStyle=C.ctry;weg(G.ort,true);g.fill();g.globalAlpha=a;g.fillStyle=C.sea;weg(G.see,true);g.fill();g.lineJoin=g.lineCap='round';
  g.strokeStyle=C.river;g.lineWidth=Math.max(1.2,Math.min(4,260/DR.dist))*DR.s;weg(G.fluss,false);g.stroke();if(DR.dist<160){g.strokeStyle=C.line;g.lineWidth=1.2*DR.s;weg(G.strasse,false);g.stroke()}
  g.strokeStyle=C.ctry;g.lineWidth=Math.max(1.4,Math.min(4,200/DR.dist))*DR.s;weg(G.bahn,false);g.stroke();g.globalAlpha=sx;
 }
 if(G&&K.pr(0,0)[2]>K.nah){                                               // Landebahn: echte Lage, Richtung und Länge; aus der Ferne mindestens als kurzer Strich sichtbar
  const [p,q]=G.piste,mx=(p[0]+q[0])/2,my=(p[1]+q[1])/2,m=K.pr(mx,my),pxkm=DR.H*1.12/Math.max(K.nah,m[2]),l=Math.hypot(q[0]-p[0],q[1]-p[1]),v=Math.max(1,24*DR.s/(l*pxkm)),A=K.pr(mx+(p[0]-mx)*v,my+(p[1]-my)*v),B=K.pr(mx+(q[0]-mx)*v,my+(q[1]-my)*v),b=Math.max(4*DR.s,.045*pxkm);
  g.lineCap='butt';g.strokeStyle=C.bg;g.lineWidth=b+3*DR.s;dLinie(g,[A,B]);g.stroke();g.strokeStyle=C.ink;g.lineWidth=b;dLinie(g,[A,B]);g.stroke();
  if(l*pxkm>90*DR.s){g.save();g.setLineDash([8*DR.s,7*DR.s]);g.strokeStyle=C.bg;g.lineWidth=1.3*DR.s;dLinie(g,[A,B]);g.stroke();g.restore();const w=Math.sign(B[0]-A[0])||1;dT(g,'08',A[0]-w*8*DR.s,A[1]+5*DR.s,14,{w:700,an:w>0?'right':'left',hc:C.land});dT(g,'26',B[0]+w*8*DR.s,B[1]+5*DR.s,14,{w:700,an:w>0?'left':'right',hc:C.land})}
 }
 g.save();g.lineCap='butt';g.lineWidth=DR.s;g.setLineDash([3*DR.s,7*DR.s]);g.strokeStyle=C.mute;g.globalAlpha=.32;
 const st=DR.dist>240?[100,200,400,600,800]:DR.dist>110?[50,100,200,300,400]:DR.dist>45?[25,50,100,150]:[5,10,20,40];
 for(const r of st){const q=dNahSchnitt(Array.from({length:121},(_,i)=>[r*Math.sin(i*3*R),r*Math.cos(i*3*R)]),K,false);if(q.length<2)continue;dLinie(g,q.map(p=>K.pr(p[0],p[1])));g.stroke()}
 g.restore();
 DR.namen=[];DR.oda=DR.oda||new Set();
 const BX=K.pr(0,0)[2]>K.nah?[[K.pr(0,0)[0]-30*DR.s,K.pr(0,0)[1]-10*DR.s,K.pr(0,0)[0]+30*DR.s,K.pr(0,0)[1]+40*DR.s]]:[],nahe=DR.dist<200&&KM?KM.cities.filter(c=>Math.hypot(c.x-DR.mx,-c.y-DR.my)<DR.dist*1.5&&Math.hypot(c.x,c.y)>4).map(c=>[c.n,c.x,-c.y]).sort((a,b)=>(DR.oda.has(b[0])?1:0)-(DR.oda.has(a[0])?1:0)):[],oda=new Set();   // wer schon steht, bleibt stehen
 for(const [n,x,y]of dOrte().concat(nahe)){const p=K.pr(x,y);if(p[2]<=K.nah||p[0]<0||p[0]>W||p[1]<20)continue;const e=(DR.oda.has(n)?-3:3)*DR.s,kb=[p[0]-6*DR.s-e,p[1]-12*DR.s-e,p[0]+(14+n.length*8)*DR.s+e,p[1]+9*DR.s+e];if(BX.some(b=>!(kb[2]<b[0]||kb[0]>b[2]||kb[3]<b[1]||kb[1]>b[3])))continue;BX.push(kb);oda.add(n);g.fillStyle=C.mute;g.beginPath();g.arc(p[0],p[1],2*DR.s,0,7);g.fill();DR.namen.push({t:n,x:p[0]+8*DR.s,y:p[1]+4.5*DR.s,sz:13,hc:C.land})}
 DR.oda=oda;
 for(const r of st){const a=(DR.az+34)*R,p=K.pr(r*Math.sin(a),r*Math.cos(a));if(p[2]>K.nah&&p[1]>40)DR.namen.push({t:r+' km',x:p[0],y:p[1]-4*DR.s,sz:12,an:'center',hc:C.land})}
}
function d3D(g,t){
 const {C,s}=DR,K=dKamera(),L=[],inn=K.pr(0,0);
 const F=[...DR.F.values()].sort((a,b)=>Math.hypot(b.x,b.y)-Math.hypot(a.x,a.y));
 for(const f of F){
  const col=C[f.k],vorn=p=>K.cam(p[0],p[1],0)[2]>K.nah,Q=[...f.tr,[f.x,f.y,f.h]].filter(vorn),o=Q.map(p=>K.pr(p[0],p[1],Math.max(0,p[2]-581))),u=Q.map(p=>K.pr(p[0],p[1])),z=K.pr(f.x,f.y,Math.max(0,f.h-581)),b=K.pr(f.x,f.y);
  if((!f.am||f.k==='dep')&&!f.land&&o.length>1){
   if(F.length<=4||f.hex===DR.hov){const v=g.createLinearGradient(o[0][0],0,z[0]+.1,0);v.addColorStop(0,dDeck(col,0));v.addColorStop(1,dDeck(col,.11));g.fillStyle=v;g.beginPath();o.forEach((p,i)=>i?g.lineTo(p[0],p[1]):g.moveTo(p[0],p[1]));for(let i=u.length-1;i>=0;i--)g.lineTo(u[i][0],u[i][1]);g.closePath();g.fill()}
   g.strokeStyle=dDeck(col,.16);g.lineWidth=s;dLinie(g,u);g.stroke();dSpur(g,o,col);
  }
  if(f.k==='arr'&&!f.am&&!f.land&&f.m!=null)dPunkte(g,Array.from({length:49},(_,j)=>{const r=1-j/48;return[f.x*r,f.y*r,Math.max(0,dHoehe(f,f.m*r)-581)]}).filter(vorn).map(p=>K.pr(...p)),col,t);
  else if(f.k==='dep'&&!f.am)dPunkte(g,[0,1,2,3,4,5].map(j=>{const w=j*(f.p.gs||200)*1.852/60;return[f.x+f.zx*w,f.y+f.zy*w,f.h-581+Math.max(0,f.p.vr||0)*.3048*j*.8]}).filter(vorn).map(p=>K.pr(...p)),col,t);
  if(!f.am&&!f.land&&z[2]>K.nah){g.strokeStyle=dDeck(col,.4);g.lineWidth=s;dLinie(g,[z,b]);g.stroke();g.fillStyle=dDeck(col,.7);g.beginPath();g.ellipse(b[0],b[1],2.4*s,1.6*s,0,0,7);g.fill()}
  if(z[2]>K.nah){                                                        // Richtung: das letzte Stück der Linie am Schirm; ohne Linie der Kurs
   let dx=0,dy=0;for(let j=o.length-2;j>=0;j--){dx=z[0]-o[j][0];dy=z[1]-o[j][1];if(Math.hypot(dx,dy)>14*s)break}
   if(f.am||f.land||Math.hypot(dx,dy)<=14*s){const w=DR.dist*.02,e=K.pr(f.x+f.zx*w,f.y+f.zy*w,Math.max(0,f.h-581));dx=e[0]-z[0];dy=e[1]-z[1]}
   L.push({f,x:z[0],y:z[1],dx,dy});
  }
 }
 const da=inn[2]>K.nah;if(da)for(const i of[0]){const u=(t/5200+i)%1;g.strokeStyle=dDeck(C.ink,.28*(1-u));g.lineWidth=s;g.beginPath();g.ellipse(inn[0],inn[1],(26+90*u)*s,(26+90*u)*s*Math.sin(DR.ti*R),0,0,7);g.stroke()}
 const hier=da?hierText():[];if(da){dInn(g,inn[0],inn[1]+21*s);hier.forEach((t,i)=>dT(g,t,inn[0],inn[1]+(46+i*16)*s,13,{an:'center',hb:3}))}
 // Stehen zwei am selben Fleck, rücken sie nebeneinander. Wer noch am Startflughafen ist, bleibt blass
 for(const q of L)q.x0=q.x;const SE=DR.seite||(DR.seite=new Map());
 for(let n=0;n<4;n++)for(let i=0;i<L.length;i++)for(let j=i+1;j<L.length;j++){const a=L[i],b=L[j],l=Math.abs(b.x-a.x),h=Math.abs(b.y-a.y)/(16*s),m=20*s*(1-h*h);if(h>=1||l>=m)continue;const k=a.f.hex+b.f.hex;if(!n&&(l>5*s||!SE.has(k)))SE.set(k,b.x>=a.x?1:-1);const v=SE.get(k),w=(m-(b.x-a.x)*v)/2;if(w>0){a.x-=v*w;b.x+=v*w}}
 for(const q of L){const v=q.x-q.x0;q.f.nx=q.f.nx==null?v:q.f.nx+(v-q.f.nx)*dSanft(.3);q.x=q.x0+q.f.nx}
 for(const q of L)dModell(g,q.x,q.y,q.dx,q.dy,q.f.still?dDeck(C.arr,.6):C[q.f.k],q.f.am?1.9:2.3);
 const BX=da?[[inn[0]-24*s,inn[1]+4*s,inn[0]+24*s,inn[1]+36*s],...(hier.length?[[inn[0]-hierBreit(hier)*s,inn[1]+33*s,inn[0]+hierBreit(hier)*s,inn[1]+(36+hier.length*16)*s]]:[])]:[];DR.hit=L;dSchild(g,L.filter(q=>q.x>0&&q.x<DR.W&&q.y>0&&q.y<DR.H),BX,f=>f.am||f.land?dUnter(f):dM(f.h));dNamen(g,DR.namen||[],BX);const D=$('#nDrei').dataset;{const H=new Set(aktive().map(q=>q.hex));D.aktiv=L.filter(q=>H.has(q.f.hex)&&q.x>8&&q.y>8&&q.x<DR.W-8&&q.y<DR.H-8).map(q=>q.f.hex).filter((h,i,A)=>A.indexOf(h)===i).sort().join();}dRand(g,K,L,BX);const la=L.map(q=>q.f.hex).filter((h,i,A)=>A.indexOf(h)===i).sort().join(),hi=hier.join();if(D.lage!==la)D.lage=la;if(D.hier!==hi)D.hier=hi;
}
const dDrauf=()=>{const H=new Set(imBild().map(p=>p.hex)),A=[...DR.F.values()],B=A.filter(f=>H.has(f.hex));return B.length?B:A.filter(f=>!f.am)};   // dieselbe Auswahl wie auf der flachen Karte
// Kamera so weit weg wie nötig: Innsbruck und alle, die ins Bild gehören, samt Höhe
function dPassend(){
 const al=DR.dist,s=DR.s,li=70*s,re=DR.W-70*s,ob=26*s,un=DR.H-34*s,P=[[0,0,0]],drauf=dDrauf();for(const f of drauf)P.push([f.x,f.y,Math.max(0,f.h-581)],[f.x,f.y,0]);
 const drin=d=>{DR.dist=d;const K=dKamera();return P.every(p=>{const q=K.pr(...p);return q[2]>K.nah&&q[0]>li&&q[0]<re&&q[1]>ob&&q[1]<un})};
 let a=26,b=2600;if(drauf.length&&!drin(a))for(let i=0;i<12;i++){const m=Math.sqrt(a*b);drin(m)?b=m:a=m}else b=drauf.length?26:330;
 const q=DR.sperr,unter=d=>{DR.dist=d;const K=dKamera();return q&&drauf.some(f=>{const z=K.pr(f.x,f.y,Math.max(0,f.h-581));return z[0]>q[0]-14*s&&z[0]<q[2]+14*s&&z[1]<q[3]+12*s})};for(let i=0;i<14&&b<2600&&unter(b);i++)b*=1.07;   // keiner versteckt sich unter dem Umschalter
 DR.dist=al;return Math.max(26,b);
}
// Wer außerhalb ist, bekommt einen Pfeil am Rand, genau wie auf der flachen Karte
function dRand(g,K,L,BX){
 const s=DR.s,{W,H}=DR,m=20*s,P=[],F=[...DR.F.values()].filter(f=>{const q=L.find(q=>q.f===f);return !q||q.x<8||q.x>W-8||q.y<8||q.y>H-8});
 for(const f of F){
  const c=K.cam(f.x,f.y,Math.max(0,f.h-581)),z=K.pr(f.x,f.y,Math.max(0,f.h-581)),vorn=c[2]>K.nah,dx=vorn?z[0]-W/2:c[0]||.1,dy=vorn?z[1]-H/2:Math.abs(c[2])+K.nah,k=Math.min((W/2-m)/Math.abs(dx||1e-6),(H/2-m)/Math.abs(dy||1e-6));let x=W/2+dx*k,y=H/2+dy*k;
  const name=nName(f.p)+zusatz(f.p),re=x>W*.6;g.font=`600 ${15*s}px ${MASS.schrift}`;const lw=g.measureText(name).width+24*s,xa=re?x-lw:x-10*s,xb=re?x+10*s:x+lw;   // Pfeil samt Name weicht den Knöpfen aus
  for(const q of [DR.sperr,DR.sperr2])if(q&&xb>q[0]&&xa<q[2]&&y>q[1]-14*s&&y<q[3]+14*s)y=q[3]+16*s;
  {const y0=y,frei=y=>y>14*s&&y<H-14*s&&!P.some(o=>Math.abs(o.x-x)<90*s&&Math.abs(o.y-y)<24*s)&&![DR.sperr,DR.sperr2,...BX].some(q=>q&&xb>q[0]&&xa<q[2]&&y+9*s>q[1]&&y-11*s<q[3]);for(let i=0;i<40;i++){const v=y0+(i%2?1:-1)*Math.ceil(i/2)*13*s;if(frei(v)){y=v;break}}}   // nicht auf andere Pfeile und nicht auf die Schilder der Flieger
  P.push({x,y});g.save();g.translate(x,y);g.rotate(Math.atan2(dx,-dy));g.scale(s,s);g.beginPath();g.moveTo(0,-9);g.lineTo(7.5,6);g.lineTo(-7.5,6);g.closePath();g.fillStyle=DR.C[f.k];g.fill();g.lineWidth=1.4;g.lineJoin='round';g.strokeStyle=DR.C.ink;g.stroke();g.restore();
  dT(g,name,x+(re?-15:15)*s,y+5*s,15,{w:600,an:re?'right':'left'});L.push({f,x,y});
 }
}
let PROBE=null;
function dBild(t){
 DR.raf=0;const el=$('#nDrei');if(N.bild!=='3d'||!el.clientWidth)return;
 {const c=el.querySelector('canvas'),weg=x=>x&&x.isContextLost&&x.isContextLost();if(weg(c.getContext('2d'))){const n=c.cloneNode();c.replaceWith(n);DR.W=0}if(weg(DR.bg))DR.base=null;
  if(DR.base&&t-(DR.probe||0)>1000){DR.probe=t;const q=PROBE||(PROBE=document.createElement('canvas').getContext('2d',{willReadFrequently:true}));q.clearRect(0,0,1,1);q.drawImage(DR.base,4,4,1,1,0,0,1,1);if(!q.getImageData(0,0,1,1).data[3])DR.base=null}}   // das Handy hat das Kartenbild weggeräumt (es ist nie durchsichtig): neu anlegen
 const c=el.querySelector('canvas'),W=el.clientWidth,H=el.clientHeight,dpr=Math.min(2,devicePixelRatio||1);if(DR.W!==W||DR.H!==H||DR.dpr!==dpr){DR.W=W;DR.H=H;DR.dpr=dpr;c.width=W*dpr;c.height=H*dpr;DR.bk=''}
 DR.s=(N.form==='breit'?N.z:1)*(W<520?.86:1);if(t-DR.plan>1000||!DR.C){DR.plan=t;dFarben();dDaten()}for(const f of DR.F.values())dStand(f);
 {const q=$('.nart').getBoundingClientRect(),e=el.getBoundingClientRect();DR.sperr=[q.left-e.left-4,q.top-e.top-4,q.right-e.left+4,q.bottom-e.top+4];const m=$('.mctl').getBoundingClientRect();DR.sperr2=m.width?[m.left-e.left-4,m.top-e.top-4,m.right-e.left+4,m.bottom-e.top+4]:null}
 const g=c.getContext('2d'),dt=Math.min(.2,Math.max(0,(t-DR.last)/1000)),ein=RUHIG.matches||t-DR.last>5000?1:1-Math.exp(-dt/.8);DR.last=t;DR.dt=dt;g.setTransform(dpr,0,0,dpr,0,0);
 {const z=1/(1+Math.max(0,DR.F.size-4)*.12);DR.hk=DR.hk?DR.hk+(z-DR.hk)*ein:z}   // viele Flieger: flacher gezeichnet, dann bleibt es übersichtlich
 const r=dRichtung();if(!DR.hand&&r.l>.25){const z=Math.atan2(r.x,r.y)/R,d=((z-DR.az+540)%360)-180;DR.az+=d*ein;DR.ti+=(Math.min(56,36+Math.max(0,DR.F.size-3)*5)-DR.ti)*ein}
 if(!DR.hand||!DR.pass)DR.pass=dPassend();DR.max3=Math.max(1,DR.pass/7);const wd=DR.pass/DR.zo;DR.dist+=(wd-DR.dist)*(DR.hand?1:ein);   // erst die Richtung, dann der Abstand: so passt es gleich beim Öffnen
 const bk=[W,H,DR.s,DR.az.toFixed(1),DR.ti.toFixed(1),DR.dist.toFixed(DR.dist<60?1:0),DR.mx.toFixed(2),DR.my.toFixed(2),DR.C.land,!!KM,DR.F.size].join();
 if(bk!==DR.bk||!DR.base){DR.bk=bk;const b=DR.base||(DR.base=document.createElement('canvas'));b.width=W*dpr;b.height=H*dpr;const q=DR.bg=b.getContext('2d');q.setTransform(dpr,0,0,dpr,0,0);dBasis3(q)}
 g.fillStyle=DR.C.sea;g.fillRect(0,0,W,H);                               // immer zuerst wischen, damit nie zwei Bilder übereinander stehen
 g.drawImage(DR.base,0,0,W,H);d3D(g,RUHIG.matches?0:t);
 if(!DR.F.size)dT(g,'Gerade ist kein Flieger von oder nach Innsbruck in der Luft',W/2,H-18*DR.s,W<520?15:19,{an:'center',w:500});
 nMitte(DR.hand);
 if(!document.hidden&&!RUHIG.matches)setTimeout(()=>{if(!DR.raf)DR.raf=requestAnimationFrame(dBild)},DR.zieh?0:30);
}
function dZeigen(){                                                     // vom Zeichnen der Seite aufgerufen
 if(GEO&&(!KM||KM.apt!==apt.icao))buildKm();const el=$('#nDrei');if(!el.firstChild)el.innerHTML='<canvas role="img"></canvas>';
 const l='Blick von schräg oben'+[...DR.F.values()].map(f=>`. ${f.name} ${dWort(f)}`).join('');el.firstChild.setAttribute('aria-label',l);
 if(!DR.raf)DR.raf=requestAnimationFrame(dBild);
}
// Bedienung mit der Maus: drehen mit der linken Taste, verschieben mit der mittleren (oder Umschalt und links).
// Mit den Fingern wie bei Fotos: einer schiebt, zwei vergrößern und drehen, und was unter den Fingern liegt, bleibt unter den Fingern.
function greif(){if(!DR.hand){DR.hand=true;nMitte(true);if(DR.pass)DR.zo=DR.pass/DR.dist}}   // von der jetzigen Ansicht aus weiter, ohne Ruck
function dNaeher(f){greif();DR.zo=Math.max(.3,Math.min(DR.max3||8,DR.zo*f))}
function dZurueck(){DR.hand=false;DR.zo=1;DR.mx=DR.my=0;nMitte(false)}
{const el=$('#nDrei'),Z=new Map();let weit=0,ab=0,mi=null,schieb=false;
 const ort=e=>{const r=el.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top]},grenz=(v,g)=>Math.max(-g,Math.min(g,v));
 const rueck=(a,b)=>{                                                    // der Punkt unter dem Zeiger bleibt unter dem Zeiger
  greif();const K=dKamera(),o=Math.max(0,K.rand-Math.min(a[1],b[1])),p=K.boden(a[0],a[1]+o),q=K.boden(b[0],b[1]+o);mitte(p,q)};
 const mitte=(p,q)=>{DR.mx=grenz(DR.mx+p[0]-q[0],2200);DR.my=grenz(DR.my+p[1]-q[1],2200)};
 const zwei=(a,b,f,dw)=>{                                                // zwei Finger: Mitte a wandert nach b, Abstand mal f, gedreht um dw Grad
  greif();const K=dKamera(),o=Math.max(0,K.rand-Math.min(a[1],b[1])),p=K.boden(a[0],a[1]+o);
  DR.zo=Math.max(.3,Math.min(DR.max3||8,DR.zo*f));DR.dist=DR.pass/DR.zo;DR.az=(DR.az-dw+540)%360-180;mitte(p,dKamera().boden(b[0],b[1]+o))};
 let wk=0,dreh=0,spur=[],schw=0,mehr=false;const wi=(a,b)=>Math.atan2(b[1]-a[1],b[0]-a[0])/R,schwung=()=>{                 // nach dem Loslassen kurz weitergleiten
  const l=spur[spur.length-1],a=spur.find(q=>l&&l[2]-q[2]<90);spur=[];if(!l||!a||l[2]-a[2]<15||performance.now()-l[2]>60||RUHIG.matches)return;
  let x=(l[0]-a[0])/(l[2]-a[2]),y=(l[1]-a[1])/(l[2]-a[2]);const v=Math.hypot(x,y);if(v<.25)return;const g=Math.min(1,2/v);x*=g;y*=g;let t=performance.now();const nr=++schw;
  const z=()=>{if(nr!==schw||N.bild!=='3d')return;const n=performance.now(),d=Math.min(50,n-t);t=n;rueck([l[0],l[1]],[l[0]+x*d,l[1]+y*d]);const e=Math.exp(-d/220);x*=e;y*=e;if(Math.hypot(x,y)>.02)requestAnimationFrame(z)};requestAnimationFrame(z)};
 el.addEventListener('pointerdown',e=>{if(e.button>1)return;schw++;Z.set(e.pointerId,ort(e));if(Z.size===1){weit=0;mehr=false}else mehr=true;spur=[];mi=null;schieb=e.button===1||e.shiftKey||e.pointerType==='touch';el.setPointerCapture(e.pointerId);DR.zieh=true;if(schieb)el.style.cursor='grabbing';if(Z.size===2){const[a,b]=[...Z.values()];ab=Math.hypot(a[0]-b[0],a[1]-b[1]);mi=[(a[0]+b[0])/2,(a[1]+b[1])/2];wk=wi(a,b);dreh=0}});
 el.addEventListener('pointermove',e=>{const v=Z.get(e.pointerId),p=ort(e);if(!v){const hi=DR.hit.map(q=>[Math.hypot(q.x-p[0],q.y-p[1]),q.f.hex]).sort((a,b)=>a[0]-b[0])[0];DR.hov=hi&&hi[0]<24*DR.s?hi[1]:'';el.style.cursor=DR.hov?'pointer':'grab';return}const dx=p[0]-v[0],dy=p[1]-v[1];weit+=Math.abs(dx)+Math.abs(dy);Z.set(e.pointerId,p);if(weit<(e.pointerType==='touch'&&!mehr?9:5))return;
  if(Z.size===2){const[a,b]=[...Z.values()],n=Math.hypot(a[0]-b[0],a[1]-b[1]),m=[(a[0]+b[0])/2,(a[1]+b[1])/2],w=wi(a,b);let d=(w-wk+540)%360-180;wk=w;if(n<40)d=0;   // Finger dicht beisammen: Winkel ist nur Zittern
   if(Math.abs(dreh)<6){dreh+=d;d=Math.abs(dreh)<6?0:dreh-Math.sign(dreh)*6}                 // erst ab 6° dreht sich etwas, damit die Karte beim Vergrößern gerade bleibt
   if(mi&&ab)zwei(mi,m,n/ab,d);ab=n;mi=m}
  else if(schieb){rueck(v,p);if(e.pointerType==='touch'){spur.push([p[0],p[1],performance.now()]);if(spur.length>12)spur.shift()}}else{greif();DR.az-=dx*.25;DR.ti=Math.max(14,Math.min(82,DR.ti+dy*.2))}});
 const los=e=>{if(!Z.delete(e.pointerId))return;mi=null;ab=0;DR.zieh=Z.size>0;el.style.cursor='';if(Z.size)spur=[];else if(e.type==='pointerup'&&e.pointerType==='touch'&&!mehr)schwung();if(e.type==='pointerup'&&!mehr&&weit<(e.pointerType==='touch'?9:5)&&e.button!==1){const p=ort(e),q=DR.hit.map(q=>[Math.hypot(q.x-p[0],q.y-p[1]),q]).sort((a,b)=>a[0]-b[0])[0];if(q&&q[0]<28*DR.s)nKarte(q[1].f.p)}};
 el.addEventListener('pointerleave',()=>{DR.hov=''});el.addEventListener('pointerup',los);el.addEventListener('pointercancel',los);
 $('#nMap').addEventListener('mousedown',e=>{if(e.button===1)e.preventDefault()});   // mittlere Taste: kein Rollmodus des Browsers
 el.addEventListener('wheel',e=>{e.preventDefault();dNaeher(Math.exp(-e.deltaY*.0012))},{passive:false});
 el.addEventListener('dblclick',dZurueck);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)return;DR.base=null;DR.W=0;if(N.bild==='3d'&&!DR.raf)DR.raf=requestAnimationFrame(dBild)});   // zurück in der App: alles frisch zeichnen
}
