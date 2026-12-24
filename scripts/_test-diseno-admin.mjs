// Prueba de los datos de un diseño en el administrador: «Generar SEO» publica
// desde el perfil leído de la demo (sin depender de la IA), la ventana de
// revisión deja confirmar el tipo de evento, el tema y el nombre, avisa de los
// textos de la demo que no corresponden y permite corregir la demo (el archivo
// anterior queda respaldado). Levanta sola un servidor de prueba.
// Requiere `npm run build` previo.
//
//   node scripts/_test-diseno-admin.mjs
import puppeteer from 'puppeteer';
import Database from 'better-sqlite3';
import { createHash } from 'crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { iniciarServidorDePrueba } from './_test-helpers/servidor-de-prueba.mjs';

const servidor = await iniciarServidorDePrueba();
const db = new Database(servidor.dbFile);
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'], protocolTimeout: 120000 });
let fallos = 0;
const check = (ok, nombre) => { if (!ok) fallos++; console.log(`  ${ok ? '✓' : '✗ FALLO'} ${nombre}`); };
const base = servidor.baseUrl;
const auth = { Authorization: `Bearer ${servidor.tokenAdmin}` };
const pedir = async (ruta, metodo = 'GET', cuerpo) => {
  const r = await fetch(`${base}${ruta}`, { method: metodo, headers: cuerpo ? { ...auth, 'Content-Type': 'application/json' } : auth, body: cuerpo ? JSON.stringify(cuerpo) : undefined, redirect: 'manual' });
  return { estado: r.status, c: r.headers, cuerpo: r.headers.get('content-type')?.includes('json') ? await r.json() : null, html: r.headers.get('content-type')?.includes('html') ? await r.text() : null };
};

// Una demo de XV con textos de boda (lo que el informe señala en la demo real).
const demoConError = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Mis XV años · Prueba</title>
<style>:root{--primary:#111111;--secondary:#C9A227}body{margin:0;font-family:Georgia,serif;background:#111;color:#C9A227}section{min-height:400px;padding:40px 20px}</style></head><body>
<section data-gemini-id="portada"><p>Mis XV años</p><h1>Ana</h1><p>Nuestra boda</p><p>14 de marzo de 2027</p></section>
<section data-gemini-id="countdown"><h2>Cuenta regresiva</h2></section>
<section data-gemini-id="padrinos"><h2>Padrinos de arras</h2></section>
<section data-gemini-id="ubicacion"><h2>Ubicación</h2></section>
<section data-gemini-id="corte"><h2>Corte de honor</h2></section></body></html>`;
const demoCorregida = demoConError.replace('<p>Nuestra boda</p>', '<p>Un día para soñar</p>').replace('Padrinos de arras', 'Mis padrinos');
const huella = (html) => createHash('sha1').update(html).digest('hex').slice(0, 16);

const ID = 9101;
const TITULO = 'Prueba datos del diseño';
const fila = () => db.prepare('SELECT * FROM catalogo WHERE id = ?').get(ID);

async function ejecutar() {
  db.prepare('UPDATE catalogo SET starred = 0').run();
  const historico = join(servidor.dataDir, 'storage', 'historico');
  mkdirSync(historico, { recursive: true });
  writeFileSync(join(historico, 'demo_admin.html'), demoConError);
  db.prepare("INSERT OR REPLACE INTO catalogo (id, filename, title, event_type, theme, primary_color, secondary_color, created_at) VALUES (?, 'demo_admin.html', ?, 'XV años', 'Elegante', '', '', datetime('now'))").run(ID, TITULO);
  // Sin llave de Google: publicar ya no depende de la IA.
  db.prepare("UPDATE admin_config SET html_google_api_key = '' WHERE id = 1").run();

  console.log('\nLo que el administrador revisa antes de publicar');
  const revision = await pedir(`/api/admin/catalogo/${ID}/diseno`);
  check(revision.estado === 200 && revision.cuerpo.event === 'xv-anos' && revision.cuerpo.design_name === 'Elegante en negro y dorado', `detecta el evento y el nombre desde la demo (${revision.cuerpo?.event}, ${revision.cuerpo?.design_name})`);
  check(revision.cuerpo.publicado === false && revision.cuerpo.direccion === '', 'todavía no está publicado');
  check(revision.cuerpo.avisos.some((a) => a.tipo === 'evento' && /boda/.test(a.mensaje)), `avisa de los textos de boda en una página de XV (${revision.cuerpo.avisos[0]?.mensaje})`);
  check(Object.keys(revision.cuerpo.eventos).includes('xv-anos') && revision.cuerpo.temas.some((t) => t.key === 'vaquera' && t.label === 'Vaquera'), 'trae la lista de tipos de evento y de temas para elegir');

  console.log('\n«Generar SEO» publica desde el perfil, sin IA');
  const generado = await pedir(`/api/admin/catalogo/${ID}/generate-seo`, 'POST');
  const f1 = fila();
  check(generado.estado === 200 && generado.cuerpo.success === true, `responde bien sin llave de Google (${generado.estado})`);
  check(generado.cuerpo.slug === 'xv-anos/invitacion-digital-negro-dorado' && f1.slug === generado.cuerpo.slug, `la dirección sale del perfil (${generado.cuerpo.slug})`);
  check(f1.starred === 1 && f1.seo_title === 'Invitación Digital para tus XV años en negro y dorado' && /^Invitación digital de XV años en negro y dorado/.test(f1.h1), `el título y el encabezado salen del mismo dato (${f1.seo_title})`);
  check(JSON.parse(f1.design_profile).demo_huella === huella(demoConError) && f1.event_type === 'XV años', 'guarda el perfil leído de la demo');
  check(Array.isArray(generado.cuerpo.avisos) && generado.cuerpo.avisos.length >= 1, 'y devuelve los avisos de la demo para que el administrador los vea');
  const pagina = await pedir(`/catalogo/${f1.slug}`);
  check(pagina.estado === 200 && /<title[^>]*>/.exec(pagina.html)?.[0] && pagina.html.includes(`<title data-slot="seo.title">${f1.seo_title}</title>`), `la página publicada lleva ese título (${/<title[^>]*>([^<]*)<\/title>/.exec(pagina.html)?.[1]})`);
  const listado = await pedir('/catalogo/');
  check(listado.html.includes(`>${JSON.parse(f1.design_profile).design_name}</a></h3>`), `la tarjeta del listado lleva el nombre del diseño (${JSON.parse(f1.design_profile).design_name})`);

  console.log('\nConfirmar el tema y el nombre');
  const sinLlave = await pedir(`/api/admin/catalogo/${ID}/diseno`, 'POST', { theme: 'vaquera' });
  const f2 = fila();
  check(sinLlave.estado === 200 && sinLlave.cuerpo.slug === 'xv-anos/invitacion-digital-vaquera-negro-dorado', `la dirección cambia con el tema (${sinLlave.cuerpo.slug})`);
  check(sinLlave.cuerpo.slugAnterior === f1.slug && f2.old_slug === f1.slug, 'la dirección anterior queda guardada');
  const vieja = await pedir(`/catalogo/${f1.slug}`);
  check(vieja.estado === 301 && vieja.c.get('location') === `/catalogo/${f2.slug}`, `la dirección anterior redirige a la nueva (${vieja.estado} → ${vieja.c.get('location')})`);
  const perfil2 = JSON.parse(f2.design_profile);
  check(perfil2.theme.key === 'vaquera' && perfil2.theme.confirmed === true && perfil2.design_name === 'Vaquera', 'el tema queda confirmado y da nombre al diseño');
  check(f2.seo_title === 'Invitación Digital Vaquera para tus XV años | Desde $30 USD' && f2.product_page_en === null, `título con el tema confirmado (${f2.seo_title}) y la página en inglés pendiente de rehacer`);
  const nombre = await pedir(`/api/admin/catalogo/${ID}/diseno`, 'POST', { design_name: 'Rancho Ana' });
  const f3 = fila();
  check(nombre.estado === 200 && JSON.parse(f3.design_profile).design_name === 'Rancho Ana' && JSON.parse(f3.design_profile).design_name_confirmed === true, 'el nombre del diseño confirmado se guarda');
  // Releer la demo no pierde lo confirmado: se comprueba abajo, al cambiar la demo.
  const malTema = await pedir(`/api/admin/catalogo/${ID}/diseno`, 'POST', { theme: 'no-existe-tema' });
  check(malTema.estado === 400 && /no se reconoce/.test(malTema.cuerpo.error), 'un tema que no existe se rechaza con el motivo');
  const vacio = await pedir(`/api/admin/catalogo/${ID}/diseno`, 'POST', { design_name: '   ' });
  check(vacio.estado === 400, 'el nombre no puede quedar vacío');

  console.log('\nCorregir la demo con respaldo');
  const respaldos = join(servidor.dataDir, 'storage', 'historico-respaldo');
  const corregida = await pedir(`/api/admin/catalogo/${ID}/diseno`, 'POST', { demo: demoCorregida });
  const f4 = fila();
  const hechos = existsSync(respaldos) ? readdirSync(respaldos).filter((n) => n.startsWith('demo_admin.')) : [];
  check(corregida.estado === 200 && readFileSync(join(historico, 'demo_admin.html'), 'utf8') === demoCorregida, 'la demo nueva reemplaza a la anterior');
  check(hechos.length === 1 && readFileSync(join(respaldos, hechos[0]), 'utf8') === demoConError && corregida.cuerpo.respaldo === hechos[0], `la anterior queda respaldada fuera del histórico (${corregida.cuerpo?.respaldo})`);
  check(corregida.cuerpo.avisos.length === 0, 'con la demo corregida ya no hay avisos');
  check(JSON.parse(f4.design_profile).demo_huella === huella(demoCorregida) && JSON.parse(f4.design_profile).theme.key === 'vaquera' && JSON.parse(f4.design_profile).design_name === 'Rancho Ana', 'el perfil se vuelve a leer de la demo nueva y conserva el tema, el nombre y el evento confirmados');
  const noDemo = await pedir(`/api/admin/catalogo/${ID}/diseno`, 'POST', { demo: '<p>hola</p>' });
  check(noDemo.estado === 400 && /no parece una invitación/.test(noDemo.cuerpo.error), 'un archivo que no es una invitación se rechaza');

  console.log('\nEnlaces del administrador');
  const lista = await pedir('/api/catalogo');
  const mio = lista.cuerpo.invitaciones.find((i) => i.id === ID);
  check(mio.slug_en === `/en/catalogo/quinceanera/cowgirl-quinceanera-invitation-black-gold`, `el listado trae la dirección en inglés con su carpeta (${mio.slug_en})`);
  const en = await pedir(mio.slug_en);
  check(en.estado === 200 && /<html lang="es-MX" data-im-chrome-lang="en">/.test(en.html), 'y esa dirección abre (en español con aviso, porque no hay llave de traducción)');
  const enVieja = await pedir(`/en/catalogo/quinceanera/invitacion-digital-vaquera-negro-dorado`);
  check(enVieja.estado === 301 && enVieja.c.get('location') === mio.slug_en, `la dirección en inglés de antes redirige a la nueva (${enVieja.estado} → ${enVieja.c.get('location')})`);
  const inexistente = await pedir('/api/admin/catalogo/999999/diseno');
  check(inexistente.estado === 404, 'un diseño que no existe responde 404');

  console.log('\nPantalla del administrador');
  // Se vuelve al inicio: sin publicar y con la demo que trae textos de boda.
  db.prepare('UPDATE catalogo SET starred = 0, slug = NULL, old_slug = NULL, design_profile = NULL WHERE id = ?').run(ID);
  writeFileSync(join(historico, 'demo_admin.html'), demoConError);
  db.prepare("UPDATE admin_config SET html_google_api_key = '' WHERE id = 1").run();
  const page = await browser.newPage();
  await page.setViewport({ width: 1366, height: 900 });
  const avisos = [];
  await page.evaluateOnNewDocument((t) => {
    try { localStorage.setItem('admin_token', t); } catch { /* sin almacenamiento */ }
    window.__avisos = [];
    window.alert = (m) => window.__avisos.push(String(m));
  }, servidor.tokenAdmin);
  await page.goto(`${base}/admin`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => [...document.querySelectorAll('button, a')].some((b) => b.offsetParent !== null && b.textContent.trim() === 'Historial'), { timeout: 60000 });
  await page.evaluate(() => [...document.querySelectorAll('button, a')].find((b) => b.offsetParent !== null && b.textContent.trim() === 'Historial').click());
  const filaDe = `(titulo) => [...document.querySelectorAll('table tbody tr')].find((tr) => tr.textContent.includes(titulo) && tr.querySelector('button[title="Agregar al catálogo y generar SEO"]'))`;
  await page.waitForFunction(new Function('titulo', `return !!(${filaDe})`), { timeout: 60000 }, TITULO);
  await page.evaluate(new Function('titulo', `(${filaDe})(titulo).querySelector('button[title="Agregar al catálogo y generar SEO"]').click()`), TITULO);
  // La ventana de revisión carga los datos del diseño y recién entonces deja confirmar.
  await page.waitForFunction(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Confirmar y Generar'); return b && !b.disabled; }, { timeout: 60000 });
  const ventana = await page.evaluate(() => {
    const m = document.querySelector('.fixed.inset-0');
    const sel = [...m.querySelectorAll('select')];
    return { texto: m.innerText, evento: sel[0].value, tema: sel[1].value, nombre: m.querySelector('input[type="text"]').value };
  });
  check(/textos de boda/.test(ventana.texto) && ventana.evento === 'xv-anos', `muestra lo detectado y el aviso de la demo (evento: ${ventana.evento})`);
  // Elige el tema Vaquera y publica.
  await page.evaluate(() => {
    const m = document.querySelector('.fixed.inset-0');
    const sel = m.querySelectorAll('select')[1];
    const poner = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    poner.call(sel, 'vaquera');
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.evaluate(() => [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Confirmar y Generar').click());
  await page.waitForFunction(() => /Página publicada:/.test(document.body.innerText), { timeout: 120000 });
  const trasPublicar = await page.evaluate(() => ({ texto: document.body.innerText, avisos: window.__avisos }));
  const f5 = fila();
  check(trasPublicar.avisos.length === 0 && f5.starred === 1 && f5.slug === 'xv-anos/invitacion-digital-vaquera-negro-dorado', `publica con el tema elegido, sin llave de Google (${f5.slug})`);
  check(/La página se publicó, pero la demo tiene textos que no corresponden/.test(trasPublicar.texto), 'y avisa en la pantalla que la demo tiene textos que no corresponden');
  await page.waitForFunction(new Function('titulo', `return [...document.querySelectorAll('table tbody tr')].some((tr) => tr.textContent.includes(titulo) && tr.querySelector('a[title="Ver página SEO en inglés"]'))`), { timeout: 60000 }, TITULO);
  const enlaces = await page.evaluate(new Function('titulo', `{
    const tr = [...document.querySelectorAll('table tbody tr')].find((tr) => tr.textContent.includes(titulo));
    return { es: tr.querySelector('a[title="Ver página SEO"]').getAttribute('href'), en: tr.querySelector('a[title="Ver página SEO en inglés"]').getAttribute('href') };
  }`), TITULO);
  check(enlaces.es === `${base}/catalogo/xv-anos/invitacion-digital-vaquera-negro-dorado` && enlaces.en === `${base}/en/catalogo/quinceanera/cowgirl-quinceanera-invitation-black-gold`, `los enlaces llevan a la página y a su versión en inglés (${enlaces.en})`);
  // El aviso lleva a corregir la demo: se elige el archivo corregido y se guarda.
  const archivoCorregido = join(servidor.dataDir, 'corregida.html');
  writeFileSync(archivoCorregido, demoCorregida);
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Revisar la demo y los datos del diseño').click());
  await page.waitForFunction(() => {
    const m = document.querySelector('.fixed.inset-0');
    return !!m && !!m.querySelector('input[type="file"]') && ![...m.querySelectorAll('button')].some((b) => b.disabled);
  }, { timeout: 60000 });
  // Elegir el archivo corregido (se simula elegirlo en el selector del navegador).
  const [elegir] = await Promise.all([
    page.waitForFileChooser({ timeout: 20000 }),
    page.evaluate(() => document.querySelector('.fixed.inset-0 input[type="file"]').click())
  ]);
  await elegir.accept([archivoCorregido]);
  await page.waitForFunction(() => /Se reemplazará la demo/.test(document.body.innerText), { timeout: 20000 });
  const enVentana = await page.evaluate(() => { const m = document.querySelector('.fixed.inset-0'); return { titulo: m.querySelector('h2').textContent, tema: m.querySelectorAll('select')[1].value, boton: [...m.querySelectorAll('button')].map((b) => b.textContent.trim()).pop() }; });
  check(/Datos del diseño/.test(enVentana.titulo) && enVentana.tema === 'vaquera' && enVentana.boton === 'Guardar cambios', `la ventana de corrección abre con lo confirmado y el botón de guardar (tema: ${enVentana.tema})`);
  await page.evaluate(() => [...document.querySelectorAll('.fixed.inset-0 button')].find((x) => x.textContent.trim() === 'Guardar cambios').click());
  await page.waitForFunction(() => /Datos del diseño guardados/.test(document.body.innerText), { timeout: 120000 });
  const final = await page.evaluate(() => ({ texto: document.body.innerText, avisos: window.__avisos }));
  const respaldosHechos = existsSync(respaldos) ? readdirSync(respaldos).filter((n) => n.startsWith('demo_admin.')).length : 0;
  check(readFileSync(join(historico, 'demo_admin.html'), 'utf8') === demoCorregida && respaldosHechos === 2, `la demo corregida se guarda desde la pantalla y la anterior queda respaldada (${respaldosHechos} respaldos)`);
  check(!/La página se publicó, pero la demo tiene textos/.test(final.texto) && final.avisos.length === 0, 'con la demo corregida ya no sale el aviso (ni errores)');
  const paginaFinal = await pedir(`/catalogo/${fila().slug}`);
  const vistaPrevia = await pedir(`/preview/demo_admin.html`);
  check(paginaFinal.estado === 200 && vistaPrevia.estado === 200 && vistaPrevia.html.includes('Un día para soñar'), 'la página y su vista previa muestran la demo corregida');
  await page.close();
}

try {
  await ejecutar();
} catch (error) {
  fallos++;
  console.error('\nLa prueba se interrumpió:', error?.stack || error);
} finally {
  await browser.close();
  db.close();
  await servidor.detener();
}
console.log(fallos ? `\n${fallos} FALLO${fallos === 1 ? '' : 'S'}` : '\nTODO OK');
process.exit(fallos ? 1 : 0);
