/**
 * MOTOR DE GENERACIÓN DESDE CERO (sin rack modular).
 *
 * Flujo:
 *   1. (Opcional) análisis de visión de la imagen de concepto con Helium.
 *   2. Dirección de arte única por generación (semilla nueva, sin catálogo).
 *   3. Una llamada a Gemini (Helium por defecto, con fallback) que escribe la
 *      invitación completa desde cero siguiendo el contrato de módulos.
 *   4. Normalización determinista (IDs, countdown, RSVP, metadata).
 *   5. Validación bloqueante; si falta algo se pide una regeneración/reparación
 *      dirigida SIN consultar el rack.
 *   6. Resolución de imágenes con el pipeline existente (biblioteca local /
 *      proveedor gratuito / Nano Banana), nunca con módulos del rack.
 *
 * El rack modular (knowledge_base_modules, RAG templates, catálogo) no se
 * consulta en ningún punto de este archivo.
 */
import { randomBytes } from 'crypto';
import { parseHTML } from 'linkedom';
import {
  DEFAULT_TEXT_MODEL,
  DEFAULT_VISION_MODEL,
  TEXT_MODEL_FALLBACKS,
  VISION_MODEL_FALLBACKS,
  resolveModelChain,
  esErrorDeModeloNoDisponible
} from './modelCatalog.js';
import {
  buildDemoData,
  validateInvitationHtml,
  modulesForGeneration,
  MODULE_ORDER,
  eventFlavor
} from './fromScratchContract.js';
import {
  FROM_SCRATCH_SYSTEM_PROMPT,
  buildFromScratchUserPrompt
} from './fromScratchPrompt.js';
import { resolvePlaceholders } from './agentOrchestrator.js';
import { unificarDataGeminiId } from './composer/ids.js';

const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
const CALL_TIMEOUT_MS = 240000;

/* ============================================================================
 * Llamada a Gemini con fallback de modelos
 * ============================================================================ */

async function callGeminiOnce({ apiKey, model, promptText, imageParts = [], temperature = 0.95, maxOutputTokens = 65536, timeoutMs = CALL_TIMEOUT_MS }) {
  const url = `${GEMINI_ENDPOINT}/${encodeURIComponent(model)}:generateContent`;
  const parts = [{ text: promptText }, ...imageParts];
  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature,
      topP: 0.95,
      topK: 40,
      maxOutputTokens
    }
  };
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs)
  });
  let data = null;
  const rawText = await resp.text().catch(() => '');
  if (resp.ok) {
    try { data = JSON.parse(rawText); } catch { data = null; }
  }
  if (!resp.ok) {
    let msg = `HTTP ${resp.status}`;
    try { msg = JSON.parse(rawText)?.error?.message || msg; } catch { msg = rawText.slice(0, 300) || msg; }
    const err = new Error(`Gemini ${resp.status}: ${msg}`);
    err.status = resp.status;
    err.messageApi = msg;
    throw err;
  }
  if (!data) throw new Error('Respuesta de Gemini no es JSON válido');
  const cand = data.candidates?.[0] || {};
  const partsOut = Array.isArray(cand.content?.parts) ? cand.content.parts : [];
  const textParts = partsOut.filter((p) => typeof p?.text === 'string' && p.thought !== true).map((p) => p.text);
  const text = textParts.join('');
  const finishReason = cand.finishReason || '';
  if (!text || !text.trim()) {
    const err = new Error(`Gemini devolvió respuesta vacía${finishReason ? ` (finishReason=${finishReason})` : ''}`);
    err.finishReason = finishReason;
    throw err;
  }
  return { text, model, finishReason, usage: data.usageMetadata || null };
}

/**
 * Intenta el modelo configurado y luego la cadena de fallback. Solo cambia de
 * modelo cuando el error indica que ese modelo no existe/no está habilitado;
 * otros errores (cuota, red, seguridad) se propagan.
 */
export async function callGeminiWithFallback({
  apiKey,
  configuredModel,
  fallbacks,
  promptText,
  imageParts = [],
  temperature = 0.95,
  maxOutputTokens = 65536,
  timeoutMs = CALL_TIMEOUT_MS,
  label = 'generación'
}) {
  if (!apiKey || !String(apiKey).trim()) throw new Error('No hay API key de Google configurada');
  const chain = resolveModelChain(configuredModel, fallbacks);
  let lastError = null;
  for (const model of chain) {
    try {
      const result = await callGeminiOnce({ apiKey, model, promptText, imageParts, temperature, maxOutputTokens, timeoutMs });
      if (model !== chain[0]) console.warn(`[FROM-SCRATCH] ${label}: usando fallback ${model} (el configurado ${chain[0]} no está disponible)`);
      return result;
    } catch (e) {
      lastError = e;
      if (esErrorDeModeloNoDisponible(e.status, e.messageApi || e.message) && chain[chain.length - 1] !== model) {
        console.warn(`[FROM-SCRATCH] ${label}: modelo ${model} no disponible (${e.status || 'sin status'}), probando siguiente...`);
        continue;
      }
      throw e;
    }
  }
  throw lastError || new Error('No se pudo llamar a ningún modelo de Gemini');
}

/* ============================================================================
 * Visión: imagen de concepto -> guía de diseño JSON
 * ============================================================================ */

const CONCEPT_VISION_PROMPT = `Eres un director de arte de invitaciones digitales. Analiza la IMAGEN de referencia que acompaña este mensaje y responde SOLO un JSON válido (sin markdown, sin texto extra) con esta forma exacta:
{
  "paleta": ["#rrggbb", "#rrggbb", "#rrggbb", "#rrggbb"],
  "tipografia": { "titulos": "serif|script|display|sans|blackletter|deco", "cuerpo": "serif|sans", "notas": "..." },
  "layout": "descripción breve de la composición y jerarquía visual",
  "motivos": ["motivo 1", "motivo 2"],
  "texturas": ["textura o material 1", "textura o material 2"],
  "mood": "2-4 palabras",
  "formalidad": "formal|semi-formal|festiva|infantil|minimalista|otra",
  "iluminacion": "descripción breve",
  "elementos_destacados": ["elemento 1", "elemento 2"],
  "evitar": ["qué NO copiar o evitar"]
}
Extrae los colores hex aproximados reales de la imagen. Describe la estética, no copies textos, marcas ni logotipos literales. Máximo 4 colores y 4 elementos por lista.`;

export async function analyzeConceptImage({ apiKey, configuredModel, eventType = '', brief = '', attachment }) {
  if (!attachment || attachment.type !== 'image' || !attachment.content) return null;
  const content = String(attachment.content);
  const m = /^data:([^;,]+)?(?:;base64)?,(.*)$/s.exec(content);
  const mime = attachment.mimeType || (m && m[1]) || 'image/jpeg';
  const b64 = m ? m[2] : content;
  if (!b64 || b64.length < 32) return null;
  const promptText = `${CONCEPT_VISION_PROMPT}\n\nContexto del evento: ${eventType || 'invitación digital'}\nBrief del cliente: ${String(brief || '').slice(0, 800)}`;
  const imageParts = [{ inline_data: { mime_type: mime, data: b64 } }];
  try {
    const result = await callGeminiWithFallback({
      apiKey,
      configuredModel: configuredModel || DEFAULT_VISION_MODEL,
      fallbacks: VISION_MODEL_FALLBACKS,
      promptText,
      imageParts,
      temperature: 0.25,
      maxOutputTokens: 2048,
      label: 'visión'
    });
    const guide = parseJsonLoose(result.text);
    if (!guide || typeof guide !== 'object') return null;
    return sanitizeConceptGuide(guide, result.model);
  } catch (e) {
    console.warn('[FROM-SCRATCH] análisis de imagen de concepto omitido:', e.message);
    return null;
  }
}

function parseJsonLoose(text) {
  const raw = String(text || '').replace(/```json\s*/gi, '').replace(/```/g, '').trim();
  const first = raw.indexOf('{');
  const last = raw.lastIndexOf('}');
  if (first < 0 || last <= first) return null;
  try { return JSON.parse(raw.slice(first, last + 1)); } catch { return null; }
}

function sanitizeConceptGuide(raw, model = '') {
  const hex = (v) => (/^#[0-9a-f]{6}$/i.test(String(v || '').trim()) ? String(v).trim().toLowerCase() : null);
  const list = (v, max = 4, len = 90) => (Array.isArray(v) ? v : (typeof v === 'string' ? [v] : []))
    .map((x) => String(x || '').replace(/\s+/g, ' ').trim().slice(0, len)).filter(Boolean).slice(0, max);
  const s = (v, len = 160) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, len);
  const tip = raw.tipografia && typeof raw.tipografia === 'object' ? raw.tipografia : {};
  return {
    paleta: list(raw.paleta, 4, 7).map(hex).filter(Boolean),
    tipografia: {
      titulos: s(tip.titulos || raw.tipografia, 40),
      cuerpo: s(tip.cuerpo, 40),
      notas: s(tip.notas, 140)
    },
    layout: s(raw.layout, 200),
    motivos: list(raw.motivos, 4, 80),
    texturas: list(raw.texturas, 4, 80),
    mood: s(raw.mood, 80),
    formalidad: s(raw.formalidad, 40),
    iluminacion: s(raw.iluminacion, 120),
    elementos_destacados: list(raw.elementos_destacados, 4, 80),
    evitar: list(raw.evitar, 4, 80),
    modelo_vision: model
  };
}

/* ============================================================================
 * Dirección de arte única por generación
 * ============================================================================ */

const LAYOUT_ARCHETYPES = [
  { key: 'editorial-asimétrico', layout: 'Editorial asimétrico: retícula rota, gran jerarquía tipográfica, imágenes a sangre y espacio negativo generoso.', typography: ['Playfair Display', 'DM Sans'], mood: 'editorial y sofisticado' },
  { key: 'collage-artesanal', layout: 'Collage artesanal: fotos superpuestas con cinta/recortes, texturas de papel, polaroids inclinadas y capas.', typography: ['Cormorant Garamond', 'Karla'], mood: 'cálido y artesanal' },
  { key: 'cinemático-pantalla', layout: 'Cinemático a pantalla completa: portada inmersiva, secciones a sangre, transiciones por scroll y overlays de luz.', typography: ['Cinzel', 'Montserrat'], mood: 'dramático y de cine' },
  { key: 'botánico-etéreo', layout: 'Botánico etéreo: marcos orgánicos, curvas, ramas/hojas SVG, capas suaves y aire romántico.', typography: ['Great Vibes', 'Lora'], mood: 'romántico y natural' },
  { key: 'art-déco-geométrico', layout: 'Art déco geométrico: simetría, líneas doradas, arcos, marcos escalonados y ornamentos repetidos.', typography: ['Marcellus', 'Josefin Sans'], mood: 'glamuroso y clásico' },
  { key: 'brutalista-poético', layout: 'Brutalista poético: tipografía desproporcionada, bloques crudos, contraste fuerte y composición inesperada.', typography: ['Space Grotesk', 'Lora'], mood: 'audaz y contemporáneo' },
  { key: 'storybook-capas', layout: 'Storybook por capas: escenas ilustradas con SVG/CSS, texturas suaves, ritmo de cuento y microanimaciones.', typography: ['Cormorant Garamond', 'Poppins'], mood: 'mágico y narrativo' },
  { key: 'minimal-lujo', layout: 'Minimalismo de lujo: mucho aire, líneas finas, una foto protagonista, detalles de foil y tipografía impecable.', typography: ['Playfair Display', 'Karla'], mood: 'sereno y refinado' },
  { key: 'vitral-nocturno', layout: 'Nocturno de vitral: fondos profundos, luces de color, translúcidas capas de vidrio y partículas sutiles.', typography: ['Cormorant Garamond', 'Space Grotesk'], mood: 'misterioso y luminoso' },
  { key: 'retro-poster', layout: 'Póster retro: composición gráfica fuerte, tipografía display, tramas, sellos y bloques de color.', typography: ['Marcellus', 'Montserrat'], mood: 'vintage y vibrante' }
];

const ORNAMENT_POOL = [
  'flores y hojas botánicas en SVG/CSS', 'arcos y marcos geométricos', 'constelaciones y estrellas finas',
  'papel rasgado y cinta washi', 'encaje y filigranas', 'ondas y curvas orgánicas', 'mosaicos y teselas',
  'sellos, timbres y etiquetas', 'pliegues de tela y sombras suaves', 'destellos de luz y bokeh'
];

const MOTION_POOL = [
  'revelados por scroll con IntersectionObserver, parallax suave y hover con tilt',
  'entradas escalonadas por letras/palabras en la portada y contadores que aparecen al entrar en pantalla',
  'capas que se desplazan a distinta velocidad y marcos que rotan lentamente',
  'transiciones clip-path al hacer scroll y fotos que se descubren con máscara',
  'flotación sutil de ornamentos y zooms lentos en las fotografías',
  'efecto de cortina/scroll-snap entre secciones con reveals suaves'
];

const PHOTO_TREATMENT_POOL = [
  'marcos con borde fino y sombra cálida, ligeramente inclinados', 'duotono de la paleta con grano sutil',
  'recortes en arco o círculo con borde ornamental', 'polaroids con cinta y pies de foto',
  'máscaras diagonales y capas superpuestas', 'blanco y negro elegante con acento de color en hover',
  'esquinas redondeadas grandes y overlay de luz', 'collage con marcos desplazados y z-index'
];

const PALETTE_PRESETS = [
  { primary: '#7a3b4d', secondary: '#d9a5b3', accent: '#d8b36a', bg: '#fbf6f2', surface: '#f3e7e9', text: '#2b1c21', keywords: ['romántic', 'rosa', 'floral', 'romance', 'elegante', 'boda', 'xv', 'quince'] },
  { primary: '#1f3a5f', secondary: '#c9a227', accent: '#e7d6a3', bg: '#0c1320', surface: '#152236', text: '#f5efe2', keywords: ['noche', 'galaxia', 'estrell', 'azul', 'marino', 'lujo', 'nocturn', 'dorado'] },
  { primary: '#2f5d50', secondary: '#c8a97e', accent: '#e6d7bc', bg: '#f6f3ea', surface: '#e9e4d6', text: '#20261f', keywords: ['boho', 'botánic', 'verde', 'jardín', 'natural', 'madera', 'terracota', 'rustic'] },
  { primary: '#6b1f3a', secondary: '#e0b67a', accent: '#f1dfc4', bg: '#120b11', surface: '#23151f', text: '#f7ece2', keywords: ['gatsby', 'art deco', 'años veinte', 'dorado', 'vino', 'glam', 'burlesque'] },
  { primary: '#3b2a6b', secondary: '#f29bc4', accent: '#b9a6ff', bg: '#0b0814', surface: '#171027', text: '#f8f3ff', keywords: ['neón', 'cyber', 'neon', 'futur', 'gaming', 'glitch', 'synth'] },
  { primary: '#c25b3a', secondary: '#f2c18e', accent: '#f7e6c4', bg: '#fff8ee', surface: '#fbe8d3', text: '#2a1b12', keywords: ['tropical', 'playa', 'verano', 'coral', 'naranja', 'boho', 'sol'] },
  { primary: '#335c67', secondary: '#fff3b0', accent: '#9fc4c9', bg: '#f4f9f9', surface: '#e1eef0', text: '#16262b', keywords: ['mar', 'océano', 'celeste', 'sirena', 'acuático', 'bajo el mar', 'invierno'] },
  { primary: '#6f4e37', secondary: '#d8b08c', accent: '#f0dcc8', bg: '#fbf5ef', surface: '#efe1d3', text: '#2a1e17', keywords: ['café', 'chocolate', 'tierra', 'otoño', 'madera', 'clásic', 'vintage'] }
];

function hashSeed(str) {
  let h = 2166136261;
  for (const ch of String(str)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function pick(list, seed, offset) {
  return list[(seed + offset) % list.length];
}

export function buildArtDirection({ eventType = '', brief = '', colors = {}, conceptGuide = null } = {}) {
  const seed = randomBytes(4).toString('hex');
  const n = hashSeed(`${seed}|${eventType}|${brief.slice(0, 200)}`);
  const archetype = pick(LAYOUT_ARCHETYPES, n, 0);
  const ornament = pick(ORNAMENT_POOL, n, 3);
  const motion = pick(MOTION_POOL, n, 7);
  const photoTreatment = pick(PHOTO_TREATMENT_POOL, n, 11);
  const typography = archetype.typography;

  const hex = (v) => (/^#[0-9a-f]{6}$/i.test(String(v || '').trim()) ? String(v).trim().toLowerCase() : '');
  let preset = null;
  const lowerBrief = String(brief || '').toLowerCase();
  if (lowerBrief) {
    const scored = PALETTE_PRESETS.map((p, i) => ({ p, i, score: p.keywords.reduce((acc, k) => acc + (lowerBrief.includes(k) ? 1 : 0), 0) }))
      .filter((x) => x.score > 0).sort((a, b) => b.score - a.score || (n + a.i) % PALETTE_PRESETS.length);
    preset = scored[0]?.p || null;
  }
  if (!preset) preset = pick(PALETTE_PRESETS, n, 5);
  const guideColors = (conceptGuide?.paleta || []).map(hex).filter(Boolean);
  const primary = hex(colors.primary) || guideColors[0] || hex(colors.vestimentaPaleta?.[0]) || preset.primary;
  const secondary = hex(colors.secondary) || guideColors[1] || hex(colors.vestimentaPaleta?.[1]) || preset.secondary;
  const accent = hex(colors.vestimentaPaleta?.[2]) || guideColors[2] || preset.accent;
  return {
    semilla: seed,
    arquetipo: archetype.key,
    layout: archetype.layout,
    tipografia: typography,
    mood: conceptGuide?.mood || archetype.mood,
    motivacion: conceptGuide?.motivos?.length ? conceptGuide.motivos : [ornament],
    texturas: conceptGuide?.texturas?.length ? conceptGuide.texturas : [],
    ornamento: conceptGuide?.motivos?.length ? conceptGuide.motivos.join(', ') : ornament,
    tratamiento_fotografico: photoTreatment,
    movimiento: motion,
    paleta: {
      primary, secondary, accent,
      bg: conceptGuide?.formalidad === 'minimalista' ? '#ffffff' : preset.bg,
      surface: preset.surface,
      text: preset.text
    },
    direccion_unica: `Semilla ${seed}: ${archetype.layout} Tipografía ${typography.join(' + ')}. Ornamento: ${ornament}. Movimiento: ${motion}. Fotos: ${photoTreatment}. Esta combinación no debe repetirse en otra invitación.`
  };
}

/* ============================================================================
 * Normalización determinista del HTML generado
 * ============================================================================ */

const COUNTDOWN_SCRIPT = `
<script data-im-countdown-script>
(function () {
  var el = null;
  try { el = document.currentScript && document.currentScript.closest('[data-gemini-id^="countdown"]'); } catch (e) {}
  if (!el) el = document.querySelector('[data-gemini-id^="countdown"]');
  if (!el) return;
  if (el.dataset.imCountdownReady === '1') return;
  el.dataset.imCountdownReady = '1';
  var targetAttr = el.getAttribute('data-countdown-target');
  var target = NaN;
  if (targetAttr && targetAttr.indexOf('YYYY') === -1) {
    var parsed = new Date(targetAttr);
    if (!isNaN(parsed.getTime())) target = parsed.getTime();
  }
  if (isNaN(target)) {
    if (window.__countdownTarget) { var p = new Date(window.__countdownTarget); if (!isNaN(p.getTime())) target = p.getTime(); }
    else if (window.countdown_target) { var p2 = new Date(window.countdown_target); if (!isNaN(p2.getTime())) target = p2.getTime(); }
  }
  var intervalId = null;
  (window.__countdownIntervals || []).forEach(clearInterval);
  window.__countdownIntervals = [];
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function setUnit(unit, value) {
    var nodes = el.querySelectorAll('[data-countdown-unit="' + unit + '"]');
    for (var i = 0; i < nodes.length; i++) nodes[i].textContent = value;
  }
  function tick() {
    var diff = target - Date.now();
    if (diff < 0) diff = 0;
    setUnit('days', Math.floor(diff / 86400000));
    setUnit('hours', pad2(Math.floor((diff % 86400000) / 3600000)));
    setUnit('minutes', pad2(Math.floor((diff % 3600000) / 60000)));
    setUnit('seconds', pad2(Math.floor((diff % 60000) / 1000)));
    if (diff === 0 && intervalId !== null) { clearInterval(intervalId); intervalId = null; window.__countdownIntervals = []; }
  }
  function start(newTarget) {
    if (newTarget) target = new Date(newTarget).getTime();
    (window.__countdownIntervals || []).forEach(clearInterval);
    window.__countdownIntervals = [];
    intervalId = null;
    if (!isFinite(target)) return;
    tick();
    if (target > Date.now()) { intervalId = setInterval(tick, 1000); window.__countdownIntervals.push(intervalId); }
  }
  start();
  window.updateCountdown = start;
})();
</script>`;

function cleanGeneratedHtml(text) {
  let s = String(text || '').replace(/```html\s*/gi, '').replace(/```/g, '').trim();
  const full = s.match(/<!DOCTYPE html>[\s\S]*<\/html>/i);
  if (full) return full[0];
  const htmlMatch = s.match(/<html[\s>][\s\S]*<\/html>/i);
  if (htmlMatch) return `<!DOCTYPE html>\n${htmlMatch[0]}`;
  // Algunos modelos devuelven el body sin html: no lo aceptamos como completo,
  // el validador lo rechazará y se pedirá reparación.
  const body = s.match(/<body[\s>][\s\S]*<\/body>/i);
  if (body) return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>${body[0]}</html>`;
  return s;
}

function extractSectionHtml(text) {
  const original = String(text || '').replace(/```html\s*/gi, '').replace(/```/g, '').trim();
  const first = original.search(/<section[\s>]/i);
  const last = original.toLowerCase().lastIndexOf('</section>');
  if (first < 0 || last <= first) return original;
  const section = original.slice(first, last + 10).trim();
  // Si el modelo puso el <style> del módulo antes de la sección, se conserva:
  // perderlo dejaría la sección reparada sin diseño.
  const before = original.slice(0, first);
  const styles = before.match(/<style\b[^>]*>[\s\S]*?<\/style>/gi) || [];
  return [...styles, section].join('\n').trim();
}

function ensureCountdown(sec, isoTarget) {
  if (!sec) return;
  const attr = sec.getAttribute('data-countdown-target') || '';
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(attr) && isoTarget) sec.setAttribute('data-countdown-target', isoTarget);
  const target = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(sec.getAttribute('data-countdown-target') || '')
    ? sec.getAttribute('data-countdown-target')
    : isoTarget;
  const existing = new Set(Array.from(sec.querySelectorAll('[data-countdown-unit]')).map((el) => el.getAttribute('data-countdown-unit')));
  const missing = ['days', 'hours', 'minutes', 'seconds'].filter((u) => !existing.has(u));
  if (missing.length) {
    const labels = { days: 'Días', hours: 'Horas', minutes: 'Minutos', seconds: 'Segundos' };
    const wrap = sec.ownerDocument.createElement('div');
    wrap.setAttribute('data-im-countdown-fallback', 'true');
    wrap.setAttribute('style', 'display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.65rem;margin:1.25rem auto 0;max-width:520px;text-align:center');
    wrap.innerHTML = missing.map((u) => `<div style="padding:.65rem .35rem;border-radius:12px;background:color-mix(in srgb, var(--surface-color, #ffffff) 82%, transparent);border:1px solid color-mix(in srgb, var(--secondary-color, #ccc) 35%, transparent)"><span data-countdown-unit="${u}" style="display:block;font:600 clamp(1.25rem,2.4vw,2rem)/1.1 var(--font-heading, serif);color:var(--primary-color, inherit)">00</span><small style="display:block;margin-top:.25rem;font-size:.68rem;letter-spacing:.08em;text-transform:uppercase;opacity:.75">${labels[u]}</small></div>`).join('');
    sec.appendChild(wrap);
  }
  // El script propio reemplaza cualquier script inline del contador para evitar
  // intervalos duplicados o scripts inválidos; conserva scripts JSON/datos.
  sec.querySelectorAll('script').forEach((sc) => {
    const type = (sc.getAttribute('type') || '').toLowerCase();
    if (type === 'application/json' || type === 'application/ld+json' || type === 'text/plain') return;
    sc.remove();
  });
  const sc = sec.ownerDocument.createElement('script');
  sc.setAttribute('data-im-countdown-script', 'true');
  sc.textContent = COUNTDOWN_SCRIPT.replace(/^\s*<script[^>]*>/i, '').replace(/<\/script>\s*$/i, '');
  if (target && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(sec.getAttribute('data-countdown-target') || '')) sec.setAttribute('data-countdown-target', target);
  sec.appendChild(sc);
}

function cleanConfirmacionSec(sec) {
  if (!sec) return;
  // Quita formularios e inputs: RSVP es informativo, el botón lo pone rsvp.js.
  sec.querySelectorAll('form').forEach((form) => {
    const frag = sec.ownerDocument.createDocumentFragment();
    while (form.firstChild) frag.appendChild(form.firstChild);
    form.replaceWith(frag);
  });
  sec.querySelectorAll('input, select, textarea, button').forEach((el) => el.remove());
  sec.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href') || '';
    if (/wa\.me|whatsapp|mailto:|tel:|^#$/.test(href)) a.remove();
  });
}

function ensureEditorMetadata(document, { eventType, theme, primaryColor, secondaryColor, title, artSeed, concept }) {
  let metaEl = document.querySelector('script#invitation-editor-metadata');
  let existing = {};
  if (metaEl) {
    try { existing = JSON.parse(metaEl.textContent || '{}') || {}; } catch { existing = {}; }
  }
  const metadata = {
    version: 1,
    createdAt: existing.createdAt || new Date().toISOString(),
    modifiedAt: new Date().toISOString(),
    eventType: eventType || existing.eventType || '',
    theme: theme || existing.theme || '',
    primaryColor: primaryColor || existing.primaryColor || '#f472b6',
    secondaryColor: secondaryColor || existing.secondaryColor || '#fb7185',
    hiddenModules: Array.isArray(existing.hiddenModules) ? existing.hiddenModules : [],
    elementStyles: existing.elementStyles && typeof existing.elementStyles === 'object' ? existing.elementStyles : {},
    generatedBy: 'from-scratch',
    artDirectionSeed: artSeed || existing.artDirectionSeed || '',
    ...(concept ? { conceptGuide: concept } : {})
  };
  const html = `<script type="application/json" id="invitation-editor-metadata">${JSON.stringify(metadata).replace(/</g, '\\u003c')}</script>`;
  if (metaEl) metaEl.remove();
  const holder = document.createElement('div');
  holder.innerHTML = html;
  const fresh = holder.firstElementChild;
  const body = document.body || document.documentElement;
  body.appendChild(fresh);
  return metadata;
}

/** Normaliza el documento generado: IDs editables, countdown, RSVP y metadata. */
export function normalizeGeneratedHtml(html, { editorConfig = {}, demo, art, hasRsvp = false, conceptGuide = null } = {}) {
  const full = cleanGeneratedHtml(html);
  const { document } = parseHTML(full);
  const docEl = document.documentElement;
  if (!docEl) return full;
  if (!document.querySelector('meta[charset]')) {
    const m = document.createElement('meta'); m.setAttribute('charset', 'UTF-8');
    (document.head || docEl).prepend(m);
  }
  if (!document.querySelector('meta[name="viewport"]')) {
    const m = document.createElement('meta'); m.setAttribute('name', 'viewport'); m.setAttribute('content', 'width=device-width, initial-scale=1.0');
    (document.head || docEl).appendChild(m);
  }
  if (!document.querySelector('title')) {
    const t = document.createElement('title'); t.textContent = demo?.title || 'Invitación';
    (document.head || docEl).appendChild(t);
  }
  if (document.documentElement) {
    const htmlEl = document.documentElement;
    if (!htmlEl.getAttribute('lang')) htmlEl.setAttribute('lang', 'es');
  }

  const sections = Array.from(document.querySelectorAll('section[data-gemini-id]'));
  const byType = new Map();
  for (const sec of sections) {
    const gid = sec.getAttribute('data-gemini-id') || '';
    const tipo = gid.split('-')[0].toLowerCase();
    if (!MODULE_ORDER.includes(tipo)) continue;
    if (!byType.has(tipo)) byType.set(tipo, []);
    byType.get(tipo).push(sec);
  }

  // RSVP: sin plan, fuera toda sección de confirmación; con plan, limpiar forms.
  if (!hasRsvp) {
    for (const sec of sections) {
      const gid = sec.getAttribute('data-gemini-id') || '';
      if (/^(confirmacion|rsvp)(-|$)/i.test(gid)) sec.remove();
    }
    // Cualquier elementos suelto con data-gemini-id de confirmación/RSVP fuera
    // de una sección también se retira: sin RSVP no debe quedar rastro.
    for (const el of Array.from(document.querySelectorAll('[data-gemini-id]'))) {
      const gid = el.getAttribute('data-gemini-id') || '';
      if (/^(confirmacion|rsvp)(-|$)/i.test(gid)) el.remove();
    }
  } else if (byType.get('confirmacion')?.[0]) {
    byType.get('confirmacion').forEach(cleanConfirmacionSec);
  }
  // La invitación es informativa: ningún formulario ni campo de captura debe
  // sobrevivir (aunque el modelo los haya puesto fuera de confirmación).
  for (const form of Array.from(document.querySelectorAll('form'))) {
    const frag = document.createDocumentFragment();
    while (form.firstChild) frag.appendChild(form.firstChild);
    form.replaceWith(frag);
  }
  document.querySelectorAll('input, textarea, select').forEach((el) => el.remove());

  // Countdown: atributo/units/script deterministas.
  const cd = byType.get('countdown')?.[0];
  if (cd) ensureCountdown(cd, demo?.eventDateFull || '');

  // IDs editables: todo [memory_key] recibe data-gemini-id si no lo tiene.
  for (const el of Array.from(document.querySelectorAll('[memory_key]'))) {
    if (el.getAttribute('data-gemini-id')) continue;
    const key = String(el.getAttribute('memory_key') || '').replace(/\s+/g, '-');
    if (key) el.setAttribute('data-gemini-id', key);
  }
  // Un data-gemini-id nunca puede repetirse en el documento.
  unificarDataGeminiId(document);

  // Metadata del editor + título (para historial/SEO/editor).
  const meta = ensureEditorMetadata(document, {
    eventType: editorConfig.eventType || demo?.packLabel || '',
    theme: editorConfig.theme || (art ? `Diseño ${art.arquetipo}` : ''),
    primaryColor: art?.paleta?.primary || editorConfig.primaryColor || '',
    secondaryColor: art?.paleta?.secondary || editorConfig.secondaryColor || '',
    title: demo?.title || '',
    artSeed: art?.semilla || '',
    concept: conceptGuide ? {
      mood: conceptGuide.mood,
      paleta: conceptGuide.paleta,
      motivos: conceptGuide.motivos,
      modelo_vision: conceptGuide.modelo_vision
    } : null
  });

  let out = '<!DOCTYPE html>\n' + document.documentElement.outerHTML;
  const invitationData = {
    title: demo?.title || meta.title || 'Invitación',
    eventType: demo?.packLabel || editorConfig.eventType || '',
    theme: meta.theme || '',
    colors: [meta.primaryColor, meta.secondaryColor].filter(Boolean),
    tags: [demo?.packId, demo?.flavor, art?.arquetipo].filter(Boolean),
    timestamp: new Date().toISOString()
  };
  out += `\n<!-- INVITATION_DATA: ${JSON.stringify(invitationData).replace(/--/g, '- -')} -->`;
  return out;
}

/** Inserta una sección reparada en el lugar que le toca según MODULE_ORDER. */
function insertSectionIntoHtml(html, sectionHtml, type) {
  const { document } = parseHTML(html);
  const wrapper = parseHTML(`<!DOCTYPE html><html><body>${sectionHtml}</body></html>`).document;
  const sec = wrapper.querySelector('section[data-gemini-id]');
  if (!sec || !document.body) return html;
  // Asegura el prefijo del tipo.
  const gid = sec.getAttribute('data-gemini-id') || '';
  if (!gid.toLowerCase().startsWith(`${type}-`) && gid.toLowerCase() !== type) sec.setAttribute('data-gemini-id', `${type}-principal`);
  const order = MODULE_ORDER.indexOf(type);
  const existingSections = Array.from(document.querySelectorAll('section[data-gemini-id]'))
    .filter((s) => !(s.parentElement && s.parentElement.closest('section[data-gemini-id]')));
  const container = (existingSections[0] && existingSections[0].parentNode)
    || document.querySelector('main') || document.body;
  let anchor = null;
  for (const existing of existingSections) {
    const t = (existing.getAttribute('data-gemini-id') || '').split('-')[0].toLowerCase();
    const idx = MODULE_ORDER.indexOf(t);
    if (idx > order) { anchor = existing; break; }
  }
  // El bloque reparado puede traer <style> antes de la sección: se insertan
  // juntos para no perder el diseño del módulo.
  const wrapperBody = wrapper.body || wrapper.documentElement;
  const stylesBefore = Array.from(wrapperBody.children)
    .filter((el) => String(el.tagName).toUpperCase() === 'STYLE')
    .map((el) => el.outerHTML);
  const holder = document.createElement('div');
  holder.innerHTML = [...stylesBefore, sec.outerHTML].join('\n');
  const imported = Array.from(holder.children);
  if (!imported.length) return html;
  if (anchor && anchor.parentNode) {
    for (const node of imported) anchor.parentNode.insertBefore(node, anchor);
  } else {
    for (const node of imported) container.appendChild(node);
  }
  return '<!DOCTYPE html>\n' + document.documentElement.outerHTML;
}

/* ============================================================================
 * Generación completa
 * ============================================================================ */

function makeSeed() {
  return `${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
}

function mergeErrors(validation) {
  return [...(validation.errors || [])];
}

/**
 * Genera la invitación completa desde cero.
 * @returns {{ html: string, meta: object }}
 */
export async function generateInvitationFromScratch({
  prompt = '',
  editorConfig = {},
  attachments = [],
  config = {},
  hasRsvp = false,
  imageFiles = [],
  log = console
} = {}) {
  const apiKey = config.html_google_api_key || '';
  if (!apiKey) throw new Error('No hay API key de Google configurada. Configúrala en el panel de admin.');
  const eventType = editorConfig.eventType || 'XV Años';
  const seed = makeSeed();
  const demo = buildDemoData({ eventType, seed, editorConfig });
  const brief = `${prompt || ''}\n${editorConfig.eventDetails || ''}`.trim();
  const configuredTextModel = config.html_google_model || DEFAULT_TEXT_MODEL;
  const visionModel = config.html_google_model || DEFAULT_VISION_MODEL;

  log.log(`[FROM-SCRATCH] Iniciando generación · evento=${demo.packId} · modelo=${configuredTextModel} · RSVP=${hasRsvp ? 'sí' : 'no'} · semilla=${seed}`);
  const t0 = Date.now();

  // 1. Visión opcional (primera imagen adjunta como concepto).
  let conceptGuide = null;
  const imageAttachment = (Array.isArray(attachments) ? attachments : []).find((a) => a && a.type === 'image' && a.content);
  if (imageAttachment) {
    conceptGuide = await analyzeConceptImage({ apiKey, configuredModel: visionModel, eventType: demo.packLabel, brief, attachment: imageAttachment });
    if (conceptGuide) log.log(`[FROM-SCRATCH] Concepto visual analizado con ${conceptGuide.modelo_vision}: mood="${conceptGuide.mood}", paleta=${conceptGuide.paleta.join(', ')}`);
    else log.warn('[FROM-SCRATCH] No se pudo analizar la imagen de concepto; se continúa con el brief escrito.');
  }

  // 2. Dirección de arte única.
  const art = buildArtDirection({
    eventType: demo.packLabel,
    brief,
    colors: {
      primary: editorConfig.primaryColor || '',
      secondary: editorConfig.secondaryColor || '',
      vestimentaPaleta: editorConfig.vestimentaPaleta || []
    },
    conceptGuide
  });
  log.log(`[FROM-SCRATCH] Dirección de arte: ${art.arquetipo} · ${art.tipografia.join(' + ')} · semilla ${art.semilla}`);

  const fontBase = config.default_font_base || '';
  const fontHeading = config.default_font_heading || '';
  const modelChain = resolveModelChain(configuredTextModel, TEXT_MODEL_FALLBACKS);
  let html = '';
  let validation = null;
  let modelUsed = configuredTextModel;
  let attempts = 0;
  const maxFullAttempts = 2;

  // 3. Generación completa (hasta 2 intentos si el validador rechaza).
  for (let intent = 0; intent < maxFullAttempts; intent++) {
    attempts = intent + 1;
    const errors = validation ? mergeErrors(validation).slice(0, 18) : [];
    const userPrompt = buildFromScratchUserPrompt({
      prompt,
      editorConfig,
      art,
      demo,
      conceptGuide,
      hasRsvp,
      fontBase,
      fontHeading,
      errors
    });
    const result = await callGeminiWithFallback({
      apiKey,
      configuredModel: configuredTextModel,
      fallbacks: TEXT_MODEL_FALLBACKS,
      promptText: `${FROM_SCRATCH_SYSTEM_PROMPT}\n\n${userPrompt}`,
      temperature: intent === 0 ? 0.95 : 0.75,
      maxOutputTokens: 65536,
      label: 'generación HTML'
    });
    modelUsed = result.model;
    if (result.finishReason === 'MAX_TOKENS') log.warn('[FROM-SCRATCH] La respuesta alcanzó MAX_TOKENS; se validará si el HTML quedó completo.');
    const rawHtml = cleanGeneratedHtml(result.text);
    html = normalizeGeneratedHtml(rawHtml, { editorConfig, demo, art, hasRsvp, conceptGuide });
    validation = validateInvitationHtml(html, { eventType: demo.packLabel, hasRsvp });
    log.log(`[FROM-SCRATCH] Intento ${attempts} (${modelUsed}): ${html.length} chars · ${validation.ok ? 'VÁLIDO' : `${validation.errors.length} error(es)`}${validation.errors.length ? ` — ${validation.errors.slice(0, 4).join(' | ')}` : ''}`);
    if (validation.ok) break;
  }

  // 4. Reparación dirigida de módulos faltantes (sin rack): se pide solo la
  // sección que falta con la misma dirección de arte y contrato.
  if (!validation.ok && validation.missingModules?.length) {
    const toRepair = validation.missingModules.slice(0, 10);
    for (const type of toRepair) {
      try {
        const repairPrompt = buildFromScratchUserPrompt({
          prompt,
          editorConfig,
          art,
          demo,
          conceptGuide,
          hasRsvp,
          fontBase,
          fontHeading,
          errors: [`Repara el módulo faltante: ${type}`],
          optic: 'section'
        });
        const repairText = `Devuelve ÚNICAMENTE la sección <section data-gemini-id="${type}-principal">...</section> del módulo "${type}", completa y autocontenida (con su <style> propio), respetando TODOS los memory_key y el contrato del mensaje anterior. No incluyas <!DOCTYPE>, <html> ni explicaciones.`;
        const result = await callGeminiWithFallback({
          apiKey,
          configuredModel: configuredTextModel,
          fallbacks: TEXT_MODEL_FALLBACKS,
          promptText: `${FROM_SCRATCH_SYSTEM_PROMPT}\n\n${repairPrompt}\n\n${repairText}`,
          temperature: 0.7,
          maxOutputTokens: 24000,
          timeoutMs: 90000,
          label: `reparación ${type}`
        });
        const sectionHtml = extractSectionHtml(result.text);
        if (!sectionHtml) continue;
        html = insertSectionIntoHtml(html, sectionHtml, type);
        html = normalizeGeneratedHtml(html, { editorConfig, demo, art, hasRsvp, conceptGuide });
        validation = validateInvitationHtml(html, { eventType: demo.packLabel, hasRsvp });
        log.log(`[FROM-SCRATCH] Reparación de ${type}: ${validation.ok ? 'válida' : `${validation.errors.length} error(es) restantes`}`);
        if (validation.ok) break;
      } catch (e) {
        log.warn(`[FROM-SCRATCH] Reparación de ${type} falló:`, e.message);
      }
    }
  }

  if (!validation.ok) {
    const err = new Error(`No se pudo generar una invitación válida: ${validation.errors.slice(0, 6).join(' | ')}`);
    err.details = validation.errors;
    throw err;
  }

  // 5. Imágenes: mismo pipeline que el resto del sistema, pero sin rack.
  const freeImageProvider = config.free_image_provider && config.free_image_provider !== 'none';
  const imageProvider = freeImageProvider ? 'loremflickr' : (config.image_provider || 'gemini');
  try {
    const resolved = await resolvePlaceholders(
      html,
      editorConfig.eventType || demo.packLabel,
      editorConfig.theme || art.mood || '',
      config.image_api_key || '',
      config.image_model || 'gemini-3.1-flash-image-preview',
      imageProvider
    );
    if (resolved && resolved !== html) {
      // resolvePlaceholders devuelve el DOM serializado sin <!DOCTYPE> ni el
      // comentario INVITATION_DATA: se renormaliza para conservar el contrato
      // (doctype, metadata, IDs) antes de guardar/compilar imágenes.
      const conDoctype = /^<!DOCTYPE/i.test(resolved) ? resolved : `<!DOCTYPE html>\n${String(resolved).trimStart()}`;
      html = normalizeGeneratedHtml(conDoctype, { editorConfig, demo, art, hasRsvp, conceptGuide });
    }
  } catch (e) {
    log.warn('[FROM-SCRATCH] resolución de imágenes omitida:', e.message);
  }

  log.log(`[FROM-SCRATCH] ✅ Listo en ${((Date.now() - t0) / 1000).toFixed(1)}s · ${html.length} chars · módulos: ${validation.types.join(', ')}`);
  return {
    html,
    meta: {
      model: modelUsed,
      artDirection: art,
      conceptGuide,
      demo,
      attempts,
      validation: { types: validation.types, warnings: validation.warnings },
      seed
    }
  };
}

/**
 * Modo modificación (usado por el editor si alguna ruta antigua llama a
 * /api/generate-html con un HTML existente). No usa rack: pasa el HTML actual
 * y la instrucción a Gemini y devuelve el HTML actualizado.
 */
export async function modifyExistingInvitation({ prompt = '', apiKey, configuredModel, fallbacks = TEXT_MODEL_FALLBACKS, editorConfig = {}, model = '' }) {
  if (!apiKey) throw new Error('No hay API key de Google configurada');
  const system = `You are a senior web designer editing an existing digital invitation HTML. Follow the user's instruction, preserve the existing design language, all data-gemini-id/memory_key attributes, scripts and layout unless the user explicitly asks to change them. Return ONE complete raw HTML document (<!DOCTYPE html>...</html>) and nothing else. Never use the words "Nombre Apellido" or template placeholders.`;
  const result = await callGeminiWithFallback({
    apiKey,
    configuredModel: model || configuredModel || DEFAULT_TEXT_MODEL,
    fallbacks,
    promptText: `${system}\n\n${prompt}`,
    temperature: 0.7,
    maxOutputTokens: 65536,
    label: 'modificación'
  });
  return cleanGeneratedHtml(result.text);
}

export { buildDemoData, validateInvitationHtml, modulesForGeneration, eventFlavor };
