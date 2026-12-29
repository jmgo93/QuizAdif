// Exámenes configurables: qué preguntas entran, cómo se reparten y con qué reglas se corrigen.
import { explained, isDue, mastery, shuffle } from './model.js';

export const EXAM_DEFAULTS = {
  name: 'Mi examen', topics: null /* null = todos */, state: 'all', types: [], explained: false,
  size: 20, split: 'balanced', counts: {}, instant: false, penalty: 3, pass: 5, minutes: 0,
  back: true, shuffleQ: true, shuffleOptions: true,
};
export const STATES = {
  all: ['Todas', () => true],
  priority: ['Prioriza lo que peor llevo', () => true],
  new: ['Solo las que no he visto', q => !q.hist?.seen],
  mistakes: ['Solo fallos pendientes', q => (q.mistakeDebt ?? 0) > 0],
  weak: ['Solo puntos débiles', q => mastery(q).key === 'weak'],
  due: ['Solo las que toca repasar', q => q.hist?.seen > 0 && isDue(q)],
  bookmarked: ['Solo las marcadas', q => q.bookmarked],
};
export const SPLITS = { balanced: 'Equilibrado', proportional: 'Proporcional', custom: 'A medida' };

const int = (v, lo, hi, or) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : or; };
/** Completa y limita los valores: admite exámenes guardados por otra versión o importados. */
export function cleanExam(raw = {}) {
  const d = EXAM_DEFAULTS, c = { ...d, ...raw }, pass = Number(c.pass);
  return {
    ...(raw.id ? { id: String(raw.id) } : {}),
    name: String(c.name ?? '').trim().slice(0, 60) || d.name,
    topics: Array.isArray(c.topics) ? c.topics.map(String) : null,
    state: Object.hasOwn(STATES, c.state) ? c.state : 'all',
    types: Array.isArray(c.types) ? c.types.map(String) : [],
    explained: Boolean(c.explained),
    size: int(c.size, 1, 200, d.size),
    split: Object.hasOwn(SPLITS, c.split) ? c.split : d.split,
    counts: Object.fromEntries(Object.entries(c.counts ?? {}).map(([t, n]) => [t, int(n, 0, 200, 0)])),
    instant: Boolean(c.instant), penalty: int(c.penalty, 0, 10, d.penalty),
    pass: Number.isFinite(pass) ? Math.min(10, Math.max(0, pass)) : d.pass,
    minutes: int(c.minutes, 0, 600, 0),
    back: Boolean(c.back), shuffleQ: Boolean(c.shuffleQ), shuffleOptions: Boolean(c.shuffleOptions),
  };
}

export const examPool = (questions, cfg) => questions.filter(q =>
  (!cfg.topics || cfg.topics.includes(q.topic)) && (!cfg.types.length || cfg.types.includes(q.questionType))
  && (!cfg.explained || explained(q)) && STATES[cfg.state][1](q));

/** Cuántas preguntas salen de cada subtema. `missing`: las que se pidieron y no existen. */
export function examPlan(questions, cfg) {
  const groups = new Map();
  for (const q of examPool(questions, cfg)) { if (!groups.has(q.topic)) groups.set(q.topic, []); groups.get(q.topic).push(q); }
  const available = [...groups.values()].reduce((n, g) => n + g.length, 0), counts = new Map([...groups.keys()].map(t => [t, 0]));
  let wanted = cfg.size;
  if (cfg.split === 'custom') {
    const asked = Object.entries(cfg.counts).filter(([t]) => !cfg.topics || cfg.topics.includes(t));
    wanted = asked.reduce((n, [, x]) => n + x, 0);
    for (const [t, n] of asked) if (groups.has(t)) counts.set(t, Math.min(n, groups.get(t).length));
  } else {
    let left = Math.min(wanted, available);
    if (cfg.split === 'proportional' && left) {
      const shares = [...groups].map(([t, g]) => ({ t, exact: left * g.length / available }));
      shares.forEach(s => counts.set(s.t, Math.floor(s.exact)));
      left -= [...counts.values()].reduce((a, b) => a + b, 0);
      shares.sort((a, b) => (b.exact % 1) - (a.exact % 1));
      for (const s of shares) { if (!left) break; if (counts.get(s.t) < groups.get(s.t).length) { counts.set(s.t, counts.get(s.t) + 1); left--; } }
    }
    // Si hay más subtemas que preguntas, que no toquen siempre los mismos.
    const order = shuffle([...groups.keys()]);
    while (left > 0) for (const t of order) if (left > 0 && counts.get(t) < groups.get(t).length) { counts.set(t, counts.get(t) + 1); left--; }
  }
  const size = [...counts.values()].reduce((a, b) => a + b, 0);
  return { groups, counts, available, size, missing: Math.max(0, wanted - size) };
}

/** Cuanto más alto, más conviene trabajarla. */
const urgency = (q) => (q.mistakeDebt ?? 0) * 3 + ({ weak: 4, learning: 2, new: 1, mastered: 0 })[mastery(q).key] + (q.hist?.seen && isDue(q) ? 1 : 0);

export function pickExam(questions, cfg) {
  const { groups, counts } = examPlan(questions, cfg);
  const out = [...counts].flatMap(([t, n]) => {
    const pool = shuffle(groups.get(t));
    return (cfg.state === 'priority' ? pool.sort((a, b) => urgency(b) - urgency(a)) : pool).slice(0, n);
  });
  return cfg.shuffleQ ? shuffle(out) : out;
}

export const penaltyText = (p) => (!p ? 'los fallos no restan' : p === 1 ? 'cada fallo resta 1 acierto' : `cada ${p} fallos restan 1 acierto`);
export const describeExam = (c, size = c.size) => [`${size} ${size === 1 ? 'pregunta' : 'preguntas'}`,
  c.topics ? `${c.topics.length} ${c.topics.length === 1 ? 'subtema' : 'subtemas'}` : 'todo el temario',
  ...(c.instant ? ['corrección al momento'] : [penaltyText(c.penalty), c.minutes ? `${c.minutes} min` : 'sin límite de tiempo'])].join(' · ');
