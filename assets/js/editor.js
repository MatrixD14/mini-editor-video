(() => {
'use strict';
window.addEventListener('error', (e) => {
  alert('Erro JavaScript: ' + e.message + '\nLinha: ' + e.lineno);
});
const MIN_CLIP_DURATION = 0.1;
const MIN_OVERLAY_DURATION = 0.2;
const PPS_LEVELS = [0.5, 1, 2, 5, 10, 20, 50];
const FRAME_MODE_PPS = 100;
const PAD_LEFT  = 60;
const PAD_RIGHT = 60;
const HISTORY_MAX = 80;
const $ = s => document.querySelector(s);
const video           = $('#preview');
const videoContainer  = $('#video-container');
const overlayLayer    = $('#overlay-layer');
const timelineScroll  = $('#timeline-scroll');
const timelineContent = $('#timeline-content');
const ruler           = $('#ruler');
const trackText       = $('#overlay-track-text');
const trackImage      = $('#overlay-track-image');
const trackMusic      = $('#overlay-track-music');
const playheadEl      = $('#playhead');
const playheadHandle  = playheadEl.querySelector('.playhead-handle');
const bufferingEl     = $('#buffering');
const zoomLabel       = $('#zoom-label');
const textModal       = $('#text-modal');
const cropModal       = $('#crop-modal');
const audioModal      = $('#audio-modal');
const cropImg         = $('#crop-img');
const cropSel         = $('#crop-selection');
const timelineNav     = $('#timeline-nav');
const timelineNavViewport = $('#timeline-nav-viewport');
let PPS = 1;
let zoomIndex = 1;
let suppressAutoScroll = false;
let editingOverlayId = null;
let isNewOverlay = false;
let originalOverlayState = null;
const state = {
  source: null,
  clips: [],
  overlays: [],
  music: [],
  currentClipIndex: 0,
  selectedOverlayId: null,
  playing: false,
  muted: false,
  vt: 0,
};
const audioEls = new Map();
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
function getFps() { return (state.source && state.source.fps) || 30; }
function formatTime(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const fps = Math.round(getFps()) || 30;
  const tf = Math.round(sec * fps);
  const f = tf % fps;
  const ts = Math.floor(tf / fps);
  const s = ts % 60, m = Math.floor(ts / 60) % 60, h = Math.floor(ts / 3600);
  return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}:${String(f).padStart(2,'0')}`;
}
/* ---------- MM:SS helpers ---------- */
function toMMSS(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}
function totalDuration() {
  return state.clips.reduce((a, c) => a + (c.sourceEnd - c.sourceStart), 0);
}
function getRulerStep(pps) {
  const targetSec = 110 / pps;
  const nice = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800];
  for (const v of nice) if (v >= targetSec) return v;
  return nice[nice.length - 1];
}
function updateTimeDisplay(vt) {
  $('#time-current').textContent = formatTime(vt);
  $('#time-total').textContent   = formatTime(totalDuration());
}
/* ---------- Undo/Redo ---------- */
const history = { stack: [], index: -1 };
function snapshot() {
  history.stack = history.stack.slice(0, history.index + 1);
  const s = {
    clips: state.clips.map(c => ({ sourceStart: c.sourceStart, sourceEnd: c.sourceEnd })),
    overlays: state.overlays.map(o => ({ ...o })),
    music: state.music.map(m => ({ ...m })),
    muted: state.muted,
  };
  history.stack.push(JSON.stringify(s));
  if (history.stack.length > HISTORY_MAX) history.stack.shift();
  history.index = history.stack.length - 1;
  updateUndoRedo();
}
function updateUndoRedo() {
  $('#btn-undo').disabled = history.index <= 0;
  $('#btn-redo').disabled = history.index >= history.stack.length - 1;
}
function restoreHistory(snap) {
  state.clips = snap.clips.map(c => ({ ...c }));
  state.overlays = snap.overlays.map(o => ({ ...o }));
  state.music = (snap.music || []).map(m => ({ ...m }));
  state.muted = snap.muted;
  video.muted = state.muted;
  $('#btn-mute').textContent = state.muted ? '🔇' : '🔊';
  $('#btn-mute').classList.toggle('active', state.muted);
  if (state.currentClipIndex >= state.clips.length) state.currentClipIndex = Math.max(0, state.clips.length - 1);
  state.vt = 0;
  if (state.clips[0]) video.currentTime = state.clips[0].sourceStart;
  relayout(); renderRuler(); renderOverlayPills(); renderOverlayElements();
  renderMusicPills(); renderMusicElements();
  positionOverlays(); updatePlayhead(); updateAllButtons(); syncMusic();
}
function doUndo() { if (history.index > 0) { history.index--; restoreHistory(JSON.parse(history.stack[history.index])); updateUndoRedo(); } }
function doRedo() { if (history.index < history.stack.length - 1) { history.index++; restoreHistory(JSON.parse(history.stack[history.index])); updateUndoRedo(); } }
$('#btn-undo').onclick = doUndo;
$('#btn-redo').onclick = doRedo;
/* ---------- Buffering ---------- */
function showBuffering(on) { if (bufferingEl) bufferingEl.style.display = on ? 'block' : 'none'; }
/* ---------- Navegador de timeline ---------- */
function updateNavViewport() {
  const contentW = timelineContent.offsetWidth;
  const viewW    = timelineScroll.clientWidth;
  if (contentW <= viewW + 2) { timelineNav.classList.remove('visible'); return; }
  timelineNav.classList.add('visible');
  const navW = timelineNav.clientWidth;
  const scrollLeft = timelineScroll.scrollLeft;
  const vpWidth = Math.max(36, (viewW / contentW) * navW);
  const vpLeft  = (scrollLeft / contentW) * navW;
  timelineNavViewport.style.left  = vpLeft + 'px';
  timelineNavViewport.style.width = vpWidth + 'px';
}
timelineNavViewport.addEventListener('pointerdown', (e) => {
  e.preventDefault(); e.stopPropagation();
  timelineNavViewport.setPointerCapture(e.pointerId);
  const startX  = e.clientX;
  const startScroll = timelineScroll.scrollLeft;
  const contentW = timelineContent.offsetWidth;
  const viewW    = timelineScroll.clientWidth;
  const navW     = timelineNav.clientWidth;
  const ratio    = contentW / navW;
  const onMove = (ev) => {
    const dx = (ev.clientX - startX) * ratio;
    timelineScroll.scrollLeft = Math.max(0, Math.min(contentW - viewW, startScroll + dx));
    updateNavViewport();
  };
  const onUp = () => {
    timelineNavViewport.removeEventListener('pointermove', onMove);
    timelineNavViewport.removeEventListener('pointerup', onUp);
    timelineNavViewport.removeEventListener('pointercancel', onUp);
  };
  timelineNavViewport.addEventListener('pointermove', onMove);
  timelineNavViewport.addEventListener('pointerup', onUp);
  timelineNavViewport.addEventListener('pointercancel', onUp);
});
timelineNav.addEventListener('pointerdown', (e) => {
  if (e.target === timelineNavViewport) return;
  e.preventDefault();
  const navRect = timelineNav.getBoundingClientRect();
  const navW = timelineNav.clientWidth;
  const clickPct = (e.clientX - navRect.left) / navW;
  const contentW = timelineContent.offsetWidth;
  const viewW = timelineScroll.clientWidth;
  const targetCenter = clickPct * contentW;
  timelineScroll.scrollLeft = Math.max(0, Math.min(contentW - viewW, targetCenter - viewW / 2));
  updateNavViewport();
});
/* ---------- Auto-scroll durante drag ---------- */
const dragScroll = { raf: null, pointerX: 0, fromX: null, active: false };
function startAutoScroll(pointerX, fromXFn) {
  dragScroll.active = true;
  dragScroll.pointerX = pointerX;
  dragScroll.fromX = fromXFn;
  if (!dragScroll.raf) tickAutoScroll();
}
function updateAutoScrollPointer(x) { dragScroll.pointerX = x; }
function stopAutoScroll() {
  dragScroll.active = false;
  if (dragScroll.raf) { cancelAnimationFrame(dragScroll.raf); dragScroll.raf = null; }
}
function tickAutoScroll() {
  if (!dragScroll.active) { dragScroll.raf = null; return; }
  const rect = timelineScroll.getBoundingClientRect();
  const edge = 60;
  const x = dragScroll.pointerX;
  let scrolled = false;
  if (x < rect.left + edge) {
    timelineScroll.scrollLeft = Math.max(0, timelineScroll.scrollLeft - 8);
    scrolled = true;
  } else if (x > rect.right - edge) {
    timelineScroll.scrollLeft = timelineScroll.scrollLeft + 8;
    scrolled = true;
  }
  if (scrolled && dragScroll.fromX) smoothSeek(dragScroll.fromX(x));
  dragScroll.raf = requestAnimationFrame(tickAutoScroll);
}
/* ---------- Preparar estado do editor ---------- */
function prepareSource(data) {
  state.source = data;
  state.clips = [];
  state.overlays = [];
  state.music = [];
  state.selectedOverlayId = null;
  state.currentClipIndex = 0;
  state.vt = 0;
  state.playing = false;
  state.muted = false;
  history.stack = [];
  history.index = -1;
  $('#preview-wrap').classList.remove('active');
  $('#result').style.display = 'none';
  $('#progress-bar').style.display = 'none';
  $('#status').textContent = '';
  $('#btn-mute').textContent = '🔊';
  $('#btn-mute').classList.remove('active');
}
/* ---------- Aguardar proxy ---------- */
function startEditing(proxyUrl) {
  video.src = proxyUrl;
  video.load();
  video.addEventListener('loadedmetadata', function onLoaded() {
    video.removeEventListener('loadedmetadata', onLoaded);
    const duration = Number(state.source.duration) || video.duration;
    if (!Number.isFinite(duration) || duration <= 0) {
      alert('Não foi possível identificar a duração do vídeo.');
      window.location.href = 'index.php';
      return;
    }
    state.clips = [{
      sourceStart: 0,
      sourceEnd: duration
    }];
    state.currentClipIndex = 0;
    state.vt = 0;
    video.currentTime = 0;
    $('#preview-wrap').classList.add('active');
    relayout();
    renderRuler();
    renderOverlayPills();
    renderOverlayElements();
    renderMusicPills();
    renderMusicElements();
    updateAllButtons();
    updateZoomLabel();
    updatePlayhead();

    snapshot();
  }, { once: true });
}
async function waitForProxy(jobId) {
  while (true) {
    const res = await fetch('api/status.php?id=' + jobId);
    const j = await res.json();
    if (j.status === 'done') {
      startEditing(j.proxy_url);
      return;
    }
    if (j.status === 'error') {
      $('#info').textContent = 'Erro no preview: ' + j.error;
      alert('Não foi possível gerar o preview.');
      window.location.href = 'index.php';
      return;
    }
    await new Promise(r => setTimeout(r, 800));
  }
}
/* ---------- Inicializar editor ---------- */
async function loadEditorProject() {
  const params = new URLSearchParams(window.location.search);
  const id = params.get('id');

  if (!id) {
    alert('Nenhum projeto foi informado.');
    window.location.href = 'index.php';
    return;
  }
  $('#info').textContent = 'Abrindo projeto...';
  try {
    const res = await fetch(
      'api/open_project.php?id=' + encodeURIComponent(id)
    );
    const data = await res.json();
    if (data.error) {
      alert(data.error);
      window.location.href = 'index.php';
      return;
    }
    prepareSource(data);
    $('#info').textContent = 'Gerando preview...';
    await waitForProxy(data.proxy_job);
  } catch (err) {
    alert('Erro ao abrir projeto: ' + err.message);
    window.location.href = 'index.php';
  }
}
loadEditorProject();
/* ---------- Zoom ---------- */
function findClosestLevel(t) {
  let b = 0, bd = Infinity;
  PPS_LEVELS.forEach((p, i) => { const d = Math.abs(p - t); if (d < bd) { bd = d; b = i; } });
  return b;
}
function updateZoomLabel() { zoomLabel.textContent = PPS >= 1 ? `${PPS} px/s` : `${PPS.toFixed(1)} px/s`; }
function setPPS(newPPS) {
  if (!state.clips.length) return;

  newPPS = clamp(
    newPPS,
    PPS_LEVELS[0],
    PPS_LEVELS[PPS_LEVELS.length - 1]
  );

  if (newPPS === PPS) {
    zoomIndex = findClosestLevel(PPS);
    return;
  }

  const oldPPS = PPS;

  const vCenter = (
    timelineScroll.scrollLeft +
    timelineScroll.clientWidth / 2 -
    PAD_LEFT
  ) / oldPPS;

  PPS = newPPS;
  zoomIndex = findClosestLevel(PPS);

  relayout();

  // Atualiza a rolagem antes de desenhar a régua.
  timelineScroll.scrollLeft = Math.max(
    0,
    PAD_LEFT + vCenter * PPS - timelineScroll.clientWidth / 2
  );

  renderRuler();
  renderOverlayPills();
  renderMusicPills();

  updatePlayhead();
  updateZoomLabel();
  positionOverlays();
  updateNavViewport();
}
function zoomIn()  { if (zoomIndex < PPS_LEVELS.length - 1) { zoomIndex++; setPPS(PPS_LEVELS[zoomIndex]); } }
function zoomOut() { if (zoomIndex > 0)                     { zoomIndex--; setPPS(PPS_LEVELS[zoomIndex]); } }
$('#btn-zoom-in').onclick = zoomIn;
$('#btn-zoom-out').onclick = zoomOut;
/* ---------- Layout ---------- */
function relayout() {
  const w = Math.max(PAD_LEFT + totalDuration() * PPS + PAD_RIGHT, timelineScroll.clientWidth);
  timelineContent.style.width = w + 'px';
  ruler.style.width = w + 'px';
  trackText.style.width = w + 'px';
  trackImage.style.width = w + 'px';
  trackMusic.style.width = w + 'px';
  updateNavViewport();
}
/* ---------- Régua ---------- */
function renderRuler() {
  ruler.innerHTML = '';

  if (!state.clips.length) return;

  const fragment = document.createDocumentFragment();

  const total = totalDuration();
  const step = getRulerStep(PPS);
  const vStart = 0;
  const vEnd = total;
  // Marcadores de cortes
  let cum = 0;

  for (let i = 0; i < state.clips.length - 1; i++) {
    cum += state.clips[i].sourceEnd - state.clips[i].sourceStart;

    const marker = document.createElement('div');
    marker.className = 'cut-marker';
    marker.style.left = (PAD_LEFT + cum * PPS) + 'px';

    fragment.appendChild(marker);
  }
  ruler.appendChild(fragment);
}
/* ---------- Tempo virtual ---------- */
function getVirtualTime() { return state.vt; }
function syncVtFromVideo() {
  let t = 0;
  for (let i = 0; i < state.currentClipIndex; i++) {
    const c = state.clips[i]; if (c) t += c.sourceEnd - c.sourceStart;
  }
  const c = state.clips[state.currentClipIndex];
  if (c) {
    const st = clamp(video.currentTime, c.sourceStart, c.sourceEnd);
    t += Math.max(0, st - c.sourceStart);
  }
  state.vt = t;
}
function updatePlayhead() {
  const vt = getVirtualTime();
  const px = PAD_LEFT + vt * PPS;
  playheadEl.style.left = px + 'px';
  if (!suppressAutoScroll) {
    const s = timelineScroll, pad = 40;
    if (px < s.scrollLeft) s.scrollLeft = Math.max(0, px - pad);
    else if (px > s.scrollLeft + s.clientWidth - pad) s.scrollLeft = px - s.clientWidth + pad;
  }
  updateTimeDisplay(vt);
  updateOverlayVisibility();
}
/* ---------- Seek ---------- */
let seekTargetVt = null, seekRaf = null, pendingSeekTarget = null, seekRetries = 0;
const MAX_SEEK_RETRIES = 5;
function isSeekable(t) {
  try { for (let j = 0; j < video.seekable.length; j++) if (t >= video.seekable.start(j) && t <= video.seekable.end(j)) return true; } catch (_) {}
  return false;
}
function applySeek(vt) {
  vt = clamp(vt, 0, totalDuration());
  if (!state.clips.length) return;
  if (PPS >= FRAME_MODE_PPS) { const fps = getFps(); vt = Math.round(vt * fps) / fps; vt = clamp(vt, 0, totalDuration()); }
  let cum = 0;
  for (let i = 0; i < state.clips.length; i++) {
    const c = state.clips[i], d = c.sourceEnd - c.sourceStart;
    if (vt <= cum + d || i === state.clips.length - 1) {
      state.currentClipIndex = i;
      const target = c.sourceStart + clamp(vt - cum, 0, d);
      state.vt = vt;
      playheadEl.style.left = (PAD_LEFT + vt * PPS) + 'px';
      updateTimeDisplay(vt);
      updateOverlayVisibility();
      updateAllButtons();
      if (Math.abs(video.currentTime - target) < 0.03) { syncMusic(); return; }
      pendingSeekTarget = target; seekRetries = 0;
      if (!isSeekable(target)) showBuffering(true);
      try { video.currentTime = target; } catch (_) { showBuffering(false); pendingSeekTarget = null; }
      syncMusic();
      return;
    }
    cum += d;
  }
}
function smoothSeek(vt) {
  seekTargetVt = vt;
  if (seekRaf) return;
  seekRaf = requestAnimationFrame(() => { seekRaf = null; if (seekTargetVt != null) applySeek(seekTargetVt); });
}
/* ---------- Playback ---------- */
function setPlaying(play) {
  if (play) {
    if (state.currentClipIndex >= state.clips.length) {
      state.currentClipIndex = 0; video.currentTime = state.clips[0].sourceStart;
    } else {
      const c = state.clips[state.currentClipIndex];
      if (video.currentTime < c.sourceStart || video.currentTime >= c.sourceEnd) video.currentTime = c.sourceStart;
    }
    state.playing = true;
    $('#btn-play').textContent = '||';
    syncMusic();
    video.play().catch(() => { state.playing = false; $('#btn-play').textContent = '▶'; });
    requestAnimationFrame(tick);
  } else {
  state.playing = false;
  $('#btn-play').textContent = '▶';
    video.pause();
    pauseAllMusic();
  }
}
function tick() {
  if (!state.playing) return;
  const c = state.clips[state.currentClipIndex];
  if (!c) { state.playing = false; return; }
  syncVtFromVideo();
  syncMusic();
  if (video.currentTime >= c.sourceEnd - 0.03) {
    if (state.currentClipIndex < state.clips.length - 1) {
      state.currentClipIndex++;
      video.currentTime = state.clips[state.currentClipIndex].sourceStart;
    } else {
      video.pause(); video.currentTime = c.sourceEnd;
      state.playing = false; $('#btn-play').textContent = '▶';
      pauseAllMusic();
      updatePlayhead(); return;
    }
  }
  updatePlayhead();
  requestAnimationFrame(tick);
}
$('#btn-play').onclick = () => { if (state.clips.length) setPlaying(!state.playing); };
video.addEventListener('play',  () => { if (!state.playing) { state.playing = true; $('#btn-play').textContent = '||'; requestAnimationFrame(tick); } });
video.addEventListener('pause', () => { if (state.playing) { state.playing = false; $('#btn-play').textContent = '▶'; updatePlayhead(); pauseAllMusic(); } });
video.addEventListener('seeking', () => {
  const c = state.clips[state.currentClipIndex]; if (!c) return;
  const t = video.currentTime;
  if (t < c.sourceStart - 0.5 || t > c.sourceEnd + 0.5) {
    const idx = state.clips.findIndex(cl => t >= cl.sourceStart && t <= cl.sourceEnd);
    if (idx >= 0) state.currentClipIndex = idx;
  }
});
video.addEventListener('seeked', () => { pendingSeekTarget = null; seekRetries = 0; showBuffering(false); syncMusic(); });
video.addEventListener('waiting', () => showBuffering(true));
video.addEventListener('stalled', () => showBuffering(true));
video.addEventListener('playing', () => showBuffering(false));
video.addEventListener('canplay', () => showBuffering(false));
video.addEventListener('progress', () => {
  if (pendingSeekTarget === null) return;
  if (seekRetries >= MAX_SEEK_RETRIES) { pendingSeekTarget = null; showBuffering(false); return; }
  if (Math.abs(video.currentTime - pendingSeekTarget) > 0.5) { seekRetries++; try { video.currentTime = pendingSeekTarget; } catch (_) {} }
  else pendingSeekTarget = null;
});
window.addEventListener('resize', () => {
  if (!state.clips.length) { positionOverlays(); return; }
  relayout();
  renderRuler();
  renderOverlayPills();
  renderMusicPills();
  positionOverlays();
  updatePlayhead();
  updateNavViewport();
});
/* ---------- Régua: tap = seek ---------- */
ruler.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  const rect = ruler.getBoundingClientRect();
  const startX = e.clientX;
  const seekVt = (startX - rect.left - PAD_LEFT) / PPS;
  let moved = false, cancelled = false;
  const onMove = (ev) => { if (Math.abs(ev.clientX - startX) > 8) moved = true; };
  const onUp = () => {
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onCancel);
    if (!moved && !cancelled) smoothSeek(seekVt);
  };
  const onCancel = () => { cancelled = true; document.removeEventListener('pointermove', onMove); document.removeEventListener('pointerup', onUp); document.removeEventListener('pointercancel', onCancel); };
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onUp);
  document.addEventListener('pointercancel', onCancel);
});
/* ---------- Playhead handle ---------- */
playheadHandle.addEventListener('pointerdown', (e) => {
  e.preventDefault(); e.stopPropagation();
  playheadHandle.setPointerCapture(e.pointerId);
  suppressAutoScroll = true;
  const fromX = (x) => {
    const r = timelineContent.getBoundingClientRect();
    return clamp((x - r.left - PAD_LEFT) / PPS, 0, totalDuration());
  };
  smoothSeek(fromX(e.clientX));
  startAutoScroll(e.clientX, fromX);
  const onMove = (ev) => {
    updateAutoScrollPointer(ev.clientX);
    smoothSeek(fromX(ev.clientX));
  };
  const onUp = () => {
    suppressAutoScroll = false;
    stopAutoScroll();
    playheadHandle.removeEventListener('pointermove', onMove);
    playheadHandle.removeEventListener('pointerup', onUp);
    playheadHandle.removeEventListener('pointercancel', onUp);
    if (seekTargetVt != null) applySeek(seekTargetVt);
  };
  playheadHandle.addEventListener('pointermove', onMove);
  playheadHandle.addEventListener('pointerup', onUp);
  playheadHandle.addEventListener('pointercancel', onUp);
});
/* ---------- Tap / double-tap ---------- */
let lastTapId = null, lastTapTime = 0;
function isDoubleTap(id) {
  const now = Date.now();
  if (lastTapId === id && now - lastTapTime < 400) {
    lastTapId = null; lastTapTime = 0;
    return true;
  }
  lastTapId = id; lastTapTime = now;
  return false;
}
/* ---------- Botões de clipe + overlay ---------- */
function updateAllButtons() {
  const idx = state.currentClipIndex;
  $('#btn-delete').disabled     = state.clips.length <= 1;
  $('#btn-move-left').disabled  = state.clips.length <= 1 || idx <= 0;
  $('#btn-move-right').disabled = state.clips.length <= 1 || idx >= state.clips.length - 1;
  const hasOv = !!state.selectedOverlayId;
  $('#btn-overlay-front').disabled = !hasOv;
  $('#btn-overlay-back').disabled  = !hasOv;
}
function doSplit() {
  if (!state.clips.length) return;
  const vt = getVirtualTime();
  let cum = 0;
  for (let i = 0; i < state.clips.length; i++) {
    const c = state.clips[i], d = c.sourceEnd - c.sourceStart;
    if (vt <= cum + d) {
      const off = vt - cum;
      if (off < MIN_CLIP_DURATION || off > d - MIN_CLIP_DURATION) return;
      const split = c.sourceStart + off;
      const nc = { sourceStart: split, sourceEnd: c.sourceEnd };
      c.sourceEnd = split;
      state.clips.splice(i + 1, 0, nc);
      state.currentClipIndex = i;
      relayout(); renderRuler(); updatePlayhead(); updateAllButtons(); snapshot();
      return;
    }
    cum += d;
  }
}
$('#btn-split').onclick = doSplit;
function doDelete() {
  if (state.clips.length <= 1) return;
  state.clips.splice(state.currentClipIndex, 1);
  if (state.currentClipIndex >= state.clips.length) state.currentClipIndex = state.clips.length - 1;
  state.vt = 0; if (state.clips[0]) video.currentTime = state.clips[0].sourceStart;
  relayout(); renderRuler(); updatePlayhead(); updateAllButtons(); snapshot();
}
$('#btn-delete').onclick = doDelete;
function moveCurrent(delta) {
  const i = state.currentClipIndex, j = i + delta;
  if (j < 0 || j >= state.clips.length) return;
  [state.clips[i], state.clips[j]] = [state.clips[j], state.clips[i]];
  state.currentClipIndex = j;
  let vt = 0; for (let k = 0; k < j; k++) vt += state.clips[k].sourceEnd - state.clips[k].sourceStart;
  state.vt = vt; video.currentTime = state.clips[j].sourceStart;
  relayout(); renderRuler(); updatePlayhead(); updateAllButtons(); snapshot();
}
$('#btn-move-left').onclick  = () => moveCurrent(-1);
$('#btn-move-right').onclick = () => moveCurrent(1);
function toggleMute() {
  state.muted = !state.muted;
  video.muted = state.muted;
  const b = $('#btn-mute');
  b.textContent = state.muted ? '🔇' : '🔊';
  b.classList.toggle('active', state.muted);
  snapshot();
}
$('#btn-mute').onclick = toggleMute;
/* ---------- Hierarquia ---------- */
function moveOverlayForward() {
  if (!state.selectedOverlayId) return;
  const idx = state.overlays.findIndex(o => o.id === state.selectedOverlayId);
  if (idx < 0 || idx >= state.overlays.length - 1) return;
  [state.overlays[idx], state.overlays[idx + 1]] = [state.overlays[idx + 1], state.overlays[idx]];
  renderOverlayElements(); renderOverlayPills(); updateOverlayVisibility(); snapshot();
}
function moveOverlayBackward() {
  if (!state.selectedOverlayId) return;
  const idx = state.overlays.findIndex(o => o.id === state.selectedOverlayId);
  if (idx <= 0) return;
  [state.overlays[idx], state.overlays[idx - 1]] = [state.overlays[idx - 1], state.overlays[idx]];
  renderOverlayElements(); renderOverlayPills(); updateOverlayVisibility(); snapshot();
}
$('#btn-overlay-front').onclick = moveOverlayForward;
$('#btn-overlay-back').onclick  = moveOverlayBackward;
/* ---------- Overlays: pílulas ---------- */
function renderOverlayPills() {
  trackText.innerHTML = '<span class="track-label">T</span>';
  trackImage.innerHTML = '<span class="track-label">🖼</span>';
  if (!state.clips.length) return;
  state.overlays.forEach(ov => {
    const track = ov.type === 'text' ? trackText : trackImage;
    const el = document.createElement('div');
    el.className = 'overlay-pill ' + ov.type;
    if (ov.id === state.selectedOverlayId) el.classList.add('selected');
    el.style.left = (PAD_LEFT + ov.tStart * PPS) + 'px';
    el.style.width = Math.max(16, (ov.tEnd - ov.tStart) * PPS) + 'px';
    const label = document.createElement('span');
    label.style.overflow = 'hidden'; label.style.textOverflow = 'ellipsis';
    label.style.pointerEvents = 'none'; label.style.whiteSpace = 'nowrap';
    label.textContent = ov.type === 'text' ? (ov.text || '').slice(0, 20) : '🖼';
    el.appendChild(label);
    const lh = document.createElement('div');
    lh.className = 'ov-handle left';
    lh.addEventListener('pointerdown', e => startOverlayDrag(e, ov, 'left'));
    el.appendChild(lh);
    const rh = document.createElement('div');
    rh.className = 'ov-handle right';
    rh.addEventListener('pointerdown', e => startOverlayDrag(e, ov, 'right'));
    el.appendChild(rh);
    el.addEventListener('pointerdown', (e) => {
      if (e.target === lh || e.target === rh) return;
      startOverlayDrag(e, ov, 'move');
    });
    track.appendChild(el);
  });
}
function startOverlayDrag(e, ov, mode) {
  e.preventDefault(); e.stopPropagation();
  state.selectedOverlayId = ov.id;
  updateAllButtons(); renderOverlayPills(); updateOverlaySelectionVisual();
  const startX = e.clientX;
  const oS = ov.tStart, oE = ov.tEnd;
  let moved = false;
  const onMove = (ev) => {
    if (Math.abs(ev.clientX - startX) > 4) moved = true;
    const dSec = (ev.clientX - startX) / PPS;
    if (mode === 'move') {
      let ns = oS + dSec, ne = oE + dSec;
      const maxT = totalDuration();
      if (ns < 0) { ne -= ns; ns = 0; }
      if (ne > maxT) { ns -= (ne - maxT); ne = maxT; }
      if (ns < 0) ns = 0;
      ov.tStart = ns; ov.tEnd = ne;
    } else if (mode === 'left') {
      ov.tStart = clamp(oS + dSec, 0, oE - MIN_OVERLAY_DURATION);
    } else {
      ov.tEnd = clamp(oE + dSec, oS + MIN_OVERLAY_DURATION, totalDuration());
    }
    renderOverlayPills(); updateOverlayVisibility();
  };
  const onUp = () => {
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onUp);
    if (moved) snapshot();
        else if (mode === 'move' && isDoubleTap(ov.id)) {
      if (ov.type === 'text') openTextModal(ov);
      else if (ov.type === 'image') openImageEditModal(ov);
    }
  };
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onUp);
  document.addEventListener('pointercancel', onUp);
}
/* ---------- Música: pílulas ---------- */
function renderMusicPills() {
  trackMusic.innerHTML = '<span class="track-label">🎵</span>';
  if (!state.clips.length) return;
  state.music.forEach(m => {
    const el = document.createElement('div');
    el.className = 'overlay-pill music';
    el.style.left = (PAD_LEFT + m.tStart * PPS) + 'px';
    el.style.width = Math.max(16, (m.tEnd - m.tStart) * PPS) + 'px';
    const label = document.createElement('span');
    label.style.overflow = 'hidden';
    label.style.textOverflow = 'ellipsis';
    label.style.pointerEvents = 'none';
    label.style.whiteSpace = 'nowrap';
    label.className = 'music-duration';
    const used = m.tEnd - m.tStart;
    const total = m.duration || 0;
    label.textContent = `🎵 ${toMMSS(used)} / ${toMMSS(total)}`;
    el.appendChild(label);
    const lh = document.createElement('div');
    lh.className = 'ov-handle left';
    lh.addEventListener('pointerdown', e => startMusicDrag(e, m, 'left'));
    el.appendChild(lh);
    const rh = document.createElement('div');
    rh.className = 'ov-handle right';
    rh.addEventListener('pointerdown', e => startMusicDrag(e, m, 'right'));
    el.appendChild(rh);
    el.addEventListener('pointerdown', (e) => {
      if (e.target === lh || e.target === rh) return;
      startMusicDrag(e, m, 'move');
    });
    trackMusic.appendChild(el);
  });
}
function startMusicDrag(e, m, mode) {
  e.preventDefault(); e.stopPropagation();
  const startX = e.clientX;
  const oS = m.tStart, oE = m.tEnd, oSS = m.sourceStart;
  let moved = false;
  const onMove = (ev) => {
    if (Math.abs(ev.clientX - startX) > 4) moved = true;
    const dSec = (ev.clientX - startX) / PPS;

    if (mode === 'move') {
      let ns = oS + dSec, ne = oE + dSec;
      const len = oE - oS;
      const maxT = totalDuration();
      if (ns < 0) { ns = 0; ne = len; }
      if (ne > maxT) { ne = maxT; ns = ne - len; if (ns < 0) ns = 0; }
      m.tStart = ns; m.tEnd = ne;
    } else if (mode === 'left') {
      let nStart = Math.max(0, Math.min(oE - MIN_OVERLAY_DURATION, oS + dSec));
      let nSrc = oSS + (nStart - oS);
      if (nSrc < 0) { nStart -= nSrc; nSrc = 0; }
      m.tStart = nStart; m.sourceStart = nSrc;
    } else {
      const maxByFile = oS + Math.max(0, m.duration - m.sourceStart);
      const maxByTimeline = totalDuration();
      const maxEnd = Math.min(maxByFile, maxByTimeline);
      m.tEnd = Math.max(oS + MIN_OVERLAY_DURATION, Math.min(maxEnd, oE + dSec));
    }
    renderMusicPills();
    syncMusic();
  };
  const onUp = () => {
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onUp);
    if (moved) snapshot();
    else if (isDoubleTap(m.id)) openAudioModal(m);
    };
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onUp);
  document.addEventListener('pointercancel', onUp);
}
/* ---------- Música: elementos de áudio ---------- */
function renderMusicElements() {
  for (const [id, a] of audioEls) {
    if (!state.music.find(m => m.id === id)) {
      try { a.pause(); a.src = ''; } catch (_) {}
      audioEls.delete(id);
    }
  }
  state.music.forEach(m => {
    let a = audioEls.get(m.id);
    if (!a) {
      a = new Audio();
      a.preload = 'auto';
      a._starting = false;
      audioEls.set(m.id, a);
    }
    const wantSrc = `uploads/${m.srcId}.${m.ext}`;
    if (!a.src || !a.src.endsWith(wantSrc)) {
        a.src = wantSrc;
        try { a.load(); } catch (_) {}
    }
  });
}
function syncMusic() {
  if (!state.music.length) return;
  const vt = state.vt;
  const playing = state.playing;

  state.music.forEach(m => {
    const a = audioEls.get(m.id);
    if (!a) return;
    const inRange = vt >= m.tStart && vt <= m.tEnd;

        if (!playing || !inRange) {
      if (!a.paused) a.pause();
      return;
    }

    const wantPos = m.sourceStart + (vt - m.tStart);
    if (Math.abs(a.currentTime - wantPos) > 0.15) {
      try { a.currentTime = wantPos; } catch (_) {}
    }

    if (a.paused && !a._starting) {
      a._starting = true;
      a.play()
        .catch(() => {})                 // autoplay bloqueado: silencioso
        .finally(() => { a._starting = false; });
    }
    const rel = vt - m.tStart;
    const dur = m.tEnd - m.tStart;
    let vol = m.volume;
    if (m.fadeIn > 0 && rel < m.fadeIn) vol *= rel / m.fadeIn;
    if (m.fadeOut > 0 && rel > dur - m.fadeOut) vol *= (dur - rel) / m.fadeOut;
    a.volume = Math.max(0, Math.min(1, vol));
  });
}
function pauseAllMusic() {
  for (const a of audioEls.values()) {
    if (!a.paused) a.pause();
  }
} 
/* ---------- Overlays: elementos no preview ---------- */
function renderOverlayElements() {
  overlayLayer.innerHTML = '';
  state.overlays.forEach(ov => {
    let el;
    if (ov.type === 'text') {
      el = document.createElement('div');
      el.className = 'preview-text';
      el.textContent = ov.text;
      el.addEventListener('pointerdown', e => startPreviewMove(e, ov));
    } else {
      el = document.createElement('div');
      el.className = 'preview-image-wrapper';
      const delBtn = document.createElement('button');
      delBtn.className = 'delete-btn';
      delBtn.textContent = '×';
      delBtn.title = 'Apagar imagem';
      delBtn.addEventListener('pointerdown', e => e.stopPropagation());
      delBtn.addEventListener('click', e => { e.stopPropagation(); e.preventDefault(); removeOverlay(ov.id); });
      el.appendChild(delBtn);
      const handle = document.createElement('div');
      handle.className = 'resize-handle';
      handle.addEventListener('pointerdown', e => startImageResize(e, ov));
      el.appendChild(handle);
      el.addEventListener('pointerdown', e => {
        if (e.target === handle || e.target === delBtn) return;
        startPreviewMove(e, ov);
      });
    }
    el.dataset.ovId = ov.id;
    overlayLayer.appendChild(el);
  });
  positionOverlays();
  updateOverlayVisibility();
}
function removeOverlay(id) {
  state.overlays = state.overlays.filter(o => o.id !== id);
  if (state.selectedOverlayId === id) state.selectedOverlayId = null;
  renderOverlayPills(); renderOverlayElements(); updateOverlayVisibility(); updateAllButtons(); snapshot();
}
function getVideoContentRect() {
  const r = video.getBoundingClientRect();
  const srcW = state.source && state.source.width ? state.source.width : r.width;
  const srcH = state.source && state.source.height ? state.source.height : r.height;
  const sa = srcW / srcH, ea = r.width / r.height;
  let w, h, x, y;
  if (sa > ea) { w = r.width; h = w / sa; x = r.left; y = r.top + (r.height - h) / 2; }
  else { h = r.height; w = h * sa; x = r.left + (r.width - w) / 2; y = r.top; }
  return { left: x, top: y, width: w, height: h };
}
function positionOverlays() {
  if (!state.overlays.length) return;
  const v = getVideoContentRect();
  const c = videoContainer.getBoundingClientRect();
  overlayLayer.style.left = (v.left - c.left) + 'px';
  overlayLayer.style.top = (v.top - c.top) + 'px';
  overlayLayer.style.width = v.width + 'px';
  overlayLayer.style.height = v.height + 'px';
  state.overlays.forEach(ov => {
    const el = overlayLayer.querySelector(`[data-ov-id="${ov.id}"]`);
    if (!el) return;
    const active = state.vt >= ov.tStart && state.vt <= ov.tEnd;
    el.style.display = active ? 'block' : 'none';
    if (!active) return;
    el.style.left = (ov.x * v.width) + 'px';
    el.style.top = (ov.y * v.height) + 'px';
    if (ov.type === 'text') {
      el.style.fontSize = (ov.fontSize * v.height) + 'px';
      el.style.color = ov.color;
      el.style.background = ov.bg || 'transparent';
      el.style.transform = 'rotate(' + (ov.rotation || 0) + 'deg)';
    } else {
      const dispW = ov.w * v.width;
      const dispH = ov.h * v.height;
      el.style.width  = dispW + 'px';
      el.style.height = dispH + 'px';
      el.style.backgroundImage = `url('uploads/${ov.srcId}.${ov.ext}')`;
      el.style.backgroundSize = `${dispW / (ov.cropW || 1)}px ${dispH / (ov.cropH || 1)}px`;
      el.style.backgroundPosition =
        `${-(ov.cropX || 0) * (dispW / (ov.cropW || 1))}px ` +
        `${-(ov.cropY || 0) * (dispH / (ov.cropH || 1))}px`;
    }
  });
  updateOverlaySelectionVisual();
}
function updateOverlayVisibility() {
  if (!state.overlays.length) return;
  state.overlays.forEach(ov => {
    const el = overlayLayer.querySelector(`[data-ov-id="${ov.id}"]`);
    if (!el) return;
    const active = state.vt >= ov.tStart && state.vt <= ov.tEnd;
    el.style.display = active ? 'block' : 'none';
  });
  positionOverlays();
}
function updateOverlaySelectionVisual() {
  state.overlays.forEach(ov => {
    const el = overlayLayer.querySelector(`[data-ov-id="${ov.id}"]`);
    if (!el) return;
    if (ov.id === state.selectedOverlayId) el.classList.add('selected');
    else el.classList.remove('selected');
  });
  const hasOv = !!state.selectedOverlayId;
  const f = $('#btn-overlay-front'), b = $('#btn-overlay-back');
  if (f) f.disabled = !hasOv;
  if (b) b.disabled = !hasOv;
}
function startPreviewMove(e, ov) {
  e.preventDefault(); e.stopPropagation();
  state.selectedOverlayId = ov.id;
  updateOverlaySelectionVisual(); updateAllButtons(); renderOverlayPills();
  const v = getVideoContentRect();
  const startX = e.clientX, startY = e.clientY;
  const oX = ov.x, oY = ov.y;
  let moved = false;
  const el = overlayLayer.querySelector(`[data-ov-id="${ov.id}"]`);
  let clampW, clampH;
  if (ov.type === 'text') {
    if (el && el.offsetWidth > 0 && el.offsetHeight > 0) {
      clampW = el.offsetWidth / v.width;
      clampH = el.offsetHeight / v.height;
    } else {
      clampW = 0.3; clampH = ov.fontSize || 0.08;
    }
  } else { clampW = ov.w; clampH = ov.h; }
  const onMove = (ev) => {
    if (Math.abs(ev.clientX - startX) > 4 || Math.abs(ev.clientY - startY) > 4) moved = true;
    const dx = (ev.clientX - startX) / v.width;
    const dy = (ev.clientY - startY) / v.height;
    ov.x = clamp(oX + dx, 0, Math.max(0, 1 - clampW));
    ov.y = clamp(oY + dy, 0, Math.max(0, 1 - clampH));
    positionOverlays();
  };
  const onUp = () => {
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onUp);
    if (moved) snapshot();
    else if (isDoubleTap(ov.id)) {
      if (ov.type === 'text') openTextModal(ov);
      else if (ov.type === 'image') openImageEditModal(ov);
    }
  };
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onUp);
  document.addEventListener('pointercancel', onUp);
}
function startImageResize(e, ov) {
  e.preventDefault(); e.stopPropagation();
  state.selectedOverlayId = ov.id;
  updateOverlaySelectionVisual(); updateAllButtons(); renderOverlayPills();
  const v = getVideoContentRect();
  const startX = e.clientX, startY = e.clientY;
  const oW = ov.w, oH = ov.h;
  let moved = false;
  const onMove = (ev) => {
    if (Math.abs(ev.clientX - startX) > 2 || Math.abs(ev.clientY - startY) > 2) moved = true;
    const dw = (ev.clientX - startX) / v.width;
    const dh = (ev.clientY - startY) / v.height;
    ov.w = clamp(oW + dw, 0.03, 1 - ov.x);
    ov.h = clamp(oH + dh, 0.03, 1 - ov.y);
    positionOverlays();
  };
  const onUp = () => {
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onUp);
    if (moved) snapshot();
  };
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onUp);
  document.addEventListener('pointercancel', onUp);
}
/* ---------- Adicionar texto ---------- */
$('#btn-add-text').onclick = () => {
  if (!state.clips.length) return;
  const vt = getVirtualTime();
  const ov = {
    id: 'ov_' + Math.random().toString(36).slice(2, 10),
    type: 'text', text: 'Novo texto',
    tStart: vt, tEnd: Math.min(vt + 3, totalDuration()),
    x: 0.1, y: 0.4, w: 0.8, fontSize: 0.08, color: '#ffffff',
    bg: 'rgba(0,0,0,0.6)', rotation: 0,
  };
  state.overlays.push(ov);
  state.selectedOverlayId = ov.id;
  renderOverlayPills(); renderOverlayElements(); updateOverlayVisibility(); updateAllButtons();
  openTextModal(ov, true);
};
/* ---------- Modal de texto ---------- */
function openTextModal(ov, isNew = false) {
  editingOverlayId = ov.id;
  isNewOverlay = isNew;
  originalOverlayState = { ...ov };
  $('#modal-text').value = ov.text;
  $('#modal-size').value = Math.round((ov.fontSize || 0.08) * 100);
  $('#modal-color').value = ov.color || '#ffffff';
  $('#modal-bg').value = ov.bg || '';
  $('#modal-rotation').value = ov.rotation || 0;
  $('#modal-rotation-value').textContent = (ov.rotation || 0) + '°';
  textModal.classList.add('open');
  setPlaying(false);
  setTimeout(() => $('#modal-text').focus(), 50);
}
function closeTextModal() {
  textModal.classList.remove('open');
  editingOverlayId = null; isNewOverlay = false; originalOverlayState = null;
}
$('#modal-rotation').addEventListener('input', (e) => {
  const deg = parseInt(e.target.value, 10) || 0;
  $('#modal-rotation-value').textContent = deg + '°';
  const ov = state.overlays.find(o => o.id === editingOverlayId);
  if (ov) { ov.rotation = deg; positionOverlays(); }
});
$('#modal-cancel').onclick = () => {
  if (originalOverlayState && !isNewOverlay && editingOverlayId) {
    const ov = state.overlays.find(o => o.id === editingOverlayId);
    if (ov) Object.assign(ov, originalOverlayState);
    renderOverlayPills(); renderOverlayElements(); updateOverlayVisibility();
  }
  if (isNewOverlay && editingOverlayId) {
    const id = editingOverlayId;
    state.overlays = state.overlays.filter(o => o.id !== id);
    if (state.selectedOverlayId === id) state.selectedOverlayId = null;
    renderOverlayPills(); renderOverlayElements(); updateOverlayVisibility(); updateAllButtons();
    snapshot();
  }
  closeTextModal();
};
$('#modal-save').onclick = () => {
  const ov = state.overlays.find(o => o.id === editingOverlayId);
  if (ov) {
    ov.text = $('#modal-text').value || '';
    ov.fontSize = Math.max(0.01, (parseInt($('#modal-size').value, 10) || 8) / 100);
    ov.color = $('#modal-color').value || '#ffffff';
    ov.bg = $('#modal-bg').value || '';
    ov.rotation = parseInt($('#modal-rotation').value, 10) || 0;
    renderOverlayPills(); renderOverlayElements(); updateOverlayVisibility();
    snapshot();
  }
  closeTextModal();
};
$('#modal-delete').onclick = () => {
  const id = editingOverlayId;
  state.overlays = state.overlays.filter(o => o.id !== id);
  if (state.selectedOverlayId === id) state.selectedOverlayId = null;
  closeTextModal();
  renderOverlayPills(); renderOverlayElements(); updateOverlayVisibility(); updateAllButtons();
  snapshot();
};
/* ---------- Adicionar imagem ---------- */
$('#btn-add-image').onclick = () => { if (state.clips.length) $('#image-file').click(); };
$('#image-file').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  const localUrl = URL.createObjectURL(f);
  openCropModal({
    srcUrl: localUrl,
    cropX: 0, cropY: 0, cropW: 1, cropH: 1,
    confirmLabel: 'Adicionar', showDelete: false,
    onConfirm: async (cx, cy, cw, ch) => {
      const fd = new FormData(); fd.append('image', f);
      const res = await fetch('api/upload_asset.php', { method: 'POST', body: fd });
      const data = await res.json();
      if (data.error) { alert(data.error); return; }
      const w = 0.3;
      const aspect = data.w > 0 ? data.h / data.w : 1;
      const videoAspect = (state.source.width || 1920) / (state.source.height || 1080);
      const dispAspect = (cw / ch) * aspect;
      const hFinal = clamp(w / dispAspect * videoAspect, 0.03, 1);
      const ov = {
        id: 'ov_' + Math.random().toString(36).slice(2, 10),
        type: 'image', srcId: data.id, ext: data.ext,
        tStart: state.vt, tEnd: Math.min(state.vt + 3, totalDuration()),
        x: (1 - w) / 2, y: Math.max(0.02, (1 - hFinal) / 2),
        w: w, h: hFinal,
        cropX: cx, cropY: cy, cropW: cw, cropH: ch,
      };
      state.overlays.push(ov);
      state.selectedOverlayId = ov.id;
      renderOverlayPills(); renderOverlayElements(); updateOverlayVisibility(); updateAllButtons();
      snapshot();
    },
    onCancel: () => { URL.revokeObjectURL(localUrl); },
  });
};
function openImageEditModal(ov) {
  openCropModal({
    srcUrl: `uploads/${ov.srcId}.${ov.ext}`,
    cropX: ov.cropX || 0, cropY: ov.cropY || 0, cropW: ov.cropW || 1, cropH: ov.cropH || 1,
    confirmLabel: 'Salvar', showDelete: true,
    onConfirm: (cx, cy, cw, ch) => {
      const oldCropAspect = (ov.cropW || 1) / (ov.cropH || 1);
      const newCropAspect = cw / ch;
      const ratio = newCropAspect / oldCropAspect;
      ov.w = clamp(ov.w * ratio, 0.03, 1 - ov.x);
      ov.cropX = cx; ov.cropY = cy; ov.cropW = cw; ov.cropH = ch;
      renderOverlayPills(); renderOverlayElements(); updateOverlayVisibility();
      snapshot();
    },
    onDelete: () => removeOverlay(ov.id),
  });
}
/* ---------- Adicionar música ---------- */
$('#btn-add-music').onclick = () => { if (state.clips.length) $('#music-file').click(); };
$('#music-file').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  const fd = new FormData(); fd.append('image', f); // mesmo endpoint, campo 'image'
  const res = await fetch('api/upload_asset.php', { method: 'POST', body: fd });
  const data = await res.json();
  if (data.error) { alert(data.error); return; }
  if (data.type !== 'audio') { alert('Formato inesperado'); return; }
 const dur = data.duration || 30;
const availableTimeline = totalDuration() - state.vt;
const availableMusic = dur;
const defaultUsed = Math.min(availableMusic, availableTimeline, 30);
if (defaultUsed < MIN_OVERLAY_DURATION) {
  alert('Não há espaço na timeline para a música');
  return;
}
const m = {
  id: 'mus_' + Math.random().toString(36).slice(2, 10),
  srcId: data.id, ext: data.ext,
  duration: dur,
  tStart: state.vt,
  tEnd: state.vt + defaultUsed,
  sourceStart: 0,
  volume: 1.0,
  fadeIn: 0,
  fadeOut: 0,
};
  state.music.push(m);
  renderMusicPills(); renderMusicElements(); syncMusic();
  snapshot();
  openAudioModal(m);
};
/* ---------- Modal de música (régua de corte) ---------- */
const audioPreviewEl = new Audio();
audioPreviewEl.preload = 'auto';
let audioPreviewRAF = null;
const audioModalState = {
  m: null,
  sourceStart: 0,
  sourceEnd: 0,
  original: null,
  playing: false,
};
function openAudioModal(m) {
  audioModalState.m = m;
  audioModalState.sourceStart = m.sourceStart || 0;
  audioModalState.sourceEnd = Math.min(
    (m.sourceStart || 0) + (m.tEnd - m.tStart),
    m.duration
  );
  audioModalState.original = {
    sourceStart: m.sourceStart || 0,
    tEnd: m.tEnd,
    volume: m.volume,
  };
  audioModalState.playing = false;
  $('#audio-volume').value = Math.round(m.volume * 100);
  $('#audio-volume-value').textContent = Math.round(m.volume * 100) + '%';
  $('#audio-total-time').textContent = toMMSS(m.duration);
  $('#audio-current-time').textContent = '0:00';
  $('#audio-play-btn').textContent = '▶ Ouvir';
  audioPreviewEl.src = `uploads/${m.srcId}.${m.ext}`;
  audioPreviewEl.volume = Math.min(1, m.volume);
  audioPreviewEl.currentTime = audioModalState.sourceStart;
  audioModal.classList.add('open');
  setPlaying(false);
  pauseAllMusic();
  requestAnimationFrame(updateAudioTrimVisual);
}
function closeAudioModal() {
  if (audioPreviewRAF) { cancelAnimationFrame(audioPreviewRAF); audioPreviewRAF = null; }
  audioPreviewEl.pause();
  audioModalState.playing = false;
  audioModal.classList.remove('open');
  audioModalState.m = null;
  audioModalState.original = null;
  $('#audio-play-btn').textContent = '▶ Ouvir';
}
function updateAudioTrimVisual() {
  const m = audioModalState.m;
  if (!m || m.duration <= 0) return;
  const total = m.duration;
  const trim = $('#audio-trim-region');
  trim.style.left  = ((audioModalState.sourceStart / total) * 100) + '%';
  trim.style.width = (((audioModalState.sourceEnd - audioModalState.sourceStart) / total) * 100) + '%';
  const pos = audioPreviewEl.currentTime || 0;
  $('#audio-playhead').style.left = Math.min(100, (pos / total) * 100) + '%';
  $('#audio-current-time').textContent = toMMSS(pos);
  const used = audioModalState.sourceEnd - audioModalState.sourceStart;
  $('#audio-preview-info').textContent =
    'Trecho: ' + toMMSS(used) +
    ' (' + toMMSS(audioModalState.sourceStart) + ' → ' + toMMSS(audioModalState.sourceEnd) + ')';
}
/* Play/pause do preview */
$('#audio-play-btn').onclick = () => {
  const m = audioModalState.m;
  if (!m) return;
  if (audioModalState.playing) {
    audioPreviewEl.pause();
    audioModalState.playing = false;
    $('#audio-play-btn').textContent = '▶ Ouvir';
    if (audioPreviewRAF) { cancelAnimationFrame(audioPreviewRAF); audioPreviewRAF = null; }
    return;
  }
  if (audioPreviewEl.currentTime >= m.duration - 0.05) audioPreviewEl.currentTime = 0;
  audioPreviewEl.play().catch(() => {});
  audioModalState.playing = true;
  $('#audio-play-btn').textContent = '⏸ Parar';
  const tickAudio = () => {
    if (!audioModalState.playing) return;
    updateAudioTrimVisual();
    if (audioPreviewEl.currentTime >= m.duration - 0.05) {
      audioPreviewEl.pause();
      audioModalState.playing = false;
      $('#audio-play-btn').textContent = '▶ Ouvir';
      return;
    }
    audioPreviewRAF = requestAnimationFrame(tickAudio);
  };
  audioPreviewRAF = requestAnimationFrame(tickAudio);
};
/* Clique na régua = seek */
$('#audio-ruler-track').addEventListener('pointerdown', (e) => {
  if (e.target.classList.contains('audio-trim-handle')) return;
  if (e.target.id === 'audio-trim-region') return;
  e.preventDefault();
  const rect = e.currentTarget.getBoundingClientRect();
  const pct = clamp((e.clientX - rect.left) / rect.width, 0, 1);
  audioPreviewEl.currentTime = pct * audioModalState.m.duration;
  updateAudioTrimVisual();
});
/* Arrastar bordas (recorte live) */
document.querySelectorAll('.audio-trim-handle').forEach(h => {
  h.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    const side = h.classList.contains('left') ? 'left' : 'right';
    const rect = $('#audio-ruler-track').getBoundingClientRect();
    const pxPerSec = rect.width / audioModalState.m.duration;
    const startX = e.clientX;
    const origStart = audioModalState.sourceStart;
    const origEnd = audioModalState.sourceEnd;
    const maxUsed = totalDuration() - audioModalState.m.tStart;
    const onMove = (ev) => {
      const dSec = (ev.clientX - startX) / pxPerSec;
      if (side === 'left') {
        let ns = clamp(origStart + dSec, 0, origEnd - MIN_OVERLAY_DURATION);
        if (origEnd - ns > maxUsed) ns = origEnd - maxUsed;
        audioModalState.sourceStart = ns;
      } else {
        let ne = clamp(origEnd + dSec, origStart + MIN_OVERLAY_DURATION, audioModalState.m.duration);
        if (ne - audioModalState.sourceStart > maxUsed) ne = audioModalState.sourceStart + maxUsed;
        audioModalState.sourceEnd = ne;
      }
      updateAudioTrimVisual();
    };
    const onUp = () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onUp);
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onUp);
  });
});
/* Arrastar o miolo = move o trecho inteiro */
$('#audio-trim-region').addEventListener('pointerdown', (e) => {
  if (e.target.classList.contains('audio-trim-handle')) return;
  e.preventDefault(); e.stopPropagation();
  const rect = $('#audio-ruler-track').getBoundingClientRect();
  const pxPerSec = rect.width / audioModalState.m.duration;
  const startX = e.clientX;
  const origStart = audioModalState.sourceStart;
  const dur = audioModalState.sourceEnd - audioModalState.sourceStart;

  const onMove = (ev) => {
    const dSec = (ev.clientX - startX) / pxPerSec;
    let ns = origStart + dSec;
    let ne = ns + dur;
    if (ns < 0) { ns = 0; ne = dur; }
    if (ne > audioModalState.m.duration) { ne = audioModalState.m.duration; ns = ne - dur; }
    audioModalState.sourceStart = ns;
    audioModalState.sourceEnd = ne;
    updateAudioTrimVisual();
  };
  const onUp = () => {
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onUp);
  };
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onUp);
  document.addEventListener('pointercancel', onUp);
});
/* Volume ao vivo */
$('#audio-volume').oninput = (e) => {
  const pct = parseInt(e.target.value, 10) || 0;
  const vol = pct / 100;
  if (audioModalState.m) {
    audioModalState.m.volume = vol;
    audioPreviewEl.volume = Math.min(1, vol);
    $('#audio-volume-value').textContent = pct + '%';
  }
};
/* Salvar */
$('#audio-save').onclick = () => {
  const m = audioModalState.m;
  if (m) {
    const used = audioModalState.sourceEnd - audioModalState.sourceStart;
    m.sourceStart = audioModalState.sourceStart;
    m.tEnd = m.tStart + used;
    renderMusicPills();
    syncMusic();
    snapshot();
  }
  closeAudioModal();
};
/* Cancelar */
$('#audio-cancel').onclick = () => {
  const m = audioModalState.m;
  const orig = audioModalState.original;
  if (m && orig) {
    m.sourceStart = orig.sourceStart;
    m.tEnd = orig.tEnd;
    m.volume = orig.volume;
    renderMusicPills();
    syncMusic();
  }
  closeAudioModal();
};
/* Apagar */
$('#audio-delete').onclick = () => {
  const m = audioModalState.m;
  if (!m) { closeAudioModal(); return; }
  const id = m.id;
  closeAudioModal();
  state.music = state.music.filter(x => x.id !== id);
  renderMusicPills();
  renderMusicElements();
  syncMusic();
  snapshot();
};
/* ---------- Atalhos ---------- */
document.addEventListener('keydown', (e) => {
  if (!state.clips.length) return;
  const tag = (e.target.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  if (e.key === 'Escape') {
    if (textModal.classList.contains('open')) { $('#modal-cancel').click(); return; }
    if (cropModal.classList.contains('open')) { $('#crop-cancel').click(); return; }
    if (audioModal.classList.contains('open')) { $('#audio-cancel').click(); return; }
    state.selectedOverlayId = null;
    updateOverlaySelectionVisual(); updateAllButtons();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault(); if (e.shiftKey) doRedo(); else doUndo(); return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); doRedo(); return; }
  switch (e.key) {
    case ' ': e.preventDefault(); setPlaying(!state.playing); break;
    case 'ArrowLeft': e.preventDefault(); applySeek(getVirtualTime() - (e.shiftKey ? 1 : 1/getFps())); break;
    case 'ArrowRight': e.preventDefault(); applySeek(getVirtualTime() + (e.shiftKey ? 1 : 1/getFps())); break;
    case 's': case 'S': e.preventDefault(); doSplit(); break;
    case 'm': case 'M': e.preventDefault(); toggleMute(); break;
    case 'Delete': case 'Backspace':
      e.preventDefault();
      if (state.selectedOverlayId) {
        const id = state.selectedOverlayId;
        state.overlays = state.overlays.filter(o => o.id !== id);
        state.selectedOverlayId = null;
        renderOverlayPills(); renderOverlayElements(); updateOverlayVisibility(); updateAllButtons(); snapshot();
      } else doDelete();
      break;
    case '+': case '=': e.preventDefault(); zoomIn(); break;
    case '-': case '_': e.preventDefault(); zoomOut(); break;
  }
});
/* ---------- Export ---------- */
$('#btn-render').onclick = async () => {
  if (!state.source || !state.clips.length) return;
  setPlaying(false);
  $('#btn-render').disabled = true;
  $('#progress-bar').style.display = 'block';
  $('#progress-bar > div').style.width = '0%';
  $('#status').textContent = 'Iniciando exportação...';

  const clips = state.clips.map(c => ({ sourceStart: c.sourceStart, sourceEnd: c.sourceEnd }));
  const overlays = state.overlays.map(o => ({ ...o }));
  const music = state.music.map(m => ({ ...m }));

  const res = await fetch('api/render.php', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      source_id: state.source.id, source_ext: state.source.ext,
      clips, overlays, music, muted: state.muted,
    }),
  });
  const data = await res.json();
  if (data.error) { $('#status').textContent = 'Erro: ' + data.error; $('#btn-render').disabled = false; return; }
  pollRender(data.job_id);
};
async function pollRender(id) {
  const res = await fetch('api/status.php?id=' + id);
  const j = await res.json();
  const pct = j.progress || 0;
  $('#progress-bar > div').style.width = pct + '%';
  if (j.status === 'done') {
    $('#status').textContent = 'Pronto!';
    const r = $('#result'); r.src = j.output + '?t=' + Date.now(); r.style.display = 'block';
    $('#btn-render').disabled = false;
  } else if (j.status === 'error') {
    $('#status').textContent = 'Erro: ' + j.error; $('#btn-render').disabled = false;
  } else {
    $('#status').textContent = `Exportando... ${pct}%`;
    setTimeout(() => pollRender(id), 1000);
  }
}
/* ---------- Crop modal ---------- */
const cropState = { cropX: 0, cropY: 0, cropW: 1, cropH: 1, onConfirm: null, onDelete: null, onCancel: null };

function openCropModal(opts) {
  cropState.cropX = opts.cropX ?? 0;
  cropState.cropY = opts.cropY ?? 0;
  cropState.cropW = opts.cropW ?? 1;
  cropState.cropH = opts.cropH ?? 1;
  cropState.onConfirm = opts.onConfirm;
  cropState.onDelete  = opts.onDelete || null;
  cropState.onCancel  = opts.onCancel || null;
  $('#crop-confirm').textContent = opts.confirmLabel || 'Adicionar';
  $('#crop-delete').style.display = opts.showDelete ? 'block' : 'none';
  cropImg.onload = () => {
    cropModal.classList.add('open');
    requestAnimationFrame(updateCropSelection);
  };
  cropImg.src = opts.srcUrl;
}
function closeCropModal() {
  cropModal.classList.remove('open');
  cropImg.onload = null;
  cropImg.removeAttribute('src');
  cropState.onConfirm = null; cropState.onDelete = null; cropState.onCancel = null;
}
function updateCropSelection() {
  const w = cropImg.clientWidth, h = cropImg.clientHeight;
  cropSel.style.left   = (cropState.cropX * w) + 'px';
  cropSel.style.top    = (cropState.cropY * h) + 'px';
  cropSel.style.width  = (cropState.cropW * w) + 'px';
  cropSel.style.height = (cropState.cropH * h) + 'px';
}
document.querySelectorAll('.crop-handle').forEach(h => {
  h.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    const corner = h.dataset.corner;
    const startX = e.clientX, startY = e.clientY;
    const oX = cropState.cropX, oY = cropState.cropY;
    const oW = cropState.cropW, oH = cropState.cropH;
    const imgW = cropImg.clientWidth, imgH = cropImg.clientHeight;
    const MIN = 0.05;
    const onMove = (ev) => {
      const dx = (ev.clientX - startX) / imgW;
      const dy = (ev.clientY - startY) / imgH;
      if (corner === 'se') {
        cropState.cropW = Math.max(MIN, Math.min(1 - cropState.cropX, oW + dx));
        cropState.cropH = Math.max(MIN, Math.min(1 - cropState.cropY, oH + dy));
      } else if (corner === 'sw') {
        const newX = Math.max(0, Math.min(oX + oW - MIN, oX + dx));
        cropState.cropW = oX + oW - newX; cropState.cropX = newX;
        cropState.cropH = Math.max(MIN, Math.min(1 - cropState.cropY, oH + dy));
      } else if (corner === 'ne') {
        cropState.cropW = Math.max(MIN, Math.min(1 - cropState.cropX, oW + dx));
        const newY = Math.max(0, Math.min(oY + oH - MIN, oY + dy));
        cropState.cropH = oY + oH - newY; cropState.cropY = newY;
      } else if (corner === 'nw') {
        const newX = Math.max(0, Math.min(oX + oW - MIN, oX + dx));
        cropState.cropW = oX + oW - newX; cropState.cropX = newX;
        const newY = Math.max(0, Math.min(oY + oH - MIN, oY + dy));
        cropState.cropH = oY + oH - newY; cropState.cropY = newY;
      }
      updateCropSelection();
    };
    const onUp = () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onUp);
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onUp);
  });
});
cropSel.addEventListener('pointerdown', (e) => {
  if (e.target !== cropSel) return;
  e.preventDefault();
  const startX = e.clientX, startY = e.clientY;
  const oX = cropState.cropX, oY = cropState.cropY;
  const imgW = cropImg.clientWidth, imgH = cropImg.clientHeight;
  const onMove = (ev) => {
    const dx = (ev.clientX - startX) / imgW;
    const dy = (ev.clientY - startY) / imgH;
    cropState.cropX = Math.max(0, Math.min(1 - cropState.cropW, oX + dx));
    cropState.cropY = Math.max(0, Math.min(1 - cropState.cropH, oY + dy));
    updateCropSelection();
  };
  const onUp = () => {
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onUp);
  };
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onUp);
  document.addEventListener('pointercancel', onUp);
});
$('#crop-cancel').onclick = () => { const cb = cropState.onCancel; closeCropModal(); if (cb) cb(); };
$('#crop-reset').onclick = () => {
  cropState.cropX = 0; cropState.cropY = 0; cropState.cropW = 1; cropState.cropH = 1;
  updateCropSelection();
};
$('#crop-confirm').onclick = () => {
  const cb = cropState.onConfirm;
  const vals = { x: cropState.cropX, y: cropState.cropY, w: cropState.cropW, h: cropState.cropH };
  closeCropModal();
  if (cb) cb(vals.x, vals.y, vals.w, vals.h);
};
$('#crop-delete').onclick = () => { const cb = cropState.onDelete; closeCropModal(); if (cb) cb(); };

})();
