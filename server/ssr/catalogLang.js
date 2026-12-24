/**
 * ============================================================================
 * IDIOMA DEL CATÁLOGO PÚBLICO — español /catalogo/… e inglés /en/catalogo/…
 * ============================================================================
 * El catálogo existe en los dos idiomas y las dos versiones se conectan por
 * hreflang. El español es la base (x-default): es la que toma el SEO.
 *
 * Aquí viven los nombres de los eventos en inglés, el diccionario de respaldo
 * para los diseños que todavía no tienen página en inglés y los datos que el
 * listado en inglés saca de esa página. El marco del sitio (marca, selector de
 * idioma, enlaces del sitio de precios) vive en brand.js; las marcas se vuelven
 * a exportar desde aquí porque varias partes del servidor y de las pruebas las
 * traen de este archivo.
 *
 * La preferencia de idioma es LA MISMA del generador (localStorage "im_lang",
 * ver i18n.tsx): quien eligió inglés en su panel abre el catálogo en inglés.
 * ============================================================================
 */

import { CLAVE_IDIOMA, SITIO_PRECIOS, EVENTOS_EN, CARPETA_EN } from './brand.js';
export { CLAVE_IDIOMA, SITIO_PRECIOS, EVENTOS_EN, CARPETA_EN };

const desesc = (s) => String(s ?? '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

// ---------------------------------------------------------------------------
// Tipos de evento en inglés. La clave es la carpeta del catálogo ("xv-anos");
// "claveDeEvento" también la obtiene del nombre que trae la base ("XV años").
// La lista vive en brand.js (EVENTOS_EN).
// ---------------------------------------------------------------------------
export const claveDeEvento = (texto) => String(texto || '')
  .toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** Nombre del evento en inglés ("XV años" → "Quinceañera"); vacío si no se conoce. */
export const eventoEnIngles = (texto) => EVENTOS_EN[claveDeEvento(texto)] || '';

// ---------------------------------------------------------------------------
// Diccionario de respaldo para los nombres, temas y colores de los diseños.
// Se usa solo cuando un diseño todavía no tiene su página en inglés (que es
// donde está su traducción real): así el listado en inglés nunca mezcla.
// ---------------------------------------------------------------------------
const DICCIONARIO = [
  ['invitación digital', 'Digital Invitation'],
  ['invitaciones digitales', 'Digital Invitations'],
  ['invitación', 'Invitation'], ['invitaciones', 'Invitations'],
  ['personalízala', 'Customize It'], ['personalízalo', 'Customize It'],
  ['digital', 'Digital'], ['digitales', 'Digital'],
  ['luces de parís', 'Paris Lights'], ['noche estrellada', 'Starry Night'],
  // A los XV años se les dice "quinceañera" en inglés (lo que busca la gente en EE. UU.).
  ['xv años', 'Quinceañera'], ['xv anos', 'Quinceañera'], ['quinceañera', 'Quinceañera'],
  ['boda', 'Wedding'], ['bodas', 'Weddings'], ['cumpleaños', 'Birthday'], ['cumpleanos', 'Birthday'],
  ['baby shower', 'Baby Shower'], ['bautizo', 'Baptism'], ['graduación', 'Graduation'],
  ['primera comunión', 'First Communion'], ['confirmación', 'Confirmation'],
  ['vaquera', 'Cowgirl'], ['vaquero', 'Cowgirl'],
  ['rústica', 'Rustic'], ['rústico', 'Rustic'], ['elegante', 'Elegant'], ['elegancia', 'Elegance'],
  ['clásica', 'Classic'], ['clásico', 'Classic'], ['moderna', 'Modern'], ['romántica', 'Romantic'],
  ['romántico', 'Romantic'], ['minimalista', 'Minimalist'], ['delicada', 'Delicate'], ['vintage', 'Vintage'],
  ['boho', 'Boho'], ['glam', 'Glam'], ['glamurosa', 'Glam'], ['lujo', 'Luxury'],
  ['mariposas', 'Butterflies'], ['mariposa', 'Butterfly'], ['flores', 'Flowers'], ['flor', 'Flower'],
  ['floral', 'Floral'], ['jardín', 'Garden'], ['corazones', 'Hearts'], ['luces', 'Lights'],
  ['parís', 'Paris'], ['estrellado', 'Starry'], ['noche', 'Night'], ['playa', 'Beach'], ['tropical', 'Tropical'],
  ['dorado', 'Gold'], ['negro', 'Black'], ['blanco', 'White'], ['rosa', 'Pink'], ['rosado', 'Pink'],
  ['azul', 'Blue'], ['púrpura', 'Purple'], ['morado', 'Purple'], ['gris', 'Grey'], ['rojo', 'Red'],
  ['verde', 'Green'], ['lila', 'Lilac'], ['plateado', 'Silver'], ['champagne', 'Champagne'], ['nude', 'Nude'],
  ['beige', 'Beige'], ['marfil', 'Ivory'], ['burdeos', 'Burgundy'], ['terracota', 'Terracotta'],
  ['amarillo', 'Yellow'], ['naranja', 'Orange'], ['café', 'Brown'], ['lavanda', 'Lavender'],
  ['celeste', 'Sky Blue'], ['turquesa', 'Turquoise'], ['fucsia', 'Fuchsia'], ['menta', 'Mint'],
  ['perla', 'Pearl'], ['coral', 'Coral'], ['marino', 'Navy'], ['arena', 'Sand'], ['caramelo', 'Caramel'],
  ['vino', 'Wine'], ['mostaza', 'Mustard'], ['oliva', 'Olive'], ['bronce', 'Bronze'], ['cobre', 'Copper'],
  ['tema', 'Theme'], ['tonos', 'Tones'], ['con', 'with'], ['para', 'for'], ['desde', 'from'],
  ['otro', 'Other'], ['otra', 'Other'], ['evento', 'Event'], ['celebración', 'Celebration'],
  // Palabras de enlace que sí cambian de idioma ("rustica y elegante").
  ['y', 'and'], ['de', 'of'], ['del', 'of the'], ['en', 'in'], ['con', 'with'],
  ['la', 'the'], ['el', 'the'], ['los', 'the'], ['las', 'the'], ['un', 'a'], ['una', 'a']
].filter(([es], i, lista) => lista.findIndex(([otro]) => otro === es) === i);

// Cada letra acepta su forma acentuada: "Rústica" y "rustica" son lo mismo.
const CLASES = { a: '[aáàäâ]', e: '[eéèëê]', i: '[iíìïî]', o: '[oóòöô]', u: '[uúùüû]', n: '[nñ]' };
const letra = (c) => (c === ' ' ? '\\s+' : CLASES[c] || c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
// La palabra sin acentos (las tildes ya están dentro de las clases de arriba) y
// en singular o plural, en los dos géneros ("dorado", "doradas", "rústicas").
const patronDe = (palabra) => {
  const simple = [...palabra.normalize('NFD')].filter((c) => !/[\u0300-\u036f]/.test(c)).join('');
  if (/o$/.test(simple)) return `${[...simple.slice(0, -1)].map(letra).join('')}[oóòöôaáàäâ]s?`;
  return `${[...simple].map(letra).join('')}${/[a-z]$/.test(simple) ? 's?' : ''}`;
};
const MAYUSCULA = /^[A-ZÁÉÍÓÚÑ]/;
const capitalizar = (texto, como) => (MAYUSCULA.test(como) ? texto.charAt(0).toUpperCase() + texto.slice(1) : texto);

// De la frase más larga a la más corta: "luces de parís" se traduce entera.
const REGLAS = DICCIONARIO
  .map(([es, en]) => ({ re: new RegExp(`\\b${patronDe(es)}\\b`, 'gi'), en, largo: es.length }))
  .sort((a, b) => b.largo - a.largo);

/** Traducción de respaldo de un nombre corto (título, tema, colores). */
export const alIngles = (texto) => {
  let salida = String(texto || '');
  for (const { re, en } of REGLAS) salida = salida.replace(re, (m) => capitalizar(en, m));
  return salida.replace(/\s{2,}/g, ' ').trim();
};

const quitarMarca = (titulo) => String(titulo || '').replace(/\s*\|\s*Invitaciones Modernas\s*$/i, '').trim();

// "Invitación Digital <evento> <tema> | Personalízala": el patrón con que se
// nombran los diseños del catálogo.
const TITULO_DE_DISENO = /^\s*Invitaci[oó]n\s+Digital\s+(.+?)\s*\|\s*Personal[ií]zala\s*$/i;

/** Título de un diseño en inglés sin su página traducida. */
export const tituloEnIngles = (titulo) => {
  const limpio = quitarMarca(String(titulo || ''));
  const m = TITULO_DE_DISENO.exec(limpio);
  if (!m) return alIngles(limpio);
  const medio = m[1].trim();
  // El evento va primero ("XV años Rústica", "Boda Elegancia clásica").
  const palabras = medio.split(/\s+/);
  let evento = '';
  let tema = medio;
  for (let i = palabras.length; i > 0; i--) {
    const candidato = palabras.slice(0, i).join(' ');
    if (eventoEnIngles(candidato)) { evento = eventoEnIngles(candidato); tema = palabras.slice(i).join(' '); break; }
  }
  return `${alIngles(tema)} ${evento} Digital Invitation | Customize It`.replace(/^\s+/, '');
};

// theme/colors vienen como texto o como JSON ("[]", '["a","b"]').
export const parseLista = (raw) => {
  if (!raw) return '';
  const s = String(raw).trim();
  if (!s || s === '[]' || s === '{}') return '';
  if (/^[[{]/.test(s)) {
    try { const v = JSON.parse(s); return Array.isArray(v) ? v.filter(Boolean).join(', ') : String(v || ''); } catch { return s; }
  }
  return s;
};

/** El perfil confirmado de un diseño (lo que guardó el administrador), o vacío. */
export const perfilDe = (item) => {
  try {
    const p = JSON.parse(String((item && item.design_profile) || ''));
    return p && typeof p === 'object' && !Array.isArray(p) ? p : {};
  } catch { return {}; }
};

/**
 * Cómo se nombra y se describe un diseño en el listado en inglés.
 * Sale de su página en inglés cuando ya la tiene (la traducción real); si no,
 * del diccionario de respaldo.
 * @returns {{ nombre: string, descripcion: string, evento: string, traducido: boolean }}
 */
export function fichaEnIngles(item) {
  const pagina = String(item.product_page_en || '');
  const traducido = /<html[^>]*\slang="en(?:-US)?"[^>]*>/.test(pagina);
  let nombre = '';
  let tema = '';
  let colores = '';
  let evento = '';
  if (traducido) {
    // El nombre del diseño, tal como se tradujo (la última miga de su página).
    const miga = /<li[^>]*\sdata-im-nombre[^>]*>([^<]*)<\/li>/.exec(pagina);
    if (miga) nombre = desesc(miga[1]).trim();
    // "Tema: Vaquera", "Colores: negro y dorado" (o ya en inglés: "Theme", "Colors").
    const chips = [...pagina.matchAll(/<li><b>([^<:]+):<\/b>\s*([^<]*)<\/li>/g)];
    const chip = (rotulos) => {
      const c = chips.find((x) => rotulos.includes(x[1].trim().toLowerCase()));
      return c ? desesc(c[2]).trim() : '';
    };
    tema = chip(['tema', 'theme']);
    colores = chip(['colores', 'colors']);
    evento = chip(['evento', 'event']);
  }
  const perfil = perfilDe(item);
  if (!nombre) nombre = alIngles(String(perfil.design_name || '')) || tituloEnIngles(item.seo_title || item.title || 'Invitación digital');
  tema = tema || alIngles(String((perfil.theme && perfil.theme.label) || '')) || alIngles(parseLista(item.theme));
  colores = colores || alIngles(parseLista(item.colors));
  evento = evento || eventoEnIngles(item.event_type) || alIngles(item.event_type);
  const descripcion = tema && colores && tema.toLowerCase() !== colores.toLowerCase() ? `${tema} · ${colores}` : (tema || colores || 'Customizable design');
  return { nombre: nombre || 'Digital invitation', descripcion, evento, traducido };
}
