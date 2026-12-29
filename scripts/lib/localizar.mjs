// Localiza en un documento el pasaje que responde a una pregunta. No interpreta: devuelve texto literal.
const STOP = new Set(('a al algo ante aquel aquella como con contra cual cuales cualquier cuando de del desde donde dos e el ella ellos en entre era es esa ese eso esta estan estar este esto estos ' +
  'ha haber han hasta hay la las le les lo los mas mediante mi mismo muy ni no nos o otra otro para pero por porque pueden que quien se segun ser si sin sobre son su sus tal tambien tanto te tiene tienen todo todos tras u un una uno unos y ya ' +
  'siguiente siguientes respuesta correcta correctas afirmacion afirmaciones indica indicar señale sera seran debe deben debera deberan puede podra').split(' '));
export const plain = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const stem = (w) => (/\d/.test(w) ? w : w.length > 7 ? w.slice(0, 7) : w.length > 4 ? w.replace(/(es|s|a|o|e)$/, '') : w);
/** Palabras con significado, reducidas a su raíz; los números conservan sus decimales. */
export const tokens = (s) => (plain(s).match(/\d+(?:[.,]\d+)*|[a-z]+|[≤≥<>]/g) ?? [])
  .filter(w => !STOP.has(w) && (w.length > 1 || /\d|[≤≥<>]/.test(w))).map(w => stem(w.replace(/\.(?=\d{3}\b)/g, '').replace(',', '.').replace(/\.0+$/, '')));

export const joinLines = (list) => list.reduce((out, t) => (/[a-záéíóúñ]-$/.test(out) && /^[a-záéíóúñ]/.test(t) ? out.slice(0, -1) + t : `${out} ${t}`)).replace(/\s+/g, ' ').trim();

const NAMED = /^(art[íi]culo\s+\d+|cap[íi]tulo\s+[IVXLC\d]+\b(?!\s+del?\b)|t[íi]tulo\s+[IVXLC]+\b|disposici[óo]n\s+(?:adicional|transitoria|final|derogatoria))/i;
const ANNEX = /^(anexo|ap[ée]ndice)[\s-]+([IVXLC]+|\d{1,3}|[A-Z])\b(?!\s+(?:de|del|al|a|se|y|e)\b)/i;
const NUMBER = /^(\d{1,2}(?:\.\d{1,2}){0,5})\s*[.\-–)]*\s+(?=[A-ZÁÉÍÓÚÑ¿])/;
const upper = (t) => { const l = t.replace(/[^\p{L}]/gu, ''); return l.length > 3 && l === l.toUpperCase(); };

/** Tipo de título: 'anexo', 'titulo' o null. */
function headingKind(l, body) {
  const t = l.text;
  if (t.length < 4 || t.length > 140 || /\d\/\d{4}/.test(t) || /[,;]$|\.{4,}/.test(t) || l.cells > 2) return null;
  if (ANNEX.test(t) && (upper(t.slice(0, 5)) || l.size > body * 1.1)) return 'anexo';
  if (NAMED.test(t) && !/;/.test(t) && !/^\p{Ll}/u.test(t)) return 'titulo';
  const n = t.match(NUMBER);
  if (n && /\./.test(n[1]) && l.size >= body * .95) return t.length > 86 && !upper(t) ? 'punto' : 'titulo';
  if (n && (l.size > body * 1.1 || upper(t))) return 'titulo';
  return l.size >= body * 1.35 && /\p{L}{4}/u.test(t) && l.cells === 1 ? 'grande' : null;
}

/** Entradas de una página de índice: «6. LÍNEAS ESTRATÉGICAS | 43». */
function readToc(page) {
  const out = []; let open = null;
  for (const { text } of page) {
    const m = text.match(/^(\d{1,2}(?:\.\d{1,2})*|[a-z])\s*[.)-]+\s+(.*)$/); if (m) open = { n: m[1], title: m[2] };
    const end = text.match(/(?:^|[\s|.])(\d{1,3})$/);
    if (open && end) { if (!m) open.title += ` ${text}`; out.push({ n: open.n, title: open.title.replace(/[\s|.]*\d{1,3}$/, ''), page: +end[1] }); open = null; }
    else if (open && !m) open.title += ` ${text}`;
  }
  return out.length > 6 && out.every((e, i) => !i || e.page >= out[i - 1].page) ? out : [];
}

/** Prepara el documento: quita índices y cabeceras repetidas y anota el apartado de cada línea. */
export function indexDocument(pages) {
  const all = pages.flat(), seen = new Map(), key = (t) => plain(t).replace(/\d+/g, '#'), sizes = new Map();
  for (const p of pages) for (const k of new Set(p.map(l => key(l.text)))) seen.set(k, (seen.get(k) ?? 0) + 1);
  for (const l of all) sizes.set(l.size, (sizes.get(l.size) ?? 0) + l.text.length);
  const body = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;
  const repeated = (l) => seen.get(key(l.text)) >= Math.max(4, Math.min(8, pages.length * .3)) && (l.rect[1] < .19 || l.rect[1] > .86);
  const everywhere = (l) => pages.length > 7 && l.text.length > 25 && seen.get(key(l.text)) > pages.length * .45;
  // Capítulos sin número en el cuerpo, pero numerados en el índice con la página del propio PDF.
  const toc = pages.flatMap(readToc).filter(e => /^\d+$/.test(e.n)), at = (e) => plain((pages[e.page - 1] ?? []).map(l => l.text).join(' ')).replace(/\s+/g, ' ').includes(plain(e.title).slice(0, 14));
  const chapters = toc.length > 3 && toc.filter(at).length >= toc.length * .4 ? toc : [];
  const lines = []; let annex = '', title = '', parent = '', last = null;
  const chapter = (l) => { if (numbered || annex || /^\d/.test(title)) return ''; const c = chapters.findLast(e => e.page <= l.page); return c ? `${c.n}. ${c.title}` : ''; };
  const numbered = all.filter(l => headingKind(l, body) === 'titulo').length > Math.max(8, pages.length * .5);
  for (const p of pages) {
    if (readToc(p).length) continue;
    if (p.filter(l => /\.{4,}|(?:\. ){4,}/.test(l.text) || (NUMBER.test(l.text) && /[\s|]\d{1,3}$/.test(l.text) && /\./.test(l.text.match(NUMBER)[1]))).length > 6) continue; // índice
    for (const l of p) {
      const kind = headingKind(l, body);
      if (kind === 'anexo') { const a = l.text.slice(0, 110); if (a.match(ANNEX)[0] !== annex.match(ANNEX)?.[0]) { annex = a; title = parent = ''; } last = null; }
      else if (repeated(l) || everywhere(l)) continue;
      else if (kind === 'punto') { const n = l.text.match(NUMBER)[1]; title = `${parent ? `${parent} · ` : ''}${n}`; last = null; }
      // Título partido en varios renglones.
      else if (last && last.page === l.page && (!kind || kind === 'grande') && Math.abs(last.size - l.size) < .3 && l.rect[1] - last.rect[1] < last.rect[3] * 2 && title.length < 130
        && (l.size > body * 1.1 || (upper(title.replace(NUMBER, '')) && upper(l.text)))) { title = `${title} ${l.text}`; if (parent) parent = title; last = l; }
      // En un documento numerado, un texto grande sin número es un adorno, no un apartado.
      else if (kind === 'grande' && numbered) last = null;
      else if (kind) { title = l.text; parent = kind === 'titulo' ? title : ''; last = l; }
      else last = null;
      if (repeated(l)) continue;
      lines.push({ ...l, heading: (!!kind && kind !== 'punto') || last === l, section: [annex, chapter(l), title].filter(Boolean).join(' · ').slice(0, 170), toks: tokens(l.text) });
    }
  }
  const df = new Map(), where = new Map();
  lines.forEach((l, i) => new Set(l.toks).forEach(t => { df.set(t, (df.get(t) ?? 0) + 1); if (!where.has(t)) where.set(t, []); where.get(t).push(i); }));
  // Lo que el documento no menciona pesa poco: no ayuda a elegir un pasaje.
  const idf = (t) => (df.has(t) ? Math.log(1 + lines.length / (1 + df.get(t))) : 2);
  return { lines, idf, where, body, sections: lines.map(l => new Set(tokens(l.section))) };
}

/** Muletillas de los enunciados de un documento («La Instrucción Técnica ADIF-…»). */
export function commonWords(questions) {
  const n = new Map(); for (const q of questions) for (const t of new Set(tokens(q.enunciado))) n.set(t, (n.get(t) ?? 0) + 1);
  return new Set([...n].filter(([, c]) => questions.length > 20 && c > questions.length * .22).map(([t]) => t));
}

const NEGATIVE = /\b(incorrect[ao]s?|fals[ao]s?|excepto|errone[ao]s?|erróne[ao]s?|no (?:es|son|se|está|están|forma|corresponde|figura|pertenece|constituye|será|debe|deben|tiene|incluye)|salvo)\b/i;
const GROUP = /\b(todas|ambas|las anteriores|[abc]\)? y [abcd]\)?|son correctas|son ciertas)\b/i;
export const isGroup = (t) => GROUP.test(t) && t.length < 90;
export const isNegative = (t) => NEGATIVE.test(t);

function search(index, answer, question, common, maxLines, many = 1, within = null) {
  const { lines, idf, where, sections } = index;
  // «Sí», «No», «Ninguna»…: solo la pregunta dice qué buscar.
  if (!tokens(answer).some(t => index.where.has(t) && !['ningun', 'nunca', 'siempr'].includes(t))) answer = question;
  const seqA = tokens(answer), A = new Set(seqA), Q = new Set(tokens(question).filter(t => !A.has(t)));
  const wA = new Map([...A].map(t => [t, idf(t)])), wQ = new Map([...Q].map(t => [t, idf(t) * (common.has(t) ? .15 : 1)]));
  const total = (m) => { let n = 0; for (const v of m.values()) n += v; return n || 1; }, totA = total(wA), totQ = total(wQ);
  const pairs = new Set(seqA.slice(1).map((t, i) => `${seqA[i]} ${t}`));
  const share = totA < 6 ? .4 : totA < 14 ? .55 : .68; // Respuestas cortas («6 m»): manda más el contexto de la pregunta.
  const starts = new Set();
  for (const t of [...A, ...Q]) for (const i of where.get(t) ?? []) for (let s = i; s > i - maxLines && s >= 0 && lines[s].page === lines[i].page; s--) starts.add(s);
  const list = [];
  for (const s of starts) {
    if (within && !within(s)) continue;
    if (!lines[s].toks.some(t => wA.has(t) || wQ.has(t))) continue;
    const ctx = new Set(); let near = 0, a = 0, inside = 0, hits = 0, prev = null; const win = new Set(), got = new Set(); let top = null;
    const addCtx = (t) => { if (wQ.has(t) && !ctx.has(t)) { ctx.add(t); near += wQ.get(t); } };
    sections[s].forEach(addCtx);
    for (let k = s - 1; k >= 0 && k >= s - 8 && lines[k].page >= lines[s].page - 1; k--) lines[k].toks.forEach(addCtx);
    for (let e = s; e < s + maxLines && e < lines.length && lines[e].page === lines[s].page; e++) {
      for (const t of lines[e].toks) {
        if (!win.has(t)) { win.add(t); if (wA.has(t)) a += wA.get(t); if (wQ.has(t)) { inside += wQ.get(t); addCtx(t); } }
        const p = `${prev} ${t}`; if (pairs.has(p) && !got.has(p)) { got.add(p); hits++; } prev = t;
      }
      if (!a) continue;
      const cover = a / totA, order = pairs.size ? hits / pairs.size : cover, context = (inside * .65 + near * .35) / totQ;
      const score = share * (cover * .7 + order * .3) + (1 - share) * context - (e - s) * (maxLines > 9 ? .006 : .012);
      if (!top || score > top.score) top = { from: s, to: e, score, answer: cover, order, context };
    }
    if (top) list.push(top);
  }
  // El mejor y, si se piden, otros pasajes que no se solapen con él.
  list.sort((a, b) => b.score - a.score); const out = [];
  for (const c of list) { if (out.length === many) break; if (out.every(o => c.to < o.from || c.from > o.to)) out.push(c); }
  return many > 1 ? out : out[0] ?? null;
}

const START = /^(?:[•\-–—▪➢✓]|\d{1,2}[.)º]|[a-z]\)|\d+(?:\.\d+)+)/;
const isTable = (sel) => sel.filter(l => l.cells > 2 || (l.cells > 1 && !START.test(l.text))).length >= Math.max(1, sel.length * .34);

/** Amplía el pasaje a frases enteras, quita las que no aportan y recoge la cita, el apartado y la posición. */
export function passage(index, from, to, q = null) {
  const { lines, idf } = index; let s = from, e = to;
  const joins = (a, b) => a && b && a.page === b.page && !b.heading && !a.heading && !START.test(b.text) && !/[.:;]$/.test(a.text) && a.cells < 3 && b.cells < 3
    && b.rect[1] - a.rect[1] < a.rect[3] * 2.2 && b.rect[1] >= a.rect[1] && Math.abs(a.size - b.size) < 1;
  const table = isTable(lines.slice(s, e + 1));
  if (!table) { for (let k = 0; k < 6 && joins(lines[s - 1], lines[s]); k++) s--; for (let k = 0; k < 6 && joins(lines[e], lines[e + 1]); k++) e++; }
  // Trozos: frases, puntos de una lista, títulos o filas. Cada uno recuerda sus renglones.
  const bits = [];
  for (let i = s; i <= e; i++) {
    const l = lines[i], parts = table ? [l.text] : l.text.split(/(?<!^[\d.]+)(?<=[.;:?!][”»"]?)\s+(?=[A-ZÁÉÍÓÚ¿¡“«•\-–])/);
    parts.forEach((text, k) => {
      const prev = bits.at(-1), open = prev && !k && !table && !l.heading && !prev.heading && !START.test(text) && (!/[.;:?!][”»"]?$/.test(prev.parts.at(-1)) || /^\p{Ll}/u.test(text));
      if (open) { prev.parts.push(text); prev.to = i; } else bits.push({ parts: [text], from: i, to: i, heading: l.heading, item: START.test(text) || l.heading || !!prev?.heading });
    });
  }
  let lo = 0, hi = bits.length - 1;
  if (q && !table && bits.length > 1) {
    const A = new Set(tokens(q.answer)), Q = new Set(tokens(q.question)), sets = bits.map(b => new Set(tokens(b.parts.join(' '))));
    const value = (i, j) => { const t = new Set(); for (let k = i; k <= j; k++) sets[k].forEach(x => t.add(x)); let n = 0; for (const x of t) n += A.has(x) ? idf(x) * 1.6 : Q.has(x) ? idf(x) * .6 : 0; return n; };
    const full = value(0, hi); let size = Infinity;
    for (let i = 0; i < bits.length; i++) for (let j = i; j < bits.length; j++) if (j - i < size && value(i, j) >= full * .9) { size = j - i; lo = i; hi = j; }
  }
  const sel = bits.slice(lo, hi + 1), a = sel[0].from, z = sel.at(-1).to, used = lines.slice(a, z + 1), first = used.find(l => !l.heading) ?? used[0];
  const quote = sel.map(b => ({ t: joinLines(b.parts), item: b.item || table })).reduce((out, b) => (out ? `${out}${b.item ? '\n' : ' '}${b.t}` : b.t), '');
  return { page: used[0].page, section: first.section, quote, rects: used.map(l => l.rect), ...(table ? { table: true } : {}), from: a, to: z };
}

/** Mejor pasaje para la pregunta, con la confianza y la opción que mejor encaja en el documento. */
export function locate(index, q, common = new Set()) {
  const right = q.options[q.correctIndex], others = q.options.filter((_, i) => i !== q.correctIndex && !isGroup(q.options[i]));
  const group = isGroup(right), negative = isNegative(q.enunciado), tries = [];
  if (group || negative) tries.push(search(index, others.join(' '), q.enunciado, common, 16));
  if (!group) tries.push(search(index, right, q.enunciado, common, 9));
  const target = { answer: group || negative ? q.options.join(' ') : right, question: q.enunciado };
  const best = tries.filter(Boolean).sort((a, b) => b.score - a.score)[0];
  if (!best) return null;
  // Si una opción «incorrecta» encaja claramente mejor en el documento, hay que revisar la pregunta.
  let rival = null;
  if (!group && !negative) q.options.forEach((o, i) => { if (i === q.correctIndex || isGroup(o)) return; const r = search(index, o, q.enunciado, common, 9); if (r && (!rival || r.score > rival.score)) rival = { ...r, option: i }; });
  const r2 = (n) => Math.round(n * 100) / 100;
  return { ...passage(index, best.from, best.to, target), score: r2(best.score), answer: r2(best.answer), order: r2(best.order), context: r2(best.context), group, negative,
    margin: rival ? r2(best.score - rival.score) : null, rival: rival?.option ?? null, rivalAt: rival ? lines(index, rival) : null };
}
const lines = (index, r) => ({ page: index.lines[r.from].page, from: r.from, to: r.to });

/** Otros pasajes posibles, para revisar a mano. */
export function candidates(index, q, common = new Set(), many = 3) {
  const right = q.options[q.correctIndex], wide = isGroup(right) || isNegative(q.enunciado);
  const answer = wide ? q.options.filter(o => !isGroup(o)).join(' ') : right;
  return search(index, answer, q.enunciado, common, wide ? 16 : 9, many).map(c => ({ ...passage(index, c.from, c.to, { answer, question: q.enunciado }), score: Math.round(c.score * 100) / 100 }));
}

const ROMAN = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10 };
/** «4.3-4.5», «Artículos 5-6, 8», «Anexo 103, 4.1»… → apartados sueltos: [{ kind, n }]. */
export function parseSections(text) {
  const out = []; let kind = 'apartado';
  for (const m of String(text ?? '').matchAll(/(art[íi]culos?|anexos?|apartados?)|([IVX]+|\d+(?:\.\d+)*)(?:\s*[-–]\s*([IVX]+|\d+(?:\.\d+)*))?(?![\p{L}\d])/giu)) {
    if (m[1]) { kind = plain(m[1]).replace(/s$/, ''); continue; }
    const norm = (v) => String(ROMAN[v] ?? v), a = norm(m[2]), b = m[3] && norm(m[3]);
    out.push({ kind, n: a });
    if (b) {
      const pa = a.split('.'), pb = b.split('.');
      if (pa.length === pb.length && pa.slice(0, -1).join() === pb.slice(0, -1).join()) for (let k = +pa.at(-1) + 1; k <= +pb.at(-1) && k < +pa.at(-1) + 30; k++) out.push({ kind, n: [...pa.slice(0, -1), k].join('.') });
      else out.push({ kind, n: b });
    }
  }
  return out;
}
/** ¿El renglón está en uno de los apartados citados (o en un subapartado suyo)? */
function sectionFilter(index, wanted) {
  const memo = new Map(), annexes = new Set(wanted.filter(w => w.kind === 'anexo').map(w => w.n));
  const test = (section) => section.split(' · ').some((part, i, all) => {
    const m = plain(part).match(/^(articulo|anexo)?[\s-]*([ivx]+(?![a-z])|\d+(?:\.\d+)*)/); if (!m) return false;
    const n = String(ROMAN[m[2].toUpperCase()] ?? m[2]), kind = m[1] ?? 'apartado';
    return wanted.some(w => w.kind === kind && (n === w.n || n.startsWith(`${w.n}.`)) && (kind === 'anexo' || annexes.size > 0 || !/^anexo/i.test(all[0]) || i === 0));
  });
  return (i) => { const s = index.lines[i].section; if (!memo.has(s)) memo.set(s, test(s)); return memo.get(s); };
}

/** Pregunta con explicación y apartado: busca dentro de él (o en todo el documento si no se reconoce). */
export function locateInSection(index, q, common = new Set()) {
  // «3.3.2.2.1» puede ser el punto 1 del apartado 3.3.2.2: si no hay título propio, vale el que lo contiene.
  let wanted = parseSections(q.section), test, known;
  for (;;) {
    test = sectionFilter(index, wanted); known = index.lines.some((_, i) => test(i));
    if (known || !wanted.some(w => /\./.test(w.n))) break;
    wanted = wanted.map(w => ({ ...w, n: w.n.replace(/\.\d+$/, '') }));
  }
  const within = known ? test : null, answer = [q.options[q.correctIndex], q.feedback].filter(Boolean).join(' ');
  const best = search(index, answer, q.enunciado, common, 9, 1, within);
  return best && { ...passage(index, best.from, best.to, { answer, question: q.enunciado }), score: Math.round(best.score * 100) / 100, answer: Math.round(best.answer * 100) / 100, known };
}
