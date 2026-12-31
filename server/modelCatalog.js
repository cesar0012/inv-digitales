/**
 * Catálogo central de modelos Gemini (generación de invitaciones, visión e
 * imágenes). La cartelera oficial de AI Studio se actualiza con frecuencia:
 * aquí se concentran las opciones que ofrece el panel de administración y los
 * defaults/fallbacks que usa el servidor.
 *
 * Regla: Helium es el modelo recomendado para generar y analizar la imagen de
 * concepto; si la API key no lo tiene habilitado, se intenta la cadena de
 * fallbacks sin fallar de inmediato.
 */

export const TEXT_MODELS = [
  { id: 'gemini-helium', name: 'Gemini Helium', provider: 'Google · Gemini 4', recommended: true },
  { id: 'gemini-4-carbon', name: 'Gemini 4 Carbon', provider: 'Google · Gemini 4' },
  { id: 'gemini-4-neon', name: 'Gemini 4 Neon', provider: 'Google · Gemini 4' },
  { id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen', provider: 'Google · Gemini 4' },
  { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash', provider: 'Google · Gemini 3' },
  { id: 'gemini-3.8-pro', name: 'Gemini 3.8 Pro', provider: 'Google · Gemini 3' },
  { id: 'gemini-3.8-flash-lite', name: 'Gemini 3.8 Flash Lite', provider: 'Google · Gemini 3' },
  { id: 'gemini-3.1-pro-preview', name: 'Gemini 3.1 Pro', provider: 'Google · Gemini 3' },
  { id: 'gemini-3-flash-preview', name: 'Gemini 3 Flash', provider: 'Google · Gemini 3' },
  { id: 'gemini-3.1-flash-lite-preview', name: 'Gemini 3.1 Flash Lite', provider: 'Google · Gemini 3' },
  { id: 'gemini-flash-latest', name: 'Gemini Flash (alias estable)', provider: 'Google · alias' }
];

export const IMAGE_MODELS = [
  { id: 'gemini-nano-banana-3', name: 'Nano Banana 3', provider: 'Google · nueva generación' },
  { id: 'gemini-nano-banana-2.1', name: 'Nano Banana 2.1', provider: 'Google' },
  { id: 'gemini-3.1-flash-image', name: 'Gemini 3.1 Flash Image', provider: 'Google' },
  { id: 'gemini-3.1-flash-lite-image', name: 'Gemini 3.1 Flash Lite Image', provider: 'Google' },
  { id: 'gemini-3-pro-image', name: 'Gemini 3 Pro Image', provider: 'Google' },
  { id: 'gemini-3.1-flash-image-preview', name: 'Gemini 3.1 Flash Image (preview)', provider: 'Google' },
  { id: 'gemini-3-pro-image-preview', name: 'Gemini 3 Pro Image (preview)', provider: 'Google' }
];

export const DEFAULT_TEXT_MODEL = 'gemini-helium';
export const DEFAULT_VISION_MODEL = 'gemini-helium';
// Nano Banana 3 es la generación de imagen más nueva de Google; se usa para
// los fondos artísticos de cada módulo (los módulos pueden compartir imagen).
export const DEFAULT_IMAGE_MODEL = 'gemini-nano-banana-3';

/** Modelos que existían como default antes de Helium; se migran una sola vez. */
export const LEGACY_DEFAULT_TEXT_MODELS = [
  'gemini-3.1-pro-preview',
  'gemini-3.1-flash-preview',
  'gemini-flash-latest',
  'gemini-2.0-flash'
];

/** Defaults anteriores de imagen (Nano Banana previo); se migran a Nano Banana 3. */
export const LEGACY_DEFAULT_IMAGE_MODELS = [
  'gemini-3.1-flash-image-preview'
];

/** Cadena de fallback para generación de imágenes si el modelo no está habilitado. */
export const IMAGE_MODEL_FALLBACKS = [
  'gemini-nano-banana-3',
  'gemini-nano-banana-2.1',
  'gemini-3.1-flash-image',
  'gemini-3.1-flash-image-preview',
  'gemini-3-pro-image',
  'gemini-3.1-flash-lite-image'
];

export const TEXT_MODEL_FALLBACKS = [
  'gemini-helium',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-3.8-flash',
  'gemini-3.1-pro-preview',
  'gemini-flash-latest'
];

/** Modelos de visión: Helium primero; luego modelos conocidos por soportar imagen. */
export const VISION_MODEL_FALLBACKS = [
  'gemini-helium',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-3.8-flash',
  'gemini-3.1-pro-preview',
  'gemini-flash-latest'
];

/** Cadena de modelos a intentar: el configurado primero y luego los fallbacks. */
export function resolveModelChain(configured, fallbacks) {
  const out = [];
  const add = (m) => {
    const id = String(m || '').trim();
    if (!id || id === 'custom' || out.includes(id)) return;
    out.push(id);
  };
  add(configured);
  for (const f of fallbacks || []) add(f);
  return out;
}

/** ¿El error de la API indica que el modelo no existe / no está habilitado? */
export function esErrorDeModeloNoDisponible(status, message) {
  const msg = String(message || '').toLowerCase();
  if (status === 404) return true;
  if (status === 400 && /model|not found|not supported|unsupported|invalid argument/.test(msg)) return true;
  return /models\/[^ ]+ is not found|not supported for generatecontent|not available/.test(msg);
}
