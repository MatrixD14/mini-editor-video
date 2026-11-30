<?php require_once __DIR__ . '/config.php'; ?>
<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="assets/css/editor.css">
<title>VideoEditor</title>
</head>
<body>
<main>
  <h1>VideoEditor</h1>
  <div id="info"></div>

  <div id="preview-wrap">
    <div id="video-container">
      <video id="preview" playsinline preload="metadata"></video>
      <div id="overlay-layer"></div>
    </div>
    <div id="buffering">⏳ Carregando trecho…</div>

    <div class="toolbar">
      <button id="btn-play"       title="Play/Pause (Espaço)">▶</button>
      <button id="btn-split"      title="Dividir (S)">✂</button>
      <button id="btn-delete"     class="danger" title="Apagar trecho (Del)" disabled>🗑</button>
      <button id="btn-move-left"  title="Mover trecho ←" disabled>⇠</button>
      <button id="btn-move-right" title="Mover trecho →" disabled>⇢</button>
      <button id="btn-mute"       title="Mudo (M)">🔊</button>
      <button id="btn-add-text"   title="Adicionar texto">+T</button>
      <button id="btn-add-image"  title="Adicionar imagem">+🖼</button>
      <button id="btn-add-music"  title="Adicionar música">+🎵</button>
      <input type="file" id="image-file" accept="image/png,image/jpeg,image/jpg,image/gif,image/webp" style="display:none">
      <input type="file" id="music-file" accept="audio/mpeg,audio/mp4,audio/aac,audio/wav,audio/ogg,audio/opus,audio/flac,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac" style="display:none">
      <button id="btn-undo" title="Desfazer (Ctrl+Z)" disabled>↶</button>
      <button id="btn-redo" title="Refazer (Ctrl+Y)" disabled>↷</button>
      <button id="btn-overlay-front" title="Trazer overlay para frente" disabled>⬆</button>
      <button id="btn-overlay-back"  title="Enviar overlay para trás" disabled>⬇</button>
      <span class="zoom-group">
        <button id="btn-zoom-out" title="Zoom out (-)">−</button>
        <span id="zoom-label">1 px/s</span>
        <button id="btn-zoom-in" title="Zoom in (+)">+</button>
      </span>
      <div class="time-block">
        <div class="time-current" id="time-current">00:00:00:00</div>
        <div class="time-total"   id="time-total">00:00:00:00</div>
      </div>
    </div>

    <div id="timeline-wrap">
      <div id="timeline-scroll">
        <div id="timeline-content">
          <div id="ruler"></div>
          <div id="overlay-track-text"><span class="track-label">T</span></div>
          <div id="overlay-track-image"><span class="track-label">🖼</span></div>
          <div id="overlay-track-music"><span class="track-label">🎵</span></div>
          <div id="playhead" style="left:0"><div class="playhead-handle"></div></div>
        </div>
      </div>
      <div id="timeline-nav">
        <div id="timeline-nav-viewport"></div>
      </div>
    </div>

    <div id="export-area">
      <button id="btn-render" class="primary">Exportar MP4</button>
      <div id="progress-bar"><div></div></div>
      <div id="status"></div>
    </div>

    <video id="result" controls playsinline></video>
  </div>
</main>

<div id="crop-modal">
  <div id="crop-modal-inner">
    <h3>Recortar imagem</h3>
    <div id="crop-stage">
      <img id="crop-img" alt="">
      <div id="crop-selection">
        <div class="crop-handle nw" data-corner="nw"></div>
        <div class="crop-handle ne" data-corner="ne"></div>
        <div class="crop-handle sw" data-corner="sw"></div>
        <div class="crop-handle se" data-corner="se"></div>
      </div>
    </div>
    <div class="actions">
      <button id="crop-delete">Apagar</button>
      <button id="crop-cancel">Cancelar</button>
      <button id="crop-reset">Resetar</button>
      <button id="crop-confirm">Adicionar</button>
    </div>
  </div>
</div>

<div id="text-modal">
  <div id="text-modal-inner">
    <h3>Editar texto</h3>
    <label>Texto</label>
    <input type="text" id="modal-text" placeholder="Digite aqui">
    <label>Tamanho (% da altura)</label>
    <input type="number" id="modal-size" min="1" max="50" step="1" value="8">
    <div class="row">
      <div><label>Cor</label><input type="color" id="modal-color" value="#ffffff"></div>
      <div style="flex:1">
        <label>Fundo</label>
        <select id="modal-bg">
          <option value="">Sem fundo</option>
          <option value="rgba(0,0,0,0.6)">Preto 60%</option>
          <option value="rgba(0,0,0,0.4)">Preto 40%</option>
          <option value="rgba(255,255,255,0.7)">Branco 70%</option>
        </select>
      </div>
    </div>
    <label>Rotação</label>
    <div class="row">
      <input type="range" id="modal-rotation" min="0" max="360" step="5" value="0" style="flex:1">
      <span id="modal-rotation-value" style="min-width:52px;text-align:right;color:#aaa;font-size:.85rem;font-variant-numeric:tabular-nums">0°</span>
    </div>
    <div class="actions">
      <button id="modal-delete">Apagar</button>
      <button id="modal-cancel">Cancelar</button>
      <button id="modal-save">Salvar</button>
    </div>
  </div>
</div>
<div id="audio-modal">
  <div id="audio-modal-inner">
    <h3>🎵 Música</h3>
    <label>Volume</label>
    <div class="row">
       <input type="range" id="audio-volume" min="0" max="200" step="1" value="100" style="flex:1">
       <span id="audio-volume-value">100%</span>
    </div>

    <div class="actions">
      <button id="audio-delete">Apagar</button>
      <button id="audio-cancel">Cancelar</button>
      <button id="audio-save">Salvar</button>
    </div>
  </div>
</div>
<?php require_once './assets/js/mapLink.php'; ?>
</body>
</html>
