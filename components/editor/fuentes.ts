/**
 * ============================================================================
 * CAMBIAR LA TIPOGRAFÍA DE UNA INVITACIÓN SIN TOCAR NADA MÁS
 * ============================================================================
 * Antes, cambiar la fuente mandaba la invitación a un motor que la volvía a
 * "re-tematizar" completa. Ese motor esperaba variables de color y de fuente
 * que la mayoría de los diseños no tienen (cada uno usa las suyas), así que
 * dejaba todos los textos casi negros y aplastaba las fuentes propias del
 * diseño en una sola.
 *
 * Ahora el cambio es una capa aparte, al final del documento:
 *
 *   <style data-editor-fonts data-font-text="Lora" data-font-title="Cinzel">
 *     html .portada-nombres { font-family: 'Cinzel', serif !important; }
 *     …
 *   </style>
 *
 * Solo redeclara las reglas de FUENTE que ya existen en el diseño (el mismo
 * selector, con prioridad). Colores, tamaños y demás no se tocan, y retirar la
 * capa devuelve el diseño exactamente como estaba.
 *
 * ¿Qué cuenta como "título" y qué como "texto"? Cada regla se clasifica por
 * su selector (".sf4__titulo", "h2", ".mm-fecha") y, cuando la fuente es una
 * variable del diseño, por el nombre de esa variable (se siguen unas variables
 * con otras hasta llegar a la fuente real). Las caligráficas (firmas, acentos)
 * nunca se cambian.
 */

export type RolDeFuente = 'titulo' | 'texto' | 'script';

/** Una regla del diseño que dice con qué fuente se escribe algo. */
export interface UsoDeFuente { selector: string; valor: string }

/** Lo elegido en el editor. Vacío significa "como en el diseño". */
export interface FuentesElegidas { textos: string; titulos: string }

const RX_CALIGRAFICA = /script|vibes|\bhand\w*|dancing|brush|cursive|callig|allura|sacramento|parisienne|pinyon|italianno|playball|satisfy|yellowtail|pacifico|kaushan|tangerine|signature|caligr|firma|doulaise/i;
const GENERICA_CON_SERIF = /\bserif\b/i;
const GENERICA_SIN_SERIF = /\bsans(?:-serif)?\b|\bui-sans\b/i;

// En los selectores, "_" y "-" cuentan como separadores (".sf4__titulo").
const SEP = '(?:^|[^a-z0-9])';
const RX_SCRIPT_EN_SELECTOR = /script|vibes|\bhand\w*|dancing|brush|cursive|callig|firma|signature|caligr/i;
const RX_TITULO_EN_SELECTOR = new RegExp(`${SEP}h[1-6](?![a-z0-9])|title|t[ií]tulo|heading|head(?![a-z])|hero|display|nombres?|names?|festejad|quincea|pareja|font-(?:heading|display|title)`, 'i');
const RX_TEXTO_EN_SELECTOR = new RegExp(`${SEP}(?:p|li|td|th|dd|dt|small|span|a|button|input|body|label|figcaption|blockquote|strong|em)(?![a-z0-9-])|text|texto|parra|detalle|datos?|fecha|hora|lugar|r[oó]tulo|label|cuerpo|body|descripci[oó]n|mensaje|direcci[oó]n|nota|info|boton|link|enlace`, 'i');

/** El papel que dice el nombre de una variable del diseño ("--t-display", "--mm-script"). */
const rolDelNombre = (nombre: string): RolDeFuente | null => {
  if (/script|caligr|firma|hand|dancing|vibes|cursive/i.test(nombre)) return 'script';
  if (/display|title|titulo|heading|head|cabecera/i.test(nombre)) return 'titulo';
  if (/text|texto|body|cuerpo|parra|base|sans|deta|label|rotulo/i.test(nombre)) return 'texto';
  return null;
};

const nombresDeVariables = (texto: string) => texto.match(/--[\w-]+/g) || [];

/**
 * La fuente real de un valor: sigue las variables del diseño ("var(--mm-serif)",
 * definida como "var(--font-heading, 'Cormorant Garamond', Georgia, serif)") y
 * se queda con el respaldo cuando una variable no está definida.
 */
export const resolverFuente = (valor: string, variables: Record<string, string>, profundo = 0): string => {
  if (profundo > 6 || !/var\(/.test(valor)) return valor;
  return valor.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*((?:[^()]|\([^()]*\))*))?\)/g, (todo, nombre: string, respaldo?: string) => {
    const definicion = variables[nombre];
    if (definicion !== undefined) return resolverFuente(definicion, variables, profundo + 1);
    return respaldo !== undefined ? resolverFuente(respaldo, variables, profundo + 1) : '';
  });
};

/** Las variables que intervienen en un valor, de la más cercana a la más lejana. */
const variablesEnCadena = (valor: string, variables: Record<string, string>): string[] => {
  const vistas: string[] = [];
  let nivel = [valor];
  for (let i = 0; i < 5 && nivel.length; i++) {
    const siguientes: string[] = [];
    for (const texto of nivel) {
      for (const nombre of nombresDeVariables(texto)) {
        if (vistas.includes(nombre)) continue;
        vistas.push(nombre);
        if (variables[nombre] !== undefined) siguientes.push(variables[nombre]);
      }
    }
    nivel = siguientes;
  }
  return vistas;
};

/** Qué papel cumple esa regla: título, texto o caligrafía. */
export const rolDeFuente = ({ selector, valor }: UsoDeFuente, variables: Record<string, string> = {}): RolDeFuente => {
  const delSelector: RolDeFuente | null = RX_SCRIPT_EN_SELECTOR.test(selector) ? 'script'
    : RX_TITULO_EN_SELECTOR.test(selector) ? 'titulo'
    : RX_TEXTO_EN_SELECTOR.test(selector) ? 'texto' : null;
  // Manda la variable más cercana: "--t-display" definida con "--font-script"
  // es un título (el nombre de la variable del tema no dice su papel aquí).
  const delNombre = variablesEnCadena(valor, variables).map(rolDelNombre).find((r) => r) || null;
  if (delSelector === 'script' || delNombre === 'script') return 'script';
  if (delSelector) return delSelector;
  if (delNombre) return delNombre;
  const pila = resolverFuente(valor, variables);
  if (RX_CALIGRAFICA.test(pila)) return 'script';
  if (GENERICA_CON_SERIF.test(pila) && !GENERICA_SIN_SERIF.test(pila)) return 'titulo';
  return 'texto';
};

/** Las reglas "selector { … font-family: … }" de una hoja de estilo. */
export const usosDeFuenteEnCss = (css: string): UsoDeFuente[] => {
  const usos: UsoDeFuente[] = [];
  for (const [, antes, declaraciones] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    // Antes de la primera regla puede quedar un resto de "@import" o del
    // preámbulo de un "@media": la regla empieza después del último ";".
    const selector = antes.slice(antes.lastIndexOf(';') + 1).trim().replace(/\s+/g, ' ');
    // "@font-face" y otros bloques propios no son reglas de elementos.
    if (!selector || selector.startsWith('@')) continue;
    const m = /(?:^|;)\s*font-family\s*:\s*([^;}]+)/.exec(declaraciones);
    if (m) usos.push({ selector, valor: m[1].trim().replace(/\s+/g, ' ') });
  }
  return usos;
};

const esPilaDeFuentes = (valor: string) => /["']/.test(valor) || /,\s*(?:serif|sans-serif|cursive|monospace|system-ui|ui-serif|ui-sans-serif)\s*$/i.test(valor);

/** El primer apellido de una pila de fuentes ("'Cormorant Garamond', serif" → "Cormorant Garamond"). */
const apellido = (valor: string, variables: Record<string, string>): string => {
  const primero = resolverFuente((valor || '').trim(), variables).split(',')[0].replace(/["']/g, '').trim();
  return /^(inherit|initial|unset|revert|var\()/i.test(primero) ? '' : primero;
};

export interface AnalisisDeFuentes {
  usos: UsoDeFuente[];
  /** Las variables de fuente del diseño. */
  variables: Record<string, string>;
  /** La fuente que usa el diseño en cada papel (la más repetida), para contarlo en el panel. */
  delDiseno: { textos: string; titulos: string };
}

/**
 * Las reglas de fuente escritas en la invitación y la fuente del diseño en cada
 * papel. "extra" son reglas que solo existen al abrir la invitación (Tailwind
 * las arma al vuelo desde las clases).
 */
export const analizarFuentes = (codigo: string, extra?: UsoDeFuente[] | null): AnalisisDeFuentes => {
  const usos: UsoDeFuente[] = [];
  const variables: Record<string, string> = {};
  for (const [, atributos, css] of codigo.matchAll(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi)) {
    if (/data-editor-fonts/.test(atributos)) continue;
    usos.push(...usosDeFuenteEnCss(css));
    for (const [, nombre, valor] of css.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)) {
      if (esPilaDeFuentes(valor)) variables[nombre] = valor.trim();
    }
  }
  if (extra && extra.length) {
    const vistos = new Set(usos.map((u) => `${u.selector}|${u.valor}`));
    for (const u of extra) if (!vistos.has(`${u.selector}|${u.valor}`)) usos.push(u);
  }
  const porRol: Record<RolDeFuente, Record<string, number>> = { titulo: {}, texto: {}, script: {} };
  for (const uso of usos) {
    const familia = apellido(uso.valor, variables);
    if (familia) {
      const rol = rolDeFuente(uso, variables);
      porRol[rol][familia] = (porRol[rol][familia] || 0) + 1;
    }
  }
  const laMasUsada = (rol: RolDeFuente) => Object.entries(porRol[rol]).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  return { usos, variables, delDiseno: { textos: laMasUsada('texto'), titulos: laMasUsada('titulo') } };
};

/** Las reglas de la capa, para los papeles elegidos. Vacío si no hay ninguna. */
export const cssDeFuentes = (usos: UsoDeFuente[], elegidas: FuentesElegidas, variables: Record<string, string> = {}): string => {
  if (!elegidas.textos && !elegidas.titulos) return '';
  const delRol = (rol: RolDeFuente) => [...new Set(usos.filter((u) => rolDeFuente(u, variables) === rol).map((u) => u.selector))];
  const reglas: string[] = [];
  // Con "html" delante gana a la regla del diseño aunque esta venga después.
  const regla = (selector: string, declaracion: string) => {
    const partes = selector.split(',').map((s) => s.trim()).map((s) => (/^(?::root|html\b)/i.test(s) ? s : `html ${s}`));
    reglas.push(`${partes.join(', ')} { ${declaracion} }`);
  };
  if (elegidas.titulos) {
    // Si el diseño no distingue sus títulos, se cambian los encabezados de verdad.
    const selectores = delRol('titulo');
    for (const s of selectores.length ? selectores : ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']) regla(s, `font-family: ${pila(elegidas.titulos, 'serif')} !important;`);
  }
  if (elegidas.textos) {
    const fuente = pila(elegidas.textos, 'sans-serif');
    // Lo que no declara fuente propia hereda del cuerpo.
    regla('body', `font-family: ${fuente} !important;`);
    for (const s of delRol('texto')) regla(s, `font-family: ${fuente} !important;`);
    // Texto con la fuente escrita en el propio elemento. Las caligráficas se
    // reconocen por su nombre y se dejan como están.
    regla('[style*="font-family"]' + ['script', 'vibes', 'hand', 'dancing', 'brush', 'cursive', 'callig'].map((p) => `:not([style*="${p}" i])`).join(''), `font-family: ${fuente} !important;`);
    if (elegidas.titulos) {
      for (const h of ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']) regla(`${h}[style*="font-family"]`, `font-family: ${pila(elegidas.titulos, 'serif')} !important;`);
    }
  }
  return reglas.join('\n');
};

const pila = (familia: string, generica: string) => `'${familia.replace(/'/g, "\\'")}', ${generica}`;

const saneada = (familia: string) => familia.replace(/[^A-Za-z0-9 ']/g, '').trim();

export const enlaceDeGoogleFonts = (familias: string[]) =>
  `https://fonts.googleapis.com/css2?family=${[...new Set(familias)].map((f) => encodeURIComponent(f).replace(/%20/g, '+')).join('&family=')}&display=swap`;

const RX_BLOQUE = /<style data-editor-fonts[^>]*>[\s\S]*?<\/style>\n?/g;
const RX_ENLACE = /<link rel="stylesheet" href="[^"]*" data-editor-fonts-link>\n?/g;

/** La invitación con la capa de tipografía puesta al día (o retirada si no queda ninguna). */
export const conFuentes = (codigo: string, css: string, elegidas: FuentesElegidas): string => {
  let out = codigo.replace(RX_BLOQUE, '').replace(RX_ENLACE, '');
  if (!css) return out;
  const textos = saneada(elegidas.textos);
  const titulos = saneada(elegidas.titulos);
  const familias = [textos, titulos].filter(Boolean);
  const capa = `<link rel="stylesheet" href="${enlaceDeGoogleFonts(familias)}" data-editor-fonts-link>\n<style data-editor-fonts data-font-text="${textos}" data-font-title="${titulos}">${css}</style>\n`;
  const fin = out.toLowerCase().lastIndexOf('</head>');
  return fin === -1 ? capa + out : out.slice(0, fin) + capa + out.slice(fin);
};

/** Lo que ya se había elegido para esta invitación (vacío = como en el diseño). */
export const leerFuentes = (codigo: string): FuentesElegidas => {
  const m = /<style data-editor-fonts data-font-text="([^"]*)" data-font-title="([^"]*)"/.exec(codigo);
  return m ? { textos: m[1], titulos: m[2] } : { textos: '', titulos: '' };
};

/**
 * Pone (o retira) la misma capa en el documento que la persona está viendo,
 * igual a como queda escrita en la invitación.
 */
export const ponerFuentesEnDocumento = (doc: Document, css: string, elegidas: FuentesElegidas): void => {
  const familias = [elegidas.textos, elegidas.titulos].filter(Boolean);
  const cabeza: HTMLElement = doc.head || doc.documentElement;
  const enlace = cabeza.querySelector('link[data-editor-fonts-link]');
  let bloque = cabeza.querySelector('style[data-editor-fonts]');
  if (!css) {
    bloque?.remove();
    if (!familias.length) enlace?.remove();
    return;
  }
  if (!enlace) {
    const nuevo = doc.createElement('link');
    nuevo.setAttribute('rel', 'stylesheet');
    nuevo.setAttribute('data-editor-fonts-link', '');
    nuevo.setAttribute('href', enlaceDeGoogleFonts(familias));
    cabeza.appendChild(nuevo);
  } else {
    enlace.setAttribute('href', enlaceDeGoogleFonts(familias));
  }
  if (!bloque) {
    const nuevo = doc.createElement('style');
    nuevo.setAttribute('data-editor-fonts', '');
    cabeza.appendChild(nuevo);
    nuevo.textContent = css;
  } else {
    bloque.textContent = css;
  }
  bloque = cabeza.querySelector('style[data-editor-fonts]');
  if (bloque) {
    bloque.setAttribute('data-font-text', elegidas.textos);
    bloque.setAttribute('data-font-title', elegidas.titulos);
  }
};
