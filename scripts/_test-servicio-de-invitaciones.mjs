// Prueba: el servicio que entrega las invitaciones a la app de confirmaciones
// (GET /api/service/users/:userId) devuelve cada invitación completa, con los
// datos reales del evento y con los mismos datos en las tres rutas donde
// aparece (la activa de cada compra, las de cada compra y la lista de todas).
//
// Los datos del evento (fecha, hora, lugar, cierre de confirmaciones) se leen
// de la invitación guardada: server/invitationData.js.
//
//   node scripts/_test-servicio-de-invitaciones.mjs
//
// 1. Lo que el cliente capturó es lo que se devuelve, con el generador de
//    verdad: los 25 juegos del rack y los 8 tipos de evento.
// 2. Los casos en los que el diseño no dice un dato (o dice otro): null, nunca
//    una fecha inventada.
// 3. El contrato por HTTP, sobre el servidor de prueba: dos diseños en una
//    compra, dos compras del mismo plan, una compra vacía, cambiar la activa,
//    editar y volver a consultar.
import { copyFileSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'fs';
import http from 'node:http';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import { iniciarServidorDePrueba } from './_test-helpers/servidor-de-prueba.mjs';

const RAIZ = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(RAIZ);

let fallos = 0;
let corridos = 0;
const check = (ok, nombre, detalle = '') => {
  corridos++;
  if (!ok) fallos++;
  console.log(`  ${ok ? '✓' : '✗ FALLO'} ${nombre}${!ok && detalle ? ` — ${detalle}` : ''}`);
};
const iguales = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const seccion = (titulo) => console.log(`\n${titulo}`);

// ===========================================================================
// 1. Lo que el cliente capturó es lo que se devuelve (generador de verdad)
// ===========================================================================
// Una copia temporal de la base (nunca la real) para tener el rack a la mano.
const dataDir = mkdtempSync(join(tmpdir(), 'im-servicio-'));
copyFileSync(join(RAIZ, 'server', 'database.sqlite'), join(dataDir, 'database.sqlite'));
process.env.DATA_DIR = dataDir;

const require = createRequire(import.meta.url);
const { fillProvidedHtml } = await import('../server/composer/compose.js');
const { default: db } = await import('../server/database.js');
const { loadPacks } = await import('../server/eventKnowledge/index.js');
const { leerDatosDelDiseno, conDatosDelEvento, datosGuardados, resumenDelEvento, ID_DATOS } = await import('../server/invitationData.js');

const LUGAR = 'Salón de Pruebas QA';
const DIRECCION = 'Av. de la Luna 12, Col. Centro';
const MAPA = 'https://maps.app.goo.gl/ABCD1234';
const DATOS = {
  nombre: 'Regina Valentina',
  persona1: 'Ana García',
  persona2: 'Luis Pérez',
  fecha: '2027-03-20',
  hora: '18:00',
  fecha_limite: '2027-03-12',
  ubicaciones: [
    { tipo: 'Recepción', lugar: LUGAR, direccion: DIRECCION, hora: '18:00', mapa: MAPA },
    { tipo: 'Ceremonia civil', lugar: 'Jardín Norte', direccion: 'Calle 5 #3', hora: '17:00' }
  ]
};
const DATOS_B = {
  ...DATOS,
  fecha: '2027-06-12',
  hora: '17:00',
  fecha_limite: '2027-06-01',
  ubicaciones: [
    { tipo: 'Ceremonia religiosa', lugar: 'Parroquia San José', direccion: 'Privada del Valle 8', hora: '17:00' },
    { tipo: 'Recepción', lugar: 'Jardín Las Hadas', direccion: 'Camino Real 21', hora: '19:00' }
  ]
};
const DATOS_A2 = {
  ...DATOS,
  fecha: '2027-10-30',
  fecha_limite: '2027-10-15',
  ubicaciones: [{ ...DATOS.ubicaciones[0], lugar: 'Salón Corregido' }, DATOS.ubicaciones[1]]
};
/** El nombre del evento: el tipo de evento y quién se festeja, como lo escribió el cliente. */
const ETIQUETA = { quinceanera: 'XV años', boda: 'Boda', boda_gay_h: 'Boda', boda_gay_m: 'Boda', bautizo: 'Bautizo', comunion: 'Primera Comunión', confirmacion: 'Confirmación', baby_shower: 'Baby shower', cumpleanos: 'Cumpleaños', otro: 'Evento' };
const nombreDel = (packId) => (packId.startsWith('boda') ? 'Boda de Ana García y Luis Pérez' : `${ETIQUETA[packId]} de Regina Valentina`);
const ESPERADO = { event_name: nombreDel('quinceanera'), event_date: '2027-03-20', event_time: '18:00:00', rsvp_deadline: '2027-03-12', location_name: LUGAR, location_address: DIRECCION };
const TODO_NULO = { event_name: null, event_date: null, event_time: null, rsvp_deadline: null, location_name: null, location_address: null, location_map_url: null };
const XV = 'XV Años / Quinceañera';

// Cada juego del rack trae sus módulos por tipo ("sf-<juego>-<tipo>").
const porJuego = new Map();
for (const m of db.prepare("SELECT module_id, html_content FROM knowledge_base_modules WHERE is_active = 1 AND module_id LIKE 'sf-%' ORDER BY module_id").all()) {
  const partes = m.module_id.split('-');
  const tipo = partes.pop();
  const juego = partes.slice(1).join('-');
  if (!porJuego.has(juego)) porJuego.set(juego, {});
  porJuego.get(juego)[tipo] = m.html_content.slice(m.html_content.indexOf('<section'), m.html_content.lastIndexOf('</section>') + 10);
}
/** Como los deja la generación: cada texto con su identificador. */
const conIds = (html, tipo) => {
  const raiz = /<section\b[^>]*\bdata-gemini-id\s*=\s*["']([^"']+)["']/.exec(html);
  const idRaiz = raiz ? raiz[1] : tipo;
  const conRaiz = raiz ? html : html.replace(/<section\b/, `<section data-gemini-id="${tipo}"`);
  return conRaiz.replace(/<([a-z0-9]+)([^>]*\bmemory_key="([^"]+)"[^>]*)>/g, (todo, tag, attrs, clave) => (/\bdata-gemini-id=/.test(attrs) ? todo : `<${tag}${attrs} data-gemini-id="${idRaiz}__${clave}">`));
};
const disenioDelRack = (juego, tipos) => `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"></head><body>\n${tipos.map((t) => conIds(porJuego.get(juego)[t], t)).join('\n')}\n</body></html>`;

/** Un diseño del rack lleno con los datos, o null si al juego le falta alguno de los módulos. */
const lleno = (juego, eventType, datos = DATOS, { rsvp = true } = {}, tipos = ['portada', 'countdown', 'ubicacion', 'confirmacion']) => {
  const mods = porJuego.get(juego);
  if (tipos.some((t) => !mods[t])) return null;
  return fillProvidedHtml({ html: disenioDelRack(juego, tipos), eventType, data: datos, hasRsvp: rsvp }).html;
};
/** El enlace de mapa que el diseño lleno pone a disposición del invitado. */
const mapaEsperado = (html) => {
  if (/<a[^>]+href="https:\/\/maps\.app\.goo\.gl\/ABCD1234"/.test(html)) return MAPA;
  if (/<iframe[^>]+src="https:\/\/www\.google\.com\/maps\?/.test(html)) return 'busqueda';
  return MAPA; // el diseño no trae enlace: vale el que dio el cliente
};
const sinElMapa = ({ location_map_url, ...resto }) => resto;
const mapaBien = (datos, mapa) => (mapa === 'busqueda'
  ? typeof datos.location_map_url === 'string' && datos.location_map_url.startsWith('https://www.google.com/maps?q=') && datos.location_map_url.includes('Sal%C3%B3n')
  : datos.location_map_url === mapa);
/** Una invitación de antes (sin el bloque de datos) de un juego dado. */
const sinBloque = (html) => html.replace(new RegExp(`<script type="application/json" id="${ID_DATOS}">[\\s\\S]*?</script>\n?`), '');

const packs = [...loadPacks().values()];
seccion(`1. Lo capturado es lo devuelto · ${porJuego.size} juegos del rack · ${packs.length} tipos de evento`);
{
  // a) Todos los juegos, con el evento para el que nacieron (XV años).
  let juegosBien = 0;
  const juegosMalos = [];
  for (const juego of porJuego.keys()) {
    const html = lleno(juego, 'quinceanera');
    if (!html) continue;
    const datos = leerDatosDelDiseno(html, XV);
    const mapa = mapaEsperado(html);
    if (iguales(sinElMapa(datos), ESPERADO) && mapaBien(datos, mapa)) juegosBien++;
    else juegosMalos.push({ juego, datos, mapa });
  }
  check(juegosMalos.length === 0, `los 25 juegos devuelven fecha, hora, límite, lugar principal y mapa tal como se capturaron (${juegosBien} revisados)`, JSON.stringify(juegosMalos.slice(0, 4)));

  // b) Cada tipo de evento, con su propio formulario.
  for (const pack of packs) {
    const html = lleno('metamorfosis', pack.id);
    const datos = html ? leerDatosDelDiseno(html, pack.label) : null;
    const mapa = html ? mapaEsperado(html) : 'faltó';
    check(!!html && iguales(sinElMapa(datos), { ...ESPERADO, event_name: nombreDel(pack.id) }) && mapaBien(datos, mapa), `${pack.label}: nombre, fecha, hora, límite, lugar principal y mapa`, JSON.stringify({ datos, mapa }));
  }

  // c) Sin confirmación (plan sin RSVP) no hay cierre: null, no una fecha inventada.
  const sinRsvp = leerDatosDelDiseno(lleno('metamorfosis', 'quinceanera', DATOS, { rsvp: false }), XV);
  check(sinRsvp.rsvp_deadline === null && sinRsvp.event_date === '2027-03-20' && sinRsvp.location_name === LUGAR, 'un plan sin confirmación de asistencia devuelve el cierre en null y el resto igual', JSON.stringify(sinRsvp));

  // d) Un diseño al que le quitaron la cuenta regresiva: la portada alcanza.
  const sinContadorHtml = lleno('metamorfosis', 'quinceanera').replace(/<section\b[^>]*\bdata-gemini-id="countdown[^"]*"[^>]*>[\s\S]*?<\/script>\s*<\/section>/, '');
  const sinContador = leerDatosDelDiseno(sinContadorHtml, XV);
  check(!/data-countdown-target=/.test(sinContadorHtml) && iguales(sinElMapa(sinContador), ESPERADO), 'un diseño sin cuenta regresiva devuelve los datos igual', JSON.stringify(sinContador));

  // e) El bloque con el que el cliente capturó va dentro de la invitación.
  const llenoMeta = lleno('metamorfosis', 'quinceanera');
  const bloques = llenoMeta.match(new RegExp(ID_DATOS, 'g')) || [];
  check(bloques.length === 1 && llenoMeta.trimEnd().endsWith('</html>') && /<\/section>\s*<script type="application\/json" id="invitation-event-data">/.test(llenoMeta), 'la invitación llenada trae un solo bloque de datos, al final, y sigue siendo un documento completo', String(bloques.length));
  const delBloque = datosGuardados(llenoMeta);
  check(delBloque.event_date === '2027-03-20' && delBloque.event_time === '18:00:00' && delBloque.rsvp_deadline === '2027-03-12' && delBloque.location_name === LUGAR && delBloque.location_address === DIRECCION && delBloque.location_map_url === MAPA && iguales(delBloque.festejados, ['Regina Valentina']), 'y el bloque dice exactamente lo que el cliente capturó, con quién se festeja', JSON.stringify(delBloque));
  const dosVeces = conDatosDelEvento(conDatosDelEvento('<html><body><p>x</p></body></html>', DATOS), DATOS_B);
  check((dosVeces.match(new RegExp(ID_DATOS, 'g')) || []).length === 1 && datosGuardados(dosVeces).event_date === '2027-06-12', 'al llenar de nuevo una invitación el bloque se reemplaza: nunca quedan dos', dosVeces.slice(-200));
  const sinCierre = conDatosDelEvento('<html><body><p>x</p>', DATOS_B);
  check(sinCierre.trimEnd().endsWith('</script>') && datosGuardados(sinCierre).location_name === 'Parroquia San José', 'un documento sin cierre también recibe el bloque', sinCierre.slice(-80));

  // f) Lo que el diseño no puede decir (14 de los 25 juegos no tienen dónde poner la fecha límite).
  const sinLimiteEnElDiseno = porJuego.get('metamorfosis').confirmacion.includes('confirmacion-fecha-limite') ? 'acuarela' : 'metamorfosis';
  const antigua = leerDatosDelDiseno(sinBloque(lleno(sinLimiteEnElDiseno, 'quinceanera')), XV);
  check(antigua.rsvp_deadline === null && iguales(sinElMapa(antigua), { ...ESPERADO, rsvp_deadline: null }), `una invitación de antes de un juego sin lugar para la fecha límite (${sinLimiteEnElDiseno}) la devuelve en null, con lo demás bien`, JSON.stringify(antigua));
  const nueva = leerDatosDelDiseno(lleno(sinLimiteEnElDiseno, 'quinceanera'), XV);
  check(iguales(sinElMapa(nueva), ESPERADO), 'y una nueva del mismo juego sí la devuelve: la trae el bloque', JSON.stringify(nueva));

  // g) Sin hora del cliente, o con un cierre posterior al evento: el bloque tampoco los inventa.
  const raros = resumenDelEvento({ fecha: '2027-03-20', fecha_limite: '2027-04-01', ubicaciones: [{ lugar: 'Casa Rosa' }] });
  check(iguales(raros, { festejados: [], event_date: '2027-03-20', event_time: null, rsvp_deadline: null, location_name: 'Casa Rosa', location_address: null, location_map_url: 'https://www.google.com/maps/search/?api=1&query=Casa%20Rosa' }), 'sin hora la deja en null; un cierre posterior al evento no se entrega; sin enlace del cliente va el mismo de búsqueda que usa la invitación', JSON.stringify(raros));
  const sinNada = resumenDelEvento({});
  const { event_name: sinNombre, ...nulos } = TODO_NULO;
  check(iguales(sinNada, { festejados: [], ...nulos }), 'sin datos, todo en null', JSON.stringify(sinNada));

  // h) Quien termina sin poner la fecha (o el lugar): el generador les quita
  //    esas secciones. No queda ninguna fecha de muestra que valga como evento.
  const conPortada = (html, texto) => html.replace(/(memory_key="portada-fecha"[^>]*>)[^<]*/, `$1${texto}`);
  const sinFechaNiLugar = lleno('metamorfosis', 'quinceanera', { ...DATOS, fecha: '', hora: '', ubicaciones: [] });
  check(!/data-countdown-target="\d{4}-\d{2}-\d{2}T/.test(sinFechaNiLugar) && !/memory_key="ubicacion-/.test(sinFechaNiLugar), 'el diseño sin esos datos no trae cuenta regresiva ni sección de lugar');
  const leidoVacio = leerDatosDelDiseno(sinFechaNiLugar, XV);
  check(iguales(leidoVacio, { event_name: 'XV años de Regina Valentina', event_date: null, event_time: null, rsvp_deadline: '2027-03-12', location_name: null, location_address: null, location_map_url: null }), 'la invitación los devuelve en null: el cliente no los dio (nunca una fecha de muestra)', JSON.stringify(leidoVacio));
  const fechaALaMano = leerDatosDelDiseno(conPortada(sinFechaNiLugar, 'Domingo 5 de diciembre de 2027 · 7:00 p.m.'));
  check(fechaALaMano.event_date === '2027-12-05' && fechaALaMano.event_time === '19:00:00', 'si después escribe la fecha a mano en la portada, esa sí se devuelve', JSON.stringify(fechaALaMano));
  const conMuestra = [];
  for (const juego of porJuego.keys()) {
    const html = lleno(juego, 'quinceanera', { ...DATOS, fecha: '', hora: '', ubicaciones: [] });
    if (!html) continue;
    const d = leerDatosDelDiseno(html, XV);
    if (d.event_date !== null || d.event_time !== null || d.location_name !== null || d.rsvp_deadline !== '2027-03-12') conMuestra.push({ juego, d });
  }
  check(conMuestra.length === 0, 'ninguno de los 25 juegos devuelve una fecha u hora de muestra cuando el cliente no las dio', JSON.stringify(conMuestra.slice(0, 3)));
}

// ===========================================================================
// 2. Cuando el diseño no dice un dato (o dice otro)
// ===========================================================================
const disenioManual = ({ fecha, time, contador, lugar, direccion, mapa, limite, resto = '', destino = '__countdownTarget' }) => `<!DOCTYPE html><html lang="es"><head></head><body>
<section data-gemini-id="portada-nombre"><h1 data-gemini-id="portada-nombre__portada-nombres" memory_key="portada-nombres">Ana</h1>
${time ? `<time data-gemini-id="portada-nombre__portada-fecha" memory_key="portada-fecha" datetime="${time}">${fecha}</time>` : `<p data-gemini-id="portada-nombre__portada-fecha" memory_key="portada-fecha">${fecha}</p>`}</section>
${contador ? `<section data-gemini-id="countdown-reloj" data-countdown-target="${contador}"><h2 memory_key="countdown-titulo">Falta poco</h2></section>` : ''}
${destino && contador ? `<script>window.${destino}='${contador}';</script>` : ''}
<section data-gemini-id="ubicacion-mapa"><h2 memory_key="ubicacion-titulo">Ubicación</h2>
${direccion ? `<p data-gemini-id="ubicacion-mapa__ubicacion-direccion" memory_key="ubicacion-direccion">${direccion}</p>` : ''}
<p data-gemini-id="ubicacion-mapa__ubicacion-lugar" memory_key="ubicacion-lugar">${lugar}</p>${mapa || ''}</section>
<section data-gemini-id="confirmacion-texto"><h2 memory_key="confirmacion-titulo">¿Nos acompañas?</h2>
<p data-gemini-id="confirmacion-texto__confirmacion-fecha-limite" memory_key="confirmacion-fecha-limite">${limite}</p></section>${resto}</body></html>`;

seccion('2. Lo que el diseño no dice queda en null; lo que dice de otra forma, gana lo que leen los invitados');
{
  const base = { fecha: 'Sábado 20 de marzo de 2027 · 6:00 p.m.', time: '2027-03-20T18:00:00', contador: '2027-03-20T18:00:00', lugar: 'Salón Aurora', direccion: 'Av. del Mar 7', limite: 'Confirma antes del 12 de marzo de 2027' };
  const DEL_MANUAL = { event_name: null, event_date: '2027-03-20', event_time: '18:00:00', rsvp_deadline: '2027-03-12', location_name: 'Salón Aurora', location_address: 'Av. del Mar 7' };
  const manual = (cambios) => leerDatosDelDiseno(disenioManual({ ...base, ...cambios }));

  const corregido = manual({ contador: '2026-06-15T18:00:00', time: '2026-06-15T18:00:00', fecha: 'Sábado 20 de marzo de 2027 · 7:00 p.m.' });
  check(corregido.event_date === '2027-03-20' && corregido.event_time === '19:00:00', 'la fecha corregida a mano en la portada manda sobre el contador que quedó con la de muestra', JSON.stringify(corregido));

  const sinHora = manual({ fecha: 'Sábado 20 de marzo de 2027', contador: '2027-03-20T12:00:00', time: '2027-03-20T12:00:00' });
  check(sinHora.event_date === '2027-03-20' && sinHora.event_time === null, 'el mediodía que deja el asistente cuando el cliente no dio hora no se devuelve como hora del evento', JSON.stringify(sinHora));

  const medianoche = manual({ fecha: 'Sábado 20 de marzo de 2027', contador: '2027-03-20T00:00:00', time: '2027-03-20T00:00:00' });
  check(medianoche.event_time === null, 'la medianoche que deja el formulario del editor tampoco', JSON.stringify(medianoche));

  const mediodiaReal = manual({ fecha: 'Sábado 20 de marzo de 2027 · 12:00 p.m.', contador: '2027-03-20T12:00:00', time: '2027-03-20T12:00:00' });
  check(mediodiaReal.event_time === '12:00:00', 'un evento que sí es a mediodía se devuelve cuando la portada lo dice', JSON.stringify(mediodiaReal));

  const ambigua = manual({ fecha: 'Sábado 20 de marzo de 2027 · 8:00', contador: '2027-03-20T12:00:00', time: '2027-03-20T12:00:00' });
  check(ambigua.event_time === null, '"8:00" sin a.m. ni p.m. no se interpreta', JSON.stringify(ambigua));

  const de24 = manual({ fecha: 'Sábado 20 de marzo de 2027 · 18:00', contador: '2027-03-20T12:00:00', time: '2027-03-20T12:00:00' });
  check(de24.event_time === '18:00:00', '"18:00" sí dice la hora', JSON.stringify(de24));

  const enIngles = manual({ fecha: 'Saturday, March 20, 2027 · 6:00 PM', limite: 'Please confirm before March 12, 2027' });
  check(enIngles.event_date === '2027-03-20' && enIngles.event_time === '18:00:00' && enIngles.rsvp_deadline === '2027-03-12', 'un diseño en inglés se lee igual', JSON.stringify(enIngles));

  const limiteTarde = manual({ limite: 'Confirma antes del 30 de abril de 2027' });
  check(limiteTarde.rsvp_deadline === null, 'un cierre de confirmaciones posterior al evento no se devuelve', JSON.stringify(limiteTarde));

  const limiteSinAnio = manual({ limite: 'Confirma antes del 12 de marzo' });
  check(limiteSinAnio.rsvp_deadline === null, 'un cierre sin año (el de muestra del módulo) tampoco', JSON.stringify(limiteSinAnio));

  const deMuestra = manual({ lugar: 'Nombre del lugar', direccion: 'Calle Principal 123', mapa: '<a href="https://www.google.com/maps?q=Lugar+del+evento">Cómo llegar</a>' });
  check(iguales(deMuestra, { event_name: null, event_date: '2027-03-20', event_time: '18:00:00', rsvp_deadline: '2027-03-12', location_name: null, location_address: null, location_map_url: null }), 'el lugar de muestra del módulo no se devuelve como lugar del evento', JSON.stringify(deMuestra));

  const sinLugar = manual({ lugar: 'Salón Aurora', direccion: '' });
  check(sinLugar.location_name === 'Salón Aurora' && sinLugar.location_address === null, 'sin dirección: null, y el lugar sí', JSON.stringify(sinLugar));

  const sinSeccionDeLugar = leerDatosDelDiseno(disenioManual(base).replace(/<section data-gemini-id="ubicacion-mapa">[\s\S]*?<\/section>/, ''));
  check(sinSeccionDeLugar.event_date === '2027-03-20' && sinSeccionDeLugar.event_time === '18:00:00' && sinSeccionDeLugar.rsvp_deadline === '2027-03-12' && sinSeccionDeLugar.location_name === null, 'un diseño sin sección de lugar se lee completo hasta el final (la fecha y el cierre no se pierden)', JSON.stringify(sinSeccionDeLugar));

  const contradictorio = manual({ resto: '<section data-gemini-id="otro-contador" data-countdown-target="2026-06-15T18:00:00"></section>' });
  check(contradictorio.event_date === '2027-03-20' && contradictorio.event_time === '18:00:00', 'dos contadores que no coinciden: manda la portada', JSON.stringify(contradictorio));

  const nunca = leerDatosDelDiseno('<!DOCTYPE html><html><body><section data-gemini-id="countdown-reloj" data-countdown-target="YYYY-MM-DDT18:00:00"></section></body></html>');
  check(iguales(nunca, TODO_NULO), 'un diseño que nunca recibió la fecha devuelve todo en null', JSON.stringify(nunca));

  const soloEnElScript = leerDatosDelDiseno(disenioManual({ ...base, contador: '2027-05-15T19:00:00', time: '', fecha: '' }).replace(/ data-countdown-target="[^"]*"/, ''));
  check(soloEnElScript.event_date === null && soloEnElScript.event_time === null, 'la fecha que solo queda en el script del contador no cuenta: el invitado no la ve (es la de muestra del módulo)', JSON.stringify(soloEnElScript));

  const conAtributoSinTexto = leerDatosDelDiseno(disenioManual({ ...base, time: '2027-05-15T19:00:00', fecha: '', contador: '' }));
  check(conAtributoSinTexto.event_date === null && conAtributoSinTexto.event_time === null, 'ni la de un atribito de la portada cuyo texto quedó vacío', JSON.stringify(conAtributoSinTexto));

  let noLanzo = true;
  for (const basura of ['', null, undefined, 42, '<html>', '<<<<>>>', 'x'.repeat(80), '<section memory_key="portada-fecha"><time datetime="2027-13-45T99:99">x</time></section>']) {
    try { leerDatosDelDiseno(basura); } catch { noLanzo = false; }
  }
  const fechaImposible = leerDatosDelDiseno('<section memory_key="portada-fecha"><time datetime="2027-13-45T99:99">El 32 de marzo de 2027</time></section>');
  check(noLanzo && iguales(leerDatosDelDiseno('<<<<>>>'), TODO_NULO) && fechaImposible.event_date === null, 'un HTML inservible o con una fecha imposible no tira el servicio: todo en null', JSON.stringify(fechaImposible));

  // La segunda ubicación es otro lugar: no se mezcla con la principal.
  const dosLugares = manual({
    direccion: '',
    mapa: '<iframe src="https://www.google.com/maps?q=Sal%C3%B3n+Aurora&amp;output=embed" title="Mapa"></iframe>',
    resto: '<section data-gemini-id="ubicacion-mapa-2"><p data-gemini-id="ubicacion-mapa-2__ubicacion-lugar" memory_key="ubicacion-lugar-i2">Jardín Norte</p><p data-gemini-id="ubicacion-mapa-2__ubicacion-direccion" memory_key="ubicacion-direccion-i2">Calle 5 #3</p><a href="https://maps.app.goo.gl/XYZ999">Cómo llegar</a></section>'
  });
  check(dosLugares.location_name === 'Salón Aurora' && dosLugares.location_address === null && dosLugares.location_map_url === 'https://www.google.com/maps?q=Sal%C3%B3n+Aurora', 'con dos lugares se devuelve el primero, sin tomar nada del segundo; el mapa incrustado se convierte en enlace normal', JSON.stringify(dosLugares));

  const direccionArriba = leerDatosDelDiseno('<!DOCTYPE html><html><body><section data-gemini-id="ubicacion-mapa"><p data-gemini-id="u1" memory_key="ubicacion-direccion">Av. del Mar 7</p><p data-gemini-id="u2" memory_key="ubicacion-nombre">Salón Aurora</p><iframe src="https://www.google.com/maps?q=Salon+Aurora&amp;output=embed"></iframe><a href="https://maps.app.goo.gl/ENLACE1">Cómo llegar</a></section></body></html>');
  check(direccionArriba.location_name === 'Salón Aurora' && direccionArriba.location_address === 'Av. del Mar 7' && direccionArriba.location_map_url === 'https://maps.app.goo.gl/ENLACE1', 'la dirección arriba del nombre también se lee, y el enlace propio del cliente se prefiere al mapa incrustado', JSON.stringify(direccionArriba));

  const enRecuadro = leerDatosDelDiseno('<html><body><section data-gemini-id="ubicacion"><div memory_key="ubicacion-lugar"><p memory_key="ubicacion-nombre">Casa Rosa</p><address memory_key="ubicacion-direccion">Calle 8</address></div><section data-gemini-id="ubicacion-2"><div memory_key="ubicacion-lugar-i2"><p memory_key="ubicacion-nombre-i2">Salón Azul</p></div></section></section></body></html>');
  check(enRecuadro.location_name === 'Casa Rosa' && enRecuadro.location_address === 'Calle 8', 'cuando el nombre va dentro de un recuadro que también se llama "lugar", se toma el nombre y no el recuadro entero', JSON.stringify(enRecuadro));

  const enElRotulo = leerDatosDelDiseno('<html><body><section data-gemini-id="ubicacion"><h2 memory_key="ubicacion-subtitulo">Te espero en</h2><h2 memory_key="ubicacion-titulo">Salón Mirador</h2><address memory_key="ubicacion-direccion">Camino 9</address><iframe src="https://www.google.com/maps?q=Salon+Mirador&amp;output=embed"></iframe></section></body></html>');
  check(enElRotulo.location_name === 'Salón Mirador' && enElRotulo.location_address === 'Camino 9' && enElRotulo.location_map_url === 'https://www.google.com/maps?q=Salon+Mirador', 'un módulo cuyo nombre va en el rótulo de la sección también se lee', JSON.stringify(enElRotulo));
  const rotuloDeVerdad = leerDatosDelDiseno('<html><body><section data-gemini-id="ubicacion"><h2 memory_key="ubicacion-titulo">¿Dónde y cuándo?</h2><address memory_key="ubicacion-direccion">Calle Principal 214, Ciudad</address></section></body></html>');
  check(iguales(rotuloDeVerdad, TODO_NULO), 'un rótulo de sección no se toma por un lugar', JSON.stringify(rotuloDeVerdad));

  // Después de guardar, el cliente corrigió la fecha y el lugar a mano en el
  // editor: cambia el diseño, no el bloque. Manda lo que se ve.
  const [disenoOriginal, bloqueOriginal] = lleno('metamorfosis', 'quinceanera').split(`<script type="application/json" id="${ID_DATOS}">`);
  const corregidoTrasBloque = leerDatosDelDiseno(disenoOriginal.replace(/Sábado 20 de marzo de 2027/g, 'Sábado 30 de octubre de 2027').replace(/Salón de Pruebas QA/g, 'Salón Corregido') + `<script type="application/json" id="${ID_DATOS}">` + bloqueOriginal);
  check(corregidoTrasBloque.event_date === '2027-10-30' && corregidoTrasBloque.location_name === 'Salón Corregido' && corregidoTrasBloque.rsvp_deadline === '2027-03-12' && corregidoTrasBloque.location_address === DIRECCION, 'una corrección hecha a mano en el diseño manda sobre el bloque; lo que el diseño no muestra sigue saliendo del bloque', JSON.stringify(corregidoTrasBloque));
  const sinElLugarEnElDiseno = leerDatosDelDiseno(disenoOriginal.replace(/<section\b[^>]*\bdata-gemini-id="ubicacion[^"]*"[^>]*>[\s\S]*?<\/script>\s*<\/section>/g, '') + `<script type="application/json" id="${ID_DATOS}">` + bloqueOriginal);
  check(sinElLugarEnElDiseno.location_name === LUGAR && sinElLugarEnElDiseno.event_date === '2027-03-20', 'si el diseño ya no muestra el lugar, se devuelve el que el cliente capturó', JSON.stringify(sinElLugarEnElDiseno));
  const bloqueRoto = leerDatosDelDiseno(lleno('metamorfosis', 'quinceanera').replace(/\{"version":1,/, '{"roto":'), XV);
  check(bloqueRoto.event_date === '2027-03-20' && bloqueRoto.location_name === LUGAR && bloqueRoto.rsvp_deadline === null && bloqueRoto.event_name === 'XV años de Regina Valentina', 'un bloque de datos ilegible se ignora y no tira nada', JSON.stringify(bloqueRoto));

  // El nombre del evento sale de la portada y del tipo de evento; nunca del enlace.
  const portada = (cuerpo) => leerDatosDelDiseno(`<!DOCTYPE html><html><body><section data-gemini-id="portada-nombre">${cuerpo}</section></body></html>`, 'Boda');
  check(portada('<p data-gemini-id="p1" memory_key="portada-nombres">Ana &amp; Luis</p>').event_name === 'Boda de Ana y Luis', 'dos nombres juntos en la portada');
  check(portada('<p data-gemini-id="p1" memory_key="portada-nombre-novia">Ana García</p><p data-gemini-id="p2" memory_key="portada-nombre-novio">Luis Pérez</p>').event_name === 'Boda de Ana García y Luis Pérez', 'la pareja por separado');
  check(portada('<h1 data-gemini-id="p1" memory_key="portada-titulo">Alex QA</h1>').event_name === 'Boda de Alex QA', 'un nombre puesto en el título de la portada');
  check(portada('<p data-gemini-id="p1" memory_key="portada-nombres">Nombre &amp; Nombre</p>').event_name === null && portada('<p data-gemini-id="p1" memory_key="portada-nombre">Nombre</p>').event_name === null, 'los nombres de muestra del módulo no cuentan');
  check(portada('<h2 data-gemini-id="p1" memory_key="portada-titulo">Mis quince años</h2><p data-gemini-id="p2" memory_key="portada-intro">Bienvenidos Gente los TQM</p>').event_name === null, 'ni una frase de la portada');
  check(leerDatosDelDiseno(lleno('metamorfosis', 'quinceanera')).event_name === null, 'sin el tipo de evento no se arma el nombre');
  check(leerDatosDelDiseno(lleno('metamorfosis', 'quinceanera'), 'Otro evento').event_name === 'Evento de Regina Valentina', 'un tipo de evento que no es de la lista se nombra "Evento"');
  const [disenoN, bloqueN] = lleno('metamorfosis', 'quinceanera').split(`<script type="application/json" id="${ID_DATOS}">`);
  check(leerDatosDelDiseno(disenoN.replace(/>Regina Valentina</g, '>Regina V. Corregida<') + `<script type="application/json" id="${ID_DATOS}">` + bloqueN, XV).event_name === 'XV años de Regina V. Corregida', 'un nombre corregido a mano en la portada manda sobre el bloque');
  const sinPortada = disenoN.replace(/<section\b[^>]*\bdata-gemini-id="portada[^"]*"[^>]*>[\s\S]*?<\/script>\s*<\/section>/, '');
  check(!/memory_key="portada-/.test(sinPortada) && leerDatosDelDiseno(sinPortada + `<script type="application/json" id="${ID_DATOS}">` + bloqueN, XV).event_name === 'XV años de Regina Valentina', 'si el diseño ya no muestra el nombre, vale el que el cliente capturó');
  const lugarASecas = leerDatosDelDiseno('<html><body><section data-gemini-id="ubicacion-mapa"><p data-gemini-id="u1" memory_key="ubicacion-titulo">Ceremonia religiosa</p><p data-gemini-id="u2" memory_key="ubicacion-lugar">Parroquia</p><address data-gemini-id="u3" memory_key="ubicacion-direccion">San Francisco De Los Reyes</address></section></body></html>', XV);
  check(lugarASecas.location_name === 'Parroquia' && lugarASecas.location_address === 'San Francisco De Los Reyes', 'un lugar que se llama simplemente "Parroquia" (o "Iglesia") sí se devuelve', JSON.stringify(lugarASecas));

  // Una invitación real pesa varios MB por las fotos: no puede volver lento el servicio.
  const pesado = disenioManual(base).replace('</body>', `<img src="data:image/jpeg;base64,${'A1b2C3d4'.repeat(750000)}"></body>`);
  const t0 = Date.now();
  const leidoPesado = leerDatosDelDiseno(pesado);
  const ms = Date.now() - t0;
  check(iguales(sinElMapa(leidoPesado), DEL_MANUAL) && ms < 4000, `un diseño con fotos incrustadas (${(pesado.length / 1048576).toFixed(1)} MB) se lee bien y rápido (${ms} ms)`, JSON.stringify(leidoPesado));
}

// Los diseños para la parte 3 salen del generador de verdad (antes de cerrar la copia de la base).
const disenioA = lleno('metamorfosis', 'quinceanera');
const disenioB = lleno('metamorfosis', 'boda', DATOS_B);
const disenioA2 = lleno('metamorfosis', 'quinceanera', DATOS_A2);
db.close();
rmSync(dataDir, { recursive: true, force: true });
delete process.env.DATA_DIR;

// ===========================================================================
// 3. El contrato por HTTP
// ===========================================================================
const CAMPOS = ['id', 'purchase_id', 'plan_slug', 'event_name', 'slug', 'public_url', 'embed_url', 'event_type', 'event_date', 'event_time', 'rsvp_deadline', 'location_name', 'location_address', 'location_map_url', 'is_active', 'updated_at'];
const TOKEN_SERVICIO = 'token-servicio-de-prueba';
const COMPRAS = { DOS_DISENOS: 9002, OTRO: 9003, VACIA: 9004, SIN_PUBLICAR: 9005 };

const servidor = await iniciarServidorDePrueba({ tokenDeServicio: TOKEN_SERVICIO });
const BASE = servidor.baseUrl;
// Cada petición en una conexión nueva: con las que se reutilizan, Windows
// reinicia alguna de vez en cuando y la prueba fallaba sin que nada estuviera mal.
const pedir = (metodo, ruta, { cuerpo, sesion = false, tokenServicio = null, crudo = false } = {}) => new Promise((resolver, rechazar) => {
  const texto = cuerpo !== undefined ? JSON.stringify(cuerpo) : null;
  const peticion = http.request(`${BASE}${ruta}`, {
    method: metodo,
    agent: false,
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
      let parsed = null;
      if (!crudo) { try { parsed = JSON.parse(textoRespuesta); } catch { /* no es JSON */ } }
      resolver({ estado: respuesta.statusCode, cuerpo: crudo ? textoRespuesta : parsed });
    });
    respuesta.on('error', rechazar);
  });
  peticion.on('error', rechazar);
  if (texto) peticion.write(texto);
  peticion.end();
});
const servicio = async (usuario = servidor.usuarioId) => (await pedir('GET', `/api/service/users/${usuario}`, { tokenServicio: TOKEN_SERVICIO })).cuerpo;
const crearInvitacion = async (html, purchaseId, eventType) => {
  const r = await pedir('POST', '/api/invitations', { sesion: true, cuerpo: { htmlContent: html, eventType, purchaseId: String(purchaseId) } });
  if (!r.cuerpo?.filename) throw new Error(`No se creó la invitación de la compra ${purchaseId}: ${r.estado} ${JSON.stringify(r.cuerpo)}`);
  return r.cuerpo;
};
const camposDe = (inv) => Object.fromEntries(CAMPOS.map((c) => [c, inv[c]]));
const todosLosCampos = (inv) => CAMPOS.every((c) => Object.hasOwn(inv, c));
const esIsoUtc = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(v);
/** Espera a que cambie el segundo del reloj: updated_at tiene precisión de segundos. */
const aLaSiguiente = () => new Promise((r) => setTimeout(r, 1000 - (Date.now() % 1000) + 80));
const abrirBase = () => new (require('better-sqlite3'))(servidor.dbFile, { timeout: 5000 });

try {
  seccion('3. El contrato por HTTP (servidor de prueba)');
  // a) Autenticación, errores y compras de prueba
  {
    const sinToken = await pedir('GET', `/api/service/users/${servidor.usuarioId}`);
    const tokenMalo = await pedir('GET', `/api/service/users/${servidor.usuarioId}`, { tokenServicio: 'otro-token' });
    const idMalo = await pedir('GET', '/api/service/users/7%27%20OR%201=1--', { tokenServicio: TOKEN_SERVICIO });
    const desconocido = await pedir('GET', '/api/service/users/424242424', { tokenServicio: TOKEN_SERVICIO });
    const sinSesion = await pedir('GET', `/api/get-user/${servidor.usuarioId}`);
    check(sinToken.estado === 401 && tokenMalo.estado === 401 && idMalo.estado === 400 && desconocido.estado === 404 && sinSesion.estado === 401, 'sin token, con token equivocado, con id inválido o de un usuario que no existe: 401, 401, 400 y 404; y el panel sigue pidiendo sesión', `${sinToken.estado} ${tokenMalo.estado} ${idMalo.estado} ${desconocido.estado} ${sinSesion.estado}`);

    // Compras del mismo plan (como varias Premium seguidas): una quedará con dos
    // diseños, otra con uno, otra vacía y en otra el diseño no está publicado.
    const base = abrirBase();
    for (const compra of Object.values(COMPRAS)) {
      base.prepare("INSERT OR REPLACE INTO user_plans (user_id, purchase_id, plan_slug, plan_name, invites_included, invites_used, generation_credits, generation_used, iteration_credits, iteration_used) VALUES (?, ?, 'premium', 'Premium', 10, 0, 10, 0, 20, 0)").run(servidor.usuarioId, compra);
    }
    base.close();
  }

  // b) Una compra con dos diseños, otra compra del mismo plan y una compra vacía
  const disenioC = '<!DOCTYPE html><html lang="es"><head><title>Sin datos</title></head><body><p>Una invitación sin datos reconocibles.</p></body></html>';
  const A = await crearInvitacion(disenioA, COMPRAS.DOS_DISENOS, XV);
  const B = await crearInvitacion(disenioB, COMPRAS.DOS_DISENOS, 'Boda');
  const C = await crearInvitacion(disenioC, COMPRAS.OTRO, 'Otro');
  await aLaSiguiente();

  const porId = (resp, id) => resp.invitations.find((inv) => inv.id === id);
  const planDe = (resp, compra) => resp.plans.find((p) => p.purchase_id === compra);
  /** Que cada invitación salga con los mismos 16 campos en todas las rutas donde aparece. */
  const revisarConsistencia = (resp, nombre) => {
    let todoBien = true;
    for (const inv of resp.invitations) {
      if (!todosLosCampos(inv)) { todoBien = false; continue; }
      for (const plan of resp.plans) {
        const enLista = plan.plan_invitations.find((p) => p.id === inv.id);
        if (enLista && !iguales(camposDe(enLista), camposDe(inv))) todoBien = false;
        if (plan.active_invitation?.id === inv.id && !iguales(camposDe(plan.active_invitation), camposDe(inv))) todoBien = false;
      }
    }
    const sinRepetir = new Set(resp.invitations.map((inv) => inv.id)).size === resp.invitations.length;
    // Cada una de las rutas está en la lista de todas.
    for (const plan of resp.plans) {
      for (const inv of plan.plan_invitations) if (!porId(resp, inv.id)) todoBien = false;
    }
    check(todoBien && sinRepetir, nombre);
  };

  let resp = await servicio();
  const planDos = planDe(resp, COMPRAS.DOS_DISENOS);
  const planOtro = planDe(resp, COMPRAS.OTRO);
  const ids = { A: planDos.plan_invitations.find((p) => p.filename === A.filename).id, B: planDos.plan_invitations.find((p) => p.filename === B.filename).id, C: planOtro.plan_invitations.find((p) => p.filename === C.filename).id };
  {
    check(iguales(Object.keys(resp).sort(), ['created_at', 'invitations', 'name', 'plans', 'user_id']), 'la estructura exterior del usuario se conserva', Object.keys(resp).join(','));
    check(resp.plans.length === 5 && [COMPRAS.SIN_PUBLICAR, COMPRAS.VACIA, COMPRAS.OTRO, COMPRAS.DOS_DISENOS, servidor.planId].every((c, i) => resp.plans[i].purchase_id === c), 'las compras van de la más reciente a la más antigua', resp.plans.map((p) => p.purchase_id).join(','));
    check(resp.plans.every((p) => ['id', 'purchase_id', 'plan_slug', 'plan_name', 'invites_included', 'invites_used', 'generation_credits', 'generation_used', 'iteration_credits', 'iteration_used', 'generation_available', 'iteration_available', 'invites_available', 'has_invitation', 'active_invitation', 'plan_invitations'].every((k) => Object.hasOwn(p, k))), 'cada plan conserva sus campos');
    check(planDos.plan_invitations.length === 2 && planDos.plan_invitations.map((p) => p.id).sort().join() === [ids.A, ids.B].sort().join() && planDos.plan_invitations.every(todosLosCampos), 'la compra con dos diseños lista los dos, cada uno completo');
    check(planDos.active_invitation?.id === ids.B && planDos.active_invitation.is_active === 1 && planDos.has_invitation === true && todosLosCampos(planDos.active_invitation), 'la activa es la última que se creó, con is_active 1');
    const archivada = planDos.plan_invitations.find((p) => p.id === ids.A);
    check(archivada.is_active === 0 && archivada.event_date === '2027-03-20' && archivada.event_time === '18:00:00' && archivada.rsvp_deadline === '2027-03-12' && archivada.location_name === LUGAR && archivada.location_address === DIRECCION && archivada.event_type === XV && archivada.event_name === 'XV años de Regina Valentina', 'la archivada conserva sus propios datos con is_active 0', JSON.stringify(camposDe(archivada)));
    const activa = planDos.active_invitation;
    check(activa.event_date === '2027-06-12' && activa.event_time === '17:00:00' && activa.rsvp_deadline === '2027-06-01' && activa.location_name === 'Parroquia San José' && activa.location_address === 'Privada del Valle 8' && activa.event_type === 'Boda' && activa.event_name === 'Boda de Ana García y Luis Pérez' && activa.purchase_id === COMPRAS.DOS_DISENOS && activa.plan_slug === 'premium' && activa.id === ids.B, 'la activa trae el id, la compra, el plan, el nombre del evento y la fecha, la hora, el cierre y el lugar reales del cliente', JSON.stringify(camposDe(activa)));
    check(activa.public_url === `${BASE}/${activa.slug}` && activa.publicUrl === activa.public_url && activa.slug === B.slug && activa.filename === B.filename && activa.size > 0 && typeof activa.size === 'number' && activa.event_domain === null && typeof activa.created_at === 'string', 'se conservan filename, created_at, size, event_domain y publicUrl, y public_url es el enlace que ya se entregaba', JSON.stringify(activa));
    check(planOtro.active_invitation?.id === ids.C && planOtro.plan_invitations.length === 1 && planOtro.plan_slug === 'premium' && planDos.plan_slug === 'premium', 'dos compras del mismo plan mantienen cada una su propio diseño');
    const vacia = planDe(resp, COMPRAS.VACIA);
    check(vacia.active_invitation === null && Array.isArray(vacia.plan_invitations) && vacia.plan_invitations.length === 0 && vacia.has_invitation === false, 'una compra sin invitaciones devuelve active_invitation null y plan_invitations []');
    const planPrueba = planDe(resp, servidor.planId);
    check(planPrueba.active_invitation?.is_active === 1 && planPrueba.plan_invitations.length >= 1 && planPrueba.plan_invitations.filter((p) => p.is_active === 1).length === 1, 'la compra que trae el servidor de prueba tiene una sola publicada (al arrancar, el servidor se asegura de que cada compra tenga una)', JSON.stringify(planPrueba.plan_invitations.map((p) => `${p.id}:${p.is_active}`)));

    const lista = resp.invitations;
    check([ids.A, ids.B, ids.C].every((id) => lista.filter((inv) => inv.id === id).length === 1) && lista.length === resp.plans.reduce((n, p) => n + p.plan_invitations.length, 0), 'la lista de todas trae cada invitación una sola vez, y tantas como hay en todas las compras', lista.map((inv) => inv.id).join(','));
    check(lista.every(todosLosCampos), 'todas traen los 16 campos, también las que no tienen datos');
    const sinDatos = porId(resp, ids.C);
    check(iguales(camposDe(sinDatos), { id: ids.C, purchase_id: COMPRAS.OTRO, plan_slug: 'premium', event_name: null, slug: sinDatos.slug, public_url: `${BASE}/${sinDatos.slug}`, embed_url: `${BASE}/${sinDatos.slug}?embed=true`, event_type: 'Otro', event_date: null, event_time: null, rsvp_deadline: null, location_name: null, location_address: null, location_map_url: null, is_active: 1, updated_at: sinDatos.updated_at }) && esIsoUtc(sinDatos.updated_at), 'sin datos en el diseño: fecha, hora, cierre y lugar en null (nunca una fecha inventada), con su enlace integrado y su última edición', JSON.stringify(camposDe(sinDatos)));
    check(resp.invitations.every((inv) => inv.public_url === `${BASE}/${inv.slug}` && inv.embed_url === `${inv.public_url}?embed=true` && inv.publicUrl === inv.public_url && (inv.event_name === null || typeof inv.event_name === 'string')), 'public_url en minúsculas, embed_url con ?embed=true, publicUrl como alias y event_name con el nombre o en null');
    check(resp.plans.every((p) => p.plan_invitations.every((inv) => esIsoUtc(inv.updated_at))) && lista.every((inv) => esIsoUtc(inv.updated_at)), 'updated_at va en UTC con Z en todas');
    const mtimeDe = (nombre) => statSync(join(servidor.dataDir, 'storage', 'users', servidor.usuarioId, nombre)).mtime.toISOString().replace(/\.\d{3}Z$/, 'Z');
    check(activa.updated_at === mtimeDe(B.filename), 'updated_at es la última edición del archivo guardado', `${activa.updated_at} ${mtimeDe(B.filename)}`);
    revisarConsistencia(resp, 'los 16 campos de cada invitación coinciden en la activa de su compra, en la lista de su compra y en la lista de todas');

    // El enlace público de la activa abre; el de la archivada ya no.
    const publica = await pedir('GET', `/${B.slug}`, { crudo: true });
    const archivadaPublica = await pedir('GET', `/${A.slug}`, { crudo: true });
    check(publica.estado === 200 && publica.cuerpo.includes('Parroquia San José') && archivadaPublica.estado === 404, 'el enlace público de la activa abre y muestra su lugar; el de la archivada ya no abre', `${publica.estado} ${archivadaPublica.estado}`);
  }

  // c) Una compra con un diseño que no está publicado (no hay ninguna activa).
  {
    const carpeta = join(servidor.dataDir, 'storage', 'users', servidor.usuarioId);
    writeFileSync(join(carpeta, 'sin_publicar.html'), disenioA);
    const base = abrirBase();
    base.prepare("INSERT INTO invitations (user_id, filename, slug, event_type, purchase_id, plan_slug, is_active) VALUES (?, 'sin_publicar.html', 'sin-publicar-9005', 'XV Años', ?, 'premium', 0)").run(servidor.usuarioId, COMPRAS.SIN_PUBLICAR);
    base.close();
    const r = await servicio();
    const plan = planDe(r, COMPRAS.SIN_PUBLICAR);
    const panel = await pedir('GET', `/api/get-user/${servidor.usuarioId}`, { sesion: true });
    const planPanel = panel.cuerpo?.plans?.find((p) => p.purchase_id === COMPRAS.SIN_PUBLICAR);
    const enlace = await pedir('GET', '/sin-publicar-9005', { crudo: true });
    check(plan.active_invitation === null && plan.has_invitation === false && plan.plan_invitations.length === 1 && plan.plan_invitations[0].is_active === 0 && plan.plan_invitations[0].location_name === LUGAR && enlace.estado === 404, 'una compra con un diseño pero ninguno publicado devuelve la activa en null (su enlace no abre) y el diseño con is_active 0', JSON.stringify(plan));
    check(planPanel?.active_invitation === null && planPanel?.plan_invitations?.some((inv) => inv.slug === 'sin-publicar-9005' && inv.is_active === 0), 'el panel tampoco presenta una guardada como destacada: la lista en su sección privada', JSON.stringify(planPanel?.active_invitation?.slug ?? null));
  }

  // d) Cambiar la activa: las tres rutas cambian juntas y la otra compra no se toca.
  {
    const antesOtro = camposDe(planDe(resp, COMPRAS.OTRO).active_invitation);
    const activar = await pedir('PATCH', `/api/invitations/${ids.A}/activate`, { sesion: true });
    resp = await servicio();
    const planDos2 = planDe(resp, COMPRAS.DOS_DISENOS);
    check(activar.estado === 200 && planDos2.active_invitation?.id === ids.A && planDos2.active_invitation.is_active === 1 && porId(resp, ids.A).is_active === 1 && porId(resp, ids.B).is_active === 0 && planDos2.plan_invitations.find((p) => p.id === ids.B).is_active === 0, 'al activar la otra, las tres rutas la muestran activa y a la anterior archivada', JSON.stringify(planDos2.plan_invitations.map((p) => `${p.id}:${p.is_active}`)));
    check(iguales(camposDe(planDe(resp, COMPRAS.OTRO).active_invitation), antesOtro) && porId(resp, ids.C).is_active === 1, 'la otra compra del mismo plan queda intacta');
    const publica = await pedir('GET', `/${A.slug}`, { crudo: true });
    const yaNo = await pedir('GET', `/${B.slug}`, { crudo: true });
    check(publica.estado === 200 && publica.cuerpo.includes(LUGAR) && yaNo.estado === 404, 'y así lo abre el público: la nueva activa sí, la que dejó de serlo no', `${publica.estado} ${yaNo.estado}`);
  }

  // e) El cliente cambia la fecha, el cierre y el lugar y guarda: la siguiente consulta lo refleja.
  {
    const antesEdicion = porId(resp, ids.A).updated_at;
    await aLaSiguiente();
    const guardar = await pedir('PUT', `/api/invitations/${servidor.usuarioId}/${encodeURIComponent(A.filename)}`, { sesion: true, cuerpo: { htmlContent: disenioA2 } });
    resp = await servicio();
    const editada = camposDe(porId(resp, ids.A));
    check(guardar.estado === 200 && editada.event_date === '2027-10-30' && editada.event_time === '18:00:00' && editada.rsvp_deadline === '2027-10-15' && editada.location_name === 'Salón Corregido' && editada.location_address === DIRECCION && iguales(camposDe(planDe(resp, COMPRAS.DOS_DISENOS).active_invitation), editada) && editada.updated_at > antesEdicion && esIsoUtc(editada.updated_at), 'al guardar cambios, la siguiente consulta devuelve la edición en todas las rutas y con su updated_at', `${editada.event_date} ${editada.rsvp_deadline} ${editada.location_name} ${editada.updated_at} (antes ${antesEdicion})`);
    check(iguales(camposDe(planDe(resp, COMPRAS.DOS_DISENOS).plan_invitations.find((p) => p.id === ids.A)), editada), 'también en la lista de su compra');
    revisarConsistencia(resp, 'los 16 campos siguen coincidiendo en todas las rutas después de activar y editar');
  }

  // f) Borrar un diseño: queda uno en su compra y pasa a ser el activo.
  {
    const borrar = await pedir('DELETE', `/api/invitations/${ids.B}`, { sesion: true });
    resp = await servicio();
    const planDos3 = planDe(resp, COMPRAS.DOS_DISENOS);
    check(borrar.estado === 200 && planDos3.plan_invitations.length === 1 && planDos3.active_invitation?.id === ids.A && !porId(resp, ids.B) && porId(resp, ids.A).is_active === 1, 'al borrar un diseño desaparece de las tres rutas y el otro sigue como activo', JSON.stringify(planDos3.plan_invitations.map((p) => p.id)));
  }

  // g) El panel sigue igual (usa el mismo armado, sin leer los archivos).
  {
    const panel = await pedir('GET', `/api/get-user/${servidor.usuarioId}`, { sesion: true });
    const planPrueba = panel.cuerpo?.plans?.find((p) => p.purchase_id === servidor.planId);
    const planDos = panel.cuerpo?.plans?.find((p) => p.purchase_id === COMPRAS.DOS_DISENOS);
    check(panel.estado === 200 && Array.isArray(panel.cuerpo.invitations) && panel.cuerpo.plans.every((p) => typeof p.has_invitation === 'boolean' && p.plan_invitations.every((inv) => inv.publicUrl && inv.public_url === inv.publicUrl)) && planPrueba?.active_invitation?.public_url === `${BASE}/${planPrueba.active_invitation.slug}` && planDos?.active_invitation?.id === ids.A, 'el panel conserva lo que leía', JSON.stringify(planPrueba && Object.keys(planPrueba.active_invitation || {})));
  }

  // h) Un usuario sin invitaciones ni planes: listas vacías, sin error.
  {
    const base = abrirBase();
    base.prepare("INSERT OR REPLACE INTO users (user_id, name, invitations_count) VALUES ('999997', 'Sin invitaciones', 0)").run();
    base.close();
    const vacio = await servicio('999997');
    check(Array.isArray(vacio.invitations) && vacio.invitations.length === 0 && Array.isArray(vacio.plans) && vacio.plans.length === 0 && vacio.user_id === '999997', 'un usuario sin invitaciones ni planes devuelve invitations [] y plans []', JSON.stringify(vacio));
  }
} catch (error) {
  // Si el servidor de prueba se cayó, que se vea aquí y no solo el síntoma.
  console.error('\nÚltimas líneas del servidor de prueba:\n' + servidor.registro());
  throw error;
} finally {
  await servidor.detener();
}

console.log(`\n${fallos === 0 ? '✅ TODO BIEN' : '❌ HAY FALLOS'} · ${corridos - fallos}/${corridos} comprobaciones`);
process.exit(fallos === 0 ? 0 : 1);
