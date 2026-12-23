/**
 * ============================================================================
 * IMÁGENES DE LOS DISEÑOS DEL CATÁLOGO (fotos con un navegador sin pantalla)
 * ============================================================================
 * Con un navegador headless (puppeteer) se sacan, para cada diseño publicado:
 *   - la foto del héroe: la portada de la invitación tal como se ve en un
 *     celular (WebP en dos medidas), y
 *   - la imagen para compartir (og:image, JPEG 1200×630): la portada completa
 *     dentro de un teléfono, con el tipo de evento, el nombre del diseño y la
 *     marca.
 * Se guardan en <datos>/storage/hero y <datos>/storage/og, servidas por
 * /storage/hero y /storage/og con caché larga (sus direcciones llevan ?v=).
 *
 * La invitación se abre servida por el propio proceso (ruta interna /__og con
 * token de un solo uso): con file:// sus /img/… y sus fuentes no cargan.
 *
 * Si el navegador no está disponible o falla, queda registrado el motivo
 * (lastCaptureError) y la página sigue saliendo sin esas imágenes; se vuelve a
 * intentar a las 6 horas o al regenerarlas desde el administrador.
 *
 * Instalación: puppeteer está en dependencies (descarga su propio Chromium).
 * En entornos con Chromium propio:
 *   PUPPETEER_SKIP_DOWNLOAD=1 npm i && PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
 */
import { mkdir, writeFile, rename } from 'fs/promises';
import { existsSync, readFileSync, statSync } from 'fs';
import { join, dirname, basename } from 'path';
import { pathToFileURL, fileURLToPath } from 'url';
import { randomUUID } from 'crypto';
import { rutaDeDatos } from './ssr/raizDatos.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

const OG_DIR = rutaDeDatos('storage', 'og');
const OG_WIDTH = 1200;
const OG_HEIGHT = 630;

/** Ruta del screenshot de una plantilla a partir de su slug ("boda/x" → "boda-x.jpg"). */
export const ogScreenshotFile = (slug) => `${String(slug || '').replace(/[^a-zA-Z0-9-]+/g, '-')}.jpg`;
export const ogScreenshotPath = (slug) => join(OG_DIR, ogScreenshotFile(slug));

/** ¿Ya existe screenshot para este slug? */
export const hasOgScreenshot = (slug) => existsSync(ogScreenshotPath(slug));

let _puppeteerPromise = null;
async function loadPuppeteer() {
  if (_puppeteerPromise === null) {
    _puppeteerPromise = import('puppeteer').catch((e) => {
      console.warn('[SCREENSHOT] puppeteer no disponible:', e.message,
        '| instala con: npm i puppeteer (o define PUPPETEER_EXECUTABLE_PATH)');
      return null;
    });
  }
  return _puppeteerPromise;
}

// Último error de captura: el endpoint del admin lo devuelve para que la
// causa real (launch, timeout, disco) no quede solo en logs del contenedor.
let _lastCaptureError = '';
export const lastCaptureError = () => _lastCaptureError;

// Tokens de un solo uso para la ruta interna /__og (sirve la invitación por
// HTTP al puppeteer local sin exponer el histórico públicamente).
export const _ogTokens = new Set();

/**
 * Abre una invitación del histórico en el navegador local, servida por HTTP
 * desde el propio proceso (ruta interna /__og con token de un solo uso): así
 * sus /img/… y sus fuentes cargan igual que en producción. Con file:// esos
 * recursos NO resuelven y la captura sale vacía.
 */
async function abrirInvitacion(page, invitationHtmlPath, timeoutMs) {
  const token = randomUUID();
  _ogTokens.add(token);
  try {
    const puerto = process.env.PORT || 3001;
    const nombre = encodeURIComponent(basename(invitationHtmlPath));
    await page.goto(`http://127.0.0.1:${puerto}/__og/${nombre}?t=${token}`, { waitUntil: 'networkidle2', timeout: timeoutMs });
  } finally {
    _ogTokens.delete(token);
  }
}

/** Guarda un archivo sin dejarlo a medias: escribe al lado y lo renombra. */
async function guardar(ruta, datos) {
  await mkdir(dirname(ruta), { recursive: true });
  const temporal = `${ruta}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporal, datos);
  await rename(temporal, ruta);
}

const ARGS_NAVEGADOR = ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu'];

// ---------------------------------------------------------------------------
// Imágenes propias de un diseño del catálogo
// ---------------------------------------------------------------------------
// - Foto del héroe: la primera pantalla de la invitación en un celular
//   (390×760), en WebP a 3x (1170×2280) y a 2x (780×1520). Es la que se ve en
//   la página de producto y la que pueden indexar las búsquedas de imágenes.
// - Imagen para compartir (1200×630): la portada completa dentro de un
//   teléfono, con el tipo de evento, el nombre del diseño y la marca.
// La página las nombra con la fecha del archivo en la dirección (?v=), así
// que se pueden regenerar cuando cambie la demo sin que quede una versión vieja
// guardada en los navegadores.
const HERO_DIR = rutaDeDatos('storage', 'hero');
const PANTALLA = { ancho: 390, alto: 760 };

/** Las dos fotos del héroe de un diseño, a partir del nombre de su archivo. */
export const heroFiles = (filename) => {
  const base = String(filename || '').replace(/\.[^.]+$/, '');
  return { base, grande: join(HERO_DIR, `${base}-hero.webp`), chica: join(HERO_DIR, `${base}-hero-800.webp`) };
};
export const hasHero = (filename) => { const f = heroFiles(filename); return !!f.base && existsSync(f.grande) && existsSync(f.chica); };

/**
 * ¿El diseño ya tiene sus imágenes y son de la demo que hay hoy? Si la demo
 * se corrigió después de fotografiarla, hay que repetirlas.
 */
export function imagenesAlDia({ filename, slug, rutaHtml }) {
  if (!hasHero(filename) || !hasOgScreenshot(slug)) return false;
  try {
    return !rutaHtml || !existsSync(rutaHtml) || statSync(heroFiles(filename).grande).mtimeMs >= statSync(rutaHtml).mtimeMs;
  } catch { return false; }
}

// Un navegador a la vez. Si un intento falla se reintenta, cada vez más
// espaciado (1 minuto, 5, 30 y desde ahí cada 6 horas): un fallo suelto (el
// navegador no arrancó, el disco estaba ocupado un instante) no deja al diseño
// medio día sin fotos, y un fallo que persiste no se relanza en cada visita.
const _enCurso = new Map();
const _intentos = new Map();
const ESPERA_TRAS_FALLO = [60 * 1000, 5 * 60 * 1000, 30 * 60 * 1000, 6 * 60 * 60 * 1000];
let _cola = Promise.resolve();

/**
 * Genera las imágenes de un diseño si faltan o si la demo cambió, sin bloquear
 * la página: se sirve con lo que hay y las imágenes aparecen en la siguiente
 * visita. Devuelve la promesa de la generación para quien quiera esperarla
 * (el administrador); resuelve en null cuando no había nada que hacer.
 * @param {{filename:string, slug:string, rutaHtml?:string, url?:string, texto?:{evento?:string, nombre?:string, detalle?:string}}} o
 *   rutaHtml: la demo en el histórico; url: la demo ya servida por HTTP (pruebas).
 */
export function asegurarImagenesDeDiseno(o, { forzar = false } = {}) {
  const clave = o.filename || o.slug;
  if (!clave) return Promise.resolve(null);
  if (_enCurso.has(clave)) return _enCurso.get(clave);
  const previo = _intentos.get(clave);
  if (!forzar && (imagenesAlDia(o) || (previo && Date.now() - previo.t < ESPERA_TRAS_FALLO[Math.min(previo.n - 1, ESPERA_TRAS_FALLO.length - 1)]))) return Promise.resolve(null);
  // Sin la demo en el disco no hay nada que fotografiar (pruebas, datos de prueba).
  if (!o.url && !(o.rutaHtml && existsSync(o.rutaHtml))) return Promise.resolve(null);
  _intentos.set(clave, { t: Date.now(), n: (previo?.n || 0) + 1 });
  // Hechas las imágenes, el conteo vuelve a empezar.
  const trabajo = _cola.then(() => generarImagenesDeDiseno(o)).then((r) => { if (r) _intentos.delete(clave); return r; }).catch(() => null);
  _cola = trabajo;
  const promesa = trabajo.finally(() => { _enCurso.delete(clave); });
  _enCurso.set(clave, promesa);
  return promesa;
}

// Lo que se mueve se deja en su estado final y las barras de desplazamiento
// se quitan: la foto es de la portada quieta, no de la animación de entrada.
const CSS_QUIETO = '*,*::before,*::after{animation-duration:1ms!important;animation-delay:0s!important;transition:none!important;scroll-behavior:auto!important;caret-color:transparent!important}'
  + 'html,body{overflow:hidden!important;scrollbar-width:none!important}::-webkit-scrollbar{display:none!important;width:0!important;height:0!important}';

// Las fuentes de la marca y el logo van dentro de la imagen para compartir:
// la página que la pinta no depende de la red ni de las rutas del servidor.
let _recursos = null;
function recursos() {
  if (_recursos) return _recursos;
  const leer = (ruta) => { try { return readFileSync(join(__dirname, 'ssr', ruta)).toString('base64'); } catch { return ''; } };
  _recursos = {
    playfair: leer('fonts/playfair-display-latin-var.woff2'),
    inter: leer('fonts/inter-latin-var.woff2'),
    logo: leer('brand/logo-invitaciones-modernas-rosa.png')
  };
  return _recursos;
}

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** La página que se fotografía para la imagen de compartir (1200×630). */
function htmlCompartir(texto, portada, anchoTelefono = 302) {
  const r = recursos();
  const fuente = (familia, datos) => (datos ? `@font-face{font-family:"${familia}";src:url(data:font/woff2;base64,${datos}) format("woff2");font-weight:100 900;font-display:block}` : '');
  return `<!DOCTYPE html><html lang="es-MX"><head><meta charset="utf-8"><style>
${fuente('Portada', r.playfair)}${fuente('Texto', r.inter)}
html,body{margin:0;width:1200px;height:630px;overflow:hidden}
body{font-family:"Texto",Arial,sans-serif;background:#FAF6F1;color:#2D2D2D;position:relative}
.halo{position:absolute;border-radius:50%}
.a{width:640px;height:640px;right:-150px;top:-240px;background:radial-gradient(circle,#EBD3DA 0%,rgba(235,211,218,0) 68%)}
.b{width:580px;height:580px;left:-200px;bottom:-280px;background:radial-gradient(circle,#F0E5D9 0%,rgba(240,229,217,0) 68%)}
.marco{position:absolute;inset:0;display:flex;align-items:center;justify-content:space-between;padding:0 64px 0 76px}
.texto{flex:1;min-width:0;padding-right:44px;display:flex;flex-direction:column;align-items:flex-start}
.texto p{max-width:100%;margin:0}
.evento{white-space:nowrap;overflow:hidden;font-size:24px;font-weight:600;letter-spacing:.13em;text-transform:uppercase;color:#A1576A}
.nombre{font-family:"Portada",Georgia,serif;font-weight:700;font-size:150px;line-height:1.02;letter-spacing:-.015em;margin-top:10px!important}
.detalle{white-space:nowrap;overflow:hidden;font-size:36px;color:#5E5E5E;margin-top:14px!important}
.marca{display:flex;align-items:center;gap:18px;margin-top:34px}
.marca img{display:block;height:58px;width:auto}
.marca span{font-size:26px;font-weight:500;color:#5E5E5E}
.telefono{position:relative;flex:none;width:${anchoTelefono}px;height:570px;border-radius:46px;background:#1C1C1E;padding:10px;box-shadow:0 34px 60px -24px rgba(45,45,45,.5)}
.pantalla{width:100%;height:100%;border-radius:37px;overflow:hidden;background:#000}
.pantalla img{display:block;width:100%;height:100%;object-fit:cover;object-position:top center}
</style></head><body>
<div class="halo a"></div><div class="halo b"></div>
<div class="marco">
  <div class="texto">
    <p class="evento">${esc(texto.evento || 'Invitación digital')}</p>
    ${texto.nombre ? `<p class="nombre">${esc(texto.nombre)}</p>` : ''}
    ${texto.detalle ? `<p class="detalle">${esc(texto.detalle)}</p>` : ''}
    <div class="marca">${r.logo ? '<img alt="" src="data:image/png;base64,' + r.logo + '">' : ''}<span>invitacionesmodernas.com</span></div>
  </div>
  <div class="telefono"><div class="pantalla"><img alt="" src="data:image/webp;base64,${portada}"></div></div>
</div></body></html>`;
}

// Corre en la página de la imagen: reduce cada texto hasta que quepa en su
// lugar (el nombre del diseño admite dos renglones como máximo).
const AJUSTAR_TEXTOS = () => {
  const cabe = (el, altoMax) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().height <= altoMax;
  const reducir = (sel, desde, hasta, paso, altoMax) => {
    const el = document.querySelector(sel);
    if (!el) return;
    let t = desde;
    while (t > hasta && !cabe(el, altoMax)) { t -= paso; el.style.fontSize = `${t}px`; }
  };
  reducir('.nombre', 150, 40, 4, 320);
  reducir('.evento', 24, 13, 1, 60);
  reducir('.detalle', 36, 18, 2, 70);
};

/**
 * Genera las dos imágenes de un diseño y las guarda. Las hace un navegador sin
 * interfaz, así que necesita las fuentes y las fotos de la demo en línea.
 * @param {{filename:string, slug:string, rutaHtml?:string, url?:string, texto?:object}} o
 * @returns {Promise<{hero:string, chica:string, og:string}|null>} rutas, o null si falló
 */
export async function generarImagenesDeDiseno(o, { timeoutMs = 45000 } = {}) {
  _lastCaptureError = '';
  const archivos = heroFiles(o.filename);
  if (!archivos.base || !o.slug) { _lastCaptureError = 'el diseño no tiene archivo o dirección (slug)'; return null; }
  if (!o.url && !(o.rutaHtml && existsSync(o.rutaHtml))) {
    _lastCaptureError = `invitación no encontrada en disco: ${o.rutaHtml}`;
    console.warn('[SCREENSHOT]', _lastCaptureError);
    return null;
  }
  const puppeteer = await loadPuppeteer();
  if (!puppeteer) { _lastCaptureError = 'puppeteer no disponible (import falló)'; return null; }

  let browser = null;
  try {
    browser = await puppeteer.default.launch({ headless: true, args: ARGS_NAVEGADOR });

    // 1) La portada, como se ve en un celular.
    const page = await browser.newPage();
    await page.setViewport({ width: PANTALLA.ancho, height: PANTALLA.alto, deviceScaleFactor: 3 });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    if (o.url) await page.goto(o.url, { waitUntil: 'networkidle2', timeout: timeoutMs });
    else await abrirInvitacion(page, o.rutaHtml, timeoutMs);
    // Se deja terminar la entrada de la portada (fuentes, animaciones) antes de congelarla.
    await new Promise((r) => setTimeout(r, 2500));
    await page.addStyleTag({ content: CSS_QUIETO });
    // La portada completa: si la primera sección es más alta que la pantalla,
    // la ventana se estira hasta su altura para que no quede cortada.
    const alto = await page.evaluate(() => {
      const primera = document.querySelector('[data-gemini-id^="portada"]') || document.querySelector('section') || document.body.firstElementChild;
      return primera ? Math.ceil(primera.getBoundingClientRect().height) : 0;
    });
    const altoPortada = Math.min(1400, Math.max(PANTALLA.alto, alto || PANTALLA.alto));
    if (altoPortada !== PANTALLA.alto) {
      await page.setViewport({ width: PANTALLA.ancho, height: altoPortada, deviceScaleFactor: 3 });
      await new Promise((r) => setTimeout(r, 800));
    }
    await new Promise((r) => setTimeout(r, 300));
    const grande = await page.screenshot({ type: 'webp', quality: 88 });
    await guardar(archivos.grande, grande);
    // La medida chica sale de la misma portada ya quieta, en 2x.
    await page.setViewport({ width: PANTALLA.ancho, height: altoPortada, deviceScaleFactor: 2 });
    await new Promise((r) => setTimeout(r, 400));
    await guardar(archivos.chica, await page.screenshot({ type: 'webp', quality: 85 }));

    // 2) La imagen para compartir: el teléfono toma la proporción de la portada.
    const og = await browser.newPage();
    await og.setViewport({ width: OG_WIDTH, height: OG_HEIGHT, deviceScaleFactor: 1 });
    await og.setContent(htmlCompartir(o.texto || {}, grande.toString('base64'), Math.round(550 * PANTALLA.ancho / altoPortada) + 20), { waitUntil: 'load' });
    await og.evaluate(() => document.fonts.ready);
    await og.evaluate(AJUSTAR_TEXTOS);
    const salida = ogScreenshotPath(o.slug);
    await guardar(salida, await og.screenshot({ type: 'jpeg', quality: 88, clip: { x: 0, y: 0, width: OG_WIDTH, height: OG_HEIGHT } }));
    console.log(`[SCREENSHOT] ✅ imágenes del diseño listas: ${o.slug} (portada de ${altoPortada}px)`);
    return { hero: archivos.grande, chica: archivos.chica, og: salida, ancho: PANTALLA.ancho * 3, alto: altoPortada * 3 };
  } catch (error) {
    _lastCaptureError = error.message;
    console.warn('[SCREENSHOT] fallo generando las imágenes de', o.slug, '-', error.message);
    return null;
  } finally {
    // El navegador se cierra sin esperar: las imágenes ya están guardadas, y
    // quien espera esta promesa (la página, que anota que ya existen) no debe
    // tardar unos 300 ms más en enterarse mientras se cierra.
    if (browser) browser.close().catch(() => { /* ya cerrado o caído */ });
  }
}
