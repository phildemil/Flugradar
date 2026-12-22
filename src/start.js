// ================= Start =================
// Neue Fassung veröffentlicht? Dann lädt sich die Seite selbst neu. Nicht, solange jemand Zeiten einträgt.
const BAU='/*BAU*/';
async function fassungPruefen(){
 if(document.hidden||BAU.startsWith('/')||$('#settings').classList.contains('on')||!$('#nCode').hidden||N.anp)return;
 try{const j=await holeJson((N.pfad||'')+'fassung.json?t='+Date.now());if(!j.bau||j.bau===BAU)return;const g=store.get('neugeladen',{});if(g.bau===j.bau&&Date.now()-g.t<20*60000)return;store.set('neugeladen',{bau:j.bau,t:Date.now()});location.reload()}catch(e){}
}
requestAnimationFrame(render);laden();karteLaden();
setInterval(laden,15000);setInterval(syncHolen,300000);setInterval(fassungPruefen,300000);setInterval(()=>{if(!document.hidden)render()},30000);setTimeout(syncHolen,1500);
document.addEventListener('visibilitychange',()=>{if(document.hidden)return;LIVE.weiter=0;laden();syncHolen();fassungPruefen()});   // zurück in der App: sofort frisch holen
let rzT=0;addEventListener('resize',()=>{clearTimeout(rzT);rzT=setTimeout(render,150)});
