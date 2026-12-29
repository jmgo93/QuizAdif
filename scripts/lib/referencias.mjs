// Une cada pregunta con el pasaje del documento que la responde. Lo automático se completa con la
// revisión humana de referencias-revisadas.json, que siempre manda.
import { plain, locate, locateInSection, passage } from './localizar.mjs';

const squash = (s) => plain(s).replace(/[^a-z0-9≤≥%]+/g, ' ').trim();
const fail = (m) => { throw new Error(m); };

/** Texto literal («inicio…fin») en una página → renglones que ocupa. */
function findText(index, page, text) {
  const rows = index.lines.map((l, i) => ({ i, t: squash(l.text) })).filter(r => index.lines[r.i].page === page);
  if (!rows.length) fail(`la página ${page} no tiene texto`);
  let all = ''; const at = [];
  for (const r of rows) { if (all) { all += ' '; at.push(r.i); } for (let k = 0; k < r.t.length; k++) at.push(r.i); all += r.t; }
  const [start, end] = text.split('…').map(squash), a = all.indexOf(start);
  if (a < 0) fail(`no encuentro «${text.split('…')[0]}» en la página ${page}`);
  const b = end ? all.indexOf(end, a) : a; if (b < 0) fail(`no encuentro «${text.split('…')[1]}» en la página ${page}`);
  return { from: at[a], to: at[b + (end || start).length - 1] };
}

/** Filas sueltas de una tabla (rótulo y tolerancia, por ejemplo), en el orden de la página. */
function findRows(index, page, rows) {
  const picked = []; let next = index.lines.findIndex(l => l.page === page);
  for (const r of rows) {
    const want = squash(r), seek = (ok) => { let i = next; while (i >= 0 && index.lines[i]?.page === page && !ok(squash(index.lines[i].text))) i++; return index.lines[i]?.page === page ? i : -1; };
    let i = seek(t => t.startsWith(want)); if (i < 0) i = seek(t => t.includes(want));
    if (i < 0) fail(`no encuentro la fila «${r}» en la página ${page}`);
    picked.push(index.lines[i]); next = i + 1;
  }
  return { page, section: picked[0].section, quote: picked.map(l => l.text).join('\n'), rects: picked.map(l => l.rect), table: true };
}

const STRONG = .55, MARGIN = -.1;

/** Referencia de una pregunta. status: 'ok' | 'apartado' (está en ese apartado) | 'duda' | 'no'. */
export function buildReference(index, q, common, review) {
  const extra = { ...(review?.note ? { note: review.note } : {}), ...(review?.warn ? { warn: review.warn } : {}) };
  if (review?.none) return { status: 'no', ...extra };
  if (review?.rows) return { ...clean(findRows(index, review.page, review.rows)), status: 'ok', ...extra };
  if (review?.text) {
    const { from, to } = findText(index, review.page, review.text);
    return { ...clean(passage(index, from, to, { answer: review.text, question: '' })), status: 'ok', ...extra };
  }
  if (review?.page) return { page: review.page, section: index.lines.find(l => l.page === review.page)?.section ?? '', status: 'ok', ...extra };
  if (q.section) {
    const s = locateInSection(index, q, common);
    if (s) return { ...clean(s), status: s.score >= STRONG && s.answer >= .5 ? 'ok' : s.known ? 'apartado' : 'duda', score: s.score, ...extra };
  }
  const r = locate(index, q, common);
  if (!r) return { status: 'no', ...extra };
  const strong = review?.ok || (r.score >= STRONG && (r.margin ?? 0) >= MARGIN);
  return { ...clean(r), status: strong ? 'ok' : 'duda', score: r.score, ...(r.group ? { group: true } : {}), ...(r.negative ? { negative: true } : {}), ...extra };
}

const short = (n) => Math.round(n * 1e3) / 1e3;
const clean = ({ page, section, quote, rects, table }) => ({ page, section, quote: quote.length > 1400 ? `${quote.slice(0, 1400).replace(/\s\S*$/, '')} […]` : quote, rects: rects.map(r => r.map(short)), ...(table ? { table: true } : {}) });

const numbers = (t) => (String(t).replace(/(\d)\.(?=\d{3}\b)/g, '$1').match(/\d+(?:[.,]\d+)?/g) ?? []).map(x => x.replace(',', '.').replace(/\.0+$/, ''));
/** Cifras de la respuesta que no aparecen en el pasaje: suelen delatar otra versión del documento o una errata. */
export function missingNumbers(q, r) {
  if (!r.quote || r.group || r.negative || q.feedback) return [];
  const have = new Set(numbers(`${r.quote} ${r.section} ${q.enunciado}`));
  return numbers(q.options[q.correctIndex]).filter(n => !have.has(n));
}
