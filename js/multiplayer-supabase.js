/* Gridora multiplayer powered by Supabase RPC + Realtime (Broadcast & Presence).
 * Works on Chrome, Edge, mobile, localhost, and GitHub Pages with no external worker dependency.
 * Uses ONLY the public project URL and publishable key; all DB tables have RLS enabled and zero direct grants.
 */
(() => {
'use strict';

if (window.__gridoraMpLoaded) return;
window.__gridoraMpLoaded = true;

const SUPABASE_URL = 'https://qsyzjfrtvlaeponppmkv.supabase.co';
const SUPABASE_KEY = 'sb_publishable_5oXVBMVqGxMHzB6nDTZvjA_GqVUKPZF';
const SUPABASE_CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/dist/umd/supabase.min.js';
const TKEY = 'gridora.sb.token.v1';
const RATE = 400;
const MAX_ROOM_CHANNELS = 8;
const ICE = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
];

const root = document.querySelector('#r');
const game = globalThis.__city?.multiplayer;
if (!root || !game) return;
const shops = new Map((globalThis.__city.shops || []).map((p) => [p.id, p.name]));

const create = (tag, text, props = {}) => {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  Object.assign(e, props);
  return e;
};

/* --- UI elements matching css/multiplayer.css & css/multiplayer-pages-20261216.css --- */
const open = create('button', 'الأصدقاء', { id: 'mp-launch', type: 'button', hidden: true });
open.setAttribute('aria-haspopup', 'dialog');
const nearby = create('button', 'محادثة', { id: 'mp-near', type: 'button', hidden: true });
const friendNotice = create('div', '', { id: 'mp-friend-notice', hidden: true });
friendNotice.setAttribute('role', 'status');
const arrowName = create('span', '', { className: 'mp-arrow-name' });
const arrow = create('div', '', { id: 'mp-arrow', hidden: true });
arrow.innerHTML = '<svg class="mp-arrow-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6 19.4 11.2H15v10.2H9V11.2H4.6Z" fill="currentColor"/></svg>';
arrow.append(arrowName);
const callBtn = create('button', 'شغّل المايك', { id: 'mp-call', type: 'button', hidden: true });
const callBar = create('div', '', { id: 'mp-callbar', hidden: true });
callBar.setAttribute('aria-live', 'polite');
const net = create('div', '', { id: 'mp-net', hidden: true });
net.setAttribute('role', 'status');
const remoteAudio = create('audio', '', { id: 'mp-remote' });
remoteAudio.autoplay = true;
remoteAudio.setAttribute('playsinline', '');
const panel = create('dialog', '', { id: 'mp-panel' });
panel.setAttribute('aria-label', 'الأصدقاء في جريدورا');
root.append(open, nearby, friendNotice, arrow, callBtn, callBar, net);
document.body.append(panel, remoteAudio);

/* --- State --- */
let sb = null;
let sbPromise = null;
let sessionToken = '';
let me = null;
let ready = null;
let notice = '';
let selected = 'home';
let conv = null; // current open room_id
let convName = '';
let chatItems = [];
let nextBefore = null;
let chatPoll = null;
let generation = 0;
let networkState = '';
let lastTick = 0;
let lastSend = 0;
let sentPos = null;
let lastPlaceSent;
let seq = 0;
let unread = 0;
let selectedFriend = null;
let lastDashboard = null;
let dashboardFlight = null;
let friendsBox = null;
let outgoingBox = null;
let reqBox = null;
let chatBox = null;
let friendStamp = null;
let pendingStamp = null;
let reqIds = null;
let chatFriendStamp = null;
let peer = null;
let phase = 0;
let flashTimer = null;
let friendNoticeTimer = null;
let heartbeatAt = 0;
let avatarSyncTimer = null;
let lastAvatarKey = '';

const AV_DEFAULTS = { body: 1, top: 6, pants: 5, hairStyle: 0, hairColor: 6, eyes: 0, eyeColor: 0 };
const AV_MAX = { body: 1, top: 7, pants: 6, hairStyle: 4, hairColor: 6, eyes: 4, eyeColor: 5 };
function normAvatar(av) {
  if (!av || typeof av !== 'object') return null;
  const out = {};
  for (const k of Object.keys(AV_DEFAULTS)) {
    const n = Number(av[k]);
    out[k] = Number.isInteger(n) && n >= 0 && n <= AV_MAX[k] ? n : AV_DEFAULTS[k];
  }
  return out;
}
function getMyAvatar() {
  try {
    const live = window.__grGetAvatar ? window.__grGetAvatar() : null;
    if (live) return normAvatar(live) || { ...AV_DEFAULTS };
    const saved = JSON.parse(localStorage.getItem('gr-avatar-v1') || 'null');
    return normAvatar(saved) || { ...AV_DEFAULTS };
  } catch {
    return { ...AV_DEFAULTS };
  }
}
function avatarKey(av) {
  const a = normAvatar(av);
  return a ? `${a.body}|${a.top}|${a.pants}|${a.hairStyle}|${a.hairColor}|${a.eyes}|${a.eyeColor}` : '';
}
function peerColor(id) {
  const palette = ['#75b7c2', '#e07a5f', '#81b29a', '#f2cc8f', '#8e9aaf', '#c08497'];
  let h = 0;
  const s = String(id || '');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return palette[h % palette.length];
}

const peers = new Map();       // player_id -> peer state
const rooms = new Map();       // room_id -> { ch, friendId, friendName, subscribed }
const onlineSeen = new Map();  // player_id -> 'offline' | 'online' | 'street' | 'inside'
const nameTags = new Map();    // player_id -> <span>
const seenConv = new Map();    // room_id -> last seq
const friendNotices = [];
const reqId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + '-' + Math.random().toString(16).slice(2));

/* --- WebRTC voice call state --- */
let pc = null;
let localStream = null;
let callState = 'idle';
let callPeerId = null;
let callPeerName = '';
let musicWasOn = false;
let muted = false;
let micGranted = false;
let peerMicOn = false;
let callTimer = null;
let pcMaking = false;

function getRoomForPlayer(playerId) {
  for (const [roomId, r] of rooms) {
    if (r.friendId === playerId) return { roomId, ...r };
  }
  return null;
}

function sendBroadcast(roomId, event, payload) {
  const entry = rooms.get(roomId);
  if (!entry || !entry.subscribed || !entry.ch) return false;
  try {
    entry.ch.send({ type: 'broadcast', event, payload });
    return true;
  } catch {
    return false;
  }
}

function callSend(action, payload, targetId) {
  const id = targetId || callPeerId || peer?.id;
  if (!id || !me) return;
  const rm = getRoomForPlayer(id);
  if (!rm) return;
  sendBroadcast(rm.roomId, 'call', { id: me.id, name: me.display_name, action, payload: payload || '' });
}

function pauseMusic() {
  try {
    if (window.__city?.musicOn?.()) {
      musicWasOn = true;
      window.__city.musicSet(false);
    }
  } catch {}
}

function resumeMusic() {
  if (!musicWasOn) return;
  musicWasOn = false;
  try { window.__city?.musicSet?.(true); } catch {}
}

function callUI() {
  callBtn.textContent = !micGranted ? 'شغّل المايك' : (muted ? 'المايك مقفول' : 'المايك شغال');
  callBtn.classList.toggle('mp-mic-on', micGranted && !muted);
  if (callState === 'idle') {
    callBar.hidden = true;
    callBar.replaceChildren();
    return;
  }
  callBar.hidden = false;
  const txt = callState === 'connecting'
    ? 'بنوصل الصوت مع ' + callPeerName + '…'
    : 'مكالمة صوتية مع ' + callPeerName + (muted ? ' — المايك عندك مقفول' : '') + (peerMicOn ? '' : ' — المايك عنده مقفول');
  if (callBar.textContent !== txt) callBar.textContent = txt;
}

function closePC(quiet) {
  clearTimeout(callTimer);
  callTimer = null;
  pcMaking = false;
  try { pc?.close(); } catch {}
  pc = null;
  callState = 'idle';
  callPeerId = null;
  try { remoteAudio.srcObject = null; } catch {}
  resumeMusic();
  callUI();
  if (!quiet) flash('المكالمة الصوتية قفلت.', 5000);
}

async function ensureMic() {
  if (localStream && micGranted) return true;
  try {
    localStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false,
    });
    micGranted = true;
    muted = false;
    return true;
  } catch (e) {
    flash(e && e.name === 'NotAllowedError'
      ? 'المايك مرفوض. اسمح بالمايك من إعدادات المتصفح وجرّب تاني.'
      : 'مش قادرين نوصل للمايك. جرّب تاني.', 8000);
    return false;
  }
}

function newPC(targetId) {
  const c = new RTCPeerConnection({ iceServers: ICE });
  c.onicecandidate = (e) => {
    if (e.candidate) callSend('signal', JSON.stringify({ kind: 'candidate', candidate: e.candidate }), targetId);
  };
  c.ontrack = (e) => {
    try {
      remoteAudio.srcObject = e.streams[0];
      remoteAudio.play?.().catch(() => {});
    } catch {}
    if (callState !== 'active') {
      callState = 'active';
      pauseMusic();
      callUI();
    }
  };
  c.onconnectionstatechange = () => {
    if (pc !== c) return;
    const st = c.connectionState;
    if (st === 'connected') {
      callState = 'active';
      pauseMusic();
      callUI();
      flash('الصوت وصل — اتكلم عادي.', 4000);
    } else if (st === 'failed') {
      flash('الصوت مش راضي يوصل. جرّب تاني بعد شوية.', 7000);
      closePC(true);
    }
  };
  return c;
}

async function offerNow() {
  if (pc || pcMaking || !micGranted || !peerMicOn || !peer) return;
  pcMaking = true;
  callPeerId = peer.id;
  callPeerName = peer.name || 'صاحبك';
  callState = 'connecting';
  callUI();
  try {
    pc = newPC(peer.id);
    for (const t of localStream.getTracks()) pc.addTrack(t, localStream);
    const o = await pc.createOffer();
    await pc.setLocalDescription(o);
    callSend('offer', JSON.stringify(pc.localDescription), peer.id);
    callTimer = setTimeout(() => {
      if (callState === 'connecting') {
        flash('الصوت مش راضي يوصل. اتأكد إن صاحبك فتح المايك.', 7000);
        closePC(true);
      }
    }, 20000);
  } catch {
    closePC(true);
    flash('مش قادرين نبدأ الصوت. جرّب تاني.', 6000);
  } finally {
    pcMaking = false;
  }
}

async function onCallMsg(expectedFriendId, d) {
  if (!d || d.id !== expectedFriendId) return;
  if (peer && d.id !== peer.id && callPeerId !== d.id) return;
  if (d.action === 'mic') {
    peerMicOn = true;
    callUI();
    const mine = me && peer && String(me.id) < String(peer.id);
    if (!mine) await offerNow();
  } else if (d.action === 'mute') {
    peerMicOn = d.payload !== 'off';
    callUI();
  } else if (d.action === 'offer') {
    if (!micGranted || !localStream) {
      callSend('mute', 'off', d.id);
      return;
    }
    peerMicOn = true;
    callPeerId = d.id;
    callPeerName = d.name || 'صاحبك';
    callState = 'connecting';
    callUI();
    try {
      if (pc) try { pc.close(); } catch {}
      pc = newPC(d.id);
      for (const t of localStream.getTracks()) pc.addTrack(t, localStream);
      await pc.setRemoteDescription(JSON.parse(d.payload));
      const a = await pc.createAnswer();
      await pc.setLocalDescription(a);
      callSend('answer', JSON.stringify(pc.localDescription), d.id);
    } catch {
      closePC(true);
    }
  } else if (d.action === 'answer') {
    if (!pc) return;
    try { await pc.setRemoteDescription(JSON.parse(d.payload)); } catch { closePC(true); }
  } else if (d.action === 'signal' && pc) {
    try {
      const g = JSON.parse(d.payload);
      if (g.kind === 'candidate') await pc.addIceCandidate(g.candidate);
      else if (g.kind === 'answer') await pc.setRemoteDescription(g);
    } catch {}
  } else if (d.action === 'end') {
    peerMicOn = false;
    if (pc) closePC(true);
    callUI();
  }
}

callBtn.addEventListener('click', async () => {
  if (!micGranted) {
    const ok = await ensureMic();
    if (!ok) return;
    callSend('mic', 'on');
    callUI();
    const mine = me && peer && String(me.id) < String(peer.id);
    if (peerMicOn && !mine) await offerNow();
    return;
  }
  muted = !muted;
  try { localStream?.getAudioTracks().forEach((x) => { x.enabled = !muted; }); } catch {}
  callSend('mute', muted ? 'off' : 'on');
  if (!muted) {
    const mine = me && peer && String(me.id) < String(peer.id);
    if (peerMicOn && !mine) await offerNow();
  }
  callUI();
});

globalThis.__gridoraCall = async () => {
  let bytes = null;
  try {
    if (pc) {
      const st = await pc.getStats();
      st.forEach((r) => { if (r.type === 'inbound-rtp' && r.kind === 'audio') bytes = r.bytesReceived || 0; });
    }
  } catch {}
  return {
    state: callState,
    mute: muted,
    mic: micGranted,
    peerMic: peerMicOn,
    conn: pc ? pc.connectionState : null,
    track: localStream?.getAudioTracks()[0]?.enabled,
    bytes,
    remoteTracks: remoteAudio.srcObject ? remoteAudio.srcObject.getAudioTracks().length : 0,
  };
};

/* --- Supabase SDK loader & RPC wrapper --- */
function loadScript(src, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-sb-sdk="1"]`);
    if (window.supabase?.createClient) return resolve();
    if (existing) {
      const timer = setTimeout(() => reject(new Error('الاتصال بخدمة الأصدقاء اتأخر.')), timeoutMs);
      existing.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
      existing.addEventListener('error', () => { clearTimeout(timer); reject(new Error('مش قادرين نحمّل خدمة الأصدقاء.')); }, { once: true });
      return;
    }
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.crossOrigin = 'anonymous';
    s.dataset.sbSdk = '1';
    const timer = setTimeout(() => { s.remove(); reject(new Error('الاتصال بخدمة الأصدقاء اتأخر.')); }, timeoutMs);
    s.onload = () => { clearTimeout(timer); resolve(); };
    s.onerror = () => { clearTimeout(timer); s.remove(); reject(new Error('مش قادرين نحمّل خدمة الأصدقاء. اتأكد من الإنترنت.')); };
    document.head.appendChild(s);
  });
}

async function ensureSupabase() {
  if (sb) return sb;
  if (!sbPromise) {
    sbPromise = (async () => {
      await loadScript(SUPABASE_CDN);
      if (!window.supabase?.createClient) throw new Error('خدمة الأصدقاء مش جاهزة دلوقتي.');
      sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        realtime: { params: { eventsPerSecond: 10 } },
      });
      return sb;
    })().catch((e) => { sbPromise = null; throw e; });
  }
  return sbPromise;
}

const ERR_AR = {
  UNAUTHORIZED: 'جلسة الأصدقاء انتهت. أعد تحميل الصفحة.',
  EXPIRED: 'جلسة الأصدقاء انتهت. كود الأصدقاء القديم مش هيتغير تلقائيًا.',
  FORBIDDEN: 'المحادثة دي مش متاحة.',
  NOT_FOUND: 'مفيش لاعب بالكود ده.',
  SELF: 'ده الكود بتاعك أنت.',
  BAD_TEXT: 'الرسالة لازم تكون بين حرف و1000 حرف.',
  BAD_DECISION: 'اختيار غير صحيح.',
};

async function rpc(name, params = {}) {
  const client = await ensureSupabase();
  const { data, error } = await client.rpc(name, params);
  if (error) {
    throw Object.assign(new Error('اللعب مع الأصدقاء مش متاح دلوقتي. حاول تاني.'), { code: error.code || 'RPC_ERROR' });
  }
  if (data && typeof data === 'object' && data.error) {
    throw Object.assign(new Error(data.message || ERR_AR[data.error] || 'حدث خطأ في الاتصال.'), { code: data.error });
  }
  return data;
}

/* --- Session --- */
async function openSession() {
  try {
    sessionToken = localStorage.getItem(TKEY) || sessionToken;
  } catch {
    throw new Error('اسمح بتخزين بيانات الموقع عشان تلعب مع أصحابك.');
  }
  let res;
  try {
    res = await rpc('gridora_session', { p_token: sessionToken || null });
  } catch (e) {
    if (sessionToken && e.code === 'EXPIRED') {
      // Never silently replace an existing identity with a new friend code.
      throw new Error(ERR_AR.EXPIRED);
    }
    throw e;
  }
  if (res?.token) {
    sessionToken = res.token;
    try { localStorage.setItem(TKEY, sessionToken); } catch {}
  }
  if (!res?.player) throw new Error('اللعب مع الأصدقاء مش متاح دلوقتي.');
  return (me = res.player);
}

function ensureSession() {
  if (me) return Promise.resolve(me);
  if (!ready) {
    ready = (navigator.locks?.request ? navigator.locks.request(TKEY, openSession) : openSession())
      .finally(() => { ready = null; });
  }
  return ready;
}

/* --- Notices & UI helpers --- */
function status(text) {
  notice = text;
  const o = panel.querySelector('output');
  if (o) o.textContent = text;
}

function network(text) {
  if (networkState === text) return;
  networkState = text;
  net.textContent = text;
  net.hidden = !text;
}

function flash(text, ms = 6500) {
  network(text);
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => {
    if (networkState === text) network('');
  }, ms);
}

function markUnread(n) {
  unread = n;
  try { open.classList.toggle('mp-unread', n > 0); } catch {}
}

function readAll() {
  markUnread(0);
  clearTimeout(flashTimer);
  network('');
}

function nextFriendNotice() {
  const text = friendNotices.shift();
  if (!text) {
    friendNotice.hidden = true;
    friendNoticeTimer = null;
    return;
  }
  friendNotice.textContent = text;
  friendNotice.hidden = false;
  friendNoticeTimer = setTimeout(nextFriendNotice, 4500);
}

function friendsNotice(text) {
  markUnread(unread + 1);
  if (friendNotices.length < 6) friendNotices.push(text);
  if (friendNoticeTimer === null) nextFriendNotice();
}

function action(text, fn, primary = false) {
  const b = create('button', text, { type: 'button', className: primary ? 'mp-primary' : '' });
  b.addEventListener('click', async () => {
    b.disabled = true;
    try { await fn(); } catch (e) { status(e.message); } finally { b.disabled = false; }
  });
  return b;
}

function box(title) {
  const n = create('section');
  n.append(create('h3', title));
  panel.append(n);
  return n;
}

function row(parent, ...nodes) {
  const r = create('div', '', { className: 'mp-row' });
  r.append(...nodes);
  parent.append(r);
  return r;
}

function form(parent, placeholder, max, label, handler, value = '') {
  const f = create('form', '', { className: 'mp-row' });
  const i = create('input', '', { placeholder, maxLength: max, value, required: true });
  i.setAttribute('aria-label', placeholder);
  const b = create('button', label, { type: 'submit', className: 'mp-primary' });
  let key = null;
  let prior = '';
  f.append(i, b);
  parent.append(f);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = i.value.trim();
    if (!v) return;
    if (!key || prior !== v) { key = reqId(); prior = v; }
    b.disabled = true;
    try {
      await handler(v, key, i);
      key = null;
    } catch (err) {
      status(err.message);
    } finally {
      b.disabled = false;
    }
  });
  return i;
}

function shell(title) {
  panel.replaceChildren();
  panel.scrollTop = 0;
  const head = create('header', '', { className: 'mp-head' });
  panel.append(head);
  const h = row(head, create('h2', title), action('إغلاق', () => panel.close()));
  h.classList.add('mp-spread');
  const o = create('output', notice);
  o.setAttribute('aria-live', 'polite');
  head.append(o);
}

/* --- Realtime peer tracking & room channels --- */
function livePeer(q) {
  return !!(q && q.scene === 'street' && !q.place && Number.isFinite(q.x) && q.to && performance.now() - q.at <= 20000);
}

function pickPeer() {
  const p = game.state();
  let best = null;
  let bd = Infinity;
  for (const q of peers.values()) {
    if (!livePeer(q)) continue;
    const dd = Math.hypot(p.x - q.x, p.z - q.z);
    if (dd < bd) { bd = dd; best = q; }
  }
  peer = best;
  if (!best) {
    nearby.hidden = true;
    arrow.hidden = true;
    callBtn.hidden = true;
  }
  return best;
}

function removeTags() {
  for (const tag of nameTags.values()) tag.remove();
  nameTags.clear();
}

function recordPosition(q, pos) {
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
  const prev = q.to;
  if (!prev || Math.hypot(pos.x - prev.x, pos.z - prev.z) > 1.5) q.lastMoveAt = performance.now();
  q.to = pos;
  q.at = performance.now();
  if (!Number.isFinite(q.x)) {
    q.x = pos.x;
    q.z = pos.z;
  }
}

function sayOnline(id, name, scene, place) {
  const state = scene === 'street' ? (place ? 'inside' : 'street') : 'online';
  const prior = onlineSeen.get(id);
  if (!prior || prior === 'offline' || (state === 'street' && prior !== 'street')) {
    friendsNotice(name + (place ? ' متصل الآن، جوه ' + (shops.get(place) || 'محل') : state === 'street' ? ' دخل الشارع دلوقتي.' : ' متصل الآن.'));
  }
  onlineSeen.set(id, state);
}

function teardownRoom(roomId) {
  const entry = rooms.get(roomId);
  if (!entry) return;
  rooms.delete(roomId);
  try { sb?.removeChannel(entry.ch); } catch {}
}

function teardownAllRooms() {
  if (callState !== 'idle') closePC(true);
  for (const roomId of [...rooms.keys()]) teardownRoom(roomId);
  peers.clear();
  peer = null;
  removeTags();
  nearby.hidden = true;
  arrow.hidden = true;
  callBtn.hidden = true;
}

function pushCurrentState(roomId) {
  if (!me) return;
  const p = game.state();
  const av = getMyAvatar();
  const entry = rooms.get(roomId);
  if (!entry || !entry.subscribed) return;
  try {
    entry.ch.track({ id: me.id, name: me.display_name, scene: 'street', place: p.place || null, avatar: av });
  } catch {}
  if (!p.place) {
    sendBroadcast(roomId, 'position', {
      id: me.id,
      name: me.display_name,
      avatar: av,
      seq: ++seq,
      x: p.x,
      z: p.z,
      heading: p.heading,
      mode: p.mode,
      face: p.face,
    });
  }
}

function broadcastMyAvatar(forceSave = false) {
  if (!me) return;
  const av = getMyAvatar();
  const key = avatarKey(av);
  if (!forceSave && key === lastAvatarKey) return;
  lastAvatarKey = key;
  const p = game.state();
  for (const [roomId, entry] of rooms) {
    if (!entry.subscribed) continue;
    try {
      entry.ch.track({ id: me.id, name: me.display_name, scene: 'street', place: p.place || null, avatar: av });
    } catch {}
    sendBroadcast(roomId, 'avatar', { id: me.id, name: me.display_name, avatar: av });
  }
  clearTimeout(avatarSyncTimer);
  avatarSyncTimer = setTimeout(() => {
    void rpc('gridora_update_profile', { p_token: sessionToken, p_scene: 'street', p_place: p.place || '', p_avatar: av }).catch(() => {});
  }, 220);
}

async function syncRooms(friends) {
  if (!me) return;
  await ensureSupabase();
  const sorted = [...(friends || [])]
    .sort((a, b) => Number(b.online) - Number(a.online))
    .slice(0, MAX_ROOM_CHANNELS);
  const desired = new Set(sorted.map((f) => f.room_id).filter(Boolean));

  for (const existingId of [...rooms.keys()]) {
    if (!desired.has(existingId)) {
      const old = rooms.get(existingId);
      teardownRoom(existingId);
      if (old && peers.has(old.friendId)) {
        peers.delete(old.friendId);
        onlineSeen.set(old.friendId, 'offline');
      }
    }
  }

  for (const f of sorted) {
    const dbAv = normAvatar(f.avatar);
    if (rooms.has(f.room_id)) {
      const cur = rooms.get(f.room_id);
      if (cur) cur.friendName = f.display_name;
      const pObj = peers.get(f.player_id);
      if (pObj && dbAv && !pObj.avatar) pObj.avatar = dbAv;
      continue;
    }
    if (!f.room_id) continue;
    const roomId = f.room_id;
    const friendId = f.player_id;
    const ch = sb.channel('gridora:room:' + roomId, {
      config: { broadcast: { self: false }, presence: { key: me.id } },
    });
    const entry = { ch, friendId, friendName: f.display_name, subscribed: false };
    rooms.set(roomId, entry);

    const ensurePeerObj = (name, av) => {
      const cur = peers.get(friendId) || { id: friendId, name: name || entry.friendName, scene: 'street', place: null, roomId, avatar: dbAv };
      cur.name = name || entry.friendName || cur.name;
      cur.roomId = roomId;
      const cleanAv = normAvatar(av);
      if (cleanAv) cur.avatar = cleanAv;
      else if (!cur.avatar && dbAv) cur.avatar = dbAv;
      peers.set(friendId, cur);
      return cur;
    };

    ch.on('presence', { event: 'sync' }, () => {
      const state = ch.presenceState();
      const pres = state[friendId]?.[0];
      if (pres) {
        const cur = ensurePeerObj(pres.name, pres.avatar);
        const nextPlace = pres.place || null;
        if (cur.place !== nextPlace) { cur.to = null; cur.x = undefined; }
        cur.scene = pres.scene || 'street';
        cur.place = nextPlace;
        sayOnline(friendId, cur.name, cur.scene, cur.place);
        pickPeer();
        drawDashboard();
      }
    });

    ch.on('presence', { event: 'join' }, ({ key }) => {
      if (key !== friendId || !me) return;
      const p = game.state();
      if (!p.place) {
        sendBroadcast(roomId, 'position', {
          id: me.id,
          name: me.display_name,
          avatar: getMyAvatar(),
          seq: ++seq,
          x: p.x,
          z: p.z,
          heading: p.heading,
          mode: p.mode,
          face: p.face,
        });
      }
    });

    ch.on('presence', { event: 'leave' }, ({ key }) => {
      if (key !== friendId) return;
      if (peers.has(friendId)) {
        peers.delete(friendId);
        onlineSeen.set(friendId, 'offline');
        pickPeer();
        drawDashboard();
        if (callPeerId === friendId && callState !== 'idle') {
          closePC(true);
          flash('صاحبك خرج فالمكالمة قفلت.', 6000);
        }
      }
    });

    ch.on('broadcast', { event: 'position' }, ({ payload }) => {
      if (!payload || payload.id !== friendId) return;
      const cur = ensurePeerObj(payload.name, payload.avatar);
      const wasLive = livePeer(cur);
      cur.scene = 'street';
      cur.place = null;
      recordPosition(cur, {
        x: payload.x,
        z: payload.z,
        heading: payload.heading,
        mode: payload.mode,
        face: payload.face,
      });
      pickPeer();
      if (!wasLive) drawDashboard();
    });

    ch.on('broadcast', { event: 'avatar' }, ({ payload }) => {
      if (!payload || payload.id !== friendId) return;
      ensurePeerObj(payload.name, payload.avatar);
    });

    ch.on('broadcast', { event: 'presence' }, ({ payload }) => {
      if (!payload || payload.id !== friendId) return;
      const cur = ensurePeerObj(payload.name, payload.avatar);
      cur.place = payload.place || null;
      cur.scene = payload.scene || 'street';
      cur.to = null;
      cur.x = undefined;
      if (!cur.place) sayOnline(friendId, cur.name, cur.scene, null);
      else onlineSeen.set(friendId, 'inside');
      pickPeer();
      drawDashboard();
    });

    ch.on('broadcast', { event: 'message' }, ({ payload }) => {
      if (!payload || payload.sender !== friendId || !payload.seq) return;
      seenConv.set(roomId, Math.max(seenConv.get(roomId) || 0, Number(payload.seq)));
      if (selected === 'chat' && panel.open && conv === roomId) {
        merge([payload]);
      } else {
        notifyMessage({ display_name: entry.friendName, last_text: payload.text });
      }
    });

    ch.on('broadcast', { event: 'call' }, ({ payload }) => {
      void onCallMsg(friendId, payload);
    });

    ch.subscribe((st) => {
      if (rooms.get(roomId) !== entry) return;
      entry.subscribed = st === 'SUBSCRIBED';
      if (entry.subscribed) {
        sentPos = null;
        pushCurrentState(roomId);
      }
    });
  }
}

/* --- Dashboard & friends UI --- */
function renderRequests(items) {
  if (!reqBox) return;
  const list = items || [];
  const ids = list.map((x) => x.id + ':' + x.display_name).join(',');
  if (ids === reqIds) return;
  reqIds = ids;
  reqBox.replaceChildren();
  if (!list.length) {
    reqBox.append(create('p', 'مفيش طلبات صداقة واردة.', { className: 'mp-note' }));
    return;
  }
  for (const f of list) {
    const r = row(reqBox, create('strong', f.display_name));
    r.append(
      action('قبول الطلب', async () => {
        await rpc('gridora_decide_request', { p_token: sessionToken, p_friendship_id: f.id, p_decision: 'accept' });
        status('قبلت طلب الصداقة من ' + f.display_name + '.');
        await updateDashboard(true);
      }, true),
      action('رفض', async () => {
        await rpc('gridora_decide_request', { p_token: sessionToken, p_friendship_id: f.id, p_decision: 'decline' });
        await updateDashboard(true);
      })
    );
  }
}

function drawDashboard() {
  if (!panel.open || selected !== 'home' || !lastDashboard || !friendsBox || !outgoingBox) return;
  const d = lastDashboard;
  renderRequests(d.incoming);
  const stamp = d.friends.map((f) => {
    const p = peers.get(f.player_id);
    return [f.id, f.display_name, p ? p.scene : f.scene, p ? p.place : f.place, !!p || f.online, livePeer(p)].join(':');
  }).join(',');
  if (stamp !== friendStamp) {
    friendStamp = stamp;
    friendsBox.replaceChildren();
    if (!d.friends.length) friendsBox.append(create('p', 'مفيش أصدقاء لسه.', { className: 'mp-note' }));
    for (const f of [...d.friends].sort((a, b) => Number(!!peers.get(b.player_id) || b.online) - Number(!!peers.get(a.player_id) || a.online))) {
      const socket = peers.get(f.player_id);
      const online = !!socket || f.online;
      const place = socket ? socket.place : f.place;
      const scene = socket ? socket.scene : f.scene;
      const card = row(friendsBox);
      card.classList.add('mp-friend-card');
      const info = create('div', '', { className: 'mp-friend-info' });
      card.append(info);
      info.append(
        create('strong', f.display_name),
        create('span', online ? 'متصل الآن' : 'غير متصل', { className: 'mp-badge ' + (online ? 'mp-online' : 'mp-offline') })
      );
      if (online) {
        info.append(create('small', place ? 'جوه ' + (shops.get(place) || 'محل') : scene === '3d' ? 'خارج الشارع' : 'في الشارع', { className: 'mp-note' }));
      }
      if (livePeer(socket)) {
        card.append(action('دلني عليه', () => {
          selectedFriend = f.player_id;
          panel.close();
          flash('السهم بيوصلك لـ ' + f.display_name, 5000);
        }, true));
      }
      if (f.room_id) {
        card.append(action('محادثة', () => chat(f.room_id, f.display_name)));
      }
      card.append(action('حظر', async () => {
        if (confirm('تحظر ' + f.display_name + '؟ ده هيوقف الظهور والشات.')) {
          await rpc('gridora_block_friend', { p_token: sessionToken, p_friendship_id: f.id });
          if (f.room_id) teardownRoom(f.room_id);
          peers.delete(f.player_id);
          pickPeer();
          status('تم الحظر.');
          await home();
        }
      }));
    }
  }
  const pending = d.outgoing.map((x) => x.id).join(',');
  if (pending !== pendingStamp) {
    pendingStamp = pending;
    outgoingBox.replaceChildren();
    if (d.outgoing.length) {
      d.outgoing.forEach(() => row(outgoingBox, create('span', 'طلب مرسل', { className: 'mp-badge mp-pending' }), create('span', 'في انتظار القبول', { className: 'mp-note' })));
    } else {
      outgoingBox.append(create('p', 'مفيش طلبات مرسلة معلقة.', { className: 'mp-note' }));
    }
  }
}

async function updateDashboard(force = false) {
  if (!me) return;
  if (dashboardFlight) {
    if (!force) return dashboardFlight;
    try { await dashboardFlight; } catch {}
    return updateDashboard();
  }
  const task = (async () => {
    const d = await rpc('gridora_dashboard', { p_token: sessionToken });
    const prev = lastDashboard;
    lastDashboard = d;
    if (prev) {
      const priorOut = new Set((prev.outgoing || []).map((f) => f.id));
      const priorIn = new Set((prev.incoming || []).map((f) => f.id));
      for (const f of d.friends || []) if (priorOut.has(f.id)) friendsNotice(f.display_name + ' قبل طلب الصداقة.');
      for (const f of d.incoming || []) if (!priorIn.has(f.id)) friendsNotice('طلب صداقة جديد من ' + f.display_name + '.');
    } else if ((d.incoming || []).length) {
      markUnread(unread + d.incoming.length);
    }
    const ids = new Set((d.friends || []).map((f) => f.player_id));
    for (const id of [...peers.keys()]) if (!ids.has(id)) { peers.delete(id); onlineSeen.delete(id); }
    for (const f of d.friends || []) {
      if (f.online) sayOnline(f.player_id, f.display_name, f.scene, f.place);
      else if (!peers.has(f.player_id)) onlineSeen.set(f.player_id, 'offline');
    }
    pickPeer();
    drawDashboard();
    void syncRooms(d.friends || []).catch(() => {});
    void refreshConversations().catch(() => {});
    return d;
  })();
  dashboardFlight = task;
  try { return await task; } finally { if (dashboardFlight === task) dashboardFlight = null; }
}

async function refreshConversations() {
  if (!panel.open || selected !== 'home' || !chatBox || !lastDashboard) return;
  const target = chatBox;
  const stamp = (lastDashboard.friends || []).map((f) => f.id).join(',');
  if (stamp === chatFriendStamp) return;
  chatFriendStamp = stamp;
  try {
    const chats = await rpc('gridora_list_conversations', { p_token: sessionToken });
    if (target !== chatBox || !panel.open || selected !== 'home' || stamp !== chatFriendStamp) return;
    target.replaceChildren();
    const items = chats?.items || [];
    if (!items.length) target.append(create('p', 'مفيش محادثات لسه.', { className: 'mp-note' }));
    for (const entry of items) {
      row(target, action(entry.display_name, () => chat(entry.id, entry.display_name)));
    }
  } catch (e) {
    if (target === chatBox && stamp === chatFriendStamp) chatFriendStamp = null;
    throw e;
  }
}

async function home() {
  const g = ++generation;
  selected = 'home';
  conv = null;
  stopChatPoll();
  shell('الأصدقاء');
  if (!panel.open) panel.showModal();
  try {
    await ensureSession();
  } catch (e) {
    if (g !== generation || !panel.open) return;
    status(e.message);
    if (String(e.message || '').includes('انتهت')) {
      const resetBox = box('استعادة');
      resetBox.append(create('p', 'الجلسة القديمة مش موجودة على السيرفر. لو تحب تعمل كود جديد اضغط تحت.', { className: 'mp-note' }));
      row(resetBox, action('ابدأ حساب جديد', async () => {
        try { localStorage.removeItem(TKEY); } catch {}
        sessionToken = '';
        me = null;
        ready = null;
        lastDashboard = null;
        status('');
        await home();
      }, true));
    }
    return;
  }
  if (g !== generation || !panel.open) return;
  friendsBox = create('div', '', { className: 'mp-friend-list' });
  box('أصحابي').append(friendsBox);
  friendStamp = null;
  reqBox = create('div', '', { className: 'mp-friend-list' });
  box('طلبات واردة').append(reqBox);
  reqIds = null;
  outgoingBox = create('div', '', { className: 'mp-friend-list' });
  box('طلبات مرسلة').append(outgoingBox);
  pendingStamp = null;
  const a = box('حسابي');
  const code = create('bdi', me.friend_code, { className: 'mp-code' });
  row(a, code, action('نسخ الكود', async () => {
    try {
      await navigator.clipboard.writeText(me.friend_code);
      status('اتنسخ الكود.');
    } catch {
      status('الكود بتاعك: ' + me.friend_code);
    }
  }));
  form(a, 'اسمك في اللعبة', 32, 'حفظ الاسم', async (v) => {
    const res = await rpc('gridora_update_profile', { p_token: sessionToken, p_name: v, p_scene: 'street', p_place: game.state().place || '', p_avatar: getMyAvatar() });
    me.display_name = res.display_name || v;
    for (const roomId of rooms.keys()) pushCurrentState(roomId);
    status('الاسم اتحفظ.');
  }, me.display_name);
  a.append(create('p', 'الكود والشات مربوطين بالمتصفح ده. لو مسحت بياناته مفيش استرداد.', { className: 'mp-note' }));
  const add = box('إضافة صاحب');
  form(add, 'كود صاحبك', 12, 'ابعت طلب', async (v, _k, i) => {
    const r = await rpc('gridora_send_request', { p_token: sessionToken, p_friend_code: v });
    i.value = '';
    const st = r?.status;
    status(
      st === 'already_friends' ? 'أنتم أصحاب بالفعل.' :
      st === 'already_sent' ? 'الطلب وصل قبل كده ومستني القبول.' :
      st === 'incoming' ? 'فيه طلب منه بالفعل. اقبله من «طلبات واردة».' :
      st === 'declined_recently' ? 'الطلب اترفض قريب. جرّب تاني بعد يوم.' :
      'الطلب اتبعت ومستني القبول.'
    );
    await updateDashboard(true);
  });
  chatBox = create('div', '', { className: 'mp-friend-list' });
  box('المحادثات').append(chatBox);
  chatFriendStamp = null;
  drawDashboard();
  await updateDashboard(true);
  if (g !== generation || !panel.open) return;
  await refreshConversations();
}

/* --- Chat UI --- */
function stopChatPoll() {
  clearInterval(chatPoll);
  chatPoll = null;
}

function showMessages(nodes) {
  const list = panel.querySelector('.mp-messages');
  if (!list) return;
  const closeToEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 50;
  list.replaceChildren(...nodes.map((x) => create('div', x.text, { className: 'mp-bubble' + (x.sender === me?.id ? ' mp-own' : '') })));
  if (closeToEnd) list.scrollTop = list.scrollHeight;
}

function merge(rows) {
  const all = new Map(chatItems.map((x) => [x.seq, x]));
  for (const x of rows || []) all.set(x.seq, x);
  chatItems = [...all.values()].sort((a, b) => Number(a.seq) - Number(b.seq));
  showMessages(chatItems);
}

async function chat(roomId, name) {
  readAll();
  const g = ++generation;
  stopChatPoll();
  selected = 'chat';
  conv = roomId;
  convName = name || 'صاحبك';
  chatItems = [];
  nextBefore = null;
  shell('محادثة مع ' + convName);
  if (!panel.open) panel.showModal();
  row(panel, action('رجوع للأصدقاء', home));
  const older = action('رسائل أقدم', async () => {
    const r = await rpc('gridora_get_messages', { p_token: sessionToken, p_room_id: roomId, p_before: nextBefore, p_limit: 40 });
    nextBefore = r.next;
    older.hidden = nextBefore === null;
    merge(r.items);
  });
  older.hidden = true;
  panel.append(older, create('div', '', { className: 'mp-messages' }));
  form(panel, 'اكتب رسالة', 1000, 'إرسال', async (v, k, i) => {
    status('جاري الإرسال…');
    try {
      const res = await rpc('gridora_send_message', { p_token: sessionToken, p_room_id: roomId, p_text: v, p_client_id: k });
      if (conv === roomId && selected === 'chat') {
        i.value = '';
        merge([res]);
        seenConv.set(roomId, Math.max(seenConv.get(roomId) || 0, Number(res.seq || 0)));
        sendBroadcast(roomId, 'message', res);
        status('الرسالة اتبعتت.');
      }
    } catch (e) {
      throw new Error(e.message + ' تقدر تعيد نفس الإرسال.');
    }
  });
  const r = await rpc('gridora_get_messages', { p_token: sessionToken, p_room_id: roomId, p_limit: 40 });
  if (g !== generation || !panel.open) return;
  nextBefore = r.next;
  older.hidden = nextBefore === null;
  merge(r.items);
  if (r.items?.length) seenConv.set(roomId, Math.max(seenConv.get(roomId) || 0, Number(r.items.at(-1).seq || 0)));
  // Safety-net polling if Realtime channel is reconnecting
  chatPoll = setInterval(async () => {
    if (document.hidden || selected !== 'chat' || !panel.open) return;
    const entry = rooms.get(roomId);
    if (entry?.subscribed) return;
    try {
      const after = chatItems.at(-1)?.seq || 0;
      const u = await rpc('gridora_get_messages', { p_token: sessionToken, p_room_id: roomId, p_after: after, p_limit: 40 });
      if (g === generation && u.items?.length) merge(u.items);
    } catch (e) {
      if (g === generation) status(e.message);
    }
  }, 10000);
}

/* --- Inbox & background presence heartbeat --- */
function notifyMessage(c) {
  markUnread(unread + 1);
  const raw = String(c.last_text || '').replace(/\s+/g, ' ').trim();
  const bodyTxt = /^[.\u2026\u00b7\s]+$/.test(raw) ? '' : raw;
  flash('رسالة من ' + (c.display_name || 'صاحبك') + ': ' + (bodyTxt ? (bodyTxt.length > 42 ? bodyTxt.slice(0, 42) + '…' : bodyTxt) : 'رسالة جديدة'));
}

async function pollInbox() {
  if (!me || document.hidden) return;
  try {
    const r = await rpc('gridora_list_conversations', { p_token: sessionToken });
    for (const c of r?.items || []) {
      const last = Number(c.seq || 0);
      const prev = seenConv.get(c.id);
      const mine = !c.last_sender || !me || c.last_sender === me.id;
      if (prev === undefined) {
        seenConv.set(c.id, last);
        if (last > 0 && !mine) notifyMessage(c);
        continue;
      }
      if (panel.open && selected === 'chat' && conv === c.id) {
        seenConv.set(c.id, last);
        continue;
      }
      if (last > prev) {
        seenConv.set(c.id, last);
        if (!mine) notifyMessage(c);
      }
    }
  } catch {}
}

async function heartbeat(force = false) {
  if (!me || document.hidden) return;
  const now = performance.now();
  if (!force && now - heartbeatAt < 20000) return;
  heartbeatAt = now;
  const p = game.state();
  const av = getMyAvatar();
  lastAvatarKey = avatarKey(av);
  try {
    await rpc('gridora_update_profile', { p_token: sessionToken, p_scene: 'street', p_place: p.place || '', p_avatar: av });
  } catch {}
}

async function bootPoll() {
  if (game.state().intro || document.hidden) return;
  try {
    await ensureSession();
    await heartbeat();
    await updateDashboard();
  } catch {}
}

setInterval(() => { void bootPoll(); }, 18000);
setInterval(() => { void pollInbox(); }, 16000);
setTimeout(() => { void bootPoll(); }, 1800);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void bootPoll();
});

/* --- Per-frame sync, interpolation, tags & guide arrow --- */
function tick(t) {
  requestAnimationFrame(tick);
  const p = game.state();
  const dt = Math.min(0.08, (t - lastTick) / 1000 || 0);
  lastTick = t;
  open.hidden = p.intro;
  document.body.toggleAttribute('data-mp-inside', !!p.place);
  if (p.intro) return;

  if (me && !document.hidden && rooms.size) {
    if (lastPlaceSent !== p.place) {
      if (lastPlaceSent !== undefined || p.place) {
        for (const [roomId, entry] of rooms) {
          if (!entry.subscribed) continue;
          try { entry.ch.track({ id: me.id, name: me.display_name, scene: 'street', place: p.place || null, avatar: getMyAvatar() }); } catch {}
          sendBroadcast(roomId, 'presence', { id: me.id, name: me.display_name, avatar: getMyAvatar(), scene: 'street', place: p.place || null });
        }
        void heartbeat(true);
      }
      lastPlaceSent = p.place;
      sentPos = null;
    }
    if (!p.place && t - lastSend >= RATE) {
      const changed = !sentPos
        || Math.hypot(p.x - sentPos.x, p.z - sentPos.z) > 1
        || Math.abs(p.heading - sentPos.heading) > 0.08
        || p.mode !== sentPos.mode
        || p.face !== sentPos.face;
      if (changed || t - lastSend >= 10000) {
        lastSend = t;
        sentPos = p;
        const payload = { id: me.id, name: me.display_name, avatar: getMyAvatar(), seq: ++seq, x: p.x, z: p.z, heading: p.heading, mode: p.mode, face: p.face };
        for (const roomId of rooms.keys()) sendBroadcast(roomId, 'position', payload);
      }
    }
  }

  const q = peer?.to;
  const tracking = peers.get(selectedFriend);
  const guide = livePeer(tracking) ? tracking : (livePeer(peer) ? peer : null);

  for (const remote of peers.values()) {
    const tag = nameTags.get(remote.id);
    if (p.place || !livePeer(remote)) {
      if (tag) { tag.remove(); nameTags.delete(remote.id); }
      continue;
    }
    const jump = Math.hypot(remote.to.x - remote.x, remote.to.z - remote.z);
    const smooth = jump > 380 ? 1 : 1 - Math.exp(-7 * dt);
    remote.x += (remote.to.x - remote.x) * smooth;
    remote.z += (remote.to.z - remote.z) * smooth;
    remote.phase = (remote.phase || 0) + (jump > 2 ? dt * 13 : 0);
    if (remote === peer) phase = remote.phase;
    const pt = game.project(remote.x, remote.z);
    if (pt.x < 28 || pt.x > innerWidth - 28 || pt.y < 86 || pt.y > innerHeight - 20) {
      if (tag) tag.hidden = true;
      continue;
    }
    const el = tag || create('span', remote.name, { className: 'mp-peer-label' });
    if (!tag) { root.append(el); nameTags.set(remote.id, el); }
    el.hidden = false;
    if (el.textContent !== remote.name) el.textContent = remote.name;
    el.style.left = `${pt.x}px`;
    el.style.top = `${pt.y}px`;
  }
  for (const [id, tag] of nameTags) {
    if (!peers.has(id)) { tag.remove(); nameTags.delete(id); }
  }

  arrow.hidden = true;
  if (!p.place && guide) {
    const friend = game.project(guide.x, guide.z);
    const you = game.project(p.x, p.z);
    const dx = friend.x - you.x;
    const dy = friend.y - you.y;
    const away = Math.hypot(p.x - guide.x, p.z - guide.z);
    const inner = friend.x >= 38 && friend.x <= innerWidth - 38 && friend.y >= 104 && friend.y <= innerHeight - 38;
    if ((away > 140 || (!inner && away > 25)) && Number.isFinite(dx) && Number.isFinite(dy) && Math.hypot(dx, dy) > 1) {
      const cx = Math.max(73, Math.min(innerWidth - 73, you.x));
      const cy = Math.max(144, Math.min(innerHeight - 110, you.y));
      const edge = Math.min(73, innerWidth / 5);
      const left = edge;
      const right = innerWidth - edge;
      const top = 144;
      const bottom = Math.max(top + 1, innerHeight - 94);
      const k = Math.max(0, Math.min(
        dx > 0 ? (right - cx) / dx : dx < 0 ? (left - cx) / dx : Infinity,
        dy > 0 ? (bottom - cy) / dy : dy < 0 ? (top - cy) / dy : Infinity,
        inner ? Math.max(0.15, (Math.hypot(dx, dy) - 42) / Math.hypot(dx, dy)) : Infinity
      ));
      arrow.style.left = `${cx + dx * k}px`;
      arrow.style.top = `${cy + dy * k}px`;
      arrow.firstElementChild.style.transform = `rotate(${Math.atan2(dy, dx) + Math.PI / 2}rad)`;
      arrow.dataset.dist = Math.round(away);
      if (arrowName.textContent !== guide.name) arrowName.textContent = guide.name;
      arrow.hidden = false;
    }
  }

  const peerRoom = peer?.roomId ? rooms.get(peer.roomId) : null;
  const subOk = !!peerRoom?.subscribed;
  callBtn.hidden = !(subOk && peer?.scene === 'street' && !peer.place);
  nearby.hidden = !(subOk && peer?.scene === 'street' && (p.place || peer.place || (q && t - peer.at < 20000 && Math.hypot(p.x - q.x, p.z - q.z) <= 160)));
  if (p.place) open.hidden = !nearby.hidden;
}

/* --- Public hooks consumed by js/street.js & diagnostics --- */
globalThis.__gridoraMpInfo = () => ({
  backend: 'supabase',
  rooms: rooms.size,
  subscribed: [...rooms.values()].filter((r) => r.subscribed).length,
  friends: lastDashboard?.friends?.length || 0,
  myCode: me?.friend_code || null,
});
globalThis.__gridoraRawPeers = () => [...peers.values()].map((q) => ({
  id: q.id, name: q.name, x: q.x, z: q.z, place: q.place, age: Math.round(performance.now() - (q.at || 0)), hasTo: !!q.to,
}));
globalThis.__gridoraStreetPeers = () => {
  const now = performance.now();
  const out = [];
  for (const q of peers.values()) {
    if (!livePeer(q)) continue;
    const dist = q.to ? Math.hypot(q.to.x - q.x, q.to.z - q.z) : 0;
    const moving = dist > 2 || now - (q.lastMoveAt || 0) < 480;
    out.push({
      id: q.id,
      name: q.name,
      x: q.x,
      z: q.z,
      heading: (q.to && q.to.heading) || 0,
      mode: (q.to && q.to.mode) || 'walk',
      face: (q.to && q.to.face) || 1,
      phase: q.phase || 0,
      moving,
      avatar: q.avatar || null,
      color: peerColor(q.id),
    });
  }
  return out;
};
globalThis.__gridoraStreetPeer = () => {
  const q = peer?.to;
  if (!q || peer.place || !Number.isFinite(peer.x) || performance.now() - peer.at > 20000) return null;
  return { ...q, x: peer.x, z: peer.z, phase, moving: Math.hypot(q.x - peer.x, q.z - peer.z) > 3 };
};

/* --- Event listeners --- */
open.addEventListener('click', () => {
  status('');
  readAll();
  home().catch((e) => status(e.message));
});
nearby.addEventListener('click', () => {
  if (!peer?.roomId) return;
  status('');
  chat(peer.roomId, peer.name).catch((e) => network(e.message));
});
panel.addEventListener('keydown', (e) => e.stopPropagation());
panel.addEventListener('keyup', (e) => e.stopPropagation());
panel.addEventListener('close', () => {
  ++generation;
  selected = 'home';
  conv = null;
  stopChatPoll();
  open.focus({ preventScroll: true });
});
window.addEventListener('gridora:avatar', () => { broadcastMyAvatar(false); });
window.addEventListener('gridora:gender', () => { broadcastMyAvatar(false); });
window.addEventListener('pagehide', () => { teardownAllRooms(); });
window.addEventListener('pageshow', (e) => { if (e.persisted && lastDashboard?.friends) void syncRooms(lastDashboard.friends); });

requestAnimationFrame(tick);
})();
