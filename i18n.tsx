/**
 * ============================================================================
 * I18N — soporte bilingüe ES/EN para la APP DEL USUARIO
 * ============================================================================
 * Alcance (decisión de producto):
 *   - SÍ se traduce: Dashboard, Wizard de creación (conceptos, pasos,
 *     etiquetas del formulario), y la INVITACIÓN FINAL del usuario
 *     (traducción server-side con Gemini al generar con language=en).
 *   - El catálogo público existe en los dos idiomas ("/catalogo/" y
 *     "/en/catalogo/…") y usa esta misma preferencia: sus enlaces desde la app
 *     se arman con services/publicUrl.enlaceAlCatalogo(lang).
 *   - NO se traduce: historial (guarda la versión en español), panel de admin.
 *
 * La preferencia se guarda en localStorage ('im_lang') y se selecciona
 * desde el Dashboard. El idioma viaja al servidor en los payloads de
 * generación (editorConfig.language / body.language).
 * ============================================================================
 */
import React, { createContext, useContext, useState, useCallback } from 'react';

export type Lang = 'es' | 'en';

const STORAGE_KEY = 'im_lang';

export const getStoredLang = (): Lang => {
  try { return localStorage.getItem(STORAGE_KEY) === 'en' ? 'en' : 'es'; } catch { return 'es'; }
};
export const setStoredLang = (l: Lang) => {
  try { localStorage.setItem(STORAGE_KEY, l); } catch { /* privado */ }
};

// ---------------------------------------------------------------------------
// Diccionario — solo las cadenas de la app de usuario que se muestran al
// elegir inglés. Claves por contexto para legibilidad.
// ---------------------------------------------------------------------------
type Dict = Record<string, string>;
const ES: Dict = {
  'dash.title': 'Mis Invitaciones',
  'dash.welcome': 'Hola',
  'dash.logout': 'Salir',
  'dash.myPlans': 'Mis planes',
  'dash.myPlan': 'Mi plan',
  'dash.tapToSwitch': '— toca para cambiar',
  'dash.active': 'Activo',
  'dash.generation': 'Generación',
  'dash.aiChanges': 'Cambios IA',
  'dash.invitations': 'Invitaciones',
  'dash.create': 'Crear nueva invitación',
  'dash.noGeneration': 'Sin créditos de generación',
  'dash.noInvites': 'Sin invitaciones disponibles',
  'dash.featured': 'Invitación destacada',
  'dash.public': 'Pública',
  'dash.view': 'Ver',
  'dash.share': 'Compartir',
  'dash.edit': 'Editar',
  'dash.noFeatured': 'Sin invitación destacada',
  'dash.noFeaturedHint': 'Genera tu primera invitación y destácala aquí para compartir el enlace público.',
  'dash.history': 'Historial',
  'dash.saved': 'Invitaciones guardadas',
  'dash.drafts': 'Borradores',
  'dash.draft': 'Borrador',
  'dash.private': 'Privada',
  'dash.privateNotice': 'Solo tú puedes ver esta invitación. Para compartirla, destácala.',
  'dash.draftNotice': 'Este borrador solo lo ves tú. Ábrelo para seguir editando o destácalo para publicarlo.',
  'dash.pendingDraft': 'Cambios sin guardar',
  'dash.savedEmpty': 'Aún no tienes invitaciones guardadas.',
  'dash.draftsEmpty': 'No tienes borradores pendientes.',
  'dash.discardDraftConfirm': '¿Descartar cambios sin guardar?',
  'dash.discard': 'Descartar',
  'dash.edited': 'Editado',
  'dash.loading': 'Cargando tu panel...',
  'dash.connError': 'Error de conexión',
  'dash.retry': 'Reintentar',
  'dash.noPlans': 'Sin planes activos',
  'dash.noPlansHint': 'Adquiere un plan para comenzar a crear invitaciones.',
  'dash.deleteConfirm': '¿Eliminar?',
  'dash.yes': 'Sí',
  'dash.no': 'No',
  'dash.language': 'Idioma',
  'dash.featuredStar': 'Destacar',
  'dash.isPublicStar': 'Invitación pública actual',
  'dash.viewInvitation': 'Ver invitación',
  'dash.preview': 'Vista Previa',
  'dash.newTab': 'Nueva pestaña',
  'dash.plans': 'Ver planes',
  'dash.catalog': 'Catálogo',
  'dash.catalogTitle': 'Ver el catálogo de diseños',
  'dash.catalogOr': 'O elige un diseño del catálogo',
  'editor.catalog': 'Catálogo',
  'editor.catalogTitle': 'Catálogo de diseños (abre en otra pestaña)',
  'plan.premium': 'Premium',
  'plan.catalogo': 'Catálogo',
  'plan.creativa': 'Creativa',
  'plan.standard': 'Estándar',
  'plan.basic': 'Básico',

  'share.title': 'Compartir Invitación',
  'share.url': 'URL pública',
  'share.copy': 'Copiar',
  'share.copied': 'Copiado',
  'share.social': 'Compartir en redes sociales',
  'share.note': 'Cualquier persona con el enlace podrá ver tu invitación',

  'ready.title': '¡Tu invitación está lista!',
  'ready.subtitle': 'Ya está guardada. Compártela con tus invitados.',
  'ready.link': 'Enlace para compartir',
  'ready.shareIn': 'Compartir en',
  'ready.note': 'Cualquier persona con el enlace podrá ver tu invitación.',
  'ready.edit': 'Seguir editando',
  'ready.view': 'Ver invitación',
  'ready.mine': 'Mis invitaciones',
  'ready.close': 'Cerrar',
  'ready.replace.title': '¿Guardar este diseño?',
  'ready.replace.text': 'Tu plan ya tiene una invitación publicada. Elige si quieres guardar este diseño en privado o reemplazar el enlace público.',
  'ready.replace.save': 'Guardar (privada)',
  'ready.replace.saveHint': 'Se queda en tus invitaciones guardadas. Solo tú puedes verla y el enlace público actual no cambia.',
  'ready.replace.saveButton': 'Guardar',
  'ready.replace.confirmHint': 'Si eliges "Guardar y reemplazar", este diseño se vuelve el destacado y el enlace de arriba deja de abrirse.',
  'ready.replace.currentLink': 'Este enlace dejará de abrirse',
  'ready.replace.recover': 'Si cambias de opinión, puedes volver a publicarlo desde "Mis invitaciones" (Destacar).',
  'ready.replace.confirm': 'Guardar y reemplazar',
  'ready.replace.later': 'Seguir editando',

  'wiz.steps': 'Pasos',
  'wiz.step1': 'Evento',
  'wiz.step2': 'Tu estilo',
  'wiz.step3': 'Datos y vista previa',
  'wiz.next': 'Continuar',
  'wiz.back': 'Atrás',
  'wiz.createBase': 'Generar diseño base',
  'wiz.generatingBase': 'Generando tu diseño base...',
  'wiz.finish': 'Terminar y abrir en el editor',
  'wiz.openEditor': 'Abrir en el editor',
  'wiz.waitingGeneration': 'Esperando la generación...',
  'wiz.chooseEvent': '¿Qué tipo de evento celebras?',
  'wiz.describeParty': 'Describe tu fiesta',
  'wiz.describeHint': 'Tema, ambiente, detalles que sueñas... ej. mariposas volando en un campo dorado al atardecer',
  'wiz.colors': 'Colores',
  'wiz.primaryColor': 'Color principal',
  'wiz.secondaryColor': 'Color secundario',
  'wiz.yourData': 'Tus datos',
  'wiz.addAnother': 'Agregar otra…',
  'wiz.required': 'Obligatorio',

  'event.boda-tradicional': 'Traditional Wedding',
  'event.boda-americana': 'American Wedding',
  'event.boda-gay-h': 'Gay Wedding (Grooms)',
  'event.boda-gay-m': 'Gay Wedding (Brides)',
  'event.xv-anos': 'Sweet Fifteen',
  'event.bautizo': 'Baptism',
  'event.comunion': 'First Communion',
  'event.confirmacion': 'Confirmation',
  'event.cumpleanos-nino': "Boy's Birthday",
  'event.cumpleanos-nina': "Girl's Birthday",
  'event.baby-shower': 'Baby Shower',
  'event.otro': 'Other',
  'event.boda': 'Wedding',
  'event.cumpleanos': 'Birthday'
};

// Inglés para lo que se ve al elegirlo: panel, asistente y las ventanas de
// compartir. (El editor y el catálogo público quedan en español, por decisión
// de producto.) Antes este diccionario era una copia del español: se elegía
// "EN" y todo seguía igual.
const EN: Dict = {
  'dash.title': 'My Invitations',
  'dash.welcome': 'Hello',
  'dash.logout': 'Log out',
  'dash.myPlans': 'My plans',
  'dash.myPlan': 'My plan',
  'dash.tapToSwitch': '— tap to switch',
  'dash.active': 'Active',
  'dash.generation': 'Designs',
  'dash.aiChanges': 'AI changes',
  'dash.invitations': 'Invitations',
  'dash.create': 'Create a new invitation',
  'dash.noGeneration': 'No design credits left',
  'dash.noInvites': 'No invitations available',
  'dash.featured': 'Featured invitation',
  'dash.public': 'Public',
  'dash.view': 'View',
  'dash.viewInvitation': 'View invitation',
  'dash.preview': 'Invitation preview',
  'dash.newTab': 'Open in new tab',
  'dash.share': 'Share',
  'dash.edit': 'Edit',
  'dash.plans': 'See plans',
  'dash.catalog': 'Catalog',
  'dash.catalogTitle': 'Browse the design catalog',
  'dash.catalogOr': 'Or pick a design from the catalog',
  'editor.catalog': 'Catalog',
  'editor.catalogTitle': 'Design catalog (opens in a new tab)',
  'dash.noFeatured': 'No featured invitation',
  'dash.noFeaturedHint': 'Create your first invitation and feature it here to share its public link.',
  'dash.history': 'History',
  'dash.saved': 'Saved invitations',
  'dash.drafts': 'Drafts',
  'dash.draft': 'Draft',
  'dash.private': 'Private',
  'dash.privateNotice': 'Only you can see this invitation. Feature it to share it.',
  'dash.draftNotice': 'Only you can see this draft. Open it to keep editing or feature it to publish it.',
  'dash.pendingDraft': 'Unsaved changes',
  'dash.savedEmpty': 'You have no saved invitations yet.',
  'dash.draftsEmpty': 'You have no pending drafts.',
  'dash.discardDraftConfirm': 'Discard unsaved changes?',
  'dash.discard': 'Discard',
  'dash.edited': 'Edited',
  'dash.loading': 'Loading your dashboard...',
  'dash.connError': 'Connection error',
  'dash.retry': 'Retry',
  'dash.noPlans': 'No active plans',
  'dash.noPlansHint': 'Get a plan to start creating invitations.',
  'dash.deleteConfirm': 'Delete?',
  'dash.yes': 'Yes',
  'dash.no': 'No',
  'dash.language': 'Language',
  'dash.featuredStar': 'Feature',
  'dash.isPublicStar': 'Current public invitation',
  'plan.premium': 'Premium',
  'plan.catalogo': 'Catalog',
  'plan.creativa': 'Creative',
  'plan.standard': 'Standard',
  'plan.basic': 'Basic',

  'wiz.steps': 'Steps',
  'wiz.step1': 'Event',
  'wiz.step2': 'Your style',
  'wiz.step3': 'Details & preview',
  'wiz.next': 'Continue',
  'wiz.back': 'Back',
  'wiz.createBase': 'Generate base design',
  'wiz.generatingBase': 'Generating your base design...',
  'wiz.finish': 'Finish and open in the editor',
  'wiz.openEditor': 'Open in the editor',
  'wiz.waitingGeneration': 'Waiting for the design...',
  'wiz.chooseEvent': 'What are you celebrating?',
  'wiz.describeParty': 'Describe your party',
  'wiz.describeHint': 'Theme, mood, details you dream of... e.g. butterflies flying in a golden field at sunset',
  'wiz.colors': 'Colors',
  'wiz.primaryColor': 'Main color',
  'wiz.secondaryColor': 'Accent color',
  'wiz.yourData': 'Your details',
  'wiz.addAnother': 'Add another…',
  'wiz.required': 'Required',

  'share.title': 'Share Invitation',
  'share.url': 'Public link',
  'share.copy': 'Copy',
  'share.copied': 'Copied',
  'share.social': 'Share on social media',
  'share.note': 'Anyone with the link will be able to see your invitation',

  'ready.title': 'Your invitation is ready!',
  'ready.subtitle': 'It is already saved. Share it with your guests.',
  'ready.link': 'Link to share',
  'ready.shareIn': 'Share on',
  'ready.note': 'Anyone with the link will be able to see your invitation.',
  'ready.edit': 'Keep editing',
  'ready.view': 'View invitation',
  'ready.mine': 'My invitations',
  'ready.close': 'Close',
  'ready.replace.title': 'Save this design?',
  'ready.replace.text': 'Your plan already has a published invitation. Choose whether to save this design privately or replace the public link.',
  'ready.replace.save': 'Save (private)',
  'ready.replace.saveHint': 'It stays in your saved invitations. Only you can see it, and the current public link does not change.',
  'ready.replace.saveButton': 'Save',
  'ready.replace.confirmHint': 'If you choose "Save and replace", this design becomes the featured one and the link above stops working.',
  'ready.replace.currentLink': 'This link will stop working',
  'ready.replace.recover': 'If you change your mind, you can publish it again from "My invitations" (Feature).',
  'ready.replace.confirm': 'Save and replace',
  'ready.replace.later': 'Keep editing',

  'event.boda-tradicional': 'Traditional Wedding',
  'event.boda-americana': 'American Wedding',
  'event.boda-gay-h': 'Gay Wedding (Grooms)',
  'event.boda-gay-m': 'Gay Wedding (Brides)',
  'event.xv-anos': 'Sweet Fifteen',
  'event.bautizo': 'Baptism',
  'event.comunion': 'First Communion',
  'event.confirmacion': 'Confirmation',
  'event.cumpleanos-nino': "Boy's Birthday",
  'event.cumpleanos-nina': "Girl's Birthday",
  'event.baby-shower': 'Baby Shower',
  'event.otro': 'Other',
  'event.boda': 'Wedding',
  'event.cumpleanos': 'Birthday'
};
const DICTS: Record<Lang, Dict> = { es: ES, en: EN };

/** Etiqueta de evento en el idioma dado. Los ids del wizard son los del pack. */
export const eventLabel = (idOrName: string, lang: Lang): string => {
  if (lang === 'es') return idOrName;
  const k = idOrName.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const direct = DICTS.en[`event.${k}`];
  if (direct) return direct;
  // fallback por coincidencia de nombre español → clave
  const mapa: Record<string, string> = {
    'boda tradicional': 'event.boda-tradicional', 'boda americana': 'event.boda-americana',
    'boda gay (hombres)': 'event.boda-gay-h', 'boda gay (mujeres)': 'event.boda-gay-m',
    'xv años': 'event.xv-anos', 'bautizo': 'event.bautizo',
    'primera comunión': 'event.comunion', 'confirmación': 'event.confirmacion',
    'cumpleaños niño': 'event.cumpleanos-nino', 'cumpleaños niña': 'event.cumpleanos-nina',
    'baby shower': 'event.baby-shower', 'otro': 'event.otro', 'boda': 'event.boda', 'cumpleaños': 'event.cumpleanos',
    'xv años / quinceañera': 'event.xv-anos', 'otro evento': 'event.otro'
  };
  const clave = mapa[idOrName.toLowerCase().trim()];
  return clave ? DICTS.en[clave] : idOrName;
};

/** Descripciones EN de los tipos de evento (por id del wizard). Los ids
 *  cambiaron con el tiempo: están los de antes y los de ahora. */
export const EVENT_DESC_EN: Record<string, string> = {
  'boda-tradicional': 'Elegant wedding with all the tradition',
  'boda-americana': 'Modern wedding, American style',
  'boda-gay-h': 'Wedding celebration for two grooms',
  'boda-gay-m': 'Wedding celebration for two brides',
  'xv-anos': 'A party as unique as the quinceañera',
  'bautizo': 'A tender keepsake for a special day',
  'comunion': 'Solemn and sweet for their first communion',
  'confirmacion': 'Faith and celebration in one invitation',
  'cumpleanos-nino': 'Fun and colorful for his day',
  'cumpleanos-nina': 'Magical and pink for her day',
  'baby-shower': 'Sweet welcome for the little one',
  'otro': 'Any celebration, your own style',
  quinceanera: 'A party as unique as the quinceañera: her family, godparents and court of honor.',
  boda: 'Wedding invitation for any couple: families, godparents, wedding party, ceremony and reception.',
  cumpleanos: 'A birthday invitation for any age.',
  baby_shower: 'A baby shower invitation to welcome the baby.'
};

/** Títulos de sección del formulario (eventKnowledge) en inglés. */
export const SECTION_TITLE_EN: Record<string, string> = {
  'Anfitriones': 'Hosts',
  'Confirmación de asistencia': 'RSVP',
  'Corte de honor': 'Court of honor',
  'Cortejo': 'Court',
  'Código de vestimenta': 'Dress code',
  'Familias': 'Families',
  'Fecha y hora': 'Date & time',
  'Festejado(a)': 'Honoree',
  'La pareja': 'The couple',
  'La quinceañera': 'The quinceañera',
  'Mensaje y extras': 'Message & extras',
  'Mis papás y familia': 'My parents & family',
  'Padrinos': 'Godparents',
  'Papás y familia': 'Parents & family',
  'Programa del evento': 'Event program',
  'Regalos': 'Gifts',
  '¿Dónde será?': 'Where will it be?'
};

interface LanguageCtx {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: string, vars?: Record<string, string>) => string;
}
const Ctx = createContext<LanguageCtx>({ lang: 'es', setLang: () => {}, t: (k) => k });

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Lang>(getStoredLang());
  const setLang = useCallback((l: Lang) => { setStoredLang(l); setLangState(l); }, []);
  const t = useCallback((key: string, vars?: Record<string, string>) => {
    let s = DICTS[lang][key] ?? DICTS.en[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
    return s;
  }, [lang]);
  return <Ctx.Provider value={{ lang, setLang, t }}>{children}</Ctx.Provider>;
};

export const useLanguage = () => useContext(Ctx);
