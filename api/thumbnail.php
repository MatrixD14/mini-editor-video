<?php
require_once __DIR__ . '/../config.php';

$id = $_GET['id'] ?? '';

if (!preg_match('/^[a-f0-9]{16}$/', $id)) {
    http_response_code(400);
    exit;
}

$file = PROJECTS_DIR . '/' . $id . '/thumbnail.jpg';

if (!is_file($file)) {
    http_response_code(404);
    exit;
}

header('Content-Type: image/jpeg');
header('Cache-Control: public, max-age=3600');
header('Content-Length: ' . filesize($file));

readfile($file);
