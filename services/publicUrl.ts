/**
 * Dirección de un archivo público de la app (los de la carpeta `public/`, como
 * el monograma de la marca). La dirección base cambia entre la compilación
 * local y la de producción, y no siempre trae la barra final.
 */
export const archivoPublico = (nombre: string): string => {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
  return `${base}${nombre}`;
};

/** Dirección raíz del sitio, sin barra final. */
const raizDelSitio = (): string => (import.meta.env.VITE_PUBLIC_URL || window.location.origin).replace(/\/+$/, '');

/**
 * Enlace público de una invitación: la raíz del sitio y su enlace corto, por
 * ejemplo "…/boda-de-ana-y-luis-7k2q". (Los anteriores con "/i/…" también
 * siguen abriéndose, pero ya no se muestran.)
 */
export const enlacePublicoDe = (slug: string): string => `${raizDelSitio()}/${slug}`;

/**
 * Enlace al catálogo público de diseños en el idioma elegido en el generador.
 * Existe en "/catalogo/" (español) y en "/en/catalogo/" (inglés) y comparte la
 * misma preferencia de idioma: quien eligió inglés lo abre en inglés.
 */
export const enlaceAlCatalogo = (lang: string): string => `${raizDelSitio()}${lang === 'en' ? '/en' : ''}/catalogo/`;

/**
 * Nombres de quienes se festejan, según los datos del evento. Vacío si todavía
 * no se han llenado. Con ellos el enlace público dice "boda-de-ana-y-luis".
 * Asistente: "persona1" y "persona2" en boda, "nombre" en los demás eventos.
 * Modo clásico: "nombres_novia"/"nombres_novio" o "nombre_homenajeada".
 */
export const festejadosDe = (data: Record<string, unknown> | null | undefined): string[] => {
  if (!data) return [];
  const tomar = (claves: string[]) => claves
    .map((clave) => data[clave])
    .filter((valor): valor is string => typeof valor === 'string' && valor.trim().length > 0)
    .map((valor) => valor.trim());
  const nombres = [
    ...tomar(['persona1', 'persona2']),
    ...tomar(['nombres_novia', 'nombres_novio']),
    ...tomar(['nombre', 'nombre_homenajeada'])
  ];
  return [...new Set(nombres)].slice(0, 2);
};
