/* Texto: adicionar, modal de config. */
(function (E) {
  'use strict';
  const { state, $ } = E;
  let editingId = null, isNew = false, original = null;

  function closeTextModal() {
    E.textModal.classList.remove('open');
    editingId = null; isNew = false; original = null;
  }

  E.openTextModal = function (ov, isNewFlag = false) {
    editingId = ov.id;
    isNew = isNewFlag;
    original = { ...ov };
    $('#modal-text').value = ov.text;
    $('#modal-size').value = Math.round((ov.fontSize || 0.08) * 100);
    $('#modal-color').value = ov.color || '#ffffff';
    $('#modal-bg').value = ov.bg || '';
    $('#modal-rotation').value = ov.rotation || 0;
    $('#modal-rotation-value').textContent = (ov.rotation || 0) + '°';
    E.textModal.classList.add('open');
    E.setPlaying(false);
    setTimeout(() => $('#modal-text').focus(), 50);
  };
  E.closeTextModal = closeTextModal;

  // ---------- botão + overlay ----------
  $('#btn-add-text').onclick = () => {
    if (!state.clips.length) return;
    const vt = E.getVirtualTime();
    const ov = {
      id: 'ov_' + Math.random().toString(36).slice(2, 10),
      type: 'text', text: 'Novo texto',
      tStart: vt, tEnd: Math.min(vt + 3, E.totalDuration()),
      x: 0.1, y: 0.4, w: 0.8, fontSize: 0.08, color: '#ffffff',
      bg: 'rgba(0,0,0,0.6)', rotation: 0,
    };
    state.overlays.push(ov);
    state.selectedOverlayId = ov.id;
    E.renderOverlayPills(); E.renderOverlayElements(); E.updateOverlayVisibility();
    E.updateAllButtons();
    E.openTextModal(ov, true);
  };

  // ---------- eventos do modal ----------
  $('#modal-rotation').addEventListener('input', (e) => {
    const deg = parseInt(e.target.value, 10) || 0;
    $('#modal-rotation-value').textContent = deg + '°';
    const ov = state.overlays.find(o => o.id === editingId);
    if (ov) { ov.rotation = deg; E.positionOverlays(); }
  });

  $('#modal-cancel').onclick = () => {
    if (original && !isNew && editingId) {
      const ov = state.overlays.find(o => o.id === editingId);
      if (ov) Object.assign(ov, original);
      E.renderOverlayPills(); E.renderOverlayElements(); E.updateOverlayVisibility();
    }
    if (isNew && editingId) {
      const id = editingId;
      state.overlays = state.overlays.filter(o => o.id !== id);
      if (state.selectedOverlayId === id) state.selectedOverlayId = null;
      E.renderOverlayPills(); E.renderOverlayElements(); E.updateOverlayVisibility();
      E.updateAllButtons(); E.snapshot();
    }
    closeTextModal();
  };

  $('#modal-save').onclick = () => {
    const ov = state.overlays.find(o => o.id === editingId);
    if (ov) {
      ov.text     = $('#modal-text').value || '';
      ov.fontSize = Math.max(0.01, (parseInt($('#modal-size').value, 10) || 8) / 100);
      ov.color    = $('#modal-color').value || '#ffffff';
      ov.bg       = $('#modal-bg').value || '';
      ov.rotation = parseInt($('#modal-rotation').value, 10) || 0;
      E.renderOverlayPills(); E.renderOverlayElements(); E.updateOverlayVisibility();
      E.snapshot();
    }
    closeTextModal();
  };

  $('#modal-delete').onclick = () => {
    const id = editingId;
    state.overlays = state.overlays.filter(o => o.id !== id);
    if (state.selectedOverlayId === id) state.selectedOverlayId = null;
    closeTextModal();
    E.renderOverlayPills(); E.renderOverlayElements(); E.updateOverlayVisibility();
    E.updateAllButtons(); E.snapshot();
  };
})(window.Editor);
