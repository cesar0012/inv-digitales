// Prueba del mensaje de error del botón «Generar SEO» del administrador.
//
// Antes el administrador solo veía «Error al generar landing page SEO» aunque el
// servidor hubiera devuelto la causa (en producción: Google rechazó la llave por
// falta de créditos). Ahora la causa se traduce a un mensaje que dice qué hacer.
// Levanta sola un servidor de prueba con una copia temporal de la base de datos.
// Requiere `npm run build` previo.
//
//   node scripts/_test-errores-seo.mjs
import puppeteer from 'puppeteer';
import Database from 'better-sqlite3';
import { writeFileSync } from 'fs';
import { join } from 'path';
import { explicarErrorDeSEO } from '../services/seoErrores.ts';
import { iniciarServidorDePrueba } from './_test-helpers/servidor-de-prueba.mjs';

const GENERICO = 'Error al generar landing page SEO';
// Respuesta real que dejó el servidor de producción el 18-dic-2026 (HTTP 402 de Google).
const SIN_CREDITOS = {
  error: GENERICO,
  details: 'Your prepayment credits are depleted. Please go to AI Studio at https://aistudio.google.com/projects to manage your project and billing. Adding funds can also move you to a higher tier with higher rate limits.'
};

let fallos = 0;
const check = (ok, nombre) => { if (!ok) fallos++; console.log(`  ${ok ? '✓' : '✗ FALLO'} ${nombre}`); };

const servidor = await iniciarServidorDePrueba();
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'], protocolTimeout: 60000 });
const base = servidor.baseUrl;
// Plantilla propia de esta prueba en el catálogo del servidor de prueba.
const ID_PLANTILLA = 779;
const TITULO_PLANTILLA = 'Plantilla prueba SEO';
const rutaSEO = `/api/admin/catalogo/${ID_PLANTILLA}/generate-seo`;

// Responde una ruta interceptada con un estado y un cuerpo JSON (o sin cuerpo).
const responder = (estado, cuerpo) => (req) => {
  if (cuerpo == null) return req.respond({ status: estado, contentType: 'text/plain', body: '' });
  req.respond({ status: estado, contentType: 'application/json', body: JSON.stringify(cuerpo) });
};

// Abre el administrador en Historial, oprime la estrella de la plantilla de
// prueba y confirma «Confirmar y Generar». `respuesta` decide qué contesta la
// ruta de generate-seo; el resto de la pantalla funciona real.
async function pedirPaginaSeo(respuesta) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1366, height: 900 });
  await page.evaluateOnNewDocument((t) => {
    try { localStorage.setItem('admin_token', t); } catch { /* sin almacenamiento */ }
    window.__avisos = [];
    window.alert = (m) => window.__avisos.push(String(m));
  }, servidor.tokenAdmin);
  await page.setRequestInterception(true);
  page.on('request', (req) => (req.url().includes(rutaSEO) ? respuesta(req) : req.continue()));
  await page.goto(`${base}/admin`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => [...document.querySelectorAll('button, a')].some((b) => b.offsetParent !== null && b.textContent.trim() === 'Historial'), { timeout: 60000 });
  await page.evaluate(() => [...document.querySelectorAll('button, a')].find((b) => b.offsetParent !== null && b.textContent.trim() === 'Historial').click());
  await page.waitForFunction((titulo) => [...document.querySelectorAll('table tbody tr')].some((tr) => tr.textContent.includes(titulo) && tr.querySelector('button[title="Agregar al catálogo y generar SEO"]')), { timeout: 60000 }, TITULO_PLANTILLA);
  await page.evaluate((titulo) => [...document.querySelectorAll('table tbody tr')].find((tr) => tr.textContent.includes(titulo) && tr.querySelector('button[title="Agregar al catálogo y generar SEO"]')).querySelector('button[title="Agregar al catálogo y generar SEO"]').click(), TITULO_PLANTILLA);
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.offsetParent !== null && b.textContent.trim() === 'Confirmar y Generar'), { timeout: 10000 });
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.offsetParent !== null && b.textContent.trim() === 'Confirmar y Generar').click());
  return page;
}

async function ejecutar() {
  console.log('\nTraducción de la causa (función pura)');
  const sinCreditos = explicarErrorDeSEO(SIN_CREDITOS, 500);
  check(/se quedó sin créditos/.test(sinCreditos) && sinCreditos.includes('https://aistudio.google.com/billing'), 'los créditos agotados de Google dicen qué hacer y dónde abonar');
  check(sinCreditos === explicarErrorDeSEO({ error: GENERICO, details: 'SEO API HTTP 402' }, 500), 'también cuando Google solo devolvió el código 402');
  check(sinCreditos === explicarErrorDeSEO({ error: 'otra cosa', details: '' }, 402), 'también cuando el 402 viene en el estado de la respuesta');
  check(/no es válida/.test(explicarErrorDeSEO({ error: GENERICO, details: 'API key not valid. Please pass a valid API key.' }, 500)), 'una llave inválida se distingue de la falta de créditos');
  check(/modelo de Google configurado no existe/.test(explicarErrorDeSEO({ error: GENERICO, details: 'models/gemini-9.9-pro is not found for API version v1beta, or is not supported for generateContent.' }, 500)), 'un modelo inexistente indica revisar el modelo');
  check(/formato que no se pudo usar/.test(explicarErrorDeSEO({ error: GENERICO, details: 'Failed to parse SEO JSON response from Gemini' }, 500)), 'una respuesta que no se pudo interpretar invita a reintentar');
  check(/saturado o superó el límite/.test(explicarErrorDeSEO({ error: GENERICO, details: 'You exceeded your current quota, please check your plan and billing details.' }, 500)), 'el límite de peticiones de Google se distingue de los créditos agotados');
  check(/saturado o superó el límite/.test(explicarErrorDeSEO({ error: 'Too many requests' }, 429)), 'el límite de peticiones del propio servidor también invita a esperar');
  check(/servidor no responde/.test(explicarErrorDeSEO(null, 502)), 'una respuesta sin contenido del servidor (por ejemplo, reiniciando) se explica sola');
  check(explicarErrorDeSEO({ error: 'API Key de Google no configurada en admin_config' }, 400) === 'API Key de Google no configurada en admin_config', 'los avisos claros del servidor se muestran tal cual');
  check(explicarErrorDeSEO({ error: 'Invitación no encontrada en catálogo' }, 404) === 'Invitación no encontrada en catálogo', 'un aviso propio del servidor con estado 404 no se confunde con un modelo inexistente');
  check(explicarErrorDeSEO({ error: GENERICO, details: 'algo nunca visto' }, 500) === `${GENERICO}: algo nunca visto`, 'una causa desconocida se muestra completa en lugar de ocultarse');
  check(explicarErrorDeSEO(null) === 'Error al generar SEO', 'sin respuesta del servidor queda el aviso de siempre');

  console.log('\nServidor real (ruta generate-seo)');
  const db = new Database(servidor.dbFile);
  writeFileSync(join(servidor.dataDir, 'storage', 'historico', 'plantilla_seo_prueba.html'), '<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>Plantilla de prueba</title></head><body><section data-gemini-id="portada"><h1>Plantilla de prueba SEO</h1><p data-gemini-id="invitacion-invitados">Ana y Luis</p></section></body></html>');
  db.prepare("INSERT OR REPLACE INTO catalogo (id, filename, title, event_type, created_at) VALUES (?, 'plantilla_seo_prueba.html', ?, 'XV años', datetime('now'))").run(ID_PLANTILLA, TITULO_PLANTILLA);
  const llamar = async () => {
    const r = await fetch(`${base}${rutaSEO}`, { method: 'POST', headers: { Authorization: `Bearer ${servidor.tokenAdmin}` } });
    return { estado: r.status, cuerpo: await r.json() };
  };
  db.prepare("UPDATE admin_config SET html_google_api_key = '' WHERE id = 1").run();
  const sinLlave = await llamar();
  check(sinLlave.estado === 400 && sinLlave.cuerpo.error === 'API Key de Google no configurada en admin_config', `sin llave configurada el servidor lo dice (${sinLlave.estado})`);
  // Una llave falsa: Google la rechaza y el servidor entrega la causa en "details".
  db.prepare("UPDATE admin_config SET html_google_api_key = 'llave-falsa-para-la-prueba' WHERE id = 1").run();
  let llaveMala;
  try {
    llaveMala = await llamar();
  } catch (error) {
    llaveMala = { estado: 0, cuerpo: { error: String(error?.message || error) } };
  }
  db.prepare("UPDATE admin_config SET html_google_api_key = '' WHERE id = 1").run();
  db.close();
  check(llaveMala.estado === 500 && llaveMala.cuerpo.error === GENERICO, `el servidor conserva su aviso genérico (${llaveMala.estado})`);
  check(typeof llaveMala.cuerpo.details === 'string' && llaveMala.cuerpo.details.length > 0, `y entrega la causa aparte (${String(llaveMala.cuerpo.details).slice(0, 70)})`);
  if (/api key not valid/i.test(llaveMala.cuerpo.details || '')) {
    check(/no es válida/.test(explicarErrorDeSEO(llaveMala.cuerpo, llaveMala.estado)), 'la causa real de Google se traduce al aviso de llave inválida');
  } else {
    // Sin salida a internet Google no responde: lo que importa es que el aviso no sea el genérico.
    console.log('  (Google no respondió lo esperado desde esta red: se comprueba solo que el aviso se explique)');
    check(explicarErrorDeSEO(llaveMala.cuerpo, llaveMala.estado) !== GENERICO, 'el aviso se explica aun sin la respuesta de Google');
  }
  const inexistente = await fetch(`${base}/api/admin/catalogo/999999/generate-seo`, { method: 'POST', headers: { Authorization: `Bearer ${servidor.tokenAdmin}` } });
  check(inexistente.status === 404, `una plantilla que no existe sigue respondiendo 404 (${inexistente.status})`);

  console.log('\nPantalla del administrador');
  const casos = [
    { nombre: 'créditos agotados (respuesta real de producción)', respuesta: responder(500, SIN_CREDITOS), aviso: /se quedó sin créditos.*aistudio\.google\.com\/billing/ },
    { nombre: 'llave inválida', respuesta: responder(500, { error: GENERICO, details: 'API key not valid. Please pass a valid API key.' }), aviso: /no es válida/ },
    { nombre: 'sin llave configurada', respuesta: responder(400, { error: 'API Key de Google no configurada en admin_config' }), aviso: /API Key de Google no configurada/ },
    { nombre: 'servidor reiniciando', respuesta: responder(502, null), aviso: /servidor no responde/ },
    { nombre: 'servidor desconectado', respuesta: (req) => req.abort('failed'), aviso: /No se pudo conectar con el servidor/ }
  ];
  for (const c of casos) {
    const page = await pedirPaginaSeo(c.respuesta);
    await page.waitForFunction(() => (window.__avisos || []).length > 0, { timeout: 20000 });
    const aviso = await page.evaluate(() => window.__avisos[0]);
    check(aviso.startsWith('Error al generar SEO: ') && c.aviso.test(aviso), `${c.nombre}: «${aviso}»`);
    // El aviso sale una sola vez y la pantalla no queda trabada en "Generando...".
    const estado = await page.evaluate(() => ({ avisos: window.__avisos.length, generando: [...document.querySelectorAll('td')].some((td) => td.textContent.includes('Generando página SEO con IA')) }));
    check(estado.avisos === 1 && !estado.generando, 'sale un solo aviso y la pantalla vuelve a estar disponible');
    await page.close();
  }

  console.log('\nCuando sí se genera');
  const page = await pedirPaginaSeo(responder(200, { success: true, slug: 'xv-anos/invitacion-digital-plantilla-de-prueba' }));
  await page.waitForFunction(() => /Página SEO generada exitosamente/.test(document.body.innerText), { timeout: 20000 });
  const exito = await page.evaluate(() => ({ avisos: window.__avisos.length, texto: document.body.innerText.match(/Página SEO generada exitosamente[^\n]*/)[0] }));
  check(exito.avisos === 0 && /invitacion-digital-plantilla-de-prueba/.test(exito.texto), `la pantalla muestra el resultado y ningún aviso de error (${exito.texto})`);
  await page.close();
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
console.log(`\n${fallos === 0 ? 'TODO BIEN' : `HUBO ${fallos} FALLO(S)`}`);
process.exit(fallos === 0 ? 0 : 1);
