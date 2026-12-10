// Voice messages: record in the browser, show a live waveform, play back in the chat.

const TYPES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/aac'];
export const canRecord = () => !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);

// Starts recording. Returns { stop() → { blob, mime, duration, peaks }, cancel(), level() }.
export async function startRecording() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const mime = TYPES.find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 48000 } : undefined);
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);

  // Loudness over time, for the live meter and the saved waveform.
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = new AC();
  const src = ctx.createMediaStreamSource(stream);
  const an = ctx.createAnalyser();
  an.fftSize = 512;
  src.connect(an);
  const buf = new Uint8Array(an.fftSize);
  const samples = [];
  const level = () => {
    an.getByteTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += ((v - 128) / 128) ** 2;
    return Math.min(1, Math.sqrt(sum / buf.length) * 3.2);
  };
  const tick = setInterval(() => samples.push(level()), 80);
  const started = performance.now();
  rec.start(250);

  const finish = () => {
    clearInterval(tick);
    stream.getTracks().forEach((t) => t.stop());
    ctx.close().catch(() => {});
  };
  return {
    level,
    elapsed: () => (performance.now() - started) / 1000,
    cancel() {
      rec.onstop = null;
      if (rec.state !== 'inactive') rec.stop();
      finish();
    },
    stop() {
      return new Promise((resolve) => {
        rec.onstop = () => {
          finish();
          const type = (rec.mimeType || mime || 'audio/webm').split(';')[0];
          resolve({ blob: new Blob(chunks, { type }), mime: type, duration: (performance.now() - started) / 1000, peaks: squeeze(samples, 40) });
        };
        rec.stop();
      });
    },
  };
}

function squeeze(values, n) {
  if (!values.length) return Array(n).fill(0.15);
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i * values.length) / n);
    const b = Math.max(a + 1, Math.floor(((i + 1) * values.length) / n));
    out.push(Math.max(...values.slice(a, b)));
  }
  const top = Math.max(...out, 0.05);
  return out.map((v) => Math.max(0.08, Math.round((v / top) * 100) / 100));
}

export const fmtTime = (s) => {
  s = Math.max(0, Math.round(s || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// ---- Playback: one voice note plays at a time ----
let current = null; // { audio, el }
function setUi(el, audio) {
  const dur = audio.duration && isFinite(audio.duration) ? audio.duration : +el.dataset.duration || 0;
  const p = dur ? Math.min(1, audio.currentTime / dur) : 0;
  el.style.setProperty('--p', p);
  el.querySelectorAll('.vn-bars i').forEach((bar, i, all) => bar.classList.toggle('on', i / all.length < p));
  el.querySelector('.vn-time').textContent = fmtTime(audio.paused && !audio.currentTime ? dur : audio.currentTime);
}
export function toggleVoice(el) {
  if (current && current.el !== el) {
    current.audio.pause();
  }
  if (!el._audio) {
    const audio = new Audio(el.dataset.src);
    audio.preload = 'auto';
    audio.playbackRate = +el.dataset.rate || 1;
    audio.addEventListener('timeupdate', () => setUi(el, audio));
    audio.addEventListener('play', () => el.classList.add('playing'));
    audio.addEventListener('pause', () => el.classList.remove('playing'));
    audio.addEventListener('ended', () => {
      el.classList.remove('playing');
      audio.currentTime = 0;
      setUi(el, audio);
    });
    audio.addEventListener('error', () => {
      el.classList.remove('playing');
      el.classList.add('vn-error');
    });
    el._audio = audio;
  }
  const audio = el._audio;
  current = { audio, el };
  if (audio.paused) audio.play().catch(() => el.classList.add('vn-error'));
  else audio.pause();
}
export function seekVoice(el, fraction) {
  if (!el._audio) toggleVoice(el);
  const a = el._audio;
  const go = () => {
    const d = isFinite(a.duration) ? a.duration : +el.dataset.duration || 0;
    a.currentTime = Math.max(0, Math.min(d, d * fraction));
    setUi(el, a);
  };
  if (a.readyState >= 1) go();
  else a.addEventListener('loadedmetadata', go, { once: true });
}
export function cycleRate(el, btn) {
  const next = { 1: 1.5, 1.5: 2, 2: 1 }[+el.dataset.rate || 1];
  el.dataset.rate = next;
  btn.textContent = `${next}×`;
  if (el._audio) el._audio.playbackRate = next;
}

export function voiceBubble({ url, duration, peaks }) {
  const bars = (peaks && peaks.length ? peaks : Array(40).fill(0.3)).map((v) => `<i style="--h:${Math.max(0.12, v)}"></i>`).join('');
  return `<div class="vn" data-src="${url}" data-duration="${duration || 0}" data-rate="1">
    <button type="button" class="vn-play" data-vn="play" aria-label="Play voice message"><svg viewBox="0 0 24 24" class="vn-i-play"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg><svg viewBox="0 0 24 24" class="vn-i-pause"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg></button>
    <span class="vn-bars" data-vn="seek" aria-hidden="true">${bars}</span>
    <span class="vn-time">${fmtTime(duration)}</span>
    <button type="button" class="vn-rate" data-vn="rate" aria-label="Playback speed">1×</button>
  </div>`;
}
