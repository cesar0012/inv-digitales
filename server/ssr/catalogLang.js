/**
 * ============================================================================
 * IDIOMA DEL CATÁLOGO PÚBLICO — español /catalogo/… e inglés /en/catalogo/…
 * ============================================================================
 * El catálogo existe en los dos idiomas y las dos versiones se conectan por
 * hreflang. El español es la base (x-default): es la que toma el SEO.
 *
 * La preferencia es LA MISMA del generador (localStorage "im_lang", ver
 * i18n.tsx): quien eligió inglés en su panel abre el catálogo en inglés, y el
 * selector de la franja cambia el idioma de los dos lados.
 *
 * La franja se agrega al entregar cada página, no dentro del HTML que se
 * guarda: así la página española no cambia, su huella sigue igual y las
 * traducciones al inglés ya guardadas no se invalidan.
 * ============================================================================
 */

/** Clave de la preferencia de idioma (la misma que i18n.tsx). */
export const CLAVE_IDIOMA = 'im_lang';

// Sitio de precios, en su idioma correspondiente (las anclas cambian de nombre).
export const SITIO_PRECIOS = {
  es: {
    inicio: 'https://digital.invitacionesmodernas.com/es-us/',
    precios: 'https://digital.invitacionesmodernas.com/es-us/#precios',
    como: 'https://digital.invitacionesmodernas.com/es-us/#como-funciona'
  },
  en: {
    inicio: 'https://digital.invitacionesmodernas.com/en-us/',
    precios: 'https://digital.invitacionesmodernas.com/en-us/#pricing',
    como: 'https://digital.invitacionesmodernas.com/en-us/#how-it-works'
  }
};

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const desesc = (s) => String(s ?? '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

// ---------------------------------------------------------------------------
// Tipos de evento en inglés. La clave es la carpeta del catálogo ("xv-anos");
// "claveDeEvento" también la obtiene del nombre que trae la base ("XV años").
// ---------------------------------------------------------------------------
export const EVENTOS_EN = {
  boda: 'Wedding',
  'xv-anos': 'Sweet Fifteen',
  cumpleanos: 'Birthday',
  'baby-shower': 'Baby Shower',
  bautizo: 'Baptism',
  graduacion: 'Graduation',
  comunion: 'First Communion',
  confirmacion: 'Confirmation'
};

export const claveDeEvento = (texto) => String(texto || '')
  .toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** Nombre del evento en inglés ("XV años" → "Sweet Fifteen"); vacío si no se conoce. */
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
  ['xv años', 'Sweet Fifteen'], ['xv anos', 'Sweet Fifteen'], ['quinceañera', 'Quinceañera'],
  ['boda', 'Wedding'], ['bodas', 'Weddings'], ['cumpleaños', 'Birthday'], ['cumpleanos', 'Birthday'],
  ['baby shower', 'Baby Shower'], ['bautizo', 'Baptism'], ['graduación', 'Graduation'],
  ['primera comunión', 'First Communion'], ['confirmación', 'Confirmation'],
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
const parseLista = (raw) => {
  if (!raw) return '';
  const s = String(raw).trim();
  if (!s || s === '[]' || s === '{}') return '';
  if (/^[[{]/.test(s)) {
    try { const v = JSON.parse(s); return Array.isArray(v) ? v.filter(Boolean).join(', ') : String(v || ''); } catch { return s; }
  }
  return s;
};

/**
 * Cómo se nombra y se describe un diseño en el listado en inglés.
 * Sale de su página en inglés cuando ya la tiene (la traducción real); si no,
 * del diccionario de respaldo.
 * @returns {{ nombre: string, descripcion: string, evento: string, traducido: boolean }}
 */
export function fichaEnIngles(item) {
  const pagina = String(item.product_page_en || '');
  const traducido = /<html lang="en">/.test(pagina);
  let nombre = '';
  let tema = '';
  let colores = '';
  if (traducido) {
    const titulo = /<title[^>]*>([^<]*)<\/title>/.exec(pagina);
    nombre = titulo ? quitarMarca(desesc(titulo[1])) : '';
    // "Event: Wedding", "Theme: Classic Elegance", "Colors: grey and gold".
    const chips = [...pagina.matchAll(/<li><b>([^<:]+):<\/b>\s*<span[^>]*>([^<]*)<\/span><\/li>/g)];
    const chip = (rotulo) => {
      const c = chips.find((x) => x[1].trim().toLowerCase() === rotulo);
      return c ? desesc(c[2]).trim() : '';
    };
    tema = chip('theme');
    colores = chip('colors');
  }
  if (!nombre) nombre = tituloEnIngles(item.seo_title || item.title || 'Invitación digital');
  tema = tema || alIngles(parseLista(item.theme));
  colores = colores || alIngles(parseLista(item.colors));
  const descripcion = tema && colores && tema !== colores ? `${tema} · ${colores}` : (tema || colores || 'Customizable design');
  return { nombre: nombre || 'Digital invitation', descripcion, evento: eventoEnIngles(item.event_type) || alIngles(item.event_type), traducido };
}
// ---------------------------------------------------------------------------
// Franja de idioma (va hasta arriba de cada página del catálogo)
// ---------------------------------------------------------------------------
const TEXTO_FRANJA = {
  es: { idioma: 'Idioma', mis: 'Mis invitaciones', en: 'Ver en inglés', aviso: 'Esta página todavía no está disponible en inglés: se muestra en español.' },
  en: { idioma: 'Language', mis: 'My invitations', en: 'View in Spanish', aviso: 'This page is not available in English yet, so it is shown in Spanish.' }
};

/** Estilos de la franja (las páginas de producto la reciben ya armada). */
export const cssFranjaDeIdioma = `.im-langbar{background:var(--bg-alt);border-bottom:1px solid var(--line);font-size:.8rem;line-height:1.45}
.im-langbar__row{display:flex;align-items:center;justify-content:space-between;gap:4px 16px;flex-wrap:wrap;min-height:42px;padding-top:5px;padding-bottom:5px}
.im-langbar__izq{display:flex;align-items:center;gap:4px 16px;flex-wrap:wrap;min-width:0}
.im-langbar__aviso{color:var(--ink-soft)}
.im-langbar__mis{display:inline-flex;align-items:center;min-height:30px;font-weight:600;text-decoration:none;white-space:nowrap}
.im-langbar__mis[hidden]{display:none}
.im-langbar__switch{display:inline-flex;border:1px solid var(--accent);border-radius:999px;overflow:hidden;margin-left:auto}
.im-langbar__switch a{display:inline-flex;align-items:center;min-height:30px;padding:2px 13px;font-weight:600;letter-spacing:.04em;text-decoration:none;color:var(--accent)}
.im-langbar__switch a:hover{background:rgba(161,87,106,.12)}
.im-langbar__switch a[aria-current="page"]{background:var(--accent);color:#fff}`;

const scriptFranja = () => `
  <script>
  (function () {
    var K = ${JSON.stringify(CLAVE_IDIOMA)};
    var bar = document.querySelector('[data-im-langbar]');
    if (!bar) return;
    // Elegir un idioma aquí es elegirlo también para el generador.
    function preferir(v) { try { localStorage.setItem(K, v); } catch (e) { /* sin almacenamiento */ } }
    document.querySelectorAll('[data-im-lang]').forEach(function (a) {
      a.addEventListener('click', function () { preferir(a.getAttribute('data-im-lang')); });
    });
    // Quien eligió inglés en el generador abre el catálogo en inglés. Los
    // buscadores no traen preferencia guardada, así que nunca se les redirige.
    var guardado = null;
    try { guardado = localStorage.getItem(K); } catch (e) { /* sin almacenamiento */ }
    if (guardado === 'en' && bar.getAttribute('data-im-page-lang') === 'es' && bar.getAttribute('data-im-alt-href')) {
      location.replace(bar.getAttribute('data-im-alt-href'));
      return;
    }
    // El regreso a "Mis invitaciones" solo se ofrece con sesión en el generador.
    fetch('/api/auth/me', { credentials: 'include' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { if (d && d.authenticated) { var m = document.querySelector('[data-im-mis]'); if (m) m.hidden = false; } })
      .catch(function () { /* sin sesión o sin red: no se muestra */ });
  })();
  </script>`;

/**
 * HTML de la franja: selector ES | EN (con el idioma actual marcado) y, con
 * sesión en el generador, el regreso a "Mis invitaciones".
 * @param {{ lang: 'es'|'en', rutaEs: string, rutaEn: string, sinTraduccion?: boolean }} o
 */
export function franjaDeIdioma({ lang, rutaEs, rutaEn, sinTraduccion = false }) {
  const t = TEXTO_FRANJA[lang === 'en' ? 'en' : 'es'];
  const actual = lang === 'en' ? 'en' : 'es';
  return `
  <div class="im-langbar" data-im-langbar data-im-page-lang="${actual}"${actual === 'es' ? ` data-im-alt-href="${esc(rutaEn)}"` : ''}>
    <div class="wrap im-langbar__row">
      <div class="im-langbar__izq">
        ${sinTraduccion ? `<span class="im-langbar__aviso">${esc(t.aviso)}</span>` : ''}
        <a class="im-langbar__mis" href="/" hidden data-im-mis>${esc(t.mis)}</a>
      </div>
      <span class="im-langbar__switch" role="group" aria-label="${esc(t.idioma)}">
        <a href="${esc(rutaEs)}" lang="es" hreflang="es" data-im-lang="es" title="Español"${actual === 'es' ? ' aria-current="page"' : ''}>ES</a>
        <a href="${esc(rutaEn)}" lang="en" hreflang="en" data-im-lang="en" title="English"${actual === 'en' ? ' aria-current="page"' : ''}>EN</a>
      </span>
    </div>
  </div>${scriptFranja()}`;
}

/**
 * Le agrega la franja a una página ya armada (las de producto). Va justo
 * después del enlace de "saltar al contenido", sin tocar nada más.
 * `sinVersionEn`: el diseño todavía no tiene página en inglés; la española no
 * anuncia una versión alterna que no existe (esa dirección se muestra en
 * español con aviso y no se indexa).
 */
export function conFranjaDeIdioma(html, { sinVersionEn = false, ...opciones }) {
  let salida = String(html || '');
  if (salida.includes('data-im-langbar')) return salida; // ya la tiene
  if (sinVersionEn) salida = salida.replace(/\n[ \t]*<link rel="alternate" hreflang="en"[^>]*>/, '');
  salida = salida.replace('</head>', `  <style>${cssFranjaDeIdioma}</style>\n</head>`);
  const franja = `  ${franjaDeIdioma(opciones)}`;
  if (/<a class="skip"[^>]*>[^<]*<\/a>/.test(salida)) return salida.replace(/(<a class="skip"[^>]*>[^<]*<\/a>)/, (m) => `${m}\n${franja}`);
  if (/<body[^>]*>/.test(salida)) return salida.replace(/<body[^>]*>/, (m) => `${m}\n${franja}`);
  return salida;
}

/**
 * Página en inglés que todavía no existe (por ejemplo, la llave de Google no
 * tiene créditos): se entrega la española en la misma dirección, con un aviso
 * y sin dejar que se indexe como si fuera la versión en inglés.
 */
export function paginaEnSinTraduccion(htmlEs, rutas) {
  return conFranjaDeIdioma(htmlEs, { ...rutas, lang: 'en', sinTraduccion: true })
    // Los buscadores la dejan fuera, y no lleva canónica ni hreflang propios:
    // eso lo declara la página en español, que es la que existe.
    .replace(/<meta name="robots"[^>]*>/, '<meta name="robots" content="noindex, follow">')
    .replace(/\n[ \t]*<link rel="canonical"[^>]*>/, '')
    .replace(/\n[ \t]*<link rel="alternate" hreflang="(?:es|en|x-default)"[^>]*>/g, '');
}

/**
 * Los enlaces internos de una página en inglés llevan a páginas en inglés
 * (migas, diseños parecidos, tipos de evento y "ver todo el catálogo"), y el
 * sitio de precios abre en su versión en inglés. Solo se tocan enlaces
 * relativos del cuerpo: la cabecera (canónica y hreflang) queda como está.
 */
export function enlazarAlCatalogoEn(html) {
  const s = String(html || '');
  const i = s.indexOf('</head>');
  if (i < 0) return s;
  const sitio = 'https://digital.invitacionesmodernas.com/es-us/';
  return s.slice(0, i) + s.slice(i)
    .replace(/href="\/catalogo\//g, 'href="/en/catalogo/')
    .replace(/href="https:\/\/digital\.invitacionesmodernas\.com\/es-us\/#como-funciona"/g, `href="${SITIO_PRECIOS.en.como}"`)
    .replace(/href="https:\/\/digital\.invitacionesmodernas\.com\/es-us\/#precios"/g, `href="${SITIO_PRECIOS.en.precios}"`)
    .replace(new RegExp(`href="${sitio.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`, 'g'), `href="${SITIO_PRECIOS.en.inicio}"`);
}
