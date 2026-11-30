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

if (!in_array($ext, ['mp4','mov','mkv','webm','avi','m4v'], true)) {
    $fail('Formato não suportado');
}

$id = bin2hex(random_bytes(8));
$dir = PROJECTS_DIR . '/' . $id;

if (!mkdir($dir, 0775, true)) {
    $fail('Não foi possível criar o projeto', 500);
}

$dest = $dir . '/original.' . $ext;

if (!move_uploaded_file($_FILES['video']['tmp_name'], $dest)) {
    @rmdir($dir);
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

    file_put_contents($dir . '/name.txt', $name);

    // Miniatura estática
    $thumbArgs = [
        '-ss', (string)min(1, max(0, $duration / 2)),
        '-i', $dest,
        '-frames:v', '1',
        '-vf', 'scale=480:-2',
        '-q:v', '4',
        $dir . '/thumbnail.jpg'
    ];

    $thumb = FFmpeg::run($thumbArgs);

    if ($thumb['code'] !== 0 || !file_exists($dir . '/thumbnail.jpg')) {
        throw new RuntimeException('Falha ao gerar miniatura');
    }

    // Criar tarefa de proxy
    $proxyJobId = bin2hex(random_bytes(8));

    file_put_contents(JOBS_DIR . "/$proxyJobId.json", json_encode([
        'id' => $proxyJobId,
        'type' => 'proxy',
        'status' => 'queued',
        'progress' => 0,
        'source_id' => $id,
        'source_ext' => $ext,
        'created_at' => time(),
    ]));

    $cmd = escapeshellarg(PHP_BIN) . ' '
         . escapeshellarg(BASE_DIR . '/core/proxy_worker.php') . ' '
         . escapeshellarg($proxyJobId);

    exec($cmd . ' > /dev/null 2>&1 &');

    echo json_encode([
        'id' => $id,
        'project_id' => $id,
        'name' => $name,
        'ext' => $ext,
        'duration' => $duration,
        'width' => $video['width'] ?? 0,
        'height' => $video['height'] ?? 0,
        'has_audio' => FFmpeg::hasAudio($info),
        'fps' => round($fps, 3),
        'proxy_job' => $proxyJobId,
    ]);

} catch (Throwable $e) {
    // Remove projeto incompleto
    foreach (glob($dir . '/*') ?: [] as $file) {
        if (is_file($file)) @unlink($file);
    }

    @rmdir($dir);

    $fail($e->getMessage(), 500);
}
