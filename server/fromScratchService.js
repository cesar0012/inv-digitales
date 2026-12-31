/**
 * MOTOR DE GENERACIÓN DESDE CERO (sin rack modular).
 *
 * Flujo:
 *   1. (Opcional) análisis de visión de la imagen de concepto con Helium.
 *   2. Dirección de arte única por generación (semilla nueva, sin catálogo).
 *   3. Una llamada a Gemini (Helium por defecto, con fallback) que escribe la
 *      invitación completa desde cero siguiendo el contrato de módulos.
 *   4. Normalización determinista (IDs, countdown, RSVP, metadata y contrato
 *      de fondos generados Nano Banana con claves compartibles).
 *   5. Validación bloqueante; si falta algo se pide una regeneración/reparación
 *      dirigida SIN consultar el rack.
 *   5b. Crítica de diseño + refinamiento (segunda pasada de calidad; si el
 *      refinamiento rompe el contrato se conserva la versión validada).
 *   6. Resolución de imágenes con el pipeline existente (biblioteca local /
 *      proveedor gratuito / Nano Banana, con prompts dirigidos y una imagen
 *      compartida por clave), nunca con módulos del rack.
 *
 * El rack modular (knowledge_base_modules, RAG templates, catálogo) no se
 * consulta en ningún punto de este archivo.
 */
import { randomBytes } from 'crypto';
import { parseHTML } from 'linkedom';
import {
  DEFAULT_TEXT_MODEL,
  DEFAULT_VISION_MODEL,
  DEFAULT_IMAGE_MODEL,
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
  CRITIC_SYSTEM_PROMPT,
  buildFromScratchUserPrompt,
  buildCriticPrompt,
  buildRefinementPrompt
} from './fromScratchPrompt.js';
import { resolvePlaceholders } from './agentOrchestrator.js';
import { unificarDataGeminiId } from './composer/ids.js';

const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
// Tiempo máximo SIN RECIBIR TOKENS (inactividad). Las respuestas largas se
// reciben en streaming y cada chunk reinicia este reloj, así una generación
// compleja puede tardar varios minutos sin abortarse a los 4 minutos.
const CALL_TIMEOUT_MS = 360000;
// Tope absoluto de seguridad por llamada (15 min) para no dejar peticiones colgadas.
const CALL_MAX_TOTAL_MS = 15 * 60 * 1000;

/* ============================================================================
 * Llamada a Gemini con fallback de modelos
 * ============================================================================ */

function makeGeminiError(status, msg) {
  const err = new Error(`Gemini ${status}: ${msg}`);
  err.status = status;
  err.messageApi = msg;
  return err;
}

function extractResponseError(status, rawText) {
  let msg = `HTTP ${status}`;
  try { msg = JSON.parse(rawText)?.error?.message || msg; } catch { msg = rawText.slice(0, 300) || msg; }
  return makeGeminiError(status, msg);
}

/** Llamada clásica sin streaming (fallback si streamGenerateContent no está soportado). */
async function callGeminiJsonOnce({ apiKey, model, body, timeoutMs }) {
  const url = `${GEMINI_ENDPOINT}/${encodeURIComponent(model)}:generateContent`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(Math.max(timeoutMs, 360000))
  });
  const rawText = await resp.text().catch(() => '');
  if (!resp.ok) throw extractResponseError(resp.status, rawText);
  let data = null;
  try { data = JSON.parse(rawText); } catch { data = null; }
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
 * Llama a Gemini con streaming SSE. El temporizador es de inactividad: se
 * reinicia con cada chunk recibido, de modo que una respuesta larga pero viva
 * no se aborta. Si el modelo no soporta streaming, se reintenta la misma
 * llamada en JSON clásico.
 */
async function callGeminiOnce({ apiKey, model, promptText, imageParts = [], temperature = 0.95, maxOutputTokens = 65536, timeoutMs = CALL_TIMEOUT_MS }) {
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
  const url = `${GEMINI_ENDPOINT}/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
  const controller = new AbortController();
  let inactivityTimedOut = false;
  let totalTimedOut = false;
  const startedAt = Date.now();
  let inactivityTimer = null;
  const armInactivity = () => {
    if (inactivityTimer) clearTimeout(inactivityTimer);
    const remaining = Math.max(1000, CALL_MAX_TOTAL_MS - (Date.now() - startedAt));
    inactivityTimer = setTimeout(() => {
      inactivityTimedOut = true;
      controller.abort();
    }, Math.min(timeoutMs, remaining));
  };
  armInactivity();
  const totalTimer = setTimeout(() => {
    totalTimedOut = true;
    controller.abort();
  }, CALL_MAX_TOTAL_MS);

  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey, 'Accept': 'text/event-stream' },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    if (!resp.ok) {
      const rawText = await resp.text().catch(() => '');
      let msg = `HTTP ${resp.status}`;
      try { msg = JSON.parse(rawText)?.error?.message || msg; } catch { msg = rawText.slice(0, 300) || msg; }
      // Algunos modelos/proxies no soportan streamGenerateContent: reintentar
      // la MISMA llamada en JSON clásico antes de pasar al siguiente modelo.
      if (resp.status === 400 && /stream|sse|unsupported|invalid argument/i.test(msg) && !/api key|api_key/i.test(msg)) {
        armInactivity();
        return await callGeminiJsonOnce({ apiKey, model, body, timeoutMs });
      }
      throw makeGeminiError(resp.status, msg);
    }

    let text = '';
    let finishReason = '';
    let usage = null;
    const absorb = (data) => {
      if (!data || typeof data !== 'object') return;
      if (data.error) {
        const msg = data.error.message || 'error de Gemini';
        throw makeGeminiError(undefined, msg);
      }
      const cand = data.candidates?.[0] || {};
      const partsOut = Array.isArray(cand.content?.parts) ? cand.content.parts : [];
      for (const p of partsOut) {
        if (typeof p?.text === 'string' && p.thought !== true) text += p.text;
      }
      if (cand.finishReason) finishReason = cand.finishReason;
      if (data.usageMetadata) usage = data.usageMetadata;
    };

    const contentType = String(resp.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/event-stream') && resp.body && typeof resp.body.getReader === 'function') {
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      const processEvent = (eventText) => {
        for (const line of eventText.split(/\r?\n/)) {
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try { absorb(JSON.parse(payload)); } catch (e) {
            if (e && (e.status !== undefined || /Gemini/.test(e.message || ''))) throw e;
          }
        }
      };
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        armInactivity();
        buffer += decoder.decode(value, { stream: true });
        buffer = buffer.replace(/\r\n/g, '\n');
        let sep = buffer.indexOf('\n\n');
        while (sep !== -1) {
          const evt = buffer.slice(0, sep);
          buffer = buffer.slice(sep + 2);
          processEvent(evt);
          sep = buffer.indexOf('\n\n');
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) processEvent(buffer);
    } else {
      // Respuesta JSON normal (mocks/pruebas o proxies que no hacen SSE).
      const rawText = await resp.text();
      let data = null;
      try { data = JSON.parse(rawText); } catch { data = null; }
      if (!data) throw new Error('Respuesta de Gemini no es JSON válido');
      absorb(data);
    }

    if (!text || !text.trim()) {
      const err = new Error(`Gemini devolvió respuesta vacía${finishReason ? ` (finishReason=${finishReason})` : ''}`);
      err.finishReason = finishReason;
      throw err;
    }
    return { text, model, finishReason, usage };
  } catch (e) {
    if (inactivityTimedOut || totalTimedOut || /aborted due to timeout/i.test(String(e?.message || ''))) {
      const err = new Error(totalTimedOut
        ? 'La generación excedió el tiempo máximo permitido. Intenta con un brief más breve.'
        : 'La generación tardó demasiado sin respuesta de Gemini. Intenta de nuevo.');
      err.status = 504;
      err.timeout = true;
      throw err;
    }
    throw e;
  } finally {
    if (inactivityTimer) clearTimeout(inactivityTimer);
    clearTimeout(totalTimer);
  }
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
      timeoutMs: 90000,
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

/**
 * Motivos/estructuras reconocibles que el brief o la imagen de concepto pueden
 * pedir. Cada uno define la ESTRUCTURA FIRMA que el modelo debe construir en
 * SVG/CSS y el prompt visual base para las imágenes Nano Banana. Si el brief
 * menciona "Torre Eiffel", "castillo", "mariposas", etc., esto lo vuelve
 * obligatorio y concreto en lugar de dejar que el modelo caiga en una card genérica.
 */
const MOTIF_LIBRARY = [
  {
    id: 'eiffel-paris',
    re: /eiffel|par[ií]s|parisino|torre\s+eiffel|francia|champs|montmartre|louvre|pont\s+neuf/i,
    label: 'Torre Eiffel / París',
    estructura: 'Torre Eiffel protagonista construida como modelo 3D wireframe con proyección en perspectiva (canvas 2D dentro de un IIFE o SVG multicapa) con celosía de hierro, arcos, niveles, remate, antena, luces cálidas y destellos; iluminación dorada con halo y reflejo, integrada tras el título de la portada y repetida como sello/divisor en las secciones.',
    firma: 'romance parisino con la Torre Eiffel como estructura central iluminada',
    prompt: 'Escena editorial cinematográfica de la Torre Eiffel iluminada en dorado al atardecer parisino, celosía de hierro nítida, cielo y niebla en paleta {palette}, faroles y luces bokeh, profundidad atmosférica, grano fino de película, composición con espacio negativo para tipografía',
    motivos: ['Torre Eiffel', 'faroles parisinos', 'arquitectura haussmanniana', 'flores y encaje']
  },
  {
    id: 'castillo-cuento',
    re: /castillo|cuento|princesa|medieval|reino|fortaleza|palacio\s+de\s+cuento|torre\s+del\s+castillo/i,
    label: 'Castillo de cuento',
    estructura: 'Castillo de cuento con torres, almenas, puente y ventanas iluminadas construido en SVG multicapa con profundidad, nébla y luz cálida; enmarcado por enredaderas o estrellas y usado como silueta/emblema en secciones.',
    firma: 'castillo de cuento iluminado como estructura principal',
    prompt: 'Castillo de cuento de hadas con torres y almenas iluminadas, niebla suave y luz cálida en paleta {palette}, jardín nocturno, estrellas y luciérnagas, ilustración editorial de gran formato con profundidad y grano, espacio negativo para texto',
    motivos: ['castillo', 'torres', 'estrellas', 'enredaderas']
  },
  {
    id: 'arco-botanico',
    re: /floral|flores|jard[ií]n|bot[aá]nic|rosas|peon[ií]as|primavera|boda\s+en\s+el\s+jard[ií]n|enramada|follaje|hojas/i,
    label: 'Arco botánico',
    estructura: 'Arco botánico monumental en SVG con ramas, hojas, rosas/peonías y luz filtrándose entre pétalos; marco orgánico asimétrico que abraza la portada y se descompone en guirnaldas, esquinas y divisores para el resto de módulos.',
    firma: 'arco botánico exuberante con luz entre pétalos como marco protagonista',
    prompt: 'Arco floral monumental de rosas, peonías y follaje exuberante en paleta {palette}, luz dorada filtrándose entre los pétalos, jardín romántico con bokeh y profundidad, fotografía/ilustración editorial con grano fino, espacio negativo central para tipografía',
    motivos: ['arco de flores', 'rosas y peonías', 'hojas y ramas', 'luz entre pétalos']
  },
  {
    id: 'mar-sirena',
    re: /bajo\s+el\s+mar|sirena|oc[eé]ano|playa|marino|burbujas|conchas|olas|tropical|palmera|isla|acu[aá]tic/i,
    label: 'Mar / sirena',
    estructura: 'Olas y corales en capas SVG con profundidad submarina, perlas, burbujas y rayos de luz; una figura de sirena/cola o portal de conchas como estructura central, con ondas que fluyen entre secciones.',
    firma: 'portal marino con olas, coral y luz submarina',
    prompt: 'Escena submarina editorial con olas translúcidas, coral, perlas y rayos de luz atravesando el agua en paleta {palette}, burbujas brillantes, profundidad cinematográfica y grano, espacio negativo para texto',
    motivos: ['olas en capas', 'coral y perlas', 'burbujas', 'rayos de luz submarina']
  },
  {
    id: 'celestial',
    re: /galaxia|estrell|constelaci|luna|planet|astronom|cosmos|cielo\s+nocturno|celestial|eclipse|cometa/i,
    label: 'Bóveda celestial',
    estructura: 'Bóveda celestial en SVG con constelaciones, órbitas, luna/planetas, polvo de estrellas y anillos dorados; un domo o portal astronómico como estructura central con destellos y partículas animadas.',
    firma: 'bóveda celestial con constelaciones y órbitas luminosas',
    prompt: 'Bóveda celestial cinematográfica con constelaciones finas, órbitas doradas, luna creciente y polvo de estrellas en paleta {palette}, nebulosa profunda, brillos y bokeh, ilustración editorial con grano y espacio negativo para texto',
    motivos: ['constelaciones', 'luna', 'órbitas', 'destellos estelares']
  },
  {
    id: 'art-deco',
    re: /art\s*d[eé]co|gatsby|años\s+veinte|años\s+20|flapper|charleston|burlesque|geometr[ií]a\s+dorada/i,
    label: 'Portal art déco',
    estructura: 'Portal art déco simétrico con arcos escalonados, abanicos geométricos, líneas doradas y vitrales; marcos repetidos, monograma central y textura de folio metálico con sombras duras y glamurosas.',
    firma: 'portal art déco geométrico con arcos dorados y vitrales',
    prompt: 'Portal art déco monumental con arcos escalonados, abanicos geométricos y líneas doradas sobre fondo profundo en paleta {palette}, vitrales luminosos, terciopelo y mármol, fotografía editorial glamurosa con reflejos y grano, espacio negativo para texto',
    motivos: ['arcos escalonados', 'abanicos geométricos', 'líneas doradas', 'vitrales']
  },
  {
    id: 'mariposas',
    re: /mariposa|mariposas|metamorfosis|alas/i,
    label: 'Mariposas / metamorfosis',
    estructura: 'Nube de mariposas en SVG con alas multicapa, patrones y trayectorias curvas que guían la mirada; una mariposa gigante/alas envolventes como marco de la portada y micro mariposas como viñetas y divisores.',
    firma: 'mariposas multicapa envolviendo la portada en trayectoria luminosa',
    prompt: 'Nube de mariposas luminosas con alas multicapa y patrones iridiscentes en paleta {palette}, pétalos y luz dorada, fondo onírico con bokeh y profundidad, ilustración editorial con grano fino, espacio negativo para texto',
    motivos: ['mariposas multicapa', 'alas iridiscentes', 'pétalos', 'luces bokeh']
  },
  {
    id: 'bosque-encantado',
    re: /bosque|encantado|hada|hadas|luci[eé]rnaga|musgo|helecho|forest|árboles|arboleda/i,
    label: 'Bosque encantado',
    estructura: 'Bosque encantado en SVG por capas (troncos, helechos, luciérnagas, niebla y rayos de luz); un portal de raíces o árbol antiguo como estructura central con profundidad y luces flotantes.',
    firma: 'portal de raíces y árbol antiguo entre luciérnagas',
    prompt: 'Bosque encantado editorial con árboles antiguos, raíces, helechos y luciérnagas doradas en paleta {palette}, niebla azulada y rayos de luz entre las hojas, profundidad por capas, ilustración con grano fino y espacio negativo para texto',
    motivos: ['árbol antiguo', 'luciérnagas', 'helechos', 'niebla entre árboles']
  },
  {
    id: 'invierno',
    re: /invierno|nieve|hielo|copos|nevado|escarcha|navidad/i,
    label: 'Palacio de hielo',
    estructura: 'Palacio/cristales de hielo en SVG con copos de nieve geométricos, prismas translúcidos, escarcha y luz fría; estructura central de arcos de hielo con brillos y sombras azuladas.',
    firma: 'palacio de cristales de hielo con copos geométricos',
    prompt: 'Palacio de hielo y cristales translúcidos con copos de nieve geométricos y luz fría en paleta {palette}, escarcha brillante, bokeh invernal y profundidad, ilustración editorial con grano, espacio negativo para texto',
    motivos: ['copos de nieve', 'cristales de hielo', 'arcos gélidos', 'brillos']
  },
  {
    id: 'vaquero',
    re: /vaquer|rancho|oeste|tejan|caballo|charra|charro|mariachi|m[eé]xic/i,
    label: 'Rancho / fiesta mexicana',
    estructura: 'Herradura, lazo, sombrero y papel picado en SVG con texturas de cuero/madera y luz cálida; arco de madera o portal de hacienda como estructura central con flores y tela otomí.',
    firma: 'portal de hacienda con herradura, papel picado y luz cálida',
    prompt: 'Hacienda al atardecer con arco de madera, herradura y papel picado, flores y telas en paleta {palette}, luz cálida dorada, polvo en el aire y profundidad, fotografía editorial con grano y espacio negativo para texto',
    motivos: ['herradura', 'papel picado', 'flores', 'madera y cuero']
  }
];

/** Firma visual por arquetipo cuando el brief no pide un motivo concreto. */
const ARCHETYPE_SIGNATURES = {
  'editorial-asimétrico': {
    estructura: 'Monograma escultórico gigante y recortado en SVG que se superpone a la fotografía, con líneas editoriales finas y un marco arquitectónico asimétrico que cruza la retícula.',
    firma: 'monograma escultórico editorial superpuesto a la fotografía',
    prompt: 'Bodegón editorial de gran formato con arquitectura minimalista, texturas de papel y tela en paleta {palette}, luz lateral dramática, sombras alargadas y grano fino, espacio negativo generoso para tipografía',
    motivos: ['monograma escultórico', 'retícula editorial', 'texturas de papel']
  },
  'collage-artesanal': {
    estructura: 'Collage por capas con marcos tipo polaroid, cinta washi, recortes de papel y fotografías superpuestas con sombras realistas; un sello o etiqueta cosida como firma central.',
    firma: 'collage artesanal con recortes, cinta y polaroids superpuestas',
    prompt: 'Bodegón artesanal sobre papel crema con recortes, cinta washi, pétalos secos y telas en paleta {palette}, luz natural suave, sombras de papel y grano analógico, espacio negativo para texto',
    motivos: ['polaroids', 'cinta washi', 'papel rasgado', 'sello cosido']
  },
  'cinemático-pantalla': {
    estructura: 'Portada cinematográfica con marco de cine (letterbox), haces de luz volumétricos y un portal/ventanal monumental en SVG; transiciones por cortina y títulos con escala de cartel de cine.',
    firma: 'portal cinematográfico con haces de luz y marco de cine',
    prompt: 'Escena cinematográfica de gran formato con haces de luz volumétricos, niebla y arquitectura monumental en paleta {palette}, lente anamórfica, bokeh y grano de película, espacio negativo para título',
    motivos: ['haces de luz', 'marco de cine', 'niebla', 'títulos de cartel']
  },
  'botánico-etéreo': {
    estructura: 'Arco orgánico de ramas y flores en SVG con curvas asimétricas que envuelven el contenido; pétalos flotando y sombras suaves de hojas proyectadas sobre el fondo.',
    firma: 'marco orgánico de ramas y pétalos flotantes',
    prompt: 'Composición botánica etérea con ramas, hojas y flores en paleta {palette}, luz suave de mañana, sombras de hojas y pétalos flotando, profundidad y grano fino, espacio negativo para texto',
    motivos: ['ramas curvas', 'pétalos flotantes', 'sombras de hojas']
  },
  'art-déco-geométrico': {
    estructura: 'Marco art déco simétrico con arcos escalonados, abanicos y líneas de foil dorado; monograma central dentro de un sol radiante geométrico.',
    firma: 'sol radiante art déco con arcos escalonados y foil dorado',
    prompt: 'Arquitectura art déco simétrica con arcos escalonados, abanicos geométricos y foil dorado en paleta {palette}, mármol negro y terciopelo, iluminación glamurosa y grano, espacio negativo para texto',
    motivos: ['arcos escalonados', 'abanico geométrico', 'foil dorado', 'sol radiante']
  },
  'brutalista-poético': {
    estructura: 'Bloques tipográficos desproporcionados, marcos crudos y un collage geométrico en SVG con líneas que se salen de la retícula; contraste fuerte y composición inesperada.',
    firma: 'collage tipográfico brutalista con geometría cruda y contraste',
    prompt: 'Composición gráfica audaz con bloques de color, texturas de hormigón y papel en paleta {palette}, luz dura y sombras marcadas, estética editorial experimental, espacio negativo para tipografía',
    motivos: ['bloques geométricos', 'textura de papel', 'líneas crudas']
  },
  'storybook-capas': {
    estructura: 'Teatro de papel/diorama por capas en SVG con profundidad, siluetas de escenario, nubes y astros; marcos de cuento que se abren al hacer scroll.',
    firma: 'diorama de cuento por capas con escenario y astros',
    prompt: 'Diorama de cuento por capas con siluetas de escenario, nubes y astros en paleta {palette}, luz mágica cálida, profundidad de teatro de papel y grano fino, espacio negativo para texto',
    motivos: ['diorama por capas', 'siluetas de escenario', 'nubes y astros']
  },
  'minimal-lujo': {
    estructura: 'Una línea escultórica de foil que dibuja un motivo/emblema minimalista en SVG, con una fotografía protagonista a sangre, mucho aire y detalles de precisión quirúrgica.',
    firma: 'línea escultórica de foil y fotografía protagonista con aire de lujo',
    prompt: 'Fotografía editorial minimalista de lujo con una textura protagonista (seda, mármol o agua) en paleta {palette}, luz suave y sombras precisas, mucho espacio negativo, grano fino, sin texto',
    motivos: ['línea de foil', 'textura de seda/mármol', 'aire generoso']
  },
  'vitral-nocturno': {
    estructura: 'Vitral nocturno en SVG con paneles translúcidos, luz de color filtrándose y partículas flotantes; un rosetón o portal luminoso como estructura central.',
    firma: 'rosetón de vitral nocturno con luz de color y partículas',
    prompt: 'Vitral monumental nocturno con paneles translúcidos y luz de color en paleta {palette}, partículas flotantes y niebla, atmósfera misteriosa y luminosa, grano fino y profundidad, espacio negativo para texto',
    motivos: ['vitral', 'rosetón', 'luz de color', 'partículas']
  },
  'retro-poster': {
    estructura: 'Póster retro con tipografía display, tramas de medios tonos, sellos y bloques de color; marcos gráficos fuertes y un sello central como pieza de colección.',
    firma: 'póster retro con tramas, sellos y bloques gráficos fuertes',
    prompt: 'Ilustración de póster retro con tramas de medios tonos, texturas de impresión y bloques de color en paleta {palette}, luz cálida de época, composición gráfica fuerte y grano, espacio negativo para texto',
    motivos: ['trama de medios tonos', 'sello retro', 'bloques de color']
  }
};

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
  const bg = conceptGuide?.formalidad === 'minimalista' ? '#ffffff' : preset.bg;
  const palette = {
    primary, secondary, accent,
    bg,
    surface: preset.surface,
    text: preset.text
  };

  // Detectar motivos/estructuras del brief o de la imagen de concepto. Si hay
  // más de uno, el primero detectado en el brief manda como estructura firma.
  const conceptText = conceptGuide
    ? [conceptGuide.layout, conceptGuide.mood, ...(conceptGuide.motivos || []), ...(conceptGuide.elementos_destacados || [])].filter(Boolean).join(' ')
    : '';
  const searchText = `${brief || ''} ${conceptText}`;
  const detectedMotifs = MOTIF_LIBRARY.filter((m) => m.re.test(searchText));
  const brandMotif = detectedMotifs[0] || null;
  const archetypeSignature = ARCHETYPE_SIGNATURES[archetype.key] || ARCHETYPE_SIGNATURES['editorial-asimétrico'];
  const paletteHex = [primary, secondary, accent, palette.bg, palette.text].filter(Boolean).join(', ');
  const paletteCore = [primary, secondary, accent].filter(Boolean).join(', ');
  const estructuraFirma = (brandMotif?.estructura || archetypeSignature.estructura).replace(/\{palette\}/g, paletteCore);
  const firmaVisual = brandMotif?.firma || archetypeSignature.firma;
  const motivosConcretos = Array.from(new Set([
    ...(brandMotif?.motivos || []),
    ...(conceptGuide?.motivos || []),
    ...(conceptGuide?.elementos_destacados || []),
    ...(archetypeSignature.motivos || [])
  ].map((m) => String(m || '').trim()).filter(Boolean))).slice(0, 8);
  const promptBaseTemplate = brandMotif?.prompt || archetypeSignature.prompt || 'Escena editorial atmosférica inspirada en {motifs} en paleta {palette}, luz cinematográfica, profundidad por capas y grano fino';
  const promptVisualBase = promptBaseTemplate
    .replace(/\{palette\}/g, paletteHex)
    .replace(/\{motifs\}/g, motivosConcretos.slice(0, 4).join(', '));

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
    paleta: palette,
    // Enriquecimiento para calidad: estructura protagonista + motivos concretos
    // + prompt base de las imágenes Nano Banana (sin texto).
    motivo_detectado: brandMotif?.label || '',
    firma_visual: firmaVisual,
    estructura_firma: estructuraFirma,
    motivos_concretos: motivosConcretos,
    prompt_visual_base: `${promptVisualBase}. Sin texto, sin letras, sin logotipos, sin marcas de agua, sin personas identificables.`,
    direccion_unica: `Semilla ${seed}: ${archetype.layout} Tipografía ${typography.join(' + ')}. Firma: ${firmaVisual}. Ornamento: ${ornament}. Movimiento: ${motion}. Fotos: ${photoTreatment}. Esta combinación no debe repetirse en otra invitación.`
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

/** Claves y grupos de fondos generados por defecto (cuando el modelo omite el contrato). */
const DEFAULT_BG_KEY_BY_MODULE = {
  portada: 'portada-hero',
  padres: 'orlas-ceremonia', padrinos: 'orlas-ceremonia', corte: 'orlas-ceremonia',
  countdown: 'ambiente-celebracion', ubicacion: 'ambiente-celebracion', itinerario: 'ambiente-celebracion',
  vestimenta: 'detalles-vestimenta', regalos: 'detalles-vestimenta',
  galeria: 'galeria-atmosfera',
  confirmacion: 'cierre-rsvp'
};
const DEFAULT_BG_GROUP_DESC = {
  'portada-hero': 'Fondo protagonista para portada, escena amplia con espacio negativo para el título',
  'orlas-ceremonia': 'Fondo ornamental para familiares y corte, con arquitectura y adornos que enmarcan el contenido',
  'ambiente-celebracion': 'Fondo atmosférico de la celebración y el lugar, con luces y profundidad',
  'detalles-vestimenta': 'Bodegón editorial de telas, joyería, flores y regalos con luz suave',
  'galeria-atmosfera': 'Fondo envolvente para la galería de recuerdos, con luces y desenfoque suave',
  'cierre-rsvp': 'Cierre editorial elegante con faroles, pétalos y luz cálida'
};

function fallbackBgPrompt(type, key, art) {
  const desc = DEFAULT_BG_GROUP_DESC[key] || `Fondo editorial atmosférico para la sección ${type}`;
  const base = String(art?.prompt_visual_base || '').replace(/\s+/g, ' ').trim();
  const palette = art?.paleta
    ? [art.paleta.primary, art.paleta.secondary, art.paleta.accent].filter(Boolean).join(', ')
    : '';
  const parts = [desc];
  if (art?.motivo_detectado) parts.push(`Motivo: ${art.motivo_detectado}.`);
  if (base) parts.push(base.replace(/[.]+$/g, '') + '.');
  if (palette) parts.push(`Paleta ${palette}.`);
  let prompt = parts.join(' ').replace(/\s+/g, ' ').trim();
  if (!/sin texto/i.test(prompt)) {
    prompt += ' Sin texto, sin letras, sin logotipos, sin marcas de agua, sin personas identificables.';
  }
  return prompt.slice(0, 900);
}

/**
 * Garantiza determinísticamente el contrato de fondos generados Nano Banana
 * en todas las secciones, aun si el modelo lo omitió o lo dejó incompleto:
 * atributos en la raíz, primer <style> con marcador loremflickr y al menos 3
 * claves distintas. Si el HTML ya fue resuelto (las secciones usan
 * var(--im-gen-...) en vez del marcador), no vuelve a insertar marcadores.
 */
function ensureGeneratedBackgrounds(document, art) {
  const isModuleSection = (sec) => {
    const gid = sec.getAttribute('data-gemini-id') || '';
    return MODULE_ORDER.includes(gid.split('-')[0].toLowerCase());
  };
  const sections = Array.from(document.querySelectorAll('section[data-gemini-id]')).filter(isModuleSection);
  if (!sections.length) return;

  const assignBackground = (sec, type, key, prompt) => {
    const gid = sec.getAttribute('data-gemini-id') || `${type}-principal`;
    sec.setAttribute('path', 'placeholder');
    sec.setAttribute('memory_source', 'generated');
    sec.setAttribute('memory_type', 'background');
    sec.setAttribute('memory_usage', 'protected');
    sec.setAttribute('data-image-key', key);
    sec.setAttribute('data-image-prompt', prompt);
    const firstStyle = sec.querySelector('style');
    const css = firstStyle ? (firstStyle.textContent || '') : '';
    const hasMarker = /background(?:-image)?\s*:[^;{}]*url\(['"]?https?:\/\/loremflickr\.com\/[^'")\s]+['"]?\)/i.test(css);
    const hasResolvedVar = /var\(--im-gen-[a-z0-9_-]+\)/i.test(css);
    if (!hasMarker && !hasResolvedVar) {
      const rule = `section[data-gemini-id="${gid}"]{background-image:url('https://loremflickr.com/1920/1080/${type},elegant');}`;
      if (firstStyle) firstStyle.textContent = `${rule}\n${css}`;
      else {
        const st = document.createElement('style');
        st.textContent = rule;
        sec.insertBefore(st, sec.firstChild || null);
      }
    }
  };

  let keys = new Set();
  for (const sec of sections) {
    const type = (sec.getAttribute('data-gemini-id') || '').split('-')[0].toLowerCase();
    const keyRaw = (sec.getAttribute('data-image-key') || '').trim();
    const key = /^[a-z0-9][a-z0-9_-]{1,63}$/i.test(keyRaw) ? keyRaw.toLowerCase() : (DEFAULT_BG_KEY_BY_MODULE[type] || `${type}-fondo`);
    const promptRaw = (sec.getAttribute('data-image-prompt') || '').replace(/\s+/g, ' ').trim();
    const prompt = promptRaw.length >= 24
      ? promptRaw
      : fallbackBgPrompt(type, key, art);
    assignBackground(sec, type, key, prompt);
    keys.add(key);
  }

  // Si el modelo compartió demasiado (menos de 3 imágenes distintas), se
  // reasigna por grupos editoriales para garantizar variedad visual.
  if (keys.size < 3 && sections.length >= 3) {
    for (const sec of sections) {
      const type = (sec.getAttribute('data-gemini-id') || '').split('-')[0].toLowerCase();
      const key = DEFAULT_BG_KEY_BY_MODULE[type] || `${type}-fondo`;
      assignBackground(sec, type, key, fallbackBgPrompt(type, key, art));
    }
  }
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

  // Fondos generados Nano Banana: completa lo que falte en lugar de fallar.
  ensureGeneratedBackgrounds(document, art);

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

/** Interpreta la crítica JSON del director de arte; null si no es utilizable. */
function parseCritique(text) {
  const obj = parseJsonLoose(text);
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const list = (v) => (Array.isArray(v) ? v : (typeof v === 'string' ? [v] : []))
    .map((x) => String(x || '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 8);
  const mejoras = list(obj.mejoras ?? obj.improvements);
  const fortalezas = list(obj.fortalezas ?? obj.strengths);
  const debilidades = list(obj.debilidades ?? obj.weaknesses);
  const signature = String(obj.estructura_firma_sugerida ?? obj.signature_suggestion ?? '').trim();
  const scoreRaw = Number(obj.puntuacion ?? obj.score);
  const puntuacion = Number.isFinite(scoreRaw) ? Math.max(0, Math.min(100, Math.round(scoreRaw))) : 0;
  if (!mejoras.length && !signature && !puntuacion) return null;
  return { puntuacion, fortalezas, debilidades, mejoras, estructura_firma_sugerida: signature };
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
    log.log(`[FROM-SCRATCH] Intento ${attempts} (${modelUsed}) en ${((Date.now() - t0) / 1000).toFixed(1)}s: ${html.length} chars · ${validation.ok ? 'VÁLIDO' : `${validation.errors.length} error(es)`}${validation.errors.length ? ` — ${validation.errors.slice(0, 4).join(' | ')}` : ''}`);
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
        const repairText = `Devuelve ÚNICAMENTE la sección <section data-gemini-id="${type}-principal">...</section> del módulo "${type}", completa y autocontenida (con su primer <style> que incluya el marcador loremflickr del fondo generado Nano Banana, los atributos path="placeholder" memory_source="generated" memory_type="background" memory_usage="protected" data-image-key y data-image-prompt, y todos sus memory_key), respetando TODOS los memory_key y el contrato del mensaje anterior. No incluyas <!DOCTYPE>, <html> ni explicaciones.`;
        const result = await callGeminiWithFallback({
          apiKey,
          configuredModel: configuredTextModel,
          fallbacks: TEXT_MODEL_FALLBACKS,
          promptText: `${FROM_SCRATCH_SYSTEM_PROMPT}\n\n${repairPrompt}\n\n${repairText}`,
          temperature: 0.7,
          maxOutputTokens: 24000,
          timeoutMs: 180000,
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

  // 4b. Crítica de diseño + refinamiento: una segunda pasada con Helium (o el
  // modelo configurado) eleva la estructura protagonista, la riqueza
  // ornamental, la composición editorial y los prompts de las imágenes. Si la
  // crítica no es JSON válido o el refinamiento rompe el contrato, se conserva
  // la versión validada anterior (nunca se pierde una invitación válida).
  let refined = false;
  let criticScore = null;
  // Si la generación inicial ya tardó bastante (modelos con thinking o briefs
  // muy complejos), se omite la segunda pasada para no duplicar la espera ni
  // acercarnos a ningún timeout de proxy/cliente. El prompt ya exige alta
  // calidad y el refinamiento se reserva para generaciones rápidas.
  const generationElapsedMs = Date.now() - t0;
  const refineMaxInitialMs = Math.max(30000, parseInt(process.env.FROM_SCRATCH_REFINE_MAX_MS || '120000', 10) || 120000);
  if (generationElapsedMs > refineMaxInitialMs) {
    log.log(`[FROM-SCRATCH] Refinamiento omitido: la generación inicial tardó ${(generationElapsedMs / 1000).toFixed(1)}s (límite ${(refineMaxInitialMs / 1000).toFixed(0)}s); se entrega la versión ya validada.`);
  } else try {
    const criticPrompt = buildCriticPrompt({ html, art, brief, demo, hasRsvp });
    const criticRes = await callGeminiWithFallback({
      apiKey,
      configuredModel: modelUsed || configuredTextModel,
      fallbacks: TEXT_MODEL_FALLBACKS,
      promptText: `${CRITIC_SYSTEM_PROMPT}\n\n${criticPrompt}`,
      temperature: 0.3,
      maxOutputTokens: 4096,
      timeoutMs: 60000,
      label: 'crítica de diseño'
    });
    const critique = parseCritique(criticRes.text);
    if (critique) {
      criticScore = critique.puntuacion;
      log.log(`[FROM-SCRATCH] Crítica de diseño (${criticRes.model}): ${critique.puntuacion}/100 · ${critique.mejoras.length} mejora(s)`);
      const shouldRefine = critique.mejoras.length >= 1 || critique.puntuacion < 95 || !!critique.estructura_firma_sugerida;
      if (shouldRefine) {
        const refinePrompt = buildRefinementPrompt({
          prompt,
          editorConfig,
          art,
          demo,
          conceptGuide,
          hasRsvp,
          fontBase,
          fontHeading,
          html,
          critique
        });
        const refineRes = await callGeminiWithFallback({
          apiKey,
          configuredModel: modelUsed || configuredTextModel,
          fallbacks: TEXT_MODEL_FALLBACKS,
          promptText: `${FROM_SCRATCH_SYSTEM_PROMPT}\n\n${refinePrompt}`,
          temperature: 0.85,
          maxOutputTokens: 65536,
          timeoutMs: 180000,
          label: 'refinamiento de diseño'
        });
        const refinedRaw = cleanGeneratedHtml(refineRes.text);
        const refinedHtml = normalizeGeneratedHtml(refinedRaw, { editorConfig, demo, art, hasRsvp, conceptGuide });
        const refinedValidation = validateInvitationHtml(refinedHtml, { eventType: demo.packLabel, hasRsvp });
        if (refinedValidation.ok) {
          html = refinedHtml;
          validation = refinedValidation;
          modelUsed = refineRes.model || modelUsed;
          refined = true;
          log.log(`[FROM-SCRATCH] Refinamiento aplicado (${refineRes.model}) en ${((Date.now() - t0) / 1000).toFixed(1)}s: ${html.length} chars · VÁLIDO`);
        } else {
          log.warn(`[FROM-SCRATCH] Refinamiento descartado (${refinedValidation.errors.length} error(es)): ${refinedValidation.errors.slice(0, 3).join(' | ')}`);
        }
      }
    } else {
      log.warn('[FROM-SCRATCH] Crítica sin JSON válido; se conserva la versión validada');
    }
  } catch (e) {
    log.warn('[FROM-SCRATCH] Fase de crítica/refinamiento omitida:', e.message);
  }

  // 5. Imágenes: mismo pipeline que el resto del sistema, pero sin rack.
  // Los fondos generados de cada módulo van SIEMPRE a Nano Banana si hay API
  // key de Google y el proveedor configurado es Gemini, incluso cuando existe
  // un proveedor gratuito de respaldo (ese solo cubre lo que quede en
  // loremflickr). Así la calidad artística de los fondos no se pierde.
  const freeImageProvider = config.free_image_provider && config.free_image_provider !== 'none';
  const imageApiKey = config.image_api_key || config.html_google_api_key || '';
  const wantsGemini = (config.image_provider || 'gemini') === 'gemini';
  const imageProvider = wantsGemini && imageApiKey
    ? 'gemini'
    : (freeImageProvider ? 'loremflickr' : (config.image_provider || 'gemini'));
  const imagesStartedAt = Date.now();
  try {
    const resolved = await resolvePlaceholders(
      html,
      editorConfig.eventType || demo.packLabel,
      editorConfig.theme || art.mood || '',
      imageApiKey,
      config.image_model || DEFAULT_IMAGE_MODEL,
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

  log.log(`[FROM-SCRATCH] Imágenes resueltas en ${((Date.now() - imagesStartedAt) / 1000).toFixed(1)}s`);
  log.log(`[FROM-SCRATCH] ✅ Listo en ${((Date.now() - t0) / 1000).toFixed(1)}s · ${html.length} chars · módulos: ${validation.types.join(', ')}`);
  return {
    html,
    meta: {
      model: modelUsed,
      artDirection: art,
      conceptGuide,
      demo,
      attempts,
      refined,
      criticScore,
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
