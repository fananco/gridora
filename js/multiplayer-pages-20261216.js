/* Gridora friends for GitHub Pages. The live site's cookie client is unchanged. */
(() => {
'use strict';
if (location.origin !== 'https://fananco.github.io' || !location.pathname.startsWith('/gridora/')) return;
const base='https://gridora.sharena-afnan.workers.dev/api/multiplayer/v1';
const TKEY='gridora.pages.friends.v1';
let sessionToken='';
const rate=500;
const create=(tag,text,props={})=>{const e=document.createElement(tag);if(text)e.textContent=text;Object.assign(e,props);return e};
const open=create('button','الأصدقاء',{id:'mp-launch',type:'button',hidden:true});open.setAttribute('aria-haspopup','dialog');
const nearby=create('button','محادثة',{id:'mp-near',type:'button',hidden:true});
const nameTags=new Map();
const friendNotice=create('div','',{id:'mp-friend-notice',hidden:true});friendNotice.setAttribute('role','status');document.querySelector('#r').append(friendNotice);
const arrowName=create('span','',{className:'mp-arrow-name'});
const arrow=create('div','',{id:'mp-arrow',hidden:true});arrow.innerHTML='<svg class="mp-arrow-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6 19.4 11.2H15v10.2H9V11.2H4.6Z" fill="currentColor"/></svg>';arrow.append(arrowName);document.querySelector('#r').append(arrow);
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
const onlineSeen=new Map();let selectedFriend=null, lastDashboard=null, dashboardFlight=null, friendsBox=null, outgoingBox=null, friendStamp="", pendingStamp="", joinFlight=null, chatBox=null, chatFriendStamp=null;
const peers=new Map();
const reqId=()=>crypto.randomUUID();
async function api(path,body,method=body===undefined?'GET':'POST'){
 for(let i=0;;i++){
  const controller=new AbortController(); const timer=setTimeout(()=>controller.abort(),8000);
  try{const h={};if(body!==undefined)h['Content-Type']='application/json';if(sessionToken)h.Authorization='Bearer '+sessionToken;
  const r=await fetch(base+path,{method,credentials:'omit',cache:'no-store',signal:controller.signal,headers:h,...(body===undefined?{}:{body:JSON.stringify(body)})});if(r.status===204)return null;let d;try{d=await r.json()}catch{d={}}if(!r.ok)throw Object.assign(new Error(d.message||'اللعب مع الأصدقاء مش متاح دلوقتي.'),{status:r.status});return d;}
  catch(e){if(method==='GET'&&i<2&&(!e.status||e.status>=500)){await new Promise(r=>setTimeout(r,300*2**i+Math.random()*220));continue}if(!e.status)throw new Error('الاتصال اتأخر. حاولي تاني.');throw e;}finally{clearTimeout(timer);}
 }
}
function status(text){notice=text;const o=panel.querySelector('output');if(o)o.textContent=text;}
let friendNoticeTimer=null;const friendNotices=[];
function nextFriendNotice(){const text=friendNotices.shift();if(!text){friendNotice.hidden=true;friendNoticeTimer=null;return}friendNotice.textContent=text;friendNotice.hidden=false;friendNoticeTimer=setTimeout(nextFriendNotice,4500);}
function friendsNotice(text){markUnread(unread+1);if(friendNotices.length<6)friendNotices.push(text);if(friendNoticeTimer===null)nextFriendNotice();}
function action(text,fn,primary=false){const b=create('button',text,{type:'button',className:primary?'mp-primary':''});b.addEventListener('click',async()=>{b.disabled=true;try{await fn()}catch(e){status(e.message)}finally{b.disabled=false}});return b}
function box(title){const n=create('section');n.append(create('h3',title));panel.append(n);return n}
function row(parent,...nodes){const r=create('div','',{className:'mp-row'});r.append(...nodes);parent.append(r);return r}
function form(parent,placeholder,max,label,handler,value=''){
 const f=create('form','',{className:'mp-row'});const i=create('input','',{placeholder,maxLength:max,value,required:true});i.setAttribute('aria-label',placeholder);
 const b=create('button',label,{type:'submit',className:'mp-primary'});let key=null,prior='';
 f.append(i,b);parent.append(f);f.addEventListener('submit',async e=>{e.preventDefault();const v=i.value.trim();if(!v)return;if(!key||prior!==v){key=reqId();prior=v}b.disabled=true;try{await handler(v,key,i);key=null}catch(error){status(error.message)}finally{b.disabled=false}});return i;
}
function shell(title){panel.replaceChildren();panel.scrollTop=0;const head=create('header','',{className:'mp-head'});panel.append(head);const h=row(head,create('h2',title),action('إغلاق',()=>panel.close()));h.classList.add('mp-spread');const o=create('output',notice);o.setAttribute('aria-live','polite');head.append(o);}
let reqBox=null,reqIds='';
function renderRequests(items){
 if(!reqBox)return;
 const list=items||[];const ids=list.map(x=>x.id+':'+x.display_name).join(',');if(ids===reqIds)return;reqIds=ids;
 reqBox.replaceChildren();
 if(!list.length){reqBox.append(create('p','مفيش طلبات صداقة واردة.',{className:'mp-note'}));return}
 for(const f of list){const r=row(reqBox,create('strong',f.display_name));r.append(action('قبول الطلب',async()=>{await api(`/friends/requests/${f.id}/decision`,{decision:'accept',request_id:reqId()});status('قبلتي طلب الصداقة من '+f.display_name+'.');await updateDashboard(true)},true),action('رفض',async()=>{await api(`/friends/requests/${f.id}/decision`,{decision:'decline',request_id:reqId()});await updateDashboard(true)}));}
}
function drawDashboard(){
 if(!panel.open||selected!=='home'||!lastDashboard||!friendsBox||!outgoingBox)return;
 const d=lastDashboard;renderRequests(d.incoming);
 const stamp=d.friends.map(f=>{const p=peers.get(f.player_id);return [f.id,f.display_name,p?p.scene:f.scene,p?p.place:f.place,!!p||f.online,livePeer(p)].join(':')}).join(',');
 if(stamp!==friendStamp){
  friendStamp=stamp;friendsBox.replaceChildren();
  if(!d.friends.length)friendsBox.append(create('p','مفيش أصدقاء لسه.',{className:'mp-note'}));
  for(const f of [...d.friends].sort((a,b)=>Number(b.online)-Number(a.online))){
   const socket=peers.get(f.player_id), online=!!socket||f.online;
   const place=socket?socket.place:f.place, scene=socket?socket.scene:f.scene;
   const card=row(friendsBox);card.classList.add('mp-friend-card');const info=create('div','',{className:'mp-friend-info'});card.append(info);
   info.append(create('strong',f.display_name),create('span',online?'متصل الآن':'غير متصل',{className:'mp-badge '+(online?'mp-online':'mp-offline')}));
   if(online)info.append(create('small',place?'جوه '+(shops.get(place)||'محل'):scene==='3d'?'خارج الشارع':'في الشارع',{className:'mp-note'}));
   if(livePeer(socket))card.append(action('دليني عليه',()=>{selectedFriend=f.player_id;panel.close();flash('السهم بيوصلك لـ '+f.display_name,5000)},true));
   card.append(action('حظر',async()=>{if(confirm('تحظري '+f.display_name+'؟ ده هيوقف الظهور والشات.')){await api(`/friends/${f.id}/block`,{request_id:reqId()});peers.delete(f.player_id);pickPeer();status('تم الحظر.');await home()}}));
  }
 }
 const pending=d.outgoing.map(x=>x.id).join(',');
 if(pending!==pendingStamp){pendingStamp=pending;outgoingBox.replaceChildren();if(d.outgoing.length)d.outgoing.forEach(()=>row(outgoingBox,create('span','طلب مرسل',{className:'mp-badge mp-pending'}),create('span','في انتظار القبول',{className:'mp-note'})));else outgoingBox.append(create('p','مفيش طلبات مرسلة معلقة.',{className:'mp-note'}));}
}
function sayOnline(id,name,scene,place){
 const state=scene==='street'?(place?'inside':'street'):'online', prior=onlineSeen.get(id);
 if(!prior||prior==='offline'||(state==='street'&&prior!=='street'))friendsNotice(name+(place?' متصل الآن، جوه '+(shops.get(place)||'محل'):state==='street'?' دخل الشارع دلوقتي.':' متصل الآن.'));
 onlineSeen.set(id,state);
}
async function updateDashboard(force=false){
 if(!me)return;
 if(dashboardFlight){if(!force)return dashboardFlight;try{await dashboardFlight}catch{}return updateDashboard()}
 const task=(async()=>{
  const d=await api('/friends/dashboard');const prev=lastDashboard;lastDashboard=d;
  if(prev){
   const priorOut=new Set(prev.outgoing.map(f=>f.id)), priorIn=new Set(prev.incoming.map(f=>f.id));
   for(const f of d.friends)if(priorOut.has(f.id))friendsNotice(f.display_name+' قبل طلب الصداقة.');
   for(const f of d.incoming)if(!priorIn.has(f.id))friendsNotice('طلب صداقة جديد من '+f.display_name+'.');
  }else if(d.incoming.length)markUnread(unread+d.incoming.length);
  const ids=new Set(d.friends.map(f=>f.player_id));
  for(const id of peers.keys())if(!ids.has(id)){peers.delete(id);onlineSeen.delete(id);}
  for(const f of d.friends){if(f.online)sayOnline(f.player_id,f.display_name,f.scene,f.place);else if(!peers.has(f.player_id))onlineSeen.set(f.player_id,'offline');}
  pickPeer();drawDashboard();void refreshConversations().catch(()=>{});void autoJoin();return d;
 })();dashboardFlight=task;
 try{return await task}finally{if(dashboardFlight===task)dashboardFlight=null}
}
async function refreshConversations(){
 if(!panel.open||selected!=='home'||!chatBox||!lastDashboard)return;
 const box=chatBox, stamp=lastDashboard.friends.map(f=>f.id).join(',');if(stamp===chatFriendStamp)return;
 chatFriendStamp=stamp;
 try{const chats=await api('/conversations');if(box!==chatBox||!panel.open||selected!=='home'||stamp!==chatFriendStamp)return;box.replaceChildren();if(!chats.items.length)box.append(create('p','مفيش محادثات لسه.',{className:'mp-note'}));for(const entry of chats.items)row(box,action(entry.display_name,()=>chat(entry.id,entry.display_name)))}
 catch(e){if(box===chatBox&&stamp===chatFriendStamp)chatFriendStamp=null;throw e;}
}
async function home(){const g=++generation;selected='home';stopChatPoll();shell('الأصدقاء');if(!panel.open)panel.showModal();
 await ensureSession();if(g!==generation||!panel.open)return;
 friendsBox=create('div','',{className:'mp-friend-list'});box('أصحابي').append(friendsBox);friendStamp=null;
 reqBox=create('div','',{className:'mp-friend-list'});box('طلبات واردة').append(reqBox);reqIds=null;
 outgoingBox=create('div','',{className:'mp-friend-list'});box('طلبات مرسلة').append(outgoingBox);pendingStamp=null;
 const a=box('حسابي');const code=create('bdi',me.friend_code,{className:'mp-code'});row(a,code,action('نسخ الكود',async()=>{await navigator.clipboard.writeText(me.friend_code);status('اتنسخ الكود.')}));
 form(a,'اسمك في اللعبة',32,'حفظ الاسم',async(v,k)=>{await api('/me',{display_name:v,request_id:k},'PATCH');me.display_name=v;status('الاسم اتحفظ.')},me.display_name);
 a.append(create('p','الكود والشات مربوطين بالمتصفح ده. لو مسحتي بياناته مفيش استرداد.',{className:'mp-note'}));
 const add=box('إضافة صاحب');form(add,'كود صاحبك',8,'ابعتي طلب',async(v,k,i)=>{const r=await api('/friends/requests',{friend_code:v,request_id:k});i.value='';const st=r?.status;
  status(st==='already_friends'?'انتم أصحاب بالفعل.':st==='already_sent'?'الطلب وصل قبل كده ومستني القبول.':st==='incoming'?'فيه طلب منه بالفعل. اقبليه من «طلبات واردة».':st==='declined_recently'?'الطلب اترفض قريب. جرّبي تاني بعد يوم.':'الطلب اتبعت ومستني القبول.');await updateDashboard(true)});
 chatBox=create('div','',{className:'mp-friend-list'});box('المحادثات').append(chatBox);chatFriendStamp=null;
 drawDashboard();await updateDashboard();if(g!==generation||!panel.open)return;await refreshConversations();
}
async function openSession(){
 try { sessionToken=localStorage.getItem(TKEY)||sessionToken; } catch { throw new Error('اسمحي بتخزين بيانات الموقع عشان تلعبي مع أصحابك.'); }
 let result;
 try { result=await api('/session',{},'POST'); }
 catch (e) {
  if(!sessionToken||e.status!==401)throw e;
  // An expired identity may not be silently replaced with a new friend code.
  throw new Error('جلسة الأصدقاء انتهت. كود الأصدقاء القديم مش هيتغير تلقائيًا.');
 }
 if(result?.token){sessionToken=result.token;localStorage.setItem(TKEY,sessionToken);}
 if(!result?.player)throw new Error('اللعب مع الأصدقاء مش متاح دلوقتي.');
 return me=result.player;
}
function ensureSession(){if(me)return Promise.resolve(me);if(!ready)ready=(navigator.locks?.request ? navigator.locks.request(TKEY,openSession) : openSession()).finally(()=>ready=null);return ready}
function stopChatPoll(){clearInterval(chatPoll);chatPoll=null;}
function showMessages(nodes){const list=panel.querySelector('.mp-messages');if(!list)return;
 const closeToEnd=list.scrollHeight-list.scrollTop-list.clientHeight<50;list.replaceChildren(...nodes.map(x=>create('div',x.text,{className:'mp-bubble'+(x.sender===me.id?' mp-own':'')})));if(closeToEnd)list.scrollTop=list.scrollHeight;}
function merge(rows){const all=new Map(chatItems.map(x=>[x.seq,x]));for(const x of rows)all.set(x.seq,x);chatItems=[...all.values()].sort((a,b)=>a.seq-b.seq);showMessages(chatItems);}
async function chat(id,name){readAll();const g=++generation;stopChatPoll();selected='chat';conv=id;chatItems=[];nextBefore=null;shell('محادثة مع '+name);if(!panel.open)panel.showModal();row(panel,action('رجوع للأصدقاء',home));
 panel.append(create('p','الرسائل بتتحفظ لمدة 90 يوم.',{className:'mp-note'}));const older=action('رسائل أقدم',async()=>{const r=await api(`/conversations/${id}/messages?before=${nextBefore}`);nextBefore=r.next;older.hidden=nextBefore===null;merge(r.items)});older.hidden=true;panel.append(older,create('div','',{className:'mp-messages'}));
 form(panel,'اكتبي رسالة',1000,'إرسال',async(v,k,i)=>{status('جاري الإرسال…');try{const res=await api(`/conversations/${id}/messages`,{text:v,client_message_id:k});if(conv===id&&selected==='chat'){i.value='';merge([res]);status('الرسالة اتبعتت.')}}catch(e){throw new Error(e.message+' تقدري تعيدي نفس الإرسال.')} });
 const r=await api(`/conversations/${id}/messages`);if(g!==generation||!panel.open)return;nextBefore=r.next;older.hidden=nextBefore===null;merge(r.items);try{const l=await api('/conversations');for(const cc of l.items||[])if(cc.id===id)seenConv.set(id,Number(cc.seq||0))}catch(e){}
 chatPoll=setInterval(async()=>{if(document.hidden||selected!=='chat'||!panel.open||ws?.readyState===1)return;try{const r=await api(`/conversations/${id}/messages?after=${chatItems.at(-1)?.seq||0}`);if(g===generation)merge(r.items)}catch(e){if(g===generation)status(e.message)}},15000);
}
const game=globalThis.__city.multiplayer;
const shops=new Map(globalThis.__city.shops.map(p=>[p.id,p.name]));
const net=create('div','',{id:'mp-net',hidden:true});net.setAttribute('role','status');document.querySelector('#r').append(net);
const cache='gridora.street.room.v1';let deadline,keep,locationSent,phase=0;
function remember(id){try{if(id)sessionStorage.setItem(cache,id);else sessionStorage.removeItem(cache)}catch{}}
function network(text){if(networkState===text)return;networkState=text;net.textContent=text;net.hidden=!text;}
function removeTags(){for(const tag of nameTags.values())tag.remove();nameTags.clear();}
function clearPeer(){peers.clear();peer=null;removeTags();nearby.hidden=true;arrow.hidden=true;callBtn.hidden=true;}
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
setInterval(()=>{if(!document.hidden)void pollInbox()},12000);
setInterval(()=>{if(ws?.readyState===1&&!document.hidden)try{ws.send(JSON.stringify({type:'sync'}))}catch{}},10000);
async function autoJoin(){
 if(room||!me||joinFlight||game.state().intro||document.hidden)return;
 const list=lastDashboard?.friends||[];if(!list.length)return;
 const ordered=[...list].sort((a,b)=>Number(b.online)-Number(a.online));
 const job=(async()=>{
  for(const f of ordered){
   if(room)return;
   try{const t=await api('/friends/'+f.id+'/together',{request_id:reqId()});if(t?.room_id&&!room){join(t.room_id);return}}catch{}
  }
 })();
 joinFlight=job;try{await job}finally{if(joinFlight===job)joinFlight=null}
}
async function joinWhenReady(){
 if(game.state().intro||document.hidden)return;
 try{await ensureSession();await updateDashboard()}catch{}
}
setInterval(()=>{void joinWhenReady()},6000);
setTimeout(()=>{void joinWhenReady()},2000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void joinWhenReady()});
function join(id){if(!id)return;stopSocket();room=id;remember(id);retries=0;connect();}
async function connect(){
 const current=room;if(!current)return;
 network(retries?'الاتصال انقطع، بنحاول نرجع…':'بنوصل الجولة…');
 let ticket;
 try{const r=await api(`/rooms/${current}/street-ticket`,{},'POST');if(current!==room)return;ticket=r.ticket;
  clearTimeout(deadline);deadline=setTimeout(()=>{if(current===room)ended()},Math.max(5,r.expires-Date.now()));
 }catch(e){if(current!==room)return;if([401,404,410].includes(e.status)){ended('');void joinWhenReady();return;}retry(current);return;}
 const url=new URL(`${base}/rooms/${current}/live?version=gridora-street-1`);url.protocol='wss:';
 const s=new WebSocket(url,['gridora-pages-v1','ticket.'+ticket]);ws=s;
 connTimer=setTimeout(()=>{if(ws===s&&s.readyState===WebSocket.CONNECTING)s.close()},8000);
 s.onopen=()=>{if(ws!==s)return;clearTimeout(connTimer);sentPos=null;seq=0;locationSent=undefined;lastSend=0;retries=0;keep=setInterval(()=>{if(s.readyState===1&&!document.hidden)s.send('ping')},20000);network('');if(selected==='chat'&&panel.open&&conv)void catchup(generation,conv);};
 s.onmessage=e=>{if(ws!==s)return;let d;try{d=JSON.parse(e.data)}catch{return;}
  if(d.type==='snapshot'||d.type==='peer'){
   const incoming=d.type==='snapshot'?(d.peers||[]):[d];
   if(d.type==='snapshot'){
    const ids=new Set(incoming.map(x=>x.id));
    for(const id of peers.keys())if(!ids.has(id))peers.delete(id);
   }
   for(const p of incoming){
    const cur=peers.get(p.id)||{id:p.id};
    if(cur.place!==(p.place||null)||cur.scene!==p.scene){cur.to=null;cur.x=undefined;}
    cur.name=p.name;cur.scene=p.scene;cur.place=p.place||null;
    if(p.position)recordPosition(cur,p.position);
    peers.set(p.id,cur);sayOnline(p.id,p.name,p.scene,p.place);
   }
   pickPeer();drawDashboard();
  }else if(d.type==='position'&&peers.has(d.id)){
   const q=peers.get(d.id);const wasLive=livePeer(q);recordPosition(q,d.position);pickPeer();if(!wasLive)drawDashboard();
  }else if(d.type==='presence'&&peers.has(d.id)){
   const q=peers.get(d.id);q.place=d.place;q.to=null;q.x=undefined;
   if(!d.place)sayOnline(d.id,q.name,q.scene,null);else onlineSeen.set(d.id,'inside');
   pickPeer();drawDashboard();
  }else if(d.type==='left'&&peers.has(d.id)){
   peers.delete(d.id);onlineSeen.set(d.id,'offline');pickPeer();drawDashboard();void updateDashboard().catch(()=>{});
   if(!peer&&callState!=='idle'){closePC(true);flash('صاحبك خرج فالمكالمة قفلت.',6000)}
  }
  else if(d.type==='message'&&selected==='chat'&&panel.open&&conv===d.conversation)merge([d.message]);
  else if(d.type==='call')void onCallMsg(d);
 };
 s.onclose=e=>{if(ws!==s)return;ws=null;clearTimeout(connTimer);clearInterval(keep);clearPeer();if(e.code===1008){ended(e.reason==='DUPLICATE_CONNECTION'?'الجولة مفتوحة في تبويب تاني.':'الجولة مش متاحة دلوقتي.');return;}retry(current);};
}
function retry(current){if(retries>=6){network('الاتصال انقطع. افتحي الأصدقاء عشان ترجعي للجولة.');return;}network('الاتصال انقطع، بنحاول نرجع…');clearTimeout(connTimer);connTimer=setTimeout(()=>{if(current===room)void connect();},Math.min(30000,1000*2**retries++)+Math.random()*250);}
async function catchup(g,id){try{const r=await api(`/conversations/${id}/messages`);if(g===generation&&conv===id)merge(r.items)}catch{}}
function recordPosition(q,pos){if(!pos||!Number.isFinite(pos.x)||!Number.isFinite(pos.z))return;q.to=pos;q.at=performance.now();if(!Number.isFinite(q.x)){q.x=pos.x;q.z=pos.z;}}
function tick(t){
 requestAnimationFrame(tick);const p=game.state(),dt=Math.min(.08,(t-lastTick)/1000||0);lastTick=t;
 open.hidden=p.intro;document.body.toggleAttribute('data-mp-inside',!!p.place);
 if(p.intro||!room)return;
 if(ws?.readyState===1&&!document.hidden&&ws.bufferedAmount<10000){
  if(locationSent!==p.place){if(locationSent!==undefined||p.place)ws.send(JSON.stringify({type:'presence',place:p.place}));locationSent=p.place;sentPos=null;}
  if(!p.place&&t-lastSend>=rate){const changed=!sentPos||Math.hypot(p.x-sentPos.x,p.z-sentPos.z)>1||Math.abs(p.heading-sentPos.heading)>.08||p.mode!==sentPos.mode||p.face!==sentPos.face;
   if(changed||t-lastSend>=12500){lastSend=t;sentPos=p;ws.send(JSON.stringify({type:'position',seq:++seq,x:p.x,z:p.z,heading:p.heading,mode:p.mode,face:p.face}));}}
 }
 const q=peer?.to;
 const tracking=peers.get(selectedFriend);
 const guide=livePeer(tracking)?tracking:(livePeer(peer)?peer:null);
 for(const remote of peers.values()){
  const tag=nameTags.get(remote.id);
  if(p.place||!livePeer(remote)){if(tag){tag.remove();nameTags.delete(remote.id)}continue;}
  const jump=Math.hypot(remote.to.x-remote.x,remote.to.z-remote.z);const smooth=jump>380?1:1-Math.exp(-7*dt);remote.x+=(remote.to.x-remote.x)*smooth;remote.z+=(remote.to.z-remote.z)*smooth;
  remote.phase=(remote.phase||0)+(jump>2?dt*13:0);
  if(remote===peer)phase=remote.phase;
  const pt=game.project(remote.x,remote.z);
  if(pt.x<28||pt.x>innerWidth-28||pt.y<86||pt.y>innerHeight-20){if(tag)tag.hidden=true;continue;}
  const el=tag||create('span',remote.name,{className:'mp-peer-label'});
  if(!tag){document.querySelector('#r').append(el);nameTags.set(remote.id,el);}
  el.hidden=false;if(el.textContent!==remote.name)el.textContent=remote.name;el.style.left=`${pt.x}px`;el.style.top=`${pt.y}px`;
 }
 for(const [id,tag] of nameTags)if(!peers.has(id)){tag.remove();nameTags.delete(id);}
 arrow.hidden=true;
 if(!p.place&&guide){
  const friend=game.project(guide.x,guide.z), you=game.project(p.x,p.z);
  const dx=friend.x-you.x,dy=friend.y-you.y, away=Math.hypot(p.x-guide.x,p.z-guide.z);
  const inner=friend.x>=38&&friend.x<=innerWidth-38&&friend.y>=104&&friend.y<=innerHeight-38;
  if((away>140||!inner&&away>25)&&Number.isFinite(dx)&&Number.isFinite(dy)&&Math.hypot(dx,dy)>1){
   const cx=Math.max(73,Math.min(innerWidth-73,you.x)), cy=Math.max(144,Math.min(innerHeight-110,you.y));
   const edge=Math.min(73,innerWidth/5),left=edge,right=innerWidth-edge,top=144,bottom=Math.max(top+1,innerHeight-94);
   const k=Math.max(0,Math.min(dx>0?(right-cx)/dx:dx<0?(left-cx)/dx:Infinity,dy>0?(bottom-cy)/dy:dy<0?(top-cy)/dy:Infinity,inner?Math.max(.15,(Math.hypot(dx,dy)-42)/Math.hypot(dx,dy)):Infinity));
   arrow.style.left=`${cx+dx*k}px`;arrow.style.top=`${cy+dy*k}px`;
   arrow.firstElementChild.style.transform=`rotate(${Math.atan2(dy,dx)+Math.PI/2}rad)`;
   arrow.dataset.dist=Math.round(away);if(arrowName.textContent!==guide.name)arrowName.textContent=guide.name;
   arrow.hidden=false;
  }
 }
 callBtn.hidden=!(ws?.readyState===1&&peer?.scene==='street'&&!peer.place);
 nearby.hidden=!(ws?.readyState===1&&peer?.scene==='street'&&(p.place||peer.place||(q&&t-peer.at<20000&&Math.hypot(p.x-q.x,p.z-q.z)<=160)));
 if(p.place)open.hidden=!nearby.hidden;
}
function livePeer(q){return !!(q&&q.scene==='street'&&!q.place&&Number.isFinite(q.x)&&q.to&&performance.now()-q.at<=20000)}
function pickPeer(){
 const p=game.state();let best=null,bd=Infinity;
 for(const q of peers.values()){if(!livePeer(q))continue;const dd=Math.hypot(p.x-q.x,p.z-q.z);if(dd<bd){bd=dd;best=q}}
 peer=best;return best;
}
globalThis.__gridoraRawPeers=()=>[...peers.values()].map(q=>({id:q.id,name:q.name,x:q.x,z:q.z,place:q.place,age:Math.round(performance.now()-q.at),hasTo:!!q.to}));
globalThis.__gridoraStreetPeers=()=>{const out=[];for(const q of peers.values()){if(!livePeer(q))continue;out.push({id:q.id,name:q.name,x:q.x,z:q.z,heading:(q.to&&q.to.heading)||0,mode:(q.to&&q.to.mode)||'walk',face:(q.to&&q.to.face)||1,phase:q.phase||0,moving:!!(q.to&&Math.hypot(q.to.x-q.x,q.to.z-q.z)>3)})}return out};
globalThis.__gridoraStreetPeer=()=>{const q=peer?.to;if(!q||peer.place||!Number.isFinite(peer.x)||performance.now()-peer.at>20000)return null;return {...q,x:peer.x,z:peer.z,phase,moving:Math.hypot(q.x-peer.x,q.z-peer.z)>3};};
open.addEventListener('click',()=>{status('');readAll();home().catch(e=>status(e.message));});
nearby.addEventListener('click',async()=>{if(!peer||!room)return;const name=peer.name;nearby.disabled=true;try{const c=await api(`/rooms/${room}/conversation`,{request_id:reqId()});status('');await chat(c.id,name)}catch(e){network(e.message)}finally{nearby.disabled=false}});
panel.addEventListener('keydown',e=>e.stopPropagation());
panel.addEventListener('keyup',e=>e.stopPropagation());
panel.addEventListener('close',()=>{++generation;selected='home';stopChatPoll();open.focus({preventScroll:true});});
window.addEventListener('pagehide',()=>{stopSocket();});
window.addEventListener('pageshow',e=>{if(e.persisted&&room)join(room);});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&room){if(selected==='chat'&&panel.open&&conv)void catchup(generation,conv);if(!ws&&retries>=6)join(room);}});
try{const saved=sessionStorage.getItem(cache);if(saved)void ensureSession().then(()=>join(saved),()=>network('اتصال الجولة مش متاح دلوقتي.'));}catch{}
requestAnimationFrame(tick);

})();
