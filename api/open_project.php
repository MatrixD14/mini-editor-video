<?php
require_once __DIR__ . '/../core/FFmpeg.php';

header('Content-Type: application/json');

$id = $_GET['id'] ?? '';

if (!preg_match('/^[a-f0-9]{16}$/', $id)) {
    http_response_code(400);
    exit(json_encode(['error' => 'Projeto inválido']));
}

$dir = PROJECTS_DIR . '/' . $id;
$originals = glob($dir . '/original.*') ?: [];

if (!$originals) {
    http_response_code(404);
    exit(json_encode(['error' => 'Vídeo não encontrado']));
}

$dest = $originals[0];
$ext = pathinfo($dest, PATHINFO_EXTENSION);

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
        throw new RuntimeException('Vídeo inválido');
    }

    $fps = 0;

    if (!empty($video['r_frame_rate'])) {
        $p = explode('/', $video['r_frame_rate']);

        if (count($p) === 2 && (int)$p[1] > 0) {
            $fps = (int)$p[0] / (int)$p[1];
        }
    }

    $proxyDir  = TEMP_DIR . '/proxies';
    $proxyFile = $proxyDir . '/' . $id . '_proxy.mp4';

    $proxyExists =
        is_file($proxyFile) &&
        filesize($proxyFile) > 0 &&
        filemtime($proxyFile) >= filemtime($dest);

    // Procura um job de proxy já em andamento para este projeto
    $pendingJobId = null;
    if (!$proxyExists) {
        foreach (glob(JOBS_DIR . '/*.json') ?: [] as $jf) {
            $j = json_decode(@file_get_contents($jf), true);
            if (!$j) continue;
            if (($j['type'] ?? '') !== 'proxy') continue;
            if (($j['source_id'] ?? '') !== $id) continue;
            if (!in_array($j['status'] ?? '', ['queued', 'processing'], true)) continue;
            // Ignora jobs zumbis (mais de 2h) para não travar o editor para sempre
            if (isset($j['created_at']) && (time() - (int)$j['created_at']) > 7200) continue;
            $pendingJobId = $j['id'];
            break;
        }
    }

    if ($proxyExists) {
        $proxyJobId = bin2hex(random_bytes(8));
        $job = [
            'id' => $proxyJobId,
            'type' => 'proxy',
            'status' => 'done',
            'progress' => 100,
            'source_id' => $id,
            'proxy_url' => "api/proxy.php?id=$id",
            'created_at' => time(),
        ];
        file_put_contents(JOBS_DIR . "/$proxyJobId.json", json_encode($job));
    } elseif ($pendingJobId) {
        // Já existe um worker rodando — só espera ele
        $proxyJobId = $pendingJobId;
    } else {
        $proxyJobId = bin2hex(random_bytes(8));
        $job = [
            'id' => $proxyJobId,
            'type' => 'proxy',
            'status' => 'queued',
            'progress' => 0,
            'source_id' => $id,
            'source_ext' => $ext,
            'created_at' => time(),
        ];
        file_put_contents(JOBS_DIR . "/$proxyJobId.json", json_encode($job));

        $cmd = escapeshellarg(PHP_BIN) . ' '
             . escapeshellarg(BASE_DIR . '/core/proxy_worker.php') . ' '
             . escapeshellarg($proxyJobId);
        exec($cmd . ' > /dev/null 2>&1 &');
    }
    echo json_encode([
        'id' => $id,
        'project_id' => $id,
        'name' => trim(@file_get_contents($dir . '/name.txt')),
        'ext' => $ext,
        'duration' => FFmpeg::duration($info),
        'width' => $video['width'] ?? 0,
        'height' => $video['height'] ?? 0,
        'has_audio' => FFmpeg::hasAudio($info),
        'fps' => round($fps, 3),
        'proxy_job' => $proxyJobId,
    ]);

} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(['error' => $e->getMessage()]);
}
