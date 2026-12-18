/**
 * Confirmación de asistencia (RSVP) común a todas las invitaciones.
 *
 * El formulario que traían los diseños no registraba nada: era un envío
 * simulado. La confirmación real la hace la app de invitaciones, con un enlace
 * personal por invitado. Así que el formulario se retira y queda un solo botón,
 * con el botón del propio diseño:
 *   - enlace público: se ve un aviso que remite al enlace personal;
 *   - dentro de la app (?embed=true): «Confirmar asistencia» avisa a la app
 *     (ver public/js/invitation-bridge.js).
 * Se aplica al generar la invitación y también al servir el HTML, así los
 * diseños ya guardados quedan cubiertos sin tocar su archivo.
 */
import { parseHTML } from 'linkedom';
import { Script } from 'vm';

/** Origen de la app que contiene la invitación y recibe los avisos. */
export const APP_ORIGEN = 'https://app.invitacionesmodernas.com';
/** Script compartido que conecta el botón con la app. */
export const PUENTE = '/js/invitation-bridge.js';
/** Atributo de la sección ya convertida: la conversión no se repite. */
const MARCA = 'data-rsvp-comun';

const TEXTOS = {
  es: {
    nota: 'Para confirmar tu asistencia, abre el enlace personal que te enviaron los anfitriones.',
    boton: 'Confirmar asistencia',
    etiqueta: 'Confirmación de asistencia',
  },
  en: {
    nota: 'To confirm your attendance, open the personal link the hosts sent you.',
    boton: 'Confirm attendance',
    etiqueta: 'Attendance confirmation',
  },
};
export const textosRsvp = (lang) => (/^\s*en\b/i.test(String(lang || '')) ? TEXTOS.en : TEXTOS.es);

const ESTILOS = `
[data-rsvp-comun] [data-rsvp-note]{margin:0 0 .35em}
[data-rsvp-comun] .rsvp-comun{margin-top:1.25em}
[data-rsvp-comun] .rsvp-comun__nota{font:inherit;line-height:1.6;margin:0 0 1em}
[data-rsvp-comun] [data-action="open-rsvp"]{cursor:pointer}
[data-rsvp-comun] [data-action="open-rsvp"]:focus-visible{outline:2px solid currentColor;outline-offset:3px}
.rsvp-comun__boton{display:inline-block;margin:0;padding:.85em 2.2em;border:0;border-radius:999px;font:inherit;font-weight:600;letter-spacing:.02em;line-height:1.2;color:#fff;background:var(--primary-color,var(--t-p,var(--accent-color,#7a5c3e)));cursor:pointer;transition:filter .2s}
.rsvp-comun__boton:hover{filter:brightness(1.08)}
/* Enlace público (y editor): se ve el aviso. Dentro de la app: el botón. */
html:not([data-rsvp-embed]) [data-rsvp-comun] [data-action="open-rsvp"],html:not([data-rsvp-embed]) [data-rsvp-comun] [data-rsvp-acciones]{display:none!important}
html[data-rsvp-embed] [data-rsvp-comun] [data-rsvp-note],html[data-rsvp-embed] [data-rsvp-comun] .rsvp-comun__nota{display:none!important}
html[data-rsvp-embed] [data-rsvp-comun][data-rsvp-estado="cerrado"] [data-rsvp-note]{display:block!important}
html[data-rsvp-embed] [data-rsvp-comun][data-rsvp-estado="cerrado"] [data-action="open-rsvp"],html[data-rsvp-embed] [data-rsvp-comun][data-rsvp-estado="cerrado"] [data-rsvp-acciones],html[data-rsvp-embed] [data-rsvp-comun][data-rsvp-estado="desactivado"] [data-action="open-rsvp"],html[data-rsvp-embed] [data-rsvp-comun][data-rsvp-estado="desactivado"] [data-rsvp-acciones]{display:none!important}
`;

// En la vista integrada el documento no lleva márgenes verticales: el alto ya
// lo pone la app con INVITATION_RESIZE y así no hay doble desplazamiento.
const ESTILO_INTEGRADO = '<style data-rsvp-integrado>html[data-rsvp-embed] body{margin-top:0!important;margin-bottom:0!important}</style>';
// Se ejecuta antes del primer pintado: sin ?embed=true dentro de un iframe no
// hay botón (el enlace abierto directo se comporta como público).
const MODO_INTEGRADO = '<script data-rsvp-modo>if(window.parent!==window)document.documentElement.setAttribute("data-rsvp-embed","1");</script>';

const CAMPO = 'input, select, textarea, label, fieldset, legend, datalist, output, progress, meter';
const CLAVE_QUE_SE_QUEDA = /^confirmacion-(?:texto|titulo|intro|nota|limite|fecha-limite|kicker|antetitulo|subtitulo|boton|leyenda)/;
const CLAVE_DE_ESTADO = /^confirmacion-(?:boton-(?:enviando|exito|listo|enviado|gracias)|gracias|exito|error|enviando|enviad|estado|respuesta|mensaje|status|aviso|confirmad|recibid)/;
const CLASE_DE_ESTADO = /(?:^|[\s_-])(done|thanks|success|status|msg|live)(?:$|[\s_-])/;
const ATRIBUTO_DE_ESTADO = /^data-[a-z0-9]+-(?:done|thanks|success)$/;
const RX_AYUDA = /obligatori|required|llenad?|complet|escrib|ingres|captur|seleccion|elige|max\.|m[aá]x|m[ií]n|car[aá]ct|pases|acompa|field/i;
const RX_SECCION = /<section\b[^>]*>|<\/section>/gi;
const RX_CONFIRMACION = /(?:data-gemini-id|data-im-module|id)="(?:confirmacion[^"]*|rsvp[^"]*)"/i;
/** Sección de confirmación por sus identificadores, aunque ya no tenga formulario. */
const esDeConfirmacion = (etiqueta, interior) => /memory_key="confirmacion-/.test(interior) || /(?:data-gemini-id|data-im-module)="confirmacion[^"]*"|\bid="rsvp"/i.test(etiqueta);

const textoDe = (el) => String(el?.textContent || '').replace(/\s+/g, ' ').trim();

/* ---------- scripts: retirar el envío simulado sin perder los efectos ---------- */

const EVENTOS_DE_FORM = 'submit|click|input|change|keydown|keyup|keypress|focus|blur|invalid|reset|touchstart|pointerdown|mousedown';
const RX_CABLEADO = new RegExp(`addEventListener\\([^;]*?['"](?:${EVENTOS_DE_FORM})['"]`);
const INICIA_EXPRESION = /(?:^|[([{,;=:!&|?+\-*/%<>~^])$|\b(?:return|typeof|case|in|of|new|delete|void|instanceof|do|else|yield|await|throw)$/;
const CONTINUA_SENTENCIA = /^(?:else\b|catch\b|finally\b|while\b|[.([(+\-*/%`'"?:,;=<>!&|^])/;
// Lo que puede seguir a un } sin empezar otra sentencia: espacios y comentarios.
const SIN_COMENTARIOS = /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*/;

/** Índice siguiente al cierre de la cadena que empieza en i (', " o `). */
function finDeCadena(codigo, i) {
  const pila = [codigo[i]];
  for (i += 1; i < codigo.length && pila.length; i += 1) {
    const c = codigo[i];
    const tope = pila[pila.length - 1];
    if (c === '\\') { i += 1; continue; }
    if (tope === "'" || tope === '"') {
      if (c === tope) pila.pop();
      else if (c === '\n') return i; // sin cerrar: no consumir el resto
    } else if (tope === '`') {
      if (c === '`') pila.pop();
      else if (c === '$' && codigo[i + 1] === '{') { pila.push('${'); i += 1; }
    } else if (tope === '{') {
      if (c === '}') pila.pop();
      else if (c === "'" || c === '"' || c === '`') pila.push(c);
    } else {
      if (c === '{') pila.push('{');
      else if (c === '}') pila.pop();
      else if (c === "'" || c === '"' || c === '`') pila.push(c);
    }
  }
  return i;
}

/** Índice siguiente a una expresión regular que empieza en i. */
function finDeExpresionRegular(codigo, i) {
  let enClase = false;
  for (i += 1; i < codigo.length; i += 1) {
    const c = codigo[i];
    if (c === '\\') { i += 1; continue; }
    if (c === '\n') return i; // no era una expresión regular
    if (c === '[') enClase = true;
    else if (c === ']') enClase = false;
    else if (c === '/' && !enClase) {
      i += 1;
      while (i < codigo.length && /[a-z]/i.test(codigo[i])) i += 1;
      return i;
    }
  }
  return i;
}

/** Sentencias de primer nivel de un trozo de código JavaScript. */
function sentencias(codigo) {
  const partes = [];
  const n = codigo.length;
  const plano = () => !llaves && !parentesis && !corchetes;
  let ini = 0, i = 0, llaves = 0, parentesis = 0, corchetes = 0, palabra = '', ultimo = '';
  while (i < n) {
    const c = codigo[i];
    if (c === '"' || c === "'" || c === '`') { i = finDeCadena(codigo, i); palabra = ''; ultimo = 'x'; continue; }
    if (c === '/' && codigo[i + 1] === '/') { const j = codigo.indexOf('\n', i + 2); i = j < 0 ? n : j; continue; }
    if (c === '/' && codigo[i + 1] === '*') { const j = codigo.indexOf('*/', i + 2); i = j < 0 ? n : j + 2; continue; }
    if (c === '/' && INICIA_EXPRESION.test(palabra || ultimo)) { i = finDeExpresionRegular(codigo, i); palabra = ''; ultimo = 'x'; continue; }
    if (/[A-Za-z0-9_$]/.test(c)) { palabra += c; i += 1; continue; }
    if (/\s/.test(c)) { if (palabra) { ultimo = palabra; palabra = ''; } i += 1; continue; }
    ultimo = c;
    palabra = '';
    if (c === '{') llaves += 1;
    else if (c === '}') {
      llaves -= 1;
      // Fin de bloque (function(){} …, if(){} …) salvo que continúe (else, catch…).
      if (plano() && !CONTINUA_SENTENCIA.test(codigo.slice(i + 1).replace(SIN_COMENTARIOS, ''))) { partes.push(codigo.slice(ini, i + 1)); ini = i + 1; }
    } else if (c === '(') parentesis += 1;
    else if (c === ')') parentesis -= 1;
    else if (c === '[') corchetes += 1;
    else if (c === ']') corchetes -= 1;
    else if (c === ';' && plano()) { partes.push(codigo.slice(ini, i + 1)); ini = i + 1; }
    i += 1;
  }
  if (ini < n) partes.push(codigo.slice(ini));
  return partes;
}

/** Cuerpo de la función de un IIFE que ocupa todo el script, o todo el código. */
function cuerpoDelScript(codigo) {
  const abre = /^\s*\(?\s*(?:async\s+)?function\b[^{]*?\{/.exec(codigo);
  const cierra = codigo.lastIndexOf('}');
  const cola = cierra < 0 ? '' : codigo.slice(cierra + 1);
  if (abre && cierra > abre[0].length && /^\s*(?:\)?\s*\(\s*\)|\.\s*(?:call|apply)\b[^;]*;?)\s*;?\s*$/.test(cola)) return { ini: abre[0].length, fin: cierra };
  return { ini: 0, fin: codigo.length };
}

/**
 * Deja el script sin el envío del formulario: se retiran las sentencias que
 * enganchan envío/clics de los campos y cada sentencia restante va en su
 * propio try, así lo que tocaba el formulario retirado no corta los efectos
 * visuales del módulo. Devuelve null si el resultado no compila.
 */
export function neutralizarScript(codigo) {
  const { ini, fin } = cuerpoDelScript(codigo);
  let cuerpo = '';
  for (const parte of sentencias(codigo.slice(ini, fin))) {
    const texto = parte.trim();
    if (!texto) { cuerpo += parte; continue; }
    // Las declaraciones no se tocan: los nombres siguen existiendo para el resto.
    if (/^(?:function\b|class\b|async\s+function\b|['"]use strict['"])/.test(texto)) { cuerpo += parte; continue; }
    if (!/^(?:var|let|const)\b/.test(texto) && RX_CABLEADO.test(texto)) continue; // solo cableado del formulario
    const declaracion = /^(let|const)\b/.exec(texto);
    // let/const pasan a var: dentro del try un bloque no dejaría ver el nombre.
    const sinBloque = declaracion ? parte.replace(declaracion[0], 'var') : parte;
    cuerpo += `\ntry{\n${sinBloque}\n}catch(_rsvp){var _e=window.__rsvpAvisos;(_e=window.__rsvpAvisos=_e||[]).push(String(_rsvp&&_rsvp.message||_rsvp))}\n`;
  }
  const resultado = codigo.slice(0, ini) + cuerpo + codigo.slice(fin);
  try { new Script(resultado, { filename: 'confirmacion' }); } catch { return null; }
  return resultado;
}

/* ---------- la sección de confirmación ---------- */

function esAyuda(el) {
  return !el.getAttribute('memory_key') && !el.querySelector('[memory_key]') && RX_AYUDA.test(textoDe(el));
}

/** El botón de envío del diseño, convertido en «Confirmar asistencia». */
function convertirBoton(original, document, textos) {
  let boton = original;
  if (boton && boton.tagName === 'INPUT') {
    const texto = boton.getAttribute('value') || textos.boton;
    const nuevo = document.createElement('button');
    for (const a of ['class', 'style', 'id']) if (boton.hasAttribute(a)) nuevo.setAttribute(a, boton.getAttribute(a));
    nuevo.textContent = texto;
    boton.replaceWith(nuevo);
    boton = nuevo;
  }
  if (!boton) {
    boton = document.createElement('button');
    boton.setAttribute('type', 'button');
    boton.setAttribute('data-action', 'open-rsvp');
    boton.setAttribute('class', 'rsvp-comun__boton');
    const etiqueta = document.createElement('span');
    etiqueta.setAttribute('data-rsvp-label', '');
    etiqueta.textContent = textos.boton;
    boton.appendChild(etiqueta);
    return boton;
  }
  for (const a of ['hidden', 'disabled', 'aria-busy', 'aria-disabled', 'form', 'formaction', 'name', 'value']) boton.removeAttribute(a);
  boton.setAttribute('type', 'button');
  boton.setAttribute('data-action', 'open-rsvp');
  // Textos de "enviando", "gracias": ya no tienen sentido.
  for (const el of [...boton.querySelectorAll('[memory_key]')]) if (CLAVE_DE_ESTADO.test(el.getAttribute('memory_key') || '')) el.remove();
  // La etiqueta visible es la que el cliente ya puede editar en el editor.
  let etiqueta = boton.querySelector('[memory_key="confirmacion-boton"], [data-rsvp-label]');
  if (!etiqueta) {
    // Sin etiqueta editable: el primer texto suelto pasa a un span con la etiqueta.
    let nodo = null;
    const buscar = (el) => { for (const h of el.childNodes) { if (nodo) return; if (h.nodeType === 3 && textoDe(h)) nodo = h; else if (h.nodeType === 1) buscar(h); } };
    buscar(boton);
    const span = document.createElement('span');
    span.setAttribute('data-rsvp-label', '');
    if (nodo) { nodo.parentNode.replaceChild(span, nodo); } else { boton.appendChild(span); }
    etiqueta = span;
  }
  etiqueta.setAttribute('data-rsvp-label', '');
  etiqueta.textContent = textos.boton;
  return boton;
}

/** Devuelve el HTML de la sección convertida, o null si no había nada que hacer. */
export function confirmacionComun(fragmento, { lang } = {}) {
  if (typeof fragmento !== 'string' || fragmento.includes(`${MARCA}=`)) return null;
  const textos = textosRsvp(lang);
  const { document } = parseHTML(fragmento);
  const raiz = document.querySelector('section') || document.querySelector('form') || document.body.firstElementChild;
  if (!raiz) return null;
  const forma = raiz.tagName === 'FORM' ? raiz : raiz.querySelector('form');
  // Sin formulario (módulos de solo texto) solo se agrega el botón cuando la
  // sección es de confirmación por sus propios identificadores.
  const etiquetaRaiz = (/^\s*<(?:section|form)\b[^>]*>/i.exec(fragmento) || [''])[0];
  if (!forma && !esDeConfirmacion(etiquetaRaiz, fragmento)) return null;

  // Scripts del módulo: fuera el envío simulado, se quedan los efectos.
  for (const s of [...raiz.querySelectorAll('script')]) {
    if (s.getAttribute('src')) continue;
    const codigo = s.textContent || '';
    if (!/\bform\b|\bsubmit\b|addEventListener/.test(codigo)) continue;
    const nuevo = neutralizarScript(codigo);
    if (nuevo === null) s.remove(); else s.textContent = nuevo;
  }

  const enviar = convertirBoton(forma && forma.querySelector('button[type="submit"], input[type="submit"], input[type="image"], button:not([type])'), document, textos);
  const esEstado = (el) => {
    if (!enviar || el === enviar || el.contains(enviar)) return false;
    const clave = el.getAttribute('memory_key') || '';
    if (CLAVE_QUE_SE_QUEDA.test(clave)) return false;
    if (CLAVE_DE_ESTADO.test(clave)) return true;
    if ([...el.attributes].some((a) => ATRIBUTO_DE_ESTADO.test(a.name))) return true;
    if (CLASE_DE_ESTADO.test(el.getAttribute('class') || '')) return true;
    return !clave && (el.getAttribute('role') === 'status' || el.hasAttribute('aria-live'));
  };
  // Campos, pasos (−/+), avisos de gracias y textos de ayuda: fuera. Del
  // formulario solo se conserva lo que lleva al botón.
  const esPaso = (el) => el.matches('ol, ul') || /(^|[\s_-])(?:steps?|progress|progreso)($|[\s_-])/i.test(el.getAttribute('class') || '');
  const podar = (nodo) => {
    for (const hijo of [...nodo.children]) {
      if (enviar && (hijo === enviar || hijo.contains(enviar))) { if (hijo !== enviar) podar(hijo); continue; }
      if (hijo.matches(`button, input[type="button"], input[type="reset"], ${CAMPO}`) || hijo.querySelector(CAMPO) || esEstado(hijo) || esAyuda(hijo) || esPaso(hijo)) hijo.remove();
      else podar(hijo);
    }
  };
  if (forma) podar(forma);
  // Dentro del formulario queda solo lo que lleva al botón y lo que el cliente
  // puede editar (rústico y vaquera traen el título ahí dentro).
  const sinContenido = (nodo) => {
    for (const hijo of [...nodo.children]) {
      if (enviar && hijo.contains(enviar)) { if (hijo !== enviar) sinContenido(hijo); continue; }
      if (!hijo.matches('[memory_key]') && !hijo.querySelector('[memory_key]')) hijo.remove();
    }
  };
  if (forma) sinContenido(forma);
  // Los avisos de "gracias" suelen ir junto al formulario, no dentro.
  for (const el of [...raiz.querySelectorAll('*')]) {
    if (!/^(SCRIPT|STYLE)$/.test(el.tagName) && esEstado(el)) el.remove();
  }
  // Botones de muestra: enlaces a un WhatsApp de demostración o botones sin función.
  for (const el of [...raiz.querySelectorAll('a[href]')]) if (/wa\.me|whatsapp|mailto:|tel:|#/.test(el.getAttribute('href') || '')) el.remove();
  for (const el of [...raiz.querySelectorAll('button, a, [role="button"]')]) {
    if (el.getAttribute('data-action') === 'open-rsvp' || (enviar && el.contains(enviar))) continue;
    if (el.tagName === 'BUTTON' || el.getAttribute('role') === 'button' || (!el.hasAttribute('href') && /(^|[_-])(?:btn|button|bot[oó]n)/i.test(el.getAttribute('class') || ''))) el.remove();
  }
  // La caja que solo traía esos botones de muestra se va también (sin huecos).
  for (const el of [...raiz.querySelectorAll('[memory_key]')]) {
    if (!textoDe(el) && !el.children.length && el.getAttribute('memory_type') !== 'image' && /acciones|action|buttons?|botones|btn/i.test(el.getAttribute('class') || '')) el.remove();
  }
  if (enviar && forma) {
    // Textos sueltos que acompañaban a los campos ("ó", "*", "* Obligatorio").
    // Lo que tiene memory_key es contenido del cliente y se respeta.
    const sueltos = (nodo, lista = []) => {
      for (const h of nodo.childNodes) {
        if (enviar && (h === enviar || enviar.contains(h))) continue;
        if (h.nodeType === 3) lista.push(h); else if (h.nodeType === 1) sueltos(h, lista);
      }
      return lista;
    };
    for (const nodo of sueltos(forma)) {
      const texto = textoDe(nodo);
      if (texto && !nodo.parentElement.closest('[memory_key]') && (texto.length <= 6 || RX_AYUDA.test(texto))) nodo.remove();
    }
  }

  const nota = document.createElement('p');
  nota.setAttribute('data-rsvp-note', '');
  nota.setAttribute('aria-live', 'polite');
  // La tipografía del aviso es la del texto introductorio del módulo.
  const intro = [...raiz.querySelectorAll('[memory_key]')].find((el) => /^(confirmacion-texto|confirmacion-intro)$/.test(el.getAttribute('memory_key') || '') && el.tagName === 'P');
  nota.setAttribute('class', intro ? intro.getAttribute('class') : 'rsvp-comun__nota');
  nota.textContent = textos.nota;

  if (!forma) {
    // Módulo de solo texto: el botón común va al final de la sección.
    const bloque = document.createElement('div');
    bloque.setAttribute('class', 'rsvp-comun');
    bloque.appendChild(nota);
    bloque.appendChild(convertirBoton(null, document, textos));
    let ultimo = null;
    for (const hijo of raiz.children) if (!/^(SCRIPT|STYLE)$/.test(hijo.tagName)) ultimo = hijo;
    raiz.insertBefore(bloque, ultimo ? ultimo.nextSibling : null);
  } else {
    const caja = document.createElement('div');
    for (const { name, value } of [...forma.attributes]) if (!/^(?:action|method|novalidate|enctype|target|name|accept-charset|autocomplete)$/i.test(name)) caja.setAttribute(name, value);
    while (forma.firstChild) caja.appendChild(forma.firstChild);
    let ancla = enviar;
    while (ancla.parentElement && ancla.parentElement !== caja) ancla = ancla.parentElement;
    caja.insertBefore(nota, ancla);
    // Un envoltorio que solo traía el botón se oculta junto con él (sin cajas vacías).
    if (ancla !== enviar && ancla.children.length === 1) ancla.setAttribute('data-rsvp-acciones', '');
    forma.replaceWith(caja);
  }

  raiz.setAttribute(MARCA, '1');
  if (!raiz.hasAttribute('aria-label')) raiz.setAttribute('aria-label', textos.etiqueta);
  const estilos = document.createElement('style');
  estilos.setAttribute('data-rsvp-estilos', '');
  estilos.textContent = ESTILOS;
  raiz.appendChild(estilos);

  // linkedom escribe en minúsculas nombres de SVG como feTurbulence o
  // linearGradient, y el navegador los necesita con su mayúscula: se restituyen.
  let html = raiz.outerHTML;
  const propios = new Map();
  for (const m of fragmento.matchAll(/<([A-Za-z][\w-]*)/g)) if (/[A-Z]/.test(m[1])) propios.set(m[1].toLowerCase(), m[1]);
  for (const [bajo, propio] of propios) html = html.replace(new RegExp(`<(/?)${bajo}(?=[\\s/>])`, 'g'), `<$1${propio}`);
  return html;
}

/** Rangos [inicio, fin) de las secciones de confirmación que traen formulario. */
function seccionesConfirmacion(html) {
  const hallazgos = [];
  RX_SECCION.lastIndex = 0;
  for (let m; (m = RX_SECCION.exec(html));) {
    if (m[0][1] === '/') continue;
    const inicio = m.index;
    RX_SECCION.lastIndex = inicio + m[0].length;
    let prof = 1;
    let fin = -1;
    for (let s; prof && (s = RX_SECCION.exec(html));) {
      if (s[0][1] === '/') prof -= 1; else prof += 1;
      if (!prof) fin = s.index + s[0].length;
    }
    if (fin < 0) break;
    if (!RX_CONFIRMACION.test(m[0]) && !/class="[^"]*(?:rsvp|confirm|asist)/i.test(m[0])) continue;
    const interior = html.slice(inicio, fin);
    if (!interior.includes(`${MARCA}=`) && (/<form\b/i.test(interior) || esDeConfirmacion(m[0], interior))) {
      hallazgos.push([inicio, fin]);
      RX_SECCION.lastIndex = fin;
    } else {
      RX_SECCION.lastIndex = inicio + m[0].length;
    }
  }
  return hallazgos;
}

const idiomaDelDocumento = (html) => (/<html\b[^>]*\slang="([a-z]{2})/i.exec(html) || [])[1] || '';

/**
 * Retira el formulario de confirmación de una invitación (ver arriba).
 * Idempotente: lo que ya está convertido no se vuelve a tocar.
 */
export function aplicarRsvpComun(html, { lang } = {}) {
  if (typeof html !== 'string' || !/confirmacion|rsvp/i.test(html)) return html;
  const idioma = lang || idiomaDelDocumento(html);
  let salida = '';
  let ultimo = 0;
  for (const [inicio, fin] of seccionesConfirmacion(html)) {
    if (inicio < ultimo) continue;
    let nueva = null;
    try { nueva = confirmacionComun(html.slice(inicio, fin), { lang: idioma }); } catch (err) { console.warn('[RSVP] confirmación sin convertir:', err?.message); }
    if (!nueva) continue;
    salida += html.slice(ultimo, inicio) + nueva;
    ultimo = fin;
  }
  return ultimo ? salida + html.slice(ultimo) : html;
}

const antesDe = (html, etiqueta, trozo) => {
  const i = html.search(etiqueta);
  return i < 0 ? null : html.slice(0, i) + trozo + html.slice(i);
};

/**
 * Prepara una invitación para entregarse: sin formulario de confirmación y
 * con el puente hacia la app. `embed` solo llega cuando la petición es la
 * vista integrada (?embed=true): entonces se aprieta el botón y se declara
 * quién puede contener la página.
 */
export function prepararInvitacionPublica(html, { embed = false } = {}) {
  try {
    return invitacionPreparada(html, { embed });
  } catch (err) {
    // Nunca se deja de entregar una invitación por esto.
    console.warn('[RSVP] invitación entregada sin preparar:', err?.message);
    return html;
  }
}

function invitacionPreparada(html, { embed }) {
  const salida = aplicarRsvpComun(html);
  if (typeof salida !== 'string' || !salida.includes('<body') || salida.includes(PUENTE)) return salida;
  let resultado = salida.replace(/<\/body>/i, `<script src="${PUENTE}" defer></script></body>`);
  if (embed) resultado = antesDe(resultado, /<\/head>/i, `${MODO_INTEGRADO}${ESTILO_INTEGRADO}`) || resultado.replace(/(<body[^>]*>)/i, `$1${MODO_INTEGRADO}${ESTILO_INTEGRADO}`);
  return resultado;
}
