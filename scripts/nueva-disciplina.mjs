// npm run nueva -- <id> "Nombre visible" — crea fuentes/<id>/ lista para rellenar.
import path from 'node:path';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { FUENTES, checkId, writeJson } from './lib/fuentes.mjs';

const [id, name] = process.argv.slice(2);
try {
  checkId(id);
  if (!name) throw new Error('Falta el nombre. Uso: npm run nueva -- derecho-civil "Derecho Civil"');
  const dir = path.join(FUENTES, id);
  if (existsSync(path.join(dir, 'pack.json'))) throw new Error(`fuentes/${id} ya existe`);
  await mkdir(path.join(dir, 'preguntas'), { recursive: true });
  await mkdir(path.join(dir, 'documentos'));
  await writeJson(path.join(dir, 'pack.json'), {
    name, icon: '📚', description: '', disclaimer: '',
    blocks: [{ id: 'general', name: 'General', icon: '📘' }],
    exams: [{ id: 'simulacro', name: 'Simulacro', icon: '🏁', size: 20, penalty: 3 }],
    topics: {}, references: [], documents: [], importar: {},
  });
  console.log(`Creada fuentes/${id}/.\n1. Importa Word:  npm run importar -- ${id} "carpeta con .docx"   (o copia tus .json en fuentes/${id}/preguntas/)\n2. Documentos:    copia los PDF en fuentes/${id}/documentos/, añádelos a «documents» en pack.json y ejecuta npm run referencias -- ${id}   (opcional)\n3. Contraseñas:   npm run clave -- ${id} "contraseña"\n4. Publica:       npm run packs`);
} catch (e) { console.error(e.message); process.exit(1); }
