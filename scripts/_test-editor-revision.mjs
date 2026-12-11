// Prueba en navegador real (Chromium) de los arreglos de la revisión de
// diciembre en el editor: tipografía (cambia las fuentes y nada más), cuadro de
// color, cuenta regresiva editable, quitar imagen, velo sobre la foto de fondo
// y botón "Guardar" visible. Levanta sola un servidor de prueba con una copia
// temporal de la base de datos (ver _test-helpers/servidor-de-prueba.mjs).
// Requiere `npm run build` previo.
//
//   node scripts/_test-editor-revision.mjs
import puppeteer from 'puppeteer';
import { iniciarServidorDePrueba } from './_test-helpers/servidor-de-prueba.mjs';

const servidor = await iniciarServidorDePrueba();
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'], protocolTimeout: 60000 });
let fallos = 0;
const check = (ok, nombre) => { if (!ok) fallos++; console.log(`  ${ok ? '✓' : '✗ FALLO'} ${nombre}`); };

async function ejecutar() {
  const BASE = servidor.baseUrl;
  const page = await browser.newPage();
  const erroresJs = [];
  page.on('pageerror', (e) => erroresJs.push(String(e).slice(0, 200)));
  await page.setCookie({ name: 'auth_token', value: servidor.token, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' });
  // Se omite la guía de primera visita para poder usar el editor directamente.
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('im_editor_onboarded', '1'); } catch {} });
  await page.setViewport({ width: 1366, height: 900 });

  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
  const VISTA = 'iframe[title="Vista previa de la invitación"]';
  const PANEL = '.w-80';

  await page.goto(`${BASE}/editor/editor_test.html?purchaseId=${servidor.planId}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.innerText.includes('Mis XV años')), { timeout: 60000 });
  await dormir(1000);

  /** Toca, dentro del panel, el primer botón visible con ese texto. */
  const tocar = (texto, dentro = '') => page.evaluate(({ panel, texto, dentro }) => {
    const b = [...document.querySelectorAll(`${panel} ${dentro} button`)].find((x) => x.offsetParent !== null && x.innerText.trim() === texto);
    if (!b) return false;
    b.click();
    return true;
  }, { panel: PANEL, texto, dentro });
  /** Despliega (si está cerrada) la tarjeta de un elemento, por su identificador. */
  const desplegar = (id) => page.evaluate(({ panel, id }) => {
    const tarjeta = document.querySelector(`${panel} [data-elemento="${id}"]`);
    const b = tarjeta && tarjeta.querySelector('button[aria-expanded]');
    if (!b) return false;
    if (b.getAttribute('aria-expanded') !== 'true') b.click();
    return true;
  }, { panel: PANEL, id });
  /** Escribe un valor en un control del panel como lo haría la persona. */
  const poner = (selector, valor, tipo = 'input') => page.evaluate(({ panel, selector, valor, tipo }) => {
    const el = [...document.querySelectorAll(`${panel} ${selector}`)].find((x) => x.offsetParent !== null);
    if (!el) return false;
    const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, valor);
    el.dispatchEvent(new Event(tipo, { bubbles: true }));
    if (tipo === 'input') el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }, { panel: PANEL, selector, valor, tipo });

  /** Colores y fuentes de cada texto de la invitación, tal como se ven. */
  const medirVista = () => page.evaluate((sel) => {
    const f = document.querySelector(sel);
    const win = f.contentWindow, doc = f.contentDocument;
    const colores = {}, fuentes = {};
    [...doc.querySelectorAll('[data-gemini-id]')].forEach((el) => {
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return;
      const cs = win.getComputedStyle(el);
      const c = cs.color, fa = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim();
      colores[c] = (colores[c] || 0) + 1;
      fuentes[fa] = (fuentes[fa] || 0) + 1;
    });
    return { colores, fuentes };
  }, VISTA);
  const mismos = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

  /** Abre un selector de fuentes de la barra lateral y elige una por su nombre.
   *  (La lista se dibuja fuera de la barra lateral, sobre toda la página.) */
  const elegirFuente = (selector, nombre) => page.evaluate(async ({ selector, nombre }) => {
    const boton = [...document.querySelectorAll(selector)].find((x) => x.offsetParent !== null);
    if (!boton) return false;
    boton.click();
    for (let i = 0; i < 40 && !document.querySelector('[role="option"]'); i++) await new Promise((r) => setTimeout(r, 50));
    const opcion = [...document.querySelectorAll('[role="option"]')].find((o) => o.textContent.includes(nombre));
    if (!opcion) return false;
    opcion.click();
    return true;
  }, { selector, nombre });

  // ------------------------------------------------------------------
  console.log('\nTipografía: cambia las fuentes y nada más');
  // Marca en la vista previa: si la recargara, se perdería.
  await page.evaluate((sel) => { document.querySelector(sel).contentWindow.__marcaDePrueba = 1; }, VISTA);
  const alAbrir = await medirVista();
  await page.evaluate((sel) => [...document.querySelectorAll(sel)].find((x) => x.offsetParent !== null)?.click(), '#tipografia-titulos');
  await page.waitForSelector('[role="option"]', { timeout: 10000 });
  const opciones = await page.evaluate(() => [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent));
  check(/^Como en el diseño/.test(opciones[0] || ''), `la primera opción es "Como en el diseño" (${opciones[0]})`);
  check(await elegirFuente('#tipografia-titulos', 'Montserrat'), 'elige fuente de títulos');
  await dormir(1500);
  const conTitulos = await medirVista();
  check(mismos(conTitulos.colores, alAbrir.colores), 'elegir la fuente de títulos no cambia ningún color');
  check(Object.keys(conTitulos.fuentes).some((f) => /Montserrat/.test(f)), `algún texto quedó con la fuente de títulos elegida (${Object.keys(conTitulos.fuentes).join(', ')})`);
  check(await page.evaluate((sel) => document.querySelector(sel).contentWindow.__marcaDePrueba === 1, VISTA), 'la vista previa cambia al instante, sin recargarse');
  check(await elegirFuente('#tipografia-textos', 'Lora'), 'elige fuente de textos');
  await dormir(1500);
  const conTextos = await medirVista();
  check(mismos(conTextos.colores, alAbrir.colores), 'elegir la fuente de textos no cambia ningún color');
  check(Object.entries(conTextos.fuentes).some(([f, n]) => /Lora/.test(f) && n > 0), 'los textos quedaron con la fuente elegida');
  const capa = await page.evaluate((sel) => {
    const s = document.querySelector(sel).contentDocument.querySelector('style[data-editor-fonts]');
    return s ? { texto: s.getAttribute('data-font-text'), titulo: s.getAttribute('data-font-title'), reglas: s.textContent.split('\n').length } : null;
  }, VISTA);
  check(!!capa && capa.texto === 'Lora' && capa.titulo === 'Montserrat' && capa.reglas > 0, 'la elección queda escrita en la invitación (se guarda con ella)');
  check(await tocar('Volver a las fuentes del diseño'), 'vuelve a las fuentes del diseño');
  await dormir(1200);
  const vuelta = await medirVista();
  check(mismos(vuelta.fuentes, alAbrir.fuentes) && mismos(vuelta.colores, alAbrir.colores), 'al volver, las fuentes y los colores son los del diseño');

  // ------------------------------------------------------------------
  console.log('\nCuadro de color');
  check(await desplegar('prueba-dedicatoria'), 'despliega un texto');
  await dormir(700);
  const COLOR = 'input[type="color"][aria-label="Elegir color: color del texto"]';
  const leerColor = () => page.evaluate(({ panel, selector }) => {
    const inp = [...document.querySelectorAll(`${panel} ${selector}`)].find((i) => i.offsetParent !== null);
    if (!inp) return null;
    const fila = inp.parentElement.parentElement;
    return {
      cuadro: inp.parentElement.querySelector('span').style.backgroundColor,
      valor: inp.value,
      texto: [...fila.querySelectorAll('p')].map((p) => p.textContent.trim()).join(' / '),
    };
  }, { panel: PANEL, selector: COLOR });
  check(await poner(COLOR, '#1a6b3c'), 'elige un color de texto');
  await dormir(1200);
  let color = await leerColor();
  check(!!color && color.cuadro === 'rgb(26, 107, 60)' && color.valor === '#1a6b3c' && /Cambiado/.test(color.texto), `el cuadro muestra el color elegido (${color && color.cuadro} · ${color && color.texto})`);
  check(await tocar('Del diseño'), 'vuelve al color del diseño');
  await dormir(900);
  color = await leerColor();
  check(!!color && color.cuadro === 'rgb(255, 255, 255)' && /Como en el diseño/.test(color.texto), `al volver al diseño, el cuadro queda como al inicio (${color && color.texto})`);

  // ------------------------------------------------------------------
  console.log('\nCuenta regresiva');
  check(await desplegar('countdown-prueba'), 'la cuenta tiene su propia tarjeta en el panel');
  await dormir(600);
  const leerCuenta = () => page.evaluate((sel) => {
    const f = document.querySelector(sel);
    const el = f.contentDocument.querySelector('[data-gemini-id="countdown-prueba"]');
    const numero = el.querySelector('[data-countdown-number]');
    const rotulo = el.querySelector('span:last-child');
    return {
      fecha: el.getAttribute('data-countdown-target'),
      numero: numero.style.color,
      rotulo: rotulo ? rotulo.style.color : '(sin rótulo)',
      visto: f.contentWindow.getComputedStyle(numero).color,
    };
  }, VISTA);
  check(await poner('[id^="cuenta-fecha-"]', '2027-03-15'), 'elige la fecha del evento');
  await dormir(900);
  let cuenta = await leerCuenta();
  check(cuenta.fecha === '2027-03-15T00:00:00', `la fecha se aplica al elegirla (${cuenta.fecha})`);
  check(await poner('input[type="color"][aria-label="Elegir color: color de los números"]', '#0055aa'), 'elige el color de los números');
  check(await poner('input[type="color"][aria-label="Elegir color: color de los rótulos"]', '#aa0055'), 'elige el color de los rótulos');
  await dormir(1200);
  cuenta = await leerCuenta();
  check(cuenta.numero === 'rgb(0, 85, 170)' && cuenta.visto === 'rgb(0, 85, 170)', `los números cambian de color (${cuenta.numero})`);
  check(cuenta.rotulo === 'rgb(170, 0, 85)', `los rótulos cambian de color (${cuenta.rotulo})`);
  // Tocar un número en la vista previa abre la tarjeta de la cuenta.
  await page.evaluate((sel) => {
    const f = document.querySelector(sel);
    f.contentWindow.__GEMINI_SELECTION_MODE = true;
    f.contentDocument.querySelector('[data-gemini-id="countdown-prueba"] [data-countdown-number]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  }, VISTA);
  await dormir(900);
  const desplegadas = await page.evaluate((panel) => [...document.querySelectorAll(`${panel} button[aria-expanded="true"]`)].filter((b) => b.offsetParent !== null).map((b) => b.getAttribute('aria-label')), PANEL);
  check(desplegadas.includes('Contraer Cuenta regresiva'), `tocar un número abre la tarjeta de la cuenta (${desplegadas.join(' · ')})`);

  // ------------------------------------------------------------------
  console.log('\nQuitar imagen');
  check(await desplegar('prueba-foto'), 'despliega una imagen');
  await dormir(500);
  const leerFoto = () => page.evaluate((sel) => {
    const el = document.querySelector(sel).contentDocument.querySelector('[data-gemini-id="prueba-foto"]');
    return { src: el.getAttribute('src') || '', oculta: el.getAttribute('data-gemini-hidden') === 'true' };
  }, VISTA);
  check(await tocar('Quitar imagen', '[data-elemento="prueba-foto"]'), 'toca "Quitar imagen"');
  await dormir(1000);
  let foto = await leerFoto();
  check(foto.src === '' && foto.oculta, 'la foto se quita y no queda un cuadro roto');
  check(await poner('[data-elemento="prueba-foto"] input[type="text"]', 'https://example.com/nueva.png'), 'pone otra imagen con un enlace');
  await dormir(1300);
  foto = await leerFoto();
  check(foto.src === 'https://example.com/nueva.png' && !foto.oculta, 'al poner otra imagen, el elemento vuelve a aparecer');

  // ------------------------------------------------------------------
  console.log('\nFoto de fondo');
  // El primer elemento con foto de fondo que tenga tarjeta en el panel.
  const conFondo = await page.evaluate(({ sel, panel }) => {
    const f = document.querySelector(sel);
    const win = f.contentWindow;
    const tarjetas = new Set([...document.querySelectorAll(`${panel} [data-elemento]`)].map((t) => t.getAttribute('data-elemento')));
    const el = [...f.contentDocument.querySelectorAll('[data-gemini-id]')].find((e) => {
      const b = win.getComputedStyle(e).backgroundImage;
      return b && b !== 'none' && tarjetas.has(e.getAttribute('data-gemini-id'));
    });
    return el ? el.getAttribute('data-gemini-id') : '';
  }, { sel: VISTA, panel: PANEL });
  if (!conFondo) {
    console.log('  (la invitación de prueba no trae fotos de fondo: sin comprobar)');
  } else {
    check(await desplegar(conFondo), `despliega el elemento con foto de fondo (${conFondo})`);
    await dormir(900);
    const GRUPO = '[role="group"][aria-label="Foto de fondo"]';
    const opcionesFondo = () => page.evaluate(({ panel, id, grupo }) => {
      const g = document.querySelector(`${panel} [data-elemento="${id}"] ${grupo}`);
      return g ? [...g.querySelectorAll('button')].map((b) => b.textContent.trim()) : null;
    }, { panel: PANEL, id: conFondo, grupo: GRUPO });
    const velo = await page.evaluate(({ sel, id }) => {
      const f = document.querySelector(sel);
      return f.contentWindow.getComputedStyle(f.contentDocument.querySelector(`[data-gemini-id="${id}"]`)).boxShadow;
    }, { sel: VISTA, id: conFondo });
    const grupo = await opcionesFondo();
    check(!!grupo && grupo[0] === 'Como en el diseño', `aparece el control de la foto de fondo (${grupo && grupo.join(' · ')})`);
    check(await tocar('Más oscura', `[data-elemento="${conFondo}"]`), 'elige "Más oscura"');
    await dormir(1000);
    const oscurecida = await page.evaluate(({ sel, id }) => {
      const f = document.querySelector(sel);
      return f.contentWindow.getComputedStyle(f.contentDocument.querySelector(`[data-gemini-id="${id}"]`)).boxShadow;
    }, { sel: VISTA, id: conFondo });
    check(/inset/.test(oscurecida) && oscurecida !== velo, `la foto queda oscurecida por debajo del texto (${oscurecida.slice(0, 70)})`);
    check(await tocar('Como en el diseño', `[data-elemento="${conFondo}"]`), 'vuelve a la foto del diseño');
    await dormir(1000);
    const sinVelo = await page.evaluate(({ sel, id }) => {
      const f = document.querySelector(sel);
      return f.contentWindow.getComputedStyle(f.contentDocument.querySelector(`[data-gemini-id="${id}"]`)).boxShadow;
    }, { sel: VISTA, id: conFondo });
    check(sinVelo === velo, 'al volver al diseño, la foto queda como estaba');
  }

  // ------------------------------------------------------------------
  console.log('\nBotón Guardar');
  const guardar = await page.evaluate((panel) => {
    const b = document.querySelector(`${panel} button[title="Guardar Invitación"]`);
    return b ? { texto: b.innerText.trim(), ancho: b.getBoundingClientRect().width } : null;
  }, PANEL);
  check(!!guardar && guardar.texto === 'Guardar' && guardar.ancho > 60, `con cambios sin guardar se ve y dice "Guardar" (${guardar && guardar.texto})`);

  check(erroresJs.length === 0, `sin errores de JavaScript en el editor${erroresJs.length ? ' → ' + erroresJs[0] : ''}`);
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
