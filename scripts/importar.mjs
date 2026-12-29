// npm run importar -- <disciplina> "<carpeta o .docx>" — convierte cuestionarios de Word en JSON revisable.
import path from 'node:path';
import { existsSync, statSync } from 'node:fs';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { FUENTES, checkId, loadDiscipline, readJson, writeJson } from './lib/fuentes.mjs';
import { contentKeyOf, docxLines, parseQuestions, positional, stableId } from './lib/docx.mjs';

const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

try {
  const [id, source] = process.argv.slice(2);
  checkId(id);
  if (!source || !existsSync(source)) throw new Error('Uso: npm run importar -- <disciplina> "<carpeta o archivo .docx>"');
  const packFile = path.join(FUENTES, id, 'pack.json');
  if (!existsSync(packFile)) throw new Error(`No existe fuentes/${id}. Créala con: npm run nueva -- ${id} "Nombre"`);
  const pack = await readJson(packFile);
  const files = statSync(source).isDirectory()
    ? (await readdir(source)).filter(f => /\.docx$/i.test(f) && !f.startsWith('~$')).sort().map(f => path.join(source, f)) : [source];
  if (!files.length) throw new Error('No hay archivos .docx en esa carpeta');

  const outName = (f) => `importada-${slug(path.basename(f, path.extname(f)))}.json`;
  const rewriting = new Set(files.map(outName));
  const seen = new Map((await loadDiscipline(id)).questions.filter(q => !rewriting.has(q._file)).map(q => [contentKeyOf(q), q]));
  const report = [`# Importación de ${new Date().toLocaleDateString('es')}`, '', 'Preguntas que NO se han importado porque el documento es ambiguo. Corrígelas en Word y repite la importación.'];
  let added = 0, repeated = 0, doubtful = 0;

  for (const file of files) {
    const base = path.basename(file, path.extname(file)).normalize('NFC');
    const cfg = pack.importar?.[base] ?? {};
    const { questions, issues } = parseQuestions(docxLines(await readFile(file)));
    const out = [], notes = issues.map(x => `- **${x.motivo}**\n${x.lineas.map(l => `  > ${l.replace(/^\*/, '\\*')}  `).join('\n')}`);
    for (const q of questions) {
      const key = contentKeyOf(q), prev = seen.get(key);
      if (prev) {
        repeated++;
        if (contentKeyOf({ enunciado: '', options: [prev.options[prev.correctIndex]] }) !== contentKeyOf({ enunciado: '', options: [q.options[q.correctIndex]] }))
          notes.push(`- **Repetida con respuesta distinta** (se conserva «${prev.options[prev.correctIndex]}»): ${q.enunciado} → «${q.options[q.correctIndex]}»`);
        continue;
      }
      const full = {
        id: stableId(id, q), scope: cfg.scope ?? pack.blocks[0].id, topic: cfg.topic ?? base, category: cfg.category ?? 'Cuestionario',
        questionType: 'Test directo', documentId: cfg.documentId ?? base, enunciado: q.enunciado, options: q.options, correctIndex: q.correctIndex,
        feedback: '', difficulty: 2, status: 'draft', importada: true, ...(positional(q.options) ? { fixedOrder: true } : {}),
      };
      seen.set(key, full); out.push(full);
    }
    await writeJson(path.join(FUENTES, id, 'preguntas', outName(file)), { questions: out });
    added += out.length; doubtful += issues.length;
    console.log(`${base}: ${out.length} importadas${issues.length ? `, ${issues.length} dudosas` : ''} → ${cfg.topic ?? base}`);
    if (notes.length) report.push('', `## ${base}`, '', ...notes);
  }
  const reportFile = path.join(FUENTES, id, 'importacion-pendiente.md');
  await writeFile(reportFile, report.join('\n') + '\n', 'utf8');
  console.log(`\nTotal: ${added} importadas, ${repeated} repetidas omitidas, ${doubtful} dudosas sin importar.\nDetalle: ${path.relative(process.cwd(), reportFile)}`);
} catch (e) { console.error(e.message); process.exit(1); }
