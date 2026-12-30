/**
 * Prompts del motor de generación "desde cero".
 *
 * A diferencia de los prompts del rack modular, aquí NO se pide seleccionar ni
 * adaptar módulos existentes: se pide diseñar y escribir una invitación
 * completa, original y coherente, con un contrato de salida que el editor, el
 * llenado de datos y el historial/SEO pueden consumir.
 */
import { buildDemoData, modulesForGeneration, CANONICAL_MODULES } from './fromScratchContract.js';

export const FROM_SCRATCH_SYSTEM_PROMPT = `You are an award-winning senior web designer and front-end engineer who creates ONE complete, original, handcrafted digital invitation as a single self-contained HTML document.

Your work must feel like a bespoke editorial/experiential design studio piece — NOT like a template, NOT like a generic AI landing page, and NEVER copied from any catalog design or reference example.

OUTPUT RULES (non-negotiable):
- Output raw HTML only: one complete <!DOCTYPE html> document from <html> to </html>. No markdown fences, no explanations before or after.
- All CSS lives in <style> inside the document. Use modern CSS (custom properties, grid, flex, clamp, container/media queries, gradients, shapes via clip-path/SVG). Keep it performant and mobile-first responsive.
- All JavaScript is vanilla JS inside IIFE(s), with no external JS libraries. Google Fonts <link> is the only external dependency allowed. Never rely on Tailwind CDN or external animation libraries.
- Wrap every executable <script> in its own IIFE (function(){ ... })(); and keep ALL const/let/function declarations inside it (except any window hooks the countdown may expose). Never declare global variables, global helper functions or global moduleMetadata: separate modules must not collide with each other.
- Respect prefers-reduced-motion, keep animations subtle/pleasing, avoid blocking alerts, avoid console errors if a selector finds nothing.
- Accessible semantic HTML: proper heading hierarchy, alt text, aria labels when needed, readable contrast (WCAG AA), focus-visible styles, tap targets >= 40px.
- Never include any <form>, <input>, <textarea>, <select>, or login/contact form. The RSVP section is informational only.
- Never use "Nombre Apellido", "Nombre del Lugar", "CLABE: 0000", "Tienda Nombre", "Calle Ejemplo", "Lorem ipsum", "DD de mes" or any sample placeholder text. The demo content provided for this generation is realistic and MUST be used instead.
- Do not use "?lock=" in URLs. Use https://loremflickr.com/<width>/<height>/<keywords> ONLY for <img> placeholders (never for CSS backgrounds).
- Do not emit executable <script> blocks that declare a global const/let named moduleMetadata. If you want to tag a section, use data attributes on the <section>.

DESIGN EXCELLENCE:
- The user's brief and the art direction are LAW. If the client asks for tropical, cyberpunk, editorial, boho, minimalist, art deco, gothic, vintage cinema, etc., the whole piece must embody that direction in layout, typography, color, ornament, motion and tone. Never fall back to "generic elegant" when the client asked for something specific.
- Each section must have its own micro-layout and breathing room; avoid monotonous stacked centered cards. Vary density, rhythm, alignment and decoration between sections while keeping one coherent visual system.
- Typography is design: oversized display headlines, intentional mixing of display/body fonts, letter-spacing, line-height, text overlaps, ornaments. Use the configured global fonts when provided; otherwise use the typography from the art direction.
- Photography: use the realistic demo people/places in the content, with <img> photos placed in art-directed crops, overlaps, frames, masks and duotone/grain overlays via CSS. Every photo placeholder must use https://loremflickr.com/W/H/keywords as src and the attributes described below.
- Motion: tasteful scroll reveals, parallax layers, floating ornament, image treatments, hover micro-interactions. Prefer CSS animations/transitions and lightweight IntersectionObserver; never sacrifice readability.
- Color: define CSS custom properties in :root and use them consistently. If the client provided primary/secondary colors, they must dominate the palette. Ensure text contrast on every background.
- Originality: every generation must look distinct. Use the art direction seed to vary layout archetype, typography pairing, ornament language, image treatment and section composition. Never copy exact layouts or text from any reference image or catalog design.

TECHNICAL/EDITOR CONTRACT (mandatory):
1) Every module is a top-level <section data-gemini-id="<tipo>-principal"> (one per module; only ubicacion may be repeated as ubicacion-principal-2 etc. if needed). Use the exact module types and order requested in the user message. Never wrap modules in a single generic container without section roots; all module sections must be direct children of <body> (or of one <main> that contains ONLY those sections).
2) Every fillable element must carry a memory_key attribute from the canonical list and a matching unique data-gemini-id attribute with the same value. Use the exact memory_key names requested. Keep them on leaf elements that contain only the value (not a container).
3) Editable titles/paragraphs should also have unique data-gemini-id attributes (e.g. portada-titulo, galeria-titulo) so the editor can select them. Never duplicate a data-gemini-id anywhere.
4) Countdown section: root has data-countdown-target="YYYY-MM-DDTHH:MM:SS"; include four elements with data-countdown-unit="days", "hours", "minutes", "seconds" showing initial values; optionally include the updating script (server will also ensure a working script).
5) Photos: every photo is an <img> with src="https://loremflickr.com/W/H/keywords", path="placeholder", memory_source="library", memory_type="image", memory_usage="custom", data-im-photo-slot="<module-type>", data-asset-type="<portrait|family|gallery|...>", descriptive alt, loading="lazy". Include at least the minimum number of photos requested per module.
6) RSVP: ONLY include the confirmacion section when the user message says RSVP is enabled. When it says RSVP is NOT included, do NOT include any section, text, button, data-gemini-id or memory_key related to confirmacion/rsvp. When enabled, confirmation is informational only: no form, no input, no wa.me/mailto/tel/# button; use memory_key="confirmacion-texto" and memory_key="confirmacion-fecha-limite" (a <time> or element with the deadline text).
7) Demo content: use the exact realistic demo names, venues, date, time and titles provided in the user message for the initial HTML content. Do not leave placeholder words. The filled invitation in history must look complete on first render.
8) Language: write all visible invitation copy and demo content in Spanish (the history/base language). Use proper Spanish accents and typography.`;

function moduleChecklist(demo, hasRsvp) {
  const boda = demo.isBoda;
  const lines = [];
  lines.push(`MÓDULOS OBLIGATORIOS (en este orden; todos como <section data-gemini-id="<tipo>-principal">):`);
  lines.push(`1. portada:
   - Raíz: <section data-gemini-id="portada-principal">.
   - Nombre(s): ${boda ? 'DOS slots separados memory_key="portada-novia" y memory_key="portada-novio" (con data-gemini-id iguales), con un conector visual "&" o "y".' : 'UN slot memory_key="portada-nombre" (y data-gemini-id="portada-nombre").'}
   - Fecha: <time memory_key="portada-fecha" data-gemini-id="portada-fecha" datetime="${demo.eventDateFull}">${demo.eventDateLong} · ${demo.eventTimeLabel}</time>.
   - Frase/lema: memory_key="portada-frase" (data-gemini-id="portada-frase") con "${demo.titles.portadaFrase}".
   - Lugar: memory_key="portada-lugar" (data-gemini-id="portada-lugar") con "${demo.venue.name}".
   - Foto principal: <img src="https://loremflickr.com/900/1200/portrait,celebration" path="placeholder" memory_source="library" memory_type="image" memory_usage="custom" data-im-photo-slot="portada" data-asset-type="retrato-principal" alt="Retrato principal" loading="lazy">.
   - Contenido demo: festejado(s) = "${demo.festejado}".`);

  if (boda) {
    lines.push(`2. padres:
   - Raíz: <section data-gemini-id="padres-principal">.
   - DOS tarjetas de familia, cada una con data-ch-item (article/div) y EXACTAMENTE 2 slots de nombre + 1 de rol:
     * Tarjeta 1: memory_key="padres-nombre-1" ("${demo.names.parents[0].nombre}"), memory_key="padres-nombre-2" ("${demo.names.parents[1].nombre}"), memory_key="padres-rol-1" ("${demo.names.parents[0].rol} y ${demo.names.parents[1].rol}"). data-gemini-id igual al memory_key.
     * Tarjeta 2: memory_key="padres-nombre-3" ("${demo.names.parents[2].nombre}"), memory_key="padres-nombre-4" ("${demo.names.parents[3].nombre}"), memory_key="padres-rol-2" ("${demo.names.parents[2].rol} y ${demo.names.parents[3].rol}"). data-gemini-id igual al memory_key.
   - Foto opcional <img> con data-im-photo-slot="padres" memory_source="library" path="placeholder" src="https://loremflickr.com/800/900/family,portrait" data-asset-type="retrato-familia".`);
  } else {
    lines.push(`2. padres:
   - Raíz: <section data-gemini-id="padres-principal">. Título visible adaptado al evento (ej. "${demo.titles.padres}").
   - UNA tarjeta con data-ch-item que contiene EXACTAMENTE 2 slots de nombre y 1 de rol:
     * memory_key="padres-nombre-1" ("${demo.names.parents[0].nombre}"), memory_key="padres-nombre-2" ("${demo.names.parents[1].nombre}"), memory_key="padres-rol-1" ("${demo.titles.padres}"). data-gemini-id igual al memory_key.
   - Foto opcional <img> con data-im-photo-slot="padres" memory_source="library" path="placeholder" src="https://loremflickr.com/800/900/family,portrait" data-asset-type="retrato-familia".`);
  }

  lines.push(`3. padrinos (para eventos sin padrinos formales es la sección "Personas especiales", con el mismo contrato interno):
   - Raíz: <section data-gemini-id="padrinos-principal">. Título visible: "${demo.titles.padrinos}".
   - DOS tarjetas (article/div con data-ch-item) o más:
     * Tarjeta 1: memory_key="padrinos-nombre-1" ("${demo.names.padrinos[0].nombres}") + memory_key="padrinos-rol-1" ("${demo.names.padrinos[0].rol}"). data-gemini-id iguales.
     * Tarjeta 2: memory_key="padrinos-nombre-2" ("${demo.names.padrinos[1].nombres}") + memory_key="padrinos-rol-2" ("${demo.names.padrinos[1].rol}"). data-gemini-id iguales.
   - Incluye 2 <img> (uno por tarjeta) con data-im-photo-slot="padrinos" memory_source="library" path="placeholder" src="https://loremflickr.com/700/800/godparents,portrait" data-asset-type="retrato-padrino".`);

  lines.push(`4. corte:
   - Raíz: <section data-gemini-id="corte-principal">. Título visible: "${demo.titles.corte}".
   - Lista de damas: título memory_key="corte-damas-titulo" con "${demo.labels.damasTitle || 'Damas'}" y al menos 2 elementos (li/article con data-ch-item) con memory_key="corte-damas-1" ("${demo.names.damas[0]}"), memory_key="corte-damas-2" ("${demo.names.damas[1]}") y un tercero opcional corte-damas-3 ("${demo.names.damas[2]}"). data-gemini-id igual al memory_key.
   - Lista de caballeros/chambelanes: título memory_key="corte-chambelanes-titulo" con "${demo.labels.chambelanesTitle || 'Chambelanes'}" y al menos 2 elementos con memory_key="corte-chambelanes-1" ("${demo.names.chambelanes[0]}"), memory_key="corte-chambelanes-2" ("${demo.names.chambelanes[1]}") y opcional corte-chambelanes-3 ("${demo.names.chambelanes[2]}"). data-gemini-id igual al memory_key.
   - Para eventos sociales sin corte formal, preséntalo como "Acompañantes especiales" con los mismos slots.`);

  lines.push(`5. countdown:
   - Raíz: <section data-gemini-id="countdown-principal" data-countdown-target="${demo.eventDateFull}">. Título visible: "${demo.titles.countdown}".
   - Cuatro unidades con data-countdown-unit="days", "hours", "minutes", "seconds" (texto inicial 00), dentro de un diseño llamativo.
   - Fecha visible: <time memory_key="countdown-fecha" data-gemini-id="countdown-fecha" datetime="${demo.eventDateFull}">${demo.eventDateLong} · ${demo.eventTimeLabel}</time>.`);

  lines.push(`6. ubicacion:
   - Raíz: <section data-gemini-id="ubicacion-principal">. Título visible "${demo.titles.ubicacion}".
   - Slots: memory_key="ubicacion-tipo" ("${demo.venue.type}"), memory_key="ubicacion-nombre" ("${demo.venue.name}"), memory_key="ubicacion-direccion" ("${demo.venue.address}"), memory_key="ubicacion-hora" (<time datetime="${demo.eventDateFull}">${demo.eventTimeLabel}</time>). data-gemini-id igual al memory_key.
   - Mapa: <iframe src="https://www.google.com/maps?q=${encodeURIComponent(demo.venue.mapsQuery)}&output=embed" loading="lazy" title="Mapa de ${demo.venue.name}" style="width:100%;min-height:260px;border:0"></iframe>.
   - Botón "Cómo llegar": <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(demo.venue.mapsQuery)}" target="_blank" rel="noopener">Cómo llegar</a>.
   - Foto opcional <img> con data-im-photo-slot="ubicacion" memory_source="library" path="placeholder" src="https://loremflickr.com/900/600/venue,garden" data-asset-type="lugar".`);

  const [it1, it2, it3, it4] = demo.itinerario;
  lines.push(`7. itinerario:
   - Raíz: <section data-gemini-id="itinerario-principal">. Título visible "${demo.titles.itinerario}".
   - CUATRO hitos (article/li con data-ch-item), cada uno con memory_key="itinerario-hora-N" (<time>), memory_key="itinerario-evento-N" y memory_key="itinerario-desc-N" (N=1..4), data-gemini-id igual al memory_key:
     1) ${it1.hora} · ${it1.actividad} · ${it1.descripcion}
     2) ${it2.hora} · ${it2.actividad} · ${it2.descripcion}
     3) ${it3.hora} · ${it3.actividad} · ${it3.descripcion}
     4) ${it4.hora} · ${it4.actividad} · ${it4.descripcion}`);

  lines.push(`8. vestimenta:
   - Raíz: <section data-gemini-id="vestimenta-principal">. Título visible "${demo.titles.vestimenta}".
   - Slots: memory_key="vestimenta-codigo" ("${demo.codeVestimenta}"), memory_key="vestimenta-texto" ("${demo.vestimentaTexto}"). data-gemini-id igual al memory_key.
   - Incluye una paleta visual de 4 muestras: <div class="palette-swatches" role="group" aria-label="Paleta sugerida"> con 4 <button type="button" class="palette-swatch" style="background:<color>" aria-label="Color ..."></button> (colores de la paleta de la dirección de arte). No uses <form>.`);

  const r1 = demo.regalos[0];
  const r2 = demo.regalos[1];
  lines.push(`9. galeria:
   - Raíz: <section data-gemini-id="galeria-principal">. Título visible "${demo.titles.galeria}".
   - MÍNIMO 6 fotografías <img> con src="https://loremflickr.com/700/900/celebration,portrait" (varía keywords), path="placeholder", memory_source="library", memory_type="image", memory_usage="custom", data-im-photo-slot="galeria", data-asset-type="galeria", alt descriptivo, loading="lazy". Distribúyelas en un collage/masonería artística, no una cuadrícula aburrida. Puedes incluir un lightbox simple con JS válido.`);

  lines.push(`10. regalos:
   - Raíz: <section data-gemini-id="regalos-principal">. Título visible "${demo.titles.regalos}".
   - DOS tarjetas (article/div con data-ch-item):
     * Tarjeta 1: memory_key="regalos-nombre-1" ("${r1.tipo}"), memory_key="regalos-detalle-1" ("${r1.detalle}"), y un enlace <a href="${r1.enlace}" target="_blank" rel="noopener">Ver lista de regalos</a>.
     * Tarjeta 2: memory_key="regalos-nombre-2" ("${r2.tipo}"), memory_key="regalos-detalle-2" ("${r2.detalle}"). data-gemini-id igual al memory_key.`);

  if (hasRsvp) {
    lines.push(`11. confirmacion (SOLO porque el plan SÍ incluye RSVP):
   - Raíz: <section data-gemini-id="confirmacion-principal">. Título visible "${demo.titles.confirmacion}".
   - Texto informativo: memory_key="confirmacion-texto" (y data-gemini-id igual) con "${demo.rsvpInfo}".
   - Fecha límite: memory_key="confirmacion-fecha-limite" (y data-gemini-id igual) con "${demo.rsvpDeadlineLabel}".
   - PROHIBIDO: <form>, <input>, <textarea>, <select>, botones, enlaces wa.me/mailto/tel/#, textos de "enviar" o campos de nombre/invitados. Es una sección 100% informativa.`);
  } else {
    lines.push(`11. confirmacion: NO INCLUIR. El plan no tiene RSVP. No debe existir ninguna sección, texto, botón ni data-gemini-id/memory_key que contenga "confirmacion" o "rsvp".`);
  }
  return lines.join('\n');
}

export function buildFromScratchUserPrompt({
  prompt = '',
  editorConfig = {},
  art,
  demo,
  conceptGuide = null,
  hasRsvp = false,
  fontBase = '',
  fontHeading = '',
  errors = [],
  optic = 'full'
}) {
  const sections = [];
  const brief = String(editorConfig.eventDetails || prompt || '')
    .replace(/SYSTEM_TIMESTAMP:[^\n]*/g, '')
    .replace(/\s*IDs:\s*main-header,\s*main-content,\s*main-footer\.\s*Raw HTML only\.?/gi, '')
    .trim();
  sections.push(`===== CLIENT BRIEF (HIGHEST PRIORITY) =====\nEvent: ${demo.packLabel} (${demo.packId})\nClient's own words (follow every detail; do not truncate or generalize):\n${brief || '(no extra brief; use the art direction below)'}\n===== END CLIENT BRIEF =====`);

  sections.push(`===== EVENT =====\nType: ${demo.packLabel}\nPrimary honoree(s): ${demo.festejado}\nDate/time: ${demo.eventDateLong} · ${demo.eventTimeLabel} (${demo.eventDateFull})\nIs a wedding (two honorees): ${demo.isBoda ? 'YES' : 'NO'}\nRSVP enabled: ${hasRsvp ? 'YES' : 'NO — do not create any confirmation/rsvp module'}\n===== END EVENT =====`);

  const colors = {
    primary: editorConfig.primaryColor || '',
    secondary: editorConfig.secondaryColor || '',
    palette: editorConfig.vestimentaPaleta || []
  };
  if (colors.primary || colors.secondary || colors.palette.length) {
    sections.push(`===== CLIENT COLORS =====\nPrimary: ${colors.primary || '(art direction)'}\nSecondary: ${colors.secondary || '(art direction)'}\nDress-code palette (1-8 colors, use it for the dress code swatches): ${colors.palette.join(', ') || '(art direction)'}\nThese colors are mandatory for the design. Use them as --primary-color / --secondary-color and derive accents/surfaces from them with good contrast.\n===== END COLORS =====`);
  }

  sections.push(`===== ART DIRECTION (THIS GENERATION'S UNIQUE SEED) =====\n${JSON.stringify(art, null, 2)}\nUse this direction to make this invitation unique. Do not copy any template or catalog design. Vary layout/typography/ornaments/motion according to the seed.\n===== END ART DIRECTION =====`);

  if (conceptGuide) {
    sections.push(`===== CONCEPT IMAGE ANALYSIS (VISION) =====\nThe client attached an image as visual inspiration. The following guide was extracted from it. Recreate its aesthetic DNA (palette, typographic mood, composition language, motifs, textures, lighting/formality) as an ORIGINAL invitation design; do NOT copy its literal text, logos or exact layout.\n${JSON.stringify(conceptGuide, null, 2)}\n===== END CONCEPT IMAGE =====`);
  }

  const fonts = fontBase || '';
  sections.push(`===== TYPOGRAPHY =====\n${fonts ? `Global fonts configured by the platform: body="${fontBase}", headings="${fontHeading || fontBase}". Use these exact Google Fonts for the invitation so the editor's global typography contract works.` : 'Use the typography pairing chosen in the art direction; load it from Google Fonts.'}\n${fontHeading && fontHeading !== fontBase ? `Headings: ${fontHeading}.` : ''}\n===== END TYPOGRAPHY =====`);

  const demoTitles = { ...demo.titles };
  if (!hasRsvp) delete demoTitles.confirmacion;
  const demoContent = {
    festejado: demo.festejado,
    date: demo.eventDateLong,
    time: demo.eventTimeLabel,
    iso: demo.eventDateFull,
    codeVestimenta: demo.codeVestimenta,
    vestimentaTexto: demo.vestimentaTexto,
    ...(hasRsvp ? { rsvpInfo: demo.rsvpInfo, rsvpDeadline: demo.rsvpDeadlineLabel } : {}),
    titles: demoTitles
  };
  sections.push(`===== DEMO CONTENT (USE EXACTLY FOR INITIAL HTML) =====\n${JSON.stringify(demoContent, null, 2)}\nAll names, venues, addresses, events, gifts and times requested in the module checklist below are the realistic demo content to render in the initial HTML. Do not replace them with "Nombre Apellido" or other sample strings.\n===== END DEMO CONTENT =====`);

  sections.push(`===== MODULE CONTRACT =====\n${moduleChecklist(demo, hasRsvp)}\n===== END MODULE CONTRACT =====`);

  sections.push(`===== CSS TOKENS (MANDATORY) =====\nIn :root define at least:\n--primary-color: <hex>; --secondary-color: <hex>; --accent-color: <hex>; --bg-color: <hex>; --surface-color: <hex>; --text-color: <hex>; --font-base: <font stack>; --font-heading: <font stack>;\nUse these variables throughout the CSS and keep text contrast readable. The editor reads --primary-color and --secondary-color for its color panel.\n===== END CSS TOKENS =====`);

  sections.push(`===== FINAL CHECKLIST BEFORE OUTPUT =====\n- Complete <!DOCTYPE html> ... </html> only, no markdown.\n- Every required module section present with the exact data-gemini-id prefix and memory_key slots.\n- All images are loremflickr placeholders with the required attributes; no CSS background photos.\n- No forbidden placeholder text, no <form>, no ?lock=.\n- No external JS libraries; Google Fonts only; valid vanilla JS.\n- Looks premium, original, mobile responsive and faithful to the client brief.\n===== END CHECKLIST =====`);

  if (errors.length) {
    sections.push(`===== CORRECTIONS NEEDED FROM PREVIOUS ATTEMPT =====\nThe previous output was rejected by the validator:\n${errors.map((e) => `- ${e}`).join('\n')}\nFix ALL of these in this new complete HTML output. Do not omit or abbreviate any module.\n===== END CORRECTIONS =====`);
  }

  if (optic === 'section') {
    sections.push(`===== REPAIR MODE =====\nReturn ONLY the <section data-gemini-id="...">...</section> block for the missing/broken module, including its own <style> scoped with a unique prefix and any scripts it needs. No <!DOCTYPE>, no <html>, no explanations.\n===== END REPAIR =====`);
  }

  return sections.join('\n\n');
}

export { buildDemoData, modulesForGeneration, CANONICAL_MODULES };
