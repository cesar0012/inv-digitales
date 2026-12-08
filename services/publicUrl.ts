/**
 * Dirección de un archivo público de la app (los de la carpeta `public/`, como
 * el monograma de la marca). La dirección base cambia entre la compilación
 * local y la de producción, y no siempre trae la barra final.
 */
export const archivoPublico = (nombre: string): string => {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
  return `${base}${nombre}`;
};
