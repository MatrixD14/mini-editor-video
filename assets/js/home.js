'use strict';

const $ = s => document.querySelector(s);

const list = $('#project-list');
const btn  = $('#btn-new-project');
const file = $('#file');

btn.onclick = () => file.click();

/* ---------- novo projeto ---------- */

file.onchange = async () => {
    const f = file.files[0];

    const name = f && prompt(
        'Nome:',
        f.name.replace(/\.[^.]+$/, '')
    );

    if (!name?.trim()) {
        file.value = '';
        return;
    }

    btn.disabled = true;

    try {
        const fd = new FormData();

        fd.append('video', f);
        fd.append('name', name.trim());

        const response = await fetch('api/upload.php', {
            method: 'POST',
            body: fd
        });

        const d = await response.json();

        if (d.error) throw Error(d.error);

        location.href = 'framing.php?project_id=' +
            encodeURIComponent(d.project_id) +
            '&media_id=' +
            encodeURIComponent(d.media_id);

    } catch (e) {
        alert(e.message);
    } finally {
        btn.disabled = false;
        file.value = '';
    }
};

/* ---------- ações dos projetos ---------- */

list.onclick = async e => {
    const card = e.target.closest('.project-card');

    if (!card) return;

    const projectId = card.dataset.projectId;
    const mediaId   = card.dataset.mediaId;

    if (e.target.closest('.project-delete')) {
        if (!confirm('Certeza que quer excluir?')) return;

        try {
            const response = await fetch(
                'api/projects.php?id=' + encodeURIComponent(projectId),
                { method: 'DELETE' }
            );

            const d = await response.json();

            if (d.error) throw Error(d.error);

            card.remove();

        } catch (e) {
            alert(e.message);
        }

    } else {
        location.href = 'editor.php?project_id=' +
            encodeURIComponent(projectId) +
            '&media_id=' +
            encodeURIComponent(mediaId);
    }
};

/* ---------- carregar projetos ---------- */

(async () => {
    try {
        const response = await fetch('api/projects.php');
        const d = await response.json();

        if (d.error) throw Error(d.error);

        list.innerHTML = (d.projects || []).map(p => `
            <div class="project-card"
                 data-project-id="${p.project_id}"
                 data-media-id="${p.media_id}">

                <img class="project-thumb"
                     src="${p.thumbnail}"
                     loading="lazy">

                <div class="project-name">${p.name}</div>

                <button class="project-delete" type="button">×</button>
            </div>
        `).join('');

    } catch {
        list.textContent = 'Erro ao carregar';
    }
})();
