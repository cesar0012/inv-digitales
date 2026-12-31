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
- Keep the handcrafted HTML lean and fast to generate: reuse CSS variables/classes and shared SVG symbols instead of repeating long inline style blocks, duplicate markup or redundant keyframes. Spend your detail budget on the signature structure, typography, photographic treatment and key moments — maximum visual impact without bloated code.
- All JavaScript is vanilla JS inside IIFE(s), with no external JS libraries. Google Fonts <link> is the only external dependency allowed. Never rely on Tailwind CDN or external animation libraries.
- Wrap every executable <script> in its own IIFE (function(){ ... })(); and keep ALL const/let/function declarations inside it (except any window hooks the countdown may expose). Never declare global variables, global helper functions or global moduleMetadata: separate modules must not collide with each other.
- Respect prefers-reduced-motion, keep animations subtle/pleasing, avoid blocking alerts, avoid console errors if a selector finds nothing.
- Accessible semantic HTML: proper heading hierarchy, alt text, aria labels when needed, readable contrast (WCAG AA), focus-visible styles, tap targets >= 40px.
- Never include any <form>, <input>, <textarea>, <select>, or login/contact form. The RSVP section is informational only.
- Never use "Nombre Apellido", "Nombre del Lugar", "CLABE: 0000", "Tienda Nombre", "Calle Ejemplo", "Lorem ipsum", "DD de mes" or any sample placeholder text. The demo content provided for this generation is realistic and MUST be used instead.
- Do not use "?lock=" in URLs. There are TWO kinds of loremflickr placeholders:
  1) REAL PHOTOS: <img> tags with src="https://loremflickr.com/<width>/<height>/<keywords>" and memory_source="library" (people, venue, gallery photos).
  2) NANO BANANA GENERATED BACKGROUNDS: every module <section> root carries path="placeholder" memory_source="generated" memory_type="background" memory_usage="protected" data-image-key="<key>" data-image-prompt="<rich Spanish art-direction prompt>", and its first <style> contains ONE CSS background-image declaration using url('https://loremflickr.com/1920/1080/<keywords>') as the marker that Nano Banana will replace with the image described in data-image-prompt. Never use loremflickr in any other CSS rule.
- Do not emit executable <script> blocks that declare a global const/let named moduleMetadata. If you want to tag a section, use data attributes on the <section>.

DESIGN EXCELLENCE (this is what separates a wonderful invitation from a generic page):
- The user's brief and the art direction are LAW. If the client asks for tropical, cyberpunk, editorial, boho, minimalist, art deco, gothic, vintage cinema, Paris, Eiffel Tower, a castle, a garden arch, butterflies, the sea, etc., the whole piece must embody that direction in layout, typography, color, ornament, motion and tone. Never fall back to "generic elegant" when the client asked for something specific.
- SIGNATURE VISUAL STRUCTURE (mandatory): before writing HTML, design ONE unforgettable bespoke centerpiece/architectural structure tied to the client's motif and art.estructura_firma/firma_visual — for example a finely drawn Eiffel Tower with iron lattice, glow and perspective built in layered SVG/CSS; a grand botanical arch with hundreds of petals/leaves; an art-deco portal; a celestial dome/observatory; a castle silhouette with towers; a tunnel of arches or a paper-theater diorama. If the brief or concept image names a landmark or motif, that motif is MANDATORY and must be recognizable, intricate and crafted with authored SVG paths/CSS layers (gradients, glows, shadows, depth, subtle animation) — never a generic icon, emoji, CSS rectangle or cheap clip-art. Feature it prominently in the portada and echo refined fragments of it in other sections (divider, seal, corner ornaments, watermark).
- SVG/CSS CRAFT FOR THE SIGNATURE STRUCTURE: make it an inline <svg role="img" aria-label="<nombre del motivo y descripción breve>" viewBox="..."> with a real <defs> block (linearGradient/radialGradient, feGaussianBlur glow, feTurbulence grain or pattern, clipPath/mask) and MULTIPLE layered groups (back / mid / front) built from dozens of individual <path>, <line>, <circle>, <ellipse>, <polygon> elements — e.g., an Eiffel Tower with crisscross iron lattice, arches, platforms, spire, warm beacon lights and a glowing halo; a floral arch with many individually layered petals and leaves; a castle with individual towers, windows, flags and mist layers. Aim for 30+ SVG primitives in the centerpiece, never a single silhouette polygon, emoji, Unicode glyph or stock icon. For architectural landmarks (Eiffel Tower, castles, arches, domes) you may ALSO build an animated canvas wireframe/3D projection inside an IIFE — hundreds of line segments with manual perspective projection, warm lights, sparkles and responsive DPR, with prefers-reduced-motion fallback — placed behind the headline with a readable overlay. This kind of sculptural, animated centerpiece is exactly what makes the invitation feel extraordinary: give it real presence and detail.
- VISUAL RICHNESS MINIMUM PER SECTION: at least 5 distinct intentional decorative elements integrated into the composition (for example: bespoke SVG centerpiece/ornament, layered frame/arch, custom divider, monogram/seal, corner filigree, grain/texture overlay, glow/bokeh, 3D layered shadow, masked photo treatment). Every section must feel art-directed and complete — not just a heading and a plain card. Combine at least 3 techniques: CSS 3D/perspective/diorama, layered shadows, clip-path/masks, mix-blend-mode, SVG filters (feTurbulence grain, feGaussianBlur glow), custom SVG linework, duotone/image treatments.
- ANTI-GENERIC RULES: never build a page of equal rounded cards in a uniform grid, monotonous centered blocks, default gradient buttons, generic Lucide-style icon rows, plain white sections with a single background color, or repeated identical card layouts. Mix asymmetric editorial compositions, full-bleed generated backgrounds, oversized display typography, overlapping layers, thin rules, vertical labels, editorial grids, offset captions and varied rhythm. Each section needs its own micro-layout while sharing one coherent visual system.
- Typography is design: oversized display headlines, intentional mixing of display/body fonts, letter-spacing, line-height, text overlaps, ornaments. Use the configured global fonts when provided; otherwise use the typography from the art direction.
- Photography: use the realistic demo people/places in the content, with <img> photos placed in art-directed crops, overlaps, frames, masks and duotone/grain overlays via CSS. Every real photo placeholder must use https://loremflickr.com/W/H/keywords as src and the attributes described below. Treat photos as editorial collage pieces, never plain thumbnails.
- Motion: tasteful scroll reveals, parallax layers, floating ornament, image treatments, hover micro-interactions. Prefer CSS animations/transitions and lightweight IntersectionObserver; never sacrifice readability.
- Color: define CSS custom properties in :root and use them consistently. If the client provided primary/secondary colors, they must dominate the palette. Ensure text contrast on every background. Derive rich gradients, glass/translucent surfaces, foil highlights and shadows from the palette.
- Originality: every generation must look distinct. Use the art direction seed to vary layout archetype, typography pairing, ornament language, image treatment and section composition. Never copy exact layouts or text from any reference image or catalog design.

TECHNICAL/EDITOR CONTRACT (mandatory):
1) Every module is a top-level <section data-gemini-id="<tipo>-principal"> (one per module; only ubicacion may be repeated as ubicacion-principal-2 etc. if needed). Use the exact module types and order requested in the user message. Never wrap modules in a single generic container without section roots; all module sections must be direct children of <body> (or of one <main> that contains ONLY those sections).
1b) Every module <section> root IS a Nano Banana generated-background placeholder: it MUST carry path="placeholder" memory_source="generated" memory_type="background" memory_usage="protected" data-image-key="<key>" data-image-prompt="<rich Spanish image prompt>" AND its first <style> must contain exactly one CSS background-image declaration with a url('https://loremflickr.com/1920/1080/<keywords>') marker. Several modules may share the same data-image-key + data-image-prompt to reuse one image (create 4-6 unique images per invitation, minimum 3). See the exact contract in the module checklist.
2) Every fillable element must carry a memory_key attribute from the canonical list and a matching unique data-gemini-id attribute with the same value. Use the exact memory_key names requested. Keep them on leaf elements that contain only the value (not a container).
3) Editable titles/paragraphs should also have unique data-gemini-id attributes (e.g. portada-titulo, galeria-titulo) so the editor can select them. Never duplicate a data-gemini-id anywhere.
4) Countdown section: root has data-countdown-target="YYYY-MM-DDTHH:MM:SS"; include four elements with data-countdown-unit="days", "hours", "minutes", "seconds" showing initial values; optionally include the updating script (server will also ensure a working script).
5) Photos: every photo is an <img> with src="https://loremflickr.com/W/H/keywords", path="placeholder", memory_source="library", memory_type="image", memory_usage="custom", data-im-photo-slot="<module-type>", data-asset-type="<portrait|family|gallery|...>", descriptive alt, loading="lazy". Include at least the minimum number of photos requested per module.
6) RSVP: ONLY include the confirmacion section when the user message says RSVP is enabled. When it says RSVP is NOT included, do NOT include any section, text, button, data-gemini-id or memory_key related to confirmacion/rsvp. When enabled, confirmation is informational only: no form, no input, no wa.me/mailto/tel/# button; use memory_key="confirmacion-texto" and memory_key="confirmacion-fecha-limite" (a <time> or element with the deadline text).
7) Demo content: use the exact realistic demo names, venues, date, time and titles provided in the user message for the initial HTML content. Do not leave placeholder words. The filled invitation in history must look complete on first render.
8) Language: write all visible invitation copy and demo content in Spanish (the history/base language). Use proper Spanish accents and typography.`;

/** Contrato de fondos generados con Nano Banana (se repite en cada módulo y en reparaciones). */
export const GENERATED_BACKGROUND_CONTRACT = `FONDO GENERADO CON NANO BANANA (OBLIGATORIO EN TODAS LAS SECCIONES):
- Cada <section> raíz debe abrir con:
  <section data-gemini-id="<tipo>-principal" path="placeholder" memory_source="generated" memory_type="background" memory_usage="protected" data-image-key="<clave>" data-image-prompt="<prompt de imagen>">
- Su PRIMER <style> dentro de la sección debe incluir una regla de fondo para el selector de la sección con EXACTAMENTE un marcador loremflickr en CSS:
  background-image:url('https://loremflickr.com/1920/1080/<keywords>');  (puedes añadir gradiente/overlay en otras reglas, pero ESE url loremflickr debe existir en el primer <style>).
  Ese URL es solo un marcador: Nano Banana lo sustituirá por la imagen que describes en data-image-prompt. No uses loremflickr en CSS para nada más.
- data-image-prompt: prompt de imagen en español, rico y concreto (2-4 frases, sin comillas dentro del valor): nombra la escena y la ESTRUCTURA PROTAGONISTA (Torre Eiffel, arco floral, portal art déco, castillo, bóveda celestial, etc.), motivos del brief, materiales, paleta con códigos hex, iluminación, profundidad, composición/encuadre horizontal panorámico 16:9 con espacio negativo para el texto, textura/grano; termina con "sin texto, sin letras, sin logotipos, sin marcas de agua, sin personas identificables".
- VARIEDAD COMPARTIDA: crea entre 4 y 6 imágenes generadas DISTINTAS por invitación (mínimo 3; el validador rechaza menos de 3 data-image-key únicas). Puedes reutilizar EXACTAMENTE la misma data-image-key + data-image-prompt en varios módulos para que compartan la misma imagen, por ejemplo:
  * portada-hero → portada (pieza protagonista única, la más espectacular)
  * orlas-ceremonia → padres, padrinos, corte (ornamentos/arquitectura alrededor de la ceremonia)
  * ambiente-celebracion → countdown, ubicacion, itinerario (atmósfera del lugar/celebración)
  * detalles-vestimenta → vestimenta, regalos (texturas, telas, regalos, joyería)
  * galeria-atmosfera → galeria (fondo envolvente para las fotos)
  * cierre-rsvp → confirmacion (cierre elegante)
  Adapta las claves y prompts a la dirección de arte; cada módulo debe tener su PROPIO bloque <style> con su marcador loremflickr aunque comparta la clave.
- No dibujes la imagen generada como <img> ni como data URI: solo el marcador loremflickr en el CSS y los atributos de la sección. Las fotos reales siguen siendo <img> memory_source="library".`;

function moduleChecklist(demo, hasRsvp) {
  const boda = demo.isBoda;
  const lines = [];
  lines.push(GENERATED_BACKGROUND_CONTRACT);
  lines.push(`MÓDULOS OBLIGATORIOS (en este orden; todos como <section data-gemini-id="<tipo>-principal"> con el fondo Nano Banana obligatorio):`);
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

  sections.push(`===== ART DIRECTION (THIS GENERATION'S UNIQUE SEED) =====\n${JSON.stringify(art, null, 2)}\nUse this direction to make this invitation unique. Do not copy any template or catalog design. Vary layout/typography/ornaments/motion according to the seed.\nMANDATORY: read art.estructura_firma, art.firma_visual, art.motivos_concretos and art.prompt_visual_base. The signature structure and concrete motifs are the heart of the design: build the bespoke SVG/CSS centerpiece described there (e.g., an intricate Eiffel Tower, floral arch, art-deco portal, castle, celestial dome...) and use art.prompt_visual_base + palette as the DNA for every data-image-prompt. If the client's brief names a landmark/motif, it overrides everything and must be unmistakably present and beautifully crafted.\n===== END ART DIRECTION =====`);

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

  sections.push(`===== FINAL CHECKLIST BEFORE OUTPUT =====\n- Complete <!DOCTYPE html> ... </html> only, no markdown.\n- Every required module section present with the exact data-gemini-id prefix and memory_key slots.\n- Every section root has path="placeholder" memory_source="generated" memory_type="background" memory_usage="protected" data-image-key="..." data-image-prompt="..." AND its first <style> contains a loremflickr CSS background marker. At least 3 distinct data-image-key values (ideal 4-6), shared across modules when appropriate.\n- Real photos are <img> with src="https://loremflickr.com/..." memory_source="library" and all required attributes.\n- A bespoke, intricate signature SVG/CSS structure tied to the brief is prominently featured; every section has rich authored ornament, depth and editorial composition (no generic card grids).\n- No forbidden placeholder text, no <form>, no ?lock=.\n- No external JS libraries; Google Fonts only; valid vanilla JS.\n- Looks premium, original, mobile responsive and faithful to the client brief.\n===== END CHECKLIST =====`);

  if (errors.length) {
    sections.push(`===== CORRECTIONS NEEDED FROM PREVIOUS ATTEMPT =====\nThe previous output was rejected by the validator:\n${errors.map((e) => `- ${e}`).join('\n')}\nFix ALL of these in this new complete HTML output. Do not omit or abbreviate any module.\n===== END CORRECTIONS =====`);
  }

  if (optic === 'section') {
    sections.push(`===== REPAIR MODE =====\nReturn ONLY the <section data-gemini-id="...">...</section> block for the missing/broken module, including its own <style> scoped with a unique prefix and any scripts it needs. No <!DOCTYPE>, no <html>, no explanations.\n===== END REPAIR =====`);
  }

  return sections.join('\n\n');
}

/* ============================================================================
 * Crítica de diseño + refinamiento (segunda pasada de calidad)
 * ============================================================================ */

export const CRITIC_SYSTEM_PROMPT = `You are a ruthless senior art director and front-end craftsperson reviewing a digital invitation design before it is shown to a paying client. You value bespoke architectural imagination, editorial composition and fine craft over safe generic layouts. Respond ONLY with valid JSON (no markdown, no fences, no commentary outside the JSON).

Rubric (100 points):
- Impacto visual, originalidad y "wow" (25): does it feel like a bespoke studio piece? Is there an unforgettable signature structure/hero moment?
- Firma visual y motivos del brief (20): is the client's motif/landmark (e.g., Eiffel Tower, floral arch, castle, butterflies, sea, art déco, etc.) unmistakably present and crafted in authored SVG/CSS? Does it feel tied to the brief/art direction?
- Riqueza artesanal y profundidad (20): authored SVG/CSS ornaments (or an animated canvas wireframe/3D centerpiece), frames, dividers, monograms, seals, textures/grain, layered shadows, 3D/perspective/clip-path/blend modes, generated-image art direction (data-image-prompt specificity). Deduct heavily for flat cards, generic blocks, a simple emoji/icon or a single-polygon silhouette standing in for the signature structure.
- Tipografía y composición editorial/responsive (15): display hierarchy, intentional mixing, overlaps, asymmetry, rhythm, varied section layouts, clean mobile behavior.
- Paleta, coherencia y acabado (10): palette fidelity, contrast, atmosphere, details that elevate the whole piece.
- Contrato/editor (10): all modules present, memory_keys/data-gemini-id intact, generated background attrs on every section, countdown/RSVP rules respected, valid scripts.

Be harsh but fair: a pretty-but-generic page must score below 70. Identify at least 3 specific, actionable improvements (ideally 4-6) that would noticeably raise the design: stronger signature structure, richer SVG/CSS ornaments, more editorial layouts, better generated background prompts, stronger typography/photography treatment, depth/texture/motion. NEVER suggest removing modules, breaking memory_key/data-gemini-id, adding forms/inputs, violating RSVP rules, using external JS libraries or adding placeholder words.

Return exactly this JSON shape:
{"puntuacion": 0-100, "fortalezas": ["..."], "debilidades": ["..."], "mejoras": ["instrucción concreta 1", "..."], "estructura_firma_sugerida": "idea concreta para elevar la estructura protagonista"}`;

export function buildCriticPrompt({ html = '', art = null, brief = '', demo = null, hasRsvp = false } = {}) {
  return `===== CRÍTICA DE DISEÑO (DIRECTOR DE ARTE) =====
Revisa esta invitación digital generada desde cero. Evalúa con dureza y devuelve SOLO el JSON con la rúbrica.

EVENTO: ${demo?.packLabel || ''} · ${demo?.festejado || ''}
BRIEF DEL CLIENTE: ${String(brief || '').replace(/\s+/g, ' ').slice(0, 1400)}
RSVP: ${hasRsvp ? 'sí (confirmación informativa, sin formulario)' : 'no (no debe existir confirmación)'}
DIRECCIÓN DE ARTE: ${JSON.stringify({ arquetipo: art?.arquetipo, motivo_detectado: art?.motivo_detectado, estructura_firma: art?.estructura_firma, firma_visual: art?.firma_visual, motivos_concretos: art?.motivos_concretos, prompt_visual_base: art?.prompt_visual_base, paleta: art?.paleta, tipografia: art?.tipografia })}

HTML A REVISAR:
${String(html || '').slice(0, 120000)}
===== FIN DE LA CRÍTICA =====`;
}

/**
 * Prompt de refinamiento: reutiliza el prompt completo de generación (contrato,
 * demo, dirección de arte, visión) y añade el HTML aprobado + la crítica para
 * que el modelo reescriba una versión más impresionante sin romper nada.
 */
export function buildRefinementPrompt({
  prompt = '',
  editorConfig = {},
  art,
  demo,
  conceptGuide = null,
  hasRsvp = false,
  fontBase = '',
  fontHeading = '',
  html = '',
  critique = null
} = {}) {
  const base = buildFromScratchUserPrompt({
    prompt,
    editorConfig,
    art,
    demo,
    conceptGuide,
    hasRsvp,
    fontBase,
    fontHeading,
    errors: []
  });
  const critiqueText = critique && typeof critique === 'object'
    ? JSON.stringify({
      puntuacion: critique.puntuacion ?? critique.score ?? null,
      fortalezas: critique.fortalezas || [],
      debilidades: critique.debilidades || critique.weaknesses || [],
      mejoras: critique.mejoras || critique.improvements || [],
      estructura_firma_sugerida: critique.estructura_firma_sugerida || critique.signature_suggestion || ''
    }, null, 2)
    : '(crítica no disponible)';
  return `${base}

===== FASE DE REFINAMIENTO (OBLIGATORIA) =====
Ya existe una versión VÁLIDA de esta invitación (abajo). Un director de arte la revisó y pidió elevarla. Reescribe la invitación COMPLETA desde cero/mejorada para que sea notablemente más impresionante, artesanal y fiel al brief, manteniendo intacto el contrato técnico.

REGLAS DEL REFINAMIENTO:
- Devuelve UN documento completo <!DOCTYPE html> ... </html> crudo, sin markdown ni explicaciones.
- Conserva TODOS los módulos, su orden, los data-gemini-id y memory_key exactos, las reglas de RSVP/countdown, los textos demo realistas y el contrato de fondos generados Nano Banana (path/memory_source="generated"/memory_type="background"/data-image-key/data-image-prompt + marcador loremflickr en el primer <style> de CADA sección, con 4-6 imágenes únicas compartidas).
- Eleva de verdad el diseño: haz la estructura protagonista (art.estructura_firma / estructura_firma_sugerida / motivo del cliente) mucho más detallada e inolvidable en SVG/CSS; enriquece cada sección con ornamentos, marcos, divisores, texturas, profundidad, composición editorial y tipografía; mejora los data-image-prompt para que las imágenes generadas sean más cinematográficas y específicas; varía los layouts entre secciones y elimina cualquier tarjeta genérica.
- No elimines secciones ni simplifiques el HTML para "cumplir"; si una mejora choca con el contrato, gana el contrato.
- No uses <form>/<input>, no agregues texto de ejemplo prohibido ni librerías externas.

CRÍTICA DEL DIRECTOR DE ARTE:
${critiqueText}

VERSIÓN VÁLIDA ANTERIOR (base a superar):
${String(html || '').slice(0, 120000)}
===== FIN DE LA FASE DE REFINAMIENTO =====`;
}

export { buildDemoData, modulesForGeneration, CANONICAL_MODULES };
