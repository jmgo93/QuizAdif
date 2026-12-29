// npm run referencias -- <disciplina> [documento] — busca en los PDF de fuentes/<id>/documentos/ el pasaje
// que responde a cada pregunta y lo guarda en fuentes/<id>/referencias.json (página, apartado, cita y posición).
import path from 'node:path';
import { cpus } from 'node:os';
import { existsSync, statSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { FUENTES, listDisciplines, loadDiscipline, readJson, writeJson } from './lib/fuentes.mjs';
import { readPdf } from './lib/pdf.mjs';
import { indexDocument, commonWords } from './lib/localizar.mjs';
import { buildReference, missingNumbers } from './lib/referencias.mjs';

if (!isMainThread) {
  const { file, questions, reviews } = workerData, out = {}, problems = [];
  const index = indexDocument(await readPdf(file)), common = commonWords(questions.filter(q => !q.section));
  for (const q of questions) {
    try { out[q.id] = buildReference(index, q, common, reviews[q.id]); }
    catch (e) { problems.push(`${q.id}: ${e.message}`); out[q.id] = buildReference(index, q, common, null); }
  }
  parentPort.postMessage({ out, problems, lines: index.lines.length });
} else try {
  const [id, only] = process.argv.slice(2);
  if (!id) throw new Error(`Indica la disciplina. Uso: npm run referencias -- <${(await listDisciplines()).join('|') || 'id'}>`);
  const pack = await loadDiscipline(id), dir = path.join(FUENTES, id);
  const docs = (pack.documents ?? []).filter(d => !only || d.id === only).map(d => ({ ...d, path: path.join(dir, 'documentos', d.file) }));
  if (!docs.length) throw new Error(`No hay documentos. Copia los PDF en fuentes/${id}/documentos/ y añádelos a «documents» en pack.json: { "id", "title", "file" }.`);
  for (const d of docs) if (!existsSync(d.path)) throw new Error(`Falta el archivo ${path.relative(FUENTES, d.path)}`);
  const optional = async (f, empty) => (existsSync(path.join(dir, f)) ? readJson(path.join(dir, f)) : empty);
  const reviews = await optional('referencias-revisadas.json', {}), known = new Set(pack.questions.map(q => q.id));
  const all = only ? await optional('referencias.json', {}) : {}, problems = Object.keys(reviews).filter(k => !known.has(k)).map(k => `${k}: revisión de una pregunta que no existe`);
  // De uno en uno por hilo, primero los más grandes.
  const queue = docs.map(d => ({ ...d, questions: pack.questions.filter(q => q.documentId === d.id) })).filter(d => d.questions.length).sort((a, b) => b.questions.length * statSync(b.path).size - a.questions.length * statSync(a.path).size);
  const run = (d) => new Promise((res, rej) => {
    const pick = ({ id, enunciado, options, correctIndex, section, feedback }) => ({ id, enunciado, options, correctIndex, section, feedback });
    const w = new Worker(new URL(import.meta.url), { workerData: { file: d.path, questions: d.questions.map(pick), reviews } });
    w.once('message', res); w.once('error', rej);
  });
  await Promise.all(Array.from({ length: Math.min(4, Math.max(1, cpus().length - 1)) }, async () => {
    for (let d; (d = queue.shift());) {
      const r = await run(d); Object.assign(all, r.out); problems.push(...r.problems.map(p => `${d.id} · ${p}`));
      const n = Object.values(r.out).reduce((m, x) => ({ ...m, [x.status]: (m[x.status] ?? 0) + 1 }), {});
      console.log(`✓ ${d.id}: ${d.questions.length} preguntas · ${n.ok ?? 0} localizadas · ${n.apartado ?? 0} por apartado · ${n.duda ?? 0} sin confirmar · ${n.no ?? 0} no aparecen`);
    }
  }));
  const without = pack.questions.filter(q => !all[q.id]).length;
  await writeJson(path.join(dir, 'referencias.json'), Object.fromEntries(Object.keys(all).filter(k => known.has(k)).sort().map(k => [k, all[k]])));
  // Lo que conviene mirar a mano: se resuelve añadiendo la pregunta a referencias-revisadas.json.
  const review = pack.questions.filter(q => all[q.id] && !reviews[q.id]).map(q => ({ q, r: all[q.id], n: missingNumbers(q, all[q.id]) })).filter(({ r, n }) => r.status === 'duda' || r.status === 'no' || n.length);
  const help = 'Anota la solución en referencias-revisadas.json con el id de la pregunta: `{"ok":true}` si el pasaje vale, `{"page":7,"text":"inicio…fin"}` para otro pasaje, `{"page":7,"rows":["fila","fila"]}` para filas de una tabla, `{"none":true}` si el documento no lo recoge. Puedes añadir `"note"` (aclaración) o `"warn"` (el documento contradice la respuesta).';
  await writeFile(path.join(dir, 'referencias-por-revisar.md'), `# Referencias por revisar (${review.length})\n\n${help}\n${review.map(({ q, r, n }) => `\n## ${q.id} · ${q.documentId}\n${q.enunciado}\n**${q.options[q.correctIndex]}**\n${r.page ? `p. ${r.page} — ${(r.quote ?? '').slice(0, 300).replace(/\n/g, ' / ')}` : 'Sin pasaje'}${n.length ? `\nCifras de la respuesta que no están en el pasaje: ${n.join(', ')}` : ''}\n`).join('')}`, 'utf8');
  if (review.length) console.log(`· ${review.length} por revisar en fuentes/${id}/referencias-por-revisar.md`);
  if (without) console.log(`· ${without} preguntas sin documento asociado`);
  if (problems.length) { console.error(`\n${problems.length} revisiones por corregir en referencias-revisadas.json:\n${problems.join('\n')}`); process.exitCode = 1; }
} catch (e) { console.error(e.message); process.exit(1); }
