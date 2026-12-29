/**
 * ============================================================================
 * CONTENIDO DE LAS DEMOS DEL CATÁLOGO
 * ============================================================================
 * Las demos de los sets traen textos de ejemplo ("Nombre Apellido",
 * "Nombre & Nombre", "Hacienda Nombre del Lugar", "Banco Nombre"…). Aquí se
 * cambian por datos realistas y ESTABLES por diseño (mismos nombres en la
 * demo en español y en su versión en inglés), sin tocar la estructura ni el
 * diseño visual:
 *   - Nombres de la festejada / novios, papás, padrinos, corte y regalos.
 *   - Lugares, iglesia, banco y tienda de ejemplo.
 * También deja válidas las imágenes base64 de demos antiguas cuyo data URI
 * quedó con "?lock=N" pegado al final (ver freeImageService).
 *
 * El reemplazo se hace sobre los elementos con memory_key (los mismos que
 * entiende el editor), respetando etiquetas y atributos.
 * ============================================================================
 */
import { limpiarLocksEnDataUris } from './freeImageService.js';

const NOMBRES_F = [
  'Valentina', 'Camila', 'Sofía', 'Isabella', 'Mariana', 'Jimena', 'Lucía', 'Ximena', 'Renata',
  'Fernanda', 'Paulina', 'Daniela', 'Regina', 'Andrea', 'Alejandra', 'Guadalupe', 'Emilia',
  'Victoria', 'Natalia', 'Gabriela', 'Paola', 'Mónica', 'Claudia', 'Patricia', 'Adriana',
  'Lorena', 'Verónica', 'Karina', 'Diana', 'Rosa María', 'Alicia', 'Cecilia', 'Elena', 'Irene',
  'Laura', 'Silvia', 'Teresa', 'Beatriz', 'Leticia', 'Margarita'
];
const NOMBRES_M = [
  'Santiago', 'Diego', 'Sebastián', 'Emiliano', 'Mateo', 'Alejandro', 'Daniel', 'Ricardo',
  'Fernando', 'Roberto', 'Luis', 'Jorge', 'Carlos', 'Andrés', 'Mauricio', 'Eduardo', 'Javier',
  'Sergio', 'Raúl', 'Héctor', 'Arturo', 'Gustavo', 'Miguel Ángel', 'José Luis', 'Juan Carlos',
  'Óscar', 'Iván', 'Emilio', 'Leonardo', 'Alonso', 'Felipe', 'Pablo', 'Esteban', 'Rodrigo',
  'Alberto', 'Enrique', 'Rubén', 'Salvador', 'Vicente', 'Ramón'
];
const APELLIDOS = [
  'García', 'Hernández', 'Martínez', 'López', 'González', 'Pérez', 'Rodríguez', 'Sánchez',
  'Ramírez', 'Cruz', 'Flores', 'Morales', 'Ortiz', 'Guerrero', 'Vargas', 'Castillo', 'Jiménez',
  'Reyes', 'Mendoza', 'Herrera', 'Torres', 'Rivera', 'Gómez', 'Díaz', 'Vázquez', 'Romero',
  'Medina', 'Aguilar', 'Silva', 'Rojas', 'Navarro', 'Cortés', 'Ríos', 'Campos', 'Salazar',
  'Luna', 'Ibarra', 'Cervantes', 'Montes', 'Solís', 'Peña', 'Carrillo', 'Bautista', 'Zamora'
];

const hash32 = (s) => {
  let h = 2166136261;
  const str = String(s ?? '');
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

function rng32(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function barajar(lista, rnd) {
  const a = lista.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const decodificar = (s) => String(s)
  .replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&')
  .replace(/&quot;/g, '"')
  .replace(/&#39;|&apos;/g, "'")
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&aacute;/g, 'á').replace(/&eacute;/g, 'é').replace(/&iacute;/g, 'í')
  .replace(/&oacute;/g, 'ó').replace(/&uacute;/g, 'ú').replace(/&ntilde;/g, 'ñ')
  .replace(/&Aacute;/g, 'Á').replace(/&Eacute;/g, 'É').replace(/&Iacute;/g, 'Í')
  .replace(/&Oacute;/g, 'Ó').replace(/&Uacute;/g, 'Ú').replace(/&Ntilde;/g, 'Ñ');

const escapar = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const limpiarTexto = (s) => decodificar(String(s).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

const normalizarEvento = (event) => {
  const e = String(event || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (e.includes('xv') || e.includes('quince') || e.includes('15')) return 'xv-anos';
  return 'boda';
};

/** Contexto de nombres y lugares, determinístico a partir de la semilla del diseño. */
export function crearContextoNombres(seedStr, event) {
  const evento = normalizarEvento(event);
  const esBoda = evento !== 'xv-anos';
  const rnd = rng32(hash32(`catalogo-demo|${seedStr}|${evento}`));
  const f = barajar(NOMBRES_F, rnd);
  const m = barajar(NOMBRES_M, rnd);
  const ap = barajar(APELLIDOS, rnd);
  let fi = 0, mi = 0, api = 0;
  const nuevoF = (lastFijo) => {
    const first = f[fi++ % f.length];
    const l1 = lastFijo || ap[api++ % ap.length];
    const l2 = ap[(api + 11) % ap.length];
    return { first, last: l1, full: `${first} ${l1}`, fullDoble: `${first} ${l1} ${l2}`, sex: 'f' };
  };
  const nuevoM = (lastFijo) => {
    const first = m[mi++ % m.length];
    const l1 = lastFijo || ap[api++ % ap.length];
    const l2 = ap[(api + 13) % ap.length];
    return { first, last: l1, full: `${first} ${l1}`, fullDoble: `${first} ${l1} ${l2}`, sex: 'm' };
  };

  let festejada, novia, novio, padre, madre, padresNovia, padresNovio;
  if (esBoda) {
    novia = nuevoF();
    novio = nuevoM();
    festejada = novia;
    const apNovia = novia.last;
    const apNovio = novio.last;
    padresNovia = { padre: nuevoM(apNovia), madre: nuevoF() };
    padresNovio = { padre: nuevoM(apNovio), madre: nuevoF() };
    padre = padresNovia.padre;
    madre = padresNovia.madre;
  } else {
    festejada = nuevoF();
    const apFestejada = festejada.last;
    madre = nuevoF();
    padre = nuevoM(apFestejada);
    novia = festejada;
    novio = nuevoM();
    padresNovia = { padre, madre };
    padresNovio = { padre, madre };
  }
  const pareja = { novia, novio };

  // Nombres para padrinos, corte y demás (sin repetir entre sí dentro de una misma lista).
  const damas = Array.from({ length: 10 }, (_, i) => nuevoF());
  const caballeros = Array.from({ length: 10 }, (_, i) => nuevoM());
  // 12 parejas para padrinos en pareja y 12 personas extra para padrinos
  // individuales, de modo que no se repita un nombre entre ambos grupos.
  const padrinosF = Array.from({ length: 24 }, (_, i) => nuevoF());
  const padrinosM = Array.from({ length: 24 }, (_, i) => nuevoM());
  const parejas = Array.from({ length: 12 }, (_, i) => ({ f: padrinosF[i], m: padrinosM[i] }));

  const elige = (arr) => arr[Math.floor(rnd() * arr.length)];
  const venues = {
    hacienda: elige(['Hacienda San Gabriel', 'Hacienda Santa Lucía', 'Hacienda Los Encinos']),
    jardin: elige(['Jardín Las Flores', 'Jardín Los Encinos', 'Jardín de las Rosas']),
    salon: elige(['Salón Cristal', 'Salón Vista Hermosa', 'Salón Real']),
    iglesia: elige(['Parroquia San Miguel Arcángel', 'Parroquia de San José', 'Parroquia del Sagrado Corazón'])
  };

  return {
    evento, esBoda, seed: seedStr,
    festejada, novia, novio, pareja, padre, madre,
    padres: { padre, madre }, padresNovia, padresNovio,
    damas, caballeros, padrinosF, padrinosM, parejas,
    banco: elige(['BBVA', 'Banorte', 'Santander']),
    tienda: elige(['Liverpool', 'Palacio de Hierro', 'Sears']),
    numeroEvento8: String(10000000 + (hash32(`${seedStr}|evento`) % 89999999)),
    numeroEvento6: String(100000 + (hash32(`${seedStr}|evento6`) % 899999)),
    venues,
    asignaciones: new Map()
  };
}

// ---------------------------------------------------------------------------
// Recorre el HTML y encuentra los elementos con memory_key (los más internos:
// los contenedores que envuelven a otro memory_key se dejan intactos).
// ---------------------------------------------------------------------------
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

export function elementosConMemoryKey(html) {
  const out = [];
  const stack = [];
  const n = html.length;
  let i = 0;
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt === -1) break;
    if (html.startsWith('<!--', lt)) {
      const e = html.indexOf('-->', lt + 4);
      i = e === -1 ? n : e + 3;
      continue;
    }
    const c = html[lt + 1];
    if (c === '!' || c === '?') {
      const e = html.indexOf('>', lt + 2);
      i = e === -1 ? n : e + 1;
      continue;
    }
    if (c === '/') {
      const e = html.indexOf('>', lt + 2);
      if (e === -1) break;
      const nombre = (html.slice(lt + 2, e).match(/^\s*([a-zA-Z][\w:-]*)/) || [])[1]?.toLowerCase() || '';
      for (let k = stack.length - 1; k >= 0; k--) {
        if (stack[k].tag === nombre) {
          while (stack.length > k) {
            const el = stack.pop();
            if (el.key && !el.hasNested) {
              out.push({ key: el.key, start: el.start, innerStart: el.contentStart, innerEnd: lt });
            }
          }
          break;
        }
      }
      i = e + 1;
      continue;
    }
    if (!/[a-zA-Z]/.test(c || '')) { i = lt + 1; continue; }
    let j = lt + 1;
    let quote = null;
    while (j < n) {
      const ch = html[j];
      if (quote) { if (ch === quote) quote = null; }
      else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === '>') break;
      j++;
    }
    if (j >= n) break;
    const tag = html.slice(lt + 1, j);
    const nombre = (tag.match(/^([a-zA-Z][\w:-]*)/) || [])[1]?.toLowerCase() || '';
    if (nombre === 'script' || nombre === 'style') {
      const cierre = new RegExp(`</${nombre}\\s*>`, 'ig');
      cierre.lastIndex = j + 1;
      const mm = cierre.exec(html);
      i = mm ? mm.index + mm[0].length : j + 1;
      continue;
    }
    const autoCierre = /\/\s*$/.test(tag) || VOID.has(nombre);
    if (!autoCierre) {
      const mk = /\bmemory_key\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(tag);
      if (mk) {
        for (const el of stack) if (el.key) el.hasNested = true;
        stack.push({ tag: nombre, key: mk[1] ?? mk[2], start: lt, contentStart: j + 1, hasNested: false });
      } else {
        stack.push({ tag: nombre, key: null, start: lt, contentStart: j + 1, hasNested: false });
      }
    }
    i = j + 1;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Contexto de género: la etiqueta del rol (Mamá/Papá, Madrina/Padrino,
// Dama/Caballero…) suele ir junto al nombre. Se busca la más cercana.
// ---------------------------------------------------------------------------
const ROL_RE = /(?<![a-záéíóúñ])(madrina|madrinas|mamá|mama|madre|dama|damas|padrino|padrinos|papá|papa|padre|caballero|caballeros|chambel[aá]n|chambelanes|chambel[aá]nes)(?![a-záéíóúñ])/gi;
const SIDE_NOVIA_RE = /(?:novia|de\s+ella|familia\s+(?:uno|1))(?![a-záéíóúñ])/gi;
const SIDE_NOVIO_RE = /(?:novio|de\s+él|de\s+el\b|familia\s+(?:dos|2))(?![a-záéíóúñ])/gi;

function limpiarContexto(raw) {
  let txt = String(raw || '');
  for (const tag of ['style', 'script']) {
    // Bloques completos.
    txt = txt.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi'), ' ');
    // Ventana que empieza a mitad de un bloque: cortar hasta su cierre.
    const cierre = `</${tag}>`;
    const idx = txt.toLowerCase().indexOf(cierre);
    if (idx !== -1) {
      const apertura = txt.search(new RegExp(`<${tag}\\b`, 'i'));
      if (apertura === -1 || idx < apertura) txt = txt.slice(idx + cierre.length);
    }
    // Ventana que termina a mitad de un bloque: cortar desde su apertura.
    txt = txt.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*$`, 'i'), ' ');
  }
  txt = txt
    .replace(/[A-Za-z0-9+/=]{200,}/g, ' ')
    .replace(/data:[^"')]+/g, ' ')
    .replace(/<[^>]*>/g, (m) => { const alt = /\balt="([^"]*)"/i.exec(m); return alt ? ` ${alt[1]} ` : ' '; });
  return decodificar(txt).replace(/\s+/g, ' ').toLowerCase();
}

// Las fotos van incrustadas en base64 (cientos de KB): hay que recorrer
// varios bloques hacia atrás/adelante hasta juntar texto visible suficiente,
// si no la ventana quedaría dentro de una imagen y perdería las etiquetas.
function textoLado(html, desde, haciaAtras) {
  const CHUNK = 4000;
  const MAX = 80000;
  let crudo = '';
  let i = desde;
  let leidos = 0;
  const necesario = haciaAtras ? 700 : 400;
  while (leidos < MAX) {
    if (haciaAtras) {
      if (i <= 0) break;
      const j = Math.max(0, i - CHUNK);
      crudo = html.slice(j, i) + crudo;
      leidos += i - j;
      i = j;
    } else {
      if (i >= html.length) break;
      const j = Math.min(html.length, i + CHUNK);
      crudo += html.slice(i, j);
      leidos += j - i;
      i = j;
    }
    const limpio = limpiarContexto(crudo);
    if (limpio.length >= necesario) {
      return haciaAtras ? limpio.slice(-necesario) : limpio.slice(0, necesario);
    }
  }
  const limpio = limpiarContexto(crudo);
  return haciaAtras ? limpio.slice(-necesario) : limpio.slice(0, necesario);
}

function ventanasContexto(html, el) {
  return {
    antes: textoLado(html, el.start, true),
    despues: textoLado(html, el.innerEnd + 1, false)
  };
}

function masCercano(ventanas, re, valorDe) {
  const { antes, despues } = ventanas;
  let m;
  let mejor = null;
  re.lastIndex = 0;
  while ((m = re.exec(antes))) mejor = { valor: valorDe(m[0]), dist: antes.length - m.index };
  re.lastIndex = 0;
  if ((m = re.exec(despues))) {
    const c = { valor: valorDe(m[0]), dist: m.index };
    if (!mejor || c.dist < mejor.dist) mejor = c;
  }
  return mejor ? mejor.valor : null;
}

function sexoPorContexto(html, el) {
  const sexoDe = (w) => /^(madrina|madrinas|mamá|mama|madre|dama|damas)$/.test(w.trim()) ? 'f' : 'm';
  return masCercano(ventanasContexto(html, el), ROL_RE, sexoDe);
}

/** 'novia' | 'novio' | null según las etiquetas visibles cercanas ("Padres de ella", "Madre del novio"...). */
function ladoPorContexto(html, el) {
  const v = ventanasContexto(html, el);
  const a = masCercano(v, SIDE_NOVIA_RE, () => 'novia');
  const b = masCercano(v, SIDE_NOVIO_RE, () => 'novio');
  if (a && b) {
    // Si ambos aparecen en la ventana, decidir otra vez por distancia real.
    const elegir = (re, valor) => {
      let m, mejor = null;
      re.lastIndex = 0;
      while ((m = re.exec(v.antes))) mejor = { valor, dist: v.antes.length - m.index };
      re.lastIndex = 0;
      if ((m = re.exec(v.despues))) {
        const c = { valor, dist: m.index };
        if (!mejor || c.dist < mejor.dist) mejor = c;
      }
      return mejor;
    };
    const ca = elegir(SIDE_NOVIA_RE, 'novia');
    const cb = elegir(SIDE_NOVIO_RE, 'novio');
    if (ca && cb) return ca.dist <= cb.dist ? 'novia' : 'novio';
    return ca ? 'novia' : cb ? 'novio' : null;
  }
  return a || b;
}

// ---------------------------------------------------------------------------
// Reemplazos de lugares / datos de ejemplo
// ---------------------------------------------------------------------------
function reemplazarLugar(texto, ctx) {
  const v = ctx.venues;
  let out = texto;
  const reglas = [
    [/Colonia Centro,?\s*Ciudad,\s*Estado,\s*C\.P\.\s*00000/g, 'Colonia Centro, Ciudad de México, C.P. 06000'],
    [/Colonia Centro,?\s*Ciudad,\s*Estado/g, 'Colonia Centro, Ciudad de México'],
    [/Col\. Centro,?\s*Ciudad,\s*Estado,\s*C\.P\.\s*00000/g, 'Col. Centro, Ciudad de México, C.P. 06000'],
    [/Col\. Centro,?\s*Ciudad,\s*Estado/g, 'Col. Centro, Ciudad de México'],
    [/Col\. Centro Ciudad de México/g, 'Col. Centro, Ciudad de México'],
    [/Hacienda Nombre del Lugar/g, v.hacienda],
    [/Hacienda Nombre/g, v.hacienda],
    [/Jardín Nombre del Lugar/g, v.jardin],
    [/Salón Nombre del Lugar/g, v.salon],
    [/Salón de Eventos Nombre/g, v.salon],
    [/Nombre del Salón de Eventos/g, v.salon],
    [/Nombre del Club de Playa/g, 'Club de Playa Costa Azul'],
    [/Capilla de San Nombre/g, 'Capilla de San José'],
    [/Nombre del lugar/g, ctx.esBoda ? v.salon : v.salon],
    [/Calle Nombre 123/g, 'Calle Los Pinos 123'],
    [/Avenida Nombre 1234/g, 'Avenida Las Palmas 1234'],
    [/Av\. Nombre de la Calle 1234/g, 'Av. Paseo de las Flores 1234'],
    [/Camino Viejo a Nombre km 4\.5/g, 'Camino Viejo a San Miguel km 4.5'],
    [/Calle Ejemplo 123/g, 'Calle Los Pinos 123'],
    [/Avenida Ejemplo 123/g, 'Avenida Las Palmas 1234'],
    [/Av\. Ejemplo 123/g, 'Av. Paseo de las Flores 123'],
    [/Parroquia Nombre del Lugar/g, v.iglesia],
    [/Parroquia Nombre del Templo/g, v.iglesia],
    [/Parroquia Nombre/g, v.iglesia],
    [/Parroquia de Ejemplo/g, v.iglesia],
    [/·\s*Ciudad(?! de México)/g, '· Ciudad de México'],
    [/,\s*Ciudad(?! de México)/g, ', Ciudad de México'],
    [/Ciudad, Estado/g, 'Ciudad de México'],
    [/C\.P\. 00000/g, 'C.P. 06000']
  ];
  for (const [re, valor] of reglas) {
    if (re.test(out)) {
      re.lastIndex = 0;
      out = out.replace(re, valor);
    }
  }
  return out;
}

function reemplazarDatosRegalo(texto, ctx) {
  const holder = ctx.esBoda ? `${ctx.novia.full} y ${ctx.novio.full}` : ctx.festejada.full;
  let out = texto;
  out = out.replace(/Nombre Apellido/g, holder);
  out = out.replace(/Nombre y Nombre/g, `${ctx.novia.first} y ${ctx.novio.first}`);
  out = out.replace(/Tienda Nombre/g, ctx.tienda);
  out = out.replace(/Tienda Ejemplo/g, ctx.tienda);
  out = out.replace(/Banco Nombre/g, ctx.banco);
  out = out.replace(/Banco Ejemplo/g, ctx.banco);
  out = out.replace(/00000000/g, ctx.numeroEvento8);
  out = out.replace(/000000/g, ctx.numeroEvento6);
  return out;
}

// ---------------------------------------------------------------------------
// Resolución de un elemento con memory_key
// ---------------------------------------------------------------------------
function reemplazarSegmentos(inner, fn) {
  return inner.split(/(<[^>]*>)/g).map((seg) => (seg.startsWith('<') ? seg : fn(seg))).join('');
}

function parDePadrinos(ctx, key) {
  let par = ctx.asignaciones.get(`par:${key}`);
  if (!par) {
    const usados = [...ctx.asignaciones.values()].filter((v) => v && v.__par).length;
    par = { ...ctx.parejas[usados % ctx.parejas.length], __par: true };
    ctx.asignaciones.set(`par:${key}`, par);
  }
  return par;
}

function resolverElemento(el, html, ctx, stats) {
  const inner = html.slice(el.innerStart, el.innerEnd);
  if (!inner || el.innerEnd <= el.innerStart) return null;
  const key = el.key;
  const texto = limpiarTexto(inner);
  const raw = inner;
  const tieneTags = /<\/?[a-zA-Z]/.test(inner);
  const conEspacios = (nuevo) => {
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(raw);
    return `${m[1]}${nuevo}${m[3]}`;
  };
  const cambiado = (nuevo, tipo) => {
    if (nuevo == null || nuevo === texto || nuevo === raw) return null;
    if (tipo === 'nombre') stats.nombres++;
    else if (tipo === 'lugar') stats.lugares++;
    return conEspacios(escapar(nuevo));
  };
  const tieneNombre = /Nombre|Apellido/.test(texto);

  // Elementos con etiquetas internas (spans, <br>…): se reemplaza solo el
  // texto de cada segmento para conservar el marcado y los estilos.
  if (tieneTags) {
    if (key === 'portada-nombres' && tieneNombre) {
      const nombres = ctx.esBoda ? [ctx.novia.first, ctx.novio.first] : [ctx.festejada.first];
      let i = 0;
      const nuevo = reemplazarSegmentos(inner, (seg) => seg.replace(/Nombre/g, () => escapar(nombres[Math.min(i++, nombres.length - 1)])));
      if (nuevo !== inner) { stats.nombres++; return nuevo; }
      return null;
    }
    if (key.startsWith('padrinos-') && tieneNombre) {
      const par = parDePadrinos(ctx, key);
      let i = 0;
      const nuevo = reemplazarSegmentos(inner, (seg) => seg.replace(/Nombre(?:\s+Apellido)?/g, (m) => {
        const p = i++ % 2 === 0 ? par.f : par.m;
        return escapar(/Apellido/.test(m) ? p.full : p.first);
      }));
      if (nuevo !== inner) { stats.nombres++; return nuevo; }
      return null;
    }
    if (key.startsWith('ubicacion-') || key.startsWith('itinerario-') || key === 'portada-lugar') {
      const nuevo = reemplazarSegmentos(inner, (seg) => {
        const dec = decodificar(seg);
        const r = reemplazarLugar(dec, ctx);
        return r === dec ? seg : escapar(r);
      });
      if (nuevo !== inner) { stats.lugares++; return nuevo; }
      return null;
    }
    if (key.startsWith('regalos-') || key.startsWith('detalles-')) {
      const nuevo = reemplazarSegmentos(inner, (seg) => {
        const dec = decodificar(seg);
        const r = reemplazarDatosRegalo(dec, ctx);
        return r === dec ? seg : escapar(r);
      });
      if (nuevo !== inner) { stats.lugares++; return nuevo; }
      return null;
    }
    return null;
  }

  // --- Portada -------------------------------------------------------------
  if (key.startsWith('portada-')) {
    if (key === 'portada-lugar') {
      return cambiado(reemplazarLugar(texto, ctx), 'lugar');
    }
    if (key === 'portada-nombres') {
      if (!tieneNombre) return null;
      return cambiado(ctx.esBoda ? `${ctx.novia.first} & ${ctx.novio.first}` : ctx.festejada.full, 'nombre');
    }
    if (key === 'portada-nombre') {
      if (!tieneNombre) return null;
      if (/^Nombre$/.test(texto)) return cambiado(ctx.esBoda ? ctx.novia.first : ctx.festejada.first, 'nombre');
      return cambiado(ctx.esBoda ? `${ctx.novia.full} & ${ctx.novio.full}` : ctx.festejada.full, 'nombre');
    }
    if (key === 'portada-titulo') {
      if (!tieneNombre) return null;
      return cambiado(ctx.esBoda ? `${ctx.novia.first} & ${ctx.novio.first}` : ctx.festejada.full, 'nombre');
    }
    if (key === 'portada-novia' || key === 'portada-nombre-novia') {
      if (!tieneNombre) return null;
      return cambiado(ctx.novia.first, 'nombre');
    }
    if (key === 'portada-novio' || key === 'portada-nombre-novio') {
      if (!tieneNombre) return null;
      return cambiado(ctx.novio.first, 'nombre');
    }
    if (key === 'portada-nombre-1' || key === 'portada-nombre-uno') {
      if (!tieneNombre) return null;
      return cambiado(ctx.esBoda ? ctx.novia.first : ctx.festejada.first, 'nombre');
    }
    if (key === 'portada-nombre-2' || key === 'portada-nombre-dos') {
      if (!tieneNombre) return null;
      return cambiado(ctx.esBoda ? ctx.novio.first : ctx.festejada.first, 'nombre');
    }
    return null;
  }

  // --- Papás ---------------------------------------------------------------
  if (key.startsWith('padres-') && !key.startsWith('padres-rol')) {
    if (!tieneNombre) return null;
    const combinado = /Nombre\s+(Papá|Papa|Mamá|Mama)/i.test(texto);
    let lado = null;
    if (/novia/.test(key) || /^padres-a(?:-|$)/.test(key) || /nombre-1[ab]$/.test(key)) lado = 'novia';
    else if (/novio/.test(key) || /^padres-b(?:-|$)/.test(key) || /nombre-2[ab]$/.test(key)) lado = 'novio';
    if (!lado) lado = ladoPorContexto(html, el);
    if (ctx.esBoda && !lado) {
      if (/nombre-1$/.test(key)) lado = 'novia';
      else if (/nombre-[234](?:$|-)/.test(key)) lado = 'novio';
      else lado = 'novia';
    }
    const family = ctx.esBoda ? (lado === 'novio' ? ctx.padresNovio : ctx.padresNovia) : ctx.padres;
    if (combinado) {
      return cambiado(`${family.padre.full} & ${family.madre.full}`, 'nombre');
    }
    let sexo = null;
    if (/(?:^|[-_])(madre|mamá|mama)(?:[-_]|$)/i.test(key)) sexo = 'f';
    else if (/(?:^|[-_])(padre|papá|papa)(?:[-_]|$)/i.test(key)) sexo = 'm';
    else if (/1a$|-[ab]-1$|(?:novia|novio)-nombre-1$/.test(key)) sexo = 'm';
    else if (/1b$|-[ab]-2$|(?:novia|novio)-nombre-2$/.test(key)) sexo = 'f';
    else if (/2a$/.test(key)) sexo = 'm';
    else if (/2b$/.test(key)) sexo = 'f';
    if (!sexo) sexo = sexoPorContexto(html, el);
    if (!sexo) {
      if (/nombre-[13]$/.test(key)) sexo = 'f';
      else if (/nombre-[24]$/.test(key)) sexo = 'm';
      else if (/nombre-1$/.test(key)) sexo = 'f';
      else sexo = 'm';
    }
    const persona = sexo === 'f' ? family.madre : family.padre;
    const doble = /Apellido\s+Apellido/i.test(texto) ? persona.fullDoble : persona.full;
    return cambiado(doble, 'nombre');
  }

  // --- Padrinos ------------------------------------------------------------
  if (key.startsWith('padrinos-') && !key.startsWith('padrinos-rol')) {
    if (!tieneNombre) return null;
    if (/Nombre\s+Madrina|Madrina\s+Nombre/i.test(texto)) {
      let p = ctx.asignaciones.get(`singleF:${key}`);
      if (!p) {
        const n = [...ctx.asignaciones.keys()].filter((k) => k.startsWith('singleF:')).length;
        p = ctx.padrinosF[12 + (n % 12)];
        ctx.asignaciones.set(`singleF:${key}`, p);
      }
      return cambiado(p.full, 'nombre');
    }
    if (/Nombre\s+Padrino|Padrino\s+Nombre/i.test(texto)) {
      let p = ctx.asignaciones.get(`singleM:${key}`);
      if (!p) {
        const n = [...ctx.asignaciones.keys()].filter((k) => k.startsWith('singleM:')).length;
        p = ctx.padrinosM[12 + (n % 12)];
        ctx.asignaciones.set(`singleM:${key}`, p);
      }
      return cambiado(p.full, 'nombre');
    }
    const cuantos = (texto.match(/Nombre/g) || []).length;
    if (cuantos >= 2 || /&amp;|&/.test(texto) || /\by\b/i.test(texto)) {
      const par = parDePadrinos(ctx, key);
      const sep = /&/.test(texto) ? ' & ' : ' y ';
      const partes = texto.split(/\s*(?:&| y )\s*/i).filter(Boolean);
      let salida;
      if (partes.length >= 2) {
        const p1 = /Apellido/.test(partes[0]) ? par.f.full : par.f.first;
        const p2 = /Apellido/.test(partes[1]) ? par.m.full : par.m.first;
        salida = `${p1}${sep}${p2}`;
      } else {
        salida = `${par.f.full}${sep}${par.m.full}`;
      }
      return cambiado(salida, 'nombre');
    }
    // Nombre individual: el rol más cercano (Madrina/Padrino) decide.
    let sexo = sexoPorContexto(html, el);
    if (!sexo) {
      const num = Number((key.match(/(\d+)(?:\D*)$/) || [])[1] || 0);
      const esNovio = /novio/.test(key);
      if (/madrina/i.test(texto)) sexo = 'f';
      else if (/padrino/i.test(texto)) sexo = 'm';
      else if (esNovio) sexo = 'm';
      else sexo = num % 2 === 0 ? 'm' : 'f';
    }
    const lista = sexo === 'f' ? ctx.padrinosF : ctx.padrinosM;
    let usado = ctx.asignaciones.get(`single:${key}`);
    if (!usado) {
      const n = [...ctx.asignaciones.keys()].filter((k) => k.startsWith('single:')).length;
      usado = lista[12 + (n % 12)];
      ctx.asignaciones.set(`single:${key}`, usado);
    }
    return cambiado(usado.full, 'nombre');
  }

  // --- Corte de honor ------------------------------------------------------
  if (key.startsWith('corte-') && !key.startsWith('corte-rol') && !key.startsWith('corte-grupo')) {
    if (!tieneNombre) return null;
    let sexo = null;
    if (/dama/i.test(key)) sexo = 'f';
    else if (/caballero|chambelan/i.test(key)) sexo = 'm';
    else if (key === 'corte-honor-nombre') sexo = 'm';
    else if (/^corte-nombre-(\d+)$/.test(key)) sexo = Number(RegExp.$1) % 2 === 1 ? 'm' : 'f';
    if (!sexo) sexo = sexoPorContexto(html, el);
    if (!sexo) sexo = ctx.evento === 'xv-anos' ? 'f' : 'm';
    const siguiente = () => {
      const contador = `corteN${sexo}`;
      const n = ctx.asignaciones.get(contador) || 0;
      ctx.asignaciones.set(contador, n + 1);
      return (sexo === 'f' ? ctx.damas : ctx.caballeros)[n % 10];
    };
    const partes = texto.split(/\s*·\s*/).filter(Boolean);
    if (partes.length > 1) {
      let asignados = ctx.asignaciones.get(`multi:${key}`);
      if (!asignados) {
        asignados = partes.map(() => siguiente());
        ctx.asignaciones.set(`multi:${key}`, asignados);
      }
      return cambiado(asignados.map((p) => p.full).join(' · '), 'nombre');
    }
    let usado = ctx.asignaciones.get(`corte:${key}`);
    if (!usado) {
      usado = siguiente();
      ctx.asignaciones.set(`corte:${key}`, usado);
    }
    return cambiado(usado.full, 'nombre');
  }

  // --- Regalos y detalles --------------------------------------------------
  if (key.startsWith('regalos-') || key.startsWith('detalles-')) {
    if (!/Nombre|Banco|Tienda|000000/.test(texto)) return null;
    const nuevo = reemplazarDatosRegalo(texto, ctx);
    return cambiado(nuevo, 'lugar');
  }

  // --- Ubicación e itinerario ---------------------------------------------
  if (key.startsWith('ubicacion-') || key.startsWith('itinerario-')) {
    if (!/Nombre|Ejemplo|Ciudad|Estado|00000|Lugar/.test(texto)) return null;
    const nuevo = reemplazarLugar(texto, ctx);
    return cambiado(nuevo, 'lugar');
  }

  return null;
}

/**
 * Cambia los textos de ejemplo (nombres, lugares, bancos, tiendas) por datos
 * realistas y estables para el diseño.
 * @param {string} html
 * @param {{seed?:string, event?:string}} opts
 * @returns {{html:string, cambios:{nombres:number, lugares:number, elementos:number}}}
 */
export function personalizarDemoHtml(html, { seed = '', event = '' } = {}) {
  if (!html) return { html, cambios: { nombres: 0, lugares: 0, elementos: 0 } };
  const ctx = crearContextoNombres(seed, event);
  const stats = { nombres: 0, lugares: 0 };
  const elementos = elementosConMemoryKey(html);
  const cambios = [];
  for (const el of elementos) {
    const nuevo = resolverElemento(el, html, ctx, stats);
    if (nuevo != null) cambios.push({ i: el.innerStart, f: el.innerEnd, texto: nuevo });
  }
  let out = html;
  cambios.sort((a, b) => b.i - a.i);
  let aplicados = 0;
  let hasta = out.length;
  for (const c of cambios) {
    if (c.f > hasta) continue;
    out = out.slice(0, c.i) + c.texto + out.slice(c.f);
    hasta = c.i;
    aplicados++;
  }
  // Atributos de ejemplo de los campos de confirmación.
  out = out.replace(/placeholder="(?:Nombre Apellido|Tu nombre y apellido)"/gi, 'placeholder="Tu nombre completo"');
  return { html: out, cambios: { ...stats, elementos: aplicados } };
}

/**
 * Repara una demo del catálogo: quita los "?lock=N" que quedaron pegados a
 * las imágenes base64 y cambia los textos de ejemplo por datos realistas.
 */
export function repararDemoHtml(html, { seed = '', event = '' } = {}) {
  const locks = (String(html).match(/\?lock=\d+/g) || []).length;
  const sinLocks = limpiarLocksEnDataUris(html);
  const r = personalizarDemoHtml(sinLocks, { seed, event });
  return {
    html: r.html,
    cambios: { locks, nombres: r.cambios.nombres, lugares: r.cambios.lugares, elementos: r.cambios.elementos }
  };
}
