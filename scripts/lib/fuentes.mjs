// Acceso a fuentes/: contenido en claro de cada disciplina (fuera de git).
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const FUENTES = path.join(ROOT, 'fuentes');
export const PACKS = path.join(ROOT, 'packs');
export const CLAVES = path.join(FUENTES, 'claves.json');

export const readJson = async (file) => {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (e) { throw new Error(`${path.relative(ROOT, file)}: ${e.message}`); }
};
export const writeJson = async (file, data) => {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
};

export const checkId = (id) => {
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(id ?? '') || id === 'personal') throw new Error(`Identificador no válido: «${id ?? ''}». Usa minúsculas, números y guiones (p. ej. «derecho-civil»).`);
  return id;
};

export async function listDisciplines() {
  if (!existsSync(FUENTES)) return [];
  const dirs = (await readdir(FUENTES, { withFileTypes: true })).filter(d => d.isDirectory() && existsSync(path.join(FUENTES, d.name, 'pack.json')));
  return dirs.map(d => d.name).sort();
}

/** fix: { replace?: { "opción": "nueva" }, answer: "texto de la opción correcta" }. */
export function corrected(q, { replace = {}, answer }) {
  for (const old of Object.keys(replace)) if (!q.options.includes(old)) throw new Error(`correcciones.json · ${q.id}: no existe la opción «${old}»`);
  const options = q.options.map(o => replace[o] ?? o), correctIndex = options.indexOf(answer);
  if (correctIndex < 0) throw new Error(`correcciones.json · ${q.id}: no existe la opción «${answer}»`);
  return { options, correctIndex };
}

/** Archivo PDF de un documento de la disciplina. */
export const documentPath = (id, doc) => path.join(FUENTES, id, 'documentos', String(doc.file ?? ''));

/** Lee pack.json, todas las preguntas (preguntas/*.json, en orden alfabético) y sus referencias. */
export async function loadDiscipline(id) {
  const dir = path.join(FUENTES, checkId(id));
  const pack = await readJson(path.join(dir, 'pack.json'));
  const qdir = path.join(dir, 'preguntas'), questions = [];
  const files = existsSync(qdir) ? (await readdir(qdir)).filter(f => f.endsWith('.json')).sort() : [];
  for (const f of files) {
    const data = await readJson(path.join(qdir, f));
    for (const q of Array.isArray(data) ? data : data.questions ?? []) {
      // Colección por defecto: la primera para lo importado de Word; la que indique «editorial» para el resto.
      const collection = q.collection ?? (q.importada ? pack.collections?.[0]?.id : pack.collections?.find(c => c.editorial)?.id ?? pack.collections?.[0]?.id);
      questions.push({ ...q, ...(collection ? { collection } : {}), _file: f });
    }
  }
  // Correcciones a preguntas importadas: se aplican aquí para que repetir la importación de Word no las deshaga.
  const fixes = path.join(dir, 'correcciones.json'), pending = new Map(Object.entries(existsSync(fixes) ? await readJson(fixes) : {}));
  for (const q of questions) if (pending.has(q.id)) { Object.assign(q, corrected(q, pending.get(q.id))); pending.delete(q.id); }
  if (pending.size) throw new Error(`${id}/correcciones.json: no existen las preguntas ${[...pending.keys()].join(', ')}`);
  const refs = path.join(dir, 'referencias.json');
  return { ...pack, id, questions, referencias: existsSync(refs) ? await readJson(refs) : {} };
}
