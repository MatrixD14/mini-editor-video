<?php
require_once __DIR__ . '/FFmpeg.php';

$jobId = $argv[1] ?? '';
if (!preg_match('/^[a-f0-9]{16}$/', $jobId)) exit(1);

$jobFile = JOBS_DIR . "/$jobId.json";
$job = json_decode(@file_get_contents($jobFile), true);
if (!$job) exit(1);

$update = function (array $patch) use ($jobFile, &$job) {
    $job = array_merge($job, $patch);
    file_put_contents($jobFile . '.tmp', json_encode($job));
    rename($jobFile . '.tmp', $jobFile);
};

$update(['status' => 'processing']);

try {
    $id  = $job['source_id'] ?? '';
    $ext = $job['source_ext'] ?? '';

    if (!preg_match('/^[a-f0-9]{16}$/', $id) ||
        !in_array($ext, ['mp4','mov','mkv','webm','avi','m4v'], true)) {
        throw new RuntimeException('Projeto inválido');
    }

    $dir = PROJECTS_DIR . '/' . $id;
    $src = $dir . '/original.' . $ext;
    if (!is_file($src)) throw new RuntimeException('Original não encontrado');

    $proxyDir = TEMP_DIR . '/proxies';
    if (!is_dir($proxyDir)) mkdir($proxyDir, 0775, true);

    $out    = $proxyDir . '/' . $id . '_proxy.mp4';
    $outTmp = $proxyDir . '/' . $id . '_proxy.tmp.mp4';
    @unlink($outTmp);

    $info = FFmpeg::probe($src);
    $hasA = FFmpeg::hasAudio($info);
    $dur  = FFmpeg::duration($info);

    $video = null; $audio = null;
    foreach ($info['streams'] ?? [] as $s) {
        if (($s['codec_type'] ?? '') === 'video' && !$video) $video = $s;
        if (($s['codec_type'] ?? '') === 'audio' && !$audio) $audio = $s;
    }
    if (!$video) throw new RuntimeException('Vídeo inválido');

    $height      = (int)($video['height'] ?? 0);
    $width       = (int)($video['width'] ?? 0);
    $videoCodec  = $video['codec_name'] ?? '';
    $audioCodec  = $audio['codec_name'] ?? '';
    $pixelFormat = $video['pix_fmt'] ?? '';

    // Para PREVIEW, não precisa passar de 1080p.
    // Se quiser aceitar 1200p nativo, suba para 1200 (mas navegador sofre em 4K).
    $maxPreviewHeight = 1080;

    $videoOk =
        $videoCodec === 'h264' &&
        $pixelFormat === 'yuv420p' &&
        $height > 0 &&
        $height <= $maxPreviewHeight;

    $audioOk = !$hasA || $audioCodec === 'aac';

    // Alvo do re-encode (só se $videoOk = false)
    if ($dur > 20 * 60)    { $h = 240; $crf = 32; }
    elseif ($dur > 5 * 60) { $h = 360; $crf = 30; }
    else                   { $h = 480; $crf = 28; }

    // ============================================================
    //  Monta o $args de UMA vez, na ordem correta do ffmpeg:
    //  [inputs] [maps] [codecs] [flags] [saída]
    // ============================================================
    $args = ['-i', $src];

    // Maps (sempre só primeiro vídeo + primeiro áudio opcional)
    $args[] = '-map'; $args[] = '0:v:0';
    if ($hasA) {
        $args[] = '-map'; $args[] = '0:a:0?';
    }

    // Vídeo
    if ($videoOk) {
        $args[] = '-c:v'; $args[] = 'copy';
    } else {
        $args[] = '-vf';    $args[] = "scale=-2:$h";
        $args[] = '-c:v';   $args[] = 'libx264';
        $args[] = '-preset'; $args[] = 'ultrafast';
        $args[] = '-crf';   $args[] = (string)$crf;
        $args[] = '-pix_fmt'; $args[] = 'yuv420p';
        $args[] = '-g';     $args[] = '48';
    }

    // Áudio
    if (!$hasA) {
        $args[] = '-an';
    } elseif ($audioOk) {
        $args[] = '-c:a'; $args[] = 'copy';
    } else {
        $args[] = '-c:a'; $args[] = 'aac';
        $args[] = '-b:a'; $args[] = '64k';
    }

    // Faststart garante moov atom no começo → browser carrega na hora
    $args[] = '-movflags'; $args[] = '+faststart';

    // Saída — SEMPRE no final
    $args[] = $outTmp;

    $r = FFmpeg::run($args);
    if ($r['code'] !== 0) {
        @unlink($outTmp);
        throw new RuntimeException('FFmpeg proxy falhou: ' . $r['log']);
    }

    if (!rename($outTmp, $out)) {
        @unlink($outTmp);
        throw new RuntimeException('Erro ao publicar proxy');
    }

    $update([
        'status'    => 'done',
        'progress'  => 100,
        'proxy_url' => "api/proxy.php?id=$id",
    ]);

} catch (Throwable $e) {
    $sid = $job['source_id'] ?? '';
    if (preg_match('/^[a-f0-9]{16}$/', $sid)) {
        @unlink(TEMP_DIR . '/proxies/' . $sid . '_proxy.tmp.mp4');
    }
    $update(['status' => 'error', 'error' => $e->getMessage()]);
    exit(1);
}
