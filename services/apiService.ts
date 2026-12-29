import { UserWithInvitations, InvitationFile, SaveInvitationResponse, UserPlan } from '../types';
import { MENSAJE_SIN_SESION, redirectToNoSession } from './noSessionRedirect';
import { enlacePublicoDe } from './publicUrl';
import { getStoredLang, type Lang } from '../i18n';

/** Idioma de la sesión (o el de la URL, para enlaces que abren el editor en inglés). */
const getRequestLang = (): Lang => {
  try {
    const q = new URLSearchParams(window.location.search).get('lang');
    if (q === 'en' || q === 'es') return q;
  } catch { /* sin window */ }
  return getStoredLang();
};

const getApiBase = () => {
  return window.location.origin;
};

const API_BASE = `${getApiBase()}/api`;

const getAuthHeaders = (token?: string) => {
  const headers: Record<string, string> = {
    'Accept': 'application/json'
  };
  
  if (token && token !== 'null' && token !== 'undefined') {
    headers['Authorization'] = `Bearer ${token}`;
  }
  
  return headers;
};

export const getUser = async (userId: string, token: string): Promise<UserWithInvitations> => {
  const response = await fetch(`${API_BASE}/get-user/${userId}`, {
    credentials: 'include',
    headers: getAuthHeaders(token)
  });
  return handleResponse(response);
};

export const consumeCredit = async (userId: string, token: string, purchaseId: string): Promise<{ success: boolean; iteration_credits: number; purchase_id: string }> => {
  const response = await fetch(`${API_BASE}/user/${userId}/consume-credit`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(token)
    },
    body: JSON.stringify({ purchaseId })
  });
  return handleResponse(response);
};

export const consumeGenerationCredit = async (userId: string, token: string, purchaseId: string): Promise<{ success: boolean; generation_credits: number; purchase_id: string }> => {
  const response = await fetch(`${API_BASE}/user/${userId}/consume-generation-credit`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(token)
    },
    body: JSON.stringify({ purchaseId })
  });
  return handleResponse(response);
};

export const saveInvitation = async (
  htmlContent: string,
  eventType: string | undefined,
  purchaseId: string,
  token?: string,
  /** Nombres de quienes se festejan: con ellos el enlace dice "boda-de-ana-y-luis-7k2q". */
  festejados: string[] = [],
  /** draft: se crea como borrador (no público). activate: false la guarda sin destacarla. */
  opciones: { draft?: boolean; activate?: boolean } = {}
): Promise<SaveInvitationResponse> => {
  const body: Record<string, unknown> = { htmlContent, eventType, purchaseId };
  if (festejados.length) body.honoreeNames = festejados.slice(0, 2);
  if (opciones.draft) body.draft = true;
  if (opciones.activate === false) body.activate = false;

  const response = await fetch(`${API_BASE}/invitations`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(token)
    },
    credentials: 'include',
    body: JSON.stringify(body)
  });

  return handleResponse(response);
};

/** Enlace público de una invitación propia (y si ya está a la vista del público). */
export const getInvitationLink = async (filename: string, token: string): Promise<{ slug: string; publicUrl: string; isActive: boolean; status?: 'draft' | 'saved'; hasDraft?: boolean }> => {
  const response = await fetch(`${API_BASE}/invitations-link/${encodeURIComponent(filename)}`, {
    credentials: 'include',
    headers: getAuthHeaders(token)
  });
  return handleResponse(response);
};

export const activateInvitation = async (
  token: string,
  invitationId: number | string,
  opciones: { commitDraft?: boolean } = {},
): Promise<{ success: boolean; active_invitation: { id: number; filename: string; slug: string }; publicUrl?: string }> => {
  const response = await fetch(`${API_BASE}/invitations/${invitationId}/activate`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(token)
    },
    credentials: 'include',
    body: JSON.stringify(opciones.commitDraft ? { commitDraft: true } : {})
  });
  return handleResponse(response);
};

export const deleteInvitation = async (
  token: string,
  invitationId: number | string,
): Promise<{ success: boolean }> => {
  const response = await fetch(`${API_BASE}/invitations/${invitationId}`, {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(token)
    },
    credentials: 'include'
  });
  return handleResponse(response);
};

/** Guarda un borrador sin tocar la versión guardada ni el enlace público. */
export const saveInvitationDraft = async (
  userId: string,
  filename: string,
  htmlContent: string,
  token?: string,
  eventType?: string
): Promise<{ success: boolean; status: 'draft' | 'saved'; has_draft: number; saved_at: string }> => {
  const response = await fetch(`${API_BASE}/invitations/${encodeURIComponent(userId)}/${encodeURIComponent(filename)}/draft`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(token)
    },
    credentials: 'include',
    body: JSON.stringify({ htmlContent, eventType })
  });
  // El autoguardado no debe mandar a la persona a otra página si su sesión
  // venció mientras editaba: se conserva el trabajo en pantalla y el aviso
  // aparece solo al intentar guardar de verdad.
  if (response.status === 401) {
    throw new Error(MENSAJE_SIN_SESION);
  }
  return handleResponse(response);
};

/** Descarta los cambios sin guardar de una invitación guardada/destacada. */
export const discardInvitationDraft = async (
  userId: string,
  filename: string,
  token?: string
): Promise<{ success: boolean; has_draft: number }> => {
  const response = await fetch(`${API_BASE}/invitations/${encodeURIComponent(userId)}/${encodeURIComponent(filename)}/draft`, {
    method: 'DELETE',
    headers: getAuthHeaders(token),
    credentials: 'include'
  });
  return handleResponse(response);
};

export const updateInvitationContent = async (
  userId: string,
  filename: string,
  htmlContent: string,
  token?: string,
  /** publish=true guarda y la vuelve la destacada del plan (reemplaza el enlace). */
  opciones: { publish?: boolean } = {}
): Promise<{ success: boolean; id?: number; status?: 'draft' | 'saved'; is_active?: number; slug?: string; publicUrl?: string }> => {
  const response = await fetch(`${API_BASE}/invitations/${userId}/${filename}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(token)
    },
    credentials: 'include',
    body: JSON.stringify({ htmlContent, publish: opciones.publish === true })
  });
  
  return handleResponse(response);
};

export const getInvitations = async (userId: string, token: string): Promise<{ invitations: InvitationFile[] }> => {
  const response = await fetch(`${API_BASE}/invitations/${userId}`, {
    credentials: 'include',
    headers: getAuthHeaders(token)
  });
  return handleResponse(response);
};

export const getInvitationContent = async (filename: string, userId: string, token: string): Promise<string> => {
  const response = await fetch(`${API_BASE}/invitations/${userId}/${filename}?lang=${getRequestLang()}`, {
    credentials: 'include',
    headers: getAuthHeaders(token)
  });
  
  if (response.status === 401) {
    await redirectToNoSession();
    throw new Error(MENSAJE_SIN_SESION);
  }
  
  if (!response.ok) {
    throw new Error('Error al obtener contenido de invitación');
  }
  
  return response.text();
};

/** Contenido y estado de una invitación al abrirla en el editor (carga el borrador si existe). */
export const getInvitationContentDetailed = async (filename: string, userId: string, token: string): Promise<{
  html: string;
  status: 'draft' | 'saved';
  isActive: boolean;
  hasDraft: boolean;
  isTemplate: boolean;
  updatedAt: string | null;
}> => {
  const response = await fetch(`${API_BASE}/invitations/${encodeURIComponent(userId)}/${encodeURIComponent(filename)}?lang=${getRequestLang()}`, {
    credentials: 'include',
    headers: getAuthHeaders(token)
  });
  if (response.status === 401) {
    await redirectToNoSession();
    throw new Error(MENSAJE_SIN_SESION);
  }
  if (!response.ok) {
    throw new Error('Error al obtener contenido de invitación');
  }
  return {
    html: await response.text(),
    status: response.headers.get('X-Invitation-Status') === 'draft' ? 'draft' : 'saved',
    isActive: response.headers.get('X-Invitation-Active') === '1',
    hasDraft: response.headers.get('X-Invitation-Draft') === '1',
    isTemplate: response.headers.get('X-Invitation-Template') === '1',
    updatedAt: response.headers.get('X-Invitation-Updated-At')
  };
};

export const getPublicUrl = (slug: string): string => {
  return enlacePublicoDe(slug);
};

// Tipografía global configurada por el admin (Google Fonts base/heading).
export const getDefaultFonts = async (): Promise<{ fontBase: string; fontHeading: string }> => {
  const response = await fetch(`${API_BASE}/config/fonts`);
  if (!response.ok) {
    throw new Error('Error al obtener la tipografía global');
  }
  return response.json();
};

// Re-tematiza el HTML de la invitación con nuevas Google Fonts (textos y
// títulos) usando el subsistema Post-RAG Theming del servidor.
export const applyInvitationFonts = async (
  html: string,
  fontBase: string,
  fontHeading: string,
  token?: string
): Promise<{ html: string }> => {
  const response = await fetch(`${API_BASE}/theme/fonts`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(token)
    },
    credentials: 'include',
    body: JSON.stringify({ html, fontBase, fontHeading })
  });
  return handleResponse(response);
};

// Una invitación abierta desde el catálogo ("Personalizar esta invitación")
// todavía no es del usuario: no se actualiza, se guarda como nueva.
export const CODIGO_PLANTILLA_CATALOGO = 'PLANTILLA_CATALOGO';

const handleResponse = async (response: Response) => {
  if (response.status === 401) {
    const error = await response.json();
    if (error.code === 'NO_TOKEN' || error.code === 'INVALID_TOKEN') {
      // Sin sesión (o vencida): destino único, nunca una página de administración.
      await redirectToNoSession();
    }
    throw new Error(MENSAJE_SIN_SESION);
  }
  
  if (!response.ok) {
    const error = await response.json();
    const fallo = new Error(error.error || 'Error en la solicitud');
    // El servidor explica algunos casos con un código (por ejemplo, que se trate
    // de una plantilla del catálogo) para que la pantalla sepa qué hacer.
    if (error.code) (fallo as Error & { code?: string }).code = error.code;
    throw fallo;
  }
  
  return response.json();
};