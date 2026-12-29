// Lee el texto de un PDF línea a línea, con la posición de cada una en la página (0-1).
import { readFile } from 'node:fs/promises';
import { isBroken, repairAccents } from '../../js/pdf-text.js';

const quiet = async (fn) => { const { warn, log } = console; console.warn = console.log = () => {}; try { return await fn(); } finally { console.warn = warn; console.log = log; } };
let pdfjs;
async function library() {
  pdfjs ??= await quiet(() => import('../../vendor/pdfjs/pdf.min.mjs'));
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('../../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  return pdfjs;
}

/** Un renglón justificado con huecos anchos entre palabras no es una fila de tabla. */
function unjustify(l) {
  const parts = l.text.split(' | ');
  if (parts.length > 1 && parts.filter(p => /^[\p{Ll}“”"(),.;:]/u.test(p.trim())).length >= parts.length * .5 && !parts.some(p => /^[\d.,]+$/.test(p.trim()))) { l.text = parts.join(' '); l.cells = 1; }
  return l;
}

const round = (n) => Math.round(n * 1e4) / 1e4;

export async function readPdf(file) {
  const lib = await library();
  const doc = await lib.getDocument({ data: new Uint8Array(await readFile(file)), isEvalSupported: false, verbosity: 0 }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n), view = page.getViewport({ scale: 1 });
    const { items } = await page.getTextContent();
    const lines = []; let cur = null;
    for (const it of items) {
      if (!it.str) continue;
      const [x, y] = view.convertToViewportPoint(it.transform[4], it.transform[5]);
      const size = Math.hypot(it.transform[2], it.transform[3]) || it.height || 10;
      const box = { x0: x, x1: x + it.width, y0: y - size * .82, y1: y + size * .22 };
      const same = cur && Math.abs(cur.base - y) < size * .5;
      // Negrita simulada: el mismo texto impreso dos veces casi en el mismo sitio.
      if (same && it.str.trim() && cur.last.str === it.str && Math.abs(cur.last.x - x) < size * .15) continue;
      if (same && x < cur.x1 - size && it.str.trim().length > 2) {
        let k = it.str.length; while (k > 2 && !cur.text.endsWith(it.str.slice(0, k))) k--;
        if (cur.text.includes(it.str.trim()) || k > 2) { if (k > 2 && k < it.str.length) { cur.text += it.str.slice(k); cur.x1 = Math.max(cur.x1, box.x1); } continue; }
      }
      if (same && x >= cur.x1 - size) {
        const gap = x - cur.x1;
        if (it.str.trim() && gap > size * 1.6 && !/^[•\-–\uf0b7\uf0a7]$|^[\da-z]{1,3}[.)]?-?$/.test(cur.text.trim())) { cur.text = `${cur.text.trimEnd()} | `; cur.cells++; }
        else if (gap > size * .18 && !/\s$/.test(cur.text) && !/^\s/.test(it.str)) cur.text += ' ';
        cur.text += it.str;
        if (it.str.trim()) { cur.x1 = Math.max(cur.x1, box.x1); cur.last = { str: it.str, x }; }
        cur.y0 = Math.min(cur.y0, box.y0); cur.y1 = Math.max(cur.y1, box.y1);
      } else if (it.str.trim()) { cur = { ...box, base: y, size, text: it.str, cells: 1, last: { str: it.str, x } }; lines.push(cur); }
    }
    pages.push(lines.filter(l => l.text.trim()).map(l => ({
      page: n, text: l.text.replace(/[\uf0b7\uf0a7]/g, '•').replace(/\s+/g, ' ').trim().replace(/^(\d{1,2}\.)\1+-{2,}/, '$1-'), size: Math.round(l.size * 10) / 10, cells: l.cells,
      rect: [round(l.x0 / view.width), round(l.y0 / view.height), round((l.x1 - l.x0) / view.width), round((l.y1 - l.y0) / view.height)],
    })).map(unjustify));
  }
  await (doc.destroy?.() ?? doc.loadingTask?.destroy());
  if (isBroken(pages.flat().map(l => l.text).join('\n'))) for (const l of pages.flat()) l.text = repairAccents(l.text);
  return pages;
}
