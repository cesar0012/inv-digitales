// Prueba en navegador real (Chromium) de la identidad visual de la aplicación
// (panel, asistente y editor): crema, rosa, negro y gris de la marca; Inter en
// el texto y Playfair Display en los titulares; el monograma en el encabezado;
// botones de un solo color; y los cuadros de "Colores de la invitación" con el
// color real del diseño. Levanta sola un servidor de prueba con una copia
// temporal de la base de datos (ver _test-helpers/servidor-de-prueba.mjs).
// Requiere `npm run build` previo.
//
//   node scripts/_test-identidad-app.mjs
import puppeteer from 'puppeteer';
import { readFileSync } from 'fs';
import { iniciarServidorDePrueba } from './_test-helpers/servidor-de-prueba.mjs';

const servidor = await iniciarServidorDePrueba();
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'], protocolTimeout: 60000 });
let fallos = 0;
const check = (ok, nombre) => { if (!ok) fallos++; console.log(`  ${ok ? '✓' : '✗ FALLO'} ${nombre}`); };

/** Colines rosa/morado de la identidad anterior (Tailwind por defecto). */
const VIEJOS = [
  '253, 242, 248', '252, 231, 243', '252, 209, 223', '249, 168, 212', '244, 114, 182', '236, 72, 153', '219, 39, 119',
  '255, 228, 230', '254, 205, 211', '253, 164, 175', '251, 113, 133', '244, 63, 94', '225, 29, 72',
  '250, 232, 255', '245, 208, 254', '232, 121, 249', '217, 70, 239', '192, 38, 211', '147, 51, 234', '99, 102, 241',
];
/** Lo que se ve en la página: fondo, tipografía y si queda algún color anterior. */
const medir = (page) => page.evaluate((viejos) => {
  const body = getComputedStyle(document.body);
  const h1 = document.querySelector('h1, h2');
  const restos = new Set();
  const botones = [];
  for (const el of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || !el.offsetParent && el !== document.body) continue;
    for (const valor of [cs.backgroundColor, cs.borderTopColor, cs.borderLeftColor, cs.color, cs.backgroundImage]) {
      for (const viejo of viejos) if (valor.includes(`rgb(${viejo})`) || valor.includes(`rgba(${viejo},`)) restos.add(`rgb(${viejo})`);
    }
    // Botones activos con texto blanco: deben ser de un solo color, no degradado.
    if (el.tagName === 'BUTTON' && !el.disabled && cs.color === 'rgb(255, 255, 255)' && el.innerText.trim()) {
      botones.push({ texto: el.innerText.trim().slice(0, 30), fondo: cs.backgroundColor, degradado: cs.backgroundImage !== 'none', opacidad: Number(cs.opacity) });
    }
  }
  return {
    fondo: body.backgroundColor,
    texto: body.color,
    fuente: body.fontFamily.split(',')[0].replace(/["']/g, ''),
    titulo: h1 ? getComputedStyle(h1).fontFamily.split(',')[0].replace(/["']/g, '') : null,
    fuentes: document.fonts ? { playfair: document.fonts.check('600 20px "Playfair Display"'), inter: document.fonts.check('400 14px Inter') } : null,
    restos: [...restos],
    botones,
    desborda: document.documentElement.scrollWidth - window.innerWidth,
    monograma: [...document.querySelectorAll('img[src*="icon-192"]')].map((i) => i.naturalWidth),
  };
}, VIEJOS);

/** Revisa una pantalla y devuelve lo medido. */
function revisar(m, nombre, { titulo = true } = {}) {
  check(m.fondo === 'rgb(250, 246, 241)', `${nombre}: fondo crema de la marca (${m.fondo})`);
  check(m.texto === 'rgb(45, 45, 45)', `${nombre}: texto en el negro suave de la marca (${m.texto})`);
  check(m.fuente === 'Inter' && m.fuentes?.inter, `${nombre}: texto en Inter, cargada del propio servidor`);
  if (titulo) check(m.titulo === 'Playfair Display' && m.fuentes?.playfair, `${nombre}: titular en Playfair Display (${m.titulo})`);
  check(m.restos.length === 0, `${nombre}: no queda ningún rosa ni morado de la identidad anterior${m.restos.length ? ' (' + m.restos.join(', ') + ')' : ''}`);
  const degradados = m.botones.filter((b) => b.degradado);
  const claros = m.botones.filter((b) => !b.degradado && b.opacidad === 1 && b.fondo !== 'rgb(161, 87, 106)' && b.fondo !== 'rgb(183, 110, 121)' && b.fondo !== 'rgb(142, 74, 88)' && b.fondo !== 'rgb(82, 211, 153)' && !b.fondo.startsWith('rgba(0, 0, 0, 0)'));
  check(degradados.length === 0, `${nombre}: los botones con texto blanco son de un solo color${degradados.length ? ' (' + degradados.map((b) => b.texto).join(' | ') + ')' : ''}`);
  check(claros.length === 0, `${nombre}: los botones con texto blanco usan el rosa de la marca${claros.length ? ' (' + claros.map((b) => b.texto + ': ' + b.fondo).join(' | ') + ')' : ''}`);
}

async function ejecutar() {
  const BASE = servidor.baseUrl;
  console.log('\nArchivos de la aplicación');
  const index = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  check(/\/fonts\/inter-latin-var\.woff2/.test(index) && /\/fonts\/playfair-display-latin-var\.woff2/.test(index), 'la app carga Inter y Playfair Display desde su propio servidor');
  check(/50:\s*'#FAF6F1'/.test(index) && /600:\s*'#A1576A'/.test(index) && /pink:\s*ROSA/.test(index) && /rose:\s*ROSA/.test(index), 'los nombres pink/rose de las pantallas significan el rosa de la marca');
  check(/background-color:\s*#FAF6F1/.test(index), 'el fondo del cuerpo es el crema de la marca');

  const page = await browser.newPage();
  page.on('pageerror', () => {});
  await page.setCookie({ name: 'auth_token', value: servidor.token, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' });
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('im_editor_onboarded', '1'); } catch {} });
  await page.setViewport({ width: 1366, height: 900 });
  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
  /** Toca el primer botón visible cuyo texto contiene `texto`. */
  const tocar = (texto) => page.evaluate((t) => {
    const b = [...document.querySelectorAll('button')].find((x) => x.offsetParent !== null && x.innerText.trim().includes(t));
    if (!b) return false;
    b.click();
    return true;
  }, texto);

  console.log('\nPanel');
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await dormir(3000);
  const panel = await medir(page);
  revisar(panel, 'panel');
  check(panel.monograma.length === 1 && panel.monograma[0] > 0, `panel: muestra el monograma de la marca en el encabezado (${panel.monograma})`);

  console.log('\nPanel en celular');
  await page.setViewport({ width: 390, height: 844 });
  await dormir(800);
  const panelMovil = await medir(page);
  revisar(panelMovil, 'panel en celular');
  check(panelMovil.desborda <= 1, `panel en celular: nada se sale de la pantalla (${panelMovil.desborda}px de más)`);
  await page.setViewport({ width: 1366, height: 900 });
  await dormir(500);

  console.log('\nAsistente');
  await page.goto(`${BASE}/editor?purchaseId=${servidor.planId}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await dormir(2500);
  revisar(await medir(page), 'asistente, paso 1');
  check(await tocar('Boda'), 'asistente: se puede elegir un evento');
  await dormir(1500);
  revisar(await medir(page), 'asistente, paso 2');
  await page.setViewport({ width: 390, height: 844 });
  await dormir(800);
  const asistenteMovil = await medir(page);
  revisar(asistenteMovil, 'asistente en celular');
  check(asistenteMovil.desborda <= 1, `asistente en celular: nada se sale de la pantalla (${asistenteMovil.desborda}px de más)`);
  const altoEncabezado = await page.evaluate(() => document.querySelector('header').getBoundingClientRect().height);
  check(altoEncabezado < 76, `asistente en celular: el encabezado cabe en una fila (${altoEncabezado}px)`);
  await page.setViewport({ width: 1366, height: 900 });

  console.log('\nEditor');
  await page.goto(`${BASE}/editor/editor_test.html?purchaseId=${servidor.planId}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await dormir(4000);
  const editor = await medir(page);
  revisar(editor, 'editor', { titulo: false });
  // Los colores con los que el diseño de prueba pinta cada papel (están escritos
  // en su hoja de estilos como repuesto de las variables del editor).
  const cuadros = await page.evaluate(() => [...document.querySelectorAll('.w-80 label[title^="Cambiar el color"]')].map((l) => ({ papel: l.title.replace('Cambiar el color ', ''), color: l.querySelector('span').style.backgroundColor })));
  const esperados = { principal: 'rgb(242, 169, 207)', realce: 'rgb(229, 192, 126)', texto: 'rgb(250, 242, 251)', fondo: 'rgb(26, 14, 38)', segundo: 'rgb(143, 208, 245)' };
  for (const [papel, color] of Object.entries(esperados)) {
    const c = cuadros.find((x) => x.papel === papel);
    check(c && c.color === color, `editor: el cuadro "${papel}" muestra el color del diseño (${c ? c.color || 'sin color' : 'no aparece'})`);
  }
  check(!cuadros.some((x) => x.papel === 'tarjetas'), 'editor: no aparece el color "Tarjetas", que este diseño no usa');
  const guardar = await page.evaluate(() => { const b = document.querySelector('.w-80 button[title="Guardar Invitación"]'); return b ? { texto: b.innerText.trim(), visible: b.offsetParent !== null } : null; });
  check(guardar?.visible && /^(Guardado|Guardar)$/.test(guardar.texto), `editor: el botón de guardar está a la vista ("${guardar?.texto}")`);
  await page.close();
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
