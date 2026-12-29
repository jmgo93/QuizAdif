// IndexedDB: almacenamiento persistente e ilimitado (paquetes, preguntas, intentos, sesiones, ajustes)
import { toStub } from './model.js';
import { activeProfile, dbNameOf } from './profiles.js';

const DB_NAME = dbNameOf(activeProfile().id);
const DB_VER = 3;

/** @type {IDBDatabase|null} */
let _db = null;

export function open() {
  if (_db) return Promise.resolve(_db);
  return new Promise((res, rej) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onblocked = () => document.dispatchEvent(new Event('db-blocked')); // otra pestaña con la versión anterior
    req.onupgradeneeded = (e) => {
      const db = req.result;
      if (!db.objectStoreNames.contains('questions')) {
        const s = db.createObjectStore('questions', { keyPath: 'id' });
        s.createIndex('category', 'category');
        s.createIndex('scope', 'scope');
        s.createIndex('topic', 'topic');
        s.createIndex('dueAt', 'srs.dueAt');
      } else {
        const s = req.transaction.objectStore('questions');
        if (!s.indexNames.contains('scope')) s.createIndex('scope', 'scope');
        if (!s.indexNames.contains('topic')) s.createIndex('topic', 'topic');
      }
      if (!db.objectStoreNames.contains('attempts')) {
        const s = db.createObjectStore('attempts', { keyPath: 'id', autoIncrement: true });
        s.createIndex('questionId', 'questionId');
        s.createIndex('at', 'at');
      }
      if (!db.objectStoreNames.contains('sessions')) {
        const s = db.createObjectStore('sessions', { keyPath: 'id', autoIncrement: true });
        s.createIndex('at', 'at');
        s.createIndex('mode', 'mode');
      } else {
        const s = req.transaction.objectStore('sessions');
        if (!s.indexNames.contains('at')) s.createIndex('at', 'at');
        if (!s.indexNames.contains('mode')) s.createIndex('mode', 'mode');
      }
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
      if (!db.objectStoreNames.contains('packs')) db.createObjectStore('packs', { keyPath: 'id' });
      for (const name of ['questions', 'attempts', 'sessions']) {
        const s = req.transaction.objectStore(name);
        if (!s.indexNames.contains('packId')) s.createIndex('packId', 'packId');
      }
      if (e.oldVersion > 0 && e.oldVersion < 3) migrateToPacks(req.transaction);
    };
    req.onsuccess = () => { _db = req.result; _db.onversionchange = () => { _db.close(); _db = null; }; res(_db); };
    req.onerror = () => rej(req.error);
  });
}

/** v2 → v3: todo era ADIF. Se asigna su paquete sin perder progreso; lo creado por el usuario pasa a «Mis preguntas». */
function migrateToPacks(t) {
  const personal = new Set();
  const tag = (store, packOf, change = x => x) => {
    const s = t.objectStore(store);
    return new Promise(done => {
      s.openCursor().onsuccess = (e) => {
        const c = e.target.result;
        if (!c) return done();
        c.update(change({ ...c.value, packId: packOf(c.value) }));
        c.continue();
      };
    });
  };
  const isBundled = (q) => q.bundled || /^(auto|type)-/.test(q.id ?? '') || q.tags?.includes('generada');
  tag('questions', q => { if (isBundled(q)) return 'adif'; personal.add(q.id); return 'personal'; },
    q => (q.packId === 'adif' ? toStub({ ...q, bundled: true }) : { ...q, scope: 'general' }))
    .then(() => tag('attempts', a => (personal.has(a.questionId) ? 'personal' : 'adif')));
  tag('sessions', () => 'adif');
}

// Avisa de los cambios a esta pestaña y a las demás del mismo perfil: las estadísticas se actualizan en vivo.
const bus = new EventTarget(), channel = globalThis.document && 'BroadcastChannel' in globalThis ? new BroadcastChannel(`datos:${DB_NAME}`) : null;
if (channel) channel.onmessage = () => bus.dispatchEvent(new Event('change'));
let queued = false;
function changed(store) {
  if (store === 'meta' || queued) return;
  queued = true; // varias escrituras seguidas = un solo aviso
  setTimeout(() => { queued = false; bus.dispatchEvent(new Event('change')); channel?.postMessage(1); }, 200);
}
export const onChange = (fn) => bus.addEventListener('change', fn);

const tx = async (store, mode = 'readonly') => (await open()).transaction(store, mode).objectStore(store);
const wrap = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const getAll  = async (store) => wrap((await tx(store)).getAll());
export const get     = async (store, key) => wrap((await tx(store)).get(key));
export const put     = async (store, val) => { const r = await wrap((await tx(store, 'readwrite')).put(val)); changed(store); return r; };
export const del     = async (store, key) => { await wrap((await tx(store, 'readwrite')).delete(key)); changed(store); };
export const clear   = async (store) => wrap((await tx(store, 'readwrite')).clear());
export const count   = async (store) => wrap((await tx(store)).count());

export const getAllBy = async (store, index, key) => wrap((await tx(store)).index(index).getAll(key));
export const countBy  = async (store, index, key) => wrap((await tx(store)).index(index).count(key));

/** Momento de la última respuesta en cualquier tema del perfil, o null. */
export const lastAttemptAt = async () => (await wrap((await tx('attempts')).index('at').openCursor(null, 'prev')))?.value.at ?? null;

export async function putMany(store, items) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(store, 'readwrite');
    const s = t.objectStore(store);
    items.forEach(i => s.put(i));
    t.oncomplete = () => { changed(store); res(items.length); };
    t.onerror = () => rej(t.error);
  });
}

export const getMeta = async (k, fallback = null) => (await get('meta', k))?.v ?? fallback;
export const setMeta = (k, v) => put('meta', { k, v });

/** Ejecuta `fn(stores)` en una única transacción: o se guarda todo o nada. */
async function atomic(names, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(names, 'readwrite');
    t.oncomplete = () => { names.forEach(changed); res(); };
    t.onerror = t.onabort = () => rej(t.error);
    fn(Object.fromEntries(names.map(n => [n, t.objectStore(n)])));
  });
}
const eachOf = (store, packId, fn) => {
  store.index('packId').openCursor(packId).onsuccess = (e) => { const c = e.target.result; if (c) { fn(c); c.continue(); } };
};

/** Sustituye el contenido de un paquete conservando el progreso y las preguntas añadidas por el usuario. */
export async function replacePackQuestions(packId, items) {
  const existing = await getAllBy('questions', 'packId', packId);
  const byId = new Map(existing.map(q => [q.id, q])), ids = new Set(items.map(q => q.id));
  await atomic(['questions'], ({ questions }) => {
    for (const q of items) {
      const old = byId.get(q.id);
      questions.put(old ? { ...q, srs: old.srs, hist: old.hist, bookmarked: old.bookmarked ?? false,
        mistakeDebt: old.mistakeDebt ?? 0, aiNote: old.aiNote, createdAt: old.createdAt } : q);
    }
    for (const q of existing) if (q.bundled && !ids.has(q.id)) questions.delete(q.id);
  });
}

export const stubPack = (packId, stub) => atomic(['questions'], ({ questions }) =>
  eachOf(questions, packId, c => { if (c.value.bundled) c.update(stub(c.value)); }));

/** Reinicia el progreso del paquete; con `own` borra también las preguntas añadidas por el usuario. */
export const resetPack = (packId, fresh, own) => atomic(['questions', 'attempts', 'sessions'], (s) => {
  eachOf(s.questions, packId, c => { if (own && !c.value.bundled) c.delete(); else c.update(fresh(c.value)); });
  eachOf(s.attempts, packId, c => c.delete());
  eachOf(s.sessions, packId, c => c.delete());
});

export const deletePack = (packId) => atomic(['packs', 'questions', 'attempts', 'sessions'], (s) => {
  for (const n of ['questions', 'attempts', 'sessions']) eachOf(s[n], packId, c => c.delete());
  s.packs.delete(packId);
});

/** Solicita almacenamiento persistente (evita que el navegador borre datos). */
export async function requestPersistence() {
  if (!navigator.storage?.persist) return false;
  return (await navigator.storage.persisted()) || navigator.storage.persist();
}

export async function usage() {
  if (!navigator.storage?.estimate) return null;
  const { usage, quota } = await navigator.storage.estimate();
  return { usage, quota };
}
