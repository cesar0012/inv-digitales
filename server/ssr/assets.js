/**
 * Recursos públicos de las páginas del catálogo (CSS y JS externos).
 * Antes iban dentro de cada HTML; ahora se sirven aparte para poder usar una
 * Content-Security-Policy estricta (sin scripts ni estilos inline).
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { createHash } from 'crypto';
import { cssChrome } from './brand.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Estilos propios del listado y su categoría (antes iban en dos <style> inline).
const CSS_LISTADO = `
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
.cat-hero{text-align:center;padding-top:clamp(40px,6vw,72px)}
.cat-hero--categoria{padding-top:24px}
.cat-hero h1{font-size:clamp(2rem,5vw,3.4rem)}
.cat-hero .lead{max-width:640px;margin:0 auto 20px}
.cat-hero .cat-precio{margin:0 0 24px}
.cat-hero .cta-row{justify-content:center}
.cat-pasos{padding:clamp(28px,4vw,44px) 0}
.cat-disenos{padding-top:0}
.cat-disenos #grid-h{text-align:center}
.cat-regla{margin:0 auto 20px}
.cat-tocar{text-align:center;color:var(--ink-soft);max-width:520px;margin:0 auto 32px}
.cat-vacio{text-align:center;color:var(--ink-soft);grid-column:1/-1}
.cat-final-cta{justify-content:center}
.cards--catalog{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.cards--catalog .card img{aspect-ratio:390/760;object-fit:contain;object-position:center top}
.cards--catalog .card img.card-img-ancha{object-fit:cover;object-position:100% 50%}
.cards--catalog .card-body{padding:12px 14px 16px}
.cards--catalog .card-dif{font-size:.82rem}
.cards--catalog .card-cta{margin-top:10px;font-size:.86rem;min-height:40px}
@media(min-width:880px){
  .cards--catalog{grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:20px}
  .cards--catalog .card-body{padding:16px 18px 20px}
  .cards--catalog .card-dif{font-size:.85rem}
  .cards--catalog .card-cta{font-size:.9rem;min-height:44px}
}
`;

let _cssBase = null;
const cssBase = () => {
  if (_cssBase === null) {
    try { _cssBase = readFileSync(join(__dirname, 'product-page.css'), 'utf8'); }
    catch { _cssBase = ''; }
  }
  return _cssBase;
};

export const cssPublico = () => `${cssBase()}\n${cssChrome}\n${CSS_LISTADO}`;
const version = () => createHash('sha1').update(cssPublico()).digest('hex').slice(0, 10);
export const CSS_PUBLICO = cssPublico();
export const CSS_PUBLICO_URL = `/catalogo.css?v=${version()}`;
