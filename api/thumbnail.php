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

$file = PROJECTS_DIR . '/' . $projectId
      . '/media/' . $mediaId . '/thumbnail.jpg';

if (!is_file($file)) {
    http_response_code(404);
    exit;
}

header('Content-Type: image/jpeg');
header('Cache-Control: public, max-age=3600');
header('Content-Length: ' . filesize($file));

readfile($file);
