// Test del sistema de perfiles + unicidad con las invitaciones REALES del
// catálogo público. Las demos no van en el repositorio: se le pasan en una
// carpeta (bajadas de la web). Sin carpeta, la prueba se omite.
// La base de datos es temporal: no toca la del proyecto.
//
//   node scripts/_test-perfiles.mjs <carpeta con las demos>
import { createRequire } from 'module';
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

const carpeta = process.argv[2];
const filas = [
  { id: 40, filename: 'invitacion_1794629911401.html', title: 'XV Años - Mariposas', evento: 'XV años', slug: 'xv-anos/invitacion-digital-mariposas-purpura' },
  { id: 41, filename: 'invitacion_1794634579508.html', title: 'Boda - Gris', evento: 'Boda', slug: 'boda/invitacion-digital-gris' },
  { id: 42, filename: 'invitacion_1794635032631.html', title: 'Cumpleaños - Luces de París', evento: 'Cumpleaños', slug: 'cumpleanos/invitacion-digital-luces-de-paris-azul' }
];
const faltan = filas.filter((f) => !carpeta || !existsSync(join(carpeta, f.filename))).map((f) => f.filename);
if (faltan.length) {
  console.log(`(omitido: faltan las demos ${faltan.join(', ')}; se le pasa una carpeta con ellas)`);
  process.exit(0);
}
const dirTemporal = mkdtempSync(join(tmpdir(), 'im-perfiles-'));
process.env.DATA_DIR = dirTemporal;

const db = (await import('../server/database.js')).default;
const { extraerPerfilDiseno, construirSeoDesdePerfil, slugDesdePerfil } = await import('../server/ssr/designProfile.js');
const { renderProductPage } = await import('../server/ssr/product-page.js');
const { shingles, jaccard, textosDePagina } = await import('../server/ssr/uniqueness.js');
const { avisosDeDemo } = await import('../server/ssr/designProfile.js');

const ins = db.prepare('INSERT OR REPLACE INTO catalogo (id, filename, title, event_type, theme, colors, slug, starred, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, datetime(\'now\'))');
for (const f of filas) ins.run(f.id, f.filename, f.title, f.evento, '', '[]', f.slug);

let fallos = 0;
const check = (ok, nombre) => { if (!ok) fallos++; console.log(`  ${ok ? '✓' : '✗ FALLO'} ${nombre}`); };

console.log('1. Lo que se lee de cada demo');
const leer = (f) => readFileSync(join(carpeta, f.filename), 'utf-8');
for (const f of filas) {
  const html = leer(f);
  const item = db.prepare('SELECT * FROM catalogo WHERE id = ?').get(f.id);
  const perfil = extraerPerfilDiseno(html, item);
  const seo = construirSeoDesdePerfil(perfil);
  const nuevoSlug = slugDesdePerfil(perfil);
  db.prepare(`UPDATE catalogo SET design_profile = ?, seo_title = ?, meta_description = ?, h1 = ?, event_type = ?, theme = ?, colors = ?, slug = ?, old_slug = ? WHERE id = ?`).run(
    JSON.stringify(perfil), seo.title, seo.meta, seo.h1,
    perfil.event.label, perfil.theme.label || '',
    JSON.stringify((perfil.colors.main || []).map((c) => c.name).filter(Boolean)),
    nuevoSlug, item.slug, f.id
  );
  console.log(`id=${f.id}: evento=${perfil.event.key} tema=${perfil.theme.key || '-'} colores=${(perfil.colors.main || []).map((c) => c.name).join(',')} | slug: ${item.slug} → ${nuevoSlug}`);
  console.log(`   title: ${seo.title}`);
  console.log(`   H1: ${seo.h1}`);
  check(perfil.event.key !== 'otro', `id=${f.id}: se reconoce de qué evento es (${perfil.event.label})`);
  check(seo.title.length <= 60 && seo.meta.length <= 155 && !/\bxv años/.test(seo.title + seo.meta + seo.h1), `id=${f.id}: título y descripción caben y traen "XV" con mayúscula si lo nombran`);
  for (const a of avisosDeDemo(html, perfil)) console.log(`   aviso: ${a.mensaje}`);
}

console.log('2. Las tres páginas son distintas entre sí');
const items = db.prepare('SELECT * FROM catalogo WHERE starred = 1 AND id IN (40,41,42) ORDER BY id').all();
const paginas = items.map((it) => {
  const html = renderProductPage(it, { db, publicUrl: 'https://generador.invitacionesmodernas.com', requestPath: `/catalogo/${it.slug}`, invitationHtml: leer(it).slice(0, 300000), chrome: false });
  const t = textosDePagina(html);
  return { url: it.slug, main: shingles(t.mainText), zone: shingles(t.zoneText) };
});
console.log('   (meta: página ≤ 0.60, zona propia ≤ 0.25)');
for (let i = 0; i < paginas.length; i++) {
  for (let j = i + 1; j < paginas.length; j++) {
    const full = jaccard(paginas[i].main, paginas[j].main);
    const zone = jaccard(paginas[i].zone, paginas[j].zone);
    check(full <= 0.60 && zone <= 0.25, `${paginas[i].url.slice(0, 38)} ↔ ${paginas[j].url.slice(0, 38)} | página: ${full.toFixed(2)} | zona: ${zone.toFixed(2)}`);
  }
}
const titles = items.map((i) => i.seo_title);
check(new Set(titles).size === titles.length, `títulos distintos: ${JSON.stringify(titles.map((t) => t.slice(0, 40)))}`);
check(titles.every((t) => !/Infinity|undefined|\[object/.test(t)), 'ningún título trae "undefined", "Infinity" ni "[object"');

db.close();
try { rmSync(dirTemporal, { recursive: true, force: true }); } catch { /* en uso: la limpia el sistema */ }
console.log(fallos === 0 ? '\nTODO OK — páginas únicas' : `\n${fallos} fallo${fallos === 1 ? '' : 's'}`);
process.exit(fallos === 0 ? 0 : 1);
