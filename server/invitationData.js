/**
 * ============================================================================
 * DATOS DEL EVENTO DE UNA INVITACIÓN GUARDADA
 * ============================================================================
 * Fecha, hora, lugar y cierre de las confirmaciones de cada invitación, para
 * el servicio que las entrega a la app de confirmaciones
 * (GET /api/service/users/:userId).
 *
 * Regla de ese contrato: solo se devuelve lo que el cliente capturó de
 * verdad; lo que no se puede saber queda en null, nunca una fecha inventada.
 *
 * Invitaciones nuevas: el generador guarda dentro lo que el cliente capturó
 * (conDatosDelEvento: un bloque de datos que no se ve ni se ejecuta). Hace
 * falta porque el diseño no siempre tiene dónde poner cada dato (14 de los 25
 * juegos del rack no tienen lugar para la fecha límite).
 *
 * De ahí sale cada dato, en este orden:
 *   1. Lo que la invitación muestra. El cliente puede corregir la fecha o el
 *      lugar a mano en el editor: lo que leen los invitados manda.
 *        - event_date / event_time: el texto de la portada y el contador
 *          regresivo (data-countdown-target="2027-03-20T18:00:00").
 *        - location_*: la primera sección de ubicación, que es el lugar
 *          principal (el que va en la portada): nombre, dirección y mapa.
 *        - rsvp_deadline: la fecha límite de la sección de confirmación.
 *   2. Lo capturado, para lo que el diseño no dice.
 *
 * Invitaciones anteriores al bloque: solo lo que muestra el diseño, que es la
 * última versión que el cliente guardó.
 * ============================================================================
 */

import { existsSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { parseHTML } from 'linkedom';
import { mapsSearch } from './composer/fill.js';
import { eventoKeyDe } from './eventDataSchema.js';

const CAMPOS = ['event_name', 'event_date', 'event_time', 'rsvp_deadline', 'location_name', 'location_address', 'location_map_url'];
const SIN_DATOS = { event_name: null, event_date: null, event_time: null, rsvp_deadline: null, location_name: null, location_address: null, location_map_url: null };
const datosVacios = () => ({ ...SIN_DATOS });

// Las fotos incrustadas no sirven aquí y llegan a pesar varios MB.
const FOTO_EMBEBIDA = /data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g;

// ---------------------------------------------------------------------------
// Formatos
// ---------------------------------------------------------------------------
const fechaValida = (anio, mes, dia) => {
  const a = Number(anio);
  const m = Number(mes);
  const d = Number(dia);
  if (!(a >= 1900 && a <= 2200 && m >= 1 && m <= 12 && d >= 1)) return null;
  if (d > new Date(Date.UTC(a, m, 0)).getUTCDate()) return null;
  return `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};
/** "2027-03-20" tal cual, o null si no es una fecha. */
const soloFecha = (v) => {
  const m = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v) : null;
  return m ? fechaValida(m[1], m[2], m[3]) : null;
};
/** "18:00" o "18:00:00" → "18:00:00"; si no, null. */
const soloHora = (v) => {
  const m = typeof v === 'string' ? /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(v) : null;
  return m && Number(m[1]) <= 23 && Number(m[2]) <= 59 && Number(m[3] ?? 0) <= 59 ? `${String(Number(m[1])).padStart(2, '0')}:${m[2]}:00` : null;
};
const textoCorto = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200) : '');
/** Solo un enlace web; cualquier otra cosa, no. */
const enlaceWeb = (v) => {
  if (typeof v !== 'string' || !/^https?:\/\//i.test(v) || v.length > 500) return null;
  try {
    const u = new URL(v);
    return /^https?:$/.test(u.protocol) ? u.toString() : null;
  } catch {
    return null;
  }
};

// ---------------------------------------------------------------------------
// Fechas y horas tal como se escriben en la invitación
// ---------------------------------------------------------------------------
const MESES = {};
'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ').forEach((m, i) => { MESES[m] = i + 1; });
MESES.setiembre = 9;
'january february march april may june july august september october november december'.split(' ').forEach((m, i) => { MESES[m] = i + 1; });
const NOMBRES_DE_MES = Object.keys(MESES).join('|');

const RX_FECHA_ES = new RegExp(`\\b(\\d{1,2})\\s+de\\s+(${NOMBRES_DE_MES})\\s+d[e:l]e?\\s+(\\d{4})\\b`, 'i');
const RX_FECHA_ISO = /\b(\d{4})-(\d{2})-(\d{2})\b/;
const RX_FECHA_EN = new RegExp(`\\b(${NOMBRES_DE_MES})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*,?\\s+(\\d{4})\\b`, 'i');
const RX_FECHA_EN_DIA_PRIMERO = new RegExp(`\\b(\\d{1,2})\\s+(${NOMBRES_DE_MES})\\s*,?\\s+(\\d{4})\\b`, 'i');
// "2:00 p.m.", "6:30 PM", "18:00 hrs", "18:00". Sin sufijo solo cuenta si no
// puede ser de la mañana ("8:00" no dice si es el día o la noche).
const RX_HORA = /\b(\d{1,2}):(\d{2})\s*(a\.?\s?m\.?|p\.?\s?m\.?|hrs?\.?|h(?![a-z]))?/gi;
const RX_INSTANTE = /(\d{4})-(\d{2})-(\d{2})T(\d{1,2}):(\d{2})/;

/** La primera fecha con año que dice un texto, en cualquier idioma del diseño. */
const fechaEnTexto = (texto) => {
  let m = RX_FECHA_ES.exec(texto);
  if (m) return fechaValida(m[3], MESES[m[2].toLowerCase()], m[1]);
  m = RX_FECHA_ISO.exec(texto);
  if (m) return fechaValida(m[1], m[2], m[3]);
  m = RX_FECHA_EN.exec(texto);
  if (m) return fechaValida(m[3], MESES[m[1].toLowerCase()], m[2]);
  m = RX_FECHA_EN_DIA_PRIMERO.exec(texto);
  if (m) return fechaValida(m[3], MESES[m[2].toLowerCase()], m[1]);
  return null;
};

/** La primera hora que dice un texto, "HH:MM"; si no dice ninguna, null. */
const horaEnTexto = (texto) => {
  RX_HORA.lastIndex = 0;
  let m;
  while ((m = RX_HORA.exec(texto))) {
    let h = Number(m[1]);
    const min = Number(m[2]);
    const sufijo = (m[3] || '').toLowerCase();
    if (min > 59) continue;
    if (sufijo.startsWith('a')) { if (h < 1 || h > 12) continue; h = h % 12; }
    else if (sufijo.startsWith('p')) { if (h < 1 || h > 12) continue; h = (h % 12) + 12; }
    else if (!sufijo.startsWith('h') && h <= 12) continue;
    if (h > 23) continue;
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  }
  return null;
};

/** "2027-03-20T18:00" a partir de un valor del diseño; si no es una fecha, null. */
const instanteDe = (valor) => {
  const m = valor ? RX_INSTANTE.exec(String(valor)) : null;
  if (!m) return null;
  const fecha = fechaValida(m[1], m[2], m[3]);
  if (!fecha || Number(m[4]) > 23 || Number(m[5]) > 59) return null;
  return `${fecha}T${String(Number(m[4])).padStart(2, '0')}:${m[5]}`;
};

// ---------------------------------------------------------------------------
// Lectura del diseño
// ---------------------------------------------------------------------------
// La clave sin el sufijo de la copia ("-i2"): la segunda ubicación es otro lugar.
const claveDe = (el) => (el.getAttribute('memory_key') || '').replace(/-i\d+$/, '').trim();
const textoDe = (el) => String(el?.textContent || '').replace(/\s+/g, ' ').trim();
const esHoja = (el) => !!el && !el.querySelector('[memory_key]');

const elementosConClave = (document, re) => Array.from(document.querySelectorAll('[memory_key]')).filter((el) => re.test(claveDe(el)));

const CLAVE_FECHA = /^(portada-fecha|countdown-(fecha|event-date))$/;
// El nombre del lugar, en el orden en que lo busca el que llena el diseño
// (writeUbicacion). Algunos módulos traen "ubicacion-lugar" como el recuadro
// que contiene además el nombre y la dirección: por eso solo hojas.
const CLAVES_DE_NOMBRE = [/^ubicacion-nombre$/, /^ubicacion-salon$/, /^ubicacion-lugar$/, /^ubicacion-ceremonia-(?:lugar|texto)$/];
const esNombreDeLugar = (el) => CLAVES_DE_NOMBRE.some((re) => re.test(claveDe(el)));
const esDireccion = (el) => /^ubicacion-(?:(?:direccion|calle)|(?:ceremonia-(?:direccion|calle)))$/.test(claveDe(el));
const CLAVE_TITULO = /^ubicacion-titulo$/;
const CLAVE_LIMITE = /^confirmacion-fecha-limite$/;

// Texto de muestra que traen los módulos ("Nombre del lugar", "Calle Principal",
// "Hacienda Nombre"). Un lugar que se llame "Parroquia" o "Iglesia" sí es un
// lugar: ningún módulo los trae solos como muestra.
const DE_EJEMPLO = [
  /\bejemplo\b/i,
  /\bnombre\b/i,
  /\b(?:lugar|direcci[oó]n)\s+(?:del|de la|de)\b/i,
  /^(?:lugar|direcci[oó]n|calle)$/i,
  /\b(?:calle|avenida|av)\.?\s+(?:principal|falsa)\b/i,
  /\bciudad,\s*estado\b/i,
  /\b(?:name of the|venue name|event venue|main street|sample)\b/i,
  /[\[\]{}]|\bdd\b/i
];
const esDeEjemplo = (texto) => DE_EJEMPLO.some((re) => re.test(texto));
const esDireccionReal = (el) => {
  const texto = textoDe(el);
  return !!texto && texto.length <= 300 && !esDeEjemplo(texto);
};
// Un rótulo de sección nunca es el nombre de un lugar.
const ES_ROTULO = /^(?:d[oó]nde|ubicaci[oó]n|el lugar|lugar|la direcci[oó]n|direcci[oó]n|c[oó]mo llegar|el destino|la ubicaci[oó]n|encu[eé]ntranos)\b|[?¿]|^[^\p{L}\p{N}]/mu;

// ---------------------------------------------------------------------------
// Nombre del evento
// ---------------------------------------------------------------------------
// Así se nombra en la app de confirmaciones: el tipo de evento y quién se
// festeja ("Cumpleaños de Alex", "Boda de Ana y Luis"). Con el nombre tal como
// lo escribió el cliente, nunca armado desde el enlace (que pierde acentos).
const ETIQUETA_DEL_EVENTO = { xv: 'XV años', boda: 'Boda', boda_gay_h: 'Boda', boda_gay_m: 'Boda', bautizo: 'Bautizo', comunion: 'Primera Comunión', confirmacion: 'Confirmación', baby_shower: 'Baby shower', cumpleanos: 'Cumpleaños', otro: 'Evento' };
const NO_ES_NOMBRE = /\b(?:boda|a[nñ]os|cumplea[nñ]os|fiesta|invitaci[oó]n|mis|nuestro|nuestra|nuestros|nuestras|invito|invitamos|queremos|bienvenid[oa]s|familias|celebraci[oó]n|evento|quinceañera|pap[áa]s|padres)\b/i;
/** Solo si parece el nombre de una persona, no una frase de la portada. */
const esNombreDePersona = (texto) => !!texto && texto.length >= 2 && texto.length <= 60
  && /^[\p{L}][\p{L} .'-]*$/u.test(texto) && texto.split(/\s+/).length <= 5
  && !esDeEjemplo(texto) && !NO_ES_NOMBRE.test(texto);
const nombresLimpios = (lista) => (Array.isArray(lista) ? lista : []).map(textoCorto).filter(esNombreDePersona).slice(0, 2);

const nombreDelEvento = (eventType, festejados) => (festejados.length && String(eventType || '').trim()
  ? `${ETIQUETA_DEL_EVENTO[eventoKeyDe(eventType)] || 'Evento'} de ${festejados.join(' y ')}`
  : null);

// Los textos de la portada donde el que llena el diseño pone a quienes se
// festejan (writePortada): la pareja por separado, los nombres juntos o uno solo.
const RX_PAREJA_A = /^portada-(?:nombre-)?(?:novia|1|uno)$/;
const RX_PAREJA_B = /^portada-(?:nombre-)?(?:novio|2|dos)$/;
/** Quienes se festejan según la portada; [] si no se ven. */
const leerFestejados = (document) => {
  const hojas = Array.from(document.querySelectorAll('[memory_key]')).filter((el) => esHoja(el));
  const porClave = (re, seJunta) => nombresLimpios(hojas.filter((el) => re.test(claveDe(el))).flatMap((el) => (seJunta ? textoDe(el).split(/\s+[&y]\s+/) : [textoDe(el)])));
  const deLaPareja = [porClave(RX_PAREJA_A, false)[0], porClave(RX_PAREJA_B, false)[0]].filter(Boolean);
  if (deLaPareja.length) return deLaPareja;
  return porClave(/^portada-nombres$/, true).length ? porClave(/^portada-nombres$/, true)
    : porClave(/^portada-nombre$/, false).length ? porClave(/^portada-nombre$/, false)
      : porClave(/^portada-titulo$/, true);
};

const RX_MAPA = /^https?:\/\/(?:www\.)?(?:google\.[a-z.]+\/maps|maps\.google|maps\.app\.goo\.gl|goo\.gl\/maps|waze\.com|apple\.co\/maps)/i;
const entidades = (s) => s.replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#0?39;|&apos;/gi, "'");

/** Enlace para abrir el lugar en el mapa; el marco incrustado se convierte en página normal. */
const enlaceDeMapa = (valor) => {
  const url = entidades(String(valor || '')).trim();
  if (!url || !RX_MAPA.test(url) || /Lugar(?:\+|%20)|(?:Nombre|Direccion|Direcci[oó]n|Ubicaci[oó]n)(?:\+|%20)/i.test(url)) return null;
  try {
    const u = new URL(url);
    u.searchParams.delete('output');
    return u.toString();
  } catch {
    return null;
  }
};

/**
 * El momento del evento según lo que la invitación muestra: el contador
 * regresivo y, si la portada trae una fecha, su <time>. Si se contradicen,
 * null (manda la portada). Lo que solo quede en un script no cuenta: cuando el
 * cliente no dio fecha, el diseño conserva ahí la de muestra del módulo.
 */
const instanteDelDiseno = (document, elementosDeFecha, laPortadaDiceUnaFecha) => {
  const hallados = new Set();
  const agregar = (valor) => { const t = instanteDe(valor); if (t) hallados.add(t); };
  document.querySelectorAll('[data-countdown-target]').forEach((el) => agregar(el.getAttribute('data-countdown-target')));
  if (laPortadaDiceUnaFecha) {
    for (const el of elementosDeFecha) {
      const time = el.tagName === 'TIME' ? el : el.querySelector('time');
      if (time) agregar(time.getAttribute('datetime'));
    }
  }
  return hallados.size === 1 ? [...hallados][0] : null;
};

/** Lugar principal: la primera sección de ubicación con sus datos. */
const leerLugar = (document, datos) => {
  const elementos = Array.from(document.querySelectorAll('[memory_key]'));
  const seccionDe = (el) => (typeof el.closest === 'function' ? el.closest('section') : null);
  const nombres = elementos.filter(esNombreDeLugar);
  const primero = nombres[0];
  let seccion = null;
  let nombreEl = null;
  if (primero) {
    seccion = seccionDe(primero);
    // Lo que pertenece a este lugar: su sección, o sin sección el mismo recuadro.
    const delMismoLugar = (el) => (seccion ? seccion.contains(el) : el === primero || el.contains(primero) || primero.contains(el));
    nombreEl = CLAVES_DE_NOMBRE.map((re) => nombres.find((el) => delMismoLugar(el) && esHoja(el) && re.test(claveDe(el)))).find(Boolean) || null;
  } else {
    // Módulos cuyo nombre va en el rótulo de la sección: el que llena el diseño
    // lo usa así cuando no hay otro sitio. Al lado va la dirección, no una
    // dirección de muestra: si no, el rótulo es solo un rótulo.
    nombreEl = elementosConClave(document, CLAVE_TITULO).find((el) => {
      const seccionTitulo = seccionDe(el);
      const texto = textoDe(el);
      return !!seccionTitulo && !!texto && !esDeEjemplo(texto) && !ES_ROTULO.test(texto)
        && Array.from(seccionTitulo.querySelectorAll('[memory_key]')).some((otro) => esDireccion(otro) && esDireccionReal(otro));
    }) || null;
    seccion = nombreEl ? seccionDe(nombreEl) : null;
  }
  const texto = textoDe(nombreEl);
  if (!texto || texto.length > 200 || esDeEjemplo(texto)) return;
  datos.location_name = texto;

  if (seccion) {
    const direccion = Array.from(seccion.querySelectorAll('[memory_key]')).find((el) => esHoja(el) && esDireccion(el));
    if (direccion && esDireccionReal(direccion)) datos.location_address = textoDe(direccion);
    // El enlace propio del cliente va primero; si el módulo solo trae el mapa
    // incrustado, se usa ese (es el que la invitación le enseña al invitado).
    for (const selector of ['a[href]', 'iframe[src]']) {
      for (const el of Array.from(seccion.querySelectorAll(selector))) {
        const mapa = enlaceDeMapa(el.getAttribute('href') || el.getAttribute('src'));
        if (mapa) { datos.location_map_url = mapa; return; }
      }
    }
    return;
  }
  // Sin sección que las reúna: la primera dirección después del nombre.
  for (let i = elementos.indexOf(nombreEl) + 1; i < elementos.length; i++) {
    if (esNombreDeLugar(elementos[i])) break; // la siguiente ubicación ya es otro lugar
    if (esDireccion(elementos[i])) {
      if (esDireccionReal(elementos[i])) datos.location_address = textoDe(elementos[i]);
      break;
    }
  }
};

/**
 * Lo que la invitación muestra del evento.
 */
const leerDelDiseno = (document, datos) => {
  const elementosDeFecha = elementosConClave(document, CLAVE_FECHA);
  const fechaTexto = elementosDeFecha.map(textoDe).join(' | ').trim();
  const instante = instanteDelDiseno(document, elementosDeFecha, !!fechaTexto);
  const [fechaDelContador, horaDelContador] = instante ? instante.split('T') : [null, null];
  datos.event_date = fechaEnTexto(fechaTexto) || fechaDelContador;
  const horaDeLaPortada = horaEnTexto(fechaTexto);
  // Sin hora del cliente, el asistente deja el mediodía y el formulario del
  // editor la medianoche: no son la hora del evento.
  const horaPorDefecto = horaDelContador === '12:00' || horaDelContador === '00:00';
  const hora = horaDeLaPortada || (horaDelContador && !horaPorDefecto ? horaDelContador : null);
  if (hora) datos.event_time = `${hora}:00`;

  leerLugar(document, datos);

  // El cierre de confirmaciones no puede ser después del evento.
  const limite = fechaEnTexto(elementosConClave(document, CLAVE_LIMITE).map(textoDe).join(' | '));
  if (limite && !(datos.event_date && limite > datos.event_date)) datos.rsvp_deadline = limite;
};

// ---------------------------------------------------------------------------
// Los datos del evento, guardados dentro de la invitación
// ---------------------------------------------------------------------------
export const ID_DATOS = 'invitation-event-data';
// Sin la marca global para buscar (una regex global recuerda dónde se quedó y
// la búsqueda siguiente falla); con ella para borrar.
const RX_BLOQUE = new RegExp(`<script type="application/json" id="${ID_DATOS}">([\\s\\S]*?)</script>`);
const RX_BLOQUES = new RegExp(RX_BLOQUE.source, 'g');

/**
 * El resumen del evento a partir de los datos ya validados del formulario.
 * confirmaciones: si el plan no incluye confirmación de asistencia, la
 * invitación no tiene cierre aunque el formulario lo haya pedido.
 * festejados: quiénes se festejan, para el nombre del evento.
 */
export function resumenDelEvento(data = {}, { confirmaciones = true, festejados = null } = {}) {
  const [lugar] = Array.isArray(data.ubicaciones) ? data.ubicaciones : [];
  const fecha = soloFecha(data.fecha);
  const cierre = soloFecha(data.fecha_limite);
  const nombre = textoCorto(lugar && lugar.lugar);
  const direccion = textoCorto(lugar && lugar.direccion);
  return {
    festejados: nombresLimpios(festejados),
    event_date: fecha,
    event_time: soloHora(data.hora),
    // Un cierre posterior al evento no se entrega: hay que pedirle al cliente corregirlo.
    rsvp_deadline: confirmaciones && cierre && !(fecha && cierre > fecha) ? cierre : null,
    location_name: nombre || null,
    location_address: direccion || null,
    // El mismo enlace que la invitación le da al invitado para llegar.
    location_map_url: nombre || direccion ? (enlaceWeb(lugar && lugar.mapa) || mapsSearch({ lugar: nombre, direccion })) : null
  };
}

/** La invitación con los datos del evento guardados dentro (los anteriores se reemplazan). */
export function conDatosDelEvento(html, datos, opciones) {
  const bloque = `<script type="application/json" id="${ID_DATOS}">${JSON.stringify({ version: 1, ...resumenDelEvento(datos, opciones) }).replace(/</g, '\\u003c')}</script>`;
  const sinBloquePrevio = String(html || '').replace(RX_BLOQUES, '');
  return /<\/body>/i.test(sinBloquePrevio) ? sinBloquePrevio.replace(/<\/body>/i, `${bloque}\n</body>`) : `${sinBloquePrevio}\n${bloque}`;
}

/** Lo que el cliente capturó, si la invitación lo trae; si no (o no se entiende), null. */
export function datosGuardados(html) {
  const m = typeof html === 'string' ? RX_BLOQUE.exec(html) : null;
  if (!m) return null;
  try {
    const b = JSON.parse(m[1]);
    if (!b || typeof b !== 'object') return null;
    const fecha = soloFecha(b.event_date);
    const cierre = soloFecha(b.rsvp_deadline);
    const nombre = textoCorto(b.location_name);
    const direccion = textoCorto(b.location_address);
    return {
      festejados: nombresLimpios(b.festejados),
      event_date: fecha,
      event_time: soloHora(b.event_time),
      rsvp_deadline: cierre && !(fecha && cierre > fecha) ? cierre : null,
      location_name: nombre || null,
      location_address: direccion || null,
      location_map_url: enlaceWeb(b.location_map_url)
    };
  } catch {
    return null;
  }
}

/**
 * Los datos del evento de una invitación: lo que muestra el diseño y, para lo
 * que el diseño no dice, lo que el cliente capturó. eventType es el tipo de
 * evento de la invitación, para el nombre. Nunca lanza: lo que no se puede
 * saber queda en null.
 */
export function leerDatosDelDiseno(html, eventType = '') {
  const datos = datosVacios();
  let festejadosDelDiseno = null;
  try {
    if (typeof html !== 'string' || html.length < 40) return datos;
    const sinFotos = html.replace(FOTO_EMBEBIDA, '');
    const { document } = parseHTML(sinFotos);
    if (!document) return datos;
    leerDelDiseno(document, datos);
    festejadosDelDiseno = leerFestejados(document);
  } catch {
    // Un diseño que no se puede leer no detiene la respuesta: queda en null.
  }
  try {
    const guardados = datosGuardados(html);
    for (const campo of CAMPOS) if (campo !== 'event_name' && datos[campo] == null && guardados && guardados[campo] != null) datos[campo] = guardados[campo];
    datos.event_name = nombreDelEvento(eventType, festejadosDelDiseno?.length ? festejadosDelDiseno : (guardados?.festejados || []));
  } catch {
    // Un bloque ilegible se ignora.
  }
  return datos;
}

// ---------------------------------------------------------------------------
// Archivos guardados (con memoria de lo ya leído)
// ---------------------------------------------------------------------------
// Lo leído de cada archivo mientras no cambie. La clave es la fecha y el tamaño
// del archivo: en cuanto el cliente guarda, la siguiente lectura es de nuevo.
const leidos = new Map();
const MAXIMO_LEIDOS = 300;

/** { datos, actualizado, size } del archivo de una invitación; null si no existe. */
export function leerArchivo(filePath, eventType = '') {
  try {
    if (!existsSync(filePath)) return null;
    const st = statSync(filePath);
    const previo = leidos.get(filePath);
    if (previo && previo.mtime === st.mtimeMs && previo.size === st.size && previo.eventType === eventType) return previo.valor;
    const valor = { datos: leerDatosDelDiseno(readFileSync(filePath, 'utf-8'), eventType), actualizado: st.mtime, size: st.size };
    if (leidos.size >= MAXIMO_LEIDOS) leidos.clear();
    leidos.set(filePath, { mtime: st.mtimeMs, size: st.size, eventType, valor });
    return valor;
  } catch {
    return null;
  }
}

/**
 * Lee los archivos de varias invitaciones, por id de su fila. Cede el hilo
 * entre archivo y archivo: un usuario con muchas invitaciones grandes no
 * detiene al resto del servidor mientras tanto.
 */
export async function leerArchivos(carpeta, filas) {
  const archivos = new Map();
  for (const fila of filas) {
    const valor = leerArchivo(join(carpeta, String(fila.filename || '')), fila.event_type || '');
    if (valor) archivos.set(fila.id, valor);
    await new Promise((resolver) => setImmediate(resolver));
  }
  return archivos;
}

/** Solo para pruebas: obliga a leer los archivos de nuevo. */
export function olvidarLeidos() {
  leidos.clear();
}

// ---------------------------------------------------------------------------
// El objeto que entrega el servicio
// ---------------------------------------------------------------------------
const isoUtc = (fecha) => (fecha instanceof Date && !Number.isNaN(fecha.getTime()) ? fecha.toISOString().replace(/\.\d{3}Z$/, 'Z') : null);

/**
 * Una invitación para el servicio (GET /api/service/users/:userId). Es la
 * única función que arma el objeto: sale igual en la activa de cada compra,
 * en las de cada compra y en la lista de todas.
 *
 * archivo: lo que devolvió leerArchivo para su HTML guardado (datos del evento
 * y última edición). Sin él no hay archivo: los datos del evento son los de la
 * base (hoy vacíos) o null.
 */
export function objetoDeInvitacion({ fila, public_url, purchase_id = null, plan_slug = null, size = 0, created_at = null, archivo = null }) {
  const datos = archivo?.datos || SIN_DATOS;
  return {
    id: fila.id ?? null,
    purchase_id: purchase_id ?? null,
    plan_slug: plan_slug ?? null,
    event_name: datos.event_name || null,
    slug: fila.slug,
    public_url,
    embed_url: `${public_url}?embed=true`,
    event_type: fila.event_type ?? null,
    event_date: soloFecha(datos.event_date) || soloFecha(fila.event_date) || null,
    event_time: soloHora(datos.event_time) || soloHora(fila.event_time) || null,
    rsvp_deadline: soloFecha(datos.rsvp_deadline),
    location_name: datos.location_name || null,
    location_address: datos.location_address || null,
    location_map_url: datos.location_map_url || null,
    is_active: fila.is_active ? 1 : 0,
    // La última edición es la del archivo: cambia cada vez que el cliente guarda.
    updated_at: archivo ? isoUtc(archivo.actualizado) : null,
    // Categoría para el panel: borrador (sin guardar), guardada (privada) o
    // destacada (is_active = 1, la única que se muestra en público). Un
    // borrador de una invitación ya guardada no cambia su contenido guardado.
    status: fila.status === 'draft' ? 'draft' : 'saved',
    has_draft: fila.has_draft ? 1 : 0,
    draft_updated_at: fila.draft_updated_at || null,
    // Los que ya venían, para quien los leía.
    filename: fila.filename,
    created_at: created_at ?? null,
    size,
    event_domain: fila.event_domain || null,
    publicUrl: public_url
  };
}
