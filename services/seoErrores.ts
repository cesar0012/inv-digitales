// El servidor responde { error, details } cuando falla la generación de una
// página de SEO: "error" es un aviso genérico y la causa real va en "details"
// (lo que dijo Google). Aquí se traduce a un mensaje que el administrador pueda
// resolver sin tener que abrir los logs del servidor.
export type ErrorDeSEO = { error?: string; details?: string } | null | undefined;

export const explicarErrorDeSEO = (error: ErrorDeSEO, estado = 0): string => {
  const titulo = String(error?.error || '').trim();
  const detalle = String(error?.details || '').trim();
  const texto = `${titulo} ${detalle}`;

  // El aviso de créditos agotados también habla de "rate limits": va primero.
  if (estado === 402 || /prepayment credits are depleted|credits? (?:are )?depleted|insufficient (?:billing )?credits?|payment required|\b402\b/i.test(texto)) {
    return 'La llave de Google configurada en el administrador se quedó sin créditos. Abona en https://aistudio.google.com/billing o cambia la llave en Configuración, y vuelve a intentar.';
  }
  if (/api key not valid|API_KEY_INVALID|API_KEY_EXPIRED/i.test(texto)) {
    return 'La llave de Google configurada en el administrador no es válida. Revísala en Configuración.';
  }
  if (/is not found for api version|NOT_FOUND|\b404\b/i.test(detalle)) {
    return 'El modelo de Google configurado no existe o no está disponible. Revísalo en Configuración.';
  }
  if (/Failed to parse SEO JSON|Empty response from Gemini|missing required keys/i.test(detalle)) {
    return 'Google respondió en un formato que no se pudo usar. Vuelve a intentar; si sigue pasando, cambia el modelo en Configuración.';
  }
  if (estado === 429 || /\b429\b|quota|rate.?limit|overloaded|unavailable|timed? ?out|ECONN|fetch failed|HTTP 5\d\d/i.test(texto)) {
    return 'El servicio de Google está saturado o superó el límite de peticiones. Espera un minuto y vuelve a intentar.';
  }
  if (!titulo && estado >= 502) {
    return 'El servidor no responde (puede estar reiniciando). Espera un momento y vuelve a intentar.';
  }
  if (detalle && detalle !== titulo) return `${titulo || 'Error al generar SEO'}: ${detalle}`;
  return titulo || 'Error al generar SEO';
};
