/* Imagem: adicionar + crop modal. */
(function (E) {
  'use strict';
  const { state, $, clamp } = E;

  // ---------- botão + upload ----------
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
        const format = state.source.format || '16:9';
	const orientation = state.source.orientation || 'landscape';
	let [fw, fh] = format.split(':').map(Number);
	if (orientation === 'portrait' && fw !== fh) [fw, fh] = [fh, fw];

	const videoAspect = fw / fh;
        const dispAspect = (cw / ch) / aspect;
        const hFinal = clamp(w / dispAspect * videoAspect, 0.03, 1);
        const ov = {
          id: 'ov_' + Math.random().toString(36).slice(2, 10),
          type: 'image', srcId: data.id, ext: data.ext,
          tStart: state.vt, tEnd: Math.min(state.vt + 3, E.totalDuration()),
          x: (1 - w) / 2, y: Math.max(0.02, (1 - hFinal) / 2),
          w, h: hFinal,
          cropX: cx, cropY: cy, cropW: cw, cropH: ch,
        };
        state.overlays.push(ov);
        state.selectedOverlayId = ov.id;
        E.renderOverlayPills(); E.renderOverlayElements(); E.updateOverlayVisibility();
        E.updateAllButtons(); E.snapshot();
      },
      onCancel: () => URL.revokeObjectURL(localUrl),
    });
  };

  E.openImageEditModal = function (ov) {
    openCropModal({
      srcUrl: `uploads/${ov.srcId}.${ov.ext}`,
      cropX: ov.cropX || 0, cropY: ov.cropY || 0, cropW: ov.cropW || 1, cropH: ov.cropH || 1,
      confirmLabel: 'Salvar', showDelete: true,
      onConfirm: (cx, cy, cw, ch) => {
        const oldA = (ov.cropW || 1) / (ov.cropH || 1);
        const newA = cw / ch;
        ov.w = clamp(ov.w * (newA / oldA), 0.03, 1 - ov.x);
        ov.cropX = cx; ov.cropY = cy; ov.cropW = cw; ov.cropH = ch;
        E.renderOverlayPills(); E.renderOverlayElements(); E.updateOverlayVisibility();
        E.snapshot();
      },
      onDelete: () => E.removeOverlay(ov.id),
    });
  };

  // ---------- crop modal ----------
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
    E.cropImg.onload = () => {
      E.cropModal.classList.add('open');
      requestAnimationFrame(updateCropSelection);
    };
    E.cropImg.src = opts.srcUrl;
  }

  function closeCropModal() {
    E.cropModal.classList.remove('open');
    E.cropImg.onload = null;
    E.cropImg.removeAttribute('src');
    cropState.onConfirm = null; cropState.onDelete = null; cropState.onCancel = null;
  }

  function updateCropSelection() {
    const w = E.cropImg.clientWidth, h = E.cropImg.clientHeight;
    E.cropSel.style.left   = (cropState.cropX * w) + 'px';
    E.cropSel.style.top    = (cropState.cropY * h) + 'px';
    E.cropSel.style.width  = (cropState.cropW * w) + 'px';
    E.cropSel.style.height = (cropState.cropH * h) + 'px';
  }

  document.querySelectorAll('.crop-handle').forEach(h => {
    h.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      const corner = h.dataset.corner;
      const startX = e.clientX, startY = e.clientY;
      const oX = cropState.cropX, oY = cropState.cropY;
      const oW = cropState.cropW, oH = cropState.cropH;
      const imgW = E.cropImg.clientWidth, imgH = E.cropImg.clientHeight;
      const MIN = 0.05;
      const onMove = (ev) => {
        const dx = (ev.clientX - startX) / imgW;
        const dy = (ev.clientY - startY) / imgH;
        if (corner === 'se') {
          cropState.cropW = Math.max(MIN, Math.min(1 - cropState.cropX, oW + dx));
          cropState.cropH = Math.max(MIN, Math.min(1 - cropState.cropY, oH + dy));
        } else if (corner === 'sw') {
          const nx = Math.max(0, Math.min(oX + oW - MIN, oX + dx));
          cropState.cropW = oX + oW - nx; cropState.cropX = nx;
          cropState.cropH = Math.max(MIN, Math.min(1 - cropState.cropY, oH + dy));
        } else if (corner === 'ne') {
          cropState.cropW = Math.max(MIN, Math.min(1 - cropState.cropX, oW + dx));
          const ny = Math.max(0, Math.min(oY + oH - MIN, oY + dy));
          cropState.cropH = oY + oH - ny; cropState.cropY = ny;
        } else if (corner === 'nw') {
          const nx = Math.max(0, Math.min(oX + oW - MIN, oX + dx));
          cropState.cropW = oX + oW - nx; cropState.cropX = nx;
          const ny = Math.max(0, Math.min(oY + oH - MIN, oY + dy));
          cropState.cropH = oY + oH - ny; cropState.cropY = ny;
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

  E.cropSel.addEventListener('pointerdown', (e) => {
    if (e.target !== E.cropSel) return;
    e.preventDefault();
    const startX = e.clientX, startY = e.clientY;
    const oX = cropState.cropX, oY = cropState.cropY;
    const imgW = E.cropImg.clientWidth, imgH = E.cropImg.clientHeight;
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
  $('#crop-reset').onclick  = () => { cropState.cropX = 0; cropState.cropY = 0; cropState.cropW = 1; cropState.cropH = 1; updateCropSelection(); };
  $('#crop-confirm').onclick = () => {
    const cb = cropState.onConfirm;
    const v = { x: cropState.cropX, y: cropState.cropY, w: cropState.cropW, h: cropState.cropH };
    closeCropModal();
    if (cb) cb(v.x, v.y, v.w, v.h);
  };
  $('#crop-delete').onclick = () => { const cb = cropState.onDelete; closeCropModal(); if (cb) cb(); };
})(window.Editor);
