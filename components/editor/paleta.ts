import { colorHex } from './elementEdit';

/** Los papeles de color que se pueden cambiar en toda la invitación. */
export const PAPELES_DE_COLOR: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'primary', label: 'Principal' },
  { key: 'accent', label: 'Realce' },
  { key: 'text', label: 'Texto' },
  { key: 'bg', label: 'Fondo' },
  { key: 'secondary', label: 'Segundo' },
  { key: 'surface', label: 'Tarjetas' },
];

/** El color que queda al final de una cadena de variables: `var(--x, #abc)` → `#abc`. */
const colorFinal = (valor: string): string => {
  let v = valor.trim();
  for (let i = 0; i < 6 && v.startsWith('var('); i++) {
    const coma = v.indexOf(',');
    if (coma < 0) return '';
    v = v.slice(coma + 1).replace(/\)+\s*$/, '').trim();
  }
  return v;
};

/**
 * Qué colores de toda la invitación se pueden cambiar y con qué color pinta el
 * diseño cada uno.
 *
 * Un papel (principal, realce, texto…) solo se puede cambiar si la invitación
 * usa su variable (`--primary-color`, `--accent-color`…): los diseños del
 * catálogo la usan de repuesto (`--mm-p: var(--primary-color, #f2a9cf)`) y
 * otros la definen. Los que traen los colores escritos uno por uno no usan
 * ninguna, y elegir un color no cambiaría nada: por eso solo vienen los papeles
 * que la invitación usa. El color es el valor más repetido; vacío si no se
 * puede saber. Las capas del editor (paleta elegida, tipografía) no cuentan.
 */
export const coloresDeDisenoEnCodigo = (codigo: string): Record<string, string> => {
  const votos: Record<string, Record<string, number>> = {};
  const usados = new Set<string>();
  const sumar = (papel: string, valor: string, peso: number) => {
    const hex = colorHex(colorFinal(valor));
    if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return;
    const k = hex.toLowerCase();
    const urna = (votos[papel] ||= {});
    urna[k] = (urna[k] || 0) + peso;
  };
  const diseno = codigo.replace(/<style\b[^>]*data-editor-(?:color-vars|fonts)[^>]*>[\s\S]*?<\/style>/gi, '');
  for (const [, papel] of diseno.matchAll(/--([a-z]+)-color\b/g)) usados.add(papel);
  // La definición pesa más que un repuesto: es el color que manda.
  for (const [, papel, valor] of diseno.matchAll(/--([a-z]+)-color\s*:\s*([^;}"']+)/g)) sumar(papel, valor, 3);
  for (const [, papel, repuesto] of diseno.matchAll(/var\(\s*--([a-z]+)-color\s*,\s*([^)"']+)\)/g)) sumar(papel, repuesto, 1);
  const colores: Record<string, string> = {};
  for (const { key } of PAPELES_DE_COLOR) {
    if (!usados.has(key)) continue;
    const mejor = Object.entries(votos[key] || {}).sort((a, b) => b[1] - a[1])[0];
    colores[key] = mejor ? mejor[0] : '';
  }
  return colores;
};
