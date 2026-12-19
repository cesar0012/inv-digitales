// Prueba del catálogo en los dos idiomas y de su enlace desde el generador.
//
// El catálogo existe en español (/catalogo/…) y en inglés (/en/catalogo/…):
// listado, categorías y páginas de producto, con la franja ES | EN arriba.
// El idioma elegido en el generador (localStorage "im_lang") es el mismo que
// usa el catálogo: quien eligió inglés lo abre en inglés. El panel lleva el
// enlace debajo del botón de crear y un botón fijo que entra cuando ese enlace
// sale de la pantalla; el editor lo lleva al pie de la barra lateral (en otra
// pestaña). El administrador tiene un enlace a la página de cada diseño en inglés.
//
// La página en inglés de un diseño se traduce con Google. Aquí no se llama a
// Google: se llena la caché de traducciones del servidor de prueba con los
// mismos textos marcados ("EN: …") para ejercer el flujo real (generar al
// vuelo, guardar y después servir la guardada).
//
// Levanta sola un servidor de prueba con una copia temporal de la base de datos
// (ver _test-helpers/servidor-de-prueba.mjs). Requiere `npm run build` previo.
//
//   node scripts/_test-catalogo-idioma.mjs
import puppeteer from 'puppeteer';
import Database from 'better-sqlite3';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { iniciarServidorDePrueba } from './_test-helpers/servidor-de-prueba.mjs';
import { extraerTextos } from '../server/invitationTranslator.js';

const servidor = await iniciarServidorDePrueba();
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'], protocolTimeout: 60000 });
let fallos = 0;
const check = (ok, nombre) => { if (!ok) fallos++; console.log(`  ${ok ? '✓' : '✗ FALLO'} ${nombre}`); };

const PUBLIC_URL = 'https://generador.invitacionesmodernas.com';
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
// Se cierra al terminar (en Windows, la copia temporal no se borra con la base abierta).
const db = new Database(servidor.dbFile);

/** Pide una página al servidor de prueba sin seguir redirecciones. */
const pedir = async (ruta) => {
  const r = await fetch(`${servidor.baseUrl}${ruta}`, { redirect: 'manual' });
  return { estado: r.status, cabeceras: r.headers, html: await r.text() };
};

/** La franja de idioma de una página: idioma actual y, en las españolas, la dirección de su versión en inglés. */
const franja = (html) => {
  const m = /<div class="im-langbar" data-im-langbar data-im-page-lang="(es|en)"(?: data-im-alt-href="([^"]*)")?>/.exec(html);
  return m ? { idioma: m[1], alterna: m[2] || null } : null;
};

/** La página sin la franja (su hoja de estilos, su bloque y su guion). */
const sinFranja = (html) => {
  let s = html.replace(/<style>\.im-langbar\{[\s\S]*?color:#fff\}<\/style>/g, '');
  const i = s.indexOf('\n  <div class="im-langbar"');
  if (i >= 0) {
    const k = s.indexOf('</script>', s.indexOf('<script>', i));
    s = s.slice(0, i) + s.slice(k + '</script>'.length);
  }
  return s;
};

/** Solo lo que se lee (sin estilos, guiones ni comentarios). */
const visible = (html) => html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<!--[\s\S]*?-->/g, '');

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

  console.log('\nListado en los dos idiomas');
  const es = await pedir('/catalogo/');
  const en = await pedir('/en/catalogo/');
  check(es.estado === 200 && en.estado === 200, `responden las dos direcciones (${es.estado} y ${en.estado})`);
  check(/<html lang="es">/.test(es.html) && /<html lang="en">/.test(en.html), 'cada una declara su idioma');
  check(/<title>Catálogo de invitaciones digitales \| Invitaciones Modernas<\/title>/.test(es.html), 'la española conserva su título');
  check(/<title>Digital Invitation Catalog \| Invitaciones Modernas<\/title>/.test(en.html), 'la inglesa tiene el suyo');
  check(/rel="canonical" href="[^"]*\/catalogo\/"/.test(es.html) && /rel="canonical" href="[^"]*\/en\/catalogo\/"/.test(en.html), 'cada una es canónica en su propia dirección');
  for (const [nombre, pagina] of [['española', es], ['inglesa', en]]) {
    const alternos = [...pagina.html.matchAll(/<link rel="alternate" hreflang="([^"]*)" href="([^"]*)">/g)].map((m) => `${m[1]}=${m[2]}`).join(' ');
    check(alternos === `es=${PUBLIC_URL}/catalogo/ en=${PUBLIC_URL}/en/catalogo/ x-default=${PUBLIC_URL}/catalogo/`, `la ${nombre} declara la otra versión (hreflang) y el español como base`);
  }
  check(/og:locale" content="es_MX"/.test(es.html) && /og:locale" content="en_US"/.test(en.html), 'y el idioma de cada una al compartirse');
  for (const frase of ['Digital invitations for your celebration', 'Available designs', 'Pick a design', 'View design', 'How it works', 'Prices', 'One-time payment per event']) check(en.html.includes(frase), `inglés: "${frase}"`);
  const restos = ['Diseños disponibles', 'Elegir un diseño', 'Ver diseño', 'Cómo funciona', 'Precios', 'Invitaciones digitales para tu celebración', 'Pago único por evento'].filter((f) => visible(sinFranja(en.html)).includes(f));
  check(restos.length === 0, `el listado en inglés no deja textos en español${restos.length ? ` (${restos.join(' | ')})` : ''}`);
  check(/Desde \$30 USD/.test(es.html) && /From \$30 USD/.test(en.html) && /desde \$55 USD/.test(es.html) && /from \$55 USD/.test(en.html), 'los precios son los mismos en los dos idiomas');
  const tarjetasEs = [...es.html.matchAll(/class="card-link" href="([^"]+)"/g)].map((m) => m[1]);
  const tarjetasEn = [...en.html.matchAll(/class="card-link" href="([^"]+)"/g)].map((m) => m[1]);
  check(tarjetasEs.length > 0 && tarjetasEn.length === tarjetasEs.length && tarjetasEn.every((h, i) => h === tarjetasEs[i].replace(/^\/catalogo\//, '/en/catalogo/')), `los ${tarjetasEs.length} diseños son los mismos y cada tarjeta lleva a su página en inglés`);
  check(!/href="\/catalogo\//.test(sinFranja(en.html)) && /href="\/en\/catalogo\/"/.test(sinFranja(en.html)), 'ningún enlace del listado en inglés lleva a la versión en español');
  check(/https:\/\/digital\.invitacionesmodernas\.com\/en-us\//.test(sinFranja(en.html)) && !/digital\.invitacionesmodernas\.com\/es-us/.test(sinFranja(en.html)), 'el sitio de precios abre en su versión en inglés');
  check(/https:\/\/digital\.invitacionesmodernas\.com\/es-us\//.test(sinFranja(es.html)) && !/digital\.invitacionesmodernas\.com\/en-us/.test(sinFranja(es.html)), 'y desde el listado en español, en español');

  console.log('\nFranja de idioma');
  check(franja(es.html)?.idioma === 'es' && franja(es.html)?.alterna === '/en/catalogo/', 'en el listado español marca "ES" y conoce su versión en inglés');
  check(franja(en.html)?.idioma === 'en' && franja(en.html)?.alterna === null, 'en el inglés marca "EN"');
  for (const [nombre, pagina] of [['español', es], ['inglés', en]]) {
    const actual = new RegExp(`data-im-lang="${pagina === es ? 'es' : 'en'}"[^>]*aria-current="page"`).test(pagina.html);
    check(actual && (pagina.html.match(/<div class="im-langbar"/g) || []).length === 1, `el listado ${nombre} trae una sola franja y marca el idioma actual`);
  }
  for (const [nombre, pagina] of [['español', es], ['inglés', en]]) {
    check(!/href="\/(admin|admin-login|test)[/"]/.test(pagina.html), `el listado ${nombre} no enlaza al administrador`);
  }

  console.log('\nDirecciones sin barra final');
  for (const [ruta, destino] of [['/en/catalogo', '/en/catalogo/'], ['/catalogo', '/catalogo/'], ['/en/catalogo/xv-anos', '/en/catalogo/xv-anos/']]) {
    const r = await pedir(ruta);
    check(r.estado === 301 && String(r.cabeceras.get('location')).endsWith(destino), `${ruta} redirige (301) a ${destino} (${r.estado} → ${r.cabeceras.get('location')})`);
  }

  console.log('\nCategorías en los dos idiomas');
  const categoria = tarjetasEs[0]?.split('/')[2] || '';
  if (!categoria) console.log('  (esta base no tiene diseños publicados: sin comprobar categorías ni páginas de producto)');
  else {
    const catEs = await pedir(`/catalogo/${categoria}/`);
    const catEn = await pedir(`/en/catalogo/${categoria}/`);
    check(catEs.estado === 200 && catEn.estado === 200, `responden las dos (${categoria})`);
    check(/<html lang="es">/.test(catEs.html) && /<html lang="en">/.test(catEn.html) && /rel="canonical" href="[^"]*\/en\/catalogo\/[^"/]+\/"/.test(catEn.html), 'la categoría en inglés declara su idioma y su dirección');
    check(/<h1 id="cat-h"[^>]*>[^<]*digital invitations<\/h1>/.test(catEn.html) && !/Invitaciones digitales de|Explora otros tipos/.test(visible(catEn.html)), 'la categoría en inglés está escrita en inglés');
    const migas = [...catEn.html.matchAll(/<nav class="crumbs[^"]*"[\s\S]*?<\/nav>/g)][0]?.[0] || '';
    check(/href="[^"]*\/en-us\/"[^>]*>Home<\/a>/.test(migas) && /href="\/en\/catalogo\/"[^>]*>Catalog<\/a>/.test(migas) && !/href="\/catalogo\//.test(migas), 'sus migas de pan ("Home", "Catalog") llevan a páginas en inglés');
    check(!/href="\/catalogo\//.test(sinFranja(catEn.html)), 'y ningún enlace de la categoría en inglés lleva a la versión en español');
    check(/<h1 id="cat-h"[^>]*>Invitaciones digitales de/.test(catEs.html) && /Diseños de/.test(visible(catEs.html)) && !/digital invitations|Available designs|How it works/.test(visible(catEs.html)), 'la categoría en español sigue en español');
  }

  console.log('\nLo que no existe');
  const ausentes = [
    ['/en/catalogo/no-existe/', 'en', 'This invitation doesn’t exist'],
    ['/en/catalogo/xv-anos/no-existe', 'en', 'This invitation doesn’t exist'],
    ['/en/catalogo/NO%20EXISTE/', 'en', 'This invitation doesn’t exist'],
    ['/catalogo/no-existe/', 'es', 'Esta invitación no existe'],
    ['/catalogo/no-existe/', 'es', 'Esta invitación no existe']
  ];
  for (const [ruta, idioma, frase] of ausentes) {
    const r = await pedir(ruta);
    check(r.estado === 404 && r.cabeceras.get('x-robots-tag') === 'noindex' && r.html.includes(frase) && r.html.includes(`<html lang="${idioma}">`), `${ruta} responde 404, noindex y en el idioma pedido`);
  }

  if (categoria) {
    const slug = tarjetasEs[0].replace(/^\/catalogo\//, '');

    console.log('\nPágina de producto: sin traducción disponible todavía');
    // Sin llave de Google (como cuando se quedan sin créditos) la página en inglés no se puede generar.
    db.prepare("UPDATE admin_config SET html_google_api_key = '' WHERE id = 1").run();
    db.prepare('UPDATE catalogo SET product_page_en = NULL, old_slug = NULL WHERE slug = ?').run(slug);
    const pagEs = await pedir(`/catalogo/${slug}`);
    const sinEn = await pedir(`/en/catalogo/${slug}`);
    check(pagEs.estado === 200 && franja(pagEs.html)?.idioma === 'es' && franja(pagEs.html)?.alterna === `/en/catalogo/${slug}`, 'la página en español lleva la franja y conoce su versión en inglés');
    check(/<link rel="alternate" hreflang="x-default"/.test(pagEs.html) && !/<link rel="alternate" hreflang="en"/.test(pagEs.html), 'mientras esa versión no existe, la española no la anuncia');
    check(sinEn.estado === 200 && sinEn.cabeceras.get('x-robots-tag') === 'noindex, follow', `la dirección en inglés responde 200 y "noindex, follow" (${sinEn.estado})`);
    check(/<html lang="es">/.test(sinEn.html) && /<meta name="robots" content="noindex, follow">/.test(sinEn.html), 'se declara en español (no es la versión en inglés) y pide no indexarse');
    check(!/<link rel="canonical"/.test(sinEn.html) && !/<link rel="alternate" hreflang/.test(sinEn.html), 'y no declara canónica ni hreflang propios: eso lo declara la página en español');
    check(franja(sinEn.html)?.idioma === 'en' && sinEn.html.includes('This page is not available in English yet, so it is shown in Spanish.'), 'la franja avisa, en inglés, que se muestra en español');
    const sinCabecera = (h) => sinFranja(h).replace(/\n[ \t]*<link rel="(canonical|alternate)"[^>]*>/g, '').replace(/\n[ \t]*<meta name="robots"[^>]*>/, '');
    check(sinCabecera(pagEs.html) === sinCabecera(sinEn.html), 'lo que se muestra en la dirección en inglés es la página en español (solo cambian la cabecera y la franja)');

    {
      // Con la preferencia en inglés guardada, esa página no se vuelve a cargar sin parar.
      const page = await nueva({ idioma: 'en' });
      let navegaciones = 0;
      page.on('framenavigated', (f) => { if (f === page.mainFrame()) navegaciones++; });
      await page.goto(`${base}/en/catalogo/${slug}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await dormir(1500);
      check(navegaciones === 1 && rutaDe(page) === `/en/catalogo/${slug}`, `la página sin traducción no se recarga en bucle (${navegaciones} navegación)`);
      const aviso = await page.evaluate(() => document.querySelector('.im-langbar__aviso')?.textContent || '');
      check(/not available in English yet/.test(aviso), `y el aviso se ve (${aviso.trim().slice(0, 40)}…)`);
      await cerrar(page);
    }

    console.log('\nPágina de producto: con su versión en inglés');
    // Caché de traducciones de prueba: cada texto pasa con una marca delante
    // (así el servidor genera y guarda la página sin llamar a Google).
    const { bloques, atributos } = extraerTextos(pagEs.html);
    const textos = new Set([...bloques.map((b) => b.fuente), ...atributos.map((a) => a.fuente), ...bloques.flatMap((b) => b.atributos.map((a) => a.fuente))]);
    const traduccion = (fuente) => (/^</.test(fuente) ? fuente.replace(/^(<[^>]*>)/, '$1EN: ') : `EN: ${fuente}`);
    mkdirSync(join(servidor.dataDir, 'storage', 'translation-cache'), { recursive: true });
    writeFileSync(join(servidor.dataDir, 'storage', 'translation-cache', 'textos-es-en.json'), JSON.stringify(Object.fromEntries([...textos].map((f) => [f, traduccion(f)]))));
    db.prepare("UPDATE admin_config SET html_google_api_key = 'llave-de-prueba' WHERE id = 1").run();
    const generado = await pedir(`/en/catalogo/${slug}`);
    check(generado.estado === 200 && generado.cabeceras.get('x-robots-tag') === null && /<html lang="en">/.test(generado.html), `la primera visita genera la página en inglés (${generado.estado})`);
    const guardada = db.prepare('SELECT product_page_en FROM catalogo WHERE slug = ?').get(slug)?.product_page_en;
    check(typeof guardada === 'string' && /<!-- im-en:[0-9a-f]{16} -->/.test(guardada) && generado.html.includes('EN: '), 'la guarda en el catálogo junto con la huella de la página en español');
    const vigente = await pedir(`/en/catalogo/${slug}`);
    check(vigente.html === generado.html, 'la siguiente visita sirve la página guardada, igual');
    const cuerpo = sinFranja(vigente.html);
    check(/href="\/en\/catalogo\/"/.test(cuerpo) && !/href="\/catalogo\//.test(cuerpo), 'los enlaces del cuerpo (migas, "ver todo el catálogo") llevan a páginas en inglés');
    check(/https:\/\/digital\.invitacionesmodernas\.com\/en-us\//.test(cuerpo) && !/digital\.invitacionesmodernas\.com\/es-us/.test(cuerpo), 'y el sitio de precios abre en inglés');
    check(/rel="canonical"[^>]*href="[^"]*\/en\/catalogo\//.test(vigente.html) && /hreflang="x-default" href="[^"]*\/catalogo\//.test(vigente.html), 'la cabecera declara canónica en inglés y el español como base');
    check(franja(vigente.html)?.idioma === 'en' && !/<span class="im-langbar__aviso">/.test(vigente.html), 'lleva la franja y ningún aviso de respaldo');
    const pagEs2 = await pedir(`/catalogo/${slug}`);
    check(/<link rel="alternate" hreflang="en" href="[^"]*\/en\/catalogo\//.test(pagEs2.html) && sinFranja(pagEs2.html).replace(/\n[ \t]*<link rel="alternate" hreflang="en"[^>]*>/, '') === sinFranja(pagEs.html), 'ahora la página en español sí anuncia su versión en inglés (y no cambió en nada más)');

    console.log('\nEl listado en inglés toma el nombre del diseño de su página en inglés');
    const tituloEn = /<title[^>]*>([^<]*)<\/title>/.exec(generado.html)?.[1] || '';
    const nombreEn = tituloEn.replace(/\s*\|\s*Invitaciones Modernas\s*$/i, '').trim();
    const en2 = await pedir('/en/catalogo/');
    check(/EN: /.test(nombreEn) && en2.html.includes(`class="card-link" href="/en/catalogo/${slug}" aria-label="${nombreEn}"`), 'la tarjeta dice lo que dice su página en inglés');

    console.log('\nDirección anterior de un diseño');
    db.prepare('UPDATE catalogo SET old_slug = ? WHERE slug = ?').run(`${categoria}/direccion-anterior`, slug);
    for (const [ruta, destino] of [[`/en/catalogo/${categoria}/direccion-anterior`, `/en/catalogo/${slug}`], [`/catalogo/${categoria}/direccion-anterior`, `/catalogo/${slug}`]]) {
      const r = await pedir(ruta);
      check(r.estado === 301 && String(r.cabeceras.get('location')).endsWith(destino), `${ruta} lleva a la dirección actual (${r.estado} → ${r.cabeceras.get('location')})`);
    }
    db.prepare('UPDATE catalogo SET old_slug = NULL WHERE slug = ?').run(slug);

    console.log('\nSitemap');
    const sitemap = await pedir('/sitemap.xml');
    const direcciones = [...sitemap.html.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
    const bloque = (u) => { const i = sitemap.html.indexOf(`<loc>${u}</loc>`); return i < 0 ? '' : sitemap.html.slice(i, sitemap.html.indexOf('</url>', i)); };
    check(direcciones.includes(`${PUBLIC_URL}/en/catalogo/`) && direcciones.includes(`${PUBLIC_URL}/en/catalogo/${categoria}/`), 'incluye el listado y las categorías en inglés');
    check(/hreflang="en" href="[^"]*\/en\/catalogo\/"/.test(bloque(`${PUBLIC_URL}/catalogo/`)) && /hreflang="x-default" href="[^"]*\/catalogo\/"/.test(bloque(`${PUBLIC_URL}/en/catalogo/`)), 'y cada entrada declara la otra versión');
    check(direcciones.includes(`${PUBLIC_URL}/en/catalogo/${slug}`) && /hreflang="en" href="[^"]*\/en\/catalogo\//.test(bloque(`${PUBLIC_URL}/catalogo/${slug}`)), 'el diseño con página en inglés entra con sus dos direcciones');
    const sinPaginaEn = tarjetasEs.map((h) => h.replace(/^\/catalogo\//, '')).filter((s) => s !== slug);
    check(sinPaginaEn.length === 0 || !sinPaginaEn.some((s) => direcciones.includes(`${PUBLIC_URL}/en/catalogo/${s}`)), 'los diseños que todavía no tienen página en inglés no entran al sitemap con esa dirección');
  }

  if (!(await pedir('/catalogo/')).html.includes('class="card-link"')) {
    console.log('\n(esta base no tiene diseños publicados: sin comprobar el navegador)');
    return;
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

  const slug = (await pedir('/catalogo/')).html.match(/class="card-link" href="\/catalogo\/([^"]+)"/)?.[1];
  for (const ruta of ['/catalogo/', `/catalogo/${slug}`]) {
    page = await nueva({ idioma: 'en' });
    let navegaciones = 0;
    page.on('framenavigated', (f) => { if (f === page.mainFrame()) navegaciones++; });
    await page.goto(`${base}${ruta}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await dormir(1500);
    check(rutaDe(page) === ruta.replace('/catalogo/', '/en/catalogo/') && navegaciones === 2, `con inglés elegido, ${ruta} abre en su versión en inglés (una sola redirección)`);
    await cerrar(page);
  }

  console.log('\nRegreso a "Mis invitaciones"');
  page = await nueva({ sesion: true });
  await page.goto(`${base}/en/catalogo/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => document.querySelector('[data-im-mis]') && !document.querySelector('[data-im-mis]').hidden, { timeout: 15000 });
  check((await page.evaluate(() => document.querySelector('[data-im-mis]').textContent)) === 'My invitations', 'con sesión, la franja en inglés ofrece "My invitations"');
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
  await page.waitForFunction(() => document.querySelector('[data-im-langbar]') && /Digital invitations for your celebration/.test(document.body.innerText), { timeout: 15000 });
  check(rutaDe(page) === '/en/catalogo/', 'el botón fijo abre el catálogo en inglés');
  await cerrar(page);

  console.log('\nEn el celular');
  for (const ruta of ['/catalogo/', '/en/catalogo/', `/catalogo/${slug}`, `/en/catalogo/${slug}`]) {
    page = await nueva({ movil: true, sesion: true });
    await page.goto(`${base}${ruta}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await dormir(600);
    const medidas = await page.evaluate(() => {
      const r = document.querySelector('.im-langbar').getBoundingClientRect();
      return { ancho: document.documentElement.scrollWidth, pantalla: window.innerWidth, franja: Math.round(r.height), arriba: Math.round(r.top) };
    });
    check(medidas.ancho <= medidas.pantalla && medidas.franja >= 40 && medidas.arriba === 0, `${ruta} no se desborda y la franja se ve arriba (${medidas.ancho}/${medidas.pantalla}px, franja ${medidas.franja}px)`);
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
    await page.waitForFunction(() => document.querySelector('a[title="Ver página SEO en inglés"]'), { timeout: 60000 });
    const href = await page.evaluate(() => document.querySelector('a[title="Ver página SEO en inglés"]').getAttribute('href'));
    check(href === `${base}/en/catalogo/${slug}`, `el botón lleva a la versión en inglés de la página (${href})`);
    const r = await fetch(href);
    check(r.ok && /<html lang="en">/.test(await r.text()), `y esa dirección abre en inglés (${r.status})`);
    await cerrar(page);
  }
}

try {
  await ejecutar();
} catch (error) {
  fallos++;
  console.error('\nLa prueba se interrumpió:', error?.message || error);
} finally {
  await browser.close();
  db.close();
  await servidor.detener();
}
console.log(fallos ? `\n${fallos} FALLO${fallos === 1 ? '' : 'S'}` : '\nTODO OK');
process.exit(fallos ? 1 : 0);
