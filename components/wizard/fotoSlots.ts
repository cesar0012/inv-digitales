/**
 * Espacios de foto de una invitación: dónde van las fotos (retratos, fondos de
 * sección…) y cómo se cambian por las de la persona.
 *
 * Es lógica sin React, en un archivo propio, para probarla sola:
 * ver scripts/_test-fotos-asistente.mjs.
 */

/** Etiqueta legible de cada módulo para mostrar al usuario. */
export const ETIQUETAS_MODULO: Record<string, string> = {
  portada: 'Portada', padres: 'Papás y familia', padrinos: 'Padrinos', corte: 'Corte de honor',
  ubicacion: 'Ubicación', itinerario: 'Programa', vestimenta: 'Vestimenta', regalos: 'Regalos',
  galeria: 'Galería', confirmacion: 'Confirmación', countdown: 'Cuenta regresiva', detalles: 'Detalles'
};

export const MODULE_NAMES: Record<string, string> = {
  portada: 'Portada', countdown: 'Cuenta regresiva', padres: 'Papás y familia', padrinos: 'Padrinos', corte: 'Corte / cortejo',
  ubicacion: 'Ubicación', itinerario: 'Programa', vestimenta: 'Vestimenta', regalos: 'Regalos', galeria: 'Galería', confirmacion: 'Confirmación', detalles: 'Detalles'
};
export const MODULE_NAMES_EN: Record<string, string> = {
  portada: 'Cover', countdown: 'Countdown', padres: 'Parents & family', padrinos: 'Godparents', corte: 'Court of honor',
  ubicacion: 'Location', itinerario: 'Program', vestimenta: 'Dress code', regalos: 'Gifts', galeria: 'Gallery', confirmacion: 'RSVP', detalles: 'Details'
};

export interface FotoSlot {
  idx: number;
  /** Sección a la que pertenece (portada, padrinos, corte…). */
  tipo: string;
  etiqueta: string;
  url: string;
  /** Es el fondo de su sección (no la foto de una persona). */
  fondo: boolean;
}

/**
 * Cuántos espacios de foto muestra una sección. Los de personas (padrinos,
 * corte…) se ajustan a lo que la persona fue llenando: si puso un padrino,
 * aparece UNA foto de padrino. Las demás secciones no se limitan.
 */
const filasConDatos = (valor: unknown): number => (Array.isArray(valor)
  ? valor.filter((fila) => fila && typeof fila === 'object'
    && Object.values(fila as Record<string, unknown>).some((v) => (typeof v === 'boolean' ? v : String(v ?? '').trim() !== ''))).length
  : 0);

export const limiteDeFotos = (tipo: string, data: Record<string, unknown>): number => {
  const raiz = tipo.toLowerCase();
  if (raiz === 'portada') return 1;
  if (!esSeccionDePersonas(raiz)) return Infinity;
  const d = data || {};
  // El límite de fotos de una sección de personas es el número de personas
  // capturadas. Antes se devolvía solo el primer arreglo encontrado: con
  // damas + chambelanes, o con papás de ambos lados, el límite quedaba corto.
  if (raiz === 'padres') {
    if (Array.isArray(d.padres)) return filasConDatos(d.padres);
    return filasConDatos(d.padres_novia) + filasConDatos(d.padres_novio);
  }
  if (raiz === 'padrinos') return filasConDatos(d.padrinos);
  if (raiz === 'corte') return filasConDatos(d.damas) + filasConDatos(d.chambelanes);
  let total = 0;
  let encontrado = false;
  for (const [clave, valor] of Object.entries(d)) {
    const c = clave.toLowerCase();
    if (!Array.isArray(valor) || !/padrino|madrina|chambelan|dama|corte|persona|acompan/.test(c)) continue;
    encontrado = true;
    total += filasConDatos(valor);
  }
  return encontrado ? total : Infinity; // el evento no tiene ese grupo de personas
};

const esSeccionDePersonas = (raiz: string) => /padre|madre|padrino|madrina|chambelan|dama|corte|familia|papa|mama|festejad|novi|anfitrion|acompan/.test(raiz);

/**
 * Los espacios que se le muestran a la persona, en orden: se aplican los
 * límites por sección a los espacios detectados.
 */
export const slotsVisibles = (todos: FotoSlot[], data: Record<string, unknown>): FotoSlot[] => {
  const usados: Record<string, number> = {};
  return todos.filter((slot) => {
    const limite = limiteDeFotos(slot.tipo, data);
    // El fondo de una sección de personas no es la foto de nadie: mientras la
    // sección lleve fotos, también se ofrece. Si no, su foto de stock quedaba
    // publicada sin que hubiera forma de cambiarla desde el asistente.
    if (slot.fondo && esSeccionDePersonas(slot.tipo.toLowerCase()) && limite > 0) return true;
    usados[slot.tipo] = (usados[slot.tipo] || 0) + 1;
    return usados[slot.tipo] <= limite;
  });
};

// Una foto de STOCK o ya reemplazada se reconoce por su src: los módulos del
// rack resuelven sus placeholders con imágenes de /img/<evento>/… (URL local)
// o con data:base64. Antes solo se detectaba loremflickr y, al no quedar
// ninguna, el panel decía "Este diseño no tiene espacios de foto
// reemplazables" aunque la invitación estuviera llena de fotos.
const SRC_REEMPLAZABLE = /^(?:\/img\/|data:image\/|https?:\/\/loremflickr\.com\/)/i;
// Fondos en style inline: una foto de stock o una imagen de mapa de bits ya
// incrustada. Los adornos vectoriales (data:image/svg+xml) no son fotos.
const RX_FONDO_INLINE = /loremflickr|url\(['"]?data:image\/(?:png|jpe?g|webp|avif|gif)/i;
const RX_URL_FONDO = /url\(['"]?(?:https?:\/\/loremflickr\.com\/[^'"')]+|data:image\/[^'"')]+)['"]?\)/i;
// Fondos dentro de una hoja de estilo: la dirección de loremflickr, o un
// url(…) con imagen incrustada CON SU comilla de cierre si la trae (así la
// sustitución no deja la comilla duplicada: url('…'') rompía toda la regla).
const RX_FONDO_CSS = /loremflickr\.com[^'"')]+|url\(['"]?data:image\/(?:png|jpe?g|webp|avif|gif)[^'"')]*['"]?/g;

interface LugarDeFoto {
  tipo: string;
  etiqueta: string;
  url: string;
  fondo: boolean;
  poner: (foto: string) => void;
}

/** Dice si lo que empieza en `hasta` pertenece a una regla `background…: url(…)`.
 *  Solo esos fondos son fotos de sección; las texturas y marcos que también
 *  van como imagen se quedan como el diseño los trae. */
const esDeclaracionDeFondo = (css: string, hasta: number): boolean => {
  const inicio = Math.max(css.lastIndexOf(';', hasta - 1), css.lastIndexOf('{', hasta - 1)) + 1;
  return /^\s*background(?:-image)?\s*:[^;{}]*$/i.test(css.slice(inicio, hasta));
};

/**
 * Recorre la invitación y devuelve, EN ORDEN, cada lugar donde va una foto:
 * por sección, sus <img> reemplazables y sus fondos en style inline; al
 * final, los fondos declarados en las hojas de estilo. Detección y reemplazo
 * usan este mismo recorrido, así la foto N va siempre al espacio N.
 */
const recorrerLugares = (html: string, lang: string): { lugares: LugarDeFoto[]; aplicar: () => string } | null => {
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const lugares: LugarDeFoto[] = [];
    const etiqueta = (tipo: string) => (lang === 'en' ? MODULE_NAMES_EN : ETIQUETAS_MODULO)[tipo] || tipo;
    const sufijoFondo = lang === 'en' ? ' (background)' : ' (fondo)';

    for (const sec of Array.from(doc.querySelectorAll('section[data-gemini-id]'))) {
      const tipo = (sec.getAttribute('data-gemini-id') || '').split('-')[0];
      sec.querySelectorAll('img').forEach((img) => {
        const src = img.getAttribute('src') || '';
        const esFoto = img.hasAttribute('data-im-photo-slot')
          || (SRC_REEMPLAZABLE.test(src) && !/^data:image\/svg\+xml/i.test(src));
        if (esFoto) {
          lugares.push({ tipo, etiqueta: etiqueta(tipo), url: src.slice(0, 60), fondo: false, poner: (foto) => img.setAttribute('src', foto) });
        }
      });
      sec.querySelectorAll<HTMLElement>('[style]').forEach((el) => {
        const style = el.getAttribute('style') || '';
        if (RX_FONDO_INLINE.test(style)) {
          // Un espacio por elemento: se cambia su primer url(...) de fondo.
          lugares.push({ tipo, etiqueta: `${etiqueta(tipo)}${sufijoFondo}`, url: '', fondo: true, poner: (foto) => el.setAttribute('style', style.replace(RX_URL_FONDO, `url('${foto}')`)) });
        }
      });
    }

    // Hojas de estilo: cada fondo de sección es un espacio. Si la hoja vive
    // dentro de una sección, el espacio lleva el nombre de esa sección.
    const hojas: { st: Element; css: string; cambios: { inicio: number; fin: number; conUrl: boolean; foto: string }[] }[] = [];
    doc.querySelectorAll('style').forEach((st) => {
      const css = st.textContent || '';
      const seccion = st.closest('section[data-gemini-id]');
      const tipo = seccion ? (seccion.getAttribute('data-gemini-id') || '').split('-')[0] : 'css';
      const cambios: { inicio: number; fin: number; conUrl: boolean; foto: string }[] = [];
      for (const m of css.matchAll(RX_FONDO_CSS)) {
        const inicio = m.index ?? 0;
        if (!esDeclaracionDeFondo(css, inicio)) continue;
        // Si el valor traía "https://" delante de loremflickr, también se va.
        const previo = css.slice(Math.max(0, inicio - 8), inicio);
        const esquema = previo.match(/https?:\/\/$/);
        const cambio = { inicio: inicio - (esquema ? esquema[0].length : 0), fin: inicio + m[0].length, conUrl: /^url\(/i.test(m[0]), foto: '' };
        cambios.push(cambio);
        lugares.push({
          tipo,
          etiqueta: tipo === 'css' ? (lang === 'en' ? 'Section background' : 'Fondo de sección') : `${etiqueta(tipo)}${sufijoFondo}`,
          url: '',
          fondo: true,
          poner: (foto) => { cambio.foto = foto; }
        });
      }
      if (cambios.length) hojas.push({ st, css, cambios });
    });

    return {
      lugares,
      aplicar: () => {
        hojas.forEach(({ st, css, cambios }) => {
          let texto = css;
          // Del final al principio: así las posiciones siguientes no se mueven.
          // Lo hallado se sustituye entero: con url( se repone el paréntesis
          // que queda después; sin url( se conservan los que ya estaban.
          [...cambios].reverse().forEach((c) => {
            if (!c.foto) return;
            texto = texto.slice(0, c.inicio) + (c.conUrl ? `url('${c.foto}'` : c.foto) + texto.slice(c.fin);
          });
          if (texto !== css) st.textContent = texto;
        });
        return '<!DOCTYPE html>\n' + doc.documentElement.outerHTML;
      }
    };
  } catch {
    return null;
  }
};

export const detectarSlots = (html: string, lang: string): FotoSlot[] => {
  const recorrido = recorrerLugares(html, lang);
  if (!recorrido) return [];
  return recorrido.lugares.map((l, idx) => ({ idx, tipo: l.tipo, etiqueta: l.etiqueta, url: l.url, fondo: l.fondo }));
};

/** Reemplaza cada espacio de foto (misma posición que detectarSlots) por la
 *  foto que la persona puso en él. */
export const reemplazarSlots = (html: string, fotos: (string | null)[]): string => {
  if (!fotos.some(Boolean)) return html;
  const recorrido = recorrerLugares(html, 'es');
  if (recorrido) {
    recorrido.lugares.forEach((lugar, idx) => { const foto = fotos[idx]; if (foto) lugar.poner(foto); });
    return recorrido.aplicar();
  }
  // fallback: solo loremflickr por string
  let i = 0;
  return html.replace(/https:\/\/loremflickr\.com\/[^"')\s]+/g, (url) => {
    const foto = fotos[i]; i++;
    return foto || url;
  });
};
