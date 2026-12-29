import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../js/analytics.js';
import { buildStudyPrompt, parseExplanations } from '../js/ai-study.js';
import { normalizeQuestion, DAY } from '../js/model.js';
import { collectionState } from '../js/packs.js';

const NOW = new Date(2026, 11, 29, 12).getTime();
const Q = (id, topic, extra = {}) => ({ ...normalizeQuestion({ id, topic, scope: 'g', enunciado: `¿${id}?`, options: ['uno', 'dos', 'tres'], correctIndex: 0 }), ...extra });
const ans = (questionId, correct, ago = 0, extra = {}) => ({ questionId, scope: 'g', correct, selectedIndex: correct ? 0 : 1, at: NOW - ago, ...extra });
const seen = { hist: { seen: 1, correct: 0, incorrect: 1, streak: 0 } };

test('las respuestas en blanco no cuentan como fallo', () => {
  const o = A.overview([Q('a', 'T')], [ans('a', true), ans('a', false, 1, { selectedIndex: null })], [], 30, NOW);
  assert.equal(o.rate, 100); assert.equal(o.answers, 1);
});
test('compara con el periodo anterior solo si hay datos en ambos', () => {
  const cur = Array.from({ length: 10 }, (_, i) => ans('a', i < 8, i)), prev = Array.from({ length: 10 }, (_, i) => ans('a', i < 5, 8 * DAY + i));
  assert.equal(A.overview([Q('a', 'T')], [...cur, ...prev], [], 7, NOW).rateDelta, 30);
  assert.equal(A.overview([Q('a', 'T')], cur, [], 7, NOW).rateDelta, null);
});
test('subtemas: ordena del más flojo al más fuerte y deja sin datos al final', () => {
  const t = A.topicStats([Q('a', 'Fuerte'), Q('b', 'Flojo'), Q('c', 'Nuevo')], [ans('a', true), ans('b', false)]);
  assert.deepEqual(t.map(x => x.topic), ['Flojo', 'Fuerte', 'Nuevo']); assert.equal(t[2].rate, null);
});
test('nota de exámenes antiguos y nuevos con su penalización', () => {
  const [a, b] = A.examHistory([{ mode: 'exam', at: 2, total: 10, answered: 10, correct: 7, incorrect: 3, penalty: 0, grade: 7 }, { mode: 'exam', at: 1, total: 10, answered: 9, correct: 6 }, { mode: 'practice', at: 3, total: 5 }]);
  assert.equal(a.grade, 5); assert.equal(a.blank, 1); assert.equal(b.grade, 7);
});
test('nota estimada: pondera bloques, resta fallos y exige datos suficientes', () => {
  const list = Array.from({ length: 40 }, (_, i) => ans('a', i % 4 !== 0, i));
  assert.equal(A.expectedGrade({ parts: { g: 10 }, penalty: 3 }, list).grade.toFixed(3), ((0.75 - 0.25 / 3) * 10).toFixed(3));
  assert.equal(A.expectedGrade({ parts: { g: 10, otro: 5 } }, list), null);
});
test('la actividad diaria cuadra con el total del periodo', () => {
  const list = Array.from({ length: 50 }, (_, i) => ans('a', i % 2 === 0, i * DAY / 4));
  const d = A.dailyActivity(list, 30, NOW);
  assert.equal(d.length, 30); assert.equal(d.reduce((n, x) => n + x.correct + x.incorrect, 0), 50);
  assert.ok(A.dailyActivity(list, 90, NOW).length < 20);
});
test('recomendaciones: con pocos datos no saca conclusiones; con datos prioriza', () => {
  const qs = Array.from({ length: 30 }, (_, i) => Q(`f${i}`, i < 15 ? 'Flojo' : 'Sin tocar', i < 15 ? { ...seen, mistakeDebt: 2 } : {}));
  assert.deepEqual(A.recommendations({ questions: qs, attempts: [ans('f1', false)], sessions: [] }, NOW).map(r => r.id), ['datos']);
  const attempts = Array.from({ length: 30 }, (_, i) => ans(`f${i % 15}`, false, i * 1000));
  const ids = A.recommendations({ questions: qs, attempts, sessions: [], exams: [{ id: 'x' }] }, NOW).map(r => r.id);
  assert.deepEqual(ids.slice(0, 3), ['repetidos', 'flojo:Flojo', 'pendientes']); assert.ok(ids.includes('sin-empezar'));
  const r = A.recommendations({ questions: qs, attempts, sessions: [] }, NOW); assert.ok(r.every(x => x.why && x.action));
});
test('la exportación a IA lleva opciones, respuesta, mi error y la orden de no inventar', () => {
  const text = buildStudyPrompt([{ q: Q('a', 'T'), selected: 1, times: 2 }], { mode: 'explicar', packName: 'Medicina', references: ['Manual X'] });
  for (const x of ['¿a?', 'A) uno', 'Respuesta del banco: A', 'equivocada: B (la he fallado 2 veces)', 'Manual X', 'Medicina', 'ni inventes citas']) assert.ok(text.includes(x), x);
  assert.ok(!buildStudyPrompt([{ q: Q('a', 'T'), selected: 1 }], { withAnswers: false }).includes('equivocada: B'));
});
test('lee explicaciones aunque la IA añada texto alrededor y normaliza el veredicto', () => {
  const [e] = parseExplanations('Claro:\n```json\n{"explicaciones":[{"id":"a","veredicto":"raro","explicacion":"Porque sí","cita":"p. 3"},{"id":"b"}]}\n```');
  assert.equal(e.id, 'a'); assert.equal(e.note.verdict, 'no_consta'); assert.equal(e.note.cite, 'p. 3');
  assert.throws(() => parseExplanations('hola'));
});
test('una colección opcional empieza apagada salvo que ya se hubiera trabajado', () => {
  const defs = [{ id: 'doc' }, { id: 'ant', optional: true }], q = (hist) => [{ ...Q('a', 'T'), bundled: true, collection: 'ant', ...hist }];
  assert.deepEqual(collectionState(q({}), null, defs).map(c => c.on), [true, false]);
  assert.equal(collectionState(q(seen), null, defs)[1].on, true);
  assert.equal(collectionState(q(seen), { ant: false }, defs)[1].on, false);
});
