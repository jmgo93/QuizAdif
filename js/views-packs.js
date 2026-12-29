// Pantalla de temas: elegir, desbloquear, bloquear y cargar paquetes.
import * as packs from './packs.js';
import { h, esc, btn, card, toast, confirmDialog } from './ui.js';

export async function packsView(root, ctx) {
  const all = await packs.list();
  const activeId = packs.active()?.id;

  const cardFor = (p) => {
    const open = !p.locked, isActive = p.id === activeId;
    return `
      <article data-pack="${esc(p.id)}" class="bg-white rounded-2xl border-2 ${isActive ? 'border-brand-500' : 'border-slate-200'} shadow-sm p-5 flex flex-col gap-3">
        <div class="flex items-start gap-3">
          <span class="text-4xl" aria-hidden="true">${esc(p.icon || '📚')}</span>
          <div class="flex-1 min-w-0">
            <h2 class="font-extrabold text-lg leading-tight">${esc(p.name)}</h2>
            <p class="text-xs font-bold text-slate-500 mt-0.5">${p.count ?? '—'} ${p.count === 1 ? 'pregunta' : 'preguntas'} · ${isActive ? '<span class="text-brand-600">En uso</span>' : open ? '<span class="text-emerald-600">✅ Disponible</span>' : '🔒 Con contraseña'}</p>
          </div>
        </div>
        ${p.subtopics?.length > 1 ? `<details class="text-sm"><summary class="cursor-pointer text-xs font-bold text-brand-600">${p.subtopics.length} subtemas</summary><ul class="mt-2 space-y-1 text-xs text-slate-600">${p.subtopics.map(t => `<li class="flex justify-between gap-2"><span>${esc(t.name)}</span><span class="tabular-nums">${t.count}</span></li>`).join('')}</ul></details>` : p.subtopicCount > 1 ? `<p class="text-xs font-bold text-slate-500">${p.subtopicCount} subtemas</p>` : ''}
        ${p.description ? `<p class="text-sm text-slate-600 flex-1">${esc(p.description)}</p>` : '<div class="flex-1"></div>'}
        ${open ? `
          <div class="flex gap-2 flex-wrap">
            ${btn(isActive ? 'Continuar →' : 'Abrir →', 'data-open').replace('px-4', 'px-4 flex-1')}
            ${p.key ? btn('🔒 Bloquear', 'data-lock', 'ghost').replace('px-4', 'px-3 text-sm') : ''}
            ${p.source === 'file' ? btn('🗑', 'data-remove title="Quitar" aria-label="Quitar tema"', 'ghost').replace('px-4', 'px-3 text-sm') : ''}
          </div>` : `
          <form data-unlock class="flex gap-2">
            <input type="password" autocomplete="off" autocapitalize="none" spellcheck="false" required aria-label="Contraseña de ${esc(p.name)}" placeholder="Contraseña" class="flex-1 min-w-0 border-2 border-slate-200 rounded-xl px-3 py-2.5 focus:border-brand-500 focus:ring-0">
            ${btn('Desbloquear', 'type="submit"').replace('px-4', 'px-3 text-sm')}
            ${p.source === 'file' ? btn('🗑', 'type="button" data-remove title="Quitar" aria-label="Quitar tema"', 'ghost').replace('px-4', 'px-3 text-sm') : ''}
          </form>
          <p data-msg role="alert" class="text-xs font-bold text-rose-600" hidden></p>`}
      </article>`;
  };

  root.innerHTML = `
    <div class="fade-in space-y-4">
      <div>
        <h1 class="text-2xl font-extrabold">Temas</h1>
        <p class="text-slate-500 text-sm mt-1">Elige qué quieres estudiar. Cada tema se desbloquea una vez con su contraseña y guarda su propio progreso en este dispositivo.</p>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">${all.map(cardFor).join('')}</div>
      ${card(`
        <h2 class="font-extrabold mb-1">Cargar otro paquete</h2>
        <p class="text-sm text-slate-500 mb-3">Si te han enviado un archivo de tema (.pack.json o .json), ábrelo aquí.</p>
        ${btn('📥 Elegir archivo', 'data-file', 'ghost')}
        <input id="packFile" type="file" accept=".json,application/json" hidden>`)}
    </div>`;

  const open = async (id) => { if (await packs.activate(id)) ctx.go('home'); };
  root.querySelectorAll('[data-pack]').forEach(el => {
    const p = all.find(x => x.id === el.dataset.pack), $ = (s) => el.querySelector(s);
    $('[data-open]')?.addEventListener('click', () => open(p.id));
    $('[data-lock]')?.addEventListener('click', async () => {
      if (!await confirmDialog(`¿Bloquear ${p.name}?`, 'Se borran las preguntas de este dispositivo. Tu progreso se conserva y vuelve al introducir la contraseña.', 'Bloquear', false)) return;
      await packs.lock(p.id); toast('Tema bloqueado'); ctx.go('packs');
    });
    $('[data-remove]')?.addEventListener('click', async () => {
      if (!await confirmDialog(`¿Quitar ${p.name}?`, 'Se eliminan sus preguntas y tu progreso en ella. No se puede deshacer.', 'Quitar')) return;
      await packs.remove(p.id); toast('Tema eliminado'); ctx.go('packs');
    });
    $('[data-unlock]')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = $('input'), button = $('button[type=submit]'), msg = $('[data-msg]');
      msg.hidden = true; button.disabled = true; button.textContent = 'Abriendo…';
      try {
        if (await packs.unlock(p, input.value)) { toast(`${p.name} desbloqueado`); return open(p.id); }
        msg.textContent = 'Contraseña incorrecta.'; input.select();
      } catch (err) {
        console.error(err);
        msg.textContent = navigator.onLine ? `No se pudo abrir: ${err.message}` : 'Necesitas conexión para desbloquearla por primera vez.';
      }
      msg.hidden = false; button.disabled = false; button.textContent = 'Desbloquear';
    });
  });

  const file = root.querySelector('#packFile');
  root.querySelector('[data-file]').onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files[0]; if (!f) return;
    try {
      const rec = await packs.addFromFile(JSON.parse(await f.text()), f.name);
      toast(rec.locked ? `«${rec.name}» cargado: introduce su contraseña` : `«${rec.name}» listo`);
      ctx.go('packs');
    } catch (e) { toast(`Error: ${e.message}`, 'err'); }
  };
}
