/**
 * Contrato de la generación "desde cero" de invitaciones.
 *
 * Este archivo es la fuente única de:
 *  - qué módulos debe generar SIEMPRE una invitación (y cuáles son condicionales),
 *  - qué claves `memory_key` debe exponer cada módulo para que el asistente
 *    pueda llenar los datos sin depender del rack modular,
 *  - cómo se valida el HTML generado antes de devolverlo/guardarlo,
 *  - qué datos de ejemplo (nombres/lugares realistas) se le dan al modelo para
 *    que el historial y las demos queden completas desde el primer momento.
 *
 * No consulta `knowledge_base_modules` ni plantillas del catálogo: el rack
 * modular vive en sus propios archivos y se usa solo para catálogo/admin.
 */
import { parseHTML } from 'linkedom';
import { resolvePack } from './eventKnowledge/index.js';
import { crearContextoNombres } from './demoContent.js';
import { formatDateLong, formatDateShort, formatTime } from './composer/fill.js';

/** Los 10 módulos fijos. `confirmacion` se agrega solo si el plan tiene RSVP. */
export const CANONICAL_MODULES = [
  'portada', 'padres', 'padrinos', 'corte', 'countdown',
  'ubicacion', 'itinerario', 'vestimenta', 'galeria', 'regalos'
];
export const CONDITIONAL_MODULES = ['confirmacion'];

/** Orden en el que se generan/insertan los módulos. */
export const MODULE_ORDER = [...CANONICAL_MODULES, ...CONDITIONAL_MODULES];

export function modulesForGeneration({ hasRsvp = false } = {}) {
  return hasRsvp ? [...CANONICAL_MODULES, 'confirmacion'] : [...CANONICAL_MODULES];
}

/** Etiqueta visible de cada módulo (para prompts y validaciones). */
export const MODULE_LABELS = {
  portada: 'Portada',
  padres: 'Padres / anfitriones',
  padrinos: 'Padrinos / personas especiales',
  corte: 'Corte de honor / acompañantes',
  countdown: 'Cuenta regresiva',
  ubicacion: 'Ubicación y mapa',
  itinerario: 'Itinerario / programa',
  vestimenta: 'Código de vestimenta',
  galeria: 'Galería de fotos',
  regalos: 'Mesa de regalos / sugerencias',
  confirmacion: 'Confirmación de asistencia (informativa, sin formulario)'
};

/** Módulos que no tienen sentido "religiosos" en eventos sociales: se adaptan
 *  las etiquetas visibles, pero las claves internas se conservan para que el
 *  llenado y el editor funcionen igual. */
export function eventFlavor(packId) {
  if (packId === 'quinceanera') return 'xv';
  if (packId === 'boda' || packId.startsWith('boda')) return 'boda';
  if (packId === 'bautizo' || packId === 'comunion' || packId === 'confirmacion') return 'religioso';
  if (packId === 'baby_shower') return 'baby';
  if (packId === 'cumpleanos') return 'cumple';
  return 'social';
}

/** ¿La sección `tipo` tiene datos reales capturados por el usuario?
 *  Las filas repetidas vacías (initialFormData crea filas sugeridas) no cuentan. */
function nonEmpty(v) {
  if (Array.isArray(v)) return v.some((x) => {
    if (x === null || x === undefined) return false;
    if (typeof x === 'object') return Object.entries(x).some(([k, val]) => k !== 'de_honor' && k !== 'en_memoria' && nonEmpty(val));
    return String(x).trim() !== '';
  });
  if (typeof v === 'boolean') return v;
  return String(v ?? '').trim() !== '';
}

/**
 * Secciones que el asistente debe revelar cuando el usuario empieza a llenar
 * datos. `portada`, `countdown` y `galeria` no dependen de un grupo de datos;
 * `galeria` se rige por su checkbox. El resto aparece al escribir en su grupo.
 */
export function moduleHasUserData(type, data = {}, { hasRsvp = false } = {}) {
  switch (type) {
    case 'portada':
      return true;
    case 'countdown':
      return nonEmpty(data.fecha) || nonEmpty(data.hora);
    case 'galeria':
      // La galería es un módulo siempre presente (el asistente ofrece sus
      // espacios de foto desde el inicio).
      return true;
    case 'padres':
      return nonEmpty(data.padres) || nonEmpty(data.padres_novia) || nonEmpty(data.padres_novio);
    case 'padrinos':
      return nonEmpty(data.padrinos);
    case 'corte':
      return nonEmpty(data.damas) || nonEmpty(data.chambelanes);
    case 'ubicacion':
      return nonEmpty(data.ubicaciones);
    case 'itinerario':
      return nonEmpty(data.itinerario);
    case 'vestimenta':
      return nonEmpty(data.codigo_vestimenta) || nonEmpty(data.vestimenta_nota);
    case 'regalos':
      return nonEmpty(data.regalos);
    case 'confirmacion':
      return hasRsvp;
    default:
      return true;
  }
}

/** Fecha/hora de ejemplo determinística (si el cliente no dio fecha al generar). */
function demoDateFor(seed) {
  let h = 2166136261;
  for (const ch of String(seed)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  const n = h >>> 0;
  const year = 2027;
  const month = 3 + (n % 9); // marzo a noviembre
  const day = 1 + ((n >>> 4) % 27); // 1 a 27
  const hour = 17 + ((n >>> 9) % 3); // 17, 18 o 19
  const minute = [0, 30][((n >>> 12) % 2)];
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const hm = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  return { iso, hm, isoFull: `${iso}T${hm}:00` };
}

/**
 * Datos de ejemplo completos y realistas para el prompt (y para el historial).
 * El modelo debe usarlos como contenido demo; nunca debe inventar "Nombre Apellido".
 */
export function buildDemoData({ eventType, seed, editorConfig = {} }) {
  const pack = resolvePack(eventType);
  const flavor = eventFlavor(pack.id);
  const isBoda = pack.honorees === 2;
  const context = crearContextoNombres(seed, isBoda ? 'boda' : 'xv-anos');
  const baseDate = demoDateFor(seed);
  const evIso = /^\d{4}-\d{2}-\d{2}$/.test(String(editorConfig.eventDate || '')) ? editorConfig.eventDate : baseDate.iso;
  const evTime = /^\d{1,2}:\d{2}$/.test(String(editorConfig.eventTime || '')) ? String(editorConfig.eventTime).padStart(5, '0') : baseDate.hm;
  const dateIsoFull = `${evIso}T${evTime}:00`;
  const labels = pack.labels || {};
  const copy = pack.copy || {};

  const festejado = isBoda ? `${context.novia.full} & ${context.novio.full}` : context.festejada.full;
  const parents = isBoda
    ? [
        { rol: 'Padre de la novia', nombre: context.padresNovia.padre.full },
        { rol: 'Madre de la novia', nombre: context.padresNovia.madre.full },
        { rol: 'Padre del novio', nombre: context.padresNovio.padre.full },
        { rol: 'Madre del novio', nombre: context.padresNovio.madre.full }
      ]
    : [
        { rol: 'Papá', nombre: context.padres.padre.full },
        { rol: 'Mamá', nombre: context.padres.madre.full }
      ];

  const rolesPadrinos = flavor === 'boda'
    ? ['Anillos', 'Arras']
    : flavor === 'xv'
      ? ['Velación', 'Anillo']
      : flavor === 'religioso'
        ? ['Bautizo', 'Primera comunión']
        : ['Padrinos de corazón', 'Padrinos de honor'];
  const padrinos = [0, 1].map((i) => ({
    rol: rolesPadrinos[i],
    nombres: `${context.padresNovia.padre.full} & ${context.padresNovia.madre.full}`.replace(
      context.padresNovia.padre.full,
      `${context.padrinosM[i].full}`
    ).replace(context.padresNovia.madre.full, `${context.padrinosF[i].full}`)
  }));

  const damas = [context.damas[0].full, context.damas[1].full, context.damas[2].full];
  const chambelanes = [context.caballeros[0].full, context.caballeros[1].full, context.caballeros[2].full];

  const usesSalon = ['cumple', 'baby', 'social'].includes(flavor);
  const venueName = usesSalon ? context.venues.salon : context.venues.iglesia;
  const venueType = usesSalon ? 'Recepción' : (flavor === 'boda' ? 'Ceremonia religiosa' : 'Misa de acción de gracias');
  const venueAddress = 'Av. de los Jardines 245, Colonia Las Flores, Ciudad de México';
  const venue2Name = context.venues.jardin;

  const itinerario = usesSalon
    ? [
        { hora: evTime, actividad: 'Recepción', descripcion: 'Demos la bienvenida a nuestros invitados' },
        { hora: '18:00', actividad: 'Convivencia', descripcion: 'Música, bocadillos y fotografías' },
        { hora: '19:30', actividad: 'Pastel', descripcion: 'El momento más dulce de la celebración' },
        { hora: '20:30', actividad: 'Baile', descripcion: 'Cerremos la noche celebrando juntos' }
      ]
    : [
        { hora: evTime, actividad: flavor === 'boda' ? 'Ceremonia' : 'Misa de acción de gracias', descripcion: 'Acompáñanos en este momento especial' },
        { hora: '18:30', actividad: 'Recepción', descripcion: 'Coctel de bienvenida en el jardín' },
        { hora: '20:00', actividad: 'Cena', descripcion: 'Cena de gala y brindis' },
        { hora: '21:30', actividad: 'Baile', descripcion: '¡A celebrar toda la noche!' }
      ];

  const titleBase = [festejado, pack.label].filter(Boolean).join(' · ');
  const rsvpDeadline = (() => {
    const d = new Date(`${evIso}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 14);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  })();

  const titles = {
    portadaFrase: labels.portadaFrase || (isBoda ? 'Nos casamos' : '¡Nos vemos pronto!'),
    padres: (copy.padres && copy.padres['padres-titulo']) || (isBoda ? 'Nuestros padres' : (flavor === 'cumple' || flavor === 'baby' ? 'Nuestros anfitriones' : 'Mis papás')),
    padrinos: (copy.padrinos && copy.padrinos['padrinos-titulo']) || (flavor === 'xv' || flavor === 'boda' ? (isBoda ? 'Nuestros padrinos' : 'Mis padrinos') : 'Personas especiales'),
    corte: (copy.corte && (copy.corte['corte-titulo'] || copy.corte['corte-encabezado'])) || (flavor === 'xv' || flavor === 'boda' ? 'Corte de honor' : 'Acompañantes especiales'),
    countdown: (copy.countdown && copy.countdown['countdown-titulo']) || (flavor === 'xv' ? 'Falta muy poco para mis XV' : 'Falta muy poco para el gran día'),
    galeria: (copy.galeria && copy.galeria['galeria-titulo']) || 'Nuestros recuerdos',
    ubicacion: 'Ubicación',
    itinerario: 'Itinerario',
    vestimenta: 'Código de vestimenta',
    regalos: 'Mesa de regalos',
    confirmacion: 'Confirmación de asistencia'
  };

  return {
    packId: pack.id,
    packLabel: pack.label,
    flavor,
    isBoda,
    honorees: pack.honorees,
    seed,
    eventDate: evIso,
    eventTime: evTime,
    eventDateFull: dateIsoFull,
    eventDateLong: formatDateLong(evIso),
    eventTimeLabel: formatTime(evTime),
    title: `${titleBase || 'Invitación'} · Invitación digital`,
    festejado,
    names: {
      single: context.festejada.full,
      p1: isBoda ? context.novia.full : context.festejada.full,
      p2: isBoda ? context.novio.full : '',
      parents,
      padrinos,
      damas,
      chambelanes
    },
    venue: {
      type: venueType,
      name: venueName,
      address: venueAddress,
      secondName: venue2Name,
      mapsQuery: `${venueName}, ${venueAddress}`
    },
    itinerario,
    codeVestimenta: flavor === 'xv' || flavor === 'boda' ? 'Etiqueta / Black tie' : 'Formal',
    vestimentaTexto: 'Te sugerimos vestimenta formal. El color blanco está reservado para la festejada.',
    paletteDefault: ['#8e6e60', '#d7a49a', '#e7b3bd', '#f1d98a'],
    regalos: [
      { tipo: 'Mesa de regalos', detalle: `${context.tienda} · Evento ${context.numeroEvento8}`, enlace: 'https://mesaderegalos.liverpool.com.mx/' },
      { tipo: 'Lluvia de sobres', detalle: 'Sobres en la recepción', enlace: '' }
    ],
    rsvpInfo: labels.rsvpInfo || 'Si estás invitado, recibirás un mensaje con un enlace personal para confirmar tu asistencia.',
    rsvpDeadline,
    rsvpDeadlineLabel: `Confirma antes del ${formatDateShort(rsvpDeadline)}`,
    titles,
    labels
  };
}

/* ============================================================================
 * VALIDACIÓN DEL HTML GENERADO
 * ============================================================================ */

export const FORBIDDEN_PLACEHOLDER_PATTERNS = [
  [/\bNombre(\s+y\s+Nombre)?\s+Apellido\b/i, 'Nombre Apellido'],
  [/\bNombre\s+(Pap[aá]|Mam[aá]|Madrina|Padrino|Novia|Novio)\b/i, 'Nombre de familiar'],
  [/\bNombre\s*(&|y)\s*Nombre\b/i, 'Nombre & Nombre'],
  [/\bNombre del (lugar|sal[oó]n|templo)\b/i, 'Nombre del lugar'],
  [/\bCalle\s+Ejemplo\b|\bAvenida\s+Ejemplo\b|\bAv\.\s+Ejemplo\b/i, 'dirección de ejemplo'],
  [/\bTienda\s+Nombre\b/i, 'Tienda Nombre'],
  [/\bCLABE\s*:?\s*0000/i, 'CLABE de ejemplo'],
  [/\bDD\s+de\s+mes\b/i, 'fecha de ejemplo'],
  [/\bLorem ipsum\b/i, 'Lorem ipsum'],
  [/Ciudad,\s*Estado|C\.\s?P\.\s*0{5}\b/i, 'ciudad/CP de ejemplo'],
  [/\b0{8,}\b/, 'número de ejemplo']
];

const PLACEHOLDER_URL_RE = /wa\.me\/52?10{6,}|mesaderegalos\.com\/ejemplo|example\.(com|org)/i;

const stripHiddenCode = (html) => String(html || '')
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
  .replace(/<!--[\s\S]*?-->/g, ' ')
  .replace(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+/gi, ' ');

const visibleText = (html) => stripHiddenCode(html).replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();

const keysIn = (section) => Array.from(section.querySelectorAll('[memory_key]')).map((el) => el.getAttribute('memory_key') || '').filter(Boolean);

/**
 * Valida el fondo generado con Nano Banana de una sección:
 *  - atributos en la raíz <section> (path/memory_source/memory_type/memory_usage,
 *    data-image-key, data-image-prompt),
 *  - marcador loremflickr en una declaración background del PRIMER <style>
 *    dentro de la sección (es el que resolvePlaceholders sustituye por la
 *    imagen de Nano Banana; el primer <style> es el que lee el resolvedor).
 */
function checkGeneratedBackground(section) {
  const errors = [];
  const path = section.getAttribute('path');
  const source = section.getAttribute('memory_source');
  const memoryType = section.getAttribute('memory_type');
  const usage = section.getAttribute('memory_usage');
  const key = (section.getAttribute('data-image-key') || '').trim();
  const prompt = (section.getAttribute('data-image-prompt') || '').trim();
  if (path !== 'placeholder' || source !== 'generated' || memoryType !== 'background' || usage !== 'protected') {
    errors.push('falta fondo generado Nano Banana en la raíz (path="placeholder" memory_source="generated" memory_type="background" memory_usage="protected")');
  }
  if (!key || !/^[a-z0-9][a-z0-9_-]{1,63}$/i.test(key)) {
    errors.push('falta data-image-key válido para el fondo generado (letras/números/guion, p. ej. "portada-hero")');
  }
  if (prompt.length < 24) {
    errors.push('falta data-image-prompt detallado para el fondo generado (escena, estructura, paleta, luz, sin texto)');
  }
  const firstStyle = section.querySelector('style');
  const css = firstStyle ? firstStyle.textContent || '' : '';
  const bgMarker = /background(?:-image)?\s*:[^;{}]*url\(['"]?https?:\/\/loremflickr\.com\/[^'")\s]+['"]?\)/i;
  if (!firstStyle || !bgMarker.test(css)) {
    errors.push('el primer <style> de la sección debe incluir el marcador de fondo generado: background-image:url(\'https://loremflickr.com/1920/1080/...\')');
  }
  return { errors, key: key && /^[a-z0-9][a-z0-9_-]{1,63}$/i.test(key) ? key.toLowerCase() : '' };
}

/** ¿La sección presenta el patrón de slots que espera el writer de su tipo? */
function checkModuleContract(type, section, allHtml) {
  const keys = keysIn(section);
  const has = (re) => keys.some((k) => re.test(k));
  const count = (re) => keys.filter((k) => re.test(k)).length;
  switch (type) {
    case 'portada': {
      const nameOk = has(/^portada-(nombres?|titulo)$/) || (has(/^portada-novia$/) && has(/^portada-novio$/));
      return {
        errors: [
          ...(nameOk ? [] : ['falta memory_key="portada-nombre" (o portada-novia + portada-novio)']),
          ...(has(/^portada-fecha$/) ? [] : ['falta memory_key="portada-fecha"'])
        ],
        warnings: has(/^portada-(frase|lema|kicker)$/) ? [] : ['sugerencia: agrega memory_key="portada-frase"']
      };
    }
    case 'padres': {
      const names = count(/^padres-(?:[a-z0-9]+-)?(?:nombre|nombres|padre|madre|papa|mama)(?:-[a-z0-9]+)*$/);
      return {
        errors: names >= 2 ? [] : ['faltan slots de nombres de padres (padres-nombre-1, padres-nombre-2...)'],
        warnings: has(/-rol/) ? [] : ['sugerencia: agrega un memory_key terminado en -rol para el parentesco']
      };
    }
    case 'padrinos': {
      const names = count(/^padrinos-(?:\d+-)?(?:nombre|nombres)(?:-[a-z0-9]+)*$/);
      return {
        errors: names >= 2 ? [] : ['faltan slots de padrinos (padrinos-nombre-1, padrinos-nombre-2...)'],
        warnings: has(/-rol/) ? [] : ['sugerencia: agrega memory_key de rol de padrinos (padrinos-rol-1...)']
      };
    }
    case 'corte': {
      const damas = count(/^corte-damas?-\d+$/);
      const chams = count(/^corte-(?:chambelan|chambelanes|caballero|caballeros)-\d+$/);
      const combined = count(/^corte-nombre-\d+$/);
      const cards = count(/^corte-(?:titulo|nombre)-\d+$/);
      const ok = (damas >= 2 && chams >= 2) || combined >= 4 || cards >= 2;
      return {
        errors: ok ? [] : ['faltan slots del corte (corte-damas-1.. y corte-chambelanes-1.., o corte-nombre-1..)'],
        warnings: []
      };
    }
    case 'ubicacion': {
      const ok = has(/^ubicacion-(nombre|salon|lugar)$/) || has(/^ubicacion-titulo$/);
      return {
        errors: ok ? [] : ['falta memory_key="ubicacion-nombre" (o ubicacion-lugar)'],
        warnings: has(/^ubicacion-(direccion|calle)$/) ? [] : ['sugerencia: agrega memory_key="ubicacion-direccion"']
      };
    }
    case 'itinerario': {
      const horas = count(/^itinerario-hora-\d+$/);
      const acts = count(/^itinerario-(evento|momento|titulo|nombre|hito)-\d+$/);
      return {
        errors: (horas >= 2 && acts >= 2) ? [] : ['faltan hitos de itinerario (itinerario-hora-1, itinerario-evento-1...)'],
        warnings: []
      };
    }
    case 'countdown': {
      const target = section.getAttribute('data-countdown-target') || '';
      const units = section.querySelectorAll('[data-countdown-unit]').length;
      return {
        errors: [
          ...(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(target) ? [] : ['falta data-countdown-target="YYYY-MM-DDTHH:MM:SS" en la sección countdown']),
          ...(units >= 4 ? [] : ['faltan las 4 unidades data-countdown-unit (days/hours/minutes/seconds)'])
        ],
        warnings: []
      };
    }
    case 'vestimenta': {
      const ok = has(/^vestimenta-(codigo|texto|nota)$/);
      return {
        errors: ok ? [] : ['falta memory_key="vestimenta-codigo" o "vestimenta-texto"'],
        warnings: []
      };
    }
    case 'regalos': {
      const ok = has(/^regalos-(?:nombre|opcion|op|item)-?\d+(?:-titulo)?$/) || has(/^regalos-titulo-(mesa|sobres|transferencia)$/) || has(/^regalos-(?:link|clabe|dato|texto)$/);
      return {
        errors: ok ? [] : ['faltan slots de regalos (regalos-nombre-1, regalos-detalle-1...)'],
        warnings: []
      };
    }
    case 'galeria': {
      const imgs = Array.from(section.querySelectorAll('img')).filter((img) => {
        const src = img.getAttribute('src') || '';
        return img.getAttribute('data-im-photo-slot') === 'galeria' || /loremflickr|^\/img\/|^data:image\//i.test(src);
      });
      return {
        errors: imgs.length >= 4 ? [] : ['la galería necesita al menos 4 imágenes (data-im-photo-slot="galeria")'],
        warnings: []
      };
    }
    case 'confirmacion': {
      const form = section.querySelector('form');
      const texto = has(/^confirmacion-texto$/);
      return {
        errors: [
          ...(texto ? [] : ['falta memory_key="confirmacion-texto"']),
          ...(form ? ['la sección de confirmación no debe tener <form> (el RSVP usa el enlace personal)'] : [])
        ],
        warnings: []
      };
    }
    default:
      return { errors: [], warnings: [] };
  }
}

/**
 * Valida el HTML generado. Devuelve errores bloqueantes, avisos y la lista de
 * módulos faltantes (para pedir una reparación dirigida).
 */
export function validateInvitationHtml(html, { eventType = '', hasRsvp = false } = {}) {
  const errors = [];
  const warnings = [];
  const text = String(html || '');
  if (!text.trim()) return { ok: false, errors: ['HTML vacío'], warnings, missingModules: [], types: [] };
  if (!/<!DOCTYPE\s+html/i.test(text)) errors.push('falta <!DOCTYPE html>');
  if (!/<html[\s>]/i.test(text) || !/<body[\s>]/i.test(text)) errors.push('el documento no tiene <html> o <body> completo');
  if (!/<\/html>/i.test(text)) errors.push('el documento no cierra </html> (posible respuesta truncada)');

  let document;
  try {
    ({ document } = parseHTML(text));
  } catch (e) {
    return { ok: false, errors: [`HTML inválido: ${e.message}`], warnings, missingModules: [], types: [] };
  }

  const sections = Array.from(document.querySelectorAll('section[data-gemini-id]'));
  const types = [];
  const byType = new Map();
  for (const sec of sections) {
    const gid = sec.getAttribute('data-gemini-id') || '';
    const tipo = gid.split('-')[0].toLowerCase();
    if (!MODULE_ORDER.includes(tipo)) continue;
    if (!byType.has(tipo)) byType.set(tipo, []);
    byType.get(tipo).push(sec);
    if (!types.includes(tipo)) types.push(tipo);
  }

  const expected = modulesForGeneration({ hasRsvp });
  const missingModules = expected.filter((t) => !byType.has(t));
  if (missingModules.length) errors.push(`faltan módulos: ${missingModules.join(', ')}`);

  // Sin RSVP: no debe existir ninguna sección de confirmación.
  if (!hasRsvp) {
    const hayConfirmacion = Array.from(document.querySelectorAll('[data-gemini-id]')).some((el) => {
      const gid = el.getAttribute('data-gemini-id') || '';
      return /^(confirmacion|rsvp)(-|$)/i.test(gid) || /confirmacion/i.test(el.tagName === 'SECTION' ? (el.getAttribute('class') || '') : '');
    });
    if (hayConfirmacion) errors.push('el plan no incluye RSVP pero el HTML contiene una sección de confirmación');
  }

  // Contrato por módulo (solo la primera sección de cada tipo; las copias de
  // ubicación no necesitan revisarse otra vez).
  const generatedImageKeys = new Set();
  for (const type of expected) {
    const sec = byType.get(type)?.[0];
    if (!sec) continue;
    const result = checkModuleContract(type, sec, text);
    errors.push(...result.errors.map((e) => `${type}: ${e}`));
    warnings.push(...result.warnings.map((w) => `${type}: ${w}`));
    const bg = checkGeneratedBackground(sec);
    errors.push(...bg.errors.map((e) => `${type}: ${e}`));
    if (bg.key) generatedImageKeys.add(bg.key);
  }
  if (generatedImageKeys.size > 0 && generatedImageKeys.size < 3) {
    errors.push(`se requieren al menos 3 imágenes generadas distintas con data-image-key (hay ${generatedImageKeys.size}); comparte la misma clave solo entre algunos módulos y crea otras para portada/ceremonia/celebración/detalles/galería`);
  }

  // La invitación es estática/informativa: no debe haber formularios ni campos
  // de captura (el RSVP se confirma con el enlace personal del invitado).
  if (document.querySelector('form')) errors.push('la invitación no debe incluir <form> (la confirmación usa el enlace personal)');
  if (document.querySelector('input, textarea, select')) errors.push('la invitación no debe incluir campos de formulario (input/textarea/select)');

  // IDs duplicados
  const ids = new Map();
  for (const el of document.querySelectorAll('[data-gemini-id]')) {
    const id = el.getAttribute('data-gemini-id') || '';
    if (!id) continue;
    ids.set(id, (ids.get(id) || 0) + 1);
  }
  const dup = [...ids.entries()].filter(([, n]) => n > 1).map(([id]) => id);
  if (dup.length) errors.push(`data-gemini-id repetidos: ${dup.slice(0, 8).join(', ')}${dup.length > 8 ? '…' : ''}`);

  // Scripts inline: sintaxis válida (uno por uno y todos juntos en el mismo
  // ámbito global, como los ejecuta el navegador; así se detectan dos
  // `const`/`let`/`function` con el mismo nombre en secciones distintas).
  const inlineScripts = [];
  for (const sc of Array.from(document.querySelectorAll('script'))) {
    const type = (sc.getAttribute('type') || '').toLowerCase();
    if (sc.getAttribute('src') || type === 'application/json' || type === 'application/ld+json' || type === 'text/plain') continue;
    const code = sc.textContent || '';
    if (!code.trim()) continue;
    inlineScripts.push(code);
    try { new Function(code); }
    catch (e) { errors.push(`script con error de sintaxis: ${e.message}`); break; }
  }
  if (inlineScripts.length > 1) {
    try { new Function(inlineScripts.join('\n;\n')); }
    catch (e) {
      if (!errors.some((err) => /script con error de sintaxis/.test(err))) {
        errors.push(`los scripts de la invitación chocan entre sí (envuelve cada uno en un IIFE): ${e.message}`);
      }
    }
  }

  // Placeholders prohibidos en texto visible y atributos de enlace
  const visible = visibleText(text);
  for (const [re, label] of FORBIDDEN_PLACEHOLDER_PATTERNS) {
    if (re.test(visible)) errors.push(`texto de ejemplo prohibido en la invitación: ${label}`);
  }
  if (!hasRsvp && /(?:confirma(?:r|ci[oó]n)?\s+(?:tu|su|de)\s+asistencia|\brsvp\b)/i.test(visible)) {
    errors.push('el plan no incluye RSVP pero quedó texto de confirmación de asistencia');
  }
  if (/\?lock=\d+/.test(text)) errors.push('quedó una URL con ?lock=N');
  for (const el of Array.from(document.querySelectorAll('a[href], iframe[src]'))) {
    const v = el.getAttribute('href') || el.getAttribute('src') || '';
    if (PLACEHOLDER_URL_RE.test(v)) errors.push(`enlace de ejemplo: ${v.slice(0, 60)}`);
  }

  // Al menos una imagen de portada y fotos en galería (la galería ya se validó arriba).
  const portada = byType.get('portada')?.[0];
  if (portada) {
    const hayFoto = Array.from(portada.querySelectorAll('img')).some((img) => {
      const src = img.getAttribute('src') || '';
      return src || img.getAttribute('data-im-photo-slot');
    });
    if (!hayFoto) warnings.push('portada: no se encontró una fotografía principal');
  }

  return { ok: errors.length === 0, errors, warnings, missingModules, types, sections: byType };
}

/** Extrae el texto visible y los datos de una demo para depurar/registrar. */
export function describeGeneratedInvitation(html) {
  const { document } = parseHTML(html);
  return Array.from(document.querySelectorAll('section[data-gemini-id]')).map((sec) => ({
    id: sec.getAttribute('data-gemini-id') || '',
    type: (sec.getAttribute('data-gemini-id') || '').split('-')[0],
    keys: keysIn(sec).length,
    images: sec.querySelectorAll('img').length
  }));
}

export { visibleText };
