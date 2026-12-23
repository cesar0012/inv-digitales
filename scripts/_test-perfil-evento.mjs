// Test: prioridad del evento elegido en el administrador + títulos adaptados,
// con la demo real de "Luces de París" (dice "Mis XV años" y está publicada
// como cumpleaños). La demo no va en el repositorio: se le pasa en una carpeta.
// Sin carpeta, la prueba se omite. La base de datos es temporal.
//
//   node scripts/_test-perfil-evento.mjs <carpeta con las demos>
import { createRequire } from 'module';
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

const carpeta = process.argv[2];
const archivo = [join(carpeta || '', 'invitacion_1794635032631.html'), join(carpeta || '', 'paris.html'), 'server/storage/historico/paris.html'].find((p) => existsSync(p));
if (!archivo) {
  console.log('(omitido: falta la demo de Luces de París; se le pasa una carpeta con ella)');
  process.exit(0);
}
const dirTemporal = mkdtempSync(join(tmpdir(), 'im-perfil-evento-'));
process.env.DATA_DIR = dirTemporal;

const { extraerPerfilDiseno, avisosDeDemo } = await import('../server/ssr/designProfile.js');
const html = readFileSync(archivo, 'utf-8');

let fallos = 0;
const check = (b, n) => { if (!b) fallos++; console.log(`  ${b ? '✓' : '✗ FALLO'} ${n}`); };

const p1 = extraerPerfilDiseno(html, { filename: 'invitacion_1794635032631.html', title: 'Luces de París', event_type: 'Cumpleaños', slug: 'cumpleanos/x' });
console.log('— se eligió Cumpleaños:');
check(p1.event.key === 'cumpleanos', `evento: ${p1.event.key} (esperado cumpleanos)`);
check(!!p1.sections_actual[0]?.own_title && p1.sections_actual[0].own_title !== 'Portada', `portada con título real: "${p1.sections_actual[0]?.own_title}"`);
check(!/Mis XV años|quinceañera/i.test(JSON.stringify(p1.sections_actual)), 'sin "Mis XV años" en secciones');
check(!/Mis XV años/.test(JSON.stringify(p1.signature_lines)), 'sin "Mis XV años" en taglines');
check(p1.event.label.toLowerCase().includes('cumple'), `label del evento: ${p1.event.label}`);

const p2 = extraerPerfilDiseno(html, { filename: 'invitacion_1794635032631.html', title: 'Luces de París', event_type: '', slug: 'xv-anos/x' });
console.log('— sin elección (respaldo por contenido):');
check(p2.event.key === 'xv-anos', `evento: ${p2.event.key} (esperado xv-anos)`);

const p3 = extraerPerfilDiseno(html, { filename: 'invitacion_1794635032631.html', title: 'X', event_type: 'XV años', slug: 'xv-anos/x' });
console.log('— se eligió XV años:');
check(p3.event.key === 'xv-anos', `evento: ${p3.event.key}`);
check(!!p3.sections_actual[0]?.own_title && p3.sections_actual[0].own_title !== 'Portada', `portada con título: "${p3.sections_actual[0]?.own_title}"`);

console.log('— avisos sobre la demo:');
const avisos = avisosDeDemo(html, p1);
check(avisos.some((a) => a.tipo === 'evento' && a.palabras.some((p) => /xv años/i.test(p))), `publicada como cumpleaños, avisa que la demo habla de XV años: ${avisos.map((a) => a.mensaje).join(' ') || '(ninguno)'}`);
check(!avisosDeDemo(html, p3).some((a) => a.tipo === 'evento'), 'publicada como XV años, no avisa del evento');

try { rmSync(dirTemporal, { recursive: true, force: true }); } catch { /* en uso: la limpia el sistema */ }
console.log(fallos === 0 ? '\nTODO OK' : `\n${fallos} fallos`);
process.exit(fallos === 0 ? 0 : 1);
