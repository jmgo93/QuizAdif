// Pantalla IA: entender preguntas con ayuda de una IA o generar preguntas nuevas.
import * as db from './db.js';
import * as packs from './packs.js';
import { failedQuestions, examHistory } from './analytics.js';
import { MODES, buildStudyPrompt, parseExplanations } from './ai-study.js';
import { btn, card, copy, download, esc, toast } from './ui.js';
import { prompt } from './views.js';

let tab = 'estudiar';

export async function aiView(root, ctx) {
  if (ctx.params.source) tab = 'estudiar';
  if (!packs.active()) tab = 'generar';
  const tabs = [['estudiar', '🧠 Entender preguntas'], ['generar', '✨ Generar preguntas']];
  root.innerHTML = `<div class="max-w-3xl mx-auto"><div class="flex gap-2 mb-4" role="tablist">${tabs.map(([id, l]) => `<button role="tab" data-tab="${id}" aria-selected="${tab === id}" ${id === 'estudiar' && !packs.active() ? 'disabled' : ''} class="flex-1 rounded-xl px-3 py-2.5 text-sm font-bold border-2 disabled:opacity-40 ${tab === id ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-slate-200 bg-white text-slate-600'}">${l}</button>`).join('')}</div><div id="aiBody"></div></div>`;
  root.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; ctx.params = {}; aiView(root, ctx); });
  const body = root.querySelector('#aiBody');
  return tab === 'generar' ? prompt(body) : studyTab(body, ctx);
}

async function studyTab(root, ctx) {
  const pack = packs.active();
  const [questions, everything, attempts, sessions] = await Promise.all([packs.questions(), packs.allQuestions(), packs.attempts(), packs.sessions()]);
  const failed = failedQuestions(everything, attempts), wrongOf = new Map(failed.map(f => [f.q.id, f]));
  const plain = (list) => list.map(q => wrongOf.get(q.id) ?? { q });
  const doubted = new Set(); // aciertos con duda en el último intento
  for (const a of [...attempts].sort((x, y) => x.at - y.at)) a.correct && a.grade === 1 ? doubted.add(a.questionId) : doubted.delete(a.questionId);
  const byId = new Map(everything.map(q => [q.id, q]));
  const sources = [
    ['pendientes', 'Fallos pendientes', failed.filter(f => f.q.mistakeDebt > 0)],
    ['repetidas', 'Falladas dos o más veces', failed.filter(f => f.times > 1)],
    ['falladas', 'Todas las falladas alguna vez', failed],
    ['dudadas', 'Acertadas con dudas', plain(everything.filter(q => doubted.has(q.id)))],
    ['marcadas', 'Marcadas', plain(everything.filter(q => q.bookmarked))],
    ['discrepan', 'La IA encontró una discrepancia', plain(everything.filter(q => q.aiNote?.verdict === 'discrepa'))],
    ['sinexplicar', 'Sin explicación', plain(questions.filter(q => !q.feedback && !q.aiNote))],
    ['todas', 'Todas las preguntas', plain(questions)],
    ...examHistory(sessions).reverse().slice(0, 15).map(e => [`examen:${e.id}`, `Fallos de «${e.name}» · ${new Date(e.at).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' })}`,
      (e.log ?? []).filter(l => !l.correct && byId.has(l.questionId)).map(l => ({ q: byId.get(l.questionId), selected: l.selectedIndex, times: 1 }))]),
  ];
  const saved = await packs.getPref('aiPrefs', {});
  const has = (id) => sources.some(s => s[0] === id && s[2].length);
  const cfg = { mode: saved.mode in MODES ? saved.mode : 'explicar', n: saved.n ?? 15, withAnswers: saved.withAnswers ?? true, topic: 'ALL',
    source: ctx.params.source && sources.some(s => s[0] === ctx.params.source) ? ctx.params.source : ['pendientes', 'falladas', 'todas'].find(has) ?? 'todas' };
  const select = 'w-full border-2 border-slate-200 rounded-xl px-3 py-2.5 bg-white font-semibold', label = 'block text-xs font-bold text-slate-600 mb-1.5';

  root.innerHTML = `
    <div class="space-y-4">
      <div><h1 class="text-2xl font-extrabold">Entiende tus errores con IA</h1><p class="text-slate-500 text-sm mt-1">Prepara un texto con las preguntas y tus respuestas para que ChatGPT, Claude, Gemini o NotebookLM te expliquen el porqué usando <b>tu</b> teoría.</p></div>
      ${card(`
        <label class="${label}" for="aiSource">1. Qué preguntas</label>
        <select id="aiSource" class="${select}">${sources.map(([id, name, l]) => `<option value="${esc(id)}" ${id === cfg.source ? 'selected' : ''} ${l.length ? '' : 'disabled'}>${esc(name)} (${l.length})</option>`).join('')}</select>
        <div class="grid sm:grid-cols-2 gap-3 mt-3">
          <div><label class="${label}" for="aiTopic">Subtema</label><select id="aiTopic" class="${select}"></select></div>
          <div><label class="${label}" for="aiN">Máximo de preguntas</label><select id="aiN" class="${select}">${[5, 10, 15, 25, 50].map(n => `<option ${n === cfg.n ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
        </div>
        <fieldset class="mt-5"><legend class="${label}">2. Qué quieres que haga la IA</legend><div class="space-y-2">${Object.entries(MODES).map(([id, m]) => `<label class="flex gap-3 items-start border-2 border-slate-200 rounded-xl p-3 cursor-pointer has-[:checked]:border-brand-500"><input type="radio" name="aiMode" value="${id}" ${id === cfg.mode ? 'checked' : ''} class="mt-1 accent-indigo-600"><span><b class="text-sm">${m.name}</b><span class="block text-xs text-slate-500">${m.desc}</span></span></label>`).join('')}</div></fieldset>
        <label class="flex items-center gap-3 mt-4 text-sm font-semibold cursor-pointer"><input id="aiMine" type="checkbox" ${cfg.withAnswers ? 'checked' : ''} class="w-5 h-5 accent-indigo-600">Incluir mis respuestas equivocadas</label>
        <p id="aiCount" class="mt-4 text-sm font-semibold" aria-live="polite"></p>
        <div class="flex flex-wrap gap-2 mt-3">${btn('📋 Copiar para la IA', 'data-copy').replace('px-4', 'px-4 flex-1')}${btn('⬇️ Descargar .md', 'data-dl', 'ghost')}</div>
        <ol class="list-decimal ml-5 mt-4 text-sm text-slate-600 space-y-1"><li>Abre tu IA y <b>adjunta la teoría</b> (PDF o apuntes) de estos subtemas.</li><li>Pega el texto copiado o adjunta el archivo descargado.</li><li>Pregunta lo que no entiendas y comprueba las citas en el documento original: la IA puede equivocarse.</li></ol>
        <details class="mt-4"><summary class="text-xs font-bold text-brand-600 cursor-pointer">Ver el texto</summary><pre id="aiOut" class="mt-2 bg-slate-900 text-slate-100 rounded-xl p-4 text-[11px] whitespace-pre-wrap max-h-80 overflow-y-auto"></pre></details>`)}
      ${card(`<h2 class="font-extrabold">3. Guarda las explicaciones en la app</h2><p class="text-sm text-slate-500 mt-1 mb-3">Si elegiste «${MODES.comprobar.name}», pega aquí la respuesta. Verás cada explicación al corregir la pregunta.</p>
        <textarea id="aiPaste" rows="4" aria-label="Respuesta de la IA" placeholder='{"explicaciones": [...]}' class="w-full border-2 border-slate-200 rounded-xl p-3 font-mono text-xs"></textarea>
        <div class="mt-2">${btn('Guardar explicaciones', 'data-save', 'ghost')}</div>`)}
    </div>`;

  const $ = (s) => root.querySelector(s);
  let items = [];
  const refresh = (sourceChanged) => {
    const list = sources.find(s => s[0] === cfg.source)?.[2] ?? [];
    if (sourceChanged) {
      const count = list.reduce((m, x) => m.set(x.q.topic, (m.get(x.q.topic) ?? 0) + 1), new Map());
      if (!count.has(cfg.topic)) cfg.topic = 'ALL';
      $('#aiTopic').innerHTML = `<option value="ALL">Todos (${list.length})</option>${[...count].sort(([a], [b]) => a.localeCompare(b, 'es')).map(([t, n]) => `<option value="${esc(t)}">${esc(t)} (${n})</option>`).join('')}`;
      $('#aiTopic').value = cfg.topic;
    }
    const match = list.filter(x => cfg.topic === 'ALL' || x.q.topic === cfg.topic);
    items = match.slice(0, cfg.n);
    $('#aiOut').textContent = items.length ? text() : '';
    $('#aiCount').textContent = items.length ? `Se incluirán ${items.length} de ${match.length} preguntas.${match.length > items.length ? ' Con tandas cortas la IA razona mejor.' : ''}` : 'No hay preguntas con esta selección.';
    root.querySelectorAll('[data-copy],[data-dl]').forEach(b => { b.disabled = !items.length; });
    packs.setPref('aiPrefs', { mode: cfg.mode, n: cfg.n, withAnswers: cfg.withAnswers });
  };
  const text = () => buildStudyPrompt(items, { mode: cfg.mode, withAnswers: cfg.withAnswers, packName: pack.name, references: pack.references });
  $('#aiSource').onchange = e => { cfg.source = e.target.value; refresh(true); };
  $('#aiTopic').onchange = e => { cfg.topic = e.target.value; refresh(); };
  $('#aiN').onchange = e => { cfg.n = +e.target.value; refresh(); };
  $('#aiMine').onchange = e => { cfg.withAnswers = e.target.checked; refresh(); };
  root.querySelectorAll('[name=aiMode]').forEach(r => r.onchange = () => { cfg.mode = r.value; refresh(); });
  $('[data-copy]').onclick = () => copy(text());
  $('[data-dl]').onclick = () => download(`estudiar-${pack.id}-${new Date().toISOString().slice(0, 10)}.md`, text(), 'text/markdown');
  $('[data-save]').onclick = async () => {
    try {
      const notes = parseExplanations($('#aiPaste').value), current = new Map((await packs.allQuestions()).map(q => [q.id, q]));
      const found = notes.filter(n => current.has(n.id));
      if (!found.length) throw new Error('Ninguna explicación corresponde a preguntas de este tema');
      await db.putMany('questions', found.map(n => ({ ...current.get(n.id), aiNote: n.note })));
      const bad = found.filter(n => n.note.verdict === 'discrepa').length;
      toast(`${found.length === 1 ? '1 explicación guardada' : `${found.length} explicaciones guardadas`}${bad ? ` · ${bad} con discrepancia` : ''}${found.length < notes.length ? ` · ${notes.length - found.length} sin reconocer` : ''}`, bad ? 'warn' : 'ok');
      ctx.params = bad ? { source: 'discrepan' } : {};
      aiView(root.parentElement.parentElement, ctx);
    } catch (e) { toast(e.message, 'err'); }
  };
  refresh(true);
}
