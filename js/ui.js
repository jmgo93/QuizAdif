// Utilidades y componentes de interfaz compartidos (estilos en css/m3.css).
import { icon } from './icons.js';
export { icon };

export const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let toastTimer;
export function toast(msg, type = 'ok') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  // Se reabre para quedar por encima de cualquier diálogo.
  if (el.showPopover) { if (el.matches(':popover-open')) el.hidePopover(); el.showPopover(); }
  el.className = `show ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, Math.max(2800, msg.length * 60));
}

export const card = (inner, cls = '') => `<section class="card ${cls}">${inner}</section>`;

const VARIANT = { primary: 'btn-filled', success: 'btn-filled', tonal: 'btn-tonal', ghost: 'btn-outlined', text: 'btn-text', danger: 'btn-danger' };
export const btn = (label, attrs = '', variant = 'primary', cls = '') => `<button ${attrs} class="btn ${VARIANT[variant]} px-5 ${cls}">${label}</button>`;
export const iconBtn = (name, label, attrs = '', cls = '') => `<button ${attrs} class="icon-btn ${cls}" aria-label="${esc(label)}" title="${esc(label)}">${icon(name)}</button>`;

/** Fila pulsable con icono, título y descripción. */
export const tile = ({ ic, title, desc = '', attrs = '', tone = '', trail = icon('chevron_right', 's') }) => `
  <button ${attrs} class="tile tap"><span class="badge ${tone}">${icon(ic)}</span>
    <span class="flex-1 min-w-0"><span class="block font-semibold">${title}</span>${desc ? `<span class="block text-sm text-variant mt-0.5">${desc}</span>` : ''}</span>${trail}</button>`;

export const pageTitle = (title, sub = '', action = '') => `
  <div class="flex items-center justify-between gap-3 flex-wrap"><div class="min-w-0"><h1 class="text-2xl md:text-3xl leading-tight">${title}</h1>${sub ? `<p class="text-variant text-sm mt-1">${sub}</p>` : ''}</div>${action}</div>`;

export const stat = (value, label) => `
  <div class="card-flat !p-4"><div class="text-2xl font-semibold tabular-nums">${esc(value)}</div><div class="text-xs text-variant mt-0.5">${esc(label)}</div></div>`;

const TONE = { emerald: 'bg-emerald-600', amber: 'bg-amber-600', rose: 'bg-rose-600', slate: 'bg-slate-400' };
export const bar = (pct, color = '') => `
  <div class="progress"><div class="${TONE[color] ?? ''}" style="width:${Math.max(0, Math.min(100, pct))}%"></div></div>`;

export const switchRow = (title, desc, attrs, checked) => `
  <label class="flex items-center gap-4 cursor-pointer min-h-[56px]"><span class="flex-1 min-w-0"><span class="block font-medium">${title}</span>${desc ? `<span class="block text-sm text-variant">${desc}</span>` : ''}</span><input type="checkbox" role="switch" class="switch" ${attrs} ${checked ? 'checked' : ''}></label>`;

export const empty = (title, sub, action = '', ic = 'quiz') => `
  <div class="text-center py-14 px-4"><div class="badge primary mx-auto mb-4" style="width:72px;height:72px;border-radius:24px">${icon(ic, 'l')}</div>
    <h2 class="text-xl font-medium">${esc(title)}</h2><p class="text-variant text-sm mt-1 mb-5 max-w-sm mx-auto">${esc(sub)}</p>${action}</div>`;

/** Diálogo nativo: retiene el foco, se cierra con Escape o pulsando fuera y se elimina al cerrarse. */
export function modal(inner, { label = '', cls = 'sheet', dismiss = true } = {}) {
  const el = h(`<dialog class="modal ${cls}" aria-label="${esc(label)}"><div class="modal-in">${inner}</div></dialog>`);
  let downOutside = false; // evita cerrar al soltar fuera una selección de texto iniciada dentro
  el.addEventListener('pointerdown', e => { downOutside = e.target === el; });
  el.addEventListener('click', e => { if (dismiss && e.target === el && downOutside) el.close(); });
  if (!dismiss) el.addEventListener('cancel', e => e.preventDefault());
  el.addEventListener('close', () => el.remove());
  document.body.append(el);
  el.showModal();
  return el;
}

/** Confirmación modal accesible (Promise<boolean>). */
export function confirmDialog(title, body, okLabel = 'Confirmar', danger = true) {
  return new Promise(res => {
    const el = modal(`<h2 class="text-2xl mb-3">${esc(title)}</h2><p class="text-variant text-sm mb-6">${esc(body)}</p>
      <div class="flex justify-end gap-2 flex-wrap">${btn('Cancelar', 'data-x="0"', 'text')}${btn(esc(okLabel), 'data-x="1"', danger ? 'danger' : 'primary')}</div>`, { label: title, cls: 'small' });
    let ok = false;
    el.addEventListener('close', () => res(ok));
    el.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { ok = b.dataset.x === '1'; el.close(); });
  });
}

export async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Copiado al portapapeles'); }
  catch { toast('No se pudo copiar', 'err'); }
}

export function download(filename, text, mime = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
