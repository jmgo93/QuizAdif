import test from 'node:test';
import assert from 'node:assert/strict';
import { isSealed, openPack, sealPack, unlockKey } from '../js/pack-crypto.js';
import { contentKeyOf, parseQuestions, positional, stableId } from '../scripts/lib/docx.mjs';
import { validateDiscipline } from '../scripts/lib/validar.mjs';
import { buildQueue, examPoints, examReady } from '../js/quiz.js';
import { normalizeQuestion, toStub } from '../js/model.js';
import { readFile, readdir } from 'node:fs/promises';

const payload = { name: 'Prueba', questions: [{ enunciado: '¿Secreto?', options: ['sí', 'no'], correctIndex: 0 }] };
const seal = (passwords, extra) => sealPack(payload, { id: 'prueba', version: '1', passwords, iterations: 1000, ...extra });

test('cualquiera de las contraseñas abre el paquete y una incorrecta no', async () => {
  const pack = await seal(['primera-clave', 'segunda-ñandú']);
  assert.ok(isSealed(pack));
  for (const p of ['primera-clave', ' segunda-ñandú ', 'segunda-n\u0303andu\u0301']) assert.deepEqual(await openPack(pack, await unlockKey(pack, p)), payload);
  assert.equal(await unlockKey(pack, 'otra'), null);
});
test('el paquete no contiene ni preguntas ni contraseñas en claro', async () => {
  const text = JSON.stringify(await seal(['primera-clave']));
  assert.doesNotMatch(text, /Secreto|primera-clave/);
});
test('una clave guardada sirve tras actualizar, pero no si se rota', async () => {
  const key = Buffer.alloc(32, 7).toString('base64');
  const saved = await unlockKey(await seal(['a'], { key }), 'a');
  assert.ok(await openPack(await seal(['a', 'b'], { key }), saved));
  assert.equal(await openPack(await seal(['b']), saved), null);
});
test('un paquete no se puede hacer pasar por otro', async () => {
  const pack = await seal(['a']);
  assert.equal(await unlockKey({ ...pack, id: 'otro' }, 'a'), null);
});

const Q = (n, ok = 1) => [`¿Pregunta ${n}?`, ...[1, 2, 3, 4].map(i => `${i === ok ? '*' : ''}Opción ${n}.${i}`)];
test('importa enunciado, opciones y respuesta marcada con *', () => {
  const { questions, issues } = parseQuestions([...Q(1, 3), '2. ¿Otra?', 'a) uno', '*b) dos', 'c) tres', 'd) cuatro']);
  assert.equal(issues.length, 0);
  assert.equal(questions[0].correctIndex, 2);
  assert.deepEqual(questions[1], { enunciado: '¿Otra?', options: ['uno', 'dos', 'tres', 'cuatro'], correctIndex: 1 });
});
test('una pregunta incompleta no descuadra las siguientes, aunque todas tengan el * en el mismo sitio', () => {
  const lines = [...Q(1, 2), '¿Solo tres?', 'x', '*y', 'z', ...Array.from({ length: 30 }, (_, i) => Q(i + 10, 2)).flat()];
  const { questions } = parseQuestions(lines);
  assert.equal(questions.length, 32);
  assert.ok(questions.every(q => q.enunciado.startsWith('¿')));
});
test('lo ambiguo se aparta en lugar de adivinar la respuesta', () => {
  const { questions, issues } = parseQuestions(['¿Dos marcadas?', '*a1', '*b1', 'c1', 'd1', ...Q(2), '¿Repetida?', '*igual', 'igual', 'x', 'y', ...Q(3)]);
  assert.equal(questions.length, 2);
  assert.equal(issues.length, 2);
});
test('detecta opciones que se citan entre sí', () => {
  assert.ok(positional(['x', 'y', 'A y B son correctas', 'z']));
  assert.ok(positional(['x', 'y', 'z', 'Todas las anteriores']));
  assert.ok(!positional(['x', 'y', 'z', 'Todas son correctas']));
});
test('el id depende del contenido, no del orden de las opciones', () => {
  const a = { enunciado: '¿X?', options: ['1 mm', '2 mm'] }, b = { enunciado: '¿x?', options: ['2 mm', '1 mm.'] };
  assert.equal(stableId('p', a), stableId('p', b));
  assert.notEqual(contentKeyOf({ enunciado: '¿X?', options: ['< 5', '> 5'] }), contentKeyOf({ enunciado: '¿X?', options: ['≤ 5', '≥ 5'] }));
});

const q = (id, scope) => normalizeQuestion({ id, scope, topic: 't', enunciado: id, options: ['a', 'b'], correctIndex: 0 });
test('los simulacros respetan el reparto definido por la disciplina', () => {
  const pool = [...Array(8)].map((_, i) => q(`c${i}`, 'civil')).concat([...Array(5)].map((_, i) => q(`p${i}`, 'penal')));
  const exam = { id: 'x', parts: { civil: 6, penal: 3 } };
  const out = buildQueue(pool, { exam });
  assert.equal(out.filter(x => x.scope === 'civil').length, 6);
  assert.equal(out.filter(x => x.scope === 'penal').length, 3);
  assert.equal(examReady({ parts: { penal: 9 } }, pool), false);
  assert.equal(buildQueue(pool, { exam: { id: 'y', size: 4 } }).length, 4);
  assert.equal(examPoints(7, 3, 0), 7);
});
test('una pregunta bloqueada conserva progreso pero no contenido', () => {
  const s = toStub({ ...q('a', 'civil'), packId: 'p', bundled: true, bookmarked: true });
  assert.equal(s.enunciado, undefined); assert.equal(s.options, undefined); assert.equal(s.correctIndex, undefined);
  assert.ok(s.srs && s.hist && s.bookmarked);
});
test('la validación detecta bloques desconocidos y repetidas', () => {
  const base = { id: '1', scope: 'g', topic: 't', category: 'c', enunciado: '¿A?', options: ['a', 'b'], correctIndex: 0, _file: 'f' };
  const run = (questions) => validateDiscipline({ name: 'N', blocks: [{ id: 'g' }], questions }).errors.length;
  assert.equal(run([base]), 0);
  assert.equal(run([base, { ...base, id: '2' }]), 1);
  assert.equal(run([{ ...base, scope: 'zz' }]), 1);
});
test('todo lo publicado en packs/ está cifrado y coincide con el catálogo', async () => {
  const dir = new URL('../packs/', import.meta.url);
  const { packs } = JSON.parse(await readFile(new URL('index.json', dir), 'utf8'));
  const entries = (await readdir(dir, { withFileTypes: true })).filter(f => f.name !== 'index.json');
  const files = entries.filter(f => f.isFile()).map(f => f.name).sort();
  for (const d of entries.filter(f => f.isDirectory())) {
    assert.ok(packs.some(p => p.id === d.name), `packs/${d.name} no es de ninguna disciplina`);
    for (const f of await readdir(new URL(`${d.name}/`, dir))) {
      assert.match(f, /^[0-9a-f]{24}\.bin$/);
      assert.doesNotMatch((await readFile(new URL(`${d.name}/${f}`, dir))).subarray(0, 2048).toString('latin1'), /%PDF/);
    }
  }
  assert.deepEqual(files, packs.map(p => p.file).sort());
  for (const p of packs) {
    const pack = JSON.parse(await readFile(new URL(p.file, dir), 'utf8'));
    assert.ok(isSealed(pack) && pack.version === p.version && pack.id === p.id);
    assert.equal(pack.questions, undefined);
  }
});
