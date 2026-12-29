/**
 * ============================================================================
 * PÁGINA DE PRODUCTO EN INGLÉS (/en/catalogo/…)
 * ============================================================================
 * Regla del cliente: "Esta invitación fue generada en español pero te la
 * presentamos aquí". La página de producto existe en ES (base, canónica)
 * y EN (traducida), conectadas por hreflang.
 *
 * Flujo: se renderiza la página ES (fuente única de verdad) y se traduce
 * con invitationTranslator (Gemini + caché por texto). Post-proceso:
 *   - <html lang="es-MX"> → "en-US"
 *   - canonical/og:url → la dirección en inglés
 *   - hreflang es-MX / en-US / x-default
 *   - og:locale → en_US
 *   - datos estructurados traducidos y con sus direcciones en inglés
 *   - si el demo ya tiene versión en inglés, los enlaces al demo llevan
 *     ?lang=en y no se muestra el aviso; si falta, el aviso explica que el
 *     demo sigue en español
 *
 * El marco del sitio (encabezado, pie, cookies, medición: brand.js) NO se
 * traduce: se quita antes de traducir y se vuelve a poner en inglés al
 * entregar la página. Así el HTML guardado (y su huella) no depende del marco.
 * ============================================================================
 */
import { createHash } from 'crypto';
import { traducirInvitacionAIngles, traducirTextos } from '../invitationTranslator.js';
import { sinChrome, conMarcadores, CARPETA_EN } from './brand.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------------------------------------------------------------------------
// La página EN es un espejo de la ES. Guardada, llevaba meses sin actualizar
// cuando la plantilla o los datos del diseño cambiaban. Ahora guarda junto al
// HTML la huella de la página ES de la que nació: si la ES de hoy da otra
// huella, la EN se vuelve a traducir (solo los textos nuevos cuestan llamada).
// La huella se saca SIN el marco: cambiar el marco no vuelve a traducir nada.
// ---------------------------------------------------------------------------
// La versión dentro de la huella invalida las páginas EN guardadas antes de
// que el demo del catálogo también tuviera versión en inglés.
export const VERSION_HUELLA = 'demo-en-1|';
export const huellaDePaginaEs = (htmlEs) => createHash('sha1').update(VERSION_HUELLA + sinChrome(htmlEs)).digest('hex').slice(0, 16);
const MARCA = /<!-- im-en:([0-9a-f]{16}) -->/;
/** La huella de la página ES con la que se tradujo esta página EN; null si no la trae. */
export const huellaGuardadaEn = (htmlEn) => { const m = MARCA.exec(String(htmlEn || '')); return m ? m[1] : null; };

// Claves de los datos estructurados cuyo texto se traduce (lo demás son
// direcciones, importes, códigos o idiomas).
const TRADUCIR = new Set(['name', 'description', 'caption', 'text', 'category', 'color']);

/**
 * Traduce los datos estructurados de la página y los deja apuntando a las
 * direcciones en inglés. Si algo falla, se dejan como estaban.
 */
async function traducirDatosEstructurados(html, u, creds) {
  // El tipo correcto es "application/ld+json" (con +): si aquí se escribe
  // otra cosa, los datos se quedan en español sin que nada lo avise.
  const m = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html);
  if (!m) return { html, traducidos: 0 };
  let datos;
  try { datos = JSON.parse(m[1]); } catch { return { html, traducidos: 0 }; }

  const textos = [];
  const direcciones = [];
  const visitar = (nodo) => {
    if (Array.isArray(nodo)) { nodo.forEach(visitar); return; }
    if (!nodo || typeof nodo !== 'object') return;
    for (const [k, v] of Object.entries(nodo)) {
      if (typeof v === 'string') {
        if (TRADUCIR.has(k) && /[a-záéíóúñü]/i.test(v) && !/^https?:|^#|^[A-Z]{2}(-[A-Z]{2})?$/.test(v)) textos.push({ nodo, k, v });
        else if ((k === 'url' || k === '@id' || k === 'item') && /^https?:\/\//.test(v)) direcciones.push({ nodo, k, v });
      } else visitar(v);
    }
  };
  visitar(datos);
  const traducciones = await traducirTextos(textos.map((t) => t.v), creds);
  textos.forEach((t, i) => { if (traducciones[i] && traducciones[i] !== t.v) t.nodo[t.k] = traducciones[i]; });

  const esUrl = u.esUrl;
  const enUrl = u.enUrl;
  const cat = `${u.publicUrl}/catalogo/`;
  const urlEn = (s) => {
    if (s === u.inicioEs) return u.inicioEn;
    if (s === cat) return `${u.publicUrl}/en/catalogo/`;
    if (s === `${cat}${u.eventoKey}/`) return `${u.publicUrl}/en/catalogo/${CARPETA_EN[u.eventoKey] || u.eventoKey}/`;
    if (s.startsWith(esUrl)) return enUrl + s.slice(esUrl.length);
    return s;
  };
  direcciones.forEach((d) => { d.nodo[d.k] = urlEn(d.v); });
  // La página en inglés declara su idioma y de qué página es traducción.
  const ajustar = (nodo) => {
    if (Array.isArray(nodo)) { nodo.forEach(ajustar); return; }
    if (!nodo || typeof nodo !== 'object') return;
    if (nodo['@type'] === 'WebPage' || nodo['@type'] === 'ImageObject') nodo.inLanguage = 'en-US';
    if (nodo['@type'] === 'WebPage') { delete nodo.workTranslation; nodo.translationOfWork = { '@id': `${esUrl}#webpage` }; }
    Object.values(nodo).forEach(ajustar);
  };
  ajustar(datos);

  return {
    html: html.replace(m[0], () => `<script type="application/ld+json">${JSON.stringify(datos).replace(/</g, '\\u003c')}</script>`),
    traducidos: traducciones.filter((t, i) => t !== textos[i].v).length
  };
}

/**
 * Genera la página EN a partir del HTML ES ya renderizado.
 * @param {string} htmlEs  página ES renderizada con la dirección FINAL
 * @param {{publicUrl:string, slug:string, rutaEn?:string, eventoKey?:string}} ctx
 * @param {{geminiKey:string, geminiModel?:string}} creds
 * @returns {Promise<{html:string, traducidos:number, completa:boolean}>} completa: se tradujo todo
 */
export async function generarPaginaEn(htmlEs, ctx, creds) {
  if (!htmlEs) return { html: '', traducidos: 0, completa: false };
  const base = sinChrome(htmlEs);
  const tr = await traducirInvitacionAIngles(base, creds);
  const esUrl = `${ctx.publicUrl}/catalogo/${ctx.slug}`;
  const enUrl = `${ctx.publicUrl}${ctx.rutaEn || `/en/catalogo/${ctx.slug}`}`;

  let html = conMarcadores(tr.html);
  // idioma del documento
  html = html.replace(/<html([^>]*) lang="es-MX"/, '<html$1 lang="en-US"');
  // canonical y og:url hacia la versión EN
  html = html.replace(/(<link rel="canonical"[^>]*href=")[^"]*(")/, `$1${esc(enUrl)}$2`);
  html = html.replace(/(<meta property="og:url" content=")[^"]*(")/, `$1${esc(enUrl)}$2`);
  html = html.replace(/(<meta property="og:locale" content=")[^"]*(")/, `$1en_US$2`);
  html = html.replace(/(<meta property="og:locale:alternate" content=")[^"]*(")/, `$1es_MX$2`);
  // hreflang (el bloque ES ya lo trae; se reemplaza completo por el EN)
  html = html.replace(/<link rel="alternate" hreflang="es-MX"[^>]*>\s*<link rel="alternate" hreflang="en-US"[^>]*>\s*<link rel="alternate" hreflang="x-default"[^>]*>/,
    `<link rel="alternate" hreflang="es-MX" href="${esc(esUrl)}">\n  <link rel="alternate" hreflang="en-US" href="${esc(enUrl)}">\n  <link rel="alternate" hreflang="x-default" href="${esc(esUrl)}">`);

  // Los enlaces internos del cuerpo llevan a páginas en inglés (con la carpeta
  // del evento en inglés: /catalogo/xv-anos/… → /en/catalogo/quinceanera/…) y
  // el sitio de precios abre en su versión en inglés.
  const i = html.indexOf('</head>');
  if (i >= 0) {
    html = html.slice(0, i) + html.slice(i)
      .replace(/href="\/catalogo(\/([a-z0-9-]+))?(\/[^"]*)?"/g, (m, completo, carpeta, resto) => (carpeta
        ? `href="/en/catalogo/${CARPETA_EN[carpeta] || carpeta}${resto || '/'}"`
        : 'href="/en/catalogo/"'))
      // (También las direcciones con una sección: "…/es-us/#calculadora".)
      .replace(/href="https:\/\/digital\.invitacionesmodernas\.com\/es-us\/([^"]*)"/g, 'href="https://digital.invitacionesmodernas.com/en-us/$1"');
  }

  // Datos estructurados en inglés.
  const ld = await traducirDatosEstructurados(html, {
    esUrl, enUrl, publicUrl: ctx.publicUrl, eventoKey: ctx.eventoKey || String(ctx.slug).split('/')[0],
    inicioEs: 'https://digital.invitacionesmodernas.com/es-us/', inicioEn: 'https://digital.invitacionesmodernas.com/en-us/'
  }, creds);
  html = ld.html;

  // Si el demo también tiene versión en inglés, todos los enlaces al demo
  // (iframe, "Ver la invitación en vivo") abren la versión ?lang=en y sobra
  // el aviso de que la invitación está en español. Si aún no hay demo EN, se
  // conserva el aviso y los enlaces al demo en español.
  if (ctx.demoEn) {
    html = html.replace(/\/preview\/([A-Za-z0-9._-]+\.html)(?!\?)/g, '/preview/$1?lang=en');
  } else {
    const aviso = `
          <p class="hero-pie" lang="en">This invitation was designed in Spanish — we're showing it to you in English here. When you create yours, you can write it in English or Spanish.</p>`;
    html = html.replace(/(<p class="hero-pie"[^>]*>[\s\S]*?<\/p>)/, `$1${aviso}`);
  }

  // En inglés se dice "Cowgirl" en todos lados (el título ya lo decía y el
  // cuerpo salía como "Western-style"): un solo término para el diseño vaquero.
  html = html
    .replace(/\bWestern[\s-]style\b/gi, 'Cowgirl')
    .replace(/\bWestern\b/g, 'Cowgirl')
    .replace(/\bwestern\b/g, 'cowgirl');
  // La calculadora del sitio de precios en inglés usa el ancla #calculator.
  html = html.replace(/#calculadora\b/g, '#calculator');

  // La huella de la página ES, en un comentario junto al DOCTYPE.
  html = html.replace(/^<!DOCTYPE[^>]*>/i, (d) => `${d}\n<!-- im-en:${huellaDePaginaEs(htmlEs)} -->`);

  // Solo se da por completa si quedó entera en inglés (sin lotes fallidos ni
  // textos rechazados): una página a medias no se guarda como definitiva.
  return { html, traducidos: tr.traducidos + ld.traducidos, completa: !!creds?.geminiKey && !tr.errores && !tr.sinTraducir };
}
