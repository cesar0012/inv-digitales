/**
 * ============================================================================
 * DEMOS DEL CATÁLOGO EN INGLÉS
 * ============================================================================
 * La página de producto ya tiene su versión en inglés, pero el demo que se
 * abre en el catálogo y en el editor seguía en español. Aquí se genera y se
 * guarda una copia en inglés de cada demo del catálogo (la que se muestra en
 * el iframe y la que carga el editor cuando el idioma es inglés).
 *
 * Reglas:
 *   - La demo en español es la fuente única de verdad. Antes de traducir se
 *     repara en memoria si todavía trae textos de ejemplo o imágenes con
 *     "?lock=N" (así los cambios se ven aunque no se haya guardado la
 *     reparación en disco).
 *   - La demo EN se guarda en storage/catalogo-en/ (fuera de historico, para
 *     que no la importe la sincronización del catálogo) junto con la huella
 *     de la demo ES de la que nació. Si la ES cambia, se vuelve a traducir.
 *   - Además del texto visible, se traducen los textos que los scripts de la
 *     demo escriben en pantalla (mensajes de confirmación, botones, tonos de
 *     las paletas…), que invitationTranslator deja intactos por estar dentro
 *     de <script>. Los nombres propios, fechas, etiquetas y números se
 *     conservan (reglas del traductor).
 * ============================================================================
 */
import { createHash } from 'crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs';
import { join } from 'path';
import { rutaDeDatos } from './ssr/raizDatos.js';
import { repararDemoHtml } from './demoContent.js';
import { traducirInvitacionAIngles, traducirTextos } from './invitationTranslator.js';

const dirHistorico = () => rutaDeDatos('storage', 'historico');
const dirEn = () => rutaDeDatos('storage', 'catalogo-en');
const rutaDemoEs = (filename) => join(dirHistorico(), filename);
const rutaDemoEn = (filename) => join(dirEn(), filename);
const MARCA_EN = /<!-- im-demo-en:([0-9a-f]{16}) -->/;

/** Huella de la demo ES reparada; identifica la versión traducida. */
export const huellaDemo = (html) => createHash('sha1').update(String(html || '')).digest('hex').slice(0, 16);
export const huellaGuardadaDemoEn = (htmlEn) => {
  const m = MARCA_EN.exec(String(htmlEn || ''));
  return m ? m[1] : null;
};

// ¿La demo todavía tiene textos de ejemplo? Se comprueba sin mirar los base64.
const PLACEHOLDER_RE = /\?lock=\d+|nombre apellido|nombre del (?:lugar|templo|sal[oó]n|club)|nombre de la calle|hacienda nombre|jard[ií]n nombre|sal[oó]n nombre|sal[oó]n de eventos nombre|parroquia nombre|parroquia de ejemplo|capilla de san nombre|calle nombre|calle ejemplo|avenida nombre|avenida ejemplo|av\. nombre|av\. ejemplo|camino viejo a nombre|banco nombre|banco ejemplo|tienda nombre|tienda ejemplo|ciudad, estado|c\.p\. 00000|00000000|000000|evento n\.? ?0{6}|cuenta 0{6}|clabe 0{4}|nombre (?:y|&amp;|&) nombre|colonia centro,? ciudad/i;

/**
 * ¿Hay que reparar la demo ES? (imágenes con "?lock=N" o textos de ejemplo)
 * Los data URI base64 se ignoran para no confundir sus dígitos con ceros.
 */
export function necesitaReparacion(html) {
  const s = String(html || '');
  if (!s) return false;
  if (/\?lock=\d+/.test(s)) return true;
  const sinBase64 = s.replace(/data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, '');
  return PLACEHOLDER_RE.test(sinBase64);
}

/** Evento del diseño (boda / xv-anos) para los nombres y lugares de la demo. */
export function eventoDeItem(item = {}) {
  try {
    const perfil = typeof item.design_profile === 'string' ? JSON.parse(item.design_profile) : item.design_profile;
    const clave = perfil?.event?.key;
    if (clave && (clave === 'xv-anos' || clave === 'boda')) return clave;
  } catch { /* perfil dañado: se mira el tipo de evento */ }
  const texto = `${item.event_type || ''} ${item.slug || ''}`.toLowerCase();
  return /xv|quince|15/.test(texto) ? 'xv-anos' : 'boda';
}

/**
 * Lee la demo ES reparada en memoria (sin escribir en disco). Si la demo ya
 * está limpia devuelve el archivo tal cual.
 */
export function leerDemoEsLimpia(filename, { event = '' } = {}) {
  const ruta = rutaDemoEs(filename);
  if (!existsSync(ruta)) return null;
  const original = readFileSync(ruta, 'utf8');
  if (!necesitaReparacion(original)) {
    return { html: original, huella: huellaDemo(original), reparada: false, cambios: null };
  }
  const r = repararDemoHtml(original, { seed: filename, event });
  return { html: r.html, huella: huellaDemo(r.html), reparada: true, cambios: r.cambios };
}

// ---------------------------------------------------------------------------
// Utilidades para los literales de <script>
// ---------------------------------------------------------------------------
const tieneLetras = (s) => /[a-záéíóúñü]/i.test(String(s || ''));

function leerLiteralEn(texto, inicio) {
  const quote = texto[inicio];
  if (quote !== "'" && quote !== '"' && quote !== '`') return null;
  let i = inicio + 1;
  let valor = '';
  let hasExpr = false;
  while (i < texto.length) {
    const c = texto[i];
    if (c === '\\') {
      const n = texto[i + 1];
      if (n === 'n') valor += '\n';
      else if (n === 'r') valor += '\r';
      else if (n === 't') valor += '\t';
      else if (n === 'u' && /^[0-9a-f]{4}$/i.test(texto.slice(i + 2, i + 6))) {
        valor += String.fromCharCode(parseInt(texto.slice(i + 2, i + 6), 16));
        i += 6;
        continue;
      } else if (n === 'x' && /^[0-9a-f]{2}$/i.test(texto.slice(i + 2, i + 4))) {
        valor += String.fromCharCode(parseInt(texto.slice(i + 2, i + 4), 16));
        i += 4;
        continue;
      } else valor += n ?? '';
      i += 2;
      continue;
    }
    if (quote === '`' && c === '$' && texto[i + 1] === '{') hasExpr = true;
    if (c === quote) return { valor, inicio, fin: i + 1, quote, hasExpr };
    valor += c;
    i++;
  }
  return null;
}

/** Codifica un texto como literal JS con el mismo tipo de comilla. */
function codificarLiteral(valor, quote) {
  if (quote === '"') return JSON.stringify(String(valor));
  if (quote === '`') return '`' + String(valor).replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${') + '`';
  return "'" + String(valor)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n') + "'";
}

function literalesEnRango(texto, desde, hasta) {
  const lista = [];
  let i = desde;
  while (i < hasta) {
    const c = texto[i];
    if (c === '/' && texto[i + 1] === '/') { const j = texto.indexOf('\n', i); i = j === -1 || j > hasta ? hasta : j + 1; continue; }
    if (c === '/' && texto[i + 1] === '*') { const j = texto.indexOf('*/', i + 2); i = j === -1 || j > hasta ? hasta : j + 2; continue; }
    if (c === "'" || c === '"' || c === '`') {
      const lit = leerLiteralEn(texto, i);
      if (lit && lit.fin <= hasta && !lit.hasExpr) lista.push(lit);
      i = lit ? lit.fin : i + 1;
      continue;
    }
    i++;
  }
  return lista;
}

/** Fin de una sentencia/expresión que empieza en `inicio` (respeta comillas y paréntesis). */
function finDeExpresion(texto, inicio) {
  let depth = 0;
  let inStr = null;
  let esc = false;
  for (let i = inicio; i < texto.length; i++) {
    const c = texto[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === inStr) inStr = null;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') { inStr = c; continue; }
    if (c === '/' && texto[i + 1] === '/') { const j = texto.indexOf('\n', i); i = j === -1 ? texto.length : j; continue; }
    if (c === '/' && texto[i + 1] === '*') { const j = texto.indexOf('*/', i + 2); i = j === -1 ? texto.length : j + 1; continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') {
      if (depth === 0) return i;
      depth--;
    } else if (depth === 0 && (c === ';' || c === '\n')) {
      if (c === '\n') {
        const resto = texto.slice(i + 1).trimStart();
        if (/^[+?:.,|&]/.test(resto)) continue;
      }
      return i;
    }
  }
  return texto.length;
}

/** Posición del paréntesis que cierra al que está en `abre`. */
function cierreDeParentesis(texto, abre) {
  let depth = 0;
  let inStr = null;
  let esc = false;
  for (let i = abre; i < texto.length; i++) {
    const c = texto[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === inStr) inStr = null;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') { inStr = c; continue; }
    if (c === '(') depth++;
    else if (c === ')') { depth--; if (depth === 0) return i; }
  }
  return texto.length;
}

/** Separa espacios/puntuación ligera de los extremos para no perderla al traducir. */
function partirEnvoltura(valor) {
  const s = String(valor);
  const lead = (s.match(/^[\s·•.,;:]+/) || [''])[0];
  const trail = (s.slice(lead.length).match(/[\s:;.,…]+$/) || [''])[0];
  const fin = s.length - trail.length;
  return { lead, core: s.slice(lead.length, Math.max(lead.length, fin)), trail };
}

const esTextoUI = (valor) => {
  const t = String(valor || '').trim();
  if (!t || t.length > 300 || !tieneLetras(t)) return false;
  if (/[<>]/.test(t)) return false;
  if (/^(?:https?:|data:|\/\/|www\.)/i.test(t)) return false;
  if (/^[.#][\w-]+$/.test(t)) return false;
  if (/^[a-z][a-z0-9_-]*$/.test(t)) return false; // identificadores/estados: load, done…
  if (/^[A-Z0-9_]+$/.test(t)) return false;
  if (/^(?:var|calc|rgb|rgba|hsl|hsla|url|translate|rotate|scale|none|auto|true|false|null|undefined|function|return)$/i.test(t)) return false;
  if (/__|--/.test(t)) return false;
  if (/\b(?:px|rem|em|vh|vw|ms)\b/i.test(t)) return false;
  if (/^(?:#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(t)) return false;
  if (/[\[\]{}]/.test(t)) return false;
  if (/\b(?:document|window|querySelector|classList|addEventListener)\b/.test(t)) return false;
  if (/^(?:&[a-z#0-9]+;\s*)+$/i.test(t)) return false;
  return true;
};

/** Candidatos visibles dentro de un literal que arma HTML por concatenación. */
function candidatosEnFragmentoHtml(valor) {
  const out = [];
  // Cola de un atributo partido en otro literal: ', copiar código">'
  const cola = /^([^<>]*?)"\s*>/.exec(valor);
  if (cola && tieneLetras(cola[1])) {
    const { lead, core, trail } = partirEnvoltura(cola[1]);
    if (core && esTextoUI(core)) out.push({ inicio: lead.length, fin: lead.length + core.length, core });
    return out;
  }
  let i = 0;
  while (i < valor.length) {
    if (valor[i] === '<') {
      const finTag = valor.indexOf('>', i + 1);
      const tag = finTag === -1 ? valor.slice(i) : valor.slice(i, finTag + 1);
      const reAttr = /\s(?:aria-label|aria-description|title|alt|placeholder)="([^"]*)"/g;
      let m;
      const base = i;
      while ((m = reAttr.exec(tag))) {
        const v = m[1];
        if (!tieneLetras(v)) continue;
        const { lead, core } = partirEnvoltura(v);
        if (core && esTextoUI(core)) {
          const pos = base + m.index + m[0].indexOf('"') + 1 + lead.length;
          out.push({ inicio: pos, fin: pos + core.length, core });
        }
      }
      if (finTag === -1) {
        // Etiqueta abierta sin cerrar: el valor del atributo llega hasta el final del literal.
        const abierto = /\s(?:aria-label|aria-description|title|alt|placeholder)="([^"]*)$/.exec(tag);
        if (abierto && tieneLetras(abierto[1])) {
          const { lead, core } = partirEnvoltura(abierto[1]);
          if (core && esTextoUI(core)) {
            const pos = base + abierto.index + abierto[0].indexOf('"') + 1 + lead.length;
            out.push({ inicio: pos, fin: pos + core.length, core });
          }
        }
        break;
      }
      i = finTag + 1;
      continue;
    }
    const finTexto = valor.indexOf('<', i);
    const j = finTexto === -1 ? valor.length : finTexto;
    const seg = valor.slice(i, j);
    if (tieneLetras(seg)) {
      const { lead, core } = partirEnvoltura(seg);
      if (core && esTextoUI(core)) out.push({ inicio: i + lead.length, fin: i + lead.length + core.length, core });
    }
    i = j;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Paletas de color (nombres visibles en el selector de tonos)
// ---------------------------------------------------------------------------
const esNombrePaleta = (valor) => {
  const t = String(valor || '').trim();
  if (!t || t.length > 50) return false;
  if (/^Nombre$/i.test(t)) return false;
  if (!/^[A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñü ,()]{1,49}$/.test(t)) return false;
  if (/^(?:var|rgb|hsl|color-mix|url|none)/i.test(t)) return false;
  return tieneLetras(t);
};

const pareceColor = (expresion) => /(?:#|var\(|--|color-mix|pl\.|WC\.|mix\(|getPropertyValue|rgba?\(|hsla?\()/i.test(String(expresion || ''));

/** Nombres visibles dentro del valor de un atributo de paleta. */
export function nombresDePaleta(valor) {
  const v = String(valor || '').trim();
  if (!v || /^[#0-9a-f,\s]+$/i.test(v) || /Nombre:#hex/i.test(v)) return [];
  const nombres = new Set();
  if (v.startsWith('[')) {
    try {
      const arr = JSON.parse(v);
      if (Array.isArray(arr)) {
        for (const item of arr) {
          if (typeof item === 'string') { if (esNombrePaleta(item)) nombres.add(item.trim()); }
          else if (Array.isArray(item) && typeof item[0] === 'string') { if (esNombrePaleta(item[0])) nombres.add(item[0].trim()); }
          else if (item && typeof item === 'object') {
            const n = typeof item.n === 'string' ? item.n : typeof item.name === 'string' ? item.name : '';
            if (esNombrePaleta(n)) nombres.add(n.trim());
          }
        }
      }
      if (nombres.size) return [...nombres];
    } catch { /* formato no JSON: se intenta por separadores */ }
  }
  for (const parte of v.split(/[|;,]/).map((x) => x.trim()).filter(Boolean)) {
    if (!tieneLetras(parte)) continue;
    if (parte.includes('=')) {
      const nombre = parte.slice(0, parte.indexOf('=')).trim();
      if (esNombrePaleta(nombre)) nombres.add(nombre);
      continue;
    }
    if (parte.includes(':')) {
      const [a, b] = parte.split(':').map((x) => x.trim());
      if (!a) continue;
      if (/^#|^var\(|^rgb|^hsl/i.test(a)) {
        if (esNombrePaleta(b)) nombres.add(b);
      } else if (esNombrePaleta(a)) nombres.add(a);
      continue;
    }
    if (!pareceColor(parte) && esNombrePaleta(parte)) nombres.add(parte);
  }
  return [...nombres];
}

const ATRIBUTOS_PALETA = /\s(data-[a-z0-9-]*(?:palette|names|colors)[a-z0-9-]*)\s*=\s*("([^"]*)"|'([^']*)')/gi;

/** Inventario de textos de scripts y paletas detectados en una demo (para pruebas/admin). */
export function inventarioDemoEn(html) {
  const textos = new Set();
  const paletas = new Set();
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    if (/type\s*=\s*["']application\/ld\+json/i.test(m[1])) continue;
    for (const lit of recolectarLiteralesScript(m[2])) {
      for (const s of lit.subs) (s.kind === 'paleta' ? paletas : textos).add(s.core);
    }
  }
  for (const a of html.matchAll(ATRIBUTOS_PALETA)) {
    for (const n of nombresDePaleta(a[3] ?? a[4] ?? '')) paletas.add(n);
  }
  return { textos: [...textos].sort(), paletas: [...paletas].sort() };
}

// ---------------------------------------------------------------------------
// Análisis de los scripts
// ---------------------------------------------------------------------------
function recolectarLiteralesScript(body) {
  /** start absoluto → { inicio, fin, quote, valor, subs:[{i,f,core,kind}] } */
  const porLiteral = new Map();
  const agregar = (lit, subs, kind) => {
    if (!lit || !subs.length) return;
    const existente = porLiteral.get(lit.inicio);
    if (existente) {
      for (const s of subs) {
        if (!existente.subs.some((x) => x.i === s.i && x.f === s.f)) existente.subs.push({ ...s, kind });
      }
      return;
    }
    porLiteral.set(lit.inicio, { ...lit, subs: subs.map((s) => ({ ...s, kind })) });
  };

  const procesarRango = (desde, hasta, kind = 'ui') => {
    for (const lit of literalesEnRango(body, desde, hasta)) {
      const valor = lit.valor;
      if (!tieneLetras(valor)) continue;
      if (/[<>]/.test(valor)) {
        const subs = candidatosEnFragmentoHtml(valor);
        if (subs.length) agregar(lit, subs, kind);
        continue;
      }
      const { lead, core } = partirEnvoltura(valor);
      if (!core || !esTextoUI(core)) continue;
      agregar(lit, [{ i: lead.length, f: lead.length + core.length, core }], kind);
    }
  };

  // 1) Textos que los scripts escriben en pantalla.
  for (const m of body.matchAll(/\.\s*(?:textContent|innerText|innerHTML|placeholder)\s*=(?!=)\s*/g)) {
    const fin = finDeExpresion(body, m.index + m[0].length);
    procesarRango(m.index + m[0].length, fin, 'ui');
  }
  for (const m of body.matchAll(/\.\s*setAttribute\s*\(\s*(['"])(?:aria-label|aria-description|title|placeholder|alt)\1\s*,\s*/g)) {
    const abre = m.index + m[0].indexOf('(');
    const cierra = cierreDeParentesis(body, abre);
    procesarRango(m.index + m[0].length, cierra, 'ui');
  }
  for (const m of body.matchAll(/\b(?:setCustomValidity|alert|confirm|prompt)\s*\(\s*/g)) {
    const abre = m.index + m[0].indexOf('(');
    const cierra = cierreDeParentesis(body, abre);
    procesarRango(abre + 1, cierra, 'ui');
  }

  // 2) Nombres de paletas en objetos { n: '...' / name: '...' } y pares ['Nombre', color].
  for (const m of body.matchAll(/\b(?:n|name)\s*:\s*(['"])([^'"]{1,60})\1/g)) {
    const nombre = m[2];
    if (!esNombrePaleta(nombre)) continue;
    const inicioLit = m.index + m[0].indexOf(m[1]);
    const leido = leerLiteralEn(body, inicioLit);
    if (leido) {
      const { lead, core } = partirEnvoltura(leido.valor);
      if (core && esNombrePaleta(core)) agregar(leido, [{ i: lead.length, f: lead.length + core.length, core }], 'paleta');
    }
  }
  for (const m of body.matchAll(/\[\s*(['"])([^'"]{1,50})\1\s*,\s*([^\]]{0,220}?)\]/g)) {
    const nombre = m[2];
    if (!esNombrePaleta(nombre) || !pareceColor(m[3])) continue;
    const inicioLit = m.index + m[0].indexOf(m[1]);
    const lit = leerLiteralEn(body, inicioLit);
    if (lit) {
      const { lead, core } = partirEnvoltura(lit.valor);
      if (core && esNombrePaleta(core)) agregar(lit, [{ i: lead.length, f: lead.length + core.length, core }], 'paleta');
    }
  }
  return [...porLiteral.values()];
}

// Textos con los que se detecta si una traducción de verdad falló (el modelo
// a veces devuelve igual lo que ya está en inglés, como "Color" o "Coral").
const PALABRAS_ES = /[áéíóúñü¿¡]|\b(?:regalo|agend\w*|envi\w*|gracias|opci\w*|selecci\w*|tono|foto|ampliar|reservad\w*|sugerid\w*|asistencia|direcci\w*|confirm\w*|recibid\w*|coraz\w*|acompañ\w*|elige|escribe|copiar|c[oó]digo|quinceañera|d[ií]a|hora|s[aá]bado|domingo|lunes|martes|mi[eé]rcoles|jueves|viernes|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|plata|oro viejo|azul|rojo|negro|blanco|verde|morado|champaña|champán|marfil|obsidiana|bronce|vino|cuero|coñac|nogal|terracota|oliva|salvia|malva|p[eé]talo|topo|grafito|esmeralda|turquesa|orqu[ií]dea|lino|arena|palo de rosa|oro rosado|rosa rubor|rosa palo|negro noche|malva humo|azul marino|azul medianoche|azul noche|gris perla|blanco diamante|lavanda helada|azul acero|azul pizarra|verde oliva|roble dorado|rosado de uva|azul polvo|verde hacienda|negro gala|rosa ne[oó]n|cian el[eé]ctrico|amarillo fl[uú]or|blanco brillante|rojo charro|rojo sangre|vino profundo|negro terciopelo|plata oscura|lila, reservado|sugerido para invitados|musgo|oro de hada|lila|lavanda|celeste|menta|dura[zs]no|mostaza|arcilla|canela|madera|zafiro|aqua\w*|aguamarina|n[aá]car|perla|arena|noche|dorado|cuero|bronce|esmeralda)/i;

function traduccionPendiente(core, traducida) {
  return traducida === core && PALABRAS_ES.test(core);
}

async function aplicarTraduccionesAScripts(html, creds) {
  const bloques = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    if (/type\s*=\s*["']application\/ld\+json/i.test(m[1])) continue;
    const bodyStart = m.index + m[0].indexOf('>') + 1;
    const bodyEnd = bodyStart + m[2].length;
    bloques.push({ bodyStart, bodyEnd, body: m[2], literales: recolectarLiteralesScript(m[2]) });
  }
  const textos = new Map();
  for (const b of bloques) for (const lit of b.literales) for (const s of lit.subs) textos.set(s.core, s.core);
  if (!textos.size) return { html, textos: 0, pendientes: [], errores: 0 };

  const lista = [...textos.keys()];
  const traducciones = await traducirTextos(lista, creds);
  const mapa = new Map();
  const pendientes = [];
  lista.forEach((core, i) => {
    const t = traducciones[i];
    mapa.set(core, t);
    if (traduccionPendiente(core, t)) pendientes.push(core);
  });

  const cambiosHtml = [];
  let errores = 0;
  let aplicados = 0;
  for (const b of bloques) {
    if (!b.literales.length) continue;
    let body = b.body;
    const cambios = [];
    for (const lit of b.literales) {
      let valor = lit.valor;
      const subs = lit.subs
        .map((s) => ({ ...s, texto: mapa.get(s.core) }))
        .filter((s) => s.texto && s.texto !== s.core)
        .sort((a, x) => x.i - a.i);
      if (!subs.length) continue;
      for (const s of subs) {
        if (s.f > valor.length || s.i < 0) continue;
        valor = valor.slice(0, s.i) + s.texto + valor.slice(s.f);
        aplicados++;
      }
      if (valor === lit.valor) continue;
      const nuevoLiteral = codificarLiteral(valor, lit.quote);
      const iniRel = lit.inicio;
      const finRel = lit.fin;
      if (iniRel < 0 || finRel > body.length) continue;
      cambios.push({ i: iniRel, f: finRel, texto: nuevoLiteral });
    }
    if (!cambios.length) continue;
    cambios.sort((a, x) => x.i - a.i);
    let nuevoBody = body;
    for (const c of cambios) nuevoBody = nuevoBody.slice(0, c.i) + c.texto + nuevoBody.slice(c.f);
    try {
      // Verifica que el script siga siendo JavaScript válido antes de aplicarlo.
      new Function(nuevoBody);
    } catch (e) {
      errores++;
      console.warn(`[DEMO-EN] script inválido tras traducir, se deja en español: ${e.message}`);
      continue;
    }
    body = nuevoBody;
    cambiosHtml.push({ i: b.bodyStart, f: b.bodyEnd, texto: body });
  }
  cambiosHtml.sort((a, x) => x.i - a.i);
  let out = html;
  for (const c of cambiosHtml) out = out.slice(0, c.i) + c.texto + out.slice(c.f);
  return { html: out, textos: aplicados, pendientes, errores };
}

async function aplicarTraduccionesAPaletas(html, creds) {
  const valores = [];
  for (const m of html.matchAll(ATRIBUTOS_PALETA)) {
    const valor = m[3] ?? m[4] ?? '';
    const nombres = nombresDePaleta(valor);
    if (nombres.length) valores.push({ m, valor, nombres });
  }
  if (!valores.length) return { html, textos: 0, pendientes: [], errores: 0 };
  const unicos = [...new Set(valores.flatMap((v) => v.nombres))];
  const traducciones = await traducirTextos(unicos, creds);
  const mapa = new Map();
  const pendientes = [];
  unicos.forEach((n, i) => {
    const t = traducciones[i];
    mapa.set(n, t);
    if (traduccionPendiente(n, t)) pendientes.push(n);
  });
  const cambios = [];
  for (const { m, valor, nombres } of valores) {
    const orden = [...nombres].sort((a, b) => b.length - a.length);
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(orden.map(esc).join('|'), 'g');
    let cambio = false;
    const nuevo = valor.replace(re, (match) => {
      const t = mapa.get(match);
      if (t && t !== match) { cambio = true; return t; }
      return match;
    });
    if (!cambio) continue;
    const offsetValor = m.index + m[0].indexOf(m[2]) + 1;
    cambios.push({ i: offsetValor, f: offsetValor + valor.length, texto: nuevo });
  }
  cambios.sort((a, b) => b.i - a.i);
  let out = html;
  for (const c of cambios) out = out.slice(0, c.i) + c.texto + out.slice(c.f);
  return { html: out, textos: cambios.length, pendientes, errores: 0 };
}

/**
 * Traduce los value de radios/checkboxes con texto legible (por ejemplo
 * "Sí asistiré"): algunos módulos muestran ese valor en el resumen de
 * confirmación. Si un script compara contra ese valor, se actualiza también.
 */
async function aplicarTraduccionesAValoresDeFormulario(html, creds) {
  const valores = [];
  const reInput = /<input\b[^>]*>/gi;
  let m;
  while ((m = reInput.exec(html))) {
    const etiqueta = m[0];
    if (!/\btype\s*=\s*["'](?:radio|checkbox)["']/i.test(etiqueta)) continue;
    const v = /\bvalue\s*=\s*"([^"]{1,120})"/i.exec(etiqueta) || /\bvalue\s*=\s*'([^']{1,120})'/i.exec(etiqueta);
    if (!v || !tieneLetras(v[1])) continue;
    if (!/[\sáéíóúñü¿¡]/.test(v[1])) continue;
    const posValor = m.index + etiqueta.indexOf(v[0]) + v[0].indexOf(v[1]);
    valores.push({ valor: v[1], inicio: posValor, fin: posValor + v[1].length });
  }
  if (!valores.length) return { html, textos: 0, pendientes: [], errores: 0 };
  const unicos = [...new Set(valores.map((v) => v.valor))];
  const traducciones = await traducirTextos(unicos, creds);
  const mapa = new Map();
  const pendientes = [];
  unicos.forEach((v, i) => {
    const t = traducciones[i];
    mapa.set(v, t);
    if (traduccionPendiente(v, t)) pendientes.push(v);
  });
  const cambios = valores
    .map((v) => ({ i: v.inicio, f: v.fin, texto: mapa.get(v.valor) }))
    .filter((c) => c.texto && c.texto !== html.slice(c.i, c.f))
    .sort((a, b) => b.i - a.i);
  let out = html;
  for (const c of cambios) out = out.slice(0, c.i) + c.texto + out.slice(c.f);

  // Scripts que comparen contra el valor original deben usar el traducido.
  const cambiados = new Map([...mapa].filter(([a, b]) => b && b !== a));
  if (cambiados.size) {
    const reScript = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
    const cambiosScript = [];
    let s;
    while ((s = reScript.exec(out))) {
      if (/type\s*=\s*["']application\/ld\+json/i.test(s[1])) continue;
      const bodyStart = s.index + s[0].indexOf('>') + 1;
      const body = s[2];
      const enScript = [];
      for (const lit of literalesEnRango(body, 0, body.length)) {
        const t = cambiados.get(lit.valor);
        if (!t) continue;
        enScript.push({ i: lit.inicio, f: lit.fin, texto: codificarLiteral(t, lit.quote) });
      }
      if (!enScript.length) continue;
      enScript.sort((a, b) => b.i - a.i);
      let nuevo = body;
      for (const c of enScript) nuevo = nuevo.slice(0, c.i) + c.texto + nuevo.slice(c.f);
      cambiosScript.push({ i: bodyStart, f: bodyStart + body.length, texto: nuevo });
    }
    cambiosScript.sort((a, b) => b.i - a.i);
    for (const c of cambiosScript) out = out.slice(0, c.i) + c.texto + out.slice(c.f);
  }
  return { html: out, textos: cambios.length, pendientes, errores: 0 };
}

/**
 * Traduce una demo ES completa al inglés: texto visible + textos de scripts +
 * nombres de paletas + <html lang>. No escribe en disco.
 * @returns {Promise<{html:string, traducidos:number, errores:number, sinTraducir:number, completa:boolean, pendientes:string[]}>}
 */
export async function traducirHtmlDemo(htmlEs, creds = {}) {
  if (!htmlEs) return { html: '', traducidos: 0, errores: 1, sinTraducir: 0, completa: false, pendientes: [] };
  if (!creds?.geminiKey) return { html: htmlEs, traducidos: 0, errores: 0, sinTraducir: 0, completa: false, pendientes: [] };
  const tr = await traducirInvitacionAIngles(htmlEs, creds);
  let out = tr.html || htmlEs;
  const sc = await aplicarTraduccionesAScripts(out, creds);
  out = sc.html;
  const pal = await aplicarTraduccionesAPaletas(out, creds);
  out = pal.html;
  const form = await aplicarTraduccionesAValoresDeFormulario(out, creds);
  out = form.html;

  out = out.replace(/<html\b([^>]*?)\blang=["']es(?:-MX)?["']/i, '<html$1lang="en"');
  const huella = huellaDemo(htmlEs);
  const marca = `<!-- im-demo-en:${huella} -->`;
  if (/^\uFEFF?\s*<!DOCTYPE/i.test(out)) {
    out = out.replace(/^(\uFEFF?\s*<!DOCTYPE[^>]*>)/i, (d) => `${d}\n${marca}`);
  } else if (/<html\b/i.test(out)) {
    out = out.replace(/<html\b/i, `${marca}\n<html`);
  } else {
    out = `${marca}\n${out}`;
  }
  const pendientes = [...new Set([...sc.pendientes, ...pal.pendientes, ...form.pendientes])];
  const errores = (tr.errores || 0) + (sc.errores || 0) + (pal.errores || 0) + (form.errores || 0);
  const sinTraducir = (tr.sinTraducir || 0) + pendientes.length;
  const completa = errores === 0 && sinTraducir === 0 && (tr.traducidos || 0) > 0;
  if (!completa) {
    console.warn(`[DEMO-EN] traducción incompleta (errores=${errores}, sinTraducir=${tr.sinTraducir || 0}, pendientes=${pendientes.length})`);
  }
  return {
    html: out,
    traducidos: (tr.traducidos || 0) + sc.textos + pal.textos + form.textos,
    errores,
    sinTraducir,
    completa,
    pendientes
  };
}

// ---------------------------------------------------------------------------
// Generación, guardado y servicio de la demo EN
// ---------------------------------------------------------------------------
const enVuelo = new Map();

function escribirAtomico(ruta, contenido) {
  mkdirSync(dirEn(), { recursive: true });
  const temporal = `${ruta}.nuevo-${process.pid}`;
  writeFileSync(temporal, contenido);
  renameSync(temporal, ruta);
}

/**
 * Devuelve la demo EN vigente (o la genera si no existe / la ES cambió).
 * Si la traducción no queda completa no la guarda (se vuelve a intentar).
 */
export async function asegurarDemoEn(filename, { db, forzar = false } = {}) {
  const item = db?.prepare('SELECT * FROM catalogo WHERE filename = ?').get(filename) || {};
  const event = eventoDeItem(item);
  const es = leerDemoEsLimpia(filename, { event });
  if (!es) return { ok: false, motivo: 'sin_demo', html: '', completa: false };

  const rutaEn = rutaDemoEn(filename);
  if (!forzar && existsSync(rutaEn)) {
    try {
      const guardada = readFileSync(rutaEn, 'utf8');
      if (huellaGuardadaDemoEn(guardada) === es.huella) {
        return { ok: true, html: guardada, vigente: true, completa: true, escrito: false, huella: es.huella, traducidos: 0, errores: 0, sinTraducir: 0, pendientes: [] };
      }
    } catch { /* se regenera */ }
  }

  if (!forzar && enVuelo.has(filename)) return enVuelo.get(filename);
  const trabajo = (async () => {
    const config = db?.prepare('SELECT html_google_api_key, html_google_model FROM admin_config WHERE id = 1').get() || {};
    if (!config.html_google_api_key) {
      return { ok: true, html: es.html, vigente: false, completa: false, motivo: 'sin_gemini', escrito: false, huella: es.huella, traducidos: 0, errores: 0, sinTraducir: 0, pendientes: [] };
    }
    const res = await traducirHtmlDemo(es.html, { geminiKey: config.html_google_api_key, geminiModel: config.html_google_model });
    let escrito = false;
    if (res.html && res.completa) {
      escribirAtomico(rutaEn, res.html);
      escrito = true;
      // La página EN se regeneró para enlazar el demo en inglés y quitar el
      // aviso de "demo en español"; se invalida para que se vuelva a traducir.
      try { db?.prepare('UPDATE catalogo SET product_page_en = NULL WHERE filename = ?').run(filename); } catch { /* sin DB */ }
    }
    return {
      ok: true,
      html: res.completa ? res.html : es.html,
      htmlParcial: res.html,
      vigente: !!res.completa,
      completa: !!res.completa,
      escrito,
      huella: es.huella,
      traducidos: res.traducidos,
      errores: res.errores,
      sinTraducir: res.sinTraducir,
      pendientes: res.pendientes
    };
  })();
  enVuelo.set(filename, trabajo);
  try { return await trabajo; } finally { enVuelo.delete(filename); }
}

/**
 * Demo que se sirve en /preview y /api/catalogo según el idioma pedido.
 * En español devuelve la demo reparada en memoria; en inglés la EN vigente
 * (se genera al vuelo si hace falta) o la ES si aún no hay traducción completa.
 */
export async function obtenerDemoParaLang(filename, lang = 'es', { db } = {}) {
  const item = db?.prepare('SELECT * FROM catalogo WHERE filename = ?').get(filename) || {};
  const event = eventoDeItem(item);
  const es = leerDemoEsLimpia(filename, { event });
  if (!es) return null;
  if (String(lang || 'es').toLowerCase() !== 'en') {
    return { html: es.html, lang: 'es', esFallback: false, huella: es.huella };
  }
  const r = await asegurarDemoEn(filename, { db });
  const enLista = !!r.completa && !!r.html;
  return {
    html: enLista ? r.html : es.html,
    lang: enLista ? 'en' : 'es',
    esFallback: !enLista,
    huella: es.huella,
    completa: !!r.completa,
    traducidos: r.traducidos || 0
  };
}

/**
 * Repara en disco las demos ES de los diseños indicados (o todos los
 * destacados): quita "?lock=N", pone nombres/lugares realistas y respalda el
 * archivo anterior en historico-respaldo. Invalida la página y la demo EN.
 */
export function repararDemosCatalogo(db, { ids = null } = {}) {
  let filas;
  if (Array.isArray(ids) && ids.length) {
    const marcas = ids.map(() => '?').join(',');
    filas = db.prepare(`SELECT * FROM catalogo WHERE id IN (${marcas})`).all(...ids);
  } else {
    filas = db.prepare('SELECT * FROM catalogo WHERE starred = 1').all();
  }
  const marca = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const resultados = [];
  for (const item of filas) {
    const ruta = rutaDemoEs(item.filename);
    if (!existsSync(ruta)) {
      resultados.push({ id: item.id, filename: item.filename, ok: false, motivo: 'sin_demo' });
      continue;
    }
    const original = readFileSync(ruta, 'utf8');
    const event = eventoDeItem(item);
    const r = repararDemoHtml(original, { seed: item.filename, event });
    const cambio = r.html !== original;
    let respaldo = '';
    if (cambio) {
      const dirResp = rutaDeDatos('storage', 'historico-respaldo');
      mkdirSync(dirResp, { recursive: true });
      respaldo = join(dirResp, `${item.filename.replace(/\.html$/i, '')}.${marca}.html`);
      writeFileSync(respaldo, original);
      const temporal = `${ruta}.reparada-${process.pid}`;
      writeFileSync(temporal, r.html);
      renameSync(temporal, ruta);
      db.prepare('UPDATE catalogo SET product_page_en = NULL WHERE id = ?').run(item.id);
    }
    resultados.push({
      id: item.id,
      filename: item.filename,
      ok: true,
      cambio,
      cambios: r.cambios,
      respaldo: respaldo ? respaldo.split(/[\\/]/).pop() : ''
    });
  }
  return { total: resultados.length, reparados: resultados.filter((x) => x.cambio).length, resultados };
}
