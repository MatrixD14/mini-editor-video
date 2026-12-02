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

// ---------- LISTAR PROJETOS ----------
if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $projects = [];

    foreach (glob(PROJECTS_DIR . '/*', GLOB_ONLYDIR) ?: [] as $dir) {
        $projectId = basename($dir);

        if (!preg_match('/^[a-f0-9]{16}$/', $projectId)) {
            continue;
        }

        $nameFile = $dir . '/name.txt';
        $mediaRoot = $dir . '/media';

        if (!is_dir($mediaRoot)) {
            continue;
        }

        // Localizar mídias do projeto
        $mediaDirs = glob($mediaRoot . '/*', GLOB_ONLYDIR) ?: [];

        sort($mediaDirs, SORT_STRING);

        $firstMedia = null;

        foreach ($mediaDirs as $mediaDir) {
            $mediaId = basename($mediaDir);

            if (!preg_match('/^[a-f0-9]{8}$/', $mediaId)) {
                continue;
            }

            $originals = glob($mediaDir . '/original.*') ?: [];

            if (!$originals) {
                continue;
            }

            $firstMedia = [
                'media_id' => $mediaId,
                'ext' => pathinfo($originals[0], PATHINFO_EXTENSION)
            ];

            break;
        }

        // Ignorar projetos sem mídia válida
        if (!$firstMedia) {
            continue;
        }

        $projects[] = [
            'id' => $projectId,
            'project_id' => $projectId,
            'media_id' => $firstMedia['media_id'],
            'name' => is_file($nameFile)
                ? trim(file_get_contents($nameFile))
                : 'Projeto sem nome',
            'ext' => $firstMedia['ext'],
            'thumbnail' => 'api/thumbnail.php?project_id=' .
                $projectId . '&media_id=' . $firstMedia['media_id']
        ];
    }

    echo json_encode(['projects' => $projects]);
    exit;
}

// ---------- EXCLUIR PROJETO ----------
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

    // Exclui o projeto inteiro, incluindo todas as mídias.
    removeDirectory($dir);

    echo json_encode(['success' => true]);
    exit;
}

http_response_code(405);
echo json_encode(['error' => 'Método não permitido']);
