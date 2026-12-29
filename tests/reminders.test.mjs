import test from 'node:test';
import assert from 'node:assert/strict';
import '../js/reminder-core.js';
import { calendarFile } from '../js/reminders.js';

const R = globalThis.Recordatorio, at = (d, h = 0, m = 0) => new Date(2026, 11, d, h, m).getTime(); // 28-12-2026 es lunes
const rec = (x = {}) => ({ id: 'principal', name: 'Ana', on: true, time: '20:00', days: [0, 1, 2, 3, 4, 5, 6], last: at(26, 23), shown: 0, ...x });

test('días sin practicar: cuenta días naturales, no horas', () => {
  assert.equal(R.idleDays(at(28, 23, 59), at(29, 0, 1)), 1);
  assert.equal(R.idleDays(at(26, 8), at(29, 7)), 3);
  assert.equal(R.idleDays(at(29, 1), at(29, 22)), 0);
  assert.equal(R.idleDays(null), null);
  assert.equal(R.idleDays(new Date(2026, 2, 28, 12).getTime(), new Date(2026, 2, 30, 0, 30).getTime()), 2); // cambio de hora
});
test('avisa a la hora elegida y una sola vez', () => {
  assert.equal(R.isDue(rec({ shown: at(28, 21) }), at(29, 19, 59)), false);
  assert.equal(R.isDue(rec({ shown: at(28, 21) }), at(29, 20)), true);
  assert.equal(R.isDue(rec({ shown: at(29, 20) }), at(29, 20, 5)), false);
});
test('no avisa si está apagado, si ya se ha practicado o si no es un día elegido', () => {
  assert.equal(R.isDue(rec({ on: false }), at(29, 20)), false);
  assert.equal(R.isDue(rec({ last: at(29, 9) }), at(29, 20)), false);
  assert.equal(R.isDue(rec({ days: [3] }), at(29, 20)), false);
});
test('recupera un aviso perdido al día siguiente, pero no de madrugada ni si ya se practicó', () => {
  assert.equal(R.isDue(rec(), at(29, 3)), false);
  assert.equal(R.isDue(rec(), at(29, 10)), true);
  assert.equal(R.isDue(rec({ last: at(28, 22) }), at(29, 10)), false);
});
test('el mensaje dice cuántos días llevas sin practicar', () => {
  assert.equal(R.message(rec(), at(29, 20)).title, 'Llevas 3 días sin practicar');
  assert.equal(R.message(rec({ last: at(28, 9), many: true }), at(29, 20)).title, 'Ana: Hoy aún no has practicado');
  assert.match(R.message(rec({ last: null }), at(29, 20)).title, /Empezamos/);
});
test('siguiente aviso: hoy si aún no ha pasado la hora, o el próximo día elegido', () => {
  assert.equal(R.nextAt(rec(), at(29, 19)), at(29, 20));
  assert.equal(R.nextAt(rec({ days: [1] }), at(28, 21)), new Date(2027, 0, 4, 20).getTime());
  assert.equal(R.nextAt(rec({ on: false }), at(29, 19)), null);
});
test('calendario: repetición semanal que empieza en un día elegido', () => {
  const ics = calendarFile({ time: '07:30', days: [5, 1] }, new Date(2026, 11, 29, 12));
  for (const x of ['DTSTART:20270101T073000', 'RRULE:FREQ=WEEKLY;BYDAY=FR,MO', 'BEGIN:VALARM']) assert.ok(ics.includes(x), x);
  assert.ok(ics.split('\r\n').length > 10);
});
