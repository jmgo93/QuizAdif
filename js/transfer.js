// Importar y exportar preguntas propias y progreso del tema activo.
// La copia de progreso no incluye el contenido de los paquetes con contraseña.
import * as db from './db.js';
import * as packs from './packs.js';
import { cleanExam } from './exam-config.js';
import { dedupeKey, extractQuestions, normalizeQuestion } from './model.js';

const BACKUP = 'quiz-progreso/1';
export const isBackup = (d) => d?.format === BACKUP;

export async function buildBackup() {
  const [qs, attempts, sessions, exams] = await Promise.all([packs.allQuestions(), packs.attempts(), packs.sessions(), packs.myExams()]);
  return {
    format: BACKUP, packId: packs.active().id, packName: packs.active().name, exportedAt: Date.now(),
    progress: qs.filter(q => q.bundled && (q.hist.seen || q.bookmarked || q.aiNote)).map(({ id, srs, hist, bookmarked, mistakeDebt, aiNote }) => ({ id, srs, hist, bookmarked, mistakeDebt, aiNote })),
    questions: qs.filter(q => !q.bundled), attempts, sessions, exams,
  };
}

export const ownQuestions = async () => (await packs.allQuestions()).filter(q => !q.bundled).map(({ srs, hist, packId, bundled, mistakeDebt, bookmarked, ...q }) => q);

const progressOf = ({ srs, hist, bookmarked, mistakeDebt }) => ({ srs, hist, bookmarked: Boolean(bookmarked), mistakeDebt: mistakeDebt ?? 0 });
/** Se queda con el progreso más avanzado de los dos. */
const best = (mine, theirs) => (theirs?.srs && (theirs.hist?.seen ?? 0) > (mine.hist?.seen ?? 0) ? progressOf(theirs) : progressOf(mine));

/** Admite listas de preguntas, copias actuales y copias de versiones anteriores de la app. */
export async function importData(data) {
  const pack = packs.active(), legacy = !data?.format && Array.isArray(data?.attempts);
  if (isBackup(data) && data.packId !== pack.id) throw new Error(`esta copia es de «${data.packName}». Abre primero ese tema.`);
  if (legacy && data.questions?.some(q => q.bundled) && pack.id !== 'adif') throw new Error('esta copia es de ADIF. Abre primero ese tema.');
  if (data?.format && !isBackup(data)) throw new Error('no es un archivo de preguntas ni una copia de progreso.');

  const existing = await packs.allQuestions();
  const byId = new Map(existing.map(q => [q.id, q]));
  const byKey = new Map(existing.map(q => [dedupeKey(q), q]));
  const scopes = new Set(packs.blocks().map(b => b.id));
  const batch = new Map(), out = { added: 0, updated: 0, bad: 0, progress: 0 };

  for (const p of data.progress ?? []) {
    const mine = byId.get(p.id);
    if (mine && p.srs && p.hist) { batch.set(mine.id, { ...mine, ...best(mine, p), aiNote: mine.aiNote ?? p.aiNote }); out.progress++; }
  }
  for (const raw of extractQuestions(data)) {
    const q = normalizeQuestion(raw);
    if (!q) { out.bad++; continue; }
    const prev = byId.get(q.id) ?? byKey.get(dedupeKey(q));
    if (prev?.bundled) { // el contenido del paquete manda; de la copia solo interesa el progreso
      batch.set(prev.id, { ...(batch.get(prev.id) ?? prev), ...best(prev, raw) }); out.progress++;
    } else if (prev) {
      batch.set(prev.id, { ...q, id: prev.id, packId: pack.id, bundled: false, scope: scopes.has(q.scope) ? q.scope : prev.scope, createdAt: prev.createdAt, ...best(prev, raw) });
      out.updated++;
    } else if (!(legacy && q.bundled)) { // preguntas retiradas del banco: no se recuperan
      // Un id que ya exista en otra disciplina se renombra para no sobrescribirla.
      const id = await db.get('questions', q.id) ? `${pack.id}:${q.id}` : q.id;
      const mine = { ...q, id, packId: pack.id, bundled: false, scope: scopes.has(q.scope) ? q.scope : packs.blocks()[0].id };
      batch.set(id, mine); byId.set(q.id, mine); byKey.set(dedupeKey(mine), mine); out.added++;
    }
  }
  if (batch.size) await db.putMany('questions', [...batch.values()]);

  for (const store of ['attempts', 'sessions']) {
    const key = (x) => `${x.at}|${x.questionId ?? ''}`;
    const have = new Set((await packs[store]()).map(key));
    const fresh = (data[store] ?? []).filter(x => Number.isFinite(x?.at) && !have.has(key(x))).map(({ id, ...x }) => ({ ...x, packId: pack.id }));
    if (fresh.length) await db.putMany(store, fresh);
  }
  if (Array.isArray(data.exams)) {
    const mine = await packs.myExams(), have = new Set(mine.map(e => e.id));
    await packs.setMyExams([...mine, ...data.exams.filter(e => e?.id && !have.has(e.id)).map(cleanExam)]);
  }
  return out;
}
