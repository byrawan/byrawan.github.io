// Renders scene.html frame by frame (30 fps, 15 s) and the WhatsApp stills. Needs a local server on :8765 at the site root.
const {chromium}=require('playwright'),fs=require('fs');
const FR='/tmp/claude-0/s/919306767675/scratchpad/frames';fs.mkdirSync(FR,{recursive:true});
(async()=>{const b=await chromium.launch();
 const p=await b.newPage({viewport:{width:1080,height:1920}});
 await p.goto('http://localhost:8765/promo/src/scene.html?t=0');await p.evaluate(()=>document.fonts.ready);await p.waitForTimeout(500);
 for(let i=0;i<450;i++){await p.evaluate(t=>render(t),i/30);await p.screenshot({path:`${FR}/${String(i).padStart(4,'0')}.jpg`,quality:95});}
 for(const [m,w,h,f] of [['1',1080,1920,'whatsapp-status.png'],['sq',1080,1080,'whatsapp-square.png']]){
   const s=await b.newPage({viewport:{width:w,height:h},deviceScaleFactor:1});
   await s.goto('http://localhost:8765/promo/src/scene.html?still='+m);await s.evaluate(()=>document.fonts.ready);await s.waitForTimeout(600);
   await s.screenshot({path:'../'+f});}
 await b.close();})();
