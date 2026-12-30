/**
 * ============================================================================
 * TRADUCTOR ES→EN (función bilingüe)
 * ============================================================================
 * Traduce al inglés el TEXTO VISIBLE de una página ya armada (una invitación
 * terminada o la página de producto del catálogo) con el modelo HTML
 * configurado en el admin. Reglas:
 *   - Nombres propios, direcciones y correos: intactos (son datos del
 *     usuario, no copy del diseño)
 *   - <script>/<style>/identificadores/URLs/base64: intactos
 *   - Fechas y horas: la MISMA fecha, escrita como se escribe en inglés
 *   - "Mis XV años" → "My quinceañera"; "quinceañera" se mantiene como
 *     término cultural cuando es sustantivo
 *
 * Cómo trabaja (versión por bloques):
 *   1. Recorre el HTML como texto (nunca lo re-serializa: linkedom corrompía
 *      imágenes base64 grandes) y parte el contenido en BLOQUES: el texto de
 *      cada párrafo, título, opción… junto con sus etiquetas en línea
 *      (<span>, <strong>, <a>…). Así una frase partida por etiquetas se
 *      traduce entera y no a pedazos.
 *   2. También traduce lo que va en atributos: descripciones meta
 *      (description, og:title, og:description) y alt / aria-label /
 *      placeholder / title, también cuando la etiqueta lleva texto (el
 *      title de un enlace con su texto).
 *   3. Cada traducción se revisa: las etiquetas deben quedar idénticas y los
 *      números deben ser los mismos. Si no, se conserva el texto original.
 *   4. Caché por texto (no por página): lo que ya se tradujo una vez no se
 *      vuelve a pedir, aunque la página cambie en otros datos.
 * ============================================================================
 */
import { resolveModelChain, esErrorDeModeloNoDisponible, TEXT_MODEL_FALLBACKS } from './modelCatalog.js';
import { readFileSync, existsSync, writeFileSync, mkdirSync, renameSync } from 'fs';
import { join } from 'path';

const CACHE_DIR = join(process.env.DATA_DIR || join(process.cwd(), 'server'), 'storage', 'translation-cache');
const CACHE_FILE = join(CACHE_DIR, 'textos-es-en.json');
/** Tope de textos guardados: la caché es solo un ahorro, no puede crecer sin límite. */
const CACHE_MAX = 60000;

const fetchWithTimeout = async (url, opts = {}, ms = 90000) => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
};

const ENTIDADES = { '&aacute;': 'á', '&eacute;': 'é', '&iacute;': 'í', '&oacute;': 'ó', '&uacute;': 'ú', '&ntilde;': 'ñ', '&uuml;': 'ü', '&Ntilde;': 'Ñ', '&iquest;': '¿', '&iexcl;': '¡', '&amp;': '&', '&quot;': '"', '&#39;': "'", '&lt;': '<', '&gt;': '>', '&nbsp;': ' ' };
const decodificar = (s) => String(s).replace(/&(?:aacute|eacute|iacute|oacute|uacute|ntilde|uuml|Ntilde|iquest|iexcl|amp|quot|#39|lt|gt|nbsp);/g, (m) => ENTIDADES[m] || m);
const escaparAtributo = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------------------------------------------------------------------------
// Recorrido del HTML como texto
// ---------------------------------------------------------------------------
/** Etiquetas que encierran un bloque de texto: lo de antes y lo de después son bloques distintos. */
const ETIQUETAS_BLOQUE = new Set(['address', 'article', 'aside', 'blockquote', 'body', 'button', 'dd', 'details', 'dialog', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'header', 'html', 'label', 'legend', 'li', 'main', 'nav', 'ol', 'option', 'p', 'pre', 'section', 'select', 'summary', 'table', 'tbody', 'td', 'textarea', 'tfoot', 'th', 'thead', 'title', 'tr', 'ul']);
/** Elementos que no son texto pero pueden pesar mucho (imágenes incrustadas): cortan el bloque, sin traducirse. */
const ELEMENTOS_CORTANTES = new Set(['img', 'svg', 'picture', 'video', 'iframe', 'canvas', 'audio', 'map', 'input', 'hr', 'object', 'embed']);
const ATRIBUTOS = /\s(alt|aria-label|placeholder|title)="([^"]*)"/g;
const META_TRADUCIR = new Set(['description', 'og:title', 'og:description', 'og:image:alt', 'twitter:title', 'twitter:description', 'twitter:image:alt']);
const TIENE_LETRAS = /[a-záéíóúñü]/i;
const LARGO_MAX_BLOQUE = 1500;

/**
 * Etiquetas y texto del documento, en orden. Cada pieza dice dónde empieza y
 * termina en la cadena original. El contenido de <script> y <style> viaja
 * dentro de su etiqueta de apertura: ahí no hay texto que traducir.
 */
function recorrer(html) {
  const n = html.length;
  const piezas = [];
  let i = 0;
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt === -1) { piezas.push({ t: 'texto', i, f: n }); break; }
    if (lt > i) piezas.push({ t: 'texto', i, f: lt });
    const c1 = html[lt + 1];
    if (html.startsWith('<!--', lt)) {
      const fin = html.indexOf('-->', lt + 4);
      i = fin === -1 ? n : fin + 3;
      piezas.push({ t: 'corte', i: lt, f: i });
      continue;
    }
    if (c1 === '!' || c1 === '?') {
      const fin = html.indexOf('>', lt + 2);
      i = fin === -1 ? n : fin + 1;
      piezas.push({ t: 'corte', i: lt, f: i });
      continue;
    }
    if (c1 === '/' || /[a-zA-Z]/.test(c1)) {
      // El fin de la etiqueta: el primer ">" que no esté dentro de comillas.
      let j = lt + 1;
      while (j < n) {
        const ch = html.charCodeAt(j);
        if (ch === 34 || ch === 39) { const k = html.indexOf(html[j], j + 1); j = k === -1 ? n : k + 1; }
        else if (ch === 62) break;
        else j++;
      }
      const fin = Math.min(j + 1, n);
      const m = /^<\/?\s*([a-zA-Z][a-zA-Z0-9:-]*)/.exec(html.slice(lt, Math.min(fin, lt + 40)));
      const nombre = m ? m[1].toLowerCase() : '';
      i = fin;
      if (nombre === 'script' || nombre === 'style') {
        // Se toma todo el elemento hasta su cierre (salvo que se cierre solo).
        if (!/\/\s*>\s*$/.test(html.slice(Math.max(lt, fin - 4), fin))) {
          const cierre = new RegExp(`</${nombre}\\s*>`, 'ig');
          cierre.lastIndex = fin;
          const mm = cierre.exec(html);
          i = mm ? mm.index + mm[0].length : n;
        }
        piezas.push({ t: 'corte', i: lt, f: i });
        continue;
      }
      piezas.push({ t: 'etiqueta', nombre, cierre: c1 === '/', i: lt, f: fin });
      continue;
    }
    // "<" que no abre etiqueta: se cuenta como texto.
    piezas.push({ t: 'texto', i: lt, f: lt + 1 });
    i = lt + 1;
  }
  return piezas;
}

const textoPlano = (fragmento) => decodificar(String(fragmento).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

/**
 * Partes de texto a traducir, como rangos sobre la cadena original:
 * bloques de texto visible y atributos con texto.
 */
export function extraerTextos(html) {
  const piezas = recorrer(html);
  const bloques = [];
  const atributos = [];

  // Lo que está escrito en los atributos de una etiqueta (alt, aria-label…).
  // Cada atributo recuerda su etiqueta: los de una etiqueta en línea con
  // texto pertenecen al bloque y se traducen dentro de su traducción.
  const leerAtributos = (p, destino = atributos) => {
    // Una foto incrustada puede pesar megas: se mira igual (sus alt y title
    // también se traducen); el tope solo evita trabajar con algo roto.
    if (p.cierre || p.f - p.i > 10000000) return;
    const etiqueta = html.slice(p.i, p.f);
    if (p.nombre === 'meta') {
      const nombre = (etiqueta.match(/\s(?:name|property)="([^"]*)"/) || [])[1];
      const m = nombre && META_TRADUCIR.has(nombre) ? /\scontent="([^"]*)"/.exec(etiqueta) : null;
      if (m && TIENE_LETRAS.test(m[1])) {
        const inicioValor = p.i + m.index + m[0].indexOf('"') + 1;
        destino.push({ i: inicioValor, f: inicioValor + m[1].length, fuente: decodificar(m[1]), etiqueta: { i: p.i, f: p.f } });
      }
      return;
    }
    ATRIBUTOS.lastIndex = 0;
    let m;
    while ((m = ATRIBUTOS.exec(etiqueta)) !== null) {
      if (!TIENE_LETRAS.test(m[2]) || m[2].length > 300) continue;
      const inicioValor = p.i + m.index + m[0].indexOf('"') + 1;
      destino.push({ i: inicioValor, f: inicioValor + m[2].length, fuente: decodificar(m[2]), etiqueta: { i: p.i, f: p.f } });
    }
  };

  let abierto = null;       // bloque abierto: { i, f, etiquetas }
  const enLinea = [];       // etiquetas en línea vistas desde el último corte, sin texto todavía
  const cerrar = () => {
    const b = abierto;
    abierto = null;
    if (!b || b.f <= b.i) return;
    // Sin espacios ni saltos de línea de alrededor: el mismo texto en dos
    // páginas con otra indentación es el mismo texto (misma caché).
    const recortado = html.slice(b.i, b.f).trim();
    if (recortado.length <= LARGO_MAX_BLOQUE && textoPlano(recortado).length <= 600) {
      const i = b.i + html.slice(b.i, b.f).indexOf(recortado);
      // Los atributos de sus etiquetas en línea (el title de un enlace con
      // texto) se traducen dentro de la traducción del bloque.
      const propios = [];
      for (const etiqueta of b.etiquetas) leerAtributos(etiqueta, propios);
      bloques.push({ i, f: i + recortado.length, fuente: recortado, atributos: propios });
    } else {
      // El bloque no se traduce: sus etiquetas quedan sueltas.
      for (const etiqueta of b.etiquetas) leerAtributos(etiqueta);
    }
  };

  for (const p of piezas) {
    if (p.t === 'etiqueta' && !ETIQUETAS_BLOQUE.has(p.nombre) && !ELEMENTOS_CORTANTES.has(p.nombre)) {
      // Etiqueta en línea: si hay bloque abierto le pertenece; si no, podría
      // abrir el siguiente (sus atributos se traducen dentro de él) o quedarse
      // sola (sus atributos se traducen en su lugar).
      if (abierto) { abierto.f = p.f; abierto.etiquetas.push(p); }
      else enLinea.push(p);
      continue;
    }
    if (p.t === 'texto') {
      if (TIENE_LETRAS.test(html.slice(p.i, p.f))) {
        // El bloque empieza en su primera etiqueta en línea (o en el texto).
        if (!abierto) abierto = { i: enLinea.length ? enLinea[0].i : p.i, f: p.f, etiquetas: enLinea.slice() };
        else abierto.f = p.f;
        enLinea.length = 0;
      } else if (abierto) {
        abierto.f = p.f; // espacios y signos dentro del bloque se conservan
      }
      continue;
    }
    // Corte: etiqueta de bloque, elemento que no es texto, comentario, script o estilo.
    cerrar();
    // Las etiquetas en línea que quedaron sin texto van solas: sus atributos sí se traducen.
    for (const etiqueta of enLinea) leerAtributos(etiqueta);
    enLinea.length = 0;
    if (p.t === 'etiqueta') leerAtributos(p);
  }
  cerrar();
  return { bloques, atributos };
}

// ---------------------------------------------------------------------------
// Revisión de lo que devuelve el modelo
// ---------------------------------------------------------------------------
const etiquetasDe = (s) => String(s).match(/<[^>]*>/g) || [];
const numerosDe = (s) => (String(s).match(/\d+/g) || []).sort().join('|');

/**
 * Una traducción solo se aplica si respeta la estructura y los números: las
 * mismas etiquetas (pueden cambiar de lugar: el orden de las palabras cambia
 * al traducir), ningún "<" suelto y los mismos números. Si la fuente no trae
 * cifras, la traducción puede añadir una para una expresión como "años
 * veinte" → "1920s"; si ya trae cifras, deben conservarse exactamente.
 */
export function esTraduccionValida(fuente, traduccion) {
  if (typeof traduccion !== 'string') return false;
  const t = traduccion.trim();
  if (!t) return false;
  const a = etiquetasDe(fuente).slice().sort(), b = etiquetasDe(t).slice().sort();
  if (a.length !== b.length || a.some((x, k) => x !== b[k])) return false;
  // Un "<" suelto rompería el HTML.
  if (/[<>]/.test(t.replace(/<[^>]*>/g, ''))) return false;
  // Un marcador de etiqueta que no existía en la fuente quedó sin restaurar.
  if (/\{\{T\d+\}\}/.test(t) && !/\{\{T\d+\}\}/.test(fuente)) return false;
  const numerosFuente = numerosDe(fuente);
  if (numerosFuente !== numerosDe(t) && numerosFuente) return false;
  return true;
}

// Al modelo no se le mandan las etiquetas (a veces largas: una <time> con
// todos sus atributos) sino un marcador por cada una: {{T1}}, {{T2}}… Así no
// puede alterarlas sin querer: solo tiene que dejar los marcadores donde van.
const MARCADOR = /\{\{T(\d+)\}\}/g;
function enmascarar(fuente) {
  const etiquetas = etiquetasDe(fuente);
  if (!etiquetas.length) return { texto: fuente, etiquetas: null };
  let k = 0;
  return { texto: fuente.replace(/<[^>]*>/g, () => `{{T${++k}}}`), etiquetas };
}
/** Vuelve a poner las etiquetas. Devuelve null si el modelo perdió, repitió o inventó un marcador. */
function desenmascarar(texto, etiquetas) {
  if (!etiquetas) return texto;
  const ids = [...texto.matchAll(MARCADOR)].map((m) => Number(m[1]));
  if (ids.length !== etiquetas.length || new Set(ids).size !== ids.length || ids.some((n) => n < 1 || n > etiquetas.length)) return null;
  return texto.replace(MARCADOR, (m, n) => etiquetas[Number(n) - 1]);
}

// ---------------------------------------------------------------------------
// Modelo
// ---------------------------------------------------------------------------
const GLOSARIO = 'Section names and common terms: Mis padres → My Parents, Mis padrinos → My Godparents, Cuenta regresiva → Countdown, Itinerario → Program, Ubicación → Location, Código de vestimenta → Dress code, Confirmación de asistencia → RSVP, Mesa de regalos → Gift registry, Galería → Gallery, Corte de honor / Damas y chambelanes → Court of honor, Saltar al contenido → Skip to content, Elegir un plan → Choose a plan, vaquera/vaquero → cowgirl (NOT Western, NOT Western-style; "estilo vaquero" → "cowgirl style", "invitación vaquera" → "cowgirl invitation"). XV años: this is the quinceañera (the 15th birthday celebration in Latin America); "XV años" → "quinceañera", "mis XV años" → "my quinceañera", "fiesta de XV años" → "quinceañera party"; never translate it as "Sweet Fifteen". "quinceañera" also stays as "quinceañera" when it is a noun.';
const REGLAS = 'STRICT RULES:\n'
  + '1. NEVER translate or alter personal names, place names, addresses, phone numbers or emails — copy them unchanged.\n'
  + '2. Dates and times: keep the SAME date and time, written the natural English way (Sábado 12 de junio de 2027 → Saturday, June 12, 2027; 4:30 p.m. stays 4:30 p.m.). Never change a number.\n'
  + `3. ${GLOSARIO}\n`
  + '4. If a string is already in English or has no translatable words, return it exactly unchanged.\n'
  + 'Respond ONLY with a JSON array of strings: same length, same order, no markdown.';

const AVISO_LOTE = {
  // Los avisos no llevan corchetes: el lote es el único "[…]" del mensaje.
  html: 'You will receive a JSON array. Each item is the visible text of one block of a web page, possibly with entities (like &amp; or &#39;) and with markers like {{T1}}, {{T2}}, {{T3}} that stand for the inline tags (span, strong, em, a, br, small, time). Translate the visible text of EACH item into natural, elegant English for an invitation website.\nSPECIAL RULE FOR THESE ITEMS: keep every marker and every entity EXACTLY as it is — each marker appears once, none added, none removed, none renamed; place each one around the words it wraps. Never write a "<" character.\n',
  plain: 'You will receive a JSON array of plain strings (short texts: labels, image descriptions, page summaries). Translate EACH one into natural, elegant English for an invitation website.\n'
};

async function traducirLote(textos, { geminiKey, geminiModel }, tipo) {
  const payload = {
    contents: [{
      role: 'user',
      parts: [{
        text:
          'You are a professional translator for digital event invitations (Spanish → English).\n'
          + AVISO_LOTE[tipo]
          + REGLAS
          + '\nJSON ARRAY:\n' + JSON.stringify(textos)
      }]
    }],
    generationConfig: { temperature: 0.15, maxOutputTokens: 8192 }
  };
  // El modelo configurado (Helium por defecto) puede no estar habilitado en la
  // API key: se intenta la cadena de fallback antes de dar el lote por fallido.
  const chain = resolveModelChain(geminiModel && geminiModel !== 'gemini-3.1-flash-preview' ? geminiModel : '', TEXT_MODEL_FALLBACKS);
  let lastError = null;
  for (const model of chain) {
    const res = await fetchWithTimeout(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey }, body: JSON.stringify(payload) }
    );
    if (!res.ok) {
      let msg = '';
      try { msg = (await res.json())?.error?.message || ''; } catch { /* sin cuerpo */ }
      lastError = new Error(`Gemini HTTP ${res.status}${msg ? `: ${msg.slice(0, 160)}` : ''}`);
      if (esErrorDeModeloNoDisponible(res.status, msg) && model !== chain[chain.length - 1]) continue;
      throw lastError;
    }
    const data = await res.json();
    const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
    const inicio = text.indexOf('[');
    const fin = text.lastIndexOf(']');
    if (inicio === -1 || fin === -1) throw new Error('Respuesta sin array JSON');
    const arr = JSON.parse(text.slice(inicio, fin + 1));
    if (!Array.isArray(arr) || arr.length !== textos.length) throw new Error('Arreglo desalineado');
    return arr;
  }
  throw lastError || new Error('No se pudo traducir el lote');
}

// ---------------------------------------------------------------------------
// Caché por texto
// ---------------------------------------------------------------------------
let cache = null;
let cargando = null;
/** Veces que el modelo contestó mal cada texto (solo mientras vive el proceso). */
const rechazos = new Map();
function cargarCache() {
  if (cargando) return cargando;
  cargando = (async () => {
    cache = new Map();
    try {
      if (existsSync(CACHE_FILE)) {
        const guardado = JSON.parse(readFileSync(CACHE_FILE, 'utf8'));
        for (const [k, v] of Object.entries(guardado)) {
          // "Sweet Fifteen" era como se traducían los XV años; ahora se dice
          // "quinceañera". Esas traducciones viejas se vuelven a pedir.
          if (typeof v === 'string' && !/sweet fifteen/i.test(v) && !/\bwestern\b/i.test(v)) cache.set(k, v);
        }
      }
    } catch { /* caché dañada: se empieza de cero */ }
  })();
  return cargando;
}
let timerGuardado = null;
function guardarCache(ahora = false) {
  if (!cache || !cache.size) return;
  if (!ahora) {
    // Varias peticiones seguidas escriben una sola vez.
    if (timerGuardado) return;
    timerGuardado = setTimeout(() => { timerGuardado = null; guardarCache(true); }, 2000);
    timerGuardado.unref?.();
    return;
  }
  if (timerGuardado) { clearTimeout(timerGuardado); timerGuardado = null; }
  try {
    mkdirSync(CACHE_DIR, { recursive: true });
    const temporal = `${CACHE_FILE}.${process.pid}.tmp`;
    writeFileSync(temporal, JSON.stringify(Object.fromEntries(cache)));
    renameSync(temporal, CACHE_FILE);
  } catch { /* la caché es solo un ahorro: si no se puede guardar, se sigue */ }
}
// Si el proceso termina antes de los 2 segundos, lo traducido no se pierde.
process.once('exit', () => { if (timerGuardado) guardarCache(true); });

/** Divide los textos en lotes que caben en una petición. */
const enLotes = (lista, maxTexto) => {
  const lotes = [];
  let actual = [];
  let largo = 0;
  for (const item of lista) {
    const tamaño = item.texto.length + 40;
    if (actual.length && (largo + tamaño > maxTexto || actual.length >= 60)) { lotes.push(actual); actual = []; largo = 0; }
    actual.push(item);
    largo += tamaño;
  }
  if (actual.length) lotes.push(actual);
  return lotes;
};

/** Un texto en la caché (hasta el tope: es un ahorro, no un almacén). */
function memorizar(texto, traduccion) {
  if (cache.size >= CACHE_MAX && !cache.has(texto)) return;
  cache.set(texto, traduccion);
}

/**
 * Traduce al inglés una lista de textos sueltos (los títulos y respuestas de
 * los datos estructurados de una página). Usa la misma caché: lo que ya se
 * tradujo en el texto visible de la página no se vuelve a pedir.
 * @param {string[]} textos
 * @param {{geminiKey:string, geminiModel?:string}} creds
 * @returns {Promise<string[]>} la misma lista, cada texto en inglés (o igual, si no se pudo).
 */
export async function traducirTextos(textos, { geminiKey, geminiModel } = {}) {
  await cargarCache();
  const lista = textos.map((t) => String(t ?? ''));
  if (!geminiKey) return lista;
  const pendientes = new Map();
  for (const texto of lista) {
    if (!TIENE_LETRAS.test(texto) || cache.has(texto) || (rechazos.get(texto) || 0) >= 2) continue;
    pendientes.set(texto, { fuente: texto, texto });
  }
  const correr = async (cola) => {
    const trabajos = cola.splice(0, 2);
    await Promise.all(trabajos.map(async (lote) => {
      try {
        const r = await traducirLote(lote.map((x) => x.texto), { geminiKey, geminiModel }, 'plain');
        lote.forEach((x, k) => {
          const listo = typeof r[k] === 'string' ? r[k].trim() : null;
          if (listo && esTraduccionValida(x.fuente, listo)) memorizar(x.fuente, listo);
          else rechazos.set(x.fuente, (rechazos.get(x.fuente) || 0) + 1);
        });
      } catch { /* el lote que falla se queda como estaba */ }
    }));
    if (cola.length) await correr(cola);
  };
  if (pendientes.size) {
    await correr(enLotes([...pendientes.values()], 5000));
    guardarCache();
  }
  return lista.map((texto) => cache.get(texto) || texto);
}

/**
 * Traduce al inglés el texto visible de una página.
 * @param {string} html
 * @param {{geminiKey:string, geminiModel?:string}} creds
 * @returns {Promise<{html:string, traducidos:number, cache:boolean, errores:number, sinTraducir:number}>}
 *   errores: lotes que fallaron; sinTraducir: textos que quedaron sin traducir.
 */
export async function traducirInvitacionAIngles(html, { geminiKey, geminiModel } = {}) {
  if (!html || !geminiKey) return { html, traducidos: 0, cache: false, errores: 0, sinTraducir: 0 };
  await cargarCache();

  const { bloques, atributos } = extraerTextos(html);
  // Un mismo texto (por ejemplo "Detalles" en varias secciones) se pide una sola vez.
  const pendientes = new Map();
  const pedir = (item) => {
    // Lo que el modelo ya contestó mal dos veces se deja como está: pedirlo
    // en cada vista previa solo gastaría llamadas.
    if (cache.has(item.fuente) || (rechazos.get(item.fuente) || 0) >= 2) return;
    if (!pendientes.has(item.fuente)) pendientes.set(item.fuente, { ...item, ...enmascarar(item.fuente) });
  };
  for (const b of bloques) pedir(b);
  for (const a of atributos) pedir({ ...a, atributo: true });
  // Los atributos que van dentro de un bloque se piden igual: son texto plano.
  const dentro = bloques.flatMap((b) => b.atributos);
  for (const a of dentro) pedir({ ...a, atributo: true });

  let llamadas = 0;
  const errores = [];
  const correr = async (cola, tipo) => {
    const trabajos = cola.splice(0, 2);
    await Promise.all(trabajos.map(async (lote) => {
      try {
        const r = await traducirLote(lote.map((x) => x.texto), { geminiKey, geminiModel }, tipo);
        llamadas++;
        lote.forEach((x, k) => {
          // Solo se guarda lo que respeta etiquetas y números; lo demás se
          // queda como estaba (y se vuelve a intentar una vez más).
          const listo = typeof r[k] === 'string' ? desenmascarar(r[k].trim(), x.etiquetas) : null;
          if (listo && esTraduccionValida(x.fuente, listo)) memorizar(x.fuente, listo);
          else rechazos.set(x.fuente, (rechazos.get(x.fuente) || 0) + 1);
        });
      } catch (e) {
        errores.push(e?.message || 'error');
      }
    }));
    if (cola.length) await correr(cola, tipo);
  };
  if (pendientes.size) {
    const lista = [...pendientes.values()];
    // Los bloques llevan etiquetas (se piden con esa advertencia); los
    // atributos son texto plano.
    await correr(enLotes(lista.filter((x) => !x.atributo), 5000), 'html');
    await correr(enLotes(lista.filter((x) => x.atributo), 5000), 'plain');
    guardarCache();
  }

  // Se aplica sobre la cadena original: cada bloque y cada atributo se
  // sustituye en su lugar. El texto de los atributos se codifica de vuelta.
  // Los atributos de las etiquetas en línea de un bloque (el title de un
  // enlace con texto) van dentro de su traducción: allí las etiquetas son las
  // mismas, solo cambia el valor del atributo.
  const conAtributos = (texto, propios) => {
    let cambiados = 0;
    const porEtiqueta = new Map();
    for (const a of propios) {
      const t = cache.get(a.fuente);
      if (!t || t === a.fuente || !esTraduccionValida(a.fuente, t)) continue;
      if (!porEtiqueta.has(a.etiqueta.i)) porEtiqueta.set(a.etiqueta.i, { de: html.slice(a.etiqueta.i, a.etiqueta.f), cambios: [] });
      porEtiqueta.get(a.etiqueta.i).cambios.push({ i: a.i - a.etiqueta.i, f: a.f - a.etiqueta.i, texto: escaparAtributo(t) });
    }
    if (!porEtiqueta.size) return { texto, cambiados };
    const pares = new Map();
    for (const { de, cambios: lista } of porEtiqueta.values()) {
      let a = de;
      for (const c of [...lista].sort((x, y) => y.i - x.i)) a = a.slice(0, c.i) + c.texto + a.slice(c.f);
      pares.set(de, a);
    }
    const nuevo = texto.replace(/<[^>]*>/g, (etiqueta) => {
      const t = pares.get(etiqueta);
      if (!t) return etiqueta;
      cambiados++;
      return t;
    });
    return { texto: nuevo, cambiados };
  };

  const cambios = [];
  let traducidos = 0;
  for (const b of bloques) {
    const t = cache.get(b.fuente);
    if (t && t !== b.fuente && esTraduccionValida(b.fuente, t)) {
      // El bloque se reemplaza entero: los atributos de sus etiquetas, dentro.
      const r = b.atributos.length ? conAtributos(t, b.atributos) : { texto: t, cambiados: 0 };
      cambios.push({ i: b.i, f: b.f, texto: r.texto });
      traducidos += 1 + r.cambiados;
    } else {
      // El bloque queda como estaba: sus atributos se cambian en su lugar.
      for (const a of b.atributos) {
        const ta = cache.get(a.fuente);
        if (ta && ta !== a.fuente && esTraduccionValida(a.fuente, ta)) {
          cambios.push({ i: a.i, f: a.f, texto: escaparAtributo(ta) });
          traducidos++;
        }
      }
    }
  }
  for (const a of atributos) {
    const t = cache.get(a.fuente);
    if (t && t !== a.fuente && esTraduccionValida(a.fuente, t)) {
      cambios.push({ i: a.i, f: a.f, texto: escaparAtributo(t) });
      traducidos++;
    }
  }
  cambios.sort((x, y) => y.i - x.i);
  let htmlFinal = html;
  if (cambios.length) {
    // Del final al principio, en una sola pasada: los rangos no se mueven.
    const partes = [];
    let hasta = html.length;
    for (const c of cambios) {
      if (c.f > hasta) continue; // rango solapado: no debería ocurrir
      partes.push(html.slice(c.f, hasta), c.texto);
      hasta = c.i;
    }
    partes.push(html.slice(0, hasta));
    partes.reverse();
    htmlFinal = partes.join('');
  }

  // Lo que no entró en la caché (lote fallido o dos malas respuestas) sigue en español.
  const sinTraducir = [...bloques, ...atributos, ...dentro].filter((x) => !cache.has(x.fuente)).length;
  if (errores.length) console.warn(`[TRANSLATE] ⚠ ${errores.length} lote(s) fallaron:`, errores[0]);
  console.log(`[TRANSLATE] es→en: ${traducidos} textos traducidos (${bloques.length} bloques, ${atributos.length + dentro.length} atributos; ${llamadas} llamadas, ${pendientes.size} textos nuevos)${errores.length ? ` — ${errores.length} lote(s) sin traducir` : ''}${sinTraducir && !errores.length ? ` — ${sinTraducir} sin traducir` : ''}`);
  return { html: htmlFinal, traducidos, cache: pendientes.size === 0, errores: errores.length, sinTraducir };
}
