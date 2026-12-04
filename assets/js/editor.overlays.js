/* Overlays base: pílulas, elementos, posição, drag, hierarquia. */
(function (E) {
  'use strict';
  const { state, clamp, PAD_LEFT, MIN_OVERLAY_DURATION } = E;

  // ---------- pílulas ----------
  E.renderOverlayPills = function () {
    E.trackText.innerHTML = '<span class="track-label">T</span>';
    E.trackImage.innerHTML = '<span class="track-label">🖼</span>';
    if (!state.clips.length) return;
    state.overlays.forEach(ov => {
      const track = ov.type === 'text' ? E.trackText : E.trackImage;
      const el = document.createElement('div');
      el.className = 'overlay-pill ' + ov.type;
      if (ov.id === state.selectedOverlayId) el.classList.add('selected');
      el.style.left = (PAD_LEFT + ov.tStart * state.PPS) + 'px';
      el.style.width = Math.max(16, (ov.tEnd - ov.tStart) * state.PPS) + 'px';

      const label = document.createElement('span');
      label.style.cssText = 'overflow:hidden;text-overflow:ellipsis;pointer-events:none;white-space:nowrap';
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
  };

  function startOverlayDrag(e, ov, mode) {
    e.preventDefault(); e.stopPropagation();
    state.selectedOverlayId = ov.id;
    E.updateAllButtons(); E.renderOverlayPills(); E.updateOverlaySelectionVisual();
    const startX = e.clientX;
    const oS = ov.tStart, oE = ov.tEnd;
    let moved = false;
    const onMove = (ev) => {
      if (Math.abs(ev.clientX - startX) > 4) moved = true;
      const dSec = (ev.clientX - startX) / state.PPS;
      if (mode === 'move') {
        let ns = oS + dSec, ne = oE + dSec;
        const maxT = E.totalDuration();
        if (ns < 0) { ne -= ns; ns = 0; }
        if (ne > maxT) { ns -= (ne - maxT); ne = maxT; }
        if (ns < 0) ns = 0;
        ov.tStart = ns; ov.tEnd = ne;
      } else if (mode === 'left') {
        ov.tStart = clamp(oS + dSec, 0, oE - MIN_OVERLAY_DURATION);
      } else {
        ov.tEnd = clamp(oE + dSec, oS + MIN_OVERLAY_DURATION, E.totalDuration());
      }
      E.renderOverlayPills(); E.updateOverlayVisibility();
    };
    const onUp = () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onUp);
      if (moved) E.snapshot();
      else if (mode === 'move' && E.isDoubleTap(ov.id)) {
        if (ov.type === 'text') E.openTextModal(ov);
        else if (ov.type === 'image') E.openImageEditModal(ov);
      }
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onUp);
  }

  // ---------- elementos no preview ----------
  E.renderOverlayElements = function () {
    E.overlayLayer.innerHTML = '';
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
        delBtn.addEventListener('click', e => { e.stopPropagation(); e.preventDefault(); E.removeOverlay(ov.id); });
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
      E.overlayLayer.appendChild(el);
    });
    E.positionOverlays();
    E.updateOverlayVisibility();
  };

  E.removeOverlay = function (id) {
    state.overlays = state.overlays.filter(o => o.id !== id);
    if (state.selectedOverlayId === id) state.selectedOverlayId = null;
    E.renderOverlayPills(); E.renderOverlayElements(); E.updateOverlayVisibility();
    E.updateAllButtons(); E.snapshot();
  };
E.getVideoContentRect = function () {
    const r = E.videoContainer.getBoundingClientRect();

    const format = state.source?.format || '16:9';
    const orientation = state.source?.orientation || 'landscape';

    let [fw, fh] = format.split(':').map(Number);

    if (!fw || !fh) {
        fw = 16;
        fh = 9;
    }

    if (orientation === 'portrait' && fw !== fh) {
        [fw, fh] = [fh, fw];
    }

    const aspect = fw / fh;
    const containerAspect = r.width / r.height;

    let width;
    let height;

    if (containerAspect > aspect) {
        height = r.height;
        width = height * aspect;
    } else {
        width = r.width;
        height = width / aspect;
    }

    return {
        left: r.left + (r.width - width) / 2,
        top: r.top + (r.height - height) / 2,
        width,
        height
    };
};
//saida 
 E.positionOverlays = function () {
    const v = E.getVideoContentRect();
    const c = E.videoContainer.getBoundingClientRect();

    const left = v.left - c.left;
    const top = v.top - c.top;

    // Posicionar o vídeo dentro do enquadramento
    E.video.style.left = left + 'px';
    E.video.style.top = top + 'px';
    E.video.style.width = v.width + 'px';
    E.video.style.height = v.height + 'px';

    // Posicionar a camada de overlays no mesmo enquadramento
    E.overlayLayer.style.left = left + 'px';
    E.overlayLayer.style.top = top + 'px';
    E.overlayLayer.style.width = v.width + 'px';
    E.overlayLayer.style.height = v.height + 'px';

    if (!state.overlays.length) return;

    state.overlays.forEach(ov => {
        const el = E.overlayLayer.querySelector(
            `[data-ov-id="${ov.id}"]`
        );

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

            el.style.width = dispW + 'px';
            el.style.height = dispH + 'px';

            el.style.backgroundImage =
                `url('uploads/${ov.srcId}.${ov.ext}')`;

            el.style.backgroundSize =
                `${dispW / (ov.cropW || 1)}px ${dispH / (ov.cropH || 1)}px`;

            el.style.backgroundPosition =
                `${-(ov.cropX || 0) * (dispW / (ov.cropW || 1))}px ` +
                `${-(ov.cropY || 0) * (dispH / (ov.cropH || 1))}px`;
        }
    });

    E.updateOverlaySelectionVisual();
};

  E.updateOverlayVisibility = function () {
    if (!state.overlays.length) return;
    state.overlays.forEach(ov => {
      const el = E.overlayLayer.querySelector(`[data-ov-id="${ov.id}"]`);
      if (!el) return;
      el.style.display = (state.vt >= ov.tStart && state.vt <= ov.tEnd) ? 'block' : 'none';
    });
    E.positionOverlays();
  };

  E.updateOverlaySelectionVisual = function () {
    state.overlays.forEach(ov => {
      const el = E.overlayLayer.querySelector(`[data-ov-id="${ov.id}"]`);
      if (!el) return;
      el.classList.toggle('selected', ov.id === state.selectedOverlayId);
    });
    const has = !!state.selectedOverlayId;
    const f = E.$('#btn-overlay-front'), b = E.$('#btn-overlay-back');
    if (f) f.disabled = !has;
    if (b) b.disabled = !has;
  };

  function startPreviewMove(e, ov) {
    e.preventDefault(); e.stopPropagation();
    state.selectedOverlayId = ov.id;
    E.updateOverlaySelectionVisual(); E.updateAllButtons(); E.renderOverlayPills();
    const v = E.getVideoContentRect();
    const startX = e.clientX, startY = e.clientY;
    const oX = ov.x, oY = ov.y;
    let moved = false;
    const el = E.overlayLayer.querySelector(`[data-ov-id="${ov.id}"]`);
    let clampW, clampH;
    if (ov.type === 'text') {
      if (el && el.offsetWidth > 0 && el.offsetHeight > 0) {
        clampW = el.offsetWidth  / v.width;
        clampH = el.offsetHeight / v.height;
      } else { clampW = 0.3; clampH = ov.fontSize || 0.08; }
    } else { clampW = ov.w; clampH = ov.h; }
    const onMove = (ev) => {
      if (Math.abs(ev.clientX - startX) > 4 || Math.abs(ev.clientY - startY) > 4) moved = true;
      const dx = (ev.clientX - startX) / v.width;
      const dy = (ev.clientY - startY) / v.height;
      ov.x = clamp(oX + dx, 0, Math.max(0, 1 - clampW));
      ov.y = clamp(oY + dy, 0, Math.max(0, 1 - clampH));
      E.positionOverlays();
    };
    const onUp = () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onUp);
      if (moved) E.snapshot();
      else if (E.isDoubleTap(ov.id)) {
        if (ov.type === 'text') E.openTextModal(ov);
        else if (ov.type === 'image') E.openImageEditModal(ov);
      }
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onUp);
  }

  function startImageResize(e, ov) {
    e.preventDefault(); e.stopPropagation();
    state.selectedOverlayId = ov.id;
    E.updateOverlaySelectionVisual(); E.updateAllButtons(); E.renderOverlayPills();
    const v = E.getVideoContentRect();
    const startX = e.clientX, startY = e.clientY;
    const oW = ov.w, oH = ov.h;
    let moved = false;
    const onMove = (ev) => {
      if (Math.abs(ev.clientX - startX) > 2 || Math.abs(ev.clientY - startY) > 2) moved = true;
      const dw = (ev.clientX - startX) / v.width;
      const dh = (ev.clientY - startY) / v.height;
      ov.w = clamp(oW + dw, 0.03, 1 - ov.x);
      ov.h = clamp(oH + dh, 0.03, 1 - ov.y);
      E.positionOverlays();
    };
    const onUp = () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onUp);
      if (moved) E.snapshot();
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onUp);
  }

  // ---------- hierarquia ----------
  E.moveOverlayForward = function () {
    if (!state.selectedOverlayId) return;
    const idx = state.overlays.findIndex(o => o.id === state.selectedOverlayId);
    if (idx < 0 || idx >= state.overlays.length - 1) return;
    [state.overlays[idx], state.overlays[idx + 1]] = [state.overlays[idx + 1], state.overlays[idx]];
    E.renderOverlayElements(); E.renderOverlayPills(); E.updateOverlayVisibility(); E.snapshot();
  };
  E.moveOverlayBackward = function () {
    if (!state.selectedOverlayId) return;
    const idx = state.overlays.findIndex(o => o.id === state.selectedOverlayId);
    if (idx <= 0) return;
    [state.overlays[idx], state.overlays[idx - 1]] = [state.overlays[idx - 1], state.overlays[idx]];
    E.renderOverlayElements(); E.renderOverlayPills(); E.updateOverlayVisibility(); E.snapshot();
  };

  E.$('#btn-overlay-front').onclick = E.moveOverlayForward;
  E.$('#btn-overlay-back').onclick  = E.moveOverlayBackward;
})(window.Editor);
