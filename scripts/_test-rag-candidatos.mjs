// Test de los candidatos del rack que recibe el selector de módulos del
// proceso agéntico (queryRAGModules): solo pueden salir módulos con textos
// editables (memory_key). Los wireframes "universales" del rack no los tienen:
// elegidos, la sección no podía recibir los datos del cliente y el programa o
// los padrinos se perdían. Trabaja sobre una copia temporal de la base.
//
//   node scripts/_test-rag-candidatos.mjs
import { mkdtempSync, rmSync, copyFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { fileURLToPath } from 'url';

const dataDir = mkdtempSync(join(tmpdir(), 'im-rag-'));
copyFileSync(fileURLToPath(new URL('../server/database.sqlite', import.meta.url)), join(dataDir, 'database.sqlite'));
process.env.DATA_DIR = dataDir;
const { queryRAGModules } = await import('../server/agentOrchestrator.js');
const { default: db } = await import('../server/database.js');

let fallos = 0;
const check = (ok, nombre) => { if (!ok) fallos++; console.log(`  ${ok ? '✓' : '✗'} ${nombre}`); };

const TIPOS = ['portada', 'padres', 'ubicacion', 'itinerario', 'confirmacion', 'detalles', 'countdown', 'padrinos', 'corte', 'galeria', 'regalos', 'vestimenta'];
const activos = db.prepare('SELECT module_id, module_type, html_content FROM knowledge_base_modules WHERE is_active = 1').all();
const sinClaves = activos.filter((m) => !String(m.html_content || '').includes('memory_key='));
console.log(`rack de prueba: ${activos.length} módulos activos, ${sinClaves.length} sin textos editables (${sinClaves.map((m) => m.module_id).join(', ') || 'ninguno'})`);

console.log('\n1. Ningún candidato del selector carece de textos editables');
for (const tipo of TIPOS) {
  // El tope alto devuelve todos los candidatos posibles, no una muestra al azar.
  const candidatos = await queryRAGModules(tipo, null, null, 500, null, null);
  const malos = candidatos.filter((c) => !String(c.html_content || '').includes('memory_key='));
  check(candidatos.length > 0, `${tipo}: hay ${candidatos.length} candidato(s) (el diseño nunca se queda sin módulo de este tipo)`);
  check(malos.length === 0, `${tipo}: todos tienen memory_key${malos.length ? ' → ' + malos.map((m) => m.module_id).join(', ') : ''}`);
}
console.log('\n2. Con tema y tipo de evento, tampoco');
for (const [tipo, familia, afinidad] of [['itinerario', 'bajo-el-mar', 'xv'], ['padrinos', 'mariposas', 'xv'], ['itinerario', 'un-tema-que-no-existe', 'boda'], ['padrinos', null, 'boda']]) {
  const candidatos = await queryRAGModules(tipo, null, null, 500, familia, afinidad);
  check(candidatos.length > 0 && candidatos.every((c) => String(c.html_content || '').includes('memory_key=')), `${tipo} (tema "${familia || '-'}", ${afinidad}): ${candidatos.length} candidato(s), todos con memory_key`);
}

db.close();
rmSync(dataDir, { recursive: true, force: true });
console.log(fallos === 0 ? '\nCANDIDATOS DEL RACK OK' : `\n${fallos} fallos`);
process.exit(fallos === 0 ? 0 : 1);
