// Prueba del catálogo en los dos idiomas y de su enlace desde el generador.
//
// El catálogo existe en español (/catalogo/…) y en inglés (/en/catalogo/…):
// listado, categorías y páginas de producto, con el marco del sitio (encabezado
// con el cambio de idioma ES | EN y pie). En inglés las carpetas también van
// en inglés (/en/catalogo/quinceanera/…). El idioma elegido en el generador
// (localStorage "im_lang") es el mismo que usa el catálogo: quien eligió inglés
// lo abre en inglés. El panel lleva el enlace debajo del botón de crear y un
// botón fijo que entra cuando ese enlace sale de la pantalla; el editor lo
// lleva al pie de la barra lateral (en otra pestaña). El administrador tiene un
// enlace a la página de cada diseño en inglés.
//
// La página en inglés de un diseño se traduce con Google. Aquí no se llama a
// Google: se llena la caché de traducciones del servidor de prueba con los
// mismos textos marcados ("EN: …") para ejercer el flujo real (generar al
// vuelo, guardar y después servir la guardada).
//
// Levanta sola un servidor de prueba con una copia temporal de la base de datos
// (ver _test-helpers/servidor-de-prueba.mjs) y le pone dos diseños de prueba.
// Requiere `npm run build` previo y que el puerto 3001 esté libre.
//
//   node scripts/_test-catalogo-idioma.mjs
import puppeteer from 'puppeteer';
import Database from 'better-sqlite3';
import { createHash } from 'crypto';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { iniciarServidorDePrueba } from './_test-helpers/servidor-de-prueba.mjs';
import { extraerTextos } from '../server/invitationTranslator.js';

const servidor = await iniciarServidorDePrueba();
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'], protocolTimeout: 60000 });
let fallos = 0;
const check = (ok, nombre) => { if (!ok) fallos++; console.log(`  ${ok ? '✓' : '✗ FALLO'} ${nombre}`); };

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
// Se cierra al terminar (en Windows, la copia temporal no se borra con la base abierta).
const db = new Database(servidor.dbFile);

// Los mismos dos diseños de prueba de la prueba de rutas.
const demo = (evento, nombre, extra) => `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${evento} · ${nombre}</title>
<style>:root{--primary:#111111;--secondary:#C9A227}body{margin:0;font-family:Georgia,serif;background:#111;color:#C9A227;text-align:center}section{min-height:760px;padding:60px 20px;box-sizing:border-box}h1{color:#fff;font-size:64px;margin:0 0 12px}</style></head><body>
<section data-gemini-id="portada"><p>${evento}</p><h1>${nombre}</h1><p>14 de marzo de 2027</p></section>
<section data-gemini-id="countdown"><h2>Cuenta regresiva</h2></section>
<section data-gemini-id="itinerario"><h2>Itinerario</h2></section>
<section data-gemini-id="padres"><h2>Mis padres</h2></section>
<section data-gemini-id="ubicacion"><h2>Ubicación</h2></section>${extra || ''}</body></html>`;
const demoXv = demo('Mis XV años', 'Ana', '<section data-gemini-id="corte"><h2>Corte de honor</h2></section>');
const demoBoda = demo('Nuestra boda', 'Amy y Lewis', '<section data-gemini-id="padrinos"><h2>Padrinos</h2></section>');
const huella = (html) => createHash('sha1').update(html).digest('hex').slice(0, 16);
const SLUG_XV = 'xv-anos/invitacion-digital-vaquera-negro-dorado';
const SLUG_XV_VIEJO = 'xv-anos/invitacion-digital-retrato-elegante-rosas';
const SLUG_BODA = 'boda/invitacion-digital-elegante-en-gris';
const NOMBRE_XV = SLUG_XV.split('/')[1];

/** Pide una página al servidor de prueba sin seguir redirecciones. */
const pedir = async (ruta) => {
  const r = await fetch(`${servidor.baseUrl}${ruta}`, { redirect: 'manual' });
  return { estado: r.status, cabeceras: r.headers, html: await r.text() };
};
/** Solo lo que se lee (sin estilos, guiones ni comentarios). */
const visible = (html) => html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<!--[\s\S]*?-->/g, '');
const texto = (s) => String(s || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
/** El enlace de cambio de idioma de una página ("es" o "en"): sus atributos y su texto. */
const conmutor = (html, cual) => {
  const m = new RegExp(`<a ([^>]*data-im-lang="${cual}"[^>]*)>([\\s\\S]*?)</a>`).exec(html);
  return m ? { attrs: m[1], href: (/href="([^"]*)"/.exec(m[1]) || [])[1], actual: /aria-current="page"/.test(m[1]), etiqueta: texto(m[2]) } : null;
};
/** Los enlaces del cuerpo que llevan a la versión en español, sin contar el del cambio de idioma. */
const enlacesAlEspanol = (html) => [...html.split('</head>')[1].matchAll(/<a ([^>]*)>/g)].map((m) => m[1]).filter((a) => /href="\/catalogo\//.test(a) && !/data-im-lang="es"/.test(a));

// Cada página se abre en un contexto propio: su almacenamiento (la preferencia
// de idioma que deja una página) no se mezcla con el de las demás.
const contextos = new Map();

/** Una página abierta en el navegador de prueba, con el idioma y la sesión que se pidan. */
const nueva = async ({ idioma = null, sesion = false, movil = false } = {}) => {
  const contexto = await browser.createBrowserContext();
  const page = await contexto.newPage();
  contextos.set(page, contexto);
  page.on('pageerror', () => {});
  page.on('dialog', (d) => d.accept().catch(() => {}));
  await page.setViewport(movil ? { width: 390, height: 844, isMobile: true, hasTouch: true } : { width: 1366, height: 900 });
  if (idioma) {
    // La preferencia queda escrita antes de que corra la página, como la deja el generador.
    await page.evaluateOnNewDocument((v) => { try { localStorage.setItem('im_lang', v); } catch { /* sin almacenamiento */ } }, idioma);
  }
  if (sesion) await page.setCookie({ name: 'auth_token', value: servidor.token, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' });
  return page;
};

/** Cierra la página junto con su contexto. */
const cerrar = async (page) => {
  const contexto = contextos.get(page);
  contextos.delete(page);
  if (contexto) await contexto.close();
  else await page.close();
};

const rutaDe = (page) => new URL(page.url()).pathname;

/** Toca el botón de idioma del panel ("es" o "en"). */
const idiomaDelPanel = (page, cual) => page.evaluate((c) => {
  const b = [...document.querySelectorAll('button')].find((x) => x.offsetParent !== null && x.innerText.trim().toLowerCase() === c);
  if (!b) return false;
  b.click();
  return true;
}, cual);

async function ejecutar() {
  const base = servidor.baseUrl;

  // Datos de prueba: solo estos dos diseños están publicados.
  db.prepare('UPDATE catalogo SET starred = 0').run();
  const historico = join(servidor.dataDir, 'storage', 'historico');
  mkdirSync(historico, { recursive: true });
  writeFileSync(join(historico, 'demo_xv.html'), demoXv);
  writeFileSync(join(historico, 'demo_boda.html'), demoBoda);
  const perfilXv = {
    design_id: 'demo-xv', demo_huella: huella(demoXv),
    event: { key: 'xv-anos', label: 'XV años', confirmed: true },
    theme: { key: 'vaquera', label: 'Vaquera', confirmed: true },
    colors: { main: [{ name: 'negro', hex: '#111111' }, { name: 'dorado', hex: '#C9A227' }] },
    sections_actual: [{ key: 'portada', title: 'Portada' }, { key: 'countdown', title: 'Cuenta regresiva' }, { key: 'itinerario', title: 'Itinerario' }, { key: 'padres', title: 'Mis padres' }, { key: 'ubicacion', title: 'Ubicación' }, { key: 'corte', title: 'Corte de honor' }],
    signature_lines: ['Con mi familia y amigos'],
    design_name: 'Vaquera'
  };
  const insertar = db.prepare("INSERT INTO catalogo (id, filename, title, seo_title, event_type, theme, colors, primary_color, secondary_color, slug, old_slug, starred, design_profile, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, datetime('now'))");
  insertar.run(9001, 'demo_xv.html', 'XV Años - Vaquera', 'Invitación Digital XV años Vaquera | Personalízala', 'XV años', 'vaquera', 'negro, dorado', '#111111', '#C9A227', SLUG_XV, SLUG_XV_VIEJO, JSON.stringify(perfilXv));
  insertar.run(9002, 'demo_boda.html', 'Boda - Elegante', 'Invitación Digital Boda Elegante | Personalízala', 'Boda', 'premium', 'gris', '#6D6D6D', '#E5E5E5', SLUG_BODA, null, null);
  db.prepare("UPDATE admin_config SET html_google_api_key = '' WHERE id = 1").run();

  console.log('\nListado en los dos idiomas');
  const es = await pedir('/catalogo/');
  const en = await pedir('/en/catalogo/');
  check(es.estado === 200 && en.estado === 200, `responden las dos direcciones (${es.estado} y ${en.estado})`);
  check(/<html lang="es-MX" data-im-chrome-lang="es">/.test(es.html) && /<html lang="en-US" data-im-chrome-lang="en">/.test(en.html), 'cada una declara su idioma (es-MX y en-US)');
  check(/<title>Catálogo de invitaciones digitales \| Invitaciones Modernas<\/title>/.test(es.html), 'la española conserva su título');
  check(/<title>Digital Invitation Catalog \| Invitaciones Modernas<\/title>/.test(en.html), 'la inglesa tiene el suyo');
  check(/rel="canonical" href="[^"]*\/catalogo\/"/.test(es.html) && /rel="canonical" href="[^"]*\/en\/catalogo\/"/.test(en.html), 'cada una es canónica en su propia dirección');
  for (const [nombre, pagina] of [['española', es], ['inglesa', en]]) {
    const alternos = [...pagina.html.matchAll(/<link rel="alternate" hreflang="([^"]*)" href="([^"]*)">/g)].map((m) => `${m[1]}=${m[2].replace(/^https?:\/\/[^/]+/, '')}`).join(' ');
    check(alternos === 'es-MX=/catalogo/ en-US=/en/catalogo/ x-default=/catalogo/', `la ${nombre} declara la otra versión (hreflang es-MX, en-US) y el español como base`);
  }
  check(/og:locale" content="es_MX"/.test(es.html) && /og:locale" content="en_US"/.test(en.html), 'y el idioma de cada una al compartirse');
  for (const frase of ['Digital invitations for your celebration', 'Available designs', 'Pick a design', 'View design', 'How it works', 'Pricing', 'One-time payment per event', 'Or create']) check(en.html.includes(frase), `inglés: "${frase}"`);
  const restos = ['Diseños disponibles', 'Elegir un diseño', 'Ver diseño', 'Cómo funciona', 'Precios', 'Invitaciones digitales para tu celebración', 'Pago único por evento', 'O créalo con IA'].filter((f) => visible(en.html).includes(f));
  check(restos.length === 0, `el listado en inglés no deja textos en español${restos.length ? ` (${restos.join(' | ')})` : ''}`);
  check(/Desde \$30 USD/.test(es.html) && /From \$30 USD/.test(en.html) && /desde \$55 USD/.test(es.html) && /from \$55 USD/.test(en.html), 'los precios son los mismos en los dos idiomas, escritos igual de claro');
  const tarjetas = (html) => [...html.matchAll(/<h3><a href="([^"]+)" data-im-tarjeta="\d+">([^<]+)<\/a><\/h3>/g)].map((m) => ({ href: m[1], nombre: m[2] }));
  const tarjetasEs = tarjetas(es.html);
  const tarjetasEn = tarjetas(en.html);
  check(tarjetasEs.length === 2 && tarjetasEs.some((t) => t.href === `/catalogo/${SLUG_XV}` && t.nombre === 'Vaquera'), `el listado español nombra cada diseño por su nombre (${tarjetasEs.map((t) => t.nombre).join(' | ')})`);
  check(tarjetasEn.length === 2 && tarjetasEn.some((t) => t.href === `/en/catalogo/quinceanera/${NOMBRE_XV}`) && tarjetasEn.some((t) => t.href === `/en/catalogo/wedding/${SLUG_BODA.split('/')[1]}`), 'cada tarjeta del listado en inglés lleva a su página en inglés, con la carpeta en inglés');
  check(enlacesAlEspanol(en.html).length === 0, 'ningún enlace del listado en inglés lleva a la versión en español (salvo el cambio de idioma)');
  check(/https:\/\/digital\.invitacionesmodernas\.com\/en-us\//.test(en.html) && !/digital\.invitacionesmodernas\.com\/es-us/.test(en.html), 'el sitio de precios abre en su versión en inglés');
  check(/https:\/\/digital\.invitacionesmodernas\.com\/es-us\//.test(es.html) && !/digital\.invitacionesmodernas\.com\/en-us/.test(es.html), 'y desde el listado en español, en español');

  console.log('\nCambio de idioma');
  const esDeEs = conmutor(es.html, 'es'); const enDeEs = conmutor(es.html, 'en'); const enDeEn = conmutor(en.html, 'en'); const esDeEn = conmutor(en.html, 'es');
  check(esDeEs?.actual === true && esDeEs.etiqueta === 'ES' && enDeEs?.href === '/en/catalogo/' && enDeEs.actual === false, 'en el listado español marca "ES" como actual y "EN" lleva al listado en inglés');
  check(enDeEn?.actual === true && enDeEn.etiqueta === 'EN' && esDeEn?.href === '/catalogo/' && esDeEn.actual === false, 'en el inglés marca "EN" y "ES" vuelve al español');
  check(/hreflang="es-MX"/.test(esDeEn.attrs) && /lang="es"/.test(esDeEn.attrs) && /hreflang="en-US"/.test(enDeEs.attrs), 'cada enlace declara el idioma al que lleva');
  for (const [nombre, pagina] of [['español', es], ['inglesa', en]]) {
    check(!/href="\/(admin|admin-login|test)[/"]/.test(pagina.html), `el listado ${nombre} no enlaza al administrador`);
  }

  console.log('\nDirecciones con otra carpeta o sin barra final');
  for (const [ruta, destino] of [['/en/catalogo', '/en/catalogo/'], ['/catalogo', '/catalogo/'], ['/en/catalogo/xv-anos', '/en/catalogo/quinceanera/'], ['/en/catalogo/boda/', '/en/catalogo/wedding/'], [`/en/catalogo/xv-anos/${NOMBRE_XV}`, `/en/catalogo/quinceanera/${NOMBRE_XV}`]]) {
    const r = await pedir(ruta);
    check(r.estado === 301 && String(r.cabeceras.get('location')).endsWith(destino), `${ruta} redirige (301) a ${destino} (${r.estado} → ${r.cabeceras.get('location')})`);
  }

  console.log('\nCategorías en los dos idiomas');
  const catEs = await pedir('/catalogo/xv-anos/');
  const catEn = await pedir('/en/catalogo/quinceanera/');
  check(catEs.estado === 200 && catEn.estado === 200, 'responden las dos');
  check(/<html lang="es-MX" data-im-chrome-lang="es">/.test(catEs.html) && /<html lang="en-US" data-im-chrome-lang="en">/.test(catEn.html) && /rel="canonical" href="[^"]*\/en\/catalogo\/quinceanera\/"/.test(catEn.html), 'la categoría en inglés declara su idioma y su dirección');
  check(/<h1 id="cat-h"[^>]*>[^<]*digital invitations<\/h1>/.test(catEn.html) && !/Invitaciones digitales de|Diseños de/.test(visible(catEn.html).replace(/<header[\s\S]*?<\/header>/, '')), 'la categoría en inglés está escrita en inglés');
  const migas = (/nav class="crumbs[^"]*"[\s\S]*?<\/nav>/.exec(catEn.html)?.[0]) || '';
  check(/href="[^"]*\/en-us\/"[^>]*>Home<\/a>/.test(migas) && /href="\/en\/catalogo\/"[^>]*>Catalog<\/a>/.test(migas) && !/href="\/catalogo\//.test(migas), 'sus migas de pan ("Home", "Catalog") llevan a páginas en inglés');
  check(enlacesAlEspanol(catEn.html).length === 0, 'y ningún enlace de la categoría en inglés lleva a la versión en español (salvo el cambio de idioma)');
  check(/<h1 id="cat-h"[^>]*>Invitaciones digitales de/.test(catEs.html) && !/digital invitations|Available designs|How it works/.test(visible(catEs.html)), 'la categoría en español sigue en español');

  console.log('\nLo que no existe');
  for (const [ruta, idioma, frase] of [['/en/catalogo/quinceanera/no-existe', 'en-US', 'This invitation does not exist'], ['/en/catalogo/no-existe/', 'en-US', 'This invitation does not exist'], ['/en/catalogo/NO%20EXISTE/', 'en-US', 'This invitation does not exist'], ['/catalogo/xv-anos/no-existe', 'es-MX', 'Esta invitación no existe'], ['/catalogo/no-existe/', 'es-MX', 'Esta invitación no existe']]) {
    const r = await pedir(ruta);
    check(r.estado === 404 && r.cabeceras.get('x-robots-tag') === 'noindex' && r.html.includes(frase) && r.html.includes(`<html lang="${idioma}"`), `${ruta} responde 404, noindex y en el idioma pedido (${r.estado})`);
  }

  console.log('\nPágina de producto: sin traducción disponible todavía');
  // Sin llave de Google (como cuando se quedan sin créditos) la página en inglés no se puede generar.
  // Las fotos del diseño se generan en segundo plano y, cuando aparecen, la
  // página trae textos nuevos (lo que dice la foto del héroe). Se espera a que
  // existan para que la traducción de prueba cubra todo lo que dice la página.
  for (let i = 0; i < 90; i++) {
    const p = await pedir(`/catalogo/${SLUG_XV}`);
    if (/storage\/hero\//.test(p.html)) break;
    await dormir(1000);
  }
  const pagEs = await pedir(`/catalogo/${SLUG_XV}`);
  const rutaEn = `/en/catalogo/quinceanera/${NOMBRE_XV}`;
  // Caché de traducciones de prueba: cada texto pasa con una marca delante
  // (así el servidor genera y guarda la página sin llamar a Google). El
  // servidor la lee una sola vez, así que se escribe antes de la primera
  // visita a una página en inglés.
  const traduccion = (fuente) => (/^</.test(fuente) ? fuente.replace(/^(<[^>]*>)/, '$1EN: ') : `EN: ${fuente}`);
  const sinMarco = (html) => html.replace(/<!--im:chrome:[a-z]+-->[\s\S]*?<!--\/im:chrome:[a-z]+-->/g, '');
  const { bloques, atributos } = extraerTextos(sinMarco(pagEs.html));
  const textos = new Set([...bloques.map((b) => b.fuente), ...atributos.map((a) => a.fuente), ...bloques.flatMap((b) => b.atributos.map((a) => a.fuente))]);
  const ld = JSON.parse(/<script type="application\/ld\+json">([^<]*)<\/script>/.exec(pagEs.html)[1])['@graph'];
  const TRADUCIR = new Set(['name', 'description', 'caption', 'text', 'category', 'color']);
  const visitar = (n) => { if (Array.isArray(n)) { n.forEach(visitar); return; } if (!n || typeof n !== 'object') return; for (const [k, v] of Object.entries(n)) { if (TRADUCIR.has(k) && typeof v === 'string') textos.add(v); else if (typeof v !== 'string') visitar(v); } };
  visitar(ld);
  const tituloEs = /<title[^>]*>([^<]*)<\/title>/.exec(pagEs.html)[1];
  textos.add(tituloEs.replace(/ \| Invitaciones Modernas$/, ''));
  mkdirSync(join(servidor.dataDir, 'storage', 'translation-cache'), { recursive: true });
  writeFileSync(join(servidor.dataDir, 'storage', 'translation-cache', 'textos-es-en.json'), JSON.stringify(Object.fromEntries([...textos].map((f) => [f, traduccion(f)]))));

  const sinEn = await pedir(rutaEn);
  check(pagEs.estado === 200 && conmutor(pagEs.html, 'en')?.href === rutaEn && conmutor(pagEs.html, 'es')?.actual === true, 'la página en español marca su idioma y su cambio lleva a la versión en inglés');
  check(/<link rel="alternate" hreflang="x-default"/.test(pagEs.html) && !/<link rel="alternate" hreflang="en-US"/.test(pagEs.html) && !/og:locale:alternate" content="en_US"/.test(pagEs.html), 'mientras esa versión no existe, la española no la anuncia');
  check(sinEn.estado === 200 && sinEn.cabeceras.get('x-robots-tag') === 'noindex, follow', `la dirección en inglés responde 200 y "noindex, follow" (${sinEn.estado})`);
  check(/<html lang="es-MX" data-im-chrome-lang="en">/.test(sinEn.html) && /<meta name="robots" content="noindex, follow">/.test(sinEn.html), 'se declara en español (no es la versión en inglés) y pide no indexarse');
  check(!/<link rel="canonical"/.test(sinEn.html) && !/<link rel="alternate" hreflang/.test(sinEn.html), 'y no declara canónica ni hreflang propios: eso lo declara la página en español');
  const aviso = /<p class="im-hd__aviso"[^>]*>([^<]*)<\/p>/.exec(sinEn.html)?.[1] || [...sinEn.html.matchAll(/class="im-hd__aviso"[^>]*>([^<]*)</g)].map((m) => m[1]).join(' ');
  check(/not available in English yet, so it is shown in Spanish/.test(aviso), `el encabezado avisa, en inglés, que se muestra en español (${aviso.slice(0, 50)}…)`);
  check(conmutor(sinEn.html, 'en')?.actual === true && texto(visible(sinMarco(sinEn.html))) === texto(visible(sinMarco(pagEs.html))), 'lo que se muestra en la dirección en inglés es la página en español (solo cambia el marco)');
  {
    // Con la preferencia en inglés guardada, esa página no se vuelve a cargar sin parar.
    const page = await nueva({ idioma: 'en' });
    let navegaciones = 0;
    page.on('framenavigated', (f) => { if (f === page.mainFrame()) navegaciones++; });
    await page.goto(`${base}${rutaEn}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await dormir(1500);
    check(navegaciones === 1 && rutaDe(page) === rutaEn, `la página sin traducción no se recarga en bucle (${navegaciones} navegación)`);
    const visto = await page.evaluate(() => { const a = document.querySelector('.im-hd__aviso'); return a ? { texto: a.textContent, visible: a.getBoundingClientRect().height > 0 } : null; });
    check(visto?.visible && /not available in English yet/.test(visto.texto), 'y el aviso se ve en la pantalla');
    await cerrar(page);
  }

  console.log('\nPágina de producto: con su versión en inglés');
  db.prepare("UPDATE admin_config SET html_google_api_key = 'llave-de-prueba' WHERE id = 1").run();
  const generado = await pedir(rutaEn);
  check(generado.estado === 200 && generado.cabeceras.get('x-robots-tag') === null && /<html lang="en-US" data-im-chrome-lang="en">/.test(generado.html), `la primera visita genera la página en inglés (${generado.estado})`);
  const guardada = db.prepare('SELECT product_page_en FROM catalogo WHERE slug = ?').get(SLUG_XV)?.product_page_en;
  check(typeof guardada === 'string' && /<!-- im-en:[0-9a-f]{16} -->/.test(guardada) && generado.html.includes('EN: '), 'la guarda en el catálogo junto con la huella de la página en español');
  const vigente = await pedir(rutaEn);
  check(vigente.html === generado.html, 'la siguiente visita sirve la página guardada, igual');
  check(enlacesAlEspanol(vigente.html).length === 0 && /href="\/en\/catalogo\/"/.test(vigente.html), 'los enlaces del cuerpo (migas) llevan a páginas en inglés; el único enlace al español es el cambio de idioma');
  const aPreciosEn = [...vigente.html.matchAll(/.{0,90}digital\.invitacionesmodernas\.com\/es-us.{0,60}/g)].map((m) => m[0].replace(/\s+/g, ' ')).slice(0, 3);
  check(/https:\/\/digital\.invitacionesmodernas\.com\/en-us\//.test(vigente.html) && aPreciosEn.length === 0, `y el sitio de precios abre en inglés${aPreciosEn.length ? ` (queda el español en: ${aPreciosEn.join(' ‖ ')})` : ''}`);
  check(/rel="canonical"[^>]*href="[^"]*\/en\/catalogo\/quinceanera\//.test(vigente.html) && /hreflang="x-default" href="[^"]*\/catalogo\//.test(vigente.html), 'la cabecera declara canónica en inglés y el español como base');
  check(conmutor(vigente.html, 'en')?.actual === true && !/class="im-hd__aviso"/.test(vigente.html), 'marca el idioma y ningún aviso de respaldo');
  const pagEs2 = await pedir(`/catalogo/${SLUG_XV}`);
  // (Se compara lo que se lee: las fotos del diseño pueden aparecer entre una visita y otra.)
  const loQueSeLee = (h) => texto(visible(sinMarco(h)));
  check(/<link rel="alternate" hreflang="en-US" href="[^"]*\/en\/catalogo\/quinceanera\//.test(pagEs2.html) && loQueSeLee(pagEs2.html) === loQueSeLee(pagEs.html), 'ahora la página en español sí anuncia su versión en inglés (y no cambió en nada más)');

  console.log('\nEl listado en inglés toma el nombre del diseño de su página en inglés');
  // El nombre de la tarjeta es el nombre del diseño tal como se tradujo en su página.
  const nombreEn = traduccion('Vaquera');
  const en2 = await pedir('/en/catalogo/');
  check(/EN: /.test(nombreEn) && tarjetas(en2.html).some((t) => t.href === rutaEn && t.nombre === nombreEn), `la tarjeta dice el nombre del diseño tal como se tradujo en su página (${tarjetas(en2.html).find((t) => t.href === rutaEn)?.nombre})`);

  console.log('\nDirección anterior de un diseño');
  for (const [ruta, destino] of [[`/en/catalogo/quinceanera/${SLUG_XV_VIEJO.split('/')[1]}`, rutaEn], [`/en/catalogo/xv-anos/${SLUG_XV_VIEJO.split('/')[1]}`, rutaEn], [`/catalogo/${SLUG_XV_VIEJO}`, `/catalogo/${SLUG_XV}`]]) {
    const r = await pedir(ruta);
    check(r.estado === 301 && String(r.cabeceras.get('location')).endsWith(destino), `${ruta} lleva a la dirección actual (${r.estado} → ${r.cabeceras.get('location')})`);
  }

  console.log('\nEn el navegador: quien eligió inglés en el generador');
  let page = await nueva();
  await page.goto(`${base}/catalogo/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await dormir(1000);
  check(rutaDe(page) === '/catalogo/', 'sin preferencia guardada, el listado en español se queda en español (los buscadores no son redirigidos)');
  check(await page.evaluate(() => document.querySelector('[data-im-mis]').hidden === true), 'sin sesión en el generador, no se ofrece "Mis invitaciones"');
  await page.click('[data-im-lang="en"]');
  await dormir(1500);
  check(rutaDe(page) === '/en/catalogo/' && await page.evaluate(() => localStorage.getItem('im_lang')) === 'en', 'tocar "EN" abre el listado en inglés y guarda la preferencia del generador');
  await page.click('[data-im-lang="es"]');
  await dormir(1500);
  check(rutaDe(page) === '/catalogo/' && await page.evaluate(() => localStorage.getItem('im_lang')) === 'es', 'tocar "ES" vuelve al español y guarda esa preferencia');
  await cerrar(page);

  for (const [ruta, destino] of [['/catalogo/', '/en/catalogo/'], [`/catalogo/${SLUG_XV}`, rutaEn]]) {
    page = await nueva({ idioma: 'en' });
    let navegaciones = 0;
    page.on('framenavigated', (f) => { if (f === page.mainFrame()) navegaciones++; });
    await page.goto(`${base}${ruta}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await dormir(1500);
    check(rutaDe(page) === destino && navegaciones === 2, `con inglés elegido, ${ruta} abre en su versión en inglés (una sola redirección)`);
    await cerrar(page);
  }

  console.log('\nRegreso a "Mis invitaciones"');
  page = await nueva({ sesion: true });
  await page.goto(`${base}/en/catalogo/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => document.querySelector('[data-im-mis]') && !document.querySelector('[data-im-mis]').hidden, { timeout: 15000 });
  check((await page.evaluate(() => document.querySelector('[data-im-mis]').textContent)) === 'My invitations', 'con sesión, el encabezado en inglés ofrece "My invitations"');
  await Promise.all([page.waitForNavigation({ timeout: 60000 }), page.click('[data-im-mis]')]);
  await page.waitForFunction(() => /Mis Invitaciones|My Invitations/.test(document.body.innerText), { timeout: 60000 });
  check(rutaDe(page) === '/', 'y lleva al panel');
  await cerrar(page);

  console.log('\nEl panel lleva al catálogo en el idioma elegido');
  page = await nueva({ sesion: true });
  // (Ventana baja a propósito: con pocas invitaciones la página es corta y así
  // sí se puede bajar hasta que el enlace de arriba salga de la pantalla.)
  await page.setViewport({ width: 1366, height: 500 });
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => document.body.innerText.includes('Mis Invitaciones'), { timeout: 60000 });
  await dormir(800);
  const enlacesPanel = () => page.evaluate(() => [...document.querySelectorAll('a')]
    .filter((a) => /\/(en\/)?catalogo\/$/.test(a.getAttribute('href') || ''))
    // (Un elemento con position: fixed tiene offsetParent === null: se mira por su tamaño y su opacidad.)
    .map((a) => { const r = a.getBoundingClientRect(); const cs = getComputedStyle(a); return { href: a.getAttribute('href'), titulo: a.getAttribute('title') || '', texto: a.innerText.trim(), visible: cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.9 && r.width > 0 && r.height > 0, fijo: cs.position === 'fixed', enPantalla: r.width > 0 && r.height > 0 && r.left >= 0 && r.right <= window.innerWidth && r.top >= 0 && r.bottom <= window.innerHeight }; }));
  // (El panel carga invitaciones animadas en iframes: no se espera un tiempo fijo,
  // sino a que el botón fijo esté como se espera.)
  const esperarFijo = (visible) => page.waitForFunction((v) => {
    const a = [...document.querySelectorAll('a')].find((x) => /\/(en\/)?catalogo\/$/.test(x.getAttribute('href') || '') && getComputedStyle(x).position === 'fixed');
    return !!a && (Number(getComputedStyle(a).opacity) > 0.9) === v;
  }, { timeout: 20000 }, visible);
  const bajarAlFinal = async () => { await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await esperarFijo(true); };
  const subirAlInicio = async () => { await page.evaluate(() => window.scrollTo(0, 0)); await esperarFijo(false); };
  const arriba = (lista, texto) => lista.find((e) => !e.fijo && e.texto === texto);
  const fijo = (lista, texto, titulo) => lista.find((e) => e.fijo && e.texto === texto && e.titulo === titulo);
  let enlaces = await enlacesPanel();
  check(enlaces.length === 2 && enlaces.every((e) => e.href.endsWith('/catalogo/') && !e.href.includes('/en/')), `en español hay dos enlaces al catálogo, ambos a "/catalogo/" (${enlaces.map((e) => e.texto).join(' | ')})`);
  check(!!arriba(enlaces, 'O elige un diseño del catálogo')?.enPantalla && fijo(enlaces, 'Catálogo', 'Ver el catálogo de diseños') && !enlaces.find((e) => e.fijo).visible, 'al entrar se ve el de debajo del botón de crear, y el botón fijo aún no (no tapa nada)');
  await bajarAlFinal();
  enlaces = await enlacesPanel();
  check(enlaces.find((e) => e.fijo).visible && enlaces.find((e) => e.fijo).enPantalla && (await page.evaluate(() => window.scrollY)) > 0, 'al bajar, cuando el de arriba sale de la pantalla, aparece el botón fijo y se queda a la vista');
  await subirAlInicio();
  check(await idiomaDelPanel(page, 'en'), 'se elige "EN" en el panel');
  await page.waitForFunction(() => document.body.innerText.includes('My Invitations'), { timeout: 15000 });
  await dormir(500);
  enlaces = await enlacesPanel();
  check(enlaces.length === 2 && enlaces.every((e) => e.href.endsWith('/en/catalogo/')), `y en inglés los dos llevan a "/en/catalogo/" (${enlaces.map((e) => e.texto).join(' | ')})`);
  check(arriba(enlaces, 'Or pick a design from the catalog')?.enPantalla && !!fijo(enlaces, 'Catalog', 'Browse the design catalog'), 'con sus textos en inglés');
  check(!/Catálogo|diseño del catálogo/.test(await page.evaluate(() => document.body.innerText)), 'el panel en inglés no deja esos textos en español');
  await bajarAlFinal();
  await Promise.all([page.waitForNavigation({ timeout: 60000 }), page.evaluate(() => [...document.querySelectorAll('a')].find((a) => /\/en\/catalogo\/$/.test(a.getAttribute('href') || '') && getComputedStyle(a).position === 'fixed').click())]);
  await page.waitForFunction(() => document.documentElement.dataset.imChromeLang === 'en' && /Digital invitations for your celebration/.test(document.body.innerText), { timeout: 15000 });
  check(rutaDe(page) === '/en/catalogo/', 'el botón fijo abre el catálogo en inglés');
  await cerrar(page);

  console.log('\nEn el celular');
  for (const [ruta, idioma] of [['/catalogo/', 'es'], ['/en/catalogo/', 'en'], [`/catalogo/${SLUG_XV}`, 'es'], [rutaEn, 'en']]) {
    page = await nueva({ movil: true, sesion: true });
    await page.goto(`${base}${ruta}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await dormir(600);
    const medidas = await page.evaluate(() => {
      const r = document.querySelector('.im-hd').getBoundingClientRect();
      return { ancho: document.documentElement.scrollWidth, pantalla: window.innerWidth, alto: Math.round(r.height), arriba: Math.round(r.top), idioma: document.documentElement.dataset.imChromeLang, cambio: !!document.querySelector('.im-hd [data-im-lang]') };
    });
    check(medidas.ancho <= medidas.pantalla && medidas.alto >= 40 && medidas.arriba >= 0 && medidas.arriba < 80 && medidas.idioma === idioma && medidas.cambio, `${ruta} no se desborda y el encabezado con el cambio de idioma se ve arriba (${medidas.ancho}/${medidas.pantalla}px, encabezado ${medidas.alto}px)`);
    await cerrar(page);
  }
  page = await nueva({ movil: true, sesion: true });
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => document.body.innerText.includes('Mis Invitaciones'), { timeout: 60000 });
  await dormir(800);
  const panelMovil = await page.evaluate(() => {
    const enPantalla = (a) => { const r = a.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.left >= 0 && r.right <= window.innerWidth && r.top >= 0 && r.bottom <= window.innerHeight; };
    return {
      ancho: document.documentElement.scrollWidth,
      pantalla: window.innerWidth,
      bajoElBoton: enPantalla([...document.querySelectorAll('a')].find((a) => a.innerText.trim() === 'O elige un diseño del catálogo')),
      fijoOculto: Number(getComputedStyle(document.querySelector('a[title="Ver el catálogo de diseños"]')).opacity) < 0.1,
    };
  });
  check(panelMovil.ancho <= panelMovil.pantalla && panelMovil.bajoElBoton && panelMovil.fijoOculto, `el panel tampoco se desborda: se ve el enlace de arriba y el botón fijo no tapa los botones de la invitación (${panelMovil.ancho}/${panelMovil.pantalla}px)`);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await esperarFijo(true);
  const fijoMovil = await page.evaluate(() => { const a = document.querySelector('a[title="Ver el catálogo de diseños"]'); const r = a.getBoundingClientRect(); return Number(getComputedStyle(a).opacity) > 0.9 && r.left >= 0 && r.right <= window.innerWidth && r.top >= 0 && r.bottom <= window.innerHeight; });
  check(fijoMovil, 'y al bajar aparece el botón fijo, cabiendo en la pantalla');
  await cerrar(page);

  console.log('\nEl editor lleva al catálogo en otra pestaña');
  for (const [idioma, titulo, etiqueta, destino] of [['es', 'Catálogo de diseños (abre en otra pestaña)', 'Catálogo', '/catalogo/'], ['en', 'Design catalog (opens in a new tab)', 'Catalog', '/en/catalogo/']]) {
    page = await nueva({ idioma, sesion: true });
    await page.evaluateOnNewDocument(() => { try { localStorage.setItem('im_editor_onboarded', '1'); } catch { /* sin almacenamiento */ } });
    await page.goto(`${base}/editor/editor_test.html?purchaseId=${servidor.planId}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction((t) => document.querySelector(`a[title="${t}"]`), { timeout: 60000 }, titulo);
    const enlace = await page.evaluate((t) => {
      const a = document.querySelector(`a[title="${t}"]`);
      const r = a.getBoundingClientRect();
      const barra = document.querySelector('.w-80');
      return { href: a.getAttribute('href'), destino: a.getAttribute('target'), rel: a.getAttribute('rel') || '', texto: a.innerText.trim(), visible: a.offsetParent !== null, enPantalla: r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight && r.right <= barra.getBoundingClientRect().right, desborde: barra.scrollWidth > barra.clientWidth + 1 };
    }, titulo);
    check(enlace.visible && enlace.texto === etiqueta && enlace.href.endsWith(destino) && enlace.destino === '_blank' && /noopener/.test(enlace.rel), `en ${idioma === 'en' ? 'inglés' : 'español'}: "${enlace.texto}" lleva a ${destino}, en otra pestaña`);
    check(enlace.enPantalla && !enlace.desborde, `en ${idioma === 'en' ? 'inglés' : 'español'}: el enlace se ve sin mover la barra lateral, y la barra no se desborda a lo ancho`);
    await cerrar(page);
  }

  console.log('\nEnlace del administrador a la página en inglés');
  {
    // (Solo lectura: se abre el historial y se mira a dónde lleva.)
    page = await nueva();
    await page.evaluateOnNewDocument((t) => { try { localStorage.setItem('admin_token', t); } catch { /* sin almacenamiento */ } }, servidor.tokenAdmin);
    await page.goto(`${base}/admin`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => [...document.querySelectorAll('button, a')].some((b) => b.offsetParent !== null && b.textContent.trim() === 'Historial'), { timeout: 60000 });
    await page.evaluate(() => [...document.querySelectorAll('button, a')].find((b) => b.offsetParent !== null && b.textContent.trim() === 'Historial').click());
    await page.waitForFunction((n) => !!document.querySelector(`a[title="Ver página SEO en inglés"][href$="/${n}"]`), { timeout: 60000 }, NOMBRE_XV);
    const href = await page.evaluate((n) => document.querySelector(`a[title="Ver página SEO en inglés"][href$="/${n}"]`).getAttribute('href'), NOMBRE_XV);
    check(href === `${base}${rutaEn}`, `el botón lleva a la versión en inglés de la página, con su carpeta en inglés (${href})`);
    const r = await fetch(href);
    check(r.ok && /<html lang="en-US" data-im-chrome-lang="en">/.test(await r.text()), `y esa dirección abre en inglés (${r.status})`);
    await cerrar(page);
  }
}

try {
  await ejecutar();
} catch (error) {
  fallos++;
  console.error('\nLa prueba se interrumpió:', error?.stack || error);
  console.error(servidor.registro().split('\n').filter((l) => /Error|^\s+at /.test(l)).slice(0, 10).join('\n'));
} finally {
  await browser.close();
  db.close();
  await servidor.detener();
}
console.log(fallos ? `\n${fallos} FALLO${fallos === 1 ? '' : 'S'}` : '\nTODO OK');
process.exit(fallos ? 1 : 0);
