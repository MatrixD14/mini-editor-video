let permitirSaida = false;
window.addEventListener('beforeunload', e => {
    if (permitirSaida) return;
    e.preventDefault();
    e.returnValue = '';
});
function sairSemSalvar() {
    if (!confirm('Deseja sair sem salvar o projeto?')) return;
    permitirSaida = true;
    history.back();
}
