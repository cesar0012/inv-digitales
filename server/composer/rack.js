/**
 * Rack de módulos para el compositor.
 *
 * El diseño que el cliente llena en el asistente no siempre trae todas las
 * secciones: se genera antes de que llene el formulario y la IA es la que
 * elige los módulos. Cuando escribió datos de una sección que al diseño le
 * falta (corte de honor, padrinos, mis papás…), aquí se busca un módulo de ese
 * tipo en el rack (knowledge_base_modules, los juegos "sf-<juego>-<tipo>"),
 * primero del mismo juego que el diseño, y el compositor lo agrega ya lleno.
 * No se llama a la IA: se reutiliza un módulo certificado.
 */
import { existsSync, readdirSync } from 'fs';
import { aplicarRsvpComun } from '../rsvp.js';
import { join } from 'path';
import db from '../database.js';
import { resolvePack } from '../eventKnowledge/index.js';
import { adaptarVocabularioEvento } from '../eventDataSchema.js';
import { extractSection } from './library.js';
import { parseSection } from './fill.js';

const CACHE_MS = 5 * 60 * 1000;
let indiceCache = null;
let indiceAt = 0;

const juegoDe = (moduleId) => String(moduleId).replace(/^sf-/, '').replace(/-[a-z]+$/, '');

/** Índice ligero del rack: por módulo, su juego, su tipo y cómo empieza su
 *  <section> (identificador y clases), que es lo que delata de qué juego es. */
function indice() {
  if (indiceCache && Date.now() - indiceAt < CACHE_MS) return indiceCache;
  const modulos = new Map();
  const porTipo = new Map();
  const porClave = new Map();   // 'tipo|raiz:<id>' / 'tipo|clase:<clase>' → Set<juego>
  let filas = [];
  try {
    filas = db.prepare("SELECT module_id, module_type, event_affinity, substr(html_content, 1, 1500) AS inicio FROM knowledge_base_modules WHERE is_active = 1 AND module_id LIKE 'sf-%' ORDER BY module_id").all();
  } catch {
    filas = []; // sin tabla del rack: no se puede agregar nada
  }
  const sumar = (clave, juego) => {
    if (!porClave.has(clave)) porClave.set(clave, new Set());
    porClave.get(clave).add(juego);
  };
  for (const fila of filas) {
    const tipo = String(fila.module_type || '').toLowerCase();
    const etiqueta = /<section\b[^>]*>/.exec(fila.inicio || '');
    if (!tipo || !etiqueta) continue;
    const raiz = (/\bdata-gemini-id\s*=\s*["']([^"']+)["']/.exec(etiqueta[0]) || [])[1] || '';
    const clases = ((/\bclass\s*=\s*["']([^"']*)["']/.exec(etiqueta[0]) || [])[1] || '').split(/\s+/).filter(Boolean);
    const modulo = { id: fila.module_id, type: tipo, juego: juegoDe(fila.module_id), raiz, afinidad: fila.event_affinity || null };
    modulos.set(fila.module_id, modulo);
    if (!porTipo.has(tipo)) porTipo.set(tipo, []);
    porTipo.get(tipo).push(modulo);
    if (raiz) sumar(`${tipo}|raiz:${raiz}`, modulo.juego);
    for (const clase of clases) sumar(`${tipo}|clase:${clase}`, modulo.juego);
  }
  indiceCache = { modulos, porTipo, porClave };
  indiceAt = Date.now();
  return indiceCache;
}

/** De qué juego del rack salieron los módulos del diseño: se mira el
 *  identificador y las clases de la raíz de cada sección (el del rack es el
 *  que más se parece). Si no se reconoce ninguno, null. */
export function juegoDelDiseno(secciones) {
  const { porClave } = indice();
  const votos = new Map();
  const votar = (juego, peso) => votos.set(juego, (votos.get(juego) || 0) + peso);
  for (const sec of secciones) {
    const tipo = String(sec.gid || '').split('-')[0];
    for (const juego of porClave.get(`${tipo}|raiz:${sec.gid}`) || []) votar(juego, 2);
    for (const clase of sec.clases || []) {
      for (const juego of porClave.get(`${tipo}|clase:${clase}`) || []) votar(juego, 3);
    }
  }
  let mejor = null;
  let max = 0;
  for (const [juego, peso] of votos) {
    if (peso > max) { mejor = juego; max = peso; }
  }
  return mejor;
}

/** Módulos del rack de un tipo, en el orden en que conviene probarlos: los
 *  del juego del diseño, luego los de afinidad compatible con el evento y al
 *  final el resto. Siempre en el mismo orden (la vista previa no cambia de
 *  módulo entre una actualización y otra). */
export function candidatosDelRack(type, { juego = null, afinidad = null } = {}) {
  const { porTipo } = indice();
  const delTipo = porTipo.get(type) || [];
  const compatible = (m) => !m.afinidad || m.afinidad === 'general' || m.afinidad === afinidad;
  const porId = (a, b) => a.id.localeCompare(b.id);
  return [
    ...delTipo.filter((m) => m.juego === juego).sort(porId),
    ...delTipo.filter((m) => m.juego !== juego && compatible(m)).sort(porId),
    ...delTipo.filter((m) => m.juego !== juego && !compatible(m)).sort(porId)
  ];
}

// --- Fotos -----------------------------------------------------------------
// Carpeta de /img con fotos del evento. Misma correspondencia que la
// generación (agentOrchestrator.js: mapCategoryToFolder).
const CARPETA_DEL_EVENTO = {
  quinceanera: 'xv-años', boda: 'boda-color', cumpleanos: 'cumpleaños-niño', bautizo: 'bautizo',
  comunion: 'primera-comunión', confirmacion: 'primera-comunión', baby_shower: 'baby-shower'
};
// La foto debe corresponder a la sección (padrinos → padrinos, corte → corte…).
// Misma regla de roles que la generación (libraryFileRole y MODULE_IMG_ROLE).
const ROL_DE_FOTO = {
  padrinos: /padrino|godparent|godmother|godfather|madrina/,
  corte: /bridesmaid|chambelan|court|flower.?girl|damas?|friends|selfie/,
  parents: /parent|mother|father|family|newlywed|madre|padres/,
  details: /closeup|bouquet|corsage|dress|flower|cake|ring|hands|crown|detail/
};
const ROL_POR_TIPO = {
  padres: 'parents', padrinos: 'padrinos', corte: 'corte', portada: 'hero',
  galeria: 'details', detalles: 'details', vestimenta: 'details', regalos: 'details'
};
const LISTADO_MS = 60 * 1000;
let listados = new Map();   // carpeta → { archivos, at }

const rolDe = (nombre) => {
  if (ROL_DE_FOTO.padrinos.test(nombre)) return 'padrinos';
  if (ROL_DE_FOTO.corte.test(nombre)) return 'corte';
  if (ROL_DE_FOTO.parents.test(nombre)) return 'parents';
  if (ROL_DE_FOTO.details.test(nombre)) return 'details';
  return 'hero';
};

/** Una foto local del evento para un espacio del módulo, elegida siempre la
 *  misma (por su posición) para que la vista previa no cambie de foto. */
function fotoDeBiblioteca(eventType, rol, posicion) {
  const carpeta = CARPETA_DEL_EVENTO[resolvePack(eventType).id] || 'boda-color';
  try {
    let listado = listados.get(carpeta);
    if (!listado || Date.now() - listado.at > LISTADO_MS) {
      const dir = join(process.cwd(), 'img', carpeta);
      listado = { archivos: existsSync(dir) ? readdirSync(dir).filter((f) => /\.(jpg|jpeg|png|webp|gif)$/i.test(f)).sort() : [], at: Date.now() };
      listados.set(carpeta, listado);
    }
    const todos = listado.archivos;
    if (!todos.length) return null;
    const delRol = todos.filter((f) => rolDe(f) === rol);
    const pool = delRol.length ? delRol : todos;
    return `/img/${carpeta}/${pool[posicion % pool.length]}`;
  } catch {
    return null;
  }
}

/** Pone la foto donde el módulo tenía la de muestra: <img>, estilo del módulo o estilo en línea. */
function ponerFoto(placeholder, foto) {
  if (String(placeholder.tagName).toLowerCase() === 'img') { placeholder.setAttribute('src', foto); return; }
  for (const estilo of placeholder.querySelectorAll('style')) {
    if (estilo.textContent.match(MUESTRA)) estilo.textContent = estilo.textContent.replace(MUESTRA, `url('${foto}')`);
  }
  const enLinea = placeholder.getAttribute('style');
  if (enLinea && enLinea.match(MUESTRA)) placeholder.setAttribute('style', enLinea.replace(MUESTRA, `url('${foto}')`));
  for (const img of placeholder.querySelectorAll('img[src]')) {
    if (SERVIDOR_DE_MUESTRA.test(img.getAttribute('src') || '')) img.setAttribute('src', foto);
  }
}

// Fotos de muestra de servidores externos (la generación las sustituye por
// las suyas): aquí no se puede depender de ellos.
const MUESTRA = /url\(\s*['"]?https?:\/\/(?:loremflickr\.com|picsum\.photos|source\.unsplash\.com|images\.unsplash\.com)\/[^)'"\s]*['"]?\s*\)/g;
const SERVIDOR_DE_MUESTRA = /^https?:\/\/(?:loremflickr\.com|picsum\.photos|source\.unsplash\.com|images\.unsplash\.com)\//i;
const PIXEL_TRANSPARENTE = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

function sinFotosDeMuestra(root) {
  for (const estilo of root.querySelectorAll('style')) {
    if ((estilo.textContent || '').match(MUESTRA)) estilo.textContent = estilo.textContent.replace(MUESTRA, `url('${PIXEL_TRANSPARENTE}')`);
  }
  for (const el of root.querySelectorAll('[style]')) {
    const enLinea = el.getAttribute('style');
    if (enLinea && enLinea.match(MUESTRA)) el.setAttribute('style', enLinea.replace(MUESTRA, `url('${PIXEL_TRANSPARENTE}')`));
  }
  for (const img of root.querySelectorAll('img[src]')) {
    if (SERVIDOR_DE_MUESTRA.test(img.getAttribute('src') || '')) img.setAttribute('src', PIXEL_TRANSPARENTE);
  }
}

/**
 * Una sección del rack, lista para llenarse: con sus identificadores de
 * edición, el vocabulario del evento y fotos locales (sin IA, sin red).
 * @returns {string|null} el HTML de la <section>, o null si no se pudo preparar.
 */
export function seccionDelRack(moduleId, eventType) {
  let fila = null;
  try {
    fila = db.prepare('SELECT module_id, module_type, html_content FROM knowledge_base_modules WHERE is_active = 1 AND module_id = ?').get(moduleId);
  } catch {
    fila = null;
  }
  if (!fila) { indiceAt = 0; return null; } // el rack cambió desde que se hizo el índice
  const seccion = extractSection(fila.html_content);
  if (!seccion) return null;
  const { document: doc, root } = parseSection(seccion);
  if (!root) return null;
  const tipo = String(fila.module_type || '').toLowerCase();
  const raizId = root.getAttribute('data-gemini-id') || `${tipo}-${moduleId}`;

  // Identificadores de edición como los inyecta la generación: <raíz>__<clave>.
  let sinClave = 0;
  for (const el of root.querySelectorAll('[memory_type="text"], [memory_type="image"]')) {
    if (el.getAttribute('data-gemini-id')) continue;
    const clave = el.getAttribute('memory_key') || `element-${(sinClave += 1)}`;
    el.setAttribute('data-gemini-id', `${raizId}__${String(clave).replace(/[\s"']/g, '-')}`);
  }

  // Los módulos del rack nacieron para XV: el vocabulario pasa al evento elegido.
  try {
    adaptarVocabularioEvento(doc, eventType);
  } catch (err) {
    console.warn('[RACK] vocabulario no adaptado:', err?.message);
  }

  // Fotos: las de biblioteca y las <img> de muestra toman una foto local del
  // evento con el rol de la sección. Los fondos que la generación pinta con
  // IA no se pintan aquí: quedan sobre el color del módulo (ver sinFotosDeMuestra).
  let posicion = 0;
  for (const placeholder of root.querySelectorAll('[path="placeholder"]')) {
    const esImagen = String(placeholder.tagName).toLowerCase() === 'img';
    let fuente = placeholder.getAttribute('memory_source');
    for (let a = placeholder.parentElement; !fuente && a && a !== root.parentElement; a = a.parentElement) {
      fuente = a.getAttribute('memory_source');
    }
    if (!esImagen && fuente !== 'library') continue;
    const semilla = [...raizId].reduce((n, c) => n + c.charCodeAt(0), 0);
    const foto = fotoDeBiblioteca(eventType, ROL_POR_TIPO[tipo] || 'generic', semilla + posicion);
    posicion += 1;
    if (foto) ponerFoto(placeholder, foto);
  }
  sinFotosDeMuestra(root);
  // La confirmación ya no lleva formulario: queda el botón del diseño (ver server/rsvp.js).
  const html = root.outerHTML;
  return tipo === 'confirmacion' ? aplicarRsvpComun(html) : html;
}
