/**
 * ============================================================================
 * PERFIL DE DISEÑO — la base de la unicidad de las páginas de producto
 * ============================================================================
 * Implementa F1/F2 del fix-list: cada diseño del catálogo tiene un PERFIL
 * extraído de su propia invitación (evento real, tema, colores del CSS,
 * títulos de sus secciones, taglines, itinerario). Todo el copy de la
 * "zona de diseño" de la página (hero, about, por qué funciona, ejemplos,
 * alt) se construye DESDE el perfil: dos diseños distintos producen textos
 * distintos medibles (compuerta de unicidad en uniqueness.js).
 *
 * Cómo se nombra el tema (temaEnFrases): un tema que es un ADJETIVO se dice
 * "estilo vaquero", nunca "tema de vaquera"; un tema que es un SUSTANTIVO se
 * dice "tema de mariposas". El título, el H1 y la descripción no repiten la
 * misma frase.
 * ============================================================================
 */
import { createHash } from 'crypto';
import { detectarFamiliaTematica } from '../agentOrchestrator.js';
import { adaptarVocabularioEvento, eventoKeyDe } from '../eventDataSchema.js';
import { parseHTML } from 'linkedom';
import { precioDesde, planesPublicos, planesConConfirmacion, planesConNota } from './sitePlans.js';
import { CARPETA_EN } from './brand.js';

const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const sinTags = (h) => String(h || '')
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]*>/g, ' ')
  .replace(/&[a-z#0-9]+;/gi, ' ')
  .replace(/\s+/g, ' ')
  .trim();
/** Lo que la sección muestra: sin <script>, <style> ni comentarios. El código de un módulo llegó a colarse como "frase del diseño". */
const sinCodigo = (cuerpo) => String(cuerpo || '')
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<!--[\s\S]*?-->/g, ' ');

// ---------------------------------------------------------------------------
// El nombre del evento dentro de una frase. En minúsculas, salvo "XV": se
// escribe "XV años", nunca "xv años".
// ---------------------------------------------------------------------------
export const eventoEnFrase = (label) => String(label || '').toLowerCase().replace(/\bxv\b/g, 'XV');
export const esXv = (label) => /\bxv\b/i.test(String(label || ''));
/** Para hablar DEL evento: "unos XV años", "una boda", "un cumpleaños", "un baby shower". */
export const sujetoDeEvento = (label) => {
  if (esXv(label)) return 'unos XV años';
  const low = eventoEnFrase(label);
  return /^(cumpleaños|baby shower|bautizo|evento|coctel|bridal shower|graduacion)/i.test(String(label || '').trim()) ? `un ${low}` : `una ${low}`;
};

/** Recorta un texto por oraciones completas: nunca a media palabra. */
const ajustar = (texto, max, colaOpcional = '') => {
  let t = String(texto || '');
  if (t.length <= max) return t;
  if (colaOpcional && t.endsWith(colaOpcional)) t = t.slice(0, -colaOpcional.length);
  if (t.length <= max) return t;
  const oraciones = t.match(/[^.]+\.?/g) || [];
  let out = '';
  for (const o of oraciones) {
    if ((out + o).length > max) break;
    out += o;
  }
  out = out.trim();
  if (out) return out;
  // Sin punto donde cortar: se recorta en el último enlace ("…en flor bajo un
  // cielo de primavera" → "…en flor"), no con una frase a medias.
  const corto = t.slice(0, t.lastIndexOf(' ', max));
  const enlaces = [...corto.matchAll(/\s+(?:de|del|en|bajo|con|sobre|para|y)\s+/g)];
  const ultimo = enlaces.length ? enlaces[enlaces.length - 1].index : -1;
  return (ultimo >= max * 0.6 ? corto.slice(0, ultimo) : corto).trim();
};

// ---------------------------------------------------------------------------
// Nombre propio de cada tipo de sección. Los diseños ponen a cada sección un
// título suyo ("Había una vez… mis XV años", "El Palacio"): va bien como
// titular de la sección en una lista, pero dentro de una frase hay que nombrar
// la sección ("cuenta regresiva, padres e itinerario").
// ---------------------------------------------------------------------------
const NOMBRE_SECCION = {
  portada: 'portada', padres: 'padres', padrinos: 'padrinos', countdown: 'cuenta regresiva', itinerario: 'itinerario',
  ubicacion: 'ubicación con mapa', corte: 'corte de honor', detalles: 'detalles del evento', confirmacion: 'confirmación de asistencia',
  galeria: 'galería de fotos', vestimenta: 'código de vestimenta', regalos: 'mesa de regalos'
};
const CON_ARTICULO = {
  portada: 'la portada', padres: 'los padres', padrinos: 'los padrinos', countdown: 'la cuenta regresiva', itinerario: 'el itinerario',
  ubicacion: 'la ubicación con mapa', corte: 'el corte de honor', detalles: 'los detalles del evento', confirmacion: 'la confirmación de asistencia',
  galeria: 'la galería de fotos', vestimenta: 'el código de vestimenta', regalos: 'la mesa de regalos'
};
export const nombreDeSeccion = (clave, conArticulo = false) => (conArticulo ? CON_ARTICULO : NOMBRE_SECCION)[clave] || String(clave || '');
/** Lista en texto de varias secciones: "cuenta regresiva, padres e itinerario". */
export const listaDeSecciones = (claves, max = 3, conArticulo = false) => {
  const nombres = claves.filter(Boolean).slice(0, max).map((k) => nombreDeSeccion(k, conArticulo));
  if (nombres.length <= 1) return nombres.join('');
  const ultimo = nombres.pop();
  return `${nombres.join(', ')}${/^(i|hi)/i.test(ultimo) ? ' e ' : ' y '}${ultimo}`;
};

/** Las frases de la portada que son texto de verdad: nunca código (`' + parts[0].trim() + '`). */
const pareceCodigo = (t) => /[{}<>=+;[\]$]|\w+\(\)/.test(String(t || '').replace(/&[a-z#0-9]+;/gi, ''));
/** El nombre del evento tal cual ("Mis XV años", "Nuestra boda") no es una frase propia del diseño. */
const esEtiquetaDeEvento = (t) => /^(mis\s+xv\s+a[ñn]os|mis\s+quince(\s+a[ñn]os)?|mi\s+quincea[ñn]era|nuestra\s+boda|mi\s+boda|nuestro\s+matrimonio|mi\s+bautizo|mi\s+baby\s+shower|nuestra\s+graduaci[óo]n|mi\s+(primera\s+)?comuni[óo]n|mi\s+confirmaci[óo]n|mi\s+cumplea[ñn]os)[\s!.…]*$/i.test(String(t || '').trim());
export const frasesDelDiseno = (p) => ((p && p.signature_lines) || []).filter((t) => t && !pareceCodigo(t) && !esEtiquetaDeEvento(t));

const cap = (s) => { const t = String(s || ''); return t ? t.charAt(0).toUpperCase() + t.slice(1) : ''; };
const parsear = (raw, fb = null) => {
  if (raw == null) return fb;
  if (typeof raw === 'object') return raw;
  try { const v = JSON.parse(raw); return v && typeof v === 'object' ? v : fb; } catch { return fb; }
};

// ---------------------------------------------------------------------------
// Color hex → nombre en español (para copy y confirmación humana)
// ---------------------------------------------------------------------------
const NOMBRES_COLOR = [
  [/^#(9354b6|8e44ad|7d3c98|6c3483)/i, 'púrpura'], [/^#(b8324f|c0392b|e74c3c|ff4d6d)/i, 'rosa'],
  [/^#(e8735f|e67e22|f39c12)/i, 'coral'], [/^#(b89a63|d4af37|c9a227|daa520)/i, 'dorado'],
  [/^#(1f6193|2c5f8a|2471a3|1a5276)/i, 'azul'], [/^#(6d6d6d|7f8c8d|95a5a6)/i, 'gris'],
  [/^#(27ae60|2e7d32|1e8449)/i, 'verde'], [/^#(f5cba7|f9e79f|fdf2e9)/i, 'beige'],
  [/^#(000)/i, 'negro'], [/^#(fff|faf)/i, 'blanco']
];
// Paletas de los sets del catálogo: el nombre se lee tal como se pensó el
// diseño (fucsia y lavanda, no "amarillo y coral" por aproximar el tono).
const COLOR_POR_HEX = Object.freeze({
  '#2f2f2f': 'negro', '#8c8c8c': 'gris', '#f2a9cf': 'rosa', '#8fd0f5': 'celeste',
  '#f0c4c0': 'rosa', '#8a6e78': 'gris', '#c99a3e': 'dorado', '#7a4a2a': 'cobre',
  '#b76e79': 'rosa', '#8a837f': 'gris', '#1bb3ae': 'turquesa', '#138a6b': 'verde',
  '#d4af37': 'dorado', '#f1d98a': 'champagne', '#8b9e7c': 'verde', '#9a7350': 'bronce',
  '#c2653f': 'terracota', '#d7a49a': 'rosa', '#e7b3bd': 'rosa', '#8e6e60': 'bronce',
  '#6e1f2f': 'vino', '#6b6e3a': 'oliva', '#2f7a5a': 'verde', '#7d9a58': 'oliva',
  '#c4ccda': 'plateado', '#1d3170': 'azul', '#d9b86c': 'dorado', '#6c4fa3': 'púrpura',
  '#7d0f1f': 'vino', '#1f0b10': 'negro', '#d6237a': 'fucsia', '#b79be4': 'lavanda',
  '#eba48d': 'coral', '#b8a6d9': 'lavanda', '#4fd1c5': 'turquesa', '#1a5f8f': 'azul',
  '#8ecdee': 'celeste', '#3c7eae': 'azul', '#d2aa58': 'dorado', '#7a5c2a': 'bronce',
  '#9b1028': 'vino', '#4b1a6e': 'púrpura', '#b3122e': 'rojo', '#c3c8ce': 'plateado',
  '#ff2bd6': 'fucsia', '#19f0ff': 'turquesa', '#f4a259': 'coral', '#8fbfdd': 'celeste'
});
export const nombreDeColor = (hex) => {
  const h = String(hex || '').toLowerCase();
  if (COLOR_POR_HEX[h]) return COLOR_POR_HEX[h];
  for (const [re, nombre] of NOMBRES_COLOR) if (re.test(h)) return nombre;
  // aproximación por tono para hex desconocidos
  const m = h.match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return '';
  const [r, g, b] = [1, 2, 3].map((i) => parseInt(m[i], 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max - min < 0.09) return max > 0.82 ? 'blanco' : max < 0.28 ? 'negro' : 'gris';
  const l = (max + min) / 2;
  const d = max - min;
  const s = d / (1 - Math.abs(2 * l - 1));
  let hDeg = 0;
  if (max === r) hDeg = 60 * (((g - b) / d) % 6);
  else if (max === g) hDeg = 60 * ((b - r) / d + 2);
  else hDeg = 60 * ((r - g) / d + 4);
  if (hDeg < 0) hDeg += 360;
  if (hDeg < 15 || hDeg >= 345) return l < 0.34 ? 'vino' : s < 0.35 ? 'rosa' : 'rojo';
  if (hDeg < 40) return s < 0.3 ? 'beige' : l < 0.38 ? 'terracota' : 'coral';
  if (hDeg < 65) return l < 0.4 ? 'bronce' : 'dorado';
  if (hDeg < 165) return 'verde';
  if (hDeg < 190) return l >= 0.36 ? 'turquesa' : 'verde';
  if (hDeg < 210) return l > 0.65 ? 'celeste' : 'azul';
  if (hDeg < 250) return 'azul';
  if (hDeg < 285) return l > 0.72 ? 'lavanda' : 'púrpura';
  return l > 0.72 ? 'rosa' : s > 0.6 ? 'fucsia' : 'rosa';
};

export const EVENTO_LABELS = { boda: 'Boda', 'xv-anos': 'XV años', bautizo: 'Bautizo', comunion: 'Primera comunión', confirmacion: 'Confirmación', 'baby-shower': 'Baby shower', cumpleanos: 'Cumpleaños', graduacion: 'Graduación' };
const SLUG_EVENTO = { boda: 'boda', 'xv-anos': 'xv-anos', bautizo: 'bautizo', comunion: 'comunion', confirmacion: 'confirmacion', 'baby-shower': 'baby-shower', cumpleanos: 'cumpleanos', graduacion: 'graduacion' };

const slugify = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/**
 * Detecta el evento desde el contenido de la invitación (señales de texto).
 * Se usa SOLO como respaldo cuando el usuario nunca eligió evento.
 */
/** Los temas que un diseño puede tener, con su nombre. Lo elige el administrador o se lee de la demo. */
export const LABELS_DE_TEMA = Object.freeze({
  metamorfosis: 'Mariposas', paris: 'Luces de París', bosque: 'Bosque encantado', vaquera: 'Vaquera', charra: 'Charra',
  estrellada: 'Noche estrellada', invierno: 'Invierno', carnaval: 'Carnaval', tropical: 'Tropical', vinedo: 'Viñedo',
  prisma: 'Prisma', rustico: 'Rústica', acuarela: 'Acuarela', boho: 'Boho', galaxia: 'Galaxia', gatsby: 'Gatsby',
  gotico: 'Gótica', cenicienta: 'Cuento de hadas', cerezos: 'Cerezos en flor', 'bajo-el-mar': 'Bajo el mar',
  aurum: 'Aurum', neon: 'Neón', orbita: 'Órbita', elegancia: 'Elegancia clásica', premium: 'Premium',
  'mariposas-noche': 'Jardín de mariposas'
});
const TEMA_POR_NOMBRE = Object.freeze(Object.fromEntries(Object.entries(LABELS_DE_TEMA).map(([k, v]) => [norm(v), k])));

/** El tema a partir de su nombre o de su clave: "Vaquera", "vaquera" → { key: 'vaquera', label: 'Vaquera' }. Vacío si no se reconoce. */
export function temaDe(texto) {
  const t = String(texto || '').trim();
  if (!t) return null;
  if (LABELS_DE_TEMA[t]) return { key: t, label: LABELS_DE_TEMA[t] };
  const clave = TEMA_POR_NOMBRE[norm(t)];
  return clave ? { key: clave, label: LABELS_DE_TEMA[clave] } : null;
}

export function eventoRealDesdeHtml(html) {
  const texto = sinTags(html).toLowerCase();
  const señalesXV = (texto.match(/mis xv años|quinceañera|chambelanes|mis quince/g) || []).length;
  const señalesBoda = (texto.match(/nuestra boda|our wedding|nuestros padres|los novios|padre del novio|madre de la novia/g) || []).length;
  if (señalesXV > señalesBoda && señalesXV > 0) return 'xv-anos';
  if (señalesBoda > 0) return 'boda';
  return null;
}

// Etiquetas de evento que SÍ son una elección real del usuario (no genéricas)
const esEventoEspecifico = (t) => {
  const n = norm(t).toLowerCase();
  return !!n && !/^(invitaci[oó]n digital|general|invitaci[oó]n|evento)?$/.test(n);
};

/**
 * EXTRAER el perfil de diseño desde el HTML de la invitación.
 * @param {string} html  contenido del .html del histórico
 * @param {object} item  fila del catálogo (filename, title…) para pistas
 */
export function extraerPerfilDiseno(html, item = {}) {
  const perfil = {
    design_id: item.filename || '',
    event: { key: '', label: '', confirmed: false },
    design_name: norm(item.title || '').replace(/ - .*$/, '') || 'Diseño',
    theme: { key: '', label: '', confirmed: false },
    colors: { main: [], confirmed: false },
    style: ['elegante'],
    signature_lines: [],
    voz: [],
    sections_actual: [],
    itinerary_sample: [],
    primary_query: ''
  };

  // 1) Evento: la ELECCIÓN DEL USUARIO manda (la guardada en event_type al
  // generar). El contenido del módulo ("Mis XV años" en un set XV usado para
  // una fiesta) es solo respaldo cuando nunca hubo elección. Los títulos de
  // secciones y taglines se extraen ADAPTADOS al evento para que la página
  // de SEO diga "Mi cumpleaños" y no "Mis XV años" en una invitación de
  // fiesta (regla: las etiquetas siguen al tipo de evento).
  const evElegido = esEventoEspecifico(item.event_type)
    ? (eventoKeyDe(item.event_type) === 'xv' ? 'xv-anos' : eventoKeyDe(item.event_type))
    : null;
  const evHtml = eventoRealDesdeHtml(html);
  perfil.event.key = evElegido || evHtml || SLUG_EVENTO[norm(item.slug || '').split('/')[0]] || 'otro';
  perfil.event.label = EVENTO_LABELS[perfil.event.key] || norm(item.event_type) || 'Invitación digital';
  perfil.event.confirmed = !!evElegido;

  // Adaptar el vocabulario del módulo al evento ANTES de extraer títulos:
  // "Mis XV años" → "Mi cumpleaños", "Padre del Novio" → "Papá de la
  // quinceañera", etc. (bidireccional, mismo sistema de la generación).
  let htmlAdaptado = html;
  // El tema y los colores se leen del archivo completo: al adaptar el
  // vocabulario el documento puede quedar solo con el cuerpo, y los estilos
  // (con los colores del diseño) suelen vivir en la cabecera.
  const htmlOriginal = html;
  try {
    const { document } = parseHTML(/^<!DOCTYPE/i.test(html) || /<html[\s>]/i.test(html) ? html : `<!DOCTYPE html><html><body>${html}</body></html>`);
    const cambios = adaptarVocabularioEvento(document, perfil.event.label);
    if (cambios.length) htmlAdaptado = (document.body ? document.body.innerHTML : html);
  } catch { /* sin adaptación: se extrae tal cual */ }
  html = htmlAdaptado;

  // 2) Tema: PRIMERO por los ids de módulo del rack embebidos en el HTML
  // (sf-<familia>-…: determinista), luego por lenguaje del usuario.
  const conteoFamilias = {};
  for (const m of htmlOriginal.matchAll(/sf-([a-z]+(?:-el-mar)?)-/g)) {
    conteoFamilias[m[1]] = (conteoFamilias[m[1]] || 0) + 1;
  }
  const mejorFamilia = Object.entries(conteoFamilias).sort((a, b) => b[1] - a[1])[0];
  if (mejorFamilia && mejorFamilia[1] >= 2) {
    perfil.theme.key = mejorFamilia[0];
  } else {
    const pistaTema = `${norm(item.title)} ${norm(item.slug)} ${sinTags(htmlOriginal).slice(0, 8000)}`;
    perfil.theme.key = detectarFamiliaTematica(pistaTema) || '';
  }
  perfil.theme.label = perfil.theme.key ? (LABELS_DE_TEMA[perfil.theme.key] || perfil.theme.key) : '';

  // 3) Colores reales: variables CSS del propio diseño
  const hexes = [...htmlOriginal.matchAll(/--(?:primary|secondary|accent|t-l|t-d)[a-z-]*\s*:\s*(#[0-9a-fA-F]{6})/g)].map((m) => m[1]);
  const unicos = [...new Set(hexes)];
  perfil.colors.main = unicos.slice(0, 2).map((hex) => ({ name: nombreDeColor(hex), hex: hex.toLowerCase() }));
  if (!perfil.colors.main.length && /^#[0-9a-f]{6}$/i.test(item.primary_color || '')) {
    perfil.colors.main = [item.primary_color.toLowerCase(), item.secondary_color].filter(Boolean).map((hex) => ({ name: nombreDeColor(hex), hex }));
  }

  // 4) Títulos propios de las secciones (los que el cliente verá)
  const TIPOS = ['portada', 'padres', 'countdown', 'itinerario', 'ubicacion', 'padrinos', 'corte', 'detalles', 'confirmacion', 'galeria', 'vestimenta', 'regalos'];
  const TITULOS_FALLBACK = { portada: 'Portada', padres: 'Mis padres', countdown: 'Cuenta regresiva', itinerario: 'Itinerario', ubicacion: 'Ubicación', padrinos: 'Mis padrinos', corte: 'Corte de honor', detalles: 'Detalles', confirmacion: 'Confirmación', galeria: 'Galería', vestimenta: 'Código de vestimenta', regalos: 'Mesa de regalos' };
  const secs = [...html.matchAll(/<section[^>]*data-gemini-id="([a-z]+)-[^"]*"[^>]*>([\s\S]*?)<\/section>/gi)]
    .map((m) => [m[0], m[1], sinCodigo(m[2])]);
  const vistos = new Set();
  for (const [, tipo, cuerpo] of secs) {
    if (!TIPOS.includes(tipo) || vistos.has(tipo)) continue;
    vistos.add(tipo);
    const h = cuerpo.match(/<h[12][^>]*>([^<]{2,60})<\/h[12]>/i);
    let titulo = h ? norm(h[1]) : '';
    const esTituloValido = (t) => t && !/nombre|falta muy poco|falta poco/i.test(t);
    // portada: el h1 suele ser el NOMBRE del festejado (se descarta); el
    // título real vive en un kicker/subtítulo (p con memory_key portada-* o
    // con etiqueta de evento como "Mis XV años"/"Mi cumpleaños")
    if (!esTituloValido(titulo) && tipo === 'portada') {
      const k = cuerpo.match(/<(?:p|span)[^>]*memory_key="portada-[^"]*"[^>]*>([^<]{2,60})</i);
      if (k) titulo = norm(k[1]);
      if (!esTituloValido(titulo)) {
        const e = cuerpo.match(/<(?:p|span)[^>]*>([^<]{0,40}(?:mis xv años|mi cumpleaños|nuestra boda|mi bautizo|mi baby shower|mi celebraci[oó]n|mis quince)[^<]{0,20})</i);
        if (e) titulo = norm(e[1]).trim();
      }
    }
    perfil.sections_actual.push({ key: tipo, own_title: esTituloValido(titulo) ? titulo : (TITULOS_FALLBACK[tipo] || tipo) });
  }
  if (!perfil.sections_actual.length) perfil.sections_actual = TIPOS.slice(0, 7).map((k) => ({ key: k, own_title: TITULOS_FALLBACK[k] || k }));

  // 5) Taglines de la portada (frases propias del diseño). El cuerpo ya viene
  // sin <script>: una frase del código llegó a salir como "frase del diseño".
  const portada = secs.find((s) => s[1] === 'portada');
  if (portada) {
    // Frases de verdad, no el nombre, la fecha ni la etiqueta del evento; las
    // más largas primero (la frase de bienvenida del diseño suele ser la más larga).
    const frases = [...portada[2].matchAll(/<(?:p|h[1-3]|span|em)[^>]*>([^<]{8,130})</g)]
      .map((m) => norm(m[1]))
      .filter((t) => /[a-záéíóúñ]{3}/i.test(t) && !/^\s*(nombre|title|tu )/i.test(t) && !/\b(?:19|20)\d{2}\b/.test(t) && !esEtiquetaDeEvento(t))
      .sort((a, b) => b.split(' ').length - a.split(' ').length);
    perfil.signature_lines = [...new Set(frases)].filter((t) => !pareceCodigo(t)).slice(0, 3);
  }

  // 6) Itinerario real (primeros 6 hitos)
  const itin = secs.find((s) => s[1] === 'itinerario');
  if (itin) {
    const hitos = [...itin[2].matchAll(/<h[34][^>]*>([^<]{3,50})</g)].map((m) => norm(m[1])).filter((t) => !/itinerario|programa/i.test(t));
    perfil.itinerary_sample = [...new Set(hitos)].slice(0, 6);
  }

  // 6b) Cómo suena la invitación: una frase de las secciones que le hablan al
  // invitado (dedicatoria de los padres, confirmación, detalles). Son palabras
  // propias de cada diseño; la página las cita para mostrar su tono. Solo la
  // primera oración, ni muestras con nombres ni fechas.
  for (const tipo of ['padres', 'padrinos', 'corte', 'detalles', 'confirmacion', 'galeria', 'vestimenta', 'regalos', 'itinerario', 'countdown']) {
    const s = secs.find((x) => x[1] === tipo);
    if (!s) continue;
    const frases = [...new Set([...s[2].matchAll(/<p[^>]*>([^<]{40,200})<\/p>/g)]
      .map((m) => norm(m[1]).split(/(?<=[.!?])\s+/)[0].replace(/^["“]|["”]$/g, '').trim())
      .filter((t) => { const n = t.split(' ').length; return n >= 7 && n <= 28 && !esDeMuestra(t) && !esRelleno(t); }))];
    for (const frase of frases) {
      if (!perfil.voz.includes(frase)) perfil.voz.push(frase);
      if (perfil.voz.length >= 8) break;
    }
    if (perfil.voz.length >= 8) break;
  }

  // 7) Intención de búsqueda primaria (F2): evento + tema — única por página.
  const evLow = eventoEnFrase(perfil.event.label);
  const t = temaEnFrases(perfil);
  perfil.primary_query = t.tipo === 'estilo'
    ? `invitación digital ${t.f} ${evLow}`
    : t.tipo === 'tema'
      ? `invitación digital ${evLow} con ${t.low}`
      : `invitación digital de ${evLow}${listaColores(perfil) ? ` en ${listaColores(perfil)}` : ''}`;
  // El nombre del diseño para las tarjetas: su tema ("Vaquera", "Mariposas") o el estilo del título.
  perfil.design_name = nombreDelDiseno(perfil, item.title);

  return perfil;
}

// ---------------------------------------------------------------------------
// COPY desde el perfil: cada texto de la zona de diseño usa los datos reales
// del diseño (tema, colores, taglines, secciones, itinerario). Dos diseños
// distintos → textos distintos.
// ---------------------------------------------------------------------------
/** Los colores del diseño dentro de una frase: "negro y dorado", "rosa, beige y dorado". */
export const listaColores = (p) => {
  const nombres = (((p && p.colors) || {}).main || []).map((c) => c && c.name).filter(Boolean);
  return nombres.length > 2 ? `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}` : nombres.join(' y ');
};
const fraseColores = (p) => {
  const c = listaColores(p);
  if (!c) return '';
  return ` en ${c}`;
};

// ---------------------------------------------------------------------------
// Cómo se dice el tema dentro de una frase. Los temas que son un ADJETIVO
// ("rústica", "vaquera") se dicen "estilo vaquero", "invitación vaquera":
// "tema de rústica" no se lee. Los demás son un SUSTANTIVO ("mariposas",
// "bosque encantado") y sí llevan "tema de".
// ---------------------------------------------------------------------------
// [masculino, femenino]
const TEMAS_ADJETIVO = {
  rustico: ['rústico', 'rústica'], vaquera: ['vaquero', 'vaquera'], charra: ['charro', 'charra'], gotico: ['gótico', 'gótica'],
  tropical: ['tropical', 'tropical'], boho: ['boho', 'boho'], acuarela: ['acuarela', 'acuarela'], neon: ['neón', 'neón'], gatsby: ['Gatsby', 'Gatsby']
};
// "premium" y "elegancia clásica" no son un tema: no dan nombre al diseño.
export const TEMAS_SIN_NOMBRE = ['premium', 'elegancia'];
/** De quién es la invitación: "para quinceañera", "para los novios". */
const QUIEN_CELEBRA = { 'xv-anos': 'quinceañera', boda: 'los novios' };
const PARA_EVENTO = { 'xv-anos': 'tus XV años', boda: 'tu boda', cumpleanos: 'tu cumpleaños', 'baby-shower': 'tu baby shower', bautizo: 'tu bautizo', graduacion: 'tu graduación', comunion: 'tu primera comunión', confirmacion: 'tu confirmación' };
/** El evento dentro de un título: "para tus XV años", "para tu boda". */
const eventoEnTitulo = (label, key) => PARA_EVENTO[key] || `tu ${String(label || 'evento').toLowerCase()}`;

/**
 * Las formas del tema para las frases de la página. `tipo` es 'estilo'
 * (adjetivo), 'tema' (sustantivo) o '' cuando el diseño no tiene tema.
 */
export function temaEnFrases(p) {
  const key = String((p && p.theme && p.theme.key) || '').trim();
  const label = String((p && p.theme && p.theme.label) || '').trim();
  const base = { tipo: '', key, label, low: '', con: '', de: '', corto: '', conEspiritu: '', inspiradaEn: '', sello: '' };
  if (!key || !label || TEMAS_SIN_NOMBRE.includes(key)) return base;
  const adj = TEMAS_ADJETIVO[key];
  if (adj) {
    return {
      ...base, tipo: 'estilo', m: adj[0], f: adj[1], con: `estilo ${adj[0]}`, de: `estilo ${adj[0]}`,
      conEspiritu: `con espíritu ${adj[0]}`, inspiradaEn: `inspirada en el estilo ${adj[0]}`, sello: `con sello ${adj[0]}`
    };
  }
  const low = label.toLowerCase();
  return {
    ...base, tipo: 'tema', low, con: `con tema de ${low}`, de: `tema de ${low}`, corto: `con ${low}`,
    conEspiritu: `con el aire de ${low}`, inspiradaEn: `inspirada en el tema ${low}`, sello: `con el sello de ${low}`
  };
}
/** El adjetivo del tema tal como acompaña a "invitación": "invitación vaquera". Vacío si el tema es un sustantivo. */
export const adjetivoDelTema = (t) => (t.tipo === 'estilo' ? t.f : '');

/** El nombre corto del diseño para las tarjetas del catálogo: "Vaquera", "Mariposas", "Elegante en dorado". */
export function nombreDelDiseno(p, title = '') {
  const t = temaEnFrases(p);
  if (t.tipo === 'estilo') return cap(t.f);
  if (t.tipo === 'tema') return t.label;
  const colores = listaColores(p);
  // El título del histórico suele ser "XV Años - Elegante": lo de después del guion es el estilo.
  const partes = String(title || '').split(/\s+[-–|]\s+/);
  const propio = partes.length > 1 ? partes.pop().trim() : '';
  if (propio) {
    // Si el título ya nombra uno de los colores ("Boda - Gris"), no se repite: "Gris y dorado".
    const repite = !!colores && colores.toLowerCase().includes(norm(propio).toLowerCase());
    return colores ? (repite ? cap(colores) : `${propio} en ${colores}`) : propio;
  }
  return colores ? `Elegante en ${colores}` : 'Elegante';
};

/** Recorta un título por palabras completas hasta el máximo. */
const recortarTitulo = (texto, max) => {
  let t = String(texto || '').trim();
  while (t.length > max) { const i = t.lastIndexOf(' '); if (i < max * 0.5) break; t = t.slice(0, i); }
  return t;
};
/** Une las partes de una descripción mientras caben y cierra con la acción. */
const armarDescripcion = (partes, max, cierre) => {
  let texto = '';
  for (const parte of partes.filter(Boolean)) {
    const prueba = texto ? `${texto}, ${parte}` : parte;
    if (texto && `${prueba}. ${cierre}`.length > max) break;
    texto = prueba;
  }
  return `${texto}. ${cierre}`;
};

/**
 * Título (pestaña y Google), H1 y descripción, cada uno con su propia frase:
 *  - Título: la búsqueda principal primero ("Invitación Digital Vaquera"), el
 *    evento y el precio si cabe. Hasta 60 caracteres.
 *  - H1: lo que se ve en la página, con el estilo o el tema y los colores.
 *  - Descripción: de quién es la invitación ("para quinceañera"), qué secciones
 *    tiene y al final la acción ("Mira la demo en vivo."). Hasta 155.
 */
export function construirSeoDesdePerfil(p, planes = null) {
  const ev = p.event.label;
  const evLow = eventoEnFrase(ev);
  const t = temaEnFrases(p);
  const colores = listaColores(p);
  const quien = QUIEN_CELEBRA[p.event.key] || '';
  const para = eventoEnTitulo(ev, p.event.key);
  // Dentro de la descripción se nombran las secciones, no los títulos sueltos de la muestra.
  const secciones = listaDeSecciones((p.sections_actual || []).map((s) => s.key).filter((k) => k !== 'portada'), 3) || 'cuenta regresiva, itinerario y mapa';
  const desde = precioDesde(planes || planesPublicos(null));

  const inicio = t.tipo === 'estilo' ? `Invitación Digital ${cap(t.f)} para ${para}` : `Invitación Digital para ${para}`;
  // El título se arma de lo más a lo menos importante: el evento, el tema (o
  // los colores) y el precio. El tema entra entero o no entra —nunca a media
  // frase ("…Cerezos en flor bajo un")—; si no cabe, en su lugar van los
  // colores. El precio solo si cabe entero.
  let title = recortarTitulo(inicio, 60);
  const cabe = (parte) => !!parte && (title + ` ${parte}`).length <= 60;
  const conTema = t.tipo === 'tema' ? `con ${t.label}` : '';
  const conColores = !t.tipo && colores ? `en ${colores}` : '';
  const agregado = [conTema, conColores || (colores ? `en ${colores}` : '')].find(cabe) || '';
  if (agregado) title += ` ${agregado}`;
  if (desde && (title + ` | Desde ${desde}`).length <= 60) title += ` | Desde ${desde}`;

  const h1 = t.tipo === 'estilo'
    ? `Invitación de ${evLow} estilo ${t.m}${colores ? ` en ${colores}` : ''}`
    : t.tipo === 'tema'
      ? `Invitación de ${evLow} ${t.con}${colores ? ` en ${colores}` : ''}`
      : `Invitación digital de ${evLow}${colores ? ` en ${colores}` : ' para tu celebración'}`;

  const metaCustom = String(p.meta_descripcion || '').replace(/\s+/g, ' ').trim();
  // La descripción no repite la frase del H1 (Google pide que se complementen):
  // propone el diseño con otras palabras y nombra las secciones y la demo.
  const propuesta = t.tipo === 'estilo'
    ? `Propuesta con aire ${t.m}`
    : t.tipo === 'tema'
      ? `Propuesta con ${t.label.toLowerCase()}`
      : 'Propuesta';
  const cierre = 'Mira la demo en vivo.';
  let meta = metaCustom ? metaCustom.slice(0, 160) : '';
  if (!meta) {
    const conColores = colores ? ` en ${colores}` : '';
    meta = `¿Buscas un diseño distinto? ${propuesta}${conColores}, con ${secciones}. ${cierre}`;
    if (meta.length > 155) meta = `¿Buscas un diseño distinto? ${propuesta}, con ${secciones}. ${cierre}`;
    if (meta.length > 155) meta = `¿Buscas un diseño distinto? ${propuesta}. ${cierre}`;
  }

  // Lo que busca la gente: el evento y el tema ("invitación digital XV años cuento de hadas").
  // Si el tema no da nombre al diseño, los colores completan la búsqueda.
  const primary_query = `invitación digital ${ev} ${t.tipo === 'estilo' ? t.f : t.tipo === 'tema' ? t.low : colores ? `en ${colores}` : ''}`.replace(/\s+/g, ' ').trim();
  return { title, h1, meta, primary_query };
}

// Nota por sección adaptada al evento (F11) CON variantes por diseño: las
// notas no comparten redacción entre páginas de producto (compuerta F3).
export function notaDeSeccion(tipo, eventoKey, perfil) {
  const boda = eventoKey === 'boda';
  // Quién celebra, dicho como corresponde al evento: una quinceañera no es
  // "el festejado", ni quien cumple años.
  const quien = boda ? 'los novios' : eventoKey === 'xv-anos' ? 'la quinceañera' : '';
  // El evento dentro de la frase ("tu boda", "tus XV años"): las notas de las
  // secciones comunes también dicen de qué celebración hablan.
  const para = PARA_EVENTO[eventoKey] || '';
  const hash = String((perfil && perfil.design_id) || tipo || '').split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  const elegir = (v) => v[hash % v.length];
  const NOTAS = {
    portada: elegir([quien ? `la portada presenta a ${quien} con ${boda ? 'sus nombres' : 'su nombre'}` : 'la portada presenta a quien celebra con su nombre',
      quien ? `${boda ? 'los nombres' : 'el nombre'} de ${quien} abre${boda ? 'n' : ''} la invitación` : 'el nombre de quien celebra abre la invitación',
      boda ? 'sus dos nombres dan la bienvenida' : 'su nombre da la bienvenida']),
    padres: elegir([boda ? 'las dos familias acompañan con su bendición' : `los papás de ${quien || 'quien celebra'} acompañan con su bendición`,
      boda ? 'ambas familias firman la invitación' : 'la bendición de sus papás encabeza el agradecimiento',
      boda ? 'padres de los dos novios, cada uno en su lugar' : 'un espacio para el cariño de sus papás']),
    padrinos: elegir([boda ? 'las parejas de padrinos de la boda' : quien ? `las parejas de padrinos de ${quien}` : 'las parejas de padrinos, cada una con su nombre',
      boda ? 'quienes apadrinan la boda, con su nombre' : 'madrinas y padrinos con su nombre y foto',
      'cada pareja de padrinos con su lugar propio']),
    countdown: elegir([para ? `los días que faltan para ${para} se actualizan solos cada vez que se abre el enlace` : 'los días restantes se actualizan solos cada vez que se abre el enlace',
      'cuenta los días, horas y minutos faltantes en tiempo real',
      'el conteo avanza solo hasta el momento de la celebración']),
    itinerario: (perfil && (perfil.itinerary_sample || []).length)
      ? elegir([`el programa real de la celebración: ${(perfil.itinerary_sample || []).slice(0, 3).join(', ')}`,
        `cada momento con su hora: ${(perfil.itinerary_sample || []).slice(0, 3).join(', ')}`,
        `de ${(perfil.itinerary_sample || [])[0] || 'la bienvenida'} a ${(perfil.itinerary_sample || [])[(perfil.itinerary_sample || []).length - 1] || 'el baile'}, con horas`])
      : 'cada momento de la celebración con su hora',
    ubicacion: elegir([para ? `el lugar de ${para}, con un mapa que se abre con un toque` : 'el lugar con un mapa que se abre con un toque',
      'la dirección con mapa incluido, lista para abrir',
      'donde será la celebración, con su mapa un toque lejos']),
    corte: eventoKey === 'xv-anos'
      ? elegir(['damas y chambelanes rodean a la quinceañera', 'su corte de honor la acompaña toda la noche', 'chambelanes y damas con nombre y foto'])
      : elegir(['amigos especiales acompañan a los novios', 'el corte que acompaña a los novios', 'damas y caballeros junto a los novios']),
    detalles: elegir([para ? `información adicional para los invitados de ${para}` : 'información adicional para tus invitados', 'datos útiles y notas de la celebración', 'lo que tus invitados necesitan saber además']),
    // La invitación no trae formulario: tiene un botón («Confirmar asistencia»)
    // que lleva a responder a la app, donde el anfitrión ve las respuestas.
    confirmacion: elegir([para ? `el botón con el que cada invitado confirma si va a ${para}` : 'el botón para confirmar asistencia de tus invitados', 'un botón con el que cada invitado confirma si va a ir', 'la confirmación de asistencia con un toque']),
    galeria: elegir(['las fotos que elijas con el mismo estilo del diseño', 'tus fotos favoritas en el mismo estilo', 'una galería con tus mejores momentos']),
    vestimenta: elegir(['la etiqueta y los tonos sugeridos para vestir', 'código de vestimenta con tonos sugeridos', 'qué vestir y qué colores reservar']),
    regalos: elegir(['tu mesa de regalos o mensaje especial', 'regalos y dedicatorias en el mismo estilo', 'un rincón para tus regalos'])
  };
  return NOTAS[tipo] || 'una sección pensada para tu celebración';
}

export function construirZonaDeDiseno(p, planes = null) {
  const ev = p.event.label;
  const evLow = eventoEnFrase(ev);
  const t = temaEnFrases(p);
  const colores = listaColores(p);
  const taglines = frasesDelDiseno(p);
  const tagline = taglines[0] || '';
  // Dentro de las frases las secciones se nombran (con artículo o sin él);
  // los títulos propios del diseño ("El Palacio", "Antes de la Medianoche")
  // describen a la muestra y no dicen de qué sección se trata.
  const claves = (p.sections_actual || []).map((s) => s.key);
  const seccionesTodas = claves.map((k) => nombreDeSeccion(k, true));
  const incluye = listaDeSecciones(claves.filter((k) => k !== 'portada'), 4) || 'los momentos de la celebración';
  const tiene = (k) => claves.includes(k);
  const planesRsvp = planesConConfirmacion(Array.isArray(planes) ? planes : []);
  const notaRsvp = tiene('confirmacion') && planesRsvp.length ? ` (${planesConNota(planesRsvp)})` : '';
  const itin = (p.itinerary_sample || []).slice(0, 3).join(', ');
  const itinFull = (p.itinerary_sample || []).slice(0, 6).join(', ');
  // "tu fiesta de XV años" se lee mejor que "tu XV años".
  const tuEvento = esXv(ev) ? 'tu fiesta de XV años' : `tu ${evLow}`;

  // Variantes de scaffold por diseño (deterministas por design_id): dos
  // diseños no comparten ni el esqueleto de sus frases — la zona de diseño
  // queda dominada por datos reales del diseño, no por conectores comunes.
  const hash = [...String(p.design_id || p.design_name || t.label || ev)]
    .reduce((a, c) => ((a * 33) ^ c.charCodeAt(0)) >>> 0, 5381);
  // salt por bloque: cada bloque gira el ciclo de variantes de forma
  // independiente para que dos diseños no compartan esqueleto completo
  let _salto = 0;
  const elegir = (variantes) => variantes[(hash + _salto++) % variantes.length];

  const nombres = p.design_name || t.label || '';
  const selloCon = t.tipo === 'estilo' ? `sello ${t.m}` : t.tipo === 'tema' ? `sello de ${t.low}` : '';
  // Cómo se presenta la invitación en una frase, según su tema.
  const presentacion = t.tipo === 'estilo'
    ? elegir([`invitación digital de ${evLow} estilo ${t.m}`, `invitación ${t.f} de ${evLow}`, `invitación de ${evLow} con estilo ${t.m}`])
    : t.tipo === 'tema'
      ? elegir([`invitación digital de ${evLow} ${t.con}`, `invitación de ${evLow} ${t.corto}`, `invitación de ${evLow} ${t.inspiradaEn}`])
      : `invitación digital de ${evLow}${nombres ? ` ${nombres}` : ''}`;
  // Lo que encuentra quien la abre (segunda frase del resumen). Cada variante
  // cambia el esqueleto para que dos diseños no compartan el mismo texto.
  const presentacionConEsta = `Esta ${presentacion}`;
  const seccionHero = listaDeSecciones(claves.filter((k) => k !== 'portada').slice(0, 4), 4, true) || 'cada dato del evento';
  const loQueEncuentra = elegir([
    `Quien abre la invitación ${nombres} encuentra ${seccionHero} en su celular, sin descargar nada${tiene('confirmacion') ? `, y cada invitado puede confirmar con un toque${notaRsvp}` : ''}.`,
    `Tus invitados abren ${nombres} en el celular y ven la fecha y el lugar${itin ? ', siguen el programa' : ''}${tiene('confirmacion') ? ` y el botón para confirmar${notaRsvp}` : ''}.`,
    `${nombres} se lee completa en el celular, sin descargar nada${tiene('confirmacion') ? `, y cada invitado confirma con un toque${notaRsvp}` : ''}.`,
    `En un enlace que se abre al instante, ${nombres}${itin ? ` incluye el programa (${itin})` : ''}${tiene('confirmacion') ? ` y el botón de confirmación de asistencia${notaRsvp}` : ''}.`,
    `${nombres} abre al instante en cualquier celular${tiene('confirmacion') ? `, con el botón de confirmar asistencia${notaRsvp}` : ''} y ${seccionHero} a la vista.`
  ]);
  const abreHero = elegir([
    `${cap(presentacionConEsta)}${fraseColores(p)} reúne ${incluye} en un solo enlace.`,
    `${cap(presentacionConEsta)}${fraseColores(p)}: ${incluye} en un mismo enlace.`,
    `La ${presentacion}${fraseColores(p)} reúne ${incluye}.`,
    `${cap(presentacionConEsta)}${fraseColores(p)} con ${incluye}.`,
    `${cap(presentacionConEsta)}${fraseColores(p)}; ordena ${incluye} en un solo lugar.`
  ]);

  // Dos frases: qué es y qué encuentran los invitados. El precio no va aquí:
  // la página lo pone aparte, justo debajo del título.
  const hero = `${abreHero} ${loQueEncuentra}`;

  const about1 = t.tipo
    ? elegir([
      `El diseño completo de ${nombres} se apoya en el ${t.de}${fraseColores(p)}: la tipografía, los adornos y el ritmo visual se repiten en cada sección hasta el mapa.`,
      `El diseño completo de ${nombres} lleva el ${selloCon}${fraseColores(p)}: cada sección repite la misma tipografía y los mismos adornos para verse como una sola pieza.`,
      `El diseño completo de ${nombres} sigue ${t.inspiradaEn}${fraseColores(p)}: las letras y las ilustraciones acompañan la celebración de la portada al mapa.`,
      `El diseño completo de ${nombres} va ${t.conEspiritu}${fraseColores(p)}; la tipografía y los adornos se repiten en cada sección para que todo se sienta parte del mismo diseño.`,
      `El diseño completo de ${nombres} está pensado ${t.conEspiritu}${fraseColores(p)}: cada sección retoma la misma tipografía, los mismos adornos y el mismo ánimo visual.`
    ])
    : elegir([
      `El diseño completo de ${nombres} se pensó para leerse claro y elegante en el celular${fraseColores(p)}: tipografía, acentos y ritmo visual acompañan la celebración de la portada al mapa.`,
      `El diseño completo de ${nombres} apuesta por una lectura clara en el celular${fraseColores(p)}: letras limpias, acentos sobrios y un ritmo visual que se mantiene de la portada al mapa.`,
      `El diseño completo de ${nombres} cuida la claridad en pantalla chica${fraseColores(p)}: tipografía legible, acentos medidos y el mismo aire elegante en todas las secciones.`,
      `El diseño completo de ${nombres} se lee sin esfuerzo en el celular${fraseColores(p)}: una tipografía limpia y acentos medidos recorren la invitación de la portada al mapa.`
    ]);

  const sinPortada = claves.filter((k) => k !== 'portada');
  // La lista de secciones gira según el diseño: el mismo dato, en otro orden.
  const rotacion = sinPortada.length ? hash % sinPortada.length : 0;
  const rotadas = [...sinPortada.slice(rotacion), ...sinPortada.slice(0, rotacion)];
  const seccionAbout = listaDeSecciones(rotadas.slice(0, 6), 6, true) || 'la portada, la cuenta regresiva y el itinerario';
  const listaAbout = listaDeSecciones(rotadas.slice(0, 6), 6) || 'portada, cuenta regresiva e itinerario';
  const recorrido = elegir([
    `El recorrido de ${nombres} abre en la portada y sigue por ${seccionAbout}${itinFull ? `, con el programa (${itinFull})` : ''}.`,
    `De la portada al mapa, ${nombres} recorre ${listaAbout}${itinFull ? `; el programa marca ${itinFull}` : ''}.`,
    `${nombres} lleva a tus invitados de la portada a ${listaAbout}${itinFull ? `, con ${itinFull} en el itinerario` : ''}.`,
    `Tras la portada, ${nombres} sigue con ${listaAbout}${itinFull ? `; el itinerario detalla ${itinFull}` : ''}.`,
    `Cada sección de ${nombres} tiene su lugar: portada, ${listaAbout}${itinFull ? ` y un programa con ${itinFull}` : ''}.`
  ]);
  const cierreMapa = elegir([
    `El mapa de ${nombres} se abre con un toque desde el teléfono.`,
    `La ubicación de ${nombres} llega con su mapa listo para abrir.`,
    `Al final, el mapa de ${nombres} se abre en el celular sin buscar direcciones.`,
    `El mapa incluido en ${nombres} lleva a tus invitados directo a la puerta.`,
    `Un toque en la ubicación de ${nombres} abre el mapa del lugar.`
  ]);
  const about2 = `${recorrido} ${cierreMapa}`;

  const porQue = [
    elegir(t.tipo
      ? [
        `El ${t.de} le da a ${tuEvento} una identidad propia en ${nombres}.`,
        `Tus invitados reconocen ${nombres} desde la primera pantalla.`,
        `Cada sección de ${nombres} lleva el ${selloCon}: se reconoce de un vistazo.`,
        `La celebración de ${nombres} se ve ${t.conEspiritu}${fraseColores(p)}.`,
        `El ${t.de} firma ${nombres} de principio a fin.`,
        `${nombres} lleva el ${selloCon} en cada sección y se distingue de inmediato.`,
        `${tuEvento} en ${nombres} tiene una identidad que se recuerda.`
      ]
      : [
        `Todo lo importante de ${tuEvento} cabe en ${nombres}.`,
        `${cap(tuEvento)} en ${nombres} tiene un estilo propio en cada sección.`,
        `${nombres} cuenta ${tuEvento} con un estilo propio.`,
        `La invitación de ${tuEvento} se reconoce por su nombre: ${nombres}.`,
        `${nombres} resume ${tuEvento} en cada pantalla.`,
        `${cap(nombres)} le da un sello propio a ${tuEvento}.`
      ]),
    elegir(colores
      ? [
        `La paleta ${colores} de ${nombres} combina con la decoración y se repite en cada sección.`,
        `${cap(colores)} viste cada sección de ${nombres}, del encabezado al mapa.`,
        `Del encabezado al mapa, ${nombres} dosifica ${colores} sin recargar.`,
        `Los tonos ${colores} dan unidad a ${nombres} de principio a fin.`,
        `${cap(colores)} es el hilo visual de ${nombres}.`
      ]
      : [
        `El estilo visual de ${nombres} se mantiene idéntico de la portada al mapa.`,
        `Cada sección de ${nombres} conserva el mismo aire de diseño, sin costuras.`,
        `La paleta de ${nombres} está dosificada: elegante, nunca recargada.`
      ]),
    elegir(itin
      ? [
        `El programa de ${nombres} (${itin}) ordena la noche y nadie se pierde un momento.`,
        `Tus invitados saben a qué hora empieza ${itin} en ${nombres} sin preguntar.`,
        `Con ${itin} a la vista, la celebración de ${nombres} fluye sola.`,
        `El itinerario de ${nombres} marca ${itin} y cada momento que sigue.`,
        `El orden de ${nombres} queda claro: ${itin}.`
      ]
      : [
        `El itinerario de ${nombres} ordena la celebración de principio a fin.`,
        `Cada momento de ${nombres} tiene su hora y su lugar en la invitación.`,
        `La agenda de ${nombres} queda clara desde el primer toque.`
      ]),
    elegir([
      `${nombres} se reenvía por WhatsApp y abre en cualquier celular.`,
      `Sin apps ni descargas: ${nombres} abre al instante en un enlace.`,
      `Un solo enlace para todos los invitados de ${nombres}.`,
      `Comparte ${nombres} por WhatsApp y se abre al instante.`,
      `${nombres} funciona en cualquier teléfono, sin instalar nada.`,
      `Reenvía ${nombres} con un toque y abre donde sea.`
    ])
  ];

  // Ejemplos de cambios: solo de secciones que este diseño tiene o que se
  // pueden agregar. Nada de música ni de vestimenta si el diseño no las trae.
  const deNombre = ` de ${nombres}`;
  const ejemplos = [
    elegir([
      colores ? `Crea una cuenta regresiva${deNombre} con los tonos ${colores} más marcados.` : `Haz la cuenta regresiva${deNombre} más llamativa con el mismo estilo.`,
      colores ? `Una cuenta regresiva${deNombre} donde el ${colores} brille más.` : `Rediseña la cuenta regresiva${deNombre} con más detalle.`
    ]),
    colores ? `Haz el botón de confirmación${deNombre} en ${colores}.` : `Haz el botón de confirmación${deNombre} más elegante.`,
    elegir(
      t.tipo === 'estilo'
        ? [`Agrega una galería ${t.f} con el mismo diseño.`, `Una galería de fotos estilo ${t.m}.`]
        : t.tipo === 'tema'
          ? [`Agrega una galería ${t.corto}.`, `Una galería que siga el ${t.de}.`]
          : [`Agrega una galería de fotos${deNombre} más grande.`, `Galería de fotos${deNombre} con el mismo diseño.`]
    ),
    ...(tiene('vestimenta')
      ? [elegir([
        colores ? `Cambia el código de vestimenta${deNombre} a otro tono ${colores}.` : `Actualiza el código de vestimenta${deNombre} con otro tono de la paleta.`,
        colores ? `Ajusta la vestimenta${deNombre} a los tonos ${colores}.` : `Renueva el código de vestimenta${deNombre} con este estilo.`
      ])]
      : []),
    colores ? `Agrega la mesa de regalos${deNombre} en ${colores}.` : `Agrega la mesa de regalos${deNombre} con el mismo diseño.`
  ];

  // Lo que dice la foto del héroe (su texto alternativo y los datos para
  // Google): el evento, el nombre del diseño, su tema (si el nombre no lo dice)
  // y sus colores. Siempre igual para el mismo diseño.
  const nombreDiseno = String(p.design_name || nombreDelDiseno(p, '') || t.label || '').trim();
  const conTema = t.con && !(nombreDiseno && nombreDiseno.toLowerCase().includes(t.low)) ? ` ${t.con}` : '';
  // Si el nombre ya dice los colores ("Elegante en gris y dorado"), no se repiten.
  const repiteColores = !!colores && nombreDiseno.toLowerCase().includes(colores.toLowerCase());
  const alt = `Invitación digital de ${evLow} ${nombreDiseno}${conTema}${colores && !repiteColores ? ` en ${colores}` : ''}`.replace(/\s+/g, ' ').trim();

  return { hero, about1, about2, porQue, ejemplos, alt, colores, tema: t.label, ev, evLow, temaTipo: t.tipo, temaFrases: t };
}

/**
 * Slug limpio desde el perfil (F8): /[evento]/invitacion-digital-[tema]-[colores]/
 * sin IDs aleatorios ni palabras repetidas. El tema va como se nombra al diseño
 * ("vaquera", "mariposas") y hasta dos colores: "vaquera-negro-dorado".
 */
export function slugDesdePerfil(p) {
  const ev = SLUG_EVENTO[p.event.key] || 'invitacion';
  const t = temaEnFrases(p);
  const partes = ['invitacion-digital'];
  if (t.tipo === 'estilo') partes.push(slugify(t.f));
  else if (t.tipo === 'tema') {
    const nombre = slugify(t.label).split('-').filter((w) => w && !['de', 'del', 'la', 'las', 'los', 'en'].includes(w)).join('-');
    if (nombre) partes.push(nombre);
  }
  const usados = new Set(partes);
  for (const c of (p.colors.main || []).map((x) => slugify(x.name))) {
    if (c && !usados.has(c) && usados.size < 4) { partes.push(c); usados.add(c); }
  }
  return `${ev}/${partes.join('-')}`;
}

const TEMA_EN = {
  vaquera: 'cowgirl', charra: 'charra', rustico: 'rustic', metamorfosis: 'butterflies', paris: 'paris-lights',
  bosque: 'enchanted-forest', estrellada: 'starry-night', invierno: 'winter', carnaval: 'carnival',
  tropical: 'tropical', vinedo: 'vineyard', prisma: 'prism', acuarela: 'watercolor', boho: 'boho',
  galaxia: 'galaxy', gatsby: 'gatsby', gotico: 'gothic', cenicienta: 'fairytale', cerezos: 'cherry-blossom',
  'bajo-el-mar': 'under-the-sea', aurum: 'aurum', neon: 'neon', orbita: 'orbit',
  'mariposas-noche': 'butterfly-garden'
};
const COLOR_EN = {
  negro: 'black', dorado: 'gold', blanco: 'white', rosa: 'pink', purpura: 'purple', púrpura: 'purple',
  gris: 'gray', azul: 'blue', rojo: 'red', verde: 'green', beige: 'beige', plateado: 'silver',
  champagne: 'champagne', coral: 'coral', amarillo: 'yellow', naranja: 'orange', lavanda: 'lavender',
  celeste: 'sky-blue', turquesa: 'turquoise', fucsia: 'fuchsia', vino: 'wine', marfil: 'ivory',
  marino: 'navy', terracota: 'terracotta', bronce: 'bronze', cobre: 'copper', oliva: 'olive'
};
/** La dirección en inglés del diseño: /<evento-en>/<tema-en>-<evento>-invitation-<colores-en>. */
export function slugEnDesdePerfil(p) {
  const ev = CARPETA_EN[p.event?.key] || 'invitation';
  const t = temaEnFrases(p);
  const tema = t.tipo === 'estilo'
    ? (TEMA_EN[p.theme?.key] || slugify(t.m))
    : t.tipo === 'tema'
      ? (TEMA_EN[p.theme?.key] || slugify(t.label))
      : '';
  const colores = (p.colors?.main || []).map((c) => COLOR_EN[String(c.name || '').toLowerCase()] || slugify(c.name)).filter(Boolean).slice(0, 2);
  const nombreEvento = ev === 'invitation' ? '' : ev;
  const partes = [tema, nombreEvento, 'invitation', ...colores].filter(Boolean);
  return `${ev}/${partes.join('-')}`;
}

// ---------------------------------------------------------------------------
// El perfil vigente de un diseño al mostrar la página. Si el guardado es del
// mismo archivo de demo, se usa tal cual (no se vuelve a extraer). Si la demo
// cambió o nunca se guardó, se extrae del HTML —una vez por contenido, no en
// cada visita— y lo confirmado a mano en el administrador se conserva.
// ---------------------------------------------------------------------------
const _perfiles = new Map();
/** La huella del contenido de una demo: cambia cuando se corrige el archivo. */
export const huellaDeDemo = (html) => createHash('sha1').update(String(html || '')).digest('hex').slice(0, 16);

export function perfilVigente(item = {}, html = '') {
  const guardado = parsear(item.design_profile);
  const huella = huellaDeDemo(html);
  if (perfilAlDia(guardado, huella)) return guardado;
  // Lo que el administrador eligió (evento, título, carpeta de la dirección)
  // también decide lo que se extrae: entra en la clave.
  const clave = [item.filename || '', huella, norm(item.event_type || ''), norm(item.title || ''), String(item.slug || '').split('/')[0]].join(':');
  let crudo = _perfiles.get(clave);
  if (!crudo) {
    crudo = extraerPerfilDiseno(html, item);
    if (_perfiles.size > 300) _perfiles.clear();
    _perfiles.set(clave, crudo);
  }
  // Lo leído se memoiza; lo confirmado en el administrador se aplica cada vez
  // (sobre una copia), así confirma el tema o el nombre de un diseño ya leído.
  const perfil = { ...crudo };
  if (guardado && typeof guardado === 'object') {
    for (const campo of ['event', 'theme', 'colors']) {
      if (guardado[campo] && guardado[campo].confirmed) perfil[campo] = { ...perfil[campo], ...guardado[campo], confirmed: true };
    }
    if (Array.isArray(guardado.signature_lines) && guardado.signature_lines.length && !(perfil.signature_lines || []).length) {
      perfil.signature_lines = guardado.signature_lines;
    }
    // El nombre del diseño confirmado a mano ("Vaquera") no se vuelve a deducir;
    // si no se confirmó, sale del tema (o de los colores) ya con lo confirmado.
    if (guardado.design_name_confirmed && String(guardado.design_name || '').trim()) {
      perfil.design_name = String(guardado.design_name).trim();
      perfil.design_name_confirmed = true;
    } else {
      perfil.design_name = nombreDelDiseno(perfil, item.title);
    }
    if (typeof guardado.meta_descripcion === 'string' && guardado.meta_descripcion.trim()) {
      perfil.meta_descripcion = guardado.meta_descripcion.trim();
    }
  }
  perfil.demo_huella = huella;
  return perfil;
}

// ---------------------------------------------------------------------------
// Avisos antes de publicar: textos de otro evento ("sí, acepto" o "los novios"
// en una invitación de XV años) y menciones de otro diseño ("París" en una
// invitación que no es Luces de París). Solo se lee el texto visible.
// ---------------------------------------------------------------------------
// "Padrinos de velación" y "misa" son propios también de los XV: no cuentan como boda.
const PALABRAS_DE_BODA = /nuestra boda|nuestro matrimonio|los novios|el novio|la novia|s[ií], acepto|padrinos? de (?:anillos|arras|lazo)|\barras\b/g;
const PALABRAS_DE_XV = /mis xv años|mis quince años|mis quince|quinceañera|chambelanes?|quince años|fiesta de quince/g;
const OTROS_DISENOS = [
  { clave: 'paris', re: /par[ií]s/, nombre: 'Luces de París' },
  { clave: 'metamorfosis', re: /mariposas/, nombre: 'Mariposas', salvo: ['mariposas-noche'] },
  { clave: 'mariposas-noche', re: /jard[ií]n de mariposas/, nombre: 'Jardín de mariposas', salvo: ['metamorfosis'] },
  { clave: 'bosque', re: /bosque encantado/, nombre: 'Bosque encantado' },
  { clave: 'estrellada', re: /noche estrellada/, nombre: 'Noche estrellada' },
  { clave: 'cerezos', re: /cerezos/, nombre: 'Cerezos en flor' },
  { clave: 'cenicienta', re: /cuento de hadas|cenicienta/, nombre: 'Cuento de hadas' },
  { clave: 'bajo-el-mar', re: /bajo (?:el|los) mar/, nombre: 'Bajo el mar' },
  { clave: 'gatsby', re: /gatsby/, nombre: 'Gatsby' },
  { clave: 'galaxia', re: /galaxia/, nombre: 'Galaxia' },
  { clave: 'vinedo', re: /vi[ñn]edo/, nombre: 'Viñedo' },
  { clave: 'aurum', re: /aurum/, nombre: 'Aurum' },
  { clave: 'orbita', re: /[óo]rbita/, nombre: 'Órbita' }
];

export function avisosDeDemo(html, perfil) {
  const texto = ` ${sinTags(html).toLowerCase().replace(/\s+/g, ' ')} `;
  const evento = String((perfil && perfil.event && perfil.event.key) || '');
  const tema = String((perfil && perfil.theme && perfil.theme.key) || '');
  const hallar = (re) => [...new Set((texto.match(re) || []).map((s) => s.trim()))];
  const avisos = [];
  // Cualquier evento que no es boda no debe traer textos de boda, y cualquiera
  // que no es XV, textos de XV (un cumpleaños cuya portada dice "Mis XV años").
  const deOtro = (de, palabras) => avisos.push({ tipo: 'evento', palabras, mensaje: `Es una página de ${String((perfil && perfil.event && perfil.event.label) || 'este evento').toLowerCase()} y la demo trae textos de ${de}: ${palabras.map((x) => `«${x}»`).join(', ')}.` });
  if (evento && evento !== 'boda') { const boda = hallar(PALABRAS_DE_BODA); if (boda.length) deOtro('boda', boda); }
  if (evento && evento !== 'xv-anos') { const xv = hallar(PALABRAS_DE_XV); if (xv.length) deOtro('XV años', xv); }
  // La demo se muestra a clientes de habla hispana: una portada en inglés no sirve.
  const ingles = hallar(/our wedding|save the date|the wedding of|\bbride\b|\bgroom\b|dear family and friends|join us (?:to|for) celebrate|we're getting married/gi);
  if (ingles.length) avisos.push({ tipo: 'ingles', palabras: ingles, mensaje: `La demo trae textos en inglés: ${ingles.map((x) => `«${x}»`).join(', ')}.` });
  const otros = OTROS_DISENOS.filter((d) => d.clave !== tema && !(d.salvo || []).includes(tema) && d.re.test(texto)).map((d) => d.nombre);
  if (otros.length) avisos.push({ tipo: 'otro-diseno', disenos: otros, mensaje: `La demo menciona otro diseño: ${otros.map((n) => `«${n}»`).join(', ')}.` });
  return avisos;
}

/** Quién celebra, para las frases que comparten todas las páginas: "los nombres de los novios", "el nombre de la quinceañera". */
const NOMBRE_DE_QUIEN = { boda: 'los nombres de los novios', 'xv-anos': 'el nombre de la quinceañera', cumpleanos: 'el nombre de quien cumple años', 'baby-shower': 'el nombre de la mamá y del bebé', bautizo: 'el nombre del bebé' };
export const nombreDeQuienCelebra = (eventoKey) => NOMBRE_DE_QUIEN[eventoKey] || 'los nombres';

/** Un perfil guardado sirve tal cual si es de esta demo y ya trae todo lo que se lee hoy. */
export const perfilAlDia = (guardado, huella) => !!(guardado && guardado.event && guardado.demo_huella === huella && Array.isArray(guardado.voz));

// Lo que delata una frase de muestra: nombres o datos inventados, fechas, direcciones.
const esDeMuestra = (t) => /\bnombre\b|\bapellido\b|\bcp\b|\d|ubicaci[oó]n del evento|direcci[oó]n/.test(t);
// Frases de relleno del rack que no dicen nada propio del diseño.
const esRelleno = (t) => /^(?:texto gen[eé]rico|texto de ejemplo|indicaci[oó]n breve|informaci[oó]n breve|notas [uú]tiles|notas para disfrutar|datos [uú]tiles para llegar|peque[ñn]as notas|algunas notas|si deseas tener un detalle|queremos preparar|tu presencia har[aá]|tu respuesta nos ayuda)/i.test(t);
// Texto en inglés (la demo se muestra a clientes de habla hispana).
const EN_INGLES = /our wedding|save the date|the wedding of|\bbride\b|\bgroom\b|dear family and friends|join us (?:to|for) celebrate|we're getting married|\b(?:the|and|with|you|your|love|day|night|party|please)\b/;

/**
 * Las frases de la invitación que la página puede citar (hasta cuatro): las de
 * la portada y una de cada sección que le habla al invitado. Dichas con
 * palabras de verdad, sin textos de otro evento, en inglés ni el nombre de
 * otro diseño: un error de la demo no se repite en la página.
 */
export function frasesParaCitar(p) {
  const ev = String((p && p.event && p.event.key) || '');
  const tema = String((p && p.theme && p.theme.key) || '');
  const todas = [...frasesDelDiseno(p), ...((p && p.voz) || [])];
  const buenas = todas.filter((f) => {
    const texto = ` ${norm(f).toLowerCase()} `;
    if ((String(f).match(/[A-Za-zÁÉÍÓÚáéíóúñÑüÜ]+/g) || []).length < 5 || esDeMuestra(norm(f).toLowerCase()) || esRelleno(norm(f))) return false;
    if (EN_INGLES.test(texto)) return false;
    if (ev && ev !== 'boda' && texto.match(PALABRAS_DE_BODA)) return false;
    if (ev && ev !== 'xv-anos' && texto.match(PALABRAS_DE_XV)) return false;
    return !OTROS_DISENOS.some((d) => d.clave !== tema && !(d.salvo || []).includes(tema) && d.re.test(texto));
  });
  return [...new Set(buenas)].slice(0, 6);
}
