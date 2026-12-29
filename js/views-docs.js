// Por qué y dónde: cita del documento que respalda cada respuesta, visor de PDF y lista de documentos.
import * as db from './db.js';
import * as packs from './packs.js';
import { documentById, documentTitle, documentsOf, fetchDocument, importDocuments, isOnline, missingQuotes, readDocument, savedDocuments } from './docs.js';
import { btn, confirmDialog, empty, esc, h, icon, iconBtn, modal, pageTitle, toast } from './ui.js';
import { topicVisual } from './visuals.js';

const mb = (n) => `${(n / 1048576).toLocaleString('es', { maximumFractionDigits: 1 })} MB`;

// ---- Cita -----------------------------------------------------------------------
const HEAD = {
  ok: ['Dónde lo dice', ''],
  apartado: ['Dónde se trata', 'Es el pasaje más relacionado del apartado: la explicación lo desarrolla.'],
  duda: ['Posible pasaje', 'Sin confirmar: comprueba el documento.'],
};
/** Resalta la respuesta dentro de la cita cuando aparece tal cual. */
export function markAnswer(quote, answer) {
  const words = String(answer).match(/[\p{L}\d]+/gu) ?? [], plain = (s) => esc(s).replaceAll(' | ', ' · ');
  if (words.join('').length < 3 && !/\d/.test(answer)) return plain(quote);
  const m = new RegExp(`(^|[^\\p{L}\\d])(${words.join('[^\\p{L}\\d]+')})(?![\\p{L}\\d])`, 'iu').exec(quote);
  if (!m) return plain(quote);
  const from = m.index + m[1].length;
  return `${plain(quote.slice(0, from))}<mark>${plain(m[2])}</mark>${plain(quote.slice(from + m[2].length))}`;
}

/** Bloque «por qué / dónde lo dice». Vacío si la pregunta no tiene documento. */
export function referenceHtml(q) {
  const r = q.ref, pack = packs.active();
  if (!r) return q.documentId ? `<p class="text-xs text-variant mt-3"><b>Fuente:</b> ${esc(documentTitle(pack, q.documentId))}${q.section ? ` · ${esc(q.section)}` : ''}${q.page ? ` · pág. ${esc(q.page)}` : ''}</p>` : '';
  const title = documentTitle(pack, q.documentId), doc = documentById(pack, q.documentId);
  const warn = r.warn ? `<p class="ref-warn">${icon('warning', 's')}<span><b>Ojo:</b> ${esc(r.warn)}</span></p>` : '';
  const note = r.note ? `<p class="text-sm mt-3">${esc(r.note)}</p>` : '';
  if (r.status === 'no') return `<section class="card-flat mt-3 !p-4"><p class="text-sm text-variant">Este dato no aparece en el documento disponible (${esc(title)}).</p>${note}${warn}</section>`;
  let [head, hint] = HEAD[r.status] ?? HEAD.ok;
  if (r.negative) [head, hint] = ['Lo que dice el documento', 'La pregunta busca la opción que no encaja: compárala con el texto.'];
  else if (r.warn) [head, hint] = ['Lo que dice el documento', ''];
  else if (r.group) [head, hint] = ['Lo que dice el documento', 'La respuesta reúne varias opciones: compruébalas en el texto.'];
  const quote = r.quote?.replace(/\n(?=\p{Ll}(?!\s?[).]))/gu, ' '); // renglones partidos dentro de una celda
  const long = (quote?.length ?? 0) > 420, body = quote && (r.negative || r.group || r.warn || r.status !== 'ok' ? esc(quote).replaceAll(' | ', ' · ') : markAnswer(quote, q.options[q.correctIndex]));
  return `<section class="card-flat mt-3 !p-4" ${!quote && r.cited ? `data-uncited="${esc(q.id)}"` : ''}>
    <h3 class="text-sm font-semibold flex items-center gap-2">${icon('library_books', 's')}${head}</h3>
    ${hint ? `<p class="text-xs text-variant mt-1">${hint}</p>` : ''}
    ${body ? `<blockquote class="ref-quote${long ? ' clamp' : ''}">${body}</blockquote>${long ? btn('Ver la cita entera', 'data-quote-more', 'text', 'btn-sm !px-3 -ml-3') : ''}` : ''}
    ${!quote && r.cited ? '<p class="text-sm mt-2">Carga los documentos para leer aquí el pasaje.</p>' : ''}
    ${note}${warn}
    <div class="flex items-center gap-3 flex-wrap mt-3"><p class="text-xs text-variant flex-1 min-w-[180px]"><b>${esc(title)}</b>${r.section ? `<br>${esc(r.section)}` : ''}<br>Página ${esc(r.page)}</p>
      ${doc ? btn(`${icon('description')}Ver en el documento`, `data-ref="${esc(q.id)}"`, 'tonal') : ''}</div></section>`;
}

/** Al cargar los documentos con una corrección en pantalla, sus citas aparecen sin tener que salir. */
async function repaintCites() {
  for (const s of document.querySelectorAll('[data-uncited]')) { const q = await db.get('questions', s.dataset.uncited); if (q) s.replaceWith(h(referenceHtml(q))); }
}

/** Ficha de una pregunta del banco: respuesta correcta y su porqué. */
export function whyDialog(q) {
  const el = modal(`<div class="flex items-start gap-2"><h2 class="text-lg font-medium leading-snug flex-1">${esc(q.enunciado)}</h2><div class="-mt-2 -mr-2">${iconBtn('close', 'Cerrar', 'data-x')}</div></div>
    <p class="mt-3 flex gap-2">${icon('check_circle-fill', 's')}<span class="font-medium">${esc(q.options[q.correctIndex])}</span></p>
    ${q.feedback ? `<p class="text-sm leading-relaxed mt-3">${esc(q.feedback)}</p>` : ''}${referenceHtml(q)}`, { label: 'Por qué es la respuesta' });
  el.querySelector('[data-x]').onclick = () => el.close();
}

/** Botones de las citas, estén en la pantalla que estén. */
export const bindReferences = () => document.addEventListener('click', async (e) => {
  const more = e.target.closest?.('[data-quote-more]');
  if (more) { more.previousElementSibling.classList.remove('clamp'); more.remove(); return; }
  const b = e.target.closest?.('[data-ref]'); if (!b) return;
  const q = await db.get('questions', b.dataset.ref), pack = packs.active(), doc = q && documentById(pack, q.documentId);
  if (doc) openDocument(pack, doc, q.ref);
});

// ---- Carga del archivo de documentos --------------------------------------------------
/** Carga un .bin y avisa del resultado. Devuelve true si ha añadido documentos. */
export async function loadDocuments(pack, file) {
  try {
    toast('Cargando documentos…');
    const { added, quotes, unknown } = await importDocuments(pack, file);
    if (quotes) await packs.applyQuotes(pack);
    const missing = documentsOf(pack).length - (await savedDocuments(pack)).size;
    toast(`${added} ${added === 1 ? 'documento cargado' : 'documentos cargados'}${missing ? ` · faltan ${missing}` : ''}${unknown ? ` · ${unknown} de otra versión` : ''}`, missing || unknown ? 'warn' : 'ok');
    return true;
  } catch (e) { console.warn(e); toast(e.message, 'err'); return false; }
}
function pickFile(pack) {
  return new Promise(res => {
    const input = h('<input type="file" accept=".bin,application/octet-stream" data-docs-file hidden>');
    input.onchange = async () => { const f = input.files[0]; input.remove(); res(f ? await loadDocuments(pack, f) : false); };
    input.oncancel = () => { input.remove(); res(false); };
    document.body.append(input); input.click();
  });
}
/** Abre el documento o, si aún no está en este dispositivo, ofrece cargarlo. */
async function openDocument(pack, doc, ref) {
  if (isOnline(pack, doc) || (await savedDocuments(pack)).has(doc.id)) return openViewer(pack, doc, ref);
  const el = modal(`<h2 class="text-2xl mb-3">Carga los documentos</h2>
    <p class="text-sm text-variant">Por ser material restringido, los PDF de ${esc(pack.name)} no se descargan de internet. Elige el archivo <b>${esc(doc.file.split('/')[0])}-documentos.bin</b> que te hayan facilitado. Solo hace falta una vez en este dispositivo.</p>
    <div class="flex justify-end gap-2 flex-wrap mt-6">${btn('Ahora no', 'data-x', 'text')}${btn(`${icon('upload')}Elegir archivo`, 'data-pick')}</div>`, { label: 'Cargar documentos', cls: 'small' });
  el.querySelector('[data-x]').onclick = () => el.close();
  el.querySelector('[data-pick]').onclick = async () => {
    if (!await pickFile(pack)) return;
    el.close(); await repaintCites();
    if ((await savedDocuments(pack)).has(doc.id)) openViewer(pack, doc, ref);
  };
}

// ---- Visor ------------------------------------------------------------------------
let library;
async function pdfjs() {
  library ??= import('../vendor/pdfjs/pdf.min.mjs').then(lib => { lib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href; return lib; });
  try { return await library; } catch (e) { library = null; throw e; }
}

// El botón «Atrás» cierra el visor sin salir de la pantalla en la que se abrió.
let current = null, ignorePop = false;
/** Lo consulta el enrutador: true si el «Atrás» era del visor. */
export function backFromViewer() {
  if (ignorePop) { ignorePop = false; return true; }
  if (!current) return false;
  current.close(); return true;
}

const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Abre un documento. Con ref, va a su página y resalta el pasaje. */
export async function openViewer(pack, doc, ref = null) {
  if (current) return;
  const el = h(`<dialog class="viewer" aria-label="${esc(doc.title)}">
    <header>${iconBtn('close', 'Cerrar documento', 'data-close')}<h2 class="flex-1 min-w-0 truncate font-medium">${esc(doc.title)}</h2>${iconBtn('search', 'Buscar en el documento', 'data-search aria-expanded="false"')}${iconBtn('remove', 'Reducir', 'data-zoom="-1"')}${iconBtn('add', 'Ampliar', 'data-zoom="1"')}</header>
    <form data-find hidden><input type="search" aria-label="Texto que buscar" placeholder="Buscar en el documento" enterkeyhint="search" autocomplete="off"><span data-hits class="text-sm text-variant tabular-nums" role="status"></span>${iconBtn('arrow_back', 'Resultado anterior', 'type="button" data-hit="-1"')}${iconBtn('arrow_forward', 'Resultado siguiente', 'type="button" data-hit="1"')}</form>
    <div class="pages" tabindex="0"><div data-msg class="grid place-items-center gap-4 text-center py-24 px-6" role="status"><p>Abriendo…</p><div class="progress w-48"><div style="width:0"></div></div></div></div>
    <footer hidden>${iconBtn('arrow_back', 'Página anterior', 'data-turn="-1"')}<label class="text-sm whitespace-nowrap">Página <input data-page inputmode="numeric" aria-label="Página"> de <span data-total></span></label>${iconBtn('arrow_forward', 'Página siguiente', 'data-turn="1"')}${ref?.page ? btn(`${icon('target')}<span><span class="hidden sm:inline">Ir al </span>pasaje</span>`, 'data-passage aria-label="Ir al pasaje"', 'tonal') : ''}</footer>
  </dialog>`);
  const $ = (s) => el.querySelector(s), box = $('.pages');
  let task = null, pages = [], zoom = 1, page = 1, watcher = null, closed = false, texts = null, hits = [], hit = -1, searchId = 0;
  current = el;
  document.body.append(el); el.showModal(); box.focus();
  history.pushState({ viewer: true }, '', location.hash);
  el.addEventListener('close', () => {
    closed = true; current = null; watcher?.disconnect(); task?.destroy(); el.remove();
    if (history.state?.viewer) { ignorePop = true; history.back(); }
  });
  $('[data-close]').onclick = () => el.close();

  const boxes = (rects, cls) => rects.map(r => r.map(Number)).map(([x, y, w, hh]) => `<i class="${cls}" style="left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${hh * 100}%"></i>`).join('');
  const paintMarks = (p) => { p.marks.innerHTML = (ref?.page === p.n && ref.rects ? boxes(ref.rects, 'pass') : '') + (hits[hit]?.page === p.n ? boxes(hits[hit].rects, 'hit') : ''); };

  /** Desplaza hasta un punto de la página (0-1) y lo deja a un cuarto de la altura visible. */
  function show(n, y = 0, x = null) {
    const p = pages[Math.max(0, Math.min(pages.length - 1, n - 1))]; if (!p) return;
    box.scrollTop = p.el.offsetTop - 12 + (y ? Math.max(0, y * p.el.offsetHeight - box.clientHeight / 4) : 0);
    if (x !== null) box.scrollLeft = p.el.offsetLeft + x * p.el.offsetWidth - 24;
  }
  const toPassage = () => show(ref.page, ref.rects?.[0]?.[1] ?? 0, Math.min(1, ...(ref.rects ?? [[0]]).map(r => r[0])));

  function layout() {
    const width = Math.min(box.clientWidth - 24, 900) * zoom;
    for (const p of pages) { p.el.style.width = `${width}px`; p.el.style.height = `${width * p.ratio}px`; p.drawn = 0; }
    watcher?.disconnect();
    watcher = new IntersectionObserver(list => { for (const e of list) { const p = pages[e.target.dataset.n - 1]; p.near = e.isIntersecting; p.near ? draw(p) : release(p); } }, { root: box, rootMargin: '400px' });
    pages.forEach(p => watcher.observe(p.el));
  }
  function release(p) { p.job?.cancel(); p.job = null; p.drawn = 0; if (p.canvas) { p.canvas.width = 0; p.canvas.remove(); p.canvas = null; } }
  async function draw(p) {
    const width = p.el.offsetWidth; if (p.drawn === width) return;
    p.drawn = width; p.job?.cancel();
    const natural = p.pdf.getViewport({ scale: 1 }), css = width / natural.width;
    // iOS limita el tamaño de los lienzos.
    const viewport = p.pdf.getViewport({ scale: css * Math.min(devicePixelRatio || 1, 2.5, Math.sqrt(12e6 / (width * p.el.offsetHeight))) });
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.floor(viewport.width), height: Math.floor(viewport.height) });
    const job = p.job = p.pdf.render({ canvasContext: canvas.getContext('2d'), viewport });
    try {
      await job.promise;
      if (closed || p.job !== job || !p.near) return;
      p.canvas?.remove(); p.canvas = canvas; p.el.prepend(canvas);
    } catch (e) { if (e?.name !== 'RenderingCancelledException') { console.warn(e); p.drawn = 0; } }
  }
  function setZoom(next) {
    next = Math.max(1, Math.min(4, next)); if (next === zoom) return;
    const p = pages[page - 1], mid = (box.scrollTop + box.clientHeight / 2 - p.el.offsetTop) / p.el.offsetHeight, x = (box.scrollLeft + box.clientWidth / 2) / box.scrollWidth;
    zoom = next; layout();
    box.scrollTop = p.el.offsetTop + mid * p.el.offsetHeight - box.clientHeight / 2; box.scrollLeft = x * box.scrollWidth - box.clientWidth / 2;
    paintZoom();
  }
  const paintZoom = () => { $('[data-zoom="-1"]').disabled = zoom <= 1; $('[data-zoom="1"]').disabled = zoom >= 4; };

  // --- Búsqueda: se lee el texto la primera vez que se usa
  async function readTexts() {
    const { isBroken, repairAccents } = await import('./pdf-text.js');
    const all = [];
    for (const p of pages) { if (closed) return []; all.push((await p.pdf.getTextContent()).items.filter(i => i.str)); }
    const fix = isBroken(all.flat().map(i => i.str).join('\n')) ? repairAccents : (s) => s;
    return all.map((items, n) => {
      const view = pages[n].pdf.getViewport({ scale: 1 }), at = []; let text = '', last = null;
      for (const it of items) {
        const [x, y] = view.convertToViewportPoint(it.transform[4], it.transform[5]), size = Math.hypot(it.transform[2], it.transform[3]) || 10;
        const str = fix(it.str), glued = last && Math.abs(last.y - y) < size * .5 && x - last.x1 < size * .18;
        if (text && !glued && !text.endsWith(' ')) { text += ' '; at.push(at.at(-1)); }
        [...str].forEach((c, k, chars) => { for (const d of /\s/.test(c) ? ' ' : norm(c)) if (d !== ' ' || !text.endsWith(' ')) { text += d; at.push({ x: x + it.width * k / chars.length, w: it.width / chars.length, y, size }); } });
        last = { y, x1: x + it.width };
      }
      return { text, at, view };
    });
  }
  async function search(query) {
    const want = norm(query).replace(/\s+/g, ' ').trim(), id = ++searchId;
    const old = hits[hit]?.page; hits = []; hit = -1; if (old) paintMarks(pages[old - 1]);
    if (want.length < 2) { $('[data-hits]').textContent = ''; return; }
    $('[data-hits]').textContent = 'Buscando…';
    const pagesText = await (texts ??= readTexts()); if (id !== searchId || closed) return;
    pagesText.forEach(({ text, at, view }, n) => {
      for (let i = text.indexOf(want); i >= 0; i = text.indexOf(want, i + want.length)) {
        const rows = [];
        for (const c of at.slice(i, i + want.length)) { const r = rows.at(-1); if (r && Math.abs(r.y - c.y) < c.size * .5) r.x1 = Math.max(r.x1, c.x + c.w); else rows.push({ x0: c.x, x1: c.x + c.w, y: c.y, size: c.size }); }
        hits.push({ page: n + 1, rects: rows.map(r => [r.x0 / view.width, (r.y - r.size * .85) / view.height, (r.x1 - r.x0) / view.width, r.size * 1.1 / view.height]) });
      }
    });
    if (!hits.length) { $('[data-hits]').textContent = 'Sin resultados'; return; }
    goHit(Math.max(0, hits.findIndex(x => x.page >= page)));
  }
  function goHit(n) {
    if (!hits.length) return;
    const old = hits[hit]?.page; hit = (n + hits.length) % hits.length;
    if (old) paintMarks(pages[old - 1]);
    const { page: at, rects } = hits[hit]; paintMarks(pages[at - 1]); show(at, rects[0][1], zoom > 1 ? rects[0][0] : null);
    $('[data-hits]').textContent = `${hit + 1} de ${hits.length}`;
  }

  try {
    const [lib, data] = await Promise.all([pdfjs(), readDocument(pack, doc, f => { $('.progress > div').style.width = `${f * 100}%`; })]);
    if (closed) return;
    task = lib.getDocument({ data, isEvalSupported: false });
    const pdf = await task.promise, list = await Promise.all(Array.from({ length: pdf.numPages }, (_, i) => pdf.getPage(i + 1)));
    if (closed) return;
    pages = list.map((p, i) => {
      const { width, height } = p.getViewport({ scale: 1 }), node = h(`<div class="page" data-n="${i + 1}" role="img" aria-label="Página ${i + 1}"><div class="marks"></div></div>`);
      return { n: i + 1, pdf: p, ratio: height / width, el: node, marks: node.firstElementChild };
    });
  } catch (e) {
    if (closed) return;
    console.warn(e); $('[data-msg]').innerHTML = `<p>${esc(e.message)}</p>`; return;
  }
  box.replaceChildren(...pages.map(p => p.el)); $('footer').hidden = false; $('[data-total]').textContent = pages.length;
  pages.forEach(paintMarks); layout(); paintZoom();
  const input = $('[data-page]'), paintPage = () => { if (document.activeElement !== input) input.value = page; };
  box.onscroll = () => { const y = box.scrollTop + box.clientHeight / 3; const p = pages.findLast(x => x.el.offsetTop <= y) ?? pages[0]; if (p.n !== page) { page = p.n; paintPage(); } };
  paintPage(); if (ref?.page) toPassage();

  $('[data-passage]')?.addEventListener('click', toPassage);
  el.querySelectorAll('[data-turn]').forEach(b => b.onclick = () => show(page + +b.dataset.turn));
  el.querySelectorAll('[data-zoom]').forEach(b => b.onclick = () => setZoom(zoom * (b.dataset.zoom > 0 ? 1.4 : 1 / 1.4)));
  input.onfocus = () => input.select();
  input.onchange = () => { const n = parseInt(input.value, 10); if (n) show(Math.max(1, Math.min(pages.length, n))); input.blur(); paintPage(); };
  $('[data-search]').onclick = (e) => { const f = $('[data-find]'); f.hidden = !f.hidden; e.currentTarget.setAttribute('aria-expanded', !f.hidden); f.hidden ? search('') : f.firstElementChild.focus(); };
  let asked = '';
  $('[data-find]').onsubmit = (e) => { e.preventDefault(); const v = $('[type=search]').value; v === asked && hits.length ? goHit(hit + 1) : search(asked = v); };
  el.querySelectorAll('[data-hit]').forEach(b => b.onclick = () => goHit(hit + +b.dataset.hit));
  el.addEventListener('keydown', e => {
    if (e.target.matches('input') || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowRight') show(page + 1); else if (e.key === 'ArrowLeft') show(page - 1); else if (e.key === '+') setZoom(zoom * 1.4); else if (e.key === '-') setZoom(zoom / 1.4);
  });
  let width = box.clientWidth;
  const sized = new ResizeObserver(() => { if (closed) return sized.disconnect(); if (box.clientWidth === width) return; width = box.clientWidth; const at = page; layout(); show(at); });
  sized.observe(box);
}

// ---- Lista de documentos --------------------------------------------------------------
export async function docsView(root, ctx) {
  const pack = packs.active(), docs = documentsOf(pack);
  if (!docs.length) { root.innerHTML = empty('Sin documentos', 'Este tema no incluye documentación.', btn('Volver al inicio', 'data-nav="home"'), 'library_books'); return; }
  const saved = await savedDocuments(pack), topics = new Map();
  for (const q of await packs.allQuestions()) if (q.documentId) (topics.get(q.documentId) ?? topics.set(q.documentId, new Map()).get(q.documentId)).set(q.topic, (topics.get(q.documentId).get(q.topic) ?? 0) + 1);
  const main = (d) => [...topics.get(d.id) ?? []].sort((a, b) => b[1] - a[1])[0]?.[0];
  const stale = await missingQuotes(pack), missing = docs.filter(d => !saved.has(d.id)), online = missing.filter(d => isOnline(pack, d)), apart = missing.filter(d => !isOnline(pack, d)), size = (l) => mb(l.reduce((n, d) => n + d.size, 0));
  root.innerHTML = `<div class="fade-in max-w-3xl mx-auto space-y-4">
    ${pageTitle('Documentos', `La documentación de ${esc(pack.name)}, para consultar y buscar.`)}
    ${apart.length || stale ? `<section class="hero"><h2 class="text-xl font-medium">${apart.length === docs.length ? 'Carga los documentos' : apart.length ? `Faltan ${apart.length} documentos` : 'Hay citas nuevas'}</h2><p class="text-sm mt-1 mb-4">Elige el archivo <b>${esc((apart[0] ?? pack.quotes).file.split('/')[0])}-documentos.bin</b>${apart.length ? '' : ' actualizado'} que te hayan facilitado. Se guarda cifrado en este dispositivo y funciona sin conexión.</p>${btn(`${icon('upload')}Elegir archivo`, 'data-load')}</section>` : ''}
    <div class="space-y-2">${docs.map((d, i) => `<button data-i="${i}" class="tile tap"><span class="badge text-2xl" aria-hidden="true">${main(d) ? topicVisual(main(d))[0] : '📄'}</span>
      <span class="flex-1 min-w-0"><span class="block font-semibold">${esc(d.title)}</span><span class="block text-sm text-variant mt-0.5">${main(d) ? `${esc(main(d))} · ` : ''}${saved.has(d.id) ? mb(d.size) : isOnline(pack, d) ? `${mb(d.size)} · sin descargar` : 'sin cargar'}</span></span>${icon('chevron_right', 's')}</button>`).join('')}</div>
    ${online.length || saved.size ? `<div class="flex gap-2 flex-wrap">${online.length ? btn(`${icon('download')}Descargar para usar sin conexión (${size(online)})`, 'data-all', 'tonal') : ''}${saved.size ? btn(`${icon('delete')}Quitar de este dispositivo`, 'data-free', 'text') : ''}</div>` : ''}
  </div>`;
  root.querySelectorAll('[data-i]').forEach(b => b.onclick = () => openDocument(pack, docs[+b.dataset.i]));
  root.querySelector('[data-load]')?.addEventListener('click', async () => { if (await pickFile(pack)) ctx.go('docs'); });
  root.querySelector('[data-all]')?.addEventListener('click', async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try { for (const [i, d] of online.entries()) { b.textContent = `Descargando ${i + 1} de ${online.length}…`; await fetchDocument(pack, d); } toast('Documentos guardados'); }
    catch (err) { toast(err.message, 'err'); }
    if (b.isConnected) ctx.go('docs');
  });
  root.querySelector('[data-free]')?.addEventListener('click', async () => {
    if (!await confirmDialog('¿Quitar los documentos?', 'Las preguntas conservarán el apartado y la página, pero no la cita. Para volver a verlo todo tendrás que cargar el archivo de nuevo.', 'Quitar')) return;
    await packs.forgetDocuments(pack); toast('Documentos borrados de este dispositivo'); ctx.go('docs');
  });
}
