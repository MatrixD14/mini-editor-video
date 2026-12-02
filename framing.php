<?php
require_once __DIR__ . '/config.php';

$projectId = $_GET['project_id'] ?? '';
$mediaId   = $_GET['media_id'] ?? '';

if (
    !preg_match('/^[a-f0-9]{16}$/', $projectId) ||
    !preg_match('/^[a-f0-9]{8}$/', $mediaId)
) {
    http_response_code(400);
    exit('Projeto ou mídia inválidos');
}

$projectDir = PROJECTS_DIR . '/' . $projectId;
$mediaDir = $projectDir . '/media/' . $mediaId;

$originals = glob($mediaDir . '/original.*') ?: [];

if (!is_dir($mediaDir) || !$originals) {
    http_response_code(404);
    exit('Mídia não encontrada');
}

$configFile = $projectDir . '/format.json';

/*
|--------------------------------------------------------------------------
| Salvar configurações
|--------------------------------------------------------------------------
*/
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    header('Content-Type: application/json; charset=utf-8');

    $input = json_decode(file_get_contents('php://input'), true);

    if (!is_array($input)) {
        http_response_code(400);
        exit(json_encode(['error' => 'Dados inválidos']));
    }

    $format = $input['format'] ?? '';
    $orientation = $input['orientation'] ?? '';
    $zoom = $input['zoom'] ?? null;

    if (!in_array($format, ['16:9', '1:1', '4:3'], true)) {
        http_response_code(400);
        exit(json_encode(['error' => 'Formato inválido']));
    }

    if (!in_array($orientation, ['landscape', 'portrait'], true)) {
        http_response_code(400);
        exit(json_encode(['error' => 'Orientação inválida']));
    }

    if (!is_numeric($zoom) || !is_finite((float)$zoom)) {
        http_response_code(400);
        exit(json_encode(['error' => 'Zoom inválido']));
    }

    $zoom = (float)$zoom;

    if ($zoom < 0.05 || $zoom > 3) {
        http_response_code(400);
        exit(json_encode(['error' => 'Zoom fora do limite']));
    }

    // Preservar os zooms das outras mídias.
    $saved = [];

    if (is_file($configFile)) {
        $old = json_decode(file_get_contents($configFile), true);

        if (
            is_array($old) &&
            isset($old['zoom']) &&
            is_array($old['zoom'])
        ) {
            $saved = $old['zoom'];
        }
    }

    // Atualizar somente o zoom desta mídia.
    $saved[$mediaId] = $zoom;

    // Formato e orientação são globais ao projeto.
    $config = [
        'format' => $format,
        'orientation' => $orientation,
        'zoom' => $saved
    ];

    $json = json_encode(
        $config,
        JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES
    );

    if ($json === false) {
        http_response_code(500);
        exit(json_encode(['error' => 'Erro ao preparar configurações']));
    }

    // Salvar em arquivo temporário antes de substituir o original.
    $tempFile = $configFile . '.tmp';

    if (file_put_contents($tempFile, $json, LOCK_EX) === false) {
        http_response_code(500);
        exit(json_encode(['error' => 'Não foi possível salvar']));
    }

    if (!rename($tempFile, $configFile)) {
        @unlink($tempFile);
        http_response_code(500);
        exit(json_encode(['error' => 'Não foi possível concluir o salvamento']));
    }

    echo json_encode(['success' => true]);
    exit;
}

/*
|--------------------------------------------------------------------------
| Carregar configurações
|--------------------------------------------------------------------------
*/
$config = [
    'format' => '16:9',
    'orientation' => 'landscape',
    'zoom' => []
];

if (is_file($configFile)) {
    $saved = json_decode(file_get_contents($configFile), true);

    if (is_array($saved)) {
        if (in_array($saved['format'] ?? '', ['16:9', '1:1', '4:3'], true)) {
            $config['format'] = $saved['format'];
        }

        if (in_array($saved['orientation'] ?? '', ['landscape', 'portrait'], true)) {
            $config['orientation'] = $saved['orientation'];
        }

        if (isset($saved['zoom']) && is_array($saved['zoom'])) {
            $config['zoom'] = $saved['zoom'];
        }
    }
}

// Zoom individual desta mídia.
$mediaZoom = $config['zoom'][$mediaId] ?? 1.0;

if (!is_numeric($mediaZoom) || !is_finite((float)$mediaZoom)) {
    $mediaZoom = 1.0;
}

$mediaZoom = max(0.05, min(3, (float)$mediaZoom));

// Miniatura da mídia.
$thumbnail = 'api/thumbnail.php?project_id=' .
    $projectId . '&media_id=' . $mediaId;
?>
<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Formato</title>

<style>
* { box-sizing: border-box; }

body {
    margin: 0;
    padding: 15px;
    background: #0f0f12;
    color: #eee;
    font-family: Arial, sans-serif;
}

main {
    max-width: 500px;
    margin: auto;
}

.preview {
    height: min(65vh, 420px);
    min-height: 220px;
    display: flex;
    align-items: center;
    justify-content: center;
    margin-bottom: 10px;
}

.frame {
    overflow: hidden;
    border: 2px solid #36a2ff;
    background: #222;
}

.frame img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
    transform: scale(1);
    transform-origin: center;
}

.zoom-controls {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 15px;
}

#zoom {
    flex: 1;
    min-width: 0;
    accent-color: #36a2ff;
}

#reset {
    padding: 8px 12px;
    border: 1px solid #444;
    background: #1b1b20;
    color: #eee;
    font-size: 14px;
}

.options {
    display: flex;
    gap: 8px;
    margin-bottom: 10px;
}

.option {
    flex: 1;
    padding: 12px 5px;
    border: 1px solid #444;
    background: #1b1b20;
    color: #eee;
    font-size: 15px;
}

.option.active {
    border-color: #36a2ff;
    background: #17334a;
}

#continue {
    width: 100%;
    margin-top: 5px;
    padding: 12px;
    border: 0;
    background: #1685df;
    color: white;
    font-size: 15px;
}

#continue:disabled {
    opacity: 0.6;
}
</style>
</head>

<body>
<main>

<div class="preview" id="preview">
    <div class="frame" id="frame">
        <img
            id="image"
            src="<?= htmlspecialchars($thumbnail, ENT_QUOTES, 'UTF-8') ?>"
            alt=""
        >
    </div>
</div>

<div class="zoom-controls">
    <input
        type="range"
        id="zoom"
        min="0.05"
        max="3"
        step="0.01"
        value="<?= htmlspecialchars((string)$mediaZoom, ENT_QUOTES, 'UTF-8') ?>"
    >
    <button id="reset" type="button">Padrão</button>
</div>

<div class="options" id="formats">
    <button class="option" data-format="16:9" type="button">16:9</button>
    <button class="option" data-format="1:1" type="button">1:1</button>
    <button class="option" data-format="4:3" type="button">4:3</button>
</div>

<div class="options" id="orientations">
    <button class="option" data-orientation="landscape" type="button">Deitado</button>
    <button class="option" data-orientation="portrait" type="button">Em pé</button>
</div>

<button id="continue" type="button">Continuar</button>

</main>

<script>
const projectId = <?= json_encode($projectId) ?>;
const mediaId = <?= json_encode($mediaId) ?>;

const initialConfig = <?= json_encode([
    'format' => $config['format'],
    'orientation' => $config['orientation'],
    'zoom' => $mediaZoom
], JSON_UNESCAPED_SLASHES) ?>;

const preview = document.querySelector('#preview');
const frame = document.querySelector('#frame');
const image = document.querySelector('#image');
const zoom = document.querySelector('#zoom');
const continueButton = document.querySelector('#continue');

let selectedFormat = initialConfig.format;
let orientation = initialConfig.orientation;

function updateFrame() {
    let [w, h] = selectedFormat.split(':').map(Number);

    if (orientation === 'portrait' && w !== h) {
        [w, h] = [h, w];
    }

    const ratio = w / h;
    const maxWidth = preview.clientWidth;
    const maxHeight = preview.clientHeight;

    const width = Math.min(maxWidth, maxHeight * ratio);
    const height = width / ratio;

    frame.style.width = width + 'px';
    frame.style.height = height + 'px';
}

function updateZoom() {
    image.style.transform = `scale(${zoom.value})`;
}

function selectOption(container, selected, attribute) {
    container.querySelectorAll('button').forEach(button => {
        button.classList.toggle(
            'active',
            button.dataset[attribute] === selected
        );
    });
}

function updateOptions() {
    selectOption(
        document.querySelector('#formats'),
        selectedFormat,
        'format'
    );

    selectOption(
        document.querySelector('#orientations'),
        orientation,
        'orientation'
    );
}

// Formato
document.querySelector('#formats').addEventListener('click', e => {
    const button = e.target.closest('button[data-format]');

    if (!button) return;

    selectedFormat = button.dataset.format;

    updateOptions();
    updateFrame();
});

// Orientação
document.querySelector('#orientations').addEventListener('click', e => {
    const button = e.target.closest('button[data-orientation]');

    if (!button) return;

    orientation = button.dataset.orientation;

    updateOptions();
    updateFrame();
});

// Zoom
zoom.addEventListener('input', updateZoom);

// Restaurar padrão
document.querySelector('#reset').addEventListener('click', () => {
    selectedFormat = '16:9';
    orientation = 'landscape';
    zoom.value = 1;

    updateOptions();
    updateFrame();
    updateZoom();
});

// Redimensionamento
window.addEventListener('resize', updateFrame);

// Inicialização
updateOptions();
updateFrame();
updateZoom();

// Salvar e continuar
continueButton.addEventListener('click', async () => {
    continueButton.disabled = true;
    continueButton.textContent = 'Salvando...';

    try {
        const response = await fetch(location.href, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                format: selectedFormat,
                orientation: orientation,
                zoom: Number(zoom.value)
            })
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.error || 'Erro ao salvar configurações');
        }

        location.href = 'editor.php?project_id=' +
            encodeURIComponent(projectId) +
            '&media_id=' +
            encodeURIComponent(mediaId);

    } catch (error) {
        alert(error.message || 'Não foi possível salvar as configurações.');

        continueButton.disabled = false;
        continueButton.textContent = 'Continuar';
    }
});
</script>

</body>
</html>
