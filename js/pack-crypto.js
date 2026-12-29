// Cifrado de paquetes. Lo comparten la app (navegador) y los scripts (Node ≥ 20): solo usa Web Crypto.
//
// Cada paquete se cifra con una clave de contenido aleatoria (AES-256-GCM). Esa clave se guarda
// «envuelta» una vez por contraseña (PBKDF2-SHA256), así que un paquete admite varias contraseñas
// y ninguna de ellas, ni las preguntas, aparecen en claro en el archivo publicado.

export const PACK_FORMAT = 'quiz-pack/1';
const ITERATIONS = 600_000;
const enc = new TextEncoder(), dec = new TextDecoder();

export const toB64 = (buf) => {
  const bytes = new Uint8Array(buf); let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
export const fromB64 = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const randomKey = () => toB64(crypto.getRandomValues(new Uint8Array(32)));

const cleanPassword = (p) => String(p).normalize('NFC').trim();
const pipe = async (data, stream) => new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer());

async function wrappingKey(password, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', enc.encode(cleanPassword(password)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const contentKey = (raw, usages) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, usages);

export const isSealed = (p) => p?.format === PACK_FORMAT && Boolean(p.data);

/** payload: contenido completo del paquete. publicInfo: lo que se verá sin contraseña. */
export async function sealPack(payload, { id, version, passwords, key = randomKey(), publicInfo = {}, iterations = ITERATIONS }) {
  if (!passwords?.length) throw new Error(`El paquete «${id}» necesita al menos una contraseña.`);
  const aad = enc.encode(id), rawKey = fromB64(key);
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const body = await pipe(enc.encode(JSON.stringify(payload)), new CompressionStream('gzip'));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, await contentKey(rawKey, ['encrypt']), body);
  const keys = [];
  for (const password of passwords) {
    const kiv = crypto.getRandomValues(new Uint8Array(12));
    const wrapped = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: kiv, additionalData: aad }, await wrappingKey(password, salt, iterations), rawKey);
    keys.push({ iv: toB64(kiv), wrapped: toB64(wrapped) });
  }
  return { ...publicInfo, format: PACK_FORMAT, id, version, kdf: { name: 'PBKDF2-SHA256', iterations, salt: toB64(salt) }, keys, iv: toB64(iv), data: toB64(data) };
}

/** Devuelve la clave de contenido (no extraíble) o null si la contraseña no corresponde a ninguna ranura. */
export async function unlockKey(pack, password) {
  const wk = await wrappingKey(password, fromB64(pack.kdf.salt), pack.kdf.iterations);
  for (const slot of pack.keys) {
    try {
      const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(slot.iv), additionalData: enc.encode(pack.id) }, wk, fromB64(slot.wrapped));
      return await contentKey(raw, ['decrypt']);
    } catch { /* no es esta ranura */ }
  }
  return null;
}

/** Descifra el contenido. Devuelve null si la clave ya no sirve (contraseña revocada). */
export async function openPack(pack, key) {
  let body;
  try {
    body = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(pack.iv), additionalData: enc.encode(pack.id) }, key, fromB64(pack.data));
  } catch { return null; }
  return JSON.parse(dec.decode(await pipe(body, new DecompressionStream('gzip'))));
}
