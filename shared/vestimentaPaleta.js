/**
 * Paleta de colores del código de vestimenta.
 *
 * Todos los módulos de vestimenta (estáticos, con JS, SVG o canvas) exponen su
 * paleta de una forma distinta. Aquí vive la lectura común: los colores que el
 * usuario elige se guardan en el atributo data-vestimenta-paleta de la sección
 * y el runtime (al final del archivo) los aplica sobre las muestras reales del
 * módulo, sin cambiar su diseño ni su estructura.
 *
 * Funciona igual en el navegador (DOMParser) y en el servidor (linkedom).
 */

import { runtimeVestimentaPaleta, textoRuntimeVestimenta } from './vestimentaPaletaRuntime.js';

export const ATTR_PALETA = 'data-vestimenta-paleta';
export const ATTR_RUNTIME = 'data-vestimenta-paleta-runtime';
export const MIN_COLORES = 1;
export const MAX_COLORES = 8;
export { runtimeVestimentaPaleta, textoRuntimeVestimenta };

const HEX6 = /^#[0-9a-f]{6}$/i;

/** #rgb, #rrggbb, rgb()/rgba() → #rrggbb (o '' si no es un color válido). */
export function normalizarHex(valor) {
  let s = String(valor || '').trim();
  if (!s) return '';
  if (/^#[0-9a-f]{3}$/i.test(s)) return ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toLowerCase();
  if (/^#[0-9a-f]{8}$/i.test(s)) return s.slice(0, 7).toLowerCase();
  if (HEX6.test(s)) return s.toLowerCase();
  if (/^#[0-9a-f]{4}$/i.test(s)) return ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toLowerCase();
  let m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(s);
  if (m) return '#' + [m[1], m[2], m[3]].map((n) => Math.max(0, Math.min(255, Math.round(+n))).toString(16).padStart(2, '0')).join('');
  m = /^color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/i.exec(s);
  if (m) return '#' + [m[1], m[2], m[3]].map((n) => Math.max(0, Math.min(255, Math.round(+n * 255))).toString(16).padStart(2, '0')).join('');
  return '';
}

/** Lista de colores guardada en el atributo (",#rrggbb,#rrggbb") → array. */
export function parsearPaleta(valor) {
  if (Array.isArray(valor)) return valor.map(normalizarHex).filter(Boolean).slice(0, MAX_COLORES);
  return (String(valor || '').match(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi) || [])
    .map(normalizarHex).filter(Boolean).slice(0, MAX_COLORES);
}

export function serializarPaleta(colores) {
  return (colores || []).map(normalizarHex).filter(Boolean).slice(0, MAX_COLORES).join(',');
}

export function limitarColores(colores) {
  const out = [];
  for (const c of colores || []) {
    const h = normalizarHex(c);
    if (h) out.push(h);
    if (out.length >= MAX_COLORES) break;
  }
  return out;
}

/** ¿La <section> es un módulo de código de vestimenta? */
export function esSeccionVestimenta(sec) {
  if (!sec) return false;
  const gid = sec.getAttribute ? (sec.getAttribute('data-gemini-id') || '') : '';
  if (/^(vestimenta|dress|dresscode|dress-code|codigo-vestimenta|atuendo)\b/i.test(gid)) return true;
  if (/vestimenta/i.test(gid) && !/detalles/i.test(gid)) return true;
  for (const sc of sec.querySelectorAll ? sec.querySelectorAll('script') : []) {
    const txt = sc.textContent || '';
    const m = /(?:module_type|tipo)\s*:\s*['"]([a-z-]+)['"]/i.exec(txt);
    if (m && /^vestimenta$/i.test(m[1])) return true;
  }
  const cls = sec.getAttribute ? (sec.getAttribute('class') || '') : '';
  if (/(?:^|\s)(?:vestimenta|vestimiento|dress-code)(?:\s|$|__|-)/i.test(cls)) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Resolución de colores CSS (para leer la paleta original de cada módulo)
// ---------------------------------------------------------------------------
const NOMBRES = { white: '#ffffff', black: '#000000', transparent: '' };

function partirComas(expr) {
  const out = [];
  let nivel = 0, actual = '';
  for (const ch of expr) {
    if (ch === '(') nivel++;
    if (ch === ')') nivel--;
    if (ch === ',' && nivel === 0) { out.push(actual); actual = ''; }
    else actual += ch;
  }
  if (actual.trim()) out.push(actual);
  return out;
}

function mezclarSrgb(a, b, pctA) {
  const pa = Math.max(0, Math.min(100, pctA)) / 100;
  const canales = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const ca = canales(a), cb = canales(b);
  const mix = ca.map((v, i) => Math.round(v * pa + cb[i] * (1 - pa)));
  return '#' + mix.map((v) => v.toString(16).padStart(2, '0')).join('');
}

/** Resuelve un valor de color CSS (hex, var(), color-mix(), mix(), v()). */
export function resolverColor(valor, vars = {}, visto = 0) {
  if (valor == null || visto > 12) return '';
  let s = String(valor).trim().replace(/\s*!important\s*$/i, '');
  if (!s) return '';
  if (NOMBRES[s.toLowerCase()] !== undefined) return NOMBRES[s.toLowerCase()];
  const directo = normalizarHex(s);
  if (directo) return directo;
  // var(--x) / var(--x, #fallback)
  const mv = /^var\(\s*(--[\w-]+)\s*(?:,\s*([\s\S]+))?\)$/.exec(s);
  if (mv) {
    const nombre = mv[1];
    if (vars && Object.prototype.hasOwnProperty.call(vars, nombre)) {
      const r = resolverColor(vars[nombre], vars, visto + 1);
      if (r) return r;
    }
    return mv[2] ? resolverColor(mv[2], vars, visto + 1) : '';
  }
  // v('--t-p', '#fallback') que usan algunos módulos
  const mfunc = /^v\(\s*['"](--[\w-]+)['"]\s*,\s*['"]([^'"]+)['"]\s*\)$/.exec(s);
  if (mfunc) {
    if (vars && Object.prototype.hasOwnProperty.call(vars, mfunc[1])) {
      const r = resolverColor(vars[mfunc[1]], vars, visto + 1);
      if (r) return r;
    }
    return resolverColor(mfunc[2], vars, visto + 1);
  }
  // mix(A, B, n) de algunos módulos → color-mix(in srgb, A n%, B)
  const mmix = /^mix\(\s*([\s\S]+)\)$/.exec(s);
  if (mmix) {
    const p = partirComas(mmix[1]);
    if (p.length === 3) {
      return resolverColor(`color-mix(in srgb, ${p[0].trim()} ${String(p[2]).replace(/%/g, '').trim()}%, ${p[1].trim()})`, vars, visto + 1);
    }
  }
  // color-mix(in srgb, A p%, B)
  const mcm = /^color-mix\(\s*in\s+srgb\s*,([\s\S]+)\)$/i.exec(s);
  if (mcm) {
    const partes = partirComas(mcm[1]).map((x) => x.trim()).filter(Boolean);
    if (partes.length >= 2) {
      const leer = (parte) => {
        const pm = /^(.*?)(?:\s+([\d.]+)%)?$/.exec(parte);
        return { expr: (pm[1] || parte).trim(), pct: pm[2] != null ? +pm[2] : null };
      };
      let a = leer(partes[0]), b = leer(partes[1]);
      const ca = resolverColor(a.expr, vars, visto + 1);
      const cb = resolverColor(b.expr, vars, visto + 1);
      if (ca && cb) {
        let pa = a.pct, pb = b.pct;
        if (pa == null && pb == null) pa = 50;
        else if (pa == null) pa = 100 - pb;
        else if (pb == null) pb = 100 - pa;
        return mezclarSrgb(ca, cb, pa);
      }
    }
  }
  return '';
}

/** Variables CSS (--x: valor) del documento y del módulo, para resolver colores. */
export function variablesCssDe(sec) {
  const doc = sec && sec.ownerDocument ? sec.ownerDocument : null;
  const vars = {};
  const leer = (texto) => {
    const re = /(--[\w-]+)\s*:\s*([^;{}]+)/g;
    let m;
    while ((m = re.exec(texto || ''))) {
      const valor = m[2].trim();
      if (valor && !/^var\([^)]*\)$/.test(valor) || /^var\([^)]*,[^)]*\)$/.test(valor)) vars[m[1]] = valor;
    }
  };
  // Primero el CSS del módulo (sus --t-p, etc. suelen apoyarse en las globales).
  for (const st of sec.querySelectorAll ? sec.querySelectorAll('style') : []) leer(st.textContent || '');
  if (sec.getAttribute) leer(sec.getAttribute('style') || '');
  // Luego las variables globales del documento (tema / editor), que mandan.
  if (doc) {
    for (const st of doc.querySelectorAll('style')) {
      const texto = st.textContent || '';
      if (st.hasAttribute('data-editor-color-vars') || /:root\b/.test(texto)) {
        const re = /(--(?:primary|secondary|accent|bg|surface|text|font)[\w-]*)\s*:\s*([^;{}]+)/g;
        let m;
        while ((m = re.exec(texto))) {
          const valor = m[2].trim().replace(/\s*!important\s*$/i, '');
          if (/^#[0-9a-f]{3,8}$/i.test(valor) || /^rgb/i.test(valor)) vars[m[1]] = valor;
        }
      }
    }
  }
  return vars;
}

// ---------------------------------------------------------------------------
// Lectura de la paleta original de un módulo (sin ejecutar su JavaScript)
// ---------------------------------------------------------------------------
const EXP_COLOR = /var\(\s*--[\w-]+(?:\s*,[^)]*)?\)|color-mix\([^)]*\)|mix\([^)]*\)|v\(\s*['"]--[\w-]+['"]\s*,\s*['"][^'"]+['"]\s*\)|#[0-9a-f]{3,8}\b/gi;

function expresionesDeColor(texto) {
  const out = [];
  const re = new RegExp(EXP_COLOR.source, 'gi');
  let m;
  while ((m = re.exec(texto || ''))) out.push(m[0]);
  return out;
}

function coloresDeValorAtributo(valor, vars) {
  const s = String(valor || '').trim();
  if (!s) return [];
  // JSON (objetos con v/c/color/hex, pares [nombre, color] o lista de hex)
  if (/^[\[{]/.test(s)) {
    try {
      const data = JSON.parse(s);
      const salida = [];
      const visitar = (x) => {
        if (typeof x === 'string') {
          if (/^(?:var|color-mix|mix|v)\(|^#|^var:/.test(x.trim())) salida.push(x.trim());
        } else if (Array.isArray(x)) {
          if (x.length >= 2 && typeof x[0] === 'string' && typeof x[1] === 'string' && !/^(?:var|color-mix|mix|v)\(|^#/.test(x[0].trim())) {
            salida.push(x[1].trim());
          } else {
            for (const y of x) visitar(y);
          }
        } else if (x && typeof x === 'object') {
          const v = x.v || x.var;
          if (typeof v === 'string' && /^--[\w-]+$/.test(v.trim())) salida.push(`var(${v.trim()})`);
          else {
            const c = x.c || x.color || x.hex || x.value;
            if (typeof c === 'string') salida.push(c.trim());
          }
        }
      };
      visitar(data);
      const colores = salida.map((e) => resolverColor(e.replace(/^var:(--[\w-]+)/, 'var($1)'), vars)).filter(Boolean);
      if (colores.length) return colores;
    } catch { /* no era JSON */ }
  }
  // Texto con expresiones: "#hex:Nombre,#hex:Nombre", "Nombre:#hex;...", "var(--x)|Nombre;..."
  const limpio = s.replace(/var:(--[\w-]+)/g, 'var($1)');
  const exprs = expresionesDeColor(limpio);
  const colores = [];
  for (const e of exprs) {
    const c = resolverColor(e, vars);
    if (c) colores.push(c);
  }
  return colores;
}

function coloresDeAtributos(sec, vars) {
  const attrs = [];
  for (const el of [sec, ...(sec.querySelectorAll ? sec.querySelectorAll('*') : [])]) {
    if (!el.attributes) continue;
    for (const a of el.attributes) {
      if (!/^data-.*(?:paleta|palette|colores|colors)$/i.test(a.name)) continue;
      if (/names?$|titulo$/i.test(a.name)) continue;
      if (!a.value || !/[#v]/.test(a.value)) continue;
      attrs.push(a);
    }
  }
  for (const a of attrs) {
    const colores = coloresDeValorAtributo(a.value, vars);
    if (colores.length) return colores.slice(0, MAX_COLORES);
  }
  return [];
}

function variablesDeScript(script, vars) {
  // Alias simples: P='var(--primary-color,#2f2f2f)', S=...
  const copia = { ...vars };
  const re = /(?:^|[,;\s])([A-Za-z_$][\w$]*)\s*=\s*'((?:var|color-mix|mix)\([^']*\)|#[0-9a-f]{3,8})'/g;
  let m;
  while ((m = re.exec(script))) { if (!(m[1] in copia) || /^[A-Z]$/.test(m[1])) copia[m[1]] = m[2]; }
  return copia;
}

function reemplazarAliases(expr, vars) {
  let s = expr.trim();
  // Reemplaza Alias sueltos por su valor (solo alias de una letra o _).
  for (let i = 0; i < 4; i++) {
    const antes = s;
    s = s.replace(/(^|[^\w$-])([A-Za-z_$][\w$]*)(?=$|[^\w$(])/g, (m, pre, id) => {
      if (Object.prototype.hasOwnProperty.call(vars, id) && typeof vars[id] === 'string' && id in vars && vars[id] !== m) {
        // No sustituir funciones propias (mix, v, var, color) ni palabras clave
        if (/^(mix|v|var|color|in|srgb|transparent)$/.test(id)) return m;
        return pre + vars[id];
      }
      return m;
    });
    if (s === antes) break;
  }
  return s;
}

function coloresDeScripts(sec, vars) {
  const scripts = [...(sec.querySelectorAll ? sec.querySelectorAll('script') : [])].map((s) => s.textContent || '');
  for (const script of scripts) {
    const local = variablesDeScript(script, vars);
    // 1) Arreglos de paleta con nombre claro: PAL, PALETTE, palette, pal, COLORS, colors...
    const reArr = /\b(?:PAL|PALETTE|PALETA|palette|pal|COLORS|colors|TONOS|tonos)\s*=\s*\[/g;
    let m;
    while ((m = reArr.exec(script))) {
      const inicio = m.index + m[0].length - 1;
      let nivel = 0, fin = inicio;
      for (let i = inicio; i < script.length; i++) {
        const ch = script[i];
        if (ch === '[') nivel++;
        else if (ch === ']') { nivel--; if (nivel === 0) { fin = i; break; } }
      }
      let bloque = script.slice(inicio, fin + 1);
      // Convierte concatenaciones de cadenas de los módulos: '...' + v('--x','#fb') + '...'
      bloque = bloque.replace(/\bv\(\s*['"](--[\w-]+)['"]\s*,\s*['"]([^'"]+)['"]\s*\)/g, 'var($1,$2)');
      bloque = bloque.replace(/'\s*\+\s*/g, '').replace(/\s*\+\s*'/g, '');
      let exprs = [];
      // Objetos con c/v/color/hex: nos interesa la propiedad de color, en orden.
      const objRe = /\{[^{}]*\}/g;
      let mo;
      while ((mo = objRe.exec(bloque))) {
        const obj = mo[0];
        const v = /\bv\s*:\s*['"](--[\w-]+)['"]/.exec(obj);
        const c = /\b(?:c|color|hex)\s*:\s*(['"][^'"]+['"]|var\([^)]*\)|color-mix\([^}]*?\)|mix\([^}]*?\))/.exec(obj);
        if (v) exprs.push(`var(${v[1]})`);
        else if (c) exprs.push(c[1].replace(/^['"]|['"]$/g, ''));
      }
      if (!exprs.length) {
        // Arreglos de cadenas / pares [nombre, color]
        const strs = [...bloque.matchAll(/'([^']*)'|"([^"]*)"/g)].map((x) => x[1] ?? x[2]);
        exprs = strs.filter((x) => /^(?:var|color-mix|mix|v)\(|^#/.test(x.trim()));
      }
      const colores = [];
      for (const e of exprs) {
        const expr = reemplazarAliases(e, local);
        const c = resolverColor(expr, local);
        if (c) colores.push(c);
      }
      if (colores.length) return colores.slice(0, MAX_COLORES);
    }
    // 2) París y similares: vars = ['--t-bg', ...]; fall = ['#...', ...];
    const mv = /\bvars\s*=\s*\[([^\]]+)\]/.exec(script);
    const mf = /\bfall\s*=\s*\[([^\]]+)\]/.exec(script);
    if (mv && mf) {
      const nombres = [...mv[1].matchAll(/['"](--[\w-]+)['"]/g)].map((x) => x[1]);
      const fallbacks = [...mf[1].matchAll(/['"]([^'"]+)['"]/g)].map((x) => x[1]);
      const colores = nombres.map((n, i) => resolverColor(`var(${n})`, local) || resolverColor(fallbacks[i] || '', local)).filter(Boolean);
      if (colores.length) return colores.slice(0, MAX_COLORES);
    }
  }
  return [];
}

function coloresDeCssSwatches(sec, vars) {
  const estilos = [...(sec.querySelectorAll ? sec.querySelectorAll('style') : [])].map((s) => s.textContent || '').join('\n');
  // Módulos cuyas muestras son franjas con un degradado definido por clase CSS.
  const salida = [];
  const re = /\.([\w-]*(?:franja|swatch|muestra|chip|gema|gem|tono)[\w-]*)\s*\{[^}]*background\s*:\s*([^;}]+)/gi;
  let m;
  while ((m = re.exec(estilos))) {
    const expr = m[2].trim();
    if (!/gradient|var\(|#/.test(expr)) continue;
    const exprs = expresionesDeColor(expr);
    if (!exprs.length) continue;
    const cols = exprs.map((e) => resolverColor(e, vars)).filter(Boolean);
    if (cols.length) salida.push(cols.length > 1 ? mezclarSrgb(cols[0], cols[cols.length - 1], 50) : cols[0]);
  }
  return salida;
}

/** Colores originales de la sección (para mostrar en el panel antes de personalizar). */
export function extraerColoresPorDefectoSeccion(sec) {
  if (!sec) return [];
  const vars = variablesCssDe(sec);
  let colores = coloresDeAtributos(sec, vars);
  if (colores.length) return colores;
  colores = coloresDeCssSwatches(sec, vars);
  if (colores.length) return colores;
  colores = coloresDeScripts(sec, vars);
  if (colores.length) return colores;
  // Muestras estáticas con estilo en línea
  const inline = [];
  for (const el of sec.querySelectorAll ? sec.querySelectorAll('[style]') : []) {
    const st = el.getAttribute('style') || '';
    if (!/--(?:c|sw|au-c|gzvs-c|vc-c|np-c)\s*:|background(?:-color)?\s*:\s*(?:#|var\(|color-mix)/i.test(st)) continue;
    const cls = String(el.getAttribute('class') || '');
    if (!/sw|muestra|drop|gem|chip|orb|coin|blade|bulb|petal|fabric|blot|tono/i.test(cls)) continue;
    const exprs = expresionesDeColor(st);
    for (const e of exprs.slice(0, 1)) {
      const c = resolverColor(e, vars);
      if (c) inline.push(c);
    }
  }
  if (inline.length) return inline.slice(0, MAX_COLORES);
  // Último recurso: los colores del tema del módulo (siempre hay una paleta).
  const tema = ['--t-p', '--t-s', '--t-a', '--t-m', '--t-tx'].map((n) => resolverColor(`var(${n})`, vars)).filter(Boolean);
  if (tema.length) return [...new Set(tema)].slice(0, MAX_COLORES);
  const base = ['--primary-color', '--secondary-color', '--accent-color', '--bg-color', '--text-color']
    .map((n) => resolverColor(`var(${n})`, vars)).filter(Boolean);
  return [...new Set(base)].slice(0, MAX_COLORES);
}

/** Paleta vigente de la sección: la personalizada o, si no hay, la del diseño. */
export function leerPaletaSeccion(sec) {
  if (!sec) return { personalizada: false, colores: [], porDefecto: [] };
  const porDefecto = extraerColoresPorDefectoSeccion(sec);
  const guardados = parsearPaleta(sec.getAttribute ? sec.getAttribute(ATTR_PALETA) : '');
  return guardados.length
    ? { personalizada: true, colores: guardados, porDefecto: porDefecto.length ? porDefecto : guardados }
    : { personalizada: false, colores: porDefecto, porDefecto };
}

// ---------------------------------------------------------------------------
// Integración con documentos (servidor linkedom / editor DOMParser)
// ---------------------------------------------------------------------------

/** Todas las secciones de vestimenta del documento, con su paleta vigente. */
export function paletasVestimentaDeDocumento(doc) {
  const out = [];
  if (!doc || !doc.querySelectorAll) return out;
  const vistos = new Set();
  for (const sec of doc.querySelectorAll('section')) {
    if (!esSeccionVestimenta(sec)) continue;
    const id = sec.getAttribute('data-gemini-id') || '';
    if (!id || vistos.has(id)) continue;
    vistos.add(id);
    const info = leerPaletaSeccion(sec);
    out.push({ id, colores: info.colores, porDefecto: info.porDefecto, personalizada: info.personalizada });
  }
  return out;
}

/** Añade el <script> del runtime al documento si aún no está. */
export function asegurarRuntimeVestimenta(doc) {
  if (!doc) return null;
  const existente = doc.querySelector ? doc.querySelector(`script[${ATTR_RUNTIME}]`) : null;
  if (existente) return existente;
  const sc = doc.createElement('script');
  sc.setAttribute(ATTR_RUNTIME, 'true');
  sc.textContent = textoRuntimeVestimenta();
  const destino = doc.body || doc.documentElement;
  if (destino) destino.appendChild(sc);
  return sc;
}

/** Quita el runtime cuando ya ninguna sección trae paleta personalizada. */
export function quitarRuntimeSiSobra(doc) {
  if (!doc || !doc.querySelector) return;
  if (doc.querySelector(`section[${ATTR_PALETA}]`)) return;
  for (const s of doc.querySelectorAll(`script[${ATTR_RUNTIME}]`)) s.remove();
}

/** Pone (o quita) la paleta en todas las secciones de vestimenta del documento. */
export function aplicarPaletaVestimentaADocumento(doc, colores) {
  const paleta = limitarColores(Array.isArray(colores) ? colores : parsearPaleta(colores));
  let n = 0;
  if (doc && doc.querySelectorAll) {
    for (const sec of doc.querySelectorAll('section')) {
      if (!esSeccionVestimenta(sec)) continue;
      if (paleta.length) sec.setAttribute(ATTR_PALETA, serializarPaleta(paleta));
      else sec.removeAttribute(ATTR_PALETA);
      n++;
    }
  }
  if (paleta.length) {
    if (n) asegurarRuntimeVestimenta(doc);
  } else {
    quitarRuntimeSiSobra(doc);
  }
  return n;
}

/** <script> listo para inyectar en el HTML. */
export function scriptRuntimeHtml() {
  return `<script ${ATTR_RUNTIME}="true">${textoRuntimeVestimenta()}</script>`;
}

/** Si el HTML trae alguna paleta de vestimenta y le falta el runtime, lo agrega. */
export function asegurarRuntimeEnHtml(html) {
  if (!html || !html.includes(`${ATTR_PALETA}=`)) return html;
  if (new RegExp(`<script[^>]*${ATTR_RUNTIME}`).test(html)) return html;
  const sc = scriptRuntimeHtml();
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${sc}\n</body>`) : html + sc;
}

/** Pone/actualiza data-vestimenta-paleta en la etiqueta <section> de un HTML. */
export function atribuirPaletaEnHtmlSeccion(html, colores) {
  const paleta = limitarColores(Array.isArray(colores) ? colores : parsearPaleta(colores));
  if (!paleta.length) return html;
  const valor = serializarPaleta(paleta);
  const m = /^\s*<section\b([^>]*)>/i.exec(html);
  if (!m) return html;
  let attrs = m[1];
  if (new RegExp(`${ATTR_PALETA}\\s*=`, 'i').test(attrs)) {
    attrs = attrs.replace(new RegExp(`${ATTR_PALETA}\\s*=\\s*("[^"]*"|'[^']*')`, 'i'), `${ATTR_PALETA}="${valor}"`);
  } else {
    attrs += ` ${ATTR_PALETA}="${valor}"`;
  }
  return html.slice(0, m.index) + m[0].replace(m[1], attrs) + html.slice(m.index + m[0].length);
}
