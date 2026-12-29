import React, { useState, useEffect, useRef, useMemo } from 'react';
import { ClipboardList, Palette, Pencil, Save, Home, Image as ImageIcon, Link as LinkIcon, Type, MousePointer2, ChevronDown, ChevronRight, AlignLeft, AlignCenter, AlignRight, AlignJustify, Map, Upload, Eye, EyeOff, Loader2, Calendar, Clock, Wand2, Trash2, RotateCcw, Share2, CalendarCheck, ExternalLink, LayoutGrid } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../i18n';
import { enlaceAlCatalogo } from '../services/publicUrl';
import { compressImage, SUPPORTED_IMAGE_TYPES, SUPPORTED_FORMATS_LABEL } from '../services/imageCompressionService';
import { GOOGLE_FONT_OPTIONS } from '../constants';
import { SelectorPalabras, ControlColor, ColorDeInvitacion } from './editor/FriendlyControls';
import { SelectorDeFuente } from './editor/SelectorDeFuente';
import { PAPELES_DE_COLOR } from './editor/paleta';
import {
  elegirNivel, nivelActual, nivelDisponible, etiquetasDe, esDelDiseno, fijarEstilo, restaurarDiseno,
  serializarRegistro, parsearRegistro, ATTR_REGISTRO, REGISTRO_VACIO,
  type PropiedadEstilo, type RegistroEditor, type MetricasElemento,
} from './editor/friendlyStyles';
import { textoEditable, colorHex, esCuentaRegresiva, partesDeCuenta, colorDeParte, fechaDeCuenta, fechaDeCuentaEnCodigo, capaDeFotoDe } from './editor/elementEdit';
import type { FuentesElegidas } from './editor/fuentes';

// ============================================================
// FEATURE FLAG: AI ITERATIONS
// ============================================================
// Establecer en false para ocultar las funciones de IA en el editor
// Estas funciones permiten regenerar diseño y agregar nuevos módulos
// Mantener false hasta que el sistema de créditos esté implementado
const AI_ITERATIONS_ENABLED = true;
// ============================================================

// La confirmación de asistencia (RSVP) se configura en la app: ahí están el
// evento, los invitados y su enlace personal. La invitación solo lleva el botón.
const EVENTOS_URL = 'https://app.invitacionesmodernas.com/app/eventos';

/** Un elemento de la invitación tal como se muestra y se edita en el panel. */
export interface EditableElement {
  geminiId: string;
  tagName: string;
  content: string;
  textContent: string;
  src: string;
  href: string;
  bgImage: string;
  styles: Record<string, string>;
  animationClass: string;
  label: string;
  moduleName?: string;
  /** Identificador exacto de la sección del módulo (los módulos son <section data-gemini-id="…">). */
  moduleId?: string;
  isHidden: boolean;
  isBackground: boolean;
  editorStyles: RegistroEditor;
  /** Cuando el elemento es la cuenta regresiva: su fecha y el color de sus partes. */
  esCuenta?: {
    fecha: string;
    colorNumeros: string;
    numerosCambiados: boolean;
    colorRotulos: string;
    rotulosCambiados: boolean;
    conRotulos: boolean;
  };
}

const extractBgImageUrl = (bgValue: string): string => {
  if (!bgValue || bgValue === 'none') return '';
  const match = bgValue.match(/url\(["']?([^"')]+)["']?\)/);
  return match ? match[1] : '';
};

const TEXT_LEAF_SELECTOR = 'h1, h2, h3, h4, h5, h6, p, span, li, time, figcaption, blockquote, strong, em, label, td, th';

// hasUsefulText: revisa el texto que REALMENTE se mostrará en el panel
// (extractEditableText). El filtro anterior miraba textContent global del
// elemento, lo que NO coincidía con el contenido del textarea del panel
// cuando extractEditableText iteraba childNodes o buscaba hojas.
// Descartos: vacío, solo whitespace/tabs/newlines (incluye U+00A0 &nbsp;),
// 1 solo char, solo signos/puntuación/símbolos, secuencias de un mismo char.
const NORMALIZE_WHITESPACE = (s: string): string => {
  if (!s) return '';
  // .trim() no cubre U+00A0 (nbsp) ni otros espacios Unicode. Convertimos
  // a U+0020 y luego trim.
  return s
    .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000\uFEFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

const hasUsefulText = (raw: string): boolean => {
  const trimmed = NORMALIZE_WHITESPACE(raw);
  if (!trimmed) return false;
  if (trimmed.length < 2) return false;
  // Sin letras ni dígitos (solo signos/puntos/rayas/símbolos) → descartar.
  const hasLetterOrDigit = /[A-Za-zÁÉÍÓÚáéíóúÜüÑñ0-9]/.test(trimmed);
  if (!hasLetterOrDigit) return false;
  // Secuencia de un único caracter repetido (---, ..., ···, ===, ___)
  if (/^(.)\1+$/.test(trimmed)) return false;
  return true;
};

// isVisualElement: conserva elementos no textuales aunque no tengan texto.
// - IMG, IFRAME siempre visuales
// - A con imagen de fondo o con IMG interno
// - elementos con background-image (con data-gemini-id) → backgrounds
// - memory_type="background"
const isVisualElement = (el: HTMLElement): boolean => {
  const tag = el.tagName;
  if (tag === 'IMG' || tag === 'IFRAME') return true;
  if (tag === 'A') {
    if (el.querySelector('img')) return true;
    const bg = extractBgImageUrl(el.style.backgroundImage);
    if (bg) return true;
  }
  if (el.getAttribute('memory_type') === 'background') return true;
  const bg = extractBgImageUrl(el.style.backgroundImage);
  if (bg) return true;
  return false;
};

const extractEditableText = (el: HTMLElement): string => {
  if (el.children.length === 0) {
    return el.textContent || '';
  }
  for (let i = 0; i < el.childNodes.length; i++) {
    const node = el.childNodes[i];
    if (node.nodeType === Node.TEXT_NODE && node.textContent && node.textContent.trim().length > 0) {
      return node.textContent;
    }
  }
  const leaf = el.querySelector(TEXT_LEAF_SELECTOR);
  if (leaf && leaf.children.length === 0) {
    return leaf.textContent || '';
  }
  return el.textContent || '';
};

/** Si el elemento debe aparecer en la lista del panel. */
const esElementoEditable = (htmlEl: HTMLElement): boolean => {
  // La cuenta regresiva entra como una sola tarjeta (fecha, colores). Si está
  // dentro de otra cuenta, basta la de afuera.
  if (esCuentaRegresiva(htmlEl)) {
    const exterior = htmlEl.parentElement?.closest('[data-gemini-id^="countdown"]');
    return !(exterior && esCuentaRegresiva(exterior as HTMLElement));
  }
  // Los números de la cuenta regresiva los pone el reloj: no se editan.
  if (htmlEl.closest('[data-gemini-id^="countdown"]') && /^\s*\d+\s*$/.test(htmlEl.textContent || '')) return false;
  // Excluir elementos con memory_usage="protected" salvo backgrounds editables
  if (htmlEl.getAttribute('memory_usage') === 'protected'
      && htmlEl.getAttribute('memory_type') !== 'background') return false;
  // Filtro de contenido: descartar elementos cuyo texto-editable (lo que
  // verá el usuario en el textarea del panel) NO tenga contenido útil.
  // Se revisa justo el sub-árbol que se mostrará.
  if (!isVisualElement(htmlEl)) {
    // Elementos A sin imagen de fondo pero con href: se conservan (son
    // enlaces útiles aunque su texto sea corto). A con texto utilizable
    // también pasa por la regla general.
    const isLinkWithHref = htmlEl.tagName === 'A' && (htmlEl.getAttribute('href') || '').trim().length > 0;
    if (!isLinkWithHref) {
      const text = extractEditableText(htmlEl);
      if (!hasUsefulText(text)) return false;
    }
  }
  return true;
};

/**
 * Cómo se muestra y se edita el elemento en el panel.
 *
 * "rutaTexto" es la posición del texto que se está editando (ver elementEdit):
 * mientras se escribe, el campo muestra ese texto aunque quede vacío.
 */
export const describirElemento = (htmlEl: HTMLElement, rutaTexto?: number[] | null, fechaDeScript?: string): EditableElement => {
  const geminiId = htmlEl.getAttribute('data-gemini-id')!;

  let isHidden = false;
  let current: HTMLElement | null = htmlEl;
  while (current && current.tagName !== 'BODY') {
    if (current.getAttribute('data-gemini-hidden') === 'true') {
      isHidden = true;
      break;
    }
    current = current.parentElement;
  }

  // Create a more descriptive label based on the geminiId if it exists and isn't just a random string
  let label = 'Elemento';
  let moduleName = '';
  const isBackground = htmlEl.getAttribute('memory_type') === 'background';

  // Soporta el formato jerárquico nuevo: <moduleId>__<memoryKey>__<tagName>-<idx>
  // (ej: "portada-nombre__couple-names__h1-1") inyectado por injectEditableIds
  // en el flujo modular. Y el formato legacy: "module-name-element" (split por '-').
  if (geminiId && !geminiId.startsWith('edit-') && geminiId.length < 60) {
    if (geminiId.includes('__')) {
      // Formato modular jerárquico: moduleId__memoryKey__tag-idx
      const parts = geminiId.split('__');
      moduleName = parts[0].replace(/\b\w/g, l => l.toUpperCase());
      const memoryKey = parts[1] || '';
      // Tag descriptivo por tagName del elemento
      const tagLabels = {
        H1: 'Título', H2: 'Título', H3: 'Subtítulo', H4: 'Subtítulo',
        H5: 'Subtítulo', H6: 'Subtítulo',
        P: 'Párrafo', SPAN: 'Texto', A: 'Enlace',
        IMG: 'Imagen', FIGCAPTION: 'Descripción', LI: 'Ítem', TIME: 'Fecha'
      };
      const tagLabel = tagLabels[htmlEl.tagName as keyof typeof tagLabels] || 'Texto';
      // memoryKey en human-readable: "couple-names" -> "Couple Names"
      const humanKey = memoryKey.replace(/[-_]/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
      label = humanKey ? `${humanKey} · ${tagLabel}` : tagLabel;
    } else {
      // Formato legacy: split por '-' (module-element-name)
      const parts = geminiId.split('-');
      if (parts.length > 1) {
        moduleName = parts[0].replace(/\b\w/g, l => l.toUpperCase());
        label = parts.slice(1).join(' ').replace(/\b\w/g, l => l.toUpperCase());
      } else {
        label = geminiId
          .replace(/[-_]/g, ' ')
          .replace(/\b\w/g, l => l.toUpperCase());
      }
    }
  } else {
    if (htmlEl.tagName === 'IMG') label = 'Imagen';
    else if (htmlEl.tagName === 'IFRAME') label = 'Mapa / Video';
    else if (htmlEl.tagName === 'A') label = 'Enlace';
    else if (htmlEl.tagName.match(/^H[1-6]$/)) label = `Título (${htmlEl.tagName})`;
    else label = 'Texto';
  }

  if (isBackground) {
    const assetType = htmlEl.getAttribute('data-asset-type');
    const memoryKey = htmlEl.getAttribute('memory_key');
    const source = assetType || memoryKey;
    if (source) {
      label = source.replace(/[-_]/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
    } else if (label === 'Texto' || label === 'Elemento') {
      label = 'Fondo';
    }
    if (!moduleName) {
      const classMatch = htmlEl.className.match(/module-([a-z]+)/);
      if (classMatch) {
        moduleName = classMatch[1].replace(/\b\w/g, l => l.toUpperCase());
      } else if (source) {
        moduleName = source.split('-')[0].replace(/\b\w/g, l => l.toUpperCase());
      }
    }
  }

  // El módulo de un elemento es la <section> que lo contiene. Así el fondo, los
  // textos, las fotos y los enlaces de una misma sección van JUNTOS: antes el
  // fondo quedaba en un grupo ("Padres") y sus textos en otro ("Padres-Padre"),
  // y las fotos y los enlaces de todos los módulos caían en "Otros Elementos".
  const seccionDelModulo = htmlEl.closest('section[data-gemini-id]') as HTMLElement | null;
  const moduleId = seccionDelModulo ? (seccionDelModulo.getAttribute('data-gemini-id') || '') : '';
  if (moduleId) moduleName = moduleId.replace(/\b\w/g, l => l.toUpperCase());

  let animationClass = 'none';
  const animClasses = ['animate-spin', 'animate-ping', 'animate-pulse', 'animate-bounce', 'animate-fade-in', 'animate-slide-up'];
  for (const cls of animClasses) {
    if (htmlEl.classList.contains(cls)) {
      animationClass = cls;
      break;
    }
  }

  // Con una foto de fondo en una capa hija (ver capaDeFotoDe), la foto y el
  // velo se leen de la capa: son los que el panel enseña y los que cambia.
  const capaDeFoto = capaDeFotoDe(htmlEl);
  const veloDeLaCapa = capaDeFoto ? capaDeFoto.getAttribute('data-im-velo') || '' : '';
  const bgImage = capaDeFoto
    ? extractBgImageUrl(capaDeFoto.getAttribute('data-im-foto') ?? capaDeFoto.style.backgroundImage)
    : extractBgImageUrl(htmlEl.style.backgroundImage);

  // Si el elemento tiene background-image y no se le asignó un label
  // descriptivo vía geminiId, etiquetarlo como "Imagen de fondo".
  if (bgImage && label === 'Elemento') {
    label = 'Imagen de fondo';
  }

  // La cuenta regresiva se edita con fecha, hora y colores (no como texto).
  let esCuenta: EditableElement['esCuenta'];
  if (esCuentaRegresiva(htmlEl)) {
    const { numeros, rotulos } = partesDeCuenta(htmlEl);
    const deNumeros = colorDeParte(numeros);
    const deRotulos = colorDeParte(rotulos);
    esCuenta = {
      fecha: fechaDeCuenta(htmlEl.getAttribute('data-countdown-target')) || fechaDeScript || '',
      colorNumeros: deNumeros.color,
      numerosCambiados: deNumeros.cambiado,
      colorRotulos: deRotulos.color,
      rotulosCambiados: deRotulos.cambiado,
      conRotulos: rotulos.length > 0
    };
    label = 'Cuenta regresiva';
  }

  return {
    geminiId,
    tagName: htmlEl.tagName,
    // Para texto atómico (no IMG/IFRAME), cargar textContent plano en content
    // (lo que el usuario ve y edita en el <textarea>).
    content: (htmlEl.tagName !== 'IMG' && htmlEl.tagName !== 'IFRAME')
      ? (rutaTexto ? textoEditable(htmlEl, rutaTexto) : extractEditableText(htmlEl))
      : '',
    textContent: htmlEl.textContent || '',
    src: htmlEl.getAttribute('src') || '',
    href: htmlEl.getAttribute('href') || '',
    bgImage,
    styles: {
      textAlign: htmlEl.style.textAlign || '',
      fontWeight: htmlEl.style.fontWeight || '',
      fontSize: htmlEl.style.fontSize || '',
      padding: htmlEl.style.padding || '',
      lineHeight: htmlEl.style.lineHeight || '',
      letterSpacing: htmlEl.style.letterSpacing || '',
      width: htmlEl.style.width || '',
      height: htmlEl.style.height || '',
      // Siempre como código: el navegador los devuelve como "rgb(…)".
      color: colorHex(htmlEl.style.getPropertyValue('color')),
      backgroundColor: colorHex(htmlEl.style.getPropertyValue('background-color')),
      boxShadow: capaDeFoto ? (veloDeLaCapa ? `inset 0 0 0 9999px ${veloDeLaCapa}` : '') : (htmlEl.style.boxShadow || ''),
      zoom: (htmlEl.style as CSSStyleDeclaration & { zoom?: string }).zoom || ''
    },
    // Cambios hechos con los controles en palabras (para que "Normal"
    // siempre vuelva al diseño y las opciones sigan siendo relativas a él).
    editorStyles: parsearRegistro(htmlEl.getAttribute(ATTR_REGISTRO)),
    animationClass,
    label,
    moduleName,
    moduleId,
    isHidden,
    isBackground,
    esCuenta
  };
};

/** Todos los elementos editables de una invitación (la interpreta completa: solo al cambiar por completo). */
const parseEditableElements = (code: string): EditableElement[] => {
  if (!code) return [];
  const doc = new DOMParser().parseFromString(code, 'text/html');
  // La fecha de la cuenta cuando el diseño solo la trae escrita en un script
  // se busca una sola vez, y solo si hace falta.
  let deScript: string | null = null;
  return (Array.from(doc.querySelectorAll('[data-gemini-id]')) as HTMLElement[])
    .filter(esElementoEditable)
    .map((el) => {
      if (!deScript && esCuentaRegresiva(el) && !fechaDeCuenta(el.getAttribute('data-countdown-target'))) deScript = fechaDeCuentaEnCodigo(code);
      return describirElemento(el, undefined, deScript || undefined);
    });
};

const esArchivo = (valor: string) => /^data:/i.test(valor || '');
// Una foto cargada no se enseña como código.
const nombreDeImagen = (valor: string) => (esArchivo(valor) ? 'Imagen cargada' : valor || '');

const fechaLegible = (iso: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso || '');
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  return `${d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' })} · ${d.toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' })}`;
};

// El velo sobre una foto de fondo: una sombra interior del color elegido pinta
// encima de la foto y por debajo del texto, así el texto se lee bien.
const VELOS_DE_FONDO = ['rgba(0, 0, 0, 0.35)', 'rgba(0, 0, 0, 0.6)', 'rgba(255, 255, 255, 0.5)', 'rgba(255, 255, 255, 0.78)'];
const OPCIONES_DE_FONDO = ['Como en el diseño', 'Más oscura', 'Muy oscura', 'Más clara', 'Muy clara'];
const sombraDeVelo = (color: string) => `inset 0 0 0 9999px ${color}`;
/** Qué opción del velo está puesta (0 = ninguna; null = otra sombra). */
const nivelDeFondo = (sombra: string, reg: RegistroEditor): number | null => {
  if (esDelDiseno('boxShadow', reg)) return 0;
  // El navegador reescribe la sombra (orden y "0px"): se compara el color.
  const color = ((sombra || '').match(/#[0-9a-f]{3,8}|rgba?\([^)]*\)/i) || [''])[0].replace(/\s+/g, '');
  const i = VELOS_DE_FONDO.findIndex((c) => c.replace(/\s+/g, '') === color);
  return i === -1 ? null : i + 1;
};

const ElementEditor = ({ element, onUpdate, isSelected, onSelect, onToggleVisibility, measureElement, onUpdateCountdown }: { element: EditableElement, onUpdate: any, isSelected: boolean, onSelect?: (element: EditableElement) => void, onToggleVisibility?: () => void, measureElement?: (geminiId: string) => MetricasElemento | null, onUpdateCountdown?: (targetDate: string) => void }) => {
  const [isExpanded, setIsExpanded] = useState(isSelected);
  const [content, setContent] = useState(element.content);
  const [src, setSrc] = useState(element.src);
  const [href, setHref] = useState(element.href);
  const [bgImage, setBgImage] = useState(element.bgImage);
  const [styles, setStyles] = useState(element.styles);
  const [reg, setReg] = useState<RegistroEditor>(element.editorStyles || REGISTRO_VACIO);
  const [animationClass, setAnimationClass] = useState(element.animationClass);
  const [isCompressing, setIsCompressing] = useState(false);
  // La cuenta regresiva se edita con fecha, hora y colores (no como texto).
  const esCuenta = !!element.esCuenta;
  const [fechaCuenta, setFechaCuenta] = useState(element.esCuenta?.fecha || '');
  // Si el elemento trae foto de fondo puesta por una regla del diseño (no en
  // línea), se descubre al medirlo en la vista previa.
  const [conFondo, setConFondo] = useState(!!element.bgImage);
  // Una foto que estuvo y se quitó: se siguen ofreciendo los controles de fondo.
  const [huboFondo, setHuboFondo] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bgFileInputRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);

  // Estado para edición de Google Maps: dirección textual que el usuario
  // ingresa. El embed se regenera con https://www.google.com/maps?q=<addr>
  // Solo se activa cuando el iframe es de Google Maps (o está vacío y el
  // geminiId sugiere ubicación/región, en cuyo caso lo tractamos como Maps).
  const [mapAddress, setMapAddress] = useState<string>('');

  // isGoogleMapsIframe: detecta si el src del iframe apunta a Google Maps
  // (incluye embeds legacy, output=embed, maps/embed/v1/place). Si el src
  // está vacío pero el geminiId sugiere ubicación/mapa, también true para
  // que el usuario pueda inicializar el embed con una dirección.
  const isGoogleMapsIframe = (iframeSrc: string, geminiId: string): boolean => {
    const s = (iframeSrc || '').toLowerCase();
    if (s.includes('google.com/maps') || s.includes('maps.google.com')) return true;
    if (s.includes('googleapis.com/maps') || s.includes('google.com/maps/embed')) return true;
    const gid = (geminiId || '').toLowerCase();
    if (!s && (gid.includes('ubicacion') || gid.includes('mapa') || gid.includes('location'))) return true;
    return false;
  };

  // buildMapsEmbedUrl: genera el src de embed sin API key usando el endpoint
  // público https://www.google.com/maps?q=<encoded>&output=embed. Soporta
  // direcciones (textuales), coordenadas "lat,lng" y plus codes.
  const buildMapsEmbedUrl = (address: string): string => {
    const q = (address || '').trim();
    if (!q) return '';
    return `https://www.google.com/maps?q=${encodeURIComponent(q)}&output=embed`;
  };

  // extractMapsAddress: intenta extraer una dirección legible del src actual
  // del iframe (para pre-poblar el input cuando ya hay un embed de Maps).
  const extractMapsAddress = (iframeSrc: string): string => {
    const s = iframeSrc || '';
    const m = s.match(/[?&]q=([^&]+)/);
    if (m) {
      try { return decodeURIComponent(m[1]).replace(/\+/g, ' '); } catch { return m[1]; }
    }
    const m2 = s.match(/[?&]center=([^&]+)/);
    if (m2) {
      try { return decodeURIComponent(m2[1]).replace(/\+/g, ' '); } catch { return m2[1]; }
    }
    return '';
  };

  // Medidas del elemento tal como está en el DISEÑO, tomadas de la vista
  // previa al desplegar el panel. Los controles en palabras calculan sus
  // opciones a partir de aquí: "Grande" siempre es respecto a lo que el
  // texto ya era, no a lo último que el usuario eligió.
  const metricasRef = useRef<MetricasElemento | null>(null);

  // Ref para trackear el último snapshot que el componente envió al parent.
  // Solo sincronizamos el estado local cuando el `element` entrante difiere
  // del último enviado — es decir, el cambio viene de una fuente externa
  // (selección de otro elemento, load inicial, etc.). Evita que el parent
  // re-renderice tras cada triggerUpdate y sobrescriba lo que el usuario
  // está escribiendo en el textarea/input activo.
  const lastSentRef = useRef<{ geminiId: string; content: string; src: string; href: string; bgImage: string; stylesKey: string; animationClass: string } | null>(null);

  // Helper para firmar styles de forma estable.
  const stylesKey = (s: Record<string, string>) => Object.keys(s).sort().map(k => `${k}:${s[k] || ''}`).join('|');

  useEffect(() => {
    if (isSelected) {
      setIsExpanded(true);
      // Se despliega dentro del panel y se trae a la vista. Solo se mueve el
      // panel: antes se movía también la página entera y el encabezado del
      // editor quedaba cortado arriba.
      setTimeout(() => {
        const tarjeta = editorRef.current;
        const panel = tarjeta && tarjeta.closest('.overflow-y-auto');
        if (!tarjeta || !panel) return;
        panel.scrollTo({
          top: panel.scrollTop + tarjeta.getBoundingClientRect().top - panel.getBoundingClientRect().top - panel.clientHeight / 2 + tarjeta.offsetHeight / 2,
          behavior: 'smooth'
        });
      }, 100);
    }
  }, [isSelected]);

  useEffect(() => {
    // Si el elemento entrante coincide con el último snapshot enviado, no
    // sobrescribimos el estado local: el cambio ya vino del usuario.
    const incomingSig = {
      geminiId: element.geminiId,
      content: element.content,
      src: element.src,
      href: element.href,
      bgImage: element.bgImage,
      stylesKey: stylesKey(element.styles),
      animationClass: element.animationClass
    };
    const last = lastSentRef.current;
    const isSameAsSent = last
      && last.geminiId === incomingSig.geminiId
      && last.content === incomingSig.content
      && last.src === incomingSig.src
      && last.href === incomingSig.href
      && last.bgImage === incomingSig.bgImage
      && last.stylesKey === incomingSig.stylesKey
      && last.animationClass === incomingSig.animationClass;

    if (isSameAsSent) return; // cambio originado por el usuario, no sobrescribir

    // Cambio externo: actualizar estado local.
    setContent(element.content);
    setSrc(element.src);
    setHref(element.href);
    setBgImage(element.bgImage);
    setStyles(element.styles);
    setReg(element.editorStyles || REGISTRO_VACIO);
    setAnimationClass(element.animationClass);
    if (element.esCuenta?.fecha) setFechaCuenta(element.esCuenta.fecha);
    // Es otro elemento (o se recargó la invitación): se vuelve a medir al desplegar.
    metricasRef.current = null;
    // Actualizar el snapshot para futuras comparaciones.
    lastSentRef.current = incomingSig;
  }, [element]);

  // Al desplegar se mira si el elemento trae foto de fondo puesta por el
  // diseño (una regla suya, no un estilo en línea): solo se sabe ya dibujado.
  useEffect(() => {
    if (!isExpanded || conFondo) return;
    if (measureElement?.(element.geminiId)?.fondoDeImagen) setConFondo(true);
  }, [isExpanded, conFondo, element.geminiId, measureElement]);

  // Al desplegar el panel se mide el elemento en la vista previa. Sirve como
  // punto de partida del diseño para las opciones que todavía no se han tocado.
  useEffect(() => {
    if (!isExpanded) return;
    metricasRef.current = measureElement?.(element.geminiId) ?? null;
  }, [isExpanded, element.geminiId, measureElement]);

  // Pre-poblar mapAddress cuando el elemento es un iframe de Google Maps.
  // Si el src ya tiene un?q=<addr>, lo decodifica; si no, deja vacío para
  // que el usuario ingrese una nueva dirección.
  useEffect(() => {
    if (element.tagName === 'IFRAME' && isGoogleMapsIframe(element.src, element.geminiId)) {
      setMapAddress(extractMapsAddress(element.src));
    } else {
      setMapAddress('');
    }
  }, [element.geminiId, element.src, element.tagName]);

  // Últimos valores de los campos. El texto se aplica con cada letra; los
  // enlaces y las imágenes, cuando la persona deja de escribir o sale del campo
  // (aplicarlos letra por letra cargaría direcciones a medias).
  const valoresRef = useRef({ content, src, href, bgImage, styles, animationClass, reg });
  valoresRef.current = { content, src, href, bgImage, styles, animationClass, reg };
  const pausaRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (pausaRef.current) clearTimeout(pausaRef.current); }, []);

  const enviar = (v: typeof valoresRef.current) => {
    // Registrar el snapshot enviado para que el useEffect de [element] no
    // sobrescriba el estado local cuando el parent re-renderice con este
    // mismo contenido tras aplicar la edición.
    lastSentRef.current = {
      geminiId: element.geminiId,
      content: v.content,
      src: v.src,
      href: v.href,
      bgImage: v.bgImage,
      stylesKey: stylesKey(v.styles),
      animationClass: v.animationClass
    };
    onUpdate(element.geminiId, v.content, {
      src: v.src, href: v.href, animationClass: v.animationClass, bgImage: v.bgImage,
      [ATTR_REGISTRO]: serializarRegistro(v.reg), // vacío = se quita el atributo
    }, v.styles);
  };

  const triggerUpdate = (newContent = content, newSrc = src, newHref = href, newStyles = styles, newAnimationClass = animationClass, newBgImage = bgImage, newReg = reg) => {
    enviar({ content: newContent, src: newSrc, href: newHref, bgImage: newBgImage, styles: newStyles, animationClass: newAnimationClass, reg: newReg });
  };

  // Enlaces e imágenes: aplicar tras una pausa de escritura, o al salir del campo.
  const aplicarAlPausar = () => {
    if (pausaRef.current) clearTimeout(pausaRef.current);
    pausaRef.current = setTimeout(() => { pausaRef.current = null; enviar(valoresRef.current); }, 400);
  };
  const aplicarAhora = () => {
    if (pausaRef.current) { clearTimeout(pausaRef.current); pausaRef.current = null; }
    enviar(valoresRef.current);
  };

  // Alineación: un toque la cambia (no guarda "cómo estaba": siempre se
  // vuelve a alinear eligiendo otra).
  const handleStyleChange = (key: string, value: string) => {
    const newStyles = { ...styles, [key]: value };
    setStyles(newStyles);
    triggerUpdate(content, src, href, newStyles, animationClass);
  };

  // ---- Controles en palabras (sin medidas) --------------------------------
  // "Tamaño de la letra" se guarda como proporción del propio texto ("zoom"),
  // así se adapta a la pantalla igual que el diseño. Las demás usan su mismo
  // nombre. La interfaz nunca muestra estos valores.
  const estiloDe = (prop: PropiedadEstilo) => (prop === 'fontSize' ? 'zoom' : prop);

  const aplicar = (prop: PropiedadEstilo, resultado: { css: string; reg: RegistroEditor }) => {
    const newStyles = { ...styles, [estiloDe(prop)]: resultado.css };
    setReg(resultado.reg);
    setStyles(newStyles);
    triggerUpdate(content, src, href, newStyles, animationClass, bgImage, resultado.reg);
  };

  const contextoDe = (prop: PropiedadEstilo) => ({ inline: styles[estiloDe(prop)] ?? '', reg });

  const elegir = (prop: PropiedadEstilo, nivel: number) => {
    // Si al desplegar la vista aún no estaba lista, se mide en este momento
    // (la propiedad todavía no se ha tocado, así que lo medido es el diseño).
    if (!metricasRef.current) metricasRef.current = measureElement?.(element.geminiId) ?? null;
    aplicar(prop, elegirNivel(prop, nivel, { ...contextoDe(prop), metricas: metricasRef.current }));
  };
  const poner = (prop: PropiedadEstilo, css: string) => aplicar(prop, fijarEstilo(prop, css, contextoDe(prop)));
  const restaurar = (prop: PropiedadEstilo) => aplicar(prop, restaurarDiseno(prop, contextoDe(prop)));

  // Estado de un selector de palabras para la interfaz.
  const selector = (prop: PropiedadEstilo) => {
    const ctx = contextoDe(prop);
    const etiquetas = etiquetasDe(prop);
    const desactivadas: number[] = [];
    etiquetas.forEach((_, i) => { if (!nivelDisponible(prop, i, ctx.reg)) desactivadas.push(i); });
    return {
      opciones: etiquetas,
      activo: nivelActual(prop, ctx),
      desactivadas,
      alElegir: (i: number) => elegir(prop, i),
    };
  };

  const handleAnimationChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newAnimationClass = e.target.value;
    setAnimationClass(newAnimationClass);
    triggerUpdate(content, src, href, styles, newAnimationClass);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    
    setIsCompressing(true);
    try {
      const compressedBase64 = await compressImage(file);
      setSrc(compressedBase64);
      triggerUpdate(content, compressedBase64, href, styles);
    } catch (error) {
      console.error('Error al procesar imagen:', error);
      alert(`Error al procesar la imagen. Formatos soportados: ${SUPPORTED_FORMATS_LABEL}`);
    } finally {
      setIsCompressing(false);
    }
  };

  const handleBgFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    setIsCompressing(true);
    try {
      const compressedBase64 = await compressImage(file);
      setBgImage(compressedBase64);
      triggerUpdate(content, src, href, styles, animationClass, compressedBase64);
    } catch (error) {
      console.error('Error al procesar imagen de fondo:', error);
      alert(`Error al procesar la imagen. Formatos soportados: ${SUPPORTED_FORMATS_LABEL}`);
    } finally {
      setIsCompressing(false);
    }
  };

  // Quitar una foto: el espacio queda vacío y el elemento se oculta (con el ojo
  // se puede volver a mostrar; al subir otra, aparece solo). Sin esto solo se
  // podía cambiar por otra imagen.
  const quitarImagen = () => {
    setSrc('');
    triggerUpdate(content, '', href, styles);
    if (!element.isHidden) onToggleVisibility?.();
  };
  // Quitar la foto de fondo: el elemento se queda, con su color de fondo.
  const quitarFondo = () => {
    setBgImage('');
    setHuboFondo(true);
    triggerUpdate(content, src, href, styles, animationClass, '');
  };

  // Fecha y hora de la cuenta regresiva: se aplican al elegirlas.
  const ponerFechaCuenta = (parte: 'fecha' | 'hora', valor: string) => {
    const [dias, hora = '00:00'] = fechaCuenta.split('T');
    const nueva = parte === 'fecha' ? `${valor}T${hora}` : `${dias}T${valor}`;
    if (parte === 'fecha' ? !valor : !dias) return;
    setFechaCuenta(nueva);
    onUpdateCountdown?.(`${nueva}:00`);
  };

  // Lo que va bajo el nombre en la tarjeta: el texto, la fecha de la cuenta o
  // de dónde sale la imagen.
  const resumen = () => {
    if (esCuenta) return fechaLegible(fechaCuenta) || 'Sin fecha';
    if (isText && element.textContent) return element.textContent.substring(0, 30);
    if (isBgImage) return nombreDeImagen(element.bgImage).substring(0, 30) || (element.isBackground ? 'Imagen de fondo' : 'Sin URL');
    return nombreDeImagen(element.src).substring(0, 30) || 'Sin URL';
  };

  const renderIcon = () => {
    if (esCuenta) return <Clock className="w-4 h-4 text-pink-600" />;
    if (element.tagName === 'IMG') return <ImageIcon className="w-4 h-4 text-pink-600" />;
    if (element.tagName === 'IFRAME') return <Map className="w-4 h-4 text-pink-600" />;
    if (element.tagName === 'A') return <LinkIcon className="w-4 h-4 text-pink-600" />;
    if (element.bgImage || element.isBackground) return <ImageIcon className="w-4 h-4 text-pink-600" />;
    return <Type className="w-4 h-4 text-pink-600" />;
  };

  // La cuenta regresiva no es un texto: se edita con fecha y colores.
  const isText = !['IMG', 'IFRAME'].includes(element.tagName) && !element.isBackground && !esCuenta;
  const isImage = element.tagName === 'IMG';
  const isIframe = element.tagName === 'IFRAME';
  const isLink = element.tagName === 'A';
  // Si tuvo foto de fondo, se siguen ofreciendo sus controles aunque se quite.
  const isBgImage = !!element.bgImage || element.isBackground || huboFondo;

  return (
    // "data-elemento" identifica la tarjeta para las pruebas (el identificador es el del elemento).
    <div ref={editorRef} data-elemento={element.geminiId} className={`border rounded-xl mb-2 overflow-hidden transition-all ${isSelected ? 'border-pink-400 shadow-md shadow-pink-100' : 'border-pink-100 hover:border-pink-200'} ${element.isHidden ? 'opacity-50' : ''}`}>
      <div className="w-full flex items-center justify-between p-3 bg-white hover:bg-pink-50/50 transition-colors">
        <button
          onClick={() => {
            // Tocar la tarjeta siempre lleva la vista previa al elemento; si
            // estaba cerrada, también la despliega. Para cerrarla está la flecha.
            if (!isExpanded) setIsExpanded(true);
            onSelect?.(element);
          }}
          className={`flex-1 flex items-center gap-3 overflow-hidden text-left ${isExpanded ? 'bg-pink-50/30' : ''}`}
        >
          <div className="p-1.5 bg-pink-100 rounded-lg shrink-0">
            {renderIcon()}
          </div>
          <div className="flex flex-col items-start overflow-hidden">
            <span className="text-sm font-semibold text-gray-700">{element.label}</span>
            <span className="text-xs text-gray-400 truncate w-48 text-left">
              {resumen()}
            </span>
          </div>
        </button>
        <div className="flex items-center gap-1 shrink-0">
          {onToggleVisibility && (
            <button
              onClick={(e) => { e.stopPropagation(); onToggleVisibility(); }}
              className={`p-1.5 rounded-md transition-colors ${element.isHidden ? 'text-gray-400 hover:text-gray-600 bg-gray-100' : 'text-gray-400 hover:text-pink-700 hover:bg-pink-100'}`}
              title={element.isHidden ? "Mostrar elemento" : "Ocultar elemento"}
            >
              {element.isHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          )}
          {/* La flecha despliega o contrae (antes era solo un dibujo). */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              const abrir = !isExpanded;
              setIsExpanded(abrir);
              if (abrir) onSelect?.(element);
            }}
            className="p-1 rounded-md text-gray-400 hover:text-pink-700 hover:bg-pink-100 transition-colors"
            title={isExpanded ? "Contraer" : "Desplegar"}
            aria-label={isExpanded ? `Contraer ${element.label}` : `Desplegar ${element.label}`}
            aria-expanded={isExpanded}
          >
            {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {isExpanded && (
        <div
          className="p-4 bg-white border-t border-pink-50 space-y-4"
          // Si la tarjeta quedó abierta pero ya no es la elegida, tocar un
          // control vuelve a elegirla y lleva la vista previa hasta el elemento.
          onFocusCapture={() => { if (!isSelected) onSelect?.(element); }}
        >

          {/* Cuenta regresiva: fecha y hora (se aplican al elegirlas) */}
          {esCuenta && (
            <div className="space-y-1.5">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-gray-500" htmlFor={`cuenta-fecha-${element.geminiId}`}>Fecha del evento</label>
                  <input
                    id={`cuenta-fecha-${element.geminiId}`}
                    type="date"
                    value={fechaCuenta.split('T')[0] || ''}
                    onChange={(e) => ponerFechaCuenta('fecha', e.target.value)}
                    className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2 py-2 text-sm text-gray-800 focus:outline-none focus:border-pink-400 focus:ring-1 focus:ring-pink-400"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-gray-500" htmlFor={`cuenta-hora-${element.geminiId}`}>Hora del evento</label>
                  <input
                    id={`cuenta-hora-${element.geminiId}`}
                    type="time"
                    value={fechaCuenta.split('T')[1] || ''}
                    onChange={(e) => ponerFechaCuenta('hora', e.target.value)}
                    disabled={!fechaCuenta}
                    className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2 py-2 text-sm text-gray-800 focus:outline-none focus:border-pink-400 focus:ring-1 focus:ring-pink-400 disabled:opacity-50"
                  />
                </div>
              </div>
              <p className="text-[10px] text-gray-400 leading-snug">La cuenta termina ese día, a esa hora. El título y los rótulos ("días", "horas") se cambian tocándolos en la invitación.</p>
            </div>
          )}
          
          {/* Content / URL Inputs */}
          {isText && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-500">Texto</label>
              <textarea
                value={content}
                // Cada letra se ve en la invitación al momento, sin salir del campo.
                onChange={(e) => { setContent(e.target.value); triggerUpdate(e.target.value); }}
                className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-800 focus:outline-none focus:border-pink-400 focus:ring-1 focus:ring-pink-400 min-h-[80px] resize-y"
              />
            </div>
          )}

          {isLink && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-500">Enlace (a dónde lleva al tocarlo)</label>
              <input
                type="text"
                value={href}
                onChange={(e) => { setHref(e.target.value); aplicarAlPausar(); }}
                onBlur={aplicarAhora}
                className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-800 focus:outline-none focus:border-pink-400 focus:ring-1 focus:ring-pink-400"
              />
            </div>
          )}

          {isImage && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-gray-500">Enlace de la imagen (opcional)</label>
                {/* Una foto cargada no se enseña como código: el campo queda libre
                    para pegar un enlace, que reemplaza la foto. */}
                <input
                  type="text"
                  value={esArchivo(src) ? '' : src}
                  placeholder={esArchivo(src) ? 'Foto cargada. Para usar un enlace, pégalo aquí.' : ''}
                  onChange={(e) => { setSrc(e.target.value); aplicarAlPausar(); }}
                  onBlur={aplicarAhora}
                  className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-800 focus:outline-none focus:border-pink-400 focus:ring-1 focus:ring-pink-400"
                />
              </div>
              <input type="file" ref={fileInputRef} className="hidden" accept={SUPPORTED_IMAGE_TYPES} onChange={handleFileUpload} disabled={isCompressing} />
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={isCompressing}
                className="w-full py-2 bg-pink-50 text-pink-600 hover:bg-pink-100 border border-pink-200 rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isCompressing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Comprimiendo...
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4" />
                    Subir Imagen
                  </>
                )}
              </button>
              <p className="text-xs text-gray-400 text-center">{SUPPORTED_FORMATS_LABEL}</p>
              {src && (
                <button
                  type="button"
                  onClick={quitarImagen}
                  className="w-full py-2 text-red-500 hover:text-red-600 hover:bg-red-50 border border-red-100 rounded-lg text-xs font-medium transition-colors flex items-center justify-center gap-2"
                >
                  <Trash2 className="w-4 h-4" />
                  Quitar imagen
                </button>
              )}
              {src && <img src={src} alt="Preview" className="w-full h-32 object-cover rounded-lg border border-gray-200" />}
            </div>
          )}

          {isIframe && (
            <div className="space-y-3">
              {isGoogleMapsIframe(src, element.geminiId) && (
                <div className="space-y-1.5 p-3 bg-pink-50/50 border border-pink-200 rounded-lg">
                  <label className="text-xs font-medium text-pink-700 flex items-center gap-1.5">
                    <Map className="w-3.5 h-3.5" />
                    Dirección del mapa
                  </label>
                  <input
                    type="text"
                    value={mapAddress}
                    onChange={(e) => setMapAddress(e.target.value)}
                    placeholder="Ej: Av. Reforma 123, CDMX"
                    className="w-full bg-white border border-pink-200 rounded-lg px-3 py-2 text-sm text-gray-800 focus:outline-none focus:border-pink-400 focus:ring-1 focus:ring-pink-400"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!mapAddress.trim()) return;
                      const newSrc = buildMapsEmbedUrl(mapAddress);
                      setSrc(newSrc);
                      triggerUpdate(content, newSrc, href, styles, animationClass, bgImage);
                    }}
                    className="w-full py-2 bg-pink-600 text-white hover:bg-pink-700 rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-2"
                  >
                    <Map className="w-4 h-4" />
                    Actualizar mapa
                  </button>
                  <p className="text-[10px] text-gray-400">
                    Escribe la dirección y presiona "Actualizar mapa" para regenerar la ubicación.
                  </p>
                </div>
              )}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-gray-500">Enlace del mapa o video</label>
                <input
                  type="text"
                  value={src}
                  onChange={(e) => { setSrc(e.target.value); aplicarAlPausar(); }}
                  onBlur={aplicarAhora}
                  className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-800 focus:outline-none focus:border-pink-400 focus:ring-1 focus:ring-pink-400"
                />
              </div>
            </div>
          )}

          {isBgImage && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-gray-500">Enlace de la imagen de fondo (opcional)</label>
                <input
                  type="text"
                  value={esArchivo(bgImage) ? '' : bgImage}
                  placeholder={esArchivo(bgImage) ? 'Foto cargada. Para usar un enlace, pégalo aquí.' : ''}
                  onChange={(e) => { setBgImage(e.target.value); aplicarAlPausar(); }}
                  onBlur={aplicarAhora}
                  className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-800 focus:outline-none focus:border-pink-400 focus:ring-1 focus:ring-pink-400"
                />
              </div>
              <input type="file" ref={bgFileInputRef} className="hidden" accept={SUPPORTED_IMAGE_TYPES} onChange={handleBgFileUpload} disabled={isCompressing} />
              <button
                onClick={() => bgFileInputRef.current?.click()}
                disabled={isCompressing}
                className="w-full py-2 bg-pink-50 text-pink-600 hover:bg-pink-100 border border-pink-200 rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isCompressing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Comprimiendo...
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4" />
                    Subir Imagen de Fondo
                  </>
                )}
              </button>
              <p className="text-xs text-gray-400 text-center">{SUPPORTED_FORMATS_LABEL}</p>
              {bgImage && (
                <>
                  <button
                    type="button"
                    onClick={quitarFondo}
                    className="w-full py-2 text-red-500 hover:text-red-600 hover:bg-red-50 border border-red-100 rounded-lg text-xs font-medium transition-colors flex items-center justify-center gap-2"
                  >
                    <Trash2 className="w-4 h-4" />
                    Quitar imagen de fondo
                  </button>
                  <img src={bgImage} alt="Preview" className="w-full h-32 object-cover rounded-lg border border-gray-200" />
                </>
              )}
            </div>
          )}

          {/* Apariencia: solo palabras, sin medidas ni códigos */}
          <div className="pt-3 border-t border-gray-100 space-y-4">
            <h4 className="text-xs font-semibold text-gray-500">Apariencia</h4>

            {isText && (
              <>
                {/* Alineación */}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[11px] font-medium text-gray-600">Posición del texto</span>
                  <div className="flex bg-gray-50 p-1 rounded-lg border border-gray-200">
                    {[
                      { icon: AlignLeft, value: 'left', titulo: 'A la izquierda' },
                      { icon: AlignCenter, value: 'center', titulo: 'Centrado' },
                      { icon: AlignRight, value: 'right', titulo: 'A la derecha' },
                      { icon: AlignJustify, value: 'justify', titulo: 'Justificado' },
                    ].map(({ icon: Icon, value, titulo }) => (
                      <button
                        key={value}
                        type="button"
                        title={titulo}
                        aria-label={titulo}
                        aria-pressed={styles.textAlign === value}
                        onClick={() => handleStyleChange('textAlign', value)}
                        className={`p-1.5 rounded-md transition-colors ${styles.textAlign === value ? 'bg-white shadow-sm text-pink-600' : 'text-gray-500 hover:text-gray-700'}`}
                      >
                        <Icon className="w-4 h-4" />
                      </button>
                    ))}
                  </div>
                </div>

                <SelectorPalabras etiqueta="Tamaño de la letra" {...selector('fontSize')} />
                <SelectorPalabras
                  etiqueta="Espacio entre renglones"
                  ayuda="Qué tan separadas quedan las líneas del texto."
                  {...selector('lineHeight')}
                />
                <SelectorPalabras
                  etiqueta="Espacio entre letras"
                  ayuda="Qué tan juntas o separadas se ven las letras."
                  {...selector('letterSpacing')}
                />

                {/* Grosor */}
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-medium text-gray-600">Grosor de la letra</span>
                  <select
                    value={esDelDiseno('fontWeight', reg) ? '' : (styles.fontWeight || '')}
                    onChange={(e) => (e.target.value === '' ? restaurar('fontWeight') : poner('fontWeight', e.target.value))}
                    className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2 py-2 text-xs text-gray-700 focus:outline-none focus:border-pink-400"
                  >
                    <option value="">Como en el diseño</option>
                    <option value="normal">Normal</option>
                    <option value="500">Un poco gruesa</option>
                    <option value="600">Gruesa</option>
                    <option value="bold">Muy gruesa</option>
                  </select>
                </div>
              </>
            )}

            {(isImage || isIframe) && (
              <SelectorPalabras etiqueta="Tamaño" {...selector('width')} />
            )}
            {isIframe && (
              <SelectorPalabras etiqueta="Alto del mapa o video" {...selector('height')} />
            )}

            <SelectorPalabras
              etiqueta="Espacio alrededor"
              ayuda="Qué tan lejos queda el contenido de sus bordes."
              {...selector('padding')}
            />

            {/* Con una foto de fondo, el color de fondo queda tapado por ella:
                lo que hace legible el texto es este velo. */}
            {(conFondo || !!bgImage || !!element.bgImage) && (
              <SelectorPalabras
                etiqueta="Foto de fondo"
                ayuda="Oscurece o aclara la foto para que el texto se lea bien."
                opciones={OPCIONES_DE_FONDO}
                activo={nivelDeFondo(styles.boxShadow || '', reg)}
                alElegir={(i) => (i === 0 ? restaurar('boxShadow') : poner('boxShadow', sombraDeVelo(VELOS_DE_FONDO[i - 1])))}
              />
            )}

            {isText && (
              <ControlColor
                etiqueta="Color del texto"
                valor={styles.color || ''}
                cambiado={!esDelDiseno('color', reg)}
                alCambiar={(v) => poner('color', v)}
                alRestaurar={() => restaurar('color')}
              />
            )}

            {/* La cuenta regresiva: el color de sus números y de sus rótulos. */}
            {element.esCuenta && (
              <>
                <ControlColor
                  etiqueta="Color de los números"
                  valor={element.esCuenta.colorNumeros}
                  cambiado={element.esCuenta.numerosCambiados}
                  alCambiar={(v) => onUpdate(element.geminiId, undefined, undefined, undefined, { numeros: v })}
                  alRestaurar={() => onUpdate(element.geminiId, undefined, undefined, undefined, { numeros: '' })}
                />
                {element.esCuenta.conRotulos && (
                  <ControlColor
                    etiqueta="Color de los rótulos"
                    valor={element.esCuenta.colorRotulos}
                    cambiado={element.esCuenta.rotulosCambiados}
                    alCambiar={(v) => onUpdate(element.geminiId, undefined, undefined, undefined, { rotulos: v })}
                    alRestaurar={() => onUpdate(element.geminiId, undefined, undefined, undefined, { rotulos: '' })}
                  />
                )}
              </>
            )}
            <ControlColor
              etiqueta="Color de fondo"
              valor={styles.backgroundColor || ''}
              cambiado={!esDelDiseno('backgroundColor', reg)}
              alCambiar={(v) => poner('backgroundColor', v)}
              alRestaurar={() => restaurar('backgroundColor')}
              extra={
                /^(transparent|rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\))$/i.test(styles.backgroundColor || '') ? undefined : (
                  <button
                    type="button"
                    onClick={() => poner('backgroundColor', 'transparent')}
                    className="text-[11px] text-pink-600 hover:text-pink-700 hover:underline transition-colors"
                  >
                    Quitar el color de fondo
                  </button>
                )
              }
            />

            {/* Animación */}
            <div className="space-y-1.5">
              <span className="block text-[11px] font-medium text-gray-600">Animación</span>
              <select
                value={animationClass}
                onChange={handleAnimationChange}
                className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2 py-2 text-xs text-gray-700 focus:outline-none focus:border-pink-400"
              >
                <option value="none">Sin animación</option>
                <option value="animate-fade-in">Aparece suavemente</option>
                <option value="animate-slide-up">Sube al aparecer</option>
                <option value="animate-bounce">Rebota</option>
                <option value="animate-pulse">Late suavemente</option>
                <option value="animate-spin">Gira sin parar</option>
                <option value="animate-ping">Destella</option>
              </select>
            </div>

          </div>
        </div>
      )}
    </div>
  );
};

const SectionHeader = ({
  groupName,
  isHidden,
  onToggleVisibility,
  onSelect
}: {
  groupName: string,
  isHidden: boolean,
  onToggleVisibility: () => void,
  onSelect?: () => void
}) => {
  return (
    <div className="flex items-center justify-between px-1 py-2 mt-4 first:mt-0">
      <span
        role={onSelect ? 'button' : undefined}
        tabIndex={onSelect ? 0 : undefined}
        onClick={onSelect}
        onKeyDown={onSelect ? (e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(); }
        } : undefined}
        title={onSelect ? 'Ver esta sección en la vista previa' : undefined}
        className={`text-xs font-bold text-pink-600 uppercase tracking-widest ${onSelect ? 'cursor-pointer rounded hover:text-pink-800 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-300' : ''}`}
      >{groupName}</span>
      <button
        onClick={onToggleVisibility}
        className={`p-1 rounded-md transition-colors ${isHidden ? 'text-gray-400 hover:text-gray-600 bg-gray-100' : 'text-pink-600 hover:text-pink-700 bg-pink-100/50'}`}
        title={isHidden ? "Mostrar sección" : "Ocultar sección"}
      >
        {isHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
      </button>
    </div>
  );
};

export interface PaletaVestimentaInfo {
  id: string;
  colores: string[];
  porDefecto: string[];
  personalizada: boolean;
}

const VESTIMENTA_MAX_COLORES = 8;
const VESTIMENTA_BASE = ['#6b4c9a', '#c2a878', '#d96c8a', '#a4d4bf', '#2d2433'];

/** Paleta de colores del código de vestimenta de UN módulo: cuántos colores y cuáles. */
const VestimentaPaletaCard: React.FC<{
  info: PaletaVestimentaInfo;
  onCambiar: (colores: string[]) => void;
}> = ({ info, onCambiar }) => {
  const base = info.porDefecto.length ? info.porDefecto.slice(0, VESTIMENTA_MAX_COLORES) : VESTIMENTA_BASE;
  const actuales = info.personalizada && info.colores.length
    ? info.colores.slice(0, VESTIMENTA_MAX_COLORES)
    : base;
  const cantidad = Math.max(1, Math.min(VESTIMENTA_MAX_COLORES, actuales.length || 1));
  const coloresVisibles = actuales.slice(0, cantidad);

  const cambiarCantidad = (n: number) => {
    const next: string[] = [];
    for (let i = 0; i < n; i++) next.push(actuales[i] || base[i % base.length] || '#888888');
    onCambiar(next);
  };
  const cambiarColor = (indice: number, hex: string) => {
    const next = coloresVisibles.slice();
    while (next.length < cantidad) next.push(base[next.length % base.length] || '#888888');
    next[indice] = hex.toLowerCase();
    onCambiar(next);
  };

  return (
    <div className="mx-1 mb-2 bg-white border border-gray-200 rounded-xl p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Palette className="w-4 h-4 text-pink-600" />
          <h4 className="text-xs font-semibold text-gray-600">Paleta de código de vestimenta</h4>
        </div>
        {info.personalizada && (
          <button
            type="button"
            onClick={() => onCambiar([])}
            className="text-[10px] text-gray-400 hover:text-pink-600 underline shrink-0"
            title="Volver a la paleta original del diseño"
          >
            Restablecer
          </button>
        )}
      </div>
      <label className="flex items-center gap-2 text-[11px] text-gray-600 cursor-pointer">
        <input
          type="checkbox"
          checked={info.personalizada}
          onChange={(e) => onCambiar(e.target.checked ? coloresVisibles.slice() : [])}
          className="accent-pink-500"
        />
        Personalizar colores de este módulo
      </label>
      {info.personalizada && (
        <>
          <label className="flex items-center gap-2 text-[11px] text-gray-600">
            <span>Cantidad de colores</span>
            <select
              value={cantidad}
              onChange={(e) => cambiarCantidad(Number(e.target.value))}
              className="px-1.5 py-1 border border-gray-200 rounded-md bg-white text-[11px]"
              aria-label="Cantidad de colores de la paleta de vestimenta"
            >
              {Array.from({ length: VESTIMENTA_MAX_COLORES }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-x-3 gap-y-2">
            {coloresVisibles.map((color, i) => (
              <ColorDeInvitacion
                key={i}
                etiqueta={`Color ${i + 1}`}
                valor={color}
                alCambiar={(hex) => cambiarColor(i, hex)}
              />
            ))}
          </div>
          <p className="text-[10px] text-gray-400 leading-snug">
            Se aplica a las muestras de este módulo de vestimenta, sin cambiar su diseño.
          </p>
        </>
      )}
    </div>
  );
};

interface EditorSidebarProps {
  code: string;
  /**
   * Elementos que acaba de cambiar el panel. Con esto la lista actualiza solo
   * esos; si no coincide con "code", la invitación cambió por completo y la
   * lista se reconstruye (interpretar una invitación de varios MB tarda).
   */
  listaEditada?: { codigo: string; elementos: EditableElement[] } | null;
  onResetColorVars?: () => void;
  /** Compartir el enlace público (solo si la invitación está guardada y a la vista). */
  onCompartir?: () => void;
  selectedElementId: string | null;
  onUpdateElement: (geminiId: string, newContent?: string, newAttributes?: Record<string, string>, newStyles?: Record<string, string>, coloresCuenta?: { numeros?: string; rotulos?: string }) => void;
  /** Elige un elemento desde el panel (y lleva la vista previa hasta él). */
  onSelectElement?: (element: EditableElement) => void;
  /** Lleva la vista previa hasta una sección (el encabezado de su grupo). */
  onSelectSection?: (moduleId: string) => void;
  onUpdateCountdown?: (targetDate: string) => void;
  onClearSelection: () => void;
  isSelectionMode: boolean;
  onToggleSelectionMode: () => void;
  onIterateModule: (mode: 'add' | 'modify', description: string, targetModuleName?: string) => void;
  onToggleModuleVisibility: (moduleName: string) => void;
  onToggleElementVisibility: (geminiId: string) => void;
  onSaveInvitation?: () => void;
  hasCode?: boolean;
  hasUnsavedChanges?: boolean;
  /** Categoría real: un borrador invita a pulsar "Guardar" aunque no haya cambios recientes. */
  estadoInvitacion?: 'draft' | 'saved' | 'featured';
  onNavigateHome?: () => void;
  iterationAvailable: number;
  isModuleSelectionMode: boolean;
  onToggleModuleSelectionMode: () => void;
  selectedModuleName: string | null;
  onClearModuleSelection: () => void;
  /** Tipografía elegida (vacío = como en el diseño) y la que trae el diseño en cada papel. */
  fuentes: FuentesElegidas;
  fuentesDelDiseno: { textos: string; titulos: string };
  onFontChange: (fuentes: FuentesElegidas) => void;
  colorVars?: Record<string, string>;
  /** Los papeles de color que usa el diseño y con qué color pinta cada uno
   *  (para verlo antes de elegir otro). Sin pasar: se muestran todos. */
  coloresDelDiseno?: Record<string, string>;
  onUpdateColorVars?: (key: string, value: string) => void;
  /** Paletas de código de vestimenta que trae el documento (una por sección). */
  paletasVestimenta?: PaletaVestimentaInfo[];
  /** Colores del código de vestimenta de una sección ([] = volver a la paleta del diseño). */
  onUpdateVestimentaPaleta?: (moduleId: string, colores: string[]) => void;
  onOpenEventData?: () => void;
  pencilBtnRef?: React.RefObject<HTMLElement>;
  /** Mide un elemento tal como se ve en la vista previa (para las opciones relativas al diseño). */
  measureElement?: (geminiId: string) => MetricasElemento | null;
}

// ============================================================
// TARJETA DE TIPOGRAFÍA — Fuente de títulos y de textos
// Aparece SIEMPRE al inicio de la barra lateral del editor. Cambiar una
// fuente solo redeclara reglas de fuente (ver editor/fuentes.ts): el resto
// del diseño no se toca, y "Como en el diseño" lo devuelve tal cual.
// ============================================================
/** Pone en la página del editor unas fuentes de Google Fonts: una hoja de
 *  estilos por lista (se distingue por `idDelEnlace`) que solo se vuelve a
 *  pedir si la lista cambió. */
const ensureGoogleFontsLoaded = (families: string[], idDelEnlace = 'editor-sidebar-google-fonts') => {
  const valid = families.map(f => (f || '').trim()).filter(Boolean);
  if (valid.length === 0) return;
  const href = `https://fonts.googleapis.com/css2?family=${valid.map(f => encodeURIComponent(f).replace(/%20/g, '+')).join('&family=')}&display=swap`;
  let link = document.getElementById(idDelEnlace) as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.id = idDelEnlace;
    link.rel = 'stylesheet';
    document.head.appendChild(link);
  }
  // Solo actualizar el <link> si cambió la selección (evita re-fetch)
  const signature = valid.join('|');
  if (link.getAttribute('data-families') !== signature) {
    link.href = href;
    link.setAttribute('data-families', signature);
    // Los archivos se piden desde ya. El navegador solo descarga una fuente
    // cuando hay texto que la pinte, y en la lista del selector las de abajo
    // tardarían en verse en su letra justo cuando la persona baja a ellas.
    link.addEventListener('load', () => {
      for (const familia of valid) document.fonts.load(`400 16px "${familia}"`).catch(() => { /* no existe en la hoja */ });
    }, { once: true });
  }
};

/** "Playfair Display (elegante clásica)" → el nombre y la descripción por
 *  separado: la descripción va en la letra de la interfaz, porque dentro de
 *  una caligráfica no se lee. */
const separarEtiquetaDeFuente = (label: string) => {
  const m = /^(.*?)\s*\((.*)\)\s*$/.exec(label);
  return m ? { nombre: m[1], ayuda: m[2] } : { nombre: label };
};
/** Las fuentes que se ofrecen: se cargan la primera vez que se abre un selector,
 *  para ver cada una escrita en su propia letra. */
const FAMILIAS_DEL_SELECTOR = GOOGLE_FONT_OPTIONS.map((f) => f.value);

const TypographyCard: React.FC<{
  fuentes: FuentesElegidas;
  /** La fuente que trae el diseño en cada papel, para contarlo. */
  delDiseno: { textos: string; titulos: string };
  onCambiar: (fuentes: FuentesElegidas) => void;
}> = ({ fuentes, delDiseno, onCambiar }) => {
  useEffect(() => {
    ensureGoogleFontsLoaded([fuentes.textos, fuentes.titulos].filter(Boolean) as string[]);
  }, [fuentes.textos, fuentes.titulos]);

  const opcionesDe = (papel: 'textos' | 'titulos') => [
    // La primera opción se ve en la fuente que trae el diseño: así se compara
    // con las demás con la vista.
    { value: '', nombre: 'Como en el diseño', ayuda: delDiseno[papel] || undefined, muestra: delDiseno[papel] || undefined },
    ...GOOGLE_FONT_OPTIONS.map((f) => ({ value: f.value, ...separarEtiquetaDeFuente(f.label) })),
  ];

  const alAbrir = (papel: 'textos' | 'titulos') => () => {
    ensureGoogleFontsLoaded(FAMILIAS_DEL_SELECTOR, 'editor-selector-google-fonts');
    // La del diseño puede no ser de Google Fonts. Va en su propia hoja: si
    // falla, no se lleva las demás.
    if (delDiseno[papel]) ensureGoogleFontsLoaded([delDiseno[papel]], `editor-selector-fuente-del-diseno-${papel}`);
  };

  const selector = (papel: 'textos' | 'titulos', etiqueta: string) => (
    <div className="space-y-1">
      <label className="text-[10px] text-gray-500 uppercase font-medium" htmlFor={`tipografia-${papel}`}>{etiqueta}</label>
      <SelectorDeFuente
        id={`tipografia-${papel}`}
        opciones={opcionesDe(papel)}
        valor={fuentes[papel]}
        generica={papel === 'titulos' ? 'serif' : 'sans-serif'}
        alElegir={(valor) => onCambiar({ ...fuentes, [papel]: valor })}
        alAbrir={alAbrir(papel)}
      />
    </div>
  );

  return (
    <div className="mb-4 border border-pink-200 rounded-xl overflow-hidden bg-white shadow-sm shrink-0">
      <div className="flex items-center gap-2 px-3 py-2.5 bg-pink-50/70">
        <Type className="w-4 h-4 text-pink-600" />
        <span className="text-xs font-bold text-pink-600 uppercase tracking-widest">Tipografía</span>
      </div>
      <div className="p-3 space-y-3">
        {selector('titulos', 'Fuente de títulos')}
        {selector('textos', 'Fuente de textos')}
        <div className="flex items-center gap-3 pt-1 border-t border-gray-100">
          <span
            className="text-xl leading-none text-gray-800 truncate"
            style={{ fontFamily: fuentes.titulos || fuentes.textos ? `'${fuentes.titulos || fuentes.textos}', serif` : undefined }}
            title="Vista previa de títulos"
          >
            Aa
          </span>
          <span
            className="text-sm leading-none text-gray-600 truncate"
            style={fuentes.textos ? { fontFamily: `'${fuentes.textos}', sans-serif` } : undefined}
            title="Vista previa de textos"
          >
            Texto de ejemplo 123
          </span>
        </div>
        {(fuentes.textos || fuentes.titulos) && (
          <button
            type="button"
            onClick={() => onCambiar({ textos: '', titulos: '' })}
            className="w-full py-1.5 text-xs text-gray-500 hover:text-gray-700 border border-gray-200 rounded-md hover:bg-gray-50 transition-colors flex items-center justify-center gap-1.5"
          >
            <RotateCcw className="w-3 h-3" />
            Volver a las fuentes del diseño
          </button>
        )}
      </div>
    </div>
  );
};

export const EditorSidebar: React.FC<EditorSidebarProps> = ({
  code,
  listaEditada = null,
  onResetColorVars,
  onCompartir,
  selectedElementId,
  onUpdateElement,
  onSelectElement,
  onSelectSection,
  onUpdateCountdown,
  onClearSelection,
  isSelectionMode,
  onToggleSelectionMode,
  pencilBtnRef,
  measureElement,
  onIterateModule,
  onToggleModuleVisibility,
  onToggleElementVisibility,
  onSaveInvitation,
  hasCode = false,
  hasUnsavedChanges = false,
  estadoInvitacion = 'saved',
  onNavigateHome,
  iterationAvailable,
  isModuleSelectionMode,
  onToggleModuleSelectionMode,
  selectedModuleName,
  onClearModuleSelection,
  fuentes,
  fuentesDelDiseno,
  onFontChange,
  colorVars = {},
  coloresDelDiseno = undefined,
  onUpdateColorVars,
  paletasVestimenta = [],
  onUpdateVestimentaPaleta,
  onOpenEventData
}) => {
  const navigate = useNavigate();
  const { lang, t } = useLanguage();

  // La lista de elementos. Se reconstruye solo cuando la invitación cambia por
  // completo (interpretarla tarda con archivos de varios MB); cuando el panel
  // edita un elemento, solo se vuelve a leer ese.
  const [lista, setLista] = useState(() => ({ codigo: code, completo: code, elementos: parseEditableElements(code) }));
  if (lista.codigo !== code) {
    const esEdicion = !!listaEditada && listaEditada.codigo === code;
    if (esEdicion && listaEditada) {
      // (Ojo: en este archivo "Map" es un ícono; por eso se usa un objeto.)
      const cambiados: Record<string, EditableElement> = {};
      for (const cambiado of listaEditada.elementos) cambiados[cambiado.geminiId] = cambiado;
      // Los que ya estaban se actualizan (así el que se está editando no
      // desaparece aunque su texto quede vacío un momento). Solo entra uno
      // nuevo si es el que la persona acaba de elegir en la vista previa.
      const elementos = lista.elementos.map((el) => cambiados[el.geminiId] || el);
      for (const id in cambiados) {
        if (id === selectedElementId && !lista.elementos.some((el) => el.geminiId === id)) elementos.push(cambiados[id]);
      }
      setLista({ codigo: code, completo: lista.completo, elementos });
    } else {
      setLista({ codigo: code, completo: code, elementos: parseEditableElements(code) });
    }
  }
  const elements = lista.elementos;
  
  // Un grupo por módulo, en el orden en que aparecen. Cada grupo lleva el
  // identificador exacto de su sección: es lo que entienden "ocultar sección",
  // "insertar después de" y "modificar módulo" (el nombre que se muestra,
  // "Ubicacion-Mapa", no casa con ningún identificador).
  const grupos = useMemo(() => {
    const porNombre: Record<string, { id: string; elementos: EditableElement[] }> = {};
    for (const el of elements) {
      const nombre = el.moduleName || 'Otros Elementos';
      if (!porNombre[nombre]) porNombre[nombre] = { id: el.moduleId || '', elementos: [] };
      porNombre[nombre].elementos.push(el);
    }
    return Object.entries(porNombre).map(([nombre, grupo]) => ({ nombre, id: grupo.id || nombre, elementos: grupo.elementos }));
  }, [elements]);
  const moduleNames = useMemo(() => grupos.filter((g) => g.nombre !== 'Otros Elementos'), [grupos]);

  const [activeTab, setActiveTab] = useState<'add' | 'modify'>('add');
  const [insertAfter, setInsertAfter] = useState<string>('Al final');
  const [moduleDescription, setModuleDescription] = useState('');
  const [designDescription, setDesignDescription] = useState('');

  const handleAddSubmit = () => {
    if (!moduleDescription.trim()) return;
    if (iterationAvailable < 1) return;
    onIterateModule('add', moduleDescription, insertAfter);
    setModuleDescription('');
  };

  const handleModifySubmit = () => {
    if (!designDescription.trim()) return;
    if (iterationAvailable < 1) return;
    if (!selectedModuleName) return;
    onIterateModule('modify', designDescription, selectedModuleName);
    setDesignDescription('');
  };

  return (
    <div className="w-80 md:w-96 flex flex-col h-full bg-white border-r border-pink-200 shadow-xl shadow-pink-100/50 z-20 shrink-0">
      
      {/* Header. Padding ajustado para que quepan Guardar, Compartir y Editar textos. */}
      <div className="h-14 border-b border-pink-100 flex items-center justify-between px-3 bg-pink-50/50 shrink-0">
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              // Salir del editor siempre ofrece las opciones (guardar, guardar
              // y reemplazar o conservar como borrador), aunque no haya cambios
              // recientes: así nunca se pierde una invitación generada.
              if (onNavigateHome) onNavigateHome();
              else navigate('/');
            }}
            className="p-1.5 rounded-lg text-gray-400 hover:text-pink-700 hover:bg-pink-100 transition-colors"
            title="Ir al Dashboard"
          >
            <Home className="w-4 h-4" />
          </button>
          <span className="font-semibold text-gray-800 tracking-tight">Módulos</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {hasCode && onSaveInvitation && (() => {
            const necesitaGuardar = hasUnsavedChanges || estadoInvitacion === 'draft';
            return (
              // Guardar se ve y se lee: dice "Guardar" cuando hay cambios por
              // guardar (o cuando aún es borrador) y "Guardado" cuando todo
              // está al día. Antes era solo un ícono pequeño.
              <button
                onClick={() => onSaveInvitation()}
                className={`flex items-center gap-1.5 px-2 py-2 rounded-xl text-xs font-semibold transition-colors ${
                  necesitaGuardar
                    ? 'bg-pink-600 text-white hover:bg-pink-700 shadow-sm shadow-pink-300'
                    : 'bg-white text-gray-500 border border-gray-200 hover:bg-gray-50'
                }`}
                title="Guardar Invitación"
                aria-label={necesitaGuardar ? 'Guardar cambios' : 'Invitación guardada'}
              >
                <Save className="w-4 h-4" />
                <span>{necesitaGuardar ? 'Guardar' : 'Guardado'}</span>
              </button>
            );
          })()}
          {onCompartir && (
            <button
              onClick={onCompartir}
              className="flex items-center gap-1.5 px-2 py-2 rounded-xl text-xs font-semibold transition-colors bg-white text-gray-600 border border-gray-200 hover:bg-gray-50"
              title="Compartir invitación"
              aria-label="Compartir invitación"
            >
              <Share2 className="w-4 h-4" />
            </button>
          )}
          <button
            ref={pencilBtnRef as React.RefObject<HTMLButtonElement>}
            onClick={onToggleSelectionMode}
            className={`relative flex items-center gap-1.5 rounded-xl transition-all font-medium text-xs ${
              isSelectionMode
                ? 'bg-pink-600 text-white shadow-lg shadow-pink-500/25 px-2.5 py-2 ring-2 ring-pink-300'
                : 'bg-gradient-to-r from-pink-50 to-rose-50 text-pink-600 hover:from-pink-100 hover:to-rose-100 px-2.5 py-2 border border-pink-200'
            }`}
            title={isSelectionMode ? 'Modo edición ACTIVO: haz clic en cualquier texto para cambiarlo' : 'Haz clic aquí y después en cualquier texto de la invitación para editarlo'}
            aria-label={isSelectionMode ? 'Desactivar modo edición de textos' : 'Activar modo edición de textos'}
            aria-pressed={isSelectionMode}
          >
            <Pencil className={`w-4 h-4 ${!isSelectionMode ? 'animate-pulse' : ''}`} />
            <span className="hidden md:inline">{isSelectionMode ? 'Editando ✓' : 'Editar textos'}</span>
            {!isSelectionMode && (
              <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-pink-400 rounded-full animate-ping" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
        {/* Selector de tipografía: SIEMPRE visible al inicio de la barra lateral */}
        {onOpenEventData && (
          <div className="px-3 pt-4">
            <button
              onClick={onOpenEventData}
              className="w-full flex items-center gap-2 px-3 py-2.5 bg-white border border-pink-200 rounded-xl text-sm font-medium text-pink-600 hover:bg-pink-50 transition-colors"
            >
              <ClipboardList className="w-4 h-4" />
              Completar datos del evento
            </button>
          </div>
        )}

        {/* Solo si la invitación usa al menos uno de estos colores: en las demás
            elegirlos no cambiaría nada. */}
        {onUpdateColorVars && (!coloresDelDiseno || Object.keys(coloresDelDiseno).length > 0 || Object.keys(colorVars).length > 0) && (
          <div className="px-3 pt-4">
            <div className="bg-white border border-gray-200 rounded-xl p-3 space-y-2.5">
              <div className="flex items-center gap-2">
                <Palette className="w-4 h-4 text-pink-600" />
                <h4 className="text-xs font-semibold text-gray-600">Colores de la invitación</h4>
              </div>
              <p className="text-[10px] text-gray-400 leading-snug">Cambian los colores de toda la invitación.</p>
              {/* Solo se elige el color con el selector visual; nada de códigos. */}
              <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                {PAPELES_DE_COLOR.filter(({ key }) => !coloresDelDiseno || key in coloresDelDiseno).map(({ key, label }) => (
                  <ColorDeInvitacion
                    key={key}
                    etiqueta={label}
                    valor={colorVars[key] || coloresDelDiseno[key]}
                    alCambiar={(hex) => onUpdateColorVars(key, hex)}
                  />
                ))}
              </div>
              {Object.keys(colorVars).length > 0 && onResetColorVars && (
                <button
                  onClick={onResetColorVars}
                  className="w-full py-1.5 text-xs text-gray-500 hover:text-gray-700 border border-gray-200 rounded-md hover:bg-gray-50 transition-colors"
                >
                  Restablecer colores originales
                </button>
              )}
            </div>
          </div>
        )}

        <TypographyCard fuentes={fuentes} delDiseno={fuentesDelDiseno} onCambiar={onFontChange} />

        {elements.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center space-y-4 opacity-70">
            <div className="w-16 h-16 bg-pink-50 rounded-full flex items-center justify-center border border-pink-100">
              <MousePointer2 className="w-8 h-8 text-pink-300" />
            </div>
            <div className="space-y-2">
              <h3 className="text-gray-700 font-medium">Sin elementos editables</h3>
              <p className="text-sm text-gray-500 max-w-[200px]">
                Genera una invitación para ver los módulos editables aquí.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-1 pb-4">
            {grupos.map(({ nombre, id, elementos }) => {
              const paletaVestimenta = onUpdateVestimentaPaleta
                ? paletasVestimenta.find((p) => p.id === id)
                : undefined;
              return (
              <div key={nombre}>
                <SectionHeader
                  groupName={nombre}
                  isHidden={elementos.every(el => el.isHidden)}
                  onToggleVisibility={() => onToggleModuleVisibility(id)}
                  onSelect={id ? () => onSelectSection?.(id) : undefined}
                />
                {paletaVestimenta && onUpdateVestimentaPaleta && (
                  <VestimentaPaletaCard
                    info={paletaVestimenta}
                    onCambiar={(colores) => onUpdateVestimentaPaleta(id, colores)}
                  />
                )}
                {elementos.map(el => (
                  <ElementEditor
                    key={el.geminiId}
                    element={el}
                    onUpdate={onUpdateElement}
                    onSelect={onSelectElement}
                    isSelected={selectedElementId === el.geminiId}
                    onToggleVisibility={() => onToggleElementVisibility(el.geminiId)}
                    measureElement={measureElement}
                    onUpdateCountdown={onUpdateCountdown}
                  />
                ))}
              </div>
              );
            })}

            {/* ============================================================ */}
            {/* DESIGN MODIFIER SECTION - AI ITERATIONS (per-module) */}
            {/* ============================================================ */}
            {AI_ITERATIONS_ENABLED && (
            <div className="mt-8 border-t border-pink-200 pt-6">
              <h3 className="text-sm font-bold text-gray-800 mb-2 flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-pink-100 flex items-center justify-center text-pink-600"><Wand2 className="w-3.5 h-3.5" /></span>
                Agregar / Modificar Módulo
              </h3>
              <div className="mb-4 text-xs text-gray-500">
                Iteraciones disponibles: <span className={`font-bold ${iterationAvailable > 0 ? 'text-pink-600' : 'text-red-500'}`}>{iterationAvailable}</span>
              </div>

              <div className="flex bg-gray-100 p-1 rounded-lg mb-4">
                <button
                  onClick={() => setActiveTab('add')}
                  className={`flex-1 text-xs font-medium py-2 rounded-md transition-colors ${activeTab === 'add' ? 'bg-white shadow-sm text-pink-600' : 'text-gray-500 hover:text-gray-700'}`}
                >
                  Agregar Módulo
                </button>
                <button
                  onClick={() => setActiveTab('modify')}
                  className={`flex-1 text-xs font-medium py-2 rounded-md transition-colors ${activeTab === 'modify' ? 'bg-white shadow-sm text-pink-600' : 'text-gray-500 hover:text-gray-700'}`}
                >
                  Modificar Módulo
                </button>
              </div>

              {activeTab === 'add' && (
                <div className="space-y-3 bg-pink-50/30 p-4 rounded-xl border border-pink-100">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-gray-600">Insertar después de:</label>
                    <select
                      value={insertAfter}
                      onChange={(e) => setInsertAfter(e.target.value)}
                      disabled={iterationAvailable < 1}
                      className="w-full bg-white border border-pink-200 rounded-lg px-3 py-2 text-sm text-gray-800 focus:outline-none focus:border-pink-400 focus:ring-1 focus:ring-pink-400 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <option value="Al principio">Al principio</option>
                      {moduleNames.map((g) => (
                        <option key={g.id} value={g.id}>{g.nombre}</option>
                      ))}
                      <option value="Al final">Al final</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-gray-600">Descripción del módulo:</label>
                    <textarea
                      value={moduleDescription}
                      onChange={(e) => setModuleDescription(e.target.value)}
                      placeholder="Ej. Una sección para mesa de postres con una imagen y texto descriptivo."
                      disabled={iterationAvailable < 1}
                      className="w-full bg-white border border-pink-200 rounded-lg px-3 py-2 text-sm text-gray-800 focus:outline-none focus:border-pink-400 focus:ring-1 focus:ring-pink-400 min-h-[80px] resize-y disabled:opacity-50 disabled:cursor-not-allowed"
                    />
                  </div>
                  <button
                    onClick={handleAddSubmit}
                    disabled={!moduleDescription.trim() || iterationAvailable < 1}
                    className="w-full py-2.5 bg-pink-600 hover:bg-pink-700 disabled:bg-pink-300 text-white rounded-lg text-sm font-semibold transition-colors shadow-md shadow-pink-500/20"
                  >
                    {iterationAvailable < 1 ? 'Sin iteraciones disponibles' : 'Generar Módulo'}
                  </button>
                </div>
              )}

              {activeTab === 'modify' && (
                <div className="space-y-3 bg-pink-50/30 p-4 rounded-xl border border-pink-100">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-gray-600">Módulo a modificar:</label>
                    <button
                      onClick={onToggleModuleSelectionMode}
                      disabled={iterationAvailable < 1}
                      className={`w-full py-2 px-3 rounded-lg text-sm font-medium transition-colors border ${
                        isModuleSelectionMode
                          ? 'bg-pink-600 text-white border-pink-600'
                          : selectedModuleName
                          ? 'bg-white text-pink-600 border-pink-300 hover:bg-pink-50'
                          : 'bg-white text-gray-600 border-pink-200 hover:bg-pink-50 disabled:opacity-50 disabled:cursor-not-allowed'
                      }`}
                    >
                      {isModuleSelectionMode
                        ? 'Haz click en un módulo de la invitación...'
                        : selectedModuleName
                        ? `Seleccionado: ${selectedModuleName}`
                        : 'Seleccionar módulo en la invitación'}
                    </button>
                    {selectedModuleName && !isModuleSelectionMode && (
                      <button
                        onClick={onClearModuleSelection}
                        className="text-xs text-gray-400 hover:text-red-500 transition-colors"
                      >
                        Cambiar selección
                      </button>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-gray-600">Descripción de los cambios:</label>
                    <textarea
                      value={designDescription}
                      onChange={(e) => setDesignDescription(e.target.value)}
                      placeholder="Ej. Cambia la paleta de colores a tonos azules y haz que los bordes sean más redondeados."
                      disabled={iterationAvailable < 1 || !selectedModuleName}
                      className="w-full bg-white border border-pink-200 rounded-lg px-3 py-2 text-sm text-gray-800 focus:outline-none focus:border-pink-400 focus:ring-1 focus:ring-pink-400 min-h-[100px] resize-y disabled:opacity-50 disabled:cursor-not-allowed"
                    />
                  </div>
                  <button
                    onClick={handleModifySubmit}
                    disabled={!designDescription.trim() || iterationAvailable < 1 || !selectedModuleName}
                    className="w-full py-2.5 bg-pink-600 hover:bg-pink-700 disabled:bg-pink-300 text-white rounded-lg text-sm font-semibold transition-colors shadow-md shadow-pink-500/20"
                  >
                    {iterationAvailable < 1
                      ? 'Sin iteraciones disponibles'
                      : !selectedModuleName
                      ? 'Selecciona un módulo primero'
                      : 'Aplicar Cambios'}
                  </button>
                </div>
              )}
            </div>
            )}
            {/* ============================================================ */}
          </div>
        )}

        {/* Al final: la confirmación de asistencia se gestiona desde la app. */}
        <div className="mt-6 px-3 pb-2">
          <a
            href={EVENTOS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between gap-2 w-full px-3 py-2.5 bg-white border border-pink-200 rounded-xl text-sm font-medium text-pink-600 hover:bg-pink-50 transition-colors"
          >
            <span className="flex items-center gap-2">
              <CalendarCheck className="w-4 h-4" />
              Configurar RSVP
            </span>
            <ExternalLink className="w-3.5 h-3.5 text-gray-400" />
          </a>
          <p className="mt-1.5 text-xs text-gray-500 leading-snug">
            Gestiona tu invitación y las confirmaciones de tus invitados.
          </p>
        </div>
      </div>

      {/* Pie: el catálogo queda siempre a la mano, aunque la lista de módulos
          sea larga. Abre en otra pestaña: aquí puede haber cambios sin guardar. */}
      <div className="shrink-0 border-t border-pink-100 px-3 py-2 bg-white">
        <a
          href={enlaceAlCatalogo(lang)}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-center gap-2 w-full px-3 py-2 rounded-xl border border-pink-200 bg-pink-50/60 text-pink-700 text-xs font-semibold hover:bg-pink-100 hover:border-pink-300 transition-colors"
          title={t('editor.catalogTitle')}
          aria-label={t('editor.catalogTitle')}
        >
          <LayoutGrid className="w-4 h-4" />
          {t('editor.catalog')}
        </a>
      </div>
    </div>
  );
};
