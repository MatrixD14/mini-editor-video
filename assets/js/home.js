'use strict';
const $ = s => document.querySelector(s);
const list = $('#project-list'), btn = $('#btn-new-project'), file = $('#file');
btn.onclick = () => file.click();
file.onchange = async () => {
    const f = file.files[0], name = f && prompt('Nome:', f.name.replace(/\.[^.]+$/, ''));
    if (!name?.trim()) return file.value = '';
    btn.disabled = true;
    try {
        const fd = new FormData();
        fd.append('video', f);
        fd.append('name', name.trim());
        const d = await (await fetch('api/upload.php', {method:'POST',body:fd})).json();
        if (d.error) throw Error(d.error);
        location.href = 'editor.php?id=' + encodeURIComponent(d.id);
    } catch(e) { alert(e.message); }
    finally { btn.disabled = false; file.value = ''; }
};
list.onclick = async e => {
    const card = e.target.closest('.project-card');
    if (!card) return;
    if (e.target.closest('.project-delete')) {
        if (!confirm('Certeza que quer excluir?')) return;
        try {
            const d = await (await fetch('api/projects.php?id='+encodeURIComponent(card.dataset.id),{method:'DELETE'})).json();
            if (d.error) throw Error(d.error);
            card.remove();
        } catch(e) { alert(e.message); }
    } else location.href = 'editor.php?id=' + encodeURIComponent(card.dataset.id);
};
(async () => {
    try {
        const d = await (await fetch('api/projects.php')).json();
        list.innerHTML = (d.projects || []).map(p => `
            <div class="project-card" data-id="${p.id}">
                <img class="project-thumb" src="${p.thumbnail}" loading="lazy">
                <div class="project-name">${p.name}</div>
                <button class="project-delete" type="button">×</button>
            </div>`).join('');
    } catch { list.textContent = 'Erro ao carregar'; }
})();
