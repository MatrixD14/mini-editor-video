<?php
require_once __DIR__ . '/../config.php';

header('Content-Type: application/json');

function removeDirectory(string $dir): void {
    if (!is_dir($dir)) return;

    foreach (scandir($dir) as $item) {
        if ($item === '.' || $item === '..') continue;

        $path = $dir . '/' . $item;

        if (is_dir($path)) {
            removeDirectory($path);
        } else {
            @unlink($path);
        }
    }

    @rmdir($dir);
}

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $projects = [];

    foreach (glob(PROJECTS_DIR . '/*', GLOB_ONLYDIR) ?: [] as $dir) {
        $id = basename($dir);

        if (!preg_match('/^[a-f0-9]{16}$/', $id)) continue;

        $nameFile = $dir . '/name.txt';
        $thumb = $dir . '/thumbnail.jpg';

        $originals = glob($dir . '/original.*') ?: [];

        if (!$originals) continue;

        $projects[] = [
            'id' => $id,
            'name' => is_file($nameFile)
                ? trim(file_get_contents($nameFile))
                : 'Projeto sem nome',
            'ext' => pathinfo($originals[0], PATHINFO_EXTENSION),
            'thumbnail' => 'api/thumbnail.php?id=' . $id,
        ];
    }

    echo json_encode(['projects' => $projects]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] === 'DELETE') {
    $id = $_GET['id'] ?? '';

    if (!preg_match('/^[a-f0-9]{16}$/', $id)) {
        http_response_code(400);
        echo json_encode(['error' => 'ID inválido']);
        exit;
    }

    $dir = PROJECTS_DIR . '/' . $id;

    if (!is_dir($dir)) {
        http_response_code(404);
        echo json_encode(['error' => 'Projeto não encontrado']);
        exit;
    }
    //@unlink(TEMP_DIR . '/proxies/' . $id . '_proxy.mp4');
    removeDirectory($dir);

    echo json_encode(['success' => true]);
    exit;
}

http_response_code(405);
echo json_encode(['error' => 'Método não permitido']);
