// Gráficos SVG sin dependencias, con detalle al pasar el ratón, tocar o enfocar con el teclado.
// Los colores están en css/m3.css. Azul y rojo validados para daltonismo en claro y oscuro; el color nunca es la única pista (hay leyenda, etiquetas o tabla).
export const COLOR = { ok: 'var(--chart-ok)', bad: 'var(--chart-bad)', grid: 'var(--chart-grid)', axis: 'var(--chart-axis)', ink: 'rgb(var(--on-surface))', soft: 'var(--chart-soft)' };
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, text) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text !== undefined) n.textContent = text;
  return n;
};
export const num = (n, d = 1) => n.toLocaleString('es', { minimumFractionDigits: d, maximumFractionDigits: d });

let tip;
function showTip(target, title, rows) {
  tip ??= document.body.appendChild(Object.assign(document.createElement('div'), { id: 'chartTip', className: 'fixed z-50 pointer-events-none bg-white border border-slate-200 shadow-lg rounded-lg px-3 py-2 text-xs' }));
  tip.replaceChildren();
  tip.append(Object.assign(document.createElement('div'), { className: 'text-slate-500 mb-1', textContent: title }));
  for (const [value, label, color] of rows) {
    const row = Object.assign(document.createElement('div'), { className: 'flex items-center gap-1.5' });
    if (color) { const k = document.createElement('span'); k.style.cssText = `width:10px;height:2px;background:${color}`; row.append(k); }
    row.append(Object.assign(document.createElement('b'), { textContent: value }), Object.assign(document.createElement('span'), { className: 'text-slate-500', textContent: label }));
    tip.append(row);
  }
  tip.hidden = false;
  const r = target.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
  tip.style.top = `${r.top - h - 8 > 0 ? r.top - h - 8 : r.bottom + 8}px`;
}
export const hideTip = () => { if (tip) tip.hidden = true; };
addEventListenerSafe('scroll', hideTip);
function addEventListenerSafe(type, fn) { globalThis.addEventListener?.(type, fn, { passive: true }); }

function hit(svg, x, y, w, h, title, rows, { onEnter, onLeave, onClick } = {}) {
  const r = el('rect', { x, y, width: w, height: h, fill: 'transparent', tabindex: 0, role: onClick ? 'button' : 'img', 'aria-label': `${title}: ${rows.map(([v, l]) => `${v} ${l}`).join(', ')}` });
  if (onClick) { r.style.cursor = 'pointer'; r.addEventListener('click', onClick); r.addEventListener('keydown', e => { if (e.key === 'Enter') onClick(); }); }
  const on = () => { showTip(r, title, rows); onEnter?.(); }, off = () => { hideTip(); onLeave?.(); };
  for (const t of ['pointerenter', 'focus']) r.addEventListener(t, on);
  for (const t of ['pointerleave', 'blur']) r.addEventListener(t, off);
  svg.append(r);
}
/** Redibuja si cambia el ancho: girar el móvil, redimensionar o estilos que llegan después del primer pintado. */
function responsive(draw) {
  return (box, ...args) => {
    let width = box.clientWidth; draw(box, ...args);
    const watch = new ResizeObserver(() => {
      if (!box.isConnected) return watch.disconnect();
      if (box.clientWidth && box.clientWidth !== width) { width = box.clientWidth; hideTip(); draw(box, ...args); }
    });
    watch.observe(box);
  };
}
function frame(box, height, label) {
  const width = Math.max(260, box.clientWidth);
  const svg = el('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'group', 'aria-label': label });
  svg.style.cssText = 'display:block;max-width:100%;font:12px "Roboto Flex",system-ui,sans-serif';
  box.replaceChildren(svg);
  return { svg, width };
}
const tick = (svg, x, y, text, anchor = 'end') => svg.append(el('text', { x, y, fill: COLOR.soft, 'text-anchor': anchor }, text));
const line = (svg, x1, y1, x2, y2, stroke = COLOR.grid, extra = {}) => svg.append(el('line', { x1, y1, x2, y2, stroke, 'stroke-width': 1, ...extra }));

/** Evolución de la nota (0-10). points: [{ at, grade, name, correct, incorrect, blank }] */
export const gradeChart = responsive(drawGrade);
function drawGrade(box, points, { pass = 5, onPick } = {}) {
  const H = 220, L = 28, R = 40, T = 14, B = 26, { svg, width } = frame(box, H, 'Evolución de la nota de los simulacros');
  const y = (g) => T + (H - T - B) * (1 - g / 10), x = (i) => (points.length === 1 ? (L + width - R) / 2 : L + 10 + (width - L - R - 10) * i / (points.length - 1));
  for (const g of [0, 2.5, 5, 7.5, 10]) { line(svg, L, y(g), width - R, y(g), g ? COLOR.grid : COLOR.axis); tick(svg, L - 6, y(g) + 4, num(g, g % 1 ? 1 : 0)); }
  line(svg, L, y(pass), width - R, y(pass), COLOR.soft, { 'stroke-width': 1.5, 'stroke-dasharray': '6 4' });
  tick(svg, L + 4, y(pass) - 5, `Aprobado ${pass}`, 'start');
  const cross = el('line', { y1: T, y2: H - B, stroke: COLOR.axis, visibility: 'hidden' }); svg.append(cross);
  svg.append(el('polyline', { points: points.map((p, i) => `${x(i)},${y(p.grade)}`).join(' '), fill: 'none', stroke: COLOR.ok, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  const date = (p) => new Date(p.at).toLocaleDateString('es', { day: '2-digit', month: '2-digit' });
  points.forEach((p, i) => svg.append(el('circle', { cx: x(i), cy: y(p.grade), r: points.length > 25 ? 3 : 4.5, fill: COLOR.ok, stroke: 'var(--chart-surface)', 'stroke-width': 2 })));
  const last = points.at(-1);
  svg.append(el('text', { x: x(points.length - 1) + 9, y: y(last.grade) + 4, fill: COLOR.ink, 'font-weight': 700 }, num(last.grade)));
  tick(svg, x(0), H - 8, date(points[0]), points.length === 1 ? 'middle' : 'start');
  if (points.length > 1) tick(svg, x(points.length - 1), H - 8, date(last), 'end');
  const w = Math.max(24, (width - L - R) / points.length);
  points.forEach((p, i) => hit(svg, x(i) - w / 2, T, w, H - T - B, `${p.name} · ${date(p)}`,
    [[num(p.grade, 2), 'sobre 10', COLOR.ok], [p.correct, 'aciertos'], [p.incorrect, 'fallos'], [p.blank, 'en blanco']],
    { onEnter: () => { cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible'); }, onLeave: () => cross.setAttribute('visibility', 'hidden'), onClick: onPick && (() => onPick(p)) }));
}

/** Aciertos y fallos por día o semana. */
export const activityChart = responsive(drawActivity);
function drawActivity(box, series) {
  const H = 190, L = 34, R = 6, T = 10, B = 24, { svg, width } = frame(box, H, 'Respuestas por fecha');
  const top = Math.max(4, ...series.map(d => d.correct + d.incorrect)), pow = 10 ** Math.floor(Math.log10(top / 2)), step = [1, 2, 5, 10].map(n => Math.max(1, n * pow)).find(s => s * 4 >= top), max = Math.ceil(top / step) * step;
  const y = (v) => T + (H - T - B) * (1 - v / max), band = (width - L - R) / series.length, bw = Math.min(24, Math.max(2, band - 2));
  for (let v = 0; v <= max; v += step) { line(svg, L, y(v), width - R, y(v), v ? COLOR.grid : COLOR.axis); tick(svg, L - 6, y(v) + 4, v.toLocaleString('es')); }
  const name = (d) => `${d.week ? 'Semana del ' : ''}${new Date(d.from).toLocaleDateString('es', { day: 'numeric', month: 'short' })}`;
  const block = (x, y0, y1, fill, cap) => { const h = y0 - y1, r = cap ? Math.min(4, bw / 2, h) : 0; if (h > 0) svg.append(el('path', { d: `M${x},${y0}V${y1 + r}Q${x},${y1} ${x + r},${y1}H${x + bw - r}Q${x + bw},${y1} ${x + bw},${y1 + r}V${y0}Z`, fill })); };
  series.forEach((d, i) => {
    const x = L + band * i + (band - bw) / 2, mid = y(d.correct), gap = d.correct && d.incorrect ? 2 : 0;
    block(x, y(0), mid, COLOR.ok, !d.incorrect); block(x, mid - gap, Math.min(mid - gap, y(d.correct + d.incorrect)), COLOR.bad, true);
  });
  series.forEach((d, i) => {
    const n = d.correct + d.incorrect;
    if (n) hit(svg, L + band * i, T, band, H - T - B, name(d), [[d.correct, 'aciertos', COLOR.ok], [d.incorrect, 'fallos', COLOR.bad], [`${Math.round(100 * d.correct / n)} %`, 'de acierto']]);
  });
  tick(svg, L, H - 6, name(series[0]), 'start'); tick(svg, width - R, H - 6, series.at(-1).week ? 'esta semana' : 'hoy', 'end');
}
