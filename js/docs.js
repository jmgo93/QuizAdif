// Documentos de un tema: se cargan desde un archivo .bin (o se descargan, si el tema los publica),
// se guardan siempre cifrados y se descifran al abrirlos.
import { openFile, readBundle } from './pack-crypto.js';

const STORE = 'quizmaster-docs'; // caché aparte: sw.js no la borra al actualizar la app
const urlOf = (file) => new URL(`./packs/${file}`, document.baseURI).href;
const store = () => caches.open(STORE);
const bin = (blob) => new Response(blob, { headers: { 'content-type': 'application/octet-stream' } });

/** Documentos que se pueden abrir en la app (los demás solo se citan). */
export const documentsOf = (pack) => (pack?.key ? pack.documents ?? [] : []).filter(d => d.file);
export const documentById = (pack, id) => documentsOf(pack).find(d => d.id === id);
/** Se puede descargar: el tema lo publica junto a sus preguntas. */
export const isOnline = (pack, doc) => Boolean(doc.online && pack.source === 'catalog');
/** Título visible de un documento, aunque su PDF no esté incluido. */
export const documentTitle = (pack, id) => pack?.documents?.find(d => d.id === id)?.title ?? id;

// Las citas llegan en el mismo archivo que los PDF, como un documento más: { id de la pregunta: pasaje }.
const piecesOf = (pack) => [...documentsOf(pack), ...(pack?.key && pack.quotes ? [pack.quotes] : [])];
/** Citas guardadas de un tema, o null si no trae o aún no se han cargado. */
export async function readQuotes(pack) {
  if (!pack.key || !pack.quotes || !globalThis.caches) return null;
  const hit = await (await store()).match(urlOf(pack.quotes.file));
  const bytes = hit && await openFile(await hit.arrayBuffer(), pack.key, pack.quotes.file);
  return bytes ? new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json() : null;
}
/** Faltan las citas de la versión actual del tema. */
export const missingQuotes = async (pack) => Boolean(pack.key && pack.quotes && !await (await store()).match(urlOf(pack.quotes.file)));

/** Identificadores de los documentos ya guardados en este dispositivo. */
export async function savedDocuments(pack) {
  const urls = new Set((await (await store()).keys()).map(r => r.url));
  return new Set(documentsOf(pack).filter(d => urls.has(urlOf(d.file))).map(d => d.id));
}

/** Devuelve los bytes cifrados, descargándolos si el tema los publica. onProgress recibe de 0 a 1. */
export async function fetchDocument(pack, doc, onProgress = () => {}) {
  const url = urlOf(doc.file), cache = await store(), hit = await cache.match(url);
  if (hit) return hit.arrayBuffer();
  if (!isOnline(pack, doc)) throw new Error('Este documento no está cargado en este dispositivo.');
  let res;
  try { res = await fetch(url); } catch { throw new Error('Necesitas conexión para abrir este documento por primera vez.'); }
  if (!res.ok) throw new Error(`No se pudo descargar el documento (${res.status}).`);
  const parts = []; let got = 0;
  for (const reader = res.body.getReader(); ;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length; onProgress(Math.min(1, got / doc.size));
  }
  const blob = new Blob(parts, { type: 'application/octet-stream' });
  try { await cache.put(url, bin(blob)); } catch (e) { console.warn('Sin espacio para guardar el documento', e); }
  return blob.arrayBuffer();
}

export async function readDocument(pack, doc, onProgress) {
  const bytes = await openFile(await fetchDocument(pack, doc, onProgress), pack.key, doc.file);
  if (bytes) return bytes;
  await (await store()).delete(urlOf(doc.file)); // copia dañada
  throw new Error('El documento guardado está dañado. Vuelve a cargarlo.');
}

/**
 * Guarda los documentos de un archivo .bin. Solo acepta los que pide el tema, comprobando que se descifran.
 * Devuelve { added, quotes, unknown }: added cuenta los PDF y unknown son los que no corresponden a la versión actual del tema.
 */
export async function importDocuments(pack, blob, onProgress = () => {}) {
  const bundle = await readBundle(blob);
  if (!bundle) throw new Error('Este archivo no es de documentos. Debe terminar en «-documentos.bin».');
  if (!bundle.complete) throw new Error('El archivo está incompleto: vuelve a descargarlo o a copiarlo.');
  const wanted = new Set(piecesOf(pack).map(d => d.file)), files = bundle.files.filter(f => wanted.has(f.file));
  if (!files.length) throw new Error(`Este archivo no corresponde a «${pack.name}» o es de otra versión. Pide el actual.`);
  const cache = await store();
  for (const [i, f] of files.entries()) {
    onProgress(i / files.length);
    const part = blob.slice(f.start, f.start + f.size);
    if (!await openFile(await part.arrayBuffer(), pack.key, f.file)) throw new Error('El archivo está dañado: vuelve a descargarlo o a copiarlo.');
    try { await cache.put(urlOf(f.file), bin(part)); } catch { throw new Error('No hay espacio suficiente en este dispositivo.'); }
  }
  const quotes = files.some(f => f.file === pack.quotes?.file);
  return { added: files.length - (quotes ? 1 : 0), quotes, unknown: bundle.files.length - files.length };
}

/** Borra los documentos guardados de un tema, salvo los que siga usando su versión actual. */
export async function purgeDocuments(pack, keep = []) {
  const all = [...pack?.documents ?? [], ...(pack?.quotes ? [pack.quotes] : [])];
  if (!all.length || !globalThis.caches || !await caches.has(STORE)) return;
  const cache = await store(), used = new Set(keep.map(d => d.file));
  for (const d of all) if (d.file && !used.has(d.file)) await cache.delete(urlOf(d.file));
}
