/* Timeline: régua, playhead, seek, zoom, navegação, auto-scroll. */
(function (E) {
  'use strict';
  const { $, state, clamp, PAD_LEFT, PAD_RIGHT, PPS_LEVELS } = E;

  // ---------- navegação da miniatura ----------
  E.updateNavViewport = function () {
    const contentW = E.timelineContent.offsetWidth;
    const viewW    = E.timelineScroll.clientWidth;
    if (contentW <= viewW + 2) { E.timelineNav.classList.remove('visible'); return; }
    E.timelineNav.classList.add('visible');
    const navW = E.timelineNav.clientWidth;
    const vpWidth = Math.max(36, (viewW / contentW) * navW);
    const vpLeft  = (E.timelineScroll.scrollLeft / contentW) * navW;
    E.timelineNavViewport.style.left  = vpLeft + 'px';
    E.timelineNavViewport.style.width = vpWidth + 'px';
  };

  E.timelineNavViewport.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    E.timelineNavViewport.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startScroll = E.timelineScroll.scrollLeft;
    const contentW = E.timelineContent.offsetWidth;
    const viewW = E.timelineScroll.clientWidth;
    const ratio = contentW / E.timelineNav.clientWidth;
    const onMove = (ev) => {
      const dx = (ev.clientX - startX) * ratio;
      E.timelineScroll.scrollLeft = Math.max(0, Math.min(contentW - viewW, startScroll + dx));
      E.updateNavViewport();
    };
    const onUp = () => {
      E.timelineNavViewport.removeEventListener('pointermove', onMove);
      E.timelineNavViewport.removeEventListener('pointerup', onUp);
      E.timelineNavViewport.removeEventListener('pointercancel', onUp);
    };
    E.timelineNavViewport.addEventListener('pointermove', onMove);
    E.timelineNavViewport.addEventListener('pointerup', onUp);
    E.timelineNavViewport.addEventListener('pointercancel', onUp);
  });

  E.timelineNav.addEventListener('pointerdown', (e) => {
    if (e.target === E.timelineNavViewport) return;
    e.preventDefault();
    const navRect = E.timelineNav.getBoundingClientRect();
    const clickPct = (e.clientX - navRect.left) / E.timelineNav.clientWidth;
    const contentW = E.timelineContent.offsetWidth;
    const viewW = E.timelineScroll.clientWidth;
    const targetCenter = clickPct * contentW;
    E.timelineScroll.scrollLeft = Math.max(0, Math.min(contentW - viewW, targetCenter - viewW / 2));
    E.updateNavViewport();
  });

  // ---------- auto-scroll durante drag ----------
  const dragScroll = { raf: null, pointerX: 0, fromX: null, active: false };
  E.startAutoScroll = (pointerX, fromXFn) => {
    dragScroll.active = true;
    dragScroll.pointerX = pointerX;
    dragScroll.fromX = fromXFn;
    if (!dragScroll.raf) tickAutoScroll();
  };
  E.updateAutoScrollPointer = (x) => { dragScroll.pointerX = x; };
  E.stopAutoScroll = () => {
    dragScroll.active = false;
    if (dragScroll.raf) { cancelAnimationFrame(dragScroll.raf); dragScroll.raf = null; }
  };
  function tickAutoScroll() {
    if (!dragScroll.active) { dragScroll.raf = null; return; }
    const rect = E.timelineScroll.getBoundingClientRect();
    const edge = 60, x = dragScroll.pointerX;
    let scrolled = false;
    if (x < rect.left + edge) { E.timelineScroll.scrollLeft = Math.max(0, E.timelineScroll.scrollLeft - 8); scrolled = true; }
    else if (x > rect.right - edge) { E.timelineScroll.scrollLeft += 8; scrolled = true; }
    if (scrolled && dragScroll.fromX) E.smoothSeek(dragScroll.fromX(x));
    dragScroll.raf = requestAnimationFrame(tickAutoScroll);
  }

  // ---------- layout ----------
  E.relayout = function () {
    const w = Math.max(PAD_LEFT + E.totalDuration() * state.PPS + PAD_RIGHT, E.timelineScroll.clientWidth);
    E.timelineContent.style.width = w + 'px';
    E.ruler.style.width = w + 'px';
    E.trackText.style.width = w + 'px';
    E.trackImage.style.width = w + 'px';
    E.updateNavViewport();
  };

  E.updateTimeDisplay = function (vt) {
    $('#time-current').textContent = E.formatTime(vt);
    $('#time-total').textContent   = E.formatTime(E.totalDuration());
  };

  // ---------- régua ----------
  function getRulerStep(pps) {
    const targetSec = 110 / pps;
    const nice = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800];
    for (const v of nice) if (v >= targetSec) return v;
    return nice[nice.length - 1];
  }

  E.renderRuler = function () {
  E.ruler.innerHTML = '';

  if (!state.clips.length) return;

  const frag = document.createDocumentFragment();
  const total = E.totalDuration();
  const step = getRulerStep(state.PPS);

  // Marcações de tempo da régua
  for (let i = 0; i * step <= total + 0.0001; i++) {
    const t = i * step;
    const tick = document.createElement('div');
    tick.className = 'ruler-tick major';
    tick.style.left = (PAD_LEFT + t * state.PPS) + 'px';
    frag.appendChild(tick);
  }

  // Marcador de início
  function addMarker(time) {
    const marker = document.createElement('div');
    marker.className = 'cut-marker';
    marker.style.left = (PAD_LEFT + time * state.PPS) + 'px';
    frag.appendChild(marker);
  }
   addMarker(0);

  // Marcadores entre os clipes
  let cumulative = 0;

  for (let i = 0; i < state.clips.length - 1; i++) {
    cumulative += state.clips[i].sourceEnd - state.clips[i].sourceStart;
    addMarker(cumulative);
  }

  // Marcador de final
  addMarker(total);

  E.ruler.appendChild(frag);
  };
  
  // ---------- playhead / seek ----------
  E.getVirtualTime = () => state.vt;

  E.syncVtFromVideo = function () {
    let t = 0;
    for (let i = 0; i < state.currentClipIndex; i++) {
      const c = state.clips[i]; if (c) t += c.sourceEnd - c.sourceStart;
    }
    const c = state.clips[state.currentClipIndex];
    if (c) {
      const st = clamp(E.video.currentTime, c.sourceStart, c.sourceEnd);
      t += Math.max(0, st - c.sourceStart);
    }
    state.vt = t;
  };

  E.updatePlayhead = function () {
    const vt = E.getVirtualTime();
    const px = PAD_LEFT + vt * state.PPS;
    E.playheadEl.style.left = px + 'px';
    if (!state.suppressAutoScroll) {
      const s = E.timelineScroll, pad = 40;
      if (px < s.scrollLeft) s.scrollLeft = Math.max(0, px - pad);
      else if (px > s.scrollLeft + s.clientWidth - pad) s.scrollLeft = px - s.clientWidth + pad;
    }
    E.updateTimeDisplay(vt);
    E.updateOverlayVisibility();
  };

  let seekTargetVt = null, seekRaf = null, pendingSeekTarget = null, seekRetries = 0;
  const MAX_SEEK_RETRIES = 5;

  function isSeekable(t) {
    try { for (let j = 0; j < E.video.seekable.length; j++) if (t >= E.video.seekable.start(j) && t <= E.video.seekable.end(j)) return true; } catch (_) {}
    return false;
  }

  E.applySeek = function (vt) {
    vt = clamp(vt, 0, E.totalDuration());
    if (!state.clips.length) return;
    // Ao procurar outra posição manualmente, interrompe a reprodução.
    if (state.playing) E.setPlaying(false);
    let cum = 0;
    for (let i = 0; i < state.clips.length; i++) {
      const c = state.clips[i], d = c.sourceEnd - c.sourceStart;
      if (vt <= cum + d || i === state.clips.length - 1) {
        state.currentClipIndex = i;
        const target = c.sourceStart + clamp(vt - cum, 0, d);
        state.vt = vt;
        E.playheadEl.style.left = (PAD_LEFT + vt * state.PPS) + 'px';
        E.updateTimeDisplay(vt);
        E.updateOverlayVisibility();
        E.updateAllButtons();
        if (Math.abs(E.video.currentTime - target) < 0.03) return; 
        pendingSeekTarget = target; seekRetries = 0;
        if (!isSeekable(target)) E.showBuffering(true);
        try { E.video.currentTime = target; } catch (_) { E.showBuffering(false); pendingSeekTarget = null; }
        return;
      }
      cum += d;
    }
  };

  E.smoothSeek = function (vt) {
    seekTargetVt = vt;
    if (seekRaf) return;
    seekRaf = requestAnimationFrame(() => { seekRaf = null; if (seekTargetVt != null) E.applySeek(seekTargetVt); });
  };

  E.onVideoSeeked = function () {
    pendingSeekTarget = null; seekRetries = 0;
    E.showBuffering(false);
  };
  E.onVideoProgress = function () {
    if (pendingSeekTarget === null) return;
    if (seekRetries >= MAX_SEEK_RETRIES) { pendingSeekTarget = null; E.showBuffering(false); return; }
    if (Math.abs(E.video.currentTime - pendingSeekTarget) > 0.5) {
      seekRetries++;
      try { E.video.currentTime = pendingSeekTarget; } catch (_) {}
    } else {
      pendingSeekTarget = null;
    }
  };

  // ---------- zoom ----------
  function findClosestLevel(t) {
    let b = 0, bd = Infinity;
    PPS_LEVELS.forEach((p, i) => { const d = Math.abs(p - t); if (d < bd) { bd = d; b = i; } });
    return b;
  }
  E.updateZoomLabel = function () {
    E.zoomLabel.textContent = state.PPS >= 1 ? `${state.PPS} px/s` : `${state.PPS.toFixed(1)} px/s`;
  };
  E.setPPS = function (newPPS) {
    if (!state.clips.length) return;
    newPPS = clamp(newPPS, PPS_LEVELS[0], PPS_LEVELS[PPS_LEVELS.length - 1]);
    if (newPPS === state.PPS) { state.zoomIndex = findClosestLevel(state.PPS); return; }
    const oldPPS = state.PPS;
    const vCenter = (E.timelineScroll.scrollLeft + E.timelineScroll.clientWidth / 2 - PAD_LEFT) / oldPPS;
    state.PPS = newPPS;
    state.zoomIndex = findClosestLevel(state.PPS);
    E.relayout();
    E.timelineScroll.scrollLeft = Math.max(0, PAD_LEFT + vCenter * state.PPS - E.timelineScroll.clientWidth / 2);
    E.renderRuler();
    E.renderOverlayPills();
    E.updatePlayhead();
    E.updateZoomLabel();
    E.positionOverlays();
    E.updateNavViewport();
  };
  E.zoomIn  = () => { if (state.zoomIndex < PPS_LEVELS.length - 1) { state.zoomIndex++; E.setPPS(PPS_LEVELS[state.zoomIndex]); } };
  E.zoomOut = () => { if (state.zoomIndex > 0) { state.zoomIndex--; E.setPPS(PPS_LEVELS[state.zoomIndex]); } };

  // ---------- eventos ----------
  E.ruler.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const rect = E.ruler.getBoundingClientRect();
    const startX = e.clientX;
    const seekVt = (startX - rect.left - PAD_LEFT) / state.PPS;
    let moved = false, cancelled = false;
    const onMove = (ev) => { if (Math.abs(ev.clientX - startX) > 8) moved = true; };
    const onUp = () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onCancel);
      if (!moved && !cancelled) E.smoothSeek(seekVt);
    };
    const onCancel = () => { cancelled = true; document.removeEventListener('pointermove', onMove); document.removeEventListener('pointerup', onUp); document.removeEventListener('pointercancel', onCancel); };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onCancel);
  });

  E.playheadHandle.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    E.playheadHandle.setPointerCapture(e.pointerId);
    state.suppressAutoScroll = true;
    const fromX = (x) => {
      const r = E.timelineContent.getBoundingClientRect();
      return clamp((x - r.left - PAD_LEFT) / state.PPS, 0, E.totalDuration());
    };
    E.smoothSeek(fromX(e.clientX));
    E.startAutoScroll(e.clientX, fromX);
    const onMove = (ev) => {
      E.updateAutoScrollPointer(ev.clientX);
      E.smoothSeek(fromX(ev.clientX));
    };
    const onUp = () => {
      state.suppressAutoScroll = false;
      E.stopAutoScroll();
      E.playheadHandle.removeEventListener('pointermove', onMove);
      E.playheadHandle.removeEventListener('pointerup', onUp);
      E.playheadHandle.removeEventListener('pointercancel', onUp);
      if (seekTargetVt != null) E.applySeek(seekTargetVt);
    };
    E.playheadHandle.addEventListener('pointermove', onMove);
    E.playheadHandle.addEventListener('pointerup', onUp);
    E.playheadHandle.addEventListener('pointercancel', onUp);
  });

  window.addEventListener('resize', () => E.updateNavViewport());
})(window.Editor);
