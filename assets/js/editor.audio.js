/* Modal de configuração de música */
(function(E){
  'use strict';
  const {$}=E;
  const M={
    m: null,
    original: null
  };
  /*abrir modal*/
  E.openAudioModal=function(m){
    M.m = m;
    M.original = {volume:m.volume};
    const volume=Math.round(m.volume * 100);
    $('#audio-volume').value=volume;
    $('#audio-volume-value').textContent=volume + '%';
    E.audioModal.classList.add('open');
    E.setPlaying(false);
    E.pauseAllMusic();
  };
  /*fechar modal*/
  function closeAudioModal(){
    E.audioModal.classList.remove('open');
    M.m = null;
    M.original = null;
  }
  /*volume*/
  $('#audio-volume').oninput=(e)=>{
    const pct = parseInt(e.target.value, 10) || 0;
    if (!M.m) return;
    M.m.volume = pct / 100;
    $('#audio-volume-value').textContent = pct + '%';
  };
  /*salvar*/
  $('#audio-save').onclick=()=>{
    if(!M.m) return;
    E.renderMusicPills();
    E.syncMusic();
    E.snapshot();
    closeAudioModal();
  };
  /*cancelar*/
  $('#audio-cancel').onclick=()=>{
    if (M.m && M.original) {
      M.m.volume=M.original.volume;
      E.renderMusicPills();
      E.syncMusic();
    }
    closeAudioModal();
  };
  /*apagar*/
  $('#audio-delete').onclick=()=>{
    if(!M.m){
      closeAudioModal();
      return;
    }
    const id=M.m.id;
    closeAudioModal();
    E.state.music=E.state.music.filter(m=>m.id!==id);
    E.renderMusicPills();
    E.renderMusicElements();
    E.syncMusic();
    E.snapshot();
  };
})(window.Editor);
