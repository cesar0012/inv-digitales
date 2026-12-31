// Pruebas del motor de generación desde cero (sin llamar a Google de verdad):
//  - contrato, validador, normalización (countdown/RSVP/metadata/IDs)
//  - llenado progresivo sin rack
//  - visión simulada, fallback de modelos y reparación dirigida
//
//   node scripts/_test-from-scratch.mjs
import assert from 'assert';
import { parseHTML } from 'linkedom';
import {
  buildDemoData,
  validateInvitationHtml,
  modulesForGeneration,
  moduleHasUserData
} from '../server/fromScratchContract.js';
import {
  normalizeGeneratedHtml,
  buildArtDirection,
  analyzeConceptImage,
  generateInvitationFromScratch
} from '../server/fromScratchService.js';
import { fillProvidedHtml } from '../server/composer/compose.js';
import { extraerPerfilDiseno } from '../server/ssr/designProfile.js';
import { generateImageWithNanoBanana } from '../server/nanoBananaService.js';

let fallos = 0;
const check = (ok, nombre, extra = '') => {
  if (!ok) fallos++;
  console.log(`  ${ok ? '✓' : '✗ FALLO'} ${nombre}${ok ? '' : extra ? ` — ${extra}` : ''}`);
};

const IMG = (slot, alt = 'Foto') => `<img src="https://loremflickr.com/800/900/celebration,portrait" path="placeholder" memory_source="library" memory_type="image" memory_usage="custom" data-im-photo-slot="${slot}" data-asset-type="retrato" alt="${alt}" loading="lazy">`;

// Fondos generados compartidos por varios módulos (como en el contrato real:
// 6 imágenes Nano Banana únicas para las 11 secciones).
const BG_KEYS = {
  portada: 'portada-hero', padres: 'orlas-ceremonia', padrinos: 'orlas-ceremonia', corte: 'orlas-ceremonia',
  countdown: 'ambiente-celebracion', ubicacion: 'ambiente-celebracion', itinerario: 'ambiente-celebracion',
  vestimenta: 'detalles-vestimenta', regalos: 'detalles-vestimenta',
  galeria: 'galeria-atmosfera', confirmacion: 'cierre-rsvp'
};
const BG_PROMPTS = {
  'portada-hero': 'Escena editorial cinematográfica con la Torre Eiffel iluminada en dorado al atardecer, celosía de hierro, paleta #8e6e60 y #d7a49a, luz cálida, profundidad y grano, sin texto',
  'orlas-ceremonia': 'Arquitectura ornamental con arcos botánicos, flores y luz cálida en paleta de la invitación, profundidad por capas y grano fino, sin texto',
  'ambiente-celebracion': 'Atmósfera de celebración elegante al anochecer con faroles, luces bokeh y arquitectura clásica en paleta de la invitación, sin texto',
  'detalles-vestimenta': 'Bodegón editorial con telas, joyería, flores y detalles de regalo en paleta de la invitación, luz suave y grano fino, sin texto',
  'galeria-atmosfera': 'Fondo envolvente de jardín romántico con luces suaves y flores desenfocadas en paleta de la invitación, profundidad y grano, sin texto',
  'cierre-rsvp': 'Cierre editorial elegante con faroles, pétalos y luz cálida en paleta de la invitación, profundidad atmosférica, sin texto'
};
const BG_PROMPT_DEFAULT = 'Fondo editorial cinematográfico con arquitectura ornamental, luz cálida, paleta de la invitación, profundidad y grano fino, sin texto';

/** Agrega a cada sección el fondo generado Nano Banana que exige el contrato. */
function decorarFondos(html) {
  return html.replace(/<section data-gemini-id="([a-z]+)-principal"[^>]*>/g, (tag, type) => {
    const key = BG_KEYS[type] || `${type}-fondo`;
    const prompt = BG_PROMPTS[key] || BG_PROMPT_DEFAULT;
    const attrs = tag.replace(/^<section\s+/, '').replace(/>$/, '');
    return `<section ${attrs} path="placeholder" memory_source="generated" memory_type="background" memory_usage="protected" data-image-key="${key}" data-image-prompt="${prompt}"><style>.fi-${type}{background-image:url('https://loremflickr.com/1920/1080/${type},elegant');}</style>`;
  });
}

/** Fixture completa y válida según el contrato (sin contar IA). */
function fixture({ confirmacion = true, omit = '', padresBoda = false } = {}) {
  const sec = [];
  if (omit !== 'portada') sec.push(`<section data-gemini-id="portada-principal">
    <h1 memory_key="portada-nombre" data-gemini-id="portada-nombre">Sofía Ramírez</h1>
    <time memory_key="portada-fecha" data-gemini-id="portada-fecha" datetime="2027-06-12T17:00:00">Sábado 12 de junio de 2027 · 5:00 p.m.</time>
    <p memory_key="portada-frase" data-gemini-id="portada-frase">Mis XV años</p>
    <p memory_key="portada-lugar" data-gemini-id="portada-lugar">Hacienda San Gabriel</p>
    ${IMG('portada', 'Retrato principal')}
  </section>`);
  if (omit !== 'padres') sec.push(`<section data-gemini-id="padres-principal">
    <div data-ch-item>
      <p memory_key="padres-rol-1" data-gemini-id="padres-rol-1">Mis papás</p>
      <p memory_key="padres-nombre-1" data-gemini-id="padres-nombre-1">Vicente Vargas</p>
      <p memory_key="padres-nombre-2" data-gemini-id="padres-nombre-2">Camila Sánchez</p>
      ${IMG('padres', 'Familia')}
    </div>
    ${padresBoda ? `<div data-ch-item><p memory_key="padres-rol-2" data-gemini-id="padres-rol-2">Familia del novio</p><p memory_key="padres-nombre-3" data-gemini-id="padres-nombre-3">Jorge Torres</p><p memory_key="padres-nombre-4" data-gemini-id="padres-nombre-4">Elena Ruiz</p></div>` : ''}
  </section>`);
  if (omit !== 'padrinos') sec.push(`<section data-gemini-id="padrinos-principal">
    <article data-ch-item><p memory_key="padrinos-rol-1" data-gemini-id="padrinos-rol-1">Velación</p><p memory_key="padrinos-nombre-1" data-gemini-id="padrinos-nombre-1">Ricardo Campos &amp; Lorena Solís</p>${IMG('padrinos')}</article>
    <article data-ch-item><p memory_key="padrinos-rol-2" data-gemini-id="padrinos-rol-2">Anillo</p><p memory_key="padrinos-nombre-2" data-gemini-id="padrinos-nombre-2">Óscar Cortés &amp; Leticia Medina</p>${IMG('padrinos')}</article>
  </section>`);
  if (omit !== 'corte') sec.push(`<section data-gemini-id="corte-principal">
    <h2 memory_key="corte-damas-titulo" data-gemini-id="corte-damas-titulo">Damas</h2>
    <ul><li data-ch-item memory_key="corte-damas-1" data-gemini-id="corte-damas-1">Patricia Torres</li><li data-ch-item memory_key="corte-damas-2" data-gemini-id="corte-damas-2">Daniela Flores</li></ul>
    <h2 memory_key="corte-chambelanes-titulo" data-gemini-id="corte-chambelanes-titulo">Chambelanes</h2>
    <ul><li data-ch-item memory_key="corte-chambelanes-1" data-gemini-id="corte-chambelanes-1">Diego Ramírez</li><li data-ch-item memory_key="corte-chambelanes-2" data-gemini-id="corte-chambelanes-2">Luis Hernández</li></ul>
  </section>`);
  if (omit !== 'countdown') sec.push(`<section data-gemini-id="countdown-principal" data-countdown-target="2027-06-12T17:00:00">
    <h2 data-gemini-id="countdown-titulo">Falta muy poco</h2>
    <div><span data-countdown-unit="days">00</span><span data-countdown-unit="hours">00</span><span data-countdown-unit="minutes">00</span><span data-countdown-unit="seconds">00</span></div>
    <time memory_key="countdown-fecha" data-gemini-id="countdown-fecha" datetime="2027-06-12T17:00:00">Sábado 12 de junio de 2027 · 5:00 p.m.</time>
  </section>`);
  if (omit !== 'ubicacion') sec.push(`<section data-gemini-id="ubicacion-principal">
    <h2 data-gemini-id="ubicacion-titulo">Ubicación</h2>
    <p memory_key="ubicacion-tipo" data-gemini-id="ubicacion-tipo">Misa de acción de gracias</p>
    <p memory_key="ubicacion-nombre" data-gemini-id="ubicacion-nombre">Parroquia del Sagrado Corazón</p>
    <p memory_key="ubicacion-direccion" data-gemini-id="ubicacion-direccion">Av. de los Jardines 245, Colonia Las Flores, Ciudad de México</p>
    <time memory_key="ubicacion-hora" data-gemini-id="ubicacion-hora" datetime="2027-06-12T17:00:00">5:00 p.m.</time>
    <iframe src="https://www.google.com/maps?q=Parroquia%20del%20Sagrado%20Coraz%C3%B3n&output=embed" title="Mapa" loading="lazy"></iframe>
    <a href="https://www.google.com/maps/search/?api=1&query=Parroquia%20del%20Sagrado%20Coraz%C3%B3n" target="_blank" rel="noopener">Cómo llegar</a>
  </section>`);
  if (omit !== 'itinerario') sec.push(`<section data-gemini-id="itinerario-principal">
    <h2 data-gemini-id="itinerario-titulo">Itinerario</h2>
    <ol>
      <li data-ch-item><time memory_key="itinerario-hora-1" data-gemini-id="itinerario-hora-1" datetime="2027-06-12T17:00:00">17:00</time><p memory_key="itinerario-evento-1" data-gemini-id="itinerario-evento-1">Misa de acción de gracias</p><p memory_key="itinerario-desc-1" data-gemini-id="itinerario-desc-1">Acompáñanos en este momento especial</p></li>
      <li data-ch-item><time memory_key="itinerario-hora-2" data-gemini-id="itinerario-hora-2" datetime="2027-06-12T18:30:00">18:30</time><p memory_key="itinerario-evento-2" data-gemini-id="itinerario-evento-2">Recepción</p><p memory_key="itinerario-desc-2" data-gemini-id="itinerario-desc-2">Coctel de bienvenida en el jardín</p></li>
      <li data-ch-item><time memory_key="itinerario-hora-3" data-gemini-id="itinerario-hora-3" datetime="2027-06-12T20:00:00">20:00</time><p memory_key="itinerario-evento-3" data-gemini-id="itinerario-evento-3">Cena</p><p memory_key="itinerario-desc-3" data-gemini-id="itinerario-desc-3">Cena de gala y brindis</p></li>
      <li data-ch-item><time memory_key="itinerario-hora-4" data-gemini-id="itinerario-hora-4" datetime="2027-06-12T21:30:00">21:30</time><p memory_key="itinerario-evento-4" data-gemini-id="itinerario-evento-4">Baile</p><p memory_key="itinerario-desc-4" data-gemini-id="itinerario-desc-4">¡A celebrar toda la noche!</p></li>
    </ol>
  </section>`);
  if (omit !== 'vestimenta') sec.push(`<section data-gemini-id="vestimenta-principal">
    <h2 data-gemini-id="vestimenta-titulo">Código de vestimenta</h2>
    <p memory_key="vestimenta-codigo" data-gemini-id="vestimenta-codigo">Etiqueta / Black tie</p>
    <p memory_key="vestimenta-texto" data-gemini-id="vestimenta-texto">Te sugerimos vestimenta formal.</p>
    <div class="palette-swatches" role="group" aria-label="Paleta sugerida"><button type="button" class="palette-swatch" style="background:#8e6e60" aria-label="Color 1"></button><button type="button" class="palette-swatch" style="background:#d7a49a" aria-label="Color 2"></button><button type="button" class="palette-swatch" style="background:#e7b3bd" aria-label="Color 3"></button><button type="button" class="palette-swatch" style="background:#f1d98a" aria-label="Color 4"></button></div>
  </section>`);
  if (omit !== 'galeria') sec.push(`<section data-gemini-id="galeria-principal">
    <h2 data-gemini-id="galeria-titulo">Nuestros recuerdos</h2>
    <div>${IMG('galeria', 'Recuerdo 1')}${IMG('galeria', 'Recuerdo 2')}${IMG('galeria', 'Recuerdo 3')}${IMG('galeria', 'Recuerdo 4')}</div>
  </section>`);
  if (omit !== 'regalos') sec.push(`<section data-gemini-id="regalos-principal">
    <h2 data-gemini-id="regalos-titulo">Mesa de regalos</h2>
    <article data-ch-item><p memory_key="regalos-nombre-1" data-gemini-id="regalos-nombre-1">Mesa de regalos</p><p memory_key="regalos-detalle-1" data-gemini-id="regalos-detalle-1">Liverpool · Evento 12345678</p><a href="https://mesaderegalos.liverpool.com.mx/" target="_blank" rel="noopener">Ver lista de regalos</a></article>
    <article data-ch-item><p memory_key="regalos-nombre-2" data-gemini-id="regalos-nombre-2">Lluvia de sobres</p><p memory_key="regalos-detalle-2" data-gemini-id="regalos-detalle-2">Sobres en la recepción</p></article>
  </section>`);
  if (confirmacion && omit !== 'confirmacion') sec.push(`<section data-gemini-id="confirmacion-principal">
    <h2 data-gemini-id="confirmacion-titulo">Confirmación de asistencia</h2>
    <p memory_key="confirmacion-texto" data-gemini-id="confirmacion-texto">Si estás invitado, recibirás un mensaje con un enlace personal para confirmar tu asistencia.</p>
    <p memory_key="confirmacion-fecha-limite" data-gemini-id="confirmacion-fecha-limite">Confirma antes del 28 de mayo de 2027</p>
  </section>`);
  return decorarFondos(`<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Invitación · Sofía Ramírez</title><style>:root{--primary-color:#7a3b4d;--secondary-color:#d9a5b3;--accent-color:#d8b36a;--bg-color:#fbf6f2;--surface-color:#f3e7e9;--text-color:#2b1c21;--font-base:'Lora',serif;--font-heading:'Playfair Display',serif} body{margin:0;font-family:var(--font-base)} section{padding:2rem}</style></head><body>${sec.join('\n')}</body></html>`);
}

function sectionTypes(html) {
  const { document } = parseHTML(html);
  return Array.from(document.querySelectorAll('section[data-gemini-id]')).map((s) => (s.getAttribute('data-gemini-id') || '').split('-')[0]);
}

console.log('\n1. Contrato, demo y validación');
const demo = buildDemoData({ eventType: 'XV Años', seed: 'prueba-1', editorConfig: {} });
check(demo.festejado && !/Nombre Apellido/i.test(JSON.stringify(demo)), 'demo con nombres realistas');
check(modulesForGeneration({ hasRsvp: true }).includes('confirmacion') && !modulesForGeneration({ hasRsvp: false }).includes('confirmacion'), 'confirmación solo con RSVP');
check(moduleHasUserData('portada', {}) === true && moduleHasUserData('padres', { padres: [] }) === false && moduleHasUserData('galeria', {}) === true, 'revelado progresivo por grupo de datos');
const valida = fixture();
const v1 = validateInvitationHtml(valida, { eventType: 'XV Años', hasRsvp: true });
check(v1.ok, 'fixture válida pasa el validador', v1.errors.join(' | '));
const sinRegalos = fixture({ omit: 'regalos' });
const v2 = validateInvitationHtml(sinRegalos, { eventType: 'XV Años', hasRsvp: true });
check(!v2.ok && v2.missingModules.includes('regalos'), 'detecta módulo faltante (regalos)');
const conNombreEjemplo = valida.replace('Sofía Ramírez', 'Nombre Apellido');
check(!validateInvitationHtml(conNombreEjemplo, { eventType: 'XV Años', hasRsvp: true }).ok, 'rechaza "Nombre Apellido"');
const conForm = valida.replace('Confirmación de asistencia</h2>', 'Confirmación de asistencia</h2><form><input name="x"></form>');
check(!validateInvitationHtml(conForm, { eventType: 'XV Años', hasRsvp: true }).ok, 'rechaza <form> en confirmación');
check(!validateInvitationHtml(valida.replace('</body>', '<input name="x"></body>'), { eventType: 'XV Años', hasRsvp: true }).ok, 'rechaza campos de formulario sueltos');
const dosGlobales = valida.replace('</body>', '<script>const helper = 1;</script><script>const helper = 2;</script></body>');
check(!validateInvitationHtml(dosGlobales, { eventType: 'XV Años', hasRsvp: true }).ok, 'rechaza scripts con declaraciones globales repetidas entre secciones');
const sinRsvp = fixture({ confirmacion: false });
const v3 = validateInvitationHtml(sinRsvp, { eventType: 'XV Años', hasRsvp: false });
check(v3.ok, 'fixture sin confirmación es válida cuando el plan no tiene RSVP', v3.errors.join(' | '));
const conConfSinPlan = fixture({ confirmacion: true });
check(!validateInvitationHtml(conConfSinPlan, { eventType: 'XV Años', hasRsvp: false }).ok, 'rechaza confirmación si el plan no tiene RSVP');
const textoRsvpSinPlan = sinRsvp.replace('</body>', '<p>Por favor confirma tu asistencia</p></body>');
check(!validateInvitationHtml(textoRsvpSinPlan, { eventType: 'XV Años', hasRsvp: false }).ok, 'rechaza texto de RSVP suelto si el plan no incluye RSVP');
const sinFondo = valida.replace('memory_source="generated"', 'memory_source="library"');
check(!validateInvitationHtml(sinFondo, { eventType: 'XV Años', hasRsvp: true }).ok, 'exige fondo generado Nano Banana en cada sección');
const sinMarcadorCss = valida.replace(/<style>\.fi-portada\{[^<]*<\/style>/, '<style>.fi-portada{color:red}</style>');
check(!validateInvitationHtml(sinMarcadorCss, { eventType: 'XV Años', hasRsvp: true }).ok, 'exige marcador loremflickr de fondo en el primer <style> de la sección');
const unSoloFondo = valida.replace(/data-image-key="[^"]+"/g, 'data-image-key="unico"');
const vUnico = validateInvitationHtml(unSoloFondo, { eventType: 'XV Años', hasRsvp: true });
check(!vUnico.ok && vUnico.errors.some((e) => /al menos 3/.test(e)), 'exige al menos 3 imágenes generadas distintas (data-image-key)', vUnico.errors.join(' | '));

console.log('\n2. Normalización (countdown, metadata, IDs, RSVP)');
const crudo = fixture().replace(/<script[\s\S]*?<\/script>/g, '').replace(/data-countdown-unit="seconds"/, 'data-countdown-unit-removed="seconds"');
const norm = normalizeGeneratedHtml(crudo, { editorConfig: { eventType: 'XV Años', theme: 'Elegante' }, demo, art: buildArtDirection({ eventType: 'XV Años', brief: 'elegante' }), hasRsvp: true });
check(/data-im-countdown-script/.test(norm) && /data-countdown-unit="seconds"/.test(norm), 'repara countdown (script y unidad faltante)');
check(/invitation-editor-metadata/.test(norm) && /"generatedBy":"from-scratch"/.test(norm), 'inyecta metadata del editor');
const nSin = normalizeGeneratedHtml(fixture({ confirmacion: true }), { editorConfig: {}, demo, art: null, hasRsvp: false });
check(!sectionTypes(nSin).includes('confirmacion'), 'quita confirmación si el plan no tiene RSVP');
check(validateInvitationHtml(nSin, { eventType: 'XV Años', hasRsvp: false }).ok, 'HTML normalizado sin RSVP sigue siendo válido');

// La normalización también rescata fondos generados que el modelo omitió:
// así el validador no rompe la generación y Nano Banana siempre recibe fondos.
const artTorre = buildArtDirection({ eventType: 'XV Años', brief: 'Torre Eiffel en París', colors: {} });
const sinFondos = valida
  .replace(/ path="placeholder" memory_source="generated" memory_type="background" memory_usage="protected" data-image-key="[^"]*" data-image-prompt="[^"]*"/g, '')
  .replace(/<style>\.fi-[a-z]+\{[^<]*\}<\/style>/g, '');
check(!validateInvitationHtml(sinFondos, { eventType: 'XV Años', hasRsvp: true }).ok, 'HTML sin fondos generados se rechaza si no se normaliza');
const normFondos = normalizeGeneratedHtml(sinFondos, { editorConfig: { eventType: 'XV Años' }, demo, art: artTorre, hasRsvp: true });
const vNormFondos = validateInvitationHtml(normFondos, { eventType: 'XV Años', hasRsvp: true });
check(vNormFondos.ok, 'la normalización completa los fondos generados faltantes en todas las secciones', vNormFondos.errors.join(' | '));
check(/data-image-key="portada-hero"/.test(normFondos) && /data-image-prompt="[^"]*Torre Eiffel/.test(normFondos), 'los prompts de fondo recuperados usan la estructura firma del brief');
check((normFondos.match(/url\('https:\/\/loremflickr\.com\/1920/g) || []).length >= 10, 'cada sección recupera su marcador CSS de fondo generado');

console.log('\n3. Llenado progresivo sin rack');
const vacio = { padre: '', madre: '' };
const previewVacio = fillProvidedHtml({ html: valida, eventType: 'Quinceañera', data: {}, preferences: {}, hasRsvp: true, fromScratch: true, preview: true });
const { document: dv } = parseHTML(previewVacio.html);
const pendientesVacio = Array.from(dv.querySelectorAll('section[data-im-pending="true"]')).map((s) => (s.getAttribute('data-gemini-id') || '').split('-')[0]);
check(pendientesVacio.includes('padres') && pendientesVacio.includes('padrinos') && pendientesVacio.includes('corte') && !pendientesVacio.includes('portada'), 'portada visible; secciones sin datos ocultas (pendientes)', pendientesVacio.join(','));
check(previewVacio.report.agregadas.length === 0 && previewVacio.report.modules.every((m) => !m.borrowedFrom), 'no consulta ni agrega módulos del rack');

const parcial = {
  nombre: 'Ana López',
  fecha: '2027-08-15',
  hora: '18:00',
  padres: [{ nombre: 'Roberto López', rol: 'Papá' }, { nombre: 'María Pérez', rol: 'Mamá' }],
  padrinos: [{ rol: 'Velación', nombres: 'Carlos Ruiz & Sofía Díaz' }],
  damas: [{ nombre: 'Laura Gómez' }],
  chambelanes: [{ nombre: 'Pedro Núñez' }],
  codigo_vestimenta: 'Formal',
  ubicaciones: [{ tipo: 'Recepción', lugar: 'Salón Real', direccion: 'Calle 5 #100', hora: '19:00' }],
  itinerario: [{ hora: '18:00', actividad: 'Ceremonia', descripcion: 'Inicio' }],
  regalos: [{ tipo: 'Transferencia', detalle: 'Cuenta 1234' }]
};
const previewParcial = fillProvidedHtml({ html: valida, eventType: 'Quinceañera', data: parcial, preferences: {}, hasRsvp: true, fromScratch: true, preview: true });
const { document: dp } = parseHTML(previewParcial.html);
const pendientesParcial = Array.from(dp.querySelectorAll('section[data-im-pending="true"]')).map((s) => (s.getAttribute('data-gemini-id') || '').split('-')[0]);
check(!pendientesParcial.includes('padres') && !pendientesParcial.includes('padrinos') && !pendientesParcial.includes('corte'), 'al llenar datos las secciones se revelan', pendientesParcial.join(','));
check(dp.querySelector('[data-gemini-id="portada-nombre"]')?.textContent.includes('Ana López'), 'portada muestra el nombre capturado');
check(dp.querySelector('[data-gemini-id="padres-nombre-1"]')?.textContent.includes('Roberto López'), 'padres se llenan');
check(dp.querySelector('[data-gemini-id="padrinos-nombre-1"]')?.textContent.includes('Carlos Ruiz'), 'padrinos se llenan');
check(dp.querySelector('[data-gemini-id="corte-damas-1"]')?.textContent.includes('Laura Gómez'), 'corte se llena');
const finalHtml = fillProvidedHtml({ html: valida, eventType: 'Quinceañera', data: parcial, preferences: {}, hasRsvp: true, fromScratch: true, preview: false }).html;
const { document: df } = parseHTML(finalHtml);
check(!finalHtml.includes('data-im-pending="true"'), 'al finalizar no queda ninguna sección oculta');
const tiposFinal = sectionTypes(finalHtml);
for (const t of ['portada', 'padres', 'padrinos', 'corte', 'countdown', 'ubicacion', 'itinerario', 'vestimenta', 'galeria', 'regalos', 'confirmacion']) {
  check(tiposFinal.includes(t), `el final contiene el módulo ${t}`);
}
check(df.querySelector('[data-gemini-id="padres-nombre-1"]')?.textContent.includes('Roberto López'), 'el final conserva los datos aplicados');

console.log('\n3b. Llenado: ubicaciones múltiples, countdown, itinerario, boda y paleta');
const conDos = { ...parcial, fecha: '2027-08-15', hora: '18:00', ubicaciones: [{ tipo: 'Ceremonia', lugar: 'Parroquia San José', direccion: 'Av. Juárez 10', hora: '18:00' }, { tipo: 'Recepción', lugar: 'Salón Real', direccion: 'Calle 5 #100', hora: '19:30' }] };
const rDos = fillProvidedHtml({ html: valida, eventType: 'Quinceañera', data: conDos, preferences: { vestimentaPaleta: ['#111111', '#222222', '#333333'] }, hasRsvp: true, fromScratch: true, preview: false });
const { document: dDos } = parseHTML(rDos.html);
const ubis = dDos.querySelectorAll('section[data-gemini-id^="ubicacion"]');
check(ubis.length === 2, 'dos ubicaciones generan dos secciones', `encontradas=${ubis.length}`);
check([...ubis].some((u) => u.textContent.includes('Salón Real')) && [...ubis].some((u) => u.textContent.includes('Parroquia San José')), 'ambas ubicaciones se llenan');
const cdFinal = dDos.querySelector('section[data-gemini-id^="countdown"]');
check(cdFinal?.getAttribute('data-countdown-target') === '2027-08-15T18:00:00', 'countdown actualiza la fecha del evento', cdFinal?.getAttribute('data-countdown-target'));
const itinFinal = dDos.querySelector('section[data-gemini-id^="itinerario"]');
check(itinFinal?.textContent.includes('Ceremonia') && itinFinal?.textContent.includes('Inicio'), 'itinerario se llena', itinFinal?.textContent.slice(0, 80));
const vest = dDos.querySelector('section[data-gemini-id^="vestimenta"]');
check(vest?.getAttribute('data-vestimenta-paleta') === '#111111,#222222,#333333', 'paleta de vestimenta queda aplicada en la sección', vest?.getAttribute('data-vestimenta-paleta'));

const bodaHtml = fixture({ padresBoda: true });
const datosBoda = { persona1: 'Ana Gómez', persona2: 'Luis Pérez', fecha: '2027-09-20', hora: '17:00', padres: [{ nombre: 'Jorge Gómez', rol: 'Padre', lado: 'p1' }, { nombre: 'Elena Ruiz', rol: 'Madre', lado: 'p1' }, { nombre: 'Pedro Pérez', rol: 'Padre', lado: 'p2' }, { nombre: 'Rosa Díaz', rol: 'Madre', lado: 'p2' }] };
const rBoda = fillProvidedHtml({ html: bodaHtml, eventType: 'Boda', data: datosBoda, preferences: {}, hasRsvp: true, fromScratch: true, preview: false });
const { document: dBoda } = parseHTML(rBoda.html);
check(dBoda.querySelector('[data-gemini-id="portada-nombre"]')?.textContent.includes('Ana Gómez'), 'boda: portada con nombres');
check(rBoda.html.includes('Jorge Gómez') && rBoda.html.includes('Rosa Díaz'), 'boda: las dos familias de padres se llenan');

console.log('\n4. Llenado sin rack cuando falta una sección');
const incompleta = fixture({ omit: 'regalos' });
const rIncompleta = fillProvidedHtml({ html: incompleta, eventType: 'Quinceañera', data: { ...parcial }, preferences: {}, hasRsvp: true, fromScratch: true, preview: false });
check(rIncompleta.report.agregadas.length === 0 && !sectionTypes(rIncompleta.html).includes('regalos'), 'no inyecta módulos del rack para tapar una sección faltante');

console.log('\n5. Dirección de arte');
const a1 = buildArtDirection({ eventType: 'XV Años', brief: 'elegante floral', colors: { primary: '#123456', secondary: '#abcdef' } });
const a2 = buildArtDirection({ eventType: 'XV Años', brief: 'elegante floral', colors: {} });
check(a1.paleta.primary === '#123456' && a1.paleta.secondary === '#abcdef', 'respeta los colores del cliente');
check(a1.semilla !== a2.semilla, 'cada generación tiene semilla distinta');
const aEiffel = buildArtDirection({ eventType: 'XV Años', brief: 'Quiero una invitación inspirada en la Torre Eiffel en París', colors: {} });
check(aEiffel.motivo_detectado === 'Torre Eiffel / París' && /Torre Eiffel/.test(aEiffel.estructura_firma) && /Torre Eiffel/.test(aEiffel.prompt_visual_base), 'detecta el motivo del brief y lo convierte en estructura firma + prompt visual', JSON.stringify({ motivo: aEiffel.motivo_detectado, firma: aEiffel.estructura_firma }));

console.log('\n6. Visión, Helium y fallback (Gemini simulado)');
const fetchReal = globalThis.fetch;
let capturados = [];
function mockGemini(handler) {
  globalThis.fetch = async (url, opts = {}) => {
    const m = /models\/([^:]+):(?:streamGenerateContent|generateContent)/.exec(String(url));
    if (!m) return fetchReal(url, opts);
    const body = JSON.parse(opts.body);
    capturados.push({ model: m[1], body, prompt: body.contents?.[0]?.parts?.[0]?.text || '' });
    return handler(m[1], body, capturados.length);
  };
}
const respuestaGemini = (text, finishReason = 'STOP') => new Response(JSON.stringify({
  candidates: [{ content: { parts: [{ text }] }, finishReason }], usageMetadata: { totalTokenCount: 10 }
}), { status: 200, headers: { 'Content-Type': 'application/json' } });

// 6a. Visión + generación con Helium
capturados = [];
mockGemini((model, body, n) => {
  const prompt = body.contents[0].parts[0].text;
  if (prompt.includes('director de arte de invitaciones digitales')) {
    assert(body.contents[0].parts.some((p) => p.inline_data), 'la imagen viaja a visión');
    return respuestaGemini(JSON.stringify({ paleta: ['#112233', '#ddaacc'], tipografia: { titulos: 'serif', cuerpo: 'sans' }, layout: 'editorial', motivos: ['flores'], mood: 'bruma romántica', formalidad: 'formal', iluminacion: 'cálida', elementos_destacados: ['marco'], evitar: ['copiar texto'] }));
  }
  return respuestaGemini(fixture());
});
const gen = await generateInvitationFromScratch({
  prompt: 'Invitación elegante con flores',
  editorConfig: { eventType: 'XV Años', theme: '', primaryColor: '#7a3b4d', secondaryColor: '#d9a5b3', vestimentaPaleta: ['#112233', '#445566'] },
  attachments: [{ type: 'image', content: 'data:image/jpeg;base64,' + 'A'.repeat(100), mimeType: 'image/jpeg' }],
  config: { html_google_api_key: 'llave-prueba', html_google_model: 'gemini-helium', image_provider: 'loremflickr' },
  hasRsvp: true
});
check(capturados.length >= 2, 'se llamó a visión y a generación', String(capturados.length));
check(capturados[0].model === 'gemini-helium' && capturados[0].prompt.includes('director de arte'), 'visión usa Helium y analiza la imagen');
check(capturados[1].prompt.includes('bruma romántica') && capturados[1].prompt.includes('CONCEPT IMAGE'), 'la guía de visión entra al prompt de generación');
check(capturados[1].body.contents[0].parts[0].text.includes('#112233'), 'la paleta del cliente entra al prompt');
check(gen.meta.model === 'gemini-helium' && validateInvitationHtml(gen.html, { eventType: 'XV Años', hasRsvp: true }).ok, 'generación con Helium devuelve HTML válido');

// 6a-bis. Resolución de imágenes con la biblioteca local (image_provider=gemini):
// el DOM reserializado debe conservar doctype, metadata y contrato.
mockGemini(() => respuestaGemini(fixture()));
const genLocal = await generateInvitationFromScratch({
  prompt: 'XV con fotos locales',
  editorConfig: { eventType: 'XV Años', theme: '' },
  config: { html_google_api_key: 'llave-prueba', html_google_model: 'gemini-helium', image_provider: 'gemini' },
  hasRsvp: true
});
check(/^<!DOCTYPE html>/i.test(genLocal.html) && /<!--\s*INVITATION_DATA:/.test(genLocal.html), 'tras resolver imágenes locales conserva doctype y metadata INVITATION_DATA');
check(/src="\/img\/xv-años\//.test(genLocal.html), 'las fotos library se resuelven a la biblioteca local del evento');
check(validateInvitationHtml(genLocal.html, { eventType: 'XV Años', hasRsvp: true }).ok, 'el HTML con fotos locales sigue siendo válido', validateInvitationHtml(genLocal.html, { eventType: 'XV Años', hasRsvp: true }).errors.join(' | '));

// 6b. Fallback de modelo (404 del configurado → siguiente de la cadena)
capturados = [];
let llamada = 0;
globalThis.fetch = async (url, opts = {}) => {
  const m = /models\/([^:]+):(?:streamGenerateContent|generateContent)/.exec(String(url));
  if (!m) return fetchReal(url, opts);
  llamada++;
  capturados.push(m[1]);
  if (m[1] === 'gemini-helium') return new Response(JSON.stringify({ error: { message: 'models/gemini-helium is not found' } }), { status: 404, headers: { 'Content-Type': 'application/json' } });
  return respuestaGemini(fixture());
};
const genFallback = await generateInvitationFromScratch({
  prompt: 'boda elegante',
  editorConfig: { eventType: 'Boda', theme: '' },
  config: { html_google_api_key: 'llave-prueba', html_google_model: 'gemini-helium', image_provider: 'loremflickr' },
  hasRsvp: true
});
check(capturados.includes('gemini-helium') && llamada >= 2 && genFallback.meta.model !== 'gemini-helium', 'si Helium no está disponible usa el siguiente modelo', JSON.stringify(capturados));

// 6c. Reparación dirigida de módulo faltante (dos intentos completos sin regalos + sección)
capturados = [];
let nLlam = 0;
mockGemini((model, body, n) => {
  nLlam++;
  if (n <= 2) return respuestaGemini(fixture({ omit: 'regalos' }));
  return respuestaGemini(`<style>.regalos-reparado-antes{outline:0}</style><section data-gemini-id="regalos-principal" path="placeholder" memory_source="generated" memory_type="background" memory_usage="protected" data-image-key="detalles-vestimenta" data-image-prompt="${BG_PROMPTS['detalles-vestimenta']}"><style>.regalos-reparado{color:red;background-image:url('https://loremflickr.com/1920/1080/regalos')}</style><h2 data-gemini-id="regalos-titulo">Mesa de regalos</h2><article data-ch-item><p memory_key="regalos-nombre-1" data-gemini-id="regalos-nombre-1">Mesa de regalos</p><p memory_key="regalos-detalle-1" data-gemini-id="regalos-detalle-1">Liverpool · Evento 12345678</p></article><article data-ch-item><p memory_key="regalos-nombre-2" data-gemini-id="regalos-nombre-2">Lluvia de sobres</p><p memory_key="regalos-detalle-2" data-gemini-id="regalos-detalle-2">Sobres en la recepción</p></article></section>`);
});
const genRep = await generateInvitationFromScratch({
  prompt: 'XV elegante',
  editorConfig: { eventType: 'XV Años', theme: '' },
  config: { html_google_api_key: 'llave-prueba', html_google_model: 'gemini-helium', image_provider: 'loremflickr' },
  hasRsvp: true
});
check(nLlam === 4 && validateInvitationHtml(genRep.html, { eventType: 'XV Años', hasRsvp: true }).ok && sectionTypes(genRep.html).includes('regalos'), 'repara el módulo faltante y entrega la invitación válida', `llamadas=${nLlam}`);
check(genRep.html.includes('.regalos-reparado'), 'conserva el <style> que devuelve la reparación antes de la sección');

// 6e. Crítica de diseño + refinamiento (segunda pasada de calidad)
let nCrit = 0;
let refinadoLlamado = false;
globalThis.fetch = async (url, opts = {}) => {
  const m = /models\/([^:]+):(?:streamGenerateContent|generateContent)/.exec(String(url));
  if (!m) return fetchReal(url, opts);
  nCrit++;
  const body = JSON.parse(opts.body);
  const prompt = body.contents?.[0]?.parts?.[0]?.text || '';
  if (prompt.includes('CRÍTICA DE DISEÑO (DIRECTOR DE ARTE)')) {
    return respuestaGemini(JSON.stringify({
      puntuacion: 62,
      fortalezas: ['buena paleta'],
      debilidades: ['faltan estructuras emblemáticas'],
      mejoras: ['Construye una Torre Eiffel en SVG multicapa', 'Agrega 5 ornamentos por sección'],
      estructura_firma_sugerida: 'Torre Eiffel calada en SVG con halo dorado'
    }));
  }
  if (prompt.includes('FASE DE REFINAMIENTO')) {
    refinadoLlamado = true;
    return respuestaGemini(fixture().replace('</body>', '<div data-refinado="true" aria-hidden="true"></div></body>'));
  }
  return respuestaGemini(fixture());
};
const genRef = await generateInvitationFromScratch({
  prompt: 'XV inspirada en la Torre Eiffel en París',
  editorConfig: { eventType: 'XV Años', theme: '' },
  config: { html_google_api_key: 'llave-prueba', html_google_model: 'gemini-helium', image_provider: 'loremflickr' },
  hasRsvp: true
});
check(refinadoLlamado && nCrit >= 3 && genRef.meta.refined === true && genRef.meta.criticScore === 62, 'la crítica del director de arte dispara una pasada de refinamiento', `llamadas=${nCrit}, refined=${genRef.meta.refined}, score=${genRef.meta.criticScore}`);
check(/data-refinado="true"/.test(genRef.html) && validateInvitationHtml(genRef.html, { eventType: 'XV Años', hasRsvp: true }).ok, 'adopta el refinamiento cuando sigue siendo válido');
check(genRef.meta.artDirection.motivo_detectado === 'Torre Eiffel / París' && genRef.meta.artDirection.estructura_firma.includes('Torre Eiffel'), 'la dirección de arte convierte el motivo del brief en estructura firma');

// 6e-bis. Si el refinamiento rompe el contrato, se descarta y se conserva el HTML válido.
globalThis.fetch = async (url, opts = {}) => {
  const m = /models\/([^:]+):(?:streamGenerateContent|generateContent)/.exec(String(url));
  if (!m) return fetchReal(url, opts);
  const body = JSON.parse(opts.body);
  const prompt = body.contents?.[0]?.parts?.[0]?.text || '';
  if (prompt.includes('CRÍTICA DE DISEÑO (DIRECTOR DE ARTE)')) {
    return respuestaGemini(JSON.stringify({ puntuacion: 50, mejoras: ['Mejora la estructura'], estructura_firma_sugerida: 'Arco monumental' }));
  }
  if (prompt.includes('FASE DE REFINAMIENTO')) return respuestaGemini(fixture({ omit: 'regalos' }));
  return respuestaGemini(fixture());
};
const genRefBad = await generateInvitationFromScratch({
  prompt: 'XV con refinamiento defectuoso',
  editorConfig: { eventType: 'XV Años', theme: '' },
  config: { html_google_api_key: 'llave-prueba', html_google_model: 'gemini-helium', image_provider: 'loremflickr' },
  hasRsvp: true
});
check(genRefBad.meta.refined === false && sectionTypes(genRefBad.html).includes('regalos') && validateInvitationHtml(genRefBad.html, { eventType: 'XV Años', hasRsvp: true }).ok, 'descarta un refinamiento inválido y conserva la versión validada');

// 6f. Nano Banana: imágenes generadas con prompt dirigido, compartidas por clave y sin duplicar base64.
{
  let imgCalls = 0;
  const promptsImg = [];
  const pngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  globalThis.fetch = async (url, opts = {}) => {
    const m = /models\/([^:]+):(?:streamGenerateContent|generateContent)/.exec(String(url));
    if (!m) return fetchReal(url, opts);
    const body = JSON.parse(opts.body);
    const prompt = body.contents?.[0]?.parts?.[0]?.text || '';
    if (m[1] === 'gemini-nano-banana-3') {
      imgCalls++;
      promptsImg.push(prompt);
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ inlineData: { data: pngB64, mimeType: 'image/png' } }] }, finishReason: 'STOP' }]
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return respuestaGemini(fixture());
  };
  const genImg = await generateInvitationFromScratch({
    prompt: 'XV inspirada en la Torre Eiffel',
    editorConfig: { eventType: 'XV Años', theme: '' },
    // Aunque exista un proveedor gratuito de respaldo, con API key de Google
    // los fondos generados se hacen con Nano Banana.
    config: { html_google_api_key: 'llave-prueba', html_google_model: 'gemini-helium', image_provider: 'gemini', image_api_key: 'img-key', image_model: 'gemini-nano-banana-3', free_image_provider: 'pollinations' },
    hasRsvp: true
  });
  const { document: dImg } = parseHTML(genImg.html);
  const padresStyle = dImg.querySelector('section[data-gemini-id="padres-principal"] style')?.textContent || '';
  const padrinosStyle = dImg.querySelector('section[data-gemini-id="padrinos-principal"] style')?.textContent || '';
  check(imgCalls === 6, 'Nano Banana genera una sola imagen por data-image-key compartida (6 únicas para 11 secciones)', `llamadas=${imgCalls}`);
  check(promptsImg.some((p) => p.includes('Torre Eiffel')), 'usa data-image-prompt art-directed en lugar del template genérico');
  check(genImg.html.includes('data-im-generated-images') && padresStyle.includes('var(--im-gen-orlas-ceremonia)') && padrinosStyle.includes('var(--im-gen-orlas-ceremonia)'), 'módulos que comparten clave usan la misma variable CSS de imagen generada');
  check((genImg.html.match(/--im-gen-orlas-ceremonia\s*:\s*url\(/g) || []).length === 1, 'el data URI compartido se guarda una sola vez (sin duplicar base64 por módulo)');
  check(!/url\(['"]https:\/\/loremflickr\.com\/1920/i.test(genImg.html), 'los marcadores CSS de fondo se sustituyen por las imágenes Nano Banana');
  check(/^<!DOCTYPE html>/i.test(genImg.html) && /<!--\s*INVITATION_DATA:/.test(genImg.html), 'tras Nano Banana conserva doctype y metadata INVITATION_DATA');
}

// 6f-bis. Fallback de modelo de imagen si Nano Banana 3 no está habilitado.
{
  const seen = [];
  globalThis.fetch = async (url) => {
    const m = /models\/([^:]+):(?:streamGenerateContent|generateContent)/.exec(String(url));
    seen.push(m?.[1] || '');
    if (m?.[1] === 'gemini-nano-banana-3') {
      return new Response(JSON.stringify({ error: { message: 'models/gemini-nano-banana-3 is not found' } }), { status: 404, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ inlineData: { data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB', mimeType: 'image/png' } }] }, finishReason: 'STOP' }]
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const imgFallback = await generateImageWithNanoBanana('fondo editorial sin texto', 'img-key', 'gemini-nano-banana-3');
  check(imgFallback.success && imgFallback.model === 'gemini-nano-banana-2.1' && seen[0] === 'gemini-nano-banana-3', 'Nano Banana hace fallback al siguiente modelo de imagen si el configurado no está disponible', JSON.stringify(seen));
}

// 6f-ter. Respuesta real en streaming SSE (varios chunks `data: {...}`): el HTML
// debe ensamblarse completo sin abortar por tiempo.
{
  const base = fixture();
  const cut1 = Math.floor(base.length / 3);
  const cut2 = Math.floor((base.length * 2) / 3);
  const chunks = [base.slice(0, cut1), base.slice(cut1, cut2), base.slice(cut2)];
  let sawStream = false;
  globalThis.fetch = async (url, opts = {}) => {
    const m = /models\/([^:]+):(?:streamGenerateContent|generateContent)/.exec(String(url));
    if (!m) return fetchReal(url, opts);
    const body = JSON.parse(opts.body);
    const prompt = body.contents?.[0]?.parts?.[0]?.text || '';
    if (prompt.includes('CRÍTICA DE DISEÑO (DIRECTOR DE ARTE)')) return respuestaGemini(base);
    if (String(url).includes(':streamGenerateContent')) {
      sawStream = true;
      const sse = chunks
        .map((text) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\n\n`)
        .join('') + 'data: [DONE]\n\n';
      return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
    return respuestaGemini(base);
  };
  const genStream = await generateInvitationFromScratch({
    prompt: 'XV con streaming SSE',
    editorConfig: { eventType: 'XV Años', theme: '' },
    config: { html_google_api_key: 'llave-prueba', html_google_model: 'gemini-helium', image_provider: 'loremflickr' },
    hasRsvp: true
  });
  check(sawStream && genStream.html.includes('Sofía Ramírez') && validateInvitationHtml(genStream.html, { eventType: 'XV Años', hasRsvp: true }).ok, 'ensambla correctamente una respuesta Gemini en streaming SSE');
}

// 6d. Modelo fuera de la cadena: error claro y sin HTML inválido
capturados = [];
globalThis.fetch = async (url, opts = {}) => new Response(JSON.stringify({ error: { message: 'API key not valid' } }), { status: 400, headers: { 'Content-Type': 'application/json' } });
let errorGeneracion = '';
try {
  await generateInvitationFromScratch({ prompt: 'x', editorConfig: { eventType: 'XV Años' }, config: { html_google_api_key: 'mala', html_google_model: 'gemini-helium', image_provider: 'loremflickr' }, hasRsvp: true });
} catch (e) { errorGeneracion = e.message; }
check(/API key not valid/i.test(errorGeneracion), 'propaga el error real de la API (la ruta restaura el crédito)', errorGeneracion);

globalThis.fetch = fetchReal;

console.log('\n7. Compatibilidad con <main>, editor, historial y SEO');
const envuelta = valida.replace('<body>', '<body><main class="inv">').replace('</body>', '</main></body>');
const prevEnv = fillProvidedHtml({ html: envuelta, eventType: 'Quinceañera', data: parcial, preferences: {}, hasRsvp: true, fromScratch: true, preview: true });
const { document: dEnv } = parseHTML(prevEnv.html);
check(!!dEnv.querySelector('main.inv') && dEnv.querySelector('section[data-gemini-id="padres-principal"]')?.parentElement?.tagName === 'MAIN', 'el llenado conserva el <main> que envuelve los módulos');
check(dEnv.querySelector('[data-gemini-id="padres-nombre-1"]')?.textContent.includes('Roberto López'), 'el llenado dentro de <main> aplica los datos');
const vacioEnv = fillProvidedHtml({ html: envuelta, eventType: 'Quinceañera', data: {}, preferences: {}, hasRsvp: true, fromScratch: true, preview: true });
check(/data-im-pending-style/.test(vacioEnv.html) && /data-im-pending="true"/.test(vacioEnv.html), 'la vista previa dentro de <main> también oculta secciones pendientes');
const finalEnv = fillProvidedHtml({ html: envuelta, eventType: 'Quinceañera', data: parcial, preferences: {}, hasRsvp: true, fromScratch: true, preview: false });
const { document: dFinalEnv } = parseHTML(finalEnv.html);
const tiposEnv = sectionTypes(finalEnv.html);
check(['portada', 'padres', 'padrinos', 'corte', 'countdown', 'ubicacion', 'itinerario', 'vestimenta', 'galeria', 'regalos', 'confirmacion'].every((t) => tiposEnv.includes(t)), 'el HTML llenado desde <main> conserva todos los módulos', tiposEnv.join(','));
const idsEnv = Array.from(dFinalEnv.querySelectorAll('[data-gemini-id]')).map((el) => el.getAttribute('data-gemini-id'));
check(idsEnv.length > 0 && new Set(idsEnv).size === idsEnv.length, 'el HTML llenado desde <main> no repite identificadores del editor');
const perfil = extraerPerfilDiseno(finalEnv.html, { filename: 'prueba.html', title: 'Invitación · Ana López', event_type: 'XV años', slug: 'xv-anos/ana-lopez' });
const tiposPerfil = perfil.sections_actual.map((s) => s.key);
check(perfil.event.key === 'xv-anos', 'el perfil de SEO reconoce el evento desde la invitación generada', perfil.event.key);
check(['portada', 'padres', 'corte', 'countdown', 'ubicacion', 'itinerario', 'vestimenta', 'galeria', 'regalos'].every((k) => tiposPerfil.includes(k)), 'el perfil de SEO lee todas las secciones del contrato', tiposPerfil.join(','));
check(perfil.colors.main.length >= 1, 'el perfil de SEO lee los colores reales del CSS', JSON.stringify(perfil.colors.main));
check(perfil.signature_lines.length >= 0 && /XV años/i.test(perfil.primary_query), 'el perfil de SEO arma la intención de búsqueda', perfil.primary_query);

console.log(fallos ? `\n${fallos} FALLO${fallos === 1 ? '' : 'S'}` : '\nTODO OK');
process.exit(fallos ? 1 : 0);
