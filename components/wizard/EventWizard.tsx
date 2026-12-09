import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Eye, Home, Loader2, Palette, RotateCcw, Sparkles, X, AlertCircle, Wand2, Image as ImagePlus, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { festejadosDe } from '../../services/publicUrl';
import {
  ComposeReport,
  EventFormData,
  EventPack,
  EventTypeSummary,
  fillProvidedInvitation,
  getEventPack,
  getEventTypes
} from '../../services/composeService';
import { generateWebProject } from '../../services/aiService';
import { IMAGE_SOURCES } from '../../constants';
import { DynamicEventForm, initialFormData } from './DynamicEventForm';
import { useLanguage, eventLabel, EVENT_DESC_EN } from '../../i18n';

/** Comprime una imagen del cliente (máx 800px de ancho, JPEG q=0.82) y
 *  devuelve un data URI listo para incrustar en la invitación. */
const optimizarImagen = async (file: File): Promise<string> => {
  const bitmap = await createImageBitmap(file);
  const maxW = 800;
  const scale = Math.min(1, maxW / bitmap.width);
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.82);
};

/** Etiqueta legible de cada módulo para mostrar al usuario. */
const ETIQUETAS_MODULO: Record<string, string> = {
  portada: 'Portada', padres: 'Papás y familia', padrinos: 'Padrinos', corte: 'Corte de honor',
  ubicacion: 'Ubicación', itinerario: 'Programa', vestimenta: 'Vestimenta', regalos: 'Regalos',
  galeria: 'Galería', confirmacion: 'Confirmación', countdown: 'Cuenta regresiva', detalles: 'Detalles'
};

/** Detecta los espacios de imagen de la invitación: recorre el HTML base,
 *  encuentra cada placeholder loremflickr y lo asocia a su módulo (por el
 *  data-gemini-id de la sección contenedora). Devuelve la lista en orden. */
interface FotoSlot {
  idx: number;
  /** Sección a la que pertenece (portada, padrinos, corte…). */
  tipo: string;
  etiqueta: string;
  url: string;
}

/**
 * Cuántos espacios de foto muestra una sección. Los de personas (padrinos,
 * corte…) se ajustan a lo que la persona fue llenando: si puso un padrino,
 * aparece UNA foto de padrino. Las demás secciones no se limitan.
 */
const limiteDeFotos = (tipo: string, data: Record<string, unknown>): number => {
  const raiz = tipo.toLowerCase();
  if (raiz === 'portada') return 1;
  if (!/padrino|madrina|chambelan|dama|corte|familia|papa|mama|festejad|novi/.test(raiz)) return Infinity;
  for (const [clave, valor] of Object.entries(data || {})) {
    const c = clave.toLowerCase();
    if (!Array.isArray(valor) || !/padrino|madrina|chambelan|dama|corte/.test(c)) continue;
    // Solo cuentan las filas con algún dato; si el grupo está vacío, ninguna.
    return valor.filter((fila) => fila && typeof fila === 'object'
      && Object.values(fila as Record<string, unknown>).some((v) => String(v ?? '').trim() !== '')).length;
  }
  return Infinity; // el evento no tiene ese grupo de personas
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
// Fondos dentro de una hoja de estilo.
const RX_FONDO_CSS = /loremflickr\.com[^'"')]+|url\(['"]?data:image\/(?:png|jpe?g|webp|avif|gif)[^'"')]+/g;

interface LugarDeFoto {
  tipo: string;
  etiqueta: string;
  url: string;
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
        if (SRC_REEMPLAZABLE.test(src)) {
          lugares.push({ tipo, etiqueta: etiqueta(tipo), url: src.slice(0, 60), poner: (foto) => img.setAttribute('src', foto) });
        }
      });
      sec.querySelectorAll<HTMLElement>('[style]').forEach((el) => {
        const style = el.getAttribute('style') || '';
        if (RX_FONDO_INLINE.test(style)) {
          // Un espacio por elemento: se cambia su primer url(...) de fondo.
          lugares.push({ tipo, etiqueta: `${etiqueta(tipo)}${sufijoFondo}`, url: '', poner: (foto) => el.setAttribute('style', style.replace(RX_URL_FONDO, `url('${foto}')`)) });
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

const detectarSlots = (html: string, lang: string): FotoSlot[] => {
  const recorrido = recorrerLugares(html, lang);
  if (!recorrido) return [];
  return recorrido.lugares.map((l, idx) => ({ idx, tipo: l.tipo, etiqueta: l.etiqueta, url: l.url }));
};

/** Reemplaza cada espacio de foto (misma posición que detectarSlots) por la
 *  foto que la persona puso en él. */
const reemplazarSlots = (html: string, fotos: (string | null)[]): string => {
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

/**
 * Creación combinada, generación en paralelo:
 *   1. Elige el evento (paquete de conocimiento).
 *   2. "Tu estilo": describe lo que quiere + colores → CONTINUAR (sin loading).
 *   3. "Datos y vista previa": el usuario llena el formulario MIENTRAS la
 *      generación agéntica corre en background. El preview muestra el
 *      progreso y en cuanto la base está lista se rellena con los datos ya
 *      escritos. Si el usuario termina antes, "Abrir en el editor" espera
 *      a que la generación concluya y entra directo.
 */

export interface WizardResult {
  html: string;
  eventLabel: string;
  designLabel: string;
  primaryColor: string;
  secondaryColor: string;
  /** Nombres de quienes se festejan: con ellos el enlace público dice "boda-de-ana-y-luis-7k2q". */
  festejados: string[];
}

interface Props {
  token: string;
  purchaseId: string;
  generationAvailable: number | null;
  onCreated: (result: WizardResult) => void;
  onUseClassic: () => void;
}

type Step = 'event' | 'brief' | 'details';

interface Saved {
  savedAt?: number;
  step: Step;
  eventType: string;
  brief: string;
  data: EventFormData;
  colors: { custom: boolean; primary: string; secondary: string };
}

const storageKey = (purchaseId: string) => `im_wizard_${purchaseId || 'nuevo'}`;
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const load = (key: string): Saved | null => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw) as Saved;
    if (!value.savedAt || Date.now() - value.savedAt > MAX_AGE_MS) {
      localStorage.removeItem(key);
      return null;
    }
    return value;
  } catch {
    return null;
  }
};
const save = (key: string, value: Saved | null) => {
  try {
    if (value) localStorage.setItem(key, JSON.stringify({ ...value, savedAt: Date.now() }));
    else localStorage.removeItem(key);
  } catch { /* noop */ }
};

const LEGACY_EVENT: Record<string, string> = {
  quinceanera: 'XV Años', boda: 'Boda', bautizo: 'Bautizo', comunion: 'Primera Comunión',
  confirmacion: 'Confirmación', cumpleanos: 'Cumpleaños', baby_shower: 'Baby Shower', otro: 'Otro'
};

const MODULE_NAMES: Record<string, string> = {
  portada: 'Portada', countdown: 'Cuenta regresiva', padres: 'Papás y familia', padrinos: 'Padrinos', corte: 'Corte / cortejo',
  ubicacion: 'Ubicación', itinerario: 'Programa', vestimenta: 'Vestimenta', regalos: 'Regalos', galeria: 'Galería', confirmacion: 'Confirmación', detalles: 'Detalles'
};
const MODULE_NAMES_EN: Record<string, string> = {
  portada: 'Cover', countdown: 'Countdown', padres: 'Parents & family', padrinos: 'Godparents', corte: 'Court of honor',
  ubicacion: 'Location', itinerario: 'Program', vestimenta: 'Dress code', regalos: 'Gifts', galeria: 'Gallery', confirmacion: 'RSVP', detalles: 'Details'
};

/** Motivos por los que el servidor omite una sección, en inglés. */
const MOTIVO_SIN_SECCION = 'El diseño no tiene esta sección.';
const MOTIVO_EN: Record<string, string> = {
  'Tu plan no incluye confirmación de asistencia (RSVP).': 'Your plan does not include RSVP.',
  'Sin datos para esta sección.': 'No details for this section.',
  'No se pidió.': 'Not requested.',
  [MOTIVO_SIN_SECCION]: 'The design has no such section.',
  'El diseño no tiene espacio para estos datos.': 'The design has no room for these details.',
  'La sección no tiene nada que mostrar con tus datos.': 'The section has nothing to show with your details.'
};
const Steps: React.FC<{ step: Step }> = ({ step }) => {
  const { t } = useLanguage();
  const items: [Step, string][] = [['event', t('wiz.step1')], ['brief', t('wiz.step2')], ['details', t('wiz.step3')]];
  const idx = items.findIndex(([s]) => s === step);
  return (
    <ol className="flex items-center gap-2 text-sm" aria-label={t('wiz.steps')}>
      {items.map(([s, label], i) => (
        <li key={s} className="flex items-center gap-2">
          <span className={`w-7 h-7 rounded-full flex items-center justify-center font-semibold ${i < idx ? 'bg-pink-600 text-white' : i === idx ? 'bg-pink-100 text-pink-700 ring-2 ring-pink-400' : 'bg-gray-100 text-gray-400'}`} aria-current={i === idx ? 'step' : undefined}>
            {i < idx ? <Check className="w-4 h-4" /> : i + 1}
          </span>
          <span className={`whitespace-nowrap ${i === idx ? 'text-gray-800 font-medium' : 'text-gray-400 hidden sm:inline'}`}>{label}</span>
          {i < items.length - 1 && <span className="w-6 h-px bg-gray-300" aria-hidden="true" />}
        </li>
      ))}
    </ol>
  );
};

// Sugerencias de estilo según el tipo de evento: ayudan a quien no sabe qué
// escribir. Antes eran cuatro frases iguales para cualquier evento (bodas y
// quinceañeras veían lo mismo). Si el evento no está en la lista, se usan las generales.
const ESTILOS_GENERALES = {
  es: ['Elegante y romántico, con flores doradas y tonos pastel', 'Moderno y minimalista, mucho espacio en blanco y tipografía fina', 'Boho con terracota, hojas de palma y madera', 'Clásico con azul marino, dorado y detalles de lazo'],
  en: ['Elegant and romantic, with golden flowers and pastel tones', 'Modern and minimalist, lots of white space and fine typography', 'Boho with terracotta, palm leaves and wood', 'Classic with navy blue, gold and ribbon details']
};
const ESTILOS_BODA = {
  es: ['Elegante y romántico, con flores y tonos empolvados', 'Rústico y cálido, con madera, hojas verdes y terracota', 'Clásico con blanco, dorado y letra caligráfica', 'Moderno y minimalista, mucho espacio en blanco'],
  en: ['Elegant and romantic, with flowers and dusty tones', 'Rustic and warm, with wood, green leaves and terracotta', 'Classic with white, gold and calligraphy', 'Modern and minimalist, lots of white space']
};
const ESTILOS_XV = {
  es: ['De princesa, con rosa, dorado y brillos', 'Elegante y moderno, con azul marino y dorado', 'Boho con terracota, hojas de palma y madera', 'Fabuloso, con morado, plata y destellos'],
  en: ['Princess style, with pink, gold and sparkles', 'Elegant and modern, with navy blue and gold', 'Boho with terracotta, palm leaves and wood', 'Fabulous, with purple, silver and glitter']
};
const ESTILOS_RELIGIOSO = {
  es: ['Tierno y sereno, con blanco, celeste y una paloma', 'Clásico y delicado, con marfil, dorado y flores blancas', 'Sencillo y luminoso, con acuarela suave'],
  en: ['Sweet and serene, with white, light blue and a dove', 'Classic and delicate, with ivory, gold and white flowers', 'Simple and bright, with soft watercolor']
};
const ESTILOS_NINO = {
  es: ['Divertido y colorido, con animales o superhéroes', 'Alegre, con globos, confeti y colores vivos', 'Deportivo, con cancha y balones de su equipo favorito'],
  en: ['Fun and colorful, with animals or superheroes', 'Cheerful, with balloons, confetti and bright colors', 'Sporty, with a court and balls from their favorite team']
};
const ESTILOS_NINA = {
  es: ['Mágico y rosa, con unicornios o princesas', 'Colorido y alegre, con arcoíris, globos y confeti', 'Dulce, con pasteles, flores y tonos pastel'],
  en: ['Magical and pink, with unicorns or princesses', 'Colorful and cheerful, with rainbows, balloons and confetti', 'Sweet, with cakes, flowers and pastel tones']
};
const ESTILOS_BABY = {
  es: ['Dulce y tierno, con tonos pastel y detalles de bebé', 'Elegante y delicado, con flores suaves y dorado', 'Amoroso, con animalitos y colores neutros', 'Moderno y minimalista, con mucho blanco y una nota de color'],
  en: ['Sweet and tender, with pastel tones and baby details', 'Elegant and delicate, with soft flowers and gold', 'Loving, with little animals and neutral colors', 'Modern and minimalist, with lots of white and a touch of color']
};
const SUGERENCIAS_POR_EVENTO: Record<string, { es: string[]; en: string[] }> = {
  'boda-tradicional': ESTILOS_BODA, 'boda-americana': ESTILOS_BODA, 'boda': ESTILOS_BODA, 'boda-gay-h': ESTILOS_BODA, 'boda-gay-m': ESTILOS_BODA,
  'xv-anos': ESTILOS_XV, 'quinceanera': ESTILOS_XV,
  'bautizo': ESTILOS_RELIGIOSO, 'comunion': ESTILOS_RELIGIOSO, 'confirmacion': ESTILOS_RELIGIOSO,
  'cumpleanos-nino': ESTILOS_NINO, 'cumpleanos-nina': ESTILOS_NINA, 'cumpleanos': ESTILOS_GENERALES,
  'baby-shower': ESTILOS_BABY, 'baby_shower': ESTILOS_BABY,
  'otro': ESTILOS_GENERALES
};

/** Las sugerencias de estilo para un tipo de evento (sin acentos ni mayúsculas en la clave). */
export const sugerenciasDeEstilo = (eventId: string, lang: 'es' | 'en'): string[] => {
  const clave = (eventId || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return (SUGERENCIAS_POR_EVENTO[clave] || ESTILOS_GENERALES)[lang];
};

export const EventWizard: React.FC<Props> = ({ token, purchaseId, generationAvailable, onCreated, onUseClassic }) => {
  const { lang, t } = useLanguage();
  const navigate = useNavigate();
  /** Un texto en el idioma elegido. */
  const tx = (es: string, en: string) => (lang === 'en' ? en : es);
  const key = storageKey(purchaseId);
  const saved = useMemo(() => load(key), [key]);

  const [step, setStep] = useState<Step>(saved?.step === 'details' ? 'brief' : (saved?.step || 'event'));
  const [eventTypes, setEventTypes] = useState<EventTypeSummary[]>([]);
  const [eventType, setEventType] = useState(saved?.eventType || '');
  const [pack, setPack] = useState<EventPack | null>(null);
  const [brief, setBrief] = useState(saved?.brief || '');
  const [data, setData] = useState<EventFormData>(saved?.data || {});
  const [colors, setColors] = useState(saved?.colors || { custom: false, primary: '#d16a8a', secondary: '#eda7bc' });
  const [baseHtml, setBaseHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ html: string; missing: { key: string; label: string }[]; report: ComposeReport; traduccion: { completa: boolean } | null } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [showPreviewMobile, setShowPreviewMobile] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [fotos, setFotos] = useState<(string | null)[]>([]);
  const [fotoLoading, setFotoLoading] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const fotosInputRef = useRef<HTMLInputElement | null>(null);
  const fotosTargetSlot = useRef<number | null>(null);
  /** Todos los espacios que trae el diseño. Las fotos se guardan por su posición aquí. */
  const [todosLosSlots, setTodosLosSlots] = useState<FotoSlot[]>([]);
  /** Los que se muestran: según lo que la persona ha llenado (ver limiteDeFotos). */
  const slots = useMemo(() => {
    const usados: Record<string, number> = {};
    return todosLosSlots.filter((slot) => {
      const limite = limiteDeFotos(slot.tipo, data);
      usados[slot.tipo] = (usados[slot.tipo] || 0) + 1;
      return usados[slot.tipo] <= limite;
    });
  }, [todosLosSlots, data]);
  // La generación corre en background: el promise y el resultado viven en
  // refs para que finish() pueda esperarlos sin depender del estado React.
  const genPromiseRef = useRef<Promise<string | null> | null>(null);
  const genResultRef = useRef<string | null>(null);

  useEffect(() => {
    if (!showPreviewMobile) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setShowPreviewMobile(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showPreviewMobile]);

  useEffect(() => {
    save(key, { step: step === 'details' ? 'brief' : step, eventType, brief, data, colors });
  }, [key, step, eventType, brief, data, colors]);

  useEffect(() => {
    getEventTypes(token).then(setEventTypes).catch((e) => setError(e.message));
  }, [token]);

  useEffect(() => {
    if (!eventType) return;
    let current = true;
    setLoading(true);
    getEventPack(eventType, token)
      .then((p) => {
        if (!current) return;
        setPack(p);
        const inicial = initialFormData(p);
        setData((prev) => {
          const fusion: EventFormData = { ...inicial };
          for (const k of Object.keys(prev)) {
            const v = prev[k];
            if (Array.isArray(inicial[k])) fusion[k] = Array.isArray(v) ? v : inicial[k];
            else if (typeof v === typeof inicial[k]) fusion[k] = v;
          }
          return fusion;
        });
      })
      .catch((e) => { if (current) setError(e.message); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [eventType, token]);

  const preferences = colors.custom ? { primaryColor: colors.primary, secondaryColor: colors.secondary } : {};

  /** HTML con las fotos del cliente aplicadas — se usa en el preview Y al finalizar. */
  const htmlConFotos = useMemo(() => {
    if (!baseHtml) return null;
    if (!fotos.some(Boolean)) return baseHtml;
    return reemplazarSlots(baseHtml, fotos);
  }, [baseHtml, fotos]);

  // Vista previa en vivo: usa el HTML CON las fotos del cliente aplicadas
  // para que se vean en tiempo real, no solo al finalizar.
  useEffect(() => {
    if (step !== 'details' || !htmlConFotos || !eventType) return;
    const t = setTimeout(() => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setPreviewLoading(true);
      fillProvidedInvitation({ html: htmlConFotos, eventType, data, preferences, purchaseId, language: lang }, token, ctrl.signal)
        .then((r) => setPreview({ html: r.html, missing: r.missing, report: r.report, traduccion: r.traduccion ?? null }))
        .catch((e) => { if (e.name !== 'AbortError') setError(e.message); })
        .finally(() => { if (abortRef.current === ctrl) setPreviewLoading(false); });
    }, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, htmlConFotos, eventType, data, colors, purchaseId, token]);

  const missingKeys = useMemo(() => new Set((preview?.missing || []).map((m) => m.key)), [preview]);

  const chooseEvent = (id: string) => {
    if (id !== eventType) {
      setEventType(id);
      setPack(null);
      setData({});
      setBaseHtml(null);
      setPreview(null);
      setGenError(null);
      genPromiseRef.current = null;
      genResultRef.current = null;
    }
    setStep('brief');
  };

  const startOver = () => {
    save(key, null);
    setStep('event');
    setEventType('');
    setBrief('');
    setBaseHtml(null);
    setData({});
    setPreview(null);
    setGenError(null);
    genPromiseRef.current = null;
    genResultRef.current = null;
  };

  /**
   * "Continuar" del paso 2: arranca la generación agéntica EN BACKGROUND y
   * pasa inmediatamente al paso 3. El usuario llena datos mientras tanto;
   * el preview aparece en cuanto la base esté lista.
   */
  const startGeneration = () => {
    if (!brief.trim() || !eventType || !pack) return;
    if (generationAvailable !== null && generationAvailable < 1) {
      setError(tx('No tienes créditos de generación disponibles en este plan.', 'This plan has no design credits left.'));
      return;
    }
    setGenerating(true);
    setGenError(null);
    setError(null);
    setBaseHtml(null);
    setPreview(null);
    genResultRef.current = null;

    // Cambiar de paso INMEDIATAMENTE — sin pantalla de carga.
    setStep('details');

    const imageSource = IMAGE_SOURCES.find((s) => s.id === 'loremflickr') || IMAGE_SOURCES[0];
    const prompt = `Invitación de ${pack.label}. Estilo y deseos del cliente: ${brief.trim()}`;
    const editorConfig = {
      eventType: LEGACY_EVENT[eventType] || pack.label,
      theme: '',
      primaryColor: colors.custom ? colors.primary : '',
      secondaryColor: colors.custom ? colors.secondary : '',
      visualStyle: '',
      mood: ''
    };

    genPromiseRef.current = (async () => {
      try {
        const html = await generateWebProject(prompt, imageSource, [], editorConfig, undefined, purchaseId || undefined);
        if (!html || html.length < 200) throw new Error(tx('La generación devolvió una invitación vacía.', 'The design came back empty.'));
        genResultRef.current = html;
        setBaseHtml(html); // dispara el preview automáticamente
        return html;
      } catch (e) {
        const msg = (e as Error).message || tx('No se pudo generar el diseño base.', 'The base design could not be generated.');
        setGenError(msg);
        return null;
      } finally {
        setGenerating(false);
      }
    })();
  };

  /** Detecta los slots cuando la base llega. */
  useEffect(() => {
    if (!baseHtml) { setTodosLosSlots([]); setFotos([]); return; }
    const detectados = detectarSlots(baseHtml, lang);
    setTodosLosSlots(detectados);
    setFotos(new Array(detectados.length).fill(null));
  }, [baseHtml]);

  /** Sube una foto para un espacio específico (o el primer espacio vacío que
   *  la persona ve, si no se indica). */
  const subirFoto = async (file: File, slotIdx?: number) => {
    if (!/^image\//.test(file.type)) return;
    // La posición es la del espacio en la lista completa (todosLosSlots), no
    // la de la lista visible: con espacios ocultos de padrinos, el último
    // visible puede tener una posición mayor que el total de visibles.
    const primeroVacio = slots.find((s) => fotos[s.idx] === null)?.idx;
    const target = slotIdx ?? primeroVacio ?? -1;
    if (target === -1 || target >= todosLosSlots.length) return;
    setFotoLoading(target);
    try {
      const dataUri = await optimizarImagen(file);
      setFotos(prev => { const next = [...prev]; next[target] = dataUri; return next; });
    } catch { /* noop */ } finally { setFotoLoading(null); }
  };

  /** Sube varias fotos: se asignan a los espacios vacíos que la persona ve,
   *  en orden. Los destinos se calculan UNA vez: si se recalcularan después
   *  de cada foto, la lista seguiría viendo vacío el espacio recién ocupado
   *  y todas las fotos caerían en el mismo. */
  const subirVarias = async (files: FileList | File[]) => {
    const imgs = Array.from(files).filter((f) => /^image\//.test(f.type));
    const tomados = new Set(fotos.map((f, i) => (f ? i : -1)).filter((i) => i >= 0));
    const libres: number[] = [];
    for (const s of slots) {
      if (tomados.has(s.idx)) continue;
      tomados.add(s.idx);
      libres.push(s.idx);
    }
    for (let i = 0; i < imgs.length && i < libres.length; i++) {
      await subirFoto(imgs[i], libres[i]);
    }
  };

  const quitarFoto = (slotIdx: number) => {
    setFotos(prev => { const next = [...prev]; next[slotIdx] = null; return next; });
  };

  /** Cierre: espera la generación si sigue corriendo, luego llena y abre editor. */
  const finish = async () => {
    if (!eventType || !pack) return;
    setFinishing(true);
    setError(null);
    try {
      let html = htmlConFotos ?? genResultRef.current;
      // El usuario fue más rápido que la generación: esperarla.
      if (!html && genPromiseRef.current) {
        html = await genPromiseRef.current;
        if (html && fotos.some(Boolean)) html = reemplazarSlots(html, fotos);
      }
      if (!html) {
        throw new Error(genError || tx('El diseño no pudo generarse. Vuelve a "Tu estilo" e intenta de nuevo.', 'The design could not be generated. Go back to "Your style" and try again.'));
      }
      const r = await fillProvidedInvitation({ html, eventType, data, preferences, purchaseId, language: lang }, token);
      save(key, null);
      onCreated({
        html: r.html,
        eventLabel: pack.label,
        designLabel: 'Diseño personalizado',
        primaryColor: colors.custom ? colors.primary : '#f472b6',
        secondaryColor: colors.custom ? colors.secondary : '#fb7185',
        festejados: festejadosDe(data)
      });
    } catch (e) {
      const err = e as Error & { missing?: { key: string; label: string }[] };
      setError(err.missing?.length ? `${tx('Faltan datos: ', 'Missing details: ')}${err.missing.map((m) => m.label).join(', ')}` : err.message);
    } finally {
      setFinishing(false);
    }
  };

  const colorPicker = (
    <section className="bg-white/80 rounded-3xl border border-pink-200 shadow-sm p-5 flex flex-col gap-3" aria-labelledby="t-colors">
      <h3 id="t-colors" className="text-lg font-bold text-gray-800 flex items-center gap-2"><Palette className="w-5 h-5 text-pink-600" /> {tx('Colores', 'Colors')}</h3>
      <label className="flex items-center gap-2 text-sm"><input type="radio" name="colors" checked={!colors.custom} onChange={() => setColors({ ...colors, custom: false })} className="accent-pink-500" /> {tx('Que el diseño los elija', 'Let the design choose')}</label>
      <label className="flex items-center gap-2 text-sm"><input type="radio" name="colors" checked={colors.custom} onChange={() => setColors({ ...colors, custom: true })} className="accent-pink-500" /> {tx('Personalizar', 'Customize')}</label>
      {colors.custom && (
        <div className="flex gap-4">
          <label className="flex items-center gap-2 text-sm">{tx('Principal', 'Main')} <input type="color" value={colors.primary} onChange={(e) => setColors({ ...colors, primary: e.target.value })} /></label>
          <label className="flex items-center gap-2 text-sm">{tx('Acento', 'Accent')} <input type="color" value={colors.secondary} onChange={(e) => setColors({ ...colors, secondary: e.target.value })} /></label>
        </div>
      )}
    </section>
  );

  // Fotos ya puestas en espacios visibles.
  const asignadas = slots.filter((s) => fotos[s.idx]).length;
  const nombreModulo = (tipo: string) => (lang === 'en' ? MODULE_NAMES_EN : MODULE_NAMES)[tipo] || tipo;
  // Lo que el cliente llenó pero el diseño no tiene va aparte: es lo único que
  // requiere hacer algo (agregar la sección en el editor).
  const omitidos = preview?.report?.skipped || [];
  const faltantesEnDiseno = omitidos.filter((s) => s.reason === MOTIVO_SIN_SECCION);
  const demasOmitidos = omitidos.filter((s) => s.reason !== MOTIVO_SIN_SECCION);

  // El preview tiene 3 estados: generando la base → preview vivo → error de generación
  const previewPanel = (
    <div className="flex flex-col h-full bg-white rounded-3xl border border-pink-200 shadow-sm overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2 border-b border-pink-100 text-sm">
        <span className="font-semibold text-gray-700">
          {generating ? tx('Diseñando…', 'Designing…') : tx('Vista previa · tu diseño', 'Preview · your design')}
        </span>
        {(generating || previewLoading) && <Loader2 className="w-4 h-4 animate-spin text-pink-600" aria-label="Trabajando" />}
      </div>

      {generating ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 min-h-[380px]">
          <div className="w-14 h-14 border-4 border-pink-200 border-t-pink-500 rounded-full animate-spin" />
          <p className="text-pink-600 font-medium">{tx('Tu invitación se está diseñando', 'Your invitation is being designed')}</p>
          <p className="text-xs text-gray-500 max-w-[220px] text-center leading-relaxed">
            {tx('Ve llenando tus datos — en cuanto el diseño esté listo aparecerá aquí con todo lo que ya escribiste.', 'Fill in your details — as soon as the design is ready it will appear here with everything you have written.')}
          </p>
          <div className="mt-2 w-32 h-1.5 bg-pink-100 rounded-full overflow-hidden">
            <div className="h-full bg-gradient-to-r from-pink-400 to-pink-600 rounded-full animate-pulse" style={{ width: '60%' }} />
          </div>
        </div>
      ) : genError ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 min-h-[380px]">
          <AlertCircle className="w-10 h-10 text-red-400" />
          <p className="text-red-600 text-sm font-medium text-center">{genError}</p>
          <button type="button" onClick={() => { setStep('brief'); setGenError(null); }} className="px-4 py-2 bg-pink-50 border border-pink-200 rounded-xl text-sm text-pink-600 hover:bg-pink-100">
            {tx('Volver a intentarlo', 'Try again')}
          </button>
        </div>
      ) : preview ? (
        <iframe title={tx('Vista previa de la invitación', 'Invitation preview')} srcDoc={preview.html} sandbox="allow-scripts" className="flex-1 w-full min-h-[480px] bg-white" />
      ) : (
        <div className="flex-1 flex items-center justify-center text-gray-400 text-sm p-6">{tx('Preparando la vista previa…', 'Preparing the preview…')}</div>
      )}

      {!generating && !genError && preview && (
        <div className="px-4 py-3 border-t border-pink-100 text-xs text-gray-600 space-y-1 max-h-40 overflow-y-auto">
          {(preview.missing || []).length > 0 && <p className="text-red-600"><b>{tx('Falta:', 'Missing:')}</b> {(preview.missing || []).map((m) => m.label).join(' · ')}</p>}
          {preview.traduccion && !preview.traduccion.completa && (
            <p className="text-amber-700">{tx('Algunos textos no pudieron traducirse al inglés y siguen en español; puedes corregirlos en el editor.', 'Some texts could not be translated into English and are still in Spanish; you can fix them in the editor.')}</p>
          )}
          {faltantesEnDiseno.length > 0 && (
            <p className="text-amber-700"><b>{tx('Tu diseño no tiene sección para:', 'Your design has no section for:')}</b> {faltantesEnDiseno.map((s) => nombreModulo(s.type)).join(', ')} {tx('(puedes agregarlas en el editor).', '(you can add them in the editor).')}</p>
          )}
          {demasOmitidos.length > 0 && (
            <p><b>{tx('No aparecerán:', 'Will not appear:')}</b> {demasOmitidos.map((s) => `${nombreModulo(s.type)} (${lang === 'en' ? (MOTIVO_EN[s.reason] || s.reason) : (s.reason || '').replace(/\.$/, '').toLowerCase()})`).join(' · ')}</p>
          )}
          {(preview.report?.warnings || []).length > 0 && <p className="text-amber-700"><b>{tx('Revisa:', 'Check:')}</b> {(preview.report?.warnings || []).map((w) => `${nombreModulo(w.type)}: ${w.kind}`).join(' · ')}</p>}
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen w-full bg-pink-50 text-gray-800">
      <header className="sticky top-0 z-30 bg-pink-50/90 backdrop-blur border-b border-pink-100">
        {/* En celular los textos de los extremos se omiten (solo ícono), para que
            el indicador de pasos no se apriete ni se corte. */}
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <button type="button" onClick={() => navigate('/')} className="flex items-center gap-2 px-3 py-2 bg-white border border-pink-200 rounded-xl text-sm text-gray-600 hover:text-pink-700 shrink-0"><Home className="w-4 h-4" /><span className="hidden sm:inline">Dashboard</span></button>
          <Steps step={step} />
          <button type="button" onClick={startOver} aria-label={tx('Empezar de nuevo', 'Start over')} title={tx('Empezar de nuevo', 'Start over')} className="flex items-center gap-2 text-sm text-gray-500 hover:text-pink-700 shrink-0"><RotateCcw className="w-4 h-4" /><span className="hidden sm:inline">{tx('Empezar de nuevo', 'Start over')}</span></button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6">
        {error && (
          <div role="alert" className="mb-4 bg-red-50 border border-red-200 text-red-600 rounded-xl p-3 flex items-center gap-2 text-sm">
            <AlertCircle className="w-4 h-4 shrink-0" /> {error}
            <button type="button" onClick={() => setError(null)} className="ml-auto" aria-label="Cerrar aviso"><X className="w-4 h-4" /></button>
          </div>
        )}

        {step === 'event' && (
          <section aria-labelledby="t-event">
            <h1 id="t-event" className="font-display text-3xl font-semibold text-gray-800 mb-1">{lang === 'en' ? 'What are you celebrating?' : '¿Qué vas a celebrar?'}</h1>
            <p className="text-gray-500 mb-6">{lang === 'en' ? 'Choose the event type. Then tell us the style and we build your invitation.' : 'Elige el tipo de evento. Después nos cuentas el estilo y armamos tu invitación.'}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {eventTypes.map((ev) => (
                <button key={ev.id} type="button" onClick={() => chooseEvent(ev.id)} className={`text-left rounded-2xl border-2 bg-white p-5 hover:border-pink-400 hover:shadow-md transition-all ${eventType === ev.id ? 'border-pink-500' : 'border-pink-100'}`}>
                  <p className="text-lg font-bold text-gray-800">{eventLabel(ev.label, lang)}</p>
                  <p className="text-sm text-gray-500 mt-1">{lang === 'en' ? (EVENT_DESC_EN[ev.id] || ev.description) : ev.description}</p>
                </button>
              ))}
            </div>
            <button type="button" onClick={onUseClassic} className="mt-8 text-sm text-gray-500 underline hover:text-pink-700">{lang === 'en' ? 'I prefer the full classic mode' : 'Prefiero el modo clásico completo'}</button>
          </section>
        )}

        {step === 'brief' && pack && (
          <section aria-labelledby="t-brief" className="max-w-3xl">
            <button type="button" onClick={() => setStep('event')} className="flex items-center gap-1 text-sm text-gray-500 hover:text-pink-700 mb-3"><ArrowLeft className="w-4 h-4" /> {lang === 'en' ? 'Change event' : 'Cambiar evento'}</button>
            <h1 id="t-brief" className="font-display text-3xl font-semibold text-gray-800 mb-1">{lang === 'en' ? 'Tell us how you want it' : 'Cuéntanos cómo la quieres'}</h1>
            <p className="text-gray-500 mb-6">{lang === 'en' ? 'Describe the style and continue — the design generates while you fill in your data.' : 'Describe el estilo y continúa — el diseño se genera mientras llenas tus datos.'}</p>
            <div className="bg-white rounded-3xl border border-pink-200 shadow-sm p-5 flex flex-col gap-4">
              <label htmlFor="brief" className="text-sm font-semibold text-gray-700">{lang === 'en' ? `Your ${eventLabel(pack.label, lang)} invitation` : `Tu invitación de ${pack.label}`}</label>
              <textarea
                id="brief"
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                rows={5}
                maxLength={1200}
                placeholder={lang === 'en' ? 'E.g. Elegant and romantic with gold accents, soft flowers, fine typography…' : 'Ej. Elegante y romántico con toques dorados, flores suaves, tipografía fina…'}
                className="w-full px-4 py-3 border border-gray-200 rounded-xl text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-pink-200 resize-y"
              />
              <div className="flex flex-wrap gap-2">
                {sugerenciasDeEstilo(eventType, lang).map((s) => (
                  <button key={s} type="button" onClick={() => setBrief(s)} className="px-3 py-1.5 text-xs bg-pink-50 border border-pink-200 rounded-full text-pink-700 hover:bg-pink-100 transition-colors">{s}</button>
                ))}
              </div>
              {generationAvailable !== null && <p className="text-xs text-gray-500">{lang === 'en' ? 'Available credits:' : 'Créditos disponibles:'} {generationAvailable}</p>}
            </div>
            <div className="mt-4">{colorPicker}</div>
            <div className="sticky bottom-0 mt-6 py-4 bg-pink-50/95 flex justify-end">
              <button type="button" disabled={!brief.trim()} onClick={startGeneration} className="px-8 py-3 bg-pink-600 disabled:opacity-40 text-white rounded-xl font-semibold shadow-lg flex items-center gap-2">
                <Wand2 className="w-5 h-5" /> {lang === 'en' ? 'Continue with my details' : 'Continuar con mis datos'}
              </button>
            </div>
          </section>
        )}

        {step === 'details' && pack && (
          <section aria-labelledby="t-details">
            <button type="button" onClick={() => { setStep('brief'); setGenError(null); if (genPromiseRef.current) { genPromiseRef.current = null; genResultRef.current = null; setGenerating(false); setBaseHtml(null); setPreview(null); } }} className="flex items-center gap-1 text-sm text-gray-500 hover:text-pink-700 mb-3">
              <ArrowLeft className="w-4 h-4" /> {lang === 'en' ? 'Back to style description' : 'Volver a describir el estilo'}
            </button>
            <h1 id="t-details" className="font-display text-3xl font-semibold text-gray-800 mb-1">
              {lang === 'en' ? `Details of your ${eventLabel(pack.label.split(' /')[0], lang)}` : `Datos de tu ${pack.label.split(' /')[0]}`}
              {generating && <span className="ml-3 text-sm font-normal text-pink-600 inline-flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" /> {lang === 'en' ? 'design in progress' : 'diseño en curso'}</span>}
            </h1>
            <p className="text-gray-500 mb-6">{lang === 'en' ? `Fill in what applies${generating ? ' — the design is generating in parallel' : ' — the preview updates as you type'}.` : `Llena lo que aplique${generating ? ' — el diseño se está generando en paralelo' : ' — la vista previa se actualiza mientras escribes'}.`}</p>
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_420px] gap-6 items-start">
              <div className="flex flex-col gap-4">
                <DynamicEventForm pack={pack} data={data} onChange={setData} missingKeys={missingKeys} lang={lang} />
                {colorPicker}
                {/* Fotos personales: slots etiquetados por sección de la invitación */}
                <section className="bg-white/80 rounded-3xl border border-pink-200 shadow-sm p-5 flex flex-col gap-3" aria-labelledby="t-fotos">
                  <h3 id="t-fotos" className="text-lg font-bold text-gray-800 flex items-center gap-2"><ImagePlus className="w-5 h-5 text-pink-600" /> {lang === 'en' ? 'Photos for your invitation' : 'Fotos de tu invitación'}</h3>
                  {generating ? (
                    <p className="text-xs text-gray-400 italic">{lang === 'en' ? 'Photo slots appear as soon as the design is ready.' : 'Los espacios aparecerán en cuanto el diseño esté listo.'}</p>
                  ) : slots.length === 0 ? (
                    <p className="text-xs text-gray-400 italic">{lang === 'en' ? 'This design has no replaceable photo slots.' : 'Este diseño no tiene espacios de foto reemplazables.'}</p>
                  ) : (
                    <>
                      <p className="text-xs text-gray-500">{lang === 'en' ? 'Each slot shows where in the invitation the photo goes. Upload one for a specific slot or several at once (assigned in order).' : 'Cada espacio muestra en qué parte de la invitación irá la foto. Sube una para un espacio específico o varias a la vez (se asignan en orden).'}</p>
                      <div className="flex flex-col gap-2">
                        {slots.map((slot) => {
                          const foto = fotos[slot.idx];
                          const cargando = fotoLoading === slot.idx;
                          return (
                            <div key={slot.idx} className={`flex items-center gap-3 rounded-xl border p-2.5 transition-colors ${foto ? 'border-emerald-200 bg-emerald-50/40' : 'border-dashed border-pink-200 bg-pink-50/20'}`}>
                              <div className="w-12 h-12 rounded-lg overflow-hidden bg-gray-100 flex items-center justify-center shrink-0 border border-gray-200">
                                {cargando ? <Loader2 className="w-5 h-5 animate-spin text-pink-600" /> :
                                 foto ? <img src={foto} alt={`${tx('Foto ', 'Photo ')}${slot.etiqueta}`} className="w-full h-full object-cover" /> :
                                 <ImagePlus className="w-4 h-4 text-gray-300" />}
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="text-xs font-semibold text-gray-700 truncate">{slot.etiqueta}</p>
                                <p className="text-[10px] text-gray-400">{foto ? tx('Foto lista — se ve en el preview', 'Photo ready — shown in the preview') : tx('Espacio de muestra (se reemplaza)', 'Sample slot (will be replaced)')}</p>
                              </div>
                              {foto ? (
                                <button type="button" onClick={() => quitarFoto(slot.idx)} className="p-2 rounded-lg text-red-400 hover:bg-red-50 transition-colors" aria-label={`${tx('Quitar foto de ', 'Remove photo from ')}${slot.etiqueta}`} title={tx('Quitar foto', 'Remove photo')}>
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              ) : (
                                <button type="button" onClick={() => { fotosTargetSlot.current = slot.idx; fotosInputRef.current?.click(); }}
                                  disabled={cargando} className="px-3 py-1.5 rounded-lg bg-pink-50 border border-pink-200 text-pink-600 text-xs font-medium hover:bg-pink-100 transition-colors disabled:opacity-40">
                                  {cargando ? '...' : tx('Subir', 'Upload')}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      <button type="button" onClick={() => { fotosTargetSlot.current = null; fotosInputRef.current?.click(); }}
                        className="self-start flex items-center gap-2 px-4 py-2 rounded-xl border-2 border-dashed border-pink-300 text-pink-600 hover:bg-pink-50 text-sm font-medium transition-colors">
                        <ImagePlus className="w-4 h-4" /> {lang === 'en' ? 'Upload several at once' : 'Subir varias a la vez'}
                      </button>
                      <input ref={fotosInputRef} type="file" accept="image/*" multiple className="hidden"
                        onChange={(e) => {
                          const files = e.target.files;
                          if (!files || !files.length) return;
                          const target = fotosTargetSlot.current;
                          if (target !== null && files.length === 1) { subirFoto(files[0], target); }
                          else { subirVarias(files); }
                          fotosTargetSlot.current = null;
                          e.target.value = '';
                        }} />
                      {/* Solo cuentan las fotos de los espacios que se ven: las
                          de espacios ocultos (padrinos que no se llenaron) no. */}
                      {asignadas > 0 && (
                        <p className="text-[11px] text-emerald-600 font-medium">{asignadas} {lang === 'en' ? 'of' : 'de'} {slots.length} {lang === 'en' ? 'photos assigned — check the preview.' : 'fotos asignadas — mira el preview.'}</p>
                      )}
                    </>
                  )}
                </section>
              </div>
              <div className="hidden lg:block sticky top-20 h-[calc(100vh-7rem)]">{previewPanel}</div>
            </div>

            <div className="sticky bottom-0 mt-6 py-4 bg-pink-50/95 flex flex-col sm:flex-row items-center justify-end gap-3">
              <button type="button" onClick={() => setShowPreviewMobile(true)} className="lg:hidden w-full sm:w-auto px-5 py-3 border border-pink-300 rounded-xl text-pink-600 font-semibold flex items-center justify-center gap-2"><Eye className="w-4 h-4" /> {generating ? tx('Ver progreso', 'View progress') : tx('Ver vista previa', 'View preview')}</button>
              <button
                type="button"
                onClick={finish}
                disabled={finishing || (!generating && !preview) || (!!genError)}
                className="w-full sm:w-auto px-8 py-3 bg-pink-600 disabled:opacity-40 text-white rounded-xl font-semibold shadow-lg flex items-center justify-center gap-2"
              >
                {finishing ? <Loader2 className="w-5 h-5 animate-spin" /> : generating ? <Loader2 className="w-5 h-5 animate-spin" /> : <Sparkles className="w-5 h-5" />}
                {finishing ? (lang === 'en' ? 'Opening…' : 'Abriendo…') : generating ? (lang === 'en' ? 'Waiting for the design…' : 'Esperando el diseño…') : (lang === 'en' ? 'Open in the editor' : 'Abrir en el editor')}
              </button>
            </div>
          </section>
        )}
      </main>

      {showPreviewMobile && (
        <div className="fixed inset-0 z-50 bg-black/40 p-3 flex flex-col lg:hidden" role="dialog" aria-modal="true" aria-label={tx('Vista previa', 'Preview')}>
          <button type="button" autoFocus onClick={() => setShowPreviewMobile(false)} className="self-end mb-2 bg-white rounded-full p-2" aria-label={tx('Cerrar vista previa', 'Close preview')}><X className="w-5 h-5" /></button>
          <div className="flex-1 min-h-0">{previewPanel}</div>
        </div>
      )}
    </div>
  );
};
