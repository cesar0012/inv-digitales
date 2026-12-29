import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Loader2, ClipboardList, Palette, X, Send, SkipForward } from 'lucide-react';
import { EditorSidebar, describirElemento, type EditableElement, type PaletaVestimentaInfo } from './EditorSidebar';
import { EditorOnboarding } from './EditorOnboarding';
import { PreviewPane, PreviewPaneHandle } from './PreviewPane';
import { InitialView } from './InitialView';
import { EventWizard, WizardResult } from './wizard/EventWizard';
import { SelectedElement, Attachment, ProjectPage, InvitationMetadata, EditorConfig, LocalImageFile } from '../types';
import { IMAGE_SOURCES } from '../constants';
import { generateWebProject, addModuleToProject, modifyProjectDesign, iterateModule, aiFillEventData } from '../services/aiService';
import { resolveSchema, missingRequired, applyDeterministicData, adaptContextoEvento, adaptarVocabularioEvento, collectTextTargets, applyTextByIndex, parecePlaceholder } from '../server/eventDataSchema.js';
import type { MetricasElemento } from './editor/friendlyStyles';
import {
  aplicarEdicionEnElemento, alternarOculto, buscarElemento, cambiarElementoEnCodigo,
  conFechaDeCuentaEnTexto, esCuentaRegresiva, nodoEnRuta, nodosAAlternar, rutaDelTexto,
  type EdicionElemento, type Visibilidad
} from './editor/elementEdit';
import { analizarFuentes, cssDeFuentes, conFuentes, leerFuentes, ponerFuentesEnDocumento, type FuentesElegidas } from './editor/fuentes';
import { coloresDeDisenoEnCodigo } from './editor/paleta';
import {
  paletasVestimentaDeDocumento, textoRuntimeVestimenta, serializarPaleta, limitarColores,
  scriptRuntimeHtml, ATTR_PALETA, ATTR_RUNTIME
} from '../shared/vestimentaPaleta';
import { consumeCredit, saveInvitation, saveInvitationDraft, updateInvitationContent, getInvitationContentDetailed, getInvitationLink, getDefaultFonts, getUser, getPublicUrl, CODIGO_PLANTILLA_CATALOGO } from '../services/apiService';
import { festejadosDe } from '../services/publicUrl';
import { InvitationReady } from './InvitationReady';
import { ReplaceInvitationNotice } from './ReplaceInvitationNotice';
import { ShareModal } from './ShareModal';
import { injectMetadata, extractMetadata, buildMetadataFromHTML } from '../services/metadataService';
import { useAuth } from '../contexts/AuthContext';
import { getLocalImages, hasLocalImages, buildLocalImageContext, getEventFolder } from '../services/localImageService';
import { InvitationFile } from '../types';
import { normalizeEditableIds } from '../services/editableElementsService';
import { replaceBase64WithPlaceholders, extractModuleHtml, reinsertModuleHtml, insertModuleAtPosition } from '../services/moduleService';

const GENERATING_TEXTS = [
  'Generando Invitación...',
  'Agregando colores...',
  'Seleccionando fotos...',
  'Eligiendo la fuente ideal...',
  'Aplicando estilos...',
  'Creando diseño único...',
  'Optimizando elementos...',
  'Finalizando invitación...',
];

// Cambiar la tipografía ya no re-tematiza la invitación: es una capa aparte
// que solo redeclara reglas de fuente (ver editor/fuentes.ts).

/** Paletas de código de vestimenta que trae un código de invitación. */
const paletasVestimentaDeCodigo = (codigo: string): PaletaVestimentaInfo[] => {
  try {
    const doc = new DOMParser().parseFromString(codigo, 'text/html');
    return paletasVestimentaDeDocumento(doc) as PaletaVestimentaInfo[];
  } catch {
    return [];
  }
};

export const EditorView: React.FC = () => {
  const { filename } = useParams<{ filename?: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user: authUser, token } = useAuth();
  const userId = authUser?.id.toString() || '';
  const purchaseId = searchParams.get('purchaseId') || '';
  // El plan de la dirección manda. Su identificador llega como texto en la
  // dirección y la sesión lo trae como número: comparados tal cual nunca
  // coincidían y el editor tomaba otro plan del usuario.
  const activePlan = authUser?.plans?.find(p => String(p.purchase_id) === String(purchaseId))
    || authUser?.plans?.find(p => (p.iteration_credits - p.iteration_used) > 0)
    || authUser?.plans?.[0];
  // Iteraciones hechas en esta visita, por plan. El usuario de la sesión trae
  // el conteo de cuando entró: sin esto, el contador seguía marcando las que ya se gastaron.
  const [iteracionesHechas, setIteracionesHechas] = useState<Record<string, number>>({});
  const iterationAvailable = activePlan
    ? Math.max(0, activePlan.iteration_credits - activePlan.iteration_used - (iteracionesHechas[String(activePlan.purchase_id)] || 0))
    : 0;
  const effectivePurchaseId = activePlan?.purchase_id || purchaseId;
  
  const [hasStarted, setHasStarted] = useState(false);
  // New event-first flow by default; ?modo=clasico keeps the previous free-text generator.
  const [classicMode, setClassicMode] = useState(searchParams.get('modo') === 'clasico');
  const [pages, setPages] = useState<ProjectPage[]>([]);
  const [activePageId, setActivePageId] = useState<string>('');
  
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatingMessage, setGeneratingMessage] = useState('Generando Invitación...');
  const [selectedElement, setSelectedElement] = useState<SelectedElement | null>(null);

  // === Datos específicos del evento (se piden durante la generación) ===
  // Mientras corre la generación el overlay de loading muestra un formulario
  // con los campos que requiere el tipo de evento. Si al terminar la
  // generación ya están todos los campos requeridos, se aplican y se entra;
  // si falta alguno, el overlay permanece avisando que la invitación ya está
  // generada pero necesita esos datos. La inyección es un proceso agéntico:
  // pase determinista (placeholders canónicos del 00-PROMPT-BASE + atributos
  // memory_*) + pase IA (Gemini indexa nodos compactos, sin base64).
  const [eventData, setEventData] = useState<Record<string, string>>({});
  const eventDataRef = useRef<Record<string, string>>({}); // espejo fresco (closures de generación)
  const [generationFinished, setGenerationFinished] = useState(false);
  const [applyingData, setApplyingData] = useState(false);
  const pendingCodeRef = useRef<string>('');
  const autoApplyRef = useRef(false);
  // El formulario de datos SOLO existe durante la generación de una invitación.
  // isGenInvitation distingue ese loading de los demás (guardar, tipografía,
  // iterar módulos), que muestran el spinner pero jamás el formulario.
  const [isGenInvitation, setIsGenInvitation] = useState(false);
  // El usuario saltó o envió el formulario mientras la generación corría:
  // el formulario desaparece, la generación sigue y al terminar entra directo.
  const [formHidden, setFormHidden] = useState(false);
  const formHiddenRef = useRef(false);
  const eventDataKey = `event_data_${purchaseId || 'nuevo'}`;
  
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const pencilBtnRef = useRef<HTMLElement>(null);
  const [isModuleSelectionMode, setIsModuleSelectionMode] = useState(false);
  const [selectedModuleName, setSelectedModuleName] = useState<string | null>(null);
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  
  const [editorConfig, setEditorConfig] = useState<EditorConfig>({
    eventType: '',
    theme: '',
    primaryColor: '#f472b6',
    secondaryColor: '#fb7185',
    eventDetails: '',
    eventDate: '',
    eventTime: ''
  });
  const dataSchema = resolveSchema(editorConfig.eventType || 'Otro');
  const missingFields = missingRequired(dataSchema, eventData);
  const [showEventDataModal, setShowEventDataModal] = useState(false);
  const [applyingModalData, setApplyingModalData] = useState(false);
  const [colorVars, setColorVars] = useState<Record<string, string>>({});
  
  const [existingMetadata, setExistingMetadata] = useState<InvitationMetadata | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [showUnsavedModal, setShowUnsavedModal] = useState(false);
  // Categoría real de la invitación abierta: borrador (aún sin guardar),
  // guardada (privada) o destacada (is_active = 1, la única pública).
  const [estadoInvitacion, setEstadoInvitacion] = useState<'draft' | 'saved' | 'featured'>('draft');
  // Invitación creada durante esta visita (todavía sin nombre de archivo en la
  // dirección), su enlace público y la pantalla "Invitación lista".
  const [archivoCreado, setArchivoCreado] = useState<string | null>(null);
  const [enlacePublico, setEnlacePublico] = useState<string | null>(null);
  const [invitacionLista, setInvitacionLista] = useState(false);
  const [mostrarCompartir, setMostrarCompartir] = useState(false);
  // Archivo actual aunque la dirección aún no cambie (replaceState no refresca
  // los parámetros de React Router). Se usa para el autoguardado de borrador.
  const archivoActualRef = useRef<string | null>(null);
  // Último HTML que el servidor ya tiene como borrador (o versión guardada).
  const ultimoEnviadoBorradorRef = useRef('');
  const borradorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Cuando el asistente entrega el diseño, se guarda solo en cuanto cargue.
  const guardarAlCargarRef = useRef(false);
  // Nombres de los festejados tal como los trae el asistente: con ellos se
  // forma el enlace ("boda-de-ana-y-luis-7k2q"). Dura hasta que el diseño se guarda.
  const festejadosDelAsistenteRef = useRef<string[]>([]);
  // Un diseño nuevo está a punto de guardarse y el plan ya tiene una invitación
  // publicada: se pregunta antes de reemplazar su enlace.
  const [avisoReemplazo, setAvisoReemplazo] = useState<{ enlaceAnterior: string } | null>(null);
  const [rotatingTextIndex, setRotatingTextIndex] = useState(0);
  const rotatingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const previewRef = useRef<PreviewPaneHandle>(null);

  // Tipografía global configurada por el admin (Google Fonts para textos y
  // títulos). Es la que usa la generación y el default del selector del editor.
  const [globalFonts, setGlobalFonts] = useState<{ fontBase: string; fontHeading: string }>({
    fontBase: 'Playfair Display',
    fontHeading: ''
  });
  const globalFontsRef = useRef(globalFonts);

  useEffect(() => {
    getDefaultFonts()
      .then(f => {
        const next = { fontBase: f.fontBase || 'Playfair Display', fontHeading: f.fontHeading || '' };
        setGlobalFonts(next);
        globalFontsRef.current = next;
      })
      .catch(err => console.warn('[FONTS] No se pudo cargar la tipografía global:', err));
  }, []);

  // Restaurar datos del evento tecleados antes de un refresh (por si el
  // usuario recarga durante una generación larga).
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(eventDataKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        setEventData(parsed);
        eventDataRef.current = parsed || {};
      }
    } catch { /* storage no disponible */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventDataKey]);

  const activePage = pages.find(p => p.id === activePageId);
  const code = activePage?.code || '';

  // Código de la página activa y su documento ya interpretado. Se conservan
  // entre ediciones: las invitaciones pesan varios MB y reinterpretarlas en
  // cada cambio (o en cada letra) trabaría el navegador.
  const codigoRef = useRef(code);
  const docCacheRef = useRef<{ fuente: string; doc: Document } | null>(null);
  // Texto que se está editando y su posición dentro del elemento. La posición
  // se fija al primer cambio y se conserva aunque el texto quede vacío: así
  // cada letra va siempre al mismo lugar.
  const textoEditadoRef = useRef<{ geminiId: string; ruta: number[] } | null>(null);
  // Elementos que acaba de cambiar el panel: la barra lateral actualiza solo
  // esos en vez de volver a interpretar la invitación completa.
  const [listaEditada, setListaEditada] = useState<{ codigo: string; elementos: EditableElement[] } | null>(null);
  // Tipografía elegida en el panel (vacío = como en el diseño) y la que trae
  // el diseño en cada papel, para contarlo en el panel.
  const [fuentes, setFuentes] = useState<FuentesElegidas>({ textos: '', titulos: '' });
  const [fuentesDelDiseno, setFuentesDelDiseno] = useState<{ textos: string; titulos: string }>({ textos: '', titulos: '' });
  // Con qué colores pinta el diseño cada papel, para mostrarlos en los cuadros
  // de la paleta antes de que la persona elija otros.
  const [coloresDeDiseno, setColoresDeDiseno] = useState<Record<string, string>>({});
  // Paleta de código de vestimenta de cada sección (colores y cantidad).
  const [paletasVestimenta, setPaletasVestimenta] = useState<PaletaVestimentaInfo[]>([]);

  // Si el código cambió por fuera de fijarCodigo, el documento guardado ya no sirve.
  useEffect(() => {
    if (activePage && activePage.code !== codigoRef.current) {
      codigoRef.current = activePage.code;
      docCacheRef.current = null;
      setFuentes(leerFuentes(activePage.code));
      setPaletasVestimenta(paletasVestimentaDeCodigo(activePage.code));
    }
  }, [activePage]);

  /** El documento de la página activa, interpretado una sola vez. */
  const documentoActual = (): Document | null => {
    const fuente = codigoRef.current;
    if (!fuente) return null;
    if (docCacheRef.current?.fuente === fuente) return docCacheRef.current.doc;
    const doc = new DOMParser().parseFromString(fuente, 'text/html');
    docCacheRef.current = { fuente, doc };
    return doc;
  };

  /** Deja al día el código de la página activa. "doc" es ese código ya interpretado, si se tiene. */
  const fijarCodigo = (nuevo: string, doc?: Document) => {
    codigoRef.current = nuevo;
    docCacheRef.current = doc ? { fuente: nuevo, doc } : null;
    setPages(prev => prev.map(p => p.id === activePageId ? { ...p, code: nuevo } : p));
  };

  /** Cuando la invitación cambia por completo se carga otra en el editor. */
  const cargarPagina = (newPage: ProjectPage) => {
    codigoRef.current = newPage.code;
    docCacheRef.current = null;
    textoEditadoRef.current = null;
    setPages([newPage]);
    setActivePageId(newPage.id);
    // Tipografía ya elegida para esta invitación (vacío si es nueva) y la que
    // trae el diseño, para contarlo en la tarjeta.
    setFuentes(leerFuentes(newPage.code));
    setFuentesDelDiseno(analizarFuentes(newPage.code).delDiseno);
    setColoresDeDiseno(coloresDeDisenoEnCodigo(newPage.code));
    setPaletasVestimenta([]);
    // Se interpreta el documento en cuanto el navegador esté desocupado: así el
    // primer cambio (y la primera letra) no esperan.
    const interpretar = () => {
      const doc = documentoActual();
      if (doc) setPaletasVestimenta(paletasVestimentaDeDocumento(doc) as PaletaVestimentaInfo[]);
    };
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(interpretar, { timeout: 4000 });
    else window.setTimeout(interpretar, 300);
  };

  useEffect(() => {
    if (filename) {
      archivoActualRef.current = decodeURIComponent(filename);
      loadExistingInvitation(filename);
    } else {
      archivoActualRef.current = null;
    }
    
    // Verificar si viene del catálogo
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('fromCatalogo') === 'true') {
      const catalogoHtml = localStorage.getItem('catalogo_html');
      if (catalogoHtml) {
        loadFromCatalogo(catalogoHtml);
        // Limpiar
        localStorage.removeItem('catalogo_html');
        localStorage.removeItem('catalogo_filename');
      }
    }
  }, [filename]);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges) {
        e.preventDefault();
        e.returnValue = '';
        return '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  useEffect(() => {
    if (isGenerating) {
      setRotatingTextIndex(0);
      rotatingIntervalRef.current = setInterval(() => {
        setRotatingTextIndex(prev => (prev + 1) % GENERATING_TEXTS.length);
      }, 2500);
    } else {
      if (rotatingIntervalRef.current) {
        clearInterval(rotatingIntervalRef.current);
        rotatingIntervalRef.current = null;
      }
    }
    return () => {
      if (rotatingIntervalRef.current) {
        clearInterval(rotatingIntervalRef.current);
        rotatingIntervalRef.current = null;
      }
    };
  }, [isGenerating]);

  const loadFromCatalogo = (htmlContent: string) => {
    const metadata = extractMetadata(htmlContent);
    if (metadata) {
      setExistingMetadata(metadata);
      setEditorConfig({
        eventType: metadata.eventType || '',
        theme: metadata.theme || '',
        primaryColor: metadata.primaryColor || '#f472b6',
        secondaryColor: metadata.secondaryColor || '#fb7185',
        eventDetails: '',
        eventDate: '',
        eventTime: '',
        fontBase: metadata.fontBase || globalFontsRef.current.fontBase,
        fontHeading: metadata.fontHeading || ''
      });
    }
    
    const newPage: ProjectPage = {
      id: 'home-' + Date.now(),
      name: 'Inicio',
      path: 'index.html',
      code: normalizeEditableIds(htmlContent),
      isCreated: true
    };
    cargarPagina(newPage);
    setHasStarted(true);
    archivoActualRef.current = null;
    ultimoEnviadoBorradorRef.current = '';
    setEstadoInvitacion('draft');
    setHasUnsavedChanges(false);
    // Personalizar una plantilla del catálogo también se guarda como borrador
    // en cuanto carga: si se cierra el editor, no se pierde lo que se iba a editar.
    guardarAlCargarRef.current = true;
  };

  const loadExistingInvitation = async (filename: string) => {
    setIsLoadingFile(true);
    try {
      const decodedFilename = decodeURIComponent(filename);
      const detalle = await getInvitationContentDetailed(decodedFilename, userId, token);
      const htmlContent = detalle.html;
      // La invitación abre con su borrador más reciente si existe, pero su
      // categoría sigue siendo la guardada/destacada (el borrador queda
      // pendiente hasta pulsar "Guardar").
      const codigoNormalizado = normalizeEditableIds(htmlContent);
      setEstadoInvitacion(detalle.isTemplate ? 'draft' : detalle.isActive ? 'featured' : detalle.status === 'draft' ? 'draft' : 'saved');
      setHasUnsavedChanges(detalle.hasDraft);
      // El editor trabaja con el HTML normalizado: si se compara con el texto
      // crudo, el autoguardado cree que hay cambios sin que la persona edite.
      ultimoEnviadoBorradorRef.current = codigoNormalizado;
      
      // recuperar paleta previa si el archivo trae el bloque de overrides
      try {
        const dd = new DOMParser().parseFromString(htmlContent, 'text/html');
        const ov = dd.querySelector('style[data-editor-color-vars]');
        if (ov) {
          const vars: Record<string, string> = {};
          const re = /--([a-z-]+)-color:\s*([^;!]+)!?important?;/gi;
          let mm; while ((mm = re.exec(ov.textContent || ''))) vars[mm[1].replace(/-color$/, '').replace(/-color$/, '')] = mm[2].trim();
          setColorVars(vars);
        }
      } catch { /* noop */ }
      const metadata = extractMetadata(htmlContent);
      if (metadata) {
        setExistingMetadata(metadata);
        setEditorConfig({
          eventType: metadata.eventType || '',
          theme: metadata.theme || '',
          primaryColor: metadata.primaryColor || '#f472b6',
          secondaryColor: metadata.secondaryColor || '#fb7185',
          eventDetails: '',
          eventDate: '',
          eventTime: '',
          fontBase: metadata.fontBase || globalFontsRef.current.fontBase,
          fontHeading: metadata.fontHeading || ''
        });
      } else {
        // Invitación sin metadatos de fuentes: usar la tipografía global
        setEditorConfig(prev => ({ ...prev, fontBase: globalFontsRef.current.fontBase, fontHeading: globalFontsRef.current.fontHeading }));
      }
      
      const newPage: ProjectPage = {
        id: 'home-' + Date.now(),
        name: 'Inicio',
        path: 'index.html',
        code: codigoNormalizado,
        isCreated: true
      };
      cargarPagina(newPage);
      setHasStarted(true);
      // Enlace público, para compartir desde el editor. Solo si la invitación
      // está a la vista (si otra del mismo plan es la destacada, no se abre).
      getInvitationLink(decodedFilename, token || '')
        .then((enlace) => setEnlacePublico(enlace.isActive ? enlace.publicUrl : null))
        .catch(() => { /* sin enlace: no se ofrece compartir */ });
    } catch (error: any) {
      console.error('Error loading invitation:', error);
      alert(`Error al cargar la invitación: ${error.message}`);
    } finally {
      setIsLoadingFile(false);
    }
  };

  // === Pipeline de datos específicos ===
  const handleEventDataChange = (key: string, value: string) => {
    setEventData(prev => {
      const next = { ...prev, [key]: value };
      eventDataRef.current = next;
      try { sessionStorage.setItem(eventDataKey, JSON.stringify(next)); } catch { /* noop */ }
      return next;
    });
  };

  /**
   * Proceso agéntico de inyección de datos en la invitación YA generada:
   * 1) pase determinista: localiza placeholders canónicos (00-PROMPT-BASE)
   *    vía memory_key / data-gemini-id dentro de cada módulo;
   * 2) pase IA (Gemini vía /api/event-data/ai-fill): un índice compacto de
   *    nodos editables viaja al servidor (nunca el HTML ni base64) y vuelve
   *    una lista de colocaciones que se aplican localmente.
   * Cualquier fallo se degrada con elegancia: se continúa con lo aplicado.
   */
  const applyEventDataPipeline = async (rawCode: string, opts?: { force?: boolean }): Promise<string> => {
    try {
      const currentData = eventDataRef.current;
      const hasAny = Object.values(currentData).some(v => (v || '').toString().trim());
      if (!hasAny) return rawCode;

      const schema = resolveSchema(editorConfig.eventType);
      const doc = new DOMParser().parseFromString(rawCode, 'text/html');
      // Vocabulario por evento: los módulos del rack nacieron como diseños de
      // XV ("Mis XV años", "la quinceañera", "Chambelanes"…). Se adapta al
      // evento elegido ANTES de escribir los datos. Determinista, sin IA.
      try {
        const vocabCambios = adaptarVocabularioEvento(doc, editorConfig.eventType);
        if (vocabCambios.length) console.log('[VOCAB]', vocabCambios.length, 'textos adaptados al evento');
      } catch (err: any) {
        console.warn('[VOCAB] adaptación de vocabulario omitida:', err?.message);
      }
      // force=true: al terminar la generación los datos del formulario son la
      // verdad del usuario y GANAN sobre el texto (placeholder o inventado por
      // el adaptador IA). En el modal del editor se respeta lo ya escrito.
      const deterministicApplied = applyDeterministicData(doc, schema, currentData, opts);

      // Adaptación contextual por tipo de evento (XV/bautizo/cumpleaños = un
      // festejado): quita el slot del segundo nombre, oculta la segunda familia
      // de padres, ajusta rótulos ("Nuestros padres" → "Mis papás") y limpia
      // pares de padrinos vacíos. Determinista — no consume IA.
      let contextoCambios: string[] = [];
      try {
        contextoCambios = adaptContextoEvento(doc, schema, currentData);
      } catch (err: any) {
        console.warn('[EVENT-DATA] adaptación contextual omitida:', err?.message);
      }

      let ops: { i: number; t: string }[] = [];
      try {
        const targets = collectTextTargets(doc);
      if (targets.length > 0) {
        const res = await aiFillEventData(editorConfig.eventType, currentData, targets);
        // Fuera del final de la generación (la ventana "Completar datos del
        // evento"), la IA solo escribe sobre textos de ejemplo. Sin esto
        // reescribía textos de verdad: llegó a poner "Lluvia de sobres" en
        // el rótulo "Teléfono" de la confirmación.
        ops = (res.items || []).filter((op) => opts?.force || parecePlaceholder(targets[Number(op.i)]?.t || ''));
      }
      } catch (err: any) {
        console.warn('[EVENT-DATA] pase IA no disponible, continúo con determinista:', err?.message);
      }

      for (const op of ops) applyTextByIndex(doc, op);
      console.log('[EVENT-DATA] determinista:', deterministicApplied, '| contexto:', contextoCambios.length, contextoCambios, '| colocaciones IA:', ops.length);
      return '<!DOCTYPE html>' + doc.documentElement.outerHTML;
    } catch (err: any) {
      console.warn('[EVENT-DATA] inyección falló, la invitación continúa sin datos:', err?.message);
      return rawCode;
    }
  };

  /** Carga el HTML tal cual en el editor (sin inyección de datos). */
  const loadRawIntoEditor = (rawCode: string) => {
    const codigo = normalizeEditableIds(rawCode);
    const newPage: ProjectPage = {
      id: 'home-' + Date.now(),
      name: 'Inicio',
      path: 'index.html',
      code: codigo,
      isCreated: true
    };
    cargarPagina(newPage);
    setExistingMetadata(null);
    archivoActualRef.current = null;
    ultimoEnviadoBorradorRef.current = '';
    setEstadoInvitacion('draft');
    setHasUnsavedChanges(true);
    // Cualquier diseño recién generado (asistente o modo clásico) se guarda
    // como borrador en cuanto carga: si se cierra el editor, no se pierde.
    guardarAlCargarRef.current = true;
    setEditorConfig(prev => ({
      ...prev,
      fontBase: prev.fontBase || globalFontsRef.current.fontBase,
      fontHeading: prev.fontHeading || ''
    }));
  };

  /** Termina la generación: inyecta datos y carga la invitación en el editor. */
  const finishGeneration = async (rawCode: string) => {
    setApplyingData(true);
    setGeneratingMessage('Colocando tus datos en la invitación...');
    let finalCode = rawCode;
    try {
      finalCode = await applyEventDataPipeline(rawCode, { force: true });
    } finally {
      loadRawIntoEditor(finalCode);
      setGenerationFinished(false);
      setApplyingData(false);
      setGeneratingMessage('');
      try { sessionStorage.removeItem(eventDataKey); } catch { /* noop */ }
      pendingCodeRef.current = '';
      setIsGenInvitation(false);
      setIsGenerating(false);
    }
  };

  /** Omite el gate: entra al editor sin datos (podrá llenarlos después).
   *  Si la generación aún corre, solo oculta el formulario y espera: al
   *  terminar entrará directamente a la invitación sin aplicar datos. */
  const skipEventData = () => {
    if (pendingCodeRef.current) {
      loadRawIntoEditor(pendingCodeRef.current);
      setGenerationFinished(false);
      pendingCodeRef.current = '';
      setIsGenInvitation(false);
      setIsGenerating(false);
    } else {
      // Generación en curso: fuera formulario, el loading sigue su curso.
      formHiddenRef.current = true;
      setFormHidden(true);
      setGeneratingMessage('');
    }
  };

  /** Modal del editor: aplica los datos sobre el código actual. */
  const handleApplyModalData = async () => {
    if (!activePage || applyingModalData) return;
    setApplyingModalData(true);
    try {
      const injected = await applyEventDataPipeline(activePage.code);
      fijarCodigo(normalizeEditableIds(injected));
      setHasUnsavedChanges(true);
      setShowEventDataModal(false);
    } finally {
      setApplyingModalData(false);
    }
  };

  /** Paleta global: inyecta/reemplaza el bloque de overrides de variables. */
  // El color se ve al instante: se aplica directo en el documento de la vista
  // previa. El código de la invitación se actualiza un momento después, porque
  // el selector dispara un cambio por cada movimiento y no hace falta
  // reescribirlo en cada uno.
  const colorVarsRef = useRef(colorVars);
  const colorDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cssDePaleta = (vars: Record<string, string>): string => {
    const entradas = Object.entries(vars).filter(([, v]) => v);
    return `/* Paleta del editor */\n:root, [data-gemini-id] {\n${entradas.map(([k, v]) => `  --${k}-color: ${v} !important;`).join('\n')}\n}`;
  };
  const aplicarPaletaAlCodigo = () => {
    colorDebounceRef.current = null;
    const base = codigoRef.current;
    const doc = documentoActual();
    if (!doc) return;
    let styleEl = doc.querySelector('style[data-editor-color-vars]') as HTMLStyleElement | null;
    const yaEstaba = !!styleEl;
    if (!styleEl) {
      styleEl = doc.createElement('style');
      styleEl.setAttribute('data-editor-color-vars', 'true');
      doc.head.appendChild(styleEl);
    }
    const antes = yaEstaba ? styleEl.outerHTML : null;
    const css = cssDePaleta(colorVarsRef.current);
    styleEl.textContent = css;
    const nuevo = (antes ? cambiarElementoEnCodigo(base, antes, styleEl.outerHTML) : null)
      ?? '<!DOCTYPE html>' + doc.documentElement.outerHTML;
    fijarCodigo(nuevo, doc);
    previewRef.current?.aplicarEstilosDePaleta(css, base, nuevo);
  };
  const handleUpdateColorVars = (key: string, value: string) => {
    if (!activePage) return;
    const next = { ...colorVars, [key]: value };
    colorVarsRef.current = next;
    setColorVars(next);
    setHasUnsavedChanges(true);
    previewRef.current?.aplicarEstilosDePaleta(cssDePaleta(next), codigoRef.current, null);
    if (colorDebounceRef.current) clearTimeout(colorDebounceRef.current);
    colorDebounceRef.current = setTimeout(aplicarPaletaAlCodigo, 180);
  };
  const handleResetColorVars = () => {
    if (!activePage) return;
    colorVarsRef.current = {};
    setColorVars({});
    setHasUnsavedChanges(true);
    previewRef.current?.aplicarEstilosDePaleta(cssDePaleta({}), codigoRef.current, null);
    if (colorDebounceRef.current) clearTimeout(colorDebounceRef.current);
    colorDebounceRef.current = setTimeout(aplicarPaletaAlCodigo, 180);
  };

  // --- Paleta de código de vestimenta -------------------------------------
  // Los colores elegidos se guardan en data-vestimenta-paleta de la sección y
  // un runtime inyectado los pinta sobre las muestras reales del módulo. Aquí
  // se actualiza el preview al instante y el código con un pequeño retraso.
  const vestimentaPendienteRef = useRef<Record<string, string[]> | null>(null);
  const vestimentaDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Al restablecer la paleta hay que recargar la vista previa: así el módulo
  // vuelve a su aspecto original (el runtime no revierte lo ya pintado).
  const vestimentaForzarRecargaRef = useRef(false);

  const insertarRuntimeEnHtml = (html: string): string => (/<\/body>/i.test(html)
    ? html.replace(/<\/body>/i, () => `${scriptRuntimeHtml()}\n</body>`)
    : html + scriptRuntimeHtml());

  const quitarRuntimeDeHtml = (html: string): string => html.replace(
    new RegExp(`<script[^>]*${ATTR_RUNTIME}[^>]*>[\\s\\S]*?<\\/script>\\s*`, 'gi'),
    ''
  );

  const aplicarVestimentaEnDocumento = (doc: Document, cambios: Record<string, string[]>) => {
    const secciones = Array.from(doc.querySelectorAll('section'));
    for (const id of Object.keys(cambios)) {
      const sec = secciones.find((s) => s.getAttribute('data-gemini-id') === id);
      if (!sec) continue;
      const paleta = limitarColores(cambios[id] || []) as string[];
      if (paleta.length) sec.setAttribute(ATTR_PALETA, serializarPaleta(paleta));
      else sec.removeAttribute(ATTR_PALETA);
    }
    const hayPaleta = !!doc.querySelector(`section[${ATTR_PALETA}]`);
    const runtime = doc.querySelector(`script[${ATTR_RUNTIME}]`);
    if (hayPaleta && !runtime) {
      const sc = doc.createElement('script');
      sc.setAttribute(ATTR_RUNTIME, 'true');
      sc.textContent = textoRuntimeVestimenta();
      (doc.body || doc.documentElement).appendChild(sc);
    } else if (!hayPaleta) {
      doc.querySelectorAll(`script[${ATTR_RUNTIME}]`).forEach((s) => s.remove());
    }
  };

  const aplicarVestimentaEnVivo = (vivo: Document, cambios: Record<string, string[]>) => {
    aplicarVestimentaEnDocumento(vivo, cambios);
    const win = vivo.defaultView as (Window & { __imVestimentaPaletaAplicar?: (root?: unknown) => void }) | null;
    if (!win) return;
    const correr = () => {
      try { win.__imVestimentaPaletaAplicar?.(); } catch { /* noop */ }
    };
    correr();
    win.setTimeout(correr, 60);
  };

  const serializarDocumentoConDoctype = (doc: Document, base: string): string => {
    const dt = /^\s*<!DOCTYPE[^>]*>/i.exec(base);
    return (dt ? `${dt[0].trim()}\n` : '') + doc.documentElement.outerHTML;
  };

  const aplicarVestimentaAlCodigo = () => {
    vestimentaDebounceRef.current = null;
    const cambios = vestimentaPendienteRef.current || {};
    vestimentaPendienteRef.current = null;
    const ids = Object.keys(cambios);
    if (!ids.length) return;
    const base = codigoRef.current;
    const doc = documentoActual();
    if (!doc) return;
    const antes: Record<string, string> = {};
    const buscarSeccion = (id: string) => Array.from(doc.querySelectorAll('section'))
      .find((s) => s.getAttribute('data-gemini-id') === id);
    for (const id of ids) {
      const sec = buscarSeccion(id);
      if (sec) antes[id] = sec.outerHTML;
    }
    aplicarVestimentaEnDocumento(doc, cambios);
    let nuevo = base;
    let puntual = true;
    for (const id of ids) {
      if (antes[id] == null) continue;
      const sec = buscarSeccion(id);
      if (!sec) continue;
      const despues = sec.outerHTML;
      if (despues === antes[id]) continue;
      const r = cambiarElementoEnCodigo(nuevo, antes[id], despues);
      if (r == null) { puntual = false; break; }
      nuevo = r;
    }
    const runtimeEnDoc = !!doc.querySelector(`script[${ATTR_RUNTIME}]`);
    const runtimeEnBase = new RegExp(`<script[^>]*${ATTR_RUNTIME}`).test(base);
    if (!puntual) {
      nuevo = serializarDocumentoConDoctype(doc, base);
    } else if (runtimeEnDoc !== runtimeEnBase) {
      nuevo = runtimeEnDoc ? insertarRuntimeEnHtml(nuevo) : quitarRuntimeDeHtml(nuevo);
    }
    fijarCodigo(nuevo, doc);
    if (vestimentaForzarRecargaRef.current) {
      vestimentaForzarRecargaRef.current = false;
    } else {
      previewRef.current?.marcarCodigoVivo(base, nuevo);
    }
  };

  const handleUpdateVestimentaPaleta = (moduleId: string, colores: string[]) => {
    if (!activePage || !moduleId) return;
    const paleta = limitarColores(colores || []) as string[];
    setPaletasVestimenta((prev) => prev.map((p) => (
      p.id === moduleId
        ? { ...p, personalizada: paleta.length > 0, colores: paleta.length ? paleta : p.porDefecto }
        : p
    )));
    const pendientes = vestimentaPendienteRef.current || {};
    vestimentaPendienteRef.current = { ...pendientes, [moduleId]: paleta };
    setHasUnsavedChanges(true);
    if (!paleta.length) {
      vestimentaForzarRecargaRef.current = true;
    } else {
      previewRef.current?.aplicarCambio(
        (vivo) => aplicarVestimentaEnVivo(vivo, { [moduleId]: paleta }),
        codigoRef.current,
        codigoRef.current
      );
    }
    if (vestimentaDebounceRef.current) clearTimeout(vestimentaDebounceRef.current);
    vestimentaDebounceRef.current = setTimeout(aplicarVestimentaAlCodigo, 180);
  };

  /** Botón del formulario de datos (visible durante Y después de generar). */
  const handleSubmitEventData = async () => {
    if (missingFields.length > 0 || applyingData) return;
    if (!pendingCodeRef.current) {
      // La generación aún corre: el formulario desaparece, los datos se
      // aplicarán automáticamente en cuanto termine.
      autoApplyRef.current = true;
      formHiddenRef.current = true;
      setFormHidden(true);
      setGeneratingMessage('Datos listos. Se aplicarán al terminar la generación...');
      return;
    }
    await finishGeneration(pendingCodeRef.current);
  };

  const handleGenerate = async (prompt: string, attachments: Attachment[] = [], config?: EditorConfig) => {
    setIsGenerating(true);
    setGeneratingMessage('Generando Invitación...');
    setGenerationFinished(false);
    autoApplyRef.current = false;
    pendingCodeRef.current = '';
    setIsGenInvitation(true);
    formHiddenRef.current = false;
    setFormHidden(false);

    setHasStarted(true);

    if (config) {
      setEditorConfig(config);
      // Prefill: fecha/hora ya pedidas por el generador cuentan como datos.
      setEventData(prev => {
        const next = {
          ...prev,
          fecha: prev.fecha || config.eventDate || '',
          hora: prev.hora || config.eventTime || ''
        };
        eventDataRef.current = next;
        try { sessionStorage.setItem(eventDataKey, JSON.stringify(next)); } catch { /* noop */ }
        return next;
      });
    }

    const eventType = config?.eventType || '';
    let imageSource = IMAGE_SOURCES.find(s => s.id === 'loremflickr') || IMAGE_SOURCES[0];
    let enhancedPrompt = prompt;
    let localImages: LocalImageFile[] = [];

    if (eventType && hasLocalImages(eventType)) {
      setGeneratingMessage('Obteniendo imágenes del evento...');
      localImages = await getLocalImages(eventType);
      setGeneratingMessage('');
      
      if (localImages.length > 0) {
        imageSource = IMAGE_SOURCES.find(s => s.id === 'local') || IMAGE_SOURCES[0];
        imageSource = {
          ...imageSource,
          promptInstruction: buildLocalImageContext(eventType, localImages)
        };

      }
    }

    const editorConfigForApi = config ? {
      eventType: config.eventType,
      theme: config.theme,
      primaryColor: config.primaryColor,
      secondaryColor: config.secondaryColor,
      eventDate: config.eventDate,
      eventTime: config.eventTime,
      eventDetails: config.eventDetails,
      visualStyle: config.visualStyle,
      mood: config.mood,
      // RAG Visual: id de la imagen de referencia elegida (si el método está activo).
      visualReferenceId: config.visualReferenceId ?? null
    } : undefined;

    const folder = getEventFolder(eventType);
    const imageFilesForApi = localImages.length > 0 && folder
      ? localImages.map(img => ({ folder: folder, filename: img.filename }))
      : undefined;

    setGeneratingMessage('');

    try {
      const generatedCode = await generateWebProject(enhancedPrompt, imageSource, attachments, editorConfigForApi, imageFilesForApi, purchaseId);
      pendingCodeRef.current = generatedCode;

      // GATE: al terminar la generación NUNCA se interrumpe al usuario mientras
      // escribe. Se le avisa que la invitación está lista y se le dejan dos
      // opciones: ENVIAR (procesa los datos que llenó) o SALTAR (entra tal
      // cual, los datos de la invitación se quedan como están). Solo se aplica
      // automáticamente si el propio usuario pulsó "aplicar al terminar"
      // mientras esperaba (autoApplyRef).
      if (autoApplyRef.current) {
        await finishGeneration(generatedCode);
      } else if (formHiddenRef.current) {
        // El usuario saltó (o envió y ya se aplicó) mientras generaba:
        // entra directo, sin gate.
        loadRawIntoEditor(generatedCode);
        pendingCodeRef.current = '';
        setIsGenInvitation(false);
        setIsGenerating(false);
      } else {
        setGenerationFinished(true);
        setGeneratingMessage('');
        // isGenerating permanece en true: el overlay muestra el formulario.
      }
    } catch (error: any) {
      console.error(error);
      alert(`Error al generar la invitación: ${error.message}`);
      setHasStarted(false);
      setIsGenInvitation(false);
      formHiddenRef.current = false;
      setFormHidden(false);
      setIsGenerating(false);
    }
  };

  // Cambio de tipografía desde el editor: una capa aparte que solo redeclara
  // las reglas de fuente del diseño (ver editor/fuentes.ts). Nada más de la
  // invitación cambia, y la vista previa se actualiza sin recargarse.
  const handleFuentes = (nuevas: FuentesElegidas) => {
    if (!activePage) return;
    const base = codigoRef.current;
    const { usos, variables, delDiseno } = analizarFuentes(base, previewRef.current?.reglasDeFuenteEnVivo?.() ?? null);
    setFuentesDelDiseno(delDiseno);
    const css = cssDeFuentes(usos, nuevas, variables);
    const nuevo = conFuentes(base, css, nuevas);
    fijarCodigo(nuevo);
    const familias = [nuevas.textos, nuevas.titulos].filter(Boolean);
    previewRef.current?.aplicarCambio((vivo) => ponerFuentesEnDocumento(vivo, css, nuevas), base, nuevo);
    setFuentes(nuevas);
    // Los cambios con IA siguen la elección.
    setEditorConfig(prev => ({ ...prev, fontBase: nuevas.textos || prev.fontBase, fontHeading: nuevas.titulos || '' }));
    setHasUnsavedChanges(true);
  };

  const handleIterateModule = async (
    mode: 'add' | 'modify',
    description: string,
    targetModuleName?: string
  ) => {
    if (!activePage) return;

    if (iterationAvailable < 1) {
      alert('No tienes créditos de iteración disponibles en este plan.');
      return;
    }

    setIsGenerating(true);
    setGeneratingMessage(mode === 'add' ? 'Agregando Módulo...' : 'Modificando Módulo...');

    // El idioma en que está escrita la invitación: un diseño hecho en inglés
    // tiene que recibir el módulo nuevo (o el modificado) también en inglés.
    const idiomaInvitacion = /<html[^>]*\slang="en"/i.test(codigoRef.current || '') ? 'en' : 'es';
    const editorConfigForApi = editorConfig ? {
      eventType: editorConfig.eventType,
      theme: editorConfig.theme,
      primaryColor: editorConfig.primaryColor,
      secondaryColor: editorConfig.secondaryColor,
      visualStyle: editorConfig.visualStyle,
      mood: editorConfig.mood,
      fontBase: editorConfig.fontBase,
      fontHeading: editorConfig.fontHeading,
      language: idiomaInvitacion
    } : undefined;

    let moduleHtml = '';
    let imageMap: Record<string, string> = {};
    // En modo modificación, el módulo tal como está ahora en la invitación.
    let rawModuleHtml = '';

    try {
      if (mode === 'modify') {
        if (!targetModuleName) {
          throw new Error('Debes seleccionar un módulo para modificar.');
        }
        rawModuleHtml = extractModuleHtml(activePage.code, targetModuleName);
        if (!rawModuleHtml) {
          throw new Error('No se pudo extraer el HTML del módulo seleccionado.');
        }
        const replaced = replaceBase64WithPlaceholders(rawModuleHtml);
        moduleHtml = replaced.html;
        imageMap = replaced.imageMap;
      }

      // Cómo es AHORA la invitación: una muestra de un módulo real, la paleta
      // vigente y los identificadores que ya existen. Así el módulo nuevo sigue
      // el estilo de la invitación y no repite identificadores (si repetía el
      // de la portada, al cambiar "su" imagen cambiaba la de la portada).
      let contextoDeEstilo: { muestra: string; ids: string[]; paleta: Record<string, string> };
      try {
        const docInv = new DOMParser().parseFromString(activePage.code, 'text/html');
        const seccionMuestra = docInv.querySelector('section[data-gemini-id]');
        contextoDeEstilo = {
          muestra: seccionMuestra ? replaceBase64WithPlaceholders(seccionMuestra.outerHTML).html.slice(0, 6000) : '',
          ids: Array.from(docInv.querySelectorAll('[data-gemini-id]')).map((n) => n.getAttribute('data-gemini-id') || '').filter(Boolean),
          paleta: { primary: editorConfig.primaryColor, secondary: editorConfig.secondaryColor, ...colorVars }
        };
      } catch {
        contextoDeEstilo = { muestra: '', ids: [], paleta: {} };
      }

      const generatedModuleHtml = await iterateModule(
        mode,
        moduleHtml,
        description,
        editorConfigForApi,
        effectivePurchaseId,
        imageMap,
        contextoDeEstilo
      );

      // Ningún elemento del módulo nuevo puede repetir un identificador que ya
      // está en la invitación: el editor tomaría siempre el primero que encuentre.
      // Al MODIFICAR, los del módulo que se va a reemplazar no cuentan: si no,
      // el módulo corregido volvía con todos sus identificadores renombrados
      // ("itinerario-agenda-2") por chocar consigo mismo.
      const idsDelModulo = new Set(Array.from(rawModuleHtml.matchAll(/data-gemini-id="([^"]+)"/g)).map((m) => m[1]));
      const idsEnUso = new Set(mode === 'modify'
        ? contextoDeEstilo.ids.filter((id) => !idsDelModulo.has(id) || contextoDeEstilo.ids.indexOf(id) !== contextoDeEstilo.ids.lastIndexOf(id))
        : contextoDeEstilo.ids);
      const moduloSinChoques = generatedModuleHtml.replace(/data-gemini-id="([^"]+)"/g, (entero, id: string) => {
        if (!idsEnUso.has(id)) { idsEnUso.add(id); return entero; }
        let n = 2;
        while (idsEnUso.has(`${id}-${n}`)) n++;
        const unico = `${id}-${n}`;
        idsEnUso.add(unico);
        return `data-gemini-id="${unico}"`;
      });

      let updatedCode: string;
      if (mode === 'modify' && targetModuleName) {
        updatedCode = reinsertModuleHtml(activePage.code, targetModuleName, moduloSinChoques);
      } else {
        const insertAfter = targetModuleName || 'Al final';
        updatedCode = insertModuleAtPosition(activePage.code, insertAfter, moduloSinChoques);
      }

      updatedCode = normalizeEditableIds(updatedCode);
      fijarCodigo(updatedCode);
      setHasUnsavedChanges(true);
      setSelectedModuleName(null);
      setIsModuleSelectionMode(false);
      // La iteración se cobró en el servidor: el contador la descuenta desde ya.
      const planIterado = String(effectivePurchaseId);
      setIteracionesHechas((prev) => ({ ...prev, [planIterado]: (prev[planIterado] || 0) + 1 }));
    } catch (error: any) {
      console.error(error);
      alert(`Error al iterar módulo: ${error.message}`);
    } finally {
      setIsGenerating(false);
    }
  };

  // Mide un elemento tal como se ve en la vista previa: los controles en
  // palabras del editor calculan sus opciones a partir del diseño real.
  const measureElement = useCallback((geminiId: string): MetricasElemento | null => previewRef.current?.measureElement(geminiId) ?? null, []);

  // Elegir un elemento desde el panel: se resalta y la vista previa se mueve
  // hasta él (aunque ya estuviera elegido, para volver a mostrarlo).
  const handleSelectElementFromPanel = useCallback((elemento: EditableElement) => {
    setSelectedElement(prev => prev?.geminiId === elemento.geminiId ? prev : {
      tagName: elemento.tagName,
      geminiId: elemento.geminiId,
      content: elemento.content,
      fullHtml: '',
      src: elemento.src,
      href: elemento.href,
      texto: elemento.textContent
    });
    previewRef.current?.revealElement(elemento.geminiId);
  }, []);

  // Tocar el encabezado de una sección del panel lleva la vista previa a esa
  // sección (y la resalta).
  const handleSelectSectionFromPanel = useCallback((moduleId: string) => {
    if (!moduleId) return;
    setSelectedElement(prev => prev?.geminiId === moduleId ? prev : {
      tagName: 'SECTION',
      geminiId: moduleId,
      content: '',
      fullHtml: ''
    });
    previewRef.current?.revealElement(moduleId);
  }, []);

  // Un cambio hecho en el panel. Se aplica en dos documentos: el que se guarda
  // (el código de la invitación) y el que la persona está viendo. En los dos se
  // cambia solo ese elemento: reinterpretar la invitación completa en cada
  // cambio, o en cada letra, trabaría el navegador con archivos de varios MB.
  const handleUpdateElement = (geminiId: string, newContent?: string, newAttributes?: Record<string, string>, newStyles?: Record<string, string>, coloresCuenta?: { numeros?: string; rotulos?: string }) => {
    if (!activePage || !geminiId) return;

    const base = codigoRef.current;
    const doc = documentoActual();
    const el = doc ? buscarElemento(doc, geminiId) : null;
    if (!doc || !el) return;

    // La posición del texto se fija la primera vez que se edita este elemento.
    if (newContent !== undefined) {
      const fijado = textoEditadoRef.current;
      if (!fijado || fijado.geminiId !== geminiId || !nodoEnRuta(el, fijado.ruta)) {
        const ruta = rutaDelTexto(el);
        textoEditadoRef.current = ruta ? { geminiId, ruta } : null;
      }
    }
    const edicion: EdicionElemento = {
      content: newContent,
      attributes: newAttributes,
      styles: newStyles,
      coloresCuenta,
      // Una foto nueva devuelve el elemento a la invitación si estaba oculto
      // (al quitar una imagen se oculta, para que no quede un cuadro roto). Va
      // dentro de la edición para que ocurra igual en la vista previa.
      mostrar: !!(newAttributes?.src && el.tagName === 'IMG'),
      rutaTexto: textoEditadoRef.current?.geminiId === geminiId ? textoEditadoRef.current.ruta : undefined
    };

    const antes = el.outerHTML;
    aplicarEdicionEnElemento(el, edicion);
    const despues = el.outerHTML;

    if (antes !== despues) {
      // En el código se sustituye el elemento; si no se localiza con seguridad
      // (p. ej. la invitación acaba de llegar del servidor), se reescribe completo.
      const nuevo = cambiarElementoEnCodigo(base, antes, despues) ?? doc.documentElement.outerHTML;
      fijarCodigo(nuevo, doc);
      // La vista previa cambia al instante, sin recargar: no se pierde el scroll.
      previewRef.current?.aplicarEdicion(geminiId, edicion, base, nuevo);
      // La barra lateral vuelve a leer solo este elemento. Si en el mismo
      // instante cambió más de uno, se juntan (y manda el último de cada uno).
      setListaEditada((prev) => {
        const registro = describirElemento(el, edicion.rutaTexto);
        const anteriores = prev && prev.codigo === base
          ? prev.elementos.filter((otro) => otro.geminiId !== registro.geminiId)
          : [];
        return { codigo: nuevo, elementos: [...anteriores, registro] };
      });
      setHasUnsavedChanges(true);
    }

    setSelectedElement(prev => prev ? {
      ...prev,
      content: newContent !== undefined ? newContent : prev.content,
      src: newAttributes?.src !== undefined ? newAttributes.src : prev.src,
      href: newAttributes?.href !== undefined ? newAttributes.href : prev.href,
    } : null);
  };

  // Ocultar o volver a mostrar. El cambio se hace en los dos documentos (el que
  // se guarda y el que la persona ve) con la misma regla, así la vista previa no
  // se recarga y no se pierde la posición.
  const alternarVisibilidad = (objetivo: Visibilidad) => {
    if (!activePage) return;
    const base = codigoRef.current;
    const doc = documentoActual();
    if (!doc) return;

    const nodos = nodosAAlternar(doc, objetivo);
    if (nodos.length === 0) return;
    const antes = nodos.map((nodo) => nodo.outerHTML);
    nodos.forEach(alternarOculto);

    let nuevo: string | null = base;
    for (let i = 0; i < nodos.length && nuevo !== null; i++) {
      nuevo = cambiarElementoEnCodigo(nuevo, antes[i], nodos[i].outerHTML);
    }
    // Si algún cambio no se pudo hacer punto por punto, se reescribe completo.
    if (nuevo === null) nuevo = doc.documentElement.outerHTML;
    fijarCodigo(nuevo, doc);

    previewRef.current?.aplicarCambio(
      (vivo) => nodosAAlternar(vivo, objetivo).forEach(alternarOculto),
      base,
      nuevo
    );

    // En la lista se vuelven a leer los elementos afectados: los del módulo y
    // todos los que estén dentro de lo que se ocultó o mostró.
    const afectados = new Set<Element>();
    doc.querySelectorAll('[data-gemini-id]').forEach((el) => {
      if (nodos.some((nodo) => nodo === el || nodo.contains(el))) afectados.add(el);
    });
    setListaEditada({ codigo: nuevo, elementos: Array.from(afectados).map((el) => describirElemento(el as HTMLElement)) });
    setHasUnsavedChanges(true);
  };

  const handleToggleModuleVisibility = (moduleName: string) => alternarVisibilidad({ modulo: moduleName });

  const handleToggleElementVisibility = (geminiId: string) => alternarVisibilidad({ geminiId });

  const handleUpdateCountdown = (targetDate: string) => {
    if (!activePage) return;
    const base = codigoRef.current;
    const doc = documentoActual();
    if (!doc) return;

    // Lo mismo en el documento que se guarda y en el que se ve: la fecha en la
    // cuenta y, si el diseño la trae escrita en un script, también allí.
    const ponerFecha = (en: Document) => {
      en.querySelectorAll('[data-gemini-id^="countdown"]').forEach((el) => {
        if (esCuentaRegresiva(el as HTMLElement)) el.setAttribute('data-countdown-target', targetDate);
      });
      en.querySelectorAll('script').forEach((s) => { s.textContent = conFechaDeCuentaEnTexto(s.textContent || '', targetDate); });
    };
    ponerFecha(doc);
    const updatedCode = doc.documentElement.outerHTML;

    // El documento interpretado ya trae los mismos cambios que el código.
    fijarCodigo(updatedCode, doc);

    // La vista previa no se recarga: la cuenta se actualiza en el documento que
    // la persona está viendo.
    previewRef.current?.aplicarCambio(ponerFecha, base, updatedCode);
    previewRef.current?.sendCountdownUpdate(targetDate);
    // La tarjeta de la cuenta vuelve a leer su fecha.
    setListaEditada({ codigo: updatedCode, elementos: (Array.from(doc.querySelectorAll('[data-gemini-id]')) as HTMLElement[]).filter(esCuentaRegresiva).map((el) => describirElemento(el)) });

    setHasUnsavedChanges(true);
  };

  // SOLO cuando el editor ya está abierto (la invitación cargada), que ocupa
  // exactamente la pantalla: así el encabezado (plumita, guardar) no queda
  // cortado arriba. Los pasos previos del generador (el asistente, el
  // formulario) son páginas normales que SÍ se recorren con el scroll.
  useEffect(() => {
    if (!hasStarted) return;
    const html = document.documentElement;
    const cuerpo = document.body;
    const prevHtml = html.style.overflow;
    const prevCuerpo = cuerpo.style.overflow;
    html.style.overflow = 'hidden';
    cuerpo.style.overflow = 'hidden';
    window.scrollTo(0, 0);
    return () => {
      html.style.overflow = prevHtml;
      cuerpo.style.overflow = prevCuerpo;
    };
  }, [hasStarted]);

  const archivoDeTrabajo = (): string | null =>
    archivoActualRef.current || archivoCreado || (filename ? decodeURIComponent(filename) : null);

  /** Guarda el estado actual como borrador, sin tocar lo guardado ni lo público. */
  const guardarBorradorActual = async (
    html?: string,
    archivoForzado?: string | null,
    { forzar = false }: { forzar?: boolean } = {}
  ): Promise<boolean> => {
    const htmlAGuardar = html ?? codigoRef.current;
    const archivoAGuardar = archivoForzado ?? archivoDeTrabajo();
    if (!htmlAGuardar || !archivoAGuardar) return false;
    if (!forzar && htmlAGuardar === ultimoEnviadoBorradorRef.current) return true;
    try {
      await saveInvitationDraft(userId, archivoAGuardar, htmlAGuardar, token, editorConfig.eventType);
      ultimoEnviadoBorradorRef.current = htmlAGuardar;
      return true;
    } catch (error: any) {
      // Una plantilla del catálogo aún no tiene fila propia; al guardarla se
      // crea como nueva. Los demás errores se registran sin interrumpir la edición.
      const mensaje = String(error?.message || '');
      if (!/no encontrada|no existe|bid|plan/i.test(mensaje)) {
        console.warn('No se pudo guardar el borrador automático:', mensaje);
      }
      return false;
    }
  };

  /**
   * Guarda la invitación.
   *
   * - `automatico`: el diseño recién generado se crea como BORRADOR (nunca se
   *   pierde, aunque la persona cierre sin tocar Guardar).
   * - Guardar normal: confirma lo guardado (si aún era borrador pasa a
   *   guardada). No reemplaza el enlace público de otra invitación.
   * - `publicar` / `reemplazoConfirmado`: además la vuelve la DESTACADA del
   *   plan, reemplazando el enlace público anterior.
   */
  const guardarInvitacion = async ({
    automatico = false,
    reemplazoConfirmado = false,
    publicar = false,
    mensajeExito
  }: { automatico?: boolean; reemplazoConfirmado?: boolean; publicar?: boolean; mensajeExito?: string } = {}): Promise<boolean> => {
    const htmlActual = codigoRef.current || code;
    if (htmlActual.length === 0) return false;
    const archivo = archivoDeTrabajo();
    // Same plan the wizard charged (effectivePurchaseId), so a paid creation can always be saved.
    if (!effectivePurchaseId && !archivo) {
      if (!automatico) alert('Para guardar esta invitación necesitas un plan activo.');
      return false;
    }

    if (borradorTimerRef.current) {
      clearTimeout(borradorTimerRef.current);
      borradorTimerRef.current = null;
    }

    setIsGenerating(true);
    setGeneratingMessage(automatico ? 'Guardando tu borrador...' : 'Guardando Invitación...');

    try {
      const metadata = buildMetadataFromHTML(htmlActual, existingMetadata, editorConfig);
      const htmlWithMetadata = injectMetadata(htmlActual, metadata);

      if (automatico) {
        const creada = await saveInvitation(
          htmlWithMetadata,
          editorConfig.eventType,
          effectivePurchaseId,
          token,
          festejadosParaElEnlace(),
          { draft: true }
        );
        adoptarInvitacionCreada(creada, { estado: 'draft', mostrarLista: false });
        ultimoEnviadoBorradorRef.current = htmlActual;
        setHasUnsavedChanges(false);
        return true;
      }

      // Una plantilla abierta desde el catálogo ("Personalizar esta invitación")
      // todavía no es del usuario: no se actualiza, se guarda como nueva.
      let seActualiza = false;
      let resultado: { id?: number; status?: 'draft' | 'saved'; is_active?: number; slug?: string; publicUrl?: string } | null = null;
      if (archivo) {
        try {
          resultado = await updateInvitationContent(userId, archivo, htmlWithMetadata, token, {
            publish: publicar || reemplazoConfirmado
          });
          seActualiza = true;
        } catch (error: any) {
          if (error?.code !== CODIGO_PLANTILLA_CATALOGO) throw error;
        }
      }

      if (seActualiza) {
        ultimoEnviadoBorradorRef.current = htmlActual;
        setHasUnsavedChanges(false);
        const activa = !!resultado?.is_active;
        if (activa) {
          setEstadoInvitacion('featured');
          if (resultado?.publicUrl) setEnlacePublico(resultado.publicUrl);
          if (publicar || reemplazoConfirmado) {
            setInvitacionLista(true);
          } else {
            setSuccessMessage('Invitación actualizada correctamente');
            setTimeout(() => setSuccessMessage(null), 5000);
          }
        } else {
          setEstadoInvitacion('saved');
          setSuccessMessage(mensajeExito || 'Invitación guardada correctamente');
          setTimeout(() => setSuccessMessage(null), 5000);
        }
      } else {
        // Invitación nueva (p. ej. plantilla del catálogo). Sin publicar queda
        // guardada en privado; con publicar reemplaza a la destacada.
        const activar = publicar || reemplazoConfirmado;
        const creada = await saveInvitation(
          htmlWithMetadata,
          editorConfig.eventType,
          effectivePurchaseId,
          token,
          festejadosParaElEnlace(),
          { activate: activar }
        );
        adoptarInvitacionCreada(creada, { estado: activar ? 'featured' : 'saved', mostrarLista: activar });
        ultimoEnviadoBorradorRef.current = htmlActual;
        setHasUnsavedChanges(false);
        if (!activar) {
          setSuccessMessage(mensajeExito || 'Invitación guardada correctamente');
          setTimeout(() => setSuccessMessage(null), 5000);
        }
      }
      return true;
    } catch (error: any) {
      console.error('Error al guardar invitación:', error?.message || error);
      const motivo = error?.message || 'Error al guardar la invitación';
      alert(automatico ? `No se pudo guardar solo tu borrador: ${motivo}\n\nToca "Guardar" para no perderlo.` : motivo);
      return false;
    } finally {
      setIsGenerating(false);
    }
  };

  /**
   * Botón "Guardar": si es un borrador y el plan ya tiene otra invitación
   * destacada, se ofrecen las dos salidas claras: Guardar (privada, sin tocar
   * el enlace público) o Guardar y reemplazar (destacar la nueva).
   */
  const handleSaveInvitation = async () => {
    if (estadoInvitacion === 'draft' && effectivePurchaseId) {
      const activa = await destacadaDelPlan();
      const archivo = archivoDeTrabajo();
      if (activa && activa.filename !== archivo) {
        setAvisoReemplazo({ enlaceAnterior: activa.publicUrl });
        return;
      }
    }
    await guardarInvitacion();
  };

  /**
   * Invitación destacada actual del plan (o `null` si no hay ninguna). Se
   * pregunta al servidor: los datos de la sesión no cambian mientras se edita.
   */
  const destacadaDelPlan = async (): Promise<{ filename: string; publicUrl: string } | null> => {
    try {
      const datos = await getUser(userId, token || '');
      const plan = datos.plans?.find((p) => String(p.purchase_id) === String(effectivePurchaseId));
      const publicada = plan?.plan_invitations?.find((inv) => inv.is_active);
      return publicada ? {
        filename: publicada.filename,
        publicUrl: publicada.publicUrl || getPublicUrl(publicada.slug)
      } : null;
    } catch {
      // Sin respuesta del servidor se mira el enlace que trae la sesión.
      const anterior = activePlan?.active_invitation;
      return anterior ? {
        filename: anterior.filename,
        publicUrl: anterior.public_url || getPublicUrl(anterior.slug)
      } : null;
    }
  };
  const enlacePublicadoDelPlan = async (): Promise<string | null> => (await destacadaDelPlan())?.publicUrl || null;

  /** Nombres para el enlace: los del asistente si los hay; si no, los de los datos del evento. */
  const festejadosParaElEnlace = (): string[] => {
    const delAsistente = festejadosDelAsistenteRef.current;
    return delAsistente.length ? delAsistente : festejadosDe(eventData);
  };

  /**
   * La invitación recién creada pasa a ser la del editor: los siguientes
   * guardados la actualizan (no crean otra) y la dirección del navegador es la
   * de siempre (para recargar o volver más tarde). Solo si queda destacada se
   * muestra su enlace público.
   */
  const adoptarInvitacionCreada = (
    creada: { filename: string; publicUrl: string },
    { estado = 'draft', mostrarLista = false }: { estado?: 'draft' | 'saved' | 'featured'; mostrarLista?: boolean } = {}
  ) => {
    festejadosDelAsistenteRef.current = [];
    setAvisoReemplazo(null);
    setArchivoCreado(creada.filename);
    archivoActualRef.current = creada.filename;
    ultimoEnviadoBorradorRef.current = codigoRef.current;
    setEstadoInvitacion(estado);
    setEnlacePublico(estado === 'featured' ? creada.publicUrl : null);
    const params = purchaseId ? `?purchaseId=${encodeURIComponent(purchaseId)}` : '';
    try {
      window.history.replaceState(window.history.state, '', `/editor/${encodeURIComponent(creada.filename)}${params}`);
    } catch { /* el navegador no lo permite: se sigue guardando igual */ }
    if (mostrarLista) setInvitacionLista(true);
  };

  // Guardado automático del borrador: tras cada cambio se envía una copia al
  // servidor (y al salir/ocultar la pestaña se intenta de inmediato). Así una
  // invitación generada nunca se pierde, aunque no se haya tocado "Guardar".
  useEffect(() => {
    if (!hasStarted || !userId || !code) return;
    const archivo = archivoDeTrabajo();
    if (!archivo) return;
    if (code === ultimoEnviadoBorradorRef.current) return;
    if (!hasUnsavedChanges && estadoInvitacion !== 'draft') return;
    if (borradorTimerRef.current) clearTimeout(borradorTimerRef.current);
    borradorTimerRef.current = setTimeout(() => {
      borradorTimerRef.current = null;
      guardarBorradorActual(codigoRef.current, archivoDeTrabajo());
    }, 1200);
    return () => {
      if (borradorTimerRef.current) {
        clearTimeout(borradorTimerRef.current);
        borradorTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, hasStarted, hasUnsavedChanges, estadoInvitacion, userId, token, filename, archivoCreado]);

  // Al cerrar la pestaña, cambiar de aplicación o apagar el equipo: se manda el
  // borrador pendiente con sendBeacon (sobrevive a la navegación). El guardado
  // periódico anterior cubre el resto.
  useEffect(() => {
    const enviarPendiente = () => {
      const archivo = archivoDeTrabajo();
      const html = codigoRef.current;
      if (!archivo || !html || html === ultimoEnviadoBorradorRef.current) return;
      try {
        const body = new Blob([JSON.stringify({ htmlContent: html, eventType: editorConfig.eventType })], { type: 'application/json' });
        navigator.sendBeacon?.(
          `/api/invitations/${encodeURIComponent(userId)}/${encodeURIComponent(archivo)}/draft`,
          body
        );
        ultimoEnviadoBorradorRef.current = html;
      } catch { /* sin sendBeacon: queda el guardado periódico */ }
    };
    const alOcultar = () => { if (document.visibilityState === 'hidden') enviarPendiente(); };
    window.addEventListener('pagehide', enviarPendiente);
    document.addEventListener('visibilitychange', alOcultar);
    return () => {
      enviarPendiente();
      window.removeEventListener('pagehide', enviarPendiente);
      document.removeEventListener('visibilitychange', alOcultar);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, token, filename, archivoCreado, editorConfig.eventType]);

  // Guardado automático inicial: el diseño del asistente (o la plantilla del
  // catálogo) ya se pagó; se crea como borrador en cuanto carga para que no se
  // pierda si la persona cierra sin tocar "Guardar".
  useEffect(() => {
    if (!guardarAlCargarRef.current || !hasStarted || code.length === 0) return;
    guardarAlCargarRef.current = false;
    if (!effectivePurchaseId) return;
    guardarInvitacion({ automatico: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasStarted, code]);

  /** Salir del editor sin perder nada: el estado actual queda como borrador. */
  const salirComoBorrador = async () => {
    if (borradorTimerRef.current) {
      clearTimeout(borradorTimerRef.current);
      borradorTimerRef.current = null;
    }
    const archivo = archivoDeTrabajo();
    // Si ya estaba guardada/destacada y no hay cambios pendientes, salir no
    // necesita crear una copia como borrador: la invitación ya está a salvo.
    const yaGuardadaSinCambios = estadoInvitacion !== 'draft'
      && !hasUnsavedChanges
      && codigoRef.current === ultimoEnviadoBorradorRef.current;
    let ok = yaGuardadaSinCambios;
    if (!ok && archivo) ok = await guardarBorradorActual(codigoRef.current, archivo, { forzar: true });
    if (!ok && estadoInvitacion === 'draft' && effectivePurchaseId) {
      // Plantilla del catálogo aún sin fila propia: se crea como borrador nuevo.
      ok = await guardarInvitacion({ automatico: true });
    }
    if (ok) {
      setShowUnsavedModal(false);
      navigate('/');
    } else {
      alert('No se pudo guardar tu borrador. Revisa tu conexión e inténtalo de nuevo.');
    }
  };

  /** Guardar (privada) o guardar y reemplazar (destacada) antes de salir. */
  const salirGuardando = async (publicar: boolean) => {
    const ok = await guardarInvitacion({ publicar, reemplazoConfirmado: publicar });
    if (ok) {
      setShowUnsavedModal(false);
      navigate('/');
    }
  };

  if (isLoadingFile) {
    return (
      <div className="flex flex-col md:flex-row h-screen w-full bg-pink-50 text-gray-800 overflow-hidden font-sans relative">
        <div className="absolute inset-0 z-50 bg-white/80 backdrop-blur-sm flex flex-col items-center justify-center">
          <div className="w-16 h-16 border-4 border-pink-200 border-t-pink-500 rounded-full animate-spin mb-4" />
          <p className="text-pink-600 font-medium text-lg animate-pulse">Cargando invitación...</p>
        </div>
      </div>
    );
  }

  const handleWizardCreated = (result: WizardResult) => {
    setEditorConfig(prev => ({
      ...prev,
      eventType: result.eventLabel,
      theme: result.designLabel,
      primaryColor: result.primaryColor,
      secondaryColor: result.secondaryColor,
      eventDetails: ''
    }));
    loadRawIntoEditor(result.html);
    setHasStarted(true);
    // El diseño ya se pagó con una generación: se guarda solo en cuanto cargue.
    // Sus nombres sirven para el enlace ("boda-de-ana-y-luis-7k2q").
    festejadosDelAsistenteRef.current = result.festejados;
    guardarAlCargarRef.current = true;
  };

  if (!hasStarted && !filename && !classicMode) {
    return (
      <EventWizard
        token={token || ''}
        purchaseId={effectivePurchaseId}
        generationAvailable={activePlan ? Math.max(0, activePlan.generation_credits - activePlan.generation_used) : null}
        onCreated={handleWizardCreated}
        onUseClassic={() => setClassicMode(true)}
      />
    );
  }

  if (!hasStarted) {
    return (
      <InitialView 
        onGenerate={handleGenerate}
        onSaveInvitation={handleSaveInvitation}
        hasCode={code.length > 0}
        initialEventType={editorConfig.eventType}
        initialTheme={editorConfig.theme}
        initialPrimaryColor={editorConfig.primaryColor}
        initialSecondaryColor={editorConfig.secondaryColor}
        initialEventDetails={editorConfig.eventDetails}
        initialEventDate={editorConfig.eventDate || ''}
        initialEventTime={editorConfig.eventTime || ''}
      />
    );
  }

  return (
    <div className="flex flex-col md:flex-row h-screen w-full bg-pink-50 text-gray-800 overflow-hidden font-sans relative">
      
      {isGenerating && (
        <div className="absolute inset-0 z-50 bg-white/95 backdrop-blur-sm overflow-y-auto">
          <div className="min-h-full flex flex-col items-center py-8 px-4">

            {/* Estado del proceso */}
            {!generationFinished || applyingData ? (
              <div className="flex flex-col items-center mb-6">
                <div className="w-16 h-16 border-4 border-pink-200 border-t-pink-500 rounded-full animate-spin mb-4" />
                <p className="text-pink-600 font-medium text-lg mb-3 text-center transition-all duration-500">
                  {generatingMessage || GENERATING_TEXTS[rotatingTextIndex]}
                </p>
                <div className="w-64 h-2 bg-pink-100 rounded-full overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-pink-400 to-pink-600 rounded-full animate-loading-bar" style={{ width: '40%', animation: 'loading-bar 2s ease-in-out infinite' }} />
                </div>
                <style>{`
                  @keyframes loading-bar {
                    0% { width: 10%; margin-left: 0%; }
                    50% { width: 50%; margin-left: 25%; }
                    100% { width: 10%; margin-left: 90%; }
                  }
                `}</style>
              </div>
            ) : (
              <div className="flex flex-col items-center text-center mb-5 mt-2">
                <CheckCircle2 className="w-14 h-14 text-green-500 mb-2" />
                <p className="text-2xl font-bold text-gray-800">¡Tu invitación ya está generada!</p>
                <p className="text-sm text-gray-600 mt-2 max-w-md">
                  Puedes seguir llenando tus datos con calma — <span className="font-semibold text-gray-800">nada se va a cortar</span>.
                  Cuando termines, pulsa <span className="font-semibold text-pink-600">Enviar</span> y los colocaremos automáticamente
                  en su lugar exacto, o <span className="font-semibold text-gray-700">Saltar</span> para entrar ahora y editarlos después.
                </p>
              </div>
            )}

            {/* Formulario de datos del evento: SOLO durante la generación de una
                invitación (nunca en guardar/iterar/tipografía) y mientras el
                usuario no lo haya enviado o saltado. */}
            {isGenInvitation && !formHidden && !applyingData && dataSchema && (
              <div className="w-full max-w-2xl bg-white rounded-2xl shadow-xl border border-pink-100 p-5 md:p-6">
                <div className="flex items-center gap-2 mb-1">
                  <ClipboardList className="w-5 h-5 text-pink-600" />
                  <h3 className="text-lg font-bold text-gray-800">Datos de tu {dataSchema.label}</h3>
                </div>
                <p className="text-xs text-gray-500 mb-4">
                  {generationFinished
                    ? 'Enviar: colocaremos estos datos automáticamente en su lugar dentro de la invitación. Saltar: la invitación se queda como está y podrás llenarlos en el editor.'
                    : 'Llénalos mientras generamos: nada se cortará. Al terminar te pediremos Enviar o Saltar. La fecha y hora vienen del paso anterior.'}
                </p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {dataSchema.fields.map((f) => {
                    const value = eventData[f.key] || '';
                    const isMissing = missingFields.includes(f.key);
                    return (
                      <div key={f.key} className={`flex flex-col gap-1 ${f.type === 'textarea' ? 'md:col-span-2' : ''}`}>
                        <label className="text-xs font-semibold text-gray-700 uppercase tracking-wide">
                          {f.label} {f.required && <span className="text-red-400">*</span>}
                        </label>
                        {f.type === 'textarea' ? (
                          <textarea
                            value={value}
                            onChange={(e) => handleEventDataChange(f.key, e.target.value)}
                            placeholder={f.placeholder || ''}
                            rows={3}
                            className={`w-full px-3 py-2 border rounded-lg text-sm text-gray-800 focus:outline-none focus:ring-2 transition-all ${
                              isMissing ? 'border-red-300 focus:ring-red-200' : 'border-gray-300 focus:ring-pink-200'
                            }`}
                          />
                        ) : (
                          <input
                            type={f.type === 'date' ? 'date' : f.type === 'time' ? 'time' : 'text'}
                            value={value}
                            onChange={(e) => handleEventDataChange(f.key, e.target.value)}
                            placeholder={f.placeholder || ''}
                            className={`w-full px-3 py-2 border rounded-lg text-sm text-gray-800 focus:outline-none focus:ring-2 transition-all ${
                              isMissing ? 'border-red-300 focus:ring-red-200' : 'border-gray-300 focus:ring-pink-200'
                            }`}
                          />
                        )}
                        {f.help && <span className="text-[11px] text-gray-400">{f.help}</span>}
                      </div>
                    );
                  })}
                </div>

                {generationFinished && missingFields.length > 0 && (
                  <p className="text-xs text-red-500 mt-3">
                    Faltan campos requeridos ({missingFields.length}) para enviar los datos. También puedes saltar este paso.
                  </p>
                )}

                <button
                  onClick={handleSubmitEventData}
                  disabled={applyingData || (generationFinished && missingFields.length > 0)}
                  className="mt-4 w-full py-3 rounded-xl bg-pink-600 text-white font-semibold hover:bg-pink-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2"
                >
                  {applyingData && <Loader2 className="w-4 h-4 animate-spin" />}
                  {!applyingData && generationFinished && missingFields.length === 0 && <Send className="w-4 h-4" />}
                  {applyingData
                    ? 'Colocando datos...'
                    : generationFinished
                      ? (missingFields.length > 0 ? 'Completa los campos requeridos para enviar' : 'Enviar datos y ver mi invitación')
                      : (missingFields.length === 0
                          ? 'Datos listos: aplicar automáticamente al terminar'
                          : 'Guardar datos (se aplicarán al terminar)')}
                </button>
                <button
                  onClick={skipEventData}
                  disabled={applyingData}
                  className="mt-2 w-full py-2.5 rounded-xl border border-gray-300 text-gray-600 text-sm font-medium hover:bg-gray-50 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
                >
                  <SkipForward className="w-4 h-4" />
                  {generationFinished
                    ? 'Saltar: entrar ahora (los datos se quedan como están)'
                    : 'Omitir: llenaré los datos después en el editor'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Onboarding primera visita: destaca el botón Editar textos */}
      <EditorOnboarding
        onActivate={() => setIsSelectionMode(true)}
        targetRef={pencilBtnRef}
      />

      {!isFullscreen && (
        <EditorSidebar
          code={code}
          listaEditada={listaEditada}
          onResetColorVars={handleResetColorVars}
          onCompartir={enlacePublico ? () => setMostrarCompartir(true) : undefined}
          selectedElementId={selectedElement?.geminiId || null}
          onUpdateElement={handleUpdateElement}
          onSelectElement={handleSelectElementFromPanel}
          onSelectSection={handleSelectSectionFromPanel}
          onClearSelection={() => setSelectedElement(null)}
          isSelectionMode={isSelectionMode}
          onToggleSelectionMode={() => setIsSelectionMode(!isSelectionMode)}
          pencilBtnRef={pencilBtnRef}
          measureElement={measureElement}
          onIterateModule={handleIterateModule}
          onToggleModuleVisibility={handleToggleModuleVisibility}
          onToggleElementVisibility={handleToggleElementVisibility}
          onSaveInvitation={handleSaveInvitation}
          onUpdateCountdown={handleUpdateCountdown}
          hasCode={code.length > 0}
          hasUnsavedChanges={hasUnsavedChanges}
          estadoInvitacion={estadoInvitacion}
          onNavigateHome={() => setShowUnsavedModal(true)}
          iterationAvailable={iterationAvailable}
          isModuleSelectionMode={isModuleSelectionMode}
          onToggleModuleSelectionMode={() => {
            setIsModuleSelectionMode(!isModuleSelectionMode);
            setSelectedModuleName(null);
          }}
          selectedModuleName={selectedModuleName}
          onClearModuleSelection={() => setSelectedModuleName(null)}
          fuentes={fuentes}
          fuentesDelDiseno={fuentesDelDiseno}
          onFontChange={handleFuentes}
          colorVars={colorVars}
          coloresDelDiseno={coloresDeDiseno}
          onUpdateColorVars={handleUpdateColorVars}
          paletasVestimenta={paletasVestimenta}
          onUpdateVestimentaPaleta={handleUpdateVestimentaPaleta}
          onOpenEventData={() => setShowEventDataModal(true)}
        />
      )}

      {showEventDataModal && dataSchema && (
        <div className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-sm overflow-y-auto flex items-start justify-center p-4">
          <div className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl my-8 p-6">
            <div className="flex items-start justify-between mb-1">
              <div className="flex items-center gap-2">
                <ClipboardList className="w-5 h-5 text-pink-600" />
                <h3 className="text-lg font-bold text-gray-800">Completar datos del evento</h3>
              </div>
              <button onClick={() => setShowEventDataModal(false)} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
            </div>
            <p className="text-xs text-gray-500 mb-4">
              Estos datos se colocarán automáticamente en su lugar dentro de la invitación. Los campos vacíos se dejan como están.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {dataSchema.fields.map((f) => {
                const value = eventData[f.key] || '';
                return (
                  <div key={f.key} className={`flex flex-col gap-1 ${f.type === 'textarea' ? 'md:col-span-2' : ''}`}>
                    <label className="text-xs font-semibold text-gray-700 uppercase tracking-wide">{f.label}</label>
                    {f.type === 'textarea' ? (
                      <textarea value={value} onChange={(e) => handleEventDataChange(f.key, e.target.value)} placeholder={f.placeholder || ''} rows={3}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-pink-200" />
                    ) : (
                      <input type={f.type === 'date' ? 'date' : f.type === 'time' ? 'time' : 'text'} value={value}
                        onChange={(e) => handleEventDataChange(f.key, e.target.value)} placeholder={f.placeholder || ''}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-pink-200" />
                    )}
                  </div>
                );
              })}
            </div>
            <button
              onClick={handleApplyModalData}
              disabled={applyingModalData}
              className="mt-4 w-full py-3 rounded-xl bg-pink-600 text-white font-semibold hover:bg-pink-700 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
            >
              {applyingModalData && <Loader2 className="w-4 h-4 animate-spin" />}
              {applyingModalData ? 'Colocando datos...' : 'Aplicar datos a la invitación'}
            </button>
          </div>
        </div>
      )}

      <PreviewPane 
        ref={previewRef}
        code={code} 
        onElementClick={(el) => {
          // Un texto sin identificador (por ejemplo, una parte de un párrafo)
          // recibe uno al elegirlo en la vista previa. Aquí se anota también en el
          // código de la invitación: si no, lo que se escriba no se podría guardar.
          if (el.geminiId && el.geminiId.startsWith('edit-') && activePage) {
            try {
              const base = codigoRef.current;
              const doc = documentoActual();
              const nuevoId = el.geminiId;
              let elegido: HTMLElement | null = null;
              if (doc && !buscarElemento(doc, nuevoId)) {
                // Se localiza por su lugar en la página (la vista previa manda la
                // posición del elemento) y se confirma que es el mismo: misma
                // etiqueta, mismo texto y todavía sin identificador.
                if (el.camino) {
                  let nodo: Element | null = doc.body;
                  for (const paso of el.camino) nodo = nodo ? nodo.children[paso] : null;
                  if (nodo && !nodo.getAttribute('data-gemini-id')
                    && nodo.tagName === el.tagName
                    && (nodo.textContent || '').trim() === (el.texto || '').trim()) {
                    elegido = nodo as HTMLElement;
                  }
                }
                // Si no hay posición o no coincide, se busca por contenido y solo se
                // toma si hay uno exactamente igual.
                if (!elegido && el.fullHtml) {
                  const tempEl = new DOMParser().parseFromString(el.fullHtml, 'text/html').body.firstElementChild as HTMLElement | null;
                  if (tempEl) {
                    tempEl.removeAttribute('data-gemini-id');
                    const sinId = tempEl.outerHTML;
                    const iguales = Array.from(doc.querySelectorAll(tempEl.tagName.toLowerCase()))
                      .filter((c) => !c.getAttribute('data-gemini-id') && c.outerHTML === sinId) as HTMLElement[];
                    if (iguales.length === 1) elegido = iguales[0];
                  }
                }
              }
              if (doc && elegido) {
                const antes = elegido.outerHTML;
                elegido.setAttribute('data-gemini-id', nuevoId);
                const nuevo = cambiarElementoEnCodigo(base, antes, elegido.outerHTML) ?? doc.documentElement.outerHTML;
                fijarCodigo(nuevo, doc);
                // La vista previa ya tenía el identificador: no hace falta recargarla.
                previewRef.current?.marcarCodigoVivo(base, nuevo);
                // El elemento entra a la lista del panel para poder editarlo.
                setListaEditada({ codigo: nuevo, elementos: [describirElemento(elegido)] });
              }
            } catch (err) {
              console.error('Error anotando el identificador del elemento:', err);
            }
          }
          setSelectedElement(el);
          // Modo selección persistente: NO desactivar automáticamente.
          // El usuario lo desactiva manualmente con el botón del lápiz.
        }}
        isFullscreen={isFullscreen}
        onToggleFullscreen={() => setIsFullscreen(!isFullscreen)}
        isSelectionMode={isSelectionMode}
        selectedElementId={selectedElement?.geminiId || null}
        isModuleSelectionMode={isModuleSelectionMode}
        // Al elegir un módulo se deja de elegir: el panel pasa a decir cuál quedó
        // ("Seleccionado: …") y ofrece cambiarlo. Antes el modo seguía activo y
        // no se sabía qué módulo se iba a modificar.
        onModuleClick={(moduleName) => { setSelectedModuleName(moduleName); setIsModuleSelectionMode(false); }}
      />

      {/* Al crear la invitación: su enlace y cómo compartirlo. */}
      {invitacionLista && enlacePublico && (
        <InvitationReady
          publicUrl={enlacePublico}
          eventType={editorConfig.eventType}
          onSeguirEditando={() => setInvitacionLista(false)}
          onMisInvitaciones={() => navigate('/')}
        />
      )}
      {mostrarCompartir && enlacePublico && (
        <ShareModal publicUrl={enlacePublico} eventType={editorConfig.eventType} onClose={() => setMostrarCompartir(false)} />
      )}
      {/* Un borrador con el plan ya destacado: Guardar (sin reemplazar) o Guardar y reemplazar. */}
      {avisoReemplazo && (
        <ReplaceInvitationNotice
          enlaceAnterior={avisoReemplazo.enlaceAnterior}
          onGuardar={() => { setAvisoReemplazo(null); guardarInvitacion({ publicar: false }); }}
          onReemplazar={() => { setAvisoReemplazo(null); guardarInvitacion({ publicar: true, reemplazoConfirmado: true }); }}
          onSeguirSinGuardar={() => setAvisoReemplazo(null)}
        />
      )}

      {showUnsavedModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" role="dialog" aria-modal="true" aria-labelledby="salir-editor-titulo">
          <div className="w-full max-w-lg bg-white rounded-3xl shadow-2xl overflow-hidden border border-pink-100">
            <div className="px-6 py-5 border-b border-pink-100 bg-pink-50 text-center">
              <h2 id="salir-editor-titulo" className="font-display text-2xl font-semibold text-gray-800">¿Salir del editor?</h2>
              <p className="text-sm text-gray-500 mt-1">Tu invitación se guarda como borrador automáticamente. No se pierde nada.</p>
            </div>
            <div className="px-6 py-5 space-y-2 text-sm text-gray-600">
              <p><span className="font-semibold text-gray-800">Guardar</span> la deja en tus invitaciones guardadas (solo tú la ves).</p>
              <p><span className="font-semibold text-gray-800">Guardar y reemplazar</span> la destaca y reemplaza el enlace público actual.</p>
              <p><span className="font-semibold text-gray-800">Guardar como borrador</span> conserva el estado actual para continuar después desde Borradores.</p>
            </div>
            <div className="px-6 py-4 border-t border-pink-100 bg-pink-50 flex flex-col-reverse gap-2">
              <button
                type="button"
                onClick={() => setShowUnsavedModal(false)}
                disabled={isGenerating}
                className="w-full px-4 py-2.5 bg-white border border-pink-200 text-gray-600 hover:bg-pink-50 rounded-xl font-medium transition-colors text-sm disabled:opacity-50"
              >
                Seguir editando
              </button>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => salirGuardando(false)}
                  disabled={isGenerating}
                  className="w-full px-4 py-2.5 bg-white border border-pink-300 text-pink-700 hover:bg-pink-50 rounded-xl font-semibold transition-colors text-sm disabled:opacity-50"
                >
                  Guardar
                </button>
                {estadoInvitacion !== 'featured' && (
                  <button
                    type="button"
                    onClick={() => salirGuardando(true)}
                    disabled={isGenerating}
                    className="w-full px-4 py-2.5 bg-pink-600 hover:bg-pink-700 text-white rounded-xl font-semibold transition-colors text-sm shadow-sm disabled:opacity-50"
                  >
                    Guardar y reemplazar
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={salirComoBorrador}
                disabled={isGenerating}
                autoFocus
                className={`w-full px-4 py-2.5 rounded-xl font-semibold transition-colors text-sm disabled:opacity-50 ${estadoInvitacion === 'featured' ? 'bg-pink-600 hover:bg-pink-700 text-white shadow-sm' : 'bg-white border border-pink-200 text-gray-700 hover:bg-pink-50'}`}
              >
                Guardar como borrador y salir
              </button>
            </div>
          </div>
        </div>
      )}

      {successMessage && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center pointer-events-none">
          <div className="bg-green-500 text-white px-8 py-5 rounded-2xl shadow-2xl flex flex-col items-center gap-3 animate-bounce">
            <svg className="w-10 h-10" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span className="text-base font-semibold">{successMessage}</span>
          </div>
        </div>
      )}
    </div>
  );
};
