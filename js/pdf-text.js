// Corrección del texto extraído de un PDF. Lo comparten el visor y scripts/lib/pdf.mjs.

// Algunos PDF declaran mal la codificación de su fuente: los acentos salen como otros signos («informaciÛn»).
const SAFE = { 'Û': 'ó', 'Ì': 'í', 'È': 'é', 'Ò': 'ñ', '˙': 'ú', '·': 'á', '¡': 'Á', 'Õ': 'Í', '⁄': 'Ú', '¸': 'ü', '∫': 'º', 'ø': '¿', '™': 'ª', '∞': '°' };
const CAPS = { '”': 'Ó', '…': 'É', '—': 'Ñ' };
export const isBroken = (text) => (text.match(/[a-z][ÛÌÒ˙]|[ÛÌÒ˙][a-z]/g) ?? []).length > 20;
export const repairAccents = (s) => s.replace(/[ÛÌÈÒ˙·¡Õ⁄¸∫ø™∞]/g, c => SAFE[c])
  .replace(/(?<=[A-ZÁÍÚ])[”…—](?=[A-ZÁÍÚ])|(?<=\bA?)[”](?=[A-Z])|(?<=[A-ZÁÍÚ]{2})”/g, c => CAPS[c])
  .replace(/(^|\s)…(?=[a-z]{2})/g, '$1É').replace(/(?<![\p{L}\d])<(?=\p{L}{2})/gu, '«').replace(/(?<=[\p{L}\d)])=(?=[\s,.;:)]|$)/gu, '»')
  // La fuente de símbolos guarda «≤» y «≥» como «f» y «g».
  .replace(/(?<=^|[\s|(>]|mm|\p{Ll}{4})([fg])\s?(?=\d)/gu, (_, c) => (c === 'f' ? '≤ ' : '≥ '));
