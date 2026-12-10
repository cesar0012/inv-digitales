// Test de las sugerencias de las listas del asistente en inglés: lo que el
// formulario ofrece (parentesco, tipo de lugar, padrinazgo, vestimenta,
// regalos) y las ayudas de los campos deben tener traducción, porque el
// servidor las manda en español y solo se traduce la vista (DynamicEventForm).
// Sin red ni base de datos: lee los paquetes de evento y el código del formulario.
//
//   node scripts/_test-opciones-ingles.mjs
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { EVENT_ORDER, resolvePack, packForClient } from '../server/eventKnowledge/index.js';

const fuente = readFileSync(fileURLToPath(new URL('../components/wizard/DynamicEventForm.tsx', import.meta.url)), 'utf8');
const i18n = readFileSync(fileURLToPath(new URL('../i18n.tsx', import.meta.url)), 'utf8');
/** Claves ('texto': …) del trozo de código que va de `desde` a `hasta`. */
const claves = (texto, desde, hasta) => {
  const trozo = texto.slice(texto.indexOf(desde), texto.indexOf(hasta));
  if (!trozo) throw new Error(`No se encontró ${desde}`);
  return new Set([...trozo.matchAll(/'([^'\n]+)'\s*:/g)].map((m) => m[1].trim()));
};
const OPCION = claves(fuente, 'const OPCION_EN', 'const opcionEn');
const ETIQUETA = claves(fuente, 'const LABEL_EN', 'const LABEL_ITEM_EN');
const ETIQUETA_ITEM = claves(fuente, 'const LABEL_ITEM_EN', 'const labelEn');
const OTROS = claves(fuente, 'const OTROS_EN', 'const ayudaEn');
const TITULO = claves(i18n, 'export const SECTION_TITLE_EN', 'interface LanguageCtx');

const letras = /[a-záéíóúñ]/i;
const esTexto = (s) => typeof s === 'string' && letras.test(s) && !/^https?:\/\//.test(s);
let fallos = 0;
const check = (ok, nombre) => { if (!ok) fallos++; console.log(`  ${ok ? '✓' : '✗'} ${nombre}`); };

let opciones = 0;
const sinOpcion = new Map(), sinEtiqueta = new Set(), sinOtro = new Set(), sinTitulo = new Set();
for (const id of EVENT_ORDER) {
  const pack = knowPack(id);
  for (const s of pack.sections || []) {
    if (esTexto(s.title || s.label) && !TITULO.has((s.title || s.label).trim())) sinTitulo.add(`${id}: ${s.title || s.label}`);
    for (const f of s.fields || []) (function revisar(campo, ruta) {
      for (const o of campo.options || []) { opciones++; if (!OPCION.has(String(o).trim())) sinOpcion.set(String(o), `${id}:${ruta}`); }
      if (esTexto(campo.label) && !ETIQUETA.has(campo.label.trim()) && !(ruta.includes('.') && ETIQUETA_ITEM.has(campo.label.trim())) && !/^(Nombre del|Familia de|Padrinos de)/.test(campo.label.trim())) sinEtiqueta.add(`${id}: ${campo.label}`);
      for (const [k, v] of Object.entries(campo)) if (!['key', 'label', 'type', 'options', 'itemFields', 'required', 'suggested', 'when'].includes(k) && esTexto(v) && !OTROS.has(v.trim())) sinOtro.add(`${id}: ${campo.key}.${k}: ${v}`);
      for (const sub of campo.itemFields || []) revisar(sub, `${ruta}.${sub.key}`);
    })(f, f.key);
  }
}
function knowPack(id) { return packForClient(resolvePack(id)); }

console.log(`opciones de las listas en los ${EVENT_ORDER.length} paquetes: ${opciones} (traducciones definidas: ${OPCION.size})`);
check(sinOpcion.size === 0, `toda opción de lista tiene traducción al inglés${sinOpcion.size ? '\n     faltan: ' + [...sinOpcion.entries()].map(([o, d]) => `"${o}" (${d})`).join(', ') : ''}`);
check(sinEtiqueta.size === 0, `toda etiqueta de campo tiene traducción${sinEtiqueta.size ? '\n     faltan: ' + [...sinEtiqueta].join(', ') : ''}`);
check(sinOtro.size === 0, `toda ayuda y rótulo de grupo tiene traducción${sinOtro.size ? '\n     faltan: ' + [...sinOtro].join(', ') : ''}`);
check(sinTitulo.size === 0, `todo título de sección tiene traducción${sinTitulo.size ? '\n     faltan: ' + [...sinTitulo].join(', ') : ''}`);
console.log(fallos === 0 ? '\nOPCIONES EN INGLÉS OK' : `\n${fallos} fallos`);
process.exit(fallos === 0 ? 0 : 1);
