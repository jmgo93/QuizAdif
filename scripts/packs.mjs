// npm run packs — valida fuentes/, cifra cada disciplina y actualiza el catálogo packs/index.json.
import path from 'node:path';
import { existsSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { CLAVES, PACKS, listDisciplines, loadDiscipline, readJson, writeJson } from './lib/fuentes.mjs';
import { validateDiscipline } from './lib/validar.mjs';
import { randomKey, sealPack } from '../js/pack-crypto.js';

try {
  const ids = await listDisciplines();
  if (!ids.length) throw new Error('No hay disciplinas en fuentes/. Crea una con: npm run nueva -- <id> "Nombre"');
  const claves = existsSync(CLAVES) ? await readJson(CLAVES) : {};
  const packs = [];
  // Primero se valida todo: si algo falla no se publica nada a medias.
  for (const id of ids) {
    const pack = await loadDiscipline(id);
    const { errors } = validateDiscipline(pack);
    if (errors.length) throw new Error(`${id}: ${errors.length} errores (npm run validate:bank para verlos). Primero: ${errors[0]}`);
    if (!claves[id]?.passwords?.length) throw new Error(`«${id}» no tiene contraseña. Asígnala con: npm run clave -- ${id}`);
    packs.push(pack);
  }
  await mkdir(PACKS, { recursive: true });
  const catalog = [];
  for (const pack of packs) {
    const { id, questions, importar, reglas, ...info } = pack, entry = claves[id];
    // Quitar una contraseña cambia la clave de contenido: quien la usara tendrá que introducir una vigente.
    if (!entry.key || (entry.keyFor ?? []).some(p => !entry.passwords.includes(p))) entry.key = randomKey();
    entry.keyFor = [...entry.passwords];
    const payload = { ...info, id, questions: questions.map(({ _file, importada, ...q }) => q) };
    const version = createHmac('sha256', Buffer.from(entry.key, 'base64')).update(JSON.stringify([payload, entry.passwords])).digest('hex').slice(0, 16);
    const file = `${id}.pack.json`, target = path.join(PACKS, file);
    const publicInfo = { name: info.name, icon: info.icon, description: info.description, disclaimer: info.disclaimer, count: questions.length, subtopicCount: new Set(questions.map(q => q.topic)).size };
    if (existsSync(target) && (await readJson(target)).version === version) console.log(`= ${id}: sin cambios`);
    else {
      await writeFile(target, JSON.stringify(await sealPack(payload, { id, version, passwords: entry.passwords, key: entry.key, publicInfo })), 'utf8');
      console.log(`✓ ${id}: ${questions.length} preguntas, ${entry.passwords.length} contraseña(s) → packs/${file}`);
    }
    catalog.push({ id, file, version, ...publicInfo });
  }
  await writeJson(CLAVES, claves);
  await writeJson(path.join(PACKS, 'index.json'), { packs: catalog });
} catch (e) { console.error(e.message); process.exit(1); }
