<?php
require_once __DIR__ . '/../core/FFmpeg.php';

header('Content-Type: application/json');

$projectId = $_GET['project_id'] ?? '';
$mediaId   = $_GET['media_id'] ?? '';

if (
    !preg_match('/^[a-f0-9]{16}$/', $projectId) ||
    !preg_match('/^[a-f0-9]{8}$/', $mediaId)
) {
    http_response_code(400);
    exit(json_encode(['error' => 'Projeto ou mídia inválidos']));
}

$projectDir = PROJECTS_DIR . '/' . $projectId;
$mediaDir   = $projectDir . '/media/' . $mediaId;

if (!is_dir($mediaDir)) {
    http_response_code(404);
    exit(json_encode(['error' => 'Mídia não encontrada']));
}

$originals = glob($mediaDir . '/original.*') ?: [];

if (!$originals) {
    http_response_code(404);
    exit(json_encode(['error' => 'Vídeo não encontrado']));
}

$dest = $originals[0];
$ext = strtolower(pathinfo($dest, PATHINFO_EXTENSION));

if (!in_array($ext, ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v'], true)) {
    http_response_code(400);
    exit(json_encode(['error' => 'Formato de vídeo inválido']));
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
        throw new RuntimeException('inválido');
    }

    $fps = 0;

    if (!empty($video['r_frame_rate'])) {
        $p = explode('/', $video['r_frame_rate']);

        if (count($p) === 2 && (int)$p[1] > 0) {
            $fps = (int)$p[0] / (int)$p[1];
        }
    }

    // Proxy permanente dentro da pasta da mídia
    $proxyFile = $mediaDir . '/proxy.mp4';

    $proxyExists =
        is_file($proxyFile) &&
        filesize($proxyFile) > 0 &&
        filemtime($proxyFile) >= filemtime($dest);

    // Procurar tarefa de proxy em andamento para esta mídia
    $pendingJobId = null;

    if (!$proxyExists) {
        foreach (glob(JOBS_DIR . '/*.json') ?: [] as $jf) {
            $j = json_decode(@file_get_contents($jf), true);

            if (!$j) continue;
            if (($j['type'] ?? '') !== 'proxy') continue;
            if (($j['project_id'] ?? '') !== $projectId) continue;
            if (($j['media_id'] ?? '') !== $mediaId) continue;

            if (!in_array(
                $j['status'] ?? '',
                ['queued', 'processing'],
                true
            )) {
                continue;
            }

            // Ignorar tarefas antigas com mais de duas horas
            if (
                isset($j['created_at']) &&
                (time() - (int)$j['created_at']) > 7200
            ) {
                continue;
            }

            $pendingJobId = $j['id'] ?? basename($jf, '.json');
            break;
        }
    }

    // Proxy já está pronto
    if ($proxyExists) {
        $proxyJobId = bin2hex(random_bytes(8));

        $job = [
            'id' => $proxyJobId,
            'type' => 'proxy',
            'status' => 'done',
            'progress' => 100,
            'project_id' => $projectId,
            'media_id' => $mediaId,
            'source_ext' => $ext,
            'proxy_url' => 'api/proxy.php?project_id=' .
                $projectId . '&media_id=' . $mediaId,
            'created_at' => time()
        ];

        file_put_contents(
            JOBS_DIR . "/$proxyJobId.json",
            json_encode($job)
        );

    } elseif ($pendingJobId) {
        // Já existe um worker processando esta mídia
        $proxyJobId = $pendingJobId;

    } else {
        // Criar nova tarefa de proxy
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

        file_put_contents(
            JOBS_DIR . "/$proxyJobId.json",
            json_encode($job)
        );

        $cmd = escapeshellarg(PHP_BIN) . ' '
             . escapeshellarg(BASE_DIR . '/core/proxy_worker.php') . ' '
             . escapeshellarg($proxyJobId);

        exec($cmd . ' > /dev/null 2>&1 &');
    }
    $formatConfig = [
    'format' => '16:9',
    'orientation' => 'landscape'
];

    $formatFile = $projectDir . '/format.json';
    $zoom = 1.0;

if (is_file($formatFile)) {
    $saved = json_decode(file_get_contents($formatFile), true);

    if (is_array($saved)) {
        if (in_array($saved['format'] ?? '', ['16:9', '1:1', '4:3'], true)) {
            $formatConfig['format'] = $saved['format'];
        }

        if (in_array($saved['orientation'] ?? '', ['landscape', 'portrait'], true)) {
            $formatConfig['orientation'] = $saved['orientation'];
        }

        $zoom = (float)($saved['zoom'][$mediaId] ?? 1.0);
        $zoom = max(0.05, min(3.0, $zoom));
    }
}
    $format = $formatConfig['format'];
    $orientation = $formatConfig['orientation'];

    echo json_encode([
        'id' => $projectId,
        'project_id' => $projectId,
        'media_id' => $mediaId,
        'name' => trim(@file_get_contents($projectDir . '/name.txt')),
        'ext' => $ext,
        'duration' => FFmpeg::duration($info),
        'width' => $video['width'] ?? 0,
        'height' => $video['height'] ?? 0,
        'has_audio' => FFmpeg::hasAudio($info),
        'fps' => round($fps, 3),
        'proxy_job' => $proxyJobId,
        'format' => $format,
        'orientation' => $orientation,
        'zoom' => $zoom,
    ]);

} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(['error' => $e->getMessage()]);
}
