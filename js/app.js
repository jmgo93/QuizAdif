// Router + bootstrap.
import * as db from './db.js';
import * as V from './views.js';
import { buildQueue, startSession, startExamSession, renderSummary } from './quiz.js';
import { toast, esc, icon, confirmDialog } from './ui.js';
import * as packs from './packs.js';
import { stats } from './views-stats.js';
import { aiView } from './views-ai.js';
import { paintProfileButton, profilesDialog } from './views-profiles.js';
import { backFromViewer, bindReferences, docsView } from './views-docs.js';
import { packsView } from './views-packs.js';
import { applyAppearance, offerReminders, settingsView } from './views-settings.js';
import { examBuilder, examWizard } from './views-exam.js';
import { pickExam } from './exam-config.js';
import { startReminders } from './reminders.js';
import { canPrompt, install, onInstallChange } from './install.js';

const $ = (id) => document.getElementById(id);
const root = $('app');
const ROUTES = { home: V.home, study: V.study, wizard: examWizard, exam: examBuilder, bank: V.bank, stats, prompt: aiView, help: V.help, packs: packsView, docs: docsView, settings: settingsView };
const FREE_ROUTES = ['packs', 'help', 'prompt', 'settings']; // no necesitan un tema abierto
const PARENT = { wizard: 'study', exam: 'study', docs: 'study' }; // qué destino se marca en la navegación

// ---- Estructura ----
const NAV = [['home', 'Inicio', 'home'], ['study', 'Estudiar', 'school'], ['bank', 'Banco', 'library_books'], ['stats', 'Progreso', 'bar_chart'], ['prompt', 'IA', 'auto_awesome'],
  ['packs', 'Temas', 'category', 'rail-only gap'], ['settings', 'Ajustes', 'settings', 'rail-only'], ['help', 'Ayuda', 'help', 'rail-only']];
$('nav').innerHTML = `<button data-nav="home" class="brand" aria-label="QuizMaster, ir al inicio"><img src="./icons/favicon.svg" alt=""><span>QuizMaster</span></button>`
  + NAV.map(([id, name, ic, cls = '']) => `<button data-nav="${id}" class="${cls}"><span class="pill">${icon(ic, 'icon-off')}${icon(`${ic}-fill`, 'icon-on')}</span><span>${name}</span></button>`).join('');
$('btnSettings').innerHTML = icon('settings');
$('btnInstall').innerHTML = `${icon('download')}<span class="hidden sm:inline">Instalar</span>`; $('btnInstall').ariaLabel = 'Instalar la app';
applyAppearance();
document.querySelector('[data-skip]').onclick = (e) => { e.preventDefault(); root.focus(); };
addEventListener('scroll', () => document.documentElement.classList.toggle('scrolled', scrollY > 4), { passive: true });
const paintInstall = () => { $('btnInstall').hidden = !canPrompt(); };
onInstallChange(paintInstall); paintInstall();
$('btnInstall').onclick = install;

const legalDialog = $('legalDialog');
function fillLegal(entries) {
  $('legalPacks').innerHTML = entries.filter(p => p.disclaimer).map(p => `<p><b>${esc(p.name)}.</b> ${esc(p.disclaimer)}</p>`).join('');
}
function openLegal() {
  const refs = packs.active()?.references ?? [];
  $('legalRefs').innerHTML = refs.length ? `<h3 class="font-medium mb-2">Bibliografía · ${esc(packs.active().name)}</h3><ul class="list-disc pl-5 space-y-1 text-xs text-slate-600">${refs.map(r => `<li>${esc(r)}</li>`).join('')}</ul>` : '';
  legalDialog.showModal();
}
document.querySelector('[data-legal-accept]').onclick = () => { localStorage.setItem('quizadifDisclaimerSeen', '1'); legalDialog.close(); };

$('btnProfile').onclick = profilesDialog;
paintProfileButton();

let session = null; // { kind, leave() } mientras hay preguntas en pantalla
window.quizBusy = () => Boolean(session || document.querySelector('dialog[open]')); // lo consulta index.html antes de recargar
const ctx = {
  params: {},
  route: null,   // vista en pantalla; null durante una sesión
  live: null,    // la vista activa lo define si quiere refrescarse cuando cambian los datos
  isHome: () => ctx.route === 'home',
  async go(route, params = {}) {
    if (!await leaveSession()) return;
    const target = ROUTES[route] ? route : 'home';
    ctx.params = params;
    const hash = `#/${target}`;
    if (location.hash !== hash) history.pushState({}, '', hash);
    return paint(target);
  },
  async launch(cfg) {
    const questions = await packs.questions();
    const queue = buildQueue(questions, cfg);
    if (!queue.length) return toast('No hay preguntas que cumplan ese filtro', 'warn');
    runSession(queue, cfg);
  },
  /** Examen del asistente o del configurador avanzado. */
  async launchExam(cfg) {
    const queue = pickExam(await packs.questions(), cfg);
    if (!queue.length) return toast('No hay preguntas con esa configuración', 'warn');
    runSession(queue, { mode: cfg.instant ? 'practice' : 'exam', exam: cfg, shuffleOptions: cfg.shuffleOptions });
  },
  async practiceIds(ids, cfg = {}) {
    const all = await packs.allQuestions();
    const queue = all.filter(q => ids.includes(q.id));
    if (queue.length) runSession(queue, { ...cfg, mode: 'practice' });
  },
};
db.onChange(() => ctx.live?.());

/** Pide confirmación si hay una sesión a medias. Devuelve false si el usuario prefiere seguir. */
async function leaveSession() {
  if (!session) return true;
  const exam = session.kind === 'exam';
  if (!await confirmDialog(exam ? '¿Salir del examen?' : '¿Dejar la práctica?', exam ? 'El examen no se corrige y se pierden las respuestas.' : 'Las respuestas ya dadas se guardan.', 'Salir', exam)) return false;
  await session?.leave(); endSession();
  return true;
}
function endSession() { session = null; document.documentElement.classList.remove('in-session'); }

function runSession(queue, cfg) {
  session?.leave(); // al repetir desde un resumen no debe quedar nada anterior en marcha
  ctx.route = ctx.live = null;
  markNav('study');
  scrollTo(0, 0);
  document.documentElement.classList.add('in-session');
  history.pushState({ session: true }, '', location.hash); // para que «Atrás» pregunte antes de salir
  const runner = cfg.mode === 'exam' ? startExamSession : startSession;
  session = runner(root, queue, { ...cfg, onExit: () => ctx.go('home') }, (s) => {
    endSession();
    scrollTo(0, 0);
    renderSummary(root, s, {
      onRetryWrong: (ids) => ctx.practiceIds(ids, { shuffleOptions: cfg.shuffleOptions }),
      onStats: () => ctx.go('stats', s.sessionId ? { exam: s.sessionId } : {}),
      onAI: () => ctx.go('prompt', { source: s.sessionId ? `examen:${s.sessionId}` : 'pendientes' }),
      onHome: () => ctx.go('home'),
    });
  });
}

async function paint(route) {
  if (!packs.active() && !FREE_ROUTES.includes(route)) route = 'packs';
  const p = packs.active();
  $('packLabel').innerHTML = p ? `<span aria-hidden="true">${esc(p.icon)}</span><span>${esc(p.name)}</span>${icon('chevron_right', 'xs')}` : `${icon('category', 's')}<span>Elegir tema</span>`;
  ctx.live = null; ctx.route = route;
  markNav(route);
  // Solo se muestra si tarda: evita un parpadeo en cada cambio de pantalla.
  const slow = setTimeout(() => { root.innerHTML = '<p class="text-center py-20 text-variant" role="status">Cargando…</p>'; }, 250);
  try { await ROUTES[route](root, ctx); }
  catch (e) { console.error(e); root.innerHTML = `<p class="text-rose-600 font-medium p-6">Error: ${esc(e.message)}</p>`; }
  clearTimeout(slow);
  scrollTo(0, 0);
  if (route === 'home' && packs.active() && localStorage.getItem('quizadifDisclaimerSeen') && (await db.count('sessions'))) offerReminders(ctx).catch(e => console.warn(e));
}

const markNav = (route) => document.querySelectorAll('[data-nav]').forEach(b => {
  if (b.closest('.nav') && !b.classList.contains('brand') && b.dataset.nav === (PARENT[route] ?? route)) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
});

bindReferences();
// Navegación global delegada (funciona para botones dentro de vistas).
document.addEventListener('click', e => {
  if (e.target.closest('[data-legal]')) return openLegal();
  const b = e.target.closest('[data-nav]');
  if (b) ctx.go(b.dataset.nav);
});
addEventListener('popstate', async () => {
  if (backFromViewer()) return;
  if (session) {
    if (document.querySelector('dialog[open]')) return history.pushState({ session: true }, '');
    if (!await leaveSession()) return history.pushState({ session: true }, '');
  }
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  ctx.params = {}; paint(currentRoute());
});
addEventListener('beforeunload', e => { if (session?.kind === 'exam') e.preventDefault(); });
const currentRoute = () => { const r = location.hash.replace('#/', ''); return ROUTES[r] ? r : 'home'; };

// ---- Arranque ----
(async () => {
  document.addEventListener('db-blocked', () => { root.innerHTML = '<p class="text-center py-20 font-medium">Cierra las demás pestañas de la app para terminar la actualización.</p>'; });
  await db.open();
  // Se actualiza antes de pintar para no mostrar una versión antigua. Sin conexión se usa lo ya guardado.
  try {
    const entries = await packs.catalog();
    fillLegal(entries);
    const relocked = await packs.refresh(entries);
    if (relocked.length) toast(`La contraseña de ${relocked.join(', ')} ha cambiado`, 'warn');
  } catch (e) { console.warn('No se pudieron actualizar los temas', e); }
  await packs.restoreActive();
  db.requestPersistence().catch(() => {});
  if (!localStorage.getItem('quizadifDisclaimerSeen')) openLegal();
  paint(currentRoute());

  if ('serviceWorker' in navigator) {
    try { await navigator.serviceWorker.register('./sw.js'); await startReminders(); } catch (e) { console.warn('Sin service worker', e); }
  }
})();
