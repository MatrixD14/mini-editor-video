/* Música: pílulas, elementos de áudio, sincronização. */
(function (E) {
  'use strict';
  const { state, clamp, PAD_LEFT, MIN_OVERLAY_DURATION } = E;

  // ---------- pílulas ----------
  E.renderMusicPills = function () {
    E.trackMusic.innerHTML = '<span class="track-label">🎵</span>';
    if (!state.clips.length) return;
    state.music.forEach(m => {
      const el = document.createElement('div');
      el.className = 'overlay-pill music';
      el.style.left  = (PAD_LEFT + m.tStart * state.PPS) + 'px';
      el.style.width = Math.max(16, (m.tEnd - m.tStart) * state.PPS) + 'px';

      const label = document.createElement('span');
      label.style.cssText = 'overflow:hidden;text-overflow:ellipsis;pointer-events:none;white-space:nowrap';
      label.className = 'music-duration';
      label.textContent = `🎵 ${E.toMMSS(m.tEnd - m.tStart)} / ${E.toMMSS(m.duration || 0)}`;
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
      E.trackMusic.appendChild(el);
    });
  };

  function startMusicDrag(e, m, mode) {
    e.preventDefault(); e.stopPropagation();
    const startX = e.clientX;
    const oS = m.tStart, oE = m.tEnd, oSS = m.sourceStart;
    let moved = false;
    const onMove = (ev) => {
      if (Math.abs(ev.clientX - startX) > 4) moved = true;
      const dSec = (ev.clientX - startX) / state.PPS;
      if (mode === 'move') {
        let ns = oS + dSec, ne = oE + dSec;
        const len = oE - oS;
        const maxT = E.totalDuration();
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
        const maxEnd = Math.min(maxByFile, E.totalDuration());
        m.tEnd = Math.max(oS + MIN_OVERLAY_DURATION, Math.min(maxEnd, oE + dSec));
      }
      E.renderMusicPills();
      E.syncMusic();
    };
    const onUp = () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onUp);
      if (moved) E.snapshot();
      else if (E.isDoubleTap(m.id)) E.openAudioModal(m);
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onUp);
  }

  // ---------- elementos de áudio ----------
  E.renderMusicElements = function () {
    for (const [id, a] of E.audioEls) {
      if (!state.music.find(m => m.id === id)) {
        try { a.pause(); a.src = ''; } catch (_) {}
        E.audioEls.delete(id);
      }
    }
    state.music.forEach(m => {
      let a = E.audioEls.get(m.id);
      if (!a) {
        a = new Audio();
        a.preload = 'auto';
        a._starting = false;
        E.audioEls.set(m.id, a);
      }
      const wantSrc = `uploads/${m.srcId}.${m.ext}`;
      if (!a.src || !a.src.endsWith(wantSrc)) {
        a.src = wantSrc;
        try { a.load(); } catch (_) {}
      }
    });
  };

 E.syncMusic = function () {
  if (!state.music.length) return;

  const vt = state.vt;
  const playing = state.playing;

  state.music.forEach(m => {
    const a = E.audioEls.get(m.id);
    if (!a) return;

    const rel = vt - m.tStart;
    const dur = m.tEnd - m.tStart;

    // Calcula volume e fades
    let vol = m.volume;

    if (m.fadeIn > 0 && rel < m.fadeIn) {
      vol *= Math.max(0, rel / m.fadeIn);
    }

    if (m.fadeOut > 0 && rel > dur - m.fadeOut) {
      vol *= Math.max(0, (dur - rel) / m.fadeOut);
    }

    a.volume = Math.max(0, Math.min(1, vol));

    const inRange = vt >= m.tStart && vt < m.tEnd;

    // Pausado ou fora do trecho da timeline
    if (!playing || !inRange) {
      if (!a.paused) a.pause();
      return;
    }

    const wantPos = m.sourceStart + rel;

    // Evita reposicionar enquanto o play() ainda está pendente
    if (a._starting) return;

    // Inicia ou retoma a música
    if (a.paused) {
      if (Math.abs(a.currentTime - wantPos) > 0.25) {
        try {
          a.currentTime = wantPos;
        } catch (_) {}
      }

      a._starting = true;

      a.play()
        .catch(() => {})
        .finally(() => {
          a._starting = false;
        });

      return;
    }

    // Só corrige a posição se houver uma diferença realmente grande
    if (!a.seeking && Math.abs(a.currentTime - wantPos) > 0.75) {
      try {
        a.currentTime = wantPos;
      } catch (_) {}
    }
  });
};;
  // ---------- botão + upload ----------
  E.$('#btn-add-music').onclick = () => { if (state.clips.length) E.$('#music-file').click(); };

  E.$('#music-file').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    const fd = new FormData(); fd.append('image', f);  // mesmo endpoint, campo 'image'
    const res = await fetch('api/upload_asset.php', { method: 'POST', body: fd });
    const data = await res.json();
    if (data.error) { alert(data.error); return; }
    if (data.type !== 'audio') { alert('Formato inesperado'); return; }

    const dur = data.duration || 30;
    const availableTimeline = E.totalDuration() - state.vt;
    const defaultUsed = Math.min(dur, availableTimeline, 30);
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
    E.renderMusicPills(); E.renderMusicElements(); E.syncMusic();
    E.snapshot();
    E.openAudioModal(m);
  };
})(window.Editor);
