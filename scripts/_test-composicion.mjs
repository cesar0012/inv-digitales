// Test del llenado de datos sobre un diseño ya generado (fillProvidedHtml):
// lo que el cliente escribió debe quedar en la invitación, sin restos de la
// muestra del diseño y sin perderse en silencio cuando el diseño no tiene la
// sección. Sin red: las secciones son fijas y reproducen las estructuras del
// rack (ver server/composer/fill.js).
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createRequire } from 'module';

const dataDir = mkdtempSync(join(tmpdir(), 'im-composicion-'));
process.env.DATA_DIR = dataDir;
const { parseHTML } = createRequire(import.meta.url)('linkedom');
const { fillProvidedHtml } = await import('../server/composer/compose.js');
const { default: db } = await import('../server/database.js');

let fallos = 0;
const check = (ok, nombre) => { if (!ok) fallos++; console.log(`  ${ok ? '✓' : '✗'} ${nombre}`); };
const k = (clave, etiqueta = 'p', extra = '') => `<${etiqueta} data-gemini-id="x__${clave}" ${extra}memory_type="text" memory_usage="custom" memory_key="${clave}">`;
const seccion = (id, interior, estilo = '') => `<section data-gemini-id="${id}">${estilo ? `<style>${estilo}</style>` : ''}${interior}</section>`;

const PORTADA = seccion('portada-nombre', `
  ${k('portada-intro')}Había una vez… mis XV años</p>
  ${k('portada-nombre', 'h1')}Nombre Apellido</h1>
  ${k('portada-invitacion')}Te invito a vivir el baile real de mi cuento de hadas</p>
  <time data-gemini-id="x__portada-fecha" memory_type="text" memory_usage="custom" memory_key="portada-fecha" datetime="2027-04-17T19:00">Sábado 17 de abril de 2027</time>`);
const COUNTDOWN = seccion('countdown-cenicienta', `
  ${k('countdown-titulo', 'h2')}Antes de la Medianoche</h2>
  ${k('countdown-label-horas')}Horas</p>
  ${k('countdown-nota')}Sábado 17 de abril de 2027 · cuando las agujas se junten, comenzará la magia.</p>
  ${k('countdown-sin-anio')}Sábado 17 de abril · 7:00 p.m.</p>
  ${k('countdown-mayusculas')}SÁBADO 17 DE ABRIL DE 2027</p>
  ${k('countdown-otro-texto')}Faltan 15 días y 17 razones para bailar.</p>`);
const PADRES = seccion('padres-padre', `
  ${k('padres-titulo', 'h2')}Mis Padres</h2>
  <ul class="pad">
    <li data-em-card="">
      ${k('padres-rol', 'h3')}Mis papás</h3>
      <p class="pad__names">${k('padres-nombre-1', 'span', 'class="pad__name" ')}Nombre Apellido</span> <span class="pad__and" aria-hidden="true">y</span> ${k('padres-nombre-2', 'span', 'class="pad__name" ')}Nombre Apellido</span></p>
    </li>
  </ul>`);
const UBICACION = seccion('ubicacion-mapa', `
  ${k('ubicacion-titulo', 'h2', 'class="ub-t ')}El Palacio</h2>
  ${k('ubicacion-lugar', 'h3')}Salón de Eventos Castillo Real</h3>
  ${k('ubicacion-direccion')}Calle Principal 1</p>
  <time data-gemini-id="x__ubicacion-hora" memory_type="text" memory_usage="custom" memory_key="ubicacion-hora" datetime="2027-04-17T20:00">Sábado 17 de abril · 8:00 p.m.</time>
  <a data-gemini-id="x__ubicacion-boton" memory_type="text" memory_usage="custom" memory_key="ubicacion-boton" href="#">Cómo llegar</a>`,
  '[data-gemini-id="ubicacion-mapa"] .ub-t{display:block;margin:0 0 8px}');
const DETALLES = seccion('detalles-regalo', `
  ${k('detalles-titulo', 'h2')}Detalles importantes</h2>
  <ul class="det">
    <li data-em-row="">${k('detalles-titulo-1', 'h3')}Lluvia de sobres</h3>${k('detalles-texto-1')}Habrá un buzón a la entrada de la recepción.</p></li>
    <li data-em-row="">${k('detalles-titulo-2', 'h3')}Solo adultos</h3>${k('detalles-texto-2')}Amamos a sus pequeños, pero esta noche será una celebración para adultos.</p></li>
    <li data-em-row="">${k('detalles-titulo-3', 'h3')}Etiqueta rigurosa</h3>${k('detalles-texto-3')}Vestido largo para ellas, traje oscuro para ellos.</p></li>
    <li data-em-row="">${k('detalles-titulo-4', 'h3')}Ceremonia desconectada</h3>${k('detalles-texto-4')}Durante la ceremonia te pedimos guardar el teléfono.</p></li>
  </ul>`);
const DETALLES_CLASICO = seccion('detalles-vestimenta', `
  <div class="rejilla">
    <div memory_type="text" memory_usage="custom" memory_key="detalles-bloque-1">
      ${k('detalles-vestimenta', 'h3')}Formal</h3>${k('detalles-texto')}Viste con la paleta del cuento; el blanco es de la quinceañera.</p>
    </div>
    <div memory_type="text" memory_usage="custom" memory_key="detalles-bloque-2">
      ${k('detalles-regalo-rotulo')}Mesa de regalos</p>
      ${k('detalles-regalo-titulo', 'h3')}Ideas</h3>
      ${k('detalles-regalo-texto')}Si deseas tener un detalle con nosotros.</p>
      <a data-gemini-id="x__detalles-regalo-link" memory_type="text" memory_usage="custom" memory_key="detalles-regalo-link" href="https://mesaderegalos.com/ejemplo">mesaderegalos.com</a><br>
      <span data-gemini-id="x__detalles-regalo-dato" memory_type="text" memory_usage="custom" memory_key="detalles-regalo-dato">CLABE: 0000 0000 0000</span>
    </div>
  </div>`);

const documento = (...secciones) => `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"></head><body>${secciones.join('')}</body></html>`;
const BASE = documento(PORTADA, COUNTDOWN, PADRES, UBICACION, DETALLES);
const BASE_CLASICA = documento(PORTADA, PADRES, UBICACION, DETALLES_CLASICO);
const BASE_SOLO_MUESTRA = documento(PORTADA, seccion('detalles-regalo', `${k('detalles-titulo', 'h2')}Detalles</h2><ul><li data-em-row="">${k('detalles-titulo-1', 'h3')}Lluvia de sobres</h3>${k('detalles-texto-1')}Buzón.</p></li><li data-em-row="">${k('detalles-titulo-2', 'h3')}Solo adultos</h3>${k('detalles-texto-2')}Solo adultos.</p></li></ul>`));

const llenar = (html, data, eventType = 'quinceanera') => fillProvidedHtml({ html, eventType, data, hasRsvp: true });
const normal = (t) => String(t || '').replace(/\s+/g, ' ').trim();
const cuerpo = (r) => parseHTML(r.html).document.body;
/** Texto del elemento con esa clave (o con su sufijo de copia: -2, -i2). */
const textoDe = (r, clave) => {
  const rx = new RegExp(`^${clave}-(?:i?\\d+)$`);
  const el = Array.from(cuerpo(r).querySelectorAll('[memory_key]')).find((e) => { const c = e.getAttribute('memory_key') || ''; return c === clave || rx.test(c); });
  return el ? normal(el.textContent) : null;
};
/** Textos editables de una sección, en orden (null si la sección no está). */
const textosDe = (r, idSeccion) => {
  const s = Array.from(cuerpo(r).children).find((e) => e.getAttribute('data-gemini-id') === idSeccion);
  if (!s) return null;
  return Array.from(s.querySelectorAll('[memory_key]')).filter((e) => !e.querySelector('[memory_key]')).map((e) => normal(e.textContent)).filter(Boolean);
};
const igual = (salio, esperado, nombre) => {
  const ok = JSON.stringify(salio) === JSON.stringify(esperado);
  check(ok, `${nombre}${ok ? '' : ` — salió ${JSON.stringify(salio)}`}`);
};
const omitidos = (r, tipo) => r.report.skipped.filter((s) => s.type === tipo).map((s) => s.reason);

const base = {
  nombre: 'Valentina Gutiérrez', fecha: '2027-06-12', hora: '16:30',
  ubicaciones: [{ tipo: 'Recepción', lugar: 'Salón Jardines del Valle', direccion: 'Calle 2', hora: '19:00' }]
};
const REGALO = { tipo: 'Mesa de regalos', detalle: 'Liverpool, evento 512345', enlace: 'https://www.liverpool.com.mx/t/512345' };

console.log('1. Frase de portada');
{
  const r = llenar(BASE, { ...base, frase_portada: 'Mis XV años' });
  igual(textosDe(r, 'portada-nombre'), ['Mis XV años', 'Valentina Gutiérrez', 'Te invito a vivir el baile real de mi cuento de hadas', 'Sábado 12 de junio de 2027 · 4:30 p.m.'], 'la frase del cliente va en el rótulo de entrada; el nombre, la invitación del diseño y la fecha quedan bien');
  check(textosDe(llenar(BASE, base), 'portada-nombre')[0] === 'Había una vez… mis XV años', 'sin frase del cliente, el diseño conserva la suya');
}

console.log('2. Fechas de ejemplo del diseño');
{
  const r = llenar(BASE, base);
  igual(textosDe(r, 'countdown-cenicienta'), [
    'Antes de la Medianoche', 'Horas',
    'Sábado 12 de junio de 2027 · cuando las agujas se junten, comenzará la magia.',
    'Sábado 12 de junio · 7:00 p.m.',
    'SÁBADO 12 DE JUNIO DE 2027',
    'Faltan 15 días y 17 razones para bailar.'
  ], 'la nota de la cuenta regresiva, la fecha sin año y las mayúsculas siguen la fecha real; un número que no es fecha no se toca');
  const otro = llenar(BASE, { ...base, fecha: '2026-12-25', hora: '13:00' });
  check(textoDe(otro, 'countdown-nota').startsWith('Viernes 25 de diciembre de 2026') && textosDe(otro, 'portada-nombre')[3] === 'Viernes 25 de diciembre de 2026 · 1:00 p.m.', 'el día de la semana corresponde a la fecha real');
}

console.log('3. Padres: un solo padre no deja un "y" suelto');
{
  igual(textosDe(llenar(BASE, { ...base, padres: [{ nombre: 'Daniel Gutiérrez', rol: 'Papá' }] }), 'padres-padre'), ['Mis Padres', 'Mi papá', 'Daniel Gutiérrez'], 'un padre');
  igual(textosDe(llenar(BASE, { ...base, padres: [{ nombre: 'Ana Lozano', rol: 'Mamá' }, { nombre: 'Daniel Gutiérrez', rol: 'Papá' }] }), 'padres-padre'), ['Mis Padres', 'Mis papás', 'Ana Lozano', 'Daniel Gutiérrez'], 'dos padres (el "y" de en medio no es editable y no aparece en la lista)');
  // En inglés el formulario manda los roles ya traducidos: es la misma pareja de papás.
  igual(textosDe(llenar(BASE, { ...base, padres: [{ nombre: 'Ana Lozano', rol: 'Mom' }, { nombre: 'Daniel Gutiérrez', rol: 'Dad' }] }), 'padres-padre'), ['Mis Padres', 'Mis papás', 'Ana Lozano', 'Daniel Gutiérrez'], 'con los roles en inglés ("Mom" y "Dad") va la misma etiqueta de pareja');
  igual(textosDe(llenar(BASE, { ...base, padres: [{ nombre: 'Daniel Gutiérrez', rol: 'Dad' }] }), 'padres-padre'), ['Mis Padres', 'Mi dad', 'Daniel Gutiérrez'], 'un solo padre en inglés conserva su rol (en minúscula, como "Mi papá")');
}

console.log('4. Segunda ubicación: su copia conserva los estilos del módulo');
{
  // El primer lugar va sin dirección y el segundo con ella: la copia nace del
  // molde del diseño, no de la primera sección ya llenada (que ya perdió la suya).
  const r = llenar(BASE, { ...base, ubicaciones: [{ tipo: 'Misa', lugar: 'Parroquia de San José', hora: '17:00' }, { tipo: 'Recepción', lugar: 'Salón Jardines del Valle', direccion: 'Calle 2', hora: '19:00' }] });
  const copia = Array.from(cuerpo(r).children).find((e) => e.getAttribute('data-gemini-id') === 'ubicacion-mapa-2');
  check(!!copia, 'la segunda ubicación se crea');
  const estilo = copia ? Array.from(copia.querySelectorAll('style')).map((s) => s.textContent).join('') : '';
  check(estilo.includes('[data-gemini-id="ubicacion-mapa-2"] .ub-t') && !estilo.includes('[data-gemini-id="ubicacion-mapa"]'), 'las reglas de su <style> apuntan a la copia, no a la primera');
  igual(textosDe(r, 'ubicacion-mapa-2'), ['Recepción', 'Salón Jardines del Valle', 'Calle 2', '7:00 p.m.', 'Cómo llegar'], 'y lleva los datos del segundo lugar');
  igual(textosDe(r, 'ubicacion-mapa'), ['Misa', 'Parroquia de San José', '5:00 p.m.', 'Cómo llegar'], 'la primera queda con los del primero');
  // Los textos de la copia no pueden repetir el identificador de los del
  // original: el editor toma el primero que encuentra, así que al corregir la
  // segunda ubicación cambiaba la primera.
  const todos = Array.from(cuerpo(r).querySelectorAll('[data-gemini-id]')).map((e) => e.getAttribute('data-gemini-id'));
  const repetidos = todos.filter((x, i) => todos.indexOf(x) !== i);
  check(repetidos.length === 0, `ningún identificador se repite entre la ubicación y su copia${repetidos.length ? ' → ' + repetidos.join(', ') : ''}`);
  const deLaCopia = copia ? Array.from(copia.querySelectorAll('[data-gemini-id]')).map((e) => e.getAttribute('data-gemini-id')) : [];
  check(deLaCopia.length > 1 && deLaCopia.slice(1).every((x) => x.startsWith('ubicacion-mapa-2__')), `los textos de la copia llevan el nombre de su propia sección: ${deLaCopia.join(', ')}`);
}

console.log('5. Detalles: tarjetas de regalo, solo adultos y código de vestimenta');
{
  // Boda: el único evento cuyo formulario pregunta por "solo adultos".
  const novios = { ...base, persona1: 'Ana López', persona2: 'Luis Pérez' };
  const todo = llenar(BASE, { ...novios, codigo_vestimenta: 'Formal', vestimenta_nota: 'Evitar el color azul', solo_adultos: true, regalos: [REGALO] }, 'boda');
  igual(textosDe(todo, 'detalles-regalo'), [
    'Detalles importantes',
    'Mesa de regalos', 'Liverpool, evento 512345', 'Ver lista en liverpool.com.mx',
    'Solo adultos', 'Amamos a sus pequeños, pero esta noche será una celebración para adultos.',
    'Formal', 'Evitar el color azul',
    'Ceremonia desconectada', 'Durante la ceremonia te pedimos guardar el teléfono.'
  ], 'con todo: el regalo del cliente (con su enlace), solo adultos porque lo pidió, su código y su nota, y una tarjeta del diseño');
  check(omitidos(todo, 'regalos').length === 0 && omitidos(todo, 'vestimenta').length === 0, 'vestimenta y regalos quedaron puestos: no se avisa que falten');
  check(!todo.report.warnings.some((w) => w.type === 'detalles'), 'no queda ningún dato de ejemplo por revisar');

  const nada = llenar(BASE, base);
  igual(textosDe(nada, 'detalles-regalo'), [
    'Detalles importantes',
    'Etiqueta rigurosa', 'Vestido largo para ellas, traje oscuro para ellos.',
    'Ceremonia desconectada', 'Durante la ceremonia te pedimos guardar el teléfono.'
  ], 'sin regalos ni "solo adultos": esas dos tarjetas de la muestra no se publican; las demás son del diseño y se quedan');

  const dos = llenar(BASE, { ...base, regalos: [REGALO, { tipo: 'Lluvia de sobres', detalle: 'Buzón en la entrada' }] });
  igual(textosDe(dos, 'detalles-regalo').slice(0, 6), ['Detalles importantes', 'Mesa de regalos', 'Liverpool, evento 512345', 'Ver lista en liverpool.com.mx', 'Lluvia de sobres', 'Buzón en la entrada'], 'más regalos que tarjetas de regalo: la tarjeta se repite');
  const claves = Array.from(cuerpo(dos).querySelectorAll('[memory_key]')).map((e) => e.getAttribute('memory_key'));
  check(new Set(claves).size === claves.length, 'ninguna clave editable se repite tras copiar la tarjeta');

  const sinNota = llenar(BASE, { ...base, codigo_vestimenta: 'Casual elegante' });
  check(textoDe(sinNota, 'detalles-titulo-3') === 'Casual elegante' && textoDe(sinNota, 'detalles-texto-3') === 'Te sugerimos vestimenta casual elegante.', 'sin nota del cliente, el consejo de la muestra ("vestido largo") se cambia por uno acorde al código elegido');
  const mismo = llenar(BASE, { ...base, codigo_vestimenta: 'Etiqueta rigurosa', vestimenta_nota: 'Traje oscuro' });
  check(textoDe(mismo, 'detalles-texto-3') === 'Traje oscuro', 'la nota del cliente manda sobre el consejo del diseño');
}

console.log('5b. Detalles con tarjetas nombradas por letra (otro módulo del rack)');
{
  const LETRAS = seccion('detalles-vestimenta', `
  ${k('detalles-titulo', 'h2')}Detalles para disfrutar</h2>
  ${k('detalles-intro')}Pequeñas notas para la celebración.</p>
  <div class="rejilla">
    <article>${k('detalles-titulo-a', 'h3')}Jardín y pasto</h3>${k('detalles-texto-a')}La ceremonia será sobre pasto.</p></article>
    <article>${k('detalles-titulo-b', 'h3')}Noche fresca</h3>${k('detalles-texto-b')}Al caer el sol refresca.</p></article>
    <article>${k('detalles-titulo-c', 'h3')}Celebración para adultos</h3>${k('detalles-texto-c')}Con todo cariño, pensamos esta noche solo para adultos.</p></article>
  </div>`);
  const BASE_LETRAS = documento(PORTADA, LETRAS);
  // Sin pedirlo: la tarjeta de "solo adultos" no se publica (decir a los
  // invitados que el evento es solo para adultos cuando no lo es).
  igual(textosDe(llenar(BASE_LETRAS, base), 'detalles-vestimenta'), ['Detalles para disfrutar', 'Pequeñas notas para la celebración.', 'Jardín y pasto', 'La ceremonia será sobre pasto.', 'Noche fresca', 'Al caer el sol refresca.'], 'las tarjetas se reconocen y la de "solo adultos" se retira');
  const novios = { ...base, persona1: 'Ana López', persona2: 'Luis Pérez' };
  const pedida = llenar(BASE_LETRAS, { ...novios, solo_adultos: true }, 'boda');
  check(textosDe(pedida, 'detalles-vestimenta').includes('Celebración para adultos'), 'y se queda cuando el cliente sí lo pide');
  // Otras formas de decirlo.
  for (const titulo of ['Solo adultos', 'Celebraremos solo con adultos', 'No habrán niños', 'Fiesta de adultos']) {
    const html = seccion('detalles-vestimenta', `<article>${k('detalles-titulo-a', 'h3')}${titulo}</h3>${k('detalles-texto-a')}Texto.</p></article>`);
    check(textosDe(llenar(documento(PORTADA, html), base), 'detalles-vestimenta') === null, `"${titulo}" sin pedirlo: la sección queda vacía y no se publica`);
    check(llenar(documento(PORTADA, html), { ...novios, solo_adultos: true }, 'boda').html.includes(titulo), `"${titulo}" pedido: se publica`);
  }
  // Si una sola tarjeta fuera de adultos, la sección no queda coja.
  const mixta = seccion('detalles-vestimenta', `<article>${k('detalles-titulo-a', 'h3')}Estacionamiento</h3>${k('detalles-texto-a')}Valet en la entrada.</p></article><article>${k('detalles-titulo-b', 'h3')}Solo adultos</h3>${k('detalles-texto-b')}Solo adultos.</p></article>`);
  igual(textosDe(llenar(documento(PORTADA, mixta), base), 'detalles-vestimenta'), ['Estacionamiento', 'Valet en la entrada.'], 'la tarjeta que sí es del diseño se queda y la de adultos se retira');
}

console.log('6. Detalles (forma del rack): bloque de vestimenta y bloque de regalos');
{
  const conTodo = llenar(BASE_CLASICA, { ...base, codigo_vestimenta: 'Etiqueta', vestimenta_nota: 'Vestido largo', regalos: [REGALO] });
  check(textoDe(conTodo, 'detalles-vestimenta') === 'Etiqueta' && textoDe(conTodo, 'detalles-texto') === 'Vestido largo', 'el bloque de vestimenta toma el código y la nota del cliente');
  check(textoDe(conTodo, 'detalles-regalo-rotulo') === 'Mesa de regalos' && textoDe(conTodo, 'detalles-regalo-titulo') === 'Ideas' && textoDe(conTodo, 'detalles-regalo-texto') === 'Liverpool, evento 512345', 'el bloque de regalos toma el detalle del cliente (el rótulo ya dice de qué regalo se trata)');
  check(textoDe(conTodo, 'detalles-regalo-link') === 'Ver lista en liverpool.com.mx' && /memory_key="detalles-regalo-link"[^>]*href="https:\/\/www\.liverpool\.com\.mx\/t\/512345"/.test(conTodo.html), 'el enlace de ejemplo se cambia por el del cliente');
  check(textoDe(conTodo, 'detalles-regalo-dato') === null, 'la cuenta de ejemplo (CLABE 0000…) no sale');
  check(omitidos(conTodo, 'regalos').length === 0 && omitidos(conTodo, 'vestimenta').length === 0, 'ninguno de los dos se reporta como ausente');

  const sinRegalos = llenar(BASE_CLASICA, { ...base, codigo_vestimenta: 'Etiqueta' });
  check(textoDe(sinRegalos, 'detalles-regalo-titulo') === null && textoDe(sinRegalos, 'detalles-vestimenta') === 'Etiqueta', 'sin regalos, el bloque de regalos de la muestra desaparece y el de vestimenta queda');
  check(omitidos(sinRegalos, 'regalos').length === 0, 'y no hay nada que avisar');

  const transferencia = llenar(BASE_CLASICA, { ...base, regalos: [{ tipo: 'Transferencia', detalle: 'CLABE 1234 5678 9012' }] });
  check(textoDe(transferencia, 'detalles-regalo-rotulo') === 'Transferencia' && textoDe(transferencia, 'detalles-regalo-texto') === 'CLABE 1234 5678 9012' && textoDe(transferencia, 'detalles-regalo-link') === null, 'una transferencia sin enlace: el rótulo y el dato del cliente, sin el enlace de muestra');

  // Dos clases de regalo con un solo bloque de regalos: el bloque se repite.
  const dos = llenar(BASE_CLASICA, { ...base, regalos: [REGALO, { tipo: 'Transferencia', detalle: 'CLABE 1234 5678 9012' }] });
  igual(textosDe(dos, 'detalles-vestimenta'), ['Formal', 'Viste con la paleta del cuento; el blanco es de la quinceañera.', 'Mesa de regalos', 'Ideas', 'Liverpool, evento 512345', 'Ver lista en liverpool.com.mx', 'Transferencia', 'Ideas', 'CLABE 1234 5678 9012'], 'dos regalos: la mesa y la transferencia, cada uno en su bloque');
}

console.log('7. Sección que queda vacía y datos sin sección en el diseño');
{
  const r = llenar(BASE_SOLO_MUESTRA, base);
  check(textosDe(r, 'detalles-regalo') === null, 'si todas las tarjetas eran de regalo y "solo adultos", la sección no se publica vacía');
  check(omitidos(r, 'detalles')[0] === 'La sección no tiene nada que mostrar con tus datos.', 'y se dice por qué');
  const conDatos = llenar(BASE_SOLO_MUESTRA, { ...base, damas: [{ nombre: 'Sofía Herrera' }], regalos: [REGALO], incluir_galeria: true, codigo_vestimenta: 'Formal' });
  check(omitidos(conDatos, 'corte')[0] === 'El diseño no tiene esta sección.', 'datos del corte de honor en un diseño sin corte: se avisa');
  check(omitidos(conDatos, 'galeria')[0] === 'El diseño no tiene esta sección.', 'galería pedida en un diseño sin galería: se avisa');
  check(omitidos(conDatos, 'vestimenta')[0] === 'El diseño no tiene esta sección.', 'un diseño sin dónde poner el código de vestimenta: se avisa');
  check(omitidos(conDatos, 'regalos').length === 0, 'los regalos sí tienen tarjeta: no se avisa');
  check(omitidos(conDatos, 'padrinos').length === 0 && omitidos(conDatos, 'detalles').length === 0, 'una sección sin datos del cliente no se confunde con una sección ausente, y la de detalles se quedó con el regalo');
}

console.log('7b. Una sección sin textos editables (módulo de alambre del rack)');
{
  // Como los wireframes "universales": <section> con tipo conocido, pero sin memory_key.
  const ALAMBRE = seccion('itinerario-universal', `<style>.module-itinerario-universal{display:block}</style><h2>Itinerario</h2><ul><li>18:00 · Misa</li></ul><script>const moduleMetadata = { tags: ["itinerario"], descripcion: "Wireframe universal" };</script>`);
  const r = llenar(documento(PORTADA, ALAMBRE, UBICACION), { ...base, itinerario: [{ hora: '18:00', actividad: 'Misa', descripcion: 'Acción de gracias' }] });
  igual(omitidos(r, 'itinerario'), ['El diseño no tiene esta sección.'], 'con datos del cliente: se avisa de que falta la sección (se puede agregar en el editor), no de que "no tiene espacio"');
  check(!cuerpo(r).innerHTML.includes('itinerario-universal'), 'y el módulo de alambre, con su texto de muestra, no se queda en la invitación');
  igual(omitidos(llenar(documento(PORTADA, ALAMBRE, UBICACION), base), 'itinerario'), ['Sin datos para esta sección.'], 'sin datos del cliente: se retira como cualquier otra sección sin datos');
}

console.log('8. Lo que ya funcionaba sigue igual');
{
  const r = llenar(BASE, { ...base, padrinos: [{ rol: 'Velación', nombres: 'María y José López' }] });
  igual(r.report.modules.map((m) => m.type), ['portada', 'countdown', 'ubicacion', 'detalles'], 'módulos llenados (sin padres en el formulario, esa sección se retira)');
  check(omitidos(r, 'padres')[0] === 'Sin datos para esta sección.', 'y se dice por qué');
  check(r.report.warnings.length === 0, 'sin avisos');
}

console.log('9. Un diseño ya llenado (con su copia) que se vuelve a llenar');
{
  const lugar = (tipo, nombre, mas = {}) => ({ tipo, lugar: nombre, hora: '19:00', ...mas });
  const primera = llenar(BASE, { ...base, ubicaciones: [lugar('Misa', 'Parroquia Uno'), lugar('Recepción', 'Salón Dos', { direccion: 'Calle 2' })] });
  // Otra persona parte de ese diseño ya llenado.
  const otra = llenar(primera.html, { ...base, ubicaciones: [lugar('Ceremonia', 'Iglesia Tres', { hora: '18:00' }), lugar('Fiesta', 'Jardín Cuatro', { direccion: 'Calle 4', hora: '20:00' })] });
  const secciones = (r) => Array.from(cuerpo(r).children).map((e) => e.getAttribute('data-gemini-id')).filter((x) => /^ubicacion/.test(x || ''));
  igual(secciones(otra), ['ubicacion-mapa', 'ubicacion-mapa-2'], 'los nombres de las secciones no acumulan sufijos');
  igual(textosDe(otra, 'ubicacion-mapa-2'), ['Fiesta', 'Jardín Cuatro', 'Calle 4', '8:00 p.m.', 'Cómo llegar'], 'la copia recibe los datos nuevos (antes se quedaba con los de quien la llenó primero)');
  igual(textosDe(otra, 'ubicacion-mapa'), ['Ceremonia', 'Iglesia Tres', '6:00 p.m.', 'Cómo llegar'], 'y la original también');
  check(!/Parroquia Uno|Salón Dos/.test(otra.html), 'no queda ningún dato de la persona anterior');
  const claves = Array.from(cuerpo(otra).querySelectorAll('[memory_key]')).map((e) => e.getAttribute('memory_key'));
  check(claves.some((c) => /-i2$/.test(c)) && !claves.some((c) => /-i\d+-i\d+$/.test(c)), `las claves de la copia conservan un solo sufijo: ${claves.filter((c) => /-i\d+$/.test(c)).slice(0, 3).join(', ')}…`);
  const idsHtml = Array.from(cuerpo(otra).querySelectorAll('[id]')).map((e) => e.getAttribute('id'));
  check(!idsHtml.some((c) => /-i\d+-i\d+$/.test(c)), 'ni los id de los elementos lo acumulan');
  const todos = Array.from(cuerpo(otra).querySelectorAll('[data-gemini-id]')).map((e) => e.getAttribute('data-gemini-id'));
  check(todos.length > 0 && new Set(todos).size === todos.length, 'ningún identificador repetido');

  // Tres lugares sobre un diseño que ya traía dos: la tercera copia nace de la
  // sección original, no de la copia.
  const tres = llenar(primera.html, { ...base, ubicaciones: [lugar('Misa', 'Parroquia Uno'), lugar('Recepción', 'Salón Dos'), lugar('Fiesta', 'Jardín Tres', { direccion: 'Calle 3' })] });
  igual(secciones(tres), ['ubicacion-mapa', 'ubicacion-mapa-2', 'ubicacion-mapa-3'], 'tres lugares: la copia nueva se llama como la tercera');
  igual(textosDe(tres, 'ubicacion-mapa-3'), ['Fiesta', 'Jardín Tres', 'Calle 3', '7:00 p.m.', 'Cómo llegar'], 'y se llena con el tercer lugar');
  const estilo3 = Array.from(cuerpo(tres).children).find((e) => e.getAttribute('data-gemini-id') === 'ubicacion-mapa-3');
  check(!!estilo3 && Array.from(estilo3.querySelectorAll('style')).some((s) => (s.textContent || '').includes('[data-gemini-id="ubicacion-mapa-3"] .ub-t')), 'con las reglas de su propio <style>');
  const todos3 = Array.from(cuerpo(tres).querySelectorAll('[data-gemini-id]')).map((e) => e.getAttribute('data-gemini-id'));
  check(new Set(todos3).size === todos3.length, 'y sin identificadores repetidos');

  // Con un solo lugar, la copia que traía el diseño se retira.
  const una = llenar(primera.html, { ...base, ubicaciones: [lugar('Misa', 'Parroquia Uno')] });
  igual(secciones(una), ['ubicacion-mapa'], 'con un solo lugar, la copia que traía el diseño se retira');
}

console.log('10. Dos textos con el mismo identificador (como lo dejaba un módulo adaptado por la IA)');
{
  const { unificarDataGeminiId, moduleMetadataUnicos } = await import('../server/composer/ids.js');
  const pagina = '<html><body><script>const moduleMetadata = { tags: ["a"] };</script><script>window.x = 1;</script><script>const moduleMetadata = { tags: ["b"] }; console.log(moduleMetadata.tags);</script><script type="application/ld+json">{"a":1}</script><script>var moduleMetadata = { tags: ["c"] };</script><script>let moduleMetadata = { tags: ["d"] };</script></body></html>';
  const unicos = moduleMetadataUnicos(pagina);
  check((unicos.match(/\b(?:const|let|var) moduleMetadata\s*=/g) || []).length === 1 && (unicos.match(/\b(?:const|let|var) moduleMetadata_\d+\s*=/g) || []).length === 3, 'varios módulos que declaran "moduleMetadata" (con const, let o var): solo el primero conserva el nombre (los demás daban "already declared")');
  check(unicos.includes('console.log(moduleMetadata_2.tags)') && unicos.includes('window.x = 1') && unicos.includes('{"a":1}'), 'el cambio va dentro de cada script (también donde se usa) y no toca los demás');
  check(moduleMetadataUnicos('<html><body><script>const moduleMetadata = { tags: ["a"] };</script></body></html>') === '<html><body><script>const moduleMetadata = { tags: ["a"] };</script></body></html>', 'con una sola declaración no se toca nada');
  const { document: docIds } = parseHTML('<!DOCTYPE html><html><body><p data-gemini-id="a__x" memory_key="x">1</p><p data-gemini-id="a__x" memory_key="y">2</p><p data-gemini-id="a__x" memory_key="x">3</p><p data-gemini-id="b__z">4</p><p data-gemini-id="a__x-2">5</p></body></html>');
  const corregidos = unificarDataGeminiId(docIds);
  igual([corregidos, ...Array.from(docIds.querySelectorAll('p')).map((e) => `${e.getAttribute('data-gemini-id')}=${e.textContent}`)],
    [3, 'a__x=1', 'a__y=2', 'a__x-2=3', 'b__z=4', 'a__x-2-2=5'],
    'el repetido toma el nombre de su clave, y si no trae una distinta, un número libre al final; los únicos no se tocan');

  // En una invitación: la etiqueta de la sección y la etiqueta de la tarjeta comparten
  // identificador, cada una con su clave (visto en producción).
  const repetido = (clave, etiqueta, texto) => `<${etiqueta} data-gemini-id="detalles-vestimenta__detalles-rotulo" memory_type="text" memory_usage="custom" memory_key="${clave}">${texto}</${etiqueta}>`;
  const DUPLICADO = seccion('detalles-vestimenta', `${repetido('detalles-rotulo', 'p', 'Detalles importantes')}<ul class="det"><li data-em-row="">${repetido('detalles-titulo-1', 'h3', 'Etiqueta rigurosa')}${k('detalles-texto-1')}Vestido largo para ellas, traje oscuro para ellos.</p></li></ul>`);
  const r = llenar(documento(PORTADA, DUPLICADO), { ...base, codigo_vestimenta: 'Formal' });
  const ids = Array.from(cuerpo(r).querySelectorAll('[data-gemini-id]')).map((e) => e.getAttribute('data-gemini-id'));
  check(new Set(ids).size === ids.length, `la invitación llenada no repite ningún identificador${new Set(ids).size === ids.length ? '' : ' → ' + ids.filter((x, i, a) => a.indexOf(x) !== i).join(', ')}`);
  igual([textoDe(r, 'detalles-rotulo'), textoDe(r, 'detalles-titulo-1')], ['Detalles importantes', 'Formal'], 'y cada texto conserva el suyo: el título de la sección y el código de vestimenta');
  check(ids.includes('detalles-vestimenta__detalles-rotulo') && ids.includes('detalles-vestimenta__detalles-titulo-1'), 'el repetido pasa a llamarse por su propia clave');
}

// La base queda abierta por la conexión del servidor: en Windows no se puede borrar el archivo mientras esté en uso.
db.close();
rmSync(dataDir, { recursive: true, force: true });
console.log(fallos === 0 ? '\nCOMPOSICIÓN OK' : `\n${fallos} fallos`);
process.exit(fallos === 0 ? 0 : 1);
