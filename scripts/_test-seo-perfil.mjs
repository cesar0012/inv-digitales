// Test de las páginas de producto del catálogo (SEO): lo que se lee de la
// invitación, cómo se redacta, lo que la página declara para buscadores y cómo
// nace la versión en inglés. Sin red: la invitación es fija y reproduce la
// estructura del rack (secciones con <style>, <script> y títulos propios del
// diseño) y la traducción se simula. La base de datos es temporal.
//
//   node scripts/_test-seo-perfil.mjs
import { createRequire } from 'module';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

// Los módulos del servidor abren la base de datos al cargarse: que sea una
// temporal y no la del proyecto.
const dirTemporal = mkdtempSync(join(tmpdir(), 'im-seo-perfil-'));
process.env.DATA_DIR = dirTemporal;

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
const { extraerPerfilDiseno, construirSeoDesdePerfil, construirZonaDeDiseno, sujetoDeEvento, eventoEnFrase, listaDeSecciones } = await import('../server/ssr/designProfile.js');
const { renderProductPage, renderCatalogNotFound } = await import('../server/ssr/product-page.js');
const { renderCatalogListing } = await import('../server/ssr/catalog-listing.js');
const { generarPaginaEn, huellaDePaginaEs, huellaGuardadaEn } = await import('../server/ssr/productPageEn.js');
const { conChrome, scriptChrome } = await import('../server/ssr/brand.js');

let fallos = 0;
const check = (ok, nombre) => { if (!ok) fallos++; console.log(`  ${ok ? '✓' : '✗ FALLO'} ${nombre}`); };

// Una invitación de muestra: ocho secciones como las del rack. La portada trae
// en su <script> una frase partida con '+' (lo que se coló en producción como
// "frase del diseño") y los títulos de las secciones son los de la muestra.
const abre = (clave, etiqueta = 'p') => `<${etiqueta} data-gemini-id="mod-${clave}__${clave}__${etiqueta}-1" memory_type="text" memory_usage="custom" memory_key="${clave}">`;
const k = (clave, etiqueta = 'p', texto = '') => `${abre(clave, etiqueta)}${texto}</${etiqueta}>`;
const seccion = (id, interior) => `<section data-gemini-id="${id}"><style>[data-gemini-id="${id}"] h2{display:block}</style><script>var t = '“' + parts[0].trim() + '”'; if (a < b) { c(); }</script>${interior}</section>`;
const INVITACION_XV = `<!DOCTYPE html><html lang="es"><head><style>:root{--primary-color:#1f1f1f;--accent-color:#b89a63;}</style></head><body>
${seccion('portada-nombre', `${k('portada-intro', 'p', 'Había una vez… mis XV años')}${k('portada-nombre', 'h1', 'Nombre Apellido')}${k('portada-invitacion', 'p', 'Te invito a vivir el baile real de mi cuento de hadas')}`)}
${seccion('padres-padre', `${k('padres-titulo', 'h2', 'Mis Padres')}</h2>`)}
${seccion('countdown-cenicienta', `${k('countdown-titulo', 'h2', 'Antes de la Medianoche')}</h2><span data-countdown-unit="days">000</span>`)}
${seccion('itinerario-agenda', `${k('itinerario-titulo', 'h2', 'Camino al Palacio')}</h2><h3>Misa de Acción de Gracias</h3><h3>El Vals Real</h3>`)}
${seccion('ubicacion-mapa', `${k('ubicacion-titulo', 'h2', 'El Palacio')}</h2>`)}
${seccion('padrinos-cenicienta', `${k('padrinos-titulo', 'h2', 'Mis Padrinos')}</h2>`)}
${seccion('confirmacion-texto', `${k('confirmacion-titulo', 'h2', 'Confirma tu Asistencia')}</h2>`)}
</body></html>`;
const INVITACION_BODA = INVITACION_XV
  .replace('Había una vez… mis XV años', 'Nuestra boda').replace('mis XV años', 'nuestra boda')
  .replace('Te invito a vivir el baile real de mi cuento de hadas', 'Hay historias que se escriben mirando el horizonte');
// La misma, sin la sección de confirmación de asistencia.
const INVITACION_SIN_CONFIRMAR = INVITACION_XV.replace(/<section data-gemini-id="confirmacion-texto">[\s\S]*?<\/section>/, '');

console.log('1. Lo que se lee de la invitación');
const perfil = extraerPerfilDiseno(INVITACION_XV, { filename: 'xv.html', title: 'XV Años - Elegante', event_type: 'XV Años', slug: 'xv-anos/x' });
check(perfil.event.key === 'xv-anos' && perfil.event.label === 'XV años', `evento: ${perfil.event.key} / ${perfil.event.label}`);
check(perfil.colors.main.map((c) => c.hex).join(',') === '#1f1f1f,#b89a63' && perfil.colors.main.map((c) => c.name).join(',') === 'negro,dorado', `colores reales del CSS: ${perfil.colors.main.map((c) => `${c.name} ${c.hex}`).join(', ')}`);
// La frase que invita va primero; el anuncio del evento ("Había una vez… mis XV años"), después.
check(perfil.signature_lines.join(' | ') === 'Te invito a vivir el baile real de mi cuento de hadas | Había una vez… mis XV años', `frases de la portada: ${JSON.stringify(perfil.signature_lines)}`);
check(perfil.signature_lines.every((t) => !/[+(){};]/.test(t)), 'ninguna frase es código del <script> de la sección');
check(perfil.sections_actual.map((s) => s.key).join(',') === 'portada,padres,countdown,itinerario,ubicacion,padrinos,confirmacion', `secciones: ${perfil.sections_actual.map((s) => s.key).join(',')}`);
check(perfil.itinerary_sample.join(' | ') === 'Misa de Acción de Gracias | El Vals Real', `itinerario: ${perfil.itinerary_sample.join(' | ')}`);

console.log('2. Título, descripción y H1');
const seo = construirSeoDesdePerfil(perfil);
console.log(`   título:  ${seo.title}\n   H1:      ${seo.h1}\n   descripción (${seo.meta.length}): ${seo.meta}`);
check(seo.title === 'Invitación Digital para tus XV años con Cuento de hadas' && seo.title.length <= 60, `el título nombra el evento y el tema, entero y en 60 caracteres (${seo.title.length})`);
check(seo.h1 === 'Invitación de XV años con tema de cuento de hadas en negro y dorado' && new Set([seo.title, seo.h1, seo.meta]).size === 3, 'el H1 es distinto del título y de la descripción, y trae el tema y los colores');
check(!/\bxv años/.test(seo.title + seo.meta + seo.h1) && (seo.title + seo.meta + seo.h1).includes('XV años'), '"XV" va con mayúscula en el título, la descripción y el H1');
check(seo.meta.length <= 155 && /[.!?]$/.test(seo.meta), 'la descripción cabe en 155 caracteres y termina en punto');
check(/con padres, cuenta regresiva e itinerario\./.test(seo.meta), 'nombra las secciones (no los títulos sueltos de la muestra) y usa "e" antes de "itinerario"');
{
  // La descripción complementa al H1, no lo repite: cuando mucho la mitad de sus palabras.
  const palabras = (t) => new Set(t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !['con', 'para', 'los', 'las', 'una', 'del', 'que', 'por'].includes(w)));
  const pDesc = palabras(seo.meta), pTitulo = palabras(seo.h1);
  const comunes = [...pDesc].filter((w) => pTitulo.has(w)).length;
  check(comunes / pDesc.size <= 0.5, `la descripción no repite el H1 (${comunes}/${pDesc.size} palabras en común)`);
}
check(!/había una vez|antes de la medianoche|camino al palacio|el palacio/i.test(seo.meta), 'ningún título de la muestra dentro de la descripción');
check(seo.primary_query === 'invitación digital XV años cuento de hadas', `intención de búsqueda: ${seo.primary_query}`);
// Un tema largo no cabe en el título: entra entero o no entra (nunca a media
// frase); en su lugar van los colores.
const largo = construirSeoDesdePerfil({ ...perfil, theme: { key: 'x', label: 'Cerezos en flor bajo un cielo de primavera' }, colors: { main: [{ name: 'rosa', hex: '#ff0000' }, { name: 'beige', hex: '#f5cba7' }, { name: 'dorado', hex: '#d4af37' }] } });
check(largo.meta.length <= 155 && /[.!?]$/.test(largo.meta), `descripción larga (${largo.meta.length}): termina en una oración completa — "${largo.meta.slice(-40)}"`);
check(largo.title === 'Invitación Digital para tus XV años en rosa, beige y dorado' && largo.title.length <= 60, `título con tema largo: queda entero, con los colores — "${largo.title}" (${largo.title.length})`);
check(/en rosa, beige y dorado/.test(largo.h1), `tres colores se unen con comas en el H1: "${largo.h1}"`);
const boda = extraerPerfilDiseno(INVITACION_BODA, { filename: 'b.html', title: 'Boda - Elegante', event_type: 'Boda', slug: 'boda/x' });
const seoBoda = construirSeoDesdePerfil({ ...boda, colors: { main: [] } });
check(seoBoda.title === 'Invitación Digital para tu boda | Desde $30 USD', `cuando cabe, el título trae el precio de los planes — "${seoBoda.title}"`);
const sinPlanes = construirSeoDesdePerfil(perfil, []);
check(!/Infinity|NaN/.test(sinPlanes.title + sinPlanes.meta + sinPlanes.h1) && !/\$/.test(sinPlanes.title), `sin ningún plan con precio, no aparece "$Infinity" ni un precio vacío — "${sinPlanes.title}"`);
check(!/\$|desde/.test(construirZonaDeDiseno(perfil, []).hero), 'el texto del héroe no lleva precio (va en su propia línea)');

console.log('3. Redacción según el evento');
const igual = (a, b, nombre) => check(a === b, `${nombre}${a === b ? '' : ` — salió "${a}"`}`);
igual(sujetoDeEvento('XV años'), 'unos XV años', 'XV');
igual(sujetoDeEvento('Boda'), 'una boda', 'boda');
igual(sujetoDeEvento('Cumpleaños'), 'un cumpleaños', 'cumpleaños');
igual(sujetoDeEvento('Baby shower'), 'un baby shower', 'baby shower');
igual(sujetoDeEvento('Primera comunión'), 'una primera comunión', 'primera comunión');
igual(eventoEnFrase('XV Años'), 'XV años', 'evento en minúsculas');
igual(listaDeSecciones(['padres', 'countdown', 'itinerario']), 'padres, cuenta regresiva e itinerario', 'lista de secciones');
igual(listaDeSecciones(['portada', 'padres', 'ubicacion'], 3, true), 'la portada, los padres y la ubicación con mapa', 'lista con artículo');
igual(construirZonaDeDiseno(perfil, []).alt, 'Invitación digital de XV años Cuento de hadas en negro y dorado', 'texto alternativo de la foto del diseño');

console.log('4. Página de producto');
// Lo que el administrador guarda de cada plan: lo que se ve en la web.
const db = new Database(':memory:');
db.exec(`CREATE TABLE plan_config (plan_slug TEXT, plan_name TEXT, generation_credits INTEGER, iteration_credits INTEGER, price REAL, is_active INTEGER, precio_web REAL, invitaciones_web INTEGER, extra_invitaciones INTEGER, extra_precio REAL, disenos_ia INTEGER, cambios_diseno INTEGER, created_at TEXT);
CREATE TABLE catalogo (id INTEGER PRIMARY KEY, filename TEXT, title TEXT, event_type TEXT, theme TEXT, colors TEXT, tags TEXT, primary_color TEXT, secondary_color TEXT, starred INTEGER, slug TEXT, slug_en TEXT, old_slug TEXT, product_page_en TEXT, created_at TEXT, seo_title TEXT, meta_description TEXT, h1 TEXT, design_profile TEXT);
INSERT INTO plan_config VALUES ('premium','Plan Premium',10,20,100,1,100,200,25,2,5,20,'2026-12-09 10:00:00');
INSERT INTO plan_config VALUES ('catalog','Catálogo',0,0,30,1,30,100,0,0,0,0,'2026-12-09 10:00:01');
INSERT INTO plan_config VALUES ('creative','Creativa',2,10,55,1,55,100,25,2,2,10,'2026-12-09 10:00:02');`);
const fila = (extra) => ({ id: 1, filename: 'xv.html', title: 'XV Años - Elegante', event_type: 'XV Años', theme: 'Elegante', colors: '[]', tags: '["elegante"]', primary_color: '', secondary_color: '', starred: 1, slug: 'xv-anos/invitacion-digital-elegante-habia-una-vez', created_at: '2026-12-09 20:00:00', seo_title: '', meta_description: '', h1: '', design_profile: null, ...extra });
const PUBLICO = 'https://generador.invitacionesmodernas.com';
const rutaEs = '/catalogo/xv-anos/invitacion-digital-elegante-habia-una-vez';
const rutaEn = '/en/catalogo/quinceanera/invitacion-digital-elegante-habia-una-vez';
// Igual que el servidor: la página sale sin marco y el marco se agrega al entregarla.
const pagina = (item, c = {}, marco = {}) => conChrome(renderProductPage(item, { db, publicUrl: PUBLICO, requestPath: rutaEs, invitationHtml: INVITACION_XV, chrome: false, ...c }), { lang: 'es', rutaEs, rutaEn, pagina: 'producto', ...marco });
const texto = (s) => String(s || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const visible = (html) => texto(html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, ''));
const ld = (html) => JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)[1])['@graph'];
const hx = pagina(fila());
const nodos = Object.fromEntries(ld(hx).map((n) => [n['@type'], n]));
console.log(`   <title>: ${texto(/<title[^>]*>([\s\S]*?)<\/title>/.exec(hx)[1])}\n   H1: ${texto(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(hx)[1])}`);
check(/<title[^>]*>/.exec(hx)[0] && texto(/<title[^>]*>([\s\S]*?)<\/title>/.exec(hx)[1]) === seo.title, 'el <title> es el del perfil');
check(/<meta name="description" content="([^"]*)"/.exec(hx)[1] === seo.meta, 'la meta description es la del perfil, completa');
check(texto(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(hx)[1]) === seo.h1 && (hx.match(/<h1[\s>]/g) || []).length === 1, 'el H1 es el del perfil y hay uno solo');
check(/<html lang="es-MX"/.test(hx), 'la página se declara en español de México');
check(/<link rel="canonical" href="([^"]*)"/.exec(hx)[1] === PUBLICO + rutaEs, 'la dirección canónica es la de la página');
check(new RegExp(`hreflang="es-MX" href="${PUBLICO}${rutaEs}"`).test(hx) && new RegExp(`hreflang="en-US" href="${PUBLICO}${rutaEn}"`).test(hx) && new RegExp(`hreflang="x-default" href="${PUBLICO}${rutaEs}"`).test(hx), 'declara su versión en español, la carpeta en inglés y el valor por omisión');
check(texto(/<h3 class="sub-porque">([\s\S]*?)<\/h3>/.exec(hx)[1]) === 'Por qué funciona para tu fiesta de XV años', `"Por qué funciona para…": "${texto(/<h3 class="sub-porque">([\s\S]*?)<\/h3>/.exec(hx)[1])}"`);
check(/<li><a href="\/catalogo\/xv-anos\/"[^>]*>XV años<\/a><\/li>\s*<li aria-current="page" data-im-nombre>Cuento de hadas<\/li>/.test(hx), 'la miga de pan nombra el evento y el diseño');
check(!/\bxv años/.test(visible(hx)), 'ninguna "xv" en minúscula en el texto visible');
check(!/trim\(\)|parts\[0\]/.test(hx), 'no queda rastro del código del módulo');
const heroe = texto(/<p class="lead"[^>]*>([\s\S]*?)<\/p>/.exec(hx)[1]);
check(/cuenta regresiva/.test(heroe) && !/había una vez/i.test(heroe) && !/\$/.test(heroe), `texto del héroe: "${heroe.slice(0, 150)}…"`);
check(/<p class="hero-precio">Desde <strong>\$30 USD<\/strong> · pago único<\/p>/.test(hx), 'el precio inicial va en su propia línea, tomado del plan más barato');
const sobre = visible(hx).slice(visible(hx).indexOf('El diseño completo'));
check(/portada/.test(sobre) && /cuenta regresiva/.test(sobre) && !/el palacio|camino al palacio|antes de la medianoche/i.test(sobre.slice(0, 500)), 'texto "cómo es" nombra secciones, no títulos de la muestra');
// Medición: nada de terceros se carga antes del consentimiento.
const terceros = [...hx.matchAll(/<(?:script|link)[^>]*(?:googletagmanager|clarity\.ms|google-analytics|facebook\.net)[^>]*>/g)].map((m) => m[0]);
check(terceros.length === 0, terceros.length ? `hay etiquetas de terceros en el HTML: ${terceros.join(' ')}` : 'ninguna etiqueta de medición de terceros en el HTML (se cargan solo al aceptar)');
const guion = scriptChrome();
check((guion.match(/cargar\(\)/g) || []).length === 2 && /if \(estado === 'granted'\) cargar\(\);/.test(guion), 'la medición solo se carga cuando el visitante ya aceptó');
check(/<script src="\/catalogo\.js\?v=[0-9a-f]+"><\/script>/.test(hx) && !/<script>\s*\(function/.test(hx), 'el guion del marco va en un archivo aparte (sin scripts inline)');
check(/<link rel="stylesheet" href="\/catalogo\.css\?v=[0-9a-f]+">/.test(hx) && !/<style[\s>]/.test(hx), 'los estilos van en un archivo aparte (sin estilos inline)');
check(/data-im-cookie[\s>]/.test(hx) && /data-im-consent="granted"/.test(hx) && /data-im-consent="denied"/.test(hx), 'está el aviso de cookies con sus dos opciones');
check(!/href="\/editor/.test(hx) && !/href="\/admin/.test(hx), 'ningún enlace al editor ni al administrador');
check(/<a class="btn btn-primary" href="#planes" data-im-cta="view_plans" data-im-loc="hero">Ver planes y precios<\/a>/.test(hx), 'el botón principal lleva a los planes');
check(nodos.Product && nodos.Product.offers['@type'] === 'AggregateOffer' && nodos.Product.offers.lowPrice === 30 && nodos.Product.offers.highPrice === 100 && nodos.Product.offers.offerCount === 3 && nodos.Product.offers.priceCurrency === 'USD', `precio para buscadores: el rango de los planes — ${JSON.stringify(nodos.Product?.offers)}`);
check(nodos.Product?.name === seo.h1 && nodos.Product?.category === 'XV años' && nodos.Product?.color === 'negro y dorado' && nodos.Product?.brand?.['@id'], 'el producto para buscadores trae nombre, categoría, colores y marca');
check(nodos.Product?.image === undefined, 'sin foto generada todavía, no declara una imagen que no existe');
const migasLd = nodos.BreadcrumbList?.itemListElement.map((i) => i.name).join(' > ');
const migasVistas = [.../<nav class="crumbs"[\s\S]*?<\/nav>/.exec(hx)[0].matchAll(/<li[^>]*>(?:<a [^>]*>)?([^<]*)(?:<\/a>)?<\/li>/g)].map((m) => m[1]).join(' > ');
check(migasLd === migasVistas, `la ruta para buscadores es la que se ve en la página — "${migasLd}" / "${migasVistas}"`);
const preguntas = [...hx.matchAll(/<details data-im-faq="([^"]*)">/g)].map((m) => m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'"));
check(preguntas.length === 7 && nodos.FAQPage?.mainEntity.length === 7 && nodos.FAQPage.mainEntity.every((q, i) => q.name === preguntas[i]), `las 7 preguntas visibles son las que se declaran: ${preguntas.map((q) => q.slice(0, 32)).join(' / ')}`);
check(/<details data-im-faq="[^"]*"><summary><h3>/.test(hx), 'cada pregunta va como título dentro de un panel plegable');
check(nodos.WebPage?.inLanguage === 'es-MX' && nodos.WebPage?.dateModified === '2026-12-09' && nodos.WebPage?.workTranslation?.['@id'] === `${PUBLICO}${rutaEn}#webpage`, 'la página declara idioma, fecha de actualización y su traducción');
check(new Set(ld(hx).map((n) => n['@id'])).size === ld(hx).length, 'ningún nodo repetido en los datos');
const respuesta = (html, q) => texto(new RegExp(`<details data-im-faq="${q}">[\\s\\S]*?<p>([\\s\\S]*?)</p>`).exec(html)[1]);
check(/Se activa con Plan Creativo y Plan Premium\.?$/.test(respuesta(hx, '¿Mis invitados pueden confirmar su asistencia\\?')), `la confirmación dice con qué planes se activa (el que trae todo lo anterior, también): "${respuesta(hx, '¿Mis invitados pueden confirmar su asistencia\\?')}"`);
check(/Este diseño trae el botón de confirmar asistencia/.test(respuesta(hx, '¿Mis invitados pueden confirmar su asistencia\\?')) && !/formulario/i.test(visible(hx)), 'la confirmación se describe como botón, no como formulario');
check(/no trae el botón de confirmar asistencia, pero puedes agregarlo/.test(respuesta(pagina(fila(), { invitationHtml: INVITACION_SIN_CONFIRMAR }), '¿Mis invitados pueden confirmar su asistencia\\?')), 'si el diseño no trae la confirmación, se dice que se puede agregar');
check(/Desde \$30 USD, con pago único: Plan Catálogo a \$30 USD, Plan Creativo a \$55 USD y Plan Premium a \$100 USD\./.test(respuesta(hx, '¿Cuánto cuesta una invitación de tu fiesta de XV años con este diseño\\?')), 'la pregunta del precio nombra cada plan con el suyo');

// Las tarjetas de planes dicen lo que el administrador configuró.
const tarjetas = (html) => [...html.matchAll(/<article class="plan( is-featured)?" aria-labelledby="plan-([a-z0-9-]+)">([\s\S]*?)<\/article>/g)].map((m) => {
  const li = (clase) => [...(new RegExp(`<ul class="${clase}">([\\s\\S]*?)</ul>`).exec(m[3]) || [, ''])[1].matchAll(/<li>([^<]*)<\/li>/g)].map((x) => x[1]);
  const boton = /<a ([^>]*)>([^<]*)<\/a>/.exec(m[3]);
  return { codigo: m[2], destacada: !!m[1], titulo: /<h3[^>]*>([^<]*)<\/h3>/.exec(m[3])[1], precio: /<p class="price">([^<]*)<small>/.exec(m[3])[1], incluye: li('ticks'), noIncluye: li('tachos'), botonAttrs: boton[1], boton: boton[2], texto: texto(m[3]) };
});
const tar = tarjetas(hx);
check(tar.map((t) => t.titulo).join(' | ') === 'Plan Catálogo | Plan Creativo | Plan Premium', `orden de menor a mayor precio: ${tar.map((t) => t.titulo).join(' | ')}`);
check(tar.map((t) => t.precio).join(' | ') === '$30 USD | $55 USD | $100 USD', `precios del administrador: ${tar.map((t) => t.precio).join(' | ')}`);
check(tar[2].destacada && tar.filter((t) => t.destacada).length === 1 && /Más completo/.test(tar[2].texto), 'el plan más completo es el destacado, y solo hay uno');
check(tar[0].incluye.includes('100 invitaciones (una por familia o pareja)') && tar[0].incluye.includes('Mapa interactivo del lugar') && !/\bIA\b/.test(tar[0].incluye.join(' ')) && tar[0].noIncluye.join(', ') === 'Diseños nuevos con IA, Cambios de sección con IA, Envío por SMS o WhatsApp', `Catálogo: lo que no trae va aparte, con guion — "${tar[0].noIncluye.join(', ')}"`);
check(tar[1].incluye.includes('2 diseños nuevos con IA') && tar[1].incluye.includes('10 cambios por diseño') && tar[1].incluye.includes('100 invitaciones (una por familia o pareja) (+$2 USD por cada 25 más)') && tar[1].incluye.includes('Lista de invitados y confirmación de asistencia'), 'Creativa: 2 diseños, 10 cambios, paquete extra y confirmación');
check(tar[2].incluye.includes('5 diseños nuevos con IA') && tar[2].incluye.includes('20 cambios por diseño') && tar[2].incluye.includes('200 invitaciones (una por familia o pareja) (+$2 USD por cada 25 más)') && tar[2].incluye.includes('Sin la marca de la plataforma'), 'Premium: 5 diseños, 20 cambios y 200 invitaciones');
check(tar.every((t) => /^Elegir /.test(t.boton)), `los botones dicen qué plan se elige: ${tar.map((t) => t.boton).join(' | ')}`);
check(/href="https:\/\/app\.invitacionesmodernas\.com\/app\/pago\/catalog\?invites=100&amp;design=xv"/.test(tar[0].botonAttrs) && /data-im-checkout="catalog"/.test(tar[0].botonAttrs), `el botón de Catálogo lleva directo al pago del plan con el diseño — ${tar[0].botonAttrs.match(/href="[^"]*"/)[0]}`);
check(tar[1].botonAttrs.includes('data-im-sms="creative"') && tar[2].botonAttrs.includes('data-im-sms="premium"'), `los planes con envío por mensaje piden el celular antes de pagar — ${tar[1].botonAttrs.slice(-40)}`);
const datos = JSON.parse(/<script type="application\/json" id="im-datos">([\s\S]*?)<\/script>/.exec(hx)[1]);
check(datos.planes.creative.precio === 55 && datos.planes.creative.invita === 100 && datos.planes.creative.bloque === 25 && datos.planes.creative.bloquePrecio === 2 && datos.planes.creative.sms === true && datos.planes.creative.nombre === 'Plan Creativo' && datos.diseno === 'xv', 'los datos para la ventana de mensajes de texto son los del administrador y llevan el diseño');
check(!/Precios en USD|USD \(dólares\)/.test(tar.map((t) => t.texto).join(' ')) && /dólares estadounidenses|USD/.test(visible(hx).slice(-1500)), 'se dice en qué moneda son los precios');

// Lo que cambia el administrador cambia la página.
db.exec("UPDATE plan_config SET precio_web = 25 WHERE plan_slug = 'catalog'; UPDATE plan_config SET is_active = 0 WHERE plan_slug = 'creative';");
const cambiado = tarjetas(pagina(fila()));
const ldCambiado = Object.fromEntries(ld(pagina(fila())).map((n) => [n['@type'], n]));
check(cambiado.map((t) => t.titulo).join(' | ') === 'Plan Catálogo | Plan Premium' && /<p class="hero-precio">Desde <strong>\$25 USD<\/strong>/.test(pagina(fila())), `un precio cambiado y un plan apagado en el administrador: la página lo refleja — ${cambiado.map((t) => `${t.titulo} ${t.precio}`).join(' | ')}`);
check(ldCambiado.Product.offers.lowPrice === 25 && ldCambiado.Product.offers.highPrice === 100 && ldCambiado.Product.offers.offerCount === 2, 'y también el precio para buscadores');
check(!/Plan Creativ[ao]/.test(visible(pagina(fila()))), 'el plan apagado ya no se nombra en ninguna parte de la página');
db.exec("UPDATE plan_config SET precio_web = 30, is_active = 1 WHERE plan_slug IN ('catalog', 'creative');");

// Mientras el diseño no tiene página en inglés, no se anuncia.
const sinEn = pagina(fila(), {}, { sinVersionEn: true });
check(!/<link rel="alternate" hreflang="en-US"/.test(sinEn) && !/og:locale:alternate" content="en_US"/.test(sinEn) && !/workTranslation/.test(sinEn) && /<link rel="alternate" hreflang="es-MX"/.test(sinEn) && /<link rel="alternate" hreflang="x-default"/.test(sinEn), 'sin página en ingles todavía: no se declara esa versión para buscadores ni redes (el enlace del menú se queda)');

check(/Por qué funciona para tu fiesta de XV años/.test(pagina(fila({ design_profile: null }), { invitationHtml: '' })), 'sin poder leer la invitación, la redacción sigue siendo correcta');
for (const [tipo, titulo, esperado] of [['Cumpleaños', 'Cumpleaños - Divertido', 'tu cumpleaños'], ['Baby shower', 'Baby shower - Tierno', 'tu baby shower'], ['Boda', 'Boda - Elegante', 'tu boda']]) {
  const html = pagina(fila({ event_type: tipo, title: titulo, slug: `${eventoEnFrase(tipo).replace(/ /g, '-')}/x` }), { requestPath: `/catalogo/${eventoEnFrase(tipo).replace(/ /g, '-')}/x`, invitationHtml: INVITACION_BODA });
  const h3 = texto(/<h3 class="sub-porque">([\s\S]*?)<\/h3>/.exec(html)[1]);
  check(h3 === `Por qué funciona para ${esperado}`, `"Por qué funciona para" con ${tipo}: "${h3}"`);
}

console.log('5. Página de categoría y página no encontrada');
db.prepare("INSERT INTO catalogo (filename, title, event_type, theme, colors, tags, starred, slug, created_at) VALUES ('xv.html','XV Años - Elegante','XV Años','Elegante','[\"negro\",\"dorado\"]','[\"elegante\"]',1,'xv-anos/invitacion-digital-elegante-habia-una-vez','2026-12-09 20:00:00')").run();
const categoria = renderCatalogListing(db.prepare('SELECT * FROM catalogo WHERE starred = 1').all(), { publicUrl: PUBLICO, db, eventKey: 'xv-anos', eventLabel: 'XV Años' });
check(/<title[^>]*>[^<]*Invitaciones digitales de XV años/.test(categoria) && !/\bxv años/.test(categoria.replace(/<script[\s\S]*?<\/script>/g, '')), `título de la categoría: "${texto(/<title[^>]*>([\s\S]*?)<\/title>/.exec(categoria)[1])}"`);
check(/Esta invitación no existe/.test(renderCatalogNotFound({})) && /noindex/.test(renderCatalogNotFound({})) && /This invitation does not exist/.test(renderCatalogNotFound({ lang: 'en' })), 'la página de "no encontrada" existe en los dos idiomas y no se indexa');

console.log('6. Versión en inglés: siempre igual a la versión en español');
const sinMarco = renderProductPage(fila(), { db, publicUrl: PUBLICO, requestPath: rutaEs, invitationHtml: INVITACION_XV, chrome: false });
const huella = huellaDePaginaEs(sinMarco);
check(/^[0-9a-f]{16}$/.test(huella) && huellaDePaginaEs(renderProductPage(fila(), { db, publicUrl: PUBLICO, requestPath: rutaEs, invitationHtml: INVITACION_XV, chrome: false })) === huella, 'la página en español da siempre la misma huella');
check(huellaDePaginaEs(renderProductPage(fila({ created_at: '2026-12-10 20:00:00' }), { db, publicUrl: PUBLICO, requestPath: rutaEs, invitationHtml: INVITACION_XV, chrome: false })) !== huella, 'si cambia algo de la página (su fecha de actualización), la huella cambia');
check(huellaGuardadaEn('<!DOCTYPE html>\n<!-- im-en:0123456789abcdef -->\n<html lang="en">') === '0123456789abcdef' && huellaGuardadaEn('<html lang="es">') === null, 'se lee la huella guardada en la página en inglés (y null si no la trae)');
// Modelo simulado: devuelve cada texto en "inglés" (en mayúsculas) sin tocar etiquetas.
const fetchReal = global.fetch;
global.fetch = async (url, opts) => {
  if (!String(url).includes('generativelanguage')) return fetchReal(url, opts);
  const textoPedido = JSON.parse(opts.body).contents[0].parts[0].text;
  const lista = JSON.parse(textoPedido.slice(textoPedido.indexOf('JSON ARRAY:') + 'JSON ARRAY:'.length));
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(lista.map((s) => s.toUpperCase())) }] } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
};
const creds = { geminiKey: 'clave-de-prueba', geminiModel: 'gemini-flash-latest' };
// Igual que el servidor: con la carpeta en inglés de su evento.
const en = await generarPaginaEn(sinMarco, { publicUrl: PUBLICO, slug: 'xv-anos/invitacion-digital-elegante-habia-una-vez', rutaEn }, creds);
check(en.completa && en.traducidos > 0, `traducción simulada: ${en.traducidos} textos, completa=${en.completa}`);
check(en.html.startsWith(`<!DOCTYPE html>\n<!-- im-en:${huella} -->`) && huellaGuardadaEn(en.html) === huella, 'la página en inglés guarda la huella de la página en español de la que nació');
const enConMarco = conChrome(en.html, { lang: 'en', rutaEs, rutaEn, pagina: 'producto' });
const ldEn = Object.fromEntries(ld(enConMarco).map((n) => [n['@type'], n]));
check(/<html lang="en-US"/.test(enConMarco) && /rel="canonical"[^>]*href="[^"]*\/en\/catalogo\/quinceanera\/invitacion-digital-elegante-habia-una-vez"/.test(enConMarco) && /og:locale" content="en_US"/.test(enConMarco) && !/og:locale:alternate" content="en_US"/.test(enConMarco), 'se declara en inglés con su propia dirección canónica');
check(new RegExp(`hreflang="en-US" href="${PUBLICO}${rutaEn}"`).test(enConMarco) && new RegExp(`hreflang="es-MX" href="${PUBLICO}${rutaEs}"`).test(enConMarco) && new RegExp(`hreflang="x-default" href="${PUBLICO}${rutaEs}"`).test(enConMarco), 'declara su versión en español, su carpeta en inglés y el valor por omisión');
check(/data-im-consent="granted"/.test(enConMarco) && !/<(?:script|link)[^>]*(?:googletagmanager|clarity\.ms)/.test(enConMarco), 'conserva el aviso de cookies y la medición solo tras aceptar');
check(/designed in Spanish/.test(enConMarco), 'lleva el aviso de que el demo está en español');
// Cuando la demo ya tiene versión en inglés, los enlaces al demo llevan ?lang=en y no hay aviso.
const enDemo = await generarPaginaEn(sinMarco, { publicUrl: PUBLICO, slug: 'xv-anos/invitacion-digital-elegante-habia-una-vez', rutaEn, eventoKey: 'xv-anos', demoEn: true }, creds);
const previewsEnDemo = [...enDemo.html.matchAll(/\/preview\/[A-Za-z0-9._-]+\.html(\?[^"'\s<]*)?/g)].map((m) => m[1] || '');
const previewsSinLang = [...enDemo.html.matchAll(/\/preview\/[A-Za-z0-9._-]+\.html(?!\?lang=en)/g)].length;
check(!/designed in Spanish/.test(enDemo.html) && previewsEnDemo.length > 0 && previewsEnDemo.every((q) => q === '?lang=en') && previewsSinLang === 0, 'con demo en inglés: enlaces al demo con ?lang=en y sin aviso de español');
check(ldEn.Product?.name === seo.h1.toUpperCase() && ldEn.WebPage?.translationOfWork?.['@id'] === `${PUBLICO}${rutaEs}#webpage` && ldEn.WebPage?.inLanguage === 'en-US', `los datos para buscadores también se traducen: "${ldEn.Product?.name}"`);
// El único enlace a una dirección en español es el del menú para cambiar de idioma.
const enlacesEs = [...enConMarco.matchAll(/<a ([^>]*)>/g)].filter((m) => /href="\/catalogo[^"]*"/.test(m[1]) && !/data-im-lang="es"/.test(m[1])).map((m) => m[1]);
const enlacesEn = [...enConMarco.matchAll(/href="(\/en\/catalogo[^"#]*)"/g)].map((m) => m[1]);
check(enlacesEs.length === 0 && enlacesEn.includes('/en/catalogo/quinceanera/') && !/href="\/en\/catalogo\/xv-anos/.test(enConMarco) && !/href="\/editor/.test(enConMarco), `los enlaces llevan a las carpetas en inglés (quinceanera), salvo el cambio de idioma del menú — en español fuera del menú: ${enlacesEs.join(' ') || 'ninguno'}; carpeta vieja: ${/href="\/en\/catalogo\/xv-anos/.test(enConMarco)}; editor: ${/href="\/editor/.test(enConMarco)}`);
const sinClave = await generarPaginaEn(sinMarco, { publicUrl: 'x', slug: 's' }, { geminiKey: '' });
check(!sinClave.completa && sinClave.traducidos === 0 && huellaGuardadaEn(sinClave.html) === huella, 'sin clave del modelo no se da por completa (no se guarda como definitiva)');
global.fetch = fetchReal;
db.close();
// El servidor guarda su base abierta: se cierra para poder borrar la carpeta.
const { default: dbServidor } = await import('../server/database.js');
dbServidor.close();
try { rmSync(dirTemporal, { recursive: true, force: true }); } catch { /* en uso: la limpia el sistema */ }

console.log(fallos === 0 ? '\nSEO OK' : `\n${fallos} fallos`);
process.exit(fallos === 0 ? 0 : 1);
