try{(function(){"use strict";
const base='/api/multiplayer/v1', rate=500;
const create=(tag,text,props={})=>{const e=document.createElement(tag);if(text)e.textContent=text;Object.assign(e,props);return e};
const sheet=null;
const open=create('button','الأصدقاء',{id:'mp-launch',type:'button',hidden:true});open.setAttribute('aria-haspopup','dialog');
const nearby=create('button','محادثة',{id:'mp-near',type:'button',hidden:true});
const label=create('span','',{id:'mp-peer-label',hidden:true});document.querySelector('#r').append(label);
const arrow=create('div','',{id:'mp-arrow',hidden:true});arrow.innerHTML='<svg class="mp-arrow-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6 19.4 11.2H15v10.2H9V11.2H4.6Z" fill="currentColor"/></svg>';document.querySelector('#r').append(arrow);
const callBtn=create('button','شغّلي المايك',{id:'mp-call',type:'button',hidden:true});
const callBar=create('div','',{id:'mp-callbar',hidden:true});callBar.setAttribute('aria-live','polite');
const remoteAudio=create('audio','',{id:'mp-remote'});remoteAudio.autoplay=true;remoteAudio.setAttribute('playsinline','');
document.querySelector('#r').append(callBtn,callBar);document.body.append(remoteAudio);
let ICE=[{urls:'stun:stun.cloudflare.com:3478'},{urls:'stun:stun.l.google.com:19302'}];
let iceLoaded=null;
function loadIce(){if(!iceLoaded)iceLoaded=api('/ice').then(r=>{if(Array.isArray(r?.iceServers)&&r.iceServers.length)ICE=r.iceServers;return ICE}).catch(()=>ICE);return iceLoaded}
let pc=null,localStream=null,callState='idle',callPeerName='',musicWasOn=false,muted=false,micGranted=false,peerMicOn=false,callTimer=null,pcMaking=false;
function callSend(action,payload){if(ws?.readyState===1)try{ws.send(JSON.stringify({type:'call',action,payload:payload||''}))}catch{}}
function pauseMusic(){try{if(window.__city?.musicOn?.()){musicWasOn=true;window.__city.musicSet(false)}}catch{}}
function resumeMusic(){if(!musicWasOn)return;musicWasOn=false;try{window.__city?.musicSet?.(true)}catch{}}
function callUI(){
 callBtn.textContent=!micGranted?'شغّلي المايك':(muted?'المايك مقفول':'المايك شغال');
 callBtn.classList.toggle('mp-mic-on',micGranted&&!muted);
 if(callState==='idle'){callBar.hidden=true;callBar.replaceChildren();return}
 callBar.hidden=false;
 const txt=callState==='connecting'?'بنوصل الصوت مع '+callPeerName+'…':'مكالمة صوتية مع '+callPeerName+(muted?' — المايك عندك مقفول':'')+(peerMicOn?'':' — المايك عندها مقفول');
 if(callBar.textContent!==txt)callBar.textContent=txt;
}
function closePC(quiet){clearTimeout(callTimer);callTimer=null;pcMaking=false;try{pc?.close()}catch{}pc=null;callState='idle';try{remoteAudio.srcObject=null}catch{};resumeMusic();callUI();if(!quiet)flash('المكالمة الصوتية قفلت.',5000)}
function micOffAll(){try{localStream?.getTracks().forEach(x=>x.stop())}catch{}localStream=null;micGranted=false;muted=false;peerMicOn=false;closePC(true);callUI()}
async function ensureMic(){
 if(localStream&&micGranted)return true;
 try{localStream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});micGranted=true;muted=false;return true}
 catch(e){flash(e&&e.name==='NotAllowedError'?'المايك مرفوض. اسمحي بالمايك من إعدادات المتصفح وجرّبي تاني.':'مش قدرنا نوصل للمايك. جرّبي تاني.',8000);return false}
}
function newPC(){const c=new RTCPeerConnection({iceServers:ICE});
 c.onicecandidate=e=>{if(e.candidate)callSend('signal',JSON.stringify({kind:'candidate',candidate:e.candidate}))};
 c.ontrack=e=>{try{remoteAudio.srcObject=e.streams[0];remoteAudio.play?.().catch(()=>{})}catch{};if(callState!=='active'){callState='active';pauseMusic();callUI()}};
 c.onconnectionstatechange=()=>{if(pc!==c)return;const st=c.connectionState;
  if(st==='connected'){callState='active';pauseMusic();callUI();flash('الصوت وصل — اتكلمي عادي.',4000)}
  else if(st==='failed'){flash('الصوت مش راضي يوصل. جرّبي تاني بعد شوية.',7000);closePC(true)}};
 return c}
async function offerNow(){
 if(pc||pcMaking||!micGranted||!peerMicOn||!peer)return;
 pcMaking=true;callPeerName=peer.name||'صاحبك';callState='connecting';callUI();
 try{
  await loadIce();pc=newPC();for(const t of localStream.getTracks())pc.addTrack(t,localStream);
  const o=await pc.createOffer();await pc.setLocalDescription(o);callSend('offer',JSON.stringify(pc.localDescription));
  callTimer=setTimeout(()=>{if(callState==='connecting'){flash('الصوت مش راضي يوصل. اتأكدي إن صاحبك فتح المايك.',7000);closePC(true)}},20000);
 }catch(e){closePC(true);flash('مش قدرنا نبدأ الصوت. جرّبي تاني.',6000)}
 finally{pcMaking=false}
}
async function onCallMsg(d){
 if(peer&&d.id&&d.id!==peer.id)return;
 if(d.action==='mic'){
  peerMicOn=true;callUI();
  const mine=me&&peer&&String(me.id)<String(peer.id);
  if(!mine)await offerNow();
 }else if(d.action==='mute'){
  peerMicOn=d.payload!=='off';callUI();
 }else if(d.action==='offer'){
  if(!micGranted||!localStream){callSend('mute','off');return}
  peerMicOn=true;callPeerName=d.name||'صاحبك';callState='connecting';callUI();
  try{
   if(pc)try{pc.close()}catch{}
   await loadIce();pc=newPC();for(const t of localStream.getTracks())pc.addTrack(t,localStream);
   await pc.setRemoteDescription(JSON.parse(d.payload));const a=await pc.createAnswer();await pc.setLocalDescription(a);callSend('answer',JSON.stringify(pc.localDescription));
  }catch(e){closePC(true)}
 }else if(d.action==='answer'){
  if(!pc)return;try{await pc.setRemoteDescription(JSON.parse(d.payload))}catch(e){closePC(true)}
 }else if(d.action==='signal'&&pc){
  try{const g=JSON.parse(d.payload);if(g.kind==='candidate')await pc.addIceCandidate(g.candidate);else if(g.kind==='answer')await pc.setRemoteDescription(g)}catch{}
 }else if(d.action==='end'){peerMicOn=false;if(pc)closePC(true);callUI()}
}
callBtn.addEventListener('click',async()=>{
 if(!micGranted){const ok=await ensureMic();if(!ok)return;callSend('mic','on');callUI();
  const mine=me&&peer&&String(me.id)<String(peer.id);
  if(peerMicOn&&!mine)await offerNow();
  return}
 muted=!muted;try{localStream?.getAudioTracks().forEach(x=>x.enabled=!muted)}catch{};callSend('mute',muted?'off':'on');
 if(!muted){const mine=me&&peer&&String(me.id)<String(peer.id);if(peerMicOn&&!mine)await offerNow()}
 callUI();
});
globalThis.__gridoraCall=async()=>{let bytes=null;try{if(pc){const st=await pc.getStats();st.forEach(r=>{if(r.type==='inbound-rtp'&&r.kind==='audio')bytes=r.bytesReceived||0})}}catch{}return {state:callState,mute:muted,mic:micGranted,peerMic:peerMicOn,conn:pc?pc.connectionState:null,track:localStream?.getAudioTracks()[0]?.enabled,bytes,remoteTracks:remoteAudio.srcObject?remoteAudio.srcObject.getAudioTracks().length:0};};
const panel=create('dialog','',{id:'mp-panel'});panel.setAttribute('aria-label','الأصدقاء في جريدورا');document.querySelector('#r').append(open,nearby);document.body.append(panel);
let me,room,ws,peer,model,conv,connTimer,notice='',ready,selected='home',chatPoll,nextBefore=null,chatItems=[], generation=0,networkState='',lastTick=0,lastSend=0, sentPos,seq=0,retries=0;
const seenReq=new Set();let seenReqSeeded=false;
const peers=new Map();
let peerAnnounced=false,peerName='';
const reqId=()=>crypto.randomUUID();
let mpUnavailable=false;
async function api(path,body,method=body===undefined?'GET':'POST'){
 if(mpUnavailable)throw Object.assign(new Error('اللعب مع الأصدقاء شغّال على النسخة المنشورة: \u2066https://fananco.github.io/gridora/\u2069'),{status:501});
 for(let i=0;;i++){
  try{const r=await fetch(base+path,{method,credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(8000),...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});if(r.status===204)return null;if([404,405,501].includes(r.status)&&path==='/session'){mpUnavailable=true;throw Object.assign(new Error('اللعب مع الأصدقاء شغّال على النسخة المنشورة: \u2066https://fananco.github.io/gridora/\u2069'),{status:r.status});}let d;try{d=await r.json()}catch{d={}}if(!r.ok)throw Object.assign(new Error(d.message||'اللعب مع الأصدقاء مش متاح دلوقتي.'),{status:r.status});return d;}
  catch(e){if(method==='GET'&&i<2&&(!e.status||e.status>=500)){await new Promise(r=>setTimeout(r,300*2**i+Math.random()*220));continue}if(!e.status)throw new Error('الاتصال اتأخر. حاولي تاني.');throw e;}
 }
}
function status(text){notice=text;const o=panel.querySelector('output');if(o)o.textContent=text;}
function action(text,fn,primary=false){const b=create('button',text,{type:'button',className:primary?'mp-primary':''});b.addEventListener('click',async()=>{b.disabled=true;try{await fn()}catch(e){status(e.message)}finally{b.disabled=false}});return b}
function box(title){const n=create('section');n.append(create('h3',title));panel.append(n);return n}
function row(parent,...nodes){const r=create('div','',{className:'mp-row'});r.append(...nodes);parent.append(r);return r}
function form(parent,placeholder,max,label,handler,value=''){
 const f=create('form','',{className:'mp-row'});const i=create('input','',{placeholder,maxLength:max,value,required:true});i.setAttribute('aria-label',placeholder);
 const b=create('button',label,{type:'submit',className:'mp-primary'});let key=null,prior='';
 f.append(i,b);parent.append(f);f.addEventListener('submit',async e=>{e.preventDefault();const v=i.value.trim();if(!v)return;if(!key||prior!==v){key=reqId();prior=v}b.disabled=true;try{await handler(v,key,i);key=null}catch(error){status(error.message)}finally{b.disabled=false}});return i;
}
function shell(title){panel.replaceChildren();panel.scrollTop=0;const head=create('header','',{className:'mp-head'});panel.append(head);const h=row(head,create('h2',title),action('إغلاق',()=>panel.close()));h.classList.add('mp-spread');const o=create('output',notice);o.setAttribute('aria-live','polite');head.append(o);}
let reqBox=null,reqIds='',homePoll=null;
function stopHomePoll(){clearInterval(homePoll);homePoll=null;}
function renderRequests(items){
 if(!reqBox)return;
 const list=items||[];reqIds=list.map(x=>x.id).sort().join(',');
 reqBox.replaceChildren();
 if(!list.length){reqBox.append(create('p','مفيش طلبات صداقة واردة.',{className:'mp-note'}));return}
 for(const f of list){const r=row(reqBox,create('strong',f.display_name));r.append(action('قبول الطلب',async()=>{await api(`/friends/requests/${f.id}/decision`,{decision:'accept',request_id:reqId()});status('طلب الصداقة اتقبل. جاري تجميعكم في جولة.');await home()},true),action('رفض',async()=>{await api(`/friends/requests/${f.id}/decision`,{decision:'decline',request_id:reqId()});await home()}));}
}
let friendIds='';
async function refreshLists(){
 if(!panel.open||selected!=='home'||!reqBox)return;
 try{
  const [ri,rf]=await Promise.all([api('/friends?view=incoming'),api('/friends?view=friends')]);
  const list=ri.items||[];const ids=list.map(x=>x.id).sort().join(',');
  const fids=(rf.items||[]).map(x=>x.id).sort().join(',');
  const typing=!!(document.activeElement&&panel.contains(document.activeElement)&&document.activeElement.tagName==='INPUT');
  if(fids!==friendIds){friendIds=fids;if(!typing){await home();return}}
  if(ids!==reqIds){renderRequests(list);if(list.length){status('وصل طلب صداقة جديد.');flash('طلب صداقة من '+(list[0].display_name||'لاعب')+' — افتحي «الأصدقاء» واقبليه');markUnread(unread+1);}}
 }catch(e){}
}
function startHomePoll(){stopHomePoll();homePoll=setInterval(()=>{void refreshLists()},5000);}
async function home(){const g=++generation;selected='home';stopChatPoll();shell('الأصدقاء');if(!panel.open)panel.showModal();
 await ensureSession();if(g!==generation||!panel.open)return;
 if(room&&networkState)box('الجولة').append(create('p',networkState));
 const finish=box('طلبات الصداقة');reqBox=create('div','');reqBox.style.display='grid';reqBox.style.gap='8px';finish.append(reqBox);
 const a=box('حسابي');const code=create('bdi',me.friend_code,{className:'mp-code'});row(a,code,action('نسخ الكود',async()=>{await navigator.clipboard.writeText(me.friend_code);status('اتنسخ الكود.')}));
 form(a,'اسمك في اللعبة',32,'حفظ الاسم',async(v,k)=>{await api('/me',{display_name:v,request_id:k},'PATCH');me.display_name=v;status('الاسم اتحفظ.')},me.display_name);
 a.append(create('p','الكود والشات مربوطين بالمتصفح ده. لو مسحتي بياناته مفيش استرداد.',{className:'mp-note'}));
 const add=box('إضافة صاحب');form(add,'كود صاحبك',8,'ابعتي طلب',async(v,k,i)=>{const r=await api('/friends/requests',{friend_code:v,request_id:k});i.value='';const st=r&&r.status;
  status(st==='already_friends'?'انتم أصحاب بالفعل. جاري تجميعكم في جولة.':st==='already_sent'?'الطلب وصلها قبل كده ومستني قبولها.':st==='incoming'?'هي بعتتلك طلب صداقة بالفعل — اقبليه من «طلبات الصداقة» فوق.':st==='declined_recently'?'الطلب اترفض قريب. جرّبي تاني بعد يوم.':'تم استلام الطلب وهيظهر عندها في «طلبات الصداقة».');await home()});
 const [requests,friends,chats]=await Promise.all([api('/friends?view=incoming'),api('/friends?view=friends'),api('/conversations')]);if(g!==generation||!panel.open)return;
 renderRequests(requests.items);
 friendIds=(friends.items||[]).map(x=>x.id).sort().join(',');
 startHomePoll();
 const b=box('أصحابي');if(!friends.items.length)b.append(create('p','مفيش أصدقاء لسه.',{className:'mp-note'}));
 for(const f of friends.items)row(b,create('span',f.display_name),action('حظر',async()=>{if(confirm('تحظري '+f.display_name+'؟ ده هيوقف الدعوات والشات.')){await api(`/friends/${f.id}/block`,{request_id:reqId()});status('تم الحظر.');await home()}}));
 const c=box('المحادثات');if(!chats.items.length)c.append(create('p','لسه مفيش محادثات. أول ما تبعتوا رسايل هتظهر هنا.',{className:'mp-note'}));for(const entry of chats.items)row(c,action(entry.display_name,()=>chat(entry.id,entry.display_name)));
}
function ensureSession(){if(me)return Promise.resolve(me);if(!ready)ready=api('/session',{},'POST').then(p=>me=p).finally(()=>ready=null);return ready}
function stopChatPoll(){clearInterval(chatPoll);chatPoll=null;}
function showMessages(nodes){const list=panel.querySelector('.mp-messages');if(!list)return;
 const closeToEnd=list.scrollHeight-list.scrollTop-list.clientHeight<50;list.replaceChildren(...nodes.map(x=>create('div',x.text,{className:'mp-bubble'+(x.sender===me.id?' mp-own':'')})));if(closeToEnd)list.scrollTop=list.scrollHeight;}
function merge(rows){const all=new Map(chatItems.map(x=>[x.seq,x]));for(const x of rows)all.set(x.seq,x);chatItems=[...all.values()].sort((a,b)=>a.seq-b.seq);showMessages(chatItems);}
async function chat(id,name){stopHomePoll();readAll();const g=++generation;stopChatPoll();selected='chat';conv=id;chatItems=[];nextBefore=null;shell('محادثة مع '+name);if(!panel.open)panel.showModal();row(panel,action('رجوع للأصدقاء',home));
 panel.append(create('p','الرسائل بتتحفظ لمدة 90 يوم.',{className:'mp-note'}));const older=action('رسائل أقدم',async()=>{const r=await api(`/conversations/${id}/messages?before=${nextBefore}`);nextBefore=r.next;older.hidden=nextBefore===null;merge(r.items)});older.hidden=true;panel.append(older,create('div','',{className:'mp-messages'}));
 form(panel,'اكتبي رسالة',1000,'إرسال',async(v,k,i)=>{status('جاري الإرسال…');try{const res=await api(`/conversations/${id}/messages`,{text:v,client_message_id:k});if(conv===id&&selected==='chat'){i.value='';merge([res]);status('الرسالة اتبعتت.')}}catch(e){throw new Error(e.message+' تقدري تعيدي نفس الإرسال.')} });
 const r=await api(`/conversations/${id}/messages`);if(g!==generation||!panel.open)return;nextBefore=r.next;older.hidden=nextBefore===null;merge(r.items);try{const l=await api('/conversations');for(const cc of l.items||[])if(cc.id===id)seenConv.set(id,Number(cc.seq||0))}catch(e){}
 chatPoll=setInterval(async()=>{if(document.hidden||selected!=='chat'||!panel.open||ws?.readyState===1)return;try{const r=await api(`/conversations/${id}/messages?after=${chatItems.at(-1)?.seq||0}`);if(g===generation)merge(r.items)}catch(e){if(g===generation)status(e.message)}},15000);
}
const game=globalThis.__city.multiplayer;
const shops=new Map(globalThis.__city.shops.map(p=>[p.id,p.name]));
const net=create('div','',{id:'mp-net',hidden:true});net.setAttribute('role','status');document.querySelector('#r').append(net);
const cache='gridora.street.room.v1';let deadline,keep,locationSent,leavingNotice=0,phase=0;
function remember(id){try{if(id)sessionStorage.setItem(cache,id);else sessionStorage.removeItem(cache)}catch{}}
function network(text){if(networkState===text)return;networkState=text;net.textContent=text;net.hidden=!text;}
function clearPeer(){if(peerAnnounced){flash((peerName||'صاحبك')+' خرج من المدينة',6000);peerAnnounced=false;}peer=null;label.hidden=true;nearby.hidden=true;arrow.hidden=true;}
function stopSocket(){if(callState!=='idle')closePC(true);clearTimeout(connTimer);clearTimeout(deadline);clearInterval(keep);const old=ws;ws=null;old?.close();clearPeer();}
function ended(text='الجولة انتهت. تقدري تبعتي دعوة جديدة.'){stopSocket();room=null;remember(null);network(text);}
const seenConv=new Map();
let unread=0;
function markUnread(n){unread=n;try{open.classList.toggle('mp-unread',n>0)}catch(e){}}
let flashTimer=null,flashText='';
function flash(text,ms=9000){flashText=text;network(text);clearTimeout(flashTimer);flashTimer=setTimeout(()=>{flashText='';if(networkState===text)network('')},ms)}
function readAll(){markUnread(0);clearTimeout(flashTimer);flashText='';network('')}
function notifyMessage(c){
 markUnread(unread+1);
 const raw=String(c.last_text||'').replace(/\s+/g,' ').trim();
 const bodyTxt=/^[.\u2026\u00b7\s]+$/.test(raw)?'':raw;
 flash('رسالة من '+(c.display_name||'صاحبك')+': '+(bodyTxt?(bodyTxt.length>42?bodyTxt.slice(0,42)+'…':bodyTxt):'رسالة جديدة'));
}
async function pollInbox(){
 if(!me)return;
 try{
  const r=await api('/conversations');
  try{const fr=await api('/friends?view=incoming');const list=fr.items||[];const ids=list.map(x=>x.id);
   if(!seenReqSeeded){seenReqSeeded=true;for(const id of ids)seenReq.add(id);if(ids.length)markUnread(unread+ids.length);}
   else for(const f of list){if(!seenReq.has(f.id)){seenReq.add(f.id);markUnread(unread+1);flash('طلب صداقة من '+(f.display_name||'لاعب')+' — افتحي «الأصدقاء» واقبليه');}}
  }catch(e){}
  for(const c of r.items||[]){
   const last=Number(c.seq||0),prev=seenConv.get(c.id);
   const mine=!c.last_sender||!me||c.last_sender===me.id;
   if(prev===undefined){
    seenConv.set(c.id,last);
    if(last>0&&!mine){notifyMessage(c)}
    continue
   }
   if(panel.open&&selected==='chat'&&conv===c.id){seenConv.set(c.id,last);continue}
   if(last>prev){seenConv.set(c.id,last);if(!mine)notifyMessage(c)}
  }
 }catch(e){}
}
setInterval(()=>{void pollInbox()},12000);
setInterval(()=>{if(ws?.readyState===1)try{ws.send(JSON.stringify({type:'sync'}))}catch{}},10000);
async function autoJoin(){
 if(room||!me)return;
 try{
  const list=await api('/friends?view=friends');
  for(const f of list.items||[]){
   try{const t=await api('/friends/'+f.id+'/together',{request_id:reqId()});if(t&&t.room_id){join(t.room_id);return}}catch(e){}
  }
 }catch(e){}
}
async function joinWhenReady(){
 if(mpUnavailable)return;
 try{const st=game.state();if(st.intro||st.place)return;if(!me){try{await ensureSession()}catch(e){return}}void autoJoin()}catch(e){}
}
setInterval(()=>{void joinWhenReady()},12000);
setTimeout(()=>{void joinWhenReady()},2500);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!room)void joinWhenReady()});
function join(id){if(!id)return;stopSocket();room=id;remember(id);retries=0;connect();}
async function connect(){
 const current=room;if(!current)return;
 network(retries?'الاتصال انقطع، بنحاول نرجع…':'بنوصل الجولة…');
 try{const r=await api(`/rooms/${current}/street`);if(current!==room)return;
  clearTimeout(deadline);deadline=setTimeout(()=>{if(current===room)ended()},Math.max(5,r.expires-Date.now()));
 }catch(e){if(current!==room)return;if([401,404,410].includes(e.status)){ended();return;}retry(current);return;}
 const url=new URL(`${base}/rooms/${current}/live?version=gridora-street-1`,location.href);url.protocol=url.protocol==='https:'?'wss:':'ws:';
 const s=new WebSocket(url);ws=s;
 connTimer=setTimeout(()=>{if(ws===s&&s.readyState===WebSocket.CONNECTING)s.close()},8000);
 s.onopen=()=>{if(ws!==s)return;clearTimeout(connTimer);sentPos=null;seq=0;locationSent=undefined;lastSend=0;retries=0;keep=setInterval(()=>{if(s.readyState===1&&!document.hidden)s.send('ping')},20000);network('الجولة اتوصلت. مستنية صاحبك…');if(selected==='chat'&&panel.open&&conv)void catchup(generation,conv);};
 s.onmessage=e=>{if(ws!==s)return;let d;try{d=JSON.parse(e.data)}catch{return;}
  if(d.type==='snapshot'||d.type==='peer'){
   const p=d.type==='snapshot'?d.peers?.[0]:d;
   if(p){const cur={id:p.id,name:p.name,scene:p.scene,place:p.place,to:p.position||null,at:performance.now()};if(p.position){cur.x=p.position.x;cur.z=p.position.z;}peers.set(p.id,cur);pickPeer();if(p.scene==='3d')network(p.name+' مش في الشارع دلوقتي.');else if(p.place)network(p.name+' جوه '+(shops.get(p.place)||'المحل'));else network(p.name+' في الشارع.');}
  }else if(d.type==='position'&&peers.has(d.id)){const q=peers.get(d.id);q.to=d.position;q.at=performance.now();if(!Number.isFinite(q.x)){q.x=d.position.x;q.z=d.position.z;}if(q===peer){peer.to=d.position;peer.at=q.at;}pickPeer();}
  else if(d.type==='presence'&&peers.has(d.id)){const q=peers.get(d.id);q.place=d.place;q.to=null;q.x=undefined;q.at=performance.now();if(q===peer)peer=q;leavingNotice=performance.now()+4500;network(d.place?q.name+' جوه '+(shops.get(d.place)||'المحل'):q.name+' رجعت للشارع.');}
  else if(d.type==='left'&&peers.has(d.id)){const was=peers.get(d.id);peers.delete(d.id);pickPeer();if(!peer&&callState!=='idle'){closePC(true);flash('صاحبك خرج فالمكالمة قفلت.',6000)}network((was&&was.name?was.name:'صاحبك')+' مش متصل دلوقتي.');}
  else if(d.type==='message'&&selected==='chat'&&panel.open&&conv===d.conversation)merge([d.message]);
  else if(d.type==='call')void onCallMsg(d);
 };
 s.onclose=e=>{if(ws!==s)return;ws=null;clearTimeout(connTimer);clearInterval(keep);clearPeer();if(e.code===1008){ended(e.reason==='DUPLICATE_CONNECTION'?'الجولة مفتوحة في تبويب تاني.':'الجولة مش متاحة دلوقتي.');return;}retry(current);};
}
function retry(current){if(retries>=6){network('الاتصال انقطع. افتحي الأصدقاء عشان ترجعي للجولة.');return;}network('الاتصال انقطع، بنحاول نرجع…');clearTimeout(connTimer);connTimer=setTimeout(()=>{if(current===room)void connect();},Math.min(30000,1000*2**retries++)+Math.random()*250);}
async function catchup(g,id){try{const r=await api(`/conversations/${id}/messages`);if(g===generation&&conv===id)merge(r.items)}catch{}}
function tick(t){
 requestAnimationFrame(tick);const p=game.state(),dt=Math.min(.08,(t-lastTick)/1000||0);lastTick=t;
 open.hidden=p.intro;document.body.toggleAttribute('data-mp-inside',!!p.place);
 if(t-(globalThis.__mpInboxAt||0)>12000){globalThis.__mpInboxAt=t;void pollInbox();}
 if(p.intro||!room)return;
 if(ws?.readyState===1&&!document.hidden&&ws.bufferedAmount<10000){
  if(locationSent!==p.place){if(locationSent!==undefined||p.place)ws.send(JSON.stringify({type:'presence',place:p.place}));locationSent=p.place;sentPos=null;}
  if(!p.place&&t-lastSend>=rate){const changed=!sentPos||Math.hypot(p.x-sentPos.x,p.z-sentPos.z)>1||Math.abs(p.heading-sentPos.heading)>.08||p.mode!==sentPos.mode||p.face!==sentPos.face;
   if(changed||t-lastSend>=12500){lastSend=t;sentPos=p;ws.send(JSON.stringify({type:'position',seq:++seq,x:p.x,z:p.z,heading:p.heading,mode:p.mode,face:p.face}));}}
 }
 const q=peer?.to;
 if(q&&t-peer.at<=20000&&!peer.place){
  if(!peerAnnounced){peerAnnounced=true;peerName=peer.name||'صاحبك';flash(peerName+' موجود في المدينة دلوقتي — السهم بيوديك عليه',7000);}
  if(!Number.isFinite(peer.x)){peer.x=q.x;peer.z=q.z;}
  const dist=Math.hypot(q.x-peer.x,q.z-peer.z);const a=dist>380?1:1-Math.exp(-7*dt);peer.x+=(q.x-peer.x)*a;peer.z+=(q.z-peer.z)*a;
  peer.phase=(peer.phase||0)+(dist>2?dt*13:0);phase=peer.phase;const pt=game.project(peer.x,peer.z);label.hidden=!!p.place||pt.x<24||pt.x>innerWidth-24||pt.y<86||pt.y>innerHeight-20;
  if(!label.hidden){label.textContent=peer.name;label.style.left=`${pt.x}px`;label.style.top=`${pt.y}px`;}
  if(t>leavingNotice&&networkState&&networkState!==flashText&&networkState.includes('الشارع'))network('');
  const away=Math.hypot(p.x-peer.x,p.z-peer.z);
  const onScreen=pt.x>=-26&&pt.x<=innerWidth+26&&pt.y>=72&&pt.y<=innerHeight+10;
  if(away>140&&!onScreen&&Number.isFinite(pt.x)&&Number.isFinite(pt.y)){
   const cx=innerWidth/2,cy=innerHeight/2;
   let dx=pt.x-cx,dy=pt.y-cy;
   if(!dx&&!dy)dy=-1;
   const ang=Math.atan2(dy,dx);
   const limX=Math.max(1,cx-28),limY=Math.max(1,Math.min(cy-104,innerHeight-96-cy));
   const kx=Math.abs(dx)>0.001?limX/Math.abs(dx):Infinity,ky=Math.abs(dy)>0.001?limY/Math.abs(dy):Infinity;
   const k=Math.min(kx,ky);
   const ax=cx+dx*k,ay=cy+dy*k;
   arrow.style.left=ax+'px';arrow.style.top=ay+'px';
   const tri=arrow.firstElementChild;if(tri)tri.style.transform=`rotate(${ang+Math.PI/2}rad)`;
   arrow.dataset.dist=Math.round(away);
   arrow.hidden=false;
  }else arrow.hidden=true;
 }else{label.hidden=true;arrow.hidden=true;}
 callBtn.hidden=!(ws?.readyState===1&&peer?.scene==='street'&&!peer.place);
 nearby.hidden=!(ws?.readyState===1&&peer?.scene==='street'&&(p.place||peer.place||(q&&t-peer.at<20000&&Math.hypot(p.x-q.x,p.z-q.z)<=160)));
 if(p.place)open.hidden=!nearby.hidden;
}
function livePeer(q){return q&&!q.place&&Number.isFinite(q.x)&&performance.now()-q.at<=20000}
function pickPeer(){
 const p=game.state();let best=null,bd=Infinity;
 for(const q of peers.values()){if(!livePeer(q))continue;const dd=Math.hypot(p.x-q.x,p.z-q.z);if(dd<bd){bd=dd;best=q}}
 const changed=best!==peer;peer=best;
 if(!best){label.hidden=true;nearby.hidden=true;arrow.hidden=true;callBtn.hidden=true;}
 else if(changed){flash((best.name||'صاحبك')+' أقرب واحد ليك دلوقتي',4000)}
 return best;
}
globalThis.__gridoraRawPeers=()=>[...peers.values()].map(q=>({id:q.id,name:q.name,x:q.x,z:q.z,place:q.place,age:Math.round(performance.now()-q.at),hasTo:!!q.to}));
globalThis.__gridoraStreetPeers=()=>{const out=[];for(const q of peers.values()){if(!livePeer(q))continue;out.push({id:q.id,name:q.name,x:q.x,z:q.z,heading:(q.to&&q.to.heading)||0,mode:(q.to&&q.to.mode)||'walk',face:(q.to&&q.to.face)||1,phase:q.phase||0,moving:!!(q.to&&Math.hypot(q.to.x-q.x,q.to.z-q.z)>3)})}return out};
globalThis.__gridoraStreetPeer=()=>{const q=peer?.to;if(!q||peer.place||!Number.isFinite(peer.x)||performance.now()-peer.at>20000)return null;return {...q,x:peer.x,z:peer.z,phase,moving:Math.hypot(q.x-peer.x,q.z-peer.z)>3};};
open.addEventListener('click',()=>{status('');readAll();home().catch(e=>status(e.message));});
nearby.addEventListener('click',async()=>{if(!peer||!room)return;const name=peer.name;nearby.disabled=true;try{const c=await api(`/rooms/${room}/conversation`,{request_id:reqId()});status('');await chat(c.id,name)}catch(e){network(e.message)}finally{nearby.disabled=false}});
panel.addEventListener('keydown',e=>e.stopPropagation());
panel.addEventListener('keyup',e=>e.stopPropagation());
panel.addEventListener('close',()=>{++generation;selected='home';stopChatPoll();stopHomePoll();open.focus({preventScroll:true});});
window.addEventListener('pagehide',()=>{stopSocket();});
window.addEventListener('pageshow',e=>{if(e.persisted&&room)join(room);});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&room){if(selected==='chat'&&panel.open&&conv)void catchup(generation,conv);if(!ws&&retries>=6)join(room);}});
try{const saved=sessionStorage.getItem(cache);if(saved)void ensureSession().then(()=>join(saved),()=>network('اتصال الجولة مش متاح دلوقتي.'));}catch{}
requestAnimationFrame(tick);

})();}catch(e){console.error("multiplayer",e)}
