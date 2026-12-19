// Prueba en navegador real (Chromium) de la versión en inglés (punto 9 de la
// revisión): al elegir "EN", el panel, el asistente y las ventanas de compartir
// dicen todo en inglés; al volver a "ES", todo en español. El editor queda en
// español por decisión de producto (ver i18n.tsx); el catálogo público tiene
// su propia versión en inglés (la prueba es _test-catalogo-idioma.mjs).
// Levanta sola un servidor de prueba con una copia temporal de la base de
// datos (ver _test-helpers/servidor-de-prueba.mjs). Requiere `npm run build` previo.
//
//   node scripts/_test-idioma.mjs
import puppeteer from 'puppeteer';
import Database from 'better-sqlite3';
import { iniciarServidorDePrueba } from './_test-helpers/servidor-de-prueba.mjs';

const servidor = await iniciarServidorDePrueba();
// El plan de prueba no trae generaciones: se le dan aquí (solo en la copia temporal).
const db = new Database(servidor.dbFile);
db.prepare('UPDATE user_plans SET generation_credits = 5 WHERE user_id = ? AND purchase_id = ?').run(servidor.usuarioId, servidor.planId);
// El servidor destaca al arrancar la primera invitación del plan: se retira para
// empezar como cliente nuevo (el primer diseño se guarda sin preguntar).
db.prepare('UPDATE invitations SET is_active = 0 WHERE user_id = ?').run(servidor.usuarioId);
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'], protocolTimeout: 60000 });
let fallos = 0;
const check = (ok, nombre) => { if (!ok) fallos++; console.log(`  ${ok ? '✓' : '✗ FALLO'} ${nombre}`); };

/** Texto que no debería quedar al elegir un idioma. */
const sobran = (texto, frases) => frases.filter((f) => texto.includes(f));

async function ejecutar() {
  const BASE = servidor.baseUrl;
  const page = await browser.newPage();
  page.on('pageerror', () => {});
  page.on('dialog', (d) => d.accept().catch(() => {}));
  // El asistente pide un diseño a la IA al pasar al tercer paso: aquí se le da uno fijo.
  await page.setRequestInterception(true);
  page.on('request', (q) => (q.url().includes('/api/generate-html')
    ? q.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ html: '<!DOCTYPE html><html><head><title>Wedding</title></head><body><section data-gemini-id="portada"><p memory_key="portada-nombre-novia">Nombre</p></section></body></html>' }) })
    : q.continue()));
  await page.setCookie({ name: 'auth_token', value: servidor.token, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' });
  // (El idioma no se toca aquí: la prueba lo cambia desde el panel.)
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('im_editor_onboarded', '1'); } catch {} });
  await page.setViewport({ width: 1366, height: 900 });
  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
  const texto = () => page.evaluate(() => document.body.innerText);
  const esperar = (frase, timeout = 60000) => page.waitForFunction((f) => document.body.innerText.includes(f), { timeout }, frase);
  /** Toca el botón de idioma ("es" o "en"). */
  const idioma = (cual) => page.evaluate((c) => {
    const b = [...document.querySelectorAll('button')].find((x) => x.offsetParent !== null && x.innerText.trim().toLowerCase() === c);
    if (!b) return false;
    b.click();
    return true;
  }, cual);
  /** Toca el primer botón visible cuyo texto empieza por `prefijo`. */
  const tocar = (prefijo) => page.evaluate((p) => {
    const b = [...document.querySelectorAll('button')].find((x) => x.offsetParent !== null && !x.disabled && x.innerText.trim().startsWith(p));
    if (!b) return false;
    b.click();
    return true;
  }, prefijo);

  console.log('\nPanel en español');
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await esperar('Mis Invitaciones');
  await dormir(800);
  const panelEs = await texto();
  check(sobran(panelEs, ['Hello', 'My plan', 'Log out', 'History']).length === 0 && panelEs.includes('Mi plan') && panelEs.includes('Salir'), 'en español: "Mi plan", "Salir"… y nada en inglés');

  console.log('\nPanel en inglés');
  check(await idioma('en'), 'se elige "EN"');
  await esperar('My Invitations');
  await dormir(800);
  const panelEn = await texto();
  for (const frase of ['My Invitations', 'Hello', 'Log out', 'My plan', 'History', 'Featured invitation', 'Active', 'Invitations']) check(panelEn.includes(frase), `panel: "${frase}"`);
  const restos = sobran(panelEn, ['Mis Invitaciones', 'Crear nueva', 'Sin créditos', 'Sin invitaciones', 'Mi plan', 'Mis planes', 'Salir', 'Invitación destacada', 'Genera tu primera', 'Pública', 'Activo', 'Catálogo', 'Creativa', 'Estándar', 'Básico', 'Cambios IA', 'Idioma']);
  check(restos.length === 0, `panel: no queda ningún texto en español${restos.length ? ' (' + restos.join(' | ') + ')' : ''}`);
  check(await page.evaluate(() => localStorage.getItem('im_lang') === 'en'), 'la preferencia queda guardada');
  const hayDestacada = await page.evaluate(() => [...document.querySelectorAll('button')].some((b) => b.offsetParent !== null && b.innerText.trim() === 'View'));
  if (hayDestacada) {
    // El lápiz de la invitación destacada y su ventana de vista previa.
    check(await page.evaluate(() => [...document.querySelectorAll('button')].some((b) => b.offsetParent !== null && b.title === 'Edit')), 'el aviso del lápiz dice "Edit"');
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.offsetParent !== null && b.innerText.trim() === 'View').click());
    await dormir(600);
    const vista = await page.evaluate(() => document.querySelector('.fixed.inset-0')?.innerText || '');
    for (const frase of ['Invitation preview', 'Share', 'Copy', 'Open in new tab']) check(vista.includes(frase), `vista previa: "${frase}"`);
    check(sobran(vista, ['Vista Previa', 'Nueva pestaña', 'Copiar', 'Compartir', 'Boda', 'XV Años', 'Bautizo', 'Quinceañera', 'Cumpleaños']).length === 0, `vista previa: nada en español${sobran(vista, ['Vista Previa', 'Nueva pestaña', 'Copiar', 'Compartir', 'Boda', 'XV Años', 'Bautizo', 'Quinceañera', 'Cumpleaños']).length ? ' (' + vista.replace(/\n/g, ' | ').slice(0, 120) + ')' : ''}`);
    await page.evaluate(() => [...document.querySelectorAll('.fixed.inset-0 button')].filter((b) => b.offsetParent !== null && b.innerText.trim() === '').forEach((b) => b.click()));
    await dormir(400);
  } else console.log('  (sin invitación destacada en esta base: sin comprobar la vista previa)');

  console.log('\nVentana de compartir en inglés');
  if (await page.evaluate(() => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Share'))) {
    await tocar('Share');
    await dormir(800);
    const compartir = await texto();
    for (const frase of ['Share Invitation', 'Public link', 'Copy', 'Share on social media', 'Anyone with the link']) check(compartir.includes(frase), `compartir: "${frase}"`);
    check(sobran(compartir, ['Compartir Invitación', 'URL pública', 'Copiar', 'redes sociales', 'Cualquier persona', 'Boda', 'XV Años', 'Bautizo', 'Quinceañera', 'Cumpleaños']).length === 0, 'compartir: nada en español (tampoco el tipo de evento)');
    // El mensaje que se abre en WhatsApp: se intercepta la ventana nueva.
    await page.evaluate(() => { window.__abiertos = []; window.open = (u) => { window.__abiertos.push(String(u)); return null; }; });
    await page.evaluate(() => [...document.querySelectorAll('.fixed.inset-0 button')].find((b) => b.innerText.trim() === 'WhatsApp')?.click());
    await dormir(200);
    const whatsapp = await page.evaluate(() => decodeURIComponent((window.__abiertos || [])[0] || ''));
    check(/invited( to my .+)?!/i.test(whatsapp) && whatsapp.includes('Click here to view the invitation') && !/Te invito|Haz clic/.test(whatsapp), `el mensaje de WhatsApp va en inglés ("${whatsapp.split('\n')[0]}")`);
    await page.keyboard.press('Escape');
    await page.evaluate(() => [...document.querySelectorAll('.fixed.inset-0 button')].filter((b) => b.offsetParent !== null && b.innerText.trim() === '').forEach((b) => b.click()));
    await dormir(400);
  } else console.log('  (sin invitación activa en esta base: sin comprobar la ventana de compartir)');

  console.log('\nAsistente en inglés');
  await page.goto(`${BASE}/editor?purchaseId=${servidor.planId}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await esperar('What are you celebrating?');
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((x) => x.offsetParent !== null && x.innerText.trim().startsWith('Wedding')), { timeout: 60000 });
  await dormir(400);
  let t1 = await texto();
  for (const frase of ['What are you celebrating?', 'Event', 'Your style', 'Details & preview', 'Wedding', 'Sweet Fifteen', 'Baby Shower', 'Other']) check(t1.includes(frase), `paso 1: "${frase}"`);
  const r1 = sobran(t1, ['¿Qué vas a celebrar?', 'Elige el tipo de evento', 'Boda', 'Bautizo', 'Primera Comunión', 'Cumpleaños', 'Otro evento', 'Prefiero el modo', 'XV Años', 'Quinceañera', 'Invitación para', 'Invitación de']);
  check(r1.length === 0, `paso 1: nada en español${r1.length ? ' (' + r1.join(' | ') + ')' : ''}`);
  check(await tocar('Wedding'), 'se elige "Wedding"');
  await esperar('Tell us how you want it');
  await dormir(500);
  // "Personalizar" muestra los dos colores.
  await page.evaluate(() => [...document.querySelectorAll('input[type="radio"]')][1]?.click());
  await dormir(300);
  const t2 = await texto();
  for (const frase of ['Tell us how you want it', 'Your Wedding invitation', 'Elegant and romantic, with flowers and dusty tones', 'Colors', 'Let the design choose', 'Customize', 'Continue with my details', 'Start over']) check(t2.includes(frase), `paso 2: "${frase}"`);
  const r2 = sobran(t2, ['Cuéntanos', 'Tu invitación de', 'Elegante y romántico', 'Colores', 'Que el diseño', 'Personalizar', 'Empezar de nuevo', 'Créditos disponibles', 'Cambiar evento']);
  check(r2.length === 0, `paso 2: nada en español${r2.length ? ' (' + r2.join(' | ') + ')' : ''}`);
  // Se elige una de las sugerencias de estilo para poder continuar.
  await page.evaluate(() => document.querySelector('main button.rounded-full')?.click());
  await dormir(400);
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.innerText.includes('Continue with my details') && !b.disabled), { timeout: 30000 });
  check(await tocar('Continue with my details'), 'se continúa a los datos');
  await esperar('Details of your event');
  await page.waitForFunction(() => !!document.querySelector('#f-persona1'), { timeout: 60000 });
  await dormir(600);
  const t3 = await texto();
  for (const frase of ['Details of your event', 'The couple', 'Date & time', 'Families', 'Godparents', 'Where will it be?', 'RSVP', 'Add another person', 'Open in the editor']) check(t3.includes(frase), `paso 3: "${frase}"`);
  const campo = await page.evaluate(() => {
    const i = document.querySelector('#f-persona1');
    return { etiqueta: document.querySelector(`label[for="f-persona1"]`)?.innerText.trim(), ayuda: i?.placeholder, botones: [...document.querySelectorAll('main button')].map((b) => b.innerText.trim()).filter(Boolean) };
  });
  check(/first person/i.test(campo.etiqueta || ''), `la etiqueta del nombre está en inglés ("${campo.etiqueta}")`);
  check(campo.ayuda === 'E.g. Anna Lopez', `la ayuda del campo está en inglés ("${campo.ayuda}")`);
  const botonesEs = campo.botones.filter((b) => /^(Agregar|Subir|Volver|Ver vista)/.test(b));
  check(botonesEs.length === 0, `los botones del formulario en inglés${botonesEs.length ? ' (quedó: ' + botonesEs.join(' | ') + ')' : ''}`);
  const r3 = sobran(t3, ['Datos de tu', 'Llena lo que', 'La pareja', 'Fecha y hora', 'Familias', 'Padrinos', '¿Dónde será?', 'Agregar ', 'Falta:', 'No aparecerán']);
  check(r3.length === 0, `paso 3: nada en español${r3.length ? ' (' + r3.join(' | ') + ')' : ''}`);

  console.log('\nPantalla "Invitación lista" en inglés');
  // (El asistente no genera sin IA: se usa una plantilla del catálogo, que se guarda igual.)
  await page.goto(`${BASE}/editor/plantilla_prueba.html?purchaseId=${servidor.planId}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => !!document.querySelector('.w-80 button[title="Guardar Invitación"]'), { timeout: 60000 });
  await dormir(2500);
  check((await texto()).includes('Módulos'), 'el editor sigue en español, como se decidió');
  await page.evaluate(() => document.querySelector('.w-80 button[title="Guardar Invitación"]').click());
  await page.waitForFunction(() => !!document.querySelector('#invitacion-lista-titulo'), { timeout: 60000 });
  await dormir(400);
  const lista = await texto();
  for (const frase of ['Your invitation is ready!', 'Link to share', 'Copy', 'Share on', 'WhatsApp', 'Keep editing', 'View invitation', 'My invitations']) check(lista.includes(frase), `invitación lista: "${frase}"`);
  check(sobran(lista, ['Tu invitación está lista', 'Enlace para compartir', 'Copiar', 'Seguir editando', 'Ver invitación', 'Mis invitaciones']).length === 0, 'invitación lista: nada en español');
  // Los enlaces para compartir llevan el mensaje: también en inglés.
  const mensajeLista = await page.evaluate(() => decodeURIComponent([...document.querySelectorAll('[role="dialog"] a')].find((a) => a.href.includes('wa.me'))?.href || ''));
  check(/invited( to my .+)?!/i.test(mensajeLista) && mensajeLista.includes('Click here to view the invitation') && !/Te invito|Haz clic/.test(mensajeLista), `el mensaje para compartir va en inglés ("${mensajeLista.split('\n')[0]}")`);

  console.log('\nAviso al reemplazar un enlace publicado, en inglés');
  // (Un diseño del catálogo guardado como nuevo: el plan ya tiene una invitación publicada.)
  await page.evaluate(() => [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.innerText.trim() === 'Keep editing')?.click());
  await dormir(300);
  await page.evaluate((html) => localStorage.setItem('catalogo_html', html), '<!DOCTYPE html><html><head><title>Boda</title></head><body><section data-gemini-id="portada"><h1>Nuestra boda</h1></section></body></html>');
  await page.goto(`${BASE}/editor?fromCatalogo=true&purchaseId=${servidor.planId}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => !!document.querySelector('.w-80 button[title="Guardar Invitación"]'), { timeout: 60000 });
  await dormir(1500);
  await page.evaluate(() => document.querySelector('.w-80 button[title="Guardar Invitación"]').click());
  await page.waitForFunction(() => !!document.querySelector('#aviso-reemplazo-titulo'), { timeout: 60000 });
  await dormir(400);
  const avisoEn = await page.evaluate(() => document.querySelector('[role="dialog"][aria-labelledby="aviso-reemplazo-titulo"]')?.innerText || '');
  for (const frase of ['Publish this design?', 'already has a published invitation', 'This link will stop working', 'My invitations', 'Save and replace', 'Continue without saving']) check(avisoEn.includes(frase), `aviso: "${frase}"`);
  check(sobran(avisoEn, ['Publicar este diseño', 'invitación publicada', 'dejará de abrirse', 'Guardar y reemplazar', 'Seguir sin guardar']).length === 0, 'aviso: nada en español');
  await page.evaluate(() => [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.innerText.trim() === 'Continue without saving')?.click());
  await dormir(400);

  console.log('\nAl volver a español');
  await page.evaluate(() => [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.innerText.trim() === 'Keep editing')?.click());
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await esperar('My Invitations');
  check(await idioma('es'), 'se elige "ES"');
  await esperar('Mis Invitaciones');
  await dormir(600);
  const panelEs2 = await texto();
  check(panelEs2.includes('Mi plan') && sobran(panelEs2, ['My Invitations', 'My plan', 'Log out']).length === 0, 'el panel vuelve al español');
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
