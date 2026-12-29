// Validación de una disciplina antes de publicarla.
import { contentKeyOf } from './docx.mjs';

export function validateDiscipline(pack) {
  const errors = [], warnings = [], ids = new Set(), seen = new Map();
  if (!pack.name) errors.push('pack.json: falta «name»');
  const blocks = new Set((pack.blocks ?? []).map(b => b.id));
  if (!blocks.size) errors.push('pack.json: define al menos un bloque en «blocks»');
  if (!pack.questions.length) errors.push('no hay preguntas en preguntas/*.json');
  const rules = pack.reglas ?? {};
  const banned = (rules.patronesProhibidos ?? []).map(p => new RegExp(p, 'i'));

  for (const [n, q] of pack.questions.entries()) {
    const at = `${q._file} · ${q.id ?? `#${n + 1}`}`;
    for (const k of ['id', 'scope', 'topic', 'category', 'enunciado', 'options', 'correctIndex']) if (q[k] === undefined || q[k] === '') errors.push(`${at}: falta ${k}`);
    if (typeof q.enunciado !== 'string' || !Array.isArray(q.options)) continue;
    if (ids.has(q.id)) errors.push(`${at}: id duplicado`); ids.add(q.id);
    if (q.scope && !blocks.has(q.scope)) errors.push(`${at}: el bloque «${q.scope}» no está en pack.json`);
    if (q.collection && !(pack.collections ?? []).some(c => c.id === q.collection)) errors.push(`${at}: la colección «${q.collection}» no está en pack.json`);
    if (q.options.length < 2 || q.options.length > 8 || q.options.some(o => typeof o !== 'string' || !o.trim())) errors.push(`${at}: necesita entre 2 y 8 opciones con texto`);
    if (new Set(q.options).size !== q.options.length) errors.push(`${at}: opciones repetidas`);
    if (!Number.isInteger(q.correctIndex) || q.correctIndex < 0 || q.correctIndex >= q.options.length) errors.push(`${at}: correctIndex fuera de rango`);
    if (q.difficulty !== undefined && ![1, 2, 3].includes(q.difficulty)) errors.push(`${at}: dificultad inválida`);
    const key = contentKeyOf(q), prev = seen.get(key);
    if (prev) errors.push(`${at}: pregunta repetida (ya está en ${prev})`); else seen.set(key, at);
    if (!q.importada) {
      if (q.options.length !== (rules.opciones ?? q.options.length)) errors.push(`${at}: debe tener ${rules.opciones} opciones`);
      if (rules.exigirExplicacion && !q.feedback) errors.push(`${at}: falta la explicación (feedback)`);
      if (banned.some(r => r.test(q.enunciado))) errors.push(`${at}: patrón de enunciado no permitido`);
    }
  }
  for (const [topic, min] of Object.entries(rules.minimoPorTema ?? {})) {
    const n = pack.questions.filter(q => q.topic === topic && !q.importada).length;
    if (n < min) errors.push(`${topic}: ${n}/${min} preguntas editoriales`);
  }
  for (const exam of pack.exams ?? []) for (const [block, n] of Object.entries(exam.parts ?? {})) {
    const have = pack.questions.filter(q => q.scope === block).length;
    if (have < n) errors.push(`simulacro «${exam.name}»: pide ${n} de «${block}» y hay ${have}`);
  }
  const docs = new Set();
  for (const d of pack.documents ?? []) {
    if (!d.id || !d.title || !d.file) { errors.push(`pack.json: cada documento necesita «id», «title» y «file» (${JSON.stringify(d)})`); continue; }
    if (docs.has(d.id)) errors.push(`pack.json: documento repetido «${d.id}»`); docs.add(d.id);
    if (/[\\/]/.test(d.file)) errors.push(`pack.json: «file» de «${d.id}» debe ser solo el nombre del PDF`);
  }
  const refs = pack.referencias ?? {}, pending = pack.questions.filter(q => docs.has(q.documentId) && !refs[q.id]).length;
  if (pending) warnings.push(`${pending} preguntas sin referencia al documento: npm run referencias -- ${pack.id}`);
  const contradicted = pack.questions.filter(q => refs[q.id]?.warn).length;
  if (contradicted) warnings.push(`${contradicted} respuestas que el documento contradice («warn» en referencias-revisadas.json)`);
  const noFeedback = pack.questions.filter(q => !q.feedback && !refs[q.id]?.page).length;
  if (noFeedback) warnings.push(`${noFeedback} preguntas sin explicación ni referencia`);
  return { errors, warnings };
}
