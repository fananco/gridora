(async function(){
const surface = window.__DAM_SURFACE;
const defaults={'dam-music':false,'dam-voice':false,'dam-muted':false,'dam-controls':'joy','dam-landmarks':'[]'}, key='damietta-audio.v1';
const note=document.querySelector('#storage-note');let prefs={...defaults};
try{prefs={...defaults,...JSON.parse(localStorage.getItem(key)||'{}')};localStorage.setItem(key,JSON.stringify(prefs));}catch{note.hidden=false;}
globalThis.__DAM_AUDIO_PREFS__=prefs;
globalThis.__DAM_PRIVATE_PINS__=[];
window.addEventListener('damietta-audio-setting',e=>{
 const {k,v}=e.detail;if(!Object.hasOwn(defaults,k))return;
 prefs[k]=v;try{localStorage.setItem(key,JSON.stringify(prefs));}catch{note.hidden=false;}
});
const world=document.querySelector('.damietta-world');
const help=document.querySelector('#map-help'), sheet=document.querySelector('#map-help-sheet');
help.addEventListener('click',()=>sheet.showModal());
sheet.addEventListener('close',()=>help.focus({preventScroll:true}));
world.innerHTML=surface;
// Keep the game's original internal start handler; suppress only the opening overlay.
const intro=world.querySelector('#intro');
intro.hidden=true;
try {
  await new Promise(function(res,rej){var s=document.createElement('script');s.src='js/map3d-city.js';s.onload=function(){res()};s.onerror=function(){rej(new Error('city bundle failed'))};document.head.appendChild(s);});
  const start=intro.querySelector('#btnStart');
  function unlock(event) {
    if(!event.isTrusted || (!event.target.closest?.('.damietta-world') && event.type!=='keydown')) return;
    if(event.type==='keydown' && (sheet.open || event.key==='Tab' || event.key==='Escape')) return;
    window.removeEventListener('pointerup',unlock,true);
    window.removeEventListener('keydown',unlock,true);
    start.click();
  }
  window.addEventListener('pointerup',unlock,true);
  window.addEventListener('keydown',unlock,true);
  const revealHelp=()=>{
    if(window.__ready) help.hidden=false;
    else if(!document.querySelector('#loading').classList.contains('hidden')) requestAnimationFrame(revealHelp);
  };
  requestAnimationFrame(revealHelp);
} catch(e) {
  document.querySelector('#launch-error').hidden=false;
  console.error(e);
}

})();
