/**
 * ============================================================================
 * INVITATION COMPOSER — event-first, module-only composition
 * ============================================================================
 *   1. Event selection   → the event's knowledge pack (eventKnowledge/)
 *   2. Knowledge (RAG)   → fields, roles, module plan and copy for that event
 *   3. Data              → the customer's structured, unlimited-row form data
 *   4. Module selection  → certified modules from the chosen design (library.js)
 *   5. Graphics          → image slots stay as placeholders here; the create
 *                          route sends them to Nano Banana (compileAllImagesToBase64)
 *   6. Content           → fill.js writes the data into the module slots
 *   7. Composition       → one responsive HTML document, noindex, with metadata
 *
 * The AI never writes the invitation's structure: if a module type is
 * missing, it is skipped and reported, never generated free-form.
 * ============================================================================
 */

import { resolvePack, validateEventData, moduleConditionMet } from '../eventKnowledge/index.js';
import { adaptarVocabularioEvento } from '../eventDataSchema.js';
import { moduleHasUserData } from '../fromScratchContract.js';
import { getDesign, designsForEvent } from './library.js';
import { fillModule, joinNames, norm, parseSection } from './fill.js';
import { unificarDataGeminiId } from './ids.js';
import { candidatosDelRack, juegoDelDiseno, seccionDelRack } from './rack.js';
import { conDatosDelEvento } from '../invitationData.js';
import { aplicarRsvpComun } from '../rsvp.js';
import { parseHTML } from 'linkedom';
import {
  aplicarPaletaVestimentaADocumento,
  parsearPaleta,
  atribuirPaletaEnHtmlSeccion,
  scriptRuntimeHtml
} from '../../shared/vestimentaPaleta.js';

const HEX = /^#[0-9a-fA-F]{6}$/;
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const SKIP_REASONS = {
  rsvp: 'Tu plan no incluye confirmación de asistencia (RSVP).',
  data: 'Sin datos para esta sección.',
  flag: 'No se pidió.',
  missingModule: 'El diseño no tiene esta sección.',
  noSlots: 'El diseño no tiene espacio para estos datos.',
  emptySection: 'La sección no tiene nada que mostrar con tus datos.'
};

function skipReason(when) {
  if (when === 'rsvp') return SKIP_REASONS.rsvp;
  if (String(when).startsWith('flag:')) return SKIP_REASONS.flag;
  return SKIP_REASONS.data;
}

/** A module of this type from the chosen design, or from the closest other design. */
function pickModule(design, type, packId) {
  if (design.modules.has(type)) return { module: design.modules.get(type), borrowed: false };
  for (const other of designsForEvent(packId)) {
    if (other.id !== design.id && other.modules.has(type)) return { module: other.modules.get(type), borrowed: other.id };
  }
  return { module: null, borrowed: false };
}

function paletteBlocks(design, preferences) {
  const blocks = [];
  if (design.palette) {
    blocks.push(`<style data-design-palette="${escapeHtml(design.key)}">:root{${Object.entries(design.palette.vars).map(([k, v]) => `${k}:${v}`).join(';')}}</style>`);
  }
  const overrides = [];
  if (HEX.test(preferences.primaryColor || '')) overrides.push(`  --primary-color: ${preferences.primaryColor} !important;`);
  if (HEX.test(preferences.secondaryColor || '')) overrides.push(`  --secondary-color: ${preferences.secondaryColor} !important;`);
  if (overrides.length) {
    // Same block format the editor's palette panel reads and writes.
    blocks.push(`<style data-editor-color-vars="true">/* Paleta del editor */\n:root, [data-gemini-id] {\n${overrides.join('\n')}\n}</style>`);
  }
  return blocks.join('\n');
}

function assemble({ pack, design, data, sections, preferences, report, paletaVestimenta = [] }) {
  const names = pack.honorees === 2 ? joinNames([data.persona1, data.persona2]) : norm(data.nombre);
  const title = [names, pack.label].filter(Boolean).join(' · ') || 'Invitación';
  const metadata = {
    version: 1,
    createdAt: new Date().toISOString(),
    modifiedAt: new Date().toISOString(),
    eventType: pack.label,
    theme: design.label,
    primaryColor: HEX.test(preferences.primaryColor || '') ? preferences.primaryColor : (design.swatch[0] || '#f472b6'),
    secondaryColor: HEX.test(preferences.secondaryColor || '') ? preferences.secondaryColor : (design.swatch[1] || '#fb7185'),
    hiddenModules: [],
    elementStyles: {},
    composition: { pack: pack.id, design: design.id, modules: report.modules.map((m) => m.id) }
  };
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="noindex, nofollow, noarchive">
<title>${escapeHtml(title)}</title>
<!-- Invitaciones Modernas · composición modular (sin HTML generado por IA) · diseño ${escapeHtml(design.id)} -->
${paletteBlocks(design, preferences)}
<style>
html { scroll-behavior: smooth; }
body { margin: 0; background: var(--bg-color, #fff); color: var(--text-color, #222); }
@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } }
</style>
</head>
<body>
${sections.join('\n')}
<script type="application/json" id="invitation-editor-metadata">${JSON.stringify(metadata).replace(/</g, '\\u003c')}</script>
${paletaVestimenta.length ? scriptRuntimeHtml() : ''}
</body>
</html>`;
}

/**
 * Compose an invitation. Never calls an AI model.
 * @returns {{ html, pack, design, data, missing, report }}
 */
export function composeInvitation({ eventType, designId, data: rawData = {}, preferences = {}, hasRsvp = false }) {
  const pack = resolvePack(eventType);
  const { data, missing } = validateEventData(pack, rawData);
  const design = (designId && getDesign(designId)) || designsForEvent(pack.id)[0];
  if (!design) throw new Error('No hay diseños disponibles en la biblioteca.');

  const isoDateTime = data.fecha ? `${data.fecha}T${data.hora || '12:00'}:00` : null;
  const ctx = { pack, data, isoDateTime, adapting: !design.eventTypes.includes(pack.id) };
  const sections = [];
  const report = { modules: [], skipped: [], warnings: [] };
  const paletaVestimenta = parsearPaleta(preferences.vestimentaPaleta);

  for (const step of pack.modules) {
    if (!moduleConditionMet(step.when, data, { hasRsvp })) {
      report.skipped.push({ type: step.type, reason: skipReason(step.when) });
      continue;
    }
    const { module, borrowed } = pickModule(design, step.type, pack.id);
    if (!module) {
      report.skipped.push({ type: step.type, reason: SKIP_REASONS.missingModule });
      continue;
    }
    const runs = step.repeatPer ? (data[step.repeatPer] || []).map((item, i) => ({ item, instance: i + 1 })) : [{}];
    for (const run of runs) {
      const result = fillModule(module, { ...ctx, adapting: ctx.adapting || !!borrowed }, run);
      if (!result.ok) {
        report.skipped.push({ type: step.type, reason: SKIP_REASONS.noSlots });
        continue;
      }
      sections.push(paletaVestimenta.length && step.type === 'vestimenta'
        ? atribuirPaletaEnHtmlSeccion(result.html, paletaVestimenta)
        : result.html);
      report.modules.push({ type: step.type, id: module.id, borrowedFrom: borrowed || null, instance: run.instance || 1 });
      for (const w of result.warnings) report.warnings.push({ type: step.type, ...w });
    }
  }

  let html = assemble({ pack, design, data, sections, preferences, report, paletaVestimenta });
  if (isoDateTime) html = html.replace(/window\.__countdownTarget\s*=\s*[^;]+;/g, `window.__countdownTarget='${isoDateTime}';`);
  // Los datos del evento van con la invitación (ver server/invitationData.js).
  html = conDatosDelEvento(html, data, { confirmaciones: hasRsvp, festejados: pack.honorees === 2 ? [data.persona1, data.persona2] : [data.nombre] });
  // Sin formulario de confirmación: queda el botón del diseño (ver server/rsvp.js).
  html = aplicarRsvpComun(html);
  const placeholderImages = (html.match(/loremflickr\.com/g) || []).length;
  return { html, pack: pack.id, design: design.id, data, missing, report: { ...report, placeholderImages } };
}

// ---------------------------------------------------------------------------
// FILL SOBRE HTML YA GENERADO (flujo combinado: base agéntica + datos del
// wizard). Recibe la invitación producida por el proceso agéntico (que ya
// eligió los módulos del rack, los adaptó y resolvió imágenes/tema) y escribe
// los datos del pack del evento con los mismos WRITERS certificados de
// fill.js. No llama IA, no cuesta crédito: es el motor de la vista previa
// en vivo y del cierre del wizard.
//
// Toda sección de la que el cliente escribió datos tiene que verse: si al
// diseño le falta (se generó antes de que llenara el formulario) o la trae
// sin espacio para los datos, se agrega un módulo de ese tipo tomado del
// rack —del mismo juego que el diseño si lo hay— y se llena igual (rack.js).
// ---------------------------------------------------------------------------
const KNOWN_TYPES = new Set(['portada', 'padres', 'ubicacion', 'itinerario', 'confirmacion', 'detalles', 'countdown', 'padrinos', 'corte', 'galeria', 'regalos', 'vestimenta']);

/** Tipo de una <section>: prefijo del data-gemini-id; fallback al tipo del
 *  moduleMetadata (el agéntico lo deja como script inerte o activo). */
function typeOfSection(sec) {
  const gid = sec.getAttribute('data-gemini-id') || '';
  const prefix = gid.split('-')[0];
  if (KNOWN_TYPES.has(prefix)) return prefix;
  for (const sc of sec.querySelectorAll('script')) {
    const m = (sc.textContent || '').match(/(?:module_type|tipo)\s*:\s*['"]([a-z]+)['"]/i);
    if (m && KNOWN_TYPES.has(m[1].toLowerCase())) return m[1].toLowerCase();
  }
  return null;
}

const esSeccion = (nodo) => String(nodo.tagName).toUpperCase() === 'SECTION';

export function fillProvidedHtml({ html, eventType, data: rawData = {}, preferences = {}, hasRsvp = false, fromScratch = false, preview = false }) {
  const pack = resolvePack(eventType);
  const { data, missing } = validateEventData(pack, rawData);
  const full = /^<!DOCTYPE/i.test(html) || /<html[\s>]/i.test(html) ? html : `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"></head><body>${html}</body></html>`;
  const { document } = parseHTML(full);
  // Los módulos del rack nacieron como diseños de XV: antes de llenar nada,
  // su vocabulario ("Mis XV años", "la quinceañera", "Chambelanes"…) se
  // adapta al evento elegido para que el usuario nunca vea una contradicción.
  try {
    const vocabCambios = adaptarVocabularioEvento(document, eventType);
    if (vocabCambios.length) console.log(`🎯 Vocabulario adaptado a "${eventType}": ${vocabCambios.length} textos (fill)`);
  } catch (err) {
    console.warn('[VOCAB] adaptación de vocabulario omitida:', err?.message);
  }
  const body = document.body || document.documentElement;

  // Secciones de módulo de primer nivel. Los diseños desde cero pueden venir
  // envueltos en un único <main> o contenedor (el contrato lo permite): se
  // llenan y se insertan en el contenedor real de cada sección, no solo si
  // son hijas directas de <body>.
  const seccionesDeModulo = () => Array.from(body.querySelectorAll('section[data-gemini-id]'))
    .filter((sec) => !(sec.parentElement && sec.parentElement.closest('section[data-gemini-id]')));
  const contenedorDeSecciones = () => {
    const secs = seccionesDeModulo();
    const padre = secs[0] && secs[0].parentNode;
    return padre && secs.every((s) => s.parentNode === padre) ? padre : body;
  };

  const isoDateTime = data.fecha ? `${data.fecha}T${data.hora || '12:00'}:00` : null;
  const ctx = { pack, data, isoDateTime, adapting: false, keepDemo: fromScratch };
  const report = { modules: [], skipped: [], warnings: [], agregadas: [], pending: [] };
  const planByType = new Map(pack.modules.map((s) => [s.type, s]));
  const ordenPlan = new Map(pack.modules.map((s, i) => [s.type, i]));
  const llenos = new Map();       // nº de secciones llenadas por tipo
  const fallidas = new Map();     // por tipo: nº de textos editables de la sección que no se pudo llenar
  const anclas = new Map();       // por tipo: dónde estaba la sección que no se pudo llenar (ahí va su reemplazo)
  const cubierto = new Set();     // tipos que el propio diseño muestra en otra sección (ver writeDetalles)
  const plantillas = new Map();   // por tipo: { html, claves } de la sección más completa, SIN llenar (molde para clonar)
  const ultimoNodo = new Map();   // último nodo insertado por tipo (ancla para clonar)
  const seccionesIniciales = seccionesDeModulo();
  // De qué juego del rack salieron los módulos del diseño: las secciones que
  // falten se toman de ahí para que combine con lo que ya hay.
  const seccionesDiseno = seccionesIniciales.map((sec) => ({
    gid: sec.getAttribute('data-gemini-id') || '', clases: (sec.getAttribute('class') || '').split(/\s+/).filter(Boolean)
  }));
  const juego = juegoDelDiseno(seccionesDiseno);
  const afinidad = pack.id === 'quinceanera' ? 'xv' : (pack.id.startsWith('boda') ? 'boda' : null);

  // Llena una sección y devuelve { html, warnings } | null (sin insertar nada).
  const llenar = (sectionHtml, type, id, extra = {}) => {
    const r = fillModule({ section: sectionHtml, id, type }, ctx, extra);
    return r.ok ? { html: r.html, warnings: r.warnings, cubre: r.cubre || [] } : null;
  };
  // Inserta los nodos de htmlStr ANTES de ref (o al final del contenedor) y
  // devuelve el último nodo insertado.
  const insertarEn = (htmlStr, ref, contenedor) => {
    const wrap = document.createElement('div');
    wrap.innerHTML = htmlStr;
    const nodes = Array.from(wrap.childNodes).filter((n) => n.nodeType === 1 || (n.nodeType === 3 && (n.textContent || '').trim()));
    if (!nodes.length) return null;
    const cont = (ref && ref.parentNode) || contenedor || body;
    if (ref && ref.parentNode === cont) { for (const nd of nodes) cont.insertBefore(nd, ref); }
    else { cont.append(...nodes); }
    return nodes[nodes.length - 1];
  };

  // Se recorren las secciones de módulo de primer nivel, sin importar si el
  // diseño las puso directas en <body> o dentro de un <main> / contenedor.
  for (const sec of seccionesIniciales) {
    if (!esSeccion(sec)) continue;
    const type = typeOfSection(sec);
    if (!type) continue; // sección sin tipo conocido: intacta
    const step = planByType.get(type);

    if (fromScratch) {
      // Regla única de RSVP: sin plan no existe la sección de confirmación.
      if (type === 'confirmacion' && !hasRsvp) {
        report.skipped.push({ type, reason: skipReason('rsvp') });
        sec.remove();
        continue;
      }
      // Secciones pregeneradas: si el usuario todavía no captura datos de su
      // grupo, la sección no se borra ni se reemplaza. En la vista previa se
      // oculta hasta que empiece a llenarla; al final queda completa con su
      // contenido demo.
      if (type !== 'confirmacion' && !moduleHasUserData(type, data, { hasRsvp })) {
        if (preview) sec.setAttribute('data-im-pending', 'true');
        report.pending.push({ type, id: sec.getAttribute('data-gemini-id') || type });
        continue;
      }
    } else if (step && !moduleConditionMet(step.when, data, { hasRsvp })) {
      report.skipped.push({ type, reason: skipReason(step.when) });
      sec.remove();
      continue;
    }

    const n = (llenos.get(type) || 0) + 1;
    let extra = {};
    if (step && step.repeatPer) {
      const item = (data[step.repeatPer] || [])[n - 1];
      if (!item) {
        if (fromScratch) {
          if (preview) sec.setAttribute('data-im-pending', 'true');
          report.pending.push({ type, id: sec.getAttribute('data-gemini-id') || type });
          continue;
        }
        report.skipped.push({ type, reason: SKIP_REASONS.data });
        sec.remove();
        continue;
      }
      extra = { item, instance: n };
    }
    const id = sec.getAttribute('data-gemini-id') || type;
    const contenedorSec = sec.parentNode || body;
    const siguiente = sec.nextSibling; // hueco exacto de la sección
    const plantilla = sec.outerHTML;
    const claves = sec.querySelectorAll('[memory_key]').length;
    let last = null;
    let done = null;

    if (fromScratch) {
      // No se toca el nodo original hasta saber que el llenado funcionó: si
      // el writer no reconoce algún slot, la sección se conserva con su
      // contenido demo (nunca se pierde ni se sustituye por un módulo del rack).
      done = llenar(plantilla, type, id, extra);
      if (!done) {
        report.warnings.push({ type, kind: 'slots no reconocidos; se conserva el contenido base' });
        continue;
      }
      const wrap = document.createElement('div');
      wrap.innerHTML = done.html;
      const node = wrap.firstElementChild;
      if (!node) continue;
      sec.replaceWith(node);
      last = node;
    } else {
      sec.remove();
      done = llenar(plantilla, type, id, extra);
      // A section that ended up empty (all of it was sample content) is not a
      // design without room for the data: the two are told apart in the report.
      if (!done) {
        if (!step) { report.skipped.push({ type, reason: SKIP_REASONS.emptySection }); continue; }
        // Sin espacio para los datos (o de alambre): más abajo se repone con un
        // módulo del rack en este mismo hueco; si no se puede, se avisa.
        if (!fallidas.has(type)) { fallidas.set(type, claves); anclas.set(type, siguiente); }
        continue;
      }
      last = insertarEn(done.html, siguiente && siguiente.parentNode === contenedorSec ? siguiente : null, contenedorSec);
    }

    llenos.set(type, n);
    for (const t of done.cubre) cubierto.add(t);
    // El molde de las copias es la sección del tipo con más textos editables
    // (la completa). Si el diseño ya se había llenado, su primera sección pudo
    // perder los opcionales (una ubicación sin dirección) y los traía la copia.
    const molde = plantillas.get(type);
    if (!molde || claves > molde.claves) plantillas.set(type, { html: plantilla, claves });
    if (last) ultimoNodo.set(type, last);
    report.modules.push({ type, id, borrowedFrom: null, instance: n });
    for (const w of done.warnings) report.warnings.push({ type, ...w });
  }

  // Dónde va una sección nueva cuando el diseño no marcó un hueco: donde le
  // toca según el plan del evento (antes de la primera sección posterior, o
  // después de la última anterior; si no hay con qué comparar, al final).
  const anclaPorOrden = (type) => {
    const rango = ordenPlan.get(type) ?? ordenPlan.size;
    let despues = null;
    for (const sec of seccionesDeModulo()) {
      const t = typeOfSection(sec);
      if (!t || t === type || !ordenPlan.has(t)) continue;
      if (ordenPlan.get(t) > rango) return sec;
      despues = sec;
    }
    return despues ? despues.nextSibling : null;
  };

  // Agrega al diseño un módulo del rack para un paso del plan y lo llena con
  // el primer elemento de sus datos (las copias las pone el bloque de abajo).
  const agregarDelRack = (step) => {
    const item = step.repeatPer ? (data[step.repeatPer] || [])[0] : null;
    for (const cand of candidatosDelRack(step.type, { juego, afinidad })) {
      const seccion = seccionDelRack(cand.id, eventType);
      if (!seccion) continue;
      const done = llenar(seccion, step.type, cand.raiz || step.type, item ? { item, instance: 1 } : {});
      if (!done) continue;
      const ancla = anclas.get(step.type);
      const ref = ancla && ancla.parentNode ? ancla : anclaPorOrden(step.type);
      const cont = (ref && ref.parentNode) || contenedorDeSecciones();
      const last = insertarEn(done.html, ref, cont);
      plantillas.set(step.type, { html: seccion, claves: (seccion.match(/memory_key=/g) || []).length });
      if (last) ultimoNodo.set(step.type, last);
      llenos.set(step.type, 1);
      report.modules.push({ type: step.type, id: cand.raiz || step.type, borrowedFrom: cand.id, instance: 1 });
      report.agregadas.push({ type: step.type, id: cand.id });
      for (const w of done.warnings) report.warnings.push({ type: step.type, ...w });
      return true;
    }
    return false;
  };

  // Lo que el cliente llenó siempre se ve: en el flujo antiguo (catálogo/rack)
  // si al diseño le falta la sección se agrega del rack. En generación desde
  // cero NUNCA se consulta el rack: todas las secciones ya vienen generadas.
  if (!fromScratch) {
    for (const step of pack.modules) {
      if (step.when === 'always' || llenos.has(step.type) || cubierto.has(step.type)) continue;
      if (!moduleConditionMet(step.when, data, { hasRsvp })) continue;
      if (agregarDelRack(step)) continue;
      const fallida = fallidas.get(step.type);
      report.skipped.push({ type: step.type, reason: fallida === undefined ? SKIP_REASONS.missingModule : (fallida ? SKIP_REASONS.noSlots : SKIP_REASONS.missingModule) });
    }
  }

  // Ítems repetidos sin sección propia (2ª ubicación, 3er par de padrinos…):
  // se clona la sección del tipo, tal como era ANTES de llenarse, y se rellena
  // tras la anterior. Clonar la ya llenada llevaba a la copia lo que al
  // anterior le sobró o le faltó (sin dirección, sin hora…).
  for (const step of pack.modules) {
    if (!step.repeatPer) continue;
    const items = data[step.repeatPer] || [];
    const base = llenos.get(step.type) || 0;
    const extraItems = items.slice(base);
    if (!extraItems.length || !plantillas.has(step.type)) continue;
    let ancla = ultimoNodo.get(step.type);
    for (let i = 0; i < extraItems.length; i++) {
      const done = llenar(plantillas.get(step.type).html, step.type, step.type, { item: extraItems[i], instance: base + i + 1 });
      if (!done) continue;
      const cont = (ancla && ancla.parentNode) || contenedorDeSecciones();
      const ref = ancla && ancla.parentNode ? ancla.nextSibling : null;
      const last = insertarEn(done.html, ref, cont);
      if (last) { ancla = last; ultimoNodo.set(step.type, last); }
      report.modules.push({ type: step.type, id: step.type, borrowedFrom: null, instance: base + i + 1 });
      for (const w of done.warnings) report.warnings.push({ type: step.type, ...w });
    }
  }

  // Dos textos no pueden compartir identificador (el editor corregía uno al
  // tocar el otro). Los diseños que adapta la IA a veces lo traían repetido.
  const repetidos = unificarDataGeminiId(document);
  if (repetidos) console.log(`🆔 ${repetidos} identificador(es) repetido(s) corregido(s) al llenar`);

  // Paleta de código de vestimenta elegida en el asistente: se guarda como
  // atributo de cada sección de vestimenta y el runtime inyectado la pinta.
  if (preferences.vestimentaPaleta) {
    try {
      const n = aplicarPaletaVestimentaADocumento(document, preferences.vestimentaPaleta);
      if (n) console.log(`👗 Paleta de vestimenta aplicada a ${n} sección(es)`);
    } catch (err) {
      console.warn('[VESTIMENTA] no se pudo aplicar la paleta:', err?.message);
    }
  }

  let finalHtml = '<!DOCTYPE html>\n' + (document.documentElement ? document.documentElement.outerHTML : body.innerHTML);
  // Paleta del cliente: el mismo bloque que el editor lee y escribe.
  const overrides = [];
  if (HEX.test(preferences.primaryColor || '')) overrides.push(`  --primary-color: ${preferences.primaryColor} !important;`);
  if (HEX.test(preferences.secondaryColor || '')) overrides.push(`  --secondary-color: ${preferences.secondaryColor} !important;`);
  if (overrides.length) {
    const block = `<style data-editor-color-vars="true">/* Paleta del editor */\n:root, [data-gemini-id] {\n${overrides.join('\n')}\n}</style>`;
    finalHtml = /<style data-editor-color-vars/.test(finalHtml)
      ? finalHtml.replace(/<style data-editor-color-vars[^]*?<\/style>/, block)
      : (/<\/head>/i.test(finalHtml) ? finalHtml.replace(/<\/head>/i, `${block}\n</head>`) : finalHtml.replace(/(<body[^>]*>)/i, `$1${block}`));
  }
  if (isoDateTime) {
    finalHtml = finalHtml.replace(/window\.__countdownTarget\s*=\s*[^;]+;/g, `window.__countdownTarget='${isoDateTime}';`);
    finalHtml = finalHtml.replace(/data-countdown-target="[^"]*"/g, `data-countdown-target="${isoDateTime}"`);
  }
  // Lo que el cliente capturó va con la invitación: el diseño no siempre tiene
  // dónde mostrarlo todo, y el servicio que lo entrega lo lee de aquí.
  finalHtml = conDatosDelEvento(finalHtml, data, { confirmaciones: hasRsvp, festejados: pack.honorees === 2 ? [data.persona1, data.persona2] : [data.nombre] });
  finalHtml = aplicarRsvpComun(finalHtml);
  // Vista previa desde cero: las secciones pendientes están en el HTML pero
  // ocultas hasta que el usuario escriba datos en su grupo. Al finalizar no se
  // oculta nada: la invitación queda completa con todos los módulos.
  if (fromScratch && preview && finalHtml.includes('data-im-pending="true"')) {
    const ocultar = '<style data-im-pending-style>[data-im-pending="true"]{display:none!important}</style>';
    finalHtml = /<\/head>/i.test(finalHtml)
      ? finalHtml.replace(/<\/head>/i, `${ocultar}\n</head>`)
      : finalHtml.replace(/(<body[^>]*>)/i, `$1${ocultar}`);
  }
  const placeholderImages = (finalHtml.match(/loremflickr\.com/g) || []).length;
  return { html: finalHtml, pack: pack.id, data, missing, report: { ...report, placeholderImages } };
}
