// Estadísticas y recomendaciones. Funciones puras: reciben datos y no tocan la interfaz.
import { DAY, isDue, mastery } from './model.js';

export const MIN_ANSWERS = 10;  // por debajo, el porcentaje de un subtema no es fiable
const PASS_RATE = 70;
const pct = (a, b) => (b ? Math.round(100 * a / b) : null);
const isBlank = (a) => a.selectedIndex === null; // en blanco en un examen: ni acierto ni fallo
export const answered = (attempts) => attempts.filter(a => !isBlank(a));

export const inRange = (items, days, now = Date.now(), offset = 0) =>
  (days ? items.filter(x => x.at > now - (offset + 1) * days * DAY && x.at <= now - offset * days * DAY) : offset ? [] : items);

export function overview(questions, attempts, sessions, days, now = Date.now()) {
  const calc = (list) => { const a = answered(list); return { n: a.length, rate: pct(a.filter(x => x.correct).length, a.length) }; };
  const cur = calc(inRange(attempts, days, now)), prev = calc(inRange(attempts, days, now, 1));
  const timed = inRange(attempts, days, now).filter(a => a.elapsedMs > 0 && a.elapsedMs < 10 * 60000).map(a => a.elapsedMs).sort((x, y) => x - y);
  return {
    answers: cur.n, rate: cur.rate,
    rateDelta: cur.rate !== null && prev.n >= MIN_ANSWERS && cur.n >= MIN_ANSWERS ? cur.rate - prev.rate : null,
    seen: questions.filter(q => q.hist.seen).length, total: questions.length,
    seconds: timed.length ? Math.round(timed[timed.length >> 1] / 1000) : null, // mediana: no la distorsiona una pausa
    sessions: inRange(sessions, days, now).length,
    pending: questions.filter(q => (q.mistakeDebt ?? 0) > 0).length,
  };
}

/** Rendimiento por subtema, del más flojo al más fuerte; sin datos, al final. */
export function topicStats(questions, attempts) {
  const map = new Map();
  const of = (topic, scope) => { if (!map.has(topic)) map.set(topic, { topic, scope, total: 0, seen: 0, pending: 0, list: [] }); return map.get(topic); };
  const topicOf = new Map();
  for (const q of questions) {
    const t = of(q.topic, q.scope); topicOf.set(q.id, q.topic);
    t.total++; if (q.hist.seen) t.seen++; if ((q.mistakeDebt ?? 0) > 0) t.pending++;
  }
  for (const a of answered(attempts)) { const t = topicOf.get(a.questionId) ?? a.topic; if (t) of(t, a.scope).list.push(a); }
  return [...map.values()].map(({ list, ...t }) => {
    const l = list.sort((a, b) => a.at - b.at), ok = (x) => x.filter(a => a.correct).length;
    const recent = l.slice(-20), before = l.slice(0, -20).slice(-20);
    return { ...t, answers: l.length, correct: ok(l), rate: pct(ok(l), l.length), coverage: pct(t.seen, t.total) ?? 0,
      trend: before.length >= MIN_ANSWERS && recent.length === 20 ? pct(ok(recent), 20) - pct(ok(before), before.length) : null };
  }).sort((a, b) => (a.rate ?? 101) - (b.rate ?? 101) || a.topic.localeCompare(b.topic, 'es'));
}

/** Simulacros en orden cronológico, con la nota normalizada a 10. */
export const examHistory = (sessions) => sessions.filter(s => s.mode === 'exam' && s.total).sort((a, b) => a.at - b.at).map(s => {
  const penalty = s.penalty ?? 3, blank = s.total - (s.answered ?? s.total);
  const incorrect = s.incorrect ?? Math.max(0, (s.answered ?? s.total) - s.correct);
  return { ...s, blank, incorrect, penalty, name: s.examType || 'Simulacro',
    grade: s.grade ?? Math.max(0, (s.correct - (penalty ? incorrect / penalty : 0)) * 10 / s.total) };
});

/** Nota esperable si hoy hicieras el simulacro, según tus últimas 100 respuestas de cada bloque. null si faltan datos. */
export function expectedGrade(exam, attempts) {
  const list = answered(attempts).sort((a, b) => a.at - b.at), penalty = exam.penalty ?? 3;
  const parts = exam.parts ? Object.entries(exam.parts) : [[null, 1]];
  let points = 0, total = 0, n = 0;
  for (const [block, size] of parts) {
    const last = list.filter(a => block === null || a.scope === block).slice(-100);
    if (last.length < 30) return null;
    const p = last.filter(a => a.correct).length / last.length;
    points += size * (p - (penalty ? (1 - p) / penalty : 0)); total += size; n += last.length;
  }
  return { grade: Math.max(0, points * 10 / total), answers: n };
}

export function dailyActivity(attempts, days, now = Date.now()) {
  const n = days || 30, step = n > 45 ? 7 : 1, out = [];
  const end = new Date(now); end.setHours(24, 0, 0, 0);
  for (let i = Math.ceil(n / step) - 1; i >= 0; i--) {
    const to = new Date(end); to.setDate(to.getDate() - i * step);
    const from = new Date(to); from.setDate(from.getDate() - step);
    const a = answered(attempts).filter(x => x.at >= from && x.at < to), ok = a.filter(x => x.correct).length;
    out.push({ from: +from, week: step > 1, correct: ok, incorrect: a.length - ok });
  }
  return out;
}

/** Preguntas falladas al menos `min` veces, con la última respuesta equivocada. */
export function failedQuestions(questions, attempts, min = 1) {
  const wrong = new Map();
  for (const a of answered(attempts)) if (!a.correct) {
    const w = wrong.get(a.questionId) ?? { times: 0, at: 0 }; w.times++;
    if (a.at >= w.at) { w.at = a.at; w.selected = a.selectedIndex; }
    wrong.set(a.questionId, w);
  }
  return questions.filter(q => (wrong.get(q.id)?.times ?? 0) >= min).map(q => ({ q, ...wrong.get(q.id) })).sort((a, b) => b.times - a.times || b.at - a.at);
}

/**
 * Recomendaciones ordenadas por prioridad. Cada una explica el dato en que se basa.
 * action: { study: cfg } | { exam: id } | { ai: source }
 */
export function recommendations({ questions, attempts, sessions, exams = [] }, now = Date.now()) {
  const out = [], real = answered(attempts), topics = topicStats(questions, attempts);
  const add = (priority, id, icon, title, why, label, action) => out.push({ priority, id, icon, title, why, label, action });
  if (real.length < 20) {
    if (questions.length) add(100, 'datos', 'school', 'Haz una primera ronda de 20 preguntas', `Llevas ${real.length} respuestas: con 20 ya se puede empezar a orientar tu estudio.`, 'Practicar', { study: { mode: 'practice', state: 'new', limit: 20 } });
    return out;
  }
  const s = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const repeated = failedQuestions(questions, attempts, 2).filter(x => x.q.mistakeDebt > 0);
  if (repeated.length >= 3) add(95, 'repetidos', 'extension', `Entiende ${repeated.length} errores que se repiten`, 'Has fallado estas preguntas dos o más veces: repetirlas no basta, falta comprender el porqué. Llévalas a la IA junto con tu teoría.', 'Estudiar con IA', { ai: 'repetidas' });

  const weak = topics.filter(t => t.answers >= MIN_ANSWERS && t.rate < PASS_RATE).slice(0, 3);
  weak.forEach((t, i) => add(90 - i * 3, `flojo:${t.topic}`, 'target', `Refuerza «${t.topic}»`, `${t.rate} % de acierto en ${t.answers} respuestas${t.pending ? `, con ${s(t.pending, 'fallo pendiente', 'fallos pendientes')}` : ''}. El objetivo es superar el ${PASS_RATE} %.`, 'Practicar este subtema', { study: { mode: 'practice', topic: t.topic, limit: 20 } }));

  const pending = questions.filter(q => (q.mistakeDebt ?? 0) > 0).length;
  if (pending) add(pending >= 10 ? 88 : 70, 'pendientes', 'replay', `Recupera ${s(pending, 'fallo pendiente', 'fallos pendientes')}`, 'Cada fallo se da por recuperado tras dos aciertos.', 'Repasar fallos', { study: { mode: 'practice', state: 'mistakes', limit: 20 } });

  const falling = topics.find(t => t.trend !== null && t.trend <= -15 && !weak.includes(t));
  if (falling) add(75, 'bajada', 'warning', `Vigila «${falling.topic}»`, `Tus últimas 20 respuestas bajan ${-falling.trend} puntos respecto a las anteriores.`, 'Repasar', { study: { mode: 'practice', topic: falling.topic, limit: 15 } });

  const due = questions.filter(q => q.hist.seen && isDue(q, now) && !(q.mistakeDebt > 0)).length;
  if (due >= 5) add(65, 'repaso', 'psychology', `Repasa ${due} preguntas antes de olvidarlas`, 'Ya las acertaste y hoy vence su repaso espaciado.', 'Repaso inteligente', { study: { mode: 'practice', state: 'due', limit: 20 } });

  const history = examHistory(sessions), last3 = history.slice(-3);
  if (last3.length >= 2) {
    const lost = last3.reduce((n, e) => n + (e.penalty ? e.incorrect / e.penalty * 10 / e.total : 0), 0) / last3.length;
    if (lost >= 1) add(72, 'penalizacion', 'balance', 'Controla la penalización en los simulacros', `En los últimos ${last3.length}, los fallos te han restado ${lost.toFixed(1).replace('.', ',')} puntos sobre 10 de media. Si no puedes descartar ninguna opción, valora dejarla en blanco.`, 'Hacer un simulacro', { exam: exams.at(-1)?.id });
  }
  if (exams.length && real.length >= 100 && (!history.length || now - history.at(-1).at > 14 * DAY)) add(60, 'simulacro', 'timer', history.length ? 'Toca otro simulacro' : 'Haz tu primer simulacro', history.length ? `El último fue hace ${Math.round((now - history.at(-1).at) / DAY)} días.` : `Con ${real.length} respuestas ya puedes medirte en condiciones de examen.`, 'Hacer simulacro', { exam: exams.at(-1).id });

  const unseen = topics.filter(t => t.seen === 0 && t.total);
  if (unseen.length) add(55, 'sin-empezar', 'flag', `Empieza «${unseen[0].topic}»`, `${unseen.length === 1 ? 'Es el único subtema' : `Es uno de los ${unseen.length} subtemas`} que aún no has tocado (${unseen[0].total} preguntas).`, 'Empezar', { study: { mode: 'practice', topic: unseen[0].topic, limit: 15 } });

  const practice = real.filter(a => a.mode !== 'exam' && a.correct).slice(-50), doubts = practice.filter(a => a.grade === 1).length;
  if (practice.length >= 20 && doubts / practice.length >= 0.3) add(50, 'dudas', 'lightbulb', 'Afianza lo que aciertas con dudas', `Dudaste en el ${pct(doubts, practice.length)} % de tus últimos aciertos: en un examen, esos puntos son frágiles.`, 'Estudiar con IA', { ai: 'dudadas' });

  if (!out.length) add(10, 'bien', 'trophy', 'Vas muy bien: sigue ampliando', `Has visto ${questions.filter(q => mastery(q).key !== 'new').length} de ${questions.length} preguntas.`, 'Preguntas nuevas', { study: { mode: 'practice', state: 'new', limit: 20 } });
  return out.sort((a, b) => b.priority - a.priority);
}
