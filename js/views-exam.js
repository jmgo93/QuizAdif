// Crear un examen: asistente de tres preguntas o configurador avanzado.
import * as packs from './packs.js';
import { btn, card, confirmDialog, empty, esc, icon, iconBtn, pageTitle, switchRow, tile, toast } from './ui.js';
import { explained as isExplained } from './model.js';
import { topicVisual } from './visuals.js';
import { EXAM_DEFAULTS, SPLITS, STATES, cleanExam, describeExam, examPlan, examPool, penaltyText } from './exam-config.js';

const noQuestions = () => empty('Sin preguntas', 'Importa o crea preguntas antes de hacer un examen.', btn('Ir al banco', 'data-nav="bank"'));
const byName = (a, b) => a.localeCompare(b, 'es');

// ---------------------------------------------------------------- ASISTENTE
export async function examWizard(root, ctx) {
  const questions = await packs.questions();
  if (!questions.length) { root.innerHTML = noQuestions(); return; }
  const attempts = await packs.attempts(), timed = attempts.filter(a => a.selectedIndex !== null && a.elapsedMs > 0 && a.elapsedMs < 3e5).slice(-200);
  const perQuestion = timed.length >= 20 ? timed.reduce((n, a) => n + a.elapsedMs, 0) / timed.length / 1000 : 30; // segundos
  const penalty = packs.exams().at(-1)?.penalty ?? 3, blocks = packs.blocks();
  const topics = [...new Set(questions.map(q => q.topic))].sort(byName), topicsOf = (b) => [...new Set(questions.filter(q => q.scope === b).map(q => q.topic))];
  const worked = questions.filter(q => (q.mistakeDebt ?? 0) > 0).length;
  const cfg = { ...EXAM_DEFAULTS, name: 'Examen rápido', penalty };
  const count = (c) => examPool(questions, { ...cfg, ...c }).length;

  const steps = [
    { ask: '¿Qué quieres preparar?', options: () => [
      { ic: 'library_books', title: 'Todo el temario', desc: `${topics.length} ${topics.length === 1 ? 'subtema' : 'subtemas'}`, set: { topics: null, state: 'all', name: 'Examen rápido' } },
      ...(blocks.length > 1 ? blocks.map(b => ({ ic: 'category', title: esc(b.name), desc: `${topicsOf(b.id).length} subtemas`, set: { topics: topicsOf(b.id), state: 'all', name: b.name } })) : []),
      ...(worked ? [{ ic: 'target', title: 'Lo que peor llevo', desc: `${worked} fallos pendientes de recuperar`, set: { topics: null, state: 'mistakes', name: 'Mis fallos' } }] : []),
      ...(topics.length > 1 ? [{ ic: 'flag', title: 'Un subtema concreto', desc: 'Elígelo de la lista', sub: true }] : [])] },
    { ask: '¿Cuántas preguntas?', options: () => {
      const max = count({}), sizes = [10, 20, 30, 50].filter(n => n < max);
      if (sizes.length < 4) sizes.push(Math.min(max, 50));
      return sizes.map(n => ({ ic: 'quiz', title: `${n} ${n === 1 ? 'pregunta' : 'preguntas'}`, desc: `Unos ${Math.max(1, Math.round(n * perQuestion / 60))} min`, set: { size: n } }));
    } },
    { ask: '¿Cómo quieres hacerlo?', options: () => {
      const minutes = Math.max(5, Math.ceil(cfg.size * 1.2 / 5) * 5); // poco más de un minuto por pregunta
      return [
        { ic: 'lightbulb', title: 'Para aprender', desc: 'Te corrige y te explica cada pregunta al momento.', set: { instant: true, minutes: 0 } },
        { ic: 'description', title: 'Como un examen', desc: `Nota al final: ${penaltyText(penalty)}.`, set: { instant: false, minutes: 0 } },
        { ic: 'timer', title: 'Examen a contrarreloj', desc: `${minutes} minutos y se entrega solo.`, set: { instant: false, minutes } }];
    } },
  ];
  let step = 0, picking = false;
  const draw = () => {
    const s = steps[step], options = picking
      ? topics.map(t => ({ emoji: topicVisual(t)[0], title: esc(t), desc: `${count({ topics: [t], state: 'all' })} preguntas`, set: { topics: [t], state: 'all', name: t } })) : s.options();
    root.innerHTML = `<div class="fade-in max-w-xl mx-auto">
      <div class="flex items-center gap-2 mb-2 -ml-3">${iconBtn('arrow_back', step || picking ? 'Paso anterior' : 'Volver', 'data-back')}
        <div class="flex-1 flex gap-1.5" role="img" aria-label="Paso ${step + 1} de ${steps.length}">${steps.map((_, i) => `<span class="progress flex-1"><div style="width:${i <= step ? 100 : 0}%"></div></span>`).join('')}</div>
        <span class="text-sm text-variant tabular-nums pl-2">${step + 1} de ${steps.length}</span></div>
      <h1 tabindex="-1" class="text-3xl leading-tight mb-5 mt-4 outline-none">${picking ? '¿Qué subtema?' : s.ask}</h1>
      <div class="space-y-3">${options.map((o, i) => o.emoji
        ? `<button data-pick="${i}" class="tile tap !py-3"><span class="text-2xl w-8 text-center" aria-hidden="true">${o.emoji}</span><span class="flex-1 min-w-0"><span class="block font-medium">${o.title}</span><span class="block text-sm text-variant">${o.desc}</span></span></button>`
        : tile({ ...o, attrs: `data-pick="${i}"`, tone: 'primary' })).join('')}</div>
      <p class="text-center mt-6">${btn(`${icon('tune')}Prefiero ajustar todo`, 'data-nav="exam"', 'text')}</p></div>`;
    root.querySelector('h1').focus({ preventScroll: true }); scrollTo(0, 0);
    root.querySelector('[data-back]').onclick = () => { if (picking) picking = false; else if (step) step--; else return ctx.go('study'); draw(); };
    root.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => {
      const o = options[+b.dataset.pick];
      if (o.sub) { picking = true; return draw(); }
      Object.assign(cfg, o.set); picking = false;
      if (++step === steps.length) return ctx.launchExam(cleanExam(cfg));
      draw();
    });
  };
  draw();
}

// ---------------------------------------------------------------- CONFIGURADOR AVANZADO
export async function examBuilder(root, ctx) {
  const questions = await packs.questions();
  if (!questions.length) { root.innerHTML = noQuestions(); return; }
  const saved = await packs.myExams(), editing = saved.find(e => e.id === ctx.params.edit);
  const cfg = cleanExam(editing ?? await packs.getPref('examenAvanzado', { ...EXAM_DEFAULTS, penalty: packs.exams().at(-1)?.penalty ?? 3 }));
  const blocks = packs.blocks(), all = [...new Set(questions.map(q => q.topic))].sort(byName), types = [...new Set(questions.map(q => q.questionType).filter(Boolean))].sort(byName);
  if (cfg.topics) { cfg.topics = cfg.topics.filter(t => all.includes(t)); if (!cfg.topics.length) cfg.topics = null; }
  cfg.types = cfg.types.filter(t => types.includes(t));
  const topicBlock = new Map(questions.map(q => [q.topic, q.scope]));
  const explained = questions.filter(isExplained).length;
  const chosen = () => cfg.topics ?? all;

  const seg = (attr, list, value, label) => `<div class="segmented" role="group" aria-label="${label}">${list.map(([v, n]) => `<button data-${attr}="${v}" aria-pressed="${String(v) === String(value)}">${n}</button>`).join('')}</div>`;
  const heading = (n, text) => `<h2 class="text-lg font-medium mb-4 flex items-center gap-3"><span class="avatar" aria-hidden="true">${n}</span>${text}</h2>`;
  const label = (text, id) => `<label class="block text-sm font-medium mb-1.5" for="${id}">${text}</label>`;
  const topicChip = (t) => `<label class="chip tap text-left !justify-start"><input type="checkbox" data-topic="${esc(t)}">${icon('check', 'tick')}<span aria-hidden="true">${topicVisual(t)[0]}</span><span>${esc(t)} <span class="opacity-70 tabular-nums" data-avail="${esc(t)}"></span></span></label>`;

  root.innerHTML = `<div class="fade-in max-w-6xl mx-auto">
    <div class="flex items-center gap-1 mb-4 -ml-3">${iconBtn('arrow_back', 'Volver', 'data-nav="study"')}<h1 class="text-2xl md:text-3xl">${editing ? 'Editar examen' : 'Examen a medida'}</h1></div>
    <div class="grid lg:grid-cols-[minmax(0,1fr)_340px] gap-4 items-start">
      <div class="space-y-4">
        ${card(`${heading(1, 'Contenido')}
          <div class="flex items-center justify-between gap-2 mb-2"><p class="text-sm font-medium">Subtemas</p><div class="flex">${btn('Todos', 'data-all', 'text', '!px-3')}${btn('Ninguno', 'data-none', 'text', '!px-3')}</div></div>
          ${blocks.map(b => { const list = all.filter(t => topicBlock.get(t) === b.id); return list.length ? `<fieldset class="mb-4">${blocks.length > 1 ? `<legend class="text-sm text-variant mb-2">${esc(b.name)}</legend>` : ''}<div class="flex flex-wrap gap-2">${list.map(topicChip).join('')}</div></fieldset>` : ''; }).join('')}
          ${label('Qué preguntas entran', 'xState')}<select id="xState" class="w-full px-4">${Object.entries(STATES).map(([k, [n]]) => `<option value="${k}">${n}</option>`).join('')}</select>
          ${types.length > 1 ? `<fieldset class="mt-4"><legend class="text-sm font-medium mb-1.5">Tipo de pregunta <span class="text-variant font-normal">(sin marcar: todos)</span></legend><div class="flex flex-wrap gap-2">${types.map(t => `<label class="chip tap"><input type="checkbox" data-type="${esc(t)}" ${cfg.types.includes(t) ? 'checked' : ''}>${icon('check', 'tick')}${esc(t)}</label>`).join('')}</div></fieldset>` : ''}
          ${explained && explained < questions.length ? `<div class="mt-3">${switchRow('Solo con explicación', `${explained.toLocaleString('es')} de ${questions.length.toLocaleString('es')} preguntas la tienen.`, 'id="xExplained"', cfg.explained)}</div>` : ''}`)}
        ${card(`${heading(2, 'Preguntas')}
          <p class="text-sm font-medium mb-1.5">Reparto entre subtemas</p>${seg('split', Object.entries(SPLITS), cfg.split, 'Reparto')}
          <p id="xSplitHelp" class="text-sm text-variant mt-2"></p>
          <div id="xSizeBox" class="mt-4">${label('Número de preguntas', 'xSize')}<div class="flex items-center gap-4"><input id="xSizeR" type="range" min="1" max="100" aria-label="Número de preguntas" class="flex-1 min-w-0"><input id="xSize" type="number" inputmode="numeric" min="1" max="200" class="w-24 px-3 text-center"></div></div>
          <div id="xCounts" class="mt-4 space-y-1"></div>`)}
        ${card(`${heading(3, 'Corrección y tiempo')}
          ${seg('instant', [['false', 'Al final, con nota'], ['true', 'Al momento']], cfg.instant, 'Corrección')}
          <p id="xInstantHelp" class="text-sm text-variant mt-2">Practicas con la explicación de cada pregunta. No cuenta como simulacro ni tiene nota.</p>
          <div id="xExamOnly" class="mt-4 space-y-4">
            <div class="grid sm:grid-cols-2 gap-4"><div>${label('Penalización', 'xPenalty')}<select id="xPenalty" class="w-full px-4">${[0, 1, 2, 3, 4, 5].map(n => `<option value="${n}">${n === 0 ? 'Los fallos no restan' : n === 1 ? 'Cada fallo resta 1 acierto' : `Cada ${n} fallos restan 1`}</option>`).join('')}${cfg.penalty > 5 ? `<option value="${cfg.penalty}">Cada ${cfg.penalty} fallos restan 1</option>` : ''}</select></div>
              <div>${label('Nota para aprobar (sobre 10)', 'xPass')}<input id="xPass" type="number" inputmode="decimal" min="0" max="10" step="0.25" class="w-full px-4"></div></div>
            <div>${switchRow('Límite de tiempo', 'Al agotarse, el examen se entrega solo.', 'id="xTimed"', cfg.minutes > 0)}
              <div id="xMinBox" class="mt-2">${label('Minutos', 'xMin')}<input id="xMin" type="number" inputmode="numeric" min="1" max="600" class="w-32 px-4"></div></div>
            ${switchRow('Permitir volver atrás', 'Puedes revisar y cambiar respuestas antes de entregar.', 'id="xBack"', cfg.back)}
          </div>
          <div class="mt-3">${switchRow('Mezclar los subtemas', 'Si no, las preguntas salen agrupadas por subtema.', 'id="xShuffleQ"', cfg.shuffleQ)}
          ${switchRow('Barajar las respuestas', 'Evita memorizar posiciones.', 'id="xShuffleO"', cfg.shuffleOptions)}</div>`)}
      </div>
      <aside class="lg:sticky lg:top-20">${card(`
        ${label('Nombre del examen', 'xName')}<input id="xName" maxlength="60" class="w-full px-4" value="${esc(cfg.name)}">
        <div id="xSummary" class="mt-4" aria-live="polite"></div>
        <div class="grid gap-2 mt-5">${btn(`${icon('play_arrow')}Empezar`, 'data-start', 'primary', 'btn-lg wide-only')}${btn(`${icon('save')}${editing ? 'Guardar cambios' : 'Guardar para repetirlo'}`, 'data-save', 'tonal')}</div>`)}</aside>
    </div><div class="startbar mt-4"><b id="xBar" class="flex-1"></b>${btn(`${icon('play_arrow')}Empezar`, 'data-start')}</div></div>`;
  const $ = (s) => root.querySelector(s), $$ = (s) => root.querySelectorAll(s);
  $('#xState').value = cfg.state; $('#xPenalty').value = cfg.penalty; $('#xPass').value = cfg.pass;
  $('#xSize').value = cfg.size; $('#xSizeR').value = cfg.size; $('#xMin').value = cfg.minutes || 30;

  let plan;
  const refresh = ({ counts = true } = {}) => {
    plan = examPlan(questions, cfg);
    const open = examPlan(questions, { ...cfg, topics: null });
    $$('[data-topic]').forEach(i => { i.checked = chosen().includes(i.dataset.topic); });
    $$('[data-avail]').forEach(s => { s.textContent = `(${open.groups.get(s.dataset.avail)?.length ?? 0})`; });
    for (const [attr, value] of [['split', cfg.split], ['instant', cfg.instant]]) $$(`button[data-${attr}]`).forEach(b => b.setAttribute('aria-pressed', String(b.dataset[attr] === String(value))));
    $('#xSplitHelp').textContent = { balanced: 'El mismo número de cada subtema.', proportional: 'Más preguntas de los subtemas con más temario.', custom: 'Decide cuántas salen de cada uno.' }[cfg.split];
    $('#xSizeBox').hidden = cfg.split === 'custom'; $('#xCounts').hidden = cfg.split !== 'custom';
    $('#xExamOnly').hidden = cfg.instant; $('#xInstantHelp').hidden = !cfg.instant; $('#xMinBox').hidden = !cfg.minutes;
    if (counts && cfg.split === 'custom') {
      $('#xCounts').innerHTML = chosen().map(t => { const max = plan.groups.get(t)?.length ?? 0; return `<div class="flex items-center gap-2"><span class="flex-1 min-w-0 text-sm">${esc(t)} <span class="text-variant">(${max})</span></span><span class="stepper">${iconBtn('remove', `Una menos de ${t}`, `data-step="-1" data-of="${esc(t)}"`)}<input type="number" inputmode="numeric" min="0" max="${max}" value="${cfg.counts[t] ?? 0}" data-count="${esc(t)}" aria-label="Preguntas de ${esc(t)}">${iconBtn('add', `Una más de ${t}`, `data-step="1" data-of="${esc(t)}"`)}</span></div>`; }).join('');
      $$('[data-count]').forEach(i => i.oninput = () => { cfg.counts[i.dataset.count] = Math.min(+i.max, Math.max(0, Math.round(+i.value) || 0)); refresh({ counts: false }); });
      $$('[data-step]').forEach(b => b.onclick = () => { const i = [...$$('[data-count]')].find(x => x.dataset.count === b.dataset.of); i.value = Math.min(+i.max, Math.max(0, (+i.value || 0) + +b.dataset.step)); i.oninput(); });
    }
    $('#xSummary').innerHTML = `<p class="text-4xl font-semibold tabular-nums">${plan.size}<span class="text-base font-normal text-variant"> ${plan.size === 1 ? 'pregunta' : 'preguntas'}</span></p>
      <p class="text-sm text-variant mt-1">${esc(describeExam(cfg, plan.size).split(' · ').slice(1).join(' · '))}</p>
      ${plan.missing ? `<p class="flex gap-2 text-sm text-amber-700 mt-3">${icon('warning', 's')}<span>Con estos filtros solo hay ${plan.available}: faltan ${plan.missing} de las que pides.</span></p>` : ''}`;
    $('#xBar').textContent = `${plan.size} ${plan.size === 1 ? 'pregunta' : 'preguntas'}`;
    $$('[data-start],[data-save]').forEach(b => { b.disabled = !plan.size; });
    if (!editing) packs.setPref('examenAvanzado', cfg);
  };

  const setTopics = (list) => { cfg.topics = list.length === all.length ? null : list; refresh(); };
  $('[data-all]').onclick = () => setTopics(all);
  $('[data-none]').onclick = () => setTopics([]);
  $$('[data-topic]').forEach(i => i.onchange = () => setTopics([...$$('[data-topic]:checked')].map(x => x.dataset.topic)));
  $$('[data-type]').forEach(i => i.onchange = () => { cfg.types = [...$$('[data-type]:checked')].map(x => x.dataset.type); refresh(); });
  $('#xState').onchange = e => { cfg.state = e.target.value; refresh(); };
  if ($('#xExplained')) $('#xExplained').onchange = e => { cfg.explained = e.target.checked; refresh(); }; else cfg.explained = false;
  $$('button[data-split]').forEach(b => b.onclick = () => {
    if (b.dataset.split === 'custom' && !Object.values(cfg.counts).some(Boolean)) cfg.counts = Object.fromEntries(examPlan(questions, cfg).counts); // parte del reparto actual
    cfg.split = b.dataset.split; refresh();
  });
  const setSize = (v, from) => { const n = Math.min(200, Math.max(1, Math.round(+v) || 1)); cfg.size = n; if (from !== 'n') $('#xSize').value = n; if (from !== 'r') $('#xSizeR').value = n; refresh(); };
  $('#xSizeR').oninput = e => setSize(e.target.value, 'r');
  $('#xSize').oninput = e => setSize(e.target.value, 'n'); $('#xSize').onblur = () => setSize(cfg.size);
  $$('button[data-instant]').forEach(b => b.onclick = () => { cfg.instant = b.dataset.instant === 'true'; refresh(); });
  $('#xPenalty').onchange = e => { cfg.penalty = +e.target.value; refresh(); };
  $('#xPass').onchange = e => { cfg.pass = Math.min(10, Math.max(0, parseFloat(e.target.value) || 0)); e.target.value = cfg.pass; refresh(); };
  const setMinutes = () => { cfg.minutes = $('#xTimed').checked ? Math.min(600, Math.max(1, Math.round(+$('#xMin').value) || 1)) : 0; refresh(); };
  $('#xTimed').onchange = setMinutes; $('#xMin').oninput = setMinutes;
  for (const [id, key] of [['#xBack', 'back'], ['#xShuffleQ', 'shuffleQ'], ['#xShuffleO', 'shuffleOptions']]) $(id).onchange = e => { cfg[key] = e.target.checked; refresh(); };
  $('#xName').oninput = e => { cfg.name = e.target.value; if (!editing) packs.setPref('examenAvanzado', cfg); };

  $$('[data-start]').forEach(b => { b.onclick = () => ctx.launchExam(cleanExam(cfg)); });
  $('[data-save]').onclick = async () => {
    const list = await packs.myExams(), exam = { ...cleanExam(cfg), id: editing?.id ?? `x${Date.now().toString(36)}` };
    await packs.setMyExams(editing ? list.map(e => (e.id === exam.id ? exam : e)) : [...list, exam]);
    toast(`«${exam.name}» guardado en Estudiar`); ctx.go('study');
  };
  refresh();
}

/** Exámenes guardados, para la pantalla Estudiar. */
export async function myExamsSection(ctx, redraw) {
  const list = (await packs.myExams()).map(cleanExam);
  return {
    html: list.length ? `<section><h2 class="text-lg font-medium mb-3">Mis exámenes</h2><div class="grid md:grid-cols-2 gap-3">${list.map(e => `
      <div class="card !p-2 !pl-4 flex items-center gap-1"><button data-run="${esc(e.id)}" class="flex-1 min-w-0 text-left py-2"><span class="block font-medium truncate">${esc(e.name)}</span><span class="block text-sm text-variant">${esc(describeExam(e, e.split === 'custom' ? Object.values(e.counts).reduce((a, b) => a + b, 0) : e.size))}</span></button>
        ${iconBtn('edit', `Editar ${e.name}`, `data-xedit="${esc(e.id)}"`)}${iconBtn('delete', `Borrar ${e.name}`, `data-xdel="${esc(e.id)}"`)}${iconBtn('play_arrow', `Empezar ${e.name}`, `data-run="${esc(e.id)}"`, 'on')}</div>`).join('')}</div></section>` : '',
    bind(root) {
      root.querySelectorAll('[data-run]').forEach(b => b.onclick = () => ctx.launchExam(list.find(e => e.id === b.dataset.run)));
      root.querySelectorAll('[data-xedit]').forEach(b => b.onclick = () => ctx.go('exam', { edit: b.dataset.xedit }));
      root.querySelectorAll('[data-xdel]').forEach(b => b.onclick = async () => {
        const e = list.find(x => x.id === b.dataset.xdel);
        if (!await confirmDialog(`¿Borrar «${e.name}»?`, 'Se borra la configuración. Las notas de los exámenes ya hechos se conservan.', 'Borrar')) return;
        await packs.setMyExams((await packs.myExams()).filter(x => x.id !== e.id)); redraw();
      });
    },
  };
}
