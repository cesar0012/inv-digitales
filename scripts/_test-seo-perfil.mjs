// Test de las páginas de producto del catálogo (SEO): lo que se lee de la
// invitación, cómo se redacta y cómo se guarda la versión en inglés. Sin red:
// la invitación es fija y reproduce la estructura del rack (secciones con
// <style>, <script> y títulos propios del diseño).
//
//   node scripts/_test-seo-perfil.mjs
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
const { extraerPerfilDiseno, construirSeoDesdePerfil, construirZonaDeDiseno, sujetoDeEvento, eventoEnFrase, listaDeSecciones } = await import('../server/ssr/designProfile.js');
const { renderProductPage, renderCatalogNotFound } = await import('../server/ssr/product-page.js');
const { renderCatalogListing } = await import('../server/ssr/catalog-listing.js');
const { generarPaginaEn, huellaDePaginaEs, huellaGuardadaEn } = await import('../server/ssr/productPageEn.js');

let fallos = 0;
const check = (ok, nombre) => { if (!ok) fallos++; console.log(`  ${ok ? '✓' : '✗'} ${nombre}`); };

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

console.log('1. Lo que se lee de la invitación');
const perfil = extraerPerfilDiseno(INVITACION_XV, { filename: 'xv.html', title: 'XV Años - Elegante', event_type: 'XV Años', slug: 'xv-anos/x' });
check(perfil.event.key === 'xv-anos' && perfil.event.label === 'XV años', `evento: ${perfil.event.key} / ${perfil.event.label}`);
check(perfil.colors.main.map((c) => c.hex).join(',') === '#1f1f1f,#b89a63' && perfil.colors.main.map((c) => c.name).join(',') === 'negro,dorado', `colores reales del CSS: ${perfil.colors.main.map((c) => `${c.name} ${c.hex}`).join(', ')}`);
check(perfil.signature_lines.join(' | ') === 'Había una vez… mis XV años | Te invito a vivir el baile real de mi cuento de hadas', `frases de la portada: ${JSON.stringify(perfil.signature_lines)}`);
check(perfil.signature_lines.every((t) => !/[+(){};]/.test(t)), 'ninguna frase es código del <script> de la sección');
check(perfil.sections_actual.map((s) => s.key).join(',') === 'portada,padres,countdown,itinerario,ubicacion,padrinos,confirmacion', `secciones: ${perfil.sections_actual.map((s) => s.key).join(',')}`);
check(perfil.itinerary_sample.join(' | ') === 'Misa de Acción de Gracias | El Vals Real', `itinerario: ${perfil.itinerary_sample.join(' | ')}`);

console.log('2. Título, descripción y H1');
const seo = construirSeoDesdePerfil(perfil);
console.log(`   título:  ${seo.title}\n   H1:      ${seo.h1}\n   descripción (${seo.meta.length}): ${seo.meta}`);
check(seo.title === 'Invitación Digital XV años Cuento de hadas | Personalízala' && seo.title.length <= 60, `el título cabe en 60 caracteres, entero y con su cierre (${seo.title.length})`);
check(!/\bxv años/.test(seo.meta) && !/\bxv años/.test(seo.h1) && /XV años/.test(seo.h1) && /XV años/.test(seo.meta), '"XV" va con mayúscula en la descripción, el título y el H1');
check(seo.meta.length <= 155 && /[.!?]$/.test(seo.meta), 'la descripción cabe en 155 caracteres y termina en punto');
check(/Incluye padres, cuenta regresiva e itinerario\./.test(seo.meta), 'nombra las secciones (no los títulos sueltos de la muestra) y usa "e" antes de "itinerario"');
check(!/había una vez|antes de la medianoche|camino al palacio|el palacio/i.test(seo.meta), 'ningún título de la muestra dentro de la descripción');
check(seo.primary_query === 'invitación digital XV años cuento de hadas', `intención de búsqueda: ${seo.primary_query}`);
// Una descripción larga se recorta por oraciones, no a media palabra.
const largo = construirSeoDesdePerfil({ ...perfil, theme: { key: 'x', label: 'Cerezos en flor bajo un cielo de primavera' }, colors: { main: [{ name: 'rosa', hex: '#ff0000' }, { name: 'beige', hex: '#f5cba7' }, { name: 'dorado', hex: '#d4af37' }] } });
check(largo.meta.length <= 155 && !/\b[\w]+$/.test(largo.meta.slice(-12).replace(/[\s\S]*\s/, '')) && /[.!?]$/.test(largo.meta), `descripción larga (${largo.meta.length}): termina en una oración completa — "${largo.meta.slice(-40)}"`);
check(largo.title === 'Invitación Digital XV años Cerezos en flor' && largo.title.length <= 60, `título largo: se recorta antes de "bajo un cielo…", no a medias (${largo.title.length}) — "${largo.title}"`);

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

console.log('4. Página de producto');
const db = new Database(':memory:');
db.exec(`CREATE TABLE plan_config (plan_slug TEXT, plan_name TEXT, generation_credits INTEGER, iteration_credits INTEGER, price REAL, created_at TEXT);
CREATE TABLE catalogo (id INTEGER PRIMARY KEY, filename TEXT, title TEXT, event_type TEXT, theme TEXT, colors TEXT, tags TEXT, primary_color TEXT, secondary_color TEXT, starred INTEGER, slug TEXT, created_at TEXT, seo_title TEXT, meta_description TEXT, h1 TEXT, design_profile TEXT);
INSERT INTO plan_config VALUES ('premium','Plan Premium',10,20,55,'2026-01-01');`);
const fila = (extra) => ({ id: 1, filename: 'xv.html', title: 'XV Años - Elegante', event_type: 'XV Años', theme: 'Elegante', colors: '[]', tags: '["elegante"]', primary_color: '', secondary_color: '', starred: 1, slug: 'xv-anos/invitacion-digital-elegante-habia-una-vez', created_at: '2026-12-09 20:00:00', seo_title: '', meta_description: '', h1: '', design_profile: null, ...extra });
const ctx = { db, publicUrl: 'https://generador.invitacionesmodernas.com', requestPath: '/catalogo/xv-anos/invitacion-digital-elegante-habia-una-vez', invitationHtml: INVITACION_XV };
const pagina = (item, c = ctx) => renderProductPage(item, c);
const entre = (html, re) => { const m = re.exec(html); return m ? m[1].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim() : null; };
const hx = pagina(fila());
check(entre(hx, /<title[^>]*>([\s\S]*?)<\/title>/) === seo.title, 'el <title> es el del perfil');
check(entre(hx, /<meta name="description"[^>]*content="([^"]*)"/) === seo.meta, 'la meta description es la del perfil, completa');
check(entre(hx, /<h1[^>]*>([\s\S]*?)<\/h1>/) === seo.h1, 'el H1 es el del perfil');
check(entre(hx, /<h3>Por qué funciona para ([\s\S]*?)<\/h3>/) === 'unos XV años con estilo elegante', `"Por qué funciona para…": "${entre(hx, /<h3>Por qué funciona para ([\s\S]*?)<\/h3>/)}"`);
check(entre(hx, /<dt>Secciones de este diseño<\/dt><dd>([\s\S]*?)<\/dd>/) === 'portada, padres, cuenta regresiva, itinerario, ubicación con mapa, padrinos, confirmación de asistencia', `secciones nombradas: "${entre(hx, /<dt>Secciones de este diseño<\/dt><dd>([\s\S]*?)<\/dd>/)}"`);
check(/href="\/catalogo\/xv-anos\/"[^>]*>Invitaciones de XV años</.test(hx) && /"Invitaciones de XV años"/.test(hx), 'la miga de pan y el esquema dicen "Invitaciones de XV años"');
check(!/\bxv años/.test(hx.replace(/<script[\s\S]*?<\/script>/g, '')), 'ninguna "xv" en minúscula en el texto visible');
check(!/trim\(\)|parts\[0\]/.test(hx), 'no queda rastro del código del módulo');
const heroe = entre(hx, /data-slot="copy.hero_summary"><!--dz-->([\s\S]*?)<!--\/dz-->/);
check(/cuenta regresiva/.test(heroe) && !/había una vez… mis xv años,/.test(heroe) && !/Todo tu fiesta/.test(heroe), `texto del héroe: "${heroe.slice(0, 150)}…"`);
const sobre = hx.match(/data-slot="copy.about_html"><!--dz-->([\s\S]*?)<!--\/dz-->/)[1].replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
check(/portada/.test(sobre) && /cuenta regresiva|itinerario|padres/.test(sobre) && !/el palacio|camino al palacio|antes de la medianoche/i.test(sobre), `texto "cómo es" nombra secciones, no títulos de la muestra: "${sobre.slice(0, 170)}…"`);
check(/G-RWPQEFQ878/.test(hx) && /z5inbiskc8/.test(hx), 'lleva GA4 y Clarity');
check(/rel="alternate" hreflang="es" href="https:\/\/generador\.invitacionesmodernas\.com\/catalogo\/xv-anos\/invitacion-digital-elegante-habia-una-vez"/.test(hx) && /hreflang="x-default" href="[^"]*\/catalogo\//.test(hx), 'hreflang es y x-default apuntan a la versión en español (la canónica)');
check(/<a class="btn btn-primary" href="\/editor\/xv\.html" data-slot="urls.customize"/.test(hx), 'el botón de personalizar abre el editor de esta invitación (sin parámetros que abran el generador)');
check(/"category":"Invitaciones digitales de XV años"/.test(hx), 'categoría del esquema con "XV"');

// Las tarjetas de planes dicen lo que el administrador configuró, con el
// código que sea ("catalog", "creative"): un 0 ya no se convierte en 5.
db.exec(`DELETE FROM plan_config;
INSERT INTO plan_config VALUES ('premium','Plan Premium',10,20,100,'2026-12-09 10:00:00');
INSERT INTO plan_config VALUES ('catalog','Catálogo',0,0,30,'2026-12-09 10:00:01');
INSERT INTO plan_config VALUES ('creative','Creativa',2,10,55,'2026-12-09 10:00:02');`);
const tarjetas = [...pagina(fila()).matchAll(/<article class="plan( is-featured)?">([\s\S]*?)<\/article>/g)].map((m) => ({
  destacada: !!m[1], nombre: /<h3>([^<]*)<\/h3>/.exec(m[2])?.[1], texto: m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}));
check(tarjetas.map((t) => t.nombre).join(' | ') === 'Catálogo | Creativa | Plan Premium', `orden de menor a mayor: Catálogo, Creativa, Premium (${tarjetas.map((t) => t.nombre).join(' | ')})`);
check(tarjetas[1]?.destacada && tarjetas.filter((t) => t.destacada).length === 1, 'Creativa es la recomendada');
check(/No incluye diseños nuevos con IA/.test(tarjetas[0]?.texto) && /No incluye cambios de sección con IA/.test(tarjetas[0]?.texto) && !/\b[15] diseños|\b10 cambios/.test(tarjetas[0]?.texto), `Catálogo con 0 configurado: "${tarjetas[0]?.texto}"`);
check(/2 diseños nuevos con IA/.test(tarjetas[1]?.texto) && /10 cambios de sección con IA/.test(tarjetas[1]?.texto), 'Creativa: 2 diseños y 10 cambios');
check(/10 diseños nuevos con IA/.test(tarjetas[2]?.texto) && /20 cambios de sección con IA/.test(tarjetas[2]?.texto), 'Premium: 10 diseños y 20 cambios');
check(/<a class="btn btn-primary" href="[^"]*" data-slot="plans\.creative\.url"[^>]*>Elegir Creativa<\/a>/.test(pagina(fila())), 'el botón de la recomendada lleva a la página de planes');
db.exec(`DELETE FROM plan_config; INSERT INTO plan_config VALUES ('premium','Plan Premium',10,20,55,'2026-01-01');`);

const sinPerfil = pagina(fila({ design_profile: null }), { ...ctx, invitationHtml: '' });
check(/Por qué funciona para unos XV años con estilo elegante/.test(sinPerfil), 'sin poder leer la invitación, la redacción sigue siendo correcta');
for (const [tipo, titulo, esperado] of [['Cumpleaños', 'Cumpleaños - Divertido', 'un cumpleaños'], ['Baby shower', 'Baby shower - Tierno', 'un baby shower'], ['Boda', 'Boda - Elegante', 'una boda']]) {
  const html = pagina(fila({ event_type: tipo, title: titulo, slug: `${eventoEnFrase(tipo).replace(/ /g, '-')}/x` }), { ...ctx, invitationHtml: INVITACION_BODA });
  const h3 = entre(html, /<h3>Por qué funciona para ([\s\S]*?)<\/h3>/);
  check(h3 === `${esperado} con estilo elegante`, `"Por qué funciona para" con ${tipo}: "${h3}"`);
}

console.log('5. Página de categoría y página no encontrada');
db.prepare("INSERT INTO catalogo (filename, title, event_type, theme, colors, tags, starred, slug, created_at) VALUES ('xv.html','XV Años - Elegante','XV Años','Elegante','[\"negro\",\"dorado\"]','[\"elegante\"]',1,'xv-anos/invitacion-digital-elegante-habia-una-vez','2026-12-09 20:00:00')").run();
const categoria = renderCatalogListing(db.prepare('SELECT slug, seo_title, title, event_type, theme, colors, primary_color, secondary_color FROM catalogo WHERE starred = 1').all(), { publicUrl: 'https://generador.invitacionesmodernas.com', db, eventKey: 'xv-anos', eventLabel: 'XV Años' });
check(/<title[^>]*>[^<]*Invitaciones digitales de XV años/.test(categoria) && !/\bxv años/.test(categoria), `título de la categoría: "${entre(categoria, /<title[^>]*>([\s\S]*?)<\/title>/)}"`);
check(/Esta invitación no existe/.test(renderCatalogNotFound({})) && /noindex/.test(renderCatalogNotFound({})), 'la página de "no encontrada" existe y no se indexa');

console.log('6. Versión en inglés: siempre igual a la versión en español');
const huella = huellaDePaginaEs(hx);
check(/^[0-9a-f]{16}$/.test(huella) && huellaDePaginaEs(pagina(fila())) === huella, 'la página en español da siempre la misma huella');
check(huellaDePaginaEs(pagina(fila({ title: 'XV Años - Clásico' }))) !== huella, 'si cambian los datos del diseño, la huella cambia');
check(huellaGuardadaEn('<!DOCTYPE html>\n<!-- im-en:0123456789abcdef -->\n<html lang="en">') === '0123456789abcdef' && huellaGuardadaEn('<html lang="es">') === null, 'se lee la huella guardada en la página en inglés (y null si no la trae)');
// Modelo simulado: devuelve cada texto en "inglés" (en mayúsculas) sin tocar etiquetas.
const fetchReal = global.fetch;
global.fetch = async (url, opts) => {
  if (!String(url).includes('generativelanguage')) return fetchReal(url, opts);
  const texto = JSON.parse(opts.body).contents[0].parts[0].text;
  const lista = JSON.parse(texto.slice(texto.indexOf('JSON ARRAY:') + 'JSON ARRAY:'.length));
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(lista.map((s) => s.toUpperCase())) }] } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
};
const creds = { geminiKey: 'clave-de-prueba', geminiModel: 'gemini-flash-latest' };
const en = await generarPaginaEn(hx, { publicUrl: 'https://generador.invitacionesmodernas.com', slug: 'xv-anos/invitacion-digital-elegante-habia-una-vez' }, creds);
check(en.completa && en.traducidos > 0, `traducción simulada: ${en.traducidos} textos, completa=${en.completa}`);
check(en.html.startsWith(`<!DOCTYPE html>\n<!-- im-en:${huella} -->`) && huellaGuardadaEn(en.html) === huella, 'la página en inglés guarda la huella de la página en español de la que nació');
check(/<html lang="en">/.test(en.html) && /rel="canonical"[^>]*href="[^"]*\/en\/catalogo\/xv-anos\/invitacion-digital-elegante-habia-una-vez"/.test(en.html) && /og:locale" content="en_US"/.test(en.html), 'se declara en inglés con su propia dirección canónica');
check(/hreflang="x-default" href="[^"]*\/catalogo\/xv-anos\/invitacion-digital-elegante-habia-una-vez"/.test(en.html), 'x-default sigue siendo la versión en español');
check(/G-RWPQEFQ878/.test(en.html) && /z5inbiskc8/.test(en.html), 'conserva GA4 y Clarity');
check(/designed in Spanish/.test(en.html), 'lleva el aviso de que el demo está en español');
const sinClave = await generarPaginaEn(hx, { publicUrl: 'x', slug: 's' }, { geminiKey: '' });
check(!sinClave.completa && sinClave.traducidos === 0 && huellaGuardadaEn(sinClave.html) === huella, 'sin clave del modelo no se da por completa (no se guarda como definitiva)');
global.fetch = fetchReal;
db.close();

console.log(fallos === 0 ? '\nSEO OK' : `\n${fallos} fallos`);
process.exit(fallos === 0 ? 0 : 1);
