// Prueba de las páginas públicas del generador (catálogo, página de producto y
// la aplicación): icono de la marca, redacción clara de los precios e identidad
// visual (crema, rosa, negro y gris; Playfair Display e Inter). Levanta sola un
// servidor de prueba con una copia temporal de la base de datos.
// Requiere `npm run build` previo.
//
//   node scripts/_test-paginas-publicas.mjs
import puppeteer from 'puppeteer';
import { readFileSync } from 'fs';
import { iniciarServidorDePrueba } from './_test-helpers/servidor-de-prueba.mjs';

const servidor = await iniciarServidorDePrueba();
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'], protocolTimeout: 60000 });
let fallos = 0;
const check = (ok, nombre) => { if (!ok) fallos++; console.log(`  ${ok ? '✓' : '✗ FALLO'} ${nombre}`); };

async function ejecutar() {
  const base = servidor.baseUrl;
  const icono = /rel="icon" href="[^"]*favicon\.ico"/;

  console.log('\nIcono de la marca');
  const fav = await fetch(`${base}/favicon.ico`);
  check(fav.ok && /image/.test(fav.headers.get('content-type') || ''), `favicon.ico se sirve como imagen (${fav.status} ${fav.headers.get('content-type')})`);
  const toque = await fetch(`${base}/apple-touch-icon.png`);
  check(toque.ok && /image/.test(toque.headers.get('content-type') || ''), 'el icono para agregar a inicio se sirve como imagen');
  // La compilación local escribe las direcciones con localhost: por eso no se compara la ruta exacta.
  check(icono.test(readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8')), 'la aplicación declara su icono');

  console.log('\nCatálogo');
  const cat = await fetch(`${base}/catalogo/`);
  const html = await cat.text();
  check(cat.ok, `responde (${cat.status})`);
  check(!/Diseñar con IA desde \$55/.test(html), 'ya no aparece "desde $55" escrito a mano junto al "desde $30"');
  check(/Desde \$30 USD/.test(html) && /O créalo con IA · desde \$55 USD/.test(html), 'los dos caminos tienen su precio claro: diseños desde $30, con IA desde $55');
  check(/Elegir un diseño/.test(html) && /id="disenos"/.test(html), 'el botón principal lleva a los diseños del catálogo');
  check(icono.test(html) && /class="im-hd__logo"[\s\S]{0,200}?<img src="[^"]*logo-invitaciones-modernas-rosa\.png[^"]*"[^>]*alt="Invitaciones Modernas"/.test(html), 'declara el icono y usa el logotipo de la marca');
  check(!/<linearGradient id="hg"/.test(html), 'ya no usa el corazón degradado genérico como logo');
  const enlaceCss = /<link rel="stylesheet" href="([^"]+)"/.exec(html)?.[1];
  const css = enlaceCss ? await (await fetch(new URL(enlaceCss, base))).text() : '';
  check(enlaceCss && /--accent:\s*#A1576A/i.test(css) && /--bg-alt:\s*#F0E5D9/i.test(css) && /"Playfair Display"/.test(css) && /"Inter"/.test(css), 'la hoja de estilos va aparte y usa la paleta y las fuentes de la marca');
  for (const f of ['inter-latin-var.woff2', 'playfair-display-latin-var.woff2']) {
    const r = await fetch(`${base}/fonts/${f}`);
    check(r.ok, `la fuente de la marca se sirve desde el servidor (${f})`);
  }
  // Los tipos de letra se piden desde el arranque, cada uno igual que en su @font-face.
  const fuentesCss = [...css.matchAll(/@font-face\{[^}]*?url\("([^"]+)"\)/g)].map((m) => m[1]);
  check(fuentesCss.length > 0 && fuentesCss.every((u) => html.includes(`<link rel="preload" href="${u}" as="font" type="font/woff2" crossorigin>`)), 'pide primero los tipos de letra (preload con crossorigin)', fuentesCss.join(', '));
  // Letras sobre fondos claros: el rosa de los enlaces y el verde de WhatsApp se tienen
  // que leer bien en todas las secciones (4.5:1 o más, como piden las reglas de accesibilidad).
  const luminancia = (hex) => [0, 2, 4].map((i) => parseInt(hex.replace('#', '').slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((suma, v, i) => suma + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contraste = (a, b) => { const [claro, oscuro] = [luminancia(a), luminancia(b)].sort((x, y) => y - x); return (claro + 0.05) / (oscuro + 0.05); };
  const variable = (nombre) => (css.match(new RegExp(`${nombre}:\\s*(#[0-9A-Fa-f]{6})`)) || [])[1];
  for (const fondo of ['--bg', '--bg-alt', '--card']) {
    const c = contraste(variable('--accent-ink'), variable(fondo));
    check(c >= 4.5, `el rosa de los enlaces se lee bien sobre ${fondo} (${c.toFixed(1)}:1)`);
  }
  const verde = (css.match(/\.im-hd__wa\{color:(#[0-9A-Fa-f]{6})/) || [])[1];
  check(verde && contraste(verde, '#FFFFFF') >= 4.5, `el enlace de WhatsApp se lee bien sobre el encabezado (${verde ? contraste(verde, '#FFFFFF').toFixed(1) : '?'}:1)`);

  console.log('\nPágina de producto');
  const producto = /href="(\/catalogo\/[^"#]+)"/.exec(html.replace(/href="\/catalogo\/"/g, ''));
  if (!producto) {
    console.log('  (esta base no tiene páginas de producto: sin comprobar)');
  } else {
    const r = await fetch(new URL(producto[1], base).toString());
    const h = await r.text();
    check(r.ok && icono.test(h), `responde y declara el icono (${producto[1]})`);
    check(!/#b8324f|#fbeff0/i.test(h), 'no le quedan colores de la identidad anterior');
    // En el celular, las migas de pan van alineadas con el título (no pegadas al borde).
    const movil = await browser.newPage();
    await movil.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await movil.goto(new URL(producto[1], base).toString(), { waitUntil: 'domcontentloaded', timeout: 60000 });
    const bordes = await movil.evaluate(() => ({ migas: Math.round(document.querySelector('nav.crumbs ol').getBoundingClientRect().left), titulo: Math.round(document.querySelector('h1').getBoundingClientRect().left) }));
    check(bordes.migas === bordes.titulo, `en el celular las migas de pan empiezan donde el título (${bordes.migas}px y ${bordes.titulo}px)`);
    await movil.close();
  }

  console.log('\nCómo se ve el catálogo');
  const page = await browser.newPage();
  await page.setViewport({ width: 1366, height: 900 });
  await page.goto(`${base}/catalogo/`, { waitUntil: 'networkidle2', timeout: 60000 });
  const medidas = await page.evaluate(() => {
    const cs = getComputedStyle(document.body);
    return {
      fondo: cs.backgroundColor,
      texto: cs.color,
      fuente: cs.fontFamily.split(',')[0].replace(/["']/g, ''),
      titulo: getComputedStyle(document.querySelector('h1')).fontFamily.split(',')[0].replace(/["']/g, ''),
      boton: getComputedStyle(document.querySelector('.hero .btn-primary')).backgroundImage,
    };
  });
  check(medidas.fondo === 'rgb(250, 246, 241)' && medidas.texto === 'rgb(94, 94, 94)', `fondo crema y texto gris (${medidas.fondo}, ${medidas.texto})`);
  check(medidas.titulo === 'Playfair Display' && medidas.fuente === 'Inter', `títulos en Playfair Display y texto en Inter (${medidas.titulo}, ${medidas.fuente})`);
  check(medidas.boton === 'none', 'los botones son de un solo color, sin degradado');
  await page.close();

  console.log('\nNada de medición antes de aceptar las cookies');
  if (!producto) {
    console.log('  (sin página de producto en esta base: sin comprobar)');
  } else {
    // Las peticiones de medición se interceptan y se cortan: la prueba no manda
    // visitas falsas a las cuentas reales.
    const p = await browser.newPage();
    const medidas = [];
    await p.setRequestInterception(true);
    p.on('request', (r) => {
      if (/googletagmanager|google-analytics|clarity\.ms|doubleclick|facebook\.net/i.test(r.url())) { medidas.push(r.url()); return r.abort(); }
      r.continue();
    });
    await p.goto(new URL(producto[1], base).toString(), { waitUntil: 'domcontentloaded', timeout: 60000 });
    await new Promise((r) => setTimeout(r, 2500));
    check(medidas.length === 0, `antes de aceptar no se pide nada de medición (${medidas.length} peticiones)`);
    const visibleAviso = await p.evaluate(() => { const b = document.querySelector('[data-im-cookie]'); return b ? !b.hidden : null; });
    check(visibleAviso === true, 'el aviso de cookies se ve');
    await p.evaluate(() => document.querySelector('[data-im-consent="granted"]').click());
    await new Promise((r) => setTimeout(r, 3500));
    const joined = medidas.join(' ');
    check(/googletagmanager/.test(joined) && /clarity\.ms/.test(joined), `al aceptar se cargan GA4 y Clarity (${medidas.length} peticiones, cortadas)`);
    // Al volver a entrar ya está la decisión guardada: se carga sin volver a preguntar.
    await p.goto(new URL(producto[1], base).toString(), { waitUntil: 'domcontentloaded', timeout: 60000 });
    await new Promise((r) => setTimeout(r, 1500));
    const yaAceptado = await p.evaluate(() => { const b = document.querySelector('[data-im-cookie]'); return b ? b.hidden : null; });
    check(yaAceptado === true, 'con la decisión guardada, el aviso no vuelve a salir');
    await p.close();
  }

  console.log('\nEnlace del administrador a su página de SEO');
  {
    // (Solo lectura: se abre el historial y se mira a dónde lleva "Ver página SEO".)
    const admin = await browser.newPage();
    await admin.evaluateOnNewDocument((t) => { try { localStorage.setItem('admin_token', t); } catch { /* sin almacenamiento */ } }, servidor.tokenAdmin);
    await admin.goto(`${base}/admin`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await admin.waitForFunction(() => [...document.querySelectorAll('button, a')].some((b) => b.offsetParent !== null && b.textContent.trim() === 'Historial'), { timeout: 60000 });
    await admin.evaluate(() => [...document.querySelectorAll('button, a')].find((b) => b.offsetParent !== null && b.textContent.trim() === 'Historial').click());
    await admin.waitForFunction(() => document.querySelectorAll('table tbody tr').length > 0, { timeout: 60000 });
    await new Promise((r) => setTimeout(r, 800));
    const fila = await admin.evaluate(() => {
      const tr = [...document.querySelectorAll('table tbody tr')].find((x) => x.querySelector('a[title="Ver página SEO"]'));
      if (!tr) return null;
      const celdas = [...tr.querySelectorAll('td')].map((td) => td.textContent.trim());
      return { slug: celdas[5], href: tr.querySelector('a[title="Ver página SEO"]').getAttribute('href') };
    });
    if (!fila) console.log('  (sin páginas destacadas en esta base: sin comprobar el enlace del administrador)');
    else {
      check(fila.href === `${base}/catalogo/${fila.slug}`, `el botón "Ver página SEO" lleva a la dirección real de la página (${fila.href})`);
      const resp = await fetch(fila.href);
      check(resp.ok, `y esa dirección abre (${resp.status})`);
    }
    await admin.close();
  }
}

try {
  await ejecutar();
} catch (error) {
  fallos++;
  console.error('\nLa prueba se interrumpió:', error?.message || error);
} finally {
  await browser.close();
  await servidor.detener();
}
console.log(fallos ? `\n${fallos} FALLO${fallos === 1 ? '' : 'S'}` : '\nTODO OK');
process.exit(fallos ? 1 : 0);
