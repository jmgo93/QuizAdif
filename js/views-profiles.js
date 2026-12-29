// Diálogo de perfiles locales.
import { activeProfile, createProfile, deleteProfile, profiles, renameProfile, switchProfile } from './profiles.js';
import { btn, confirmDialog, esc, h, toast } from './ui.js';

export function paintProfileButton() {
  const b = document.getElementById('btnProfile'), p = activeProfile();
  b.textContent = [...p.name][0].toUpperCase();
  b.title = `Perfil: ${p.name}`; b.setAttribute('aria-label', `Perfil: ${p.name}. Pulsar para cambiar`);
}

export function profilesDialog() {
  const el = h('<div role="dialog" aria-modal="true" aria-label="Perfiles" class="fixed inset-0 z-40 bg-slate-900/50 flex items-end md:items-center justify-center md:p-4"></div>');
  const close = () => el.remove();
  const render = () => {
    const me = activeProfile();
    el.innerHTML = `<div class="bg-white w-full md:max-w-md rounded-t-2xl md:rounded-2xl p-6 max-h-[85vh] overflow-y-auto">
      <div class="flex justify-between items-start"><h2 class="text-xl font-extrabold">Perfiles</h2><button data-close class="w-9 h-9 rounded-lg bg-slate-100" aria-label="Cerrar">✕</button></div>
      <p class="text-sm text-slate-500 mt-1 mb-4">Cada persona tiene su progreso, sus estadísticas y sus temas desbloqueados. Todo se guarda solo en este dispositivo y los perfiles no llevan contraseña.</p>
      <ul class="space-y-2">${profiles().map(p => `<li class="flex items-center gap-2 border-2 ${p.id === me.id ? 'border-brand-500' : 'border-slate-200'} rounded-xl p-2.5">
        <span class="w-9 h-9 rounded-full bg-brand-100 text-brand-700 font-black grid place-items-center shrink-0">${esc([...p.name][0].toUpperCase())}</span>
        ${p.id === me.id ? `<input data-name value="${esc(p.name)}" maxlength="40" aria-label="Tu nombre" class="flex-1 min-w-0 border border-slate-200 rounded-lg px-2 py-1.5 font-bold"><span class="text-xs font-bold text-brand-600">En uso</span>`
          : `<b class="flex-1 min-w-0 truncate">${esc(p.name)}</b>${btn('Usar', `data-use="${esc(p.id)}"`, 'ghost').replace('py-2.5 px-4', 'py-1.5 px-3 text-sm')}<button data-del="${esc(p.id)}" class="w-9 h-9 rounded-lg hover:bg-rose-50" aria-label="Borrar ${esc(p.name)}">🗑</button>`}</li>`).join('')}</ul>
      <form class="flex gap-2 mt-4"><input name="n" maxlength="40" required placeholder="Nombre del nuevo perfil" aria-label="Nombre del nuevo perfil" class="flex-1 min-w-0 border-2 border-slate-200 rounded-xl px-3 py-2.5">${btn('Crear', 'type="submit"')}</form></div>`;
    el.querySelector('[data-close]').onclick = close;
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
  el.addEventListener('click', e => { if (e.target === el) close(); });
  render();
  document.body.appendChild(el);
}
