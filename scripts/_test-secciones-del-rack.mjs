// Prueba: toda sección de la que el cliente escribió datos se ve en la
// invitación, aunque al diseño que se generó le falte (se generó antes de que
// llenara el formulario y la IA elige los módulos) o la traiga sin espacio
// para los datos. La sección que falta se agrega desde el rack —del mismo
// juego que el diseño— y se llena (server/composer/rack.js).
//
// Caso real: un diseño sin "corte de honor"; el cliente llenó damas y
// chambelanes y la vista previa solo decía "puedes agregarla en el editor".
//
// Usa una copia temporal de la base de datos (con el rack de verdad). Sin red.
//
//   node scripts/_test-secciones-del-rack.mjs
import { copyFileSync, mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const RAIZ = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(RAIZ);
const dataDir = mkdtempSync(join(tmpdir(), 'im-rack-'));
copyFileSync(join(RAIZ, 'server', 'database.sqlite'), join(dataDir, 'database.sqlite'));
process.env.DATA_DIR = dataDir;

const { parseHTML } = createRequire(import.meta.url)('linkedom');
const { fillProvidedHtml } = await import('../server/composer/compose.js');
const { default: db } = await import('../server/database.js');
const { resolvePack, moduleConditionMet } = await import('../server/eventKnowledge/index.js');

let fallos = 0;
const check = (ok, nombre) => { if (!ok) fallos++; console.log(`  ${ok ? '✓' : '✗ FALLO'} ${nombre}`); };
const SIN_SECCION = 'El diseño no tiene esta sección.';
const SIN_ESPACIO = 'El diseño no tiene espacio para estos datos.';

// --- Materiales del rack ----------------------------------------------------
const delRack = (id) => {
  const fila = db.prepare('SELECT html_content FROM knowledge_base_modules WHERE is_active = 1 AND module_id = ?').get(id);
  if (!fila) return null;
  const s = fila.html_content.indexOf('<section');
  return fila.html_content.slice(s, fila.html_content.lastIndexOf('</section>') + '</section>'.length);
};
/** Como las deja la generación antes de que el cliente las vea: cada texto con su identificador. */
const conIds = (seccion) => {
  const raiz = /<section\b[^>]*\bdata-gemini-id\s*=\s*["']([^"']+)["']/.exec(seccion)[1];
  return seccion.replace(/<([a-z0-9]+)([^>]*\bmemory_key="([^"]+)"[^>]*)>/g, (todo, tag, attrs, clave) => (/\bdata-gemini-id=/.test(attrs) ? todo : `<${tag}${attrs} data-gemini-id="${raiz}__${clave}">`));
};
const disenio = (ids) => `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><style>:root{--primary-color:#9354b6;--bg-color:#fff;--text-color:#111}</style></head><body>\n${ids.map((id) => conIds(delRack(id))).join('\n')}\n<script type="application/json" id="invitation-editor-metadata">{}</script></body></html>`;

// --- Datos completos para cualquier evento, a partir de su propio formulario ---
const valorDe = (f) => {
  if (f.type === 'checkbox') return true;
  if (f.type === 'date') return '2027-05-15';
  if (f.type === 'time') return '19:00';
  if (f.type === 'select') return (f.options || ['Formal'])[0];
  if (f.type === 'url') return 'https://www.amazon.com/prueba';
  return `${f.key === 'nombre' || f.key === 'persona1' ? 'Regina ' : ''}Prueba ${f.key}`;
};
const datosCompletos = (pack) => {
  const data = {};
  for (const s of pack.sections) {
    for (const f of s.fields) {
      if (f.type !== 'repeat') { data[f.key] = valorDe(f); continue; }
      const item = {};
      for (const x of f.itemFields || []) item[x.key] = valorDe(x);
      data[f.key] = f.key === 'ubicaciones' ? [item, { ...item }] : [item];
    }
  }
  return data;
};

/** Secciones del resultado, en el orden en que quedaron. */
const seccionesDe = (html) => {
  const { document } = parseHTML(html);
  return [...document.body.children].filter((n) => n.tagName === 'SECTION').map((n) => n.getAttribute('data-gemini-id') || '');
};
const seccionHtml = (html, tipo) => {
  const { document } = parseHTML(html);
  const sec = [...document.body.children].find((n) => n.tagName === 'SECTION' && (n.getAttribute('data-gemini-id') || '').startsWith(tipo));
  return sec ? sec.outerHTML : '';
};
/** Lo que se lee en la sección (sin hojas de estilos ni scripts). */
const textoDe = (html) => {
  const { document } = parseHTML(`<!DOCTYPE html><html><body>${html}</body></html>`);
  document.querySelectorAll('style, script').forEach((n) => n.remove());
  return (document.body.textContent || '').replace(/\s+/g, ' ');
};
/** Las secciones que se agregaron desde el rack. (El diseño de partida trae
 *  sus propias fotos de muestra sin resolver: aquí solo se miran las nuevas.) */
const agregadasDe = (r) => r.report.agregadas.map((a) => seccionHtml(r.html, a.type));
const FOTO_EXTERNA = /loremflickr|picsum|unsplash/i;
const idsRepetidos = (html) => {
  const { document } = parseHTML(html);
  const vistos = new Set(); let repetidos = 0;
  document.querySelectorAll('[data-gemini-id]').forEach((el) => { const id = el.getAttribute('data-gemini-id'); if (vistos.has(id)) repetidos++; else vistos.add(id); });
  return repetidos;
};

const XV = resolvePack('quinceanera');
const DATOS = {
  nombre: 'Regina Prueba', fecha: '2027-05-15', hora: '19:00',
  padres: [{ nombre: 'Mamá Prueba', rol: 'Mamá' }, { nombre: 'Papá Prueba', rol: 'Papá' }],
  padrinos: [{ rol: 'Anillo', nombres: 'Padrino Prueba' }, { rol: 'Velación', nombres: 'Madrina Prueba' }],
  damas: [{ nombre: 'Dama Prueba' }, { nombre: 'Dama Dos' }], chambelanes: [{ nombre: 'Chambelán Prueba' }],
  ubicaciones: [{ tipo: 'Ceremonia', lugar: 'Iglesia Prueba' }, { tipo: 'Recepción', lugar: 'Salón Prueba', direccion: 'Calle Prueba 1' }],
  itinerario: [{ hora: '19:00', evento: 'Misa de prueba' }], codigo_vestimenta: 'Formal', regalos: 'Mesa de regalos prueba', incluir_galeria: true
};
// El diseño del caso real: juego metamorfosis, sin corte ni galería.
const REAL = ['portada', 'padres', 'countdown', 'itinerario', 'ubicacion', 'padrinos', 'detalles'].map((t) => `sf-metamorfosis-${t}`);
const llenar = (ids, data, { eventType = 'quinceanera', hasRsvp = true } = {}) => fillProvidedHtml({ html: disenio(ids), eventType, data, hasRsvp });

try {
  console.log('1. El caso real: el diseño no trae corte de honor y el cliente sí llenó damas y chambelanes');
  {
    const r = llenar(REAL, DATOS);
    const orden = seccionesDe(r.html);
    const corte = seccionHtml(r.html, 'corte');
    const agregadas = r.report.agregadas.map((a) => `${a.type}:${a.id}`);
    check(agregadas.includes('corte:sf-metamorfosis-corte'), `se agregó el corte del MISMO juego que el diseño (${agregadas.join(', ')})`);
    check(/Dama Prueba/.test(textoDe(corte)) && /Dama Dos/.test(textoDe(corte)) && /Chambelán Prueba/.test(textoDe(corte)), '…y quedó lleno con las damas y el chambelán del cliente');
    check(orden.indexOf('corte-metamorfosis') > orden.indexOf('countdown-metamorfosis') && orden.indexOf('corte-metamorfosis') < orden.indexOf('itinerario-agenda'), `…en su lugar, entre la cuenta regresiva y el itinerario (${orden.join(' > ')})`);
    check(!r.report.skipped.some((s) => s.reason === SIN_SECCION), 'ya no queda ningún aviso de "el diseño no tiene esta sección"');
    const sinId = [...parseHTML(`<!DOCTYPE html><html><body>${corte}</body></html>`).document.querySelectorAll('[memory_key]')].filter((el) => !/^corte-metamorfosis__/.test(el.getAttribute('data-gemini-id') || ''));
    check(corte && sinId.length === 0, 'cada texto de la sección agregada trae su identificador de edición (el editor los necesita)');
    check(corte.includes('/img/xv-años/'), 'su foto es local, del evento (no depende de un servidor de fotos externo)');
    check(corte && !agregadasDe(r).some((h) => FOTO_EXTERNA.test(h)), 'ninguna foto de las secciones agregadas apunta a servidores externos');
    check(idsRepetidos(r.html) === 0, 'ningún identificador repetido en toda la invitación');
    check(r.report.agregadas.every((a) => a.id.startsWith('sf-metamorfosis-')), 'todo lo agregado salió del juego del diseño');
    const r2 = llenar(REAL, DATOS);
    check(r2.html === r.html, 'dos llenados iguales dan la misma invitación (la vista previa no cambia de módulo ni de foto al escribir)');
  }

  console.log('2. Sin datos del corte, no aparece; en cuanto se escribe una persona, sí');
  {
    const sinCorte = { ...DATOS, damas: [], chambelanes: [] };
    const a = llenar(REAL, sinCorte);
    check(!seccionHtml(a.html, 'corte') && !a.report.agregadas.some((x) => x.type === 'corte'), 'sin damas ni chambelanes no hay sección de corte');
    const b = llenar(REAL, { ...sinCorte, chambelanes: [{ nombre: 'Una sola persona' }] });
    check(/Una sola persona/.test(textoDe(seccionHtml(b.html, 'corte'))), 'con una sola persona escrita, la sección aparece y se ve');
  }

  console.log('3. Un diseño que no se parece a ningún juego del rack');
  {
    const r = fillProvidedHtml({ html: `<!DOCTYPE html><html lang="es"><head></head><body><section data-gemini-id="portada-nombre"><h1 data-gemini-id="p1" memory_type="text" memory_usage="custom" memory_key="portada-nombre">Nombre</h1></section></body></html>`, eventType: 'quinceanera', data: DATOS, hasRsvp: true });
    const tipos = new Map(r.report.agregadas.map((a) => [a.type, a.id]));
    check(['padres', 'padrinos', 'corte', 'ubicacion', 'countdown', 'itinerario', 'confirmacion', 'galeria'].every((t) => tipos.has(t) && /^sf-[a-z-]+$/.test(tipos.get(t))), `también se agregan todas las que faltan, del primer módulo disponible (${[...tipos].map(([t, i]) => `${t}:${i}`).join(', ')})`);
    check(!r.report.skipped.some((s) => s.reason === SIN_SECCION), 'ninguna queda avisada como ausente');
    check(/Dama Prueba/.test(textoDe(seccionHtml(r.html, 'corte'))), '…y llenas');
  }

  console.log('4. El diseño trae la sección, pero sin espacio para los datos (le faltan sus textos editables)');
  {
    // Al módulo de padrinos del diseño se le quitan los textos editables, como
    // cuando la IA deja una sección solo de adorno.
    const html = disenio(REAL).replace(/(<section data-gemini-id="padrinos-metamorfosis"[\s\S]*?<\/section>)/, (todo) => todo.replace(/\s*memory_(?:key|type|usage)="[^"]*"/g, ''));
    const r = fillProvidedHtml({ html, eventType: 'quinceanera', data: DATOS, hasRsvp: true });
    const orden = seccionesDe(r.html);
    const padrinos = [...parseHTML(r.html).document.body.children].filter((n) => n.tagName === 'SECTION' && (n.getAttribute('data-gemini-id') || '').startsWith('padrinos'));
    check(padrinos.length === 1 && /Padrino Prueba/.test(textoDe(padrinos[0].outerHTML)) && /Madrina Prueba/.test(textoDe(padrinos[0].outerHTML)), 'se repone con el módulo del rack, lleno, y la vacía no se queda');
    check(orden.indexOf('padrinos-metamorfosis') > orden.indexOf('ubicacion-mapa-2') && orden.indexOf('padrinos-metamorfosis') < orden.indexOf('detalles-regalo'), `…en el mismo lugar que tenía (${orden.join(' > ')})`);
    check(!r.report.skipped.some((s) => s.reason === SIN_ESPACIO || s.reason === SIN_SECCION), 'sin aviso de "no tiene espacio"');
  }

  console.log('5. El diseño no trae ubicación y el cliente escribió dos lugares');
  {
    const r = llenar(REAL.filter((id) => !id.endsWith('-ubicacion')), DATOS);
    const orden = seccionesDe(r.html);
    check(orden.filter((id) => id.startsWith('ubicacion')).length === 2, `se agregan las dos, una por lugar (${orden.filter((id) => id.startsWith('ubicacion')).join(', ')})`);
    const texto = textoDe(r.html);
    check(/Iglesia Prueba/.test(texto) && /Salón Prueba/.test(texto) && /Calle Prueba 1/.test(texto), '…cada una con su lugar, y la segunda con su dirección');
    check(!agregadasDe(r).some((h) => FOTO_EXTERNA.test(h)), '…y ninguna depende de un servidor de fotos externo');
  }

  console.log('6. Para cualquier evento: con el formulario lleno, ninguna sección con datos queda sin verse');
  {
    let total = 0;
    for (const ev of ['quinceanera', 'boda', 'bautizo', 'comunion', 'confirmacion', 'cumpleanos', 'baby_shower', 'otro']) {
      const pack = resolvePack(ev);
      const data = datosCompletos(pack);
      // Un diseño que solo trae la portada: todo lo demás tiene que agregarse.
      const r = fillProvidedHtml({ html: disenio(['sf-metamorfosis-portada']), eventType: ev, data, hasRsvp: true });
      const pedidos = pack.modules.filter((p) => p.when !== 'always' && moduleConditionMet(p.when, data, { hasRsvp: true })).map((p) => p.type);
      const agregadas = r.report.agregadas.map((a) => a.type);
      const ausentes = r.report.skipped.filter((s) => s.reason === SIN_SECCION || s.reason === SIN_ESPACIO).map((s) => `${s.type} (${s.reason})`);
      const sinVer = pedidos.filter((t) => !agregadas.includes(t) || !seccionHtml(r.html, t));
      total += agregadas.length;
      check(ausentes.length === 0 && sinVer.length === 0, `${ev}: ${agregadas.length} secciones agregadas, una por cada una de las ${pedidos.length} con datos${ausentes.length ? ' → avisadas: ' + ausentes.join('; ') : ''}${sinVer.length ? ' → sin ver: ' + sinVer.join(', ') : ''}`);
      check(!agregadasDe(r).some((h) => FOTO_EXTERNA.test(h)), `${ev}: ninguna sección agregada depende de un servidor de fotos externo`);
      check(idsRepetidos(r.html) === 0, `${ev}: ningún identificador repetido`);
    }
    check(total > 0, `en total se agregaron ${total} secciones desde el rack`);
    const boda = seccionHtml(fillProvidedHtml({ html: disenio(['sf-metamorfosis-portada']), eventType: 'boda', data: { ...datosCompletos(resolvePack('boda')), damas: [{ nombre: 'Ana Boda' }], chambelanes: [{ nombre: 'Luis Boda' }] }, hasRsvp: true }).html, 'corte');
    const textoBoda = textoDe(boda);
    check(/Ana Boda/.test(textoBoda) && /Luis Boda/.test(textoBoda) && !/chambelanes|quinceañera/i.test(textoBoda), 'en una boda, la sección agregada habla como boda (con los nombres, y sin decir "Chambelanes")');
  }

  console.log('7. Los 25 juegos del rack: lo que falta sale del mismo juego');
  {
    const juegos = [...new Set(db.prepare("SELECT module_id FROM knowledge_base_modules WHERE is_active = 1 AND module_id LIKE 'sf-%'").all().map((r) => r.module_id.replace(/^sf-/, '').replace(/-[a-z]+$/, '')))].sort();
    const datos = datosCompletos(XV);
    let malos = [];
    let revisadas = 0;
    for (const juego of juegos) {
      if (!delRack(`sf-${juego}-portada`)) continue;
      const r = fillProvidedHtml({ html: disenio([`sf-${juego}-portada`, `sf-${juego}-countdown`, `sf-${juego}-ubicacion`].filter((id) => delRack(id))), eventType: 'quinceanera', data: datos, hasRsvp: true });
      for (const a of r.report.agregadas) {
        revisadas++;
        if (a.id !== `sf-${juego}-${a.type}`) malos.push(`${juego}/${a.type}→${a.id}`);
      }
      if (r.report.skipped.some((s) => s.reason === SIN_SECCION || s.reason === SIN_ESPACIO)) malos.push(`${juego}/avisado`);
      const textos = textoDe(r.html);
      if (!/Prueba nombre/.test(textos) || !/Prueba nombres/.test(textos)) malos.push(`${juego}/sin datos`);
    }
    check(malos.length === 0, `${revisadas} secciones agregadas en ${juegos.length} juegos, todas del mismo juego y llenas${malos.length ? ' → ' + malos.slice(0, 8).join('; ') : ''}`);
  }

  console.log('8. Sin datos todavía: solo aparece lo que no depende del formulario');
  {
    const r = llenar(REAL, {});
    const orden = seccionesDe(r.html);
    check(orden.every((id) => /^(portada|confirmacion|detalles)-/.test(id)), `con el formulario vacío no se inventan secciones con datos (${orden.join(' > ')})`);
    check(r.report.agregadas.every((a) => a.type === 'confirmacion'), 'solo se agrega la confirmación, porque el plan la incluye');
  }
} finally {
  try { db.close(); } catch { /* ya cerrada */ }
  try { rmSync(dataDir, { recursive: true, force: true }); } catch { /* en uso: la borra el sistema después */ }
}
console.log(fallos === 0 ? '\nSECCIONES DEL RACK OK' : `\n${fallos} FALLO${fallos === 1 ? '' : 'S'}`);
process.exit(fallos === 0 ? 0 : 1);
