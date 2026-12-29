import test from 'node:test';
import assert from 'node:assert/strict';
import { bundleHead, openFile, randomKey, readBundle, sealFile, sealPack, unlockKey } from '../js/pack-crypto.js';
import { indexDocument, commonWords, parseSections } from '../scripts/lib/localizar.mjs';
import { buildReference, missingNumbers } from '../scripts/lib/referencias.mjs';
import { corrected } from '../scripts/lib/fuentes.mjs';
import { validateDiscipline } from '../scripts/lib/validar.mjs';
import { explained, normalizeQuestion, toStub } from '../js/model.js';
import { markAnswer } from '../js/views-docs.js';
import { buildStudyPrompt } from '../js/ai-study.js';

const line = (page, text, n, size = 10) => ({ page, text, size, cells: 1, rect: [.1, n * .05, .8, .02] });
const PAGES = [
  ['1. OBJETO', 'Esta instrucción regula la vigilancia de los túneles de la red.', 'Se aplica a todas las líneas en servicio.'],
  ['2. FRECUENCIA', 'La inspección principal de los túneles se realizará cada cinco años.', 'La inspección básica se hará una vez al año por personal habilitado.'],
  ['3. TOLERANCIAS', 'Anchura mínima 1.426 mm', 'Anchura máxima 1.470 mm'],
].map((t, p) => t.map((x, n) => line(p + 1, x, n + 1, n ? 10 : 14)));
const index = indexDocument(PAGES);
const Q = (enunciado, options, correctIndex = 0, extra = {}) => ({ id: 'x', enunciado, options, correctIndex, ...extra });
const q = Q('¿Cada cuánto se realiza la inspección principal de los túneles?', ['Cada cinco años', 'Cada dos años', 'Cada mes', 'Nunca']);
const common = commonWords([q]);

test('localiza la respuesta con su página, su cita y su posición', () => {
  const r = buildReference(index, q, common, null);
  assert.equal(r.page, 2); assert.match(r.quote, /cada cinco años/); assert.equal(r.status, 'ok');
  assert.ok(r.rects.length && r.rects.every(b => b.length === 4 && b.every(n => n >= 0 && n <= 1)));
});
test('la revisión humana manda sobre la búsqueda automática', () => {
  assert.equal(buildReference(index, q, common, { none: true }).status, 'no');
  const t = buildReference(index, q, common, { page: 2, text: 'La inspección básica…personal habilitado', warn: 'No coincide' });
  assert.match(t.quote, /una vez al año/); assert.equal(t.warn, 'No coincide');
  const rows = buildReference(index, q, common, { page: 3, rows: ['Anchura mínima', 'Anchura máxima'] });
  assert.equal(rows.quote.split('\n').length, 2); assert.equal(rows.rects.length, 2);
  assert.throws(() => buildReference(index, q, common, { page: 1, text: 'esto no está' }), /no encuentro/);
});
test('avisa si las cifras de la respuesta no están en el pasaje', () => {
  const t = Q('¿Anchura máxima?', ['1.480 mm', '1.470 mm']), r = { quote: 'Anchura máxima 1.470 mm', section: '' };
  assert.deepEqual(missingNumbers(t, r), ['1480']);
  assert.deepEqual(missingNumbers({ ...t, correctIndex: 1 }, r), []);
});
test('entiende rangos y listas de apartados', () => {
  assert.ok(parseSections('4.3-4.5').length >= 1); assert.ok(parseSections('Artículos 5-6, 8').length >= 2);
});

test('un documento solo se abre con la clave de su paquete y con su nombre', async () => {
  const key = randomKey(), bytes = new TextEncoder().encode('%PDF-secreto'), sealed = await sealFile(bytes, key, 'p/a.bin');
  assert.equal(sealed.length, bytes.length + 28); assert.doesNotMatch(Buffer.from(sealed).toString('latin1'), /secreto/);
  const unlock = async (k) => unlockKey(await sealPack({}, { id: 'p', version: '1', passwords: ['a'], key: k, iterations: 1000 }), 'a');
  const good = await unlock(key);
  assert.deepEqual(await openFile(sealed, good, 'p/a.bin'), bytes);
  assert.equal(await openFile(sealed, good, 'p/b.bin'), null);
  assert.equal(await openFile(sealed, await unlock(randomKey()), 'p/a.bin'), null);
});
test('valida los documentos de pack.json', () => {
  const base = { id: 'p', name: 'P', blocks: [{ id: 'g' }], questions: [{ ...q, _file: 'a', scope: 'g', topic: 'T', category: 'C', documentId: 'D', importada: true }] };
  assert.match(validateDiscipline({ ...base, documents: [{ id: 'D', title: 'D' }] }).errors[0], /file/);
  assert.match(validateDiscipline({ ...base, documents: [{ id: 'D', title: 'D', file: '../otro.pdf' }] }).errors[0], /nombre del PDF/);
  const ok = validateDiscipline({ ...base, documents: [{ id: 'D', title: 'D', file: 'd.pdf' }] });
  assert.equal(ok.errors.length, 0); assert.match(ok.warnings.join(), /1 preguntas sin referencia/);
});

test('la cita viaja con la pregunta y desaparece al bloquear el tema', () => {
  const n = normalizeQuestion({ ...q, ref: { status: 'ok', page: 2, quote: 'x' } });
  assert.equal(n.ref.page, 2); assert.ok(explained(n)); assert.equal(toStub(n).ref, undefined);
  assert.ok(!explained(normalizeQuestion({ ...q, ref: { status: 'duda', page: 2, quote: 'x' } })));
});
test('resalta la respuesta en la cita sin dejar pasar HTML', () => {
  assert.equal(markAnswer('Será cada <b>cinco | años</b>.', 'Cinco años'), 'Será cada &lt;b&gt;<mark>cinco · años</mark>&lt;/b&gt;.');
  assert.equal(markAnswer('Quinientos cinco', 'inco'), 'Quinientos cinco');
  assert.equal(markAnswer('Así sí', 'Sí'), 'Así sí');
});
test('el texto para la IA incluye el pasaje', () => {
  assert.match(buildStudyPrompt([{ q: normalizeQuestion({ ...q, ref: { status: 'ok', page: 2, section: '2. FRECUENCIA', quote: 'cada cinco\naños' } }) }]), /Pasaje del documento \(2\. FRECUENCIA, pág\. 2\): «cada cinco \/ años»/);
});
test('el archivo de documentos se lee por partes y detecta si está incompleto', async () => {
  const key = randomKey(), a = await sealFile(Buffer.from('uno'), key, 'p/a.bin'), b = await sealFile(Buffer.from('dos!'), key, 'p/b.bin');
  const parts = [bundleHead('p', [{ file: 'p/a.bin', size: a.length }, { file: 'p/b.bin', size: b.length }]), a, b];
  const blob = new Blob(parts), r = await readBundle(blob);
  assert.ok(r.complete); assert.equal(r.pack, 'p');
  assert.deepEqual(new Uint8Array(await blob.slice(r.files[1].start, r.files[1].start + r.files[1].size).arrayBuffer()), b);
  assert.equal((await readBundle(blob.slice(0, blob.size - 1))).complete, false);
  assert.equal(await readBundle(new Blob(['{"questions":[]} y más texto'])), null);
});
test('una corrección cambia la opción y la respuesta, y avisa si no encaja', () => {
  const t = Q('¿Cada cuánto?', ['Cada 36 meses', 'Cada 12 meses']);
  assert.deepEqual(corrected(t, { replace: { 'Cada 36 meses': 'Cada 3 meses' }, answer: 'Cada 3 meses' }), { options: ['Cada 3 meses', 'Cada 12 meses'], correctIndex: 0 });
  assert.deepEqual(corrected(t, { answer: 'Cada 12 meses' }).correctIndex, 1);
  assert.throws(() => corrected(t, { answer: 'Nunca' }), /no existe la opción/);
  assert.throws(() => corrected(t, { replace: { x: 'y' }, answer: 'y' }), /no existe la opción/);
});
