// Motor de sesión de estudio: práctica, examen y repaso SRS.
import * as db from './db.js';
import { applyResult, shuffle, isDue, mastery, stratifiedSample } from './model.js';
import { h, esc, btn, toast, card, confirmDialog } from './ui.js';
import { topicVisual, categoryIcon } from './visuals.js';
import { attempts as packAttempts, blockOf, blocks } from './packs.js';
import { aiNoteHtml, reviewItem } from './views-stats.js';

const LETTERS = 'ABCDEFGH';

/** penalty: fallos que restan un punto (0 = no penaliza). */
export const examPoints = (correct, incorrect, penalty = 3) => correct - (penalty ? incorrect / penalty : 0);
export const examGrade = (correct, incorrect, total, penalty = 3) => total ? Math.max(0, examPoints(correct, incorrect, penalty) * 10 / total) : 0;
export const examSize = (exam) => exam.parts ? Object.values(exam.parts).reduce((a, b) => a + b, 0) : exam.size ?? 20;
/** ¿Hay preguntas suficientes para el simulacro? */
export const examReady = (exam, questions) => exam.parts
  ? Object.entries(exam.parts).every(([b, n]) => questions.filter(q => q.scope === b).length >= n) : questions.length > 0;
const optionOrder = (q, on = true) => { const o = q.options.map((_, i) => i); return on && !q.fixedOrder ? shuffle(o) : o; };
const blockTag = (q) => { const b = blockOf(q.scope); return blocks().length > 1 ? `${esc(b.icon)} ${esc(b.name)} · ` : ''; };

/** @typedef {{mode:'practice'|'exam'|'review', queue:object[], i:number, answered:boolean, correct:number, startedAt:number, log:object[], selected:number|null, shuffledOpts:number[]}} Session */

export function buildQueue(questions, { mode, scope = 'all', topic = 'ALL', category = 'ALL', questionType = 'ALL', limit, onlyWeak, state = 'all', exam, shuffleQ = true }) {
  let pool = questions;
  if (exam) {
    if (!examReady(exam, pool)) return [];
    if (!exam.parts) return stratifiedSample(pool, examSize(exam));
    return shuffle(Object.entries(exam.parts).flatMap(([b, n]) => stratifiedSample(pool.filter(q => q.scope === b), n)));
  }
  if (scope !== 'all') pool = pool.filter(q => q.scope === scope);
  if (topic && topic !== 'ALL') pool = pool.filter(q => q.topic === topic);
  if (category && category !== 'ALL') pool = pool.filter(q => q.category === category);
  if (questionType && questionType !== 'ALL') pool = pool.filter(q => q.questionType === questionType);
  if (mode === 'review') pool = pool.filter(q => isDue(q));
  if (onlyWeak) pool = pool.filter(q => mastery(q).key === 'weak');
  if (state === 'due') pool = pool.filter(q => q.hist?.seen && isDue(q) && !(q.mistakeDebt > 0));
  if (state === 'new') pool = pool.filter(q => !q.hist?.seen);
  if (state === 'mistakes') pool = pool.filter(q => (q.mistakeDebt ?? 0) > 0);
  if (state === 'bookmarked') pool = pool.filter(q => q.bookmarked);
  if (mode === 'review') pool = [...pool].sort((a, b) => a.srs.dueAt - b.srs.dueAt);
  else if (shuffleQ) pool = stratifiedSample(pool, limit || pool.length);
  return limit ? pool.slice(0, limit) : pool;
}

export function startSession(root, queue, opts, onDone) {
  /** @type {Session} */
  const s = {
    mode: opts.mode, queue, i: 0, answered: false, correct: 0,
    startedAt: Date.now(), log: [], selected: null, shuffledOpts: [],
    shuffleOptions: opts.shuffleOptions ?? true,
    instantFeedback: opts.mode !== 'exam',
  };

  const onKey = (e) => {
    const idx = LETTERS.indexOf(e.key.toUpperCase());
    if (!s.answered && idx >= 0 && idx < s.queue[s.i].options.length) { pick(idx); return; }
    if (e.key === 'Enter' || e.key === ' ') { root.querySelector('[data-advance]:not([hidden])')?.click(); e.preventDefault(); }
    if (s.answered && ['1', '2', '3'].includes(e.key)) root.querySelector(`[data-grade="${+e.key - 1}"]`)?.click();
  };
  document.addEventListener('keydown', onKey);

  // Marcador en vivo: esta sesión y el acierto acumulado del subtema.
  const live = { bad: 0, streak: 0, topics: new Map() };
  const topicOf = (name) => { if (!live.topics.has(name)) live.topics.set(name, { ok: 0, n: 0 }); return live.topics.get(name); };
  packAttempts().then(list => { for (const a of list) if (a.selectedIndex !== null && a.at < s.startedAt) { const t = topicOf(a.topic); t.n++; if (a.correct) t.ok++; } paintLive(); });
  function paintLive() {
    const el = root.querySelector('#live'), q = s.queue[s.i]; if (!el) return;
    const n = s.correct + live.bad, t = topicOf(q.topic);
    el.innerHTML = [['Aciertos', s.correct], ['Fallos', live.bad], ['Sesión', n ? `${Math.round(100 * s.correct / n)} %` : '—'], ['Seguidos', live.streak], ['Subtema', t.n ? `${Math.round(100 * t.ok / t.n)} %` : '—']]
      .map(([l, v]) => `<div class="flex-1 min-w-0 text-center"><div class="font-black tabular-nums">${v}</div><div class="text-[10px] font-semibold text-slate-500 truncate">${l}</div></div>`).join('');
  }
  const cleanup = () => document.removeEventListener('keydown', onKey);

  render();

  function current() { return s.queue[s.i]; }

  function render() {
    const q = current();
    const order = optionOrder(q, s.shuffleOptions);
    s.shuffledOpts = order;
    s.answered = false; s.selected = null;
    s.questionStartedAt = Date.now();

    const pct = Math.round((s.i / s.queue.length) * 100);
    const m = mastery(q);

    root.innerHTML = `
      <div class="fade-in">
        <div class="mb-4">
          <div class="flex items-center justify-between text-xs font-bold text-slate-500 mb-2">
            <span>${s.i + 1} / ${s.queue.length}</span>
            <span class="flex flex-wrap justify-end gap-2">
              <span class="px-2 py-0.5 rounded-full bg-brand-100 text-brand-700">${blockTag(q)}${topicVisual(q.topic)[0]} ${esc(q.topic)} · ${categoryIcon(q.category)} ${esc(q.category)}</span>
              <span class="px-2 py-0.5 rounded-full bg-${m.color}-100 text-${m.color}-700">${m.label}</span>
              <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">${modeLabel(s.mode)}</span>
              <span class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">${esc(q.questionType||'Test')}</span>
              <button data-bookmark class="px-2 py-0.5 rounded-full bg-amber-50" title="Marcar para repasar">${q.bookmarked?'🔖':'☆'}</button>
            </span>
          </div>
          <div class="h-1.5 bg-slate-200 rounded-full overflow-hidden">
            <div class="h-full bg-brand-600 transition-all duration-300" style="width:${pct}%"></div>
          </div>
          <div id="live" class="flex mt-3 bg-white border border-slate-200 rounded-xl py-2" aria-live="off"></div>
        </div>

        ${card(`
          <h2 class="text-lg md:text-2xl font-extrabold leading-snug mb-6">${esc(q.enunciado)}</h2>
          <div id="opts" class="flex flex-col gap-2.5"></div>
          <div id="fb" hidden class="mt-6"></div>
          <div id="ctrl" class="mt-6 pt-5 border-t border-slate-100 flex flex-col sm:flex-row gap-2 sm:justify-between items-stretch">
            ${btn('Abandonar', 'data-quit', 'ghost').replace('py-2.5 px-4', 'py-2 px-3 text-sm')}
            <div id="advance" class="flex gap-2"></div>
          </div>
        `)}
      </div>`;

    paintLive();
    const opts = root.querySelector('#opts');
    root.querySelector('[data-bookmark]').onclick = async e => { q.bookmarked=!q.bookmarked; await db.put('questions',q); e.currentTarget.textContent=q.bookmarked?'🔖':'☆'; };
    order.forEach((origIdx, pos) => {
      const b = h(`
        <button data-i="${origIdx}" class="text-left w-full border-2 border-slate-200 bg-white rounded-xl px-4 py-3.5 flex items-start gap-3 hover:border-brand-500 hover:bg-brand-50 transition active:scale-[.99] group">
          <span class="shrink-0 w-7 h-7 rounded-lg bg-slate-100 text-slate-500 font-black text-sm grid place-items-center group-hover:bg-brand-100 group-hover:text-brand-600">${LETTERS[pos]}</span>
          <span class="flex-1 pt-0.5">${esc(q.options[origIdx])}</span>
        </button>`);
      b.onclick = () => pick(origIdx);
      opts.appendChild(b);
    });

    root.querySelector('[data-quit]').onclick = async () => {
      if (await confirmDialog('¿Abandonar sesión?', 'Las respuestas ya dadas se guardan igualmente.', 'Abandonar')) finish(true);
    };

    if (s.mode === 'exam') renderAdvance(); // en examen se avanza sin feedback
  }

  async function pick(origIdx) {
    if (s.answered) return;
    s.answered = true; s.selected = origIdx;
    const q = current();
    const ok = origIdx === q.correctIndex;
    if (ok) { s.correct++; live.streak++; } else { live.bad++; live.streak = 0; }
    const lt = topicOf(q.topic); lt.n++; if (ok) lt.ok++;
    paintLive();
    navigator.vibrate?.(ok ? 12 : [10, 40, 10]);

    // Pinta opciones
    root.querySelectorAll('#opts button').forEach(b => {
      const i = +b.dataset.i;
      b.disabled = true;
      b.classList.remove('hover:border-brand-500', 'hover:bg-brand-50', 'border-slate-200');
      const badge = b.firstElementChild;
      const show = s.instantFeedback;
      if (show && i === q.correctIndex) { b.classList.add('border-emerald-500', 'bg-emerald-50'); badge.className = badge.className.replace('bg-slate-100 text-slate-500', 'bg-emerald-500 text-white'); }
      else if (i === origIdx && (show ? !ok : true)) { b.classList.add(show ? 'border-rose-500' : 'border-brand-500', show ? 'bg-rose-50' : 'bg-brand-50'); }
      else { b.classList.add('border-slate-100', 'opacity-50'); }
    });

    if (!s.instantFeedback) { await commit(q, ok, ok ? 2 : 0); renderAdvance(); return; }

    // Feedback + autoevaluación (calibración metacognitiva)
    const fb = root.querySelector('#fb');
    fb.hidden = false;
    fb.innerHTML = `
      <div class="pop rounded-xl border-l-4 p-4 ${ok ? 'bg-emerald-50 border-emerald-500' : 'bg-rose-50 border-rose-500'}">
        <div class="font-extrabold flex items-center gap-2 mb-1 ${ok ? 'text-emerald-800' : 'text-rose-800'}">
          ${ok ? '✓ ¡Correcto!' : '✕ Incorrecto'}
        </div>
        ${!ok ? `<p class="text-sm font-semibold text-rose-900 mb-2">Respuesta correcta: <b>${esc(q.options[q.correctIndex])}</b></p>` : ''}
        ${q.feedback ? `<p class="text-sm leading-relaxed ${ok ? 'text-emerald-900' : 'text-rose-900'}">${esc(q.feedback)}</p>` : '<p class="text-sm italic text-slate-500">Esta pregunta no tiene explicación.</p>'}
        ${q.documentId ? `<p class="text-xs mt-3 opacity-75"><b>Fuente:</b> ${esc(q.documentId)}${q.section ? ` · § ${esc(q.section)}` : ''}${q.page ? ` · pág. ${q.page}` : ''}</p>` : ''}
      </div>
      ${aiNoteHtml(q.aiNote)}
      ${ok ? `
      <div class="mt-4">
        <p class="text-xs font-bold text-slate-500 mb-2">¿Cómo de seguro estabas? <span class="font-normal">(ajusta cuándo repasarla)</span></p>
        <div class="grid grid-cols-2 gap-2">
          ${btn('🤔 Dudé <kbd class="hidden md:inline text-[10px] opacity-60">2</kbd>', 'data-grade="1"', 'ghost').replace('py-2.5', 'py-3')}
          ${btn('💡 Lo sabía <kbd class="hidden md:inline text-[10px] opacity-60">3</kbd>', 'data-grade="2"', 'ghost').replace('py-2.5', 'py-3')}
        </div>
      </div>` : ''}`;

    if (ok) {
      fb.querySelectorAll('[data-grade]').forEach(b => b.onclick = async () => {
        fb.querySelector('.grid').remove();
        await commit(q, ok, +b.dataset.grade);
        renderAdvance();
      });
    } else {
      await commit(q, ok, 0);
      renderAdvance();
    }
  }

  async function commit(q, ok, grade) {
    const updated = applyResult(q, ok, grade);
    s.queue[s.i] = updated;
    await db.put('questions', updated);
    await db.put('attempts', { packId: q.packId, questionId: q.id, scope:q.scope, topic:q.topic, category: q.category, questionType:q.questionType, selectedIndex:s.selected,
      correctIndex:q.correctIndex, correct: ok, grade, at: Date.now(), elapsedMs:Date.now()-s.questionStartedAt, mode: s.mode });
    s.log.push({ questionId: q.id, correct: ok, selectedIndex:s.selected, correctIndex:q.correctIndex });
  }

  function renderAdvance() {
    const last = s.i === s.queue.length - 1;
    const box = root.querySelector('#advance');
    box.innerHTML = last
      ? btn('Finalizar ✓', 'data-advance', 'success').replace('py-2.5', 'py-3 w-full sm:w-auto px-8')
      : btn('Siguiente →', 'data-advance').replace('py-2.5', 'py-3 w-full sm:w-auto px-8');
    box.firstElementChild.onclick = () => (last ? finish(false) : (s.i++, render()));
    box.firstElementChild.focus({ preventScroll: true });
  }

  async function finish(aborted) {
    cleanup();
    const answered = s.log.length;
    if (answered) {
      await db.put('sessions', {
        packId: s.queue[0].packId, mode: s.mode, at: s.startedAt, durationMs: Date.now() - s.startedAt,
        total: s.queue.length, answered, correct: s.correct, aborted,
      });
    }
    onDone({ ...s, answered, aborted });
  }
}

export function startExamSession(root, queue, opts, onDone) {
  const { exam } = opts, penalty = exam.penalty ?? 3;
  const startedAt = Date.now();
  const answers = Array(queue.length).fill(null);
  const marked = new Set(), spent = Array(queue.length).fill(0);
  let shownAt = Date.now();
  const optionOrders = queue.map(q => optionOrder(q));
  let i = 0, timer;
  render();
  timer = setInterval(updateTimer, 1000);

  // Tiempo real dedicado a cada pregunta, aunque se vuelva a ella.
  const leave = () => { spent[i] += Date.now() - shownAt; shownAt = Date.now(); };

  function render() {
    const q = queue[i], order = optionOrders[i];
    root.innerHTML = `<div class="fade-in max-w-3xl mx-auto space-y-4">
      <div class="flex flex-wrap justify-between gap-2 text-sm font-bold">
        <span>Simulacro · ${esc(exam.name)}</span>
        <span id="examTimer" class="tabular-nums">00:00</span>
      </div>
      <div class="flex gap-1.5 overflow-x-auto pb-2">${queue.map((_,n)=>`<button data-jump="${n}" class="shrink-0 w-9 h-9 rounded-lg text-xs font-black ${n===i?'bg-brand-600 text-white':answers[n]!==null?'bg-emerald-100 text-emerald-800':'bg-white border border-slate-200'}">${n+1}</button>`).join('')}</div>
      ${card(`<div class="flex justify-between gap-3 mb-5"><span class="text-xs font-bold text-slate-500">${blockTag(q)}${topicVisual(q.topic)[0]} ${esc(q.topic)} · ${categoryIcon(q.category)} ${esc(q.category)}</span><button data-mark class="text-xl" aria-label="Marcar para revisar">${marked.has(i)?'🔖':'🔳'}</button></div>
        <h2 class="text-lg md:text-2xl font-extrabold leading-snug mb-6">${esc(q.enunciado)}</h2>
        <div class="flex flex-col gap-2.5">${order.map((orig,pos)=>`<button data-answer="${orig}" class="text-left w-full border-2 rounded-xl px-4 py-3.5 flex gap-3 ${answers[i]===orig?'border-brand-500 bg-brand-50':'border-slate-200 bg-white'}"><span class="w-7 h-7 rounded-lg bg-slate-100 grid place-items-center font-black">${LETTERS[pos]}</span><span class="flex-1">${esc(q.options[orig])}</span></button>`).join('')}</div>
        <div class="mt-6 pt-5 border-t flex justify-between gap-2">${btn('← Anterior','data-prev','ghost').replace('py-2.5','py-3')}${i===queue.length-1?btn('Entregar examen','data-submit','success').replace('py-2.5','py-3'):btn('Siguiente →','data-next').replace('py-2.5','py-3')}</div>`)}
      <p class="text-xs text-center text-slate-500">${answers.filter(x=>x!==null).length}/${queue.length} respondidas · ${marked.size} marcadas</p>
    </div>`;
    updateTimer();
    root.querySelectorAll('[data-jump]').forEach(b=>b.onclick=()=>{leave();i=+b.dataset.jump;render();});
    root.querySelectorAll('[data-answer]').forEach(b=>b.onclick=()=>{answers[i]=+b.dataset.answer;render();});
    root.querySelector('[data-mark]').onclick=()=>{marked.has(i)?marked.delete(i):marked.add(i);render();};
    root.querySelector('[data-prev]')?.addEventListener('click',()=>{if(i>0){leave();i--;render();}});
    root.querySelector('[data-next]')?.addEventListener('click',()=>{leave();i++;render();});
    root.querySelector('[data-submit]')?.addEventListener('click',submit);
  }

  function updateTimer(){ const el=root.querySelector('#examTimer'); if(el){const s=Math.floor((Date.now()-startedAt)/1000);el.textContent=`${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;} }

  async function submit(){
    const pending=answers.filter(x=>x===null).length;
    if (!await confirmDialog('¿Entregar examen?', pending?`Quedan ${pending} preguntas sin responder.`:'Se corregirán todas las respuestas.','Entregar',false)) return;
    clearInterval(timer); leave();
    const log=[]; let correct=0;
    for(let n=0;n<queue.length;n++){
      const q=queue[n], selected=answers[n], ok=selected===q.correctIndex;
      if(ok) correct++;
      const updated=applyResult(q,ok,ok?2:0); queue[n]=updated; await db.put('questions',updated);
      await db.put('attempts',{packId:q.packId,questionId:q.id,scope:q.scope,topic:q.topic,category:q.category,questionType:q.questionType,selectedIndex:selected,correctIndex:q.correctIndex,correct:ok,grade:ok?2:0,at:Date.now(),elapsedMs:spent[n],mode:'exam'});
      log.push({questionId:q.id,correct:ok,selectedIndex:selected,correctIndex:q.correctIndex});
    }
    const incorrect=log.filter(x=>x.selectedIndex!==null&&!x.correct).length;
    const points=examPoints(correct,incorrect,penalty), grade=examGrade(correct,incorrect,queue.length,penalty);
    const sessionId = await db.put('sessions',{packId:queue[0].packId,mode:'exam',examType:exam.name,penalty,at:startedAt,durationMs:Date.now()-startedAt,total:queue.length,answered:queue.length-pending,correct,incorrect,points,grade,aborted:false,log});
    onDone({sessionId,mode:'exam',examType:exam.name,penalty,queue,log,correct,incorrect,points,grade,answered:queue.length-pending,startedAt,aborted:false});
  }
}

export function renderSummary(root, s, { onRetryWrong, onHome, onStats, onAI }) {
  const examIncorrect = s.mode === 'exam' ? s.log.filter(l => l.selectedIndex !== null && !l.correct).length : 0;
  const examTotal = s.queue.length;
  const netPoints = s.mode === 'exam' ? examPoints(s.correct, examIncorrect, s.penalty) : s.correct;
  const grade = s.mode === 'exam' ? examGrade(s.correct, examIncorrect, examTotal, s.penalty) : null;
  const pct = s.mode === 'exam' ? Math.round(grade * 10) : (s.answered ? Math.round(100 * s.correct / s.answered) : 0);
  const wrong = s.log.filter(l => !l.correct).map(l => l.questionId);
  const mins = Math.max(1, Math.round((Date.now() - s.startedAt) / 60000));
  const emoji = pct >= 90 ? '🏆' : pct >= 70 ? '🎉' : pct >= 50 ? '💪' : '📚';
  const msg = pct >= 90 ? 'Dominio excelente.' : pct >= 70 ? 'Buen resultado, sigue así.' : pct >= 50 ? 'Vas por buen camino: repasa los fallos.' : 'Repasa la teoría y vuelve a intentarlo.';
  const byBlock = blocks().map(b => [b, s.log.filter((_,i)=>s.queue[i]?.scope===b.id)]).filter(([,logs]) => logs.length);
  const scopeResult = (logs) => logs.length ? `${logs.filter(x=>x.correct).length}/${logs.length}` : '—';

  root.innerHTML = `
    <div class="fade-in max-w-lg mx-auto">
      ${card(`
        <div class="text-center">
          <div class="text-5xl mb-3">${emoji}</div>
          <h2 class="text-2xl font-extrabold">${s.aborted ? 'Sesión interrumpida' : 'Sesión completada'}</h2>
          <p class="text-slate-500 text-sm mt-1 mb-6">${esc(msg)}</p>
          <div class="text-6xl font-black text-brand-600 tabular-nums">${s.mode==='exam'?grade.toFixed(2):pct}<span class="text-2xl">${s.mode==='exam'?' / 10':'%'}</span></div>
          ${s.mode==='exam'?`<p class="text-xs font-semibold text-slate-500 mt-2">${netPoints.toFixed(2)} puntos netos · ${s.penalty ? `${s.correct} aciertos − ${examIncorrect}/${s.penalty} fallos · las respuestas en blanco no penalizan` : 'los fallos no penalizan'}</p>`:''}
          <div class="grid grid-cols-3 gap-3 mt-6 text-center">
            <div class="bg-emerald-50 rounded-xl p-3"><div class="text-2xl font-black text-emerald-600">${s.correct}</div><div class="text-[10px] font-bold uppercase text-emerald-700/70">Aciertos</div></div>
            <div class="bg-rose-50 rounded-xl p-3"><div class="text-2xl font-black text-rose-500">${s.answered - s.correct}</div><div class="text-[10px] font-bold uppercase text-rose-700/70">Fallos</div></div>
            <div class="bg-slate-50 rounded-xl p-3"><div class="text-2xl font-black text-slate-700">${mins}′</div><div class="text-[10px] font-bold uppercase text-slate-500">Tiempo</div></div>
          </div>
          ${s.mode==='exam'&&byBlock.length>1?`<div class="grid grid-cols-2 gap-3 mt-3 text-center">${byBlock.map(([b,logs])=>`<div class="bg-indigo-50 rounded-xl p-3"><b>${scopeResult(logs)}</b><div class="text-xs">${esc(b.name)}</div></div>`).join('')}</div>`:''}
          <div class="flex flex-col gap-2 mt-7">
            ${wrong.length ? btn(`🔁 Repetir los ${wrong.length} fallos`, 'data-retry', 'amber').replace('py-2.5', 'py-3') : ''}
            ${wrong.length ? btn('🤖 Entender los fallos con IA', 'data-ai', 'ghost').replace('py-2.5', 'py-3') : ''}
            ${btn('📊 Ver estadísticas', 'data-stats', 'ghost').replace('py-2.5', 'py-3')}
            ${btn('Volver al inicio', 'data-home', 'ghost').replace('py-2.5', 'py-3')}
          </div>
          <p class="text-xs text-slate-400 mt-5">Tu progreso se guarda automáticamente en tu perfil de este dispositivo.</p>
        </div>`)}
      ${s.mode==='exam'?card(`<h3 class="font-extrabold mb-4">Revisión del examen</h3><div class="space-y-4">${s.log.map((l,i)=>reviewItem(s.queue[i],l,i)).join('')}</div>`):''}
    </div>`;
  root.querySelector('[data-retry]')?.addEventListener('click', () => onRetryWrong(wrong));
  root.querySelector('[data-ai]')?.addEventListener('click', onAI);
  root.querySelector('[data-stats]').addEventListener('click', onStats);
  root.querySelector('[data-home]').addEventListener('click', onHome);
  if (!s.aborted && s.answered) toast(`${s.correct}/${s.answered} correctas`);
}

const modeLabel = (m) => ({ practice: 'Práctica', exam: 'Examen', review: 'Repaso' }[m] ?? m);
