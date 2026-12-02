<?php
require_once __DIR__ . '/../config.php';

$projectId = $_GET['project_id'] ?? '';
$mediaId   = $_GET['media_id'] ?? '';

if (
    !preg_match('/^[a-f0-9]{16}$/', $projectId) ||
    !preg_match('/^[a-f0-9]{8}$/', $mediaId)
) {
    http_response_code(400);
    exit;
}

// Proxy permanente dentro da pasta da mídia
$file = PROJECTS_DIR . '/' . $projectId
      . '/media/' . $mediaId . '/proxy.mp4';

if (!is_file($file)) {
    http_response_code(404);
    exit;
}

$size = filesize($file);
$start = 0;
$end = $size - 1;

if (
    isset($_SERVER['HTTP_RANGE']) &&
    preg_match('/bytes=(\d*)-(\d*)/', $_SERVER['HTTP_RANGE'], $m)
) {
    $start = $m[1] === '' ? 0 : (int)$m[1];
    $end = $m[2] === '' ? $size - 1 : (int)$m[2];

    if ($start > $end || $start >= $size || $end >= $size) {
        http_response_code(416);
        header("Content-Range: bytes */$size");
        exit;
    }

    http_response_code(206);
    header("Content-Range: bytes $start-$end/$size");
}

header('Content-Type: video/mp4');
header('Accept-Ranges: bytes');
header('Content-Length: ' . ($end - $start + 1));
header('Cache-Control: public, max-age=3600');

while (ob_get_level()) {
    ob_end_clean();
}

$fp = fopen($file, 'rb');

if (!$fp) {
    http_response_code(500);
    exit;
}

fseek($fp, $start);

$remaining = $end - $start + 1;
$chunk = 256 * 1024;

while ($remaining > 0 && !feof($fp)) {
    $read = min($chunk, $remaining);
    $data = fread($fp, $read);

    if ($data === false || $data === '') {
        break;
    }

    echo $data;
    flush();

    $remaining -= strlen($data);
}

fclose($fp);
