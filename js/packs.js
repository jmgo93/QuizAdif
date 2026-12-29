// Disciplinas (paquetes): catálogo, desbloqueo con contraseña, actualización y paquete activo.
import * as db from './db.js';
import { normalizeQuestion, extractQuestions, toStub } from './model.js';
import { isSealed, openPack, unlockKey } from './pack-crypto.js';
import { documentsOf, purgeDocuments, readQuotes } from './docs.js';
import { setTopicVisuals } from './visuals.js';

export const PERSONAL = {
  id: 'personal', source: 'personal', name: 'Mis preguntas', icon: '✍️', locked: false,
  description: 'Tus propias preguntas: créalas a mano, impórtalas o genéralas con IA.',
};
const DEFAULT_BLOCKS = [{ id: 'general', name: 'General', icon: '📘' }];
const BLOCK_COLORS = ['blue', 'emerald', 'amber', 'rose', 'indigo'];

let current = null;
export const active = () => current;

export const blocks = () => (current?.blocks?.length ? current.blocks : DEFAULT_BLOCKS)
  .map((b, i) => ({ icon: '📘', ...b, color: BLOCK_COLORS[i % BLOCK_COLORS.length] }));
export const blockOf = (id) => blocks().find(b => b.id === id) ?? { id, name: id || 'General', icon: '📘', color: 'slate' };
export const exams = () => current?.exams?.length ? current.exams : [{ id: 'simulacro', name: 'Simulacro', icon: '🏁', size: 20, penalty: 3 }];

const meta = (k) => `${k}:${current?.id}`;
export const getPref = (k, fallback) => db.getMeta(meta(k), fallback);
export const setPref = (k, v) => db.setMeta(meta(k), v);

/** Exámenes configurados por el usuario en este tema. */
export const myExams = () => getPref('misExamenes', []);
export const setMyExams = (list) => setPref('misExamenes', list);

/** Todas las preguntas del tema, incluidas las colecciones que el usuario no ha activado. */
export const allQuestions = () => db.getAllBy('questions', 'packId', current.id);
/** Preguntas en uso: las del usuario más las de las colecciones activas. */
export async function questions() {
  const all = await allQuestions(), off = new Set(collectionState(all, await getPref('collections', null)).filter(c => !c.on).map(c => c.id));
  return off.size ? all.filter(q => !(q.bundled && off.has(q.collection))) : all;
}
/** Una colección opcional empieza desactivada, salvo que el usuario ya la hubiera trabajado. */
export const collectionState = (all, pref, defs = current?.collections ?? []) => defs.map(c => {
  const mine = all.filter(q => q.bundled && q.collection === c.id);
  return { ...c, count: mine.length, on: !c.optional || (pref?.[c.id] ?? mine.some(q => q.hist?.seen)) };
});
export const collections = async () => collectionState(await allQuestions(), await getPref('collections', null));
export async function setCollection(id, on) {
  const state = Object.fromEntries((await collections()).map(c => [c.id, c.on]));
  await setPref('collections', { ...state, [id]: on });
}
export const attempts = () => db.getAllBy('attempts', 'packId', current.id);
export const sessions = () => db.getAllBy('sessions', 'packId', current.id);

// ---- Catálogo -----------------------------------------------------------------
export async function catalog() {
  try {
    const r = await fetch('./packs/index.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error(`Catálogo no disponible (${r.status})`);
    const { packs } = await r.json();
    await db.setMeta('catalog', packs);
    return packs;
  } catch (e) { console.warn(e); return db.getMeta('catalog', []); }
}

/** Todas las disciplinas que se muestran: las del catálogo, las cargadas desde archivo y la personal. */
export async function list(entries) {
  const installed = new Map((await db.getAll('packs')).map(p => [p.id, p]));
  const out = (entries ?? await catalog()).map(e => ({ ...e, ...(installed.get(e.id) ?? { locked: true }), count: e.count, disclaimer: e.disclaimer, source: 'catalog' }));
  const listed = new Set(out.map(p => p.id));
  for (const p of installed.values()) if (!listed.has(p.id)) out.push(p);
  return [...out, { ...PERSONAL, count: await db.countBy('questions', 'packId', 'personal') }];
}

async function fetchSealed(entry) {
  const r = await fetch(`./packs/${entry.file}`, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`No se pudo descargar «${entry.name}» (${r.status})`);
  return r.json();
}

// ---- Instalación ----------------------------------------------------------------
/** Id con el que se guarda una pregunta. Se aísla por paquete; ADIF conserva los históricos para no perder progreso. */
const idIn = (pack, id) => (pack.source === 'catalog' && pack.legacyIds ? id : `${pack.id}:${id}`);

/** Incorpora a las preguntas las citas que venían en el archivo de documentos. */
export async function applyQuotes(pack) {
  const quotes = await readQuotes(pack); if (!quotes) return;
  const byId = new Map(Object.entries(quotes).map(([id, text]) => [idIn(pack, id), text]));
  const changed = (await db.getAllBy('questions', 'packId', pack.id)).filter(q => q.ref?.cited && byId.has(q.id) && q.ref.quote !== byId.get(q.id));
  await db.putMany('questions', changed.map(q => ({ ...q, ref: { ...q.ref, quote: byId.get(q.id) } })));
}
/** Quita del dispositivo los documentos y sus citas. */
export async function forgetDocuments(pack) {
  await purgeDocuments(pack);
  const cited = (await db.getAllBy('questions', 'packId', pack.id)).filter(q => q.ref?.cited && q.ref.quote);
  await db.putMany('questions', cited.map(q => { const { quote, ...ref } = q.ref; return { ...q, ref }; }));
}

async function install(record, payload) {
  const qid = (id) => idIn({ ...payload, ...record }, id);
  const items = extractQuestions(payload).map((q, i) => normalizeQuestion({ ...q, id: qid(q.id ?? `n${i}`), srs: undefined, hist: undefined, bundled: true }))
    .filter(Boolean).map(q => ({ ...q, packId: record.id }));
  if (!items.length) throw new Error('El paquete no contiene preguntas válidas');
  // Mientras no se cargue el archivo de documentos nuevo, sirven las citas que ya había de la misma página.
  const known = new Map((await db.getAllBy('questions', 'packId', record.id)).filter(q => q.ref?.quote).map(q => [q.id, q.ref]));
  for (const q of items) { const old = known.get(q.id); if (q.ref?.cited && old?.page === q.ref.page) q.ref = { ...q.ref, quote: old.quote }; }
  await db.replacePackQuestions(record.id, items);
  const { questions: _q, preguntas: _p, items: _i, id: _id, ...info } = payload;
  const saved = { ...info, ...record, name: info.name ?? record.name, icon: info.icon ?? record.icon ?? '📚',
    description: info.description ?? record.description ?? '', count: items.length, locked: false,
    subtopics: [...items.reduce((m, q) => m.set(q.topic, (m.get(q.topic) ?? 0) + 1), new Map())].map(([name, count]) => ({ name, count })) };
  for (const k of ['documents', 'quotes']) if (!info[k]) delete saved[k];
  const before = await db.get('packs', saved.id);
  await db.put('packs', saved);
  await purgeDocuments(before, [...documentsOf(saved), ...(saved.quotes ? [saved.quotes] : [])]).catch(e => console.warn(e)); // versiones retiradas
  await applyQuotes(saved).catch(e => console.warn(e));
  if (current?.id === saved.id) use(saved);
  return saved;
}

/** Desbloquea con contraseña. Devuelve null si no es correcta. */
export async function unlock(pack, password) {
  const sealed = pack.source === 'catalog' ? await fetchSealed(pack) : pack.sealed;
  const key = await unlockKey(sealed, password);
  const payload = key && await openPack(sealed, key);
  if (!payload) return null;
  const { sealed: _s, key: _k, locked: _l, count: _c, ...base } = pack;
  return install({ ...base, version: sealed.version, key, ...(pack.source === 'file' ? { sealed } : {}) }, payload);
}

/** Bloquea: olvida la clave y borra del dispositivo las preguntas y los documentos, no el progreso. */
export async function lock(id) {
  const rec = await db.get('packs', id);
  if (!rec) return;
  const { key, version, ...rest } = rec;
  await db.put('packs', { ...rest, locked: true });
  await db.stubPack(id, toStub);
  await purgeDocuments(rec);
  if (current?.id === id) { current = null; setTopicVisuals({}); await db.setMeta('activePack', null); }
}

/** Descarga las versiones nuevas de lo ya desbloqueado. Sin conexión no cambia nada. */
export async function refresh(entries) {
  const relocked = [];
  for (const entry of entries) {
    const rec = await db.get('packs', entry.id);
    if (!rec || rec.locked || rec.version === entry.version) continue;
    try {
      const sealed = await fetchSealed(entry);
      if (sealed.version === rec.version) continue;
      const payload = await openPack(sealed, rec.key);
      if (payload) await install({ id: rec.id, source: 'catalog', file: entry.file, version: sealed.version, key: rec.key }, payload);
      else { await lock(entry.id); relocked.push(entry.name); } // contraseña revocada
    } catch (e) { console.warn(`No se pudo actualizar ${entry.id}`, e); }
  }
  return relocked;
}

/** Carga un paquete desde archivo: cifrado (queda bloqueado hasta poner la contraseña) o en claro. */
export async function addFromFile(data, fileName = 'paquete') {
  const sealed = isSealed(data);
  if (!sealed && data?.format) throw new Error('Este archivo no es un paquete de tema');
  const name = String(data?.name || fileName.replace(/(\.pack)?\.json$/i, ''));
  const slug = String(data?.id || name).toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'paquete';
  const base = { id: `archivo-${slug}`, source: 'file', name, icon: data.icon ?? '📚', description: data.description ?? '', disclaimer: data.disclaimer ?? '' };
  if (!sealed) return install(base, data);
  const old = await db.get('packs', base.id);
  if (old && !old.locked) await lock(base.id);
  const rec = { ...base, sealed: data, count: data.count, locked: true };
  await db.put('packs', rec);
  return rec;
}

export async function remove(id) {
  await purgeDocuments(await db.get('packs', id));
  await db.deletePack(id);
  if (current?.id === id) { current = null; await db.setMeta('activePack', null); }
}

// ---- Paquete activo --------------------------------------------------------------
function use(rec) { current = rec; setTopicVisuals(rec.topics); }

export async function activate(id) {
  const rec = id === 'personal' ? PERSONAL : await db.get('packs', id);
  if (!rec || rec.locked) return false;
  use(rec);
  await db.setMeta('activePack', id);
  return true;
}

export async function restoreActive() {
  const id = await db.getMeta('activePack');
  return id ? activate(id) : false;
}
