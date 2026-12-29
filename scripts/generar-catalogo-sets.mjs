/**
 * ============================================================================
 * CATÁLOGO LOCAL CON UNA INVITACIÓN POR SET MODERNO
 * ============================================================================
 * Toma los sets modernos de modulos-1/sets-fotos (set-25 … set-49 + premium),
 * arma la demo de cada uno con imágenes locales (proveedor local-stock, sin
 * red ni IA), la guarda en storage/historico y deja el diseño publicado en
 * catalogo con su perfil, su página de producto y sus imágenes.
 *
 * No toca la base de conocimiento (knowledge_base_modules) ni los planes.
 * Excluye set-47-cenicienta: personaje con licencia, bloqueado en el repo.
 *
 * Uso (en local, con DATA_DIR sin definir):
 *   node scripts/generar-catalogo-sets.mjs --reemplazar-todo
 *   node scripts/generar-catalogo-sets.mjs --solo=set-25-prisma,set-41-mariposas-noche
 *   node scripts/generar-catalogo-sets.mjs --solo-capturas
 *   node scripts/generar-catalogo-sets.mjs --sin-capturas
 * ============================================================================
 */
import Database from 'better-sqlite3';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDemoSet } from '../server/demoSetService.js';
import { confirmarDiseno, publicarDiseno } from '../server/ssr/adminCatalogo.js';
import { EVENTO_LABELS, LABELS_DE_TEMA } from '../server/ssr/designProfile.js';
import { rutaDeDatos } from '../server/ssr/raizDatos.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SETS_DIR = join(ROOT, 'modulos-1', 'sets-fotos');
const DB_PATH = join(process.env.DATA_DIR ? resolve(process.env.DATA_DIR) : join(ROOT, 'server'), 'database.sqlite');
const STORAGE = rutaDeDatos('storage');
const HISTORICO = join(STORAGE, 'historico');

// Solo local: este script reemplaza datos del catálogo y no debe apuntar a un
// volumen de producción por accidente.
if (process.env.DATA_DIR && resolve(process.env.DATA_DIR) !== join(ROOT, 'server')) {
  console.error(`Este script es para la copia local. DATA_DIR apunta a ${process.env.DATA_DIR}; quítalo para trabajar en server/database.sqlite.`);
  process.exit(1);
}

const args = process.argv.slice(2);
const bandera = (nombre) => args.includes(nombre);
const valor = (prefijo) => {
  const a = args.find((x) => x.startsWith(`${prefijo}=`));
  return a ? a.slice(prefijo.length + 1) : '';
};
const SOLO = valor('--solo').split(',').map((s) => s.trim()).filter(Boolean);
const REEMPLAZAR_TODO = bandera('--reemplazar-todo');
const SIN_CAPTURAS = bandera('--sin-capturas');
const SOLO_CAPTURAS = bandera('--solo-capturas');
const VERBOSE = bandera('--verbose');

// Los 26 sets modernos salvo Cenicienta (personaje con licencia). El 41 tiene
// tema propio: Jardín de mariposas.
const EXCLUIDOS = new Set(['set-47-cenicienta']);
const EVENTO_POR_SET = {
  premium: 'boda',
  'set-25-prisma': 'boda',
  'set-26-orbita': 'boda',
  'set-27-metamorfosis': 'xv-anos',
  'set-28-paris': 'xv-anos',
  'set-29-vaquera': 'xv-anos',
  'set-30-elegancia': 'boda',
  'set-31-tropical': 'boda',
  'set-32-gatsby': 'boda',
  'set-33-rustico': 'boda',
  'set-34-boho': 'boda',
  'set-35-cerezos': 'boda',
  'set-36-vinedo': 'boda',
  'set-37-bosque': 'xv-anos',
  'set-38-estrellada': 'xv-anos',
  'set-39-galaxia': 'boda',
  'set-40-gotico': 'boda',
  'set-41-mariposas-noche': 'xv-anos',
  'set-42-acuarela': 'boda',
  'set-43-bajo-el-mar': 'xv-anos',
  'set-44-invierno': 'xv-anos',
  'set-45-aurum': 'xv-anos',
  'set-46-carnaval': 'xv-anos',
  'set-48-charra': 'xv-anos',
  'set-49-neon': 'xv-anos'
};
const NOMBRE_PROPIO = {
  premium: 'Vuelo',
  elegancia: 'Elegancia clásica'
};

const folderDe = (nombre) => (nombre === 'premium' ? 'premium' : nombre.replace(/^set-\d+-/, ''));
const themeDe = (folder) => (folder === 'premium' ? 'premium' : folder.replace(/^set-\d+-/, ''));

function listarSets() {
  const folders = readdirSync(SETS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .filter((n) => n === 'premium' || /^set-(\d+)-/.test(n))
    .filter((n) => {
      if (EXCLUIDOS.has(n)) return false;
      if (n === 'premium') return true;
      return Number(n.match(/^set-(\d+)-/)[1]) >= 25;
    })
    .sort((a, b) => (a === 'premium' ? -1 : b === 'premium' ? 1 : a.localeCompare(b)));
  return SOLO.length ? folders.filter((f) => SOLO.includes(f)) : folders;
}

function archivosDelSet(folder) {
  const dir = join(SETS_DIR, folder);
  return readdirSync(dir)
    .filter((n) => /\.html?$/i.test(n) && !/^index\.html?$/i.test(n))
    .sort()
    .map((name) => ({ originalname: `${folder}/${name}`, buffer: readFileSync(join(dir, name)) }));
}

const slugEnArchivo = (filename) => `catalogo-${filename}.html`;
const heroGrande = (filename) => join(STORAGE, 'hero', `${filename.replace(/\.[^.]+$/, '')}-hero.webp`);
const heroChica = (filename) => join(STORAGE, 'hero', `${filename.replace(/\.[^.]+$/, '')}-hero-800.webp`);
const ogDe = (slug) => join(STORAGE, 'og', `${String(slug || '').replace(/[^a-zA-Z0-9-]+/g, '-')}.jpg`);

function borrarArchivo(ruta) {
  try { if (existsSync(ruta)) unlinkSync(ruta); } catch { /* lo que no se pudo borrar se queda */ }
}

function borrarFila(db, row) {
  if (row.filename) {
    borrarArchivo(join(HISTORICO, row.filename));
    borrarArchivo(heroGrande(row.filename));
    borrarArchivo(heroChica(row.filename));
  }
  if (row.slug) borrarArchivo(ogDe(row.slug));
  db.prepare('DELETE FROM catalogo WHERE id = ?').run(row.id);
}

function crearFila(db, folder, event, theme, designName, titulo) {
  const filename = slugEnArchivo(folder);
  const ruta = join(HISTORICO, filename);
  const existente = db.prepare('SELECT * FROM catalogo WHERE filename = ?').get(filename);
  if (existente) borrarFila(db, existente);
  const info = db.prepare(`
    INSERT INTO catalogo (filename, title, event_type, theme, colors, tags, starred, created_at, updated_at)
    VALUES (?, ?, ?, ?, '[]', '[]', 0, datetime('now'), datetime('now'))
  `).run(filename, titulo, EVENTO_LABELS[event], LABELS_DE_TEMA[theme] || theme);
  return { id: Number(info.lastInsertRowid), filename, ruta, event, theme, designName };
}

async function generarDemos(db) {
  mkdirSync(HISTORICO, { recursive: true });
  mkdirSync(join(STORAGE, 'hero'), { recursive: true });
  mkdirSync(join(STORAGE, 'og'), { recursive: true });

  if (REEMPLAZAR_TODO) {
    const filas = db.prepare('SELECT * FROM catalogo').all();
    for (const row of filas) borrarFila(db, row);
    console.log(`🧹 Catálogo local vaciado (${filas.length} diseño(s) anteriores y sus archivos).`);
  }

  const folders = listarSets();
  if (!folders.length) throw new Error('No se encontraron sets modernos para generar');
  const creados = [];
  for (const folder of folders) {
    const theme = themeDe(folder);
    const event = EVENTO_POR_SET[folder];
    if (!event) throw new Error(`Sin tipo de evento definido para ${folder}`);
    if (!LABELS_DE_TEMA[theme]) throw new Error(`Sin tema reconocido para ${folder} (${theme})`);
    const designName = NOMBRE_PROPIO[theme] || LABELS_DE_TEMA[theme];
    const titulo = `${EVENTO_LABELS[event]} - ${designName}`;
    const files = archivosDelSet(folder);
    const t0 = Date.now();
    const demo = await buildDemoSet({
      files,
      paletteId: theme,
      provider: 'local-stock',
      eventType: event
    });
    if (!demo.ok || !demo.html) throw new Error(`No se pudo armar la demo de ${folder}`);

    const fila = crearFila(db, folder, event, theme, designName, titulo);
    writeFileSync(fila.ruta, demo.html, 'utf8');
    confirmarDiseno(db, fila.id, { event, theme, design_name: designName });
    const publicado = publicarDiseno(db, fila.id);
    const item = db.prepare('SELECT * FROM catalogo WHERE id = ?').get(fila.id);
    creados.push({ ...fila, slug: publicado.slug, avisos: publicado.avisos, bytes: demo.stats.bytes });
    console.log(`✅ ${folder} → ${publicado.slug} · ${(demo.stats.bytes / 1024 / 1024).toFixed(1)} MB · ${demo.stats.imagenes.reemplazadas}/${demo.stats.imagenes.total} imágenes · ${Date.now() - t0} ms`);
    for (const aviso of publicado.avisos) console.log(`   ⚠️ ${aviso.mensaje || aviso}`);
    if (item.slug !== publicado.slug) throw new Error(`La fila ${fila.id} no guardó la dirección`);
  }
  return creados;
}

function puertoLibre(inicial = 3001) {
  return new Promise((resolvePort, reject) => {
    const probar = (port) => {
      const srv = createServer();
      srv.once('error', () => { srv.close(); if (port >= inicial + 20) reject(new Error('No hay puerto libre')); else probar(port + 1); });
      srv.listen(port, '127.0.0.1', () => srv.close(() => resolvePort(port)));
    };
    probar(inicial);
  });
}

async function esperarServidor(port, child, logs) {
  const limite = Date.now() + 45000;
  while (Date.now() < limite) {
    if (child.exitCode !== null) throw new Error(`El servidor local terminó antes de arrancar:\n${logs.slice(-25).join('\n')}`);
    try {
      const r = await fetch(`http://127.0.0.1:${port}/robots.txt`, { signal: AbortSignal.timeout(2000) });
      if (r.ok) return;
    } catch { /* todavía no escucha */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`El servidor local no respondió en el puerto ${port}:\n${logs.slice(-25).join('\n')}`);
}

async function capturarImagenes(db, ids) {
  if (!ids.length) return [];
  const filas = ids.map((id) => db.prepare('SELECT * FROM catalogo WHERE id = ?').get(id)).filter(Boolean);
  if (!filas.length) return [];
  const port = await puertoLibre(3001);
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, NODE_ENV: 'production', PORT: String(port), DATA_DIR: '', PUBLIC_URL: `http://127.0.0.1:${port}` },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const logs = [];
  const guardar = (buf) => {
    const texto = buf.toString('utf8');
    for (const linea of texto.split(/\r?\n/)) if (linea.trim()) logs.push(linea);
    if (logs.length > 400) logs.splice(0, logs.length - 400);
    if (VERBOSE) process.stdout.write(texto);
  };
  child.stdout.on('data', guardar);
  child.stderr.on('data', guardar);

  const token = randomBytes(24).toString('hex');
  const errores = [];
  try {
    await esperarServidor(port, child, logs);
    db.prepare('INSERT INTO admin_sessions (admin_id, token, expires_at) VALUES (?, ?, ?)')
      .run(1, token, new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString());
    console.log(`🖼️  Generando imágenes de ${filas.length} diseño(s) con el servidor local en :${port}...`);
    for (const row of filas) {
      const t0 = Date.now();
      try {
        const r = await fetch(`http://127.0.0.1:${port}/api/admin/catalogo/${row.id}/screenshot`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(180000)
        });
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
        const faltan = [heroGrande(row.filename), heroChica(row.filename), ogDe(row.slug)].filter((f) => !existsSync(f));
        if (faltan.length) throw new Error(`faltan archivos: ${faltan.map((f) => f.split(/[\\/]/).pop()).join(', ')}`);
        console.log(`📸 ${row.filename} (${Date.now() - t0} ms)`);
      } catch (e) {
        errores.push(`${row.filename}: ${e.message}`);
        console.error(`❌ ${row.filename}: ${e.message}`);
        if (!VERBOSE) console.error(logs.slice(-12).join('\n'));
      }
    }
  } finally {
    try { db.prepare('DELETE FROM admin_sessions WHERE token = ?').run(token); } catch { /* sin sesión temporal */ }
    try { child.kill(); } catch { /* ya terminó */ }
    await new Promise((r) => setTimeout(r, 1200));
  }
  if (errores.length) throw new Error(`No se generaron todas las imágenes:\n- ${errores.join('\n- ')}`);
  return filas;
}

async function main() {
  if (!existsSync(DB_PATH)) throw new Error(`No existe la base local: ${DB_PATH}`);
  const db = new Database(DB_PATH);
  db.pragma('busy_timeout = 5000');

  let creados = [];
  if (!SOLO_CAPTURAS) {
    creados = await generarDemos(db);
    console.log(`\n📚 ${creados.length} diseño(s) en el catálogo: ${creados.map((c) => c.slug).join(' · ')}`);
  } else {
    creados = db.prepare('SELECT id, filename, slug FROM catalogo WHERE starred = 1 ORDER BY id').all();
  }

  if (!SIN_CAPTURAS) {
    const ids = SOLO_CAPTURAS && SOLO.length
      ? creados.filter((c) => SOLO.some((f) => c.filename === slugEnArchivo(f))).map((c) => c.id)
      : creados.map((c) => c.id);
    await capturarImagenes(db, ids);
  }
  db.close();
  console.log('\n✅ Listo. Datos solo en local (server/database.sqlite y server/storage).');
}

main().catch((e) => {
  console.error('❌', e.message);
  process.exit(1);
});
