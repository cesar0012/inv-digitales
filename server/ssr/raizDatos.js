/**
 * La carpeta de los datos del servidor: la base, el histórico de invitaciones
 * y las imágenes de los diseños. Es LA MISMA que usa database.js —la variable
 * de entorno DATA_DIR (en el despliegue, el volumen que sobrevive a cada
 * actualización) o, sin ella, la carpeta del servidor—. Las páginas del
 * catálogo la toman de aquí para no quedar cada una mirando a un lado.
 */
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

const aqui = dirname(fileURLToPath(import.meta.url));

export const RAIZ_DATOS = process.env.DATA_DIR ? resolve(process.env.DATA_DIR) : join(aqui, '..');

/** Una ruta dentro de los datos ("storage/hero" → <datos>/storage/hero). */
export const rutaDeDatos = (...partes) => join(RAIZ_DATOS, ...partes);
