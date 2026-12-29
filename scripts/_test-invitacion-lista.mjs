// Prueba en navegador real (Chromium) del cierre de la creación de una
// invitación:
//   - el enlace público lleva el evento y los nombres ("boda-de-ana-y-luis-7k2q")
//     y se abre en la raíz del sitio; los enlaces anteriores con /i/ siguen;
//   - al terminar el asistente la invitación se guarda sola (no se pierde si
//     la persona cierra sin tocar "Guardar") — salvo que el plan ya tenga una
//     invitación publicada: entonces se pregunta antes de reemplazar su enlace;
//   - aparece la pantalla "¡Tu invitación está lista!" con el enlace y cómo
//     compartirlo, y el editor trae un botón "Compartir".
// La generación con IA se sustituye por un diseño fijo: no se gasta nada.
// Levanta sola un servidor de prueba con una copia temporal de la base de
// datos (ver _test-helpers/servidor-de-prueba.mjs). Requiere `npm run build` previo.
//
//   node scripts/_test-invitacion-lista.mjs
import puppeteer from 'puppeteer';
import Database from 'better-sqlite3';
import { readFileSync } from 'fs';
import { join } from 'path';
import { iniciarServidorDePrueba } from './_test-helpers/servidor-de-prueba.mjs';

const servidor = await iniciarServidorDePrueba();
const BASE = servidor.baseUrl;
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'], protocolTimeout: 90000 });
let fallos = 0;
const check = (ok, nombre) => { if (!ok) fallos++; console.log(`  ${ok ? '✓' : '✗ FALLO'} ${nombre}`); };

// El plan de prueba no trae generaciones: se le dan aquí (solo en la copia temporal).
const db = new Database(servidor.dbFile);
db.prepare('UPDATE user_plans SET generation_credits = 5, invites_included = 5 WHERE user_id = ? AND purchase_id = ?')
  .run(servidor.usuarioId, servidor.planId);
// El servidor destaca al arrancar la primera invitación del plan. Aquí se
// empieza como cliente nuevo (nada publicado); el caso con un enlace ya
// publicado está más abajo, con el segundo diseño.
db.prepare('UPDATE invitations SET is_active = 0 WHERE user_id = ?').run(servidor.usuarioId);
const contarInvitaciones = () => db.prepare('SELECT COUNT(*) AS n FROM invitations WHERE user_id = ?').get(servidor.usuarioId).n;
const leerInvitacion = (slug) => db.prepare('SELECT id, filename, is_active, event_type FROM invitations WHERE slug = ?').get(slug);

// Diseño fijo que hace las veces de "lo que devolvió la IA".
const DISENO = '<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Boda</title>'
  + '<style>body{font-family:Georgia,serif;margin:0;padding:32px;text-align:center;background:#faf6f1;color:#2d2d2d}</style></head><body>'
  + '<section id="portada" data-gemini-id="portada" style="padding:24px"><h1>Nuestra boda</h1>'
  // Como en los diseños reales: cada módulo es una <section> con el tipo en data-gemini-id
  // y sus espacios marcados con memory_key.
  + '<p memory_key="portada-nombre-novia" style="font-size:28px">Nombre de la novia</p>'
  + '<p memory_key="portada-conector">&amp;</p>'
  + '<p memory_key="portada-nombre-novio" style="font-size:28px">Nombre del novio</p>'
  + '<p memory_key="portada-fecha">Fecha de la boda</p></section>'
  + '<section id="datos" style="padding:24px"><p memory_key="portada-lugar">Lugar de la ceremonia</p></section>'
  + '</body></html>';

const peticiones = [];
async function ejecutar() {
  const antes = contarInvitaciones();
  const page = await browser.newPage();
  const erroresJs = [];
  page.on('pageerror', (e) => erroresJs.push(String(e).slice(0, 200)));
  await page.setRequestInterception(true);
  page.on('request', (q) => {
    if (q.url().includes('/api/generate-html')) {
      peticiones.push('generate-html');
      return q.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ html: DISENO }) });
    }
    if (q.url().includes('/api/invitations') && q.method() === 'POST') peticiones.push('crear');
    if (q.url().includes('/api/invitations/') && q.method() === 'PUT') peticiones.push(q.url().includes('/draft') ? 'borrador' : 'actualizar');
    q.continue();
  });
  await page.setCookie({ name: 'auth_token', value: servidor.token, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' });
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('im_editor_onboarded', '1'); } catch {} });
  await page.setViewport({ width: 1366, height: 900 });
  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
  const esperarTexto = (texto, timeout = 60000) => page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, texto);

  /** Toca el primer botón visible cuyo texto es exactamente `texto` (o lo contiene). */
  const tocar = async (texto, exacto = true) => {
    const ok = await page.evaluate(({ texto, exacto }) => {
      const b = [...document.querySelectorAll('button')].find((x) => x.offsetParent !== null && !x.disabled && (exacto ? x.innerText.trim() === texto : x.innerText.includes(texto)));
      if (!b) return false;
      b.click();
      return true;
    }, { texto, exacto });
    return ok;
  };
  /** Escribe en un campo como lo haría la persona. */
  const escribir = (selector, valor) => page.evaluate(({ selector, valor }) => {
    const el = document.querySelector(selector);
    if (!el) return false;
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, valor);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }, { selector, valor });
  const enlaceDeLaPantalla = () => page.evaluate(() => document.querySelector('#invitacion-lista-enlace')?.value || '');
  const botonGuardar = () => page.evaluate(() => document.querySelector('.w-80 button[title="Guardar Invitación"]')?.innerText.trim() || '');
  /** El enlace corto es el último tramo de la dirección. */
  const slugDe = (enlace) => String(enlace || '').split('/').pop();

  // El diálogo que aparece si se intenta salir con cambios sin guardar: nunca
  // debería aparecer en esta prueba (todo queda guardado).
  let avisosDeSalida = 0;
  page.on('dialog', async (d) => { avisosDeSalida++; await d.dismiss(); });

  console.log('\nAsistente: boda de Ana y Luis');
  await page.goto(`${BASE}/editor?purchaseId=${servidor.planId}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await esperarTexto('¿Qué vas a celebrar?');
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((x) => x.offsetParent !== null && x.innerText.trim().startsWith('Boda')), { timeout: 60000 });
  check(await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.offsetParent !== null && x.innerText.trim().startsWith('Boda')); if (!b) return false; b.click(); return true; }), 'paso 1: se elige el evento');
  await esperarTexto('Cuéntanos cómo la quieres');
  await escribir('#brief', 'Elegante y romántico, con flores y tonos empolvados');
  await dormir(300);
  check(await tocar('Continuar con mis datos'), 'paso 2: se continúa a los datos');
  await esperarTexto('Datos de tu evento');
  await page.waitForFunction(() => !!document.querySelector('#f-persona1'), { timeout: 60000 });
  check(await escribir('#f-persona1', 'Ana García') && await escribir('#f-persona2', 'Luis Pérez') && await escribir('#f-ubicaciones-0-lugar', 'Parroquia de San José'), 'paso 3: se llenan los nombres y el lugar');
  // El botón final se activa cuando el diseño ya está listo (aquí: al instante).
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.innerText.includes('Abrir en el editor') && !b.disabled), { timeout: 60000 });
  await dormir(1200);
  const abrirSalida = async () => {
    await page.evaluate(() => document.querySelector('.w-80 button[title="Ir al Dashboard"]')?.click());
    await page.waitForFunction(() => !!document.querySelector('#salir-editor-titulo'), { timeout: 15000 });
    await dormir(200);
  };
  const botonSalida = (texto) => page.evaluate((t) => {
    const modal = document.querySelector('[role="dialog"][aria-labelledby="salir-editor-titulo"]');
    const b = modal && [...modal.querySelectorAll('button')].find((x) => x.innerText.trim() === t);
    if (!b) return false;
    b.click(); return true;
  }, texto);
  const generacionesAntes = peticiones.filter((p) => p === 'generate-html').length;
  await tocar('Abrir en el editor', false);
  await esperarTexto('Módulos');
  await page.waitForFunction(() => /\/editor\/invitation_\d+\.html/.test(location.pathname), { timeout: 30000 });
  await dormir(600);

  console.log('\nGuardado automático como BORRADOR');
  check(peticiones.includes('crear') && peticiones.filter((p) => p === 'crear').length === 1, 'al terminar el asistente la invitación se crea sola como borrador (una sola vez)');
  check(generacionesAntes >= 1, `…y no hizo falta pedir otra generación (${generacionesAntes} en todo el recorrido)`);
  check(/\/editor\/invitation_\d+\.html\?purchaseId=/.test(new URL(page.url()).pathname + new URL(page.url()).search), 'la dirección del navegador ya es la de la invitación borrador');
  const nombreArchivo = decodeURIComponent(new URL(page.url()).pathname.split('/').pop());
  const fila = db.prepare('SELECT id, filename, slug, is_active, status FROM invitations WHERE filename = ?').get(nombreArchivo);
  check(/^boda-de-ana-y-luis-[0-9a-z]{4}$/.test(fila?.slug || ''), `el enlace lleva el evento y los nombres (${fila?.slug})`);
  check(!!fila && fila.status === 'draft' && fila.is_active === 0, 'la invitación generada queda como borrador, no pública');
  check(contarInvitaciones() === antes + 1, 'solo se creó una invitación');
  check((await botonGuardar()) === 'Guardar', 'el botón de guardar invita a guardar el borrador');
  check(await page.evaluate(() => !document.querySelector('#invitacion-lista-titulo')), 'no aparece la pantalla de publicada: aún no se ha publicado');
  check((await fetch(`${BASE}/i/${fila.slug}`)).status === 404, 'el borrador no se abre en el enlace público');
  let api = await (await fetch(`${BASE}/api/invitations-link/${encodeURIComponent(fila.filename)}`, { headers: { Authorization: `Bearer ${servidor.token}` } })).json();
  check(api.isActive === false && api.status === 'draft', 'el editor consulta el borrador como no activo');

  console.log('\nSalir: Guardar (privada) y luego Guardar y reemplazar');
  await abrirSalida();
  check(await botonSalida('Guardar'), 'se elige "Guardar" en el aviso de salida');
  await page.waitForFunction(() => location.pathname === '/' && document.body.innerText.includes('Invitaciones guardadas'), { timeout: 30000 });
  await dormir(400);
  let filaTrasGuardar = leerInvitacion(fila.slug);
  check(filaTrasGuardar.is_active === 0, 'Guardar la deja guardada en privado, sin publicarla');
  check(readFileSync(join(servidor.dataDir, 'storage', 'users', servidor.usuarioId, fila.filename), 'utf-8').includes('Ana'), '…con los datos llenados en el asistente');
  const guardadasPanel = await page.evaluate(() => document.querySelector('[data-seccion="guardadas"]')?.innerText || '');
  check(guardadasPanel.includes('Privada'), 'el panel la muestra en Guardadas como privada');
  await page.goto(`${BASE}/editor/${encodeURIComponent(fila.filename)}?purchaseId=${servidor.planId}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await esperarTexto('Módulos');
  await dormir(600);
  check(await page.evaluate(() => !document.querySelector('.w-80 button[aria-label="Compartir invitación"]')), 'una guardada privada no ofrece botón Compartir');
  check((await botonGuardar()) === 'Guardado', 'el botón de guardar queda al día');
  await abrirSalida();
  check(await botonSalida('Guardar y reemplazar'), 'se elige "Guardar y reemplazar" para publicarla');
  await page.waitForFunction(() => location.pathname === '/' && document.body.innerText.includes('Invitación destacada'), { timeout: 30000 });
  await dormir(400);
  const filaPublicada = leerInvitacion(fila.slug);
  check(filaPublicada.is_active === 1, 'Guardar y reemplazar la destaca y la hace pública');

  console.log('\nEl enlace público se abre');
  const ruta = '/' + fila.slug;
  const publica = await fetch(`${BASE}${ruta}`);
  const html = await publica.text();
  check(publica.ok && /text\/html/.test(publica.headers.get('content-type') || ''), `se abre en la raíz del sitio (${ruta} → ${publica.status})`);
  check((publica.headers.get('x-robots-tag') || '').includes('noindex') && (publica.headers.get('content-security-policy') || '').includes('sandbox'), '…sin indexarse y en sandbox, como siempre');
  const conDatos = html.includes('Ana') && html.includes('Luis');
  check(conDatos, `…con los datos que se llenaron${conDatos ? '' : ' (guardado: ' + (html.match(/<section id="portada"[\s\S]{0,400}/) || [''])[0].replace(/\s+/g, ' ').slice(0, 400) + ')'}`);
  const anterior = await fetch(`${BASE}/i${ruta}`);
  check(anterior.ok && (await anterior.text()).includes('Nuestra boda'), `el enlace anterior con /i también abre (/i${ruta})`);
  api = await (await fetch(`${BASE}/api/invitations-link/${encodeURIComponent(fila.filename)}`, { headers: { Authorization: `Bearer ${servidor.token}` } })).json();
  check(api.isActive === true && api.publicUrl.endsWith(ruta), 'el editor puede consultar el enlace de la invitación');
  const enlace = api.publicUrl;

  console.log('\nEditor de la publicada y compartir');
  await page.goto(`${BASE}/editor/${encodeURIComponent(fila.filename)}?purchaseId=${servidor.planId}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await esperarTexto('Módulos');
  await dormir(700);
  // El botón de compartir del editor va solo con ícono (con texto no cabía en la barra).
  const tocarCompartir = () => page.evaluate(() => { const b = document.querySelector('.w-80 button[aria-label="Compartir invitación"]'); if (!b) return false; b.click(); return true; });
  check(await tocarCompartir(), 'el editor trae el botón "Compartir"');
  await dormir(500);
  const enlaceCompartir = await page.evaluate(() => document.querySelector('input[type="text"][readonly]')?.value || '');
  check(enlaceCompartir === enlace, `la ventana de compartir muestra el mismo enlace (${enlaceCompartir})`);
  await page.keyboard.press('Escape');
  await dormir(300);
  // Cerrar la ventana con su botón (Escape no la cierra).
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.offsetParent !== null && b.closest('.fixed.inset-0') && b.innerText.trim() === '')?.click());
  await dormir(300);

  console.log('\nUn cambio más se actualiza, no crea otra');
  const antes2 = contarInvitaciones();
  // El cambio: otra fuente de títulos (el selector de fuentes de la barra lateral).
  const cambiar = await page.evaluate(async () => {
    document.querySelector('#tipografia-titulos')?.click();
    for (let i = 0; i < 40 && !document.querySelector('#tipografia-titulos-opcion-6'); i++) await new Promise((r) => setTimeout(r, 50));
    const opcion = document.querySelector('#tipografia-titulos-opcion-6'); // Montserrat
    if (!opcion) return false;
    opcion.click();
    return true;
  });
  await dormir(600);
  check(cambiar && (await botonGuardar()) === 'Guardar', 'al cambiar algo, el botón vuelve a decir "Guardar"');
  check(await tocar('Guardar'), 'se toca "Guardar"');
  await page.waitForFunction(() => document.body.innerText.includes('Invitación actualizada correctamente'), { timeout: 30000 }).catch(() => {});
  check(peticiones.includes('actualizar') && contarInvitaciones() === antes2, 'la invitación se actualiza (no se crea otra)');
  check(leerInvitacion(fila.slug).is_active === 1, '…y sigue siendo la destacada');
  await dormir(1500);
  check(!page.url().endsWith('/') || page.url().includes('/editor/'), '…y se sigue en el editor');

  console.log('\nAl volver a abrir la invitación');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await esperarTexto('Módulos');
  await dormir(2500);
  check(await page.evaluate(() => !!document.querySelector('.w-80 button[aria-label="Compartir invitación"]')), 'el botón "Compartir" sigue ahí al recargar');
  check((await botonGuardar()) === 'Guardado', '…y la invitación está guardada, sin avisos por cambios pendientes');
  check(avisosDeSalida === 0, 'nunca pidió confirmar que se van a perder cambios');

  console.log('\nSegundo diseño: el plan ya tiene una invitación publicada');
  const antes3 = contarInvitaciones();
  let creaciones2 = 0;
  const pag2 = await browser.newPage();
  pag2.on('pageerror', (e) => erroresJs.push(String(e).slice(0, 200)));
  await pag2.setRequestInterception(true);
  pag2.on('request', (q) => {
    if (q.url().includes('/api/generate-html')) {
      return q.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ html: DISENO }) });
    }
    if (q.url().includes('/api/invitations') && q.method() === 'POST') creaciones2++;
    q.continue();
  });
  await pag2.setCookie({ name: 'auth_token', value: servidor.token, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' });
  await pag2.evaluateOnNewDocument(() => { try { localStorage.setItem('im_editor_onboarded', '1'); } catch {} });
  await pag2.setViewport({ width: 1366, height: 900 });
  const avisoAbierto = () => pag2.waitForFunction(() => !!document.querySelector('#aviso-reemplazo-titulo'), { timeout: 60000 });
  const avisoCerrado = () => pag2.evaluate(() => !document.querySelector('#aviso-reemplazo-titulo'));
  const tocarEnElAviso = (texto) => pag2.evaluate((t) => {
    const b = [...document.querySelectorAll('[role="dialog"] button')].find((x) => x.innerText.trim() === t);
    if (!b) return false;
    b.click();
    return true;
  }, texto);
  await pag2.goto(`${BASE}/editor?purchaseId=${servidor.planId}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await pag2.waitForFunction(() => document.body.innerText.includes('¿Qué vas a celebrar?'), { timeout: 60000 });
  await pag2.waitForFunction(() => [...document.querySelectorAll('button')].some((x) => x.offsetParent !== null && x.innerText.includes('XV Años')), { timeout: 60000 });
  await pag2.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.includes('XV Años')).click());
  await pag2.waitForFunction(() => document.body.innerText.includes('Cuéntanos cómo la quieres'), { timeout: 60000 });
  await pag2.evaluate(() => {
    const el = document.querySelector('#brief');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, 'De princesa, con rosa, dorado y brillos');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await dormir(300);
  await pag2.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.includes('Continuar con mis datos'))?.click());
  await pag2.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.innerText.includes('Abrir en el editor') && !b.disabled), { timeout: 60000 });
  await dormir(800);
  await pag2.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.includes('Abrir en el editor'))?.click());
  await pag2.waitForFunction(() => document.body.innerText.includes('Módulos'), { timeout: 60000 });
  await pag2.waitForFunction(() => /\/editor\/invitation_\d+\.html/.test(location.pathname), { timeout: 30000 });
  await dormir(800);
  const filaNueva = db.prepare('SELECT id, filename, slug, status, is_active FROM invitations WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(servidor.usuarioId);
  check(creaciones2 === 1 && contarInvitaciones() === antes3 + 1, 'al terminar el asistente se guarda como borrador (una sola vez)');
  check(filaNueva.status === 'draft' && filaNueva.is_active === 0, 'el diseño nuevo es borrador y no reemplaza lo publicado');
  check(await avisoCerrado(), 'no pregunta nada mientras solo se guarda el borrador');
  check((await fetch(`${BASE}${ruta}`)).ok, 'el enlace publicado sigue como estaba');

  console.log('\nGuardar desde el editor con una invitación ya publicada');
  check(await pag2.evaluate(() => { const b = document.querySelector('.w-80 button[title="Guardar Invitación"]'); if (!b) return false; b.click(); return true; }), 'se toca Guardar en el editor');
  await avisoAbierto();
  await dormir(500);
  check((await pag2.evaluate(() => document.querySelector('#aviso-reemplazo-enlace')?.value || '')) === enlace, 'el aviso muestra el enlace que está publicado');
  const aviso = await pag2.evaluate(() => document.querySelector('[role="dialog"][aria-labelledby="aviso-reemplazo-titulo"]')?.innerText || '');
  for (const texto of ['¿Guardar este diseño?', 'ya tiene una invitación publicada', 'Guardar (privada)', 'el enlace público actual no cambia', 'Este enlace dejará de abrirse', 'Guardar y reemplazar', 'Seguir editando']) check(aviso.includes(texto), `el aviso trae "${texto}"`);
  check(await pag2.evaluate(() => document.activeElement?.innerText.trim() === 'Seguir editando'), 'el foco está en "Seguir editando" (un toque accidental no reemplaza el enlace)');

  check(await tocarEnElAviso('Seguir editando'), 'se elige "Seguir editando"');
  await dormir(600);
  check(await avisoCerrado() && creaciones2 === 1 && contarInvitaciones() === antes3 + 1, '…se cierra el aviso sin crear otra invitación');
  check((await fetch(`${BASE}${ruta}`)).ok, '…y el enlace publicado sigue como estaba');
  check(leerInvitacion(filaNueva.slug).is_active === 0, '…y el borrador nuevo sigue sin publicarse');
  check(await pag2.evaluate(() => { const b = document.querySelector('.w-80 button[title="Guardar Invitación"]'); if (!b) return false; b.click(); return true; }), 'el diseño sigue en el editor y se puede volver a intentar guardar');
  await avisoAbierto();
  await dormir(500);
  check(await tocarEnElAviso('Guardar y reemplazar'), 'se elige "Guardar y reemplazar"');
  await pag2.waitForFunction(() => !!document.querySelector('#invitacion-lista-titulo'), { timeout: 60000 });
  await dormir(600);
  const enlace2 = await pag2.evaluate(() => document.querySelector('#invitacion-lista-enlace')?.value || '');
  check(/^xv-anos-[0-9a-z]{4}$/.test(slugDe(enlace2)), `…y publica el diseño nuevo (${enlace2}; sin nombres, solo el evento)`);
  check(creaciones2 === 1 && contarInvitaciones() === antes3 + 1, '…creando una sola invitación');
  const reemplazado = await fetch(`${BASE}${ruta}`);
  check(reemplazado.status === 404 && (await reemplazado.text()).includes('Invitación no encontrada'), '…y el enlace anterior deja de abrir con aviso (404, no una página en blanco)');
  const nuevo = await fetch(`${BASE}/i/${slugDe(enlace2)}`);
  const nuevoHtml = await nuevo.text();
  check(nuevo.ok && /<section[^>]*portada/.test(nuevoHtml), `…y el enlace nuevo sí abre${nuevo.ok ? '' : ' (estado ' + nuevo.status + ')'}`);
  const reactivar = await fetch(`${BASE}/api/invitations/${encodeURIComponent(fila.id)}/activate`, { method: 'PATCH', headers: { Authorization: `Bearer ${servidor.token}` } });
  const vuelve = await fetch(`${BASE}${ruta}`);
  check(reactivar.ok && vuelve.ok && (await vuelve.text()).includes('Nuestra boda'), 'el enlace anterior se puede volver a publicar, como dice el aviso');
  await pag2.close();

  console.log('\nResto del sitio');
  const spa = await fetch(`${BASE}/editor`);
  check(spa.ok && (await spa.text()).includes('<div id="root"></div>'), '/editor sigue abriendo la aplicación');
  const inexistente = await fetch(`${BASE}/no-existe-aun-7k2q`);
  check(inexistente.status === 404, 'una dirección con forma de enlace pero sin invitación responde 404 real (no una app en blanco)');
  const sinSesion = await fetch(`${BASE}/api/invitations`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ htmlContent: DISENO, eventType: 'Boda', purchaseId: String(servidor.planId) }) });
  check(sinSesion.status === 401, 'crear una invitación sin sesión sigue rechazándose');
  check(erroresJs.length === 0, `sin errores de JavaScript en la página${erroresJs.length ? ' (' + erroresJs[0] + ')' : ''}`);
  await page.close();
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
