// Prueba de las direcciones públicas del sitio (sin navegador): listado y
// categorías en los dos idiomas, páginas de producto en español e inglés con
// sus redirecciones, mapa del sitio, 404 real y lo que no se indexa.
//
// Levanta sola el servidor real con una copia temporal de la base de datos
// (ver _test-helpers/servidor-de-prueba.mjs) y le pone dos diseños de prueba
// con sus demos. La página en inglés se traduce con una caché de traducciones
// marcadas ("EN: …"), así no se llama a Google. Las imágenes de los diseños
// sí se generan de verdad (con el navegador del servidor). Requiere
// `npm run build` previo y que el puerto 3001 esté libre.
//
//   node scripts/_test-rutas-publicas.mjs
import Database from 'better-sqlite3';
import { createHash } from 'crypto';
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { iniciarServidorDePrueba } from './_test-helpers/servidor-de-prueba.mjs';
import { extraerTextos } from '../server/invitationTranslator.js';

let fallos = 0;
const check = (ok, nombre) => { if (!ok) fallos++; console.log(`  ${ok ? '✓' : '✗ FALLO'} ${nombre}`); };
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

// Dos demos de prueba: las secciones con su clave y, en la portada, el evento
// y un nombre (lo que el perfil lee para nombrar el diseño).
const demo = (evento, nombre, extra) => `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${evento} · ${nombre}</title>
<style>body{margin:0;font-family:Georgia,serif;background:#111;color:#C9A227;text-align:center}section{min-height:760px;padding:60px 20px;box-sizing:border-box}h1{color:#fff;font-size:64px;margin:0 0 12px}</style></head><body>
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

const servidor = await iniciarServidorDePrueba();
const db = new Database(servidor.dbFile);

const pedir = async (ruta, metodo = 'GET') => {
  const r = await fetch(`${servidor.baseUrl}${ruta}`, { redirect: 'manual', method: metodo });
  const salida = { estado: r.status, cabeceras: r.headers, locacion: String(r.headers.get('location') || ''), html: metodo === 'HEAD' ? '' : await r.text() };
  // Un error del servidor se ve en el acto, con su causa.
  if (r.status >= 500) console.log(`  (servidor, ${ruta})\n${servidor.registro().split('\n').filter((l) => /Error|^\s+at /.test(l)).slice(0, 14).join('\n')}`);
  return salida;
};
/** Espera a que el servidor haya generado las imágenes de un diseño. */
const esperarArchivo = async (ruta) => {
  for (let i = 0; i < 120; i++) {
    if ((await pedir(ruta, 'HEAD')).estado === 200) return true;
    await dormir(1000);
  }
  // No llegó: que se vea qué dijo el servidor al intentarlo.
  console.log(`  (servidor: ${ruta} no apareció)\n${servidor.registro().split('\n').filter((l) => /SCREENSHOT|Error/.test(l)).join('\n')}`);
  return false;
};
const bloquesDe = (xml) => [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((m) => m[1]);
const locs = (xml) => [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
const publicUrl = (html) => /<link rel="canonical" href="([^"]*)"/.exec(html)?.[1]?.replace(/\/catalogo\/.*$/, '') || '';

async function ejecutar() {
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

  console.log('\nListado en español');
  const es = await pedir('/catalogo/');
  check(es.estado === 200 && /<html lang="es-MX"/.test(es.html), `responde 200 en español (${es.estado})`);
  check(/class="im-hd"/.test(es.html) && /class="im-ft"/.test(es.html) && /data-im-cookie/.test(es.html), 'lleva el marco del sitio (encabezado, pie, aviso de cookies)');
  check(!/<script[^>]*src="https:\/\/www\.googletagmanager\.com/.test(es.html) && !/<script[^>]*src="https:\/\/www\.clarity\.ms/.test(es.html) && !/data-hva=/.test(es.html), 'la medición no se carga en la página: arranca el marco cuando se aceptan las cookies');
  check(/<title>Catálogo de invitaciones digitales \| Invitaciones Modernas<\/title>/.test(es.html) && /Invitaciones digitales para tu celebración/.test(es.html), 'conserva su título y su H1');
  const alternos = [...es.html.matchAll(/<link rel="alternate" hreflang="([^"]*)" href="([^"]*)">/g)].map((m) => `${m[1]}=${m[2]}`).join(' ');
  check(alternos === `es-MX=${publicUrl(es.html)}/catalogo/ en-US=${publicUrl(es.html)}/en/catalogo/ x-default=${publicUrl(es.html)}/catalogo/`, 'declara su versión en inglés (hreflang es-MX, en-US y x-default)');
  check(es.cabeceras.get('cache-control') === 'public, max-age=0, must-revalidate', 'con caché que se vuelve a validar');
  check(es.cabeceras.get('strict-transport-security') === 'max-age=31536000; includeSubDomains', 'con la cabecera de conexión segura');
  check(/default-src 'self'/.test(es.cabeceras.get('content-security-policy') || '') && !/<style>/.test(es.html) && !/<script>/.test(es.html), 'con política de contenido y sin estilos ni guiones incrustados');
  const tarjetas = [...es.html.matchAll(/<h3><a href="([^"]+)" data-im-tarjeta="\d+">([^<]+)<\/a><\/h3>/g)].map((m) => ({ href: m[1], nombre: m[2] }));
  check(tarjetas.length === 2, `muestra los 2 diseños publicados (${tarjetas.map((t) => t.nombre).join(' | ')})`);
  check(tarjetas.some((t) => t.nombre === 'Vaquera' && t.href === `/catalogo/${SLUG_XV}`), 'la tarjeta lleva el nombre del diseño (el confirmado en el administrador), no el título largo');
  // El diseño de boda se publicó sin perfil y con el título de antes ("… | Personalízala"):
  // recibe el suyo, leído de su demo, y su tarjeta lleva ese nombre.
  const perfilBoda = JSON.parse(db.prepare('SELECT design_profile FROM catalogo WHERE id = 9002').get().design_profile || 'null');
  check(tarjetas.some((t) => t.nombre === 'Elegante en gris y blanco' && t.href === `/catalogo/${SLUG_BODA}`) && perfilBoda?.design_name === 'Elegante en gris y blanco' && perfilBoda.event.key === 'boda', `un diseño publicado antes de los perfiles recibe el suyo y su tarjeta lleva ese nombre (${tarjetas.map((t) => t.nombre).join(' | ')})`);
  check(!/href="\/(admin|admin-login|editor)[/"]/.test(es.html), 'ningún enlace lleva al administrador ni al editor');
  const datos = JSON.parse(/<script type="application\/json" id="im-datos">([^<]*)<\/script>/.exec(es.html)[1]);
  check(datos.pagina === 'listado' && datos.lista.length === 2 && datos.lista[0].item_id === SLUG_XV && datos.lista[0].item_name === 'Vaquera' && datos.lista[0].index === 1, 'la lista de diseños que se mide (view_item_list) va con el nombre del diseño');
  const ld = JSON.parse(/<script type="application\/ld\+json">([^<]*)<\/script>/.exec(es.html)[1]);
  const lista = ld['@graph'].find((n) => n['@type'] === 'ItemList');
  check(!!lista && lista.numberOfItems === 2 && lista.itemListElement[0].name === 'Vaquera' && lista.itemListElement[0].url === `${publicUrl(es.html)}/catalogo/${SLUG_XV}`, 'los datos para Google traen la lista de diseños con sus direcciones');
  const planesApi = Object.fromEntries(JSON.parse((await pedir('/api/plans')).html).plans.map((p) => [p.plan_slug, p]));
  const planCreativo = planesApi.creative || planesApi.creativa;
  check(planCreativo?.plan_name === 'Plan Creativo' && planCreativo?.disenos_ia === 2 && planesApi.premium?.disenos_ia === 5, 'la API pública de planes da el nombre Creativo y los diseños con IA de cada plan (2 y 5)');

  console.log('\nListado en inglés');
  const en = await pedir('/en/catalogo/');
  check(en.estado === 200 && /<html lang="en-US"/.test(en.html) && /<link rel="canonical" href="[^"]*\/en\/catalogo\/"/.test(en.html), `responde 200, en inglés y canónico en su dirección (${en.estado})`);
  check(/<title>Digital Invitation Catalog \| Invitaciones Modernas<\/title>/.test(en.html) && /Digital invitations for your celebration/.test(en.html), 'con su título y su H1 en inglés');
  check(/<html lang="en-US" data-im-chrome-lang="en"/.test(en.html) && !/<p class="rel">XV años<\/p>/.test(en.html), 'el marco también va en inglés');
  const tarjetasEn = [...en.html.matchAll(/<h3><a href="([^"]+)" data-im-tarjeta="\d+">([^<]+)<\/a><\/h3>/g)].map((m) => ({ href: m[1], nombre: m[2] }));
  check(tarjetasEn.length === 2 && tarjetasEn.every((t) => t.href.startsWith('/en/catalogo/')), 'cada tarjeta lleva a su página en inglés');
  const cuerpoEn = en.html.split('</head>')[1];
  // El único enlace a la versión en español es el del selector de idioma.
  const enlacesEs = [...cuerpoEn.matchAll(/<a [^>]*href="(\/catalogo\/[^"]*)"[^>]*>/g)].filter((m) => !/data-im-lang="es"/.test(m[0]));
  check(enlacesEs.length === 0 && !/href="\/en\/catalogo\/(?:xv-anos|boda)\//.test(en.html), 'ningún enlace del cuerpo lleva a la versión en español (salvo el selector de idioma) ni usa carpetas en español');

  console.log('\nCategorías y sus direcciones');
  for (const [ruta, destino] of [['/catalogo', '/catalogo/'], ['/en/catalogo', '/en/catalogo/'], ['/catalogo/xv-anos', '/catalogo/xv-anos/'], ['/en/catalogo/quinceanera', '/en/catalogo/quinceanera/'], ['/en/catalogo/xv-anos', '/en/catalogo/quinceanera/'], ['/en/catalogo/xv-anos/', '/en/catalogo/quinceanera/'], ['/en/catalogo/boda/', '/en/catalogo/wedding/'], ['/en/catalogo/boda', '/en/catalogo/wedding/']]) {
    const r = await pedir(ruta);
    check(r.estado === 301 && r.locacion.endsWith(destino), `${ruta} redirige (301) a ${destino} (${r.estado} → ${r.locacion})`);
  }
  const catEs = await pedir('/catalogo/xv-anos/');
  const catEn = await pedir('/en/catalogo/quinceanera/');
  check(catEs.estado === 200 && /<h1 id="cat-h"[^>]*>Invitaciones digitales de XV años<\/h1>/.test(catEs.html) && (catEs.html.match(/data-im-tarjeta="0"/g) || []).length === 2, 'la categoría en español muestra sus diseños');
  check(catEn.estado === 200 && /<h1 id="cat-h"[^>]*>Quinceañera digital invitations<\/h1>/.test(catEn.html) && /<link rel="canonical" href="[^"]*\/en\/catalogo\/quinceanera\/"/.test(catEn.html), 'la categoría en inglés (carpeta "quinceanera") responde y es canónica en su dirección');
  check(/href="[^"]*\/en\/catalogo\/quinceanera\/"[^>]*>EN<\/a>/.test(catEs.html) && /href="[^"]*\/catalogo\/xv-anos\/"[^>]*>ES<\/a>/.test(catEn.html), 'cada categoría conoce la otra versión');
  for (const ruta of ['/catalogo/quinceanera/', '/catalogo/no-existe/', '/en/catalogo/no-existe/', '/catalogo/constructor/', '/en/catalogo/xv-anos%20OR%201/']) {
    const r = await pedir(ruta);
    check(r.estado === 404 && r.cabeceras.get('x-robots-tag') === 'noindex', `${ruta} da 404 (no existe)`);
  }

  console.log('\nPágina de producto en español');
  const pagEs = await pedir(`/catalogo/${SLUG_XV}`);
  check(pagEs.estado === 200 && /<h1 id="titulo"[^>]*>[^<]*vaquer/.test(pagEs.html) && !/<link rel="alternate" hreflang="en-US"/.test(pagEs.html), 'responde 200 y, mientras no tiene versión en inglés, no la anuncia');
  check(/href="https:\/\/generador\.invitacionesmodernas\.com\/en\/catalogo\/quinceanera\//.test(pagEs.html) || /data-im-alt-en="\/en\/catalogo\/quinceanera\//.test(pagEs.html), 'el selector de idioma conoce su dirección en inglés (con la carpeta en inglés)');
  for (const [ruta, destino] of [[`/catalogo/${SLUG_XV_VIEJO}`, `/catalogo/${SLUG_XV}`], [`/catalogo/${SLUG_XV_VIEJO}/`, `/catalogo/${SLUG_XV}`], [`/catalogo/${SLUG_XV}/`, `/catalogo/${SLUG_XV}`]]) {
    const r = await pedir(ruta);
    check(r.estado === 301 && r.locacion.endsWith(destino), `${ruta} redirige (301) a la dirección actual`);
  }
  // Mientras el diseño no tiene página en inglés, la española no la anuncia
  // (no se declara una versión que todavía no existe).
  const boda = await pedir(`/catalogo/${SLUG_BODA}`);
  check(boda.estado === 200 && !/<link rel="alternate" hreflang="en-US"/.test(boda.html) && /data-im-alt-en="\/en\/catalogo\/wedding\//.test(boda.html), 'un diseño de boda tampoco anuncia una versión en inglés que no tiene, y su selector de idioma apunta a "wedding"');

  console.log('\nLas imágenes del diseño se generan solas');
  const baseXv = 'demo_xv';
  const conHero = await esperarArchivo(`/storage/hero/${baseXv}-hero.webp`);
  const conChica = conHero && await esperarArchivo(`/storage/hero/${baseXv}-hero-800.webp`);
  const ogRuta = `/storage/og/${SLUG_XV.replace(/\//g, '-')}.jpg`;
  const conOg = conChica && await esperarArchivo(ogRuta);
  check(conHero && conChica && conOg, 'la foto del héroe (dos medidas) y la de compartir quedan hechas al visitar la página');
  const hero = await pedir(`/storage/hero/${baseXv}-hero.webp`);
  check(hero.estado === 200 && /image\/webp/.test(String(hero.cabeceras.get('content-type'))) && /max-age=31536000/.test(String(hero.cabeceras.get('cache-control'))) && /immutable/.test(String(hero.cabeceras.get('cache-control'))), 'se sirven como WebP y con caché larga');
  const og = await pedir(ogRuta);
  check(og.estado === 200 && /image\/jpeg/.test(String(og.cabeceras.get('content-type'))) && og.html.length > 20000, 'la de compartir es un JPEG con contenido');
  check((await pedir('/storage/og/no-existe.jpg')).estado === 404 && (await pedir('/storage/hero/no-existe.webp')).estado === 404, 'una imagen que no existe da 404');
  // La página se entera de que ya hay fotos en la visita siguiente a
  // guardarlas: se pide hasta que las traiga (deben ser segundos).
  let pagEs2 = await pedir(`/catalogo/${SLUG_XV}`);
  for (let i = 0; i < 10 && !/\/storage\/hero\/demo_xv-hero\.webp/.test(pagEs2.html); i++) {
    await dormir(1000);
    pagEs2 = await pedir(`/catalogo/${SLUG_XV}`);
  }
  const heroImg = /<img src="([^"]*\/storage\/hero\/demo_xv-hero\.webp[^"]*)"[^>]*>/.exec(pagEs2.html)?.[0] || '';
  check(/srcset="[^"]*hero\.webp[^"]* 1170w, [^"]*-800\.webp[^"]* 780w"/.test(heroImg) && /fetchpriority="high"/.test(heroImg) && /width="1170" height="2280"/.test(heroImg) && /alt="Invitación digital de XV años Vaquera en negro y dorado"/.test(heroImg), 'la página usa la foto real en el héroe (dos medidas, con su tamaño y un alt que nombra el evento, el diseño y los colores)');
  check(/<link rel="preload" as="image" type="image\/webp"[^>]*fetchpriority="high"/.test(pagEs2.html), 'y la pide primero (preload)');
  const ogMeta = /<meta property="og:image" content="([^"]*)"/.exec(pagEs2.html)?.[1] || '';
  check(ogMeta.includes(ogRuta) && /\?v=\d+/.test(ogMeta) && /<meta property="og:image:width" content="1200"/.test(pagEs2.html), 'la imagen para compartir es la del diseño, con su versión en la dirección');
  const listado2 = await pedir('/catalogo/');
  check(/srcset="[^"]*demo_xv-hero-800\.webp[^"]* 780w[^"]*"[^>]*alt="Vaquera: invitación de XV años"/.test(listado2.html), 'y la tarjeta del listado muestra la misma foto');
  const schemaXv = JSON.parse(/<script type="application\/ld\+json">([^<]*)<\/script>/.exec(pagEs2.html)[1])['@graph'];
  const imagenXv = schemaXv.find((n) => n['@type'] === 'ImageObject' && /hero/.test(n['@id']));
  check(!!imagenXv && imagenXv.width === 1170 && imagenXv.height === 2280 && /hero\.webp/.test(imagenXv.contentUrl), 'los datos para Google traen la foto con su tamaño real');

  console.log('\nPágina de producto en inglés');
  // Caché de traducciones de prueba: cada texto pasa con una marca delante
  // (así el servidor genera y guarda la página sin llamar a Google).
  const traduccion = (fuente) => (/^</.test(fuente) ? fuente.replace(/^(<[^>]*>)/, '$1EN: ') : `EN: ${fuente}`);
  // El servidor lee la caché una sola vez (en su primera traducción), así que
  // se escribe antes de la primera visita a una página en inglés.
  const escribirCache = (textos) => {
    mkdirSync(join(servidor.dataDir, 'storage', 'translation-cache'), { recursive: true });
    writeFileSync(join(servidor.dataDir, 'storage', 'translation-cache', 'textos-es-en.json'), JSON.stringify(Object.fromEntries([...textos].map((f) => [f, traduccion(f)]))));
  };
  const sinMarco = (html) => html.replace(/<!--im:chrome:[a-z]+-->[\s\S]*?<!--\/im:chrome:[a-z]+-->/g, '');
  const { bloques, atributos } = extraerTextos(sinMarco(pagEs2.html));
  const textos = new Set([...bloques.map((b) => b.fuente), ...atributos.map((a) => a.fuente), ...bloques.flatMap((b) => b.atributos.map((a) => a.fuente))]);
  const TRADUCIR = new Set(['name', 'description', 'caption', 'text', 'category', 'color']);
  const visitar = (n) => {
    if (Array.isArray(n)) { n.forEach(visitar); return; }
    if (!n || typeof n !== 'object') return;
    for (const [k, v] of Object.entries(n)) {
      if (typeof v === 'string' && TRADUCIR.has(k) && /[a-záéíóúñü]/i.test(v) && !/^https?:|^#|^[A-Z]{2}(-[A-Z]{2})?$/.test(v)) textos.add(v);
      else if (v && typeof v === 'object') visitar(v);
    }
  };
  visitar(schemaXv);
  // La página de boda también se va a traducir al publicar/cambiar sus datos,
  // así que sus textos (con las fotos ya hechas, como quedarán al guardar)
  // quedan en la caché de prueba desde el principio.
  await fetch(`${servidor.baseUrl}/api/admin/catalogo/9002/screenshot`, { method: 'POST', headers: { Authorization: `Bearer ${servidor.tokenAdmin}` } });
  const bodaConFotos = await pedir(`/catalogo/${SLUG_BODA}`);
  const trBoda = extraerTextos(sinMarco(bodaConFotos.html));
  [...trBoda.bloques.map((b) => b.fuente), ...trBoda.atributos.map((a) => a.fuente), ...trBoda.bloques.flatMap((b) => b.atributos.map((a) => a.fuente))].forEach((t) => textos.add(t));
  const ldBoda = /<script type="application\/ld\+json">([^<]*)<\/script>/.exec(bodaConFotos.html);
  if (ldBoda) visitar(JSON.parse(ldBoda[1])['@graph']);
  escribirCache(textos);
  // Sin llave de traducción (por ejemplo, se quedó sin créditos): la dirección
  // en inglés muestra la española con un aviso y sin dejarse indexar.
  console.log('\nSin traducción disponible, la dirección en inglés muestra la española');
  const sinEn = await pedir(`/en/catalogo/quinceanera/${SLUG_XV.split('/')[1]}`);
  check(sinEn.estado === 200 && sinEn.cabeceras.get('x-robots-tag') === 'noindex, follow' && /<meta name="robots" content="noindex, follow">/.test(sinEn.html) && /data-im-chrome-lang="en"/.test(sinEn.html), 'responde 200 con "noindex, follow" y el marco en inglés');
  check(/This page is not available in English yet/.test(sinEn.html) && !/<link rel="canonical"/.test(sinEn.html), 'avisa que se muestra en español y no declara canónica');

  console.log('\nCon traducción disponible, la página se genera y se guarda');
  db.prepare("UPDATE admin_config SET html_google_api_key = 'llave-de-prueba' WHERE id = 1").run();
  const generado = await pedir(`/en/catalogo/quinceanera/${SLUG_XV.split('/')[1]}`);
  check(generado.estado === 200 && generado.cabeceras.get('x-robots-tag') === null && /<html lang="en-US"/.test(generado.html) && /EN: /.test(generado.html), `la primera visita genera la página en inglés en su dirección correcta (${generado.estado})`);
  const guardada = db.prepare('SELECT product_page_en FROM catalogo WHERE slug = ?').get(SLUG_XV)?.product_page_en || '';
  check(/<!-- im-en:[0-9a-f]{16} -->/.test(guardada) && generado.html.includes('EN: '), 'la guarda en el catálogo junto con la huella de la página en español');
  check(/<link rel="canonical" href="[^"]*\/en\/catalogo\/quinceanera\//.test(generado.html) && /<link rel="alternate" hreflang="x-default" href="[^"]*\/catalogo\/xv-anos\//.test(generado.html), 'su canónica es la dirección en inglés y declara el español como base');
  const cuerpo = generado.html.split('</head>')[1];
  check(!/href="\/en\/catalogo\/xv-anos\//.test(cuerpo) && !/\/en\/catalogo\/catalogo\//.test(cuerpo) && !/href="\/en\/catalogo\/\/"/.test(cuerpo) && /href="\/en\/catalogo\/quinceanera\/"/.test(cuerpo), 'los enlaces del cuerpo (migas, tipo de evento) llevan a páginas en inglés con la carpeta en inglés');
  // El único enlace a la versión en español es el del selector de idioma.
  const enlacesEsProducto = [...cuerpo.matchAll(/<a [^>]*href="(\/catalogo\/[^"]*)"[^>]*>/g)].filter((m) => !/data-im-lang="es"/.test(m[0]));
  check(enlacesEsProducto.length === 0 && /<link rel="alternate" hreflang="en-US" href="[^"]*\/en\/catalogo\/quinceanera\/invitacion-digital-vaquera-negro-dorado">/.test(generado.html), 'ningún otro enlace lleva a la versión en español, y esta sí se declara a sí misma (hreflang en-US)');
  const ldEn = JSON.parse(/<script type="application\/ld\+json">([^<]*)<\/script>/.exec(generado.html)[1])['@graph'];
  const webEn = ldEn.find((n) => n['@type'] === 'WebPage');
  const prodEn = ldEn.find((n) => n['@type'] === 'Product');
  check(webEn.inLanguage === 'en-US' && webEn.url.endsWith(`/en/catalogo/quinceanera/${SLUG_XV.split('/')[1]}`) && /EN: /.test(webEn.name), 'los datos para Google quedan en inglés y apuntan a la dirección en inglés');
  check(/EN: /.test(prodEn.name) && /EN: /.test(prodEn.category) && prodEn.offers['@type'] === 'AggregateOffer' && String(prodEn.offers.url).includes('/en/catalogo/quinceanera/'), 'incluidos el nombre del producto, su categoría y el enlace a los planes (un precio "desde" para los tres)');
  const vigente = await pedir(`/en/catalogo/quinceanera/${SLUG_XV.split('/')[1]}`);
  check(vigente.html === generado.html, 'la siguiente visita sirve la página guardada, igual');
  const pagEs3 = await pedir(`/catalogo/${SLUG_XV}`);
  check(/<link rel="alternate" hreflang="en-US" href="[^"]*\/en\/catalogo\/quinceanera\//.test(pagEs3.html), 'ahora la página en español sí anuncia su versión en inglés');
  const listadoEn2 = await pedir('/en/catalogo/');
  check(/data-im-tarjeta="\d+">EN: Vaquera<\/a>/.test(listadoEn2.html), 'y la tarjeta del listado en inglés dice el nombre tal como se tradujo en su página');
  const listadoEnBoda = [...listadoEn2.html.matchAll(/<h3><a href="([^"]+)" data-im-tarjeta="\d+">([^<]+)<\/a><\/h3>/g)].find((m) => /wedding/.test(m[1]));
  check(!!listadoEnBoda && !/EN: /.test(listadoEnBoda[2]) && /[A-Za-z]/.test(listadoEnBoda[2]), `un diseño sin página en inglés sale con su nombre de respaldo ("${listadoEnBoda?.[2]}")`);

  console.log('\nRedirecciones a la dirección en inglés');
  for (const [ruta, destino] of [[`/en/catalogo/xv-anos/${SLUG_XV.split('/')[1]}`, `/en/catalogo/quinceanera/${SLUG_XV.split('/')[1]}`], [`/en/catalogo/quinceanera/${SLUG_XV.split('/')[1]}/`, `/en/catalogo/quinceanera/${SLUG_XV.split('/')[1]}`], [`/en/catalogo/quinceanera/${SLUG_XV_VIEJO.split('/')[1]}`, `/en/catalogo/quinceanera/${SLUG_XV.split('/')[1]}`], [`/en/catalogo/quinceanera/${SLUG_XV_VIEJO.split('/')[1]}/`, `/en/catalogo/quinceanera/${SLUG_XV.split('/')[1]}`], [`/en/catalogo/xv-anos/${SLUG_XV_VIEJO.split('/')[1]}`, `/en/catalogo/quinceanera/${SLUG_XV.split('/')[1]}`]]) {
    const r = await pedir(ruta);
    check(r.estado === 301 && r.locacion.endsWith(destino), `${ruta} lleva a ${destino} (${r.estado})`);
  }
  check((await pedir(`/en/catalogo/quinceanera/invitacion-digital-no-existe`)).estado === 404, 'un diseño que no existe da 404 en inglés');

  console.log('\nMapa del sitio');
  const sitemap = await pedir('/sitemap.xml');
  const base = publicUrl(es.html);
  const entradas = bloquesDe(sitemap.html);
  const direcciones = locs(sitemap.html);
  check(sitemap.estado === 200 && direcciones.length === 9, `trae las 9 direcciones públicas: listado en los dos idiomas, 2 categorías en los dos idiomas y los 2 diseños en español más el que ya tiene página en inglés (${direcciones.length})`);
  for (const u of [`${base}/catalogo/`, `${base}/en/catalogo/`, `${base}/catalogo/xv-anos/`, `${base}/en/catalogo/quinceanera/`, `${base}/catalogo/${SLUG_XV}`, `${base}/en/catalogo/quinceanera/${SLUG_XV.split('/')[1]}`]) check(direcciones.includes(u), `incluye ${u.replace(base, '')}`);
  check(!direcciones.includes(`${base}/`), 'la inicio de la herramienta no va');
  check(!direcciones.includes(`${base}/en/catalogo/${SLUG_BODA}`), 'el diseño sin página en inglés no entra con esa dirección');
  const cats = entrantes(entradas, `${base}/en/catalogo/quinceanera/`);
  const xv = entrantes(entradas, `${base}/catalogo/${SLUG_XV}`);
  check(cats.join(' ') === `es-MX=${base}/catalogo/xv-anos/ en-US=${base}/en/catalogo/quinceanera/ x-default=${base}/catalogo/xv-anos/`, 'la categoría en inglés declara las dos versiones con los códigos es-MX y en-US');
  check(xv.join(' ') === `es-MX=${base}/catalogo/${SLUG_XV} en-US=${base}/en/catalogo/quinceanera/${SLUG_XV.split('/')[1]} x-default=${base}/catalogo/${SLUG_XV}`, 'el diseño declara su versión en inglés con la carpeta en inglés');
  const solo = entrantes(entradas, `${base}/catalogo/${SLUG_BODA}`);
  check(solo.length === 2 && !solo.some((a) => a.startsWith('en-US')), 'el diseño sin página en inglés no declara esa versión');
  const conLastmod = (loc) => /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/.test(entradas.find((b) => b.includes(`<loc>${loc}</loc>`)) || '');
  check(conLastmod(`${base}/catalogo/xv-anos/`) && conLastmod(`${base}/en/catalogo/quinceanera/`), 'las categorías traen su última actualización');
  check(conLastmod(`${base}/catalogo/${SLUG_XV}`) && conLastmod(`${base}/en/catalogo/quinceanera/${SLUG_XV.split('/')[1]}`), 'y los diseños también');
  check(!/hreflang="(es|en)"/.test(sitemap.html), 'no quedan códigos de idioma sin región');

  console.log('\nCambiar los datos de un diseño publicado prepara su página en inglés');
  const auth = { Authorization: `Bearer ${servidor.tokenAdmin}`, 'Content-Type': 'application/json' };
  const edit = await fetch(`${servidor.baseUrl}/api/admin/catalogo/9002/diseno`, { method: 'POST', headers: auth, body: JSON.stringify({ design_name: 'Elegante en gris y blanco' }) });
  check(edit.status === 200, `el administrador guarda los datos del diseño de boda (${edit.status})`);
  let enBoda = '';
  for (let i = 0; i < 60 && !enBoda; i++) {
    enBoda = db.prepare('SELECT product_page_en FROM catalogo WHERE id = 9002').get()?.product_page_en || '';
    if (!enBoda) await dormir(250);
  }
  check(enBoda.includes('EN: '), 'la página en inglés se genera sola al guardar, sin abrir la dirección en inglés');
  const sitemap2 = await pedir('/sitemap.xml');
  const direcciones2 = locs(sitemap2.html);
  const bodaRow = db.prepare('SELECT slug, slug_en FROM catalogo WHERE id = 9002').get();
  const enBodaUrl = `${base}/en/catalogo/wedding/${String(bodaRow.slug_en || bodaRow.slug).split('/').filter(Boolean).pop()}`;
  check(direcciones2.includes(`${base}/catalogo/${bodaRow.slug}`) && direcciones2.includes(enBodaUrl), 'y el sitemap ya incluye las dos versiones del diseño de boda');
  // Para revisar un fallo a mano: DUMP=<carpeta> deja aquí las páginas tal como salieron.
  if (process.env.DUMP) {
    mkdirSync(process.env.DUMP, { recursive: true });
    for (const [nombre, html] of [['listado-en.html', en.html], ['producto-es.html', pagEs2.html], ['producto-en.html', generado.html], ['sitemap.xml', sitemap.html]]) writeFileSync(join(process.env.DUMP, nombre), html);
  }
}

function entrantes(entradas, loc) {
  const b = entradas.find((x) => x.includes(`<loc>${loc}</loc>`));
  return b ? [...b.matchAll(/hreflang="([^"]*)" href="([^"]*)"/g)].map((m) => `${m[1]}=${m[2]}`) : [];
}

async function ejecutarResto() {
  console.log('\nLo que no se indexa y lo que no existe');
  for (const ruta of ['/', '/admin', '/admin-login', '/editor', '/editor/invitation_1.html']) {
    const r = await pedir(ruta);
    check(r.estado === 200 && r.cabeceras.get('x-robots-tag') === 'noindex' && /<div id="root">/.test(r.html), `${ruta} abre la aplicación y se marca para que no se indexe`);
  }
  for (const [ruta, frase] of [['/pagina-que-no-existe', 'Esta página no existe'], ['/en/pagina-que-no-existe', 'Page not found'], ['/catalogo/xv-anos/invitacion-digital-no-existe', 'Esta invitación no existe'], ['/en/catalogo/quinceanera/invitacion-digital-no-existe', 'This invitation does not exist']]) {
    const r = await pedir(ruta);
    check(r.estado === 404 && r.cabeceras.get('x-robots-tag') === 'noindex' && r.html.includes(frase) && /class="im-hd"/.test(r.html) && !/<div id="root">/.test(r.html), `${ruta} da 404 real, con página propia ("${frase}")`);
  }
  const archivo = await pedir('/foto-que-no-existe.png');
  check(archivo.estado === 404 && archivo.html === '', 'un archivo que no existe da 404 seco');
  const robots = await pedir('/robots.txt');
  check(robots.estado === 200 && robots.html.includes('Sitemap: ') && robots.html.includes('Allow: /'), 'robots.txt apunta al mapa del sitio');
}

try {
  await ejecutar();
  await ejecutarResto();
} catch (error) {
  fallos++;
  console.error('\nLa prueba se interrumpió:', error?.stack || error);
  console.error(servidor.registro());
} finally {
  db.close();
  await servidor.detener();
}
console.log(fallos ? `\n${fallos} FALLO${fallos === 1 ? '' : 'S'}` : '\nTODO OK');
process.exit(fallos ? 1 : 0);
