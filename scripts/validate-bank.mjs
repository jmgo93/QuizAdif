// npm run validate:bank — valida todas las disciplinas de fuentes/.
import { listDisciplines, loadDiscipline } from './lib/fuentes.mjs';
import { validateDiscipline } from './lib/validar.mjs';

const ids = await listDisciplines();
if (!ids.length) console.warn('AVISO: no hay fuentes/ en este equipo (no se publica en git), así que NO se ha validado ninguna pregunta.');
let failed = false;
for (const id of ids) {
  const pack = await loadDiscipline(id);
  const { errors, warnings } = validateDiscipline(pack);
  if (errors.length) { failed = true; console.error(`✕ ${id}: ${errors.length} errores\n  ${errors.join('\n  ')}`); }
  else console.log(`✓ ${id}: ${pack.questions.length} preguntas, ${new Set(pack.questions.map(q => q.topic)).size} temas${warnings.length ? ` (${warnings.join('; ')})` : ''}`);
}
if (failed) process.exit(1);
