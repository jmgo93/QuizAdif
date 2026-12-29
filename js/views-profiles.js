// Diálogo de perfiles locales.
import { activeProfile, createProfile, deleteProfile, profiles, renameProfile, switchProfile } from './profiles.js';
import { btn, confirmDialog, esc, iconBtn, modal, toast } from './ui.js';

export function paintProfileButton() {
  const b = document.getElementById('btnProfile'), p = activeProfile();
  b.innerHTML = `<span class="avatar">${esc([...p.name][0].toUpperCase())}</span>`;
  b.title = `Perfil: ${p.name}`; b.setAttribute('aria-label', `Perfil: ${p.name}. Pulsar para cambiar`);
}

export function profilesDialog() {
  const dialog = modal('', { label: 'Perfiles' }), el = dialog.firstElementChild;
  const render = () => {
    const me = activeProfile();
    el.innerHTML = `      <div class="flex justify-between items-center"><h2 class="text-2xl">Perfiles</h2>${iconBtn('close', 'Cerrar', 'data-close', '-mr-3')}</div>
      <p class="text-sm text-variant mt-1 mb-4">Cada persona tiene su progreso, sus estadísticas y sus temas desbloqueados. Todo se guarda solo en este dispositivo y los perfiles no llevan contraseña.</p>
      <ul class="space-y-2">${profiles().map(p => `<li class="flex items-center gap-2 card !p-2 !pl-4 !rounded-2xl">
        <span class="avatar shrink-0">${esc([...p.name][0].toUpperCase())}</span>
        ${p.id === me.id ? `<input data-name value="${esc(p.name)}" maxlength="40" aria-label="Tu nombre" class="flex-1 min-w-0 px-3"><span class="text-sm font-medium text-brand-600 pr-2">En uso</span>`
          : `<b class="flex-1 min-w-0 truncate">${esc(p.name)}</b>${btn('Usar', `data-use="${esc(p.id)}"`, 'ghost')}${iconBtn('delete', `Borrar ${p.name}`, `data-del="${esc(p.id)}"`)}`}</li>`).join('')}</ul>
      <form class="flex gap-2 mt-4"><input name="n" maxlength="40" required placeholder="Nombre del nuevo perfil" aria-label="Nombre del nuevo perfil" class="flex-1 min-w-0 px-3">${btn('Crear', 'type="submit"')}</form>`;
    el.querySelector('[data-close]').onclick = () => dialog.close();
    el.querySelector('[data-name]').onchange = e => { renameProfile(me.id, e.target.value); paintProfileButton(); render(); };
    el.querySelectorAll('[data-use]').forEach(b => b.onclick = () => switchProfile(b.dataset.use));
    el.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      const p = profiles().find(x => x.id === b.dataset.del);
      if (!await confirmDialog(`¿Borrar el perfil «${p.name}»?`, 'Se eliminan su progreso, sus estadísticas y sus preguntas propias. No se puede deshacer.', 'Borrar')) return;
      try { await deleteProfile(p.id); toast('Perfil borrado'); } catch (e) { toast(e.message, 'err'); }
      render();
    });
    el.querySelector('form').onsubmit = e => { e.preventDefault(); try { switchProfile(createProfile(e.target.n.value).id); } catch (err) { toast(err.message, 'err'); } };
  };
  render();
}
