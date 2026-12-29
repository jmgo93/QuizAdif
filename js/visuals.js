// Icono y color de cada tema: los define el paquete; si no, se asigna uno estable según el nombre.
const PALETTE = [['#e5f1ff', '#85b7e8'], ['#fff7d6', '#e9c96b'], ['#e2f7e8', '#87c89a'], ['#fde8f2', '#e6a1bf'], ['#eee9ff', '#ac9be8'], ['#ddf7f7', '#79caca'], ['#ffeddd', '#dda77a']];
let topics = {};
export const setTopicVisuals = (map) => { topics = map ?? {}; };

const color = (v) => (/^#[0-9a-f]{3,8}$/i.test(v ?? '') ? v : null); // se inserta en style=""
const icon = (v) => String(v ?? '').replace(/[<>&"']/g, '').slice(0, 8);
export const topicVisual = (topic) => {
  const hash = [...String(topic)].reduce((n, c) => (n * 31 + c.codePointAt(0)) >>> 0, 0);
  const [bg, border] = PALETTE[hash % PALETTE.length], own = Object.hasOwn(topics, topic) ? topics[topic] : [];
  return [icon(own[0]) || '📚', color(own[1]) ?? bg, color(own[2]) ?? border];
};

export const categoryIcon = category => {
  const c = String(category || '').toLowerCase();
  if (/seguridad|prevenci|riesgo|emergencia/.test(c)) return '🛡️';
  if (/document|comunica|informaci|registro|dato/.test(c)) return '📄';
  if (/responsab|competencia|funci|organiz/.test(c)) return '👥';
  if (/plazo|tiempo|frecuencia|periodic/.test(c)) return '⏱️';
  if (/proced|actuaci|operaci|trabajo/.test(c)) return '⚙️';
  if (/definici|concept|objeto|alcance/.test(c)) return '💡';
  if (/material|componente|elemento|equipo/.test(c)) return '🧩';
  if (/inspecci|control|verifica|comprob/.test(c)) return '🔎';
  if (/norma|disposici|legal|requisito/.test(c)) return '⚖️';
  return '🏷️';
};
