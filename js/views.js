// Vistas de la aplicación.
import * as db from './db.js';
import {
  normalizeQuestion, resetProgress, blankQuestion, summarize,
  dailySeries, streakDays, mastery, isDue, relTime, clamp,
} from './model.js';
import { h, esc, btn, card, stat, bar, empty, toast, copy, download, confirmDialog, barChart } from './ui.js';
import { topicVisual, categoryIcon } from './visuals.js';
import * as packs from './packs.js';
import { buildBackup, importData, ownQuestions } from './transfer.js';
import { isSealed } from './pack-crypto.js';
import { examReady, examSize } from './quiz.js';

const blockOptions = (selected) => packs.blocks().map(b => `<option value="${esc(b.id)}" ${b.id === selected ? 'selected' : ''}>${esc(b.icon)} ${esc(b.name)}</option>`).join('');
const manyBlocks = () => packs.blocks().length > 1;

// ---------------------------------------------------------------- HOME
export async function home(root, ctx) {
  const qs = await packs.questions();
  const attempts = await packs.attempts();
  const s = summarize(qs, attempts);
  const streak = streakDays(attempts);

  if (!qs.length) {
    root.innerHTML = `
      <div class="fade-in max-w-xl mx-auto">
        ${card(`
          <div class="text-center py-4">
            <div class="text-5xl mb-4">👋</div>
            <h1 class="text-2xl font-extrabold mb-2">${esc(packs.active().icon)} ${esc(packs.active().name)}</h1>
            <p class="text-slate-500 text-sm mb-7 leading-relaxed">Aquí todavía no hay preguntas. Añade las tuyas para estudiar con tests, repetir lo que fallas en el momento justo y medir tu progreso.</p>
            <div class="flex flex-col gap-2">
              ${btn('📥 Importar preguntas (JSON)', 'data-nav="bank"').replace('py-2.5', 'py-3.5')}
              ${btn('✍️ Crear mi primera pregunta', 'data-new', 'ghost').replace('py-2.5', 'py-3.5')}
              ${btn('🤖 Generar preguntas con IA', 'data-nav="prompt"', 'ghost').replace('py-2.5', 'py-3.5')}
              ${btn('📚 Cambiar de disciplina', 'data-nav="packs"', 'ghost').replace('py-2.5', 'py-3.5')}
              ${btn('📘 ¿Cómo funciona esto?', 'data-nav="help"', 'ghost').replace('py-2.5', 'py-3.5')}
            </div>
          </div>`)}
      </div>`;
    root.querySelector('[data-new]').onclick = () => ctx.go('bank', { edit: 'new' });
    return;
  }

  const dueNow = s.due;
  root.innerHTML = `
    <div class="fade-in space-y-5">
      <div class="flex items-center justify-between gap-3">
        <h1 class="text-xl font-extrabold min-w-0 truncate">${esc(packs.active().icon)} ${esc(packs.active().name)}</h1>
        <button data-nav="packs" class="shrink-0 text-xs font-bold text-brand-600 hover:underline">Cambiar disciplina</button>
      </div>
      ${dueNow ? `
      <div class="bg-gradient-to-br from-brand-600 to-brand-900 text-white rounded-2xl p-5 md:p-6 shadow-lg">
        <div class="flex items-center justify-between gap-4">
          <div>
            <p class="text-indigo-200 text-xs font-bold uppercase tracking-wider">Repaso de hoy</p>
            <h2 class="text-2xl font-extrabold mt-0.5">${dueNow} pregunta${dueNow > 1 ? 's' : ''} lista${dueNow > 1 ? 's' : ''}</h2>
            <p class="text-indigo-200 text-sm mt-1">Repásalas ahora para fijarlas en tu memoria.</p>
          </div>
          <div class="text-4xl">🧠</div>
        </div>
        <button data-review class="mt-4 w-full bg-white text-brand-700 font-extrabold py-3 rounded-xl active:scale-[.98] transition">Empezar repaso →</button>
      </div>` : `
      <div class="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 text-center">
        <div class="text-3xl mb-1">✅</div>
        <p class="font-extrabold text-emerald-800">Repaso al día</p>
        <p class="text-emerald-700 text-sm">No hay preguntas pendientes. Puedes practicar libremente.</p>
      </div>`}

      <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
        ${stat(s.totalQuestions, 'Preguntas', 'slate')}
        ${stat(`${s.rate}%`, 'Tasa acierto', 'emerald')}
        ${stat(s.byMastery.weak, 'Débiles', 'rose')}
        ${stat(`${streak}d`, 'Racha', 'amber')}
      </div>

      <div class="grid md:grid-cols-2 gap-4">
        ${card(`
          <h3 class="font-extrabold mb-3">Empezar a estudiar</h3>
          <div class="flex flex-col gap-2">
            ${btn('🎯 Práctica libre', 'data-nav="study"').replace('py-2.5', 'py-3')}
            ${btn('⏱️ Simulacro de examen', 'data-exam', 'amber').replace('py-2.5', 'py-3')}
            ${s.byMastery.weak ? btn(`🔥 Reforzar mis ${s.byMastery.weak} puntos débiles`, 'data-weak', 'ghost').replace('py-2.5', 'py-3') : ''}
          </div>`)}
        ${card(`
          <h3 class="font-extrabold mb-3">Tu dominio</h3>
          ${masteryBars(s)}
          <button data-nav="stats" class="text-xs font-bold text-brand-600 mt-4 hover:underline">Ver progreso detallado →</button>`)}
      </div>
    </div>`;

  root.querySelector('[data-review]')?.addEventListener('click', () => ctx.go('study', { auto: 'review' }));
  root.querySelector('[data-exam]')?.addEventListener('click', () => ctx.go('study', { auto: `exam-${packs.exams().at(-1).id}` }));
  root.querySelector('[data-weak]')?.addEventListener('click', () => ctx.go('study', { auto: 'weak' }));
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
      <div class="flex justify-between text-xs font-bold mb-1"><span class="text-slate-600">${l}</span><span class="text-${c}-600 tabular-nums">${n}</span></div>
      ${bar(100 * n / t, c)}
    </div>`).join('');
};

// ---------------------------------------------------------------- STUDY (setup)
export async function study(root, ctx) {
  const qs = await packs.questions();
  if (!qs.length) { root.innerHTML = empty('Sin preguntas', 'Importa o crea preguntas antes de estudiar.', btn('Ir al banco', 'data-nav="bank"')); return; }

  const prefs = await packs.getPref('studyPrefs', { scope: 'all', topic:'ALL', category: 'ALL', questionType:'ALL', limit: 20, shuffleOptions: true });

  root.innerHTML = `
    <div class="fade-in max-w-2xl mx-auto space-y-4">
      <h1 class="text-2xl font-extrabold">Configurar sesión</h1>

      ${card(`
        <div ${manyBlocks() ? '' : 'hidden'} class="mb-5">
          <label class="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Bloque</label>
          <select id="scope" class="w-full border-2 border-slate-200 rounded-xl px-4 py-3 font-semibold bg-white"></select>
        </div>
        <label class="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Tema</label>
        <select id="topic" class="w-full border-2 border-slate-200 rounded-xl px-4 py-3 font-semibold bg-white">
          <option value="ALL">Todos los temas</option>
        </select>
        <label class="block text-xs font-bold uppercase tracking-wider text-slate-500 mt-5 mb-2">Categoría</label>
        <select id="cat" class="w-full border-2 border-slate-200 rounded-xl px-4 py-3 font-semibold bg-white focus:border-brand-500 focus:ring-0">
          <option value="ALL">Todas las categorías</option>
        </select>

        <label class="block text-xs font-bold uppercase tracking-wider text-slate-500 mt-5 mb-2">Tipo de pregunta</label>
        <select id="qtype" class="w-full border-2 border-slate-200 rounded-xl px-4 py-3 font-semibold bg-white">
          <option value="ALL">Todos los tipos</option>
        </select>

        <div id="filterSummary" class="mt-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900" aria-live="polite"><b id="availableCount">${qs.length}</b> preguntas disponibles con estos filtros.</div>

        <label class="block text-xs font-bold uppercase tracking-wider text-slate-500 mt-5 mb-2">Nº de preguntas: <span id="limitVal" class="text-brand-600">${prefs.limit}</span></label>
        <input id="limit" type="range" min="1" max="100" step="1" value="${prefs.limit}" class="w-full accent-indigo-600">
        <div class="flex justify-between text-[10px] font-bold text-slate-400"><span>1</span><span id="limitMax">100</span></div>

        <label class="flex items-center gap-3 mt-5 cursor-pointer">
          <input id="shuf" type="checkbox" ${prefs.shuffleOptions ? 'checked' : ''} class="w-5 h-5 rounded accent-indigo-600">
          <span class="text-sm font-semibold">Barajar el orden de las respuestas <span class="text-slate-400 font-normal">(evita memorizar posiciones)</span></span>
        </label>
      `)}

      <div class="grid gap-3">
        ${modeCard('practice', '🎯', 'Práctica', 'Respuesta y explicación inmediatas. Ideal para aprender.', 'brand')}
        ${modeCard('new', '✨', 'Preguntas nuevas', 'Recorre primero lo que aún no has visto.', 'brand')}
        ${modeCard('mistakes', '🔁', 'Fallos pendientes', 'Recupera errores hasta consolidarlos con dos aciertos.', 'rose', !qs.some(q => q.mistakeDebt > 0))}
        ${modeCard('bookmarked', '🔖', 'Marcadas', 'Practica las preguntas que hayas guardado.', 'amber', !qs.some(q => q.bookmarked))}
        ${modeCard('review', '🧠', 'Repaso inteligente', 'Solo lo que toca repasar hoy según tu memoria.', 'emerald')}
        ${modeCard('weak', '🔥', 'Puntos débiles', 'Solo las preguntas que sueles fallar.', 'rose')}
      </div>
      <h2 class="text-xl font-extrabold pt-4">Simulacros</h2>
      <div class="grid md:grid-cols-3 gap-3">
        ${packs.exams().map(x => modeCard(`exam-${esc(x.id)}`, esc(x.icon ?? '🏁'), `${esc(x.name)} · ${examSize(x)}`, examDesc(x), 'amber', !examReady(x, qs))).join('')}
      </div>
    </div>`;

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
    selection.topic = setOptions($('#topic'), 'Todos los temas', counts(scoped, 'topic'), selection.topic, value => `${topicVisual(value)[0]} `);
    const themed = selection.topic === 'ALL' ? scoped : scoped.filter(q => q.topic === selection.topic);
    selection.category = setOptions($('#cat'), 'Todas las categorías', counts(themed, 'category'), selection.category, value => `${categoryIcon(value)} `);
    const categorised = selection.category === 'ALL' ? themed : themed.filter(q => q.category === selection.category);
    selection.questionType = setOptions($('#qtype'), 'Todos los tipos', counts(categorised, 'questionType'), selection.questionType);
    const available = selection.questionType === 'ALL' ? categorised : categorised.filter(q => q.questionType === selection.questionType);
    const max = Math.max(1, Math.min(100, available.length));
    $('#availableCount').textContent = available.length;
    $('#filterSummary').className = `mt-4 rounded-xl border px-4 py-3 text-sm ${((c) => `border-${c}-200 bg-${c}-50 text-${c}-900`)(selection.scope === 'all' ? 'blue' : packs.blockOf(selection.scope).color)}`;
    $('#limit').max = max; $('#limitMax').textContent = max;
    if (+$('#limit').value > max) $('#limit').value = max;
    if (+$('#limit').value < 1) $('#limit').value = 1;
    $('#limitVal').textContent = $('#limit').value;
    const modeCounts = {
      practice: available.length,
      new: available.filter(q => !q.hist?.seen).length,
      mistakes: available.filter(q => (q.mistakeDebt ?? 0) > 0).length,
      bookmarked: available.filter(q => q.bookmarked).length,
      review: available.filter(isDue).length,
      weak: available.filter(q => mastery(q).key === 'weak').length,
    };
    Object.entries(modeCounts).forEach(([mode, count]) => {
      const button = root.querySelector(`[data-mode="${mode}"]`);
      const badge = button?.querySelector('[data-mode-count]');
      if (badge) badge.textContent = ` · ${count}`;
      if (button) button.disabled = count === 0;
    });
  };
  $('#scope').innerHTML = `<option value="all">🗂️ Todos los bloques (${qs.length})</option>` + packs.blocks().map(b => `<option value="${esc(b.id)}">${esc(b.icon)} ${esc(b.name)} (${qs.filter(q => q.scope === b.id).length})</option>`).join('');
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

  if (ctx.params.auto) launch(ctx.params.auto);
}

const examDesc = (x) => `${x.parts && Object.keys(x.parts).length > 1 ? Object.entries(x.parts).map(([b, n]) => `${n} de ${esc(packs.blockOf(b).name)}`).join(' + ') : `${examSize(x)} preguntas`} · ${x.penalty ? `cada ${x.penalty} fallos restan 1 punto` : 'los fallos no restan'}.`;

const modeCard = (mode, icon, title, desc, color, disabled = false) => `
  <button data-mode="${mode}" ${disabled ? 'disabled' : ''} class="text-left bg-white border-2 border-slate-200 hover:border-${color}-500 rounded-2xl p-5 flex items-center gap-4 transition active:scale-[.99] disabled:opacity-40 disabled:pointer-events-none">
    <span class="text-3xl">${icon}</span>
    <span class="flex-1">
      <span class="block font-extrabold">${title}<span data-mode-count></span></span>
      <span class="block text-sm text-slate-500 mt-0.5">${desc}</span>
    </span>
    <span class="text-slate-300 text-xl">›</span>
  </button>`;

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
      <div class="flex items-center justify-between gap-3 flex-wrap">
        <h1 class="text-2xl font-extrabold">Banco de preguntas <span class="text-slate-400 font-bold text-lg">(${qs.length})</span></h1>
        <div class="flex gap-2">
          ${btn('＋ Nueva', 'data-new').replace('py-2.5 px-4', 'py-2 px-3 text-sm')}
          ${btn('📥 Importar', 'data-import', 'ghost').replace('py-2.5 px-4', 'py-2 px-3 text-sm')}
          ${btn('📤 Exportar', 'data-export', 'ghost').replace('py-2.5 px-4', 'py-2 px-3 text-sm')}
        </div>
      </div>

      ${card(`
        <p class="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">Importar preguntas</p>
        <div id="drop" class="border-2 border-dashed border-slate-300 rounded-xl p-6 text-center hover:border-brand-500 hover:bg-brand-50/40 transition cursor-pointer">
          <p class="font-bold text-slate-600 text-sm">Arrastra tu archivo .json aquí</p>
          <p class="text-xs text-slate-400 mt-1">o pulsa para seleccionarlo · también puedes pegar el JSON abajo</p>
          <input id="file" type="file" accept=".json,application/json" multiple hidden>
        </div>
        <details class="mt-3 group">
          <summary class="text-xs font-bold text-brand-600 cursor-pointer select-none">✎ Pegar JSON manualmente</summary>
          <textarea id="paste" rows="6" placeholder='{"questions":[{"enunciado":"...","options":["A","B"],"correctIndex":0,"feedback":"...","category":"Tema 1"}]}' class="w-full mt-2 border-2 border-slate-200 rounded-xl p-3 font-mono text-xs focus:border-brand-500 focus:ring-0"></textarea>
          <div class="flex gap-2 mt-2">${btn('Importar texto', 'data-paste').replace('py-2.5 px-4', 'py-2 px-3 text-sm')}</div>
        </details>
        <p class="text-[11px] text-slate-400 mt-3">Se detectan duplicados automáticamente. Tu progreso se conserva al reimportar.</p>
      `)}

      ${qs.length ? `
      <div class="flex gap-2 flex-wrap">
        <input id="q" placeholder="🔍 Buscar…" class="flex-1 min-w-[180px] border-2 border-slate-200 rounded-xl px-4 py-2.5 text-sm font-semibold focus:border-brand-500 focus:ring-0">
        <select id="fscope" ${manyBlocks() ? '' : 'hidden'} class="border-2 border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold bg-white"><option value="ALL">🗂️ Todos los bloques</option>${blockOptions()}</select>
        <select id="ftopic" class="border-2 border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold bg-white"><option value="ALL">📚 Todos los temas</option>${topics.map(t => `<option value="${esc(t)}">${topicVisual(t)[0]} ${esc(t)}</option>`).join('')}</select>
        <select id="fcat" class="border-2 border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold bg-white"><option value="ALL">🏷️ Todas las categorías</option>${cats.map(c => `<option value="${esc(c)}">${categoryIcon(c)} ${esc(c)}</option>`).join('')}</select>
        <select id="fst" class="border-2 border-slate-200 rounded-xl px-3 py-2.5 text-sm font-semibold bg-white">
          <option value="ALL">Cualquier estado</option><option value="new">Nuevas</option><option value="learning">Aprendiendo</option><option value="weak">Débiles</option><option value="mastered">Dominadas</option><option value="due">Toca repasar</option>
        </select>
      </div>
      <div id="bankCount" class="text-xs font-semibold text-slate-500" aria-live="polite"></div>
      <div id="list" class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 items-stretch"></div>` : empty('El banco está vacío', 'Importa un JSON, créalas a mano o genera un prompt para que una IA te las escriba.', btn('🤖 Ir al generador de prompts', 'data-nav="prompt"', 'ghost'))}
    </div>`;

  const $ = s => root.querySelector(s);

  // --- importación
  const doImport = async (text, name = 'JSON') => {
    try {
      const data = JSON.parse(text);
      if (isSealed(data)) {
        const rec = await packs.addFromFile(data, name);
        toast(`«${rec.name}» cargada: introduce su contraseña`);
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
  $('#drop').ondragover = e => { e.preventDefault(); $('#drop').classList.add('border-brand-500', 'bg-brand-50'); };
  $('#drop').ondragleave = () => $('#drop').classList.remove('border-brand-500', 'bg-brand-50');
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
    if (!f.length) { list.innerHTML = `<p class="text-center text-slate-400 text-sm py-10 font-semibold">Sin resultados.</p>`; return; }
    const page = f.slice(0, visibleCount);
    list.innerHTML = page.map(q => {
      const m = mastery(q);
      const rate = q.hist.seen ? Math.round(100 * q.hist.correct / q.hist.seen) : null;
      const [topicIcon, topicBg, topicBorder] = topicVisual(q.topic), block = packs.blockOf(q.scope);
      return `
      <article class="rounded-2xl p-4 flex flex-col gap-3 min-h-[210px] shadow-sm transition hover:-translate-y-0.5 hover:shadow-md" style="background:${topicBg};border:1px solid ${topicBorder}">
        <div class="flex items-start gap-2">
          <span class="text-2xl" aria-hidden="true">${topicIcon}</span>
          <div class="min-w-0 flex-1">${manyBlocks() ? `<span class="inline-flex px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wide bg-${block.color}-100 text-${block.color}-800">${esc(block.icon)} ${esc(block.name)}</span>` : ''}<p class="text-xs font-extrabold text-slate-600 mt-1 line-clamp-2">${esc(q.topic)}</p></div>
        </div>
        <p class="font-bold text-sm leading-snug line-clamp-4 flex-1">${esc(q.enunciado)}</p>
        <div class="flex flex-wrap gap-1.5 text-[10px] font-bold">
            <span class="px-2 py-0.5 rounded-full bg-white/80 text-slate-700">${categoryIcon(q.category)} ${esc(q.category)}</span>
            <span class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">${esc(q.questionType || 'Test')}</span>
            <span class="px-2 py-0.5 rounded-full bg-${m.color}-100 text-${m.color}-700">${m.label}</span>
            ${rate !== null ? `<span class="px-2 py-0.5 rounded-full bg-slate-50 text-slate-500">${rate}% · ${q.hist.seen} intentos</span>` : ''}
            <span class="px-2 py-0.5 rounded-full bg-white/70 text-slate-500">Repaso ${relTime(q.srs.dueAt)}</span>
        </div>
        <div class="flex justify-end gap-1 border-t border-slate-900/10 pt-2">
          <button data-edit="${esc(q.id)}" class="w-8 h-8 rounded-lg hover:bg-white/80 grid place-items-center" title="Editar" aria-label="Editar pregunta">✎</button>
          <button data-del="${esc(q.id)}" class="w-8 h-8 rounded-lg hover:bg-rose-50 text-rose-500 grid place-items-center" title="Eliminar" aria-label="Eliminar pregunta">🗑</button>
        </div>
      </article>`;
    }).join('') + (visibleCount < f.length ? `<div class="pt-3 text-center md:col-span-2 xl:col-span-3"><button data-more class="bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-xl px-6 py-3">Cargar ${Math.min(PAGE_SIZE, f.length-visibleCount)} más</button></div>` : '');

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
  const el = h(`<div class="fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-sm overflow-y-auto p-0 md:p-6"></div>`);
  const render = () => {
    el.innerHTML = `
      <div class="bg-white w-full md:max-w-2xl md:mx-auto rounded-t-2xl md:rounded-2xl min-h-full md:min-h-0 p-6 fade-in">
        <div class="flex justify-between items-center mb-5">
          <h2 class="text-xl font-extrabold">${isNew ? 'Nueva pregunta' : 'Editar pregunta'}</h2>
          <button data-close class="w-9 h-9 rounded-lg hover:bg-slate-100 text-xl">✕</button>
        </div>

        <label class="block text-xs font-bold uppercase text-slate-500 mb-1.5">Enunciado *</label>
        <textarea id="e" rows="3" class="w-full border-2 border-slate-200 rounded-xl p-3 focus:border-brand-500 focus:ring-0">${esc(q.enunciado)}</textarea>

        <label class="block text-xs font-bold uppercase text-slate-500 mt-4 mb-1.5">Opciones * <span class="normal-case font-normal text-slate-400">(marca la correcta)</span></label>
        <div id="opts" class="space-y-2">
          ${q.options.map((o, i) => `
            <div class="flex gap-2 items-center">
              <input type="radio" name="ok" ${i === q.correctIndex ? 'checked' : ''} data-ok="${i}" class="w-5 h-5 accent-emerald-600 shrink-0">
              <input value="${esc(o)}" data-opt="${i}" placeholder="Opción ${String.fromCharCode(65 + i)}" class="flex-1 border-2 border-slate-200 rounded-xl px-3 py-2.5 focus:border-brand-500 focus:ring-0">
              ${q.options.length > 2 ? `<button data-rm="${i}" class="w-9 h-9 rounded-lg text-rose-500 hover:bg-rose-50 shrink-0">✕</button>` : ''}
            </div>`).join('')}
        </div>
        ${q.options.length < 8 ? `<button data-add class="text-xs font-bold text-brand-600 mt-2 hover:underline">＋ Añadir opción</button>` : ''}

        <label class="block text-xs font-bold uppercase text-slate-500 mt-4 mb-1.5">Explicación <span class="normal-case font-normal text-slate-400">(el porqué — clave para aprender)</span></label>
        <textarea id="f" rows="3" class="w-full border-2 border-slate-200 rounded-xl p-3 focus:border-brand-500 focus:ring-0">${esc(q.feedback)}</textarea>

        <div class="grid grid-cols-2 gap-3 mt-4">
          <div ${manyBlocks() ? '' : 'hidden'}>
            <label class="block text-xs font-bold uppercase text-slate-500 mb-1.5">Bloque</label>
            <select id="b" class="w-full border-2 border-slate-200 rounded-xl px-3 py-2.5 bg-white">${blockOptions(q.scope)}</select>
          </div>
          <div>
            <label class="block text-xs font-bold uppercase text-slate-500 mb-1.5">Tema</label>
            <input id="t" value="${esc(q.topic)}" class="w-full border-2 border-slate-200 rounded-xl px-3 py-2.5 focus:border-brand-500 focus:ring-0">
          </div>
          <div>
            <label class="block text-xs font-bold uppercase text-slate-500 mb-1.5">Categoría</label>
            <input id="c" value="${esc(q.category)}" class="w-full border-2 border-slate-200 rounded-xl px-3 py-2.5 focus:border-brand-500 focus:ring-0">
          </div>
          <div>
            <label class="block text-xs font-bold uppercase text-slate-500 mb-1.5">Dificultad</label>
            <select id="d" class="w-full border-2 border-slate-200 rounded-xl px-3 py-2.5 bg-white">
              ${[1, 2, 3].map(n => `<option value="${n}" ${q.difficulty === n ? 'selected' : ''}>${['Fácil', 'Media', 'Difícil'][n - 1]}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="flex gap-3 mt-7">
          ${btn('Cancelar', 'data-close', 'ghost').replace('py-2.5', 'py-3 flex-1')}
          ${btn('Guardar', 'data-save').replace('py-2.5', 'py-3 flex-1')}
        </div>
      </div>`;

    el.querySelectorAll('[data-close]').forEach(b => b.onclick = () => el.remove());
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
      await db.put('questions', { ...norm, id: q.id, packId: packs.active().id, srs: q.srs, hist: q.hist });
      toast(isNew ? 'Pregunta creada' : 'Cambios guardados');
      el.remove(); ctx.go('bank');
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
  document.body.appendChild(el);
}

// ---------------------------------------------------------------- EXPORT
async function exportDialog(ctx) {
  const pack = packs.active(), own = await ownQuestions();
  const date = new Date().toISOString().slice(0, 10);

  const el = h(`
    <div class="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-4">
      <div class="bg-white w-full md:max-w-md rounded-t-2xl md:rounded-2xl p-6 fade-in">
        <h2 class="text-xl font-extrabold mb-1">Exportar</h2>
        <p class="text-slate-500 text-sm mb-5">${esc(pack.icon)} ${esc(pack.name)}: guarda una copia o llévala a otro dispositivo.</p>
        <div class="flex flex-col gap-2">
          ${btn('💾 Copia de progreso (y preguntas propias)', 'data-full').replace('py-2.5', 'py-3 text-left')}
          ${btn(`📄 Solo mis preguntas (${own.length})`, `data-only ${own.length ? '' : 'disabled'}`, 'ghost').replace('py-2.5', 'py-3 text-left')}
          ${btn('📋 Copiar mis preguntas', `data-clip ${own.length ? '' : 'disabled'}`, 'ghost').replace('py-2.5', 'py-3 text-left')}
          ${btn('🗑️ Reiniciar esta disciplina', 'data-wipe', 'danger').replace('py-2.5', 'py-3 text-left')}
          ${btn('Cerrar', 'data-close', 'ghost').replace('py-2.5', 'py-3')}
        </div>
      </div>
    </div>`);
  const only = () => JSON.stringify({ questions: own }, null, 2);

  el.querySelector('[data-full]').onclick = async () => { download(`quiz-${pack.id}-progreso-${date}.json`, JSON.stringify(await buildBackup(), null, 2)); el.remove(); };
  el.querySelector('[data-only]').onclick = () => { download(`preguntas-${pack.id}-${date}.json`, only()); el.remove(); };
  el.querySelector('[data-clip]').onclick = () => { copy(only()); el.remove(); };
  el.querySelector('[data-wipe]').onclick = async () => {
    el.remove();
    if (await confirmDialog(`¿Reiniciar ${pack.name}?`, 'Se borran tu progreso, tu historial y las preguntas que hayas añadido a esta disciplina. Exporta antes si quieres conservarlos.', 'Reiniciar')) {
      await db.resetPack(pack.id, resetProgress, true);
      toast('Disciplina reiniciada'); ctx.go('home');
    }
  };
  el.querySelector('[data-close]').onclick = () => el.remove();
  el.onclick = e => { if (e.target === el) el.remove(); };
  document.body.appendChild(el);
}

// ---------------------------------------------------------------- STATS
export async function stats(root) {
  const qs = await packs.questions();
  const attempts = await packs.attempts();
  const sessions = await packs.sessions();
  if (!attempts.length) { root.innerHTML = empty('Aún sin datos', 'Completa una sesión de estudio y aquí verás tu evolución.', btn('Estudiar ahora', 'data-nav="study"')); return; }

  const s = summarize(qs, attempts);
  const series = dailySeries(attempts, 14);
  const streak = streakDays(attempts);
  const cats = Object.entries(s.byCategory).sort((a, b) => (a[1].rate ?? 101) - (b[1].rate ?? 101));
  const worst = cats.filter(([, c]) => c.rate !== null && c.rate < 70);
  const rateOf = a => a.length ? Math.round(100*a.filter(x=>x.correct).length/a.length) : 0;
  const exams = sessions.filter(x=>x.mode==='exam').sort((a,b)=>b.at-a.at).slice(0,10);
  const mistakeCount = qs.filter(q=>(q.mistakeDebt??0)>0).length;
  const avgSeconds = attempts.filter(a=>a.elapsedMs).length ? Math.round(attempts.filter(a=>a.elapsedMs).reduce((n,a)=>n+a.elapsedMs,0)/attempts.filter(a=>a.elapsedMs).length/1000) : 0;
  const qById = new Map(qs.map(q=>[q.id,q]));
  const byType = Object.entries(attempts.reduce((acc,a)=>{const t=a.questionType||qById.get(a.questionId)?.questionType||'Sin clasificar';const x=(acc[t]??={total:0,correct:0});x.total++;if(a.correct)x.correct++;return acc;},{})).sort((a,b)=>(a[1].correct/a[1].total)-(b[1].correct/b[1].total));
  const rateColor = rate => rate === null ? 'slate' : rate >= 80 ? 'emerald' : rate >= 60 ? 'amber' : 'rose';
  const rateText = rate => rate === null ? 'text-slate-400' : rate >= 80 ? 'text-emerald-700' : rate >= 60 ? 'text-amber-700' : 'text-rose-600';
  const topicGroups = new Map();
  cats.forEach(row => {
    const topic = row[1].topic;
    if (!topicGroups.has(topic)) topicGroups.set(topic, []);
    topicGroups.get(topic).push(row);
  });
  const topicsForScope = scope => [...topicGroups.entries()].filter(([,rows]) => rows[0][1].scope === scope).map(([topic]) => topic).sort((a,b) => a.localeCompare(b, 'es'));
  const progressPrefs = await packs.getPref('progressPrefs', { scope:'', topic:'' });
  let progressScope = packs.blocks().some(b => b.id === progressPrefs.scope) ? progressPrefs.scope : packs.blocks()[0].id;
  let progressTopics = topicsForScope(progressScope);
  let progressTopic = progressTopics.includes(progressPrefs.topic) ? progressPrefs.topic : progressTopics[0];
  const topicPanel = topic => {
    const rows = [...(topicGroups.get(topic) || [])].sort(([,a],[,b]) => a.category.localeCompare(b.category, 'es'));
    if (!rows.length) return '';
    const [icon, bg, border] = topicVisual(topic);
    const summary = rows.reduce((acc, [,c]) => ({ total:acc.total+c.total, seen:acc.seen+c.seen, correct:acc.correct+c.correct }), { total:0, seen:0, correct:0 });
    const topicRate = summary.seen ? Math.round(100 * summary.correct / summary.seen) : null;
    return `<details data-topic-progress class="group rounded-2xl overflow-hidden shadow-sm" style="background:${bg};border:1px solid ${border}">
      <summary class="list-none cursor-pointer select-none p-4 flex items-center gap-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-inset">
        <span class="text-3xl shrink-0" aria-hidden="true">${icon}</span>
        <span class="flex-1 min-w-0"><span class="block font-extrabold text-slate-800">${esc(topic)}</span><span class="block text-xs font-semibold text-slate-500 mt-0.5">${rows.length} subtemas · ${summary.total} preguntas · ${summary.seen} ${summary.seen === 1 ? 'respuesta' : 'respuestas'}</span></span>
        <span class="text-right shrink-0"><span class="block font-black tabular-nums ${rateText(topicRate)}">${topicRate === null ? '—' : topicRate + '%'}</span><span class="block text-[10px] text-slate-500">global</span></span>
        <span class="text-slate-500 transition-transform group-open:rotate-180" aria-hidden="true">⌄</span>
      </summary>
      <div class="px-4 pb-4">
        ${bar(topicRate ?? 0, rateColor(topicRate))}
        <h5 class="font-extrabold text-xs uppercase tracking-wide text-slate-600 mt-4 mb-2">Subtemas</h5>
        <div class="rounded-xl bg-white/75 border border-white overflow-hidden">
          ${rows.map(([,c]) => `<div class="p-3 border-b border-slate-200/70 last:border-0"><div class="flex justify-between gap-3 text-xs font-bold mb-1.5"><span class="text-slate-700">${categoryIcon(c.category)} ${esc(c.category)}</span><span class="tabular-nums shrink-0 ${rateText(c.rate)}">${c.rate === null ? 'sin datos' : c.rate + '%'} · ${c.total} preg.</span></div>${bar(c.rate ?? 0, rateColor(c.rate))}</div>`).join('')}
        </div>
      </div>
    </details>`;
  };

  root.innerHTML = `
    <div class="fade-in space-y-4">
      <h1 class="text-2xl font-extrabold">Tu progreso</h1>

      <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
        ${stat(s.answered, 'Respuestas', 'slate')}
        ${stat(`${s.rate}%`, 'Tasa acierto', 'emerald')}
        ${stat(`${streak}d`, 'Racha', 'amber')}
        ${stat(sessions.length, 'Sesiones', 'brand'.replace('brand', 'slate'))}
      </div>
      <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
        ${manyBlocks() ? packs.blocks().map(b => stat(`${rateOf(attempts.filter(a => a.scope === b.id))}%`, `${b.icon} ${b.name}`, b.color)).join('') : ''}
        ${stat(mistakeCount,'Fallos pendientes','rose')}${stat(`${avgSeconds}s`,'Tiempo/pregunta','slate')}
      </div>

      ${card(`
        <h3 class="font-extrabold mb-1">Actividad (14 días)</h3>
        <p class="text-xs text-slate-400 mb-3"><span class="text-emerald-500 font-bold">■</span> aciertos · <span class="text-rose-400 font-bold">■</span> fallos</p>
        ${barChart(series)}`)}

      ${worst.length ? `
      <div class="bg-amber-50 border border-amber-200 rounded-2xl p-5">
        <h3 class="font-extrabold text-amber-900 mb-1">💡 Dónde centrarte</h3>
        <p class="text-sm text-amber-800">Tu punto más flojo es <b>${esc(worst[0][1].topic)} · ${esc(worst[0][1].category)}</b> (${worst[0][1].rate}% de acierto).</p>
      </div>` : ''}

      ${card(`<h3 class="font-extrabold mb-1">Progreso por tema</h3><p class="text-xs text-slate-500 mb-4">Selecciona un tema y amplíalo para consultar el progreso de sus subtemas.</p>
        <div class="grid md:grid-cols-2 gap-3 mb-4">
          <label ${manyBlocks() ? '' : 'hidden'} class="text-xs font-bold text-slate-600">Bloque<select id="progressScope" class="block w-full mt-1.5 border-2 border-slate-200 rounded-xl px-3 py-2.5 bg-white font-semibold">${blockOptions(progressScope)}</select></label>
          <label class="text-xs font-bold text-slate-600">Tema<select id="progressTopic" class="block w-full mt-1.5 border-2 border-slate-200 rounded-xl px-3 py-2.5 bg-white font-semibold">${progressTopics.map(topic => `<option value="${esc(topic)}" ${topic===progressTopic?'selected':''}>${topicVisual(topic)[0]} ${esc(topic)}</option>`).join('')}</select></label>
        </div>
        <div id="progressTopicPanel">${topicPanel(progressTopic)}</div>`)}

      ${card(`
        <h3 class="font-extrabold mb-4">Estado de tus preguntas</h3>
        ${masteryBars(s)}
        <p class="text-xs text-slate-400 mt-3">Una pregunta se considera <b>dominada</b> tras 3 aciertos seguidos con ≥80% de acierto histórico.</p>`)}
      ${byType.length?card(`<h3 class="font-extrabold mb-4">Rendimiento por tipo de pregunta</h3><div class="space-y-3">${byType.map(([name,x])=>{const r=Math.round(100*x.correct/x.total);return `<div><div class="flex justify-between text-xs font-bold mb-1"><span>${esc(name)}</span><span>${r}% · ${x.total}</span></div>${bar(r,r>=80?'emerald':r>=60?'amber':'rose')}</div>`;}).join('')}</div>`):''}
      ${exams.length?card(`<h3 class="font-extrabold mb-1">Últimos simulacros</h3><p class="text-xs text-slate-500 mb-4">Las respuestas en blanco no penalizan.</p><div class="space-y-2">${exams.map(x=>{const incorrect=x.incorrect??Math.max(0,(x.answered??x.total)-x.correct);const grade=x.grade??Math.max(0,(x.correct-incorrect/3)*10/x.total);return `<div class="flex justify-between border-b pb-2 text-sm"><span>${new Date(x.at).toLocaleDateString('es')} · ${esc(x.examType||'simulacro')}</span><b>${grade.toFixed(2)}/10 · ${x.correct}✓ ${incorrect}✕</b></div>`;}).join('')}</div>`):''}
    </div>`;
  const progressScopeEl = root.querySelector('#progressScope');
  const progressTopicEl = root.querySelector('#progressTopic');
  const progressPanelEl = root.querySelector('#progressTopicPanel');
  const saveProgressPrefs = () => packs.setPref('progressPrefs', { scope:progressScope, topic:progressTopic });
  const renderProgressTopic = () => { progressPanelEl.innerHTML = topicPanel(progressTopic); saveProgressPrefs(); };
  progressScopeEl.onchange = () => {
    progressScope = progressScopeEl.value;
    progressTopics = topicsForScope(progressScope);
    progressTopic = progressTopics[0];
    progressTopicEl.innerHTML = progressTopics.map(topic => `<option value="${esc(topic)}">${topicVisual(topic)[0]} ${esc(topic)}</option>`).join('');
    progressTopicEl.value = progressTopic;
    renderProgressTopic();
  };
  progressTopicEl.onchange = () => { progressTopic = progressTopicEl.value; renderProgressTopic(); };
}

// ---------------------------------------------------------------- PROMPT GENERATOR
export async function prompt(root) {
  const cfg = await db.getMeta('promptCfg', { topic: '', n: 20, level: 'Intermedio', opts: 4, lang: 'Español', style: 'Aplicación práctica', source: '' });

  root.innerHTML = `
    <div class="fade-in max-w-3xl mx-auto space-y-4">
      <div>
        <h1 class="text-2xl font-extrabold">Generador de prompts para IA</h1>
        <p class="text-slate-500 text-sm mt-1">Rellena el formulario, copia el prompt y pégalo en ChatGPT, Claude o Gemini. Te devolverá un JSON que puedes importar directamente en el <b>Banco</b>.</p>
      </div>

      ${card(`
        <label class="block text-xs font-bold uppercase text-slate-500 mb-1.5">Tema / asignatura *</label>
        <input id="topic" value="${esc(cfg.topic)}" placeholder="p. ej. Constitución Española, Título II" class="w-full border-2 border-slate-200 rounded-xl px-4 py-3 focus:border-brand-500 focus:ring-0">

        <label class="block text-xs font-bold uppercase text-slate-500 mt-4 mb-1.5">Material de origen <span class="normal-case font-normal text-slate-400">(opcional: pega tus apuntes y la IA solo usará eso)</span></label>
        <textarea id="source" rows="4" placeholder="Pega aquí tus apuntes, temario o resumen…" class="w-full border-2 border-slate-200 rounded-xl p-3 text-sm focus:border-brand-500 focus:ring-0">${esc(cfg.source)}</textarea>

        <div class="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
          <div><label class="block text-xs font-bold uppercase text-slate-500 mb-1.5">Nº preguntas</label>
            <input id="n" type="number" min="5" max="100" value="${cfg.n}" class="w-full border-2 border-slate-200 rounded-xl px-3 py-2.5"></div>
          <div><label class="block text-xs font-bold uppercase text-slate-500 mb-1.5">Opciones</label>
            <select id="opts" class="w-full border-2 border-slate-200 rounded-xl px-3 py-2.5 bg-white">${[3, 4, 5].map(n => `<option ${cfg.opts === n ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
          <div><label class="block text-xs font-bold uppercase text-slate-500 mb-1.5">Nivel</label>
            <select id="level" class="w-full border-2 border-slate-200 rounded-xl px-3 py-2.5 bg-white">${['Básico', 'Intermedio', 'Avanzado', 'Oposición/Certificación'].map(l => `<option ${cfg.level === l ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div><label class="block text-xs font-bold uppercase text-slate-500 mb-1.5">Idioma</label>
            <select id="lang" class="w-full border-2 border-slate-200 rounded-xl px-3 py-2.5 bg-white">${['Español', 'English', 'Català', 'Français'].map(l => `<option ${cfg.lang === l ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        </div>

        <label class="block text-xs font-bold uppercase text-slate-500 mt-4 mb-1.5">Enfoque cognitivo</label>
        <select id="style" class="w-full border-2 border-slate-200 rounded-xl px-3 py-2.5 bg-white">
          ${['Memorización de datos', 'Comprensión de conceptos', 'Aplicación práctica', 'Análisis y casos', 'Mixto (recomendado)'].map(l => `<option ${cfg.style === l ? 'selected' : ''}>${l}</option>`).join('')}
        </select>

        <div class="flex gap-2 mt-6">
          ${btn('📋 Copiar prompt', 'data-copy').replace('py-2.5', 'py-3 flex-1')}
          ${btn('⬇️ Descargar .txt', 'data-dl', 'ghost').replace('py-2.5', 'py-3')}
        </div>
      `)}

      ${card(`
        <div class="flex items-center justify-between mb-3">
          <h3 class="font-extrabold">Vista previa del prompt</h3>
          <span class="text-[10px] font-bold text-slate-400" id="chars"></span>
        </div>
        <pre id="out" class="bg-slate-900 text-slate-100 rounded-xl p-4 text-[11px] leading-relaxed overflow-x-auto whitespace-pre-wrap font-mono max-h-96 overflow-y-auto"></pre>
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
        <h1 class="text-2xl font-extrabold">¿Qué es esto y cómo se usa?</h1>
        <p class="text-slate-500 text-sm mt-1">Explicado sin tecnicismos. Léelo una vez y ya lo sabrás todo.</p>
      </div>

      ${section('🎓', 'En una frase', `
        <p>QuizMaster es una app para <b>preparar exámenes tipo test de cualquier disciplina</b>. Incluye bancos clasificados, simulacros, explicación de fallos y repaso inteligente.</p>`)}

      ${section('📚', 'Disciplinas y contraseñas', `
        <p>Cada disciplina es un paquete de preguntas independiente, con su propio progreso. Pulsa el nombre de la disciplina (arriba) para cambiar de una a otra.</p>
        <ul class="list-disc ml-5 mt-2 space-y-1">
          <li>La <b>contraseña</b> se pide una sola vez por dispositivo. La primera vez hace falta conexión; después funciona sin internet.</li>
          <li>Si te piden de nuevo la contraseña, es que ha cambiado: solicita la nueva. <b>Tu progreso se conserva.</b></li>
          <li>En <b>Mis preguntas</b> puedes crear o importar las tuyas sin contraseña.</li>
        </ul>`)}

      ${section('🧠', 'El truco: la repetición espaciada', `
        <p>Nuestro cerebro olvida rápido lo que solo lee una vez. La ciencia dice que lo mejor es <b>repasar justo antes de olvidarlo</b>.</p>
        <p class="mt-2">La app lleva esa cuenta por ti:</p>
        <ul class="list-disc ml-5 mt-2 space-y-1">
          <li>Si <b>fallas</b> una pregunta, te la vuelve a sacar en minutos.</li>
          <li>Si <b>aciertas dudando</b>, te la saca en pocos días.</li>
          <li>Si la <b>tienes dominada</b>, la espacia semanas.</li>
        </ul>
        <p class="mt-2">Por eso, cuando aciertas, te pregunta si dudaste o lo tenías claro: esa respuesta afina el calendario. Sé sincero contigo mismo, es lo que hace que funcione.</p>`)}

      ${section('🗂️', 'Las pantallas', `
        <dl class="space-y-3">
          <div><dt class="font-bold">Inicio</dt><dd class="text-slate-600">Tu resumen del día: qué toca repasar y accesos rápidos.</dd></div>
          <div><dt class="font-bold">Estudiar</dt><dd class="text-slate-600">Eliges categoría, cuántas preguntas y el modo:
            <ul class="list-disc ml-5 mt-1">
              <li><b>Práctica</b>: te corrige al instante y te explica. Para aprender.</li>
              <li><b>Examen</b>: no te dice nada hasta el final. Cada disciplina define cuánto restan los fallos; las respuestas en blanco no penalizan.</li>
              <li><b>Repaso inteligente</b>: solo lo que hoy toca según tu memoria.</li>
              <li><b>Puntos débiles</b>: solo lo que sueles fallar.</li>
            </ul>
          </dd></div>
          <div><dt class="font-bold">Banco</dt><dd class="text-slate-600">Tu almacén de preguntas. Aquí importas, creas, buscas, editas, borras y exportas.</dd></div>
          <div><dt class="font-bold">Progreso</dt><dd class="text-slate-600">Tu tasa de acierto, tu racha de días y en qué temas cojeas.</dd></div>
          <div><dt class="font-bold">Generador IA</dt><dd class="text-slate-600">Fabrica el texto que debes pegarle a una IA para que te escriba las preguntas con el formato exacto.</dd></div>
        </dl>`)}

      ${section('🤖', 'Cómo conseguir preguntas sin escribirlas', `
        <ol class="list-decimal ml-5 space-y-1">
          <li>Ve a <b>Generador IA</b> y escribe tu tema (y pega tus apuntes si los tienes).</li>
          <li>Pulsa <b>Copiar prompt</b>.</li>
          <li>Pégalo en ChatGPT, Claude o Gemini.</li>
          <li>Copia el bloque JSON que te devuelva.</li>
          <li>Ve a <b>Banco → Pegar JSON manualmente</b>, pégalo e importa.</li>
        </ol>
        <p class="mt-2 text-slate-500 text-sm">Si la IA se equivoca de formato, la app te avisará y te dirá cuántas preguntas ha descartado.</p>`)}

      ${section('💾', '¿Dónde se guardan mis datos?', `
        <p><b>En tu propio dispositivo</b>, en la memoria del navegador. No hay servidores, no hay cuentas y nadie más ve tus datos.</p>
        <p class="mt-2">Consecuencias prácticas:</p>
        <ul class="list-disc ml-5 mt-1 space-y-1">
          <li>Todo funciona <b>sin internet</b>.</li>
          <li>El progreso <b>no viaja solo</b> de tu móvil al ordenador. Para pasarlo: <b>Banco → Exportar → Copia de progreso</b>, desbloquea la misma disciplina en el otro dispositivo e importa allí el archivo. Se hace una copia por disciplina.</li>
          <li>Si borras los datos de navegación o desinstalas, se pierden. <b>Exporta de vez en cuando.</b></li>
        </ul>
        ${mb ? `<p class="mt-3 text-xs text-slate-400">Ahora mismo ocupas <b>${mb} MB</b> de ${(u.quota / 1073741824).toFixed(1)} GB disponibles.</p>` : ''}`)}

      ${section('📱', 'Instalarla como app en el móvil', `
        <p><b>Android / Chrome:</b> pulsa el botón <b>⤓ Instalar</b> de arriba, o el menú ⋮ → «Añadir a pantalla de inicio».</p>
        <p class="mt-2"><b>iPhone / Safari:</b> pulsa el botón Compartir <b>􀈂</b> → «Añadir a pantalla de inicio».</p>
        <p class="mt-2">Aparecerá un icono como cualquier otra app, se abrirá a pantalla completa y funcionará sin conexión.</p>`)}

      ${section('⌨️', 'Atajos (ordenador)', `
        <div class="grid grid-cols-2 gap-2 text-sm">
          <div><kbd class="px-2 py-1 bg-slate-100 rounded font-mono text-xs">A</kbd>–<kbd class="px-2 py-1 bg-slate-100 rounded font-mono text-xs">D</kbd> Elegir respuesta</div>
          <div><kbd class="px-2 py-1 bg-slate-100 rounded font-mono text-xs">Enter</kbd> Siguiente pregunta</div>
          <div><kbd class="px-2 py-1 bg-slate-100 rounded font-mono text-xs">2</kbd> «Dudé»</div>
          <div><kbd class="px-2 py-1 bg-slate-100 rounded font-mono text-xs">3</kbd> «Lo sabía»</div>
        </div>`)}

      ${section('📋', 'El formato de las preguntas (por si lo escribes a mano)', `
        <pre class="bg-slate-900 text-slate-100 rounded-xl p-4 text-[11px] overflow-x-auto font-mono">{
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
        <p class="mt-2 text-sm text-slate-600">Lo único delicado: <code class="bg-slate-100 px-1 rounded">correctIndex</code> <b>empieza a contar en 0</b>. Si la correcta es la segunda opción, el valor es <code class="bg-slate-100 px-1 rounded">1</code>.</p>
        <p class="mt-1 text-sm text-slate-500">Solo <code>enunciado</code>, <code>options</code> y <code>correctIndex</code> son obligatorios.</p>`)}

      ${section('🧯', 'Problemas típicos', `
        <dl class="space-y-2 text-sm">
          <div><dt class="font-bold">«Error en el JSON»</dt><dd class="text-slate-600">La IA añadió texto o comillas raras. Asegúrate de copiar solo desde <code>{</code> hasta el <code>}</code> final.</dd></div>
          <div><dt class="font-bold">«X inválidas»</dt><dd class="text-slate-600">Esas preguntas no tenían enunciado, tenían menos de 2 opciones o un <code>correctIndex</code> fuera de rango. Las demás sí se importaron.</dd></div>
          <div><dt class="font-bold">Reimporté y perdí el progreso</dt><dd class="text-slate-600">No: si la pregunta ya existía, la app conserva su historial y solo actualiza el texto.</dd></div>
        </dl>`)}
    </div>`;
}

const section = (icon, title, body) => card(`
  <h2 class="font-extrabold text-lg flex items-center gap-2 mb-3"><span>${icon}</span>${esc(title)}</h2>
  <div class="text-slate-700 text-sm leading-relaxed">${body}</div>`);
