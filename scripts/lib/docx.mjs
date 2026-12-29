// Lectura de cuestionarios en Word (.docx) sin dependencias.
// Formato esperado: una línea con el enunciado, 4 líneas de opciones y un * delante de la correcta.
import { inflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';

/** Extrae una entrada de un ZIP leyendo su directorio central. */
export function unzipEntry(buf, name) {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('El archivo no es un .docx válido');
  let p = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0; n--) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), skip = buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    if (buf.toString('utf8', p + 46, p + 46 + nameLen) === name) {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const raw = buf.subarray(start, start + size);
      return method === 0 ? raw : inflateRawSync(raw);
    }
    p += 46 + nameLen + skip;
  }
  throw new Error(`El .docx no contiene ${name}`);
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeXml = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e) =>
  e[0] !== '#' ? ENTITIES[e] ?? all : String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))));

export function docxLines(buf) {
  const xml = unzipEntry(buf, 'word/document.xml').toString('utf8');
  const lines = [];
  for (const [p] of xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
    let text = '';
    for (const m of p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:(br|cr|tab|noBreakHyphen)(?: [^>]*)?\/>/g)) {
      text += m[2] ? (m[2] === 'tab' ? ' ' : m[2] === 'noBreakHyphen' ? '-' : '\n') : decodeXml(m[1]);
    }
    lines.push(...text.split('\n'));
  }
  return lines.map(l => l.replace(/[\s\u00a0\u200b]+/g, ' ').trim())
    .flatMap(l => l.split(/(?<=\?) (?=a\) )/)) // «¿…? a) primera opción» en una sola línea
    .filter(Boolean);
}

const starred = (l) => l.startsWith('*');
const cleanOption = (l) => l.replace(/^\*\s*/, '').replace(/^[a-d]\s*[).]\s*(?=\S)/i, '').trim();
const cleanStatement = (l) => l.replace(/^[¿.\s]*\d{1,3}\s*[.)-]+\s*(?=\D)/, '').replace(/^\d+\s*(?=¿)/, '').replace(/^[.\s]+/, '').trim();
/** Opciones que aluden a otras por su posición: barajarlas cambiaría la respuesta. */
export const positional = (options) => options.some(o =>
  /\banterior(es)?\b|\b[a-d]\)?,? (y|e|o) [a-d]\b\)?|\b(primera|segunda|tercera|cuarta)\b.*\b(correctas?|ciertas?|falsas?|verdaderas?)\b|\b(ambas|las (dos|tres)) (respuestas|opciones|son)\b/i.test(o));

const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9<>≤≥+\-,.%]+/g, ' ').replace(/[.,\s]+$/, '').trim();
export const contentKeyOf = (q) => norm(q.enunciado) + '|' + q.options.map(norm).sort().join('|');
export const stableId = (prefix, q) => `${prefix}-${createHash('sha256').update(contentKeyOf(q)).digest('hex').slice(0, 14)}`;

// --- Segmentación ---------------------------------------------------------------
// Cortar cada 5 líneas descuadra todo lo que sigue a una línea de más o de menos, y el resultado
// parece válido con la respuesta cambiada. Por eso se elige el reparto de menor coste de TODO el documento.
const looksAsked = (l) => /[¿?]/.test(l) || /(:|…|[….]{2,})$/.test(l) || /^((a|de|en|por|con|para) )?(qu[eé]|qui[eé]n(es)?|cu[aá]l(es)?|d[oó]nde|c[oó]mo)\b/i.test(l);
const quoted = (l) => /^[“"«]/.test(l) && /[”“"»]$/.test(l);
const letter = (l) => /^\*?\s*([a-f])\s*\)/i.exec(l)?.[1].toLowerCase();
// ¿La línea b es la continuación del enunciado a, partido con un salto de línea?
const continues = (a, b) => !/[?:.…]$/.test(a) && !letter(b) && !starred(b)
  && (/^[a-záéíóúñ]/.test(b) || /(…|[….]{2,})$/.test(b) || (/^[“«]/.test(a) && !/[”»]/.test(a) && /[”“»]$/.test(b)));

function blockCost(statement, options) {
  let cost = { 2: 9, 3: 6, 4: 0, 5: 6, 6: 9 }[options.length];
  if (starred(statement)) cost += 14;
  if (!looksAsked(statement)) cost += 1.5;
  if (letter(statement)) cost += 8;
  if (/^\*?(todas|ninguna|cualquiera|ambas)\b/i.test(statement)) cost += 6;
  if (options.filter(starred).length !== 1) cost += 8;
  options.forEach((o, n) => {
    if (/^\*?\s*¿|\?$/.test(o)) cost += 5; else if (/:$/.test(o) || quoted(o)) cost += 3;
    const l = letter(o); if (l && l !== 'abcdef'[n]) cost += 3;
  });
  return cost;
}

/** Convierte líneas en preguntas. Lo dudoso se devuelve en `issues`; nunca se adivina la correcta. */
export function parseQuestions(lines) {
  const SKIP = 10, best = Array(lines.length + 1);
  best[lines.length] = { cost: 0 };
  for (let i = lines.length - 1; i >= 0; i--) {
    best[i] = { cost: SKIP + best[i + 1].cost, next: i + 1 };
    const heads = [[lines[i], i + 1, 0]];
    if (i + 1 < lines.length && (continues(lines[i], lines[i + 1]) || quoted(lines[i]))) heads.push([`${lines[i]} ${lines[i + 1]}`, i + 2, 1]);
    for (const [statement, from, extra] of heads) for (let k = 2; k <= 6 && from + k <= lines.length; k++) {
      const options = lines.slice(from, from + k);
      const cost = extra + blockCost(statement, options) + best[from + k].cost;
      if (cost < best[i].cost) best[i] = { cost, next: from + k, statement, options };
    }
  }
  const questions = [], issues = [];
  for (let i = 0; i < lines.length; i = best[i].next) {
    const { statement, options, next } = best[i];
    const report = (motivo) => issues.push({ motivo, lineas: lines.slice(i, next) });
    if (!statement) { report('Línea suelta: no pertenece a ninguna pregunta'); continue; }
    const marks = options.filter(starred).length;
    if (marks !== 1) { report(marks ? 'Hay más de una respuesta marcada con *' : 'No hay ninguna respuesta marcada con *'); continue; }
    if (starred(statement)) { report('El enunciado lleva *'); continue; }
    const correct = cleanOption(options.find(starred));
    const clean = options.map(cleanOption), same = (a, b) => norm(a) === norm(b) && a.replace(/\W/g, '') === b.replace(/\W/g, '');
    if (clean.filter(o => same(o, correct)).length > 1) { report('La respuesta correcta aparece repetida entre las opciones'); continue; }
    const unique = clean.filter((o, n) => !/^[-–.]*$/.test(o) && clean.findIndex(x => same(x, o)) === n);
    if (unique.length < 2) { report('Menos de dos opciones distintas'); continue; }
    questions.push({ enunciado: cleanStatement(statement), options: unique, correctIndex: unique.indexOf(correct) });
  }
  return { questions, issues };
}
