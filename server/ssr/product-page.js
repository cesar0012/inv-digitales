/**
 * ============================================================================
 * PRODUCT PAGE SSR — página de producto del catálogo
 * ============================================================================
 * La página se arma completa en el servidor en cada visita (nada de JS para el
 * contenido) con lo que dice el DISEÑO real:
 *
 *   - Título, H1, descripción y textos de la zona de diseño salen del perfil
 *     del diseño (designProfile.js): dos diseños no comparten sus frases.
 *   - Los planes, sus precios y lo que incluye cada uno salen del ADMIN
 *     (Configuración de Planes → "Precio y datos en la web", sitePlans.js).
 *     Cada plan lleva su enlace de pago; los que envían mensajes de texto
 *     piden el celular y el permiso antes de pagar (mismo aviso del sitio de
 *     precios).
 *   - Las preguntas frecuentes se arman con los datos de los planes: ninguna
 *     respuesta promete algo de un plan que no lo tiene.
 *   - Encabezado, pie, aviso de cookies y medición son el marco común
 *     (brand.js): se agregan al entregar la página, fuera de <main>.
 *   - Diseños parecidos y tipos de evento salen SIEMPRE de la base, nunca se
 *     inventan; si no hay, la sección no se muestra.
 *
 * Marca `<!--dz-->…<!--/dz-->` la zona de diseño: es el texto que la puerta de
 * unicidad (uniqueness.js) compara entre diseños.
 * ============================================================================
 */
import { readFileSync, existsSync, statSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { imagenHero, imagenCompartir, textoDeImagen, limpiarVersiones, imagenesDelDiseno } from './imagenesDiseno.js';
import { asegurarImagenesDeDiseno } from '../screenshotService.js';
import { perfilVigente, construirSeoDesdePerfil, construirZonaDeDiseno, notaDeSeccion, eventoEnFrase, esXv, nombreDelDiseno, frasesParaCitar, nombreDeQuienCelebra, listaColores } from './designProfile.js';
import { planesPublicos, tituloDePlan, lineasDe, precioDesde, planDeIA, dinero, enlaceCalculadora, enlaceDePago, NOTA_MONEDA, PAGO_BASE, COTIZACION_BASE, planesConConfirmacion, planesConNota } from './sitePlans.js';
import { eventoEnIngles, alIngles } from './catalogLang.js';
import { RAIZ_DATOS } from './raizDatos.js';
import { conChrome, datosDeChrome, MARCA, NOMBRE_PLAN_EN, CARPETA_EN, LOGO_URL } from './brand.js';
import { CSS_PUBLICO_URL } from './assets.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_PUBLIC_URL = 'https://generador.invitacionesmodernas.com';

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const parseJson = (raw, fb = null) => {
  if (raw == null) return fb;
  if (typeof raw === 'object') return raw;
  try { return JSON.parse(raw); } catch { return fb; }
};
const stripTags = (html) => String(html || '').replace(/<[^>]*>/g, ' ').replace(/\s{2,}/g, ' ').trim();
const stripDates = (t) => String(t || '')
  .replace(/\s+(para el|el)\s+\d{1,2}\s+de\s+[a-záéíóúñ]+\s+de\s+\d{4}/gi, '')
  .replace(/,?\s+a\s+las?\s+\d{1,2}[:.]\d{2}\s*(hrs?|horas?)?/gi, '')
  .replace(/\s{2,}/g, ' ').trim();

// slug-segmento del evento: "Boda"→"boda", "XV años"→"xv-anos"
const slugify = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
export const eventKeyOf = (item) => {
  const slug = String(item.slug || '');
  if (slug.includes('/')) return slug.split('/')[0];
  return slugify(item.event_type) || 'invitacion';
};
const quitarMarca = (t) => stripDates(String(t || '').replace(/\s*\|\s*(Invitaciones Modernas|Personal[ií]zala)\s*$/i, '').trim());
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** La fecha (año-mes-día) de un instante en el horario de México. */
const fechaMexico = (ms) => {
  const partes = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms));
  const v = (t) => partes.find((p) => p.type === t).value;
  return `${v('year')}-${v('month')}-${v('day')}`;
};

/**
 * Última actualización de un diseño (año-mes-día): la más reciente entre el
 * alta y la última corrección de la demo, en la fecha de México (el servidor
 * guarda las horas en UTC). La usan la página ("Última actualización" y
 * dateModified) y el mapa del sitio (lastmod).
 */
export function ultimaModificacion(item) {
  const aMs = (v) => {
    if (!v) return NaN;
    const s = String(v).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return Date.parse(`${s}T00:00:00Z`);
    return Date.parse(s.includes('T') ? s : `${s.replace(' ', 'T')}Z`);
  };
  const creada = item?.created_at ? aMs(item.created_at) : Date.now();
  let fecha = fechaMexico(Number.isFinite(creada) ? creada : Date.now());
  for (const ms of [aMs(item?.updated_at)]) {
    if (Number.isFinite(ms)) { const d = fechaMexico(ms); if (d > fecha) fecha = d; }
  }
  if (item?.filename) {
    try {
      const d = fechaMexico(statSync(join(RAIZ_DATOS, 'storage', 'historico', item.filename)).mtimeMs);
      if (d > fecha) fecha = d;
    } catch { /* sin archivo: queda la fecha del alta o de actualización */ }
  }
  return fecha;
}

// gradiente SVG como placeholder de imagen de tarjeta
const colorValido = (c) => (/^#[0-9a-f]{6}$/i.test(String(c || '')) ? c : '');
const gradientPlaceholder = (c1, c2) => {
  const a = colorValido(c1) || '#F0E5D9';
  const b = colorValido(c2) || '#A1576A';
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 39 76'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='${a}'/><stop offset='1' stop-color='${b}'/></linearGradient></defs><rect width='39' height='76' fill='url(%23g)'/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27').replace(/%22/g, '"')}`;
};

// ---------------------------------------------------------------------------
// Secciones de la invitación: las que trae el diseño (de su perfil) y las que
// se le pueden agregar. Lo que no trae ni se puede agregar se dice con guion.
// ---------------------------------------------------------------------------
const SECCIONES = {
  portada: 'Portada',
  padres: 'Padres',
  padrinos: 'Padrinos',
  countdown: 'Cuenta regresiva',
  itinerario: 'Itinerario',
  ubicacion: 'Ubicación con mapa',
  confirmacion: 'Confirmación de asistencia',
  galeria: 'Galería de fotos',
  regalos: 'Mesa de regalos',
  vestimenta: 'Código de vestimenta',
  corte: 'Corte de honor',
  detalles: 'Detalles del evento'
};
const AGREGABLES = ['confirmacion', 'galeria', 'regalos', 'corte'];

function clasificarSecciones(html, perfil) {
  const incluidas = (perfil?.sections_actual || []).map((s) => s.key).filter((k) => SECCIONES[k]);
  const tipos = new Set(incluidas);
  // Sin perfil guardado, las secciones se leen del HTML de la invitación.
  if (!tipos.size && html) {
    for (const m of html.matchAll(/<section[^>]*data-gemini-id="([a-z]+)/g)) if (SECCIONES[m[1]]) tipos.add(m[1]);
    for (const m of html.matchAll(/data-gemini-id="([a-z]+)/g)) if (SECCIONES[m[1]]) tipos.add(m[1]);
  }
  const todas = [...tipos];
  const agregables = AGREGABLES.filter((k) => !tipos.has(k));
  const sin = Object.keys(SECCIONES).filter((k) => !tipos.has(k) && !agregables.includes(k));
  return { todas, agregables, sin, tiene: (k) => tipos.has(k) };
}

// Las imágenes propias del diseño (foto del héroe e imagen para compartir)
// viven en imagenesDiseno.js: allí se buscan y allí se generan si faltan.

// ---------------------------------------------------------------------------
// Diseños parecidos (scoring sobre la base, nunca enlaces inventados).
// Puntúan primero los del mismo evento; se agregan colores, tema y etiquetas
// para ordenarlos. Si hay de otro evento con el mismo tema o colores, va uno.
// ---------------------------------------------------------------------------
const tokens = (s) => [...new Set(String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9ñ]+/).filter((t) => t.length > 2 && !['los', 'las', 'con', 'para'].includes(t)))];
function getRelated(db, item, limit = 4) {
  let rows;
  try {
    rows = db.prepare('SELECT filename, title, seo_title, event_type, theme, colors, tags, slug, design_profile, primary_color, secondary_color FROM catalogo WHERE starred = 1 AND slug IS NOT NULL').all();
  } catch { return []; }
  const curEvent = eventKeyOf(item);
  const curTheme = new Set(tokens(item.theme));
  const curColors = new Set(tokens(item.colors));
  const curTags = new Set((parseJson(item.tags, []) || []).map((t) => String(t).toLowerCase().trim()).filter(Boolean));

  const candidatos = rows.filter((r) => r.slug && r.slug !== item.slug).map((r) => {
    const sameEvent = eventKeyOf(r) === curEvent;
    const tema = tokens(r.theme);
    const colores = tokens(r.colors);
    const sharesTheme = tema.some((t) => curTheme.has(t));
    const sharesColor = colores.some((c) => curColors.has(c));
    const sharesTag = (parseJson(r.tags, []) || []).some((t) => curTags.has(String(t).toLowerCase().trim()));
    let score = 0;
    if (sameEvent) score += 2;
    if (sharesTheme) score += 2;
    if (sharesColor) score += 1;
    if (sharesTag) score += 1;
    let label;
    if (sameEvent) label = sharesTheme ? 'Mismo evento y tema' : 'Mismo evento, otro tema';
    else label = sharesTheme ? 'Mismo tema, otro evento' : sharesColor ? 'Mismos colores, otro evento' : 'Otro tipo de evento';
    return { row: r, sameEvent, score, label };
  });

  const orden = (lista) => lista.sort((a, b) => b.score - a.score || String(a.row.created_at || a.row.slug).localeCompare(String(b.row.created_at || b.row.slug)));
  const mismos = orden(candidatos.filter((c) => c.sameEvent));
  const otros = orden(candidatos.filter((c) => !c.sameEvent));
  const escogidos = [];
  // Todos los demás diseños publicados entran (primero los del mismo evento y,
  // si falta, los de otros eventos con más afinidad): ninguna página queda
  // aislada de las otras.
  for (const c of mismos) { if (escogidos.length >= limit - 1) break; escogidos.push(c); }
  for (const c of otros) { if (escogidos.length >= limit) break; escogidos.push(c); }
  for (const c of mismos) { if (escogidos.length >= limit) break; if (!escogidos.includes(c)) escogidos.push(c); }
  return escogidos;
}

/** El nombre corto de un diseño para su tarjeta (aquí y en el listado): el que guarda su perfil o, si no, su título limpio. */
export function nombreDeTarjeta(r) {
  const perfil = parseJson(r.design_profile, null);
  if (perfil && perfil.design_name) return String(perfil.design_name);
  const t = quitarMarca(r.seo_title || r.title || 'Invitación digital').replace(/^Invitaci[oó]n Digital\s+/i, '');
  return cap(t);
}

// ---------------------------------------------------------------------------
// Tipos de evento (solo los que tienen 2 o más diseños publicados)
// ---------------------------------------------------------------------------
const EVENT_LABELS = { boda: 'Invitaciones de boda', 'xv-anos': 'Invitaciones de XV años', cumpleanos: 'Invitaciones de cumpleaños', 'baby-shower': 'Invitaciones de baby shower', bautizo: 'Invitaciones de bautizo', graduacion: 'Invitaciones de graduación', comunion: 'Invitaciones de primera comunión', confirmacion: 'Invitaciones de confirmación' };
const EVENT_LABELS_EN = { boda: 'Wedding invitations', 'xv-anos': 'Quinceañera invitations', cumpleanos: 'Birthday invitations', 'baby-shower': 'Baby Shower invitations', bautizo: 'Baptism invitations', graduacion: 'Graduation invitations', comunion: 'First Communion invitations', confirmacion: 'Confirmation invitations' };
export function getExploreEvents(db, lang = 'es') {
  try {
    const rows = db.prepare('SELECT event_type, slug FROM catalogo WHERE starred = 1 AND slug IS NOT NULL').all();
    const counts = new Map();
    rows.forEach((r) => { const k = eventKeyOf(r); counts.set(k, (counts.get(k) || 0) + 1); });
    return [...counts.entries()].filter(([, n]) => n >= 2).map(([k, n]) => {
      const nombre = rows.find((r) => eventKeyOf(r) === k)?.event_type;
      const label = lang === 'en'
        ? (EVENT_LABELS_EN[k] || `${eventoEnIngles(nombre) || alIngles(nombre) || 'Invitation'} invitations`)
        : (EVENT_LABELS[k] || (nombre ? `Invitaciones de ${eventoEnFrase(nombre)}` : 'Invitaciones'));
      // En inglés la carpeta del evento también va en inglés (/en/catalogo/quinceanera/).
      return { key: k, url: lang === 'en' ? `/en/catalogo/${CARPETA_EN[k] || k}/` : `/catalogo/${k}/`, label, n };
    });
  } catch { return []; }
}

/**
 * La dirección en inglés del mismo diseño (su carpeta y su nombre traducidos
 * si ya los tiene). Acepta "/catalogo/<evento>/<slug>", "/en/catalogo/…",
 * "<evento>/<slug>" o la dirección completa ("https://…/catalogo/…"). Para el
 * listado (sin evento ni diseño) da "/en/catalogo/".
 */
export function rutaEnDe(item, requestPath) {
  let partes = String(requestPath || '').replace(/^https?:\/\/[^/]+/i, '').replace(/^\/+/, '').split('/').filter(Boolean);
  if (partes[0] === 'en') partes = partes.slice(1);
  if (partes[0] === 'catalogo') partes = partes.slice(1);
  const evento = partes[0] || '';
  const resto = partes.slice(1).join('/');
  if (!evento && !resto) return '/en/catalogo/';
  const slugEn = String(item.slug_en || '').split('/').filter(Boolean).pop() || resto;
  return `/en/catalogo/${CARPETA_EN[evento] || evento}/${slugEn}`;
}

// ---------------------------------------------------------------------------
// Preguntas frecuentes: se arman con los datos de los planes y del diseño.
// ---------------------------------------------------------------------------
// Siete preguntas, cortas y armadas con los datos de los planes y del diseño.
// Lo que ya dicen la sección de planes y los paneles de arriba (qué incluye
// cada plan, cómo se piden cambios a la IA) no se repite aquí: dos diseños
// del mismo evento no deben quedar con el mismo texto.
function construirFaqs({ planes, secciones, zona, tuEvento, datos }) {
  const ia = planes.filter((p) => p.aiDesigns > 0);
  const cambios = planes.filter((p) => p.changes > 0);
  const traeConfirmacion = (p) => p.incluye.some((l) => /confirmaci[oó]n de asistencia/i.test(l));
  // Un plan que trae "todo lo del plan anterior" también lo hereda.
  const rsvp = planes.filter((p, i) => traeConfirmacion(p) || (p.incluye.some((l) => /^todo lo del plan anterior/i.test(l)) && planes.slice(0, i).some(traeConfirmacion)));
  const sms = planes.filter((p) => p.sms);
  const wa = planes.find((p) => p.incluye.some((l) => /WhatsApp/.test(l)));
  const lista = (ps) => ps.map((p) => tituloDePlan(p)).join(', ').replace(/, ([^,]*)$/, ' y $1');
  const con = zona.colores ? ` en ${zona.colores}` : '';
  const agregables = secciones.agregables.map((k) => SECCIONES[k].toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' o $1');
  // La invitación no trae formulario de confirmación: lleva un botón que abre
  // la respuesta en la app, y ahí el anfitrión ve quién confirmó.
  const conConfirmacion = secciones.tiene('confirmacion');

  const faqs = [
    planes.length ? { q: `¿Cuánto cuesta una invitación de ${tuEvento} con este diseño?`, a: `Desde ${precioDesde(planes)}, con pago único: ${planes.map((p) => `${tituloDePlan(p)} a ${dinero(p.price)}`).join(', ').replace(/, ([^,]*)$/, ' y $1')}. Eliges el plan, pagas en línea y luego le pones tus datos en el editor. Todos usan este mismo diseño${con}.` } : null,
    { q: '¿Puedo personalizar esta invitación?', a: `Sí. Cambias ${datos ? `${datos.replace(/ y /, ', ')} y textos` : 'nombres, fecha, horarios, lugar, padrinos, fotos y textos'}, y ves el resultado antes de compartirla${ia.length ? `. Con ${lista(ia)} también cambias los colores y las letras: esta invitación viene${con} y puedes ajustarla a tu decoración` : ''}.` },
    { q: '¿Puedo agregar o quitar secciones de este diseño?', a: `Sí. Puedes quitar las que no uses${agregables ? ` y agregar ${agregables}` : ''}, todas con el mismo estilo${cambios.length ? `. Y si solo quieres cambiar una, con ${lista(cambios)} escribes qué quieres y la IA la rediseña sin mover el resto` : ''}.` },
    planes.length ? { q: '¿Cuántas personas puedo invitar?', a: `${planes.map((p) => `${tituloDePlan(p)} incluye ${p.invites} invitaciones${p.blockSize > 0 ? ` y le agregas ${p.blockSize} por ${dinero(p.blockPrice)}` : ''}`).join('; ')}.` } : null,
    rsvp.length
      ? { q: '¿Mis invitados pueden confirmar su asistencia?', a: conConfirmacion
        ? `Este diseño trae el botón de confirmar asistencia: tus invitados lo tocan, responden y tú ves quién confirmó en tu panel. Se activa con ${lista(rsvp)}.`
        : `Este diseño no trae el botón de confirmar asistencia, pero puedes agregarlo; se activa con ${lista(rsvp)}.` }
      : null,
    { q: '¿Cómo comparto la invitación con mis invitados?', a: `Compartes el enlace por WhatsApp o por mensaje con cualquier plan; se abre en el navegador del teléfono, sin descargar nada${sms.length ? `. ${lista(sms)} ${sms.length === 1 ? 'incluye' : 'incluyen'} el envío por SMS` : ''}${wa ? `, y ${tituloDePlan(wa)} también los recordatorios automáticos` : ''}.` },
    { q: '¿Puedo hacer la invitación en inglés?', a: 'Sí. Puedes escribir los textos en español, en inglés o en los dos idiomas para que todos tus invitados entiendan cada detalle.' }
  ];
  return faqs.filter(Boolean);
}

// ---------------------------------------------------------------------------
// Datos estructurados
// ---------------------------------------------------------------------------
function jsonSeguro(obj) { return JSON.stringify(obj).replace(/</g, '\\u003c'); }

const ORG_ID = 'https://invitacionesmodernas.com/#organization';
const SITIO_ID = 'https://digital.invitacionesmodernas.com/#website';
const ENLACES_SOCIALES = ['https://www.facebook.com/invitacionesmodernasusa/', 'https://www.instagram.com/invitacionesmodernasusa/', 'https://www.tiktok.com/@invitacionesmodernasusa', 'https://www.youtube.com/@invitacionesmodernas'];
/** La organización y el sitio web: los mismos datos en todas las páginas del catálogo. */
export function organizacionYSitio(publicUrl) {
  return [
    {
      '@type': 'Organization', '@id': ORG_ID, name: MARCA.nombre, url: 'https://invitacionesmodernas.com/',
      logo: { '@type': 'ImageObject', url: `${publicUrl}${LOGO_URL}`, width: 420, height: 129 },
      image: `${publicUrl}${LOGO_URL}`,
      telephone: '+1-623-208-6099',
      contactPoint: { '@type': 'ContactPoint', telephone: '+1-623-208-6099', contactType: 'customer service', areaServed: 'US', availableLanguage: ['Spanish', 'English'] },
      sameAs: ENLACES_SOCIALES
    },
    {
      '@type': 'WebSite', '@id': SITIO_ID, url: 'https://digital.invitacionesmodernas.com/', name: MARCA.nombre,
      publisher: { '@id': ORG_ID }, inLanguage: ['es-MX', 'en-US']
    }
  ];
}

function buildProductSchema(o) {
  const paginaId = `${o.canonical}#webpage`;
  const grafo = [
    ...organizacionYSitio(o.publicUrl),
    {
      '@type': 'WebPage', '@id': paginaId, url: o.canonical, name: o.title, description: o.metaDesc,
      isPartOf: { '@id': SITIO_ID }, about: { '@id': `${o.canonical}#product` },
      workTranslation: { '@id': `${o.enUrl}#webpage` },
      dateModified: o.dateModified, inLanguage: 'es-MX',
      breadcrumb: { '@id': `${o.canonical}#breadcrumb` }
    },
    {
      '@type': 'BreadcrumbList', '@id': `${o.canonical}#breadcrumb`,
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Inicio', item: 'https://digital.invitacionesmodernas.com/es-us/' },
        { '@type': 'ListItem', position: 2, name: 'Catálogo', item: `${o.publicUrl}/catalogo/` },
        { '@type': 'ListItem', position: 3, name: o.eventoLabel, item: `${o.publicUrl}/catalogo/${o.eventoKey}/` },
        { '@type': 'ListItem', position: 4, name: o.nombre || o.h1, item: o.canonical }
      ]
    }
  ];
  // La imagen del producto: primero la foto de la invitación en el teléfono
  // (si ya se generó) y luego la de compartir.
  if (o.ogImage) {
    grafo.push({ '@type': 'ImageObject', '@id': `${o.canonical}#image`, url: o.ogImage, width: 1200, height: 630, name: o.h1, description: o.heroAlt, inLanguage: 'es-MX', representativeOfPage: true });
    grafo[2].primaryImageOfPage = { '@id': `${o.canonical}#image` };
  }
  const heroUrl = o.heroUrl || o.heroSrc;
  if (heroUrl) {
    grafo.push({ '@type': 'ImageObject', '@id': `${o.canonical}#hero`, contentUrl: heroUrl, width: o.heroAncho || 1170, height: o.heroAlto || 2280, name: o.h1, caption: o.heroAlt, inLanguage: 'es-MX' });
  }
  const imagenes = [heroUrl, o.ogImage].filter(Boolean);
  // Con varios planes hay un rango de precios ("desde"): se declara como tal.
  const precios = o.planes.map((p) => Number(p.price)).filter((n) => Number.isFinite(n) && n >= 0);
  const comun = { priceCurrency: 'USD', url: `${o.canonical}#planes`, availability: 'https://schema.org/InStock', itemCondition: 'https://schema.org/NewCondition' };
  const offers = precios.length > 1
    ? { '@type': 'AggregateOffer', ...comun, lowPrice: Math.min(...precios), highPrice: Math.max(...precios), offerCount: precios.length }
    : o.planes[0] ? { '@type': 'Offer', ...comun, price: o.planes[0].price, sku: o.planes[0].codigo, name: tituloDePlan(o.planes[0]), description: o.planes[0].lema } : undefined;
  grafo.push({
    '@type': 'Product', '@id': `${o.canonical}#product`, name: o.h1, description: o.metaDesc, sku: o.sku || undefined,
    ...(imagenes.length ? { image: imagenes } : {}),
    category: o.eventoLabel, brand: { '@id': ORG_ID }, color: o.colores || undefined,
    offers
  });
  if (o.faqs.length) {
    grafo.push({ '@type': 'FAQPage', '@id': `${o.canonical}#faq`, mainEntity: o.faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) });
  }
  return jsonSeguro({ '@context': 'https://schema.org', '@graph': grafo });
}

// ---------------------------------------------------------------------------
// Renderer principal
// ---------------------------------------------------------------------------
export function renderProductPage(item, ctx = {}) {
  const db = ctx.db;
  const publicUrl = String(ctx.publicUrl || DEFAULT_PUBLIC_URL).replace(/\/+$/, '');
  const requestPath = ctx.requestPath || `/catalogo/${item.slug}`;
  const canonical = `${publicUrl}${requestPath}`;
  const rutaEn = rutaEnDe(item, requestPath);
  const html = ctx.invitationHtml || '';

  const limpiarVacios = (s) => stripDates(s)
    .replace(/invitaci[oó]n digital de invitaci[oó]n digital/gi, 'invitación digital')
    .replace(/\s*\[\]\s*/g, ' ')
    .replace(/\s+en\s+,/gi, ',')
    .replace(/\bcombina\s*,/gi, 'combina')
    .replace(/,\s*,/g, ',')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // El perfil vigente del diseño (el guardado si es de esta misma demo) y lo
  // que se publica: planes del administrador.
  const perfil = perfilVigente(item, html);
  const planes = planesPublicos(db);
  const zona = construirZonaDeDiseno(perfil, planes);
  const seo = construirSeoDesdePerfil(perfil, planes);

  const title = limpiarVacios(seo.title || item.seo_title || item.title || 'Invitación digital');
  const titleCompleto = title.length <= 44 ? `${title} | ${MARCA.nombre}` : title;
  const metaDesc = limpiarVacios(seo.meta || item.meta_description || `Invitación digital de ${eventoEnFrase(item.event_type || 'celebración')}. Personalízala en minutos y compártela por WhatsApp.`);
  const h1Text = limpiarVacios(seo.h1 || item.h1 || item.seo_title || item.title || 'Invitación digital');

  const eventoKey = perfil.event.key || eventKeyOf(item);
  const eventoLabel = perfil.event.label || item.event_type || 'Invitación digital';
  const eventoLow = eventoEnFrase(eventoLabel);
  const tuEvento = esXv(eventoLabel) ? 'tu fiesta de XV años' : `tu ${eventoLow}`;
  const nombreDiseno = perfil.design_name || nombreDelDiseno(perfil, item.title);
  const colores = zona.colores;
  const c1 = colorValido(perfil?.colors?.main?.[0]?.hex) || colorValido(item.primary_color);
  const c2 = colorValido(perfil?.colors?.main?.[1]?.hex) || colorValido(item.secondary_color);

  const secciones = clasificarSecciones(html, perfil);
  const planesRsvp = planesConConfirmacion(planes);
  const notaRsvp = secciones.tiene('confirmacion') && planesRsvp.length ? ` (${planesConNota(planesRsvp)})` : '';
  const disenoId = String(item.filename || perfil.design_id || '').replace(/\.html?$/i, '');
  const propias = (perfil.sections_actual || []).filter((s) => SECCIONES[s.key]);
  const titulosPropios = propias.map((s) => s.own_title);
  // La frase real de la portada del diseño (no un nombre suelto): es texto
  // propio de cada invitación y se muestra como cita.
  const frasesPortada = frasesParaCitar(perfil);
  // El precio va en su propia línea bajo el título: en el párrafo no se repite.
  const heroLimpio = zona.hero.replace(/, desde \$[\d.]+ [A-Z]{3}(?=\.)/g, '').replace(/ cuesta desde \$[\d.]+ [A-Z]{3} y /g, ' ');
  // Lo que se pone en el editor, dicho según el evento y lo que trae el diseño
  // ("los nombres de los novios, fecha, lugar, padrinos y fotos").
  const datosDelEditor = [nombreDeQuienCelebra(eventoKey), 'fecha', secciones.tiene('itinerario') ? 'horarios' : '', 'lugar', secciones.tiene('padrinos') ? 'padrinos' : '', 'fotos'].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' y $1');
  const faqs = construirFaqs({ planes, secciones, zona, tuEvento, datos: datosDelEditor });
  const related = getRelated(db, item);
  const exploreEvents = getExploreEvents(db);

  const planIa = planDeIA(planes);
  const planesIa = planes.filter((p) => p.aiDesigns > 0);
  const desde = precioDesde(planes);
  const conCambios = planes.filter((p) => p.changes > 0);

  const dateModified = ultimaModificacion(item);

  // Imágenes
  const hero = imagenHero(item.filename, publicUrl);
  const ogImage = imagenCompartir(item.slug, publicUrl);
  const heroAlt = zona.alt;
  // Si a este diseño le faltan sus imágenes (o su demo cambió), se generan en
  // segundo plano: esta visita se sirve con lo que hay y la siguiente ya las trae.
  if (item.starred && item.slug && item.filename) {
    asegurarImagenesDeDiseno({
      filename: item.filename, slug: item.slug, texto: textoDeImagen(item, perfil),
      rutaHtml: join(RAIZ_DATOS, 'storage', 'historico', item.filename)
    }).then((r) => { if (r) limpiarVersiones(); });
  }
  // Sin dominio: la invitación de ejemplo sale del mismo sitio que esta página.
  const demoUrl = `/preview/${item.filename}`;
  const demoTitulo = `Invitación de ejemplo: ${nombreDiseno}`;

  // ---- bloques ------------------------------------------------------------
  const chips = [`<li><b>Evento:</b> ${esc(eventoLabel)}</li>`, zona.tema ? `<li><b>Tema:</b> ${esc(zona.tema.toLowerCase())}</li>` : '', colores ? `<li><b>Colores:</b> ${esc(colores)}</li>` : '', propias.length ? `<li><b>Secciones:</b> ${propias.length}</li>` : ''].filter(Boolean).join('\n        ');

  const datosRapidos = [
    ['Tipo de evento', esc(eventoLabel)],
    zona.tema ? ['Tema', esc(zona.tema.toLowerCase())] : null,
    colores ? ['Colores', esc(colores)] : null,
    titulosPropios.length ? ['Secciones', esc(titulosPropios.slice(0, 6).join(', ') + (titulosPropios.length > 6 ? ` y ${titulosPropios.length - 6} más` : ''))] : null,
    (perfil.itinerary_sample || []).length ? ['Programa de la muestra', esc(perfil.itinerary_sample.slice(0, 6).join(', '))] : null,
    ['Confirmación de asistencia', secciones.tiene('confirmacion') ? `Incluida en este diseño${notaRsvp}` : `Se puede agregar${notaRsvp}`],
    desde ? ['Precio', `Desde ${esc(desde)} · pago único`] : null
  ].filter(Boolean).map(([t, d]) => `<div><dt>${t}</dt><dd>${d}</dd></div>`).join('\n        ');

  const incluidasHtml = propias.length
    ? propias.map((s) => `<li class="is-included"><span class="ico" aria-hidden="true">✓</span><span>${esc(s.own_title)}<small>${esc(notaDeSeccion(s.key, eventoKey, perfil))}${s.key === 'confirmacion' && notaRsvp ? ` ${esc(notaRsvp.trim())}` : ''}</small></span></li>`).join('\n          ')
    : secciones.todas.map((k) => `<li class="is-included"><span class="ico" aria-hidden="true">✓</span><span>${esc(SECCIONES[k])}</span></li>`).join('\n          ');
  const agregablesHtml = secciones.agregables.map((k) => `<li class="is-available"><span class="ico" aria-hidden="true">＋</span><span>${esc(SECCIONES[k])}<small>${esc(notaDeSeccion(k, eventoKey, perfil))}</small></span></li>`).join('\n          ');
  const sinHtml = secciones.sin.map((k) => `<li class="is-not-included"><span class="ico" aria-hidden="true">—</span><span>${esc(SECCIONES[k])}</span></li>`).join('\n          ');

  const planesHtml = planes.map((p) => {
    const lineas = lineasDe(p);
    const titulo = tituloDePlan(p);
    const attrs = `data-slot="plans.${p.codigo}.url" data-im-cta="plan_${p.codigo}" data-im-loc="plans"`;
    const boton = p.sms
      ? `<a class="btn ${p.destacado ? 'btn-primary' : 'btn-ghost'}" href="${esc(enlaceCalculadora('es'))}" ${attrs} data-im-sms="${esc(p.codigo)}">Elegir ${esc(titulo)}</a>`
      : `<a class="btn ${p.destacado ? 'btn-primary' : 'btn-ghost'}" href="${esc(enlaceDePago(p, p.invites, '', 'es', disenoId))}" ${attrs} data-im-checkout="${esc(p.codigo)}">Elegir ${esc(titulo)}</a>`;
    return `
        <article class="plan${p.destacado ? ' is-featured' : ''}" aria-labelledby="plan-${esc(p.codigo)}">
          ${p.badge ? `<span class="badge">${esc(p.badge)}</span>` : ''}
          <h3 id="plan-${esc(p.codigo)}">${esc(titulo)}</h3>
          <p class="plan-lema">${esc(p.lema)}</p>
          <p class="price">${esc(dinero(p.price))}<small> · pago único</small></p>
          <ul class="ticks">
            ${lineas.incluye.map((l) => `<li>${esc(l)}</li>`).join('\n            ')}
          </ul>
          ${lineas.noIncluye.length ? `<ul class="tachos">
            ${lineas.noIncluye.map((l) => `<li>${esc(l)}</li>`).join('\n            ')}
          </ul>` : ''}
          ${lineas.nota ? `<p class="plan-nota">${esc(lineas.nota)}</p>` : ''}
          ${boton}
        </article>`;
  }).join('\n');

  const ejemplo = zona.ejemplos[0] || '';
  const cambiosTxt = conCambios.map((p) => `${p.changes} cambios con ${tituloDePlan(p)}`).join(' y ');
  const planesIaTxt = planesIa.map((p) => `${tituloDePlan(p)} (${p.aiDesigns} ${p.aiDesigns === 1 ? 'diseño nuevo' : 'diseños nuevos'} con IA)`).join(' o ');

  // Cada tarjeta dice en qué se diferencia ese diseño del de esta página,
  // con datos reales de los dos (colores y secciones que uno trae y el otro no).
  const clavesPropias = new Set(propias.map((s) => s.key));
  const relatedHtml = related.map((c) => {
    const r = c.row;
    const pr = parseJson(r.design_profile, null) || {};
    const h = imagenHero(r.filename, publicUrl);
    const img = h ? (h.src800 || h.src) : (imagenCompartir(r.slug, publicUrl) || gradientPlaceholder(r.primary_color, r.secondary_color));
    // Si a un diseño parecido todavía no le hicieron su foto, se pide aquí:
    // la tarjeta sale ahora con lo que hay y con la foto en la siguiente visita.
    if (!h) imagenesDelDiseno(r, { perfil: pr });
    const nombre = nombreDeTarjeta(r);
    const coloresR = listaColores(pr);
    const clavesR = new Set((pr.sections_actual || []).map((s) => s.key));
    const trae = [...clavesR].filter((k) => k !== 'confirmacion' && !clavesPropias.has(k) && SECCIONES[k]).map((k) => SECCIONES[k].toLowerCase()).slice(0, 2);
    const sinR = [...clavesPropias].filter((k) => k !== 'confirmacion' && !clavesR.has(k) && SECCIONES[k]).map((k) => SECCIONES[k].toLowerCase()).slice(0, 2);
    // Si el nombre de la tarjeta ya dice sus colores ("Gris y dorado"), no se repiten.
    const diferencia = [coloresR && !nombre.toLowerCase().includes(coloresR.toLowerCase()) ? `En ${coloresR}` : '', trae.length ? `trae ${trae.join(' y ')}` : '', sinR.length ? `sin ${sinR.join(' ni ')}` : ''].filter(Boolean).join(' · ');
    const href = `/catalogo/${r.slug}`;
    return `
        <article class="card">
          <a class="card-link" href="${esc(href)}" data-im-tarjeta>
            <img src="${esc(img)}"${h && h.src800 ? ` srcset="${esc(h.src800)} 780w, ${esc(h.src)} 1170w" sizes="(max-width: 879px) 31vw, 220px"` : ''} alt="${esc(nombre)}: ${esc(eventoEnFrase(r.event_type))}" width="${h ? h.ancho : 390}" height="${h ? h.alto : 760}" loading="lazy" decoding="async">
            <div class="card-body">
              <p class="rel">${esc(c.label)}</p>
              <h3>${esc(nombre)}</h3>
${diferencia ? `              <p class="card-dif"><!--dz-->${esc(diferencia)}<!--/dz--></p>` : ''}
            </div>
          </a>
        </article>`;
  }).join('\n');

  const exploreHtml = exploreEvents.length
    ? `<section class="sec-tipos" aria-labelledby="tipos">
      <div class="wrap">
        <h2 id="tipos">Invitaciones digitales por tipo de evento</h2>
        <div class="rule"></div>
        <ul class="pills" data-slot="explore.events[]">${exploreEvents.map((e) => `
          <li><a href="${esc(e.url)}">${esc(e.label)}</a></li>`).join('')}
        </ul>
      </div>
    </section>`
    : '';

  const faqHtml = faqs.map((f) => `
          <details data-im-faq="${esc(f.q)}"><summary><h3>${esc(f.q)}</h3></summary><p>${esc(f.a)}</p></details>`).join('\n');

  const jsonLd = buildProductSchema({
    title, h1: h1Text, metaDesc, canonical, publicUrl, enUrl: `${publicUrl}${rutaEn}`, ogImage, heroSrc: hero ? hero.src : '', heroUrl: hero ? hero.url : '', heroAlt,
    nombre: nombreDiseno,
    heroAncho: hero ? hero.ancho : 0, heroAlto: hero ? hero.alto : 0,
    sku: String(perfil.design_id || item.filename || item.id || '').replace(/\.html?$/i, ''),
    faqs, planes, dateModified, eventoLabel, eventoKey, colores
  });

  const datos = {
    pagina: 'producto', id: item.slug, nombre: nombreDiseno, evento: eventoLabel,
    precio: planes.length ? planes[0].price : null, desde,
    pago: PAGO_BASE, cotizacion: COTIZACION_BASE, diseno: disenoId,
    planes: Object.fromEntries(planes.map((p) => [p.codigo, {
      nombre: tituloDePlan(p), nombreEn: NOMBRE_PLAN_EN[p.codigo] || p.name, precio: p.price,
      invita: p.invites, bloque: p.blockSize, bloquePrecio: p.blockPrice, sms: p.sms
    }]))
  };

  // Los botones y enlaces van siempre en el rosa de la marca (así lo decide la
  // hoja de estilos): un diseño en blanco haría invisibles sus propios botones.
  // La foto se pide con urgencia solo en escritorio, donde se ve al abrir la
  // página. En el celular queda abajo de la primera pantalla: pedirla antes
  // solo le quita conexión a lo que sí se ve primero (tipos de letra y logotipo).
  const preloadHero = hero ? `  <link rel="preload" as="image" type="image/webp" href="${esc(hero.src)}"${hero.src800 ? ` imagesrcset="${esc(hero.src)} 1170w, ${esc(hero.src800)} 780w" imagesizes="(min-width: 880px) 330px, 74vw"` : ''} fetchpriority="high">\n` : '';
  const imagenHeroHtml = hero
    ? `<img src="${esc(hero.src)}"${hero.src800 ? ` srcset="${esc(hero.src)} 1170w, ${esc(hero.src800)} 780w" sizes="(min-width: 880px) 330px, 74vw"` : ''} width="${hero.ancho}" height="${hero.alto}" alt="${esc(heroAlt)}" fetchpriority="high" decoding="async">`
    : `<img src="${esc(gradientPlaceholder(c1, c2))}" width="390" height="760" alt="" decoding="async">`;

  const html2 = `<!DOCTYPE html>
<html lang="es-MX">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title data-slot="seo.title">${esc(titleCompleto)}</title>
  <meta name="description" content="${esc(metaDesc)}" data-slot="seo.meta_description">
  <link rel="canonical" href="${esc(canonical)}" data-slot="page.canonical_url">
  <meta name="robots" content="index, follow, max-image-preview:large">
  <link rel="alternate" hreflang="es-MX" href="${esc(canonical)}">
  <link rel="alternate" hreflang="en-US" href="${esc(`${publicUrl}${rutaEn}`)}">
  <link rel="alternate" hreflang="x-default" href="${esc(canonical)}">
  <link rel="icon" href="/favicon.ico" sizes="48x48">
  <link rel="icon" type="image/png" href="/icon-192.png" sizes="192x192">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  <meta name="theme-color" content="${esc(c1 || '#A1576A')}">
  <meta property="og:type" content="product">
  <meta property="og:site_name" content="${esc(MARCA.nombre)}">
  <meta property="og:locale" content="es_MX">
  <meta property="og:locale:alternate" content="en_US">
  <meta property="og:url" content="${esc(canonical)}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(metaDesc)}">
${ogImage ? `  <meta property="og:image" content="${esc(ogImage)}">
  <meta property="og:image:secure_url" content="${esc(ogImage)}">
  <meta property="og:image:type" content="image/jpeg">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${esc(heroAlt)}">
` : ''}  <meta property="product:price:amount" content="${planes.length ? planes[0].price : ''}">
  <meta property="product:price:currency" content="USD">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(metaDesc)}">
${ogImage ? `  <meta name="twitter:image" content="${esc(ogImage)}">
  <meta name="twitter:image:alt" content="${esc(heroAlt)}">
` : ''}${preloadHero}  <link rel="stylesheet" href="${CSS_PUBLICO_URL}">
  <script type="application/ld+json">${jsonLd}</script>
  <!--im:chrome:head--><!--/im:chrome:head-->
</head>
<body data-im-pagina="producto">
  <a class="skip" href="#contenido">Saltar al contenido</a>
  <!--im:chrome:encabezado--><!--/im:chrome:encabezado-->
  <nav class="crumbs" aria-label="Migas de pan"><div class="wrap"><ol>
    <li><a href="https://digital.invitacionesmodernas.com/es-us/">Inicio</a></li>
    <li><a href="/catalogo/" data-slot="taxonomy.event.url">Catálogo</a></li>
    <li><a href="/catalogo/${esc(eventoKey)}/" data-slot="taxonomy.event.label">${esc(eventoLabel)}</a></li>
    <li aria-current="page" data-im-nombre>${esc(nombreDiseno)}</li>
  </ol></div></nav>
  <main id="contenido">
    <section class="hero" aria-labelledby="titulo" data-im-hero>
      <div class="wrap hero-grid">
        <div class="hero-texto">
          <p class="eyebrow">Invitaciones de ${esc(eventoLabel)}</p>
          <h1 id="titulo" data-slot="copy.h1">${esc(h1Text)}</h1>
          ${desde ? `<p class="hero-precio">Desde <strong>${esc(desde)}</strong> · pago único</p>` : ''}
          <p class="lead" data-slot="copy.hero_summary"><!--dz-->${esc(heroLimpio)}<!--/dz--></p>
          <div class="cta-row">
            <a class="btn btn-primary" href="#planes" data-im-cta="view_plans" data-im-loc="hero">Ver planes y precios</a>
            <a class="btn btn-ghost" href="${esc(demoUrl)}" target="_blank" rel="noopener" data-im-cta="demo_fullscreen" data-im-loc="hero">Ver la invitación en vivo</a>
          </div>
          <ul class="chips">
        ${chips}
          </ul>
        </div>
        <div class="hero-media">
          <div class="hero-phone">
            <div class="hero-pantalla" data-im-demo-marco>
              <a href="${esc(demoUrl)}" target="_blank" rel="noopener" data-im-demo data-im-src="${esc(demoUrl)}" data-im-cta="open_demo" data-im-loc="hero" data-im-titulo="${esc(demoTitulo)}" aria-label="${esc(demoTitulo)}">${imagenHeroHtml}</a>
            </div>
          </div>
          <p class="hero-pie">La invitación de ejemplo: tócala para verla moverse</p>
        </div>
      </div>
    </section>

    <section class="alt sec-datos" aria-label="Datos rápidos">
      <div class="wrap">
        <dl class="facts">
        ${datosRapidos}
        </dl>
      </div>
    </section>

    <section id="diseno" aria-labelledby="s-diseno">
      <div class="wrap split">
        <div>
          <h2 id="s-diseno">La invitación ${esc(nombreDiseno)}, pensada para ${esc(tuEvento)}</h2>
${frasesPortada.length ? `          <blockquote class="frase-diseno"><!--dz-->${frasesPortada.map((f) => `<p>“${esc(f)}”</p>`).join('')}<!--/dz--><footer>Lo que dice la invitación de ejemplo</footer></blockquote>` : ''}
          <div class="prosa" data-slot="copy.about_html"><!--dz--><p>${esc(zona.about1)}</p><p>${esc(zona.about2)}</p><!--/dz--></div>
        </div>
        <div>
          <h3 class="sub-porque">Por qué funciona para ${esc(tuEvento)}</h3>
          <ul class="ticks ticks--zona" data-slot="copy.fit_points"><!--dz-->${zona.porQue.map((x) => `<li>${esc(x)}</li>`).join('')}<!--/dz--></ul>
        </div>
      </div>
    </section>

    <section class="alt" id="secciones" aria-labelledby="s-secciones">
      <div class="wrap">
        <h2 id="s-secciones">Secciones que ya trae la invitación ${esc(nombreDiseno)}</h2>
        <div class="rule"></div>
        <ul class="status" data-slot="modules.included[]">
          ${incluidasHtml}
        </ul>
        ${agregablesHtml ? `<h3 class="sub-secciones" data-slot="modules.available[]">Secciones que puedes agregar a este diseño</h3>
        <ul class="status">
          ${agregablesHtml}
        </ul>` : ''}
        ${sinHtml ? `<details class="sin-secciones" data-im-plegable><summary><h3>Secciones que este diseño no trae</h3></summary>
        <ul class="status">
          ${sinHtml}
        </ul></details>` : ''}
      </div>
    </section>

    <section id="planes" class="sec-planes" aria-labelledby="s-planes">
      <div class="wrap">
        <p class="eyebrow" data-slot="plans[]">Planes para tu invitación de ${esc(eventoLow)}</p>
        <h2 id="s-planes">Planes y precios de esta invitación de ${esc(eventoLow)}</h2>
        <p class="lead">Todos usan este diseño${colores ? ` en ${esc(colores)}` : ''}. Pagas una sola vez y la invitación es tuya.</p>
        <div class="plans">
${planesHtml}
        </div>
        <p class="nota-moneda">${esc(NOTA_MONEDA)}</p>
      </div>
    </section>

    <section class="alt" id="personalizar">
      <div class="wrap">
        <details class="plegable" data-im-plegable open>
          <summary><h2>Cómo personalizar tu invitación</h2></summary>
          <div class="plegable-cuerpo">
            <ol class="steps">
              <li><strong>Elige tu plan y paga.</strong> <small>Una sola vez.</small></li>
              <li><strong>Pon tus datos.</strong> <small>Abres este diseño en el editor: ${esc(datosDelEditor)}.</small></li>
              <li><strong>Pide cambios a la IA.</strong> <small>${conCambios.length ? `${esc(cambiosTxt)} por diseño.` : 'Según el plan, ajustas secciones con IA.'}</small></li>
              <li><strong>Comparte el enlace.</strong> <small>Por WhatsApp o por mensaje.</small></li>
            </ol>
            <a class="btn btn-primary" href="#planes" data-slot="urls.customize" data-im-cta="customize" data-im-loc="how_to_customize">Empezar con este diseño</a>
          </div>
        </details>
      </div>
    </section>

    <section class="alt sec-cambios" aria-labelledby="s-cambios">
      <div class="wrap dos">
        <details class="acordeon" data-im-plegable>
          <summary><span class="num" aria-hidden="true">1</span><span class="acordeon-titulo"><span class="eyebrow">Cambios con IA</span><h2 id="s-cambios">Cambia una sola sección con IA y deja el resto igual</h2></span></summary>
          <div class="acordeon-cuerpo">
            <p>${conCambios.length ? `Pides ${esc(cambiosTxt)}: escribes lo que quieres y la IA rediseña solo esa sección de tu invitación de ${esc(eventoLow)}, sin tocar las demás.` : 'Elige un plan con cambios de sección para pedirle a la IA que rediseñe solo una parte de tu invitación.'}</p>
            <p class="group-label">Pídele por ejemplo</p>
            <ul class="requests" data-slot="copy.iteration_examples[]"><!--dz-->${zona.ejemplos.map((e) => `<li>${esc(String(e).replace(/^[“"]|["”]$/g, ''))}</li>`).join('')}<!--/dz--></ul>
            <a class="btn btn-primary" href="#planes" data-slot="urls.request_section_change" data-im-cta="request_section_change" data-im-loc="change_one_section">Ver planes con cambios</a>
          </div>
        </details>
${planIa ? `        <details class="acordeon" data-im-plegable>
          <summary><span class="num" aria-hidden="true">2</span><span class="acordeon-titulo"><span class="eyebrow">Crea con IA</span><h2>Crea una invitación nueva con IA</h2></span></summary>
          <div class="acordeon-cuerpo">
            <p>Con ${esc(planesIaTxt)} describes ${esc(tuEvento)} y la IA crea una invitación desde cero${zona.temaTipo ? `, con ${zona.temaTipo === 'estilo' ? `el estilo ${esc(zona.temaFrases.m)}` : `el tema ${esc(zona.tema.toLowerCase())}`} que le pidas` : ', con el estilo que le pidas'}.</p>
            <a class="btn btn-ghost" href="${esc(planIa.sms ? enlaceCalculadora('es') : enlaceDePago(planIa, planIa.invites, '', 'es', disenoId))}" data-slot="urls.ai_generator" data-im-cta="generate_ai" data-im-loc="create_with_ai"${planIa.sms ? ` data-im-sms="${esc(planIa.codigo)}"` : ` data-im-checkout="${esc(planIa.codigo)}"`}>Crear con IA · ${esc(dinero(planIa.price))}</a>
          </div>
        </details>` : ''}
      </div>
    </section>

${relatedHtml ? `    <section class="sec-similares" id="similares" aria-labelledby="s-similares">
      <div class="wrap">
        <p class="eyebrow">Diseños parecidos</p>
        <h2 id="s-similares">Otras invitaciones para ${esc(tuEvento)}</h2>
        <div class="cards cards--disenos" data-slot="related[]">
${relatedHtml}
        </div>
      </div>
    </section>` : ''}

${exploreHtml}

    <section class="alt sec-faq" id="preguntas" aria-labelledby="s-preguntas">
      <div class="wrap">
        <h2 id="s-preguntas">Preguntas sobre esta invitación de ${esc(eventoLow)}</h2>
        <div class="rule"></div>
        <div class="faq" data-slot="faq[]">
${faqHtml}
        </div>
      </div>
    </section>

    <section class="final" aria-labelledby="s-final">
      <div class="wrap">
        <h2 id="s-final">Arma tu invitación de ${esc(eventoLow)} con este diseño</h2>
        <p>La invitación ${esc(nombreDiseno)}${colores && !nombreDiseno.toLowerCase().includes(colores.toLowerCase()) ? ` en ${esc(colores)}` : ''}${desde ? `, desde ${esc(desde)}` : ''}. Elige tu plan y hoy mismo la tienes con tu información.</p>
        <div class="cta-row">
          <a class="btn btn-primary" href="#planes" data-im-cta="view_plans" data-im-loc="final_cta">Ver planes y precios</a>
          <a class="btn btn-ghost" href="${esc(demoUrl)}" target="_blank" rel="noopener" data-im-cta="demo_fullscreen" data-im-loc="final_cta">Ver la invitación en vivo</a>
        </div>
      </div>
    </section>
  </main>
  <script type="application/json" id="im-datos">${jsonSeguro(datos)}</script>
  ${datosDeChrome({ eventos: exploreEvents.map((e) => ({ key: e.key, url: e.url, label: e.label })), actualizado: dateModified, rutaEn })}
  <!--im:chrome:pie--><!--/im:chrome:pie-->
  <!--im:chrome:cuerpo--><!--/im:chrome:cuerpo-->
</body>
</html>`;

  return ctx.chrome === false ? html2 : conChrome(html2, { lang: ctx.lang || 'es', rutaEs: requestPath, rutaEn, pagina: 'producto' });
}

// ---------------------------------------------------------------------------
// 404 del catálogo: página propia, sin indexar, con el marco del sitio.
// `pagina: true` para una dirección cualquiera del sitio (no de una invitación).
// ---------------------------------------------------------------------------
export function renderCatalogNotFound(ctx = {}) {
  const publicUrl = String(ctx.publicUrl || DEFAULT_PUBLIC_URL).replace(/\/+$/, '');
  const en = ctx.lang === 'en';
  const t = en
    ? (ctx.pagina
        ? { titulo: 'Page not found', texto: 'The address may be wrong or the page may have moved.', cta: 'See the full catalog', inicio: 'Go to the home page', inicioUrl: 'https://digital.invitacionesmodernas.com/en-us/' }
        : { titulo: 'This invitation does not exist', texto: 'It may have changed its address or is no longer available.', cta: 'See the full catalog', inicio: 'Go to the home page', inicioUrl: 'https://digital.invitacionesmodernas.com/en-us/' })
    : (ctx.pagina
        ? { titulo: 'Esta página no existe', texto: 'Puede que la dirección esté mal escrita o que la página haya cambiado de lugar.', cta: 'Ver todo el catálogo', inicio: 'Ir a la página de inicio', inicioUrl: 'https://digital.invitacionesmodernas.com/es-us/' }
        : { titulo: 'Esta invitación no existe', texto: 'Puede que haya cambiado de dirección o que ya no esté disponible.', cta: 'Ver todo el catálogo', inicio: 'Ir a la página de inicio', inicioUrl: 'https://digital.invitacionesmodernas.com/es-us/' });
  const urlCatalogo = en ? '/en/catalogo/' : '/catalogo/';
  const html = `<!DOCTYPE html>
<html lang="${en ? 'en-US' : 'es-MX'}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(t.titulo)} | ${esc(MARCA.nombre)}</title>
  <meta name="robots" content="noindex, follow">
  <link rel="icon" href="/favicon.ico" sizes="48x48">
  <link rel="stylesheet" href="${CSS_PUBLICO_URL}">
  <!--im:chrome:head--><!--/im:chrome:head-->
</head>
<body>
  <a class="skip" href="#contenido">${en ? 'Skip to content' : 'Saltar al contenido'}</a>
  <!--im:chrome:encabezado--><!--/im:chrome:encabezado-->
  <main id="contenido" class="no-encontrada">
    <div class="wrap">
      <h1>${esc(t.titulo)}</h1>
      <p>${esc(t.texto)}</p>
      <div class="cta-row">
        <a class="btn btn-primary" href="${urlCatalogo}">${esc(t.cta)}</a>
        <a class="btn btn-ghost" href="${t.inicioUrl}">${esc(t.inicio)}</a>
      </div>
    </div>
  </main>
  ${datosDeChrome({ eventos: getExploreEvents(ctx.db, ctx.lang).map((e) => ({ key: e.key, url: e.url, label: e.label })) })}
  <!--im:chrome:pie--><!--/im:chrome:pie-->
  <!--im:chrome:cuerpo--><!--/im:chrome:cuerpo-->
</body>
</html>`;
  return conChrome(html, { lang: en ? 'en' : 'es', rutaEs: '/catalogo/', rutaEn: '/en/catalogo/' });
}
