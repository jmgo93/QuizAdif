// Recordatorios de estudio en este dispositivo. No hay servidor: avisa la app abierta o, donde existe
// Periodic Background Sync, el service worker. El calendario cubre el resto de casos.
import './reminder-core.js';
import * as db from './db.js';
import { activeProfile, profiles } from './profiles.js';

const core = globalThis.Recordatorio, TAG = 'recordatorio';
export const { idleDays, nextAt } = core;
export const DEFAULT = { on: false, time: '20:00', days: [1, 2, 3, 4, 5, 6, 0], shown: 0 };

// Base de datos aparte: el service worker debe leer los recordatorios de todos los perfiles.
const store = (mode, fn) => new Promise((res, rej) => {
  const r = indexedDB.open('quiz-recordatorios', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('r', { keyPath: 'id' });
  r.onerror = () => rej(r.error);
  r.onsuccess = () => {
    const t = r.result.transaction('r', mode), q = fn(t.objectStore('r'));
    t.oncomplete = () => { r.result.close(); res(q.result); };
    t.onerror = () => { r.result.close(); rej(t.error); };
  };
});
const keyOf = (id) => id || 'principal';
export const getReminder = async () => ({ ...DEFAULT, ...(await store('readonly', s => s.get(keyOf(activeProfile().id)))) });
export const removeReminder = (profileId) => store('readwrite', s => s.delete(keyOf(profileId)));

export async function saveReminder(change) {
  const me = activeProfile(), rec = { ...await getReminder(), ...change, id: keyOf(me.id), name: me.name, many: profiles().length > 1, last: await db.lastAttemptAt() };
  // Al activarlo o cambiar la hora no se avisa de una hora que ya pasó.
  if (change.on || change.time || change.days) rec.shown = Date.now();
  await store('readwrite', s => s.put(rec));
  await background(rec.on);
  schedule();
  return rec;
}

/** Qué permite este navegador: 'none' | 'install' (iPhone sin instalar) | 'denied' | 'ask' | 'open' (solo con la app abierta) | 'background'. */
export async function support() {
  if (!('Notification' in globalThis) || !('serviceWorker' in navigator)) return isIOS() && !isInstalled() ? 'install' : 'none';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission === 'default') return 'ask';
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg && 'periodicSync' in reg && (await navigator.permissions.query({ name: 'periodic-background-sync' })).state === 'granted') return 'background';
  } catch { /* sin segundo plano */ }
  return 'open';
}
export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

/** Debe llamarse desde un toque del usuario: el navegador solo entonces muestra su pregunta. */
export async function enable(change = {}) {
  if (!('Notification' in globalThis)) return false;
  if (await Notification.requestPermission() !== 'granted') return false;
  await saveReminder({ ...change, on: true });
  return true;
}
async function background(on) {
  try {
    const { periodicSync } = (await navigator.serviceWorker?.getRegistration()) ?? {};
    if (!on && (await store('readonly', s => s.getAll())).some(r => r.on)) return; // otro perfil aún lo usa
    if (on) await periodicSync?.register(TAG, { minInterval: 12 * 3600e3 }); else await periodicSync?.unregister(TAG);
  } catch { /* el navegador no lo permite: queda el aviso con la app abierta */ }
}

let timer;
/** Con la app abierta (aunque esté minimizada) el aviso sale a su hora. */
export async function schedule() {
  clearTimeout(timer);
  const rec = await getReminder();
  if (!rec.on || Notification.permission !== 'granted') return;
  (await navigator.serviceWorker.ready).active?.postMessage(TAG); // comprueba si hay algún aviso pendiente
  const at = nextAt(rec); if (!at) return;
  timer = setTimeout(schedule, Math.min(at - Date.now() + 500, 6 * 3600e3)); // el tope corrige suspensiones y cambios de hora
}
export async function startReminders() {
  if (!('Notification' in globalThis) || !('serviceWorker' in navigator)) return;
  const sync = async () => { const rec = await getReminder(); if (rec.on) { const last = await db.lastAttemptAt(); if (last !== rec.last) await store('readwrite', s => s.put({ ...rec, last })); } };
  await sync(); schedule();
  db.onChange(sync);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(); });
}
export async function testNotification() {
  await (await navigator.serviceWorker.ready).showNotification('Así te avisará QuizMaster', { body: 'Puedes cambiar la hora cuando quieras en Ajustes.', icon: './icons/icon-192.png', badge: './icons/badge-96.png', tag: 'prueba', data: { url: './index.html#/settings' } });
}

/** Aviso repetido para el calendario del móvil u ordenador: suena aunque la app esté cerrada. */
export function calendarFile({ time, days }, now = new Date(), url = '') {
  const NAMES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'], two = (n) => String(n).padStart(2, '0'), start = new Date(now);
  while (!days.includes(start.getDay())) start.setDate(start.getDate() + 1); // la primera cita debe caer en un día elegido
  const day = `${start.getFullYear()}${two(start.getMonth() + 1)}${two(start.getDate())}`, stamp = now.toISOString().replace(/[-:]|\.\d+/g, '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//QuizMaster//ES', 'BEGIN:VEVENT', 'UID:recordatorio@quizmaster', `DTSTAMP:${stamp}`,
    `DTSTART:${day}T${time.replace(':', '')}00`, 'DURATION:PT15M', `RRULE:FREQ=WEEKLY;BYDAY=${days.map(d => NAMES[d]).join(',')}`,
    'SUMMARY:Practicar con QuizMaster', ...(url ? [`URL:${url}`] : []), 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Practicar con QuizMaster', 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}
