/* Core: estado, DOM refs, utilitários, histórico. Deve ser o primeiro. */
window.Editor = window.Editor || {};
(function (E) {
  'use strict';

  window.addEventListener('error', (e) =>
    console.error('Editor error:', e.message, e.filename + ':' + e.lineno));

  // ---------- constantes ----------
  E.MIN_CLIP_DURATION    = 0.1;
  E.MIN_OVERLAY_DURATION = 0.2;
  E.PPS_LEVELS           = [0.5, 1, 2, 5, 10, 20, 50];
  E.PAD_LEFT             = 60;
  E.PAD_RIGHT            = 60;
  E.HISTORY_MAX          = 80;

  // ---------- DOM refs ----------
  E.$                   = (s) => document.querySelector(s);
  E.video               = E.$('#preview');
  E.videoContainer      = E.$('#video-container');
  E.overlayLayer        = E.$('#overlay-layer');
  E.timelineScroll      = E.$('#timeline-scroll');
  E.timelineContent     = E.$('#timeline-content');
  E.ruler               = E.$('#ruler');
  E.trackText           = E.$('#overlay-track-text');
  E.trackImage          = E.$('#overlay-track-image');
  E.trackMusic          = E.$('#overlay-track-music');
  E.playheadEl          = E.$('#playhead');
  E.playheadHandle      = E.playheadEl.querySelector('.playhead-handle');
  E.bufferingEl         = E.$('#buffering');
  E.zoomLabel           = E.$('#zoom-label');
  E.textModal           = E.$('#text-modal');
  E.cropModal           = E.$('#crop-modal');
  E.audioModal          = E.$('#audio-modal');
  E.cropImg             = E.$('#crop-img');
  E.cropSel             = E.$('#crop-selection');
  E.timelineNav         = E.$('#timeline-nav');
  E.timelineNavViewport = E.$('#timeline-nav-viewport');

  // ---------- estado ----------
  E.state = {
    source: null,
    clips: [],
    overlays: [],
    music: [],
    currentClipIndex: 0,
    selectedOverlayId: null,
    playing: false,
    muted: false,
    vt: 0,
    PPS: 1,
    zoomIndex: 1,
    suppressAutoScroll: false,
  };

  E.audioEls = new Map();

  // ---------- utilitários ----------
  E.clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  E.getFps = () => (E.state.source && E.state.source.fps) || 30;

  E.formatTime = function (sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    const fps = Math.round(E.getFps()) || 30;
    const tf = Math.round(sec * fps);
    const f  = tf % fps;
    const ts = Math.floor(tf / fps);
    const s = ts % 60, m = Math.floor(ts / 60) % 60, h = Math.floor(ts / 3600);
    return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}:${String(f).padStart(2,'0')}`;
  };

  E.toMMSS = function (sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    const m = Math.floor(sec / 60);
    const s = sec - m * 60;
    return `${m}:${s.toFixed(1).padStart(4, '0')}`;
  };

  E.totalDuration = () =>
    E.state.clips.reduce((a, c) => a + (c.sourceEnd - c.sourceStart), 0);

  E.showBuffering = (on) => {
    if (E.bufferingEl) E.bufferingEl.style.display = on ? 'block' : 'none';
  };

  E.isDoubleTap = (function () {
    let lastId = null, lastTime = 0;
    return function (id) {
      const now = Date.now();
      if (lastId === id && now - lastTime < 400) {
        lastId = null; lastTime = 0; return true;
      }
      lastId = id; lastTime = now; return false;
    };
  })();

  // ---------- histórico ----------
  E.history = { stack: [], index: -1 };

  E.snapshot = function () {
    const st = E.state;
    E.history.stack = E.history.stack.slice(0, E.history.index + 1);
    E.history.stack.push(JSON.stringify({
      clips:    st.clips.map(c => ({ sourceStart: c.sourceStart, sourceEnd: c.sourceEnd })),
      overlays: st.overlays.map(o => ({ ...o })),
      music:    st.music.map(m => ({ ...m })),
      muted:    st.muted,
    }));
    if (E.history.stack.length > E.HISTORY_MAX) E.history.stack.shift();
    E.history.index = E.history.stack.length - 1;
    E.updateUndoRedo();
  };

  E.updateUndoRedo = function () {
    E.$('#btn-undo').disabled = E.history.index <= 0;
    E.$('#btn-redo').disabled = E.history.index >= E.history.stack.length - 1;
  };

  E.restoreHistory = function (snap) {
    const st = E.state;
    st.clips    = snap.clips.map(c => ({ ...c }));
    st.overlays = snap.overlays.map(o => ({ ...o }));
    st.music    = (snap.music || []).map(m => ({ ...m }));
    st.muted    = snap.muted;
    E.video.muted = st.muted;
    E.$('#btn-mute').textContent = st.muted ? '🔇' : '🔊';
    E.$('#btn-mute').classList.toggle('active', st.muted);
    if (st.currentClipIndex >= st.clips.length) {
      st.currentClipIndex = Math.max(0, st.clips.length - 1);
    }
    st.vt = 0;
    if (st.clips[0]) E.video.currentTime = st.clips[0].sourceStart;
    E.relayout(); E.renderRuler();
    E.renderOverlayPills(); E.renderOverlayElements();
    E.renderMusicPills();   E.renderMusicElements();
    E.positionOverlays();   E.updatePlayhead();
    E.updateAllButtons();   E.syncMusic();
  };

  E.doUndo = function () {
    if (E.history.index > 0) {
      E.history.index--;
      E.restoreHistory(JSON.parse(E.history.stack[E.history.index]));
      E.updateUndoRedo();
    }
  };
  E.doRedo = function () {
    if (E.history.index < E.history.stack.length - 1) {
      E.history.index++;
      E.restoreHistory(JSON.parse(E.history.stack[E.history.index]));
      E.updateUndoRedo();
    }
  };
})(window.Editor);
