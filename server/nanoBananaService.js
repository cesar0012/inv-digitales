/**
 * NANO BANANA - Generación de imágenes con Gemini.
 *
 * Usa la API v1beta de Google AI Studio (`:generateContent`) con la API key en
 * el header `x-goog-api-key`. Si el modelo configurado no está habilitado para
 * la key, prueba la cadena de fallbacks de imagen (Nano Banana 3 primero).
 */
import {
  DEFAULT_IMAGE_MODEL,
  IMAGE_MODEL_FALLBACKS,
  resolveModelChain,
  esErrorDeModeloNoDisponible
} from './modelCatalog.js';

const IMAGE_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
const IMAGE_TIMEOUT_MS = 120000;

export const generateImageWithNanoBanana = async (prompt, apiKey, model = DEFAULT_IMAGE_MODEL) => {
  if (!apiKey || !String(apiKey).trim()) {
    return { image: '', success: false, error: 'No hay API key de imagen configurada' };
  }
  const chain = resolveModelChain(model, IMAGE_MODEL_FALLBACKS);
  let lastError = '';

  for (const candidate of chain) {
    try {
      const url = `${IMAGE_ENDPOINT}/${encodeURIComponent(candidate)}:generateContent`;
      console.log(`[NANO-BANANA] Generando imagen con ${candidate}...`);
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: JSON.stringify({
          contents: [{
            role: 'user',
            parts: [{ text: prompt }]
          }],
          generationConfig: {
            temperature: 0.9,
            topP: 0.95,
            maxOutputTokens: 4096
          }
        }),
        signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS)
      });

      const rawText = await response.text().catch(() => '');
      let data = null;
      try { data = JSON.parse(rawText); } catch { data = null; }

      if (!response.ok) {
        const message = data?.error?.message || `HTTP ${response.status}`;
        lastError = message;
        if (esErrorDeModeloNoDisponible(response.status, message) && candidate !== chain[chain.length - 1]) {
          console.warn(`[NANO-BANANA] Modelo ${candidate} no disponible (${response.status}), probando ${chain[chain.indexOf(candidate) + 1]}...`);
          continue;
        }
        console.error('[NANO-BANANA] API Error:', response.status, message);
        return { image: '', success: false, error: message, model: candidate, status: response.status };
      }

      // La imagen viene como inlineData dentro de la primera candidate.
      let base64Image = '';
      let mimeType = 'image/png';
      const parts = data?.candidates?.[0]?.content?.parts || [];
      for (const part of parts) {
        const inline = part?.inlineData || part?.inline_data;
        if (inline?.data) {
          base64Image = inline.data;
          mimeType = inline.mimeType || inline.mime_type || 'image/png';
          break;
        }
      }

      if (!base64Image) {
        const reason = data?.candidates?.[0]?.finishReason || 'sin imagen';
        console.error('[NANO-BANANA] No se pudo extraer la imagen:', reason);
        return { image: '', success: false, error: `No se pudo extraer la imagen de la respuesta (${reason})`, model: candidate };
      }

      console.log(`[NANO-BANANA] ✅ Imagen lista con ${candidate}: ${base64Image.length} chars base64 (${mimeType})`);
      return { image: base64Image, success: true, model: candidate, mimeType };
    } catch (error) {
      console.error('[NANO-BANANA] Error de red:', error.message);
      return { image: '', success: false, error: error.message || 'Error desconocido', model: candidate };
    }
  }

  return { image: '', success: false, error: lastError || 'No se pudo generar la imagen con ningún modelo' };
};
