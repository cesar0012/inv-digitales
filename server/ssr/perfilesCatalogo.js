/**
 * ============================================================================
 * PERFILES DE LOS DISEÑOS PUBLICADOS
 * ============================================================================
 * Cada diseño publicado tiene un perfil leído de su demo: el nombre del diseño,
 * el tema, los colores, las secciones. Las páginas lo recalculan si falta, pero
 * el listado del catálogo (el nombre de cada tarjeta) solo mira el guardado.
 *
 * Los diseños publicados antes de que el perfil existiera no lo tienen, o lo
 * tienen de una demo que ya cambió. Aquí se les guarda, leyendo su demo y sin
 * tocar lo que el administrador confirmó a mano. Se revisa al arrancar y antes
 * de servir el catálogo; cada diseño se vuelve a leer solo si cambió su demo.
 * ============================================================================
 */
import { existsSync, readFileSync, statSync } from 'fs';
import { rutaDeDatos } from './raizDatos.js';
import { perfilAlDia, perfilVigente, construirSeoDesdePerfil, huellaDeDemo } from './designProfile.js';

const parsear = (texto) => { try { const v = texto ? JSON.parse(texto) : null; return v && typeof v === 'object' ? v : null; } catch { return null; } };

/** Diseños ya revisados: id → cómo estaba su demo y su perfil cuando se revisó. */
const revisados = new Map();

/**
 * Guarda el perfil de los diseños publicados que no lo tienen al día y
 * devuelve cuántos se guardaron.
 */
export function asegurarPerfiles(db) {
  if (!db) return Promise.resolve(0);
  try { return Promise.resolve(guardarPerfiles(db)); }
  catch (error) {
    console.warn('[PERFIL] no se pudieron revisar los perfiles publicados:', error.message);
    return Promise.resolve(0);
  }
}

function guardarPerfiles(db) {
  let filas = [];
  try { filas = db.prepare('SELECT id, filename, design_profile FROM catalogo WHERE starred = 1 AND slug IS NOT NULL AND filename IS NOT NULL').all(); }
  catch { return 0; }
  let guardados = 0;
  for (const { id, filename, design_profile } of filas) {
    const ruta = rutaDeDatos('storage', 'historico', filename);
    // Sin su demo no hay nada que leer.
    if (!existsSync(ruta)) continue;
    const info = statSync(ruta);
    const sello = `${info.mtimeMs}:${info.size}:${String(design_profile || '').length}`;
    if (revisados.get(id) === sello) continue; // ya revisado y sin cambios desde entonces
    revisados.set(id, sello);
    const guardado = parsear(design_profile);
    let html = '';
    try { html = readFileSync(ruta, 'utf8'); } catch { continue; }
    if (perfilAlDia(guardado, huellaDeDemo(html))) continue; // al día
    // Lo confirmado en el administrador se conserva; lo demás sale de la demo.
    const item = db.prepare('SELECT * FROM catalogo WHERE id = ?').get(id);
    if (!item) continue;
    const perfil = perfilVigente(item, html);
    const seo = construirSeoDesdePerfil(perfil);
    // El título, la descripción y el encabezado son el mismo perfil escrito de
    // otra forma: se guardan juntos para que no cuenten cosas distintas.
    db.prepare(`UPDATE catalogo SET design_profile = ?, event_type = COALESCE(NULLIF(event_type, ''), ?),
      theme = COALESCE(?, NULLIF(theme, '')),
      colors = CASE WHEN colors IS NULL OR colors = '' OR colors = '[]' THEN ? ELSE colors END,
      seo_title = ?, meta_description = ?, h1 = ? WHERE id = ?`).run(
      JSON.stringify(perfil), perfil.event.label || null, perfil.theme.label || null,
      JSON.stringify((perfil.colors.main || []).map((c) => c.name).filter(Boolean)),
      seo.title, seo.meta, seo.h1, id
    );
    guardados += 1;
    console.log(`[PERFIL] "${item.slug}" recibió su perfil leído de su demo (${perfil.design_name || 'sin nombre'} · ${perfil.event.label}${perfil.theme.label ? ` · ${perfil.theme.label}` : ''})`);
  }
  return guardados;
}
