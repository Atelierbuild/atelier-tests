// Voice and video calls, available on every page.
//
// - Listens to the live event stream (/api/events) so a call can ring you anywhere in Atelier.
// - Shows the incoming-call card (with a ringtone) and the full-screen call.
// - Connects browsers directly with WebRTC; the server only passes the connection details along.
//   In group chats everyone connects to everyone (fine for a handful of people).
import { api } from './api.js';
import { icon } from './icons.js';
import { esc, avatar, toast, handleError } from './ui.js';

let me = null;
let es = null;
let current = null; // the call you're in
const ringing = new Map(); // callId -> incoming call card

// ---------- Live events ----------
// Each tab tells the server whether it's on screen, so your phone isn't buzzed about
// something you're already looking at.
const TAB = Math.random().toString(36).slice(2, 10);
const visible = () => (document.visibilityState === 'visible' ? 1 : 0);
document.addEventListener('visibilitychange', () => {
  if (es) api.post('/presence', { tab: TAB, visible: !!visible() }).catch(() => {});
});
function connect() {
  if (es || !window.EventSource) return;
  es = new EventSource(`/api/events?tab=${TAB}&visible=${visible()}`);
  const on = (type, fn) => es.addEventListener(type, (e) => {
    let data = {};
    try {
      data = JSON.parse(e.data);
    } catch {}
    fn(data);
    window.dispatchEvent(new CustomEvent('atelier:' + type, { detail: data }));
  });
  on('call-ring', incoming);
  on('call-end', (d) => {
    stopRinging(d.call_id);
    if (current && current.id === d.call_id) finish(d.reason);
  });
  on('call-answered-elsewhere', (d) => stopRinging(d.call_id));
  on('call-joined', (d) => current && current.id === d.call_id && joined(d));
  on('call-left', (d) => current && current.id === d.call_id && peerLeft(d.user_id));
  on('call-declined', (d) => current && current.id === d.call_id && declined(d));
  on('call-update', (d) => current && current.id === d.id && (current.info = d, renderStatus()));
  on('call-signal', (d) => current && current.id === d.call_id && signal(d.from, d.data).catch((e) => console.warn('call signal', e)));
  on('call-state', (d) => current && current.id === d.call_id && peerState(d));
  es.onerror = () => {
    // The browser reconnects by itself; nothing to do.
  };
}

// ---------- Ringtone (made in the browser, no file to load) ----------
let ringCtx = null;
let ringTimer = null;
function ringtone(on, outgoing = false) {
  clearInterval(ringTimer);
  ringTimer = null;
  if (!on) return;
  try {
    ringCtx = ringCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (ringCtx.state === 'suspended') ringCtx.resume().catch(() => {});
  } catch {
    return;
  }
  const beep = (f, at, len) => {
    const o = ringCtx.createOscillator();
    const g = ringCtx.createGain();
    o.frequency.value = f;
    o.connect(g).connect(ringCtx.destination);
    const t = ringCtx.currentTime + at;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(outgoing ? 0.05 : 0.12, t + 0.02);
    g.gain.setValueAtTime(outgoing ? 0.05 : 0.12, t + len - 0.05);
    g.gain.linearRampToValueAtTime(0, t + len);
    o.start(t);
    o.stop(t + len);
  };
  const play = () => {
    if (outgoing) beep(425, 0, 1.0);
    else {
      beep(880, 0, 0.18);
      beep(660, 0.22, 0.18);
      beep(880, 0.6, 0.18);
      beep(660, 0.82, 0.18);
      if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.([300, 200, 300]);
    }
  };
  play();
  ringTimer = setInterval(play, outgoing ? 3000 : 2400);
}

// ---------- Incoming call ----------
function incoming(call) {
  if (ringing.has(call.id) || (current && current.id === call.id)) return;
  const el = document.createElement('div');
  el.className = 'call-incoming';
  el.setAttribute('role', 'alertdialog');
  el.setAttribute('aria-label', `Incoming ${call.video ? 'video' : 'voice'} call from ${call.from.name}`);
  el.innerHTML = `
    <div class="call-in-who">${avatar(call.from, 'lg')}
      <span><strong>${esc(call.title || call.from.name)}</strong>
      <span class="call-in-sub">${icon(call.video ? 'video' : 'phone', 'icon-sm')} Incoming ${call.video ? 'video' : 'voice'} call${call.title && call.title !== call.from.name ? ` · ${esc(call.from.name)}` : ''}</span></span></div>
    <div class="call-in-actions">
      <button class="call-btn end" data-decline aria-label="Decline">${icon('phoneOff')}</button>
      <button class="call-btn accept" data-accept aria-label="Accept">${icon(call.video ? 'video' : 'phone')}</button>
    </div>`;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('in'));
  ringing.set(call.id, el);
  window.atelierDesktop?.attention(); // Mac app: bounce the Dock icon
  if (!current) ringtone(true);
  el.querySelector('[data-decline]').addEventListener('click', () => {
    stopRinging(call.id);
    api.post(`/calls/${call.id}/decline`).catch(() => {});
  });
  el.querySelector('[data-accept]').addEventListener('click', () => {
    stopRinging(call.id);
    if (current) return toast('Hang up your current call first.');
    answer(call);
  });
}
function stopRinging(id) {
  const el = ringing.get(id);
  if (el) {
    el.remove();
    ringing.delete(id);
  }
  if (!ringing.size && !(current && current.status === 'calling')) ringtone(false);
}

// ---------- Media ----------
async function getMedia(video) {
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: video ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } : false,
    });
  } catch (e) {
    if (video) {
      toast('Couldn’t use your camera, joining with voice only.');
      return getMedia(false);
    }
    toast(
      e && e.name === 'NotAllowedError'
        ? 'Atelier can’t use your microphone. Allow it in your browser’s site settings, then try again.'
        : 'Couldn’t find a microphone. You can still listen.'
    );
    return new MediaStream();
  }
}

// ---------- Starting, answering, leaving ----------
export async function startCall(conversationId, video = false, callTitle = '') {
  if (current) return toast('You’re already on a call.');
  if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) return toast('This browser can’t make calls. Try Chrome, Safari or Firefox.');
  connect();
  let r;
  try {
    r = await api.post(`/calls/${conversationId}/start`, { video });
  } catch (e) {
    return handleError(e);
  }
  if (r.join) return answer({ ...r.call, title: callTitle }, r.ice_servers);
  open({ ...r.call, title: callTitle }, r.ice_servers, 'calling');
  current.local = await getMedia(r.call.video);
  if (!current) return current?.local?.getTracks().forEach((t) => t.stop());
  showLocal();
  ringtone(true, true);
  if (r.offline) toast(r.offline === 1 && r.call.ringing.length === 1 ? 'They’re not online right now. They’ll see a missed call.' : 'Some people aren’t online right now.');
}

async function answer(call, ice) {
  if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) return toast('This browser can’t take calls. Try Chrome, Safari or Firefox.');
  open(call, ice || [], 'connecting');
  current.local = await getMedia(call.video);
  showLocal();
  let r;
  try {
    r = await api.post(`/calls/${call.id}/join`);
  } catch (e) {
    handleError(e);
    return finish('gone');
  }
  if (!current) return;
  current.ice = r.ice_servers;
  current.info = r.call;
  current.status = 'live';
  current.since = r.call.connected_at || Date.now();
  // You call each person already in the call.
  for (const uid of r.peers) await makePeer(uid, true);
  render();
}

export function hangUp() {
  if (!current) return;
  api.post(`/calls/${current.id}/leave`).catch(() => {});
  finish('left');
}

function finish(reason) {
  if (!current) return;
  const c = current;
  current = null;
  ringtone(false);
  clearInterval(c.timer);
  c.local?.getTracks().forEach((t) => t.stop());
  for (const p of c.peers.values()) p.pc.close();
  c.el.classList.add('out');
  setTimeout(() => c.el.remove(), 200);
  document.documentElement.classList.remove('in-call');
  window.removeEventListener('beforeunload', warnUnload);
  document.removeEventListener('click', guardLinks, true);
  const msg = { missed: 'No answer', declined: 'Call declined', gone: 'This call has ended', ended: 'Call ended' }[reason];
  if (msg && reason !== 'left') toast(msg);
  window.dispatchEvent(new CustomEvent('atelier:call-finished', { detail: { conversation_id: c.convId } }));
}

// Atelier pages are separate pages, so going to another one would drop the call.
function warnUnload(e) {
  e.preventDefault();
  e.returnValue = '';
}
function guardLinks(e) {
  const a = e.target.closest && e.target.closest('a[href]');
  if (!a || !current || a.target === '_blank' || current.el.contains(a)) return;
  if (!confirm('Leaving this page ends the call. Leave anyway?')) {
    e.preventDefault();
    e.stopPropagation();
  } else hangUp();
}

// ---------- Call screen ----------
function open(call, ice, status) {
  const el = document.createElement('div');
  el.className = 'call-screen' + (call.video ? ' is-video' : '');
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Call');
  document.body.appendChild(el);
  document.documentElement.classList.add('in-call');
  current = {
    id: call.id,
    convId: call.conversation_id,
    video: call.video,
    info: call,
    ice,
    status, // calling | connecting | live
    since: call.connected_at || 0,
    title: call.title || '',
    el,
    local: null,
    peers: new Map(), // uid -> { pc, stream, pending: [], user, muted, camera, state }
    muted: false,
    cameraOff: false,
  };
  window.addEventListener('beforeunload', warnUnload);
  document.addEventListener('click', guardLinks, true);
  render();
  requestAnimationFrame(() => el.classList.add('in'));
  current.timer = setInterval(renderStatus, 1000);
}

function others() {
  if (!current) return [];
  const ids = new Set([...current.peers.keys()]);
  return [...ids].map((id) => current.peers.get(id));
}
function title() {
  const c = current;
  const fromOthers = (c.info.participants || []).filter((u) => u.id !== me.id);
  if (c.info.from && c.info.from.id !== me.id && !fromOthers.length) return c.info.from.name;
  if (c.title) return c.title;
  return fromOthers.map((u) => u.name.split(' ')[0]).join(', ') || 'Call';
}

function render() {
  const c = current;
  if (!c) return;
  const peers = others();
  const n = peers.length;
  c.el.dataset.count = Math.min(n, 6);
  c.el.innerHTML = `
    <div class="call-top">
      <div class="call-title"><strong>${esc(title())}</strong><span class="call-status" id="call-status"></span></div>
    </div>
    <div class="call-stage">
      ${
        n
          ? `<div class="call-grid">${peers.map(tileHtml).join('')}</div>`
          : `<div class="call-waiting">${waitingAvatars()}</div>`
      }
      ${c.video ? `<video class="call-self${c.cameraOff ? ' off' : ''}" id="call-self" autoplay playsinline muted></video>` : ''}
    </div>
    <div class="call-bar">
      <button class="call-btn${c.muted ? ' on' : ''}" data-act="mute" aria-pressed="${c.muted}" aria-label="${c.muted ? 'Unmute' : 'Mute'}">${icon(c.muted ? 'micOff' : 'mic')}<span>${c.muted ? 'Unmute' : 'Mute'}</span></button>
      ${c.video ? `<button class="call-btn${c.cameraOff ? ' on' : ''}" data-act="camera" aria-pressed="${c.cameraOff}" aria-label="${c.cameraOff ? 'Turn camera on' : 'Turn camera off'}">${icon(c.cameraOff ? 'videoOff' : 'video')}<span>Camera</span></button>` : ''}
      ${c.video && hasManyCameras ? `<button class="call-btn" data-act="flip" aria-label="Switch camera">${icon('refresh')}<span>Flip</span></button>` : ''}
      <button class="call-btn end" data-act="end" aria-label="End call">${icon('phoneOff')}<span>End</span></button>
    </div>`;
  c.el.querySelector('.call-bar').addEventListener('click', onBar);
  for (const p of peers) attach(p);
  showLocal();
  renderStatus();
}
function waitingAvatars() {
  const who = current.info.from && current.info.from.id !== me.id ? [current.info.from] : current.info.ringing || [];
  return `<div class="call-avatar pulse">${who.length ? avatar(who[0], 'xl') : `<span class="call-avatar-icon">${icon(current.video ? 'video' : 'phone')}</span>`}</div>`;
}
function tileHtml(p) {
  const showVideo = current.video && p.camera !== false;
  return `<div class="call-tile${showVideo ? ' has-video' : ''}" data-peer="${p.user.id}">
    ${current.video ? `<video autoplay playsinline></video>` : `<audio autoplay></audio>`}
    <div class="call-tile-av">${avatar(p.user, 'xl')}</div>
    <span class="call-tile-name">${p.muted ? icon('micOff', 'icon-sm') : ''}${esc(p.user.name.split(' ')[0])}${p.state && p.state !== 'connected' ? ` · <em>${p.state === 'failed' ? 'can’t connect' : 'connecting…'}</em>` : ''}</span>
  </div>`;
}
function attach(p) {
  const tile = current.el.querySelector(`[data-peer="${p.user.id}"]`);
  if (!tile || !p.stream) return;
  const media = tile.querySelector('video, audio');
  if (media.srcObject !== p.stream) {
    media.srcObject = p.stream;
    media.play?.().catch(() => {});
  }
}
function showLocal() {
  const v = current && current.el.querySelector('#call-self');
  if (v && current.local && v.srcObject !== current.local) v.srcObject = current.local;
}
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function renderStatus() {
  const c = current;
  const el = c && c.el.querySelector('#call-status');
  if (!el) return;
  const connected = [...c.peers.values()].some((p) => p.state === 'connected');
  if (c.status === 'calling' && !c.peers.size) el.textContent = c.info.ringing?.length ? 'Ringing…' : 'Calling…';
  else if (!connected) {
    const failed = c.peers.size && [...c.peers.values()].every((p) => p.state === 'failed');
    el.textContent = failed ? 'Couldn’t connect. Their network may be blocking calls.' : 'Connecting…';
  } else el.textContent = fmt((Date.now() - (c.since || Date.now())) / 1000);
}

let hasManyCameras = false;
navigator.mediaDevices?.enumerateDevices?.().then((d) => (hasManyCameras = d.filter((x) => x.kind === 'videoinput').length > 1)).catch(() => {});

async function onBar(e) {
  const b = e.target.closest('[data-act]');
  if (!b || !current) return;
  const c = current;
  if (b.dataset.act === 'end') return hangUp();
  if (b.dataset.act === 'mute') {
    c.muted = !c.muted;
    c.local?.getAudioTracks().forEach((t) => (t.enabled = !c.muted));
  }
  if (b.dataset.act === 'camera') {
    c.cameraOff = !c.cameraOff;
    c.local?.getVideoTracks().forEach((t) => (t.enabled = !c.cameraOff));
  }
  if (b.dataset.act === 'flip') {
    const t = c.local?.getVideoTracks()[0];
    const facing = t?.getSettings().facingMode === 'environment' ? 'user' : 'environment';
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing } });
      const nt = s.getVideoTracks()[0];
      for (const p of c.peers.values()) p.pc.getSenders().find((x) => x.track && x.track.kind === 'video')?.replaceTrack(nt);
      if (t) {
        c.local.removeTrack(t);
        t.stop();
      }
      c.local.addTrack(nt);
      c.el.querySelector('#call-self').srcObject = c.local;
    } catch {
      toast('Couldn’t switch camera.');
    }
    return;
  }
  api.post(`/calls/${c.id}/state`, { muted: c.muted, camera: !c.cameraOff }).catch(() => {});
  render();
}

// ---------- WebRTC ----------
async function makePeer(uid, initiator) {
  const c = current;
  const user = (c.info.participants || []).find((u) => u.id === uid) || c.peers.get(uid)?.user || { id: uid, name: 'Someone' };
  const pc = new RTCPeerConnection({ iceServers: c.ice });
  const peer = { pc, user, stream: new MediaStream(), pending: [], state: 'connecting', muted: false, camera: true };
  c.peers.set(uid, peer);
  const tracks = c.local ? c.local.getTracks() : [];
  for (const t of tracks) pc.addTrack(t, c.local);
  // Still receive what's missing (no microphone, or no camera on a video call).
  if (initiator) {
    if (!tracks.some((t) => t.kind === 'audio')) pc.addTransceiver('audio', { direction: 'recvonly' });
    if (c.video && !tracks.some((t) => t.kind === 'video')) pc.addTransceiver('video', { direction: 'recvonly' });
  }
  pc.ontrack = (e) => {
    if (!peer.stream.getTracks().includes(e.track)) peer.stream.addTrack(e.track);
    attach(peer);
  };
  pc.onicecandidate = (e) => e.candidate && sendSignal(uid, { candidate: e.candidate.toJSON() });
  pc.onconnectionstatechange = () => {
    const s = pc.connectionState;
    if (s === 'connected') {
      if (current && current.status !== 'live') {
        current.status = 'live';
        current.since = current.since || Date.now();
      }
      ringtone(false);
    }
    if (s === 'failed') pc.restartIce?.();
    peer.state = s === 'connected' ? 'connected' : s === 'failed' ? 'failed' : peer.state;
    if (current) render();
  };
  if (initiator) {
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    sendSignal(uid, { sdp: pc.localDescription.toJSON() });
  }
  render();
  return peer;
}
function sendSignal(to, data) {
  if (!current) return;
  api.post(`/calls/${current.id}/signal`, { to, data }).catch(() => {});
}
async function signal(from, data) {
  const c = current;
  let peer = c.peers.get(from);
  if (data.sdp) {
    if (data.sdp.type === 'offer') {
      if (!peer) peer = await makePeer(from, false);
      await peer.pc.setRemoteDescription(data.sdp);
      const answer = await peer.pc.createAnswer();
      await peer.pc.setLocalDescription(answer);
      sendSignal(from, { sdp: peer.pc.localDescription.toJSON() });
    } else if (peer) {
      await peer.pc.setRemoteDescription(data.sdp);
    }
    for (const cand of peer.pending.splice(0)) await peer.pc.addIceCandidate(cand).catch(() => {});
  } else if (data.candidate) {
    if (!peer) {
      // A candidate arrived before the offer: keep it for the moment the connection exists.
      c.early = c.early || {};
      (c.early[from] = c.early[from] || []).push(data.candidate);
      return;
    }
    if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(data.candidate).catch(() => {});
    else peer.pending.push(data.candidate);
  }
  if (peer && c.early && c.early[from]) {
    for (const cand of c.early[from].splice(0)) {
      if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(cand).catch(() => {});
      else peer.pending.push(cand);
    }
  }
}

function joined(d) {
  current.info = d.call;
  ringtone(false);
  if (current.status === 'calling') current.status = 'connecting';
  // The newcomer sends the offer; make room for them now.
  render();
}
function peerLeft(uid) {
  const p = current.peers.get(uid);
  if (p) {
    p.pc?.close();
    current.peers.delete(uid);
    toast(`${p.user.name.split(' ')[0]} left the call`);
  }
  render();
}
function declined(d) {
  current.info = d.call;
  render();
}
function peerState(d) {
  const p = current.peers.get(d.user_id);
  if (!p) return;
  p.muted = d.muted;
  p.camera = d.camera;
  render();
}

export function inCall(convId) {
  return !!current && (convId == null || current.convId === convId);
}

export function initCalls(user) {
  me = user;
  if (!user) return;
  connect();
  window.AtelierCalls = { start: startCall, hangUp, inCall };
}
