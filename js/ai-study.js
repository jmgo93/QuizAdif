// Exportación para estudiar con una IA y lectura de las explicaciones que devuelve.
const LETTERS = 'ABCDEFGH';
export const MODES = {
  explicar: { name: 'Explícame el porqué', desc: 'Una explicación razonada de cada pregunta, con la cita de tu teoría.' },
  tutor: { name: 'Hazme de tutor', desc: 'Te pregunta una a una, espera tu respuesta y te guía hasta que lo entiendes.' },
  comprobar: { name: 'Comprueba y guarda en la app', desc: 'Contrasta cada respuesta con la teoría y devuelve un JSON para importar las explicaciones aquí.' },
};

const TASKS = {
  explicar: `TAREA
Para cada pregunta, en este orden:
1. Por qué es correcta la respuesta del banco, en 2-4 frases claras.
2. Por qué no lo son las demás. Si consta mi respuesta, céntrate en qué confusión me llevó a ella.
3. La cita de la teoría en la que te basas (documento y apartado o página).
4. Un truco breve para recordarlo.
Al terminar, resume qué conceptos confundo de forma repetida y propón 5 preguntas nuevas para comprobar que lo he entendido, con las soluciones al final.`,
  tutor: `TAREA
Actúa como tutor. Trabajaremos las preguntas DE UNA EN UNA:
1. Plantéame la pregunta con sus opciones, sin decirme la correcta ni mi respuesta anterior, y ESPERA a que conteste.
2. Si acierto, pídeme que justifique el porqué con mis palabras y corrige lo que falte.
3. Si fallo, no me des la solución: dame una pista basada en la teoría y deja que lo intente otra vez. Después explícamelo citando el documento y el apartado.
4. Cada 5 preguntas, resume mis errores y vuelve a preguntarme lo fallado de otra forma.
Empieza ya por la primera pregunta.`,
  comprobar: `TAREA
Contrasta cada pregunta con la teoría adjunta y responde ÚNICAMENTE con un objeto JSON válido, sin texto antes ni después:
{
  "explicaciones": [
    {
      "id": "el id exacto de la pregunta",
      "veredicto": "coincide",
      "explicacion": "Por qué la respuesta es correcta y por qué fallan las demás (2-4 frases).",
      "cita": "Documento y apartado o página"
    }
  ]
}
"veredicto" solo puede ser: "coincide" (la teoría respalda la respuesta del banco), "discrepa" (la teoría la contradice; explica cuál sería la correcta) o "no_consta" (la teoría no lo aclara).`,
};

/** items: [{ q, selected?, times? }] · selected es el índice de la última respuesta equivocada. */
export function buildStudyPrompt(items, { mode = 'explicar', packName = '', references = [], withAnswers = true } = {}) {
  const body = items.map(({ q, selected, times }, n) => {
    const lines = [`### ${n + 1}. ${q.enunciado}`, `id: ${q.id} · Subtema: ${q.topic}${q.documentId ? ` · Fuente: ${q.documentId}${q.section ? `, § ${q.section}` : ''}` : ''}`, ''];
    q.options.forEach((o, i) => lines.push(`${LETTERS[i]}) ${o}`));
    lines.push('', `Respuesta del banco: ${LETTERS[q.correctIndex]}`);
    if (withAnswers && Number.isInteger(selected) && q.options[selected] !== undefined) lines.push(`Mi última respuesta equivocada: ${LETTERS[selected]}${times > 1 ? ` (la he fallado ${times} veces)` : ''}`);
    if (q.ref?.quote) lines.push(`Pasaje del documento (${[q.ref.section, `pág. ${q.ref.page}`].filter(Boolean).join(', ')})${q.ref.status === 'duda' ? ', sin confirmar' : ''}: «${q.ref.quote.replace(/\s*\n\s*/g, ' / ')}»`);
    if (q.ref?.warn) lines.push(`Aviso: ${q.ref.warn}`);
    if (q.feedback) lines.push(`Explicación del banco: ${q.feedback}`);
    return lines.join('\n');
  }).join('\n\n');
  return `Eres un profesor experto en ${packName || 'la materia'}. Estoy preparando un examen tipo test y quiero entender estas ${items.length} preguntas, no memorizarlas.

MATERIAL
Te adjunto la teoría. Úsala como única fuente.${references.length ? ` La bibliografía de este temario es:\n${references.map(r => `- ${r}`).join('\n')}` : ''}

REGLAS
- Si la teoría adjunta no aclara algo, dilo expresamente: no lo completes de memoria ni inventes citas.
- La respuesta del banco puede estar equivocada. Si la teoría la contradice, avísame y razona por qué.
- Si no te he adjuntado la teoría, pídemela antes de empezar.
- Responde en español.

${TASKS[mode] ?? TASKS.explicar}

PREGUNTAS (${items.length})

${body}
`;
}

const VERDICTS = ['coincide', 'discrepa', 'no_consta'];
/** Lee la respuesta de la IA, aunque venga rodeada de texto o de un bloque de código. */
export function parseExplanations(text) {
  const from = text.indexOf('{'), to = text.lastIndexOf('}');
  let data;
  try { data = JSON.parse(text.slice(from, to + 1)); } catch { throw new Error('No se encuentra un JSON válido. Copia desde la primera { hasta la última }.'); }
  if (!Array.isArray(data.explicaciones)) throw new Error('El JSON no contiene «explicaciones». Usa el modo «Comprueba y guarda en la app».');
  return data.explicaciones.filter(e => e?.id && String(e.explicacion ?? '').trim()).map(e => ({
    id: String(e.id).trim(),
    note: { text: String(e.explicacion).trim().slice(0, 4000), cite: String(e.cita ?? '').trim().slice(0, 500), verdict: VERDICTS.includes(e.veredicto) ? e.veredicto : 'no_consta', at: Date.now() },
  }));
}
