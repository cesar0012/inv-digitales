// Prueba en navegador real (Chromium) del desplazamiento del editor: al
// elegir un elemento o una sección en el panel, la vista previa se mueve hasta
// ahí y lo resalta; al tocar un elemento en la vista previa, el panel se mueve
// hasta su tarjeta. Levanta sola un servidor de prueba con una copia temporal
// de la base de datos (ver _test-helpers/servidor-de-prueba.mjs).
// Requiere `npm run build` previo.
//
//   node scripts/_test-editor-desplazamiento.mjs
import puppeteer from 'puppeteer';
import Database from 'better-sqlite3';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { iniciarServidorDePrueba } from './_test-helpers/servidor-de-prueba.mjs';

const ARCHIVO = 'desplazamiento_test.html';

const INVITACION = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Prueba de desplazamiento</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: sans-serif; }
  section { min-height: 100vh; padding: 40px 24px; display: flex; flex-direction: column; justify-content: center; }
  #portada { background: #fce7f3; }
  #padres { background: #e0f2fe; }
  #padrinos { background: #dcfce7; }
  #ubicacion { background: #fef3c7; }
</style></head><body>
<section id="portada" data-gemini-id="portada" memory_type="background" memory_usage="protected">
  <h1 data-gemini-id="portada__nombre__h1-1" memory_type="text" memory_usage="custom" memory_key="nombre">Valentina Pérez</h1>
  <p data-gemini-id="portada__intro__p-2" memory_type="text" memory_usage="custom" memory_key="intro">Mis XV años</p>
</section>
<section id="padres" data-gemini-id="padres" memory_type="background" memory_usage="protected">
  <h2 data-gemini-id="padres__titulo__h2-1" memory_type="text" memory_usage="custom" memory_key="titulo">Con la bendición de mis padres</h2>
  <p data-gemini-id="padres__texto__p-2" memory_type="text" memory_usage="custom" memory_key="texto">Roberto y Elena</p>
</section>
<section id="padrinos" data-gemini-id="padrinos" memory_type="background" memory_usage="protected">
  <h2 data-gemini-id="padrinos__titulo__h2-1" memory_type="text" memory_usage="custom" memory_key="titulo">Mis padrinos</h2>
  <p data-gemini-id="padrinos__texto__p-2" memory_type="text" memory_usage="custom" memory_key="texto">Ana y Luis</p>
</section>
<section id="ubicacion" data-gemini-id="ubicacion" memory_type="background" memory_usage="protected">
  <h2 data-gemini-id="ubicacion__titulo__h2-1" memory_type="text" memory_usage="custom" memory_key="titulo">Ubicación</h2>
  <p data-gemini-id="ubicacion__texto__p-2" memory_type="text" memory_usage="custom" memory_key="texto">Salón de fiestas</p>
</section>
</body></html>`;

const servidor = await iniciarServidorDePrueba();
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'], protocolTimeout: 60000 });
let fallos = 0;
const check = (ok, nombre) => { if (!ok) fallos++; console.log(`  ${ok ? '✓' : '✗ FALLO'} ${nombre}`); };

async function ejecutar() {
  const BASE = servidor.baseUrl;
  const carpeta = join(servidor.dataDir, 'storage', 'users', servidor.usuarioId);
  mkdirSync(carpeta, { recursive: true });
  writeFileSync(join(carpeta, ARCHIVO), INVITACION);
  const db = new Database(servidor.dbFile);
  db.pragma('busy_timeout = 3000');
  db.prepare("INSERT OR REPLACE INTO invitations (user_id, filename, slug, event_type, purchase_id, plan_slug) VALUES (?, ?, 'prueba-desplazamiento-999999', 'XV años', ?, 'prueba')").run(servidor.usuarioId, ARCHIVO, servidor.planId);
  db.close();

  const page = await browser.newPage();
  const erroresJs = [];
  page.on('pageerror', (e) => erroresJs.push(String(e).slice(0, 200)));
  await page.setCookie({ name: 'auth_token', value: servidor.token, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' });
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('im_editor_onboarded', '1'); } catch {} });
  await page.setViewport({ width: 1366, height: 900 });

  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
  const VISTA = 'iframe[title="Vista previa de la invitación"]';
  const PANEL = '.w-80 .overflow-y-auto';

  const estado = (id) => page.evaluate(({ sel, id }) => {
    const f = document.querySelector(sel);
    const win = f && f.contentWindow, doc = f && f.contentDocument;
    const el = doc && doc.querySelector(`[data-gemini-id="${id}"]`);
    if (!el || !win) return null;
    const r = el.getBoundingClientRect();
    const marcado = win.__GEMINI_SELECTED_EL;
    return {
      top: Math.round(r.top),
      bottom: Math.round(r.bottom),
      vista: Math.round(win.innerHeight),
      scrollY: Math.round(win.scrollY),
      visible: r.bottom > 0 && r.top < win.innerHeight,
      seleccionado: marcado ? marcado.getAttribute('data-gemini-id') : null,
      contorno: marcado ? marcado.style.outline : '',
    };
  }, { sel: VISTA, id });

  /** Espera a que el elemento quede resaltado, a la vista y con el scroll quieto. */
  const esperarElemento = async (id, ms = 8000) => {
    const hasta = Date.now() + ms;
    let ultimo = null, previo = null;
    while (Date.now() < hasta) {
      ultimo = await estado(id);
      if (ultimo && ultimo.seleccionado === id && ultimo.visible) {
        if (previo && Math.abs(previo.scrollY - ultimo.scrollY) <= 1) return ultimo;
        previo = ultimo;
      } else {
        previo = null;
      }
      await dormir(150);
    }
    return ultimo;
  };

  const irA = (y) => page.evaluate(({ sel, y }) => {
    const f = document.querySelector(sel);
    f.contentWindow.scrollTo(0, typeof y === 'number' ? y : f.contentDocument.documentElement.scrollHeight);
  }, { sel: VISTA, y });

  await page.goto(`${BASE}/editor/${ARCHIVO}?purchaseId=${servidor.planId}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => {
    const f = document.querySelector('iframe[title="Vista previa de la invitación"]');
    return !!(f && f.contentDocument && f.contentDocument.querySelector('[data-gemini-id="portada__nombre__h1-1"]'))
      && !!document.querySelector('[data-elemento="ubicacion__texto__p-2"]');
  }, { timeout: 60000 });
  await dormir(800);

  console.log('\nElegir una tarjeta del panel lleva la vista previa hasta su elemento:');
  await irA(0);
  await dormir(200);
  // Se recorre el panel hasta abajo, como hace la persona antes de elegir.
  await page.evaluate((sel) => { const p = document.querySelector(sel); if (p) p.scrollTop = p.scrollHeight; }, PANEL);
  await dormir(200);
  await page.evaluate(() => document.querySelector('[data-elemento="ubicacion__texto__p-2"] button').click());
  const ubicacion = await esperarElemento('ubicacion__texto__p-2');
  check(!!ubicacion && ubicacion.seleccionado === 'ubicacion__texto__p-2' && /dashed/.test(ubicacion.contorno), 'el elemento queda resaltado con su contorno');
  check(!!ubicacion && ubicacion.visible && ubicacion.top > 0 && ubicacion.bottom < ubicacion.vista, `la vista previa se movió hasta él y lo muestra completo (${ubicacion ? `arriba ${ubicacion.top}, abajo ${ubicacion.bottom} de ${ubicacion.vista}` : 'sin datos'})`);
  check(!!ubicacion && ubicacion.scrollY > 1000, `…y se desplazó desde el inicio de la invitación (posición ${ubicacion ? ubicacion.scrollY : '?'})`);

  console.log('\nVolver a elegir el mismo elemento también vuelve a llevarla:');
  await irA(0);
  await dormir(250);
  const arriba = await page.evaluate((sel) => Math.round(document.querySelector(sel).contentWindow.scrollY), VISTA);
  check(arriba === 0, `se sube la vista previa al inicio (posición ${arriba})`);
  await page.evaluate(() => document.querySelector('[data-elemento="ubicacion__texto__p-2"] button').click());
  const ubicacionOtraVez = await esperarElemento('ubicacion__texto__p-2');
  check(!!ubicacionOtraVez && ubicacionOtraVez.visible && ubicacionOtraVez.scrollY > 1000, `al tocar otra vez la misma tarjeta, la vista previa regresa al elemento (posición ${ubicacionOtraVez ? ubicacionOtraVez.scrollY : '?'})`);
  const sigueAbierta = await page.evaluate(() => {
    const t = document.querySelector('[data-elemento="ubicacion__texto__p-2"]');
    return !!(t && t.querySelector('button[aria-expanded="true"]'));
  });
  check(sigueAbierta, 'la tarjeta sigue desplegada para editar el elemento');

  console.log('\nLa flecha que despliega una tarjeta también lleva la vista previa:');
  await irA(0);
  await dormir(250);
  await page.evaluate(() => document.querySelector('[data-elemento="padrinos__titulo__h2-1"] button[aria-label^="Desplegar"]').click());
  const padrinos = await esperarElemento('padrinos__titulo__h2-1');
  check(!!padrinos && padrinos.seleccionado === 'padrinos__titulo__h2-1' && padrinos.visible && padrinos.scrollY > 1000, `la vista previa se mueve hasta "Mis padrinos" (posición ${padrinos ? padrinos.scrollY : '?'}, arriba ${padrinos ? padrinos.top : '?'} de ${padrinos ? padrinos.vista : '?'})`);

  console.log('\nTocar el encabezado de una sección lleva la vista previa a esa sección:');
  await irA('fondo');
  await dormir(250);
  const alFondo = await page.evaluate((sel) => Math.round(document.querySelector(sel).contentWindow.scrollY), VISTA);
  const tituloPadres = await page.evaluate(() => {
    const s = [...document.querySelectorAll('.w-80 span.tracking-widest')].find((x) => x.textContent.trim() === 'Padres');
    if (!s) return false;
    s.click();
    return true;
  });
  check(tituloPadres, 'el encabezado "Padres" del panel se puede tocar');
  const padres = await esperarElemento('padres');
  check(!!padres && padres.seleccionado === 'padres' && /dashed/.test(padres.contorno), 'la sección queda resaltada');
  check(!!padres && padres.visible && padres.top >= 0 && padres.top <= 40 && padres.scrollY < alFondo, `la vista previa sube hasta el inicio de la sección (posición ${padres ? padres.scrollY : '?'} desde ${alFondo}, arriba ${padres ? padres.top : '?'})`);

  console.log('\nTocar un elemento en la vista previa lleva el panel hasta su tarjeta:');
  await page.evaluate((sel) => { const p = document.querySelector(sel); if (p) p.scrollTop = 0; }, PANEL);
  await page.evaluate(() => document.querySelector('button[aria-label="Activar modo edición de textos"]').click());
  await dormir(300);
  const marco = page.frames().find((f) => f !== page.mainFrame());
  await marco.evaluate(() => document.querySelector('[data-gemini-id="padres__titulo__h2-1"]').click());
  const tarjetaALaVista = await (async () => {
    for (let i = 0; i < 50; i++) {
      await dormir(150);
      const visible = await page.evaluate((sel) => {
        const t = document.querySelector('[data-elemento="padres__titulo__h2-1"]');
        const p = document.querySelector(sel);
        if (!t || !p) return false;
        const a = t.getBoundingClientRect(), b = p.getBoundingClientRect();
        return a.bottom > b.top && a.top < b.bottom;
      }, PANEL);
      if (visible) return true;
    }
    return false;
  })();
  check(tarjetaALaVista, 'el panel se desplaza hasta la tarjeta del elemento tocado en la vista previa');

  check(erroresJs.length === 0, `sin errores de JavaScript en el editor${erroresJs.length ? ' → ' + erroresJs[0] : ''}`);
}

try {
  await ejecutar();
} catch (error) {
  fallos++;
  console.error('\nLa prueba se interrumpió:', error?.stack || error);
} finally {
  await browser.close();
  await servidor.detener();
}
console.log(fallos ? `\n${fallos} FALLO${fallos === 1 ? '' : 'S'}` : '\nTODO OK');
process.exit(fallos ? 1 : 0);
