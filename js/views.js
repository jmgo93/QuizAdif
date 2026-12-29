// Vistas de la aplicación.
import * as db from './db.js';
import {
  normalizeQuestion, resetProgress, blankQuestion, summarize,
  streakDays, mastery, isDue, relTime, clamp,
} from './model.js';
import { esc, btn, iconBtn, card, stat, bar, empty, icon, modal, pageTitle, switchRow, tile, toast, copy, download, confirmDialog } from './ui.js';
import { topicVisual, categoryIcon } from './visuals.js';
import * as packs from './packs.js';
import { buildBackup, importData, ownQuestions } from './transfer.js';
import { isSealed } from './pack-crypto.js';
import { examReady, examSize } from './quiz.js';
import { recommendations } from './analytics.js';
import { myExamsSection } from './views-exam.js';
import { idleDays } from './reminders.js';
import { activeProfile } from './profiles.js';
import { whyDialog } from './views-docs.js';
import { documentsOf } from './docs.js';
import { recommendationCard, runAction } from './views-stats.js';

/** Interruptores de las colecciones opcionales del tema (p. ej. el banco anterior de ADIF). */
async function collectionToggles() {
  const list = (await packs.collections()).filter(c => c.optional && c.count);
  return list.map(c => switchRow(`Incluir «${esc(c.name)}»`, `${c.count} preguntas${c.description ? `. ${esc(c.description)}` : ''}`, `data-collection="${esc(c.id)}"`, c.on)).join('');
}
const bindCollections = (root, ctx, route) => root.querySelectorAll('[data-collection]').forEach(i => i.onchange = async () => {
  await packs.setCollection(i.dataset.collection, i.checked);
  toast(i.checked ? 'Preguntas incorporadas' : 'Preguntas ocultas: tu progreso en ellas se conserva');
  ctx.go(route);
});

const blockOptions = (selected) => packs.blocks().map(b => `<option value="${esc(b.id)}" ${b.id === selected ? 'selected' : ''}>${esc(b.icon)} ${esc(b.name)}</option>`).join('');
const manyBlocks = () => packs.blocks().length > 1;

// ---------------------------------------------------------------- HOME
export async function home(root, ctx) {
  const qs = await packs.questions();
  const attempts = await packs.attempts();
  const s = summarize(qs, attempts);
  const streak = streakDays(attempts);
  const toggles = await collectionToggles();
  const recs = recommendations({ questions: qs, attempts, sessions: await packs.sessions(), exams: packs.exams() }).slice(0, 2);

  if (!qs.length) {
    root.innerHTML = `<div class="fade-in max-w-xl mx-auto space-y-3">
      ${empty(packs.active().name, 'Aquí todavía no hay preguntas. Añade las tuyas para estudiar con tests, repetir lo que fallas en el momento justo y medir tu progreso.')}
      ${tile({ ic: 'edit', title: 'Crear mi primera pregunta', attrs: 'data-new', tone: 'primary' })}
      ${tile({ ic: 'upload', title: 'Importar preguntas', desc: 'Desde un archivo JSON', attrs: 'data-nav="bank"' })}
      ${tile({ ic: 'auto_awesome', title: 'Generar preguntas con IA', attrs: 'data-nav="prompt"' })}
      ${tile({ ic: 'category', title: 'Cambiar de tema', attrs: 'data-nav="packs"' })}
    </div>`;
    root.querySelector('[data-new]').onclick = () => ctx.go('bank', { edit: 'new' });
    return;
  }

  const due = qs.filter(q => q.hist.seen && isDue(q)).length, fresh = s.byMastery.new, pending = qs.filter(q => (q.mistakeDebt ?? 0) > 0).length;
  const idle = idleDays(await db.lastAttemptAt()), name = activeProfile().name, plural = (n) => (n === 1 ? '' : 's');
  const hero = due ? ['Repaso de hoy', `${due} pregunta${plural(due)} por repasar`, 'Repásalas ahora, justo antes de olvidarlas.', 'Empezar repaso', { mode: 'review', limit: 20 }]
    : fresh ? [attempts.length ? 'Repaso al día' : 'Primer paso', attempts.length ? 'Avanza con preguntas nuevas' : 'Empieza con 10 preguntas', `Te quedan ${fresh.toLocaleString('es')} por descubrir.`, 'Empezar', { mode: 'practice', state: 'new', limit: 10 }]
      : ['Repaso al día', 'No hay nada pendiente', 'Haz un simulacro para medirte o practica libremente.', 'Práctica libre', { mode: 'practice', limit: 20 }];
  root.innerHTML = `
    <div class="fade-in space-y-6">
      ${pageTitle(/^Usuario \d+$/.test(name) ? 'Hola' : `Hola, ${esc(name)}`, `${esc(packs.active().name)} · ${s.totalQuestions.toLocaleString('es')} preguntas`)}
      ${idle >= 2 ? `<div class="card-flat flex items-center gap-4"><span class="badge tertiary">${icon('notifications_active')}</span><p class="flex-1"><b>Llevas ${idle} días sin practicar.</b> <span class="text-variant">Con 10 preguntas retomas el ritmo.</span></p></div>` : ''}
      <div class="grid lg:grid-cols-5 gap-4">
        <section class="hero lg:col-span-3 flex flex-col">
          <p class="text-sm font-medium">${hero[0]}</p><h2 class="text-3xl leading-tight mt-1">${hero[1]}</h2><p class="mt-2 mb-6 flex-1">${hero[2]}</p>
          <div>${btn(`${icon('play_arrow')}${hero[3]}`, 'data-hero', 'primary', 'btn-lg w-full sm:w-auto sm:px-8')}</div>
        </section>
        <div class="lg:col-span-2 grid gap-3">
          ${tile({ ic: 'quiz', title: 'Crear un examen', desc: 'Tres preguntas y empiezas', attrs: 'data-nav="wizard"', tone: 'primary' })}
          ${tile({ ic: 'timer', title: 'Simulacro completo', desc: `${examSize(packs.exams().at(-1))} preguntas, con nota`, attrs: 'data-exam' })}
          ${pending ? tile({ ic: 'replay', title: 'Recuperar fallos', desc: `${pending} pendiente${plural(pending)}`, attrs: 'data-pending', tone: 'tertiary' }) : tile({ ic: 'school', title: 'Más formas de estudiar', attrs: 'data-nav="study"' })}
        </div>
      </div>
      <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
        ${stat(attempts.length ? `${s.rate} %` : '—', 'Acierto')}${stat(`${streak} ${streak === 1 ? 'día' : 'días'}`, 'Racha')}${stat(s.studied.toLocaleString('es'), 'Preguntas vistas')}${stat(s.byMastery.mastered.toLocaleString('es'), 'Dominadas')}
      </div>
      <div class="grid lg:grid-cols-2 gap-4 items-start">
        ${recs.length ? card(`<h2 class="text-lg font-medium">Qué hacer ahora</h2><ul>${recs.map(recommendationCard).join('')}</ul>`) : ''}
        <div class="space-y-4">
          ${card(`<h2 class="text-lg font-medium mb-4">Tu dominio</h2>${masteryBars(s)}${btn('Ver mi progreso', 'data-nav="stats"', 'text', '!px-3 -ml-3 mt-2')}`)}
          ${documentsOf(packs.active()).length ? tile({ ic: 'library_books', title: 'Documentos', desc: 'Consulta y busca en el temario', attrs: 'data-nav="docs"' }) : ''}
          ${toggles ? card(`<h2 class="text-lg font-medium mb-1">Preguntas del tema</h2>${toggles}`) : ''}
        </div>
      </div>
    </div>`;

  bindCollections(root, ctx, 'home');
  const on = (sel, fn) => root.querySelector(sel)?.addEventListener('click', fn);
  root.querySelectorAll('[data-rec]').forEach(b => b.onclick = () => runAction(ctx, recs[+b.dataset.rec].action));
  on('[data-hero]', () => ctx.launch({ shuffleOptions: true, ...hero[4] }));
  on('[data-exam]', () => ctx.go('study', { auto: `exam-${packs.exams().at(-1).id}` }));
  on('[data-pending]', () => ctx.launch({ mode: 'practice', state: 'mistakes', limit: 20, shuffleOptions: true }));
}

const masteryBars = (s) => {
  const t = Math.max(1, s.totalQuestions);
  const rows = [
    ['Dominadas', s.byMastery.mastered, 'emerald'],
    ['Aprendiendo', s.byMastery.learning, 'amber'],
    ['Débiles', s.byMastery.weak, 'rose'],
    ['Sin ver', s.byMastery.new, 'slate'],
  ];
  return rows.map(([l, n, c]) => `
    <div class="mb-2.5">
      <div class="flex justify-between text-sm mb-1"><span class="text-variant">${l}</span><span class="font-medium tabular-nums">${n.toLocaleString('es')}</span></div>
      ${bar(100 * n / t, c)}
    </div>`).join('');
};

// ---------------------------------------------------------------- STUDY (setup)
export async function study(root, ctx) {
  const qs = await packs.questions();
  if (!qs.length) { root.innerHTML = empty('Sin preguntas', 'Importa o crea preguntas antes de estudiar.', btn('Ir al banco', 'data-nav="bank"')); return; }

  const prefs = await packs.getPref('studyPrefs', { scope: 'all', topic:'ALL', category: 'ALL', questionType:'ALL', limit: 20, shuffleOptions: true });

  const docs = documentsOf(packs.active()).length, toggles = await collectionToggles(), mine = await myExamsSection(ctx, () => study(root, ctx));
  const field = (id, name, hidden = false) => `<div ${hidden ? 'hidden' : ''}><label class="block text-sm font-medium mb-1.5" for="${id}">${name}</label><select id="${id}" class="w-full px-4"></select></div>`;
  root.innerHTML = `
    <div class="fade-in max-w-5xl mx-auto space-y-8">
      ${pageTitle('Estudiar')}
      <section><h2 class="text-lg font-medium mb-3">Exámenes</h2>
        <div class="grid md:grid-cols-2 gap-3">
          ${tile({ ic: 'quiz', title: 'Examen rápido', desc: 'Responde tres preguntas y empieza.', attrs: 'data-nav="wizard"', tone: 'primary' })}
          ${tile({ ic: 'tune', title: 'Examen a medida', desc: 'Subtemas, reparto, penalización, tiempo y más.', attrs: 'data-nav="exam"', tone: 'primary' })}
          ${packs.exams().map(x => modeCard(`exam-${esc(x.id)}`, 'flag', `Simulacro ${esc(x.name).toLowerCase() === 'simulacro' ? '' : esc(x.name).toLowerCase()}`, examDesc(x), '', !examReady(x, qs))).join('')}
        </div></section>
      ${mine.html}
      <section><h2 class="text-lg font-medium mb-3">Practicar</h2>
        <div class="grid md:grid-cols-2 gap-3">
          ${modeCard('practice', 'school', 'Práctica', 'Corrección y explicación al momento.', 'primary')}
          ${modeCard('review', 'psychology', 'Repaso inteligente', 'Lo que toca repasar hoy según tu memoria.', 'primary')}
          ${modeCard('mistakes', 'replay', 'Fallos pendientes', 'Se recuperan con dos aciertos.', 'tertiary')}
          ${modeCard('weak', 'target', 'Puntos débiles', 'Las que sueles fallar.', 'tertiary')}
          ${modeCard('new', 'fiber_new', 'Preguntas nuevas', 'Lo que aún no has visto.')}
          ${modeCard('bookmarked', 'bookmark', 'Marcadas', 'Las que has guardado.')}
        </div></section>
      ${docs ? `<section><h2 class="text-lg font-medium mb-3">Consultar</h2>${tile({ ic: 'library_books', title: 'Documentos', desc: `${docs} ${docs === 1 ? 'documento' : 'documentos'} del temario, con buscador.`, attrs: 'data-nav="docs"' })}</section>` : ''}
      <section class="card">
        <h2 class="text-lg font-medium">Filtros de práctica</h2>
        <p id="filterSummary" class="text-sm text-variant mb-4" aria-live="polite"><b id="availableCount">${qs.length}</b> preguntas disponibles con estos filtros.</p>
        <div class="grid sm:grid-cols-2 gap-4">${field('scope', 'Bloque', !manyBlocks())}${field('topic', 'Subtema')}${field('cat', 'Categoría')}${field('qtype', 'Tipo de pregunta')}</div>
        <label class="block text-sm font-medium mt-5" for="limit">Número de preguntas: <span id="limitVal">${prefs.limit}</span></label>
        <input id="limit" type="range" min="1" max="100" step="1" value="${prefs.limit}" class="w-full"><span id="limitMax" hidden></span>
        ${switchRow('Barajar las respuestas', 'Evita memorizar posiciones.', 'id="shuf"', prefs.shuffleOptions)}
        ${toggles}
      </section>
    </div>`;

  bindCollections(root, ctx, 'study');
  const $ = (id) => root.querySelector(id);
  $('#limit').oninput = e => $('#limitVal').textContent = e.target.value;

  const selection = {
    scope: packs.blocks().some(b => b.id === prefs.scope) ? prefs.scope : 'all',
    topic: prefs.topic || 'ALL', category: prefs.category || 'ALL', questionType: prefs.questionType || 'ALL',
  };
  const counts = (items, key) => [...items.reduce((map, q) => {
    const value = q[key];
    if (value) map.set(value, (map.get(value) || 0) + 1);
    return map;
  }, new Map())].sort(([a],[b]) => a.localeCompare(b, 'es'));
  const setOptions = (el, allLabel, rows, selected, icon = () => '') => {
    el.innerHTML = `<option value="ALL">${allLabel} (${rows.reduce((n,[,count]) => n + count, 0)})</option>` + rows.map(([value,count]) => `<option value="${esc(value)}">${icon(value)}${esc(value)} (${count})</option>`).join('');
    el.value = rows.some(([value]) => value === selected) ? selected : 'ALL';
    return el.value;
  };
  const refreshFilters = () => {
    const scoped = selection.scope === 'all' ? qs : qs.filter(q => q.scope === selection.scope);
    selection.topic = setOptions($('#topic'), 'Todos los subtemas', counts(scoped, 'topic'), selection.topic, value => `${topicVisual(value)[0]} `);
    const themed = selection.topic === 'ALL' ? scoped : scoped.filter(q => q.topic === selection.topic);
    selection.category = setOptions($('#cat'), 'Todas las categorías', counts(themed, 'category'), selection.category, value => `${categoryIcon(value)} `);
    const categorised = selection.category === 'ALL' ? themed : themed.filter(q => q.category === selection.category);
    selection.questionType = setOptions($('#qtype'), 'Todos los tipos', counts(categorised, 'questionType'), selection.questionType);
    const available = selection.questionType === 'ALL' ? categorised : categorised.filter(q => q.questionType === selection.questionType);
    const max = Math.max(1, Math.min(100, available.length));
    $('#availableCount').textContent = available.length;
    $('#limit').max = max; $('#limitMax').textContent = max;
    if (+$('#limit').value > max) $('#limit').value = max;
    if (+$('#limit').value < 1) $('#limit').value = 1;
    $('#limitVal').textContent = $('#limit').value;
    const modeCounts = {
      practice: available.length,
      new: available.filter(q => !q.hist?.seen).length,
      mistakes: available.filter(q => (q.mistakeDebt ?? 0) > 0).length,
      bookmarked: available.filter(q => q.bookmarked).length,
      review: available.filter(q => q.hist?.seen && isDue(q)).length,
      weak: available.filter(q => mastery(q).key === 'weak').length,
    };
    Object.entries(modeCounts).forEach(([mode, count]) => {
      const button = root.querySelector(`[data-mode="${mode}"]`);
      const badge = button?.querySelector('[data-mode-count]');
      if (badge) badge.textContent = ` · ${count}`;
      if (button) button.disabled = count === 0;
    });
  };
  $('#scope').innerHTML = `<option value="all">Todos los bloques (${qs.length})</option>` + packs.blocks().map(b => `<option value="${esc(b.id)}">${esc(b.icon)} ${esc(b.name)} (${qs.filter(q => q.scope === b.id).length})</option>`).join('');
  $('#scope').value = selection.scope;
  $('#scope').onchange = e => { selection.scope = e.target.value; selection.topic = selection.category = selection.questionType = 'ALL'; refreshFilters(); };
  $('#topic').onchange = e => { selection.topic = e.target.value; selection.category = selection.questionType = 'ALL'; refreshFilters(); };
  $('#cat').onchange = e => { selection.category = e.target.value; selection.questionType = 'ALL'; refreshFilters(); };
  $('#qtype').onchange = e => { selection.questionType = e.target.value; refreshFilters(); };
  refreshFilters();

  const launch = async (mode) => {
    const isExam = mode.startsWith('exam-');
    const cfg = {
      scope: selection.scope,
      topic: selection.topic,
      category: selection.category,
      questionType: selection.questionType,
      limit: isExam ? null : +$('#limit').value,
      shuffleOptions: $('#shuf').checked,
      mode: isExam ? 'exam' : (['weak','new','mistakes','bookmarked'].includes(mode) ? 'practice' : mode),
      onlyWeak: mode === 'weak',
      state: ['new','mistakes','bookmarked'].includes(mode) ? mode : 'all',
      exam: isExam ? packs.exams().find(x => `exam-${x.id}` === mode) : null,
    };
    await packs.setPref('studyPrefs', { scope:cfg.scope, topic:cfg.topic, category: cfg.category, questionType:cfg.questionType, limit: +$('#limit').value, shuffleOptions: cfg.shuffleOptions });
    ctx.launch(cfg);
  };
  root.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => launch(b.dataset.mode));

  mine.bind(root);
  const { auto } = ctx.params; ctx.params = {};
  if (auto) launch(auto);
}

const examDesc = (x) => `${x.parts && Object.keys(x.parts).length > 1 ? Object.entries(x.parts).map(([b, n]) => `${n} de ${esc(packs.blockOf(b).name)}`).join(' + ') : `${examSize(x)} preguntas`} · ${x.penalty ? `cada ${x.penalty} fallos restan 1 punto` : 'los fallos no restan'}.`;

const modeCard = (mode, ic, title, desc, tone = '', disabled = false) => tile({ ic, title: `${title}<span data-mode-count class="text-variant font-normal"></span>`, desc, tone, attrs: `data-mode="${mode}" ${disabled ? 'disabled' : ''}` });

// ---------------------------------------------------------------- BANK
export async function bank(root, ctx) {
  const qs = await packs.questions();
  const cats = [...new Set(qs.map(q => q.category))].sort();
  const topics = [...new Set(qs.map(q => q.topic))].sort();
  let filter = { text: '', scope: 'ALL', topic: 'ALL', category: 'ALL', state: 'ALL' };
  const PAGE_SIZE = 30;
  let visibleCount = PAGE_SIZE;

  root.innerHTML = `
    <div class="fade-in space-y-4">
      ${pageTitle('Banco de preguntas', `${qs.length.toLocaleString('es')} preguntas`, `<div class="flex gap-2 flex-wrap">${btn(`${icon('add')}Nueva`, 'data-new')}${btn(`${icon('upload')}Importar`, 'data-import', 'tonal')}${btn(`${icon('download')}Exportar`, 'data-export', 'tonal')}</div>`)}
      <input id="file" type="file" accept=".json,application/json" multiple hidden>
      <details class="card-flat !p-0" ${qs.length ? '' : 'open'}><summary class="cursor-pointer p-4 text-sm font-medium">Importar arrastrando o pegando texto</summary><div class="px-4 pb-4">
        <div id="drop" role="button" tabindex="0" class="border-2 border-dashed border-slate-300 rounded-2xl p-6 text-center hover:bg-brand-50 cursor-pointer"><p class="font-medium">Arrastra aquí tu archivo .json</p><p class="text-sm text-variant mt-1">o pulsa para seleccionarlo</p></div>
        <label class="block text-sm font-medium mt-4 mb-1.5" for="paste">Pegar JSON manualmente</label>
        <textarea id="paste" rows="5" placeholder='{"questions":[{"enunciado":"...","options":["A","B"],"correctIndex":0,"feedback":"...","category":"Tema 1"}]}' class="w-full p-3 font-mono !text-xs"></textarea>
        <div class="mt-2">${btn('Importar texto', 'data-paste', 'ghost')}</div>
        <p class="text-xs text-variant mt-3">Se detectan duplicados. Tu progreso se conserva al reimportar.</p></div></details>

      ${qs.length ? `
      <div class="grid grid-cols-2 lg:grid-cols-5 gap-2">
        <input id="q" type="search" aria-label="Buscar" placeholder="Buscar…" class="col-span-2 lg:col-span-1 px-4 min-w-0">
        <select id="fscope" aria-label="Bloque" ${manyBlocks() ? '' : 'hidden'} class="min-w-0 w-full px-3"><option value="ALL">Todos los bloques</option>${blockOptions()}</select>
        <select id="ftopic" aria-label="Subtema" class="min-w-0 w-full px-3"><option value="ALL">Todos los subtemas</option>${topics.map(t => `<option value="${esc(t)}">${topicVisual(t)[0]} ${esc(t)}</option>`).join('')}</select>
        <select id="fcat" aria-label="Categoría" class="min-w-0 w-full px-3"><option value="ALL">Todas las categorías</option>${cats.map(c => `<option value="${esc(c)}">${categoryIcon(c)} ${esc(c)}</option>`).join('')}</select>
        <select id="fst" aria-label="Estado" class="min-w-0 w-full px-3">
          <option value="ALL">Cualquier estado</option><option value="new">Nuevas</option><option value="learning">Aprendiendo</option><option value="weak">Débiles</option><option value="mastered">Dominadas</option><option value="due">Toca repasar</option>
        </select>
      </div>
      <div id="bankCount" class="text-xs font-semibold text-variant" aria-live="polite"></div>
      <div id="list" class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 items-stretch"></div>` : empty('El banco está vacío', 'Importa un JSON, créalas a mano o genera un prompt para que una IA te las escriba.', btn(`${icon('auto_awesome')}Ir al generador de prompts`, 'data-nav="prompt"', 'ghost'))}
    </div>`;

  const $ = s => root.querySelector(s);

  // --- importación
  const doImport = async (text, name = 'JSON') => {
    try {
      const data = JSON.parse(text);
      if (isSealed(data)) {
        const rec = await packs.addFromFile(data, name);
        toast(`«${rec.name}» cargado: introduce su contraseña`);
        return ctx.go('packs');
      }
      const r = await importData(data);
      toast([`${r.added} nuevas`, `${r.updated} actualizadas`, r.progress && `${r.progress} con progreso`, r.bad && `${r.bad} inválidas`].filter(Boolean).join(' · '), r.bad ? 'warn' : 'ok');
      ctx.go('bank');
    } catch (e) {
      toast(`Error en ${name}: ${e.message}`, 'err');
    }
  };

  $('#drop').onclick = () => $('#file').click();
  $('#drop').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#file').click(); } };
  $('#drop').ondragover = e => { e.preventDefault(); $('#drop').classList.add('bg-brand-50'); };
  $('#drop').ondragleave = () => $('#drop').classList.remove('bg-brand-50');
  $('#drop').ondrop = async e => {
    e.preventDefault();
    for (const f of e.dataTransfer.files) await doImport(await f.text(), f.name);
  };
  $('#file').onchange = async e => { for (const f of e.target.files) await doImport(await f.text(), f.name); };
  $('[data-paste]').onclick = () => { const t = $('#paste').value.trim(); t ? doImport(t, 'texto pegado') : toast('Pega el JSON primero', 'warn'); };

  $('[data-new]').onclick = () => editor(root, ctx, blankQuestion(), true);
  $('[data-export]').onclick = () => exportDialog(ctx);
  $('[data-import]').onclick = () => $('#file').click();

  if (!qs.length) return;
  if (ctx.params.edit === 'new') editor(root, ctx, blankQuestion(), true);

  // --- listado filtrado
  const renderList = () => {
    const f = qs.filter(q => {
      if (filter.scope !== 'ALL' && q.scope !== filter.scope) return false;
      if (filter.topic !== 'ALL' && q.topic !== filter.topic) return false;
      if (filter.category !== 'ALL' && q.category !== filter.category) return false;
      if (filter.state === 'due' ? !isDue(q) : filter.state !== 'ALL' && mastery(q).key !== filter.state) return false;
      if (filter.text && !(q.enunciado + q.options.join(' ')).toLowerCase().includes(filter.text)) return false;
      return true;
    });
    const list = $('#list');
    $('#bankCount').textContent = f.length ? `Mostrando ${Math.min(visibleCount, f.length)} de ${f.length} resultados` : 'Sin resultados';
    if (!f.length) { list.innerHTML = `<p class="text-center text-variant text-sm py-10 font-semibold">Sin resultados.</p>`; return; }
    const page = f.slice(0, visibleCount);
    list.innerHTML = page.map(q => {
      const m = mastery(q);
      const rate = q.hist.seen ? Math.round(100 * q.hist.correct / q.hist.seen) : null;
      const [topicIcon, topicBg, topicBorder] = topicVisual(q.topic), block = packs.blockOf(q.scope);
      return `
      <article class="topic-tint rounded-2xl p-4 flex flex-col gap-3 min-h-[210px]" style="--tb:${topicBg};--tc:${topicBorder}">
        <div class="flex items-start gap-2">
          <span class="text-2xl" aria-hidden="true">${topicIcon}</span>
          <div class="min-w-0 flex-1">${manyBlocks() ? `<span class="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-${block.color}-100 text-${block.color}-800">${esc(block.icon)} ${esc(block.name)}</span>` : ''}<p class="text-xs font-extrabold text-variant mt-1 line-clamp-2">${esc(q.topic)}</p></div>
        </div>
        <p class="font-bold text-sm leading-snug line-clamp-4 flex-1">${esc(q.enunciado)}</p>
        <div class="flex flex-wrap gap-1.5 text-xs font-bold">
            <span class="px-2 py-0.5 rounded-full bg-white/80 text-slate-700">${categoryIcon(q.category)} ${esc(q.category)}</span>
            <span class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">${esc(q.questionType || 'Test')}</span>
            <span class="px-2 py-0.5 rounded-full bg-${m.color}-100 text-${m.color}-700">${m.label}</span>
            ${rate !== null ? `<span class="px-2 py-0.5 rounded-full bg-slate-50 text-variant">${rate}% · ${q.hist.seen} intentos</span>` : ''}
            ${q.hist.seen ? `<span class="px-2 py-0.5 rounded-full bg-white/70 text-variant">${isDue(q) ? 'Toca repasar' : `Repaso ${relTime(q.srs.dueAt)}`}</span>` : ''}
        </div>
        <div class="flex justify-end gap-1 -mb-2 -mr-2">
          ${q.ref || q.feedback ? iconBtn('lightbulb', 'Por qué es la respuesta', `data-why="${esc(q.id)}"`) : ''}
          ${iconBtn('edit', 'Editar pregunta', `data-edit="${esc(q.id)}"`)}
          ${iconBtn('delete', 'Eliminar pregunta', `data-del="${esc(q.id)}"`)}
        </div>
      </article>`;
    }).join('') + (visibleCount < f.length ? `<div class="pt-3 text-center md:col-span-2 xl:col-span-3">${btn(`Cargar ${Math.min(PAGE_SIZE, f.length-visibleCount)} más`, 'data-more', 'tonal')}</div>` : '');

    list.querySelectorAll('[data-why]').forEach(b => b.onclick = () => whyDialog(qs.find(q => q.id === b.dataset.why)));
    list.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => editor(root, ctx, qs.find(q => q.id === b.dataset.edit), false));
    list.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      if (await confirmDialog('¿Eliminar pregunta?', 'También se borra su historial de repaso.', 'Eliminar')) {
        await db.del('questions', b.dataset.del); toast('Pregunta eliminada'); ctx.go('bank');
      }
    });
    list.querySelector('[data-more]')?.addEventListener('click', () => { visibleCount += PAGE_SIZE; renderList(); });
  };

  $('#q').oninput = e => { filter.text = e.target.value.toLowerCase(); visibleCount = PAGE_SIZE; renderList(); };
  $('#fscope').onchange = e => { filter.scope = e.target.value; visibleCount = PAGE_SIZE; renderList(); };
  $('#ftopic').onchange = e => { filter.topic = e.target.value; visibleCount = PAGE_SIZE; renderList(); };
  $('#fcat').onchange = e => { filter.category = e.target.value; visibleCount = PAGE_SIZE; renderList(); };
  $('#fst').onchange = e => { filter.state = e.target.value; visibleCount = PAGE_SIZE; renderList(); };
  renderList();
}

// ---------------------------------------------------------------- EDITOR (modal)
function editor(root, ctx, q0, isNew) {
  const q = structuredClone(q0);
  const dialog = modal('', { label: isNew ? 'Nueva pregunta' : 'Editar pregunta', dismiss: false }), el = dialog.firstElementChild;
  const render = () => {
    el.innerHTML = `
      <div>
        <div class="flex justify-between items-center mb-5">
          <h2 class="text-xl font-extrabold">${isNew ? 'Nueva pregunta' : 'Editar pregunta'}</h2>
          ${iconBtn('close', 'Cerrar', 'data-close', '-mr-3')}
        </div>

        <label class="block text-sm font-medium mb-1.5">Enunciado *</label>
        <textarea id="e" rows="3" class="w-full p-3">${esc(q.enunciado)}</textarea>

        <label class="block text-sm font-medium mt-4 mb-1.5">Opciones * <span class="font-normal text-variant">(marca la correcta)</span></label>
        <div id="opts" class="space-y-2">
          ${q.options.map((o, i) => `
            <div class="flex gap-2 items-center">
              <input type="radio" name="ok" ${i === q.correctIndex ? 'checked' : ''} data-ok="${i}" class="w-5 h-5 accent-emerald-600 shrink-0">
              <input value="${esc(o)}" data-opt="${i}" placeholder="Opción ${String.fromCharCode(65 + i)}" class="flex-1 px-3">
              ${q.options.length > 2 ? `${iconBtn('close', `Quitar opción ${i + 1}`, `data-rm="${i}"`)}` : ''}
            </div>`).join('')}
        </div>
        ${q.options.length < 8 ? `${btn(`${icon('add')}Añadir opción`, 'data-add', 'text', '!px-3')}` : ''}

        <label class="block text-sm font-medium mt-4 mb-1.5">Explicación <span class="font-normal text-variant">(el porqué — clave para aprender)</span></label>
        <textarea id="f" rows="3" class="w-full p-3">${esc(q.feedback)}</textarea>

        <div class="grid grid-cols-2 gap-3 mt-4">
          <div ${manyBlocks() ? '' : 'hidden'}>
            <label class="block text-sm font-medium mb-1.5">Bloque</label>
            <select id="b" class="w-full px-3">${blockOptions(q.scope)}</select>
          </div>
          <div>
            <label class="block text-sm font-medium mb-1.5">Subtema</label>
            <input id="t" value="${esc(q.topic)}" class="w-full px-3">
          </div>
          <div>
            <label class="block text-sm font-medium mb-1.5">Categoría</label>
            <input id="c" value="${esc(q.category)}" class="w-full px-3">
          </div>
          <div>
            <label class="block text-sm font-medium mb-1.5">Dificultad</label>
            <select id="d" class="w-full px-3">
              ${[1, 2, 3].map(n => `<option value="${n}" ${q.difficulty === n ? 'selected' : ''}>${['Fácil', 'Media', 'Difícil'][n - 1]}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="flex gap-3 mt-7">
          ${btn('Cancelar', 'data-close', 'ghost').replace('px-5', 'px-5 flex-1')}
          ${btn('Guardar', 'data-save').replace('px-5', 'px-5 flex-1')}
        </div>
      </div>`;

    el.querySelectorAll('[data-close]').forEach(b => b.onclick = () => dialog.close());
    el.querySelectorAll('[data-opt]').forEach(i => i.oninput = e => q.options[+e.target.dataset.opt] = e.target.value);
    el.querySelectorAll('[data-ok]').forEach(i => i.onchange = e => q.correctIndex = +e.target.dataset.ok);
    el.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => {
      const i = +b.dataset.rm; sync();
      q.options.splice(i, 1);
      q.correctIndex = clamp(q.correctIndex >= i ? q.correctIndex - 1 : q.correctIndex, 0, q.options.length - 1);
      render();
    });
    el.querySelector('[data-add]')?.addEventListener('click', () => { sync(); q.options.push(''); render(); });
    el.querySelector('[data-save]').onclick = async () => {
      sync();
      const norm = normalizeQuestion(q);
      if (!norm) return toast('Falta el enunciado o hay menos de 2 opciones con texto', 'err');
      await db.put('questions', { ...norm, id: q.id, packId: packs.active().id, srs: q.srs, hist: q.hist, aiNote: q.aiNote });
      toast(isNew ? 'Pregunta creada' : 'Cambios guardados');
      dialog.close(); ctx.go('bank');
    };
  };
  const sync = () => {
    q.enunciado = el.querySelector('#e').value;
    q.feedback = el.querySelector('#f').value;
    q.scope = el.querySelector('#b').value || packs.blocks()[0].id;
    q.topic = el.querySelector('#t').value;
    q.category = el.querySelector('#c').value;
    q.difficulty = +el.querySelector('#d').value;
    el.querySelectorAll('[data-opt]').forEach(i => q.options[+i.dataset.opt] = i.value);
  };
  render();
}

// ---------------------------------------------------------------- EXPORT
async function exportDialog(ctx) {
  const pack = packs.active(), own = await ownQuestions();
  const date = new Date().toISOString().slice(0, 10);

  const el = modal(`<h2 class="text-2xl">Exportar</h2><p class="text-variant text-sm mt-1 mb-5">${esc(pack.name)}: guarda una copia o llévala a otro dispositivo.</p>
    <div class="space-y-2">
      ${tile({ ic: 'save', title: 'Copia de progreso', desc: 'Con tus estadísticas, exámenes y preguntas propias', attrs: 'data-full', tone: 'primary' })}
      ${tile({ ic: 'description', title: `Solo mis preguntas (${own.length})`, attrs: `data-only ${own.length ? '' : 'disabled'}` })}
      ${tile({ ic: 'content_copy', title: 'Copiar mis preguntas', attrs: `data-clip ${own.length ? '' : 'disabled'}` })}
      ${tile({ ic: 'delete', title: 'Reiniciar este tema', desc: 'Borra tu progreso', attrs: 'data-wipe', tone: 'error' })}
    </div><div class="flex justify-end mt-5">${btn('Cerrar', 'data-close', 'text')}</div>`, { label: 'Exportar' });
  const only = () => JSON.stringify({ questions: own }, null, 2);

  el.querySelector('[data-full]').onclick = async () => { download(`quiz-${pack.id}-progreso-${date}.json`, JSON.stringify(await buildBackup(), null, 2)); el.close(); };
  el.querySelector('[data-only]').onclick = () => { download(`preguntas-${pack.id}-${date}.json`, only()); el.close(); };
  el.querySelector('[data-clip]').onclick = () => { copy(only()); el.close(); };
  el.querySelector('[data-wipe]').onclick = async () => {
    el.close();
    if (await confirmDialog(`¿Reiniciar ${pack.name}?`, 'Se borran tu progreso, tu historial y las preguntas que hayas añadido a este tema. Exporta antes si quieres conservarlos.', 'Reiniciar')) {
      await db.resetPack(pack.id, resetProgress, true);
      toast('Tema reiniciado'); ctx.go('home');
    }
  };
  el.querySelector('[data-close]').onclick = () => el.close();
}

// ---------------------------------------------------------------- PROMPT GENERATOR
export async function prompt(root) {
  const cfg = await db.getMeta('promptCfg', { topic: '', n: 20, level: 'Intermedio', opts: 4, lang: 'Español', style: 'Aplicación práctica', source: '' });

  root.innerHTML = `
    <div class="fade-in max-w-3xl mx-auto space-y-4">
      <div>
        <h1 class="text-2xl md:text-3xl">Generador de prompts para IA</h1>
        <p class="text-variant text-sm mt-1">Rellena el formulario, copia el prompt y pégalo en ChatGPT, Claude o Gemini. Te devolverá un JSON que puedes importar directamente en el <b>Banco</b>.</p>
      </div>

      ${card(`
        <label class="block text-sm font-medium mb-1.5">Tema / asignatura *</label>
        <input id="topic" value="${esc(cfg.topic)}" placeholder="p. ej. Constitución Española, Título II" class="w-full px-4">

        <label class="block text-sm font-medium mt-4 mb-1.5">Material de origen <span class="font-normal text-variant">(opcional: pega tus apuntes y la IA solo usará eso)</span></label>
        <textarea id="source" rows="4" placeholder="Pega aquí tus apuntes, temario o resumen…" class="w-full p-3">${esc(cfg.source)}</textarea>

        <div class="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
          <div><label class="block text-sm font-medium mb-1.5">Nº preguntas</label>
            <input id="n" type="number" min="5" max="100" value="${cfg.n}" class="w-full px-3"></div>
          <div><label class="block text-sm font-medium mb-1.5">Opciones</label>
            <select id="opts" class="w-full px-3">${[3, 4, 5].map(n => `<option ${cfg.opts === n ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
          <div><label class="block text-sm font-medium mb-1.5">Nivel</label>
            <select id="level" class="w-full px-3">${['Básico', 'Intermedio', 'Avanzado', 'Oposición/Certificación'].map(l => `<option ${cfg.level === l ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div><label class="block text-sm font-medium mb-1.5">Idioma</label>
            <select id="lang" class="w-full px-3">${['Español', 'English', 'Català', 'Français'].map(l => `<option ${cfg.lang === l ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        </div>

        <label class="block text-sm font-medium mt-4 mb-1.5">Enfoque cognitivo</label>
        <select id="style" class="w-full px-3">
          ${['Memorización de datos', 'Comprensión de conceptos', 'Aplicación práctica', 'Análisis y casos', 'Mixto (recomendado)'].map(l => `<option ${cfg.style === l ? 'selected' : ''}>${l}</option>`).join('')}
        </select>

        <div class="flex gap-2 mt-6">
          ${btn(`${icon('content_copy')}Copiar prompt`, 'data-copy').replace('px-5', 'px-5 flex-1')}
          ${btn(`${icon('download')}Descargar .txt`, 'data-dl', 'ghost')}
        </div>
      `)}

      ${card(`
        <div class="flex items-center justify-between mb-3">
          <h3 class="font-extrabold">Vista previa del prompt</h3>
          <span class="text-xs font-bold text-variant" id="chars"></span>
        </div>
        <pre id="out" class="code rounded-xl p-4 text-xs leading-relaxed overflow-x-auto whitespace-pre-wrap font-mono max-h-96 overflow-y-auto"></pre>
      `)}

      <div class="bg-brand-50 border border-brand-100 rounded-2xl p-5 text-sm text-slate-700 leading-relaxed">
        <p class="font-extrabold text-brand-900 mb-2">Cómo usarlo (3 pasos)</p>
        <ol class="list-decimal ml-5 space-y-1">
          <li>Pulsa <b>Copiar prompt</b>.</li>
          <li>Pégalo en tu IA favorita y espera la respuesta.</li>
          <li>Copia el JSON que te devuelva y pégalo en <b>Banco → Pegar JSON manualmente</b>.</li>
        </ol>
      </div>
    </div>`;

  const $ = s => root.querySelector(s);
  const read = () => ({
    topic: $('#topic').value.trim(), source: $('#source').value.trim(),
    n: clamp(+$('#n').value, 1, 200), opts: +$('#opts').value,
    level: $('#level').value, lang: $('#lang').value, style: $('#style').value,
  });

  const update = async () => {
    const c = read();
    const text = buildPrompt(c);
    $('#out').textContent = text;
    $('#chars').textContent = `${text.length} caracteres`;
    await db.setMeta('promptCfg', c);
  };
  root.querySelectorAll('input,select,textarea').forEach(i => i.oninput = update);
  $('[data-copy]').onclick = () => copy(buildPrompt(read()));
  $('[data-dl]').onclick = () => download('prompt-quiz.txt', buildPrompt(read()), 'text/plain');
  update();
}

function buildPrompt(c) {
  const topic = c.topic || '[ESCRIBE AQUÍ TU TEMA]';
  const letters = 'ABCDE'.slice(0, c.opts).split('').join(', ');
  return `Actúa como un experto en ${topic} y en diseño de evaluaciones educativas.

TAREA
Genera ${c.n} preguntas tipo test sobre: ${topic}
Nivel: ${c.level}. Idioma: ${c.lang}. Enfoque: ${c.style}.
${c.source ? `\nUSA EXCLUSIVAMENTE ESTE MATERIAL COMO FUENTE (no inventes nada fuera de él):\n"""\n${c.source}\n"""\n` : ''}
REGLAS DE CALIDAD
1. Cada pregunta tiene exactamente ${c.opts} opciones (${letters}) y UNA sola correcta.
2. Los distractores deben ser plausibles y del mismo largo/registro que la correcta: nada de opciones absurdas o descartables a simple vista.
3. Prohibido "todas las anteriores", "ninguna de las anteriores" y pistas gramaticales que delaten la respuesta.
4. El enunciado debe entenderse sin ver las opciones.
5. El campo "feedback" explica POR QUÉ la correcta es correcta y, si aporta, por qué falla el error más típico. 1-3 frases. Es lo que el estudiante leerá para aprender: cuídalo.
6. Varía la posición de la respuesta correcta entre preguntas.
7. Agrupa las preguntas en "category" por subtema real (3-8 subtemas), no uses una sola categoría genérica.
8. "difficulty": 1 = fácil, 2 = media, 3 = difícil. Reparte aproximadamente 30/50/20.
9. Sin preguntas duplicadas ni redundantes entre sí.

FORMATO DE SALIDA (OBLIGATORIO)
Responde ÚNICAMENTE con un objeto JSON válido, sin texto antes ni después, sin bloques de código markdown, sin comentarios.
"correctIndex" es el índice de la opción correcta EMPEZANDO EN 0 (0 = primera opción).

{
  "questions": [
    {
      "enunciado": "Texto completo de la pregunta",
      "options": [${Array.from({ length: c.opts }, (_, i) => `"Opción ${'ABCDE'[i]}"`).join(', ')}],
      "correctIndex": 0,
      "feedback": "Explicación de por qué esta es la respuesta correcta.",
      "category": "Subtema concreto",
      "difficulty": 2,
      "tags": ["palabra-clave"]
    }
  ]
}

Antes de responder, verifica internamente: ¿el JSON parsea?, ¿hay ${c.n} preguntas?, ¿todos los "correctIndex" están entre 0 y ${c.opts - 1}?, ¿ninguna opción está repetida dentro de su pregunta?`;
}

// ---------------------------------------------------------------- HELP
export async function help(root) {
  const u = await db.usage();
  const mb = u ? (u.usage / 1048576).toFixed(1) : null;

  root.innerHTML = `
    <div class="fade-in max-w-3xl mx-auto space-y-4">
      <div>
        <h1 class="text-2xl md:text-3xl">¿Qué es esto y cómo se usa?</h1>
        <p class="text-variant text-sm mt-1">Explicado sin tecnicismos. Léelo una vez y ya lo sabrás todo.</p>
      </div>

      ${section('school', 'En una frase', `
        <p>QuizMaster es una app para <b>preparar exámenes tipo test de cualquier materia</b>. Incluye bancos clasificados, simulacros, explicación de fallos y repaso inteligente.</p>`)}

      ${section('category', 'Temas, subtemas y contraseñas', `
        <p>Cada tema (ADIF, Medicina…) es un paquete de preguntas independiente, con sus subtemas y su propio progreso. Pulsa el nombre del tema, arriba, para cambiar de uno a otro.</p>
        <ul class="list-disc ml-5 mt-2 space-y-1">
          <li>La <b>contraseña</b> se pide una sola vez por dispositivo. La primera vez hace falta conexión; después funciona sin internet.</li>
          <li>Si te piden de nuevo la contraseña, es que ha cambiado: solicita la nueva. <b>Tu progreso se conserva.</b></li>
          <li>Algunos temas traen preguntas <b>opcionales</b>: actívalas o quítalas en Inicio o en Estudiar.</li>
          <li>En <b>Mis preguntas</b> puedes crear o importar las tuyas sin contraseña.</li>
        </ul>`)}

      ${section('psychology', 'El truco: la repetición espaciada', `
        <p>Nuestro cerebro olvida rápido lo que solo lee una vez. La ciencia dice que lo mejor es <b>repasar justo antes de olvidarlo</b>.</p>
        <p class="mt-2">La app lleva esa cuenta por ti:</p>
        <ul class="list-disc ml-5 mt-2 space-y-1">
          <li>Si <b>fallas</b> una pregunta, te la vuelve a sacar en minutos.</li>
          <li>Si <b>aciertas dudando</b>, te la saca en pocos días.</li>
          <li>Si la <b>tienes dominada</b>, la espacia semanas.</li>
        </ul>
        <p class="mt-2">Por eso, cuando aciertas, te pregunta si dudaste o lo tenías claro: esa respuesta afina el calendario. Sé sincero contigo mismo, es lo que hace que funcione.</p>`)}

      ${section('library_books', 'Las pantallas', `
        <dl class="space-y-3">
          <div><dt class="font-bold">Inicio</dt><dd class="text-variant">Tu resumen del día: qué toca repasar y accesos rápidos.</dd></div>
          <div><dt class="font-bold">Estudiar</dt><dd class="text-variant">Creas un examen o practicas:
            <ul class="list-disc ml-5 mt-1">
              <li><b>Práctica</b>: te corrige al instante y te explica. Para aprender.</li>
              <li><b>Examen rápido</b>: contestas tres preguntas y empiezas.</li>
              <li><b>Examen a medida</b>: eliges subtemas, reparto, penalización, nota de corte y tiempo, y puedes guardarlo para repetirlo.</li>
              <li><b>Simulacro</b>: no te dice nada hasta el final. Cada tema define cuánto restan los fallos; las respuestas en blanco no penalizan.</li>
              <li><b>Repaso inteligente</b>: solo lo que hoy toca según tu memoria.</li>
              <li><b>Puntos débiles</b>: solo lo que sueles fallar.</li>
            </ul>
          </dd></div>
          <div><dt class="font-bold">Banco</dt><dd class="text-variant">Tu almacén de preguntas. Aquí importas, creas, buscas, editas, borras y exportas.</dd></div>
          <div><dt class="font-bold">Progreso</dt><dd class="text-variant">Tu tasa de acierto, tu racha de días, tus exámenes, tu rendimiento por subtema y qué te conviene hacer. Se actualiza en vivo, también si lo tienes abierto en otra pestaña.</dd></div>
          <div><dt class="font-bold">IA</dt><dd class="text-variant"><b>Entender preguntas</b>: exporta tus fallos para que una IA, con tu teoría delante, te explique el porqué. <b>Generar preguntas</b>: fabrica el texto para que te escriba preguntas nuevas.</dd></div>
        </dl>`)}

      ${section('library_books', 'El porqué de cada respuesta', `
        <p>Al corregir una pregunta verás <b>qué dice el documento</b>, en qué apartado y en qué página. Pulsa <b>Ver en el documento</b> para abrir el PDF por ese punto, con el pasaje resaltado.</p>
        <ul class="list-disc ml-5 mt-2 space-y-1">
          <li>También está en la revisión de los exámenes y en el <b>Banco</b>, con el icono de la bombilla.</li>
          <li>En <b>Estudiar → Documentos</b> tienes el temario completo, con buscador.</li>
          <li>Si los PDF son restringidos, no están en internet: te darán un archivo <b>.bin</b> con ellos y con las citas. Cárgalo una vez en <b>Documentos</b>; hasta entonces verás solo el apartado y la página. Se guarda cifrado, funciona sin conexión y se borra al bloquear el tema.</li>
          <li>Si ves <b>Ojo</b>, el documento no coincide con la respuesta marcada: fíate del documento y contrástalo.</li>
        </ul>`)}

      ${section('auto_awesome', 'Cómo conseguir preguntas sin escribirlas', `
        <ol class="list-decimal ml-5 space-y-1">
          <li>Ve a <b>IA → Generar preguntas</b> y escribe tu tema (y pega tus apuntes si los tienes).</li>
          <li>Pulsa <b>Copiar prompt</b>.</li>
          <li>Pégalo en ChatGPT, Claude o Gemini.</li>
          <li>Copia el bloque JSON que te devuelva.</li>
          <li>Ve a <b>Banco → Pegar JSON manualmente</b>, pégalo e importa.</li>
        </ol>
        <p class="mt-2 text-variant text-sm">Si la IA se equivoca de formato, la app te avisará y te dirá cuántas preguntas ha descartado.</p>`)}

      ${section('save', '¿Dónde se guardan mis datos?', `
        <p><b>En tu propio dispositivo</b>, en la memoria del navegador. No hay servidores ni cuentas. Si varias personas usan el mismo dispositivo, cada una puede tener su <b>perfil</b> (el círculo con tu inicial).</p>
        <p class="mt-2">Consecuencias prácticas:</p>
        <ul class="list-disc ml-5 mt-1 space-y-1">
          <li>Todo funciona <b>sin internet</b>.</li>
          <li>El progreso <b>no viaja solo</b> de tu móvil al ordenador. Para pasarlo: <b>Banco → Exportar → Copia de progreso</b>, desbloquea el mismo tema en el otro dispositivo e importa allí el archivo. Se hace una copia por tema y perfil.</li>
          <li>Si borras los datos de navegación o desinstalas, se pierden. <b>Exporta de vez en cuando.</b></li>
        </ul>
        ${mb ? `<p class="mt-3 text-xs text-variant">Ahora mismo ocupas <b>${mb} MB</b> de ${(u.quota / 1073741824).toFixed(1)} GB disponibles.</p>` : ''}`)}

      ${section('notifications', 'Recordatorios', `
        <p>En <b>Ajustes → Recordatorios</b> eliges la hora y los días. Solo te avisa si ese día aún no has practicado, y te dice cuántos días llevas sin hacerlo.</p>
        <p class="mt-2">Como la app no usa servidores, con ella cerrada el aviso depende del navegador: en Android y en el ordenador puede llegar con retraso, y en iPhone no llega. Si necesitas que suene siempre a su hora, usa <b>Añadir a mi calendario</b>.</p>`)}

      ${section('download', 'Instalarla en el móvil o en el ordenador', `
        <p>Pulsa <b>Instalar</b> arriba o en <b>Ajustes</b>. Si tu navegador no lo permite directamente, verás los pasos para tu dispositivo.</p>
        <p class="mt-2">Tendrás su icono en el móvil o un acceso directo en el ordenador, se abrirá en su propia ventana y funcionará sin conexión.</p>`)}

      ${section('text_fields', 'Atajos (ordenador)', `
        <div class="grid grid-cols-2 gap-2 text-sm">
          <div><kbd class="px-2 py-1 bg-slate-100 rounded font-mono text-xs">A</kbd>–<kbd class="px-2 py-1 bg-slate-100 rounded font-mono text-xs">D</kbd> Elegir respuesta</div>
          <div><kbd class="px-2 py-1 bg-slate-100 rounded font-mono text-xs">Enter</kbd> Siguiente pregunta</div>
          <div><kbd class="px-2 py-1 bg-slate-100 rounded font-mono text-xs">← →</kbd> Moverte por el examen</div>
          <div><kbd class="px-2 py-1 bg-slate-100 rounded font-mono text-xs">2</kbd> «Dudé»</div>
          <div><kbd class="px-2 py-1 bg-slate-100 rounded font-mono text-xs">3</kbd> «Lo sabía»</div>
        </div>`)}

      ${section('description', 'El formato de las preguntas (por si lo escribes a mano)', `
        <pre class="code rounded-xl p-4 text-xs overflow-x-auto font-mono">{
  "questions": [
    {
      "enunciado": "¿Cuál es la capital de Francia?",
      "options": ["Lyon", "París", "Marsella", "Niza"],
      "correctIndex": 1,
      "feedback": "París es la capital desde 987.",
      "category": "Geografía",
      "difficulty": 1
    }
  ]
}</pre>
        <p class="mt-2 text-sm text-variant">Lo único delicado: <code class="bg-slate-100 px-1 rounded">correctIndex</code> <b>empieza a contar en 0</b>. Si la correcta es la segunda opción, el valor es <code class="bg-slate-100 px-1 rounded">1</code>.</p>
        <p class="mt-1 text-sm text-variant">Solo <code>enunciado</code>, <code>options</code> y <code>correctIndex</code> son obligatorios.</p>`)}

      ${section('warning', 'Problemas típicos', `
        <dl class="space-y-2 text-sm">
          <div><dt class="font-bold">«Error en el JSON»</dt><dd class="text-variant">La IA añadió texto o comillas raras. Asegúrate de copiar solo desde <code>{</code> hasta el <code>}</code> final.</dd></div>
          <div><dt class="font-bold">«X inválidas»</dt><dd class="text-variant">Esas preguntas no tenían enunciado, tenían menos de 2 opciones o un <code>correctIndex</code> fuera de rango. Las demás sí se importaron.</dd></div>
          <div><dt class="font-bold">Reimporté y perdí el progreso</dt><dd class="text-variant">No: si la pregunta ya existía, la app conserva su historial y solo actualiza el texto.</dd></div>
        </dl>`)}
    </div>`;
}

const section = (ic, title, body) => card(`
  <h2 class="text-lg font-medium flex items-center gap-3 mb-3"><span class="badge" style="width:40px;height:40px;border-radius:12px">${icon(ic, 's')}</span>${esc(title)}</h2>
  <div class="text-sm leading-relaxed">${body}</div>`);
