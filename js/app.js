// Router + bootstrap.
import * as db from './db.js';
import * as V from './views.js';
import { buildQueue, startSession, startExamSession, renderSummary } from './quiz.js';
import { toast, esc } from './ui.js';
import * as packs from './packs.js';
import { stats } from './views-stats.js';
import { aiView } from './views-ai.js';
import { paintProfileButton, profilesDialog } from './views-profiles.js';
import { packsView } from './views-packs.js';

const root = document.getElementById('app');
const ROUTES = { home: V.home, study: V.study, bank: V.bank, stats, prompt: aiView, help: V.help, packs: packsView };
const FREE_ROUTES = ['packs', 'help', 'prompt']; // no necesitan un tema abierto

// Tamaño de letra global, persistente y disponible antes de abrir IndexedDB.
const FONT_SCALES = [0.9, 1, 1.15, 1.3];
let fontScale = Number(localStorage.getItem('quizadifFontScale')) || 1;
if (!FONT_SCALES.includes(fontScale)) fontScale = 1;
const applyFontScale = () => {
  document.documentElement.style.fontSize = `${16 * fontScale}px`;
  const b = document.getElementById('btnFontSize');
  if (b) { b.textContent = `A ${Math.round(fontScale * 100)}%`; b.setAttribute('aria-label', `Tamaño de letra ${Math.round(fontScale * 100)} por ciento. Pulsar para cambiar`); }
};
document.getElementById('btnFontSize').onclick = () => {
  fontScale = FONT_SCALES[(FONT_SCALES.indexOf(fontScale) + 1) % FONT_SCALES.length];
  localStorage.setItem('quizadifFontScale', String(fontScale));
  applyFontScale();
};
applyFontScale();

const legalDialog = document.getElementById('legalDialog');
function fillLegal(entries) {
  document.getElementById('legalPacks').innerHTML = entries.filter(p => p.disclaimer).map(p => `<p><b>${esc(p.name)}.</b> ${esc(p.disclaimer)}</p>`).join('');
}
function fillReferences() {
  const refs = packs.active()?.references ?? [];
  document.getElementById('legalRefs').innerHTML = refs.length ? `<h3 class="font-extrabold mb-2">Bibliografía · ${esc(packs.active().name)}</h3><ul class="list-disc pl-5 space-y-1 text-xs text-slate-600">${refs.map(r => `<li>${esc(r)}</li>`).join('')}</ul>` : '';
}
document.querySelectorAll('[data-legal]').forEach(b => b.onclick = () => { fillReferences(); legalDialog.showModal(); });
document.querySelectorAll('[data-legal-close]').forEach(b => b.onclick = () => legalDialog.close());
document.querySelector('[data-legal-accept]').onclick = () => {
  localStorage.setItem('quizadifDisclaimerSeen', '1');
  legalDialog.close();
};
legalDialog.addEventListener('click', e => { if (e.target === legalDialog) legalDialog.close(); });

document.getElementById('btnProfile').onclick = profilesDialog;
paintProfileButton();

const ctx = {
  params: {},
  route: null,   // vista en pantalla; null durante una sesión
  live: null,    // la vista activa lo define si quiere refrescarse cuando cambian los datos
  go(route, params = {}) {
    const target = ROUTES[route] ? route : 'home';
    ctx.params = params;
    const hash = `#/${target}`;
    if (location.hash !== hash) { history.pushState({}, '', hash); }
    paint(target);
  },
  async launch(cfg) {
    const questions = await packs.questions();
    const queue = buildQueue(questions, cfg);
    if (!queue.length) return toast('No hay preguntas que cumplan ese filtro', 'warn');
    runSession(queue, cfg);
  },
  async practiceIds(ids, cfg = {}) {
    const all = await packs.allQuestions();
    const queue = all.filter(q => ids.includes(q.id));
    if (queue.length) runSession(queue, { ...cfg, mode: 'practice' });
  },
};
db.onChange(() => ctx.live?.());
let resizing;
addEventListener('resize', () => { clearTimeout(resizing); resizing = setTimeout(() => { if (ctx.route === 'stats') ctx.live?.(); }, 200); });

function runSession(queue, cfg) {
  ctx.route = ctx.live = null;
  markNav(null);
  window.scrollTo(0, 0);
  const runner = cfg.mode === 'exam' ? startExamSession : startSession;
  runner(root, queue, cfg, (s) => {
    window.scrollTo(0, 0);
    renderSummary(root, s, {
      onRetryWrong: (ids) => ctx.practiceIds(ids, cfg),
      onStats: () => ctx.go('stats', s.sessionId ? { exam: s.sessionId } : {}),
      onAI: () => ctx.go('prompt', { source: s.sessionId ? `examen:${s.sessionId}` : 'pendientes' }),
      onHome: () => ctx.go('home'),
    });
  });
}

async function paint(route) {
  if (!packs.active() && !FREE_ROUTES.includes(route)) route = 'packs';
  const p = packs.active();
  document.getElementById('packLabel').textContent = p ? `${p.icon} ${p.name}` : '📚 Temas';
  ctx.live = null; ctx.route = route;
  markNav(route);
  root.innerHTML = '<div class="text-center py-20 text-slate-300 font-bold">Cargando…</div>';
  try { await ROUTES[route](root, ctx); }
  catch (e) { console.error(e); root.innerHTML = `<p class="text-rose-600 font-bold p-6">Error: ${esc(e.message)}</p>`; }
  window.scrollTo(0, 0);
}

const markNav = (route) => document.querySelectorAll('[data-nav]').forEach(b =>
  b.classList.toggle('tab-active', b.dataset.nav === route));

// Navegación global delegada (funciona para botones dentro de vistas).
document.addEventListener('click', e => {
  const b = e.target.closest('[data-nav]');
  if (b) ctx.go(b.dataset.nav);
});
addEventListener('popstate', () => paint(currentRoute()));
const currentRoute = () => (location.hash.replace('#/', '') || 'home');

// --- PWA: instalación
let deferred;
addEventListener('beforeinstallprompt', e => {
  e.preventDefault(); deferred = e;
  const b = document.getElementById('btnInstall');
  b.hidden = false;
  b.onclick = async () => { deferred.prompt(); await deferred.userChoice; b.hidden = true; deferred = null; };
});
addEventListener('appinstalled', () => toast('App instalada 🎉'));

// --- Bootstrap
(async () => {
  document.addEventListener('db-blocked', () => { root.innerHTML = '<p class="text-center py-20 font-bold text-slate-600">Cierra las demás pestañas de la app para terminar la actualización.</p>'; });
  await db.open();
  // Se actualiza antes de pintar para no mostrar una versión antigua. Sin conexión se usa lo ya guardado.
  try {
    const entries = await packs.catalog();
    fillLegal(entries);
    const relocked = await packs.refresh(entries);
    if (relocked.length) toast(`La contraseña de ${relocked.join(', ')} ha cambiado`, 'warn');
  } catch (e) { console.warn('No se pudieron actualizar los temas', e); }
  await packs.restoreActive();
  if (await db.requestPersistence()) document.getElementById('syncDot').textContent = '● Guardado local';
  if (!localStorage.getItem('quizadifDisclaimerSeen')) legalDialog.showModal();
  paint(ROUTES[currentRoute()] ? currentRoute() : 'home');

  if ('serviceWorker' in navigator) {
    try { await navigator.serviceWorker.register('./sw.js'); } catch { /* ignora en file:// */ }
  }
})();
