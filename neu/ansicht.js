// ================= Neue Ansicht (Testseite) =================
// Benutzt dieselben Daten und dieselbe Zuordnung wie die App, zeigt sie nur anders. Farbregel: Orange kommt, Blau geht.
const N={tab:'ci',radar:store.get('neuRadar','tal'),auf:null,frueher:false,html:{},mapInit:false};
st.rsrc='own';st.others=false;
const NCODE={amsterdam:'AMS',wien:'VIE','london lgw':'LGW','london gatwick':'LGW','london ltn':'LTN','london luton':'LTN','london stn':'STN','london stansted':'STN','london lcy':'LCY','london city':'LCY','london lhr':'LHR','london heathrow':'LHR',eindhoven:'EIN',rotterdam:'RTM',manchester:'MAN',bristol:'BRS',birmingham:'BHX',edinburgh:'EDI',newcastle:'NCL',leeds:'LBA',liverpool:'LPL',glasgow:'GLA',belfast:'BFS',hamburg:'HAM','düsseldorf':'DUS',frankfurt:'FRA',berlin:'BER','münchen':'MUC','köln':'CGN',hannover:'HAJ','brüssel':'BRU',antwerpen:'ANR',dublin:'DUB',kopenhagen:'CPH',billund:'BLL',helsinki:'HEL',stockholm:'ARN','göteborg':'GOT',oslo:'OSL',warschau:'WAW','tel aviv':'TLV','zürich':'ZRH',genf:'GVA',palma:'PMI',mallorca:'PMI',paris:'CDG'};
const nCode=p=>NCODE[String(p||'').toLowerCase().trim()]||null;
const nCodeHtml=p=>{const c=nCode(p);return c?`<b class="z">${c}</b>`:`<b class="z lang">${esc(p)}</b>`};
const nOrt=p=>String(p||'').replace(/\s+[A-Z]{3}$/,'');              // „London LGW“ → „London“
const NPL='M0 -10C1.4 -10 2 -8.4 2 -6.8L2 -2L10 2.8L10 5.2L2 2.9L1.6 7.4L4.4 9.4L4.4 10.8L0 9.8L-4.4 10.8L-4.4 9.4L-1.6 7.4L-2 2.9L-10 5.2L-10 2.8L-2 -2L-2 -6.8C-2 -8.4 -1.4 -10 0 -10Z';
const nIc=(k,w=22,style='')=>`<svg class="nic" aria-hidden="true" width="${w}" height="${w}" viewBox="-11 -11 22 22"${style?` style="${style}"`:''}><path d="${NPL}" transform="rotate(${k==='dep'?0:180}) scale(.92)" fill="${k==='still'?'var(--mute)':k==='dep'?'var(--dep)':'var(--arr)'}"/></svg>`;
const nAus=f=>/annul|gestrichen|cancel/i.test(f.info||'');
const nMin=m=>m<1?'jetzt':m<60?`${Math.round(m)} min`:`${Math.floor(Math.round(m)/60)}:${String(Math.round(m)%60).padStart(2,'0')} h`;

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
function nBei(la,lo){
 const near=(L,max)=>{let b=null,bd=max;for(const o of L){const d=dist(o[1],o[2],la,lo);if(d<bd){bd=d;b=o[0]}}return b};
 const d0=dist(apt.lat,apt.lon,la,lo);if(d0<5)return 'über Innsbruck';
 const t=nImTal(la,lo)&&near(NTAL,16);if(t)return 'bei '+t;
 const c=GEO&&near(GEO.cities.filter(c=>c[0]!=='Innsbruck').map(c=>[c[0].replace('Liège','Lüttich').replace('Nice','Nizza').replace('Pizen','Pilsen'),c[2],c[1]]),110);
 return c?'bei '+c:'unterwegs';
}
function nWo(p){
 if(p.ghost)return 'Signal weg seit '+hm(p.lastSeen||p.lostAt);
 if(p.ground)return p.d<8?'am Boden in Innsbruck':groundTxt(p).replace(/\s+[A-Z]{3}$/,'');
 return nBei(...livePos(p));
}
// Der Flieger zu einem Abflug: {t: Text, m: Minuten bis zur Landung, p: Flugzeug, still: noch kein Signal}
// Selbst beobachtete Landung – nur von heute: Gemerktes von gestern trägt dieselbe Flugnummer und Uhrzeit
const nGel=a=>{const L=LANDED[akey(a)];return L&&Math.abs(L.at-fTime(a))<3*3600e3&&L.at<=Date.now()?L:null};
function nAnk(a){
 if(!a)return null;
 const land=/gelandet\s*(\d{1,2}:\d{2})?/i.exec(a.info||''),p=a.p&&!a.p.ghost?a.p:null;
 if(p&&!p.ground&&p.d>5)return{t:nWo(p),m:arrEta(p),p};
 if(land||nGel(a))return{t:land&&land[1]?'da seit '+land[1]:'gelandet',da:true,p};
 if(p)return{t:p.d<8?'landet gerade':nWo(p),m:p.d<8?0:null,p};
 if(a.p)return{t:nWo(a.p),p:a.p,still:true};
 if(nAus(a))return{t:'kommt nicht, gestrichen',still:true};
 const s=partStart(a);if(s&&s.t<Date.now())return{t:'in '+nOrt(a.place)+' gestartet',m:(fTime(a)-Date.now())/60000,p:null};
 const e=Math.abs(fTime(a)-tOf(a.time))>60000;return{t:(e?'erwartet ':'geplant ')+hmMs(fTime(a)),still:true};
}
const nFrei=f=>/gestartet|abgeflogen/i.test(f.info||'');
const nSpaet=f=>!nFrei(f)&&fTime(f)-tOf(f.time)>5*60000&&/erwartet|verspätet|neue zeit|voraussichtlich/i.test(f.info||'')?hmMs(fTime(f)):null;

// ---------- Check-in ----------
function nSet(id,h){if(N.html[id]===h)return;N.html[id]=h;const e=$('#'+id),y=e.scrollTop;e.innerHTML=h;e.scrollTop=y}
function nKopf(){
 const B=data&&data.board,uhr=(()=>{if(!data)return '';const alt=Date.now()/1000-(B&&B.fetched||data.generated);return alt>1500&&!(new Date().getHours()<5)?'Stand '+hm(B&&B.fetched||data.generated):hmMs(Date.now())})();
 if(!B)return `<div class="nhero ruhig leer"><h1>Check-in</h1><p class="z">${loadErr?'Flugtafel nicht erreichbar':'Lade Flüge …'}</p></div>`;
 const L=deps().filter(f=>!nAus(f)).map(f=>({f,c:ciOf(f)})),off=L.filter(x=>x.c.s==='open'||x.c.s==='soon').sort((a,b)=>a.c.close-b.c.close),bald=L.filter(x=>x.c.s==='todo').sort((a,b)=>a.c.open-b.c.open);
 const x=off[0]||bald[0];
 if(!x){const z=Math.max(0,...L.map(x=>x.c.close));return `<div class="nhero ruhig leer"><div class="o"><h1>Check-in</h1><span>${uhr}</span></div><p class="z">Heute ist alles zu</p>${z?`<div>Letzter Schluss war ${hmMs(z)}</div>`:''}</div>`}
 const zu=!!off[0],m=Math.max(0,Math.ceil(((zu?x.c.close:x.c.open)-Date.now())/60000)),lang=m>99,a=PAIR.get(x.f),w=nAnk(a),sp=nSpaet(x.f);
 return `<div class="nhero${zu?'':' ruhig'}" data-kopf="${esc(fid(x.f))}"><div class="o"><h1>${zu?'Schließt als Nächstes':'Öffnet als Nächstes'}</h1><span>${uhr}</span></div>
<div class="m"><span class="n z${lang?' h':''}"><b>${lang?`${Math.floor(m/60)}:${String(m%60).padStart(2,'0')}`:m}</b><i>${lang?'h':'min'}</i></span><span class="c z">${nCodeHtml(x.f.place).replace(' class="z"','').replace('class="z lang"','class="lang"')}<span>${esc(x.f.flights[0])}</span></span></div>
<div class="u"><b>${zu?'bis '+hmMs(x.c.close):'ab '+hmMs(x.c.open)}</b><span>Abflug ${sp?sp+' statt ':''}${esc(x.f.time)}</span></div></div>`+
 (w?`<button class="nfl${w.still?' still':''}" data-flug="${esc(fid(a))}"><span>${nIc(w.still?'still':'arr')}Flieger ${esc(w.t)}</span><span>${w.m!=null?nMin(Math.max(0,w.m)):''}</span></button>`:'');
}
function nZeile(x){
 const {f,c}=x,id=fid(f),a=PAIR.get(f),w=nAnk(a),aus=nAus(f),s=aus||c.s==='done'?'zu':c.s==='todo'?'spaeter':'',sp=nSpaet(f);
 const l=f.info||'',weg=/(gestartet|abgeflogen)\s*(\d{1,2}:\d{2})?/i.exec(l.replace(/gestar tet/i,'gestartet'));
 const r=aus?['gestrichen','']:c.s==='done'?[weg?'weg':'zu',weg&&weg[2]?'seit '+weg[2]:'seit '+hmMs(c.close)]:c.s==='todo'?['ab '+hmMs(c.open),'bis '+hmMs(c.close)]:[nMin(Math.max(0,Math.ceil((c.close-Date.now())/60000))),'bis '+hmMs(c.close)];
 let h=`<button class="nz ${s}" data-auf="${esc(id)}" aria-expanded="${N.auf===id}">${nCodeHtml(f.place)}<span class="t"><b>${esc(f.flights[0])}</b>${sp?` ab ${sp}`:''}${s==='zu'?'':w?`<span class="w${w.still?' still':''}">${nIc(w.still?'still':'arr',18)}<span>${esc(w.t)}</span></span>`:''}</span><span class="r"><b class="z">${esc(r[0])}</b>${esc(r[1])}</span></button>`;
 if(N.auf===id){
  const i=shownInfo(f).t,al=f.airline||(RULES.airlines[airlineOf(f)]||{}).name||'';
  h+=`<div class="nde"><dl><dt>Nach</dt><dd>${esc(f.place)}${al?', '+esc(al):''}${f.type?', '+esc(f.type):''}</dd><dt>Annahme</dt><dd>${hmMs(c.open)} bis ${hmMs(c.close)}</dd><dt>Abflug</dt><dd>${esc(f.time)}${sp?`, jetzt ${sp}`:''}</dd>${i?`<dt>Tafel</dt><dd>${esc(i.replace(/gestar tet/i,'gestartet'))}</dd>`:''}${f.flights.length>1?`<dt>Auch</dt><dd>${esc(f.flights.slice(1).join(', '))}</dd>`:''}${a?`<dt>Flieger</dt><dd>${esc(a.flights[0])} aus ${esc(a.place)}, ${/gelandet/i.test(a.info||'')?esc(a.info):hmMs(fTime(a))}</dd>`:''}</dl>${(a&&a.p)||f.p?`<button class="nkn" data-flug="${esc(fid(f.p&&!f.p.ghost&&nFrei(f)?f:a&&a.p?a:f))}">Am Radar zeigen</button>`:''}</div>`;
 }
 return h;
}
function nListe(){
 if(!data||!data.board)return '';
 const L=deps().map(f=>({f,c:ciOf(f)})),zu=x=>nAus(x.f)||x.c.s==='done',off=L.filter(x=>!zu(x)).sort((a,b)=>(a.c.s==='todo')-(b.c.s==='todo')||(a.c.s==='todo'?a.c.open-b.c.open:a.c.close-b.c.close)),alt=L.filter(zu).sort((a,b)=>b.c.close-a.c.close);
 const k=off.findIndex(x=>!nAus(x.f)),erst=off.splice(k,k<0?0:1);
 return (erst[0]&&N.auf===fid(erst[0].f)?nZeile(erst[0]):'')+off.map(nZeile).join('')+(alt.length?`<button class="nmehr" data-n="frueher">${N.frueher?'Frühere ausblenden':alt.length===1?'1 früheren anzeigen':alt.length+' frühere anzeigen'}</button>${N.frueher?alt.map(nZeile).join(''):''}`:'');
}

// ---------- Radar: das Inntal von der Seite (links Westen, rechts Osten) ----------
function nTal(){
 const el=$('#nTal');const W=Math.round(el.clientWidth-(innerWidth>=900?56:0));if(W<200)return;
 const eng=W<600,H=250,fl=H-34,half=W/2-(eng?10:24),sp=64,ex=eng?.75:1,big=eng?1.9:2.2;
 const X=k=>W/2+Math.sign(k)*Math.min(half+30,(Math.abs(k)/sp)**ex*half),Y=m=>Math.max(26,fl-(Math.max(560,m)-560)/(4200-560)*(fl-36));
 let s=`<line x1="0" x2="${W}" y1="${fl}" y2="${fl}" stroke="var(--ink)" stroke-width="2"/>`;
 for(const n of W<350?['Imst','Telfs','Schwaz']:eng?['Imst','Telfs','Zirl','Hall','Schwaz','Kufstein']:['Landeck','Imst','Telfs','Zirl','Hall','Schwaz','Rattenberg','Kufstein']){
  const o=NTAL.find(o=>o[0]===n),x=X(nKmO(o[2])),w=n.length*7.6,[an,tx]=x-w/2<6?['start',6]:x+w/2>W-6?['end',W-6]:['middle',x];
  s+=`<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${fl}" y2="${fl+6}" stroke="var(--ink)" stroke-width="2"/><text x="${tx.toFixed(1)}" y="${fl+23}" text-anchor="${an}" font-size="15" fill="var(--ink)">${n}</text>`;
 }
 s+=`<rect x="${(W/2-22).toFixed(1)}" y="${fl}" width="44" height="25" fill="var(--ink)"/><text x="${W/2}" y="${fl+18}" text-anchor="middle" font-size="16" font-weight="700" fill="var(--bg)">INN</text>`;
 const P=[];
 for(const p of planes){
  const k=kindOf(p);if(k==='oth'||p.ghost||p.ground||p.alt==null)continue;
  const [la,lo]=livePos(p),m=nM(p.alt);if(!nImTal(la,lo,m))continue;
  const km0=nKmO(lo);P.push({p,k,km:km0,m,x:X(km0),y:Y(m)});
 }
 P.sort((a,b)=>(a.k==='dep')-(b.k==='dep')||Math.abs(a.km)-Math.abs(b.km));
 const ln=q=>'M'+q.map(([a,b])=>a.toFixed(1)+' '+b.toFixed(1)).join('L'),BX=P.map(q=>[q.x-20,q.y-17,q.x+20,q.y+17]).concat([[W/2-24,fl-2,W/2+24,fl+26]]);let out='';
 for(const q of P){
  const col=q.k==='arr'?'var(--arr)':'var(--dep)',tr=(TRAIL.get(q.p.hex)||[]).filter(t=>t[3]!=null&&t[3]>0&&nImTal(t[0],t[1],nM(t[3]))).map(t=>[nKmO(t[1]),nM(t[3])]);
  const pts=(q.k==='arr'?tr.filter(t=>Math.abs(t[0])>=Math.abs(q.km)-1).slice(-14):tr).map(([a,b])=>[X(a),Y(b)]);
  if(q.k==='dep')pts.unshift([W/2,fl]);
  if(pts.length)s+=`<path d="${ln([...pts,[q.x,q.y]])}" fill="none" stroke="${col}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round" opacity=".6"/>`;
  if(q.k==='arr')s+=`<path d="${ln(Array.from({length:21},(_,i)=>[X(q.km*(1-i/20)),Y(q.m+(581-q.m)*i/20)]))}" fill="none" stroke="${col}" stroke-width="2" stroke-dasharray="2 6" stroke-linecap="round"/>`;
  // Nase zeigt nach Osten oder Westen, je nach echtem Kurs; leicht geneigt beim Steigen und Sinken
  const ost=q.p.trk!=null?Math.sin(q.p.trk*R)>=0:(q.k==='arr')!==(q.km>0),nei=q.p.vr<-200?8:q.p.vr>200?-10:0;
  out+=`<g data-hex="${esc(q.p.hex)}" style="cursor:pointer"><path d="${NPL}" transform="translate(${q.x.toFixed(1)} ${q.y.toFixed(1)}) rotate(${ost?90+nei:-90-nei}) scale(${big})" fill="${col}" stroke="var(--bg)" stroke-width="1"/><circle cx="${q.x.toFixed(1)}" cy="${q.y.toFixed(1)}" r="24" fill="transparent"/></g>`;
  // Beschriftung dort, wo Platz ist – sonst bleibt sie weg, die Liste nennt ihn trotzdem
  const e=q.k==='arr'?arrEta(q.p):null,t=q.k==='arr'?(e==null?nBei(...livePos(q.p)):nMin(Math.max(0,e))):'weg',n=q.p.fl.flights[0],w=Math.max(t.length*(eng?11:12.5),n.length*8.4),d=q.km>=0?1:-1;
  const c=[[d,26],[-d,-20],[d,-20],[-d,26]].map(([sd,dy])=>{const x=q.x+24*sd,y=q.y+dy;return{x,y,an:sd>0?'start':'end',r:[sd>0?x:x-w,y-22,sd>0?x+w:x,y+22]}}).find(c=>c.r[0]>4&&c.r[2]<W-4&&c.r[1]>2&&c.r[3]<fl-1&&!BX.some(b=>!(c.r[2]<b[0]||c.r[0]>b[2]||c.r[3]<b[1]||c.r[1]>b[3])));
  if(c){BX.push(c.r);out+=`<text class="z" x="${c.x.toFixed(1)}" y="${c.y.toFixed(1)}" text-anchor="${c.an}" font-size="${eng?26:30}" font-weight="700" fill="var(--ink)" stroke="var(--bg)" stroke-width="4" paint-order="stroke">${esc(t)}</text><text x="${c.x.toFixed(1)}" y="${(c.y+18).toFixed(1)}" text-anchor="${c.an}" font-size="16" fill="var(--ink)" stroke="var(--bg)" stroke-width="4" paint-order="stroke">${esc(n)}</text>`}
 }
 if(!P.length)s+=`<text x="${W/2}" y="${fl/2+16}" text-anchor="middle" font-size="17" fill="var(--mute)">Gerade kein Flieger im Inntal</text>`;
 nSet('nTal',`<svg role="img" aria-label="Inntal von der Seite, links Westen, rechts Osten${P.map(q=>'. '+esc(q.p.fl.flights[0])+' '+esc(nBei(...livePos(q.p)))).join('')}" viewBox="0 0 ${W} ${H}">${s}${out}</svg>`);
}
function nRadarListe(){
 const b=data&&data.board;if(!b)return '';
 const now=Date.now(),A=(b.arrivals||[]).filter(a=>!nAus(a)).map(a=>({f:a,w:nAnk(a)})).filter(x=>!x.w.da||now-(/gelandet/i.test(x.f.info||'')?fTime(x.f):(nGel(x.f)||{at:0}).at)<10*60000)
  .map(x=>({...x,s:x.w.da?-1:x.w.m!=null?x.w.m:(fTime(x.f)-now)/60000})).filter(x=>x.s>-90).sort((a,b)=>a.s-b.s);
 const D=(b.departures||[]).filter(f=>f.p&&!f.p.ghost&&!f.p.ground&&nFrei(f));
 const z=(k,id,g,u,r,still)=>`<button class="nrz${still?' still':''}" data-flug="${esc(id)}">${nIc(still?'still':k,24)}<span><span class="g z">${esc(g)}</span><span class="k">${esc(u)}</span></span><span class="r z">${esc(r)}</span></button>`;
 const ra=A.map(({f,w})=>w.still&&!w.p?z('arr',fid(f),'aus '+nOrt(f.place),f.flights[0]+', '+w.t.replace(/ \d.*/,''),hmMs(fTime(f)),true):z('arr',fid(f),w.t,f.flights[0]+' aus '+nOrt(f.place),w.da?'':w.m!=null?nMin(Math.max(0,w.m)):hmMs(fTime(f))));
 const rd=D.map(f=>z('dep',fid(f),nWo(f.p),f.flights[0]+' nach '+nOrt(f.place),'weg'));
 const i=A.findIndex(x=>x.w.still&&!x.w.p);ra.splice(i<0?ra.length:i,0,...rd);
 return ra.length?ra.join(''):'<p class="nkeine">Heute kommt und geht nichts mehr.</p>';
}
// ---------- Computer: der ganze Tag ----------
function nTag(){
 const b=data&&data.board;if(!b||innerWidth<900)return '';
 const L=deps().map(f=>({f,c:ciOf(f),a:PAIR.get(f)})),mit=new Set(L.map(x=>x.a).filter(Boolean)),A=(b.arrivals||[]).filter(a=>!mit.has(a)).map(a=>({a}));
 const R0=[...L,...A].sort((x,y)=>(x.c?x.c.open:tOf(x.a.time))-(y.c?y.c.open:tOf(y.a.time)));if(!R0.length)return '';
 const T=[];for(const x of R0){if(x.c)T.push(x.c.open,x.c.close,fTime(x.f));if(x.a)T.push(fTime(x.a))}
 const h=3600e3,t0=Math.min(...T)-20*60000,t1=Math.max(...T)+30*60000,P=t=>(t-t0)/(t1-t0)*100,now=Date.now(),da=now>t0&&now<t1;
 let std='';for(let t=Math.ceil(t0/h)*h;t<t1;t+=h)if(!da||Math.abs(P(t)-P(now))>3.6)std+=`<span style="left:${P(t).toFixed(2)}%">${+hmMs(t).slice(0,2)}</span>`;
 const ic=(t,k)=>nIc(k,18,`left:calc(${P(t).toFixed(2)}% - 9px)`);
 const z=R0.map(({f,c,a})=>{const g=f||a,s=!c?'zu':nAus(f)||c.s==='done'?'zu':c.s==='todo'?'spaeter':'offen';
  return `<button class="ntr${s==='zu'?' zu':''}" data-flug="${esc(fid(f&&f.p&&nFrei(f)?f:a||f))}" title="${esc(c?`${f.flights[0]} nach ${f.place}: Annahme ${hmMs(c.open)} bis ${hmMs(c.close)}, Abflug ${hmMs(fTime(f))}`:`${a.flights[0]} aus ${a.place}: ${hmMs(fTime(a))}`)}"><span class="f"><b class="z">${esc(nCode(g.place)||g.place.slice(0,3).toUpperCase())}</b><span>${esc(g.flights[0])}</span></span><span class="b">${c?`<em class="${s}" style="left:${P(c.open).toFixed(2)}%;width:${(P(c.close)-P(c.open)).toFixed(2)}%"></em>`:''}${a?ic(fTime(a),'arr'):''}${f&&!nAus(f)?ic(fTime(f),'dep'):''}</span></button>`}).join('');
 return `<div class="kopf"><h2 class="z">Der ganze Tag</h2><span class="leg">${nIc('arr',20)}landet</span><span class="leg"><i></i>Annahme</span><span class="leg">${nIc('dep',20)}fliegt ab</span></div><div class="ntr st"><span></span><span class="b">${std}${da?`<span class="j" style="left:${P(now).toFixed(2)}%">${hmMs(now)}</span>`:''}</span></div><div class="ntk">${da?`<div class="ntr" style="position:absolute;inset:0;pointer-events:none"><span></span><span class="b"><i class="jl" style="left:${P(now).toFixed(2)}%"></i></span></div>`:''}<div style="position:relative">${z}</div></div>`;
}
// ---------- Zeichnen und Bedienen ----------
function nZeichne(){
 const n=$('#neu'),breit=innerWidth>=900;
 n.classList.toggle('ra',N.tab==='ra');$('#nRa').classList.toggle('karte',N.radar==='karte');
 document.querySelectorAll('.nnav button').forEach(b=>b.dataset.n===N.tab?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));
 document.querySelectorAll('.numsch button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.n===N.radar)));
 if(breit||N.tab==='ci'){nSet('nKopf',nKopf());nSet('nListe',nListe())}
 if(breit||N.tab==='ra'){
  if(N.radar==='tal'){if(data)nTal();nSet('nRl',nRadarListe())}
  else{if(!N.mapInit&&$('#scopeBox').clientWidth){N.mapInit=true;VW_init=true;setRange(st.range||100)}renderScope()}
  if(breit)nSet('nTa',nTag());
 }
}
function render(){
 document.body.className='neu';
 nZeichne();renderRadarSide();updateStatus();ntCheck();
}
function nZeige(id){                                   // Flug am Radar zeigen: im Tal in der Inntal-Ansicht, sonst auf der Karte mit ganzer Strecke
 const f=findFlight(id),p=f&&f.p;N.tab='ra';
 if(p&&!p.ground&&!p.ghost&&N.radar==='tal'&&nImTal(p.lat,p.lon,nM(p.alt))){render();$('#nRa').scrollTop=0;return}
 if(!p){if(N.radar==='karte'){st.sel=null;st.selF=null}render();return}
 nKarte(p);
}
function nKarte(p){N.tab='ra';N.radar='karte';st.sel=p.hex;st.selF=p.fl?fid(p.fl):null;MINI=innerWidth<900?p.hex:null;render();requestAnimationFrame(()=>{fitTrack(p)})}
$('#nKa').appendChild($('#scopeBox'));$('#nWarn').appendChild($('#staleBoard'));
$('#nFuss').innerHTML='Testseite, Daten wie in der bisherigen Ansicht. '+(document.querySelector('footer.credits')?document.querySelector('footer.credits').innerHTML.replace(/ id="[^"]*"/g,'').replace(/<details[\s\S]*<\/details>/,''):'');
$('#neu').addEventListener('click',e=>{
 const h=e.target.closest('#nTal [data-hex]');if(h){const p=planes.find(x=>x.hex===h.dataset.hex);if(p)nKarte(p);return}
 const f=e.target.closest('[data-flug]');if(f){nZeige(f.dataset.flug);return}
 const a=e.target.closest('[data-auf]');if(a){N.auf=N.auf===a.dataset.auf?null:a.dataset.auf;render();return}
 const k=e.target.closest('[data-kopf]');if(k){N.auf=N.auf===k.dataset.kopf?null:k.dataset.kopf;render();return}
 const b=e.target.closest('[data-n]');if(!b)return;const n=b.dataset.n;
 if(n==='ci'||n==='ra'){N.tab=n;render()}
 else if(n==='tal'||n==='karte'){N.radar=n;store.set('neuRadar',n);if(n==='tal'){st.sel=null;st.selF=null}render()}
 else if(n==='frueher'){N.frueher=!N.frueher;render()}
 else if(n==='zeiten')openSettings();
 else if(n==='quellen')setTimeout(()=>{const x=$('#srcInfo');x.classList.add('on');srcInfo()},0);
});
document.addEventListener('click',e=>{if(e.target.closest('#rclose'))setTimeout(nZeichne,0)});
setInterval(()=>{if(!document.hidden)nZeichne()},2000);
