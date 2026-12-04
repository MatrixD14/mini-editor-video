<?php
require_once __DIR__ . '/core/FFmpeg.php';

$jobId = $_GET['job_id'] ?? '';

if (!preg_match('/^[a-f0-9]{1,64}$/', $jobId)) {
    http_response_code(400);
    exit('Exportação inválida.');
}

$jobFile = JOBS_DIR . "/{$jobId}.json";

if (!is_file($jobFile)) {
    http_response_code(404);
    exit('Exportação não encontrada.');
}

$job = json_decode(file_get_contents($jobFile), true);

if (
    !is_array($job) ||
    ($job['status'] ?? '') !== 'done' ||
    ($job['output'] ?? '') !== "exports/{$jobId}.mp4"
) {
    http_response_code(404);
    exit('Vídeo ainda não disponível.');
}

$videoFile = EXPORTS_DIR . "/{$jobId}.mp4";

if (!is_file($videoFile)) {
    http_response_code(404);
    exit('Arquivo de vídeo não encontrado.');
}

$videoUrl = 'exports/' . $jobId . '.mp4';
?>
<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Preview</title>

<style>
* {
    box-sizing: border-box;
}

body {
    margin: 0;
    min-height: 100vh;
    background: #000;
    display: flex;
    align-items: center;
    justify-content: center;
}

video {
    display: block;
    width: 100%;
    max-height: 100vh;
    object-fit: contain;
    background: #000;
}
</style>
</head>

<body>

<video controls autoplay playsinline preload="metadata">
    <source src="<?= htmlspecialchars($videoUrl, ENT_QUOTES, 'UTF-8') ?>" type="video/mp4">
    Seu navegador não suporta reprodução de vídeo.
</video>

</body>
</html>
