import test from 'node:test';
import assert from 'node:assert/strict';
import { EXAM_DEFAULTS, cleanExam, describeExam, examPlan, pickExam } from '../js/exam-config.js';
import { normalizeQuestion } from '../js/model.js';

const Q = (id, topic, extra = {}) => ({ ...normalizeQuestion({ id, topic, questionType: 'Test', enunciado: `¿${id}?`, options: ['a', 'b'], correctIndex: 0 }), ...extra });
const bank = [...Array.from({ length: 60 }, (_, i) => Q(`g${i}`, 'Grande')), ...Array.from({ length: 30 }, (_, i) => Q(`m${i}`, 'Medio')), ...Array.from({ length: 4 }, (_, i) => Q(`p${i}`, 'Pequeño'))];
const cfg = (x) => cleanExam({ ...EXAM_DEFAULTS, ...x });
const per = (list) => list.reduce((o, q) => ({ ...o, [q.topic]: (o[q.topic] ?? 0) + 1 }), {});

test('reparto equilibrado: mismo número por subtema y compensa el que se queda corto', () => {
  assert.deepEqual(per(pickExam(bank, cfg({ size: 9 }))), { Grande: 3, Medio: 3, Pequeño: 3 });
  const out = pickExam(bank, cfg({ size: 30 })), n = per(out);
  assert.equal(out.length, 30); assert.equal(n['Pequeño'], 4); assert.equal(new Set(out.map(q => q.id)).size, 30);
});
test('reparto proporcional: respeta el peso y cuadra el total', () => {
  for (const size of [1, 7, 47, 93, 94]) assert.equal(pickExam(bank, cfg({ size, split: 'proportional' })).length, size);
  assert.deepEqual(per(pickExam(bank, cfg({ size: 47, split: 'proportional' }))), { Grande: 30, Medio: 15, Pequeño: 2 });
});
test('a medida: usa lo pedido, avisa de lo que falta e ignora subtemas no elegidos', () => {
  const c = cfg({ split: 'custom', counts: { Grande: 5, Pequeño: 10, Medio: 3 }, topics: ['Grande', 'Pequeño'] }), plan = examPlan(bank, c);
  assert.equal(plan.size, 9); assert.equal(plan.missing, 6); assert.deepEqual(per(pickExam(bank, c)), { Grande: 5, Pequeño: 4 });
});
test('filtros: subtemas, tipo y estado; sin subtemas no hay examen', () => {
  assert.equal(examPlan(bank, cfg({ topics: [] })).size, 0);
  assert.equal(examPlan(bank, cfg({ types: ['Otro'] })).size, 0);
  const some = [Q('x', 'T', { mistakeDebt: 2 }), Q('y', 'T')];
  assert.deepEqual(pickExam(some, cfg({ state: 'mistakes' })).map(q => q.id), ['x']);
});
test('priorizar pone antes lo que peor se lleva, sin dejar de completar el examen', () => {
  const list = [...Array.from({ length: 20 }, (_, i) => Q(`n${i}`, 'T')), Q('mal', 'T', { mistakeDebt: 2, hist: { seen: 2, correct: 0, incorrect: 2, streak: 0 } })];
  for (let i = 0; i < 20; i++) assert.ok(pickExam(list, cfg({ state: 'priority', size: 3 })).some(q => q.id === 'mal'));
  assert.equal(pickExam(list, cfg({ state: 'priority', size: 21 })).length, 21);
});
test('un examen guardado o importado con valores absurdos se corrige', () => {
  const c = cleanExam({ id: 7, name: '  ', size: 9999, penalty: -2, pass: 'x', minutes: 1e9, state: 'constructor', split: 'nada', topics: 'T', counts: { T: 'x' } });
  assert.deepEqual([c.id, c.name, c.size, c.penalty, c.pass, c.minutes, c.state, c.split, c.topics, c.counts.T], ['7', 'Mi examen', 200, 0, 5, 600, 'all', 'balanced', null, 0]);
  assert.match(describeExam(cfg({ size: 1, topics: ['T'], minutes: 30 })), /1 pregunta · 1 subtema · cada 3 fallos restan 1 acierto · 30 min/);
});
