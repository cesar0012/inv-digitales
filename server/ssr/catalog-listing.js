/**
 * ============================================================================
 * CATALOG LISTING SSR — /catalogo/ y /catalogo/:evento/
 *                           /en/catalogo/ y /en/catalogo/:evento/
 * ============================================================================
 * Mismo sistema de diseño que la página de producto (product-page.css).
 * Compra (CRO review 2026-11-19):
 *   - C1: NINGÚN enlace público lleva a /editor ni / (login admin). Los CTAs
 *     de IA apuntan a los planes del sitio digital con etiqueta honesta.
 *   - C3: header con logo → sitio digital, Precios y WhatsApp.
 *   - C4: precio "Desde $X USD · pago único" en cada card (sitePlans).
 *   - C10: franja de 3 pasos bajo el hero + "Pago único · Precios en USD".
 *   - C2: GA4 + Clarity (mismos IDs del sitio digital) con eventos del
 *     embudo (view_item_list / select_item / filter_select / cta_click).
 *
 * Idioma: es el mismo listado en español (base: la que toma el SEO, x-default)
 * y en inglés (espejo conectado por hreflang). Arriba llevan la franja ES | EN
 * (ver catalogLang.js). Los precios y los planes son los mismos en los dos
 * idiomas; solo cambia el texto.
 * ============================================================================
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { hasOgScreenshot, ogScreenshotFile } from '../screenshotService.js';
import { getExploreEvents } from './product-page.js';
import { PLANES_PUBLICOS } from './sitePlans.js';
import { eventoEnFrase } from './designProfile.js';
import { SITIO_PRECIOS, alIngles, eventoEnIngles, fichaEnIngles, franjaDeIdioma, cssFranjaDeIdioma } from './catalogLang.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const BRAND_NAME = 'Invitaciones Modernas';
export const DEFAULT_PUBLIC_URL = 'https://generador.invitacionesmodernas.com';

const WHATSAPP_URL = 'https://wa.me/16232086099';

// Medición (C2): misma propiedad GA4 que el sitio digital para medir el
// embudo completo digital → generador → checkout. Clarity para sesiones.
export const GA4_ID = 'G-RWPQEFQ878';
export const CLARITY_ID = 'z5inbiskc8';

// Textos del listado en cada idioma. `f` es el tipo de evento dentro de la
// frase ("de boda", "de XV años" / "Wedding", "Sweet Fifteen") y `n`, un precio.
const TEXTO = {
  es: {
    saltar: 'Saltar al contenido',
    logo: 'Invitaciones Modernas — inicio', nav: 'Principal',
    inicio: 'Inicio', catalogo: 'Catálogo', precios: 'Precios', como: 'Cómo funciona',
    tituloListado: () => `Catálogo de invitaciones digitales | ${BRAND_NAME}`,
    tituloCategoria: (f) => `Invitaciones digitales de ${f} | ${BRAND_NAME}`,
    descListado: () => 'Explora diseños de invitaciones digitales para bodas y XV años. Personalízalas en minutos con tus datos y compártelas por WhatsApp.',
    descCategoria: (f) => `Invitaciones digitales de ${f} listas para personalizar: cambia nombres, fecha y fotos, y compártela por WhatsApp en minutos.`,
    h1Listado: () => 'Invitaciones digitales para tu celebración',
    h1Categoria: (f) => `Invitaciones digitales de ${f}`,
    leadListado: () => 'Diseños listos para bodas y XV años. Cada invitación se personaliza en minutos con tus datos y se comparte por WhatsApp.',
    leadCategoria: (f) => `Diseños de invitaciones digitales de ${f} listos para personalizar con tus datos, tus fotos y tus colores. Tus invitados las abren desde un enlace de WhatsApp, sin descargas.`,
    pagoUnico: 'Pago único por evento',
    desde: (n) => `Desde $${n} USD`,
    ctaElegir: () => 'Elegir un diseño',
    ctaElegirCategoria: (f) => `Ver diseños de ${f}`,
    ctaIA: (n) => `O créalo con IA · desde $${n} USD`,
    pasos: [['Elige un diseño', 'O crea el tuyo con IA'], ['Agrega los datos de tu fiesta', 'Nombres, fecha, lugar y fotos'], ['Compártela por WhatsApp', 'Tus invitados la abren sin descargar nada']],
    disenos: () => 'Diseños disponibles',
    disenosCategoria: (f) => `Diseños de ${f}`,
    tocar: (desde) => `Toca un diseño para verlo en vivo y personalizarlo${desde ? ' · ' + desde : ''}.`,
    vacio: 'Aún no hay invitaciones destacadas en el catálogo.',
    verDiseno: 'Ver diseño',
    descripcionPorDefecto: 'Diseño personalizable',
    explorarTitulo: () => 'Explora por tipo de evento',
    explorarTituloCategoria: () => 'Explora otros tipos de invitación',
    finalTitulo: '¿No encuentras el diseño perfecto?',
    finalTexto: 'Describe tu fiesta y la IA crea una invitación única con las secciones que necesites.',
    finalCta: (n) => (n != null ? `Crear mi invitación con IA · desde $${n} USD` : 'Crear mi invitación con IA'),
    pie: 'Todas las invitaciones son digitales.',
    migas: 'Migas de pan',
    descripcionOrg: 'Invitaciones digitales personalizables que se comparten por WhatsApp, sin descargas.',
    idioma: 'es', locale: 'es_MX'
  },
  en: {
    saltar: 'Skip to content',
    logo: 'Invitaciones Modernas — home', nav: 'Main',
    inicio: 'Home', catalogo: 'Catalog', precios: 'Prices', como: 'How it works',
    tituloListado: () => `Digital Invitation Catalog | ${BRAND_NAME}`,
    tituloCategoria: (f) => `Digital ${f} Invitations | ${BRAND_NAME}`,
    descListado: () => 'Explore digital invitation designs for weddings and Sweet Fifteen parties. Personalize yours in minutes with your details and share it on WhatsApp.',
    descCategoria: (f) => `Digital ${f} invitations ready to personalize: change the names, date and photos, and share it on WhatsApp in minutes.`,
    h1Listado: () => 'Digital invitations for your celebration',
    h1Categoria: (f) => `${f} digital invitations`,
    leadListado: () => 'Ready-made designs for weddings and Sweet Fifteen parties. Each invitation is personalized in minutes with your details and shared on WhatsApp.',
    leadCategoria: (f) => `${f} digital invitation designs ready to personalize with your details, your photos and your colors. Your guests open them from a WhatsApp link — no downloads.`,
    pagoUnico: 'One-time payment per event',
    desde: (n) => `From $${n} USD`,
    ctaElegir: () => 'Pick a design',
    ctaElegirCategoria: (f) => `See ${f} designs`,
    ctaIA: (n) => `Or create one with AI · from $${n} USD`,
    pasos: [['Pick a design', 'Or create your own with AI'], ['Add your party details', 'Names, date, venue and photos'], ['Share it on WhatsApp', 'Your guests open it without downloading anything']],
    disenos: () => 'Available designs',
    disenosCategoria: (f) => `${f} designs`,
    tocar: (desde) => `Tap a design to see it live and personalize it${desde ? ' · ' + desde : ''}.`,
    vacio: 'No featured designs in the catalog yet.',
    verDiseno: 'View design',
    descripcionPorDefecto: 'Customizable design',
    explorarTitulo: () => 'Explore by event type',
    explorarTituloCategoria: () => 'Explore other invitation types',
    finalTitulo: 'Can’t find the perfect design?',
    finalTexto: 'Describe your party and AI creates a one-of-a-kind invitation with the sections you need.',
    finalCta: (n) => (n != null ? `Create my invitation with AI · from $${n} USD` : 'Create my invitation with AI'),
    pie: 'All invitations are digital.',
    migas: 'Breadcrumb',
    descripcionOrg: 'Customizable digital invitations shared on WhatsApp, with no downloads.',
    idioma: 'en', locale: 'en_US'
  }
};

let _css = null;
const css = () => {
  if (!_css) {
    try { _css = readFileSync(join(__dirname, 'product-page.css'), 'utf8'); }
    catch { _css = ''; }
  }
  return _css;
};

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const gradientPlaceholder = (c1, c2) => {
  const a = /^#([0-9a-f]{6})$/i.test(String(c1 || '')) ? c1 : '#F0E5D9';
  const b = /^#([0-9a-f]{6})$/i.test(String(c2 || '')) ? c2 : '#A1576A';
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 4 5'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='${a}'/><stop offset='1' stop-color='${b}'/></linearGradient></defs><rect width='4' height='5' fill='url(%23g)'/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27').replace(/%22/g, '"')}`;
};

// Precio mínimo de los planes reales (C4): "Desde $30 USD · pago único"
const precioDesde = (T) => {
  const precios = PLANES_PUBLICOS.map((p) => p.price).filter((n) => typeof n === 'number');
  const min = precios.length ? Math.min(...precios) : null;
  return min != null ? { txt: T.desde(min), nota: T.pagoUnico } : null;
};

// El primer plan que incluye crear el diseño con IA. Se calcula de los planes
// (antes el precio iba escrito a mano) y se nombra aparte del "desde" de los
// diseños del catálogo: juntos parecían contradecirse ("desde $30" / "desde $55").
const precioDeIA = () => {
  const precios = PLANES_PUBLICOS
    .filter((p) => /\bIA\b/.test(`${p.name} ${(p.bullets || []).join(' ')}`))
    .map((p) => p.price)
    .filter((n) => typeof n === 'number');
  return precios.length ? Math.min(...precios) : null;
};

/**
 * @param {Array} items — filas de catalogo con starred=1
 * @param {{ publicUrl?: string, eventKey?: string, eventLabel?: string, db?: object, lang?: 'es'|'en' }} ctx
 *   eventKey presente ⇒ página de categoría (/catalogo/:evento/)
 *   lang 'en' ⇒ versión en inglés (/en/catalogo/…); si no, español
 */
export function renderCatalogListing(items, ctx = {}) {
  const publicUrl = String(ctx.publicUrl || DEFAULT_PUBLIC_URL).replace(/\/+$/, '');
  const isCategory = !!ctx.eventKey;
  const eventLabel = ctx.eventLabel || 'Invitación';
  const lang = ctx.lang === 'en' ? 'en' : 'es';
  const T = TEXTO[lang];
  const sitio = SITIO_PRECIOS[lang];
  // En inglés todos los enlaces del catálogo llevan a sus páginas en inglés.
  const prefijo = lang === 'en' ? '/en' : '';
  const rutaEs = `/catalogo/${isCategory ? `${ctx.eventKey}/` : ''}`;
  const rutaEn = `/en/catalogo/${isCategory ? `${ctx.eventKey}/` : ''}`;
  const canonical = `${publicUrl}${lang === 'en' ? rutaEn : rutaEs}`;

  // El evento dentro de las frases: "de boda", "de XV años" / "Wedding", "Sweet Fifteen".
  const eventoFrase = isCategory
    ? (lang === 'en' ? (eventoEnIngles(ctx.eventKey) || eventoEnIngles(eventLabel) || alIngles(eventLabel) || 'Invitation') : eventoEnFrase(eventLabel))
    : '';

  const pageTitle = isCategory ? T.tituloCategoria(eventoFrase) : T.tituloListado();
  // C9: promesas alineadas al inventario (hoy: bodas y XV años)
  const pageDesc = isCategory ? T.descCategoria(eventoFrase) : T.descListado();
  const h1 = isCategory ? T.h1Categoria(eventoFrase) : T.h1Listado();

  // Nombre limpio para la tarjeta: el seo_title puede traer el sufijo de
  // marca ("| Invitaciones Modernas") que en una tarjeta sobra.
  const nombreLimpio = (item) => String(item.seo_title || item.title || 'Invitación digital')
    .replace(/\s*\|\s*Invitaciones Modernas\s*$/i, '')
    .trim() || 'Invitación digital';

  // Descripción: theme/colors vienen como texto o como JSON ("[]", '["a","b"]')
  // — nunca se imprime crudo: un "[]" suelto se ve como símbolos raros.
  const parseLista = (raw) => {
    if (!raw) return '';
    const s = String(raw).trim();
    if (!s || s === '[]' || s === '{}') return '';
    if (/^[[{]/.test(s)) {
      try { const v = JSON.parse(s); return Array.isArray(v) ? v.filter(Boolean).join(', ') : String(v || ''); } catch { return s; }
    }
    return s;
  };
  const descripcionDe = (item) => {
    const colores = parseLista(item.colors);
    if (item.theme && colores && item.theme !== colores) return `${item.theme} · ${colores}`;
    return item.theme || colores || T.descripcionPorDefecto;
  };

  const precio = precioDesde(T);
  const precioIA = precioDeIA();

  const cards = items.map((item, idx) => {
    const og = hasOgScreenshot(item.slug)
      ? `${publicUrl}/storage/og/${ogScreenshotFile(item.slug)}`
      : gradientPlaceholder(item.primary_color, item.secondary_color);
    const href = `${prefijo}/catalogo/${item.slug}`;
    // En inglés el nombre y la descripción salen de la página en inglés del
    // diseño (o del diccionario de respaldo si todavía no la tiene).
    const ficha = lang === 'en' ? fichaEnIngles(item) : null;
    const nombre = ficha ? ficha.nombre : nombreLimpio(item);
    const descripcion = ficha ? ficha.descripcion : descripcionDe(item);
    const evento = ficha ? ficha.evento : item.event_type;
    return `
      <article class="card" data-item-slug="${esc(item.slug || '')}" data-item-event="${esc(item.event_type || '')}" data-item-position="${idx + 1}">
        <a class="card-link" href="${esc(href)}" aria-label="${esc(nombre)}">
          <img src="${esc(og)}" alt="${esc(nombre)}" loading="lazy" width="400" height="500">
        </a>
        <div class="card-body">
          ${evento ? `<p class="rel">${esc(evento)}</p>` : ''}
          <h3><a href="${esc(href)}">${esc(nombre)}</a></h3>
          <p>${esc(descripcion)}</p>
          ${precio ? `<p class="card-price">${esc(precio.txt)} <small>· ${esc(precio.nota)}</small></p>` : ''}
          <a class="btn btn-ghost card-cta" href="${esc(href)}">${T.verDiseno}</a>
        </div>
      </article>`;
  }).join('\n          ');

  // Pills de exploración: solo categorías con >=2 diseños publicados
  const explore = ctx.db ? getExploreEvents(ctx.db, lang) : [];
  const exploreOthers = explore.filter((e) => !isCategory || e.key !== ctx.eventKey);
  const exploreHtml = exploreOthers.length ? `
    <section aria-labelledby="explorar-h">
      <div class="wrap">
        <h2 id="explorar-h" style="text-align:center">${isCategory ? T.explorarTituloCategoria() : T.explorarTitulo()}</h2>
        <div class="rule" style="margin:0 auto 20px"></div>
        <ul class="pills" style="justify-content:center">
${exploreOthers.map((e) => `          <li><a href="${esc(e.url)}">${esc(e.label)}</a></li>`).join('\n')}
        </ul>
      </div>
    </section>` : '';

  const crumbs = isCategory
    ? `
  <nav class="crumbs wrap" aria-label="${T.migas}">
    <ol>
      <li><a href="${sitio.inicio}">${T.inicio}</a></li>
      <li><a href="${prefijo}/catalogo/">${T.catalogo}</a></li>
      <li aria-current="page">${esc(h1)}</li>
    </ol>
  </nav>`
    : '';

  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'Organization', '@id': 'https://invitacionesmodernas.com/#organization', name: BRAND_NAME, url: 'https://invitacionesmodernas.com/', description: T.descripcionOrg },
      { '@type': 'WebSite', '@id': `${publicUrl}/#website`, url: `${publicUrl}/`, name: BRAND_NAME, inLanguage: T.idioma, publisher: { '@id': 'https://invitacionesmodernas.com/#organization' } },
      {
        '@type': 'CollectionPage', '@id': `${canonical}#webpage`, url: canonical, name: pageTitle,
        description: pageDesc, inLanguage: T.idioma, isPartOf: { '@id': `${publicUrl}/#website` },
        breadcrumb: { '@id': `${canonical}#breadcrumb` }
      },
      {
        '@type': 'BreadcrumbList', '@id': `${canonical}#breadcrumb`,
        itemListElement: isCategory ? [
          { '@type': 'ListItem', position: 1, name: T.inicio, item: sitio.inicio },
          { '@type': 'ListItem', position: 2, name: T.catalogo, item: `${publicUrl}${prefijo}/catalogo/` },
          { '@type': 'ListItem', position: 3, name: h1 }
        ] : [
          { '@type': 'ListItem', position: 1, name: T.inicio, item: sitio.inicio },
          { '@type': 'ListItem', position: 2, name: T.catalogo }
        ]
      }
    ]
  };

  return `<!DOCTYPE html>
<html lang="${T.idioma}">
<head>
  <meta charset="utf-8">
  <link rel="icon" href="/favicon.ico" sizes="48x48">
  <link rel="icon" type="image/png" href="/icon-192.png" sizes="192x192">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(pageTitle)}</title>
  <meta name="description" content="${esc(pageDesc)}">
  <link rel="canonical" href="${esc(canonical)}">
  <!-- Un mismo listado en dos idiomas: cada uno es canónico en su dirección y
       declara el otro (x-default = español, la base). -->
  <link rel="alternate" hreflang="es" href="${esc(publicUrl + rutaEs)}">
  <link rel="alternate" hreflang="en" href="${esc(publicUrl + rutaEn)}">
  <link rel="alternate" hreflang="x-default" href="${esc(publicUrl + rutaEs)}">
  <meta name="robots" content="index, follow, max-image-preview:large">
  <meta property="og:type" content="website">
  <meta property="og:locale" content="${T.locale}">
  <meta property="og:site_name" content="${BRAND_NAME}">
  <meta property="og:title" content="${esc(pageTitle)}">
  <meta property="og:description" content="${esc(pageDesc)}">
  <meta property="og:url" content="${esc(canonical)}">
  <meta name="twitter:card" content="summary_large_image">
  <script type="application/ld+json">${JSON.stringify(schema).replace(/</g, '\\u003c')}</script>
  <style>${css()}${cssFranjaDeIdioma}</style>
  <!-- C2: GA4 (misma propiedad que el sitio digital, cross-domain) -->
  <script async src="https://www.googletagmanager.com/gtag/js?id=${GA4_ID}"></script>
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('js', new Date());
    gtag('config', '${GA4_ID}', { send_page_view: false });
  </script>
  <!-- C2: Clarity (sesiones y heatmaps) -->
  <script>
    (function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script","${CLARITY_ID}");
  </script>
</head>
<body>
  <a class="skip" href="#contenido">${T.saltar}</a>
${franjaDeIdioma({ lang, rutaEs, rutaEn })}

  <!-- C3: header con retorno al sitio digital (el visitante vino de ahí) -->
  <header class="cat-header">
    <div class="wrap cat-header__row">
      <a class="cat-header__logo" href="${sitio.inicio}" aria-label="${T.logo}">
        <img src="/icon-192.png" alt="" width="24" height="24">
        <span>Invitaciones Modernas</span>
      </a>
      <nav class="cat-header__nav" aria-label="${T.nav}">
        <a href="${prefijo}/catalogo/" aria-current="page">${T.catalogo}</a>
        <a href="${sitio.precios}">${T.precios}</a>
        <a href="${sitio.como}">${T.como}</a>
      </nav>
      <a class="cat-header__wa" href="${WHATSAPP_URL}" target="_blank" rel="noopener" aria-label="WhatsApp +1 623-208-6099">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.1c-.2.6-1.2 1.2-1.7 1.2-.4 0-1 0-1.9-.4a10 10 0 0 1-4.3-3.6c-.6-.9-.9-1.7-.9-2.4 0-.8.4-1.4.7-1.7.2-.3.5-.4.7-.4h.5c.2 0 .4 0 .5.4l.7 1.6c.1.2 0 .4-.1.5l-.3.4c-.1.1-.2.3-.1.5.3.6 1.5 2.1 3 2.7.2.1.4 0 .5-.1l.5-.5c.2-.2.4-.2.6-.1l1.5.7c.2.1.4.2.4.4 0 .3 0 .8-.4 1.1z"/></svg>
        <span class="cat-header__wa-num">+1 623-208-6099</span>
      </a>
    </div>
  </header>
${crumbs}
  <main id="contenido">
    <section class="hero" style="text-align:center;padding-top:${isCategory ? '24px' : 'clamp(40px,6vw,72px)'}" aria-labelledby="cat-h">
      <div class="wrap">
        <span class="eyebrow">${isCategory ? `${T.catalogo} · ${esc(lang === 'en' ? eventoFrase : eventLabel)}` : T.catalogo}</span>
        <h1 id="cat-h" style="font-size:clamp(2rem,5vw,3.4rem)">${esc(h1)}</h1>
        <div class="lead" style="max-width:640px;margin:0 auto 20px">
          <p>${isCategory ? T.leadCategoria(eventoFrase) : T.leadListado()}</p>
        </div>
        ${precio ? `<p class="cat-precio" style="margin:0 0 24px"><strong>${esc(precio.txt)}</strong> · ${esc(precio.nota)}</p>` : ''}
        <!-- Dos caminos, cada uno con su precio claro: elegir un diseño de este
             catálogo (el "desde" de arriba) o crearlo con IA (plan aparte). -->
        <div class="cta-row" style="justify-content:center">
          <a class="btn btn-primary" href="#disenos" data-hva="cta_click" data-hva-cta="pick_design" data-hva-location="catalog_hero">${isCategory ? T.ctaElegirCategoria(eventoFrase) : T.ctaElegir()}</a>
          ${precioIA != null ? `<a class="btn btn-ghost" href="${sitio.precios}" data-hva="cta_click" data-hva-cta="generate_ai" data-hva-location="catalog_hero">${T.ctaIA(precioIA)}</a>` : ''}
        </div>
      </div>
    </section>

    <!-- C10: cómo funciona en 3 pasos -->
    <section class="alt" aria-labelledby="como-h" style="padding:clamp(28px,4vw,44px) 0">
      <div class="wrap">
        <ol class="steps steps--3">
          ${T.pasos.map(([titulo, nota]) => `<li><strong>${titulo}</strong><small>${nota}</small></li>`).join('\n          ')}
        </ol>
      </div>
    </section>

    <section class="alt" id="disenos" aria-labelledby="grid-h" style="padding-top:0">
      <div class="wrap">
        <h2 id="grid-h" style="text-align:center">${isCategory ? T.disenosCategoria(eventoFrase) : T.disenos()}</h2>
        <div class="rule" style="margin:0 auto 20px"></div>
        <p style="text-align:center;color:var(--ink-soft);max-width:520px;margin:0 auto 32px">${T.tocar(precio ? (lang === 'en' ? precio.txt : esc(precio.txt.toLowerCase())) : '')}</p>
        <div class="cards cards--catalog">
          ${cards || `<p style="text-align:center;color:var(--ink-soft);grid-column:1/-1">${T.vacio}</p>`}
        </div>
      </div>
    </section>
${exploreHtml}
    <section class="final" aria-labelledby="final-h">
      <div class="wrap">
        <h2 id="final-h">${T.finalTitulo}</h2>
        <p>${T.finalTexto}</p>
        <div class="cta-row" style="justify-content:center">
          <a class="btn btn-primary" href="${sitio.precios}" data-hva="cta_click" data-hva-cta="generate_ai" data-hva-location="catalog_final">${T.finalCta(precioIA)}</a>
        </div>
      </div>
    </section>
  </main>

  <footer>
    <div class="wrap">
      <span>&copy; ${new Date().getFullYear()} ${BRAND_NAME} · ${T.pie}</span>
      <span><a href="${sitio.inicio}">${T.inicio}</a> · <a href="${sitio.precios}">${T.precios}</a> · <a href="${WHATSAPP_URL}" target="_blank" rel="noopener">WhatsApp</a></span>
    </div>
  </footer>

  <!-- C2: eventos del embudo del catálogo (GA4) -->
  <script>
  (function () {
    function track(name, params) {
      if (typeof gtag === 'function') gtag('event', name, params || {});
    }
    // view_item_list al cargar
    var items = Array.prototype.slice.call(document.querySelectorAll('.card[data-item-slug]')).map(function (c) {
      return { item_id: c.getAttribute('data-item-slug') || '', item_category: c.getAttribute('data-item-event') || '', index: c.getAttribute('data-item-position') || '' };
    });
    track('view_item_list', { item_list_name: ${JSON.stringify(isCategory ? 'catalogo-' + ctx.eventKey : 'catalogo')}, items: items });
    // select_item al tocar una card
    document.addEventListener('click', function (e) {
      var card = e.target.closest ? e.target.closest('.card[data-item-slug]') : null;
      if (!card) return;
      track('select_item', {
        item_id: card.getAttribute('data-item-slug') || '',
        item_category: card.getAttribute('data-item-event') || '',
        index: card.getAttribute('data-item-position') || ''
      });
    });
    // cta_click en CTAs marcados con data-hva
    document.addEventListener('click', function (e) {
      var a = e.target.closest ? e.target.closest('a[data-hva-cta]') : null;
      if (!a) return;
      track('cta_click', { cta: a.getAttribute('data-hva-cta'), location: a.getAttribute('data-hva-location') || '' });
    });
    gtag('event', 'page_view', { page_title: document.title, page_location: location.href });
  })();
  </script>
</body>
</html>`;
}
