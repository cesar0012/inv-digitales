/**
 * Un solo data-gemini-id por elemento. Si dos lo repiten, el editor toma el
 * primero que encuentra: al corregir uno cambiaba el otro. Los diseños que
 * adapta la IA podían traer dos textos con el mismo identificador (cada uno
 * con su propia clave). El repetido pasa a nombrarse por su clave; si no trae
 * una distinta, sale con un número al final. Solo se tocan los repetidos.
 * Sirve con un documento de linkedom o del navegador.
 */
export const unificarDataGeminiId = (doc) => {
  const vistos = new Set();
  let corregidos = 0;
  doc.querySelectorAll('[data-gemini-id]').forEach((el) => {
    const id = el.getAttribute('data-gemini-id') || '';
    if (!id) return;
    if (!vistos.has(id)) { vistos.add(id); return; }
    const corte = id.indexOf('__');
    const clave = (el.getAttribute('memory_key') || '').replace(/-i\d+$/, '');
    let nuevo = corte > 0 && clave ? `${id.slice(0, corte)}__${clave}` : '';
    if (!nuevo || vistos.has(nuevo)) {
      let n = 2;
      while (vistos.has(`${id}-${n}`)) n += 1;
      nuevo = `${id}-${n}`;
    }
    el.setAttribute('data-gemini-id', nuevo);
    vistos.add(nuevo);
    corregidos += 1;
  });
  return corregidos;
};

/**
 * Varios módulos en una página declaran `const moduleMetadata` en el alcance
 * global: el segundo en adelante daba "already declared" en la consola. Al
 * llenar una invitación esos bloques ya se dejan como datos inertes; esto
 * arregla el archivo tal cual (la muestra del catálogo) dándole a cada
 * declaración un nombre propio. El primero no se toca.
 */
export const moduleMetadataUnicos = (html) => {
  const texto = String(html || '');
  if (!texto.includes('moduleMetadata')) return texto;
  let n = 0;
  return texto.replace(/<script([^>]*)>([\s\S]*?)<\/script>/gi, (todo, attrs, cuerpo) => {
    // const, let o var: cualquiera de los tres choca con la primera declaración.
    if (/\btype\s*=/.test(attrs) || !/^\s*(?:const|let|var)\s+moduleMetadata\s*=/.test(cuerpo)) return todo;
    n += 1;
    return n === 1 ? todo : `<script${attrs}>${cuerpo.replace(/\bmoduleMetadata\b/g, `moduleMetadata_${n}`)}</script>`;
  });
};
