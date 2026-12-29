// Cuándo y qué recordar. Es un script clásico porque lo comparten la app, el service worker y las pruebas.
// Registro: { id, name, on, time: 'HH:MM', days: [0-6] (0 = domingo), last: ms | null, shown: ms }
(() => {
  const DAY = 86400000;
  const midnight = (ms) => new Date(ms).setHours(0, 0, 0, 0);
  /** Días naturales sin practicar (0 = hoy ya se ha practicado); null si nunca. */
  const idleDays = (last, now = Date.now()) => (last ? Math.max(0, Math.round((midnight(now) - midnight(last)) / DAY)) : null);
  const slotOn = (rec, base, offset) => {
    const [h, m] = rec.time.split(':').map(Number), d = new Date(base);
    d.setDate(d.getDate() + offset); d.setHours(h, m, 0, 0);
    return rec.days.includes(d.getDay()) ? d.getTime() : null;
  };
  const nextAt = (rec, now = Date.now()) => {
    if (rec.on) for (let i = 0; i <= 7; i++) { const s = slotOn(rec, now, i); if (s && s > now) return s; }
    return null;
  };
  /**
   * ¿Toca avisar? Se avisa de la última hora ya cumplida si no se mostró ni se ha practicado desde ese día.
   * El navegador puede despertar tarde al service worker: se recupera el aviso hasta 24 h después, nunca de madrugada.
   */
  const isDue = (rec, now = Date.now()) => {
    if (!rec.on) return false;
    const slot = [0, -1].map(i => slotOn(rec, now, i)).find(s => s && s <= now);
    if (!slot || now - slot > DAY || rec.shown >= slot || idleDays(rec.last, now) === 0 || rec.last >= midnight(slot)) return false;
    const hour = new Date(now).getHours();
    return now - slot < 2 * 3600e3 || (hour >= 9 && hour < 22);
  };
  const message = (rec, now = Date.now()) => {
    const n = idleDays(rec.last, now), who = rec.many ? `${rec.name}: ` : '';
    if (n === null) return { title: `${who}¿Empezamos a practicar?`, body: 'Con 10 preguntas al día es suficiente para empezar.' };
    if (n <= 1) return { title: `${who}Hoy aún no has practicado`, body: 'Un repaso corto mantiene tu racha.' };
    return { title: `${who}Llevas ${n} días sin practicar`, body: n < 7 ? 'Retómalo con un repaso de 10 preguntas.' : 'Vuelve poco a poco: 10 preguntas bastan para retomar el ritmo.' };
  };
  globalThis.Recordatorio = { idleDays, nextAt, isDue, message };
})();
