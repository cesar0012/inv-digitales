import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { FotoSlot, MODULE_NAMES, MODULE_NAMES_EN, detectarSlots, reemplazarSlots, slotsVisibles } from './fotoSlots';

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
  /** Paleta del código de vestimenta (1 a 8 colores). Si personalizar es false, manda el diseño. */
  vestimenta?: { personalizar: boolean; colores: string[] };
}

/** Colores iniciales de la paleta de vestimenta al activar la personalización. */
const VESTIMENTA_MAX = 8;
const VESTIMENTA_MIN = 1;
const PALETA_VESTIMENTA_DEFECTO = ['#6b4c9a', '#c2a878', '#d96c8a', '#a4d4bf', '#2d2433'];
const paletaVestimentaInicial = (guardada?: { personalizar?: boolean; colores?: string[] } | null) => {
  const validos = Array.isArray(guardada?.colores)
    ? guardada.colores.filter((c) => /^#[0-9a-f]{6}$/i.test(String(c || ''))).map((c) => c.toLowerCase()).slice(0, VESTIMENTA_MAX)
    : [];
  return {
    personalizar: !!guardada?.personalizar,
    colores: validos.length ? validos : PALETA_VESTIMENTA_DEFECTO.slice(),
  };
};

  const storageKey = (purchaseId: string) => `im_wizard_${purchaseId || 'nuevo'}`;
  const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
  /** Pausa después de la última tecla antes de pedir la vista previa. */
  const PAUSA_VISTA_MS = 450;
  /**
   * Con cada cambio la vista previa se vuelve a cargar por completo: sin esto
   * se iría arriba y quien está revisando una sección de abajo no vería lo
   * que acaba de escribir. El iframe es de origen opaco (sandbox), así que la
   * posición se pasa con mensajes: la vista avisa en cuanto está lista (tres
   * veces: al crearla, al terminar de leerse y al cargar del todo, que con una
   * red lenta llega tarde) y la página le contesta hasta dónde estaba.
   */
  const CONSERVAR_POSICION = '<script>(function(){'
    + 'var pedido=null,fin=0,propio=0;'
    + 'function aplicar(){if(pedido===null)return;document.documentElement.style.scrollBehavior="auto";propio=Date.now()+150;scrollTo(0,pedido)}'
    + 'function avisar(){try{parent.postMessage({imVistaListo:true},"*")}catch(e){}}'
    // El aviso de posición de un salto propio no sirve: si la página aún no
    // medía lo suficiente, quedó más arriba de donde estaba la persona.
    + 'addEventListener("scroll",function(){if(Date.now()<propio)return;try{parent.postMessage({imVistaPrevia:scrollY},"*")}catch(e){}},{passive:true});'
    + 'addEventListener("message",function(e){if(e.source===parent&&e.data&&typeof e.data.imVistaPrevia==="number"){pedido=e.data.imVistaPrevia;fin=Date.now()+1500;aplicar()}});'
    // Al entrar las letras cambia la altura: se vuelve a poner, solo si la
    // persona no ha tenido tiempo de moverse todavía.
    + 'addEventListener("DOMContentLoaded",function(){avisar();if(document.fonts&&document.fonts.ready)document.fonts.ready.then(function(){if(Date.now()<fin)aplicar()})});'
    + 'addEventListener("load",function(){avisar()});'
    + 'avisar();'
    + '})();</script>';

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
  /** Imagen de concepto opcional: inspiración visual para el motor de visión. */
  const [concepto, setConcepto] = useState<string | null>(null);
  const [conceptoLoading, setConceptoLoading] = useState(false);
  const conceptoInputRef = useRef<HTMLInputElement | null>(null);
  const [data, setData] = useState<EventFormData>(saved?.data || {});
  const [colors, setColors] = useState(saved?.colors || { custom: false, primary: '#d16a8a', secondary: '#eda7bc' });
  const [vestimenta, setVestimenta] = useState(() => paletaVestimentaInicial(saved?.vestimenta));
  const [baseHtml, setBaseHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ html: string; missing: { key: string; label: string }[]; report: ComposeReport; traduccion: { completa: boolean } | null } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [showPreviewMobile, setShowPreviewMobile] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [fotos, setFotos] = useState<(string | null)[]>([]);
  const [fotoLoading, setFotoLoading] = useState<number | null>(null);
  const fotosInputRef = useRef<HTMLInputElement | null>(null);
  const fotosTargetSlot = useRef<number | null>(null);
  /** Todos los espacios que trae el diseño. Las fotos se guardan por su posición aquí. */
  const [todosLosSlots, setTodosLosSlots] = useState<FotoSlot[]>([]);
  /** Los que se muestran: según lo que la persona ha llenado (ver slotsVisibles, en fotoSlots.ts). */
  const slots = useMemo(() => slotsVisibles(todosLosSlots, data), [todosLosSlots, data]);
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
    save(key, { step: step === 'details' ? 'brief' : step, eventType, brief, data, colors, vestimenta });
  }, [key, step, eventType, brief, data, colors, vestimenta]);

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

  const preferences = {
    ...(colors.custom ? { primaryColor: colors.primary, secondaryColor: colors.secondary } : {}),
    ...(vestimenta.personalizar ? { vestimentaPaleta: vestimenta.colores.slice(0, VESTIMENTA_MAX) } : {}),
  };

  /** HTML con las fotos del cliente aplicadas — se usa en el preview Y al finalizar. */
  const htmlConFotos = useMemo(() => {
    if (!baseHtml) return null;
    if (!fotos.some(Boolean)) return baseHtml;
    return reemplazarSlots(baseHtml, fotos);
  }, [baseHtml, fotos]);

  // Vista previa en vivo: usa el HTML CON las fotos del cliente aplicadas
  // para que se vean en tiempo real, no solo al finalizar.
  //
  // Se pide una actualización a la vez. Antes cada cambio abortaba la petición
  // anterior (que el servidor terminaba igual) y mandaba otra con el diseño
  // completo, fotos incluidas: mientras la persona seguía escribiendo ninguna
  // llegaba a buen fin y la vista previa se quedaba con lo viejo.
  const vistaRef = useRef({ activa: false, pendiente: false });
  const pedirVistaRef = useRef<(reintento?: boolean) => void>(() => {});
  const baseVistaRef = useRef<string | null>(null);
  baseVistaRef.current = htmlConFotos;
  const iframesVistaRef = useRef(new Set<HTMLIFrameElement>());
  /** Hasta dónde había bajado la persona en la vista previa. */
  const posicionVistaRef = useRef(0);

  useEffect(() => {
    const deLaVista = (origen) => [...iframesVistaRef.current].some((f) => f.contentWindow === origen);
    const alMensaje = (e: MessageEvent) => {
      if (!e.source || !e.data || typeof e.data !== 'object' || !deLaVista(e.source)) return;
      if (typeof e.data.imVistaPrevia === 'number') posicionVistaRef.current = e.data.imVistaPrevia;
      else if (e.data.imVistaListo === true) (e.source as WindowProxy).postMessage({ imVistaPrevia: posicionVistaRef.current }, '*');
    };
    window.addEventListener('message', alMensaje);
    return () => window.removeEventListener('message', alMensaje);
  }, []);

  const correrVista = async (reintento: boolean) => {
    const base = htmlConFotos;
    let deNuevo = false;
    // Una petición colgada (una conexión que se queda muerta sin avisar) no
    // puede dejar la vista previa quieta para siempre: pasados unos segundos
    // se da por fallida y se vuelve a pedir. En inglés la respuesta puede
    // tardar de verdad (se traducen los textos nuevos), así que se le da más.
    const ctrl = new AbortController();
    const vigilante = setTimeout(() => ctrl.abort(), lang === 'en' ? 90000 : 25000);
    try {
      const r = await fillProvidedInvitation({ html: base!, eventType, data, preferences, purchaseId, language: lang, fromScratch: true, preview: true }, token, ctrl.signal);
      // Si mientras tanto cambió el diseño o se salió del paso, ya no sirve.
      if (baseVistaRef.current !== base) return;
      setPreview({ html: r.html, missing: r.missing, report: r.report, traduccion: r.traduccion ?? null });
      setPreviewError(null);
    } catch (e) {
      const err = e as Error;
      const motivo = err?.name === 'AbortError'
        ? tx('La red está tardando demasiado en responder.', 'The network is taking too long to respond.')
        : (err?.message || tx('No se pudo actualizar la vista previa.', 'The preview could not be updated.'));
      if (reintento) setPreviewError(motivo);
      else { deNuevo = true; setTimeout(() => pedirVistaRef.current(true), 1500); } // un fallo de red no se le enseña: se vuelve a intentar
    } finally {
      clearTimeout(vigilante);
      if (!deNuevo) {
        vistaRef.current.activa = false;
        if (vistaRef.current.pendiente) pedirVistaRef.current();
        else setPreviewLoading(false);
      }
    }
  };

  const pedirVista = (reintento = false) => {
    const estado = vistaRef.current;
    if (!htmlConFotos || step !== 'details') { estado.pendiente = false; setPreviewLoading(false); return; }
    if (estado.activa && !reintento) { estado.pendiente = true; return; } // va en cuanto termine la que va
    estado.activa = true;
    estado.pendiente = false;
    setPreviewError(null);
    setPreviewLoading(true);
    correrVista(reintento);
  };
  pedirVistaRef.current = pedirVista;

  useEffect(() => {
    if (step !== 'details' || !htmlConFotos || !eventType) return;
    const t = setTimeout(() => pedirVista(), PAUSA_VISTA_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, htmlConFotos, eventType, data, colors, vestimenta, purchaseId, token, lang]);

  /** La vista previa con lo que conserva la posición al recargarse. */
  const htmlDeVista = useMemo(
    () => (preview ? (/<\/body>/i.test(preview.html) ? preview.html.replace(/<\/body>/i, `${CONSERVAR_POSICION}</body>`) : preview.html + CONSERVAR_POSICION) : null),
    [preview]
  );
  const refDeVista = useCallback((el: HTMLIFrameElement | null) => {
    if (el) iframesVistaRef.current.add(el);
    else for (const f of iframesVistaRef.current) if (!f.isConnected) iframesVistaRef.current.delete(f);
  }, []);
  const alCargarVista = (e: React.SyntheticEvent<HTMLIFrameElement>) => {
    try { e.currentTarget.contentWindow?.postMessage({ imVistaPrevia: posicionVistaRef.current }, '*'); } catch { /* sin acceso: se queda arriba */ }
  };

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
    setConcepto(null);
    setBaseHtml(null);
    setData({});
    setPreview(null);
    setGenError(null);
    genPromiseRef.current = null;
    genResultRef.current = null;
  };

  /** Sube una imagen de concepto opcional (se comprime en el navegador). */
  const subirConcepto = async (file: File) => {
    if (!/^image\//.test(file.type)) return;
    setConceptoLoading(true);
    try {
      const dataUri = await optimizarImagen(file);
      setConcepto(dataUri);
    } catch {
      setError(tx('No se pudo procesar la imagen de concepto. Intenta con otra.', 'The concept image could not be processed. Try another one.'));
    } finally {
      setConceptoLoading(false);
    }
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
      mood: '',
      language: lang,
      ...(vestimenta.personalizar ? { vestimentaPaleta: vestimenta.colores.slice(0, VESTIMENTA_MAX) } : {})
    };
    const attachmentsConcepto = concepto
      ? [{ type: 'image' as const, content: concepto, mimeType: 'image/jpeg' }]
      : [];

    genPromiseRef.current = (async () => {
      try {
        const html = await generateWebProject(prompt, imageSource, attachmentsConcepto, editorConfig, undefined, purchaseId || undefined);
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
      let r = await fillProvidedInvitation({ html, eventType, data, preferences, purchaseId, language: lang, fromScratch: true, preview: false }, token);
      // La invitación final no puede quedarse con una foto sin poner: si
      // alguna no volvió en su sitio, se pide entera, sin el recorte de fotos.
      if (!r.completa) r = await fillProvidedInvitation({ html, eventType, data, preferences, purchaseId, language: lang, fromScratch: true, preview: false }, token, undefined, { ligero: false });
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

  const cambiarCantidadVestimenta = (cantidad: number) => {
    const n = Math.max(VESTIMENTA_MIN, Math.min(VESTIMENTA_MAX, cantidad));
    setVestimenta((prev) => {
      const base = prev.colores.length ? prev.colores : PALETA_VESTIMENTA_DEFECTO;
      const colores: string[] = [];
      for (let i = 0; i < n; i++) {
        colores.push(
          base[i] ||
          PALETA_VESTIMENTA_DEFECTO[i % PALETA_VESTIMENTA_DEFECTO.length] ||
          PALETA_VESTIMENTA_DEFECTO[0]
        );
      }
      return { ...prev, colores };
    });
  };
  const cambiarColorVestimenta = (indice: number, color: string) => {
    setVestimenta((prev) => {
      const colores = prev.colores.slice();
      colores[indice] = color.toLowerCase();
      return { ...prev, colores };
    });
  };

  const vestimentaPicker = (
    <section className="bg-white/80 rounded-3xl border border-pink-200 shadow-sm p-5 flex flex-col gap-3" aria-labelledby="t-vestimenta-paleta">
      <h3 id="t-vestimenta-paleta" className="text-lg font-bold text-gray-800 flex items-center gap-2">
        <Palette className="w-5 h-5 text-pink-600" /> {tx('Paleta del código de vestimenta', 'Dress code palette')}
      </h3>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={vestimenta.personalizar}
          onChange={(e) => setVestimenta((prev) => ({ ...prev, personalizar: e.target.checked }))}
          className="accent-pink-500"
        />
        {tx('Personalizar los colores del código de vestimenta', 'Customize dress code colors')}
      </label>
      <p className="text-[11px] text-gray-400 leading-snug">
        {tx(
          'Se aplica a la sección de código de vestimenta de tu invitación, sea cual sea el diseño. Puedes elegir de 1 a 8 colores.',
          'Applies to the dress code section of your invitation, whatever the design. Pick from 1 to 8 colors.'
        )}
      </p>
      {vestimenta.personalizar && (
        <>
          <label className="flex items-center gap-2 text-sm">
            <span>{tx('Cantidad de colores', 'Number of colors')}</span>
            <select
              value={vestimenta.colores.length}
              onChange={(e) => cambiarCantidadVestimenta(Number(e.target.value))}
              className="px-2 py-1 border border-pink-200 rounded-lg bg-white text-sm"
              aria-label={tx('Cantidad de colores del código de vestimenta', 'Number of dress code colors')}
            >
              {Array.from({ length: VESTIMENTA_MAX - VESTIMENTA_MIN + 1 }, (_, i) => i + VESTIMENTA_MIN).map((n) => (
                <option key={n} value={n}>{n} {n === 1 ? tx('color', 'color') : tx('colores', 'colors')}</option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {vestimenta.colores.slice(0, VESTIMENTA_MAX).map((color, i) => (
              <label key={i} className="flex items-center gap-2 px-2 py-1.5 rounded-xl border border-pink-100 bg-pink-50/40 text-xs text-gray-600">
                <input
                  type="color"
                  value={color}
                  onChange={(e) => cambiarColorVestimenta(i, e.target.value)}
                  aria-label={`${tx('Color', 'Color')} ${i + 1}`}
                  className="w-6 h-6 cursor-pointer"
                />
                <span className="font-medium">{tx('Color', 'Color')} {i + 1}</span>
              </label>
            ))}
          </div>
        </>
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
        <iframe title={tx('Vista previa de la invitación', 'Invitation preview')} ref={refDeVista} srcDoc={htmlDeVista ?? undefined} sandbox="allow-scripts" onLoad={alCargarVista} className="flex-1 w-full min-h-[480px] bg-white" />
      ) : previewError ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 min-h-[380px]" role="alert">
          <AlertCircle className="w-10 h-10 text-red-400" />
          <p className="text-red-600 text-sm font-medium text-center">{previewError}</p>
          <button type="button" onClick={() => pedirVista()} className="px-4 py-2 bg-pink-50 border border-pink-200 rounded-xl text-sm text-pink-600 hover:bg-pink-100">
            {tx('Volver a intentar', 'Try again')}
          </button>
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center text-gray-400 text-sm p-6">{tx('Preparando la vista previa…', 'Preparing the preview…')}</div>
      )}

      {!generating && !genError && preview && (
        <div className="px-4 py-3 border-t border-pink-100 text-xs text-gray-600 space-y-1 max-h-40 overflow-y-auto">
          {previewError && (
            <p role="alert" className="text-red-600">
              <b>{tx('La vista previa no se pudo actualizar.', 'The preview could not be updated.')}</b>{' '}
              <button type="button" onClick={() => pedirVista()} className="underline">{tx('Volver a intentar', 'Try again')}</button>
            </p>
          )}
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
              {/* Imagen de concepto opcional: un modelo de visión la analiza para
                  guiar la dirección de arte de la invitación. */}
              <div className="rounded-2xl border border-dashed border-pink-200 bg-pink-50/40 p-3 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-gray-700 flex items-center gap-2"><ImagePlus className="w-4 h-4 text-pink-600" /> {tx('Imagen de concepto (opcional)', 'Concept image (optional)')}</p>
                    <p className="text-[11px] text-gray-500 leading-snug">{tx('Si tienes una imagen que te inspire (paleta, estilo, composición), súbela y la tomaremos como referencia visual.', 'If you have an inspiring image (palette, style, composition), upload it and we will use it as visual reference.')}</p>
                  </div>
                  {concepto && (
                    <button type="button" onClick={() => setConcepto(null)} className="p-2 rounded-lg text-red-400 hover:bg-red-50 transition-colors" aria-label={tx('Quitar imagen de concepto', 'Remove concept image')} title={tx('Quitar imagen', 'Remove image')}><Trash2 className="w-4 h-4" /></button>
                  )}
                </div>
                {concepto ? (
                  <div className="flex items-center gap-3">
                    <img src={concepto} alt={tx('Imagen de concepto', 'Concept image')} className="w-20 h-20 object-cover rounded-xl border border-pink-200 shadow-sm" />
                    <button type="button" onClick={() => conceptoInputRef.current?.click()} className="text-xs text-pink-600 underline hover:text-pink-700">{tx('Cambiar imagen', 'Change image')}</button>
                  </div>
                ) : (
                  <button type="button" onClick={() => conceptoInputRef.current?.click()} disabled={conceptoLoading} className="self-start flex items-center gap-2 px-4 py-2 rounded-xl border-2 border-dashed border-pink-300 text-pink-600 hover:bg-pink-50 text-sm font-medium transition-colors disabled:opacity-40">
                    {conceptoLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />} {conceptoLoading ? tx('Procesando…', 'Processing…') : tx('Subir imagen', 'Upload image')}
                  </button>
                )}
                <input ref={conceptoInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) subirConcepto(file);
                  e.target.value = '';
                }} />
              </div>
              {generationAvailable !== null && <p className="text-xs text-gray-500">{lang === 'en' ? 'Available credits:' : 'Créditos disponibles:'} {generationAvailable}</p>}
            </div>
            <div className="mt-4 flex flex-col gap-4">{colorPicker}{vestimentaPicker}</div>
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
              {/* Genérico a propósito: vale para cualquier evento ("Datos de tu XV Años" no). */}
              {lang === 'en' ? 'Details of your event' : 'Datos de tu evento'}
              {generating && <span className="ml-3 text-sm font-normal text-pink-600 inline-flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" /> {lang === 'en' ? 'design in progress' : 'diseño en curso'}</span>}
            </h1>
            <p className="text-gray-500 mb-6">{lang === 'en' ? `Fill in what applies${generating ? ' — the design is generating in parallel' : ' — the preview updates as you type'}.` : `Llena lo que aplique${generating ? ' — el diseño se está generando en paralelo' : ' — la vista previa se actualiza mientras escribes'}.`}</p>
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_420px] gap-6 items-start">
              <div className="flex flex-col gap-4">
                <DynamicEventForm pack={pack} data={data} onChange={setData} missingKeys={missingKeys} lang={lang} />
                {colorPicker}
                {vestimentaPicker}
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
