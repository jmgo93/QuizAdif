// Pantalla de temas: elegir, desbloquear, bloquear y cargar paquetes.
import * as packs from './packs.js';
import { readBundle } from './pack-crypto.js';
import { loadDocuments } from './views-docs.js';
import { esc, btn, card, icon, iconBtn, pageTitle, toast, confirmDialog } from './ui.js';

export async function packsView(root, ctx) {
  const all = await packs.list();
  const activeId = packs.active()?.id;

  const cardFor = (p) => {
    const open = !p.locked, isActive = p.id === activeId;
    return `
      <article data-pack="${esc(p.id)}" class="card flex flex-col gap-3" ${isActive ? 'style="border:2px solid rgb(var(--primary))"' : ''}>
        <div class="flex items-start gap-3">
          <span class="badge primary text-2xl" aria-hidden="true">${esc(p.icon || '📚')}</span>
          <div class="flex-1 min-w-0">
            <h2 class="text-lg font-medium text-lg leading-tight">${esc(p.name)}</h2>
            <p class="text-sm text-variant mt-0.5">${p.count ?? '—'} ${p.count === 1 ? 'pregunta' : 'preguntas'} · ${isActive ? 'En uso' : open ? 'Disponible' : 'Con contraseña'}</p>
          </div>
        </div>
        ${p.subtopics?.length > 1 ? `<details class="text-sm"><summary class="cursor-pointer text-xs font-bold text-brand-600">${p.subtopics.length} subtemas</summary><ul class="mt-2 space-y-1 text-xs text-variant">${p.subtopics.map(t => `<li class="flex justify-between gap-2"><span>${esc(t.name)}</span><span class="tabular-nums">${t.count}</span></li>`).join('')}</ul></details>` : p.subtopicCount > 1 ? `<p class="text-sm text-variant">${p.subtopicCount} subtemas</p>` : ''}
        ${p.description ? `<p class="text-sm text-variant flex-1">${esc(p.description)}</p>` : '<div class="flex-1"></div>'}
        ${open ? `
          <div class="flex gap-2 flex-wrap">
            ${btn(isActive ? 'Continuar' : 'Abrir', 'data-open').replace('px-5', 'px-5 flex-1')}
            ${p.key ? btn(`${icon('lock')}Bloquear`, 'data-lock', 'text') : ''}
            ${p.source === 'file' ? iconBtn('delete', 'Quitar tema', 'data-remove') : ''}
          </div>` : `
          <form data-unlock class="flex gap-2">
            <input type="password" autocomplete="off" autocapitalize="none" spellcheck="false" required aria-label="Contraseña de ${esc(p.name)}" placeholder="Contraseña" class="flex-1 min-w-0 px-3">
            ${btn('Desbloquear', 'type="submit"')}
            ${p.source === 'file' ? iconBtn('delete', 'Quitar tema', 'type="button" data-remove') : ''}
          </form>
          <p data-msg role="alert" class="text-xs font-bold text-rose-600" hidden></p>`}
      </article>`;
  };

  root.innerHTML = `
    <div class="fade-in space-y-4">
      ${pageTitle('Temas', 'Cada tema se desbloquea una vez con su contraseña y guarda su propio progreso en este dispositivo.')}
      <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">${all.map(cardFor).join('')}</div>
      ${card(`
        <h2 class="text-lg font-medium mb-1">Cargar otro paquete</h2>
        <p class="text-sm text-variant mb-3">Si te han enviado un archivo de tema (.pack.json o .json) o de documentos (.bin), ábrelo aquí.</p>
        ${btn(`${icon('upload')}Elegir archivo`, 'data-file', 'ghost')}
        <input id="packFile" type="file" accept=".json,.bin,application/json,application/octet-stream" hidden>`)}
    </div>`;

  const open = async (id) => { if (await packs.activate(id)) ctx.go('home'); };
  root.querySelectorAll('[data-pack]').forEach(el => {
    const p = all.find(x => x.id === el.dataset.pack), $ = (s) => el.querySelector(s);
    $('[data-open]')?.addEventListener('click', () => open(p.id));
    $('[data-lock]')?.addEventListener('click', async () => {
      if (!await confirmDialog(`¿Bloquear ${p.name}?`, `Se borran las preguntas y los documentos de este dispositivo. Tu progreso se conserva y vuelve al introducir la contraseña.${p.documents?.length ? ' Los documentos tendrás que cargarlos otra vez.' : ''}`, 'Bloquear', false)) return;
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
      const bundle = await readBundle(f);
      if (bundle) {
        const target = all.find(p => [...p.documents ?? [], p.quotes].some(d => d && bundle.files.some(x => x.file === d.file))) ?? all.find(p => p.id === bundle.pack);
        if (!target) throw new Error('estos documentos son de un tema que no tienes');
        if (target.locked) throw new Error(`desbloquea antes «${target.name}»`);
        if (!await loadDocuments(target, f)) return;
        await packs.activate(target.id); return ctx.go('docs');
      }
      const rec = await packs.addFromFile(JSON.parse(await f.text()), f.name);
      toast(rec.locked ? `«${rec.name}» cargado: introduce su contraseña` : `«${rec.name}» listo`);
      ctx.go('packs');
    } catch (e) { toast(`Error: ${e.message}`, 'err'); }
  };
}
