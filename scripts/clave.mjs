// npm run clave -- <disciplina> ["contraseña" ...] [--quitar "contraseña"] — gestiona las contraseñas.
// Sin contraseñas, genera una aleatoria. Después hay que ejecutar: npm run packs
import { existsSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import { CLAVES, checkId, listDisciplines, readJson, writeJson } from './lib/fuentes.mjs';

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // sin caracteres que se confundan
const generate = () => Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')).join('-');
const clean = (p) => p.normalize('NFC').trim();

try {
  const [id, ...rest] = process.argv.slice(2);
  checkId(id);
  if (!(await listDisciplines()).includes(id)) throw new Error(`No existe la disciplina «${id}» en fuentes/`);
  const at = rest.indexOf('--quitar');
  const add = (at < 0 ? rest : rest.slice(0, at)).map(clean), remove = at < 0 ? [] : rest.slice(at + 1).map(clean);
  const all = existsSync(CLAVES) ? await readJson(CLAVES) : {};
  const entry = all[id] ??= { passwords: [] };
  for (const p of remove) if (!entry.passwords.includes(p)) throw new Error('La contraseña que quieres quitar no existe');
  if (!add.length && !remove.length) add.push(generate());
  for (const p of add) if (p.length < 10) throw new Error('Usa al menos 10 caracteres: el archivo cifrado es público y una contraseña corta se puede adivinar probando.');
  entry.passwords = [...new Set([...entry.passwords.filter(p => !remove.includes(p)), ...add])];
  if (!entry.passwords.length) throw new Error('No puedes quitar la última contraseña: añade otra a la vez.');
  await writeJson(CLAVES, all);
  console.log(`Contraseñas de «${id}»:\n${entry.passwords.map(p => `  ${p}`).join('\n')}\n\nPara aplicarlas: npm run packs`);
} catch (e) { console.error(e.message); process.exit(1); }
