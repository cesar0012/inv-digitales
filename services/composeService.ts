// Client for the event-first creation flow (server/composeRoutes.js).

export type FieldType = 'text' | 'textarea' | 'date' | 'time' | 'select' | 'checkbox' | 'url' | 'repeat';

export interface OptionFrom {
  value: string;
  labelFrom?: string;
  fallback?: string;
}

export interface FieldDef {
  key: string;
  label?: string;
  type: FieldType;
  required?: boolean;
  placeholder?: string;
  options?: string[];
  optionsFrom?: OptionFrom[];
  allowCustom?: boolean;
  // repeat
  title?: string;
  itemLabel?: string;
  addLabel?: string;
  suggested?: number;
  min?: number;
  max?: number;
  maxNotice?: string;
  itemFields?: FieldDef[];
  notice?: string;
}

export interface SectionDef {
  id: string;
  title: string;
  description?: string;
  fields: FieldDef[];
}

export interface EventPack {
  id: string;
  label: string;
  description: string;
  honorees: number;
  sections: SectionDef[];
  modules: { type: string; when: string }[];
}

export interface EventTypeSummary {
  id: string;
  label: string;
  description: string;
  honorees: number;
}

export interface DesignSummary {
  id: string;
  label: string;
  madeFor: boolean;
  eventTypes: string[];
  modules: string[];
  swatch: string[];
  screenshot: string | null;
}

export type RepeatItem = Record<string, string | boolean>;
export type EventFormData = Record<string, string | boolean | RepeatItem[]>;

export interface ComposeReport {
  modules: { type: string; id: string; borrowedFrom: string | null; instance: number }[];
  skipped: { type: string; reason: string }[];
  warnings: { type: string; kind: string; sample: string }[];
  placeholderImages: number;
  /** Secciones que el diseño no traía y se agregaron desde el rack, con el módulo del que salieron. */
  agregadas?: { type: string; id: string }[];
  /** Secciones pregeneradas que aún no tienen datos del usuario (ocultas en la vista previa). */
  pending?: { type: string; id: string }[];
}

export interface ComposePayload {
  eventType: string;
  designId: string;
  data: EventFormData;
  preferences?: {
    primaryColor?: string;
    secondaryColor?: string;
    /** Colores del código de vestimenta (1 a 8, "#rrggbb"); [] = paleta del diseño. */
    vestimentaPaleta?: string[];
  };
  purchaseId?: string;
  /** 'en' ⇒ la invitación final se entrega en inglés (traducción server-side) */
  language?: string;
}

const API = `${window.location.origin}/api`;

const headers = (token?: string, json = false): Record<string, string> => {
  const h: Record<string, string> = { Accept: 'application/json' };
  if (json) h['Content-Type'] = 'application/json';
  if (token && token !== 'null' && token !== 'undefined') h.Authorization = `Bearer ${token}`;
  return h;
};

async function handle<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body?.error || `Error ${res.status}`) as Error & { status?: number; missing?: { key: string; label: string }[] };
    err.status = res.status;
    err.missing = body?.missing;
    throw err;
  }
  return body as T;
}

export const getEventTypes = async (token: string) =>
  (await handle<{ eventTypes: EventTypeSummary[] }>(await fetch(`${API}/event-types`, { credentials: 'include', headers: headers(token) }))).eventTypes;

export const getEventPack = async (id: string, token: string) =>
  (await handle<{ pack: EventPack }>(await fetch(`${API}/event-types/${encodeURIComponent(id)}`, { credentials: 'include', headers: headers(token) }))).pack;

export const getDesigns = async (eventType: string, token: string) =>
  (await handle<{ designs: DesignSummary[] }>(await fetch(`${API}/designs?eventType=${encodeURIComponent(eventType)}`, { credentials: 'include', headers: headers(token) }))).designs;

export const getDesignSample = async (designId: string, eventType: string, token: string): Promise<string> => {
  const res = await fetch(`${API}/designs/${encodeURIComponent(designId)}/sample?eventType=${encodeURIComponent(eventType)}`, { credentials: 'include', headers: headers(token) });
  if (!res.ok) throw new Error('No se pudo cargar el ejemplo');
  return res.text();
};

export const getDesignScreenshot = async (path: string, token: string): Promise<string | null> => {
  const res = await fetch(`${window.location.origin}${path}`, { credentials: 'include', headers: headers(token) });
  if (!res.ok) return null;
  return URL.createObjectURL(await res.blob());
};

export const previewInvitation = async (payload: ComposePayload, token: string, signal?: AbortSignal) =>
  handle<{ html: string; missing: { key: string; label: string }[]; report: ComposeReport; design: string; eventType: string }>(
    await fetch(`${API}/compose/preview`, { method: 'POST', credentials: 'include', headers: headers(token, true), body: JSON.stringify(payload), signal })
  );

/** Flujo combinado: rellena una base ya generada por el proceso agéntico con
 *  los datos del pack (vista previa en vivo / cierre del wizard). Gratis. */
export type FillProvidedPayload = Omit<ComposePayload, 'designId'> & {
  html: string;
  /** La base se generó desde cero: no usar rack ni eliminar secciones por falta de datos. */
  fromScratch?: boolean;
  /** true = vista previa del asistente: oculta secciones pendientes sin borrarlas. */
  preview?: boolean;
};

/**
 * Las fotos del diseño van incrustadas en el HTML y pesan varios megas. En
 * cada actualización de la vista previa se enviaban y se devolvían completas:
 * la petición tardaba más que la pausa entre teclas, así que mientras la
 * persona seguía escribiendo la vista previa nunca llegaba a cambiar. Ahora
 * viajan como fichas cortas y el cliente vuelve a poner cada foto en la
 * respuesta. El servidor no guarda nada.
 */
const FOTO_EMBEBIDA = /data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g;
const FICHA = /imimg-[a-z0-9]+-\d+/g;
const FOTO_GRANDE = 16 * 1024;

export const sinFotosPesadas = (html: string) => {
  const fotos = new Map<string, string>();
  let serie = '';
  let n = 0;
  const ligero = html.replace(FOTO_EMBEBIDA, (foto) => {
    if (foto.length < FOTO_GRANDE) return foto;
    if (!serie) serie = Math.random().toString(36).slice(2, 8);
    const ficha = `imimg-${serie}-${n++}`;
    fotos.set(ficha, foto);
    return ficha;
  });
  return { ligero, fotos };
};

/** `completa` es false si quedó alguna ficha sin su foto (no debería pasar). */
export const conFotosPesadas = (html: string, fotos: Map<string, string>) => {
  if (!fotos.size) return { html, completa: true };
  let completa = true;
  const resultado = html.replace(FICHA, (ficha) => {
    const foto = fotos.get(ficha);
    if (foto === undefined) completa = false;
    return foto ?? ficha;
  });
  return { html: resultado, completa };
};

export const fillProvidedInvitation = async (
  payload: FillProvidedPayload,
  token: string,
  signal?: AbortSignal,
  { ligero = true }: { ligero?: boolean } = {}
) => {
  const recorte = ligero ? sinFotosPesadas(payload.html) : { ligero: payload.html, fotos: new Map<string, string>() };
  const r = await handle<{ html: string; missing: { key: string; label: string }[]; report: ComposeReport; eventType: string; traduccion?: { completa: boolean } | null }>(
    await fetch(`${API}/compose/fill`, { method: 'POST', credentials: 'include', headers: headers(token, true), body: JSON.stringify({ ...payload, html: recorte.ligero }), signal })
  );
  const restaurada = conFotosPesadas(r.html, recorte.fotos);
  return { ...r, html: restaurada.html, completa: restaurada.completa };
};

export const createInvitation = async (payload: ComposePayload, token: string) =>
  handle<{ html: string; report: ComposeReport; design: string; eventType: string; eventLabel: string }>(
    await fetch(`${API}/compose/create`, { method: 'POST', credentials: 'include', headers: headers(token, true), body: JSON.stringify(payload) })
  );
