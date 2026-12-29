// Perfiles locales: cada usuario del dispositivo tiene su propia base de datos.
// Separan el progreso, no lo protegen: cualquiera con acceso al dispositivo puede cambiar de perfil.
const LIST = 'quizPerfiles', ACTIVE = 'quizPerfilActivo', BASE = 'quizmaster';
const storage = globalThis.localStorage;
const FIRST = { id: '', name: 'Usuario 1' }; // usa la base de datos original: conserva lo ya guardado

export function profiles() {
  try { const l = JSON.parse(storage.getItem(LIST)); if (Array.isArray(l) && l.length) return l; } catch { /* sin perfiles */ }
  return [FIRST];
}
const save = (l) => storage.setItem(LIST, JSON.stringify(l));
const activeId = storage?.getItem(ACTIVE) ?? ''; // se fija al cargar: cada pestaña sigue con el suyo
export const activeProfile = () => { const l = storage ? profiles() : [FIRST]; return l.find(p => p.id === activeId) ?? l[0]; };
export const dbNameOf = (id) => (id ? `${BASE}-${id}` : BASE);

const cleanName = (n) => String(n ?? '').trim().slice(0, 40);
export function switchProfile(id) { storage.setItem(ACTIVE, id); location.hash = '#/home'; location.reload(); }
export function createProfile(name) {
  if (!cleanName(name)) throw new Error('Escribe un nombre');
  const p = { id: `u${Date.now().toString(36)}`, name: cleanName(name) };
  save([...profiles(), p]);
  return p;
}
export function renameProfile(id, name) {
  if (cleanName(name)) save(profiles().map(p => (p.id === id ? { ...p, name: cleanName(name) } : p)));
}
export async function deleteProfile(id) {
  if (id === activeProfile().id) throw new Error('Cambia a otro perfil antes de borrar este');
  await new Promise((res, rej) => {
    const r = indexedDB.deleteDatabase(dbNameOf(id));
    r.onsuccess = res; r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error('Ese perfil está abierto en otra pestaña'));
  });
  save(profiles().filter(p => p.id !== id));
  await (await import('./reminders.js')).removeReminder(id).catch(() => {});
}
