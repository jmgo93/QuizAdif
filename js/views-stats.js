// Panel de estadísticas: se recalcula solo cuando cambian los datos, también desde otra pestaña.
import * as packs from './packs.js';
import * as A from './analytics.js';
import { mastery, relTime, streakDays } from './model.js';
import { bar, btn, card, empty, esc } from './ui.js';
import { topicVisual } from './visuals.js';
import { COLOR, activityChart, gradeChart, hideTip, num } from './charts.js';

const RANGES = [[7, '7 días'], [30, '30 días'], [90, '90 días'], [0, 'Todo']];
const ui = { days: 30, block: 'ALL', exam: null, allExams: false }; // se mantiene al refrescar

const statusOf = (t) => (t.answers < A.MIN_ANSWERS ? ['·', 'Pocos datos', 'text-slate-500'] : t.rate >= 80 ? ['✓', 'Sólido', 'text-emerald-700'] : t.rate >= 70 ? ['●', 'Aceptable', 'text-slate-600'] : ['▲', 'A reforzar', 'text-rose-700']);
const delta = (d, unit = 'pts') => (d === null ? '' : d === 0 ? '= sin cambios' : `${d > 0 ? '▲ +' : '▼ −'}${Math.abs(d)} ${unit}`);
const tile = (label, value, note = '', tone = 'text-slate-500') => `<div class="bg-white border border-slate-200 rounded-xl p-4"><div class="text-xs font-semibold text-slate-500">${esc(label)}</div><div class="text-2xl font-bold text-slate-900 mt-1">${esc(value)}</div><div class="text-[11px] font-semibold mt-0.5 min-h-[1rem] ${tone}">${esc(note)}</div></div>`;

/** Ejecuta la acción de una recomendación. */
export function runAction(ctx, a) {
  if (a.ai) return ctx.go('prompt', { source: a.ai });
  if (a.exam) return ctx.go('study', { auto: `exam-${a.exam}` });
  return ctx.launch({ shuffleOptions: true, ...a.study });
}
export const recommendationCard = (r, i) => `
  <li class="flex items-start gap-3 py-3 border-b border-slate-100 last:border-0">
    <span class="text-2xl shrink-0" aria-hidden="true">${r.icon}</span>
    <div class="flex-1 min-w-0"><p class="font-bold text-sm">${esc(r.title)}</p><p class="text-xs text-slate-600 mt-0.5 leading-relaxed">${esc(r.why)}</p>
    ${btn(esc(r.label), `data-rec="${i}"`, 'ghost').replace('py-2.5 px-4', 'py-1.5 px-3 mt-2 text-xs')}</div>
  </li>`;

export async function stats(root, ctx) {
  if (ctx.params.exam) { ui.exam = ctx.params.exam; ctx.params = {}; }
  const draw = async () => {
    const [questions, attempts, sessions] = await Promise.all([packs.questions(), packs.attempts(), packs.sessions()]);
    if (ctx.route !== 'stats') return;
    const y = scrollY; hideTip();
    const exam = ui.exam && A.examHistory(sessions).find(e => e.id === ui.exam);
    if (exam) await examDetail(root, ctx, exam, draw);
    else { ui.exam = null; panel(root, ctx, { questions, attempts, sessions }, draw); }
    scrollTo(0, y);
  };
  ctx.live = draw;
  await draw();
}

function panel(root, ctx, all, draw) {
  if (!all.attempts.length) { root.innerHTML = empty('Aún sin datos', 'Completa una sesión de estudio y aquí verás tu evolución en tiempo real.', btn('Estudiar ahora', 'data-nav="study"')); return; }
  const blocks = packs.blocks(), inBlock = (x) => ui.block === 'ALL' || x.scope === ui.block;
  if (ui.block !== 'ALL' && !blocks.some(b => b.id === ui.block)) ui.block = 'ALL';
  const questions = all.questions.filter(inBlock), attempts = all.attempts.filter(inBlock);
  const ranged = A.inRange(attempts, ui.days), o = A.overview(questions, attempts, all.sessions, ui.days);
  const topics = A.topicStats(questions, ranged), history = A.examHistory(A.inRange(all.sessions, ui.days));
  const recs = A.recommendations({ ...all, exams: packs.exams() }).slice(0, 5);
  const target = packs.exams().at(-1), expected = A.expectedGrade(target, all.attempts), last = history.at(-1), prev = history.at(-2);
  const m = { mastered: 0, learning: 0, weak: 0, new: 0 }; questions.forEach(q => m[mastery(q).key]++);
  const rangeName = ui.days ? `los últimos ${ui.days} días` : 'todo el historial';
  const chip = (attr, on, label) => `<button ${attr} aria-pressed="${on}" class="px-3 py-1.5 rounded-lg text-xs font-bold border ${on ? 'bg-brand-600 border-brand-600 text-white' : 'bg-white border-slate-200 text-slate-600'}">${label}</button>`;

  root.innerHTML = `
    <div class="space-y-4">
      <div class="flex items-center justify-between gap-3 flex-wrap">
        <h1 class="text-2xl font-extrabold">Tu progreso</h1>
        <span class="text-xs font-semibold text-slate-500" title="Se actualiza solo con cada respuesta"><span class="text-emerald-600" aria-hidden="true">●</span> En vivo · ${new Date().toLocaleTimeString('es')}</span>
      </div>
      <div class="flex flex-wrap gap-2" role="group" aria-label="Filtros">${RANGES.map(([d, l]) => chip(`data-days="${d}"`, ui.days === d, l)).join('')}
        ${blocks.length > 1 ? `<span class="w-px bg-slate-200 mx-1"></span>${chip('data-block="ALL"', ui.block === 'ALL', 'Todos')}${blocks.map(b => chip(`data-block="${esc(b.id)}"`, ui.block === b.id, `${esc(b.icon)} ${esc(b.name)}`)).join('')}` : ''}</div>

      <div class="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        ${tile('Acierto', o.rate === null ? '—' : `${o.rate} %`, o.rateDelta === null ? `en ${rangeName}` : `${delta(o.rateDelta)} vs. periodo anterior`, o.rateDelta > 0 ? 'text-emerald-700' : o.rateDelta < 0 ? 'text-rose-700' : undefined)}
        ${tile('Respuestas', o.answers.toLocaleString('es'), o.seconds === null ? '' : `${o.seconds} s por pregunta`)}
        ${tile('Temario visto', `${o.total ? Math.round(100 * o.seen / o.total) : 0} %`, `${o.seen.toLocaleString('es')} de ${o.total.toLocaleString('es')} preguntas`)}
        ${tile('Fallos pendientes', o.pending.toLocaleString('es'), 'se recuperan con 2 aciertos')}
        ${tile('Último simulacro', last ? num(last.grade, 2) : '—', last && prev ? `${last.grade >= prev.grade ? '▲ +' : '▼ −'}${num(Math.abs(last.grade - prev.grade), 2)} vs. anterior` : last ? relTime(last.at) : 'ninguno en este periodo', last && prev ? (last.grade >= prev.grade ? 'text-emerald-700' : 'text-rose-700') : undefined)}
        ${tile('Racha', `${streakDays(all.attempts)} d`, 'días seguidos estudiando')}
      </div>

      <div class="grid lg:grid-cols-2 gap-4 items-start">
        ${card(`<h2 class="font-extrabold">Qué hacer ahora</h2><p class="text-xs text-slate-500 mb-1">Según todo tu historial, de más a menos importante.</p><ul>${recs.map(recommendationCard).join('')}</ul>`)}
        <div class="space-y-4">
          ${card(`<h2 class="font-extrabold">Nota de los simulacros</h2><p class="text-xs text-slate-500 mb-3">Sobre 10, con la penalización aplicada${history.length ? '. Pulsa un punto para ver el examen.' : ''}</p>
            ${history.length ? '<div id="gradeChart"></div>' : `<p class="text-sm text-slate-500 py-6 text-center">No hay simulacros en este periodo.</p>`}
            <p class="text-xs text-slate-600 mt-3 pt-3 border-t border-slate-100">${expected ? `<b>Nota estimada hoy: ${num(expected.grade)}</b> en «${esc(target.name)}», según tus últimas ${expected.answers} respuestas. Es una orientación, no una predicción.` : 'Responde al menos 30 preguntas de cada bloque para ver tu nota estimada.'}</p>`)}
          ${card(`<h2 class="font-extrabold">Actividad</h2>
            <p class="text-xs text-slate-600 mb-3 flex gap-4"><span><span class="inline-block w-2.5 h-2.5 rounded-sm mr-1" style="background:${COLOR.ok}"></span>Aciertos</span><span><span class="inline-block w-2.5 h-2.5 rounded-sm mr-1" style="background:${COLOR.bad}"></span>Fallos</span></p><div id="activityChart"></div>`)}
        </div>
      </div>

      ${card(`<h2 class="font-extrabold">Rendimiento por subtema</h2><p class="text-xs text-slate-500 mb-4">Acierto en ${rangeName}, del más flojo al más sólido. Con menos de ${A.MIN_ANSWERS} respuestas el dato aún no es fiable.</p>
        <div class="overflow-x-auto"><table class="w-full text-sm"><thead><tr class="text-left text-[11px] text-slate-500 border-b border-slate-200">
          <th class="py-2 pr-3 font-semibold">Subtema</th><th class="py-2 pr-3 font-semibold w-1/4">Acierto</th><th class="py-2 pr-3 font-semibold text-right">Respuestas</th><th class="py-2 pr-3 font-semibold text-right hidden md:table-cell">Visto</th><th class="py-2 pr-3 font-semibold text-right hidden md:table-cell">Pendientes</th><th class="py-2 pr-3 font-semibold hidden md:table-cell">Tendencia</th><th class="py-2 font-semibold hidden sm:table-cell">Estado</th></tr></thead>
          <tbody>${topics.map((t, i) => { const [ic, label, tone] = statusOf(t); return `<tr class="border-b border-slate-100 last:border-0">
            <td class="py-2.5 pr-3"><button data-topic="${i}" class="text-left font-semibold hover:text-brand-600 hover:underline" title="Practicar este subtema">${topicVisual(t.topic)[0]} ${esc(t.topic)}</button></td>
            <td class="py-2.5 pr-3">${t.rate === null ? '<span class="text-slate-400">—</span>' : `<div class="flex items-center gap-2"><div class="flex-1 min-w-[40px] h-2.5 rounded-r" style="background:#e4effb"><div class="h-full rounded-r" style="width:${t.rate}%;background:${COLOR.ok}"></div></div><b class="tabular-nums w-11 text-right">${t.rate} %</b></div>`}</td>
            <td class="py-2.5 pr-3 text-right tabular-nums">${t.answers}</td><td class="py-2.5 pr-3 text-right tabular-nums hidden md:table-cell">${t.coverage} %</td><td class="py-2.5 pr-3 text-right tabular-nums hidden md:table-cell">${t.pending}</td>
            <td class="py-2.5 pr-3 text-xs hidden md:table-cell">${delta(t.trend) || '—'}</td><td class="py-2.5 text-xs font-semibold whitespace-nowrap hidden sm:table-cell ${tone}">${ic} ${label}</td></tr>`; }).join('')}</tbody></table></div>`)}

      <div class="grid lg:grid-cols-2 gap-4 items-start">
        ${card(`<h2 class="font-extrabold mb-3">Dominio de las preguntas</h2>${[['Dominadas', m.mastered, 'emerald'], ['Aprendiendo', m.learning, 'amber'], ['Débiles', m.weak, 'rose'], ['Sin ver', m.new, 'slate']].map(([l, n, c]) => `<div class="mb-2.5"><div class="flex justify-between text-xs font-bold mb-1"><span class="text-slate-600">${l}</span><span class="tabular-nums">${n.toLocaleString('es')}</span></div>${bar(100 * n / Math.max(1, questions.length), c)}</div>`).join('')}<p class="text-xs text-slate-500 mt-3">Dominada: 3 aciertos seguidos y al menos un 80 % de acierto.</p>`)}
        ${card(`<h2 class="font-extrabold mb-1">Exámenes realizados</h2><p class="text-xs text-slate-500 mb-2">Ábrelos para revisar los fallos o llevarlos a la IA.</p>
          ${history.length ? `<ul>${[...history].reverse().slice(0, ui.allExams ? undefined : 8).map(e => `<li><button data-exam="${e.id}" class="w-full flex items-center justify-between gap-3 py-2.5 border-b border-slate-100 text-sm text-left hover:bg-slate-50"><span><b>${esc(e.name)}</b><span class="block text-xs text-slate-500">${new Date(e.at).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' })} · ${Math.max(1, Math.round((e.durationMs ?? 0) / 60000))} min</span></span><span class="text-right"><b class="tabular-nums">${num(e.grade, 2)}</b><span class="block text-xs text-slate-500">${e.correct} ✓ · ${e.incorrect} ✕ · ${e.blank} en blanco</span></span></button></li>`).join('')}</ul>${history.length > 8 && !ui.allExams ? '<button data-all class="text-xs font-bold text-brand-600 mt-3">Ver todos</button>' : ''}` : '<p class="text-sm text-slate-500 py-4">No hay simulacros en este periodo.</p>'}`)}
      </div>
    </div>`;

  const openExam = (id) => { ui.exam = id; draw().then(() => scrollTo(0, 0)); };
  if (history.length) gradeChart(root.querySelector('#gradeChart'), history, { onPick: e => openExam(e.id) });
  activityChart(root.querySelector('#activityChart'), A.dailyActivity(attempts, ui.days));
  const on = (sel, fn) => root.querySelectorAll(sel).forEach(b => b.addEventListener('click', () => fn(b.dataset)));
  on('[data-days]', d => { ui.days = +d.days; draw(); });
  on('[data-block]', d => { ui.block = d.block; draw(); });
  on('[data-exam]', d => openExam(+d.exam));
  on('[data-all]', () => { ui.allExams = true; draw(); });
  on('[data-rec]', d => runAction(ctx, recs[+d.rec].action));
  on('[data-topic]', d => ctx.launch({ mode: 'practice', topic: topics[+d.topic].topic, limit: 20, shuffleOptions: true }));
}

async function examDetail(root, ctx, e, draw) {
  const byId = new Map((await packs.allQuestions()).map(q => [q.id, q]));
  const rows = (e.log ?? []).map((l, n) => ({ ...l, n, q: byId.get(l.questionId) })).filter(r => r.q);
  const topics = new Map();
  for (const r of rows) { const t = topics.get(r.q.topic) ?? { ok: 0, bad: 0, blank: 0 }; t[r.correct ? 'ok' : r.selectedIndex === null ? 'blank' : 'bad']++; topics.set(r.q.topic, t); }
  const wrong = rows.filter(r => !r.correct);
  root.innerHTML = `
    <div class="max-w-3xl mx-auto space-y-4">
      <button data-back class="text-sm font-bold text-brand-600">← Volver a tu progreso</button>
      ${card(`<h1 class="text-xl font-extrabold">${esc(e.name)}</h1><p class="text-xs text-slate-500">${new Date(e.at).toLocaleString('es', { dateStyle: 'long', timeStyle: 'short' })}</p>
        <div class="text-5xl font-bold mt-4">${num(e.grade, 2)}<span class="text-xl text-slate-500"> / 10</span></div>
        <p class="text-sm text-slate-600 mt-2">${e.correct} aciertos, ${e.incorrect} fallos y ${e.blank} en blanco de ${e.total}.${e.penalty && e.incorrect ? ` Los fallos te han restado ${num(e.incorrect / e.penalty * 10 / e.total, 2)} puntos.` : ''}</p>
        ${wrong.length ? `<div class="flex flex-wrap gap-2 mt-5">${btn('🤖 Entender los fallos con IA', 'data-ai')}${btn(`🔁 Repetir ${wrong.length}`, 'data-retry', 'ghost')}</div>` : ''}`)}
      ${topics.size ? card(`<h2 class="font-extrabold mb-3">Por subtema</h2><table class="w-full text-sm"><thead><tr class="text-[11px] text-slate-500 text-right border-b border-slate-200"><th class="py-1.5 text-left font-semibold">Subtema</th><th class="font-semibold">Aciertos</th><th class="font-semibold">Fallos</th><th class="font-semibold">En blanco</th></tr></thead><tbody>${[...topics].sort((a, b) => b[1].bad - a[1].bad).map(([t, c]) => `<tr class="border-b border-slate-100 last:border-0 text-right tabular-nums"><td class="py-2 text-left">${topicVisual(t)[0]} ${esc(t)}</td><td>${c.ok}</td><td class="${c.bad ? 'font-bold' : ''}">${c.bad}</td><td>${c.blank}</td></tr>`).join('')}</tbody></table>`) : ''}
      ${card(`<h2 class="font-extrabold mb-3">Preguntas</h2>${rows.length ? `<div class="space-y-3">${rows.map(r => reviewItem(r.q, r, r.n)).join('')}</div>` : '<p class="text-sm text-slate-500">El detalle no está disponible: es un examen antiguo o el tema ha cambiado.</p>'}`)}
    </div>`;
  root.querySelector('[data-back]').onclick = () => { ui.exam = null; draw().then(() => scrollTo(0, 0)); };
  root.querySelector('[data-ai]')?.addEventListener('click', () => ctx.go('prompt', { source: `examen:${e.id}` }));
  root.querySelector('[data-retry]')?.addEventListener('click', () => ctx.practiceIds(wrong.map(r => r.questionId)));
}

const VERDICT = { coincide: ['✓ Tu teoría respalda la respuesta', 'text-emerald-700'], discrepa: ['⚠ Tu teoría contradice la respuesta del banco: compruébalo', 'text-rose-700'], no_consta: ['Tu teoría no lo aclara', 'text-slate-500'] };
export const aiNoteHtml = (n) => (n ? `<div class="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-sm text-slate-800 mt-3"><p class="text-xs font-bold text-indigo-800 mb-1">🤖 Explicación de tu IA <span class="font-normal">(contrástala)</span></p><p class="whitespace-pre-line">${esc(n.text)}</p>${n.cite ? `<p class="text-xs mt-2"><b>Cita:</b> ${esc(n.cite)}</p>` : ''}<p class="text-xs font-semibold mt-1 ${VERDICT[n.verdict]?.[1] ?? ''}">${VERDICT[n.verdict]?.[0] ?? ''}</p></div>` : '');

/** Pregunta corregida, para la revisión de un examen. */
export const reviewItem = (q, l, i) => `<details class="border rounded-xl p-3 ${l.correct ? 'border-emerald-200' : l.selectedIndex == null ? 'border-slate-300' : 'border-rose-300'}"><summary class="cursor-pointer font-bold text-sm">${i + 1}. ${l.correct ? '✓' : l.selectedIndex == null ? '○' : '✕'} ${esc(q.enunciado)}</summary><div class="mt-3 text-sm space-y-2"><p><b>Tu respuesta:</b> ${l.selectedIndex == null ? 'Sin responder' : esc(q.options[l.selectedIndex])}</p><p><b>Correcta:</b> ${esc(q.options[q.correctIndex])}</p>${q.feedback ? `<p>${esc(q.feedback)}</p>` : ''}${q.documentId ? `<p class="text-xs text-slate-500"><b>Fuente:</b> ${esc(q.documentId)}${q.section ? ` · § ${esc(q.section)}` : ''}</p>` : ''}${aiNoteHtml(q.aiNote)}</div></details>`;
