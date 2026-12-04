/* Controller: clips (cortar/deletar/mover), playback, botões, eventos, export, atalhos. */
(function (E) {
  'use strict';
  const { $, state, clamp, MIN_CLIP_DURATION } = E;
  let renderTab = null;
  // ---------- bootstrap do projeto ----------
  E.prepareSource = function (data) {
    state.source = data;
    state.clips = [];
    state.overlays = [];
    state.music = [];
    state.selectedOverlayId = null;
    state.currentClipIndex = 0;
    state.vt = 0;
    state.playing = false;
    state.muted = false;
    E.history.stack = [];
    E.history.index = -1;
    $('#preview-wrap').classList.remove('active');
    $('#progress-bar').style.display = 'none';
    $('#status').textContent = '';
    $('#btn-mute').textContent = '🔊';
    $('#btn-mute').classList.remove('active');
  };

  E.startEditing = function (proxyUrl) {
    E.video.src = proxyUrl;
    E.video.load();

    E.video.addEventListener('loadedmetadata', function onLoaded() {
      E.video.removeEventListener('loadedmetadata', onLoaded);

      const duration = Number(state.source.duration) || E.video.duration;

      if (!Number.isFinite(duration) || duration <= 0) {
        alert('Não foi possível identificar a duração do vídeo.');
        window.location.href = 'index.php';
        return;
      }

      state.clips = [{ sourceStart: 0, sourceEnd: duration }];
      state.currentClipIndex = 0;
      state.vt = 0;
      E.video.currentTime = 0;

      $('#preview-wrap').classList.add('active');

      // Aplicar enquadramento salvo no projeto
      const format = state.source.format || '16:9';
      const orientation = state.source.orientation || 'landscape';
      const zoom = Number(state.source.zoom) || 1;

      let [fw, fh] = format.split(':').map(Number);

      if (orientation === 'portrait' && fw !== fh) {
        [fw, fh] = [fh, fw];
      }

      E.videoContainer.style.setProperty('--frame-ratio', `${fw} / ${fh}`);
      E.video.style.transform = `scale(${zoom})`;

      E.relayout();
      E.positionOverlays();
      E.renderRuler();
      E.renderOverlayPills();
      E.renderOverlayElements();
      E.updateAllButtons();
      E.updateZoomLabel();
      E.updatePlayhead();
      E.snapshot();
    }, { once: true });
  };

  E.waitForProxy = async function (jobId) {
    while (true) {
      const res = await fetch('api/status.php?id=' + encodeURIComponent(jobId));
      const j = await res.json();

      if (j.status === 'done') {
        E.startEditing(j.proxy_url);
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
  };

  // ---------- abrir projeto e mídia ----------
  E.loadEditorProject = async function () {
    const params = new URLSearchParams(window.location.search);

    const projectId = params.get('project_id');
    const mediaId = params.get('media_id');

    if (!projectId || !mediaId) {
      alert('Projeto ou mídia não informados.');
      window.location.href = 'index.php';
      return;
    }

    $('#info').textContent = 'Abrindo projeto...';

    try {
      const url = 'api/open_project.php?project_id=' +
        encodeURIComponent(projectId) +
        '&media_id=' +
        encodeURIComponent(mediaId);

      const res = await fetch(url);
      const data = await res.json();

      if (!res.ok || data.error) {
        alert(data.error || 'Não foi possível abrir o projeto.');
        window.location.href = 'index.php';
        return;
      }

      E.prepareSource(data);

      $('#info').textContent = 'Gerando preview...';

      await E.waitForProxy(data.proxy_job);

    } catch (err) {
      alert('Erro ao abrir projeto: ' + err.message);
      window.location.href = 'index.php';
    }
  };

  // ---------- botões de clipe ----------
  E.updateAllButtons = function () {
    const idx = state.currentClipIndex;

    $('#btn-delete').disabled = state.clips.length <= 1;
    $('#btn-move-left').disabled = state.clips.length <= 1 || idx <= 0;
    $('#btn-move-right').disabled = state.clips.length <= 1 || idx >= state.clips.length - 1;

    const hasOv = !!state.selectedOverlayId;

    $('#btn-overlay-front').disabled = !hasOv;
    $('#btn-overlay-back').disabled = !hasOv;
  };

  E.doSplit = function () {
    if (!state.clips.length) return;

    const vt = E.getVirtualTime();
    let cum = 0;

    for (let i = 0; i < state.clips.length; i++) {
      const c = state.clips[i];
      const d = c.sourceEnd - c.sourceStart;

      if (vt <= cum + d) {
        const off = vt - cum;

        if (off < MIN_CLIP_DURATION || off > d - MIN_CLIP_DURATION) return;

        const split = c.sourceStart + off;
        const nc = { sourceStart: split, sourceEnd: c.sourceEnd };

        c.sourceEnd = split;
        state.clips.splice(i + 1, 0, nc);
        state.currentClipIndex = i;

        E.relayout();
        E.renderRuler();
        E.updatePlayhead();
        E.updateAllButtons();
        E.snapshot();

        return;
      }

      cum += d;
    }
  };

  E.doDelete = function () {
    if (state.clips.length <= 1) return;

    state.clips.splice(state.currentClipIndex, 1);

    if (state.currentClipIndex >= state.clips.length) {
      state.currentClipIndex = state.clips.length - 1;
    }

    state.vt = 0;

    if (state.clips[0]) {
      E.video.currentTime = state.clips[0].sourceStart;
    }

    E.relayout();
    E.renderRuler();
    E.updatePlayhead();
    E.updateAllButtons();
    E.snapshot();
  };

  E.moveCurrent = function (delta) {
    const i = state.currentClipIndex;
    const j = i + delta;

    if (j < 0 || j >= state.clips.length) return;

    [state.clips[i], state.clips[j]] = [state.clips[j], state.clips[i]];

    state.currentClipIndex = j;

    let vt = 0;

    for (let k = 0; k < j; k++) {
      vt += state.clips[k].sourceEnd - state.clips[k].sourceStart;
    }

    state.vt = vt;
    E.video.currentTime = state.clips[j].sourceStart;

    E.relayout();
    E.renderRuler();
    E.updatePlayhead();
    E.updateAllButtons();
    E.snapshot();
  };

  E.toggleMute = function () {
    state.muted = !state.muted;
    E.video.muted = state.muted;

    const b = $('#btn-mute');

    b.textContent = state.muted ? '🔇' : '🔊';
    b.classList.toggle('active', state.muted);

    E.snapshot();
  };

  $('#btn-split').onclick = E.doSplit;
  $('#btn-delete').onclick = E.doDelete;
  $('#btn-move-left').onclick = () => E.moveCurrent(-1);
  $('#btn-move-right').onclick = () => E.moveCurrent(1);
  $('#btn-mute').onclick = E.toggleMute;
  $('#btn-undo').onclick = E.doUndo;
  $('#btn-redo').onclick = E.doRedo;
  $('#btn-zoom-in').onclick = E.zoomIn;
  $('#btn-zoom-out').onclick = E.zoomOut;

  // ---------- playback ----------
  E.setPlaying = function (play) {
    if (play) {
      if (state.currentClipIndex >= state.clips.length) {
        state.currentClipIndex = 0;
        E.video.currentTime = state.clips[0].sourceStart;
      } else {
        const c = state.clips[state.currentClipIndex];

        if (
          E.video.currentTime < c.sourceStart ||
          E.video.currentTime >= c.sourceEnd
        ) {
          E.video.currentTime = c.sourceStart;
        }
      }

      state.playing = true;
      $('#btn-play').textContent = '||';

      E.video.play().catch(() => {
        state.playing = false;
        $('#btn-play').textContent = '▶';
      });

      requestAnimationFrame(E.tick);

    } else {
      state.playing = false;
      $('#btn-play').textContent = '▶';
      E.video.pause();
    }
  };

  E.tick = function () {
    if (!state.playing) return;

    const c = state.clips[state.currentClipIndex];

    if (!c) {
      state.playing = false;
      return;
    }

    E.syncVtFromVideo();

    if (E.video.currentTime >= c.sourceEnd - 0.03) {
      if (state.currentClipIndex < state.clips.length - 1) {
        state.currentClipIndex++;
        E.video.currentTime = state.clips[state.currentClipIndex].sourceStart;
      } else {
        E.video.pause();
        E.video.currentTime = c.sourceEnd;
        state.playing = false;
        $('#btn-play').textContent = '▶';
        E.updatePlayhead();
        return;
      }
    }

    E.updatePlayhead();
    requestAnimationFrame(E.tick);
  };

  $('#btn-play').onclick = () => {
    if (state.clips.length) {
      E.setPlaying(!state.playing);
    }
  };

  // ---------- eventos de vídeo ----------
  E.video.addEventListener('play', () => {
    if (!state.playing) {
      state.playing = true;
      $('#btn-play').textContent = '||';
      requestAnimationFrame(E.tick);
    }
  });

  E.video.addEventListener('pause', () => {
    if (state.playing) {
      state.playing = false;
      $('#btn-play').textContent = '▶';
      E.updatePlayhead();
    }
  });

  E.video.addEventListener('seeking', () => {
    const c = state.clips[state.currentClipIndex];

    if (!c) return;

    const t = E.video.currentTime;

    if (t < c.sourceStart - 0.5 || t > c.sourceEnd + 0.5) {
      const idx = state.clips.findIndex(
        cl => t >= cl.sourceStart && t <= cl.sourceEnd
      );

      if (idx >= 0) {
        state.currentClipIndex = idx;
      }
    }
  });

  E.video.addEventListener('seeked', () => E.onVideoSeeked());
  E.video.addEventListener('progress', () => E.onVideoProgress());
  E.video.addEventListener('waiting', () => E.showBuffering(true));
  E.video.addEventListener('stalled', () => E.showBuffering(true));
  E.video.addEventListener('playing', () => E.showBuffering(false));
  E.video.addEventListener('canplay', () => E.showBuffering(false));

  window.addEventListener('resize', () => {
    if (!state.clips.length) {
      E.positionOverlays();
      return;
    }

    E.relayout();
    E.renderRuler();
    E.renderOverlayPills();
    E.positionOverlays();
    E.updatePlayhead();
    E.updateNavViewport();
  });

  // ---------- export ----------
  $('#btn-render').onclick = async () => {
    if (!state.source || !state.clips.length) return;

    E.setPlaying(false);

    renderTab = window.open('about:blank', '_blank');

if (renderTab) {
  renderTab.document.write('<h1>Aguardando...</h1>');
}

    $('#btn-render').disabled = true;
    $('#progress-bar').style.display = 'block';
    $('#progress-bar > div').style.width = '0%';
    $('#status').textContent = 'Iniciando exportação...';

    const clips = state.clips.map(c => ({
      sourceStart: c.sourceStart,
      sourceEnd: c.sourceEnd
    }));

    const overlays = state.overlays.map(o => ({ ...o }));
    const music = state.music.map(m => ({ ...m }));

    try {
      const res = await fetch('api/render.php', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          project_id: state.source.project_id,
          media_id: state.source.media_id,
          source_ext: state.source.ext,
          clips,
          overlays,
          music,
          muted: state.muted
        })
      });

      const data = await res.json();

      if (!res.ok || data.error) {
        throw new Error(data.error || 'Erro ao iniciar exportação');
      }

      pollRender(data.job_id);

    } catch (err) {
      $('#status').textContent = 'Erro: ' + err.message;
      $('#btn-render').disabled = false;
    }
  };

  async function pollRender(id) {
    try {
      const res = await fetch('api/status.php?id=' + encodeURIComponent(id));
      const j = await res.json();

      const pct = j.progress || 0;

      $('#progress-bar > div').style.width = pct + '%';

      if (j.status === 'done') {
  $('#status').textContent = 'Pronto!';

  const url = 'preview.php?job_id=' + encodeURIComponent(id);

  if (renderTab && !renderTab.closed) {
    renderTab.location.href = url;
  } else {
    $('#status').textContent = 'Exportado! Permita pop-ups para abrir o vídeo.';
  }

        $('#btn-render').disabled = false;
        }else if (j.status === 'error') {
        $('#status').textContent = 'Erro: ' + j.error;
        $('#btn-render').disabled = false;

      } else {
        $('#status').textContent = `Exportando... ${pct}%`;
        setTimeout(() => pollRender(id), 1000);
      }

    } catch (err) {
      $('#status').textContent = 'Erro ao consultar exportação: ' + err.message;
      $('#btn-render').disabled = false;
    }
  }

  // ---------- atalhos ----------
  document.addEventListener('keydown', (e) => {
    if (!state.clips.length) return;

    const tag = (e.target.tagName || '').toUpperCase();

    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (e.key === 'Escape') {
      if (E.textModal.classList.contains('open')) {
        $('#modal-cancel').click();
        return;
      }

      if (E.cropModal.classList.contains('open')) {
        $('#crop-cancel').click();
        return;
      }

      state.selectedOverlayId = null;
      E.updateOverlaySelectionVisual();
      E.updateAllButtons();
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      e.shiftKey ? E.doRedo() : E.doUndo();
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      E.doRedo();
      return;
    }

    switch (e.key) {
      case ' ':
        e.preventDefault();
        E.setPlaying(!state.playing);
        break;

      case 'ArrowLeft':
        e.preventDefault();
        E.applySeek(E.getVirtualTime() - (e.shiftKey ? 1 : 1 / E.getFps()));
        break;

      case 'ArrowRight':
        e.preventDefault();
        E.applySeek(E.getVirtualTime() + (e.shiftKey ? 1 : 1 / E.getFps()));
        break;

      case 's':
      case 'S':
        e.preventDefault();
        E.doSplit();
        break;

      case 'm':
      case 'M':
        e.preventDefault();
        E.toggleMute();
        break;

      case 'Delete':
      case 'Backspace':
        e.preventDefault();

        if (state.selectedOverlayId) {
          const id = state.selectedOverlayId;

          state.overlays = state.overlays.filter(o => o.id !== id);
          state.selectedOverlayId = null;

          E.renderOverlayPills();
          E.renderOverlayElements();
          E.updateOverlayVisibility();
          E.updateAllButtons();
          E.snapshot();

        } else {
          E.doDelete();
        }

        break;

      case '+':
      case '=':
        e.preventDefault();
        E.zoomIn();
        break;

      case '-':
      case '_':
        e.preventDefault();
        E.zoomOut();
        break;
    }
  });

})(window.Editor);
