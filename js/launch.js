(async function(){
 // The portrait is its own file here. On a slow connection, show it once it has all arrived instead of strip by strip.
 const portrait=document.querySelector('link[rel=preload][as=image]');
 if(portrait){
  const root=document.documentElement,image=new Image();
  root.classList.add('portrait-loading');image.src=portrait.href;
  image.decode().catch(()=>{}).then(()=>root.classList.remove('portrait-loading'));
 }
 const start=()=>{document.documentElement.classList.remove('cold');startHud()};
 if(document.fonts) await Promise.race([Promise.allSettled(['14px "Fragment Mono"','italic 14px "Fragment Mono"'].map(f=>document.fonts.load(f))),new Promise(ok=>setTimeout(ok,1100))]);
 start();
})();
