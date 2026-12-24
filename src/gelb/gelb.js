// ================= Gelbe Ansicht: jeder Check-in ist ein Kofferanhänger =================
// Gelb = offen, Schwarz = schließt gleich, Weiß = kommt noch. Das Loch im Anhänger ist gefüllt, sobald der Flieger da ist. Rot steht nur, wenn etwas nicht nach Plan läuft.
// Daten, Zeiten, Karte und Inntal sind dieselben wie im Original (kern.js, radar.js, logik.js), hier steht nur, wie es aussieht.
const TAFEL=/[?&](tag|tafel)\b/.test(location.search);
const N={form:'schmal',z:1,html:{},pfad:'gelb/',tab:TAFEL?'ci':'alles',radar:store.get('gelbRadar','auto'),karte:store.get('gelbKarte','2d'),bild:'2d',sicht:'2d',tipp:0,mehr:null,fr:{ci:false,arr:false,dep:false},mapInit:false,wetter:null,anp:false,tafel:TAFEL,beide:false,radH:0,talH:0,talBis:0,thema:store.get('neuThema','auto'),wach:store.get('neuWach',false)};
Object.assign(MASS,{lab:8.6,schrift:'B612,Verdana,sans-serif',schmal:'B612,Verdana,sans-serif'});
const GLEICH=10;                                                        // so viele Minuten vorher gilt „schließt gleich“ und „öffnet gleich“
const KNAPP=30;                                                         // ab so vielen Minuten vor Schluss steht die Restzeit dabei
const GFL=`<svg viewBox="-7 -7 14 14" aria-hidden="true"><path d="${PLANE}" transform="rotate(180)" fill="currentColor"/></svg>`;
const GAB=GFL.replace('rotate(180)','rotate(0)');                          // Nase nach oben: fliegt ab, nach unten: kommt
const gNr=f=>String(f.flights[0]||'').replace(/\s0+(?=\d)/,' ');        // „OS 0677“ → „OS 677“, wie am Kofferanhänger
// Am Radar steht bei Ankünften, wie lange es noch dauert, bei Abflügen die Flugnummer
const nName=p=>{if(!p.fl)return pName(p);const o=nKurz(p.fl.place),e=p.fl.kind==='arr'&&!p.ground?nEta(p):null;return gKreist(p)?o+' kreist':e!=null?`${o} ${nMin(e)}`:`${o} ${gNr(p.fl)}`};
const nSperr=(k='.nart')=>{const n=$(k);if(!n||!n.offsetWidth)return null;const q=n.getBoundingClientRect(),e=KARTE.getBoundingClientRect(),z=MASS.k;return q.bottom<=e.top||q.top>=e.bottom?null:[Math.max(10,(q.left-e.left)/z-4),(q.top-e.top)/z-4,(q.right-e.left)/z+4,(q.bottom-e.top)/z+4]};   // Platz der Knöpfe auf der Karte

// ---------- Schlechtes Wetter: kreist er, ist er durchgestartet? ----------
// Zählt zusammen, wie weit sich der Kurs in eine Richtung gedreht hat. Eine volle Runde macht im normalen Anflug niemand, nahe am Flughafen zählt es deshalb nicht.
// Rückgabe: seit wann er kreist (ms), sonst 0
function gKreist(p){
 if(!data||!p||p.ground||p.ghost||p.d<18||p.d>250||!p.fl||p.fl.kind!=='arr')return 0;
 const S=(TRAIL.get(p.hex)||[]).filter(q=>data.generated*1000-q[2]<40*60000),W=[];let alt=null,sum=0,l=S[0];
 for(const q of S.slice(1)){if(dist(l[0],l[1],q[0],q[1])<.7)continue;const b=bearing(l[0],l[1],q[0],q[1]);if(alt!=null)sum+=(b-alt+540)%360-180;alt=b;l=q;W.push([q[2],sum])}
 if(W.length<6)return 0;const [t1,e]=W[W.length-1],vor=W.filter(w=>t1-w[0]<=4*60000)[0],r=Math.sign(e-vor[1]);
 if(Math.abs(e-vor[1])<100)return 0;                                     // dreht gerade nicht mehr: er ist wieder auf dem Weg
 let von=0;for(let i=W.length-1;i>=0;i--){const d=(e-W[i][1])*r;if(d<-60)break;if(d>=330)von=W[i][0];if(von&&i&&(W[i][1]-W[i-1][1])*r<2&&(e-W[i-1][1])*r<=d)break}
 return von;
}
function gDurch(p){                                                     // war schon tief vor der Bahn und steigt wieder
 if(!data||!p||p.ground||p.ghost||!p.fl||p.fl.kind!=='arr'||p.alt==null||p.d>70)return false;
 const S=(TRAIL.get(p.hex)||[]).filter(q=>q[3]>0&&data.generated*1000-q[2]<15*60000&&dist(q[0],q[1],apt.lat,apt.lon)<12),t=S.length?Math.min(...S.map(q=>nM(q[3]))):1e9;
 return t<1500&&nM(p.alt)>t+500;
}
// Was der Flieger gerade macht, wenn es zählt: {t: Text, rot}
function gLage(a){
 const p=nP(a);if(!p)return null;if(gKreist(p)){const o=nBei(...livePos(p));return{t:'kreist'+(o==='unterwegs'?'':' '+o),rot:true}}
 if(gDurch(p))return{t:'durchgestartet',rot:true};const w=nPhase(a);return w&&!w.da?{t:w.t,rot:false}:null;
}
// Der eine Satz unter dem Check-in: {t: Text, k: kurz, rot, da: Flieger ist da}
function gKomm({f,a}){
 const w=nAnk(a),da=!!(w&&w.da),spaet=fTime(f)-tOf(f.time)>=15*60000;
 if(nAus(f))return{t:'gestrichen',rot:true,da};
 const m=nSpaet(f)||w&&w.spaet?'verspätet':'';
 if(nNeu(f)&&(spaet||nSpaet(f)))return{t:'Abflug '+hmMs(fTime(f)),h:GAB+nAltNeu(f.time,hmMs(fTime(f))),m,rot:true,da};
 if(nSpaet(f))return{t:m,rot:true,da};
 if(!w)return{t:'',da};if(w.aus)return{t:'Flieger fehlt',rot:true,da};if(da)return{t:'da seit '+hmMs(w.zeit),k:'da '+hmMs(w.zeit),da};          // mit Uhrzeit: sind mehrere da, sieht man, wer zuerst gekommen ist und zuerst ausgeladen wird

 const l=gLage(a);if(l&&l.rot)return{t:l.t.startsWith('kreist')?'Flieger kreist':'durchgestartet',k:l.t.startsWith('kreist')?'kreist':'startet durch',rot:true,da};
 if(w.spaet)return{t:'Flieger '+hmMs(w.zeit),h:GFL+nAltNeu(a.time,hmMs(w.zeit)),m,rot:true,da};
 if(l&&l.t==='im Landeanflug')return{t:l.t,k:'landet',da};
 return{t:w.t,k:/^landet \d/.test(w.t)?GFL+hmMs(w.zeit):'',rot:nEng(f,w),da};
}

// ---------- Jetzt am Band ----------
// Handy und Computer sehen gleich aus. Hat der Computer Platz und die Liste ist lang, steht sie in zwei oder drei Spalten, von oben nach unten gelesen
const gLi=(L,alt)=>{const c=N.form==='schmal'||N.tab==='alles'||N.tab==='radar'||L.length<11?1:L.length<27||innerWidth/N.z<1400?2:3;return `<ul class="li${alt?' alt':''}${c>1?'':' eins'}"${c>1?` style="grid-template-rows:repeat(${Math.ceil(L.length/c)},auto);grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);column-gap:16px"`:''}>${L.join('')}</ul>`};
// Balken: wird voller, bis der Check-in schließt, in der letzten halben Stunde steht daneben klein, wie viele Minuten es noch sind. Beim weißen Anhänger steht dort, wann er öffnet
const gBalken=c=>`<span class="bk"><i aria-hidden="true"><i style="width:${Math.round(parseFloat(nVollP(c)))}%"></i></i>${nBis(c.close)<=KNAPP?nMin(nBis(c.close)):''}</span>`,gOeff=c=>`<span class="bk">${nBis(c.open)>0?'in '+nMin(nBis(c.open)):'öffnet jetzt'}</span>`;
function gAnh(x,art,gr){
 const {f,c}=x,dicht=gr==='dicht',k=art==='eben'?{t:'seit '+hmMs(c.close),da:gKomm(x).da}:gKomm(x),u=art==='eben'?'fertig':art==='gleich'||art==='offen'?(dicht?'':'bis ')+hmMs(c.close):'ab '+hmMs(c.open);
 return `<li><button class="anh ${art}" data-mehr="${esc(fid(f))}"><i class="loch${k.da?' da':''}">${k.da?GFL:''}</i><b class="o">${esc(nKurz(f.place))}</b><span class="n">${esc(gNr(f))}</span><b class="u">${u}</b>${k.m&&gr==='gross'?`<span class="k rot">${k.m}</span>`:''}<span class="k${k.rot?' rot':''}">${dicht&&k.k||k.h||esc(k.t)}</span>${art==='offen'||art==='gleich'?gBalken(c):art==='bald'?gOeff(c):''}</button></li>`;
}
const gZeile=(z,f,o={})=>`<li><button class="zl${o.kl?' '+o.kl:''}" data-mehr="${esc(fid(f))}"><b${o.durch?' class="durch"':o.neu?' class="rot"':''}>${z}</b><b class="o${nAus(f)?' durch':''}">${esc(nKurz(f.place))}</b><span class="n">${esc(gNr(f))}</span><span class="s">${o.t?`<span${o.rot?' class="rot"':''}>${o.h||esc(o.t)}</span>`:''}${o.u?`<small${o.urot?' class="rot"':''}>${esc(o.u)}</small>`:''}</span></button></li>`;
// Wie viel wann los ist, als Welle: links steht, wie viele Check-ins gleichzeitig offen sind. Grau = vorbei, Weiß = kommt noch, im gelben Punkt steht, wie viele es jetzt sind
function gWelle(L,W){
 const S=nStufen(L),now=Date.now(),M=60000;if(S.length<3||S[S.length-1].b<=now)return '';
 const t0=S[0].a-15*M,t1=S[S.length-1].b+15*M,h=3600e3,x=t=>(t-t0)/(t1-t0)*100,je=(W-50)*h/(t1-t0)<24?2:1,jetzt=S.find(s=>s.a<=now&&s.b>now);
 // Die Welle schwingt weich von der Mitte einer Stufe zur nächsten und ist über ein paar Minuten geglättet, bleibt aber bei der echten Zahl
 const K=[[t0,0],...S.flatMap(s=>s.b-s.a>50*M?[[s.a+22*M,s.n],[s.b-22*M,s.n]]:[[(s.a+s.b)/2,s.n]]),[t1,0]],roh=t=>{const i=Math.max(1,K.findIndex(k=>k[0]>=t)),[a,v]=K[i-1],[b,w]=K[i],u=Math.max(0,Math.min(1,(t-a)/(b-a)));return v+(w-v)*u*u*(3-2*u)},G=[-12,-9,-6,-3,0,3,6,9,12].map(d=>[d*M,Math.exp(-d*d/50)]),sum=G.reduce((a,g)=>a+g[1],0),hoch=t=>G.reduce((a,[d,g])=>a+g*roh(Math.max(t0,Math.min(t1,t+d))),0)/sum;
 const max=Math.max(3,...S.map(s=>s.n)),y=v=>100-v/max*92,P=[];for(let t=t0;t<=t1;t+=2*M)P.push(`${x(t).toFixed(2)} ${y(hoch(t)).toFixed(1)}`);
 const d='M0 100L'+P.join('L')+'L100 100Z',j=Math.max(0,Math.min(100,x(now)));let std='',zahl='';
 for(let t=Math.ceil(t0/h)*h;t<=t1;t+=je*h)if(x(t)>2&&x(t)<98)std+=`<span style="left:${x(t).toFixed(2)}%">${+hmMs(t).slice(0,2)}</span>`;
 for(let v=max<6?1:2;v<=max;v+=max<6?1:2)zahl+=`<b style="top:${y(v).toFixed(1)}%">${v}</b>`;
 return `<h2>So viel ist los <small>Check-ins gleichzeitig offen</small></h2><div class="welle" role="img" aria-label="Jetzt ${jetzt?jetzt.n:0} Check-ins offen, heute höchstens ${max} gleichzeitig"><div class="st">${zahl}<svg viewBox="0 0 100 100" preserveAspectRatio="none"><clipPath id="vorbei"><rect width="${j.toFixed(2)}" height="100"/></clipPath><path d="${d}"/><path class="alt" d="${d}" clip-path="url(#vorbei)"/></svg>${now>t0?`<i style="left:${j.toFixed(2)}%;top:${y(hoch(now)).toFixed(1)}%">${jetzt?jetzt.n:0}</i>`:''}</div><div class="std">${std}</div></div>`;
}
function gBand(){
 const B=data&&data.board;if(!B)return `<div class="leer"><p>${loadErr?'Die Flugtafel ist gerade nicht erreichbar.':'Lade Flüge …'}</p></div>`;
 if(nGestern())return '<div class="leer"><p>Der Plan für heute kommt gleich.</p><p class="kl">Die Flugtafel ist noch von gestern.</p></div>';
 const {L,off,bald,eben}=nStand(),now=Date.now(),erst=bald[0],weiss=bald.filter(x=>nBis(x.c.open)<=GLEICH||!off.length&&x.c.open-erst.c.open<=GLEICH*60000);
 const Z=[...eben.map(x=>[x,'eben']),...off.map(x=>[x,nBis(x.c.close)<=GLEICH?'gleich':'offen']),...weiss.map(x=>[x,'bald'])],schmal=N.form==='schmal',el=$('#band'),W=el.clientWidth-(schmal?28:32),sp=schmal?Math.max(2,Math.floor(W/178)):N.tab==='alles'?3:Math.max(3,Math.floor(W/215));
 const platz=(schmal?innerHeight-64-60-96:(N.tab==='alles'?el.clientHeight:innerHeight/N.z/1.25-56)-56-190)/Math.max(1,Math.ceil(Z.length/sp))-9,art=platz>=150&&(schmal||Z.length<=6)?'gross':platz>=122?'mittel':'dicht';
 let h='';if(!schmal)h+=`<h2 class="gr">${off.length?'Jetzt am Band':'Check-in'}</h2>`;
 if(!off.length)h+=`<div class="leer"><p>${erst?'Gerade ist nichts offen.':L.length?'Für heute ist alles fertig.':'Heute ist kein Check-in.'}</p>${erst?`<p class="kl">Um <b>${hmMs(erst.c.open)}</b> geht es weiter, in ${nMin((erst.c.open-now)/60000)}.</p>`:L.length?`<p class="kl">Letztes Gepäck war um <b>${hmMs(Math.max(...L.filter(x=>!nAus(x.f)).map(x=>x.c.close)))}</b>.</p>`:''}</div>`;
 if(Z.length)h+=`<ul class="gitter ${art}" style="grid-template-columns:repeat(${sp},minmax(0,1fr))">${Z.map(([x,a])=>gAnh(x,a,art)).join('')}</ul>`;
 const danach=L.filter(x=>!weiss.includes(x)&&(bald.includes(x)||nAus(x.f)&&x.c.close>now)).sort((a,b)=>a.c.open-b.c.open||a.c.close-b.c.close);
 const pause=nLuecken(L).filter(g=>g[0]>now);                             // dazwischen, wann nichts offen ist
 if(danach.length)h+=`<h2>Öffnet danach</h2>`+gLi(danach.flatMap(x=>{const k=gKomm(x),i=pause.findIndex(g=>g[1]===x.c.open&&!nAus(x.f)),g=i<0?null:pause.splice(i,1)[0];return [...(g?[`<li class="pause"><span>${hmMs(g[0])} bis ${hmMs(g[1])} nichts offen</span><b>${nMin((g[1]-g[0])/60000)}</b></li>`]:[]),gZeile(hmMs(x.c.open),x.f,k.rot&&!nEng(x.f,nAnk(x.a))||k.da?k:{})]}));
 else if(off.length&&!bald.length)h+=`<p class="ende">Danach kommt heute nichts mehr.<br>Letztes Gepäck um <b>${hmMs(Math.max(...off.map(x=>x.c.close)))}</b>.</p>`;
 const fertig=L.filter(x=>nZu(x)&&!nAus(x.f)&&!eben.includes(x)).sort((a,b)=>b.c.close-a.c.close),n=schmal?(W<340?4:5):8;
 if(fertig.length)h+=`<button class="fertig" data-fr="ci" aria-expanded="${N.fr.ci}"><b>Fertig</b> <span>${N.fr.ci?'ausblenden':fertig.slice(0,n).map(x=>esc(nKurz(x.f.place))).join(', ')+(fertig.length>n?` und ${fertig.length-n} weitere`:'')}</span></button>`+(N.fr.ci?gLi(fertig.map(x=>gZeile(hmMs(x.c.close),x.f,{t:(nFrei(x.f)?'weg ':'fliegt ')+hmMs(fTime(x.f)),kl:'alt'})),true):'');
 return h+gWelle(L,W);
}

// ---------- Spalten für den großen Schirm: so viele, dass die Schrift am größten wird. 1 em = 10 px bei normaler Größe ----------
function gSpalten(el,L,o){                                               // o = {b: Breite einer Zeile in em, h: Höhe in em, kopf: Zeile darüber, z: Zeile → HTML}
 const W=el.clientWidth-56,H=el.clientHeight-(o.oben||0)-20,n=Math.max(1,L.length),kh=o.kopf?3.2:0;
 const [em,sp]=[1,2,3,4].map(c=>[Math.min(H/(Math.ceil(n/c)*(o.h+.3)+kh),(W-(c-1)*24)/c/o.b,19*N.z),c]).sort((p,q)=>q[0]-p[0]||p[1]-q[1])[0],je=Math.ceil(n/sp),ho=Math.min(H/em/je-kh/je-.3,o.h*1.25);
 const T=Array.from({length:sp},(_,i)=>L.slice(i*je,(i+1)*je)).filter(t=>t.length);
 return `<div class="sp" style="font-size:${em.toFixed(2)}px;--ho:${ho.toFixed(2)}em;grid-template-columns:repeat(${T.length},minmax(0,1fr))">${T.map(t=>`<div>${o.kopf||''}<ul>${t.map(o.z).join('')}</ul></div>`).join('')}</div>`;
}
// Der ganze Tag: jeder Check-in bleibt den ganzen Tag an seinem Platz (sortiert nach dem Öffnen), nur die Farbe ändert sich
function gTag(){
 if(!data||!data.board||nGestern())return gBand();
 const now=Date.now(),L=nStand().L.sort((x,y)=>x.c.open-y.c.open||x.c.close-y.c.close||x.c.std-y.c.std),auf=L.filter(x=>!nAus(x.f)&&x.c.open<=now&&x.c.close>now).length;if(!L.length)return gBand();
 return `<div class="leg"><h2>Alle Check-ins heute</h2><span><i class="offen"></i>${auf} offen</span><span><i class="gleich"></i>schließt gleich</span><span><i class="bald"></i>kommt noch</span></div>`+gSpalten($('#tag'),L,{b:60,h:4.9,oben:52*N.z,kopf:'<p class="tl"><span>Flug</span><span></span><span>ab</span><span>bis</span><span>Flieger</span></p>',z:x=>{
  const {f,c}=x,aus=nAus(f),zu=c.close<=now,of=!aus&&!zu&&c.open<=now,k=gKomm(x),kl=aus?'aus':zu?'zu':of?nBis(c.close)<=GLEICH?'gleich':'offen':'bald';
  return `<li><button class="tl ${kl}" data-mehr="${esc(fid(f))}"><b class="o">${esc(nKurz(f.place))}</b><span class="n">${esc(gNr(f))}</span><span>${hmMs(c.open)}</span><b class="b">${hmMs(c.close)}</b><span class="k${k.rot&&!zu?' rot':''}">${zu&&!aus?'fertig':k.h||esc(k.t)}</span></button></li>`}});
}

// ---------- Ankünfte und Abflüge: rechts die Meldung genau wie auf der Tafel des Flughafens ----------
function gFluege(kind){
 const now=Date.now(),b=data.board;return (kind==='arr'?b.arrivals:b.departures).map(f=>{
  const T=nMeld(f),aus=nAus(f),t=tOf(f.time),spaet=/versp|delay|umgeleitet|divert/i.test(T);
  if(kind==='arr'){const w=nAnk(f),l=w.da||aus?null:gLage(f);return{f,t,alt:w.da&&now-w.zeit>10*60000||aus&&t<now,o:{t:T||(w.da?w.t:/^landet \d/.test(w.t)&&Math.abs(w.zeit-t)>=5*60000?w.t:''),rot:aus||spaet&&!w.da,durch:aus,u:l?l.t:'',urot:!!(l&&l.rot),kl:l&&l.t==='im Landeanflug'||w.t==='landet gerade'?'jetzt':''}}}
  const weg=nFrei(f),l=weg&&nPhase(f);
  return{f,t,alt:weg&&now-fTime(f)>10*60000||aus&&t<now,o:{t:T||(weg?'gestartet':''),rot:aus||spaet&&!weg,durch:aus,u:l?l.t:''}};   // nur der Abflug: der Check-in steht beim Check-in
 }).sort((x,y)=>x.t-y.t);
}
function gTafel(kind){
 const wort=kind==='arr'?'Ankünfte':'Abflüge';if(!data||!data.board)return `<div class="leer"><p>${loadErr?'Die Flugtafel ist gerade nicht erreichbar.':'Lade Flüge …'}</p></div>`;
 const X=gFluege(kind),stand=`Meldungen vom Flughafen, Stand ${hm(data.board.fetched||data.generated)}`,z=x=>gZeile(nZeitT(x.f),x.f,{...x.o,neu:nSpaet(x.f)&&nNeu(x.f)&&!x.alt&&!nAus(x.f),kl:x.alt?'alt':x.o.kl});
 if(TAFEL&&N.form!=='schmal'&&N.tab===kind)return `<div class="leg"><h2>${wort} heute</h2><span>${stand}</span></div>`+gSpalten($('#'+kind),X,{b:46,h:4.6,oben:52*N.z,z});
 const A=X.filter(x=>x.alt),R=X.filter(x=>!x.alt);
 return `<div class="tkopf">`+(N.form==='schmal'?'':`<h2 class="gr">${wort}</h2>`)+(A.length?`<button class="fertig" data-fr="${kind}" aria-expanded="${N.fr[kind]}"><span>${N.fr[kind]?'Frühere ausblenden':A.length===1?'1 früheren anzeigen':A.length+' frühere anzeigen'}</span></button>`:'')+`</div>${gLi([...(N.fr[kind]?A:[]),...R].map(z))}${R.length?'':'<p class="ende">Heute keine mehr.</p>'}<p class="stand">${stand}</p>`;
}

// ---------- Radar: Inntal, flache Karte, 3D ----------
function gSicht(){
 if(st.sel&&planes.some(p=>p.hex===st.sel))return '2d';if(T.demo)return 'tal';if(N.radar!=='auto')return N.radar;
 if(planes.some(gKreist))return N.karte;                                // wer kreist, ist im Inntal nicht zu sehen
 if(Date.now()-N.tipp<60000)return N.sicht;return nTalAktiv()?'tal':N.karte;
}
function gTalKopf(){                                                    // groß: wann der Nächste landet
 const L=tJetzt();if(L.length>1)return N.form==='schmal'?'':'<i></i>';  // bei mehreren steht alles auf dem Schild am Flieger, eine große Zahl darüber wäre zweideutig
 const q=L.find(q=>q.k==='arr'&&q.boden&&Date.now()-q.zeit<30000)||L.filter(q=>q.k==='arr'&&!q.boden&&q.eta!=null).sort((a,b)=>a.eta-b.eta)[0]||L.find(q=>q.k==='arr')||L[0];if(!q)return '';
 const [o,...n]=q.name.split(' '),f=T.F.get(q.hex),r=q.eta==null?null:f&&f.lz?Math.max(0,(f.lz-Date.now())/1000):q.eta*60,nr=n.join(' ').replace(/\s0+(?=\d)/,' '),wo=q.p&&!q.boden?nBei(...livePos(q.p)):'';
 const g=q.p&&gDurch(q.p)?'Startet durch':q.k==='dep'?(q.boden?tRollt(q.gs):'Gestartet'):q.boden?'Gelandet':r==null?'Kommt':tRest(r).replace(/ (min|h)$/,'<small>$1</small>').replace('jetzt','')||'Landet';
 return `<h2 class="${/^\d/.test(g)?'zahl':g.length>10?'lang':''}">${g}</h2><p><b>${esc(o)}</b><span>${esc(nr)}${wo&&wo!=='unterwegs'?', '+wo:''}</span></p>`;
}
function gDanach(){                                                     // unter dem Inntal am Handy: links, wer als Nächstes startet, rechts, wer als Nächstes landet
 if(!data||!data.board)return '';const da=new Set(tJetzt().map(q=>q.p&&q.p.fl)),n=8;
 const A=nStand().an.filter(x=>!da.has(x.a)).slice(0,n).map(({a,w})=>{const d=Math.round((w.zeit-tOf(a.time))/60000),l=gLage(a);return gZeile(hmMs(w.zeit),a,l&&l.rot?l:{t:Math.abs(d)<5?'':`${nMin(Math.abs(d))} ${d>0?'später':'früher'}`})});
 const D=(data.board.departures||[]).filter(f=>!nFrei(f)&&!nAus(f)&&!da.has(f)&&fTime(f)>Date.now()-3*3600e3).sort((x,y)=>fTime(x)-fTime(y)).slice(0,n).map(f=>gZeile(hmMs(fTime(f)),f,{t:nMeld(f),rot:nSpaet(f)}));
 const teil=(t,L,leer)=>`<div><h2>${t}</h2>${L.length?`<ul class="li">${L.join('')}</ul>`:`<p class="ende">${leer}</p>`}</div>`;
 return `<div class="paar">${teil('Startet',D,'Heute nichts mehr.')}${teil('Landet',A,'Heute nichts mehr.')}</div>`;
}
function gRadar(){
 const s=N.sicht=gSicht(),R=$('#radar');N.bild=s==='3d'?'3d':'2d';R.dataset.sicht=s;document.querySelectorAll('[data-radar]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.radar===N.radar)));
 if(s==='tal'){
  const n=tJetzt().length;R.classList.toggle('kommt',n>0);R.classList.toggle('eins',n===1);sicher('Inntal Kopf',()=>nSet('talkopf',gTalKopf()));
  if(N.form!=='schmal')N.radH=$('#talbox').clientHeight-$('#talkopf').offsetHeight+(N.form==='breit'?20:80);if(data)sicher('Inntal',nTal);
 }else if(s==='3d')sicher('3D',dZeigen);
 else if(KARTE.clientWidth){
  if(!N.mapInit){N.mapInit=true;setRange(st.range||100)}
  szene();renderScope();
 }
 if(N.form==='schmal')sicher('Danach',()=>nSet('danach',s==='tal'?gDanach():''));
}
function nKarte(p){                                                     // diesen Flieger auf der Karte zeigen, mit seiner ganzen Strecke
 if(N.form==='schmal'||N.tab!=='alles')N.tab='radar';N.mehr=null;$('#mehr').hidden=true;st.sel=p.hex;st.selF=p.fl?fid(p.fl):null;MINI=N.form==='schmal'?p.hex:null;render();requestAnimationFrame(()=>fitTrack(p));
}
function gVor(){T.demo=performance.now();for(const f of T.F.values())f.g.remove();T.F.clear();st.sel=st.selF=null;N.tab=N.form==='schmal'?'radar':'alles';render()}

// ---------- Mehr zu einem Flug: öffnet sich beim Antippen ----------
function gMehr(){
 const g=findFlight(N.mehr);if(!g)return '';const ab=g.kind==='dep',f=ab?g:data.board.departures.find(d=>nPaar(d)===g)||null,a=ab?nPaar(g):g,c=f&&deps().includes(f)?ciOf(f):null,w=nAnk(a),l=a&&!w.da?gLage(a):null,now=Date.now(),Z=[];
 const ci=()=>{if(c)Z.push(['Check-in',nAus(f)?'gestrichen':`${hmMs(c.open)} bis ${hmMs(c.close)}`,nAus(f)?'':now<c.open?`öffnet in ${nMin((c.open-now)/60000)}`:now<c.close?`noch ${nMin((c.close-now)/60000)}`:'ist zu'])};
 const fl=()=>f&&Z.push(['Abflug',nAus(f)?'gestrichen':hmMs(fTime(f)),nAus(f)?`geplant war ${f.time}`:nFrei(f)?'ist weg':nNeu(f)?`geplant war ${f.time}`:'']);
 if(ab)N.vonCi?ci():fl();                                               // zuerst das, wonach man geschaut hat: auf der Check-in-Seite der Check-in, bei den Abflügen der Abflug, bei den Ankünften die Landung
 if(a){
  const d=w.zeit-tOf(a.time),typ=[a.type,nP(a)&&nP(a).reg].filter(Boolean).join(', ');Z.push([w.da?'Gelandet':'Landet',w.aus?'gestrichen':w.da||/^landet \d/.test(w.t)?hmMs(w.zeit):w.t,w.aus||Math.abs(d)<60000?'':`geplant war ${a.time}`]);
  const wo=l?[l.t,w.wo&&w.wo!==l.t&&!l.t.includes(w.wo)&&w.wo!=='unterwegs'?w.wo:''].filter(Boolean).join(', '):w.wo;if(wo)Z.push(['Gerade',wo,'']);else if(nOhne(w))Z.push(['Radar','noch nicht erkannt','']);
  if(ab)Z.push(['Flieger',`${gNr(a)} aus ${nOrt(a.place)}`,typ]);else if(typ)Z.push(['Flieger',typ,'']);
 }else if(!nAus(f))Z.push(['Flieger','noch nicht sicher','']);
 if(!ab&&!w.aus)Z.push(['Weiter als',f?`${gNr(f)} nach ${nOrt(f.place)}`:'noch nicht sicher',f&&!nAus(f)?'um '+hmMs(fTime(f)):'']);
 if(ab&&N.vonCi)fl();
 if(g.info)Z.push(['Flughafen',`„${g.info}“`,'']);
 const p=nSicht(g)?g.p:a&&nSicht(a)?a.p:null;
 return `<div class="ko"><div class="wer"><b>${esc(nKurz(g.place))}</b><span><b>${ab?'nach':'aus'} ${esc(nOrt(g.place))}</b>${esc(gNr(g))}${g.airline?'<br>'+esc(g.airline):''}</span></div><button class="zu" aria-label="Schließen">${NKREUZ}</button></div><dl>${Z.map(([t,x,k])=>`<dt>${t}</dt><dd><b>${esc(x)}</b>${k?` <span>${esc(k)}</span>`:''}</dd>`).join('')}</dl>${p?`<button class="btn pri" data-zeig="${esc(p.hex)}">Am Radar zeigen</button>`:''}`;
}
function gMehrZeichnen(){const b=$('#mehr');if(b.hidden)return;const h=gMehr();if(!h){b.hidden=true;return}if(N.html.mehr!==h){N.html.mehr=h;b.firstElementChild.innerHTML=h}}

// ---------- Einstellungen ----------
function gEinst(){
 const bx=$('#nEin');if(bx.hidden)return;const bl=bx.querySelector('.blatt'),y=bl.scrollTop;
 bl.innerHTML=`<div class="ko"><h2>Einstellungen</h2><button class="zu" data-e="zu" aria-label="Schließen">${NKREUZ}</button></div><p class="sofort">Was du umstellst, gilt sofort auf diesem Gerät.</p>`+nMelHtml()+
 nAb('Check-in',nWe('zeiten','Zeiten pro Airline','Wann öffnet und schließt es, welche Airlines zählen'))+
 nAb('Radar',nFe('Karte zeigt rundherum','',nWahl('umkreis',store.get('range',100),[[50,'50 km'],[100,'100 km'],[200,'200 km'],[1000,'Europa']]))+nFe('Flieger auf der Karte','',nWahl('andere',st.others?1:0,[[0,'Nur Innsbruck'],[1,'Alle']]))+nWe('vor','Inntal-Vorführung','Eine Landung und ein Start im Zeitraffer'))+
 nAb('Anzeige',nFe('Farben','',nWahl('thema',N.thema,[['auto','Wie Gerät'],['hell','Hell'],['dunkel','Dunkel']]))+('wakeLock' in navigator?nFe('Bildschirm','Bleibt an, solange Bandplan offen ist',nWahl('wach',N.wach?1:0,[[0,'Normal'],[1,'Immer an']])):'')+(N.form!=='schmal'&&document.fullscreenEnabled?nFe('Fenster','',nWahl('voll',document.fullscreenElement?1:0,[[0,'Normal'],[1,'Vollbild']])):''))+
 nAb('Daten',nWe('quellen','Datenquellen','Woher Flieger und Flugtafel kommen, Zustand gerade')+`<a class="we" href="./"><span>Original öffnen<small>Die bisherige Ansicht mit denselben Daten</small></span><i aria-hidden="true"></i></a>`)+nUeber(['fonts/OFL-B612.txt','B612']);
 bl.scrollTop=y;
}
let gVorher=null;
function gAuf(id){const b=$(id);gVorher=document.activeElement;b.hidden=false;if(id==='#nEin')gEinst();if(id==='#nQu')nQuellen();if(id==='#mehr'){N.html.mehr='';gMehrZeichnen()}const z=b.querySelector('.zu');if(z)z.focus({preventScroll:true})}
function gZu(id){const b=$(id);if(b.hidden)return;b.hidden=true;if(id==='#mehr')N.mehr=null;if(gVorher&&gVorher.isConnected)gVorher.focus({preventScroll:true})}

// ---------- Zeichnen und Bedienen ----------
function gForm(){
 const w=innerWidth,h=innerHeight,s=w<900,z=s?1:Math.max(.88,Math.min(3,w/1440,h/900)),A=$('#app');N.z=z;N.form=s?'schmal':z>1.12?'breit':'mittel';MASS.k=z;if(s&&N.tab==='alles')N.tab='ci';
 A.className=(s?'schmal':'weit')+' t-'+N.tab+(N.form==='breit'?' breit':'')+(TAFEL?' tafel':'');A.style.setProperty('--z',z.toFixed(3));document.body.dataset.form=N.form;
}
function gReiter(){const t=nOffen()?'ein':N.tab;document.querySelectorAll('[data-tab],#unten .rad').forEach(b=>(b.dataset.tab||'ein')===t?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));document.body.style.setProperty('--leiste',($('#unten').offsetHeight||0)+'px')}
function nZeichne(){
 sicher('Aufteilung',gForm);const weit=N.form!=='schmal',t=N.tab,fe=(id,f)=>sicher(id,()=>nSet(id,f()));
 gReiter();
 fe('uhr',()=>hmMs(Date.now()));
 if(weit)fe('wann',()=>`<span>${new Date().toLocaleDateString('de-AT',{timeZone:TZ,weekday:'long',day:'numeric',month:'long'})}</span>${gWetter()}`);
 else fe('titel',()=>t==='ci'?(data&&data.board&&!nGestern()?(n=>n?'Jetzt am Band'+(n>8?`: ${n}`:''):'Check-in')(nStand().off.length):'Check-in'):t==='arr'?'Ankünfte':t==='dep'?'Abflüge':'Radar');
 const tag=TAFEL&&weit&&t==='ci';if(t==='alles'||t==='ci'&&!tag)fe('band',gBand);if(tag)fe('tag',gTag);
 for(const k of['arr','dep'])if(t===k||t==='alles'||weit&&t==='radar')fe(k,()=>gTafel(k));
 if(t==='radar'||t==='alles')sicher('Radar',gRadar);
 sicher('Mehr',gMehrZeichnen);
}
function gWetter(){
 const w=N.wetter;if(!w||Date.now()-w.at>2*3600e3)return '';const c=w.c;
 return `<span>${nGrad(c.temperature_2m)}°, ${NWMO[c.weather_code]||''}, ${c.wind_speed_10m<5?'kaum Wind':`Wind ${NWIND(c.wind_direction_10m)} ${Math.round(c.wind_speed_10m)} km/h`}${c.wind_gusts_10m>=35?`, Böen ${Math.round(c.wind_gusts_10m)}`:''}</span>`;
}
function render(){nZeichne();sicher('Info',renderInfo);sicher('Hinweis',warnen);sicher('Meldung',()=>{ntCheck();nLandCheck()});sicher('Quellen',nQuellen)}
for(const k of['pointerdown','wheel'])$('#nMap').addEventListener(k,()=>{N.tipp=Date.now()},{capture:true,passive:true});
document.querySelectorAll('.rad').forEach(b=>{b.innerHTML=NRAD});document.querySelectorAll('.ko .zu').forEach(b=>{b.innerHTML=NKREUZ});
$('#app').addEventListener('click',e=>{
 const t=s=>e.target.closest(s);let x;
 if(x=t('#nTal [data-hex]')){const p=planes.find(p=>p.hex===x.dataset.hex);if(p)nKarte(p);return}
 if(x=t('[data-tab]')){nFensterZu();if(N.tab===x.dataset.tab&&N.form==='schmal')$('#haupt').scrollTop=0;N.tab=x.dataset.tab;st.sel=st.selF=null;N.tipp=0;N.html={};render();if(N.form==='schmal')$('#haupt').scrollTop=0;return}
 if(x=t('[data-radar]')){N.radar=x.dataset.radar;N.tipp=0;st.sel=st.selF=null;store.set('gelbRadar',N.radar);if(/d$/.test(N.radar)){N.karte=N.radar;store.set('gelbKarte',N.karte)}return render()}
 if(x=t('[data-fr]')){N.fr[x.dataset.fr]=!N.fr[x.dataset.fr];return render()}
 if(x=t('[data-mehr]')){N.mehr=x.dataset.mehr;N.vonCi=!!x.closest('#band,#tag');return gAuf('#mehr')}
 if(t('[data-ein]')){const zu=nOffen();nFensterZu();if(!zu)gAuf('#nEin');gReiter()}
});
$('#mehr').addEventListener('click',e=>{const x=e.target.closest('[data-zeig]');if(x){const p=planes.find(p=>p.hex===x.dataset.zeig);gZu('#mehr');if(p)nKarte(p);return}if(e.target.id==='mehr'||e.target.closest('.zu'))gZu('#mehr')});
async function gWaehle(k,v){if(await nWaehleGem(k,v)===true)return;gEinst();render()}
$('#nEin').addEventListener('click',e=>{
 if(e.target.id==='nEin')return gZu('#nEin');const w=e.target.closest('[data-w]');if(w)return gWaehle(w.dataset.w,w.dataset.v);
 const b=e.target.closest('[data-e]');if(!b)return;const k=b.dataset.e;gZu('#nEin');if(k==='zeiten')openSettings();else if(k==='quellen')gAuf('#nQu');else if(k==='vor')gVor();
});
$('#nQu').addEventListener('click',e=>{const w=e.target.closest('[data-w]');if(w)return gWaehle(w.dataset.w,w.dataset.v);if(e.target.id==='nQu'||e.target.closest('.zu'))gZu('#nQu')});
for(const id of['#nEin','#nQu','#settings'])$(id).addEventListener('click',()=>gReiter());
document.addEventListener('keydown',e=>{if(e.key==='Escape'){for(const k of['#mehr','#nEin','#nQu'])gZu(k);setTimeout(gReiter)}});
document.addEventListener('visibilitychange',()=>{if(!document.hidden){nWach();nWetterHolen()}});document.addEventListener('fullscreenchange',gEinst);
nThema();nWach();gForm();
setInterval(()=>{if(!document.hidden)nZeichne()},2000);setInterval(()=>{if(!document.hidden&&N.sicht==='tal'&&$('#talkopf h2.zahl'))sicher('Inntal Kopf',()=>nSet('talkopf',gTalKopf()))},500);setInterval(()=>{nWetterHolen();nLandCheck()},30000);setTimeout(nWetterHolen,1500);
if(/[?&]demo\b/.test(location.search))setTimeout(gVor,2500);

