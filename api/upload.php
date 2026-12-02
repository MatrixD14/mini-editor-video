<?php
require_once __DIR__ . '/../core/FFmpeg.php';

header('Content-Type: application/json');

$fail = function (string $m, int $c = 400) {
    http_response_code($c);
    echo json_encode(['error' => $m]);
    exit;
};

if (empty($_FILES['video']) || $_FILES['video']['error'] !== UPLOAD_ERR_OK) {
    $fail('Upload falhou');
}

$name = trim($_POST['name'] ?? '');

if ($name === '') {
    $fail('Informe o nome do projeto');
}

$name = mb_substr($name, 0, 80);

$ext = strtolower(pathinfo($_FILES['video']['name'], PATHINFO_EXTENSION));

if (!in_array($ext, ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v'], true)) {
    $fail('Formato não suportado');
}

// IDs independentes
$projectId = bin2hex(random_bytes(8));
$mediaId   = bin2hex(random_bytes(4));

// Estrutura do projeto
$projectDir = PROJECTS_DIR . '/' . $projectId;
$mediaDir   = $projectDir . '/media/' . $mediaId;

if (!mkdir($mediaDir, 0775, true)) {
    $fail('Não foi possível criar o projeto', 500);
}

$dest = $mediaDir . '/original.' . $ext;

if (!move_uploaded_file($_FILES['video']['tmp_name'], $dest)) {
    removeUploadDirectory($projectDir);
    $fail('Falha ao salvar vídeo', 500);
}

try {
    $info = FFmpeg::probe($dest);

    $video = null;

    foreach ($info['streams'] ?? [] as $s) {
        if (($s['codec_type'] ?? '') === 'video') {
            $video = $s;
            break;
        }
    }

    if (!$video) {
        throw new RuntimeException('O arquivo não contém vídeo válido');
    }

    $duration = FFmpeg::duration($info);

    $fps = 0;

    if (!empty($video['r_frame_rate'])) {
        $p = explode('/', $video['r_frame_rate']);

        if (count($p) === 2 && (int)$p[1] > 0) {
            $fps = (int)$p[0] / (int)$p[1];
        }
    }

    // Nome do projeto
    if (file_put_contents($projectDir . '/name.txt', $name) === false) {
        throw new RuntimeException('Não foi possível salvar o nome do projeto');
    }

    // Configurações iniciais do projeto
    $format = [
        'format' => '16:9',
        'orientation' => 'landscape',
        'zoom' => [
            $mediaId => 1.0
        ]
    ];

    if (file_put_contents(
        $projectDir . '/format.json',
        json_encode($format, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES)
    ) === false) {
        throw new RuntimeException('Não foi possível salvar as configurações');
    }

    // Miniatura estática da mídia
    $thumbArgs = [
        '-ss', (string)min(1, max(0, $duration / 2)),
        '-i', $dest,
        '-frames:v', '1',
        '-vf', 'scale=480:-2',
        '-q:v', '4',
        $mediaDir . '/thumbnail.jpg'
    ];

    $thumb = FFmpeg::run($thumbArgs);

    if ($thumb['code'] !== 0 || !is_file($mediaDir . '/thumbnail.jpg')) {
        throw new RuntimeException('Falha ao gerar miniatura');
    }

    // Criar tarefa de proxy
    $proxyJobId = bin2hex(random_bytes(8));

    $job = [
        'id' => $proxyJobId,
        'type' => 'proxy',
        'status' => 'queued',
        'progress' => 0,
        'project_id' => $projectId,
        'media_id' => $mediaId,
        'source_ext' => $ext,
        'created_at' => time()
    ];

    if (file_put_contents(
        JOBS_DIR . "/$proxyJobId.json",
        json_encode($job)
    ) === false) {
        throw new RuntimeException('Não foi possível criar tarefa de proxy');
    }

    $cmd = escapeshellarg(PHP_BIN) . ' '
         . escapeshellarg(BASE_DIR . '/core/proxy_worker.php') . ' '
         . escapeshellarg($proxyJobId);

    exec($cmd . ' > /dev/null 2>&1 &');

    echo json_encode([
        'id' => $projectId,
        'project_id' => $projectId,
        'media_id' => $mediaId,
        'name' => $name,
        'ext' => $ext,
        'duration' => $duration,
        'width' => $video['width'] ?? 0,
        'height' => $video['height'] ?? 0,
        'has_audio' => FFmpeg::hasAudio($info),
        'fps' => round($fps, 3),
        'proxy_job' => $proxyJobId
    ]);

} catch (Throwable $e) {
    removeUploadDirectory($projectDir);
    $fail($e->getMessage(), 500);
}

// Remove diretório recursivamente em caso de falha.
function removeUploadDirectory(string $dir): void {
    if (!is_dir($dir)) return;

    foreach (scandir($dir) as $item) {
        if ($item === '.' || $item === '..') continue;

        $path = $dir . '/' . $item;

        if (is_dir($path)) {
            removeUploadDirectory($path);
        } else {
            @unlink($path);
        }
    }

    @rmdir($dir);
}
