// Prueba en navegador real (Chromium) del paso 3 del asistente, "Datos y vista
// previa": lo que la persona escribe a la izquierda tiene que verse a la
// derecha, siempre y aunque el diseño no trajera esa sección.
//
// Lo que se reproduce (caso real reportado):
//   - el diseño no trae "corte de honor"; al agregar una dama, la sección
//     aparece y se ve (antes: "puedes agregarla en el editor");
//   - la vista previa tardaba o no se actualizaba: cada cambio enviaba y
//     devolvía el diseño completo con sus fotos incrustadas (varios megas) y
//     abortaba la petición anterior con cada tecla;
//   - al actualizarse, la vista se regresaba arriba y no se veía lo que se
//     acaba de escribir en una sección de abajo;
//   - el título decía "Datos de tu XV Años".
//
// La generación con IA se sustituye por un diseño armado con módulos del rack
// (no se gasta nada). La red va lenta a propósito (como un celular con mala
// señal), que es donde fallaba. Levanta sola un servidor de prueba con una
// copia temporal de la base de datos. Requiere `npm run build` previo.
//
//   node scripts/_test-asistente-paso3.mjs
import puppeteer from 'puppeteer';
import Database from 'better-sqlite3';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { iniciarServidorDePrueba } from './_test-helpers/servidor-de-prueba.mjs';

const servidor = await iniciarServidorDePrueba();
const BASE = servidor.baseUrl;
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'], protocolTimeout: 120000 });
let fallos = 0;
const check = (ok, nombre) => { if (!ok) fallos++; console.log(`  ${ok ? '✓' : '✗ FALLO'} ${nombre}`); };
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

// El plan de prueba no trae generaciones: se le dan aquí (solo en la copia temporal).
const db = new Database(servidor.dbFile);
db.prepare('UPDATE user_plans SET generation_credits = 5, invites_included = 5, iteration_credits = 10 WHERE user_id = ? AND purchase_id = ?').run(servidor.usuarioId, servidor.planId);
db.prepare('UPDATE invitations SET is_active = 0 WHERE user_id = ?').run(servidor.usuarioId);

// --- El diseño que "devolvió la IA": base de metamorfosis + sección de corte
// propia del contrato desde cero (los diseños generados ya traen todos los
// módulos; aquí se prueba el llenado progresivo y la vista previa). ---
const delRack = (id) => {
  const html = db.prepare('SELECT html_content FROM knowledge_base_modules WHERE module_id = ?').get(id).html_content;
  // Los módulos del rack traen su propio script con `const moduleMetadata`;
  // al combinarse en una misma página chocarían. La prueba no evalúa esos
  // scripts (el contrato desde cero prohíbe declaraciones globales repetidas).
  return html.slice(html.indexOf('<section'), html.lastIndexOf('</section>') + '</section>'.length)
    .replace(/<script[\s\S]*?<\/script>/gi, '');
};
const conIds = (seccion) => {
  const raiz = /<section\b[^>]*\bdata-gemini-id\s*=\s*["']([^"']+)["']/.exec(seccion)[1];
  return seccion.replace(/<([a-z0-9]+)([^>]*\bmemory_key="([^"]+)"[^>]*)>/g, (todo, tag, attrs, clave) => (/\bdata-gemini-id=/.test(attrs) ? todo : `<${tag}${attrs} data-gemini-id="${raiz}__${clave}">`));
};
// Los diseños reales llevan las fotos incrustadas: varios megas. Aquí una de 1.2 MB.
const FOTO = `data:image/jpeg;base64,${'QUJD'.repeat(300 * 1024)}`;
const CORTE = `<section data-gemini-id="corte-principal" data-ch-item>
  <h2 data-gemini-id="corte-titulo">Corte de honor</h2>
  <div><h3 data-gemini-id="corte-damas-titulo" memory_key="corte-damas-titulo">Damas</h3>
    <ul><li data-ch-item><span memory_key="corte-damas-1" data-gemini-id="corte-damas-1">Dama 1</span></li><li data-ch-item><span memory_key="corte-damas-2" data-gemini-id="corte-damas-2">Dama 2</span></li></ul></div>
  <div><h3 data-gemini-id="corte-chambelanes-titulo" memory_key="corte-chambelanes-titulo">Chambelanes</h3>
    <ul><li data-ch-item><span memory_key="corte-chambelanes-1" data-gemini-id="corte-chambelanes-1">Chambelán 1</span></li><li data-ch-item><span memory_key="corte-chambelanes-2" data-gemini-id="corte-chambelanes-2">Chambelán 2</span></li></ul></div>
  <img data-im-photo-slot="corte" src="/img/xv-años/corte-prueba.jpg" alt="Corte de honor" style="width:80px;height:60px;object-fit:cover">
</section>`;
const SECCIONES = ['portada', 'padres', 'countdown', 'itinerario', 'ubicacion', 'padrinos', 'detalles'].map((t) => conIds(delRack(`sf-metamorfosis-${t}`)));
SECCIONES.splice(SECCIONES.findIndex((s) => s.includes('data-gemini-id="ubicacion-mapa"')), 0, CORTE);
const DISENO = '<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>XV</title>'
  + '<style>:root{--primary-color:#9354b6;--secondary-color:#b89a63;--bg-color:#ffffff;--text-color:#111111;--font-base:"Cormorant Garamond",serif}'
  + `.mm-portada{background-image:linear-gradient(rgba(0,0,0,.35),rgba(0,0,0,.35)),url('${FOTO}')}</style></head><body>\n`
  + SECCIONES.join('\n').replace(/(<section[^>]*data-gemini-id="portada-nombre"[^>]*>)/, `$1<img data-prueba-foto src="${FOTO}" alt="Foto de prueba">`)
  + '\n</body></html>';

/** Una página del asistente con la generación sustituida y la red lenta. */
async function abrirAsistente({ idioma = 'es', redLenta = true } = {}) {
  const page = await browser.newPage();
  const estado = { llenados: [], enVuelo: 0, maxEnVuelo: 0, fallidos: 0, generaciones: 0, errores: [] };
  const esLlenado = (q) => q.url().includes('/api/compose/fill') && q.method() === 'POST';
  /** La anotación de una petición. Llega dos veces (por la página y por el
   *  protocolo, en cualquier orden): la segunda completa a la primera. */
  const anotar = (de, llenar) => {
    const previa = estado.llenados.find((x) => x.medio && x.medio !== de);
    const r = previa || { t0: Date.now(), t1: null, estado: 'en vuelo', medio: de };
    if (previa) r.medio = null; else estado.llenados.push(r);
    llenar(r);
    return r;
  };
  page.on('request', (q) => {
    if (!esLlenado(q)) return;
    estado.enVuelo += 1;
    estado.maxEnVuelo = Math.max(estado.maxEnVuelo, estado.enVuelo);
    anotar('pagina', (r) => { r.bytes = (q.postData() || '').length; });
  });
  page.on('requestfinished', (q) => { if (esLlenado(q)) { estado.enVuelo -= 1; const r = estado.llenados.find((x) => x.t1 === null); if (r) { r.t1 = Date.now(); r.estado = 'ok'; } } });
  page.on('requestfailed', (q) => { if (esLlenado(q)) { estado.enVuelo -= 1; estado.fallidos += 1; const r = estado.llenados.find((x) => x.t1 === null); if (r) { r.t1 = Date.now(); r.estado = 'falló'; } } });
  page.on('pageerror', (e) => estado.errores.push(String(e).slice(0, 160)));
  await page.setCookie({ name: 'auth_token', value: servidor.token, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' });
  await page.evaluateOnNewDocument((lang) => {
    try { localStorage.setItem('im_editor_onboarded', '1'); if (lang === 'en') localStorage.setItem('im_lang', 'en'); } catch { /* privado */ }
  }, idioma);
  await page.setViewport({ width: 1366, height: 900 });
  // La red lenta se le pone al navegador por su protocolo (bytes por segundo).
  const cdp = await page.createCDPSession();
  // Tiempos de cada actualización de la vista previa según el navegador:
  // cuándo salió, cuándo contestó el servidor y cuándo terminó de bajar.
  await cdp.send('Network.enable');
  // Solo la generación se sustituye; las demás peticiones viajan normales.
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*generate-html*', requestStage: 'Request' }] });
  cdp.on('Fetch.requestPaused', (e) => {
    estado.generaciones += 1;
    cdp.send('Fetch.fulfillRequest', { requestId: e.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify({ html: DISENO })).toString('base64') });
  });
  cdp.on('Network.requestWillBeSent', (e) => { if (e.request.url.includes('/api/compose/fill') && e.request.method === 'POST') anotar('protocolo', (r) => { r.cdp0 = e.timestamp; r.id = e.requestId; }); });
  cdp.on('Network.responseReceived', (e) => { if (e.response.url.includes('/api/compose/fill')) { const r = estado.llenados.find((x) => x.id === e.requestId); if (r) { r.cdp1 = e.timestamp; r.estadoHttp = e.response.status; } } });
  cdp.on('Network.loadingFinished', (e) => { const r = estado.llenados.find((x) => x.id === e.requestId); if (r) { r.cdp2 = e.timestamp; r.bajados = e.encodedDataLength; } });
  cdp.on('Network.loadingFailed', (e) => { const r = estado.llenados.find((x) => x.id === e.requestId); if (r) { r.cdp2 = e.timestamp; r.falloRed = e.errorText; } });
  const red = (subida, bajada, latencia) => cdp.send('Network.emulateNetworkConditions', { offline: false, latency: latencia, downloadThroughput: bajada, uploadThroughput: subida });

  const tocar = async (texto) => page.evaluate((t) => {
    const b = [...document.querySelectorAll('button')].find((x) => x.offsetParent !== null && !x.disabled && x.innerText.trim() === t);
    if (!b) return false;
    b.click();
    return true;
  }, texto);
  const esperarTexto = (texto, timeout = 60000) => page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, texto);
  const escribir = (selector, valor) => page.evaluate(({ selector, valor }) => {
    const el = document.querySelector(selector);
    if (!el) return false;
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, valor);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }, { selector, valor });
  /** Escribe letra por letra, sin pausas largas (como quien teclea un nombre). */
  const teclear = async (selector, valor) => {
    let actual = '';
    for (const c of valor) { actual += c; await escribir(selector, actual); await dormir(25); }
  };
  /** El marco de la vista previa (un iframe "sandbox"; se llega por el protocolo
   *  del navegador). Aparece cuando llega la primera actualización. */
  const marcoVista = async (timeout = 40000) => {
    const t0 = Date.now();
    for (;;) {
      const f = page.frames().find((x) => x.url() === 'about:srcdoc');
      if (f) return f;
      if (Date.now() - t0 > timeout) throw new Error('La vista previa nunca apareció');
      await dormir(100);
    }
  };
  const vista = async () => marcoVista();
  const textoDeLaVista = async () => (await marcoVista()).evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  /** Espera a que se cumpla algo dentro de la vista previa. Se pregunta y se
   *  vuelve a preguntar (la vista se recarga entera con cada cambio). */
  const esperarEnVista = async (predicado, arg, timeout = 40000) => {
    const t0 = Date.now();
    for (;;) {
      const f = page.frames().find((x) => x.url() === 'about:srcdoc');
      if (f) {
        try { if (await f.evaluate(predicado, arg)) return; } catch { /* se está recargando */ }
      }
      if (Date.now() - t0 > timeout) {
        throw new Error(`La vista previa no llegó a mostrar el cambio en ${timeout / 1000} s. Peticiones: ` + estado.llenados.map((x) => `${(x.bytes / 1024).toFixed(0)}KB/${x.estado}/${x.t1 ? ((x.t1 - x.t0) / 100).toFixed(1) + 's' : '-'}`).join(' '));
      }
      await dormir(120);
    }
  };
  /** Espera a que la vista previa muestre el texto y devuelve cuánto tardó desde `desde`. */
  const verEnVista = async (texto, desde) => {
    await esperarEnVista((t) => document.body.innerText.replace(/\s+/g, ' ').includes(t), texto);
    return Date.now() - desde;
  };

  await page.goto(`${BASE}/editor?purchaseId=${servidor.planId}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await esperarTexto(idioma === 'en' ? 'What are you celebrating?' : '¿Qué vas a celebrar?');
  await page.waitForFunction((t) => [...document.querySelectorAll('button')].some((x) => x.offsetParent !== null && x.innerText.trim().startsWith(t)), { timeout: 60000 }, idioma === 'en' ? 'Sweet Fifteen' : 'XV');
  await page.evaluate((t) => { const b = [...document.querySelectorAll('button')].find((x) => x.offsetParent !== null && x.innerText.trim().startsWith(t)); b?.click(); }, idioma === 'en' ? 'Sweet Fifteen' : 'XV');
  await esperarTexto(idioma === 'en' ? 'Tell us how you want it' : 'Cuéntanos cómo la quieres');
  await escribir('#brief', 'De princesa, con rosa, dorado y brillos');
  await dormir(300);
  await tocar(idioma === 'en' ? 'Continue with my details' : 'Continuar con mis datos');
  await page.waitForFunction(() => !!document.querySelector('#f-ubicaciones-0-lugar'), { timeout: 60000 });
  // 400 KB/s de subida y 120 ms de latencia: como un celular con mala señal.
  if (redLenta) await red(400 * 1024, 2 * 1024 * 1024, 120);
  return { page, estado, red, tocar, esperarTexto, escribir, teclear, vista, textoDeLaVista, esperarEnVista, verEnVista };
}

try {
  const { page, estado, red, tocar, escribir, teclear, vista, textoDeLaVista, esperarEnVista, verEnVista } = await abrirAsistente();
  try {
    console.log('\nEl título del paso ya no depende del evento');
    const titulo = await page.$eval('#t-details', (el) => el.innerText.replace(/\s+/g, ' ').trim());
    check(titulo.startsWith('Datos de tu evento'), `dice "Datos de tu evento" (antes: "Datos de tu XV Años") → "${titulo}"`);
    check(!/no tiene sección para|puedes agregarlas en el editor/i.test(await page.evaluate(() => document.body.innerText)), 'con el formulario aún vacío no avisa de secciones que faltan');

    console.log('\nLa vista previa aparece con el diseño (red lenta)');
    const t0 = Date.now();
    await esperarEnVista(() => !!document.querySelector('[data-gemini-id^="portada-"]'));
    const primera = Date.now() - t0;
    check(primera < 30000, `la vista previa carga (${(primera / 1000).toFixed(1)} s)`);
    const foto = await (await vista()).evaluate(() => { const i = document.querySelector('[data-prueba-foto]'); return i ? (i.getAttribute('src') || '').slice(0, 40) : 'no está'; });
    check(foto.startsWith('data:image/jpeg;base64,QUJD'), `la foto del diseño (1.2 MB) está en la vista previa, entera (${foto}…)`);
    check(!(await (await vista()).evaluate(() => document.documentElement.outerHTML.includes('imimg-'))), 'y no quedó ninguna ficha de foto sin cambiar');

    console.log('\nEscribir el lugar: se ve a la derecha');
    let desde = Date.now();
    check(await escribir('#f-ubicaciones-0-lugar', 'Salón Las Palmas'), 'se escribe el lugar');
    const tLugar = await verEnVista('Salón Las Palmas', desde);
    check(tLugar < 12000, `la vista previa lo muestra (${(tLugar / 1000).toFixed(1)} s con una red de 400 KB/s de subida)`);

    console.log('\nUna persona en el corte de honor: la sección aparece aunque el diseño no la traía');
    check(await tocar('Agregar dama'), 'se agrega una dama al formulario');
    await page.waitForFunction(() => !!document.querySelector('#f-damas-0-nombre'), { timeout: 15000 });
    desde = Date.now();
    await teclear('#f-damas-0-nombre', 'Regina Valentina');
    await esperarEnVista(() => {
      const s = document.querySelector('section[data-gemini-id^="corte-"]');
      return !!s && /Regina Valentina/.test(s.innerText) && s.offsetHeight > 0;
    });
    const tCorte = Date.now() - desde;
    const corte = await (await vista()).evaluate(() => {
      const s = document.querySelector('section[data-gemini-id^="corte-"]');
      const orden = [...document.body.children].filter((n) => n.tagName === 'SECTION').map((n) => n.getAttribute('data-gemini-id'));
      return { id: s.getAttribute('data-gemini-id'), editables: s.querySelectorAll('[memory_key]').length, conId: s.querySelectorAll('[memory_key][data-gemini-id]').length, foto: (s.querySelector('img')?.getAttribute('src') || '').slice(0, 30), orden };
    });
    check(tCorte < 12000, `aparece en la vista previa con su nombre (${(tCorte / 1000).toFixed(1)} s)`);
    check(corte.id === 'corte-principal', `…y es la del mismo juego que el diseño (${corte.id})`);
    check(corte.editables > 0 && corte.editables === corte.conId, `…con todos sus textos listos para el editor (${corte.conId} de ${corte.editables})`);
    check(corte.foto.startsWith('/img/xv-años/'), `…y con foto local del evento (${corte.foto}…)`);
    check(corte.orden.indexOf('corte-principal') > corte.orden.indexOf('portada-nombre') && corte.orden.indexOf('corte-principal') < corte.orden.indexOf('ubicacion-mapa'), `…colocada donde le toca: antes de la ubicación, como en el plan del evento (${corte.orden.join(' > ')})`);

    console.log('\nPadrinos y mis papás también se ven');
    desde = Date.now();
    check(await escribir('#f-padres-0-nombre', 'Mamá de Regina') && await escribir('#f-padres-1-nombre', 'Papá de Regina'), 'se escriben los papás');
    check(await tocar('Agregar padrinos'), 'se agregan padrinos');
    await page.waitForFunction(() => !!document.querySelector('#f-padrinos-0-nombres'), { timeout: 15000 });
    await escribir('#f-padrinos-0-nombres', 'Ana y Luis Padrinos');
    await esperarEnVista(() => {
      const t = (sel) => document.querySelector(sel)?.innerText || '';
      return /Mamá de Regina/.test(t('section[data-gemini-id^="padres-"]')) && /Papá de Regina/.test(t('section[data-gemini-id^="padres-"]')) && /Ana y Luis Padrinos/.test(t('section[data-gemini-id^="padrinos-"]'));
    });
    check(true, `los tres nombres aparecen en sus secciones (${((Date.now() - desde) / 1000).toFixed(1)} s)`);

    console.log('\nLa vista no se regresa arriba al actualizarse');
    const cargarDelTodo = () => esperarEnVista(() => document.readyState === 'complete');
    await cargarDelTodo();
    await dormir(400);
    await (await vista()).evaluate(() => { document.documentElement.style.scrollBehavior = 'auto'; window.scrollTo(0, 700); });
    await dormir(500);
    const antes = await (await vista()).evaluate(() => Math.round(window.scrollY));
    desde = Date.now();
    await escribir('#f-ubicaciones-0-lugar', 'Salón Las Palmas Norte');
    await verEnVista('Salón Las Palmas Norte', desde);
    await dormir(700);
    const alVuelo = await (await vista()).evaluate(() => Math.round(window.scrollY));
    await cargarDelTodo();
    await dormir(600);
    const despues = await (await vista()).evaluate(() => Math.round(window.scrollY));
    check(antes > 400 && Math.abs(despues - antes) < 80, `la vista sigue donde la persona la dejó (estaba a ${antes}px, quedó a ${despues}px)`);
    check((await textoDeLaVista()).includes('Salón Las Palmas Norte'), `…y ya con el texto nuevo (antes de cargar del todo ya estaba a ${alVuelo}px)`);

    console.log('\nSe escribe rápido y seguido: nada se pierde ni se queda viejo');
    const nAntes = estado.llenados.length;
    desde = Date.now();
    await teclear('#f-nombre', 'Regina Valentina López');
    await verEnVista('Regina Valentina López', desde);
    check(true, `el nombre completo llega a la vista previa (${((Date.now() - desde) / 1000).toFixed(1)} s, ${estado.llenados.length - nAntes} petición(es) para ${'Regina Valentina López'.length} cambios)`);
    // Un cambio mientras viaja el anterior: va detrás, no encima.
    const n1 = estado.llenados.length;
    await escribir('#f-ubicaciones-0-lugar', 'Salón Las Palmas Norte 2');
    for (let i = 0; i < 160 && estado.enVuelo < 1; i++) await dormir(50); // salió la petición (con la red lenta tarda)
    const viajando = estado.enVuelo;
    await escribir('#f-padres-0-nombre', 'Mamá Vero');
    await esperarEnVista(() => document.body.innerText.includes('Salón Las Palmas Norte 2') && document.body.innerText.includes('Mamá Vero'), { timeout: 40000 });
    check(viajando === 1, `un cambio escrito mientras viaja el anterior también llega (${estado.llenados.length - n1} peticiones, ninguna encima de otra)`);

    const final = await (await vista()).evaluate(() => document.documentElement.outerHTML);
    for (const texto of ['Regina Valentina López', 'Salón Las Palmas Norte 2', 'Mamá Vero', 'Papá de Regina', 'Ana y Luis Padrinos']) check(final.includes(texto), `la vista previa tiene "${texto}"`);
    check(!final.includes('imimg-') && final.includes('QUJDQUJD'), 'con todas sus fotos (ninguna ficha sin cambiar)');

    console.log('\nCómo viaja la vista previa');
    const cuerpos = estado.llenados.map((x) => x.bytes);
    check(cuerpos.every((b) => b < FOTO.length / 2), `${cuerpos.length} actualizaciones; la más grande pesa ${(Math.max(...cuerpos) / 1024).toFixed(0)} KB (el diseño con su foto pesa ${(DISENO.length / 1024 / 1024).toFixed(1)} MB)`);
    check(estado.maxEnVuelo === 1, `una petición a la vez (máximo simultáneas: ${estado.maxEnVuelo})`);
    check(estado.fallidos === 0, `ninguna se abortó a medio camino (${estado.fallidos} fallidas)`);
    console.log('    tiempos por petición (KB · subida+servidor / bajada): ' + estado.llenados.map((x) => `${(x.bytes / 1024).toFixed(0)}KB ${x.cdp0 && x.cdp1 ? ((x.cdp1 - x.cdp0)).toFixed(2) : '?'}s/${x.cdp1 && x.cdp2 ? (x.cdp2 - x.cdp1).toFixed(2) : '?'}s${x.falloRed ? ' ' + x.falloRed : ''}${x.estadoHttp && x.estadoHttp !== 200 ? ' HTTP' + x.estadoHttp : ''}`).join(' | '));
    const lentas = estado.llenados.filter((x) => x.estado === 'ok').map((x) => x.t1 - x.t0).sort((a, b) => a - b);
    check(lentas[lentas.length - 1] < 12000, `la más tardó ${(lentas[lentas.length - 1] / 1000).toFixed(1)} s (subida + servidor + bajada con red lenta)`);
    check(estado.generaciones === 1, `el diseño se generó una sola vez (${estado.generaciones})`);

    console.log('\n"Abrir en el editor": la invitación guardada trae todo');
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.innerText.includes('Abrir en el editor') && !b.disabled), { timeout: 60000 });
    await red(50 * 1024 * 1024, 50 * 1024 * 1024, 0); // la red vuelve a ser rápida
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.includes('Abrir en el editor') && !b.disabled)?.click());
    // El editor guarda el diseño del asistente como borrador en cuanto carga y
    // cambia la dirección a /editor/<archivo>.html.
    const asaArchivo = await page.waitForFunction(() => {
      const m = /^\/editor\/(invitation_\d+\.html)/.exec(location.pathname);
      return m ? m[1] : '';
    }, { timeout: 90000 });
    const archivo = await asaArchivo.jsonValue();
    const rutaGuardada = join(servidor.dataDir, 'storage', 'users', servidor.usuarioId, archivo);
    for (let i = 0; i < 100 && !existsSync(rutaGuardada); i++) await dormir(200);
    const guardada = existsSync(rutaGuardada) ? readFileSync(rutaGuardada, 'utf-8') : '';
    check(guardada.length > 1000, `la invitación quedó guardada como borrador en el editor (${archivo})`);
    for (const texto of ['Regina Valentina López', 'Salón Las Palmas Norte 2', 'Mamá Vero', 'Papá de Regina', 'Ana y Luis Padrinos']) check(guardada.includes(texto), `…y trae "${texto}"`);
    check(/data-gemini-id="corte-principal"/.test(guardada), '…con la sección de corte de honor');
    check(!guardada.includes('imimg-') && guardada.includes('QUJDQUJD'), '…y con la foto del diseño completa (sin fichas)');
    // Los datos del evento van guardados dentro de la invitación (el servicio
    // que la entrega a la app de confirmaciones los lee de ahí): uno solo, y
    // sigue ahí después del guardado que hace el editor. Aquí no se puso
    // fecha en el formulario: va vacía, nunca la de muestra del módulo.
    const bloques = guardada.match(/<script type="application\/json" id="invitation-event-data">[^<]*<\/script>/g) || [];
    let datosDelEvento = null;
    try { datosDelEvento = JSON.parse(bloques[0].slice(bloques[0].indexOf('>') + 1, -9)); } catch { /* sin bloque o roto */ }
    check(bloques.length === 1 && datosDelEvento?.event_date === null && datosDelEvento?.location_name === 'Salón Las Palmas Norte 2' && datosDelEvento?.festejados?.[0] === 'Regina Valentina López', `…y con sus datos de evento guardados dentro, uno solo (lugar "${datosDelEvento?.location_name}", festejado "${datosDelEvento?.festejados}", sin fecha porque no se puso)`);
    check(estado.errores.length === 0, `sin errores de JavaScript en la página${estado.errores.length ? ' → ' + estado.errores.slice(0, 3).join(' | ') : ''}`);
  } finally {
    await page.close();
  }

  console.log('\nEn inglés');
  const en = await abrirAsistente({ idioma: 'en', redLenta: false });
  try {
    const titulo = await en.page.$eval('#t-details', (el) => el.innerText.replace(/\s+/g, ' ').trim());
    check(titulo.startsWith('Details of your event'), `dice "Details of your event" (antes: "Details of your Wedding") → "${titulo}"`);
    check((await en.page.$eval('#t-details', (el) => el.parentElement.innerText)).includes('the preview updates as you type'), 'el texto de la vista previa también va en inglés');
  } finally {
    await en.page.close();
  }
} finally {
  try { db.close(); } catch { /* ya cerrada */ }
  await browser.close();
  await servidor.detener();
}
console.log(fallos === 0 ? '\nASISTENTE PASO 3 OK' : `\n${fallos} FALLO${fallos === 1 ? '' : 'S'}`);
process.exit(fallos === 0 ? 0 : 1);
