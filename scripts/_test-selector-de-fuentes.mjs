// Prueba en navegador real (Chromium) del selector de fuentes del editor
// (components/editor/SelectorDeFuente.tsx): cada fuente se tiene que ver
// escrita en su propia letra ANTES de elegirla, en escritorio y en celular.
//
// Lo que pasaba: era un menú nativo. En el celular ignora por completo la
// letra de cada opción y, en el escritorio, solo las distingue si la fuente ya
// estaba cargada en la página, y solo se cargaban las 1 o 2 elegidas: todas
// se veían iguales.
//
// Para que la prueba no dependa de internet, Google Fonts lo responde aquí:
// a cada familia que pida la página se le contesta con una hoja que la define
// con un archivo de fuente propio del servidor (uno distinto de la letra de
// repuesto). Así se comprueba, sin red, el camino completo de la aplicación:
// al abrir el selector se piden las 12, se descargan sus archivos y cada
// opción de verdad se pinta con un archivo de fuente, no con la letra por
// defecto.
//
// Levanta sola un servidor de prueba con una copia temporal de la base de
// datos. Requiere `npm run build` previo.
//
//   node scripts/_test-selector-de-fuentes.mjs
import puppeteer from 'puppeteer';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import { iniciarServidorDePrueba } from './_test-helpers/servidor-de-prueba.mjs';

const RAIZ = dirname(dirname(fileURLToPath(import.meta.url)));
// La lista de fuentes tal como está en la aplicación.
const ts = createRequire(import.meta.url)('typescript');
const constantsJs = ts.transpileModule(readFileSync(join(RAIZ, 'constants.ts'), 'utf-8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const { GOOGLE_FONT_OPTIONS } = await import(`data:text/javascript;base64,${Buffer.from(constantsJs).toString('base64')}`);
const FAMILIAS = GOOGLE_FONT_OPTIONS.map((f) => f.value);

const servidor = await iniciarServidorDePrueba();
const BASE = servidor.baseUrl;
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'], protocolTimeout: 90000 });
let fallos = 0;
const check = (ok, nombre) => { if (!ok) fallos++; console.log(`  ${ok ? '✓' : '✗ FALLO'} ${nombre}`); };
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const URL_EDITOR = `${BASE}/editor/editor_test.html?purchaseId=${servidor.planId}`;

/** Una hoja de Google Fonts hecha aquí: cada familia que pida la página queda
 *  definida con un archivo de fuente propio del servidor. */
const hojaDeGoogleFonts = (url) => {
  const familias = [...url.matchAll(/family=([^&]+)/g)].map((m) => decodeURIComponent(m[1]).replace(/[+]/g, ' ').split(':')[0].trim());
  const archivo = `${BASE}/fonts/inter-latin-var.woff2`;
  return familias.map((f) => `@font-face{font-family:'${f}';font-style:normal;font-weight:100 900;font-display:block;src:url('${archivo}') format('woff2');}`).join(String.fromCharCode(10));
};

/** Abre el editor como la persona. `hojasDeGoogle` guarda lo que le pidió a Google Fonts. */
async function abrirEditor(viewport) {
  const page = await browser.newPage();
  const erroresJs = [];
  const hojasDeGoogle = [];
  page.on('pageerror', (e) => erroresJs.push(String(e).slice(0, 200)));
  await page.setCookie({ name: 'auth_token', value: servidor.token, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' });
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('im_editor_onboarded', '1'); } catch { /* privado */ } });
  // Sin depender de internet: a Google Fonts le responde esta prueba.
  await page.setRequestInterception(true);
  page.on('request', (q) => {
    if (!q.url().includes('fonts.googleapis.com')) return q.continue();
    hojasDeGoogle.push(q.url());
    return q.respond({ status: 200, contentType: 'text/css', body: hojaDeGoogleFonts(q.url()) });
  });
  await page.setViewport(viewport);
  await page.goto(URL_EDITOR, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => !!document.querySelector('#tipografia-titulos'), { timeout: 60000 });
  await dormir(800);
  return { page, erroresJs, hojasDeGoogle };
}

/** Cuántas de estas familias tienen ya su archivo descargado en la página del
 *  editor. (No vale document.fonts.check: dice "sí" también cuando no existe
 *  ninguna fuente con ese nombre.) */
const descargadasEn = (page, familias) => page.evaluate((fs) => {
  const listas = new Set([...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, '')));
  return fs.filter((f) => listas.has(f)).length;
}, familias);

/** Espera a que estén descargadas todas las fuentes ofrecidas y dice cuántas hay. */
async function fuentesDescargadas(page) {
  let listas = 0;
  for (let i = 0; i < 40; i++) {
    listas = await descargadasEn(page, FAMILIAS);
    if (listas === FAMILIAS.length) break;
    await dormir(250);
  }
  return listas;
}

/** Lo que hay en la lista abierta: opciones, su letra, dónde quedó. */
const leerLista = (page) => page.evaluate(() => {
  const ul = document.querySelector('ul[role="listbox"]');
  if (!ul) return null;
  const r = ul.getBoundingClientRect();
  const ctx = document.createElement('canvas').getContext('2d');
  const ancho = (letra, texto) => { ctx.font = `16px ${letra}`; return ctx.measureText(texto).width; };
  const opciones = [...ul.querySelectorAll('li[role="option"]')].map((li) => {
    const nombre = li.querySelector('span > span');
    const ayuda = nombre.nextElementSibling;
    const letra = getComputedStyle(nombre).fontFamily;
    const texto = nombre.textContent;
    return {
      nombre: texto, ayuda: ayuda ? ayuda.textContent : null, letra,
      // La familia sin comillas ni repuesto: "Cinzel, serif" o '"Playfair Display", serif'.
      familia: letra.replace(/["']/g, '').split(',')[0].trim(),
      // Ancho con SU letra y con la de repuesto: si son iguales, la fuente no se está pintando.
      sePintaDistinta: Math.abs(ancho(letra, texto) - ancho('sans-serif', texto)) > 0.01,
      elegida: li.getAttribute('aria-selected') === 'true'
    };
  });
  return {
    enCimaDeTodo: ul.parentElement === document.body,
    dentroDeLaPantalla: r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight,
    rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
    opciones
  };
});
/** El botón del selector: qué dice y con qué letra. */
const leerBoton = (page, id) => page.evaluate((id) => {
  const b = document.querySelector(id);
  const nombre = b.querySelector('span > span');
  const r = b.getBoundingClientRect();
  const letra = getComputedStyle(nombre).fontFamily;
  return { texto: nombre.textContent, ayuda: nombre.nextElementSibling ? nombre.nextElementSibling.textContent : null, letra, familia: letra.replace(/["']/g, '').split(',')[0].trim(), abierta: b.getAttribute('aria-expanded') === 'true', apunta: b.getAttribute('aria-activedescendant'), top: r.top, bottom: r.bottom };
}, id);

try {
  const { page, erroresJs, hojasDeGoogle } = await abrirEditor({ width: 1366, height: 900 });
  try {
    const LISTA = 'ul[role="listbox"]';

    console.log('\nAntes de abrir el selector');
    // "Playfair Display" es también la letra de la marca: la aplicación ya la trae puesta.
    const DEL_SELECTOR = FAMILIAS.filter((f) => f !== 'Playfair Display');
    check(!hojasDeGoogle.some((u) => u.includes('Cinzel')) && !(await page.evaluate(() => document.querySelector('link#editor-selector-google-fonts'))), `al entrar al editor no se pide ninguna fuente del selector: solo cuando se abre (${hojasDeGoogle.length} peticiones a Google Fonts hasta aquí, ninguna del selector)`);
    check((await descargadasEn(page, DEL_SELECTOR)) === 0, `…ni hay ninguna descargada (${await descargadasEn(page, DEL_SELECTOR)} de ${DEL_SELECTOR.length})`);
    const cerrado = await leerBoton(page, '#tipografia-titulos');
    check(cerrado.texto === 'Como en el diseño' && cerrado.ayuda === 'Cormorant Garamond', `cerrado dice "Como en el diseño" y, debajo, la fuente que trae el diseño (${cerrado.texto} / ${cerrado.ayuda})`);
    check(!cerrado.abierta, 'está cerrado');

    console.log('\nAl abrirlo: cada fuente se ve escrita en su propia letra');
    await page.click('#tipografia-titulos');
    await page.waitForSelector(LISTA, { timeout: 10000 });
    // Se descarguen desde ya, también las que están abajo de la lista.
    const descargadas = await fuentesDescargadas(page);
    check(descargadas === FAMILIAS.length && hojasDeGoogle.some((u) => u.includes('Cinzel')), `al abrirlo se piden y se descargan las ${FAMILIAS.length} fuentes desde ya, también las que están abajo de la lista (${descargadas})`);
    const lista = await leerLista(page);
    const fuentes = lista.opciones.slice(1);
    check(lista.opciones.length === FAMILIAS.length + 1, `aparecen las ${FAMILIAS.length} fuentes y, primero, "Como en el diseño" (${lista.opciones.length} opciones)`);
    check(lista.opciones[0].nombre === 'Como en el diseño' && lista.opciones[0].ayuda === 'Cormorant Garamond' && /Cormorant Garamond/.test(lista.opciones[0].letra), `"Como en el diseño" se ve en la fuente que trae el diseño (${lista.opciones[0].nombre} · ${lista.opciones[0].ayuda} · ${lista.opciones[0].letra})`);
    check(fuentes.map((o) => o.nombre).join('|') === FAMILIAS.join('|'), `cada opción dice el nombre de su fuente: ${fuentes.map((o) => o.nombre).join(', ')}`);
    check(fuentes.every((o, i) => o.familia === FAMILIAS[i]), `…y cada una está escrita en su propia fuente (${fuentes.map((o) => o.familia).join(', ')})`);
    check(fuentes.every((o) => o.ayuda && o.ayuda.length > 3), `…con su descripción aparte, en la letra de la interfaz (${fuentes[0].nombre}: ${fuentes[0].ayuda}; ${fuentes[3].nombre}: ${fuentes[3].ayuda})`);
    const sinPintar = fuentes.filter((o) => !o.sePintaDistinta).map((o) => o.nombre);
    check(sinPintar.length === 0, `las ${fuentes.length} se pintan de verdad con un archivo de fuente, no con la letra por defecto${sinPintar.length ? ' → iguales al repuesto: ' + sinPintar.join(', ') : ''}`);
    const enlace = await page.evaluate(() => { const l = document.querySelector('link#editor-selector-google-fonts'); return l ? decodeURIComponent(l.href.replace(/\+/g, ' ')) : ''; });
    check(FAMILIAS.every((f) => enlace.includes(`family=${f}&`) || enlace.endsWith(`family=${f}`)), 'al abrirlo se piden a Google Fonts todas las que se ofrecen');
    check(lista.enCimaDeTodo && lista.dentroDeLaPantalla, `la lista se dibuja por encima de todo y cabe en la pantalla (${JSON.stringify(lista.rect)})`);
    const tapada = await page.evaluate(() => {
      const li = document.querySelectorAll('li[role="option"]')[2];
      const r = li.getBoundingClientRect();
      const punto = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !(punto && li.contains(punto));
    });
    check(!tapada, 'nada la tapa ni la corta (se le puede dar clic a una opción)');
    const abierto = await leerBoton(page, '#tipografia-titulos');
    check(abierto.abierta && abierto.apunta === 'tipografia-titulos-opcion-0', 'el botón queda marcado como abierto y apunta a la opción resaltada (para quien usa lector de pantalla)');

    console.log('\nElegir con el ratón');
    await page.click('#tipografia-titulos-opcion-3');
    await dormir(300);
    const elegido = await leerBoton(page, '#tipografia-titulos');
    check(!(await page.$(LISTA)), 'la lista se cierra al elegir');
    check(elegido.texto === 'Cinzel' && elegido.familia === 'Cinzel', `el botón queda con la fuente elegida, escrita en su letra (${elegido.texto} · ${elegido.letra})`);
    check(await page.evaluate(() => document.activeElement && document.activeElement.id === 'tipografia-titulos'), '…y el foco vuelve al botón (el teclado sigue donde estaba)');

    console.log('\nCon el teclado');
    await page.focus('#tipografia-textos');
    await page.keyboard.press('ArrowDown');
    await page.waitForSelector(LISTA, { timeout: 10000 });
    check((await leerBoton(page, '#tipografia-textos')).apunta === 'tipografia-textos-opcion-0', 'con el botón enfocado, la flecha abajo abre la lista en la opción elegida');
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
    check((await leerBoton(page, '#tipografia-textos')).apunta === 'tipografia-textos-opcion-4', 'las flechas mueven el resaltado (cuatro toques: de la primera a la quinta)');
    await page.keyboard.press('Enter');
    await dormir(300);
    const conTeclado = await leerBoton(page, '#tipografia-textos');
    check(!(await page.$(LISTA)) && conTeclado.texto === 'Great Vibes', `Enter elige la resaltada (${conTeclado.texto})`);
    await page.keyboard.press('ArrowDown');
    await page.waitForSelector(LISTA, { timeout: 10000 });
    await page.keyboard.press('Escape');
    await dormir(200);
    check(!(await page.$(LISTA)) && (await page.evaluate(() => document.activeElement && document.activeElement.id === 'tipografia-textos')), 'Esc cierra la lista y deja el foco en el botón');

    console.log('\nLa invitación cambia con lo elegido');
    await page.waitForFunction(() => {
      const d = document.querySelector('iframe[title="Vista previa de la invitación"]')?.contentDocument;
      const s = d && d.querySelector('style[data-editor-fonts]');
      return s && s.getAttribute('data-font-title') === 'Cinzel' && s.getAttribute('data-font-text') === 'Great Vibes';
    }, { timeout: 15000 }).then(() => check(true, 'títulos con Cinzel y textos con Great Vibes, escritos en la invitación')).catch(() => check(false, 'títulos con Cinzel y textos con Great Vibes, escritos en la invitación'));

    console.log('\nUn clic fuera la cierra');
    await page.focus('#tipografia-textos');
    await page.keyboard.press('ArrowDown');
    await page.waitForSelector(LISTA, { timeout: 10000 });
    const vista = await page.$eval('iframe[title="Vista previa de la invitación"]', (f) => { const r = f.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await page.mouse.click(vista.x, vista.y);
    await dormir(300);
    check(!(await page.$(LISTA)), 'se cierra');

    console.log('\nSi abajo no cabe, la lista se abre hacia arriba');
    await page.setViewport({ width: 1366, height: 520 }); // ventana baja: debajo del botón no cabe
    await dormir(400);
    await page.focus('#tipografia-titulos');
    await page.keyboard.press('ArrowDown');
    await page.waitForSelector(LISTA, { timeout: 10000 });
    const arriba = await leerLista(page);
    const botonAbajo = await leerBoton(page, '#tipografia-titulos');
    check(arriba.rect.bottom <= botonAbajo.top && arriba.rect.top >= 0 && arriba.dentroDeLaPantalla, `queda por encima del botón y dentro de la pantalla (lista hasta ${Math.round(arriba.rect.bottom)}, botón desde ${Math.round(botonAbajo.top)})`);
    check(arriba.opciones[3].elegida, '…y con la elegida marcada');
    await page.keyboard.press('Escape');

    console.log('\nVolver a las fuentes del diseño');
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.offsetParent !== null && b.innerText.trim() === 'Volver a las fuentes del diseño')?.click());
    await dormir(300);
    const vuelto = await leerBoton(page, '#tipografia-titulos');
    check(vuelto.texto === 'Como en el diseño' && vuelto.ayuda === 'Cormorant Garamond', `el botón vuelve a decir "Como en el diseño" (${vuelto.texto} / ${vuelto.ayuda})`);
    check(erroresJs.length === 0, `sin errores de JavaScript${erroresJs.length ? ' → ' + erroresJs.slice(0, 3).join(' | ') : ''}`);
  } finally {
    await page.close();
  }

  console.log('\nEn celular (390 × 844, con toque)');
  const movil = await abrirEditor({ width: 390, height: 844, isMobile: true, hasTouch: true });
  try {
    await movil.page.tap('#tipografia-titulos');
    await movil.page.waitForSelector('ul[role="listbox"]', { timeout: 10000 });
    const descargadas = await fuentesDescargadas(movil.page);
    check(descargadas === FAMILIAS.length, `al abrirlo se piden y se descargan las ${FAMILIAS.length} fuentes (${descargadas})`);
    const lista = await leerLista(movil.page);
    const fuentes = lista.opciones.slice(1);
    check(lista.opciones.length === FAMILIAS.length + 1 && lista.dentroDeLaPantalla, `la lista abre con las ${FAMILIAS.length} fuentes y cabe en la pantalla (${JSON.stringify(lista.rect)})`);
    check(fuentes.every((o, i) => o.familia === FAMILIAS[i]) && fuentes.every((o) => o.sePintaDistinta), 'cada una se ve escrita en su propia letra (el menú nativo del celular las mostraba todas iguales)');
    await movil.page.tap('#tipografia-titulos-opcion-8');
    await dormir(400);
    const elegido = await leerBoton(movil.page, '#tipografia-titulos');
    check(!(await movil.page.$('ul[role="listbox"]')) && elegido.texto === 'Lora', `al tocar una se elige y la lista se cierra (${elegido.texto})`);
    check(movil.erroresJs.length === 0, `sin errores de JavaScript${movil.erroresJs.length ? ' → ' + movil.erroresJs.slice(0, 3).join(' | ') : ''}`);
  } finally {
    await movil.page.close();
  }
} finally {
  await browser.close();
  await servidor.detener();
}
console.log(fallos === 0 ? '\nSELECTOR DE FUENTES OK' : `\n${fallos} FALLO${fallos === 1 ? '' : 'S'}`);
process.exit(fallos === 0 ? 0 : 1);
