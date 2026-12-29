// Prueba de la demo del catálogo en inglés y de la reparación de las demos.
//
// No llama a Google: simula las respuestas del traductor (cada texto vuelve
// con "TR " delante, salvo la fecha, que se traduce de verdad para comprobar
// que el día queda en inglés). Ejercita el servicio real:
//   - repara "?lock=N", "Nombre Apellido" y demás textos de ejemplo;
//   - traduce texto visible, literales de <script>, paletas y radios;
//   - guarda la copia EN con la huella de la ES e invalida product_page_en;
//   - reutiliza la copia vigente sin volver a llamar al modelo;
//   - vuelve a traducir si la demo ES cambia;
//   - si falta la llave, devuelve la demo ES sin marcarla como completa.
//
//   node scripts/_test-demo-en.mjs
import Database from 'better-sqlite3';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const temp = mkdtempSync(join(tmpdir(), 'im-demo-en-'));
process.env.DATA_DIR = temp;
let fallos = 0;
const check = (ok, nombre, extra = '') => {
  if (!ok) fallos++;
  console.log(`  ${ok ? '✓' : '✗ FALLO'} ${nombre}${ok ? '' : extra ? ` — ${extra}` : ''}`);
};

const fetchReal = globalThis.fetch;
let llamadas = 0;
function instalarMock() {
  globalThis.fetch = async (url, opts = {}) => {
    if (!String(url).includes('generativelanguage.googleapis.com')) return fetchReal(url, opts);
    llamadas++;
    const body = JSON.parse(opts.body);
    const txt = body.contents[0].parts[0].text;
    const arr = JSON.parse(txt.slice(txt.indexOf('JSON ARRAY:') + 'JSON ARRAY:'.length).trim());
    const out = arr.map((s) => {
      if (s.includes('Sábado 12 de junio de 2027')) return s.replace('Sábado 12 de junio de 2027', 'Saturday, June 12, 2027');
      return `TR ${s}`;
    });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  };
}

const historico = join(temp, 'storage', 'historico');
mkdirSync(historico, { recursive: true });
const archivo = 'demo-en-prueba.html';
const bloqueo = 'data:image/svg+xml;base64,PHN2Zy8+?lock=2812';
const demoBase = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Demo de prueba</title></head><body>
<section data-gemini-id="portada">
  <h1 memory_key="portada-nombre">Nombre Apellido</h1>
  <p><time datetime="2027-06-12T19:00:00">Sábado 12 de junio de 2027</time></p>
  <img src="${bloqueo}" alt="Retrato">
</section>
<section data-gemini-id="rsvp">
  <form>
    <input type="radio" name="asistencia" value="Sí asistiré">
    <button type="submit">Confirmar asistencia</button>
    <p class="msg"></p>
  </form>
  <div data-palette='[{"n":"Rubí","c":"#c00"}]'></div>
  <script>
    var msg = document.querySelector('.msg');
    var input = document.querySelector('input[name="asistencia"]');
    msg.textContent = 'Escribe tu nombre para confirmar.';
    if (input && input.value === 'Sí asistiré') { msg.setAttribute('aria-label', 'Tono Rubí'); }
  </script>
</section>
</body></html>`;
writeFileSync(join(historico, archivo), demoBase);

const db = new Database(':memory:');
db.exec(`
  CREATE TABLE catalogo (id INTEGER PRIMARY KEY, filename TEXT, starred INTEGER, slug TEXT, event_type TEXT, design_profile TEXT, product_page_en TEXT);
  CREATE TABLE admin_config (id INTEGER PRIMARY KEY, html_google_api_key TEXT, html_google_model TEXT);
`);
const perfil = JSON.stringify({ event: { key: 'xv-anos' } });
db.prepare('INSERT INTO catalogo (id, filename, starred, slug, event_type, design_profile, product_page_en) VALUES (1, ?, 1, ?, ?, ?, ?)')
  .run(archivo, 'xv-anos/demo-en-prueba', 'XV años', perfil, 'PÁGINA EN VIEJA');
db.prepare("INSERT INTO admin_config (id, html_google_api_key, html_google_model) VALUES (1, 'llave-de-prueba', '')").run();

instalarMock();
const { repararDemosCatalogo, asegurarDemoEn, obtenerDemoParaLang, leerDemoEsLimpia, necesitaReparacion } = await import('../server/demoEnService.js');

console.log('\n1. Reparación de la demo ES');
check(necesitaReparacion(demoBase), 'detecta "?lock=N" y "Nombre Apellido"');
const rep = repararDemosCatalogo(db);
check(rep.reparados === 1 && rep.total === 1, 'repara la demo del catálogo', JSON.stringify(rep));
const reparada = readFileSync(join(historico, archivo), 'utf8');
const nombreDemo = (/<h1[^>]*>([^<]+)<\/h1>/.exec(reparada) || [])[1] || '';
check(!/\?lock=\d+/.test(reparada) && !/Nombre Apellido/.test(reparada) && nombreDemo.trim().length > 3, 'quita el lock y cambia el nombre de ejemplo por uno real', nombreDemo);
check(rep.resultados[0].respaldo && existsSync(join(temp, 'storage', 'historico-respaldo', rep.resultados[0].respaldo)), 'respalda la demo anterior');
check(db.prepare('SELECT product_page_en FROM catalogo WHERE id = 1').get().product_page_en === null, 'invalida la página EN guardada');
const esLimpia = leerDemoEsLimpia(archivo, { event: 'xv-anos' });
check(esLimpia && esLimpia.reparada === false, 'la demo ya se lee limpia del disco');

console.log('\n2. Traducción completa al inglés');
const { traducirHtmlDemo } = await import('../server/demoEnService.js');
const tr = await traducirHtmlDemo(esLimpia.html, { geminiKey: 'llave-de-prueba', geminiModel: '' });
check(tr.completa && tr.errores === 0 && tr.sinTraducir === 0, 'traducción simulada completa', JSON.stringify({ completa: tr.completa, errores: tr.errores, sin: tr.sinTraducir, pend: tr.pendientes }));
check(/<html[^>]*\blang="en"/i.test(tr.html) && tr.html.includes(`<!-- im-demo-en:${esLimpia.huella} -->`), 'declara lang="en" y guarda la huella de la ES');
check(tr.html.includes('Saturday, June 12, 2027') && tr.html.includes('TR ' + nombreDemo), 'traduce la fecha visible y el texto del bloque', JSON.stringify({ fecha: tr.html.includes('Saturday, June 12, 2027'), nombre: tr.html.includes('TR ' + nombreDemo) }));
check(tr.html.includes("msg.textContent = 'TR Escribe tu nombre para confirmar.'"), 'traduce los textos que escriben los scripts');
check(tr.html.includes('TR Rubí') && tr.html.includes('TR Sí asistiré') && tr.html.includes("input.value === 'TR Sí asistiré'"), 'traduce paletas, radios y la comparación del script');
let scriptsValidos = true;
for (const m of tr.html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
  try { new Function(m[1]); } catch { scriptsValidos = false; }
}
check(scriptsValidos, 'los scripts traducidos siguen siendo JavaScript válido');
const sinScripts = await traducirHtmlDemo('<!DOCTYPE html><html lang="es"><body><p>Sábado 12 de junio de 2027</p></body></html>', { geminiKey: 'llave-de-prueba', geminiModel: '' });
check(sinScripts.completa && Number.isFinite(sinScripts.traducidos) && sinScripts.traducidos > 0 && sinScripts.html.includes('Saturday, June 12, 2027'), 'una demo sin scripts también se traduce y cuenta bien los textos', String(sinScripts.traducidos));

console.log('\n3. Copia EN guardada, vigente y al día');
const en1 = await asegurarDemoEn(archivo, { db });
check(en1.completa && en1.escrito && en1.vigente, 'la primera vez traduce y guarda la copia EN', JSON.stringify({ completa: en1.completa, escrito: en1.escrito, vigente: en1.vigente }));
const rutaEn = join(temp, 'storage', 'catalogo-en', archivo);
check(existsSync(rutaEn) && readFileSync(rutaEn, 'utf8').includes('Saturday, June 12, 2027'), 'la copia EN queda en storage/catalogo-en');
check(db.prepare('SELECT product_page_en FROM catalogo WHERE id = 1').get().product_page_en === null, 'al escribirla invalida la página EN');
const despues = llamadas;
const en2 = await asegurarDemoEn(archivo, { db });
check(en2.vigente && !en2.escrito && llamadas === despues, 'la segunda vez sirve la copia guardada sin llamar al modelo');
const pedidoEn = await obtenerDemoParaLang(archivo, 'en', { db });
check(pedidoEn.lang === 'en' && !pedidoEn.esFallback && pedidoEn.html.includes('Saturday, June 12, 2027'), '?lang=en recibe la demo en inglés');
const pedidoEs = await obtenerDemoParaLang(archivo, 'es', { db });
check(pedidoEs.lang === 'es' && pedidoEs.html.includes('Sábado 12 de junio de 2027'), 'sin lang recibe la demo en español');

const editada = esLimpia.html.replace('Sábado 12 de junio de 2027', 'Domingo 13 de junio de 2027');
writeFileSync(join(historico, archivo), editada);
const en3 = await asegurarDemoEn(archivo, { db });
check(en3.completa && en3.escrito && llamadas > despues, 'si la demo ES cambia, se vuelve a traducir');

db.prepare("UPDATE admin_config SET html_google_api_key = '' WHERE id = 1").run();
rmSync(rutaEn, { force: true });
const sinLlave = await asegurarDemoEn(archivo, { db, forzar: true });
check(!sinLlave.completa && sinLlave.motivo === 'sin_gemini' && !sinLlave.escrito, 'sin llave no se da por completa ni se guarda');
const fallback = await obtenerDemoParaLang(archivo, 'en', { db });
check(fallback.lang === 'es' && fallback.esFallback, 'sin traducción disponible se sirve la demo ES como respaldo');

globalThis.fetch = fetchReal;
db.close();
try { rmSync(temp, { recursive: true, force: true }); } catch { /* la caché del traductor puede tardar en soltar el archivo */ }
console.log(fallos ? `\n${fallos} FALLO${fallos === 1 ? '' : 'S'}` : '\nTODO OK');
process.exit(fallos ? 1 : 0);
