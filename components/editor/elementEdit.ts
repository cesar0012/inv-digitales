/**
 * Cómo se aplica a un elemento una edición hecha en el panel del editor.
 *
 * La invitación vive en dos documentos: el de la vista previa (el que la
 * persona está viendo) y el que se guarda. Los dos usan estas mismas reglas,
 * así que lo que se ve es exactamente lo que se guarda.
 */

export interface EdicionElemento {
  /** Texto nuevo del elemento (solo para textos). */
  content?: string;
  /** Atributos que cambian. Con valor vacío se quita el atributo. */
  attributes?: Record<string, string>;
  /** Estilos en línea. Con valor vacío se quita la propiedad. */
  styles?: Record<string, string>;
  /**
   * Posición del texto que se edita dentro del elemento (ver rutaDelTexto).
   * Sin ella se toma el primer texto con contenido, que es lo que el panel
   * muestra al abrir un elemento.
   */
  rutaTexto?: number[];
  /**
   * Colores de una cuenta regresiva: sus números y sus rótulos ("días").
   * Con valor vacío vuelve al color del diseño.
   */
  coloresCuenta?: { numeros?: string; rotulos?: string };
  /** Vuelve a mostrar el elemento si estaba oculto (una foto nueva). */
  mostrar?: boolean;
}

const TEXT_LEAF_SELECTOR = 'h1, h2, h3, h4, h5, h6, p, span, li, time, figcaption, blockquote, strong, em, label, td, th';
export const CLASES_DE_ANIMACION = ['animate-none', 'animate-spin', 'animate-ping', 'animate-pulse', 'animate-bounce', 'animate-fade-in', 'animate-slide-up'];

/** Selector del elemento con ese identificador (los identificadores pueden traer comillas). */
export const selectorDeElemento = (geminiId: string): string => `[data-gemini-id="${geminiId.replace(/(["\\])/g, '\\$1')}"]`;

export const buscarElemento = (raiz: ParentNode, geminiId: string): HTMLElement | null =>
  (raiz.querySelector(selectorDeElemento(geminiId)) as HTMLElement | null) ?? null;

/** El texto que el panel edita: el primer texto directo con contenido o, si no lo hay, la primera hoja de texto. */
const nodoDelTexto = (el: HTMLElement): Node | null => {
  for (let i = 0; i < el.childNodes.length; i++) {
    const nodo = el.childNodes[i];
    if (nodo.nodeType === Node.TEXT_NODE && nodo.textContent && nodo.textContent.trim().length > 0) return nodo;
  }
  const hoja = el.querySelector(TEXT_LEAF_SELECTOR);
  if (hoja && hoja.children.length === 0) return hoja;
  return null;
};

/**
 * Posición del texto que se edita, como índices entre hermanos desde el
 * elemento. [] es el propio elemento (solo tiene texto). null si el elemento
 * no tiene un texto que editar.
 *
 * Se calcula una vez, al empezar a editar, y se conserva: si solo se buscara
 * "el primer texto con contenido", al borrarlo la siguiente letra iría a otro
 * texto del mismo elemento.
 */
export const rutaDelTexto = (el: HTMLElement): number[] | null => {
  if (el.children.length === 0) return [];
  const nodo = nodoDelTexto(el);
  if (!nodo) return null;
  const ruta: number[] = [];
  let actual: Node | null = nodo;
  while (actual && actual !== el) {
    const padre = actual.parentNode;
    if (!padre) return null;
    ruta.unshift(Array.prototype.indexOf.call(padre.childNodes, actual));
    actual = padre;
  }
  return actual === el ? ruta : null;
};

/** El nodo que está en esa posición dentro del elemento. */
export const nodoEnRuta = (el: HTMLElement, ruta: number[]): Node | null => {
  let actual: Node = el;
  for (const indice of ruta) {
    const siguiente: Node | undefined = actual.childNodes[indice];
    if (!siguiente) return null;
    actual = siguiente;
  }
  return actual;
};

/** El texto que el panel muestra para este elemento (el de la posición fijada, si la hay). */
export const textoEditable = (el: HTMLElement, rutaTexto?: number[] | null): string => {
  if (rutaTexto && rutaTexto.length > 0) {
    const nodo = nodoEnRuta(el, rutaTexto);
    if (nodo) return nodo.textContent || '';
  }
  return el.textContent || '';
};

const camelToKebab = (k: string): string => k.replace(/([A-Z])/g, '-$1').toLowerCase();

// ---------------------------------------------------------------------------
// Foto de fondo en una capa hija
// ---------------------------------------------------------------------------
// Los módulos del rack no ponen la foto de fondo en la sección: la ponen en un
// hijo por detrás del texto (`position:absolute; inset:0; z-index:-1`). La
// sección forma su propio contexto de apilado, así que su fondo y su sombra
// interior quedan POR DETRÁS de esa capa y no se veían. El velo y el cambio de
// foto van entonces en la capa: la foto en data-im-foto, el velo en data-im-velo.
const ATTR_FOTO = 'data-im-foto';
const ATTR_VELO = 'data-im-velo';

/** La capa (hija del elemento) que trae la foto de fondo, o null si la foto está en el propio elemento. */
export const capaDeFotoDe = (el: HTMLElement): HTMLElement | null => {
  const marcada = el.querySelector(`[${ATTR_FOTO}]`);
  if (marcada) return marcada as HTMLElement;
  let capa: HTMLElement | null = null;
  for (const h of Array.from(el.querySelectorAll<HTMLElement>('[style]'))) {
    const s = h.style;
    if (!/^(absolute|fixed)$/.test(s.position) || !(Number(s.zIndex) < 0) || !/url\(/i.test(s.backgroundImage || '')) continue;
    capa = h;
  }
  return capa;
};

/** La sombra interior que hace de velo sobre una foto ("inset 0 0 0 9999px color"): su color; null si no es un velo. */
const veloDe = (sombra: string): string | null => {
  if (!sombra) return '';
  const m = /^inset 0 0 0 [\d.]+px (.+)$/.exec(sombra.trim());
  return m ? m[1].trim() : null;
};

const pintarCapa = (capa: HTMLElement): void => {
  const foto = capa.getAttribute(ATTR_FOTO) ?? capa.style.backgroundImage;
  const velo = capa.getAttribute(ATTR_VELO) || '';
  const imagen = foto ? (velo ? `linear-gradient(${velo}, ${velo}), ${foto}` : foto) : '';
  // La foto del diseño se declaró sin prioridad: el fondo del módulo (si lo hay) sigue mandando.
  if (capa.style.getPropertyPriority('background-image') === 'important') capa.style.removeProperty('background-image');
  if (imagen) capa.style.setProperty('background-image', imagen);
  else capa.style.removeProperty('background-image');
};

const ponerAtributo = (el: HTMLElement, nombre: string, valor: string): void => {
  if (nombre === 'animationClass') {
    for (const clase of CLASES_DE_ANIMACION) {
      if (clase !== valor && el.classList.contains(clase)) el.classList.remove(clase);
    }
    if (valor && valor !== 'none' && !el.classList.contains(valor)) el.classList.add(valor);
    return;
  }
  if (nombre === 'bgImage') {
    const capa = capaDeFotoDe(el);
    if (capa) {
      capa.setAttribute(ATTR_FOTO, valor ? `url("${valor}")` : '');
      pintarCapa(capa);
      return;
    }
    if (valor) {
      const fondo = `url("${valor}")`;
      if (el.style.getPropertyValue('background-image') !== fondo) el.style.setProperty('background-image', fondo, 'important');
    } else if (el.style.backgroundImage) {
      el.style.removeProperty('background-image');
    }
    return;
  }
  // Solo se toca lo que de verdad cambia: en la vista previa el elemento sigue
  // vivo, y reponer una y otra vez la misma imagen o el mismo enlace la recargaría.
  if (valor) {
    if (el.getAttribute(nombre) !== valor) el.setAttribute(nombre, valor);
  } else if (el.hasAttribute(nombre)) {
    el.removeAttribute(nombre);
  }
};

/**
 * Aplica la edición al elemento. Solo toca lo indicado: lo demás que haya en
 * el elemento (por ejemplo, la marca de selección en la vista previa) se queda.
 */
export const aplicarEdicionEnElemento = (el: HTMLElement, edicion: EdicionElemento): void => {
  const { content, attributes, styles, rutaTexto, coloresCuenta, mostrar } = edicion;

  if (mostrar && el.getAttribute('data-gemini-hidden') === 'true') alternarOculto(el);

  if (content !== undefined && el.tagName !== 'IMG' && el.tagName !== 'IFRAME') {
    let objetivo: Node | null = null;
    if (rutaTexto) objetivo = nodoEnRuta(el, rutaTexto);
    else if (el.children.length === 0) objetivo = el;
    else objetivo = nodoDelTexto(el);
    // Si la posición fijada ya no lleva a un texto (o a una hoja), se vuelve a buscar.
    if (objetivo && objetivo.nodeType !== Node.TEXT_NODE && objetivo.nodeType !== Node.ELEMENT_NODE) objetivo = el.children.length === 0 ? el : nodoDelTexto(el);
    if (objetivo) objetivo.textContent = content;
  }

  if (attributes) {
    for (const [nombre, valor] of Object.entries(attributes)) ponerAtributo(el, nombre, valor);
  }

  if (coloresCuenta) {
    const { numeros, rotulos } = partesDeCuenta(el);
    if (coloresCuenta.numeros !== undefined) ponerColorDeParte(numeros, coloresCuenta.numeros);
    if (coloresCuenta.rotulos !== undefined) ponerColorDeParte(rotulos, coloresCuenta.rotulos);
  }

  if (styles) {
    for (const [propiedad, valor] of Object.entries(styles)) {
      if (propiedad === 'color') {
        // El color elegido para UN elemento manda sobre el tema de toda la
        // invitación (el tema vuelve a definir sus colores en cada elemento).
        // Se aplica al elemento y sus textos heredan, aunque por su cuenta
        // usaran un color del tema.
        // El panel reenvía todos los valores en cada edición: si el color no
        // cambia, no se toca. Así el diseño conserva su propia declaración y
        // sus textos resaltados (por ejemplo una palabra en otro color).
        if (colorHex(el.style.getPropertyValue('color')) === colorHex(valor)) continue;
        if (valor) {
          el.style.setProperty('color', valor, 'important');
          for (const hijo of Array.from(el.querySelectorAll('*'))) {
            const h = hijo as HTMLElement;
            if (!h.style.color) h.style.color = 'inherit';
          }
        } else {
          el.style.removeProperty('color');
          for (const hijo of Array.from(el.querySelectorAll('*'))) {
            const h = hijo as HTMLElement;
            if (h.style.color === 'inherit') h.style.removeProperty('color');
          }
        }
        continue;
      }
      if (propiedad === 'boxShadow') {
        // El velo va sobre la capa de la foto; en el elemento no se vería.
        const capa = capaDeFotoDe(el);
        const velo = veloDe(valor);
        if (capa && velo !== null) {
          if (velo) capa.setAttribute(ATTR_VELO, velo);
          else capa.removeAttribute(ATTR_VELO);
          pintarCapa(capa);
          if (!velo) el.style.removeProperty('box-shadow');
          continue;
        }
      }
      if (valor) {
        if ((el.style as CSSStyleDeclaration & Record<string, string>)[propiedad] !== valor) {
          (el.style as CSSStyleDeclaration & Record<string, string>)[propiedad] = valor;
        }
      } else {
        el.style.removeProperty(camelToKebab(propiedad));
      }
    }
  }
};

/**
 * Cambia un elemento dentro del código de la invitación sin reescribir todo el
 * documento (que puede pesar varios MB). Devuelve null si el elemento no se
 * localiza con seguridad: entonces conviene reescribirlo completo.
 */
export const cambiarElementoEnCodigo = (codigo: string, antes: string, despues: string): string | null => {
  const posicion = codigo.indexOf(antes);
  if (posicion === -1 || codigo.indexOf(antes, posicion + 1) !== -1) return null;
  return codigo.slice(0, posicion) + despues + codigo.slice(posicion + antes.length);
};

export type Visibilidad = { geminiId: string } | { modulo: string };

// Mismo criterio con el que la barra lateral agrupa los elementos por módulo.
const esDelModulo = (geminiId: string, modulo: string): boolean => {
  let nombre = '';
  if (geminiId && !geminiId.startsWith('edit-') && geminiId.length < 30) {
    const partes = geminiId.split('-');
    if (partes.length > 1) nombre = partes[0].replace(/\b\w/g, (l) => l.toUpperCase());
  }
  return (nombre || 'Otros Elementos') === modulo;
};

/**
 * Lo que hay que ocultar o mostrar: el propio elemento, o bien la sección
 * completa que contiene los elementos de un módulo (si abarcan todo el cuerpo,
 * cada elemento por separado).
 */
export const nodosAAlternar = (doc: Document, objetivo: Visibilidad): HTMLElement[] => {
  if ('geminiId' in objetivo) {
    const el = buscarElemento(doc, objetivo.geminiId);
    return el ? [el] : [];
  }
  // Un módulo es su <section>: el nombre que llega es el identificador exacto
  // de la sección y se oculta o muestra entera, con todo lo que tiene dentro.
  const seccion = Array.from(doc.querySelectorAll('section[data-gemini-id]'))
    .find((el) => el.getAttribute('data-gemini-id') === objetivo.modulo) as HTMLElement | undefined;
  if (seccion) return [seccion];
  const delModulo = Array.from(doc.querySelectorAll('[data-gemini-id]'))
    .filter((el) => esDelModulo(el.getAttribute('data-gemini-id') || '', objetivo.modulo)) as HTMLElement[];
  if (delModulo.length === 0) return [];
  let comun: HTMLElement | null = delModulo[0];
  for (let i = 1; i < delModulo.length && comun; i++) {
    while (comun && !comun.contains(delModulo[i])) comun = comun.parentElement;
  }
  if (comun && comun.tagName !== 'BODY' && comun.tagName !== 'HTML') return [comun];
  return delModulo;
};

/** Oculta un elemento, o lo vuelve a mostrar si ya estaba oculto. */
export const alternarOculto = (el: HTMLElement): void => {
  if (el.getAttribute('data-gemini-hidden') === 'true') {
    el.removeAttribute('data-gemini-hidden');
    el.style.removeProperty('display');
  } else {
    el.setAttribute('data-gemini-hidden', 'true');
    el.style.setProperty('display', 'none', 'important');
  }
};

// ---------------------------------------------------------------------------
// Colores
// ---------------------------------------------------------------------------
/**
 * Un color escrito como código de 6 dígitos (#1a6b3c). El navegador devuelve
 * los colores en línea como "rgb(26, 107, 60)": así el panel siempre lo recibe
 * en la misma forma en que lo escribió y puede mostrarlo en su cuadro. Lo que
 * no es un color concreto se devuelve tal cual.
 */
export const colorHex = (valor: string | null | undefined): string => {
  const v = (valor || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase();
  let m = /^#([0-9a-f]{3})$/i.exec(v);
  if (m) return '#' + m[1].toLowerCase().split('').map((c) => c + c).join('');
  m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(v);
  if (m && (m[4] === undefined || parseFloat(m[4]) >= 1)) {
    return '#' + [m[1], m[2], m[3]].map((n) => Math.round(parseFloat(n)).toString(16).padStart(2, '0')).join('');
  }
  return v;
};

// ---------------------------------------------------------------------------
// Cuenta regresiva
// ---------------------------------------------------------------------------
/** Los números de una cuenta regresiva: los que cambia el reloj. */
export const SELECTOR_NUMEROS_DE_CUENTA = '[data-countdown-number], [data-countdown-unit], .countdown-number, .countdown-value, .flip-number, .countdown-card-value, .timer-value';

/** La cuenta regresiva completa: su identificador empieza por "countdown" y trae la fecha o los números. */
export const esCuentaRegresiva = (el: HTMLElement): boolean =>
  (el.getAttribute('data-gemini-id') || '').startsWith('countdown')
  && (el.hasAttribute('data-countdown-target') || !!el.querySelector(SELECTOR_NUMEROS_DE_CUENTA));

/**
 * Los números de la cuenta y, junto a cada uno, su rótulo ("días", "horas").
 * Cada diseño acomoda la cuenta a su manera, así que el rótulo se busca primero
 * junto a su número.
 */
export const partesDeCuenta = (el: HTMLElement): { numeros: HTMLElement[]; rotulos: HTMLElement[] } => {
  // Solo las hojas: a veces "[data-countdown-unit]" envuelve al número.
  const numeros = (Array.from(el.querySelectorAll(SELECTOR_NUMEROS_DE_CUENTA)) as HTMLElement[])
    .filter((n) => !n.querySelector(SELECTOR_NUMEROS_DE_CUENTA));
  const rotulos: HTMLElement[] = [];
  const esRotulo = (c: Element | null): c is HTMLElement => {
    if (!c || c === el || rotulos.includes(c as HTMLElement) || c.querySelector(SELECTOR_NUMEROS_DE_CUENTA)) return false;
    const texto = (c.textContent || '').trim();
    return texto.length > 0 && texto.length <= 24 && !/^\s*\d+\s*$/.test(texto);
  };
  for (const numero of numeros) {
    const caja = numero.parentElement;
    const candidatos: Element[] = [];
    if (caja && caja !== el) {
      // El rótulo dentro de la misma caja (la tarjeta o la fila del número)…
      candidatos.push(...Array.from(caja.querySelectorAll('[data-countdown-label], .countdown-label, .unit-label, small, .label')));
      // …o el texto que sigue al número dentro de esa caja.
      for (let s = numero.nextElementSibling; s && candidatos.length < 6; s = s.nextElementSibling) candidatos.push(s);
    }
    // …o lo que viene después de la caja del número.
    for (let s = caja && caja !== el ? caja.nextElementSibling : numero.nextElementSibling; s && s !== el && candidatos.length < 8; s = s.nextElementSibling) candidatos.push(s);
    const rotulo = candidatos.find(esRotulo);
    if (rotulo) rotulos.push(rotulo);
  }
  return { numeros, rotulos };
};

/** Dónde se guarda cómo tenía su color cada número o rótulo en el diseño. */
const ATTR_COLOR_DE_CUENTA = 'data-editor-color-cuenta';

/** El color puesto a esa parte de la cuenta (vacío si no es el mismo en todas) y si se cambió. */
export const colorDeParte = (nodos: HTMLElement[]): { color: string; cambiado: boolean } => {
  const primero = nodos.length ? nodos[0].style.getPropertyValue('color') : '';
  const igual = nodos.length > 0 && nodos.every((n) => n.style.getPropertyValue('color') === primero);
  return { color: igual ? colorHex(primero) : '', cambiado: nodos.some((n) => n.hasAttribute(ATTR_COLOR_DE_CUENTA)) };
};

/** Cambia el color de los números o de los rótulos; con vacío vuelve cada uno al color del diseño. */
export const ponerColorDeParte = (nodos: HTMLElement[], color: string): void => {
  for (const n of nodos) {
    const previo = n.getAttribute(ATTR_COLOR_DE_CUENTA);
    if (color) {
      if (previo === null) n.setAttribute(ATTR_COLOR_DE_CUENTA, n.style.getPropertyValue('color'));
      n.style.setProperty('color', color, 'important');
    } else if (previo !== null) {
      if (previo) n.style.setProperty('color', previo); else n.style.removeProperty('color');
      n.removeAttribute(ATTR_COLOR_DE_CUENTA);
    }
  }
};

/** La fecha de la cuenta tal como está escrita ("2027-01-01T18:30"), sin cambiar de zona horaria. */
export const fechaDeCuenta = (raw: string | null | undefined): string => {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec((raw || '').trim());
  return m ? `${m[1]}T${m[2] || '00'}:${m[3] || '00'}` : '';
};

/** La fecha de la cuenta cuando el diseño solo la trae escrita dentro de un script. */
export const fechaDeCuentaEnCodigo = (codigo: string): string => {
  if (!codigo) return '';
  const m = /countdown[_-]?target\s*[:=]\s*['"]?(\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?)?)/i.exec(codigo)
    || /new\s+Date\s*\(\s*['"](\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?)?)/i.exec(codigo);
  return fechaDeCuenta(m ? m[1] : '');
};

const MESES_CORTOS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Cambia la fecha de la cuenta donde el diseño la tenga escrita dentro de un
 * script ("countdown_target = '2027-01-01'" o "new Date('2027-01-01')").
 * Solo se tocan los scripts que hablan de la cuenta: los demás conservan sus
 * propias fechas.
 */
export const conFechaDeCuentaEnTexto = (texto: string, fecha: string): string => {
  if (!texto || !fecha || !/countdown/i.test(texto)) return texto;
  let out = texto
    .replace(/(new\s+Date\s*\(\s*['"])(\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?[^'"]*?)(['"]\s*\))/gi, `$1${fecha}$3`)
    .replace(/(countdown[_-]?target\s*[:=]\s*['"]?)(\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?)?)/gi, `$1${fecha}`);
  // "new Date('Jan 1, 2027 18:30:00')": el mes va escrito con letras.
  const [dia, hora = '00:00'] = fechaDeCuenta(fecha).split('T');
  const [anio, mes, numero] = dia.split('-').map(Number);
  if (anio && mes && numero) {
    out = out.replace(/(new\s+Date\s*\(\s*["'])([A-Z][a-z]{2}\s+\d{1,2},\s+\d{4}\s+\d{2}:\d{2}:\d{2})(["']\s*\))/gi, `$1${MESES_CORTOS[mes - 1]} ${numero}, ${anio} ${hora}:00$3`);
  }
  return out;
};
