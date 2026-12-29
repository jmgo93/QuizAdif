// npm run packs — valida fuentes/, cifra cada disciplina y actualiza el catálogo packs/index.json.
import path from 'node:path';
import { existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createHash, createHmac } from 'node:crypto';
import { mkdir, readFile, readdir, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { CLAVES, FUENTES, PACKS, documentPath, listDisciplines, loadDiscipline, readJson, writeJson } from './lib/fuentes.mjs';
import { validateDiscipline } from './lib/validar.mjs';
import { bundleHead, randomKey, sealFile, sealPack } from '../js/pack-crypto.js';

/**
 * Cifra los PDF de la disciplina. Por defecto van juntos a fuentes/<id>/<id>-documentos.bin, que no se publica:
 * se entrega aparte y se carga en la app. Con "publish": true van a packs/<id>/ y con false solo se citan.
 * El nombre depende de la clave y del contenido, así que la app solo acepta exactamente esos PDF.
 */
async function sealDocuments({ id, documents = [], questions, referencias }, key) {
  const dir = path.join(PACKS, id), out = [], keep = new Set(), apart = [];
  const nameOf = (bytes) => `${id}/${createHmac('sha256', Buffer.from(key, 'base64')).update(createHash('sha256').update(bytes).digest()).digest('hex').slice(0, 24)}.bin`;
  for (const d of documents) {
    if (d.publish === false) { out.push({ id: d.id, title: d.title }); continue; }
    const bytes = await readFile(documentPath(id, d));
    const file = nameOf(bytes), name = path.basename(file), size = bytes.length + 28; // 12 del vector + 16 de la etiqueta
    out.push({ id: d.id, title: d.title, file, size: bytes.length, ...(d.publish ? { online: true } : {}) });
    if (!d.publish) { apart.push({ file, size, bytes }); continue; }
    keep.add(name);
    const target = path.join(dir, name);
    if (existsSync(target) && (await stat(target)).size === size) continue;
    await mkdir(dir, { recursive: true });
    await writeFile(target, await sealFile(bytes, key, file));
  }
  if (existsSync(dir)) {
    for (const f of await readdir(dir)) if (f.endsWith('.bin') && !keep.has(f)) await rm(path.join(dir, f));
    if (!(await readdir(dir)).length) await rmdir(dir);
  }
  // Las citas de los documentos no publicados tampoco se publican: viajan en el mismo archivo.
  const secret = new Set(documents.filter(d => !d.publish).map(d => d.id));
  const cites = Object.fromEntries(questions.filter(q => secret.has(q.documentId) && referencias[q.id]?.quote).map(q => [q.id, referencias[q.id].quote]));
  let quotes;
  if (Object.keys(cites).length) {
    const bytes = gzipSync(JSON.stringify(cites));
    quotes = { file: nameOf(bytes), size: bytes.length };
    apart.push({ file: quotes.file, size: bytes.length + 28, bytes });
  }
  const target = path.join(FUENTES, id, `${id}-documentos.bin`);
  if (!apart.length) return { documents: out, secret };
  const head = Buffer.from(bundleHead(id, apart.map(({ file, size }) => ({ file, size })))), total = apart.reduce((n, d) => n + d.size, head.length);
  const same = existsSync(target) && (await stat(target)).size === total && (await readFile(target)).subarray(0, head.length).equals(head);
  if (!same) await writeFile(target, Buffer.concat([head, ...await Promise.all(apart.map(d => sealFile(d.bytes, key, d.file)))]));
  console.log(`${same ? '=' : '✓'} ${id}: ${apart.length - (quotes ? 1 : 0)} documentos y ${Object.keys(cites).length} citas (${(total / 1048576).toFixed(1)} MB) en fuentes/${id}/${id}-documentos.bin → entrégalo a los usuarios; no se publica`);
  return { documents: out, quotes, secret };
}
/** Del pasaje de un documento no publicado solo se incluye dónde está; `cited` indica que la cita viene aparte. */
const withReference = ({ _file, importada, ...q }, { score, quote, ...ref } = {}, secret) => {
  if (!ref.status) return q;
  return { ...q, ref: !quote ? ref : secret.has(q.documentId) ? { ...ref, cited: true } : { ...ref, quote } };
};

try {
  const ids = await listDisciplines();
  if (!ids.length) throw new Error('No hay disciplinas en fuentes/. Crea una con: npm run nueva -- <id> "Nombre"');
  const claves = existsSync(CLAVES) ? await readJson(CLAVES) : {};
  const packs = [];
  // Primero se valida todo: si algo falla no se publica nada a medias.
  for (const id of ids) {
    const pack = await loadDiscipline(id);
    const { errors } = validateDiscipline(pack);
    if (errors.length) throw new Error(`${id}: ${errors.length} errores (npm run validate:bank para verlos). Primero: ${errors[0]}`);
    if (!claves[id]?.passwords?.length) throw new Error(`«${id}» no tiene contraseña. Asígnala con: npm run clave -- ${id}`);
    for (const d of pack.documents ?? []) if (d.publish !== false && !existsSync(documentPath(id, d))) throw new Error(`${id}: falta fuentes/${id}/documentos/${d.file}`);
    packs.push(pack);
  }
  await mkdir(PACKS, { recursive: true });
  const catalog = [];
  for (const pack of packs) {
    const { id, questions, importar, reglas, referencias, documents, ...info } = pack, entry = claves[id];
    // Quitar una contraseña cambia la clave de contenido: quien la usara tendrá que introducir una vigente.
    if (!entry.key || (entry.keyFor ?? []).some(p => !entry.passwords.includes(p))) entry.key = randomKey();
    entry.keyFor = [...entry.passwords];
    const { documents: docs, quotes, secret } = await sealDocuments(pack, entry.key);
    const payload = { ...info, id, ...(docs.length ? { documents: docs } : {}), ...(quotes ? { quotes } : {}), questions: questions.map(q => withReference(q, referencias[q.id], secret)) };
    const version = createHmac('sha256', Buffer.from(entry.key, 'base64')).update(JSON.stringify([payload, entry.passwords])).digest('hex').slice(0, 16);
    const file = `${id}.pack.json`, target = path.join(PACKS, file);
    const publicInfo = { name: info.name, icon: info.icon, description: info.description, disclaimer: info.disclaimer, count: questions.length, subtopicCount: new Set(questions.map(q => q.topic)).size };
    if (existsSync(target) && (await readJson(target)).version === version) console.log(`= ${id}: sin cambios`);
    else {
      await writeFile(target, JSON.stringify(await sealPack(payload, { id, version, passwords: entry.passwords, key: entry.key, publicInfo })), 'utf8');
      console.log(`✓ ${id}: ${questions.length} preguntas, ${entry.passwords.length} contraseña(s) → packs/${file}`);
    }
    catalog.push({ id, file, version, ...publicInfo });
  }
  await writeJson(CLAVES, claves);
  await writeJson(path.join(PACKS, 'index.json'), { packs: catalog });
} catch (e) { console.error(e.message); process.exit(1); }
