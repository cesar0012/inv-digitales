/**
 * ============================================================================
 * PÁGINA DE PRODUCTO EN INGLÉS (/en/catalogo/…)
 * ============================================================================
 * Regla del cliente: "Esta invitación fue generada en español pero te la
 * presentamos aquí". La página de producto existe en ES (base, canónica)
 * y EN (traducida), conectadas por hreflang.
 *
 * Flujo: se renderiza la página ES (fuente única de verdad) y se traduce
 * con invitationTranslator (Gemini + caché por hash). Post-proceso:
 *   - <html lang="es"> → "en"
 *   - canonical/og:url → /en/catalogo/…
 *   - hreflang es/en/x-default
 *   - og:locale → en_US
 *   - aviso sobre el idioma del demo (el demo sigue en español)
 * El resultado se guarda en catalogo.product_page_en (se sirve estático;
 * se regenera en cada build-profile).
 * ============================================================================
 */
import { createHash } from 'crypto';
import { traducirInvitacionAIngles } from '../invitationTranslator.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------------------------------------------------------------------------
// La página EN es un espejo de la ES. Guardada, llevaba meses sin actualizar
// cuando la plantilla o los datos del diseño cambiaban. Ahora guarda junto al
// HTML la huella de la página ES de la que nació: si la ES de hoy da otra
// huella, la EN se vuelve a traducir (solo los textos nuevos cuestan llamada).
// ---------------------------------------------------------------------------
export const huellaDePaginaEs = (htmlEs) => createHash('sha1').update(String(htmlEs || '')).digest('hex').slice(0, 16);
const MARCA = /<!-- im-en:([0-9a-f]{16}) -->/;
/** La huella de la página ES con la que se tradujo esta página EN; null si no la trae. */
export const huellaGuardadaEn = (htmlEn) => { const m = MARCA.exec(String(htmlEn || '')); return m ? m[1] : null; };

/**
 * Genera la página EN a partir del HTML ES ya renderizado.
 * @param {string} htmlEs  página ES renderizada con el slug FINAL
 * @param {{publicUrl:string, slug:string, demoLanguage?:string}} ctx
 * @param {{geminiKey:string, geminiModel?:string}} creds
 * @returns {Promise<{html:string, traducidos:number, completa:boolean}>} completa: se tradujo todo
 */
export async function generarPaginaEn(htmlEs, ctx, creds) {
  if (!htmlEs) return { html: '', traducidos: 0, completa: false };
  const tr = await traducirInvitacionAIngles(htmlEs, creds);
  const enUrl = `${ctx.publicUrl}/en/catalogo/${ctx.slug}`;
  const esUrl = `${ctx.publicUrl}/catalogo/${ctx.slug}`;

  let html = tr.html;
  // idioma del documento
  html = html.replace(/<html lang="es">/, '<html lang="en">');
  // canonical y og:url hacia la versión EN
  html = html.replace(/(<link rel="canonical"[^>]*href=")[^"]*(")/, `$1${enUrl}$2`);
  html = html.replace(/(<meta property="og:url" content=")[^"]*(")/, `$1${enUrl}$2`);
  html = html.replace(/(<meta property="og:locale" content=")[^"]*(")/, `$1en_US$2`);
  // hreflang (el bloque ES ya lo trae; se reemplaza completo por el EN)
  html = html.replace(/<link rel="alternate" hreflang="es"[\s\S]*?hreflang="x-default"[^>]*>/,
    `<link rel="alternate" hreflang="es" href="${esUrl}">\n  <link rel="alternate" hreflang="en" href="${enUrl}">\n  <link rel="alternate" hreflang="x-default" href="${esUrl}">`);

  // Aviso del idioma del demo — regla del cliente: "generada en español,
  // te la presentamos aquí". Se inyecta bajo el teléfono del hero (el demo
  // ahora vive en el hero, no en panel desplegable).
  const aviso = `
          <figcaption style="margin-top:12px;text-align:center;font-size:.85rem;color:var(--ink-soft);font-style:italic">
            This invitation was designed in Spanish — we're showing it to you in English here.
            When you create yours, you can write it in English or Spanish.
          </figcaption>`;
  html = html.replace(/(<\/a>\s*<\/figure>)/, `$1${aviso}`);

  // La huella de la página ES, en un comentario junto al DOCTYPE.
  html = html.replace(/^<!DOCTYPE[^>]*>/i, (d) => `${d}\n<!-- im-en:${huellaDePaginaEs(htmlEs)} -->`);

  // Solo se da por completa si quedó entera en inglés (sin lotes fallidos ni
  // textos rechazados): una página a medias no se guarda como definitiva.
  return { html, traducidos: tr.traducidos, completa: !!creds?.geminiKey && !tr.errores && !tr.sinTraducir };
}
