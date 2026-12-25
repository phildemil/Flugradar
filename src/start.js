// ================= Start =================
// Neue Fassung veröffentlicht? Dann lädt sich die Seite selbst neu. Nicht, solange jemand Zeiten einträgt oder ein Flieger im Inntal ist: Sonst fehlt mitten in der Landung der Countdown.
const BAU='/*BAU*/';
async function fassungPruefen(){
 if(document.hidden||BAU.startsWith('/')||$('#settings').classList.contains('on')||!$('#nCode').hidden||data&&tJetzt().length)return;
 try{const j=await holeJson('gelb/fassung.json?t='+Date.now());if(!j.bau||j.bau===BAU)return;const g=store.get('neugeladen',{});if(g.bau===j.bau&&Date.now()-g.t<20*60000)return;store.set('neugeladen',{bau:j.bau,t:Date.now()});location.reload()}catch(e){}
}
requestAnimationFrame(render);laden();karteLaden();
setInterval(laden,15000);setInterval(syncHolen,300000);setInterval(fassungPruefen,120000);setInterval(()=>{if(!document.hidden)render()},30000);setTimeout(syncHolen,1500);
let wegSeit=0;
document.addEventListener('visibilitychange',()=>{                      // zurück in der App: sofort frisch holen; war sie länger zu, gilt auch das Radarbild von vorhin nicht mehr
 if(document.hidden){wegSeit=Date.now();return}
 if(wegSeit&&Date.now()-wegSeit>600000){st.sel=st.selF=null;lastSel=null;MINI=null}                    // nach zehn Minuten ist auch die Auswahl von vorhin überholt
 if(wegSeit&&Date.now()-wegSeit>60000){for(const f of T.F.values()){f.g.remove();f.gl.remove()}T.F.clear();N.talBis=0;render()}wegSeit=0;
 LIVE.weiter=0;laden();syncHolen();fassungPruefen();
});
let rzT=0;addEventListener('resize',()=>{clearTimeout(rzT);rzT=setTimeout(render,150)});
