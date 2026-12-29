// Ajustes: apariencia, recordatorios, instalación e información.
import { btn, card, download, esc, icon, modal, pageTitle, switchRow, tile, toast } from './ui.js';
import * as R from './reminders.js';
import { install, isInstalled } from './install.js';
import { activeProfile } from './profiles.js';
import { profilesDialog } from './views-profiles.js';

// ---- Apariencia (localStorage: hace falta antes de abrir la base de datos) ----
export const FONT_SCALES = [[0.9, 'Pequeña'], [1, 'Normal'], [1.15, 'Grande'], [1.3, 'Muy grande']];
const THEMES = [['auto', 'Automático', 'contrast'], ['light', 'Claro', 'light_mode'], ['dark', 'Oscuro', 'dark_mode']];
const system = matchMedia('(prefers-color-scheme: dark)');
const theme = () => localStorage.getItem('quizTema') ?? 'auto';
const fontScale = () => { const n = Number(localStorage.getItem('quizadifFontScale')); return FONT_SCALES.some(([s]) => s === n) ? n : 1; };
export function applyAppearance() {
  const dark = theme() === 'dark' || (theme() === 'auto' && system.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.style.fontSize = `${16 * fontScale()}px`;
  document.querySelector('meta[name=theme-color]').content = dark ? '#131318' : '#fcf8ff';
}
system.addEventListener('change', applyAppearance);

// ---- Recordatorios ----
const DAYS = [[1, 'L', 'Lunes'], [2, 'M', 'Martes'], [3, 'X', 'Miércoles'], [4, 'J', 'Jueves'], [5, 'V', 'Viernes'], [6, 'S', 'Sábado'], [0, 'D', 'Domingo']];
const scheduleFields = (rec) => `
  <label class="block text-sm font-medium mb-1.5" for="remTime">Hora</label>
  <input id="remTime" type="time" required value="${esc(rec.time)}" class="px-4 w-40">
  <fieldset class="mt-4"><legend class="text-sm font-medium mb-1.5">Días</legend><div class="flex flex-wrap gap-2">${DAYS.map(([d, s, name]) => `<label class="chip tap day"><input type="checkbox" data-day="${d}" aria-label="${name}" ${rec.days.includes(d) ? 'checked' : ''}>${s}</label>`).join('')}</div></fieldset>`;
const readFields = (el) => ({ time: el.querySelector('#remTime').value, days: [...el.querySelectorAll('[data-day]:checked')].map(i => +i.dataset.day) });
const validFields = (f) => { if (!f.time) toast('Elige una hora', 'warn'); else if (!f.days.length) toast('Elige al menos un día', 'warn'); else return true; return false; };

const STATUS = {
  background: ['check_circle', 'Este dispositivo también puede avisarte con la app cerrada, aunque el navegador decide el momento exacto y puede retrasarse horas.'],
  open: ['warning', 'En este navegador el aviso solo sale mientras la app está abierta o minimizada. Si la cierras, usa además el calendario.'],
  denied: ['error', 'Las notificaciones están bloqueadas. Permítelas en los ajustes del navegador para este sitio y vuelve aquí.'],
  install: ['warning', 'En iPhone y iPad, instala antes la app en la pantalla de inicio y ábrela desde su icono.'],
  none: ['error', 'Este navegador no admite notificaciones. Puedes usar el calendario.'],
};

/** Pregunta propia antes de la del navegador, que solo se puede contestar una vez. */
export async function offerReminders(ctx) {
  const key = `quizRecordatorioPreguntado:${activeProfile().id}`, asked = Number(localStorage.getItem(key)) || 0;
  const rec = await R.getReminder();
  if (rec.on || asked < 0 || Date.now() - asked < 14 * 864e5 || document.querySelector('dialog[open]')) return;
  if (!['ask', 'open', 'background'].includes(await R.support()) || !ctx.isHome()) return;
  const el = modal(`<div class="badge primary mb-4">${icon('notifications_active')}</div><h2 class="text-2xl">¿Te recordamos practicar?</h2>
    <p class="text-sm text-variant mt-1 mb-5">Te avisaremos a la hora que elijas, solo si ese día aún no has practicado.</p>${scheduleFields(rec)}
    <div class="flex justify-end gap-2 mt-6 flex-wrap">${btn('No volver a preguntar', 'data-never', 'text')}${btn('Ahora no', 'data-no', 'text')}${btn('Activar', 'data-yes')}</div>`, { label: 'Recordatorios' });
  localStorage.setItem(key, Date.now());
  el.querySelector('[data-no]').onclick = () => el.close();
  el.querySelector('[data-never]').onclick = () => { localStorage.setItem(key, -1); el.close(); };
  el.querySelector('[data-yes]').onclick = async () => {
    const f = readFields(el); if (!validFields(f)) return;
    const ok = await R.enable(f); el.close();
    toast(ok ? `Listo: te avisaremos a las ${f.time}` : 'No has dado permiso. Puedes activarlo más tarde en Ajustes.', ok ? 'ok' : 'warn');
  };
}

export async function settingsView(root, ctx) {
  const [rec, sup] = await Promise.all([R.getReminder(), R.support()]);
  const on = rec.on && ['open', 'background'].includes(sup), [stIcon, stText] = STATUS[sup] ?? [];
  const segmented = (attr, list, value, label) => `<div class="segmented" role="group" aria-label="${label}">${list.map(([v, name, ic]) => `<button data-${attr}="${v}" aria-pressed="${v === value}">${ic ? icon(ic, 'xs') : ''}<span>${name}</span></button>`).join('')}</div>`;
  root.innerHTML = `<div class="fade-in max-w-3xl mx-auto space-y-4">
    ${pageTitle('Ajustes')}
    ${tile({ ic: 'person', title: esc(activeProfile().name), desc: 'Perfil en uso. Pulsa para cambiar de persona o de nombre.', attrs: 'data-profile' })}
    ${card(`<h2 class="text-lg font-medium mb-1">Recordatorios</h2>
      ${switchRow('Recordarme practicar', on ? `Próximo aviso: ${new Date(R.nextAt(rec) ?? Date.now()).toLocaleString('es', { weekday: 'long', hour: '2-digit', minute: '2-digit' })}` : 'Solo si ese día aún no has practicado.', `id="remOn" ${['none', 'install', 'denied'].includes(sup) ? 'disabled' : ''}`, on)}
      ${stText && (on || ['none', 'install', 'denied'].includes(sup)) ? `<p class="flex gap-2 text-sm text-variant mt-2">${icon(stIcon, 's')}<span>${stText}</span></p>` : ''}
      <div class="mt-4">${scheduleFields(rec)}</div>
      <div class="flex flex-wrap gap-2 mt-5">${on ? btn(`${icon('notifications')}Probar`, 'data-test', 'tonal') : ''}${btn(`${icon('calendar_month')}Añadir a mi calendario`, 'data-ics', 'ghost')}</div>
      <p class="text-xs text-variant mt-3">El calendario avisa a la hora exacta en cualquier móvil u ordenador, aunque la app esté cerrada, pero suena siempre: no sabe si ya has practicado.</p>`)}
    ${card(`<h2 class="text-lg font-medium mb-3">Apariencia</h2><p class="text-sm font-medium mb-1.5">Tema</p>${segmented('theme', THEMES, theme(), 'Tema')}
      <p class="text-sm font-medium mt-5 mb-1.5">Tamaño de letra</p>${segmented('font', FONT_SCALES, fontScale(), 'Tamaño de letra')}`)}
    ${isInstalled() ? '' : tile({ ic: 'download', title: 'Instalar la app', desc: 'Icono en el móvil o acceso directo en el ordenador. Funciona sin conexión.', attrs: 'data-install' })}
    ${tile({ ic: 'category', title: 'Temas y contraseñas', desc: 'Cambia de tema, desbloquéalo o carga un paquete.', attrs: 'data-nav="packs"' })}
    ${tile({ ic: 'help', title: 'Ayuda', desc: 'Cómo funciona la app, paso a paso.', attrs: 'data-nav="help"' })}
    ${tile({ ic: 'description', title: 'Aviso legal y bibliografía', attrs: 'data-legal' })}
    <p class="text-xs text-variant text-center pt-2">© 2026 · Creado por <b>Juan María Gámez Ortiz</b> · Uso permitido con atribución</p>
  </div>`;
  const $ = (s) => root.querySelector(s), again = async () => { const y = scrollY; await settingsView(root, ctx); scrollTo(0, y); };
  $('[data-profile]').onclick = profilesDialog;
  $('[data-install]')?.addEventListener('click', install);
  root.querySelectorAll('[data-theme]').forEach(b => b.onclick = () => { localStorage.setItem('quizTema', b.dataset.theme); applyAppearance(); again(); });
  root.querySelectorAll('[data-font]').forEach(b => b.onclick = () => { localStorage.setItem('quizadifFontScale', b.dataset.font); applyAppearance(); again(); });
  $('#remOn').onchange = async (e) => {
    const f = readFields(root);
    if (!e.target.checked) await R.saveReminder({ on: false });
    else if (!validFields(f)) { e.target.checked = false; return; }
    else if (await R.enable(f)) toast(`Te avisaremos a las ${f.time}`);
    else toast('El navegador no ha dado permiso para notificar', 'warn');
    again();
  };
  root.querySelectorAll('#remTime,[data-day]').forEach(i => i.onchange = async () => {
    const f = readFields(root); if (!validFields(f)) return;
    await R.saveReminder(f); if (on) toast('Recordatorio actualizado'); again();
  });
  $('[data-test]')?.addEventListener('click', () => R.testNotification());
  $('[data-ics]').onclick = () => { const f = readFields(root); if (validFields(f)) { download('recordatorio-quizmaster.ics', R.calendarFile(f, new Date(), location.href.split('#')[0]), 'text/calendar'); toast('Abre el archivo descargado para añadirlo a tu calendario'); } };
}
