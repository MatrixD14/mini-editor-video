<?php require_once __DIR__ .'/config.php'; ?>
<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Lista</title><style>
body{background:#0f0f12;color:#eee}
#btn-new-project{margin:30px}
#file{display:none}
#project-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px}
.project-card{position:relative;overflow:hidden;cursor:pointer}
.project-thumb{width:100%;aspect-ratio:16/9;object-fit:cover}
.project-delete{position:absolute;top:0}
.project-name{overflow-wrap:anywhere}
</style></head><body>
<button id="btn-new-project">Add</button>
<input type="file" id="file" accept="video/*">
<div id="project-list"></div>
<script src="assets/js/home.js"></script>
</body></html>
