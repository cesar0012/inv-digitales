/**
 * ============================================================================
 * DATOS DE UN DISEÑO DEL CATÁLOGO (administrador)
 * ============================================================================
 * Lo que el administrador revisa y confirma antes de publicar: el tipo de
 * evento, el tema, el nombre del diseño y su demo. De esos datos salen juntos
 * la dirección de la página, su título, su encabezado y su descripción, así
 * una página nunca dice una cosa en la dirección y otra en el título.
 *
 * La demo se puede corregir (antes se publicaba con textos de otro evento o en
 * otro idioma): el archivo anterior queda respaldado fuera del histórico.
 * ============================================================================
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs';
import { rutaDeDatos } from './raizDatos.js';
import { perfilVigente, construirSeoDesdePerfil, slugDesdePerfil, slugEnDesdePerfil, avisosDeDemo, EVENTO_LABELS, LABELS_DE_TEMA, TEMAS_SIN_NOMBRE, temaDe } from './designProfile.js';
import { planesPublicos } from './sitePlans.js';

const parsear = (texto) => { try { const v = texto ? JSON.parse(texto) : null; return v && typeof v === 'object' ? v : null; } catch { return null; } };
const fallo = (status, message) => Object.assign(new Error(message), { status });
const rutaDemo = (item) => rutaDeDatos('storage', 'historico', item.filename);

function filaDelDiseno(db, id) {
  const item = db.prepare('SELECT * FROM catalogo WHERE id = ?').get(id);
  if (!item || !item.filename) throw fallo(404, 'Invitación no encontrada en catálogo');
  return item;
}
function leerDemo(item) {
  const ruta = rutaDemo(item);
  if (!existsSync(ruta)) throw fallo(404, 'Archivo HTML de la invitación no encontrado en histórico');
  return readFileSync(ruta, 'utf8');
}

/**
 * El perfil del diseño con lo que el administrador confirmó. Lo confirmado
 * manda sobre lo que dice la demo; si cambia el evento, los textos propios del
 * diseño se vuelven a leer con el vocabulario de ese evento.
 */
function perfilConEleccion(item, html, cambios = {}) {
  const guardado = parsear(item.design_profile) || {};
  const eleccion = {};
  if (cambios.event && EVENTO_LABELS[cambios.event]) eleccion.event = { key: cambios.event, label: EVENTO_LABELS[cambios.event], confirmed: true };
  else if (guardado.event && guardado.event.confirmed) eleccion.event = guardado.event;
  if (cambios.theme !== undefined) {
    const tema = cambios.theme ? temaDe(cambios.theme) : null;
    if (cambios.theme && !tema) throw fallo(400, 'Ese tema no se reconoce');
    eleccion.theme = tema ? { ...tema, confirmed: true } : { key: '', label: '', confirmed: true };
  } else if (guardado.theme && guardado.theme.confirmed) eleccion.theme = guardado.theme;
  if (guardado.colors && guardado.colors.confirmed) eleccion.colors = guardado.colors;
  if (cambios.design_name !== undefined) {
    const nombre = String(cambios.design_name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (cambios.design_name && !nombre) throw fallo(400, 'El nombre del diseño no puede quedar vacío');
    if (nombre) Object.assign(eleccion, { design_name: nombre, design_name_confirmed: true });
  } else if (guardado.design_name_confirmed && guardado.design_name) {
    Object.assign(eleccion, { design_name: guardado.design_name, design_name_confirmed: true });
  }
  if (cambios.descripcion !== undefined) {
    const desc = String(cambios.descripcion || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    if (cambios.descripcion && desc.length < 60) throw fallo(400, 'La descripción es demasiado corta (mínimo 60 caracteres)');
    if (desc) eleccion.meta_descripcion = desc;
  } else if (typeof guardado.meta_descripcion === 'string' && guardado.meta_descripcion.trim()) {
    eleccion.meta_descripcion = guardado.meta_descripcion.trim();
  }
  return perfilVigente({ ...item, event_type: eleccion.event ? eleccion.event.label : item.event_type, design_profile: JSON.stringify(eleccion) }, html);
}

/**
 * Guarda el perfil y todo lo que sale de él. Devuelve la dirección final, la
 * anterior (si cambió) y los avisos de la demo.
 */
function guardarPerfil(db, item, html, perfil, { publicar = false } = {}) {
  const seo = construirSeoDesdePerfil(perfil, planesPublicos(db));
  perfil.primary_query = seo.primary_query;
  // La dirección sale del perfil. Si el diseño ya tenía otra (de cuando la
  // escribía la IA, o de otro tema), la anterior queda guardada para
  // redirigir a la nueva.
  let slug = slugDesdePerfil(perfil);
  if (db.prepare('SELECT 1 FROM catalogo WHERE slug = ? AND id != ?').get(slug, item.id)) slug = `${slug}-${item.id}`;
  const slugAnterior = item.slug && item.slug !== slug ? item.slug : '';
  let slugEn = slugEnDesdePerfil(perfil);
  if (db.prepare('SELECT 1 FROM catalogo WHERE slug_en = ? AND id != ?').get(slugEn, item.id)) slugEn = `${slugEn}-${item.id}`;
  db.prepare(`UPDATE catalogo SET
      design_profile = ?, event_type = ?, theme = ?, colors = ?,
      primary_color = COALESCE(?, primary_color), secondary_color = COALESCE(?, secondary_color),
      seo_title = ?, meta_description = ?, h1 = ?,
      slug = ?, old_slug = ?, slug_en = ?, updated_at = datetime('now'), product_page_en = NULL${publicar ? ', starred = 1' : ''}
    WHERE id = ?`).run(
    JSON.stringify(perfil), perfil.event.label || '', perfil.theme.label || '',
    JSON.stringify((perfil.colors.main || []).map((c) => c.name).filter(Boolean)),
    perfil.colors.main?.[0]?.hex || null, perfil.colors.main?.[1]?.hex || null,
    seo.title, seo.meta, seo.h1,
    slug, slugAnterior || item.old_slug || null, slugEn, item.id
  );
  return { slug, slugAnterior: slugAnterior || null, slugEn, perfil, seo, avisos: avisosDeDemo(html, perfil) };
}

/** Lo que el administrador ve antes de confirmar: lo detectado, lo que saldría y los avisos de la demo. */
export function revisionDelDiseno(db, id) {
  const item = filaDelDiseno(db, id);
  const html = leerDemo(item);
  const perfil = perfilVigente(item, html);
  const seo = construirSeoDesdePerfil(perfil, planesPublicos(db));
  return {
    id: item.id,
    filename: item.filename,
    publicado: item.starred === 1,
    direccion: item.slug ? `/catalogo/${item.slug}` : '',
    event: perfil.event.key,
    theme: perfil.theme.key,
    design_name: perfil.design_name || '',
    titulo: seo.title,
    h1: seo.h1,
    descripcion: seo.meta,
    avisos: avisosDeDemo(html, perfil),
    eventos: EVENTO_LABELS,
    // Primero los que dan estilo y nombre al diseño; "Premium" y "Elegancia clásica" no los nombran.
    temas: Object.entries(LABELS_DE_TEMA).filter(([k]) => !TEMAS_SIN_NOMBRE.includes(k)).concat(Object.entries(LABELS_DE_TEMA).filter(([k]) => TEMAS_SIN_NOMBRE.includes(k)))
      .map(([key, label]) => ({ key, label })),
  };
}

/** Publica la página (botón "Generar SEO"): todo sale del perfil leído de la demo. */
export function publicarDiseno(db, id) {
  const item = filaDelDiseno(db, id);
  const html = leerDemo(item);
  return guardarPerfil(db, item, html, perfilVigente(item, html), { publicar: true });
}

/**
 * Confirma el tipo de evento, el tema o el nombre del diseño y, si se manda,
 * reemplaza antes la demo por una corregida. Lo que no se manda se conserva.
 */
export function confirmarDiseno(db, id, cambios = {}) {
  let item = filaDelDiseno(db, id);
  let html = leerDemo(item);
  let respaldo = '';
  if (cambios.demo !== undefined) {
    const nuevo = String(cambios.demo || '');
    if (nuevo.length < 500 || !/<(?:html|section|body)[\s>]/i.test(nuevo)) throw fallo(400, 'El archivo no parece una invitación (debe ser HTML completo)');
    const ruta = rutaDemo(item);
    mkdirSync(rutaDeDatos('storage', 'historico-respaldo'), { recursive: true });
    const marca = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    respaldo = rutaDeDatos('storage', 'historico-respaldo', `${item.filename.replace(/\.html$/i, '')}.${marca}.html`);
    copyFileSync(ruta, respaldo);
    const temporal = `${ruta}.nuevo-${process.pid}`;
    writeFileSync(temporal, nuevo);
    renameSync(temporal, ruta);
    html = nuevo;
  }
  const perfil = perfilConEleccion(item, html, cambios);
  const guardado = guardarPerfil(db, item, html, perfil);
  return { ...guardado, respaldo: respaldo ? respaldo.split(/[\\/]/).pop() : '' };
}
