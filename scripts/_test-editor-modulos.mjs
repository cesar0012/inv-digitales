// Prueba en navegador real (Chromium) del editor con módulos como los de los
// diseños generados: cada sección es un módulo, sus textos llevan
// identificadores jerárquicos ("seccion__clave__etiqueta-n") y la foto de fondo
// vive en una capa hija (no en la sección). Cubre además el iterador (agregar y
// modificar módulo), con la llamada a la IA sustituida por una respuesta fija:
// lo que se prueba es el editor, no el modelo. Levanta sola un servidor de
// prueba con una copia temporal de la base de datos (ver
// _test-helpers/servidor-de-prueba.mjs). Requiere `npm run build` previo.
//
//   node scripts/_test-editor-modulos.mjs
import puppeteer from 'puppeteer';
import Database from 'better-sqlite3';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { iniciarServidorDePrueba } from './_test-helpers/servidor-de-prueba.mjs';

const ARCHIVO = 'modulos_test.html';
// Un segundo plan del mismo usuario, con MÁS iteraciones: el editor debe cobrar
// el plan de la dirección, no el que tenga créditos de sobra.
const PLAN_OTRO = 9002;

/** Imagen de un solo color (para medir el velo píxel a píxel). */
const colorSvg = (hex, ancho = 400, alto = 240) => `data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%22${ancho}%22 height=%22${alto}%22><rect width=%22100%25%22 height=%22100%25%22 fill=%22%23${hex}%22/></svg>`;
/** La capa hija con la foto de fondo, como la traen los diseños generados. */
const capaFoto = (hex) => `<i aria-hidden="true" style="position:absolute;inset:0;z-index:-1;background:url('${colorSvg(hex)}') center/cover no-repeat"></i>`;

const INVITACION = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Prueba de módulos</title>
<style>body{margin:0;font-family:sans-serif}section{position:relative;isolation:isolate;overflow:hidden;min-height:240px;padding:40px 24px;color:#ffffff}section>div{position:relative}</style></head><body>
<section data-gemini-id="portada-nombre" memory_type="background" memory_usage="protected">${capaFoto('808080')}<div><p data-gemini-id="portada-nombre__portada-intro__p-1" memory_type="text" memory_usage="custom" memory_key="portada-intro">Había una vez</p><h1 data-gemini-id="portada-nombre__portada-nombre__h1-2" memory_type="text" memory_usage="custom" memory_key="portada-nombre">Valentina Pérez</h1></div></section>
<section data-gemini-id="padres-padre" memory_type="background" memory_usage="protected">${capaFoto('b0b0b0')}<i aria-hidden="true" style="position:absolute;inset:0;z-index:-1;background:linear-gradient(rgba(20, 20, 40, 0.15), rgba(20, 20, 40, 0.15))"></i><div><h2 data-gemini-id="padres-padre__padres-titulo__h2-1" memory_type="text" memory_usage="custom" memory_key="padres-titulo">Con la bendición de mis padres</h2><img alt="Papá" src="${colorSvg('d16a8a', 120, 80)}" style="width:120px;height:80px;object-fit:cover"><a href="https://ejemplo.com/uno" style="display:block;margin-top:12px">Nuestro enlace</a></div></section>
<section data-gemini-id="ubicacion-mapa" memory_type="background" memory_usage="protected">${capaFoto('909090')}<div><h2 data-gemini-id="ubicacion-mapa__ubicacion-titulo__h2-1" memory_type="text" memory_usage="custom" memory_key="ubicacion-titulo">Parroquia de la Santa Cruz</h2><p data-gemini-id="ubicacion-mapa__ubicacion-lugar__p-2" memory_type="text" memory_usage="custom" memory_key="ubicacion-lugar">Calle Uno 123</p></div></section>
<section data-gemini-id="ubicacion-mapa-2" memory_type="background" memory_usage="protected">${capaFoto('a0a0a0')}<div><h2 data-gemini-id="ubicacion-mapa-2__ubicacion-titulo-i2__h2-1" memory_type="text" memory_usage="custom" memory_key="ubicacion-titulo">Salón de fiestas</h2></div></section>
<section data-gemini-id="itinerario-agenda" memory_type="background" memory_usage="protected">${capaFoto('707070')}<div><h2 data-gemini-id="itinerario-agenda__itinerario-titulo__h2-1" memory_type="text" memory_usage="custom" memory_key="itinerario-titulo">Así será la noche</h2></div></section>
<!-- Una copia como se guardaban antes (su texto repite el identificador del original). -->
<section data-gemini-id="itinerario-agenda-2" memory_type="background" memory_usage="protected">${capaFoto('606060')}<div><h2 data-gemini-id="itinerario-agenda__itinerario-titulo__h2-1" memory_type="text" memory_usage="custom" memory_key="itinerario-titulo-i2">El programa del día</h2></div></section>
</body></html>`;

// Lo que "genera" la IA al pedir un módulo nuevo.
const MODULO_NUEVO = '<section data-gemini-id="regalos-mesa" memory_type="background" memory_usage="protected" style="min-height:200px;padding:40px 24px;color:#333333"><div><h2 data-gemini-id="regalos-mesa__regalos-titulo__h2-1" memory_type="text" memory_usage="custom" memory_key="regalos-titulo">Mesa de regalos</h2><p data-gemini-id="regalos-mesa__regalos-texto__p-2" memory_type="text" memory_usage="custom" memory_key="regalos-texto">Lluvia de sobres</p></div></section>';
// Un módulo cuyos textos interiores no traen identificador: el editor se los pone.
const MODULO_SIN_IDS = '<section data-gemini-id="galeria-fotos" memory_type="background" memory_usage="protected" style="min-height:200px;padding:40px 24px;color:#333333"><div><h2 data-gemini-id="galeria-fotos__galeria-titulo__h2-1" memory_type="text" memory_usage="custom" memory_key="galeria-titulo">Photo gallery</h2>' + ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth'].map((p) => `<p>${p} moment</p>`).join('') + '</div></section>';

const servidor = await iniciarServidorDePrueba();
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'], protocolTimeout: 60000 });
let fallos = 0;
// Conexión a la copia de la base para cobrar las iteraciones simuladas.
let dbIa = null;
const check = (ok, nombre) => { if (!ok) fallos++; console.log(`  ${ok ? '✓' : '✗ FALLO'} ${nombre}`); };

async function ejecutar() {
  const BASE = servidor.baseUrl;
  const carpeta = join(servidor.dataDir, 'storage', 'users', servidor.usuarioId);
  // El servidor lee el archivo del disco cada vez que se abre: se escribe ahora.
  mkdirSync(carpeta, { recursive: true });
  writeFileSync(join(carpeta, ARCHIVO), INVITACION);
  const db = new Database(servidor.dbFile);
  db.pragma('busy_timeout = 3000');
  db.prepare("INSERT OR REPLACE INTO invitations (user_id, filename, slug, event_type, purchase_id, plan_slug) VALUES (?, ?, 'prueba-modulos-999999', 'XV años', ?, 'prueba')").run(servidor.usuarioId, ARCHIVO, servidor.planId);
  db.prepare('UPDATE user_plans SET iteration_credits = 3, iteration_used = 0 WHERE user_id = ? AND purchase_id = ?').run(servidor.usuarioId, servidor.planId);
  db.prepare("INSERT OR REPLACE INTO user_plans (user_id, purchase_id, plan_slug, plan_name, invites_included, invites_used, generation_credits, generation_used, iteration_credits, iteration_used) VALUES (?, ?, 'prueba-2', 'Plan secundario', 1, 0, 0, 0, 7, 0)").run(servidor.usuarioId, PLAN_OTRO);
  db.close();

  const page = await browser.newPage();
  const erroresJs = [];
  page.on('pageerror', (e) => erroresJs.push(String(e).slice(0, 200)));
  const avisos = [];
  page.on('dialog', (d) => { avisos.push(d.message()); if (d.type() === 'beforeunload') d.accept(); else d.dismiss(); });
  await page.setCookie({ name: 'auth_token', value: servidor.token, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' });
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('im_editor_onboarded', '1'); } catch {} });
  await page.setViewport({ width: 1366, height: 900 });

  const peticionesIa = [];
  // El servidor de verdad cobra la iteración en el plan; aquí se cobra igual,
  // para que al volver a abrir el contador siga siendo el real.
  dbIa = new Database(servidor.dbFile);
  dbIa.pragma('busy_timeout = 3000');
  const cobrarIteracion = dbIa.prepare('UPDATE user_plans SET iteration_used = iteration_used + 1 WHERE user_id = ? AND purchase_id = ?');
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    if (req.method() === 'POST' && req.url().includes('/api/iterate-module')) {
      const cuerpo = JSON.parse(req.postData() || '{}');
      peticionesIa.push(cuerpo);
      // Solo si el plan de la dirección es el que se cobró (como hace el servidor).
      if (String(cuerpo.purchaseId) === String(servidor.planId)) cobrarIteracion.run(servidor.usuarioId, servidor.planId);
      // Al modificar devuelve el mismo módulo con una marca: dice cuál se reemplazó.
      // En inglés responde con textos sin identificador, como puede traerlos la IA.
      const html = cuerpo.mode === 'modify'
        ? String(cuerpo.moduleHtml || '').replace(/^(\s*<section\b)/i, '$1 data-cambiado="si"')
        : cuerpo.editorConfig?.language === 'en' ? MODULO_SIN_IDS : MODULO_NUEVO;
      req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ html }) });
      return;
    }
    req.continue();
  });

  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
  const esperar = async (leer, ms = 15000) => {
    const hasta = Date.now() + ms;
    while (Date.now() < hasta) {
      const v = await leer().catch(() => null);
      if (v) return v;
      await dormir(250);
    }
    return null;
  };
  const marco = () => page.frames().find((f) => f !== page.mainFrame()) || null;

  /** Estado de una sección dentro de la invitación (la vista previa). */
  const seccion = (id) => page.evaluate((id) => {
    const f = document.querySelector('iframe[title="Vista previa de la invitación"]');
    const doc = f && f.contentDocument;
    const s = doc && doc.querySelector(`section[data-gemini-id="${id}"]`);
    if (!s || !f.contentWindow) return null;
    const cs = f.contentWindow.getComputedStyle(s);
    return {
      oculto: s.getAttribute('data-gemini-hidden') || '',
      display: cs.display,
      visibilidad: cs.visibility,
      // El fondo y el velo PROPIOS de la sección (no los de la capa).
      fondo: s.style.backgroundImage || '',
      sombra: s.style.boxShadow || '',
      cambiado: s.getAttribute('data-cambiado') || '',
      texto: (s.textContent || '').replace(/\s+/g, ' ').trim(),
      capas: [...s.querySelectorAll(':scope > i')].map((i) => ({
        foto: i.getAttribute('data-im-foto') || '',
        velo: i.getAttribute('data-im-velo') || '',
        bg: i.style.backgroundImage || '',
      })),
      ids: [...s.querySelectorAll('[data-gemini-id]')].map((n) => n.getAttribute('data-gemini-id')),
      orden: [...doc.querySelectorAll('body > section[data-gemini-id]')].map((n) => n.getAttribute('data-gemini-id')),
    };
  }, id);
  const ordenDeSecciones = async () => ((await seccion('portada-nombre')) || {}).orden || [];
  /** Un grupo de la barra lateral y las tarjetas que trae. */
  const grupos = () => page.evaluate(() => [...document.querySelectorAll('.w-80 span.uppercase.tracking-widest')]
    .map((s) => ({ s, tarjeta: s.parentElement.parentElement }))
    // Solo los grupos de módulos (traen su ojo); "Tipografía" usa el mismo estilo de título.
    .filter(({ tarjeta }) => tarjeta.querySelector('button[title="Ocultar sección"], button[title="Mostrar sección"]'))
    .map(({ s, tarjeta }) => ({
      nombre: s.textContent.trim(),
      elementos: [...tarjeta.querySelectorAll('[data-elemento]')].map((c) => c.getAttribute('data-elemento')),
    })));
  const contador = () => page.evaluate(() => {
    const n = [...document.querySelectorAll('.w-80 div')].find((d) => d.textContent.trim().startsWith('Iteraciones disponibles:'));
    return n ? Number(n.querySelector('span').textContent.trim()) : null;
  });
  /**
   * Color medio de una sección, tal como se ve en pantalla: se captura la
   * pantalla entera y se recorta el rectángulo de la sección (la captura de un
   * elemento dentro de la vista previa no respeta el desplazamiento de esta).
   */
  const colorMedio = async (id) => {
    const f = marco();
    const sel = `section[data-gemini-id="${id}"]`;
    const el = f && await f.$(sel);
    if (!el) return null;
    await f.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center', behavior: 'instant' }), sel);
    await dormir(500);
    const caja = await el.boundingBox().catch(() => null);
    const vp = page.viewport();
    if (!caja || caja.x < 0 || caja.y < 0 || caja.y + caja.height > vp.height) return null;
    const buf = await page.screenshot({ type: 'png' }).catch(() => null);
    if (!buf) return null;
    return page.evaluate(async ({ b64, caja }) => {
      const img = new Image();
      const lista = new Promise((ok) => { img.onload = ok; img.onerror = ok; img.src = 'data:image/png;base64,' + b64; });
      await lista;
      if (!img.width || !img.height) return null;
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const x = c.getContext('2d'); x.drawImage(img, 0, 0);
      const x0 = Math.round(caja.x), y0 = Math.round(caja.y), w = Math.round(caja.width), h = Math.round(caja.height);
      const d = x.getImageData(x0, y0, w, h).data;
      let r = 0, g = 0, b = 0, n = 0;
      for (let i = 0; i < d.length; i += 64) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
      return { r: r / n, g: g / n, b: b / n };
    }, { b64: buf.toString('base64'), caja });
  };
  /** Despliega la tarjeta de un elemento. */
  const desplegar = (id) => page.evaluate((id) => {
    const b = document.querySelector(`[data-elemento="${id}"] button[aria-label^="Desplegar"]`);
    if (!b) return false;
    b.click();
    return true;
  }, id);
  // Toca una opción (por el nombre del control y la palabra).
  const elegir = (grupo, texto) => page.evaluate(({ grupo, texto }) => {
    const g = [...document.querySelectorAll('[role="group"][aria-label="' + grupo + '"]')].find((el) => el.offsetParent !== null);
    if (!g) return 'no existe el control "' + grupo + '"';
    const b = [...g.querySelectorAll('button')].find((x) => x.textContent.trim() === texto);
    if (!b) return 'no existe la opción "' + texto + '"';
    if (b.disabled) return 'la opción "' + texto + '" está desactivada';
    b.click();
    return 'ok';
  }, { grupo, texto });
  const activa = (grupo) => page.evaluate((grupo) => {
    const g = [...document.querySelectorAll('[role="group"][aria-label="' + grupo + '"]')].find((el) => el.offsetParent !== null);
    return g ? [...g.querySelectorAll('button')].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent.trim()) : null;
  }, grupo);
  /** Escribe en un campo como si lo hiciera la persona (el editor reacciona). */
  const escribir = (sel, valor) => page.evaluate(({ sel, valor }) => {
    const el = document.querySelector(sel);
    if (!el) return false;
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, valor);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }, { sel, valor });
  const tocarBoton = (texto) => page.evaluate((texto) => {
    const b = [...document.querySelectorAll('.w-80 button')].find((x) => x.textContent.trim() === texto);
    if (!b) return 'no existe el botón "' + texto + '"';
    if (b.disabled) return 'el botón "' + texto + '" está desactivado';
    b.click();
    return 'ok';
  }, texto);

  const abrirEditor = async () => {
    await page.goto(`${BASE}/editor/${ARCHIVO}?purchaseId=${servidor.planId}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await esperar(() => page.$('[data-elemento="padres-padre"]').then((h) => !!h && true), 60000);
    await esperar(async () => ((await seccion('padres-padre')) || {}).capas?.length > 0, 30000);
    await dormir(600);
  };

  console.log('Abriendo el editor con una invitación de módulos (foto de fondo en capa hija)…');
  await abrirEditor();
  const inicio = await seccion('padres-padre');
  check(!!inicio && inicio.capas.length === 2 && /url\(/.test(inicio.capas[0].bg) && /linear-gradient/.test(inicio.capas[1].bg), 'la vista previa muestra la sección con su foto en una capa hija y un tinte en otra');

  console.log('\nLa lista de módulos (un grupo por sección, con todo lo suyo dentro):');
  {
    const g = await grupos();
    check(JSON.stringify(g.map((x) => x.nombre)) === JSON.stringify(['Portada-Nombre', 'Padres-Padre', 'Ubicacion-Mapa', 'Ubicacion-Mapa-2', 'Itinerario-Agenda', 'Itinerario-Agenda-2']), `un grupo por sección, en orden: ${g.map((x) => x.nombre).join(' · ')}`);
    const padres = g.find((x) => x.nombre === 'Padres-Padre');
    check(!!padres && padres.elementos.includes('padres-padre') && padres.elementos.includes('padres-padre__padres-titulo__h2-1'), 'la sección (su fondo) y sus textos van en el mismo grupo');
    check(!!padres && padres.elementos.filter((id) => /^edit-(el|bg)/.test(id)).length >= 3, `la capa de la foto, la foto y el enlace de la sección van en su grupo (antes caían en "Otros Elementos"): ${padres ? padres.elementos.join(', ') : ''}`);
    const ubic2 = g.find((x) => x.nombre === 'Ubicacion-Mapa-2');
    check(!!ubic2 && ubic2.elementos[0] === 'ubicacion-mapa-2', 'la segunda ubicación (copia) es un módulo aparte');
  }

  console.log('\nUna copia guardada antes (su texto repetía el identificador del original):');
  {
    const tarjetas = await page.evaluate(() => ['itinerario-agenda__itinerario-titulo__h2-1', 'itinerario-agenda-2__itinerario-titulo__h2-1'].map((id) => document.querySelectorAll(`[data-elemento="${id}"]`).length));
    check(JSON.stringify(tarjetas) === JSON.stringify([1, 1]), `al abrir, el texto de la copia recibe su propio identificador (una tarjeta por texto): ${tarjetas.join(' y ')}`);
    // Se edita el título de la COPIA: solo él debe cambiar.
    const puso = await page.evaluate(async () => {
      const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
      const tarjeta = document.querySelector('[data-elemento="itinerario-agenda-2__itinerario-titulo__h2-1"]');
      if (!tarjeta) return false;
      tarjeta.querySelector('button[aria-label^="Desplegar"]').click();
      await pausa(400);
      const area = tarjeta.querySelector('textarea');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(area, 'La noche paso a paso');
      area.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    });
    await esperar(async () => { const x = await seccion('itinerario-agenda-2'); return x && x.texto.includes('La noche paso a paso'); }, 8000);
    const [original, copia] = [await seccion('itinerario-agenda'), await seccion('itinerario-agenda-2')];
    check(puso && copia.texto.includes('La noche paso a paso'), 'el texto de la copia cambia');
    check(original.texto.includes('Así será la noche') && !original.texto.includes('La noche paso a paso'), 'y el de la sección original NO (antes cambiaba el de la primera)');
    const repetidos = await page.evaluate(() => {
      const f = document.querySelector('iframe[title="Vista previa de la invitación"]');
      const ids = [...f.contentDocument.querySelectorAll('[data-gemini-id]')].map((e) => e.getAttribute('data-gemini-id'));
      return ids.filter((x, i) => ids.indexOf(x) !== i);
    });
    check(repetidos.length === 0, `ningún identificador repetido en la invitación${repetidos.length ? ' → ' + repetidos.join(', ') : ''}`);
  }

  console.log('\nEl ojo de un módulo oculta la sección entera:');
  {
    const alternar = (nombre) => page.evaluate((nombre) => {
      const s = [...document.querySelectorAll('.w-80 span.uppercase.tracking-widest')].find((x) => x.textContent.trim() === nombre);
      const b = s && s.parentElement.querySelector('button[title="Ocultar sección"], button[title="Mostrar sección"]');
      if (!b) return false;
      b.click();
      return true;
    }, nombre);
    check(await alternar('Ubicacion-Mapa-2'), 'el grupo trae su ojo');
    const oculta = await esperar(async () => ((await seccion('ubicacion-mapa-2')) || {}).oculto === 'true' && (await seccion('ubicacion-mapa-2')), 8000);
    const otra = await seccion('ubicacion-mapa');
    check(!!oculta && oculta.display === 'none', `al tocarlo, la segunda ubicación deja de verse (${oculta ? oculta.display : 'no cambió'})`);
    check(!!otra && otra.oculto === '' && otra.display !== 'none', 'la PRIMERA ubicación (casi el mismo nombre) sigue a la vista');
    check(await alternar('Ubicacion-Mapa-2'), 'el ojo vuelve a mostrar');
    const visible = await seccion('ubicacion-mapa-2');
    check(visible.oculto === '' && visible.display !== 'none', 'y la sección regresa');
  }

  console.log('\nEl velo y el cambio de foto van en la capa (donde está la foto):');
  {
    await desplegar('padres-padre');
    await dormir(500);
    const base = await colorMedio('padres-padre');
    check(!!base && base.r > 100 && base.r < 220, `referencia: la sección se ve gris claro (${base ? Math.round(base.r) : 'sin medir'})`);
    check((await elegir('Foto de fondo', 'Muy oscura')) === 'ok', 'la tarjeta de la sección ofrece "Foto de fondo"');
    await esperar(async () => ((await seccion('padres-padre')) || {}).capas?.[0]?.velo, 8000);
    let s = await seccion('padres-padre');
    let oscuro = await colorMedio('padres-padre');
    check(s.capas[0].velo === 'rgba(0, 0, 0, 0.6)' && /^linear-gradient\(rgba\(0, 0, 0, 0\.6\), rgba\(0, 0, 0, 0\.6\)\), url\(/.test(s.capas[0].bg), 'la capa recibe el velo (queda anotado en ella y se dibuja sobre la foto)');
    check(s.fondo === '' && s.sombra === '', 'la sección en sí no cambia: su fondo y su sombra siguen vacíos');
    check(!!base && !!oscuro && oscuro.r < base.r * 0.55, `…"Muy oscura" se VE: la sección pasa de gris ${base ? Math.round(base.r) : '?'} a ${oscuro ? Math.round(oscuro.r) : '?'} (antes el velo quedaba por detrás de la foto y no hacía nada)`);
    check(JSON.stringify(await activa('Foto de fondo')) === JSON.stringify(['Muy oscura']), 'y queda marcada "Muy oscura"');

    check((await elegir('Foto de fondo', 'Como en el diseño')) === 'ok', 'vuelve "Como en el diseño"');
    await esperar(async () => { const x = await seccion('padres-padre'); return x && !x.capas[0].velo; }, 8000);
    s = await seccion('padres-padre');
    const normal = await colorMedio('padres-padre');
    check(!s.capas[0].velo && /^url\(/.test(s.capas[0].bg), 'el velo se quita de la capa');
    check(!!base && !!normal && Math.abs(normal.r - base.r) < 4, `y la sección vuelve al color del diseño (${normal ? Math.round(normal.r) : '?'})`);

    check((await elegir('Foto de fondo', 'Más clara')) === 'ok', '"Más clara"');
    await esperar(async () => ((await seccion('padres-padre')) || {}).capas?.[0]?.velo === 'rgba(255, 255, 255, 0.5)', 8000);
    const claro = await colorMedio('padres-padre');
    // El tinte propio del diseño va encima del velo: aclara menos de lo que oscurece.
    check(!!base && !!claro && claro.r > base.r + 15, `…"Más clara" también se ve (${claro ? Math.round(claro.r) : '?'})`);

    check((await elegir('Foto de fondo', 'Más oscura')) === 'ok', '"Más oscura" (se deja puesta para comprobar lo que se guarda)');
    await esperar(async () => ((await seccion('padres-padre')) || {}).capas?.[0]?.velo === 'rgba(0, 0, 0, 0.35)', 8000);

    // La foto nueva, por el campo del enlace de la imagen de fondo.
    const campo = '[data-elemento="padres-padre"] input[type="text"]';
    check(await escribir(campo, colorSvg('3366cc')), 'se escribe una foto nueva en "Enlace de la imagen de fondo"');
    await esperar(async () => /3366cc/.test(((await seccion('padres-padre')) || {}).capas?.[0]?.foto || ''), 8000);
    await dormir(800);
    s = await seccion('padres-padre');
    const azul = await colorMedio('padres-padre');
    check(/3366cc/.test(s.capas[0].foto) && /3366cc/.test(s.capas[0].bg), 'la capa muestra la foto nueva');
    check(s.fondo === '', 'la sección no recibe un fondo propio (allí quedaría tapado por la capa y no se vería)');
    check(s.capas[0].velo === 'rgba(0, 0, 0, 0.35)' && /linear-gradient/.test(s.capas[0].bg), 'el velo sigue puesto sobre la foto nueva');
    check(/linear-gradient\(rgba\(20, 20, 40, 0\.15\)/.test(s.capas[1].bg) && !s.capas[1].foto, 'la otra capa (el tinte del diseño) no se toca');
    check(!!azul && azul.b > azul.r + 30, `y se ve el cambio de color (${azul ? `r ${Math.round(azul.r)}, b ${Math.round(azul.b)}` : 'sin medir'})`);
  }

  console.log('\nEl plan de la dirección manda:');
  {
    const n = await contador();
    check(n === 3, `"Iteraciones disponibles" dice lo del plan de la dirección (3), no lo del otro plan (7): ${n}`);
  }

  console.log('\nAgregar un módulo con el iterador:');
  {
    const opciones = await page.evaluate(() => {
      const s = [...document.querySelectorAll('.w-80 select')].find((x) => [...x.options].some((o) => o.value === 'Al principio'));
      return s ? [...s.options].map((o) => `${o.value}=${o.textContent.trim()}`) : null;
    });
    check(JSON.stringify(opciones) === JSON.stringify(['Al principio=Al principio', 'portada-nombre=Portada-Nombre', 'padres-padre=Padres-Padre', 'ubicacion-mapa=Ubicacion-Mapa', 'ubicacion-mapa-2=Ubicacion-Mapa-2', 'itinerario-agenda=Itinerario-Agenda', 'itinerario-agenda-2=Itinerario-Agenda-2', 'Al final=Al final']), `"Insertar después de" lista cada sección: ${opciones ? opciones.join(' · ') : 'no existe'}`);
    check(await page.evaluate(() => {
      const s = [...document.querySelectorAll('.w-80 select')].find((x) => [...x.options].some((o) => o.value === 'Al principio'));
      if (!s) return false;
      s.value = 'padres-padre';
      s.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }), 'se elige "después de Padres-Padre"');
    check(await escribir('.w-80 textarea[placeholder^="Ej. Una sección"]', 'Una sección para la mesa de regalos.'), 'se describe el módulo');
    const r = await tocarBoton('Generar Módulo');
    check(r === 'ok', `"Generar Módulo": ${r}`);
    const nueva = await esperar(async () => ((await seccion('regalos-mesa')) || {}).orden?.length === 7 && seccion('regalos-mesa'), 20000);
    check(!!nueva && JSON.stringify(nueva.orden) === JSON.stringify(['portada-nombre', 'padres-padre', 'regalos-mesa', 'ubicacion-mapa', 'ubicacion-mapa-2', 'itinerario-agenda', 'itinerario-agenda-2']), `el módulo entra justo después de Padres-Padre: ${nueva ? nueva.orden.join(' → ') : 'no apareció'}`);
    const p = peticionesIa[0];
    check(!!p && p.mode === 'add' && p.purchaseId === servidor.planId, `se cobra el plan de la dirección ( purchaseId ${p ? p.purchaseId : '?'} ) y no el otro`);
    check(!!p && Array.isArray(p.styleContext?.ids) && p.styleContext.ids.includes('portada-nombre__portada-intro__p-1'), 'a la IA le llega la lista completa de identificadores en uso (con los jerárquicos)');
    check(!!p && p.editorConfig?.language === 'es', 'y el idioma de la invitación (español): el módulo sale en el mismo idioma');
    check((await contador()) === 2, `el contador baja en el momento: 3 → ${await contador()}`);
    const g = await grupos();
    const nuevo = g.find((x) => x.nombre === 'Regalos-Mesa');
    check(!!nuevo && nuevo.elementos.includes('regalos-mesa__regalos-titulo__h2-1') && nuevo.elementos.includes('regalos-mesa__regalos-texto__p-2'), 'el módulo nuevo aparece en la lista con sus textos');
  }

  console.log('\nModificar un módulo con el iterador:');
  {
    const idsAntes = {
      primera: ((await seccion('ubicacion-mapa')) || {}).ids,
      segunda: ((await seccion('ubicacion-mapa-2')) || {}).ids,
    };
    check(await tocarBoton('Modificar Módulo') === 'ok', 'pestaña "Modificar Módulo"');
    check(await tocarBoton('Seleccionar módulo en la invitación') === 'ok', 'se pide elegir el módulo en la invitación');
    await dormir(400);
    const f = marco();
    const h2 = await f.$('section[data-gemini-id="ubicacion-mapa"] h2[data-gemini-id="ubicacion-mapa__ubicacion-titulo__h2-1"]');
    check(!!h2, 'la invitación muestra el título de la primera ubicación');
    if (h2) await h2.click();
    const elegido = await esperar(() => page.evaluate(() => {
      const b = [...document.querySelectorAll('.w-80 button')].find((x) => x.textContent.trim().startsWith('Seleccionado:'));
      return b ? b.textContent.trim() : null;
    }), 8000);
    check(elegido === 'Seleccionado: ubicacion-mapa', `al tocar la PRIMERA ubicación se elige esa: ${elegido || 'no se eligió'}`);
    check(await page.evaluate(() => [...document.querySelectorAll('.w-80 button')].some((b) => b.textContent.trim() === 'Cambiar selección')), 'el panel dice cuál quedó y ofrece "Cambiar selección" (antes seguía pidiendo elegir y no se sabía cuál se iba a modificar)');
    check(await escribir('.w-80 textarea[placeholder^="Ej. Cambia la paleta"]', 'Cambia el fondo a azul.') && (await tocarBoton('Aplicar Cambios')) === 'ok', 'se pide el cambio');
    const mod = await esperar(async () => ((await seccion('ubicacion-mapa')) || {}).cambiado === 'si' && seccion('ubicacion-mapa'), 20000);
    const sinTocar = await seccion('ubicacion-mapa-2');
    check(!!mod && JSON.stringify(mod.ids) === JSON.stringify(idsAntes.primera), `la sección corregida conserva sus identificadores: ${mod ? mod.ids.join(', ') : 'no cambió'}`);
    check(!!mod && mod.ids.includes('ubicacion-mapa__ubicacion-lugar__p-2') && !mod.ids.some((id) => !idsAntes.primera.includes(id)), 'ningún texto quedó renombrado con "-2" (antes el módulo corregido volvía con todos sus identificadores cambiados)');
    check(!!sinTocar && sinTocar.cambiado === '' && JSON.stringify(sinTocar.ids) === JSON.stringify(idsAntes.segunda), 'la segunda ubicación no se toca');
    const p = peticionesIa[peticionesIa.length - 1];
    check(!!p && p.mode === 'modify' && /^<section data-gemini-id="ubicacion-mapa"/.test(String(p.moduleHtml || '').trim()), 'a la IA le llega el módulo elegido (la primera ubicación, no la otra)');
    check(!!p && p.editorConfig?.language === 'es', 'y el idioma de la invitación (español) también al modificar');
    check((await contador()) === 1, `el contador baja: 2 → ${await contador()}`);

    // Ahora la copia ("ubicacion-mapa-2").
    check(await tocarBoton('Seleccionar módulo en la invitación') === 'ok', 'se vuelve a elegir');
    await dormir(400);
    const fr = marco();
    const h2b = await fr.$('section[data-gemini-id="ubicacion-mapa-2"] h2');
    if (h2b) await h2b.click();
    const elegido2 = await esperar(() => page.evaluate(() => {
      const b = [...document.querySelectorAll('.w-80 button')].find((x) => x.textContent.trim().startsWith('Seleccionado:'));
      return b ? b.textContent.trim() : null;
    }), 8000);
    check(elegido2 === 'Seleccionado: ubicacion-mapa-2', `al tocar la SEGUNDA ubicación se elige esa: ${elegido2 || 'no se eligió'}`);
    check(await escribir('.w-80 textarea[placeholder^="Ej. Cambia la paleta"]', 'Cambia el fondo a verde.') && (await tocarBoton('Aplicar Cambios')) === 'ok', 'se pide el cambio');
    const mod2 = await esperar(async () => ((await seccion('ubicacion-mapa-2')) || {}).cambiado === 'si' && seccion('ubicacion-mapa-2'), 20000);
    const primera = await seccion('ubicacion-mapa');
    check(!!mod2 && JSON.stringify(mod2.ids) === JSON.stringify(idsAntes.segunda), `la copia conserva sus identificadores: ${mod2 ? mod2.ids.join(', ') : 'no cambió'}`);
    check(!!primera && primera.cambiado === 'si' && JSON.stringify(primera.ids) === JSON.stringify(idsAntes.primera), 'la primera sigue como quedó (con sus identificadores)');
    const n = await contador();
    const sinCredito = await page.evaluate(() => [...document.querySelectorAll('.w-80 button')].some((b) => b.textContent.trim() === 'Sin iteraciones disponibles' && b.disabled));
    check(n === 0 && sinCredito, `al gastar la última, el botón dice "Sin iteraciones disponibles": ${n}`);
  }

  console.log('\nLo que se guarda:');
  {
    const antes = peticionesIa.length;
    const respuesta = page.waitForResponse((r) => r.url().includes('/api/invitations/') && r.request().method() === 'PUT', { timeout: 30000 });
    await page.evaluate(() => document.querySelector('button[aria-label="Guardar cambios"]')?.click());
    const resp = await respuesta.catch(() => null);
    check(!!resp && resp.ok(), '"Guardar" actualiza la invitación propia');
    await dormir(800);
    const ruta = join(carpeta, ARCHIVO);
    const guardado = existsSync(ruta) ? readFileSync(ruta, 'utf-8') : '';
    check(/data-im-velo="rgba\(0, 0, 0, 0\.35\)"/.test(guardado), 'el velo queda anotado en la capa del archivo guardado');
    check(/data-im-foto="[^"]*3366cc/.test(guardado), 'la foto nueva queda en la capa del archivo guardado');
    check(/data-gemini-id="regalos-mesa"/.test(guardado) && (guardado.match(/data-cambiado="si"/g) || []).length === 2, 'el módulo agregado y los dos modificados quedan guardados');
    check(!/data-gemini-id="ubicacion-mapa-2__ubicacion-titulo-i2__h2-1-2"|data-gemini-id="ubicacion-mapa__ubicacion-lugar__p-2-2"/.test(guardado), 'sin identificadores renombrados en el archivo');
    check(peticionesIa.length === antes, 'guardar no consume iteraciones');
  }

  console.log('\nAl volver a abrir la invitación guardada:');
  {
    await abrirEditor();
    await desplegar('padres-padre');
    await dormir(500);
    const s = await seccion('padres-padre');
    const c = await colorMedio('padres-padre');
    check(!!s && s.capas[0].velo === 'rgba(0, 0, 0, 0.35)' && /3366cc/.test(s.capas[0].bg), 'la sección trae su foto y su velo en la capa');
    check(JSON.stringify(await activa('Foto de fondo')) === JSON.stringify(['Más oscura']), 'el panel vuelve a marcar "Más oscura"');
    check(!!c && c.b > c.r + 15, `y se ve como se dejó (${c ? `r ${Math.round(c.r)}, b ${Math.round(c.b)}` : 'sin medir'})`);
    const g = await grupos();
    check(g.some((x) => x.nombre === 'Regalos-Mesa') && JSON.stringify(await ordenDeSecciones()) === JSON.stringify(['portada-nombre', 'padres-padre', 'regalos-mesa', 'ubicacion-mapa', 'ubicacion-mapa-2', 'itinerario-agenda', 'itinerario-agenda-2']), 'el módulo agregado sigue en su lugar');
    check((await contador()) === 0, 'las iteraciones gastadas siguen gastadas (0)');
  }

  console.log('\nUna invitación escrita en inglés:');
  {
    // El mismo diseño, declarado en inglés: el módulo nuevo tiene que pedirse en inglés
    // (antes salía en español dentro de la invitación en inglés).
    // Y como una invitación real: textos de antes con "edit-txt-N" y dos textos que
    // comparten identificador (cada uno con su clave), como lo dejaba un módulo adaptado por la IA.
    const previos = Array.from({ length: 20 }, (_, i) => `<span data-gemini-id="edit-txt-${i + 1}">t${i + 1}</span>`).join('');
    const DUPLICADO = '<section data-gemini-id="detalles-vestimenta" memory_type="background" memory_usage="protected"><div><p data-gemini-id="detalles-vestimenta__detalles-rotulo" memory_type="text" memory_usage="custom" memory_key="detalles-rotulo">Attire and Gifts</p><p data-gemini-id="detalles-vestimenta__detalles-rotulo" memory_type="text" memory_usage="custom" memory_key="detalles-rotulo-2">Dress code</p></div></section>';
    const archivoEn = 'modulos_test_en.html';
    writeFileSync(join(carpeta, archivoEn), INVITACION
      .replace('<html lang="es">', '<html lang="en">')
      .replace('<div><p data-gemini-id="portada-nombre__portada-intro__p-1"', `<div>${previos}<p data-gemini-id="portada-nombre__portada-intro__p-1"`)
      .replace('</body>', `${DUPLICADO}</body>`));
    const dbEn = new Database(servidor.dbFile);
    dbEn.pragma('busy_timeout = 3000');
    dbEn.prepare("INSERT OR REPLACE INTO invitations (user_id, filename, slug, event_type, purchase_id, plan_slug) VALUES (?, ?, 'prueba-modulos-en-999999', 'XV años', ?, 'prueba-2')").run(servidor.usuarioId, archivoEn, PLAN_OTRO);
    dbEn.close();
    await page.goto(`${BASE}/editor/${archivoEn}?purchaseId=${PLAN_OTRO}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await esperar(() => page.$('[data-elemento="padres-padre"]').then((h) => !!h && true), 60000);
    await dormir(800);
    const idsEnVista = () => page.evaluate(() => {
      const f = document.querySelector('iframe[title="Vista previa de la invitación"]');
      return [...f.contentDocument.querySelectorAll('[data-gemini-id]')].map((n) => n.getAttribute('data-gemini-id'));
    });
    const repetidosDe = (ids) => [...new Set(ids.filter((x, i, a) => a.indexOf(x) !== i))];
    let ids = await idsEnVista();
    let repetidos = repetidosDe(ids);
    check(repetidos.length === 0, `al abrir una invitación con dos textos bajo el mismo identificador, cada uno queda con el suyo${repetidos.length ? ' → repetidos: ' + repetidos.join(', ') : ''}`);
    check(ids.includes('detalles-vestimenta__detalles-rotulo') && ids.includes('detalles-vestimenta__detalles-rotulo-2'), 'el segundo sale con un número al final (antes al corregir uno cambiaba el otro)');
    await tocarBoton('Agregar Módulo');
    const antes = peticionesIa.length;
    check(await escribir('.w-80 textarea[placeholder^="Ej. Una sección"]', 'A photo gallery section.') && (await tocarBoton('Generar Módulo')) === 'ok', 'se pide un módulo (la IA responde con textos sin identificador)');
    const nuevo = await esperar(async () => !!(await seccion('galeria-fotos')), 20000);
    const p = peticionesIa[peticionesIa.length - 1];
    check(!!nuevo && !!p && p.mode === 'add' && p.editorConfig?.language === 'en', `a la IA le llega el idioma de la invitación (inglés): ${p ? (p.editorConfig?.language || 'no llegó') : 'no se pidió'}`);
    ids = await idsEnVista();
    repetidos = repetidosDe(ids);
    check(repetidos.length === 0, `el módulo agregado no repite identificadores con el resto de la invitación${repetidos.length ? ' → repetidos: ' + repetidos.join(', ') : ''}`);
    const deGaleria = await page.evaluate(() => {
      const f = document.querySelector('iframe[title="Vista previa de la invitación"]');
      return [...f.contentDocument.querySelectorAll('section[data-gemini-id="galeria-fotos"] p')].map((n) => n.getAttribute('data-gemini-id') || '');
    });
    check(deGaleria.length === 10 && deGaleria.every((x) => /^edit-txt-(\d+)$/.test(x) && Number(x.slice(9)) > 20), `sus textos reciben identificadores que no estaban usados: ${deGaleria.slice(0, 3).join(', ')}…`);
  }

  check(erroresJs.length === 0, `sin errores de JavaScript${erroresJs.length ? ' → ' + erroresJs.join(' | ') : ''}`);
  check(avisos.length === 0, `sin avisos de error${avisos.length ? ' → ' + avisos.filter(Boolean).join(' | ') : ''}`);
}

let codigo = 1;
try {
  await ejecutar();
  codigo = fallos === 0 ? 0 : 1;
} finally {
  // Pase o falle: se apaga el servidor y se borra la copia temporal.
  await browser.close().catch(() => {});
  if (dbIa) { try { dbIa.close(); } catch { /* ya cerrada */ } }
  await servidor.detener();
}
console.log(codigo === 0 ? '\nEDITOR DE MÓDULOS OK' : `\n${fallos} FALLOS`);
process.exit(codigo);
