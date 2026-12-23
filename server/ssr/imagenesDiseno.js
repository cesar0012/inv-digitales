/**
 * ============================================================================
 * IMÁGENES DE CADA DISEÑO DEL CATÁLOGO
 * ============================================================================
 * Cada diseño publicado tiene dos imágenes propias, hechas a partir de su demo:
 *   - la foto del héroe (la primera pantalla en un celular), que se ve en la
 *     página de producto y en las tarjetas de diseños parecidos;
 *   - la imagen para compartir (WhatsApp, Facebook, X), con la portada completa,
 *     el tipo de evento, el nombre del diseño y la marca.
 * Se generan solas la primera vez que se muestra la página, se repiten si la
 * demo se corrige, y el administrador puede pedirlas desde el panel. Si todavía
 * no existen, la página sale sin ellas (nunca con enlaces rotos).
 */
import { statSync, readFileSync, openSync, readSync, closeSync } from 'fs';
import { join } from 'path';
import { perfilVigente, nombreDelDiseno, listaColores, eventoEnFrase, esXv } from './designProfile.js';
import { heroFiles, ogScreenshotFile, ogScreenshotPath, asegurarImagenesDeDiseno } from '../screenshotService.js';
import { rutaDeDatos } from './raizDatos.js';

const rutaDeDemo = (item) => rutaDeDatos('storage', 'historico', item?.filename || '');

// La fecha de cada archivo se mira una vez por minuto: la página se arma en
// cada visita y no conviene leer el disco para cada imagen.
const _versiones = new Map();
function versionDe(ruta) {
  const ahora = Date.now();
  const v = _versiones.get(ruta);
  if (v && ahora - v.t < 60000) return v.m ? `${ruta}?v=${v.m}` : '';
  let m = 0;
  try { m = Math.floor(statSync(ruta).mtimeMs / 1000); } catch { m = 0; }
  if (_versiones.size > 500) _versiones.clear();
  _versiones.set(ruta, { t: ahora, m });
  return m ? `${ruta}?v=${m}` : '';
}

export const limpiarVersiones = () => { _versiones.clear(); _medidas.clear(); };

// Las medidas de cada foto se leen de su encabezado WebP una sola vez por versión.
const _medidas = new Map();
function medidasWebp(ruta, version) {
  const v = _medidas.get(ruta);
  if (v && v.version === version) return v.d;
  let d = null;
  try {
    const b = Buffer.alloc(64);
    const fd = openSync(ruta, 'r');
    readSync(fd, b, 0, 64, 0);
    closeSync(fd);
    const tipo = b.toString('latin1', 12, 16);
    if (tipo === 'VP8X') d = [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
    else if (tipo === 'VP8 ') d = [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    else if (tipo === 'VP8L') { const n = b.readUInt32LE(21); d = [1 + (n & 0x3fff), 1 + ((n >> 14) & 0x3fff)]; }
  } catch { d = null; }
  if (_medidas.size > 500) _medidas.clear();
  _medidas.set(ruta, { version, d });
  return d;
}

/**
 * Las dos medidas de la foto del héroe (celular a 3x y a 2x), o null si no existen.
 * `src` y `src800` van sin dominio: la foto se pide al mismo sitio que muestra
 * la página (el principal, un dominio temporal o el de pruebas). `url` sí lleva
 * el dominio, porque Google lo pide completo en los datos estructurados.
 */
export function imagenHero(filename, publicUrl) {
  const f = heroFiles(filename);
  if (!f.base) return null;
  const grande = versionDe(f.grande);
  if (!grande) return null;
  const chica = versionDe(f.chica);
  const [ancho, alto] = medidasWebp(f.grande, grande) || [1170, 2280];
  const src = `/storage/hero/${f.base}-hero.webp${grande.slice(grande.indexOf('?'))}`;
  return {
    src,
    src800: chica ? `/storage/hero/${f.base}-hero-800.webp${chica.slice(chica.indexOf('?'))}` : '',
    url: publicUrl ? `${publicUrl}${src}` : src,
    ancho, alto
  };
}

/** La imagen para compartir del diseño, o '' si no existe. */
export function imagenCompartir(slug, publicUrl) {
  // Con la fecha del archivo en la dirección: si la imagen se regenera, los
  // navegadores y las redes piden la nueva y no la que tenían guardada.
  const v = versionDe(ogScreenshotPath(slug));
  return v ? `${publicUrl}/storage/og/${ogScreenshotFile(slug)}${v.slice(v.indexOf('?'))}` : '';
}

/** Lo que dice la imagen para compartir: el evento, el nombre del diseño y sus colores. */
export function textoDeImagen(item, perfil = {}) {
  const evento = String(perfil.event?.label || item.event_type || '').trim();
  const nombre = String(perfil.design_name || nombreDelDiseno(perfil, item.title) || '').trim();
  const colores = listaColores(perfil);
  // Si el nombre ya dice los colores ("Elegante en gris y dorado"), no se repiten.
  const detalle = colores && !nombre.toLowerCase().includes(colores.toLowerCase()) ? `En ${colores}` : '';
  return {
    evento: `Invitación digital ${esXv(evento) ? 'para' : 'de'} ${eventoEnFrase(evento) || 'evento'}`,
    nombre,
    detalle
  };
}

/**
 * Genera (si faltan o si la demo cambió) las imágenes de un diseño del
 * catálogo. No lanza errores: si algo falla, la página sigue sin imágenes.
 * @param {object} item fila de `catalogo` (usa filename, slug, title, event_type, design_profile)
 * @param {{html?: string, perfil?: object, forzar?: boolean}} o html: la demo ya leída;
 *   perfil: el perfil del diseño ya calculado (evita leer la demo); forzar:
 *   repetirlas aunque existan (cambió el nombre o los colores del diseño)
 * @returns {Promise<{hero:string, chica:string, og:string}|null>} las rutas, o null si no se hizo
 */
export function imagenesDelDiseno(item, o = {}) {
  if (!item || !item.filename || !item.slug) return Promise.resolve(null);
  let texto = {};
  try { texto = textoDeImagen(item, o.perfil || perfilVigente(item, o.html || readFileSync(rutaDeDemo(item), 'utf-8')) || {}); } catch { /* sin la demo: la imagen sale solo con la marca */ }
  return asegurarImagenesDeDiseno({
    filename: item.filename, slug: item.slug, rutaHtml: rutaDeDemo(item), texto
  }, { forzar: !!o.forzar }).then((r) => { if (r) limpiarVersiones(); return r; });
}
