// Motor de sesión de estudio: práctica, examen y repaso SRS.
import * as db from './db.js';
import { applyResult, shuffle, isDue, mastery, stratifiedSample } from './model.js';
import { h, esc, btn, bar, toast, card, confirmDialog, icon, iconBtn } from './ui.js';
import { topicVisual } from './visuals.js';
import { attempts as packAttempts, blockOf, blocks } from './packs.js';
import { aiNoteHtml, reviewItem } from './views-stats.js';

const LETTERS = 'ABCDEFGH';
const calm = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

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
  if (mode === 'review') pool = pool.filter(q => q.hist?.seen && isDue(q));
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
  };

  const onKey = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
    const idx = LETTERS.indexOf(e.key.toUpperCase());
    if (!s.answered && idx >= 0 && idx < s.queue[s.i].options.length) { pick(s.shuffledOpts[idx]); return; } // la letra que se ve, no la original
    if (e.key === 'Enter' && !e.target.closest?.('button')) root.querySelector('[data-advance]')?.click(); // sobre un botón, Intro ya lo pulsa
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
      .map(([l, v]) => `<div class="flex-1 min-w-0 text-center"><div class="font-semibold tabular-nums">${v}</div><div class="text-xs text-variant truncate">${l}</div></div>`).join('');
  }
  const cleanup = () => document.removeEventListener('keydown', onKey);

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
      <div class="fade-in max-w-3xl mx-auto">
        <div class="flex items-center gap-3 -ml-3 mb-1">${iconBtn('close', 'Salir de la práctica', 'data-quit')}<div class="flex-1">${bar(pct)}</div><span class="text-sm font-medium tabular-nums">${s.i + 1} / ${s.queue.length}</span>${iconBtn(q.bookmarked ? 'bookmark-fill' : 'bookmark', 'Marcar para repasar', `data-bookmark aria-pressed="${Boolean(q.bookmarked)}"`, q.bookmarked ? 'on' : '')}</div>
        <p class="flex flex-wrap gap-x-3 gap-y-1 text-sm text-variant mb-4"><span>${blockTag(q)}${topicVisual(q.topic)[0]} ${esc(q.topic)}</span><span class="font-medium text-${m.color}-700">${m.label}</span></p>
        <h2 class="text-xl md:text-2xl font-medium leading-snug mb-5">${esc(q.enunciado)}</h2>
        <div id="opts" class="flex flex-col gap-2.5"></div>
        <div id="fb" hidden class="mt-5 scroll-mb-24" aria-live="polite"></div>
        <div id="advance" class="mt-5 flex sm:justify-end"></div>
        <div id="live" class="flex mt-6 card-flat !p-3" aria-live="off"></div>
      </div>`;

    paintLive();
    const opts = root.querySelector('#opts');
    root.querySelector('[data-bookmark]').onclick = async (e) => {
      const b = e.currentTarget, cur = current(); // tras responder, la pregunta en cola ya lleva el progreso nuevo
      cur.bookmarked = q.bookmarked = !cur.bookmarked; await db.put('questions', cur);
      b.innerHTML = icon(cur.bookmarked ? 'bookmark-fill' : 'bookmark'); b.classList.toggle('on', cur.bookmarked); b.setAttribute('aria-pressed', cur.bookmarked);
    };
    order.forEach((origIdx, pos) => {
      const b = h(`
        <button data-i="${origIdx}" class="answer tap"><span class="letter">${LETTERS[pos]}</span><span class="flex-1 pt-0.5">${esc(q.options[origIdx])}</span></button>`);
      b.onclick = () => pick(origIdx);
      opts.appendChild(b);
    });

    root.querySelector('[data-quit]').onclick = async () => {
      if (!s.log.length && !s.answered) { cleanup(); return onDone({ ...s, answered: 0, aborted: true }); }
      if (await confirmDialog('¿Terminar ya?', 'Las respuestas ya dadas se guardan y verás tu resultado.', 'Terminar', false)) finish(true);
    };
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
      const right = i === q.correctIndex, mark = b.firstElementChild;
      b.classList.add(right ? 'ok' : i === origIdx ? 'bad' : 'off');
      if (right || i === origIdx) { mark.innerHTML = icon(right ? 'check' : 'close'); b.append(h(`<span class="sr-only">${right ? 'Respuesta correcta' : 'Tu respuesta, incorrecta'}</span>`)); }
    });

    // Feedback + autoevaluación (calibración metacognitiva)
    const fb = root.querySelector('#fb');
    fb.hidden = false;
    fb.innerHTML = `
      <div class="pop rounded-2xl p-4 ${ok ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-900'}">
        <p class="font-semibold flex items-center gap-2 mb-1">${icon(ok ? 'check_circle-fill' : 'cancel', 's')}${ok ? '¡Correcto!' : 'Incorrecto'}</p>
        ${q.feedback ? `<p class="text-sm leading-relaxed">${esc(q.feedback)}</p>` : `<p class="text-sm opacity-80">${ok ? 'Esta pregunta no tiene explicación.' : 'Esta pregunta no tiene explicación: puedes llevarla a la IA con tu teoría.'}</p>`}
        ${q.documentId ? `<p class="text-xs mt-3 opacity-80"><b>Fuente:</b> ${esc(q.documentId)}${q.section ? ` · § ${esc(q.section)}` : ''}${q.page ? ` · pág. ${q.page}` : ''}</p>` : ''}
      </div>
      ${aiNoteHtml(q.aiNote)}
      ${ok ? `
      <div class="mt-4">
        <p class="text-sm font-medium mb-2">¿Lo tenías claro? <span class="text-variant font-normal">Ajusta cuándo volverá a salir.</span></p>
        <div class="grid grid-cols-2 gap-2">
          ${btn('Dudé <kbd class="hidden md:inline text-xs opacity-60">2</kbd>', 'data-grade="1"', 'tonal', 'btn-lg')}
          ${btn('Lo sabía <kbd class="hidden md:inline text-xs opacity-60">3</kbd>', 'data-grade="2"', 'tonal', 'btn-lg')}
        </div>
      </div>` : ''}`;

    // En el móvil la explicación puede quedar por debajo de la pantalla.
    fb.scrollIntoView({ block: 'nearest', behavior: calm() });
    if (ok) {
      fb.querySelectorAll('[data-grade]').forEach(b => b.onclick = async () => {
        fb.lastElementChild.remove();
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
    box.innerHTML = btn(last ? 'Ver resultado' : `Siguiente${icon('arrow_forward')}`, 'data-advance', 'primary', 'btn-lg w-full sm:w-auto sm:min-w-[200px]');
    box.firstElementChild.onclick = () => (last ? finish(false) : (s.i++, render()));
    box.firstElementChild.focus({ preventScroll: true });
    box.scrollIntoView({ block: 'nearest', behavior: calm() });
  }

  const record = async (aborted) => {
    cleanup();
    if (s.answered && s.log.length === s.i) await commit(current(), true, 1); // acierto sin autoevaluar: no se pierde
    const answered = s.log.length;
    if (answered) {
      await db.put('sessions', {
        packId: s.queue[0].packId, mode: s.mode, at: s.startedAt, durationMs: Date.now() - s.startedAt,
        total: s.queue.length, answered, correct: s.correct, aborted,
      });
    }
    return answered;
  };
  async function finish(aborted) { onDone({ ...s, answered: await record(aborted), aborted }); }
  render();
  return { kind: 'practice', leave: () => record(true) };
}

export function startExamSession(root, queue, opts, onDone) {
  const { exam } = opts, penalty = exam.penalty ?? 3, limit = (exam.minutes || 0) * 60000, back = exam.back ?? true;
  const startedAt = Date.now();
  const answers = Array(queue.length).fill(null);
  const marked = new Set(), spent = Array(queue.length).fill(0);
  let shownAt = Date.now(), done = false, warned = false;
  const optionOrders = queue.map(q => optionOrder(q, opts.shuffleOptions ?? true));
  let i = 0;
  const timer = setInterval(updateTimer, 500);
  document.addEventListener('keydown', onKey);
  const stop = () => { done = true; clearInterval(timer); document.removeEventListener('keydown', onKey); };
  render(true);

  // Tiempo real dedicado a cada pregunta, aunque se vuelva a ella.
  function leave() { spent[i] += Date.now() - shownAt; shownAt = Date.now(); }
  function goTo(n) { if (n < 0 || n >= queue.length || (!back && n < i)) return; leave(); i = n; render(true); scrollTo(0, 0); }
  function onKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
    const pos = LETTERS.indexOf(e.key.toUpperCase());
    if (pos >= 0 && pos < queue[i].options.length) { answers[i] = optionOrders[i][pos]; render(); }
    else if (e.key === 'ArrowRight') goTo(i + 1); else if (e.key === 'ArrowLeft') goTo(i - 1);
  }

  function render(moved) {
    const q = queue[i], order = optionOrders[i], focused = document.activeElement?.dataset?.answer, last = i === queue.length - 1;
    const strip = root.querySelector('#strip')?.scrollLeft ?? 0;
    root.innerHTML = `<div class="max-w-3xl mx-auto ${moved ? 'fade-in' : ''}">
      <div class="flex items-center gap-2 -ml-3">${iconBtn('close', 'Salir del examen', 'data-quit')}<span class="flex-1 min-w-0 truncate font-medium">${esc(exam.name)}</span>
        <span class="chip tabular-nums" role="timer" aria-label="${limit ? 'Tiempo restante' : 'Tiempo transcurrido'}">${icon('timer', 'xs')}<span id="examTimer">00:00</span></span>${iconBtn(marked.has(i) ? 'bookmark-fill' : 'bookmark', 'Marcar para revisar', `data-mark aria-pressed="${marked.has(i)}"`, marked.has(i) ? 'on' : '')}</div>
      ${back ? `<div id="strip" class="flex gap-1.5 overflow-x-auto py-3">${queue.map((_, n) => `<button data-jump="${n}" ${n === i ? 'aria-current="true"' : ''} aria-label="Pregunta ${n + 1}, ${answers[n] !== null ? 'respondida' : 'sin responder'}${marked.has(n) ? ', marcada' : ''}" class="tap relative shrink-0 w-10 h-10 rounded-xl text-sm font-medium border ${n === i ? 'bg-primary text-onprimary border-transparent' : answers[n] !== null ? 'bg-brand-100 border-transparent' : 'border-slate-300'}">${n + 1}${marked.has(n) ? '<span class="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-amber-600"></span>' : ''}</button>`).join('')}</div>` : `<div class="py-4">${bar(100 * i / queue.length)}</div>`}
      <p class="text-sm text-variant mb-3">Pregunta ${i + 1} de ${queue.length} · ${blockTag(q)}${esc(q.topic)}</p>
      <h2 class="text-xl md:text-2xl font-medium leading-snug mb-5">${esc(q.enunciado)}</h2>
      <div class="flex flex-col gap-2.5">${order.map((orig, pos) => `<button data-answer="${orig}" aria-pressed="${answers[i] === orig}" class="answer tap ${answers[i] === orig ? 'sel' : ''}"><span class="letter">${LETTERS[pos]}</span><span class="flex-1 pt-0.5">${esc(q.options[orig])}</span></button>`).join('')}</div>
      <div class="mt-2 min-h-[40px]">${answers[i] !== null ? btn('Dejar en blanco', 'data-blank', 'text', '!px-3') : ''}</div>
      <div class="mt-3 flex gap-2">${back ? btn(`${icon('arrow_back')}Anterior`, `data-prev ${i ? '' : 'disabled'}`, 'tonal', 'btn-lg flex-1 sm:flex-none') : ''}<span class="hidden sm:block flex-1"></span>${last ? btn('Entregar', 'data-submit', 'primary', 'btn-lg flex-1 sm:flex-none sm:min-w-[180px]') : btn(`Siguiente${icon('arrow_forward')}`, 'data-next', 'primary', 'btn-lg flex-1 sm:flex-none sm:min-w-[180px]')}</div>
      <p class="text-sm text-center text-variant mt-5">${answers.filter(x => x !== null).length} de ${queue.length} respondidas${marked.size ? ` · ${marked.size} marcadas` : ''}${last ? '' : ` · <button data-submit class="underline font-medium">Entregar ya</button>`}</p>
    </div>`;
    updateTimer();
    const $ = (sel) => root.querySelector(sel), on = (sel, fn) => root.querySelectorAll(sel).forEach(b => { b.onclick = () => fn(b); });
    if ($('#strip')) { $('#strip').scrollLeft = strip; const c = $('#strip [aria-current]'); $('#strip').scrollLeft = Math.max(0, c.offsetLeft - $('#strip').offsetLeft - $('#strip').clientWidth / 2 + 20); }
    if (focused !== undefined && !moved) $(`[data-answer="${focused}"]`)?.focus({ preventScroll: true });
    on('[data-jump]', b => goTo(+b.dataset.jump));
    on('[data-answer]', b => { answers[i] = +b.dataset.answer; render(); });
    on('[data-blank]', () => { answers[i] = null; render(); });
    on('[data-mark]', () => { marked.has(i) ? marked.delete(i) : marked.add(i); render(); });
    on('[data-prev]', () => goTo(i - 1)); on('[data-next]', () => goTo(i + 1));
    on('[data-submit]', () => submit()); on('[data-quit]', () => opts.onExit());
  }

  function updateTimer() {
    if (done) return;
    const ms = limit ? Math.max(0, startedAt + limit - Date.now()) : Date.now() - startedAt, el = root.querySelector('#examTimer');
    if (el) {
      const t = limit ? Math.ceil(ms / 1000) : Math.floor(ms / 1000), hours = Math.floor(t / 3600), two = (n) => String(n).padStart(2, '0');
      el.textContent = `${hours ? `${hours}:` : ''}${two(Math.floor(t / 60) % 60)}:${two(t % 60)}`;
      if (limit && ms < 60000) { el.parentElement.style.cssText = 'background:rgb(var(--error-container));color:rgb(var(--on-error-container));border-color:transparent'; if (!warned) { warned = true; toast('Queda menos de un minuto', 'warn'); } }
    }
    if (limit && ms <= 0) { document.querySelectorAll('dialog[open]').forEach(d => d.close()); toast('Tiempo agotado: examen entregado', 'warn'); submit(true); }
  }

  async function submit(auto){
    if (done) return;
    const pending=answers.filter(x=>x===null).length;
    if (!auto && !await confirmDialog('¿Entregar examen?', pending?`${pending===1?'Queda 1 pregunta':`Quedan ${pending} preguntas`} sin responder.`:'Se corregirán todas las respuestas.','Entregar',false)) return;
    if (done) return; // se agotó el tiempo con el diálogo abierto
    leave(); stop();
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
    const sessionId = await db.put('sessions',{packId:queue[0].packId,mode:'exam',examType:exam.name,penalty,pass:exam.pass,minutes:exam.minutes||0,at:startedAt,durationMs:Date.now()-startedAt,total:queue.length,answered:queue.length-pending,correct,incorrect,points,grade,aborted:false,log});
    onDone({sessionId,mode:'exam',examType:exam.name,penalty,pass:exam.pass,queue,log,correct,incorrect,points,grade,answered:queue.length-pending,startedAt,aborted:false});
  }
  return { kind: 'exam', leave: async () => stop() };
}

export function renderSummary(root, s, { onRetryWrong, onHome, onStats, onAI }) {
  const examIncorrect = s.mode === 'exam' ? s.log.filter(l => l.selectedIndex !== null && !l.correct).length : 0;
  const examTotal = s.queue.length;
  const netPoints = s.mode === 'exam' ? examPoints(s.correct, examIncorrect, s.penalty) : s.correct;
  const grade = s.mode === 'exam' ? examGrade(s.correct, examIncorrect, examTotal, s.penalty) : null;
  const pct = s.mode === 'exam' ? Math.round(grade * 10) : (s.answered ? Math.round(100 * s.correct / s.answered) : 0);
  const wrong = s.log.filter(l => !l.correct).map(l => l.questionId);
  const mins = Math.max(1, Math.round((Date.now() - s.startedAt) / 60000));
  const passed = s.mode === 'exam' && s.pass != null ? grade >= s.pass : null;
  const msg = pct >= 90 ? 'Dominio excelente.' : pct >= 70 ? 'Buen resultado, sigue así.' : pct >= 50 ? 'Vas por buen camino: repasa los fallos.' : 'Repasa la teoría y vuelve a intentarlo.';
  const byBlock = blocks().map(b => [b, s.log.filter((_,i)=>s.queue[i]?.scope===b.id)]).filter(([,logs]) => logs.length);
  const scopeResult = (logs) => logs.length ? `${logs.filter(x=>x.correct).length}/${logs.length}` : '—';

  if (!s.answered && s.aborted) return onHome();
  const box = (v, l) => `<div class="card-flat !p-3"><div class="text-2xl font-semibold tabular-nums">${v}</div><div class="text-xs text-variant">${l}</div></div>`;
  root.innerHTML = `
    <div class="fade-in max-w-2xl mx-auto space-y-4">
      ${card(`
        <div class="text-center">
          <div class="badge primary mx-auto mb-4" style="width:72px;height:72px;border-radius:24px">${icon(pct >= 70 ? 'trophy' : pct >= 50 ? 'trending_up' : 'school', 'l')}</div>
          <h1 class="text-2xl">${s.aborted ? 'Sesión interrumpida' : s.mode === 'exam' ? esc(s.examType) : 'Práctica completada'}</h1>
          <p class="text-variant text-sm mt-1 mb-5">${esc(msg)}</p>
          <div class="text-6xl font-semibold tabular-nums">${s.mode === 'exam' ? num2(grade) : pct}<span class="text-2xl text-variant">${s.mode === 'exam' ? ' / 10' : ' %'}</span></div>
          ${passed === null ? '' : `<p class="inline-flex items-center gap-1.5 mt-3 font-medium ${passed ? 'text-emerald-700' : 'text-rose-700'}">${icon(passed ? 'check_circle' : 'cancel', 's')}${passed ? 'Aprobado' : 'No llega al aprobado'} (corte: ${s.pass.toLocaleString('es')})</p>`}
          ${s.mode === 'exam' ? `<p class="text-sm text-variant mt-2">${num2(netPoints)} aciertos netos${s.penalty ? `: ${s.correct} aciertos menos ${examIncorrect} ${examIncorrect === 1 ? 'fallo' : 'fallos'} entre ${s.penalty}` : ': los fallos no restan'}.</p>` : ''}
          <div class="grid grid-cols-3 gap-3 mt-6">${box(s.correct, 'Aciertos')}${box(s.answered - s.correct, 'Fallos')}${s.mode === 'exam' && examTotal > s.answered ? box(examTotal - s.answered, 'En blanco') : box(`${mins} min`, 'Tiempo')}</div>
          ${s.mode === 'exam' && byBlock.length > 1 ? `<div class="grid grid-cols-2 gap-3 mt-3">${byBlock.map(([b, logs]) => box(scopeResult(logs), esc(b.name))).join('')}</div>` : ''}
          <div class="grid sm:grid-cols-2 gap-2 mt-7">
            ${wrong.length ? btn(`${icon('replay')}Repetir ${wrong.length === 1 ? 'el fallo' : `los ${wrong.length} ${s.mode === 'exam' ? 'no acertados' : 'fallos'}`}`, 'data-retry') : ''}
            ${wrong.length ? btn(`${icon('auto_awesome')}Entenderlos con IA`, 'data-ai', 'tonal') : ''}
            ${btn(`${icon('bar_chart')}Ver estadísticas`, 'data-stats', 'ghost')}
            ${btn(`${icon('home')}Volver al inicio`, 'data-home', 'ghost')}
          </div>
        </div>`)}
      ${s.mode==='exam'?card(`<h2 class="text-lg font-medium mb-4">Revisión del examen</h2><div class="space-y-3">${s.log.map((l,i)=>reviewItem(s.queue[i],l,i)).join('')}</div>`):''}
    </div>`;
  root.querySelector('[data-retry]')?.addEventListener('click', () => onRetryWrong(wrong));
  root.querySelector('[data-ai]')?.addEventListener('click', onAI);
  root.querySelector('[data-stats]').addEventListener('click', onStats);
  root.querySelector('[data-home]').addEventListener('click', onHome);
}

const num2 = (n) => n.toLocaleString('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
