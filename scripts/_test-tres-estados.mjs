// Prueba en navegador real (Chromium) de los tres estados de una invitación:
//   - BORRADOR: se guarda solo, se ve en su sección del panel y nunca es público.
//   - GUARDADA: privada, no tocó el enlace público ni se comparte.
//   - DESTACADA: la única pública; reemplaza el enlace anterior al destacarla.
// También cubre el autoguardado en <archivo>.draft sin tocar la versión
// guardada, el aviso de salida del editor y el aviso Guardar / Guardar y
// reemplazar. Requiere `npm run build` previo y el puerto 3001 libre.
//
//   node scripts/_test-tres-estados.mjs
import puppeteer from 'puppeteer';
import Database from 'better-sqlite3';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { iniciarServidorDePrueba } from './_test-helpers/servidor-de-prueba.mjs';

const srv = await iniciarServidorDePrueba();
const BASE = srv.baseUrl;
const U = srv.usuarioId;
const P = srv.planId;
const auth = { 'Content-Type': 'application/json', Authorization: `Bearer ${srv.token}` };
let fallos = 0;
const check = (ok, msg) => { if (!ok) fallos++; console.log(`${ok ? '✓' : '✗ FALLO'} ${msg}`); };
const api = async (method, path, body) => {
  const r = await fetch(BASE + path, { method, headers: auth, body: body ? JSON.stringify(body) : undefined });
  const ct = r.headers.get('content-type') || '';
  return { r, data: ct.includes('json') ? await r.json() : await r.text() };
};
const htmlGuardada = '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Guardada privada</title></head><body>'
  + '<section id="portada" data-gemini-id="portada" style="padding:24px;text-align:center">'
  + '<h1 data-gemini-id="portada-titulo" style="font-family:Georgia,serif">Guardada privada</h1>'
  + '<p data-gemini-id="portada-fecha">12 de diciembre</p></section></body></html>';
const htmlBorrador = htmlGuardada.replace('Guardada privada</title>', 'Borrador nuevo</title>').replace('Guardada privada</h1>', 'Borrador nuevo</h1>');
const htmlPendiente = htmlGuardada.replace('Guardada privada</title>', 'Pendiente</title>').replace('Guardada privada</h1>', 'Cambios pendientes</h1>');

const db = new Database(srv.dbFile);
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'], protocolTimeout: 90000 });
try {
  // Preparar una guardada privada, un borrador completo y un borrador pendiente de la guardada.
  let res = await api('POST', '/api/invitations', { htmlContent: htmlGuardada, eventType: 'Boda', purchaseId: P, draft: true });
  const savedFile = res.data.filename; const savedSlug = res.data.slug;
  await api('PUT', `/api/invitations/${U}/${savedFile}`, { htmlContent: htmlGuardada, eventType: 'Boda' });
  res = await api('POST', '/api/invitations', { htmlContent: htmlBorrador, eventType: 'XV años', purchaseId: P, draft: true });
  const draftFile = res.data.filename; const draftSlug = res.data.slug;
  // Se usa POST como sendBeacon al cerrar la pestaña (el PUT lo cubre el editor más abajo).
  const resBeacon = await api('POST', `/api/invitations/${U}/${savedFile}/draft`, { htmlContent: htmlPendiente, eventType: 'Boda' });
  check(resBeacon.r.status === 200 && resBeacon.data?.has_draft === 1, 'el autoguardado tipo sendBeacon (POST /draft) guarda el borrador');
  const filaS = db.prepare('SELECT * FROM invitations WHERE filename = ?').get(savedFile);
  const filaD = db.prepare('SELECT * FROM invitations WHERE filename = ?').get(draftFile);
  check(filaS.status === 'saved' && filaS.is_active === 0, 'setup: guardada privada');
  check(filaD.status === 'draft' && filaD.is_active === 0, 'setup: borrador no activo');

  const page = await browser.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push(String(e).slice(0, 200)));
  await page.setCookie({ name: 'auth_token', value: srv.token, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' });
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('im_editor_onboarded', '1'); } catch {} });
  await page.setViewport({ width: 1366, height: 1000 });
  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
  const esperarTexto = (texto, timeout = 30000) => page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, texto);
  const seccion = (nombre) => page.evaluate((n) => document.querySelector(`[data-seccion="${n}"]`)?.innerText || '', nombre);
  const tocarBoton = (texto, raiz = 'body') => page.evaluate(({ texto, raiz }) => {
    const base = document.querySelector(raiz) || document.body;
    const b = [...base.querySelectorAll('button')].find((x) => x.offsetParent !== null && !x.disabled && x.innerText.trim() === texto);
    if (!b) return false;
    b.click(); return true;
  }, { texto, raiz });

  console.log('\nPanel: tres secciones');
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await esperarTexto('Invitación destacada');
  await dormir(500);
  const dest = await seccion('destacada');
  const guar = await seccion('guardadas');
  const borr = await seccion('borradores');
  const totalGuardadasInicial = await page.evaluate(() => document.querySelectorAll('[data-invitacion-tipo="guardada"]').length);
  check(dest.includes('Invitación destacada') && dest.includes('Pública'), 'panel: sección Destacada con etiqueta Pública');
  check(guar.includes(`Invitaciones guardadas (${totalGuardadasInicial})`) && guar.includes('Privada') && guar.includes('Cambios sin guardar'), 'panel: sección Guardadas muestra la privada y su borrador pendiente');
  check(borr.includes('Borradores (2)') && borr.includes('Borrador') && borr.includes('Cambios sin guardar'), 'panel: sección Borradores lista el borrador completo y el pendiente');
  check(totalGuardadasInicial >= 1, `panel: ${totalGuardadasInicial} tarjeta(s) en Guardadas`);
  check((await page.evaluate(() => document.querySelectorAll('[data-invitacion-tipo="borrador"]').length)) === 2, 'panel: dos tarjetas en Borradores');
  check((await fetch(`${BASE}/i/${savedSlug}`)).status === 404 && (await fetch(`${BASE}/i/${draftSlug}`)).status === 404, 'ninguna guardada/borrador tiene enlace público');

  console.log('\nVista previa privada vs pública');
  check(await tocarBoton('Ver', '[data-seccion="guardadas"]'), 'se abre vista previa de una guardada');
  await esperarTexto('Solo tú puedes ver esta invitación');
  const modalPrivado = await page.evaluate(() => {
    const modal = [...document.querySelectorAll('.fixed.inset-0')].find((el) => el.innerText.includes('Solo tú puedes ver esta invitación'));
    return modal ? { texto: modal.innerText, botones: [...modal.querySelectorAll('button')].map((b) => b.innerText.trim() || b.getAttribute('aria-label') || '') } : null;
  });
  check(!!modalPrivado && modalPrivado.texto.includes('Privada') && !modalPrivado.botones.includes('Compartir'), 'modal privado: etiqueta Privada y sin botón Compartir');
  check(!!modalPrivado && !/Copiar|Nueva pestaña/.test(modalPrivado.botones.join('|')), 'modal privado: sin copiar enlace ni abrir público');
  await page.evaluate(() => document.querySelector('button[aria-label="Cerrar"]')?.click());
  await dormir(250);
  check(await tocarBoton('Ver', '[data-seccion="destacada"]'), 'se abre vista previa de la destacada');
  await dormir(400);
  const modalPublico = await page.evaluate(() => {
    const modal = [...document.querySelectorAll('.fixed.inset-0')].find((el) => el.innerText.includes('Compartir'));
    return modal ? { texto: modal.innerText, botones: [...modal.querySelectorAll('button')].map((b) => b.innerText.trim() || b.getAttribute('aria-label') || '') } : null;
  });
  check(!!modalPublico && modalPublico.botones.includes('Compartir') && modalPublico.texto.includes('prueba-editor-777777'), 'modal destacada: botón Compartir y enlace público');
  await page.evaluate(() => document.querySelector('button[aria-label="Cerrar"]')?.click());
  await dormir(250);

  console.log('\nDescartar borrador pendiente desde el panel');
  const tocadoDescartar = await page.evaluate(() => {
    const sec = document.querySelector('[data-seccion="borradores"]');
    const card = sec && [...sec.querySelectorAll('[data-invitacion-tipo="borrador"]')].find((c) => c.innerText.includes('Cambios sin guardar'));
    const b = card && [...card.querySelectorAll('button')].find((x) => (x.getAttribute('title') || '').includes('Descartar'));
    if (!b) return false;
    b.click(); return true;
  });
  check(tocadoDescartar, 'se elige descartar en la tarjeta del borrador pendiente');
  await dormir(250);
  check(await page.evaluate(() => {
    const sec = document.querySelector('[data-seccion="borradores"]');
    const card = sec && [...sec.querySelectorAll('[data-invitacion-tipo="borrador"]')].find((c) => c.innerText.includes('Cambios sin guardar'));
    const b = card && [...card.querySelectorAll('button')].find((x) => x.innerText.trim() === 'Descartar');
    if (!b) return false;
    b.click(); return true;
  }), 'se confirma Descartar');
  for (let i = 0; i < 40; i++) { if (!(await seccion('borradores')).includes('Cambios sin guardar')) break; await dormir(200); }
  const borrDespues = await seccion('borradores');
  const guarDespues = await seccion('guardadas');
  check(borrDespues.includes('Borradores (1)') && !borrDespues.includes('Cambios sin guardar'), 'el borrador pendiente desaparece de Borradores');
  check(guarDespues.includes(`Invitaciones guardadas (${totalGuardadasInicial})`) && !guarDespues.includes('Cambios sin guardar'), 'la guardada sigue y ya no marca cambios pendientes');
  check(!existsSync(join(srv.dataDir, 'storage', 'users', U, savedFile + '.draft')), 'archivo .draft eliminado');
  check(readFileSync(join(srv.dataDir, 'storage', 'users', U, savedFile), 'utf8').includes('Guardada privada'), 'archivo guardado intacto');

  console.log('\nEditor: salir de un borrador');
  await page.goto(`${BASE}/editor/${draftFile}?purchaseId=${P}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await esperarTexto('Módulos');
  await dormir(800);
  check(await page.evaluate(() => document.querySelector('.w-80 button[title="Guardar Invitación"]')?.innerText.trim() === 'Guardar'), 'editor de borrador: botón dice Guardar');
  const abrirSalida = async () => {
    await page.evaluate(() => document.querySelector('.w-80 button[title="Ir al Dashboard"]')?.click());
    await page.waitForFunction(() => !!document.querySelector('#salir-editor-titulo'), { timeout: 10000 });
    await dormir(200);
  };
  const botonSalida = (texto) => page.evaluate((t) => {
    const modal = document.querySelector('[role="dialog"][aria-labelledby="salir-editor-titulo"]');
    const b = modal && [...modal.querySelectorAll('button')].find((x) => x.innerText.trim() === t);
    if (!b) return false;
    b.click(); return true;
  }, texto);
  await abrirSalida();
  const textoSalida = await page.evaluate(() => document.querySelector('[role="dialog"][aria-labelledby="salir-editor-titulo"]')?.innerText || '');
  for (const t of ['¿Salir del editor?', 'Guardar', 'Guardar y reemplazar', 'Guardar como borrador y salir', 'Seguir editando']) {
    check(textoSalida.includes(t), `modal de salida trae "${t}"`);
  }
  check(await page.evaluate(() => document.activeElement?.innerText.trim() === 'Guardar como borrador y salir'), 'el foco va a la opción segura de borrador');
  check(await botonSalida('Seguir editando'), 'se puede seguir editando');
  await dormir(250);
  check(await page.evaluate(() => !document.querySelector('#salir-editor-titulo')), 'el modal se cierra');
  await abrirSalida();
  check(await botonSalida('Guardar como borrador y salir'), 'se elige Guardar como borrador y salir');
  await page.waitForFunction(() => location.pathname === '/' && document.body.innerText.includes('Invitaciones guardadas'), { timeout: 30000 });
  await dormir(300);
  let filaD2 = db.prepare('SELECT * FROM invitations WHERE filename = ?').get(draftFile);
  check(filaD2.status === 'draft' && filaD2.is_active === 0, 'salir como borrador conserva status draft sin publicar');
  check((await seccion('borradores')).includes('Borradores (1)') && (await seccion('guardadas')).includes(`Invitaciones guardadas (${totalGuardadasInicial})`), 'el borrador sigue en Borradores');

  console.log('\nEditor: Guardar (privada) desde el modal');
  await page.goto(`${BASE}/editor/${draftFile}?purchaseId=${P}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await esperarTexto('Módulos');
  await dormir(500);
  await abrirSalida();
  check(await botonSalida('Guardar'), 'se elige Guardar');
  await page.waitForFunction(() => location.pathname === '/', { timeout: 30000 });
  await esperarTexto('Invitaciones guardadas');
  await dormir(400);
  filaD2 = db.prepare('SELECT * FROM invitations WHERE filename = ?').get(draftFile);
  check(filaD2.status === 'saved' && filaD2.is_active === 0, 'Guardar deja la invitación privada y guardada');
  check((await seccion('guardadas')).includes(`Invitaciones guardadas (${totalGuardadasInicial + 1})`) && (await seccion('borradores')).includes('Borradores (0)'), 'pasa a Guardadas y Borradores queda vacío');
  check((await fetch(`${BASE}/i/${draftSlug}`)).status === 404, 'la guardada privada no se publica sola');

  console.log('\nEditor: Guardar y reemplazar');
  res = await api('POST', '/api/invitations', {
    htmlContent: htmlBorrador.replace('Borrador nuevo</h1>', 'Para reemplazar</h1>'),
    eventType: 'Cumpleaños', purchaseId: P, draft: true
  });
  const reemplazoFile = res.data.filename; const reemplazoSlug = res.data.slug;
  await page.goto(`${BASE}/editor/${reemplazoFile}?purchaseId=${P}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await esperarTexto('Módulos');
  await dormir(500);
  await abrirSalida();
  check(await botonSalida('Guardar y reemplazar'), 'se elige Guardar y reemplazar');
  await page.waitForFunction(() => location.pathname === '/', { timeout: 30000 });
  await dormir(500);
  const filaR = db.prepare('SELECT * FROM invitations WHERE filename = ?').get(reemplazoFile);
  const filaVieja = db.prepare("SELECT is_active FROM invitations WHERE filename = 'editor_test.html'").get();
  check(filaR.status === 'saved' && filaR.is_active === 1, 'Guardar y reemplazar destaca la invitación nueva');
  check(filaVieja.is_active === 0, 'el enlace destacado anterior se reemplaza');
  const pubR = await fetch(`${BASE}/i/${reemplazoSlug}`);
  check(pubR.ok && (await pubR.text()).includes('Para reemplazar'), 'la nueva destacada abre en su enlace público');
  check((await fetch(`${BASE}/i/prueba-editor-777777`)).status === 404, 'el enlace anterior deja de abrir');

  console.log('\nEditor: Guardar (privada) desde el aviso de reemplazo');
  res = await api('POST', '/api/invitations', {
    htmlContent: htmlBorrador.replace('Borrador nuevo</h1>', 'Guardar sin reemplazar</h1>'),
    eventType: 'Bautizo', purchaseId: P, draft: true
  });
  const privadaFile = res.data.filename; const privadaSlug = res.data.slug;
  await page.goto(`${BASE}/editor/${privadaFile}?purchaseId=${P}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await esperarTexto('Módulos');
  await dormir(500);
  await page.evaluate(() => document.querySelector('.w-80 button[title="Guardar Invitación"]')?.click());
  await page.waitForFunction(() => !!document.querySelector('#aviso-reemplazo-titulo'), { timeout: 15000 });
  check(await page.evaluate(() => {
    const b = [...document.querySelectorAll('[role="dialog"][aria-labelledby="aviso-reemplazo-titulo"] button')].find((x) => x.innerText.trim() === 'Guardar');
    if (!b) return false;
    b.click(); return true;
  }), 'el aviso ofrece Guardar sin reemplazar');
  await esperarTexto('Invitación guardada correctamente');
  await dormir(400);
  const filaPrivada = db.prepare('SELECT * FROM invitations WHERE filename = ?').get(privadaFile);
  check(filaPrivada.status === 'saved' && filaPrivada.is_active === 0, 'Guardar del aviso deja la invitación privada');
  check(db.prepare('SELECT is_active FROM invitations WHERE filename = ?').get(reemplazoFile).is_active === 1, '…sin reemplazar la destacada actual');
  check((await fetch(`${BASE}/i/${privadaSlug}`)).status === 404, '…y sin enlace público');
  check((await fetch(`${BASE}/i/${reemplazoSlug}`)).ok, '…el enlace público actual sigue abriendo');

  console.log('\nEditor: autoguardado de una guardada en .draft');
  const rutaGuardada = join(srv.dataDir, 'storage', 'users', U, savedFile);
  const rutaDraftGuardada = rutaGuardada + '.draft';
  const antesGuardada = readFileSync(rutaGuardada, 'utf8');
  await page.goto(`${BASE}/editor/${savedFile}?purchaseId=${P}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await esperarTexto('Módulos');
  await dormir(700);
  // Aunque no haya cambios, el botón de inicio ofrece las opciones de salida.
  await abrirSalida();
  check(await botonSalida('Seguir editando'), 'salir de una guardada sin cambios también ofrece opciones');
  await dormir(250);
  const cambioFuente = await page.evaluate(async () => {
    document.querySelector('#tipografia-titulos')?.click();
    for (let i = 0; i < 60 && !document.querySelector('#tipografia-titulos-opcion-6'); i++) await new Promise((r) => setTimeout(r, 50));
    const opcion = document.querySelector('#tipografia-titulos-opcion-6');
    if (!opcion) return false;
    opcion.click();
    return true;
  });
  check(cambioFuente, 'se cambia la fuente de títulos en el editor');
  let hayDraft = false;
  for (let i = 0; i < 30 && !hayDraft; i++) { await dormir(200); hayDraft = existsSync(rutaDraftGuardada); }
  check(hayDraft, 'el autoguardado crea el archivo .draft sin esperar a Guardar');
  check(readFileSync(rutaGuardada, 'utf8') === antesGuardada, 'la versión guardada no cambia con el autoguardado');
  const userConDraft = (await api('GET', `/api/get-user/${U}`)).data;
  const invConDraft = userConDraft.plans[0].plan_invitations.find((i) => i.filename === savedFile);
  check(invConDraft?.has_draft === 1 && invConDraft?.status === 'saved' && invConDraft?.is_active === 0, 'la API reporta has_draft sin cambiar categoría');
  await page.evaluate(() => document.querySelector('.w-80 button[title="Guardar Invitación"]')?.click());
  await esperarTexto('Invitación guardada correctamente');
  await dormir(600);
  check(!existsSync(rutaDraftGuardada), 'Guardar incorpora y retira el .draft');
  check(readFileSync(rutaGuardada, 'utf8') !== antesGuardada, 'Guardar actualiza la versión guardada');
  const filaSFinal = db.prepare('SELECT * FROM invitations WHERE filename = ?').get(savedFile);
  check(filaSFinal.status === 'saved' && filaSFinal.is_active === 0, 'la guardada sigue siendo privada después de Guardar');

  check(errores.length === 0, `sin errores de JavaScript en el navegador${errores.length ? ' → ' + errores[0] : ''}`);
  console.log(fallos ? `\n${fallos} FALLOS` : '\nTODO OK');
} catch (e) {
  fallos++;
  console.error('\nPrueba interrumpida:', e?.stack || e);
  console.error('REGISTRO:', srv.registro());
} finally {
  await browser.close();
  db.close();
  await srv.detener();
  process.exit(fallos ? 1 : 0);
}
