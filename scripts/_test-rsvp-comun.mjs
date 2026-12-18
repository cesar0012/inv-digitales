// Prueba: la confirmación de asistencia (RSVP) sin formulario en TODAS las
// invitaciones (server/rsvp.js y public/js/invitation-bridge.js).
//
//   node scripts/_test-rsvp-comun.mjs
//
// 1. Los 25 módulos de confirmación del rack, convertidos: sin formulario ni
//    campos, un solo botón (el del propio diseño), el aviso del enlace personal
//    y los textos del cliente intactos.
// 2. Cada módulo convertido en un navegador real: sin errores, los lienzos
//    decorativos se siguen pintando y el botón solo se ve dentro de la app.
// 3. El generador de verdad (HTTP): la fecha límite real en los diseños que la
//    nombran distinto, y la confirmación aparece por defecto cuando el plan la
//    incluye.
// 4. El enlace público de una invitación guardada ANTES del cambio (con
//    formulario): se entrega sin formulario, sin tocar el archivo.
// 5. La invitación dentro de la app (un iframe en el origen de la app):
//    avisos de listo y altura, un OPEN_RSVP por clic y por teclado, estados
//    RSVP_STATE / RSVP_CONFIRMED, mensajes de otros orígenes ignorados.
// 6. El editor: el acceso «Configurar RSVP» al final y la vista previa igual
//    que el enlace público.
import { readFileSync } from 'fs';
import http from 'node:http';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import { Script } from 'node:vm';
import { iniciarServidorDePrueba } from './_test-helpers/servidor-de-prueba.mjs';

const RAIZ = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(RAIZ);

const require = createRequire(import.meta.url);
const puppeteer = require('puppeteer');
const { parseHTML } = require('linkedom');
const Database = require('better-sqlite3');
const { APP_ORIGEN, PUENTE, aplicarRsvpComun } = await import('../server/rsvp.js');

let fallos = 0;
let corridos = 0;
const check = (ok, nombre, detalle = '') => {
  corridos++;
  if (!ok) fallos++;
  console.log(`  ${ok ? '✓' : '✗ FALLO'} ${nombre}${!ok && detalle ? ` — ${detalle}` : ''}`);
};
const seccion = (titulo) => console.log(`\n${titulo}`);
const iguales = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const NOTA = 'Para confirmar tu asistencia, abre el enlace personal que te enviaron los anfitriones.';
const CLAVE_QUE_SE_QUEDA = /^confirmacion-(?:texto|titulo|intro|nota|limite|fecha|fecha-limite|kicker|antetitulo|subtitulo|rotulo|lead|eyebrow|etiqueta|pase|evento|embarque|limite-texto|limite-fecha)$/;
const CLAVE_DE_ESTADO = /^confirmacion-(?:boton-(?:enviando|exito|listo|enviado|gracias)|gracias|exito|error|enviando|enviad|estado|respuesta|mensaje|status|aviso|confirmad|recibid)/;

// ---------------------------------------------------------------------------
// Los módulos del rack (solo lectura de la base local).
// ---------------------------------------------------------------------------
const soloLectura = new Database(join(RAIZ, 'server', 'database.sqlite'), { readonly: true });
const trozo = (h) => h.slice(h.indexOf('<section'), h.lastIndexOf('</section>') + 10);
const MODULOS = soloLectura.prepare("SELECT module_id, html_content FROM knowledge_base_modules WHERE is_active = 1 AND module_id LIKE 'sf-%' AND module_id LIKE '%-confirmacion' ORDER BY module_id").all()
  .map((m) => ({ id: m.module_id, nombre: m.module_id.replace(/^sf-/, '').replace('-confirmacion', ''), html: trozo(m.html_content) }));
const POR_JUEGO = new Map();
for (const m of soloLectura.prepare("SELECT module_id, html_content FROM knowledge_base_modules WHERE is_active = 1 AND module_id LIKE 'sf-%' ORDER BY module_id").all()) {
  const partes = m.module_id.split('-');
  const tipo = partes.pop();
  const juego = partes.slice(1).join('-');
  if (!POR_JUEGO.has(juego)) POR_JUEGO.set(juego, {});
  POR_JUEGO.get(juego)[tipo] = trozo(m.html_content);
}
soloLectura.close();

/** Texto de cada clave editable. Los botones de muestra (WhatsApp de demostración) se retiran. */
const textosPorClave = (html) => {
  const map = new Map();
  const { document } = parseHTML(html);
  for (const el of document.querySelectorAll('[memory_key]')) {
    const clave = el.getAttribute('memory_key');
    if (!map.has(clave) && !el.querySelector('a[href*="wa.me"]')) map.set(clave, String(el.textContent || '').replace(/\s+/g, ' ').trim());
  }
  return map;
};
/** Botones de confirmación que hay de verdad (no los selectores escritos en los estilos). */
const nAccion = (html) => parseHTML(html).document.querySelectorAll('[data-action="open-rsvp"]').length;
/** Etiquetas escritas con mayúscula interna (feTurbulence, linearGradient…): el navegador las necesita así. */
const SIN_SCRIPTS = new RegExp('<script[\\s\\S]*?</script>', 'g');
const etiquetasConMayuscula = (html) => {
  const nombres = html.replace(SIN_SCRIPTS, '').split('<').slice(1).map((t) => /^([a-zA-Z][\w-]*)/.exec(t)?.[1]).filter((t) => t && /[A-Z]/.test(t));
  return JSON.stringify([...new Set(nombres)].sort());
};

// ===========================================================================
let servidor = null;
try {
  seccion('1. Los módulos de confirmación del rack, convertidos');
  check(MODULOS.length >= 25, `hay ${MODULOS.length} módulos de confirmación en el rack`);
  const CONVERTIDOS = new Map();
  for (const m of MODULOS) {
    const nuevo = aplicarRsvpComun(m.html);
    CONVERTIDOS.set(m.nombre, nuevo);
    const { document } = parseHTML(nuevo);
    const raiz = document.querySelector('section');
    const botones = raiz ? [...raiz.querySelectorAll('[data-action="open-rsvp"]')] : [];
    const campos = raiz ? raiz.querySelectorAll('form, input, select, textarea, label, fieldset').length : -1;
    const nota = raiz ? raiz.querySelector('[data-rsvp-note]') : null;
    const original = textosPorClave(m.html);
    const quedan = textosPorClave(nuevo);
    const textosIntactos = [...quedan].every(([clave, texto]) => clave === 'confirmacion-boton' || !CLAVE_QUE_SE_QUEDA.test(clave) || original.get(clave) === texto);
    const sinEstados = ![...quedan.keys()].some((c) => CLAVE_DE_ESTADO.test(c));
    const svgOriginal = etiquetasConMayuscula(m.html);
    const svgNuevo = etiquetasConMayuscula(nuevo);
    const scripts = raiz ? [...raiz.querySelectorAll('script')].filter((s) => !s.getAttribute('src')) : [];
    const compilan = scripts.every((s) => { try { new Script(s.textContent || ''); return true; } catch { return false; } });
    const sinEnvio = scripts.every((s) => !/addEventListener\(\s*['"]submit['"]/.test(s.textContent || ''));
    const botonOriginal = /<button[^>]*type="submit"[^>]*>/i.exec(m.html)?.[0] || null;
    const claseOriginal = botonOriginal ? /class="([^"]*)"/.exec(botonOriginal)?.[1] : null;
    const botonDiseno = botonOriginal ? botones.length === 1 && claseOriginal === botones[0].getAttribute('class') : true;
    const ok = nuevo !== m.html && !!raiz && campos === 0 && botones.length === 1 && botones[0].getAttribute('type') === 'button'
      && !!nota && nota.textContent === NOTA && raiz.getAttribute('data-rsvp-comun') === '1' && !!raiz.getAttribute('aria-label')
      && textosIntactos && sinEstados && svgOriginal === svgNuevo && compilan && sinEnvio && botonDiseno
      && aplicarRsvpComun(nuevo) === nuevo;
    check(ok, `${m.nombre}: sin formulario, un botón del diseño, aviso, textos intactos, SVG y scripts bien`, JSON.stringify({ campos, botones: botones.length, nota: nota?.textContent, textosIntactos, sinEstados, svgOriginal, svgNuevo, compilan, sinEnvio, botonDiseno }));
  }
  // Lo que no es de confirmación no se toca.
  const sinConfirmacion = '<!DOCTYPE html><html lang="es"><body><section data-gemini-id="portada-nombre"><h1>Ana</h1></section><section data-gemini-id="ubicacion-lugar"><form action="/buscar"><input name="q"></form></section></body></html>';
  check(aplicarRsvpComun(sinConfirmacion) === sinConfirmacion, 'un diseño sin sección de confirmación no se toca (aunque tenga otro formulario)');
  const viejo = '<!DOCTYPE html><html lang="en"><head></head><body><section id="rsvp"><h2>RSVP</h2><form id="f"><label>Name <input name="nombre"></label><button type="submit">Send</button><button type="button">+</button><p>Thank you!</p></form></section></body></html>';
  const viejoConvertido = aplicarRsvpComun(viejo);
  check(viejoConvertido !== viejo && !/<form|<input|<label/i.test(viejoConvertido) && nAccion(viejoConvertido) === 1 && !/Thank you/.test(viejoConvertido)
    && /To confirm your attendance, open the personal link the hosts sent you\./.test(viejoConvertido) && /Confirm attendance/.test(viejoConvertido) && aplicarRsvpComun(viejoConvertido) === viejoConvertido,
    'un diseño antiguo de IA (formulario suelto, en inglés) también queda convertido, en su idioma');
  const noEsAsistencia = '<section id="confirmacion"><h2>Confirmación</h2><p>Sacramento</p></section>';
  check(aplicarRsvpComun(noEsAsistencia) === noEsAsistencia, 'una sección llamada "confirmación" que no es de asistencia (sin formulario ni claves) no se toca');

  seccion('2. Cada módulo convertido, en el navegador');
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-gpu'], protocolTimeout: 120000 });
  const pagina = (cuerpo, integrado) => `<!doctype html><html lang="es"${integrado ? ' data-rsvp-embed="1"' : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0">${cuerpo}</body></html>`;
  const medirModulo = async (cuerpo, integrado, espera) => {
    const page = await browser.newPage();
    const errores = [];
    page.on('pageerror', (e) => errores.push(String(e.message).slice(0, 140)));
    page.on('console', (msg) => { if (msg.type() === 'error') errores.push(String(msg.text()).slice(0, 140)); });
    await page.setViewport({ width: 430, height: 1400 });
    await page.setContent(pagina(cuerpo, integrado), { waitUntil: 'networkidle2', timeout: 30000 }).catch(() => {});
    await dormir(espera);
    const medida = await page.evaluate(() => {
      const seccion = document.querySelector('section');
      const estado = (el) => { if (!el) return 'noexiste'; const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0 || !r.width || !r.height ? 'oculto' : 'visible'; };
      return {
        lienzos: [...seccion.querySelectorAll('canvas')].map((c) => { try { const d = c.getContext('2d'); if (!d || !c.width || !c.height) return 'vacio'; const img = d.getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < img.length; i += 4 * 97) if (img[i]) return 'pintado'; return 'vacio'; } catch { return 'vacio'; } }),
        nota: estado(seccion.querySelector('[data-rsvp-note]')),
        boton: estado(seccion.querySelector('[data-action="open-rsvp"]')),
        ancho: document.documentElement.scrollWidth
      };
    }).catch(() => null);
    await page.close();
    return { errores, ...medida };
  };
  for (const m of MODULOS) {
    const original = await medirModulo(m.html, false, 4500);
    const publico = await medirModulo(CONVERTIDOS.get(m.nombre), false, 2500);
    const app = await medirModulo(CONVERTIDOS.get(m.nombre), true, 4500);
    const ok = original && publico && app && !publico.errores.length && !app.errores.length && iguales(original.lienzos, app.lienzos)
      && publico.nota === 'visible' && publico.boton === 'oculto' && app.nota === 'oculto' && app.boton === 'visible' && app.ancho <= 430;
    check(ok, `${m.nombre}: sin errores, lienzos iguales al original, aviso en el enlace público y botón dentro de la app`, JSON.stringify({ errores: [...new Set([...(publico?.errores || []), ...(app?.errores || [])])].slice(0, 2), lienzos: [original?.lienzos, app?.lienzos], publico: publico && [publico.nota, publico.boton], app: app && [app.nota, app.boton, app.ancho] }));
  }

  // =======================================================================
  seccion('3. El generador de verdad (HTTP)');
  const TOKEN_SERVICIO = 'token-servicio-de-prueba';
  servidor = await iniciarServidorDePrueba({ tokenDeServicio: TOKEN_SERVICIO });
  const BASE = servidor.baseUrl;
  const base = new Database(servidor.dbFile, { timeout: 5000 });
  const conRsvp = (valor) => {
    base.prepare("INSERT OR IGNORE INTO plan_config (plan_slug, plan_name, invites_included, generation_credits, iteration_credits, has_rsvp) VALUES ('prueba', 'Plan de prueba', 1, 0, 0, 0)").run();
    base.prepare('UPDATE plan_config SET has_rsvp = ? WHERE plan_slug = ?').run(valor ? 1 : 0, 'prueba');
  };
  const pedir = (metodo, ruta, { cuerpo, sesion = false, tokenServicio = null, crudo = false } = {}) => new Promise((resolver, rechazar) => {
    const texto = cuerpo !== undefined ? JSON.stringify(cuerpo) : null;
    const peticion = http.request(`${BASE}${ruta}`, {
      method: metodo, agent: false,
      headers: {
        ...(texto ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(texto) } : {}),
        ...(sesion ? { Authorization: `Bearer ${servidor.token}` } : {}),
        ...(tokenServicio ? { Authorization: `Bearer ${tokenServicio}` } : {})
      }
    }, (respuesta) => {
      const trozos = [];
      respuesta.on('data', (trozo) => trozos.push(trozo));
      respuesta.on('end', () => {
        const textoRespuesta = Buffer.concat(trozos).toString('utf8');
        resolver({ estado: respuesta.statusCode, cabeceras: respuesta.headers, cuerpo: crudo ? textoRespuesta : (() => { try { return JSON.parse(textoRespuesta); } catch { return null; } })() });
      });
      respuesta.on('error', rechazar);
    });
    peticion.on('error', rechazar);
    if (texto) peticion.write(texto);
    peticion.end();
  });
  const conIds = (html, tipo) => {
    const raiz = /<section\b[^>]*\bdata-gemini-id\s*=\s*["']([^"']+)["']/.exec(html);
    const idRaiz = raiz ? raiz[1] : tipo;
    return html.replace(/<([a-z0-9]+)([^>]*\bmemory_key="([^"]+)"[^>]*)>/g, (todo, tag, attrs, clave) => (/\bdata-gemini-id=/.test(attrs) ? todo : `<${tag}${attrs} data-gemini-id="${idRaiz}__${clave}">`));
  };
  const disenioDelRack = (juego, tipos) => `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"></head><body>\n${tipos.map((t) => conIds(POR_JUEGO.get(juego)[t], t)).join('\n')}\n</body></html>`;
  const llenar = async (html, data) => (await pedir('POST', '/api/compose/fill', { sesion: true, cuerpo: { html, eventType: 'quinceanera', data, purchaseId: String(servidor.planId) } })).cuerpo;
  const DATOS = { nombre: 'Regina Valentina', fecha: '2027-03-20', hora: '18:00', fecha_limite: '2027-03-12', ubicaciones: [{ tipo: 'Recepción', lugar: 'Salón Las Palmas', direccion: 'Av. de la Luna 12', hora: '18:00' }] };

  // a) La fecha límite real en los diseños que la nombran distinto.
  conRsvp(true);
  const PLAZOS = {
    bosque: ['19 de mayo de 2027'], 'bajo-el-mar': ['13 de febrero de 2027', 'datetime="2027-02-13"'], invierno: ['20 de diciembre de 2026'],
    carnaval: ['15 de enero de 2027'], vaquera: ['datetime="2027-03-01"', '1 de marzo'], gotico: ['datetime="2027-09-30"', '30 de septiembre'], elegancia: ['15 de abril de 2027']
  };
  // Frases que solo acompañan al día: con fecha se quedan, sin fecha se van.
  const FRASES = { vaquera: ['Favor de confirmar antes del'] };
  for (const [juego, muestras] of Object.entries(PLAZOS)) {
    const conFecha = (await llenar(disenioDelRack(juego, ['portada', 'ubicacion', 'confirmacion']), DATOS)).html;
    const sinFecha = (await llenar(disenioDelRack(juego, ['portada', 'ubicacion', 'confirmacion']), { ...DATOS, fecha_limite: '' })).html;
    check(!!conFecha && conFecha.includes('12 de marzo de 2027') && muestras.every((s) => !conFecha.includes(s)), `${juego}: la fecha límite que se ve es la del cliente, no la de ejemplo`, muestras.filter((s) => conFecha?.includes(s)).join(' | '));
    check(!!conFecha && (!FRASES[juego] || FRASES[juego].every((s) => conFecha.includes(s))), `${juego}: con fecha, la frase que acompaña al día se conserva`);
    check(!!sinFecha && [...muestras, ...(FRASES[juego] || [])].every((s) => !sinFecha.includes(s)) && !sinFecha.includes('12 de marzo de 2027'), `${juego}: sin fecha límite no queda ni el día ni la frase`, [...muestras, ...(FRASES[juego] || [])].filter((s) => sinFecha?.includes(s)).join(' | '));
    check(/Para confirmar tu asistencia, abre el enlace personal/.test(conFecha) && !/<form\b/i.test(conFecha) && nAccion(conFecha) === 1, `${juego}: la invitación generada ya sale sin formulario y con el botón`);
  }
  // b) La confirmación aparece por defecto cuando el plan la incluye.
  const sinSeccion = disenioDelRack('elegancia', ['portada', 'ubicacion']);
  conRsvp(false);
  const planSin = (await llenar(sinSeccion, { nombre: 'Regina Valentina', fecha: '2027-03-20', ubicaciones: DATOS.ubicaciones })).html;
  check(!/data-gemini-id="confirmacion|data-rsvp-comun/.test(planSin), 'plan sin RSVP: la confirmación no se agrega');
  conRsvp(true);
  const planCon = await llenar(sinSeccion, { nombre: 'Regina Valentina', fecha: '2027-03-20', ubicaciones: DATOS.ubicaciones });
  check((planCon.report.agregadas || []).some((a) => a.type === 'confirmacion') && /data-rsvp-comun="1"/.test(planCon.html) && nAccion(planCon.html) === 1 && /enlace personal para confirmar tu asistencia/.test(planCon.html),
    'plan con RSVP: la confirmación se agrega sola del rack, sin que el cliente llene nada de esa sección');
  const yaTraia = await llenar(disenioDelRack('acuarela', ['portada', 'ubicacion', 'confirmacion']), { nombre: 'Regina Valentina', fecha: '2027-03-20', ubicaciones: DATOS.ubicaciones });
  check(nAccion(yaTraia.html) === 1 && !/<form\b/i.test(yaTraia.html) && !/<input\b/i.test(yaTraia.html), 'plan con RSVP y diseño que ya traía la sección: queda con el botón y sin campos aunque el cliente no llenó nada');
  const textoSolo = await llenar(disenioDelRack('premium', ['portada', 'ubicacion', 'confirmacion']), { ...DATOS });
  check(nAccion(textoSolo.html) === 1 && !/wa\.me\/5210/.test(textoSolo.html), 'diseño de solo texto (premium): recibe el botón y no conserva enlaces de muestra');

  // =======================================================================
  seccion('4. Una invitación guardada antes del cambio (con formulario)');
  const GUARDADA = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>Prueba</title></head><body>\n${conIds(POR_JUEGO.get('elegancia').confirmacion, 'confirmacion')}\n</body></html>`;
  const creada = (await pedir('POST', '/api/invitations', { sesion: true, cuerpo: { htmlContent: GUARDADA, eventType: 'quinceanera', purchaseId: String(servidor.planId) } })).cuerpo;
  if (!creada?.filename) throw new Error(`No se creó la invitación de prueba: ${JSON.stringify(creada)}`);
  const lista = async () => ((await pedir('GET', `/api/service/users/${servidor.usuarioId}`, { tokenServicio: TOKEN_SERVICIO })).cuerpo?.invitations) || [];
  let guardada = (await lista()).find((i) => i.filename === creada.filename);
  if (guardada && guardada.is_active !== 1) await pedir('PATCH', `/api/invitations/${guardada.id}/activate`, { sesion: true });
  guardada = (await lista()).find((i) => i.filename === creada.filename);
  check(!!guardada && guardada.is_active === 1 && guardada.embed_url === `${guardada.public_url}?embed=true`, 'la invitación de prueba está publicada y su embed_url termina en ?embed=true');
  const slug = guardada.slug;
  const publica = await pedir('GET', `/${slug}`, { crudo: true });
  const integrada = await pedir('GET', `/${slug}?embed=true`, { crudo: true });
  const anterior = await pedir('GET', `/i/${slug}`, { crudo: true });
  const CSP = 'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms';
  check(publica.estado === 200 && !/<form\b|<input\b|<select\b|<textarea\b/i.test(publica.cuerpo) && publica.cuerpo.includes(NOTA) && nAccion(publica.cuerpo) === 1
    && publica.cuerpo.includes(PUENTE) && publica.cuerpo.includes('data-rsvp-comun="1"') && /em-rsvp__btn/.test(publica.cuerpo),
    `enlace público /${slug}: se entrega sin formulario, con el aviso, el botón del diseño y el puente`);
  check(publica.cabeceras['content-security-policy'] === CSP && publica.cabeceras['x-frame-options'] === undefined && /noindex/.test(publica.cabeceras['x-robots-tag'] || ''),
    'enlace público: misma política de sandbox de siempre, sin X-Frame-Options, sin indexar');
  check(integrada.estado === 200 && integrada.cabeceras['content-security-policy'] === `${CSP}; frame-ancestors 'self' ${APP_ORIGEN}` && integrada.cabeceras['x-frame-options'] === undefined
    && integrada.cuerpo.includes('data-rsvp-modo') && integrada.cuerpo.indexOf('data-rsvp-modo') < integrada.cuerpo.indexOf('<body') && integrada.cuerpo.includes('data-rsvp-integrado'),
    'vista integrada (?embed=true): la app puede contenerla (frame-ancestors), sin X-Frame-Options, y el modo se decide antes del primer pintado');
  check(!publica.cuerpo.includes('data-rsvp-modo'), 'el enlace público no lleva el modo integrado');
  check(anterior.estado === 200 && !/<form\b/i.test(anterior.cuerpo) && anterior.cuerpo.includes(NOTA), 'el enlace anterior /i/… se entrega igual');
  const enDisco = readFileSync(join(servidor.dataDir, 'storage', 'users', String(servidor.usuarioId), creada.filename), 'utf-8');
  check(/<form\b/.test(enDisco) && !enDisco.includes('data-rsvp-comun'), 'el archivo guardado no se modifica: la conversión es al entregarlo');
  const puente = await pedir('GET', PUENTE, { crudo: true });
  check(puente.estado === 200 && /javascript/.test(puente.cabeceras['content-type'] || '') && /OPEN_RSVP/.test(puente.cuerpo) && /INVITATION_RESIZE/.test(puente.cuerpo) && /INVITATION_READY/.test(puente.cuerpo), `el script compartido ${PUENTE} está disponible`);

  // =======================================================================
  seccion('5. La invitación dentro de la app');
  // La app y el generador, cada uno en su dirección real pero sin salir a
  // internet: lo que pide el navegador se responde desde el servidor de prueba.
  const GENERADOR = 'https://generador.invitacionesmodernas.com';
  const AJENO = 'https://otro-sitio.example';
  const anfitrion = (src) => `<!doctype html><html><body style="margin:0;background:#dde"><div style="font:12px monospace;padding:4px">anfitrión</div>
<iframe id="inv" title="invitación" src="${src}" style="width:430px;height:600px;border:0"></iframe>
<script>
  window.mensajes = [];
  window.addEventListener('message', function (e) {
    var d = e.data || {};
    window.mensajes.push({ tipo: d.type, altura: d.height, origen: e.origin, delIframe: e.source === document.getElementById('inv').contentWindow, claves: Object.keys(d) });
  });
</script></body></html>`;
  const conDireccionesReales = async (page, paginas) => {
    await page.setRequestInterception(true);
    page.on('request', async (peticion) => {
      const url = peticion.url();
      try {
        const propia = Object.keys(paginas).find((origen) => url.startsWith(origen));
        if (propia) return peticion.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: paginas[propia] });
        if (url.startsWith(`${GENERADOR}/`)) {
          const r = await fetch(`${BASE}${url.slice(GENERADOR.length)}`);
          const cabeceras = {};
          for (const [k, v] of r.headers) if (!/^(content-encoding|transfer-encoding|content-length|connection)$/.test(k)) cabeceras[k] = v;
          return peticion.respond({ status: r.status, headers: cabeceras, body: Buffer.from(await r.arrayBuffer()) });
        }
        return peticion.continue();
      } catch { return peticion.abort(); }
    });
  };
  const page = await browser.newPage();
  const erroresAnfitrion = [];
  page.on('pageerror', (e) => erroresAnfitrion.push(String(e.message).slice(0, 160)));
  await conDireccionesReales(page, { [APP_ORIGEN]: anfitrion(`${GENERADOR}/${slug}?embed=true`) });
  await page.setViewport({ width: 900, height: 900 });
  await page.goto(`${APP_ORIGEN}/prueba-rsvp`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const mensajes = () => page.evaluate(() => window.mensajes);
  const esperar = async (condicion, ms = 15000) => { const fin = Date.now() + ms; while (Date.now() < fin) { const m = await mensajes(); if (condicion(m)) return m; await dormir(200); } return mensajes(); };
  const deTipo = (m, tipo) => m.filter((x) => x.tipo === tipo);
  const m = await esperar((x) => deTipo(x, 'INVITATION_RESIZE').length > 0 && x.length >= 4, 20000);
  const marco = page.frames().find((f) => f.url().includes('embed=true'));
  const listo = deTipo(m, 'INVITATION_READY');
  const alturas = deTipo(m, 'INVITATION_RESIZE');
  check(listo.length === 1 && iguales(listo[0].claves, ['type']), 'avisa INVITATION_READY una sola vez, sin más datos', JSON.stringify(listo));
  const altoReal = await marco.evaluate(() => Math.ceil(document.body.getBoundingClientRect().height));
  check(alturas.length >= 1 && alturas.every((a) => Number.isInteger(a.altura) && a.altura > 0 && iguales([...a.claves].sort(), ['height', 'type'])) && Math.abs(alturas[alturas.length - 1].altura - altoReal) <= 2,
    `informa su altura (INVITATION_RESIZE): última ${alturas.at(-1)?.altura}px, contenido ${altoReal}px`);
  check(m.length > 0 && m.every((x) => x.delIframe), 'los avisos vienen de la ventana del iframe (event.source)');
  check(m.length > 0 && m.every((x) => x.origen === 'null'), 'los avisos llegan con origin "null": la invitación se sirve en sandbox (la app valida con event.source)');
  const ver = () => marco.evaluate(() => {
    const seccion = document.querySelector('[data-rsvp-comun]');
    const boton = seccion.querySelector('[data-action="open-rsvp"]');
    const nota = seccion.querySelector('[data-rsvp-note]');
    const estado = (el) => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0 || !r.width || !r.height ? 'oculto' : 'visible'; };
    return { boton: estado(boton), nota: estado(nota), texto: boton.innerText.trim(), desactivado: boton.disabled, notaTexto: nota.textContent.trim(), tipo: boton.getAttribute('type') };
  });
  let v = await ver();
  check(v.boton === 'visible' && v.nota === 'oculto' && !v.desactivado && v.texto === 'Confirmar asistencia' && v.tipo === 'button', 'dentro de la app se ve el botón «Confirmar asistencia», listo para usarse', JSON.stringify(v));
  // Un OPEN_RSVP por clic.
  await marco.click('[data-action="open-rsvp"]');
  await esperar((x) => deTipo(x, 'OPEN_RSVP').length === 1);
  check(deTipo(await mensajes(), 'OPEN_RSVP').length === 1 && iguales(deTipo(await mensajes(), 'OPEN_RSVP')[0].claves, ['type']), 'un clic en el botón manda un solo OPEN_RSVP');
  // Teclado: Enter y espacio, uno por activación.
  await marco.focus('[data-action="open-rsvp"]');
  await page.keyboard.press('Enter');
  await esperar((x) => deTipo(x, 'OPEN_RSVP').length === 2);
  check(deTipo(await mensajes(), 'OPEN_RSVP').length === 2, 'Enter manda exactamente un OPEN_RSVP más');
  await page.keyboard.press('Space');
  await esperar((x) => deTipo(x, 'OPEN_RSVP').length === 3);
  check(deTipo(await mensajes(), 'OPEN_RSVP').length === 3, 'Espacio manda exactamente un OPEN_RSVP más');
  // El contenido cambia (una foto tardía): nueva altura.
  const antes = deTipo(await mensajes(), 'INVITATION_RESIZE').at(-1).altura;
  await marco.evaluate(() => { const alto = document.createElement('div'); alto.style.height = '700px'; alto.id = 'foto-tardia'; document.body.appendChild(alto); });
  await esperar((x) => deTipo(x, 'INVITATION_RESIZE').at(-1).altura >= antes + 690);
  const despues = deTipo(await mensajes(), 'INVITATION_RESIZE').at(-1).altura;
  check(despues >= antes + 690 && despues <= antes + 702, `si el contenido crece (foto tardía) informa la nueva altura: ${antes} → ${despues}px`);
  await marco.evaluate(() => document.getElementById('foto-tardia').remove());
  await esperar((x) => deTipo(x, 'INVITATION_RESIZE').at(-1).altura <= antes + 2);
  check(deTipo(await mensajes(), 'INVITATION_RESIZE').at(-1).altura <= antes + 2, 'si el contenido vuelve a bajar, informa la altura menor (sin hueco)');
  // Estados que manda la app.
  const mandar = (datos) => page.evaluate((d) => document.getElementById('inv').contentWindow.postMessage(d, '*'), datos).then(() => dormir(400));
  await mandar({ type: 'RSVP_STATE', status: 'closed', canRespond: false });
  v = await ver();
  check(v.boton === 'oculto' && v.nota === 'visible' && v.notaTexto === 'El plazo para confirmar ha terminado.', 'RSVP_STATE closed: el botón se oculta y se ve "El plazo para confirmar ha terminado."', JSON.stringify(v));
  await marco.click('[data-action="open-rsvp"]').catch(() => {});
  await dormir(400);
  check(deTipo(await mensajes(), 'OPEN_RSVP').length === 3, 'con el plazo vencido el botón no manda OPEN_RSVP');
  await mandar({ type: 'RSVP_STATE', status: 'disabled', canRespond: false });
  v = await ver();
  check(v.boton === 'oculto' && v.nota === 'oculto', 'RSVP_STATE disabled: sin botón ni aviso', JSON.stringify(v));
  await mandar({ type: 'RSVP_STATE', status: 'pending', canRespond: false });
  v = await ver();
  check(v.boton === 'visible' && v.desactivado === true && v.texto === 'Confirmar asistencia', 'RSVP_STATE pending sin permiso: el botón se ve pero desactivado', JSON.stringify(v));
  await mandar({ type: 'RSVP_STATE', status: 'pending', canRespond: true });
  v = await ver();
  check(v.boton === 'visible' && v.desactivado === false, 'RSVP_STATE pending con permiso: el botón vuelve a funcionar');
  await mandar({ type: 'RSVP_CONFIRMED', canRespond: true });
  v = await ver();
  check(v.texto === 'Modificar mi respuesta' && v.desactivado === false, 'RSVP_CONFIRMED: el botón pasa a «Modificar mi respuesta» sin recargar');
  await marco.click('[data-action="open-rsvp"]');
  await esperar((x) => deTipo(x, 'OPEN_RSVP').length === 4);
  check(deTipo(await mensajes(), 'OPEN_RSVP').length === 4, 'con la respuesta guardada, el botón sigue mandando un OPEN_RSVP por clic');
  // Mensajes que no vienen de la app: se ignoran.
  const falsos = [
    { origin: 'https://otro-lado.example', source: 'parent', datos: { type: 'RSVP_STATE', status: 'closed', canRespond: false } },
    { origin: APP_ORIGEN, source: 'self', datos: { type: 'RSVP_STATE', status: 'closed', canRespond: false } },
    { origin: APP_ORIGEN, source: 'parent', datos: { type: 'OPEN_QR' } }
  ];
  for (const f of falsos) {
    await marco.evaluate((f) => {
      window.dispatchEvent(new MessageEvent('message', { origin: f.origin, source: f.source === 'parent' ? window.parent : window, data: f.datos }));
    }, f);
  }
  await dormir(400);
  v = await ver();
  check(v.boton === 'visible' && v.texto === 'Modificar mi respuesta', 'mensajes de otro origen, de otra ventana o desconocidos se ignoran', JSON.stringify(v));
  check(erroresAnfitrion.length === 0, 'sin errores de script en la página que contiene la invitación', erroresAnfitrion.join(' | '));
  await page.close();
  // a) Abierta directo en una pestaña: comportamiento público.
  const directa = await browser.newPage();
  await directa.setViewport({ width: 430, height: 900 });
  await directa.goto(`${BASE}/${slug}?embed=true`, { waitUntil: 'networkidle2', timeout: 30000 }).catch(() => {});
  await dormir(800);
  const sola = await directa.evaluate(() => {
    const boton = document.querySelector('[data-action="open-rsvp"]');
    const nota = document.querySelector('[data-rsvp-note]');
    const estado = (el) => getComputedStyle(el).display === 'none' ? 'oculto' : 'visible';
    return { boton: estado(boton), nota: estado(nota), formularios: document.querySelectorAll('form').length, notaTexto: nota.textContent.trim(), modo: document.documentElement.getAttribute('data-rsvp-embed') };
  }).catch(() => null);
  check(sola && sola.boton === 'oculto' && sola.nota === 'visible' && sola.formularios === 0 && sola.notaTexto === NOTA && sola.modo === null, 'la URL integrada abierta directo en una pestaña se comporta como el enlace público (aviso, sin botón)', JSON.stringify(sola));
  await directa.close();
  // b) Quién puede incrustar cada vista: otro sitio no puede con la vista
  //    integrada (frame-ancestors); el enlace público sigue pudiendo mostrarse
  //    donde estaba, porque ahí solo está el aviso.
  const incrusta = async (origenDelAnfitrion, src) => {
    const p = await browser.newPage();
    await conDireccionesReales(p, { [origenDelAnfitrion]: anfitrion(src) });
    await p.goto(`${origenDelAnfitrion}/prueba`, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    await dormir(2500);
    const marcoAjeno = p.frames().find((f) => f.url().startsWith(GENERADOR));
    const cargada = marcoAjeno ? await marcoAjeno.evaluate(() => !!document.querySelector('[data-rsvp-comun]')).catch(() => false) : false;
    await p.close();
    return cargada;
  };
  check(await incrusta(AJENO, `${GENERADOR}/${slug}?embed=true`) === false, 'otro sitio no puede incrustar la vista integrada (solo la app)');
  check(await incrusta(AJENO, `${GENERADOR}/${slug}`) === true, 'el enlace público (sin ?embed) sigue pudiendo incrustarse donde estaba: solo muestra el aviso');

  // =======================================================================
  seccion('6. El editor');
  const generada = (await pedir('POST', '/api/invitations', { sesion: true, cuerpo: { htmlContent: planCon.html, eventType: 'quinceanera', purchaseId: String(servidor.planId) } })).cuerpo;
  const editor = await browser.newPage();
  const erroresEditor = [];
  editor.on('pageerror', (e) => erroresEditor.push(String(e.message).slice(0, 160)));
  await editor.setCookie({ name: 'auth_token', value: servidor.token, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' });
  await editor.evaluateOnNewDocument(() => { try { localStorage.setItem('im_editor_onboarded', '1'); } catch {} });
  await editor.setViewport({ width: 1366, height: 900 });
  await editor.goto(`${BASE}/editor/${generada.filename}?purchaseId=${servidor.planId}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const enlaceEditor = await editor.waitForFunction(() => {
    const a = [...document.querySelectorAll('a')].find((x) => x.textContent.includes('Configurar RSVP'));
    return a ? a.href : null;
  }, { timeout: 30000 }).then((h) => h.jsonValue()).catch(() => null);
  // La vista previa tarda un momento en pintarse: se espera a que esté la sección.
  const previstaLista = await editor.waitForFunction(() => {
    const f = document.querySelector('iframe[title="Vista previa de la invitación"]');
    return !!(f && f.contentDocument && f.contentDocument.querySelector('[data-rsvp-comun]'));
  }, { timeout: 20000 }).then(() => true).catch(() => false);
  const delEnlace = await editor.evaluate(() => {
    const a = [...document.querySelectorAll('a')].find((x) => x.textContent.includes('Configurar RSVP'));
    if (!a) return null;
    const lista = document.querySelector('.custom-scrollbar .space-y-1');
    const f = document.querySelector('iframe[title="Vista previa de la invitación"]');
    const doc = f && f.contentDocument;
    const nota = doc && doc.querySelector('[data-rsvp-note]');
    const boton = doc && doc.querySelector('[data-action="open-rsvp"]');
    return {
      href: a.getAttribute('href'), target: a.target, rel: a.rel,
      despuesDeLosModulos: lista ? Boolean(lista.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING) : null,
      enLaBarra: !!a.closest('.custom-scrollbar'),
      vistaPrevia: doc ? { formularios: doc.querySelectorAll('form').length, nota: nota ? f.contentWindow.getComputedStyle(nota).display !== 'none' : null, boton: boton ? f.contentWindow.getComputedStyle(boton).display !== 'none' : null } : null
    };
  });
  check(enlaceEditor === 'https://app.invitacionesmodernas.com/app/eventos' && delEnlace?.target === '_blank' && /noopener/.test(delEnlace?.rel || ''), 'el editor tiene el acceso «Configurar RSVP» hacia la app de invitaciones', JSON.stringify(delEnlace));
  check(delEnlace?.despuesDeLosModulos === true && delEnlace?.enLaBarra === true, 'está al final de la barra del editor, después de los módulos');
  check(previstaLista && delEnlace?.vistaPrevia?.formularios === 0 && delEnlace?.vistaPrevia?.nota === true && delEnlace?.vistaPrevia?.boton === false, 'la vista previa del editor se ve como el enlace público: aviso, sin formulario y sin botón', JSON.stringify({ previstaLista, ...delEnlace?.vistaPrevia }));
  check(erroresEditor.length === 0, 'sin errores de script en el editor', erroresEditor.join(' | '));
  await editor.close();
  await browser.close();
  base.close();
} catch (error) {
  // Si el servidor de prueba se cayó, que se vea aquí y no solo el síntoma.
  try { console.error('\nÚltimas líneas del servidor de prueba:\n' + servidor.registro()); } catch { /* sin servidor */ }
  throw error;
} finally {
  await servidor?.detener?.();
}

console.log(`\n${fallos === 0 ? '✅ TODO BIEN' : '❌ HAY FALLOS'} · ${corridos - fallos}/${corridos} comprobaciones`);
process.exit(fallos === 0 ? 0 : 1);
