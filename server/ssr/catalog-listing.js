/**
 * ============================================================================
 * LISTADO DEL CATÁLOGO — /catalogo/ y /catalogo/:evento/
 *                           /en/catalogo/ y /en/catalogo/:evento/
 * ============================================================================
 * Mismo diseño que la página de producto (product-page.css) y el mismo marco
 * del sitio (brand.js: encabezado, pie, aviso de cookies y medición que solo
 * arranca con consentimiento). La página se arma sin marco y con sus marcas;
 * el marco se pone al entregarla, en el idioma de la dirección.
 *
 * Compra: ningún enlace público lleva al editor ni al panel. Los botones
 * llevan al catálogo o a los planes del sitio digital. El "Desde $X USD" sale
 * del administrador (Configuración de Planes → "Precio y datos en la web").
 *
 * Cada tarjeta lleva el nombre del diseño y su foto real (la misma de su
 * página). Si a un diseño todavía no se la han hecho, se pide aquí: la tarjeta
 * sale con lo que hay y con la foto en la siguiente visita.
 *
 * Idioma: el mismo listado en español (base: la que toma el SEO, x-default) y
 * en inglés (espejo conectado por hreflang). Los precios y los planes son los
 * mismos; solo cambia el texto.
 * ============================================================================
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { getExploreEvents, nombreDeTarjeta, rutaEnDe, ultimaModificacion, organizacionYSitio, DEFAULT_PUBLIC_URL } from './product-page.js';
import { imagenHero, imagenCompartir, imagenesDelDiseno } from './imagenesDiseno.js';
import { EVENTO_LABELS, eventoEnFrase, listaColores } from './designProfile.js';
import { planesPublicos, planDeIA } from './sitePlans.js';
import { SITIO_PRECIOS, alIngles, eventoEnIngles, fichaEnIngles, parseLista, perfilDe, claveDeEvento } from './catalogLang.js';
import { datosDeChrome, conChrome, CARPETA_EN, MARCA } from './brand.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Textos del listado en cada idioma. `f` es el tipo de evento dentro de la
// frase ("de boda", "de XV años" / "Wedding", "Quinceañera") y `n`, un precio.
// A los XV años se les dice "quinceañera" en inglés (lo que busca la gente en EE. UU.).
const TEXTO = {
  es: {
    saltar: 'Saltar al contenido',
    nav: 'Navegación del catálogo',
    inicio: 'Inicio', catalogo: 'Catálogo', precios: 'Precios', como: 'Cómo funciona',
    tituloListado: () => `Catálogo de invitaciones digitales | ${MARCA.nombre}`,
    tituloCategoria: (f) => `Invitaciones digitales de ${f} | ${MARCA.nombre}`,
    descListado: (e) => `Explora diseños de invitaciones digitales para ${e}. Personalízalas en minutos con tus datos y compártelas por WhatsApp.`,
    descCategoria: (f) => `Invitaciones digitales de ${f} listas para personalizar: cambia nombres, fecha y fotos, y compártela por WhatsApp en minutos.`,
    h1Listado: () => 'Invitaciones digitales para tu celebración',
    h1Categoria: (f) => `Invitaciones digitales de ${f}`,
    leadListado: (e) => `Diseños listos para ${e}. Cada invitación se personaliza en minutos con tus datos y se comparte por WhatsApp.`,
    leadCategoria: (f) => `Diseños de invitaciones digitales de ${f} listos para personalizar con tus datos, tus fotos y tus colores. Tus invitados las abren desde un enlace de WhatsApp, sin descargas.`,
    pagoUnico: 'Pago único por evento',
    desde: (n) => `Desde $${n} USD`,
    ctaElegir: () => 'Elegir un diseño',
    ctaElegirCategoria: (f) => `Ver diseños de ${f}`,
    ctaIA: (n) => `O créalo con IA · desde $${n} USD`,
    pasos: [['Elige un diseño', 'O crea el tuyo con IA'], ['Agrega los datos de tu fiesta', 'Nombres, fecha, lugar y fotos'], ['Compártela por WhatsApp', 'Tus invitados la abren sin descargar nada']],
    pasosTitulo: 'Cómo funciona',
    disenos: () => 'Diseños disponibles',
    disenosCategoria: (f) => `Diseños de ${f}`,
    tocar: (desde) => `Toca un diseño para verlo en vivo y personalizarlo${desde ? ' · ' + desde : ''}.`,
    vacio: 'Aún no hay invitaciones destacadas en el catálogo.',
    verDiseno: 'Ver diseño',
    explorarTitulo: () => 'Explora por tipo de evento',
    explorarTituloCategoria: () => 'Explora otros tipos de invitación',
    finalTitulo: '¿No encuentras el diseño perfecto?',
    finalTexto: 'Describe tu fiesta y la IA crea una invitación única con las secciones que necesites.',
    finalCta: (n) => (n != null ? `Crear mi invitación con IA · desde $${n} USD` : 'Crear mi invitación con IA'),
    migas: 'Migas de pan',
    idioma: 'es-MX', locale: 'es_MX'
  },
  en: {
    saltar: 'Skip to content',
    nav: 'Catalog navigation',
    inicio: 'Home', catalogo: 'Catalog', precios: 'Pricing', como: 'How it works',
    tituloListado: () => `Digital Invitation Catalog | ${MARCA.nombre}`,
    tituloCategoria: (f) => `Digital ${f} Invitations | ${MARCA.nombre}`,
    descListado: (e) => `Explore digital invitation designs for ${e}. Personalize yours in minutes with your details and share it on WhatsApp.`,
    descCategoria: (f) => `Digital ${f} invitations ready to personalize: change the names, date and photos, and share it on WhatsApp in minutes.`,
    h1Listado: () => 'Digital invitations for your celebration',
    h1Categoria: (f) => `${f} digital invitations`,
    leadListado: (e) => `Ready-made designs for ${e}. Each invitation is personalized in minutes with your details and shared on WhatsApp.`,
    leadCategoria: (f) => `${f} digital invitation designs ready to personalize with your details, your photos and your colors. Your guests open them from a WhatsApp link — no downloads.`,
    pagoUnico: 'One-time payment per event',
    desde: (n) => `From $${n} USD`,
    ctaElegir: () => 'Pick a design',
    ctaElegirCategoria: (f) => `See ${f} designs`,
    ctaIA: (n) => `Or create one with AI · from $${n} USD`,
    pasos: [['Pick a design', 'Or create your own with AI'], ['Add your party details', 'Names, date, venue and photos'], ['Share it on WhatsApp', 'Your guests open it without downloading anything']],
    pasosTitulo: 'How it works',
    disenos: () => 'Available designs',
    disenosCategoria: (f) => `${f} designs`,
    tocar: (desde) => `Tap a design to see it live and personalize it${desde ? ' · ' + desde : ''}.`,
    vacio: 'No featured designs in the catalog yet.',
    verDiseno: 'View design',
    explorarTitulo: () => 'Explore by event type',
    explorarTituloCategoria: () => 'Explore other invitation types',
    finalTitulo: 'Can’t find the perfect design?',
    finalTexto: 'Describe your party and AI creates a one-of-a-kind invitation with the sections you need.',
    finalCta: (n) => (n != null ? `Create my invitation with AI · from $${n} USD` : 'Create my invitation with AI'),
    migas: 'Breadcrumb',
    idioma: 'en-US', locale: 'en_US'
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
const jsonSeguro = (obj) => JSON.stringify(obj).replace(/</g, '\\u003c');

const gradientPlaceholder = (c1, c2) => {
  const a = /^#([0-9a-f]{6})$/i.test(String(c1 || '')) ? c1 : '#F0E5D9';
  const b = /^#([0-9a-f]{6})$/i.test(String(c2 || '')) ? c2 : '#A1576A';
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 4 5'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='${a}'/><stop offset='1' stop-color='${b}'/></linearGradient></defs><rect width='4' height='5' fill='url(%23g)'/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27').replace(/%22/g, '"')}`;
};

// Precio mínimo de los planes: "Desde $30 USD". Los planes vienen del
// administrador (Configuración de Planes → "Precio y datos en la web").
const precioDesde = (planes) => (planes.length ? Math.min(...planes.map((p) => p.price)) : null);

// El primer plan que incluye crear el diseño con IA. Se nombra aparte del
// "desde" de los diseños del catálogo: juntos parecían contradecirse.
const precioDeIA = (planes) => { const p = planDeIA(planes); return p ? p.price : null; };

/** "bodas, XV años y cumpleaños": los tipos de evento que hay en la lista, sin repetir. */
const eventosEnLista = (nombres, lang) => {
  const vistos = new Map();
  nombres.forEach((n) => { const k = claveDeEvento(n); if (k && !vistos.has(k)) vistos.set(k, n); });
  const lista = [...vistos.values()].map((n) => (lang === 'en' ? (eventoEnIngles(n) || alIngles(n) || n) : eventoEnFrase(n)));
  if (!lista.length) return lang === 'en' ? 'weddings and quinceañeras' : 'bodas y XV años';
  return lista.length > 1 ? `${lista.slice(0, -1).join(', ')}${lang === 'en' ? ' and ' : ' y '}${lista[lista.length - 1]}` : lista[0];
};

/**
 * @param {Array} items — filas de catalogo con starred=1 (slug, seo_title, title,
 *   event_type, theme, colors, primary_color, secondary_color, filename,
 *   design_profile, created_at; en inglés, también product_page_en)
 * @param {{ publicUrl?: string, eventKey?: string, eventLabel?: string, db?: object, lang?: 'es'|'en', chrome?: boolean }} ctx
 *   eventKey presente ⇒ página de categoría (/catalogo/:evento/), con la carpeta
 *   en español; lang 'en' ⇒ versión en inglés (/en/catalogo/…); chrome false ⇒
 *   la página sin el marco (para traducirla o revisarla).
 */
export function renderCatalogListing(items, ctx = {}) {
  const publicUrl = String(ctx.publicUrl || DEFAULT_PUBLIC_URL).replace(/\/+$/, '');
  const isCategory = !!ctx.eventKey;
  const eventLabel = ctx.eventLabel || 'Invitación';
  const lang = ctx.lang === 'en' ? 'en' : 'es';
  const T = TEXTO[lang];
  const sitio = SITIO_PRECIOS[lang];
  const catalogoUrl = lang === 'en' ? '/en/catalogo/' : '/catalogo/';
  // Las dos direcciones de la misma página (en inglés la carpeta del evento va en inglés).
  const rutaEs = `/catalogo/${isCategory ? `${ctx.eventKey}/` : ''}`;
  const rutaEn = `/en/catalogo/${isCategory ? `${CARPETA_EN[ctx.eventKey] || ctx.eventKey}/` : ''}`;
  const canonical = `${publicUrl}${lang === 'en' ? rutaEn : rutaEs}`;
  const listaId = isCategory ? `catalogo-${ctx.eventKey}` : 'catalogo';

  // El evento dentro de las frases: "de boda", "de XV años" / "Wedding", "Quinceañera".
  const eventoFrase = isCategory
    ? (lang === 'en' ? (eventoEnIngles(ctx.eventKey) || eventoEnIngles(eventLabel) || alIngles(eventLabel) || 'Invitation') : eventoEnFrase(eventLabel))
    : '';
  const tiposDeEvento = eventosEnLista(items.map((i) => i.event_type || String(i.slug || '').split('/')[0]), lang);

  const pageTitle = isCategory ? T.tituloCategoria(eventoFrase) : T.tituloListado();
  const pageDesc = isCategory ? T.descCategoria(eventoFrase) : T.descListado(tiposDeEvento);
  const h1 = isCategory ? T.h1Categoria(eventoFrase) : T.h1Listado();

  const planes = planesPublicos(ctx.db);
  const minimo = precioDesde(planes);
  const precio = minimo != null ? { txt: T.desde(minimo), nota: T.pagoUnico, n: minimo } : null;
  const precioIA = precioDeIA(planes);

  // Qué dice cada tarjeta: el nombre del diseño, su evento y su tema con sus
  // colores. En inglés salen de la página en inglés del diseño (la traducción
  // real) o del diccionario de respaldo si todavía no la tiene.
  const fichas = items.map((item) => {
    const perfil = perfilDe(item);
    const ficha = lang === 'en' ? fichaEnIngles(item) : null;
    const clave = claveDeEvento(item.event_type) || String(item.slug || '').split('/')[0];
    const nombre = ficha ? ficha.nombre : nombreDeTarjeta(item);
    const colores = listaColores(perfil) || parseLista(item.colors);
    const tema = String((perfil.theme && perfil.theme.label) || '') || parseLista(item.theme);
    const descripcion = ficha
      ? ficha.descripcion
      : [tema, colores && colores.toLowerCase() !== tema.toLowerCase() ? colores : ''].filter(Boolean).join(' · ');
    const evento = ficha
      ? ficha.evento
      : String((perfil.event && perfil.event.label) || EVENTO_LABELS[clave] || item.event_type || '');
    return { item, perfil, nombre, descripcion, evento, href: lang === 'en' ? rutaEnDe(item, `/catalogo/${item.slug}`) : `/catalogo/${item.slug}` };
  });

  const cards = fichas.map(({ item, perfil, nombre, descripcion, evento, href }, idx) => {
    // La foto es la de la página del diseño. Si todavía no existe se pide aquí
    // y, mientras, se muestra la de compartir (con el teléfono a la derecha).
    const h = imagenHero(item.filename, publicUrl);
    const og = h ? '' : imagenCompartir(item.slug, publicUrl);
    if (!h) imagenesDelDiseno(item, { perfil }).catch(() => {});
    const src = h ? (h.src800 || h.src) : (og || gradientPlaceholder(item.primary_color, item.secondary_color));
    const alt = lang === 'en' ? `${nombre}: ${evento} invitation` : `${nombre}: invitación de ${eventoEnFrase(evento)}`;
    return `
        <article class="card">
          <img src="${esc(src)}"${h && h.src800 ? ` srcset="${esc(h.src800)} 780w, ${esc(h.src)} 1170w" sizes="(max-width: 879px) 46vw, 260px"` : ''} class="${og ? 'card-img-ancha' : ''}" width="${h ? h.ancho : 390}" height="${h ? h.alto : 760}" alt="${esc(alt)}" loading="${idx < 4 ? 'eager' : 'lazy'}" decoding="async">
          <div class="card-body">
            ${evento ? `<p class="rel">${esc(evento)}</p>` : ''}
            <h3><a href="${esc(href)}" data-im-tarjeta="${idx}">${esc(nombre)}</a></h3>
            <p class="card-dif">${esc(descripcion || (lang === 'en' ? 'Customizable design' : 'Diseño personalizable'))}</p>
            <a class="btn btn-ghost card-cta" href="${esc(href)}" data-im-tarjeta="${idx}">${T.verDiseno}</a>
          </div>
        </article>`;
  }).join('\n');

  // Tipos de evento con diseños publicados (los del pie y los de exploración).
  const explore = ctx.db ? getExploreEvents(ctx.db, lang) : [];
  const exploreOtros = explore.filter((e) => !isCategory || e.key !== ctx.eventKey);
  const exploreHtml = exploreOtros.length ? `
    <section class="sec-tipos" aria-labelledby="tipos">
      <div class="wrap">
        <h2 id="tipos">${isCategory ? T.explorarTituloCategoria() : T.explorarTitulo()}</h2>
        <div class="rule"></div>
        <ul class="pills">
${exploreOtros.map((e) => `          <li><a href="${esc(e.url)}">${esc(e.label)}</a></li>`).join('\n')}
        </ul>
      </div>
    </section>` : '';

  // Última actualización: la del diseño corregido más recientemente.
  const actualizado = items.reduce((mayor, r) => { const d = ultimaModificacion(r); return d > mayor ? d : mayor; }, '');

  const migas = isCategory
    ? [
      { '@type': 'ListItem', position: 1, name: T.inicio, item: sitio.inicio },
      { '@type': 'ListItem', position: 2, name: T.catalogo, item: `${publicUrl}${catalogoUrl}` },
      { '@type': 'ListItem', position: 3, name: h1, item: canonical }
    ]
    : [
      { '@type': 'ListItem', position: 1, name: T.inicio, item: sitio.inicio },
      { '@type': 'ListItem', position: 2, name: T.catalogo, item: canonical }
    ];

  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      ...organizacionYSitio(publicUrl),
      {
        '@type': 'CollectionPage', '@id': `${canonical}#webpage`, url: canonical, name: pageTitle,
        description: pageDesc, inLanguage: T.idioma, isPartOf: { '@id': 'https://digital.invitacionesmodernas.com/#website' },
        about: { '@id': `${canonical}#lista` }, dateModified: actualizado || undefined,
        breadcrumb: { '@id': `${canonical}#breadcrumb` }
      },
      { '@type': 'BreadcrumbList', '@id': `${canonical}#breadcrumb`, itemListElement: migas },
      // La lista de diseños de esta página (cada uno con su dirección propia).
      {
        '@type': 'ItemList', '@id': `${canonical}#lista`, name: h1, numberOfItems: fichas.length,
        itemListElement: fichas.map((f, i) => ({ '@type': 'ListItem', position: i + 1, name: f.nombre, url: `${publicUrl}${f.href}` }))
      }
    ]
  };

  // Lo que mide el marco (brand.js): la lista de diseños que se vio y el que se tocó.
  const datos = {
    pagina: 'listado', lista_id: listaId, lista_nombre: isCategory ? `${T.catalogo} · ${eventoFrase}` : T.catalogo,
    lista: fichas.map((f, i) => ({ item_id: f.item.slug, item_name: f.nombre, item_brand: MARCA.nombre, item_category: f.evento, index: i + 1 })),
    desde: precio ? precio.txt : ''
  };

  const crumbsHtml = isCategory
    ? `<nav class="crumbs" aria-label="${T.migas}"><div class="wrap"><ol>
    <li><a href="${sitio.inicio}">${T.inicio}</a></li>
    <li><a href="${catalogoUrl}">${T.catalogo}</a></li>
    <li aria-current="page">${esc(eventoFrase)}</li>
  </ol></div></nav>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="${T.idioma}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(pageTitle)}</title>
  <meta name="description" content="${esc(pageDesc)}">
  <link rel="canonical" href="${esc(canonical)}">
  <meta name="robots" content="index, follow, max-image-preview:large">
  <link rel="alternate" hreflang="es-MX" href="${esc(publicUrl + rutaEs)}">
  <link rel="alternate" hreflang="en-US" href="${esc(publicUrl + rutaEn)}">
  <link rel="alternate" hreflang="x-default" href="${esc(publicUrl + rutaEs)}">
  <link rel="icon" href="/favicon.ico" sizes="48x48">
  <link rel="icon" type="image/png" href="/icon-192.png" sizes="192x192">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${esc(MARCA.nombre)}">
  <meta property="og:locale" content="${T.locale}">
  <meta property="og:locale:alternate" content="${lang === 'en' ? 'es_MX' : 'en_US'}">
  <meta property="og:title" content="${esc(pageTitle)}">
  <meta property="og:description" content="${esc(pageDesc)}">
  <meta property="og:url" content="${esc(canonical)}">
  <meta name="twitter:card" content="summary">
  <script type="application/ld+json">${jsonSeguro(schema)}</script>
  <style>${css()}</style>
  <style>.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}.cards--catalog{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.cards--catalog .card img{aspect-ratio:390/760;object-fit:contain;object-position:center top}.cards--catalog .card img.card-img-ancha{object-fit:cover;object-position:100% 50%}.cards--catalog .card-body{padding:12px 14px 16px}.cards--catalog .card-dif{font-size:.82rem}.cards--catalog .card-cta{margin-top:10px;font-size:.86rem;min-height:40px}@media(min-width:880px){.cards--catalog{grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:20px}.cards--catalog .card-body{padding:16px 18px 20px}.cards--catalog .card-dif{font-size:.85rem}.cards--catalog .card-cta{font-size:.9rem;min-height:44px}}</style>
  <!--im:chrome:head--><!--/im:chrome:head-->
</head>
<body data-im-pagina="listado">
  <a class="skip" href="#contenido">${T.saltar}</a>
  <!--im:chrome:encabezado--><!--/im:chrome:encabezado-->
  ${crumbsHtml}
  <main id="contenido">
    <section class="hero" style="text-align:center;padding-top:${isCategory ? '24px' : 'clamp(40px,6vw,72px)'}" aria-labelledby="cat-h">
      <div class="wrap">
        <span class="eyebrow">${isCategory ? `${T.catalogo} · ${esc(eventoFrase)}` : T.catalogo}</span>
        <h1 id="cat-h" style="font-size:clamp(2rem,5vw,3.4rem)">${esc(h1)}</h1>
        <div class="lead" style="max-width:640px;margin:0 auto 20px">
          <p>${esc(isCategory ? T.leadCategoria(eventoFrase) : T.leadListado(tiposDeEvento))}</p>
        </div>
        ${precio ? `<p class="cat-precio" style="margin:0 0 24px"><strong>${esc(precio.txt)}</strong> · ${esc(precio.nota)}</p>` : ''}
        <!-- Dos caminos, cada uno con su precio claro: elegir un diseño de este
             catálogo (el "desde" de arriba) o crearlo con IA (plan aparte). -->
        <div class="cta-row" style="justify-content:center">
          <a class="btn btn-primary" href="#disenos" data-im-cta="pick_design" data-im-loc="catalog_hero">${esc(isCategory ? T.ctaElegirCategoria(eventoFrase) : T.ctaElegir())}</a>
          ${precioIA != null ? `<a class="btn btn-ghost" href="${esc(sitio.precios)}" data-im-cta="generate_ai" data-im-loc="catalog_hero">${T.ctaIA(precioIA)}</a>` : ''}
        </div>
      </div>
    </section>

    <section class="alt" aria-labelledby="como-h" style="padding:clamp(28px,4vw,44px) 0">
      <div class="wrap">
        <h2 id="como-h" class="sr-only">${T.pasosTitulo}</h2>
        <ol class="steps steps--3">
          ${T.pasos.map(([titulo, nota]) => `<li><strong>${esc(titulo)}</strong><small>${esc(nota)}</small></li>`).join('\n          ')}
        </ol>
      </div>
    </section>

    <section class="alt" id="disenos" aria-labelledby="grid-h" style="padding-top:0">
      <div class="wrap">
        <h2 id="grid-h" style="text-align:center">${esc(isCategory ? T.disenosCategoria(eventoFrase) : T.disenos())}</h2>
        <div class="rule" style="margin:0 auto 20px"></div>
        <p style="text-align:center;color:var(--ink-soft);max-width:520px;margin:0 auto 32px">${esc(T.tocar(precio ? (lang === 'en' ? precio.txt : precio.txt.replace(/^Desde/, 'desde')) : ''))}</p>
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
          <a class="btn btn-primary" href="${esc(sitio.precios)}" data-im-cta="generate_ai" data-im-loc="catalog_final">${T.finalCta(precioIA)}</a>
        </div>
      </div>
    </section>
  </main>
  <script type="application/json" id="im-datos">${jsonSeguro(datos)}</script>
  ${datosDeChrome({ eventos: explore.map((e) => ({ key: e.key, url: e.url, label: e.label })), actualizado, rutaEn })}
  <!--im:chrome:pie--><!--/im:chrome:pie-->
  <!--im:chrome:cuerpo--><!--/im:chrome:cuerpo-->
</body>
</html>`;

  return ctx.chrome === false ? html : conChrome(html, { lang, rutaEs, rutaEn, pagina: 'listado' });
}
