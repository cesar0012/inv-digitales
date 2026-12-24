/**
 * ============================================================================
 * PLANES PÚBLICOS — lo que las páginas públicas dicen de los planes
 * ============================================================================
 * El precio de cada plan y los datos que se muestran junto a él (invitaciones
 * que incluye, paquetes extra, diseños nuevos con IA y cambios por diseño)
 * viven en el administrador: Configuración de Planes → "Precio y datos en la
 * web". La página de producto y el listado del catálogo los leen de ahí en
 * cada visita: si el administrador cambia un precio, la web lo muestra sin
 * tocar código.
 *
 * Ese campo se llenó una sola vez, al crearse, con lo que dice el sitio de
 * precios (VALORES_DE_ORIGEN). Aquí queda también la redacción de lo que
 * incluye cada plan, que no lleva números.
 *
 * Lo que un plan NO incluye se dice con un guion, nunca con una palomita.
 * ============================================================================
 */

// A dónde se paga un plan y dónde la cuenta dice su precio real.
export const PAGO_BASE = 'https://app.invitacionesmodernas.com/app/pago/';
const CHECKOUT = PAGO_BASE;
const SITIO_PRECIOS = 'https://digital.invitacionesmodernas.com';
const API_CUENTA = String(process.env.VITE_API_BASE_URL || 'https://api.invitacionesmodernas.com/api').replace(/\/+$/, '');

// El código de cada plan en la cuenta: es el que lleva el enlace de pago. Un
// plan dado de alta con otro código se paga con ese mismo código.
const FAMILIAS = [
  ['catalog', 'catalogo'],
  ['creative', 'creativa', 'creativo'],
  ['premium']
];
export const codigoDeCuenta = (slug) => {
  const s = String(slug ?? '').trim().toLowerCase();
  const familia = FAMILIAS.find((f) => f.includes(s));
  return familia ? familia[0] : s;
};

/**
 * Las columnas de plan_config con lo que se ve en la web, en el orden en que
 * se piden en el administrador. Un plan sin precio_web no se muestra en la web.
 */
export const CAMPOS_WEB = [
  { col: 'precio_web', tipo: 'REAL', nombre: 'Precio en la web (USD)', min: 0.01, paso: 0.01 },
  { col: 'invitaciones_web', tipo: 'INTEGER', nombre: 'Invitaciones que incluye', min: 1, paso: 1 },
  { col: 'extra_invitaciones', tipo: 'INTEGER', nombre: 'Paquete extra (invitaciones)', min: 0, paso: 1 },
  { col: 'extra_precio', tipo: 'REAL', nombre: 'Precio del paquete extra (USD)', min: 0, paso: 0.01 },
  { col: 'disenos_ia', tipo: 'INTEGER', nombre: 'Diseños nuevos con IA', min: 0, paso: 1 },
  { col: 'cambios_diseno', tipo: 'INTEGER', nombre: 'Cambios por diseño', min: 0, paso: 1 }
];
const ES_CAMPO_WEB = new Set(CAMPOS_WEB.map((c) => c.col));
export const traeDatosWeb = (body) => !!body && Object.keys(body).some((k) => ES_CAMPO_WEB.has(k));

/** Con qué se llenó el campo la primera vez: lo que dice el sitio de precios. */
export const VALORES_DE_ORIGEN = {
  catalog: { precio_web: 30, invitaciones_web: 100, extra_invitaciones: 0, extra_precio: 0, disenos_ia: 0, cambios_diseno: 0 },
  creative: { precio_web: 55, invitaciones_web: 100, extra_invitaciones: 25, extra_precio: 2, disenos_ia: 2, cambios_diseno: 10 },
  premium: { precio_web: 100, invitaciones_web: 200, extra_invitaciones: 25, extra_precio: 2, disenos_ia: 5, cambios_diseno: 20 }
};
const NOMBRE_DE_ORIGEN = { catalog: 'Catálogo', creative: 'Creativo', premium: 'Premium' };
export const valoresDeOrigen = (slug) => VALORES_DE_ORIGEN[codigoDeCuenta(slug)] || null;

/**
 * Llena el precio y los datos web de los planes que todavía no los tienen
 * (al crear el campo, o al importar una copia de antes del campo). Lo que el
 * administrador ya llenó no se toca. Devuelve cuántos planes llenó.
 */
export function llenarDatosWeb(db) {
  const actualizar = db.prepare(`UPDATE plan_config SET precio_web = ?, invitaciones_web = ?, extra_invitaciones = ?, extra_precio = ?, disenos_ia = ?, cambios_diseno = ?
    WHERE plan_slug = ? AND precio_web IS NULL`);
  let llenos = 0;
  for (const { plan_slug } of db.prepare('SELECT plan_slug FROM plan_config WHERE precio_web IS NULL').all()) {
    const v = valoresDeOrigen(plan_slug);
    if (!v) continue;
    llenos += actualizar.run(v.precio_web, v.invitaciones_web, v.extra_invitaciones, v.extra_precio, v.disenos_ia, v.cambios_diseno, plan_slug).changes;
  }
  return llenos;
}

/**
 * Lee los datos web que manda el administrador. `actual` es lo que el plan
 * tiene guardado. Devuelve { error } con un mensaje claro si algún valor no
 * sirve, o { valores } listos para guardar.
 */
export function leerDatosWeb(body = {}, slug = '', actual = null) {
  const origen = valoresDeOrigen(slug) || {};
  const valores = {};
  for (const c of CAMPOS_WEB) {
    const crudo = body[c.col];
    const guardado = actual && actual[c.col] !== null && actual[c.col] !== undefined && actual[c.col] !== '' ? Number(actual[c.col]) : null;
    if (crudo === undefined || crudo === null || crudo === '') {
      if (c.col === 'precio_web' && crudo === '') valores[c.col] = null; // vacío: no se muestra en la web
      else if (guardado !== null && Number.isFinite(guardado)) valores[c.col] = guardado;
      else valores[c.col] = c.col in origen ? origen[c.col] : (c.col === 'invitaciones_web' ? 1 : 0);
      continue;
    }
    const n = Number(crudo);
    if (!Number.isFinite(n) || n < c.min || (c.tipo === 'INTEGER' && !Number.isInteger(n))) {
      return { error: `"${c.nombre}" debe ser un número${c.tipo === 'INTEGER' ? ' entero' : ''} no menor a ${c.min}.` };
    }
    valores[c.col] = n;
  }
  if (valores.precio_web !== null && (valores.extra_invitaciones > 0) !== (valores.extra_precio > 0)) {
    return { error: 'El paquete extra necesita sus dos datos: cuántas invitaciones trae y cuánto cuesta. Pon 0 en ambos si el plan no vende paquetes extra.' };
  }
  return { valores };
}

// ---------------------------------------------------------------------------
// Lo que incluye cada plan. Solo redacción: los números van en los lugares
// marcados con mayúsculas y se toman del administrador.
// ---------------------------------------------------------------------------
const CARACTERISTICAS = {
  catalog: {
    lema: 'Rápida y accesible',
    // Los planes que se envían por mensaje piden el celular y el permiso de
    // mensajes de texto antes de pasar al pago (igual que el sitio de precios).
    sms: false,
    incluye: [
      'Este diseño del catálogo, tal como lo ves',
      'Completas los datos de tu evento',
      'INVITACIONES',
      'Mapa interactivo del lugar',
      'Seguimiento y reportes de tu invitación',
      'Compartes tu enlace tú mismo'
    ],
    noIncluye: ['Diseños nuevos con IA', 'Cambios de sección con IA', 'Envío por SMS o WhatsApp'],
    nota: 'Incluye la marca de la plataforma'
  },
  creative: {
    lema: 'Más personalización y flexibilidad con IA',
    sms: true,
    incluye: [
      'Este diseño con tus datos',
      'Personaliza colores, tipografías y detalles',
      'DISENIOS_IA',
      'CAMBIOS',
      'INVITACIONES',
      'Lista de invitados y confirmación de asistencia',
      'Envío por SMS'
    ],
    noIncluye: ['Envío por WhatsApp', 'Recordatorios automáticos'],
    nota: 'Incluye la marca de la plataforma'
  },
  premium: {
    lema: 'Máxima libertad creativa y envío avanzado',
    sms: true,
    incluye: [
      'Todo lo del plan anterior',
      'DISENIOS_IA',
      'CAMBIOS',
      'INVITACIONES',
      'Envío por SMS y WhatsApp',
      'Recordatorios automáticos',
      'Sin la marca de la plataforma'
    ],
    noIncluye: [],
    nota: ''
  },
  // Un plan dado de alta con otro código: solo lo que dicen sus datos.
  otro: { lema: '', sms: false, incluye: ['INVITACIONES', 'DISENIOS_IA', 'CAMBIOS'], noIncluye: [], nota: '' }
};

const numero = (v, siFalta) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : siFalta; };

/** El plan público a partir de una fila de plan_config; null si no se muestra en la web. */
export function planDesdeFila(fila) {
  if (!fila) return null;
  const precio = Number(fila.precio_web);
  if (!(precio > 0)) return null; // sin precio en la web: no se muestra
  const codigo = codigoDeCuenta(fila.plan_slug);
  const car = CARACTERISTICAS[codigo] || CARACTERISTICAS.otro;
  const origen = valoresDeOrigen(fila.plan_slug) || {};
  const nombreCrudo = String(fila.plan_name || fila.plan_slug).trim();
  // "Creativa" era un error de nombre en la base: el plan se muestra como "Creativo".
  const nombre = codigo === 'creative' && /^(?:plan\s+)?creativ[ao]$/i.test(nombreCrudo)
    ? nombreCrudo.replace(/creativ[ao]$/i, 'Creativo')
    : nombreCrudo;
  const plan = {
    slug: String(fila.plan_slug),
    name: nombre,
    codigo,
    price: precio,
    currency: 'USD',
    invites: Math.max(1, Math.round(numero(fila.invitaciones_web, origen.invitaciones_web ?? 1))),
    blockSize: Math.round(numero(fila.extra_invitaciones, origen.extra_invitaciones ?? 0)),
    blockPrice: numero(fila.extra_precio, origen.extra_precio ?? 0),
    aiDesigns: Math.round(numero(fila.disenos_ia, origen.disenos_ia ?? 0)),
    changes: Math.round(numero(fila.cambios_diseno, origen.cambios_diseno ?? 0)),
    sms: car.sms,
    lema: car.lema,
    badge: '',
    destacado: false,
    incluye: car.incluye.slice(),
    noIncluye: car.noIncluye.slice(),
    nota: car.nota
  };
  if (!(plan.blockSize > 0 && plan.blockPrice > 0)) { plan.blockSize = 0; plan.blockPrice = 0; }
  return plan;
}

const ordenar = (planes) => {
  // De menor a mayor precio; el más completo (el más caro) es el destacado.
  planes.sort((a, b) => a.price - b.price);
  const ultimo = planes[planes.length - 1];
  if (planes.length > 1 && ultimo) { ultimo.destacado = true; ultimo.badge = 'Más completo'; }
  return planes.map((p) => ({ ...p, ...lineasDe(p) }));
};

const planesDeOrigen = () => Object.keys(VALORES_DE_ORIGEN)
  .map((codigo) => planDesdeFila({ plan_slug: codigo, plan_name: NOMBRE_DE_ORIGEN[codigo], ...VALORES_DE_ORIGEN[codigo] }))
  .filter(Boolean);

/**
 * Los planes que se muestran en la web: los activos del administrador que
 * tienen precio en la web, de menor a mayor precio. Si ninguno lo tiene, se
 * muestran los de origen para que la página nunca quede sin planes.
 */
export function planesPublicos(db) {
  let filas = [];
  try {
    try { filas = db.prepare('SELECT * FROM plan_config WHERE is_active = 1 ORDER BY rowid').all(); }
    catch { filas = db.prepare('SELECT * FROM plan_config ORDER BY rowid').all(); }
  } catch { filas = []; }
  const planes = filas.map(planDesdeFila).filter(Boolean);
  return ordenar(planes.length ? planes : planesDeOrigen());
}

export const dinero = (n) => `$${Number.isInteger(n) ? n : Number(n).toFixed(2)} USD`;
/** El nombre del plan como título de su tarjeta: "Plan Catálogo", "Plan Premium". */
export const tituloDePlan = (plan) => (/^plan\b/i.test(plan.name) ? plan.name : `Plan ${plan.name}`);

/** Las líneas de un plan con sus números: "100 invitaciones (una por familia o pareja)". */
export function lineasDe(plan) {
  const extra = plan.blockSize > 0 && plan.blockPrice > 0 ? ` (+${dinero(plan.blockPrice)} por cada ${plan.blockSize} más)` : '';
  const reemplazo = {
    INVITACIONES: `${plan.invites} invitaciones (una por familia o pareja)${extra}`,
    DISENIOS_IA: plan.aiDesigns > 0 ? `${plan.aiDesigns} ${plan.aiDesigns === 1 ? 'diseño nuevo' : 'diseños nuevos'} con IA` : '',
    CAMBIOS: plan.changes > 0 ? `${plan.changes} cambios por diseño` : ''
  };
  return {
    incluye: plan.incluye.map((l) => reemplazo[l] ?? l).filter(Boolean),
    noIncluye: plan.noIncluye,
    nota: plan.nota
  };
}

/** "Desde $30 USD": el precio más bajo de los planes que se muestran. */
/** El precio más bajo de los planes que se muestran ("$30 USD"); '' si ninguno tiene precio. */
export const precioDesde = (planes) => {
  const precios = (Array.isArray(planes) ? planes : []).map((p) => Number(p && p.price)).filter((n) => Number.isFinite(n) && n >= 0);
  return precios.length ? dinero(Math.min(...precios)) : '';
};
/** El primer plan (el más barato) con el que se puede crear un diseño nuevo con IA. */
export const planDeIA = (planes) => planes.find((p) => p.aiDesigns > 0) || null;
/** Los planes que activan la confirmación de asistencia (también por herencia de "Todo lo del plan anterior"). */
export const planesConConfirmacion = (planes = []) => {
  const trae = (p) => (p.incluye || []).some((l) => /confirmaci[oó]n de asistencia/i.test(l));
  return planes.filter((p, i) => trae(p) || ((p.incluye || []).some((l) => /^todo lo del plan anterior/i.test(l)) && planes.slice(0, i).some(trae)));
};
/** "Plan Creativo o Premium": los planes que activan una función, para una nota breve. */
export const planesConNota = (planes = []) => {
  const t = planes.map((p) => (p && p.name ? tituloDePlan(p) : '')).filter(Boolean);
  if (t.length === 2) return `${t[0]} o ${t[1].replace(/^Plan\s+/i, '')}`;
  return t.join(' o ');
};
export const planDeClave = (planes, clave) => planes.find((p) => p.codigo === clave) || null;
/** Lo que cuesta un plan con n invitaciones: los paquetes extra se cobran por paquete completo. */
export const totalDe = (plan, invites) => {
  const bloques = plan.blockSize > 0 ? Math.max(0, Math.ceil((invites - plan.invites) / plan.blockSize)) : 0;
  return plan.price + bloques * plan.blockPrice;
};
/** Las invitaciones de un plan redondeadas a paquetes completos. */
export const invitacionesDe = (plan, n) => (plan.blockSize > 0
  ? plan.invites + Math.ceil(Math.max(0, n - plan.invites) / plan.blockSize) * plan.blockSize
  : plan.invites);

export const enlaceCalculadora = (idioma = 'es') => `${SITIO_PRECIOS}/${idioma === 'en' ? 'en-us/#calculator' : 'es-us/#calculadora'}`;
/** A dónde lleva el botón de comprar: al pago del plan con su número de invitaciones. Sin código de pago, a la calculadora del sitio de precios. */
export function enlaceDePago(plan, invites = plan.invites, telefono = '', idioma = 'es', designId = '') {
  if (!plan.codigo) return enlaceCalculadora(idioma);
  const url = new URL(`${CHECKOUT}${encodeURIComponent(plan.codigo)}`);
  url.searchParams.set('invites', String(invites));
  if (designId) url.searchParams.set('design', designId);
  if (plan.sms && telefono) {
    url.searchParams.set('sms_opt_in', 'true');
    url.searchParams.set('sms_phone', telefono);
  }
  return url.toString();
}
/** Donde la cuenta dice el precio real de un plan: se le agrega el plan y las invitaciones. */
export const COTIZACION_BASE = `${API_CUENTA}/plans/quote?plan_slug=`;
/** Donde la cuenta dice el precio real de un plan con n invitaciones (lo consulta el aviso de mensajes de texto antes de pagar). */
export const enlaceCotizacion = (plan, invites) => `${API_CUENTA}/plans/quote?plan_slug=${encodeURIComponent(plan.codigo)}&total_invites=${invites}`;

export const NOTA_MONEDA = 'Precios en dólares estadounidenses (USD). Al pagar, es posible que veas el total en tu moneda local con el tipo de cambio aplicado, o que tu banco haga la conversión. El tipo de cambio y las posibles comisiones dependen del método de pago, tu banco y tu tarjeta.';
