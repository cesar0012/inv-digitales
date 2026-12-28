/**
 * ============================================================================
 * PÁGINA EN INGLÉS DE UN DISEÑO PUBLICADO
 * ============================================================================
 * La página EN se guarda en catalogo.product_page_en y solo existe (y solo
 * entra al sitemap) cuando la traducción está completa. Antes se generaba
 * únicamente al recibir la primera visita a /en/catalogo/…: un diseño recién
 * publicado quedaba fuera del sitemap en inglés hasta que alguien abría esa
 * dirección. Esta función la prepara al publicar (o al cambiar los datos de
 * un diseño ya publicado), sin bloquear la respuesta del administrador.
 *
 * La página española es la fuente de verdad: si cambió desde la última
 * traducción (o nunca se tradujo), se vuelve a generar y se guarda.
 * ============================================================================
 */
import { existsSync, readFileSync } from 'fs';
import { rutaDeDatos } from './raizDatos.js';
import { renderProductPage, rutaEnDe, DEFAULT_PUBLIC_URL } from './product-page.js';
import { generarPaginaEn, huellaDePaginaEs, huellaGuardadaEn } from './productPageEn.js';

/**
 * Deja al día la página en inglés de un diseño publicado.
 * @param {import('better-sqlite3').Database} db
 * @param {number} id  id del diseño en catalogo
 * @param {{publicUrl?: string}} opciones
 * @returns {Promise<{actualizada:boolean, vigente?:boolean, completo?:boolean, traducidos?:number, slug?:string, rutaEn?:string}>}
 */
export async function asegurarPaginaEnDeCatalogo(db, id, { publicUrl = '' } = {}) {
  const item = db.prepare('SELECT * FROM catalogo WHERE id = ?').get(id);
  if (!item || item.starred !== 1 || !item.slug) return { actualizada: false };

  let invitationHtml = '';
  try {
    const ruta = rutaDeDatos('storage', 'historico', item.filename);
    if (existsSync(ruta)) invitationHtml = readFileSync(ruta, 'utf8');
  } catch { /* sin invitación: se renderiza con el resto de los datos */ }

  const base = String(publicUrl || DEFAULT_PUBLIC_URL).replace(/\/+$/, '');
  const rutaEs = `/catalogo/${item.slug}`;
  const rutaEn = rutaEnDe(item, rutaEs);
  const htmlEs = renderProductPage(item, { db, publicUrl: base, requestPath: rutaEs, invitationHtml, chrome: false });

  if (item.product_page_en && huellaGuardadaEn(item.product_page_en) === huellaDePaginaEs(htmlEs)) {
    return { actualizada: false, vigente: true, slug: item.slug, rutaEn };
  }

  const config = db.prepare('SELECT html_google_api_key, html_google_model FROM admin_config WHERE id = 1').get() || {};
  const { html, traducidos, completa } = await generarPaginaEn(
    htmlEs,
    { publicUrl: base, slug: item.slug, rutaEn },
    { geminiKey: config.html_google_api_key, geminiModel: config.html_google_model }
  );
  if (!html || !completa || traducidos === 0) {
    return { actualizada: false, completo: false, traducidos, slug: item.slug, rutaEn };
  }
  db.prepare('UPDATE catalogo SET product_page_en = ? WHERE id = ?').run(html, item.id);
  return { actualizada: true, vigente: true, completo: true, traducidos, slug: item.slug, rutaEn };
}
