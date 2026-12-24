/**
 * ============================================================================
 * MARCA — lo común a todas las páginas públicas del catálogo
 * ============================================================================
 * Encabezado, pie, aviso de cookies, ventana de mensajes de texto (SMS), barra
 * fija del celular y medición.
 *
 * Se agrega al ENTREGAR cada página, no dentro del HTML que se guarda: así la
 * página española no cambia cuando cambia el marco, su huella sigue igual y
 * las traducciones al inglés ya guardadas no se invalidan. Cada página deja
 * sus marcas y conChrome() las llena con el idioma que se pidió:
 *
 *   <!--im:chrome:head--><!--/im:chrome:head-->              (estilos)
 *   <!--im:chrome:encabezado--><!--/im:chrome:encabezado-->  (encabezado)
 *   <!--im:chrome:pie--><!--/im:chrome:pie-->                (pie)
 *   <!--im:chrome:cuerpo--><!--/im:chrome:cuerpo-->          (cookies, SMS, barra, guion)
 *
 * Medición con consentimiento (igual que el sitio de precios): Google Analytics
 * y Clarity SOLO se cargan después de "Aceptar". Antes no se carga nada.
 * ============================================================================
 */
import { statSync } from 'fs';
import { createHash } from 'crypto';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

/** La preferencia de idioma del generador (la misma que i18n.tsx). */
export const CLAVE_IDIOMA = 'im_lang';

export const GA4_ID = 'G-RWPQEFQ878';
export const CLARITY_ID = 'z5inbiskc8';

export const MARCA = {
  nombre: 'Invitaciones Modernas',
  telefono: '+1 623 208 6099',
  telefonoHref: 'tel:+16232086099',
  whatsapp: 'https://wa.me/16232086099',
  blog: 'https://blog.invitacionesmodernas.com/',
  legal: {
    es: {
      privacidad: 'https://digital.invitacionesmodernas.com/es-us/privacidad/',
      terminos: 'https://digital.invitacionesmodernas.com/es-us/terminos/'
    },
    en: {
      privacidad: 'https://digital.invitacionesmodernas.com/en-us/privacy/',
      terminos: 'https://digital.invitacionesmodernas.com/en-us/terms/'
    }
  }
};

/** Nombre de los planes en inglés (el administrador los guarda en español). */
export const NOMBRE_PLAN_EN = { catalog: 'Catalog plan', creative: 'Creative plan', premium: 'Premium plan' };

// Sitio de precios, en su idioma correspondiente (las anclas cambian de nombre).
export const SITIO_PRECIOS = {
  es: {
    inicio: 'https://digital.invitacionesmodernas.com/es-us/',
    precios: 'https://digital.invitacionesmodernas.com/es-us/#precios',
    como: 'https://digital.invitacionesmodernas.com/es-us/#como-funciona'
  },
  en: {
    inicio: 'https://digital.invitacionesmodernas.com/en-us/',
    precios: 'https://digital.invitacionesmodernas.com/en-us/#pricing',
    como: 'https://digital.invitacionesmodernas.com/en-us/#how-it-works'
  }
};

// Tipos de evento en inglés. La clave es la carpeta del catálogo ("xv-anos").
export const EVENTOS_EN = {
  boda: 'Wedding',
  'xv-anos': 'Quinceañera',
  cumpleanos: 'Birthday',
  'baby-shower': 'Baby Shower',
  bautizo: 'Baptism',
  graduacion: 'Graduation',
  comunion: 'First Communion',
  confirmacion: 'Confirmation'
};
/**
 * La carpeta del catálogo en inglés ("xv-anos" → "quinceanera"). Sin
 * prototipo: la carpeta llega de la dirección que se pide y una desconocida
 * debe dar undefined, no algo heredado ("constructor").
 */
export const CARPETA_EN = Object.assign(Object.create(null), {
  boda: 'wedding',
  'xv-anos': 'quinceanera',
  cumpleanos: 'birthday',
  'baby-shower': 'baby-shower',
  bautizo: 'baptism',
  graduacion: 'graduation',
  comunion: 'first-communion',
  confirmacion: 'confirmation'
});
/** A la inversa: la carpeta en español a partir de la de inglés ("quinceanera" → "xv-anos"). */
export const CARPETA_ES = Object.assign(Object.create(null), Object.fromEntries(Object.entries(CARPETA_EN).map(([es, en]) => [en, es])));

// El logo se sirve con caché larga: la dirección cambia cuando cambia el archivo.
let versionLogo = '';
try { versionLogo = `?v=${Math.floor(statSync(join(__dirname, 'brand', 'logo-invitaciones-modernas-rosa.png')).mtimeMs / 1000)}`; } catch { /* sin logo: sin versión */ }
export const LOGO_URL = `/brand/logo-invitaciones-modernas-rosa.png${versionLogo}`;

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const TEXTO = {
  es: {
    nav: { catalogo: 'Catálogo', precios: 'Precios', como: 'Cómo funciona', idioma: 'Idioma', principal: 'Navegación principal', mis: 'Mis invitaciones', wa: 'WhatsApp' },
    sinTraduccion: 'Esta página todavía no está disponible en inglés: se muestra en español.',
    pie: {
      marca: 'Invitaciones digitales para quinceañeras, bodas y toda clase de celebraciones: personalizas el diseño, compartes el enlace y tus invitados confirman desde el celular.',
      catalogo: 'Catálogo', ayuda: 'Te ayudamos', legal: 'Legal', blog: 'Blog',
      privacidad: 'Aviso de privacidad', terminos: 'Términos de uso', cookies: 'Configuración de cookies',
      derechos: 'Todos los derechos reservados.', actualizado: 'Última actualización'
    },
    cookies: { titulo: 'Aviso de cookies', texto: 'Usamos cookies de análisis para entender cómo se usa el sitio y mejorarlo. Tú decides si las aceptas.', rechazar: 'Rechazar', aceptar: 'Aceptar' },
    sms: {
      titulo: 'Antes de pagar: tus mensajes de texto',
      plan: 'Plan {plan} · {n} invitaciones · {total}',
      cantidad: '¿Cuántas invitaciones necesitas?',
      incluidas: '{n} invitaciones (incluidas)',
      extra: '{n} invitaciones (+{precio} USD)',
      numero: 'Tu número de celular',
      placeholder: '+1 623 000 0000',
      consentimiento: 'Acepto recibir mensajes de texto de Invitaciones Modernas sobre mi invitación, recordatorios y el estado de entrega. La frecuencia varía según mi evento. Pueden aplicar tarifas de mensajes y datos. Responde STOP para cancelar o HELP para recibir ayuda. Consulta el {privacidad} y los {terminos}.',
      privacidad: 'aviso de privacidad',
      terminos: 'términos de uso',
      cancelar: 'Cancelar',
      aceptar: 'Aceptar y continuar al pago',
      errTelefono: 'Escribe un número de celular válido, con al menos 10 dígitos.',
      errConsent: 'Para continuar con este plan necesitamos tu permiso para los mensajes de texto.',
      cerrar: 'Cerrar'
    },
    barra: { desde: 'Desde {precio}', verPlanes: 'Ver planes' }
  },
  en: {
    nav: { catalogo: 'Catalog', precios: 'Pricing', como: 'How it works', idioma: 'Language', principal: 'Main navigation', mis: 'My invitations', wa: 'WhatsApp' },
    sinTraduccion: 'This page is not available in English yet, so it is shown in Spanish.',
    pie: {
      marca: 'Digital invitations for quinceañeras, weddings and every kind of celebration: you customize the design, share the link and your guests RSVP from their phone.',
      catalogo: 'Catalog', ayuda: 'We can help', legal: 'Legal', blog: 'Blog',
      privacidad: 'Privacy policy', terminos: 'Terms of use', cookies: 'Cookie settings',
      derechos: 'All rights reserved.', actualizado: 'Last updated'
    },
    cookies: { titulo: 'Cookie notice', texto: 'We use analytics cookies to understand how the site is used and improve it. You choose whether to accept them.', rechazar: 'Reject', aceptar: 'Accept' },
    sms: {
      titulo: 'Before you pay: your text messages',
      plan: '{plan} · {n} invitations · {total}',
      cantidad: 'How many invitations do you need?',
      incluidas: '{n} invitations (included)',
      extra: '{n} invitations (+{precio} USD)',
      numero: 'Your cell number',
      placeholder: '+1 623 000 0000',
      consentimiento: 'I agree to receive text messages from Invitaciones Modernas about my invitation, reminders and delivery status. Message frequency varies by event. Message and data rates may apply. Reply STOP to cancel or HELP for help. See the {privacidad} and the {terminos}.',
      privacidad: 'privacy policy',
      terminos: 'terms of use',
      cancelar: 'Cancel',
      aceptar: 'Accept and continue to payment',
      errTelefono: 'Enter a valid cell number with at least 10 digits.',
      errConsent: 'To continue with this plan, we need your permission to send text messages.',
      cerrar: 'Close'
    },
    barra: { desde: 'From {precio}', verPlanes: 'View plans' }
  }
};
/** Textos para el navegador (los usa el guion del marco). */
export const TEXTO_CHROME = TEXTO;

const MESES_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MESES_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** "13 de diciembre de 2026" / "December 13, 2026"; vacío si la fecha no sirve. */
export function fechaHumana(valor, lang = 'es') {
  const m = String(valor || '').match(/(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  return lang === 'en'
    ? `${MESES_EN[parseInt(m[2], 10) - 1]} ${parseInt(m[3], 10)}, ${m[1]}`
    : `${parseInt(m[3], 10)} de ${MESES_ES[parseInt(m[2], 10) - 1]} de ${m[1]}`;
}

// ---------------------------------------------------------------------------
// Estilos del marco. Usan las variables de product-page.css (la llevan todas
// las páginas del catálogo).
// ---------------------------------------------------------------------------
// Los tipos de letra se piden desde el arranque, sin esperar a que el navegador
// lea la hoja de estilos: así suelen llegar antes de la primera pintada y la
// página no tiene que acomodarse otra vez cuando aparecen. Van con crossorigin
// porque así las pide siempre la regla @font-face (pedidas de otra forma se
// descargarían dos veces). Deben ser los mismos archivos de los @font-face de
// product-page.css; la prueba _test-paginas-publicas lo comprueba.
export const PRELOAD_FUENTES = ['/fonts/inter-latin-var.woff2', '/fonts/playfair-display-latin-var.woff2']
  .map((ruta) => `<link rel="preload" href="${ruta}" as="font" type="font/woff2" crossorigin>`).join('\n');

export const cssChrome = String.raw`
/* Encabezado del sitio. Fondo blanco sólido: antes era blanco casi transparente
   con un desenfoque de lo que pasa por debajo, y ese desenfoque obliga al
   navegador a repetir el cálculo en cada cuadro del scroll (se nota en los
   teléfonos lentos). Sin él se ve igual. */
.im-hd{position:sticky;top:0;z-index:40;background:#fff;border-bottom:1px solid var(--line)}
.im-hd__row{display:flex;align-items:center;flex-wrap:wrap;gap:0 18px;min-height:58px;padding-top:4px;padding-bottom:4px}
.im-hd__logo{display:inline-flex;align-items:center;flex:1 1 auto;min-width:0;min-height:44px}
.im-hd__logo img{width:auto;height:32px;max-width:56vw}
.im-hd__aux{display:flex;align-items:center;gap:6px 8px;margin-left:auto}
.im-hd__lang{display:inline-flex;border:1px solid var(--accent);border-radius:999px;overflow:hidden}
.im-hd__lang a{display:inline-flex;align-items:center;min-height:34px;padding:2px 12px;font-size:.85rem;font-weight:600;letter-spacing:.04em;text-decoration:none;color:var(--accent)}
.im-hd__lang a:hover{background:rgba(161,87,106,.12)}
.im-hd__lang a[aria-current="page"]{background:var(--accent);color:#fff}
.im-hd__mis{display:none;align-items:center;min-height:34px;font-size:.85rem;font-weight:600;white-space:nowrap}
.im-hd__mis:not([hidden]){display:inline-flex}
/* En el celular los cuatro enlaces van en una sola línea, repartidos a lo ancho. */
.im-hd__nav{display:flex;align-items:center;flex-wrap:wrap;justify-content:space-between;gap:0 8px;order:3;flex-basis:100%;margin:0 0 -4px}
.im-hd__nav a,.im-hd__nav .im-hd__wa{display:inline-flex;align-items:center;min-height:44px;padding:0 4px;margin-left:-4px;color:var(--ink-soft);text-decoration:none;font-size:.95rem}
.im-hd__nav a:hover,.im-hd__nav a[aria-current="page"]{color:var(--accent)}
/* Verde de WhatsApp lo bastante oscuro para leerse bien sobre blanco (5.4:1). */
.im-hd__wa{color:#187a43!important}
@media(max-width:359px){.im-hd__nav{gap:0 4px}.im-hd__nav a,.im-hd__nav .im-hd__wa{font-size:.86rem}}
.im-hd__aviso{background:#fff4e0;color:#6b4600;font-size:.9rem;line-height:1.45;padding:8px 20px;border-top:1px solid #f1dcb4;text-align:center}
@media(min-width:880px){
  .im-hd__logo{flex:0 0 auto}
  .im-hd__logo img{height:38px}
  .im-hd__nav{order:0;flex:1 1 auto;flex-basis:auto;justify-content:center;gap:0 24px;margin:0}
  .im-hd__nav a,.im-hd__nav .im-hd__wa{margin-left:0;padding:0}
}
/* Pie del sitio */
.im-ft{background:#2D2D2D;color:rgba(255,255,255,.78);padding:44px 0 24px;font-size:.92rem;line-height:1.6}
.im-ft a{color:rgba(255,255,255,.85);text-decoration:none}
.im-ft a:hover{color:#fff;text-decoration:underline}
.im-ft__grid{display:grid;gap:28px;grid-template-columns:1fr}
.im-ft__marca img{width:150px;height:auto;margin-bottom:14px}
.im-ft__marca p{margin:0 0 10px;max-width:34ch}
.im-ft__titulo{font-family:var(--text);font-size:.78rem;letter-spacing:.1em;text-transform:uppercase;color:#fff;margin:0 0 12px;font-weight:600}
.im-ft ul{list-style:none;margin:0;padding:0}
.im-ft li{margin-bottom:6px}
.im-ft li a,.im-ft li button{display:inline-flex;align-items:center;min-height:32px}
.im-ft button{background:none;border:0;padding:0;color:inherit;font:inherit;cursor:pointer;text-decoration:underline;text-underline-offset:3px}
.im-ft__contacto{display:flex;flex-wrap:wrap;gap:2px 16px;margin:0}
.im-ft__legal{border-top:1px solid rgba(255,255,255,.16);margin-top:28px;padding-top:16px;display:flex;flex-wrap:wrap;gap:4px 20px;justify-content:space-between;font-size:.85rem;color:rgba(255,255,255,.62)}
.im-ft__legal p{margin:0}
@media(min-width:760px){.im-ft__grid{grid-template-columns:1.5fr 1fr 1fr 1fr}}
/* Aviso de cookies */
.im-ck{position:fixed;left:0;right:0;bottom:0;z-index:60;background:#fff;border-top:1px solid var(--line);box-shadow:0 -10px 30px rgba(45,45,45,.12);padding:12px 20px}
.im-ck[hidden]{display:none}
.im-ck__row{max-width:var(--wrap);margin:0 auto;display:flex;flex-wrap:wrap;align-items:center;gap:8px 20px}
.im-ck p{margin:0;flex:1 1 300px;font-size:.92rem;line-height:1.5;color:var(--ink)}
.im-ck__botones{display:flex;gap:10px;margin-left:auto}
.im-ck__botones .btn{min-height:44px;padding:8px 22px;font-size:.95rem}
html.im-ck-si body{padding-bottom:70px}
@media(max-width:700px){.im-ck{padding:8px 12px}.im-ck__row{gap:6px 10px}.im-ck p{flex-basis:100%;font-size:.82rem;line-height:1.35}.im-ck__botones{width:100%;gap:8px;margin-left:0}.im-ck__botones .btn{flex:1;min-height:40px;padding:6px 12px;font-size:.88rem}html.im-ck-si body{padding-bottom:104px}}
/* Ventana de mensajes de texto (antes de pagar un plan con SMS) */
.im-sms{position:fixed;inset:0;z-index:70;display:grid;place-items:center;padding:20px;background:rgba(45,45,45,.55)}
.im-sms[hidden]{display:none}
.im-sms__panel{position:relative;background:#fff;border-radius:var(--radius);width:100%;max-width:470px;max-height:calc(100vh - 40px);overflow:auto;padding:28px 24px;box-shadow:0 30px 70px rgba(0,0,0,.3)}
.im-sms h2{font-size:1.4rem;padding-right:36px}
.im-sms__plan{font-weight:500;color:var(--ink);margin-bottom:18px}
.im-sms label{display:block;font-weight:500;font-size:.95rem;margin:14px 0 6px;color:var(--ink)}
.im-sms input[type=tel],.im-sms select{width:100%;font:inherit;padding:12px 14px;border:1px solid #cbb9ad;border-radius:12px;min-height:48px;background:#fff;color:var(--ink)}
.im-sms__cantidad{display:none}
.im-sms__cantidad[data-im-si]{display:block}
.im-sms label.im-sms__check{display:grid;grid-template-columns:22px 1fr;gap:10px;font-weight:400!important;font-size:.9rem!important;line-height:1.55;margin:16px 0 0!important;color:var(--ink-soft)}
.im-sms__check input{width:20px;height:20px;margin:3px 0 0}
.im-sms__error{color:#b3261e;font-size:.92rem;margin:12px 0 0}
.im-sms__error[hidden]{display:none}
.im-sms__total{margin:16px 0 0;font-size:1.05rem;color:var(--ink)}
.im-sms__total strong{font-weight:600}
.im-sms__acciones{display:flex;flex-wrap:wrap;gap:10px;margin-top:20px}
.im-sms__acciones .btn{flex:1 1 180px;min-height:48px;padding:12px 16px;font-size:.95rem}
.im-sms__cerrar{position:absolute;top:12px;right:12px;width:40px;height:40px;border:0;border-radius:50%;background:var(--bg-alt);color:var(--ink);font-size:1.25rem;line-height:1;cursor:pointer}
/* Barra fija del celular */
.im-sticky{display:none}
@media(max-width:879px){
  .im-sticky{position:fixed;left:0;right:0;bottom:0;z-index:50;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 16px;padding-bottom:max(10px,env(safe-area-inset-bottom));background:#fff;border-top:1px solid var(--line);box-shadow:0 -8px 24px rgba(45,45,45,.12);transform:translateY(110%);visibility:hidden;transition:transform .2s ease,visibility .2s ease}
  .im-sticky[data-im-si]{transform:none;visibility:visible}
  .im-sticky span{font-weight:600;color:var(--ink);font-size:.98rem}
  .im-sticky .btn{min-height:44px;padding:8px 18px;font-size:.95rem}
  html.im-con-barra body{padding-bottom:62px}
  html.im-ck-si body{padding-bottom:104px}
  html.im-ck-si.im-con-barra .im-sticky{display:none}
}`;

// ---------------------------------------------------------------------------
// Guion del marco: consentimiento, medición, SMS, demo, barra fija.
// ES5 a propósito: corre aunque el navegador sea viejo.
// ---------------------------------------------------------------------------
const guionContenido = () => String.raw`(function () {
  'use strict';
  var doc = document, win = window;
  var T = ${JSON.stringify({ es: TEXTO.es, en: TEXTO.en })};
  var GA4 = ${JSON.stringify(GA4_ID)}, CLARITY = ${JSON.stringify(CLARITY_ID)}, K_IDIOMA = ${JSON.stringify(CLAVE_IDIOMA)};
  var raiz = doc.documentElement;
  var lang = raiz.getAttribute('data-im-chrome-lang') || raiz.lang || 'es';
  var t = T[/^en/.test(lang) ? 'en' : 'es'];
  var idiomaPagina = /^en/.test(raiz.lang || 'es') ? 'EN' : 'ES';
  var datos = null;
  try { var d = doc.getElementById('im-datos'); datos = d ? JSON.parse(d.textContent) : null; } catch (e) { datos = null; }
  var pagina = (doc.body && doc.body.getAttribute('data-im-pagina')) || '';
  var etapa = pagina === 'listado' ? 'discovery' : (pagina === 'producto' ? 'consideration' : 'informational');

  // ---- Medición: nada se carga sin consentimiento -----------------------
  var K = 'im_consent', cola = [], cargado = false;
  function gtag() { win.dataLayer.push(arguments); }
  function volcar() { var l = cola; cola = []; for (var i = 0; i < l.length; i++) gtag.apply(null, l[i]); }
  function im() { cola.push([].slice.call(arguments)); if (cargado) volcar(); }
  function cargar() {
    if (cargado) return;
    cargado = true;
    win.dataLayer = win.dataLayer || [];
    win.gtag = gtag;
    gtag('js', new Date());
    gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied' });
    gtag('consent', 'update', { analytics_storage: 'granted' });
    gtag('config', GA4, { send_page_view: false });
    var s = doc.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA4;
    doc.head.appendChild(s);
    (function (c, l, a, r, i, x, y) { c[a] = c[a] || function () { (c[a].q = c[a].q || []).push(arguments); }; x = l.createElement(r); x.async = 1; x.src = 'https://www.clarity.ms/tag/' + i; y = l.getElementsByTagName(r)[0]; y.parentNode.insertBefore(x, y); })(win, doc, 'clarity', 'script', CLARITY);
    volcar();
  }
  function guardar(v) {
    try { localStorage.setItem(K, v); } catch (e) { /* sin almacenamiento */ }
    var partes = location.hostname.split('.');
    var dominio = (!/^[0-9.]+$/.test(location.hostname) && partes.length > 1 && location.hostname !== 'localhost') ? '; Domain=.' + partes.slice(-2).join('.') : '';
    doc.cookie = K + '=' + v + dominio + '; Path=/; SameSite=Lax; Secure; Max-Age=' + (v ? 15552000 : 0);
  }
  function leer() {
    var v = null;
    try { v = localStorage.getItem(K); } catch (e) { /* sin almacenamiento */ }
    if (v !== 'granted' && v !== 'denied') {
      var m = doc.cookie.match(/(?:^|; )im_consent=(granted|denied)/);
      v = m ? m[1] : null;
    }
    // Quien pide no ser rastreado desde el navegador (GPC) queda como rechazado.
    if (v === null && win.navigator && win.navigator.globalPrivacyControl === true) v = 'denied';
    return v;
  }
  var barra = doc.querySelector('[data-im-cookie]');
  var estado = leer();
  function pintar() {
    var abierto = estado === null;
    if (barra) barra.hidden = !abierto;
    raiz.classList.toggle('im-ck-si', abierto);
    if (estado === 'granted') cargar();
  }
  pintar();
  if (estado === 'granted') {
    im('event', 'page_view', { page_location: location.href, page_title: doc.title, page_language: idiomaPagina });
    if (datos && pagina === 'producto') {
      im('event', 'view_item', { currency: 'USD', value: datos.precio, items: [{ item_id: datos.id, item_name: datos.nombre, item_brand: 'Invitaciones Modernas', item_category: datos.evento, price: datos.precio, quantity: 1 }] });
    } else if (datos && pagina === 'listado' && datos.lista && datos.lista.length) {
      im('event', 'view_item_list', { item_list_id: datos.lista_id, item_list_name: datos.lista_nombre, items: datos.lista });
    }
  }

  // ---- Botones del aviso de cookies --------------------------------------
  doc.addEventListener('click', function (ev) {
    var b = ev.target.closest ? ev.target.closest('[data-im-consent]') : null;
    if (!b) return;
    var a = b.getAttribute('data-im-consent');
    if (a === 'abrir') { estado = null; pintar(); return; }
    estado = a;
    guardar(a);
    pintar();
  });

  // ---- Clics medidos (botones y enlaces con data-im-cta) -----------------
  function enlace(target) { return target && target.closest ? target.closest('[data-im-cta]') : null; }
  function medirCta(a) {
    var cta = a.getAttribute('data-im-cta');
    if (!cta) return;
    if (cta === 'demo_fullscreen') im('event', 'demo_open', { demo_location: 'fullscreen' });
    var href = a.getAttribute('href') || '';
    var fuera = /^https?:/i.test(href) && a.hostname !== location.hostname;
    im('event', 'cta_click', { cta: cta, cta_location: a.getAttribute('data-im-loc') || '', page_language: idiomaPagina, intent_stage: etapa, outbound: fuera ? 'true' : 'false' });
  }
  function checkout(codigo, n, telefono) {
    var plan = datos && datos.planes ? datos.planes[codigo] : null;
    if (!plan) return;
    var total = totalDe(plan, n);
    im('event', 'plan_select', { plan: codigo });
    im('event', 'begin_checkout', { currency: 'USD', value: total, items: [{ item_id: codigo, item_name: plan.nombre, price: total, quantity: 1 }] });
  }
  function totalDe(plan, n) {
    var extra = plan.bloque > 0 && n > plan.invita ? Math.ceil((n - plan.invita) / plan.bloque) * plan.bloquePrecio : 0;
    return plan.precio + extra;
  }
  doc.addEventListener('click', function (ev) {
    var a = enlace(ev.target);
    if (!a) return;
    medirCta(a);
    var codigo = a.getAttribute('data-im-checkout');
    if (codigo) { var p = datos && datos.planes ? datos.planes[codigo] : null; if (p) checkout(codigo, p.invita); }
  });
  if (datos && pagina === 'listado' && datos.lista && datos.lista.length) {
    doc.querySelectorAll('[data-im-tarjeta]').forEach(function (el) {
      el.addEventListener('click', function () {
        var i = parseInt(el.getAttribute('data-im-tarjeta'), 10);
        var item = datos.lista[i];
        if (!item) return;
        im('event', 'select_item', { item_list_id: datos.lista_id, item_list_name: datos.lista_nombre, index: i + 1, items: [item] });
      });
    });
  }
  doc.addEventListener('toggle', function (ev) {
    var det = ev.target;
    if (det && det.matches && det.matches('details[data-im-faq]') && det.open) {
      im('event', 'faq_open', { faq_question: (det.getAttribute('data-im-faq') || '').slice(0, 100) });
    }
  }, true);

  // ---- Demo en vivo: se carga al tocar el teléfono ----------------------
  var telefono = doc.querySelector('[data-im-demo-marco]');
  doc.querySelectorAll('[data-im-demo]').forEach(function (a) {
    a.addEventListener('click', function (ev) {
      im('event', 'demo_open', { demo_location: a.getAttribute('data-im-loc') || 'hero' });
      if (!telefono) return; // sin marco: abre en pestaña nueva
      ev.preventDefault();
      if (!telefono.querySelector('iframe')) {
        var f = doc.createElement('iframe');
        f.src = a.getAttribute('data-im-src') || a.href;
        f.title = a.getAttribute('data-im-titulo') || 'Invitación';
        f.loading = 'lazy';
        f.setAttribute('allow', 'fullscreen');
        telefono.innerHTML = '';
        telefono.appendChild(f);
      }
      telefono.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  });

  // ---- Preguntas frecuentes y plegables: cerrados en el celular ---------
  try {
    if (win.matchMedia && win.matchMedia('(max-width: 879px)').matches) {
      doc.querySelectorAll('details[data-im-plegable]').forEach(function (d) { d.open = false; });
    }
  } catch (e) { /* sin matchMedia: se quedan como están */ }

  // ---- Barra fija del celular -------------------------------------------
  var fija = doc.querySelector('[data-im-sticky]');
  if (fija && datos && doc.getElementById('planes')) {
    raiz.classList.add('im-con-barra');
    fija.querySelector('[data-im-sticky-precio]').textContent = t.barra.desde.replace('{precio}', datos.desde);
    try {
      var hero = doc.querySelector('[data-im-hero]') || doc.querySelector('main');
      var planes = doc.getElementById('planes');
      if (hero && win.IntersectionObserver) {
        // Aparece cuando el héroe y los planes ya salieron de la pantalla.
        var verHero = false, verPlanes = !planes;
        var pintarBarra = function () { if (verHero || verPlanes) fija.removeAttribute('data-im-si'); else fija.setAttribute('data-im-si', ''); };
        var io = new IntersectionObserver(function (entradas) {
          entradas.forEach(function (en) { if (en.target === hero) verHero = en.isIntersecting; else verPlanes = en.isIntersecting; });
          pintarBarra();
        }, { threshold: 0.05 });
        io.observe(hero);
        if (planes) io.observe(planes);
      }
    } catch (e) { /* sin observador: la barra no se muestra */ }
  }

  // ---- Mensajes de texto: permiso y número antes de pagar --------------
  var dlg = doc.querySelector('[data-im-sms-dialog]');
  var fldTel = dlg ? dlg.querySelector('[data-im-sms-tel]') : null;
  var fldOk = dlg ? dlg.querySelector('[data-im-sms-ok]') : null;
  var fldNum = dlg ? dlg.querySelector('[data-im-sms-num]') : null;
  var txtError = dlg ? dlg.querySelector('[data-im-sms-error]') : null;
  var txtPlan = dlg ? dlg.querySelector('[data-im-sms-plan]') : null;
  var cajaCantidad = dlg ? dlg.querySelector('[data-im-sms-cantidad]') : null;
  var pendiente = null, devolverFoco = null;
  var dinero = function (n) { return '$' + (Math.round(n * 100) / 100) + ' USD'; };
  var nombreDe = function (plan) { return (/^en/.test(lang) ? (plan.nombreEn || plan.nombre) : plan.nombre); };
  var textoPlan = function (plan, n, total) {
    return t.sms.plan.replace('{plan}', nombreDe(plan).replace(/^Plan /, '')).replace('{n}', n).replace('{total}', total);
  };
  function pintarSms() {
    if (!pendiente) return;
    var n = parseInt(fldNum.value, 10) || pendiente.plan.invita;
    var total = dinero(totalDe(pendiente.plan, n));
    if (txtPlan) txtPlan.textContent = textoPlan(pendiente.plan, n, total);
    pendiente.n = n;
    pendiente.total = totalDe(pendiente.plan, n);
    // El total real lo confirma la cuenta (la misma cotización de la calculadora).
    if (win.fetch && datos && datos.cotizacion) {
      fetch(datos.cotizacion + encodeURIComponent(pendiente.codigo) + '&total_invites=' + n)
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          if (!j || !j.data || !pendiente || typeof j.data.total_price_cents !== 'number') return;
          var real = dinero(j.data.total_price_cents / 100);
          pendiente.total = j.data.total_price_cents / 100;
          if (txtPlan) txtPlan.textContent = textoPlan(pendiente.plan, j.data.total_invites || n, real);
        })
        .catch(function () { /* sin respuesta: se muestra el cálculo del administrador */ });
    }
  }
  function cerrarSms() {
    if (!dlg) return;
    dlg.hidden = true;
    pendiente = null;
    if (devolverFoco && devolverFoco.focus) devolverFoco.focus();
  }
  function abrirSms(a, codigo) {
    var plan = datos && datos.planes ? datos.planes[codigo] : null;
    if (!dlg || !plan) { win.location.href = a.href; return; } // sin datos: a la calculadora de precios
    pendiente = { plan: plan, codigo: codigo, n: plan.invita, total: plan.precio };
    devolverFoco = a;
    if (fldTel) fldTel.value = '';
    if (fldOk) fldOk.checked = false;
    if (txtError) { txtError.textContent = ''; txtError.hidden = true; }
    // Invitaciones: las que incluye el plan y, si vende paquetes extra, los siguientes.
    if (fldNum) {
      fldNum.innerHTML = '';
      var opciones = Math.max(1, plan.bloque > 0 ? 21 : 1);
      for (var k = 0; k < opciones; k++) {
        var n = plan.invita + k * plan.bloque;
        var op = doc.createElement('option');
        op.value = n;
        op.textContent = k === 0 ? t.sms.incluidas.replace('{n}', n) : t.sms.extra.replace('{n}', n).replace('{precio}', k * plan.bloquePrecio);
        fldNum.appendChild(op);
      }
    }
    if (cajaCantidad) { if (plan.bloque > 0) cajaCantidad.setAttribute('data-im-si', ''); else cajaCantidad.removeAttribute('data-im-si'); }
    dlg.hidden = false;
    pintarSms();
    if (fldTel) fldTel.focus();
  }
  doc.addEventListener('click', function (ev) {
    var a = ev.target.closest ? ev.target.closest('a[data-im-sms]') : null;
    if (a) { ev.preventDefault(); abrirSms(a, a.getAttribute('data-im-sms')); return; }
    if (ev.target.closest && ev.target.closest('[data-im-sms-cerrar]')) cerrarSms();
    else if (dlg && !dlg.hidden && ev.target === dlg) cerrarSms();
  });
  if (dlg) {
    dlg.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (!pendiente) return;
      var digitos = (fldTel && fldTel.value || '').replace(/[^0-9+]/g, '');
      var problema = '';
      if (digitos.replace(/\D/g, '').length < 10) problema = t.sms.errTelefono;
      else if (fldOk && !fldOk.checked) problema = t.sms.errConsent;
      if (problema) {
        if (txtError) { txtError.textContent = problema; txtError.hidden = false; }
        if (digitos.replace(/\D/g, '').length < 10 && fldTel) fldTel.focus(); else if (fldOk) fldOk.focus();
        return;
      }
      checkout(pendiente.codigo, pendiente.n);
      im('event', 'sms_consent', { plan: pendiente.codigo });
      var url = (datos && datos.pago || '') + encodeURIComponent(pendiente.codigo) + '?invites=' + pendiente.n + '&sms_opt_in=true&sms_phone=' + encodeURIComponent(digitos) + (datos && datos.diseno ? '&design=' + encodeURIComponent(datos.diseno) : '');
      win.location.href = url;
    });
    dlg.addEventListener('change', function (ev) { if (ev.target === fldNum) pintarSms(); });
    doc.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && !dlg.hidden) cerrarSms(); });
  }

  // ---- Idioma: elegirlo aquí es elegirlo también para el generador -----
  try {
    var guardado = localStorage.getItem(K_IDIOMA);
    doc.querySelectorAll('[data-im-lang]').forEach(function (a) {
      a.addEventListener('click', function () {
        try { localStorage.setItem(K_IDIOMA, a.getAttribute('data-im-lang')); } catch (e) { /* sin almacenamiento */ }
      });
    });
    // Quien eligió inglés en el generador abre el catálogo en inglés. Los
    // buscadores no traen preferencia guardada, así que nunca se les redirige.
    var alt = doc.querySelector('[data-im-alt-en]');
    if (guardado === 'en' && /^es/.test(raiz.lang || 'es') && alt) location.replace(alt.getAttribute('data-im-alt-en'));
  } catch (e) { /* sin almacenamiento */ }

  // El regreso a "Mis invitaciones" solo se ofrece con sesión en el generador.
  var mis = doc.querySelector('[data-im-mis]');
  if (mis && win.fetch) {
    fetch('/api/auth/estado', { credentials: 'include' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { if (d && d.authenticated) mis.hidden = false; })
      .catch(function () { /* sin sesión o sin red: no se muestra */ });
  }
})();`;

/** El guion del marco como archivo (para Content-Security-Policy sin scripts inline). */
export const scriptChrome = () => guionContenido();
export const JS_CHROME_URL = `/catalogo.js?v=${createHash('sha1').update(guionContenido()).digest('hex').slice(0, 10)}`;

// ---------------------------------------------------------------------------
// Piezas del marco, por idioma
// ---------------------------------------------------------------------------
const sitio = (lang) => SITIO_PRECIOS[lang === 'en' ? 'en' : 'es'];

function encabezado(o, t, lang) {
  const s = sitio(lang);
  const actual = lang === 'en' ? 'en' : 'es';
  const rutaEn = o.rutaEn || '';
  const urlCatalogo = lang === 'en' ? '/en/catalogo/' : '/catalogo/';
  const esCategoria = o.pagina === 'listado';
  return `<header class="im-hd">
    <div class="wrap im-hd__row">
      <a class="im-hd__logo" href="${urlCatalogo}" aria-label="${esc(MARCA.nombre)} · ${esc(t.nav.catalogo)}"><img src="${esc(LOGO_URL)}" width="420" height="129" alt="${esc(MARCA.nombre)}"></a>
      <nav class="im-hd__nav" aria-label="${esc(t.nav.principal)}">
        <a href="${urlCatalogo}"${esCategoria ? ' aria-current="page"' : ''}>${esc(t.nav.catalogo)}</a>
        <a href="${esc(s.precios)}">${esc(t.nav.precios)}</a>
        <a href="${esc(s.como)}">${esc(t.nav.como)}</a>
        <a class="im-hd__wa" href="${esc(MARCA.whatsapp)}" rel="noopener" target="_blank">${esc(t.nav.wa)}</a>
      </nav>
      <div class="im-hd__aux">
        <a class="im-hd__mis" href="/" data-im-mis hidden>${esc(t.nav.mis)}</a>
        <span class="im-hd__lang" role="group" aria-label="${esc(t.nav.idioma)}">
          <a href="${esc(o.rutaEs || urlCatalogo)}" lang="es" hreflang="es-MX" data-im-lang="es" title="Español"${actual === 'es' ? ' aria-current="page"' : ''}>ES</a>
          <a href="${esc(rutaEn || urlCatalogo)}" lang="en" hreflang="en-US" data-im-lang="en" title="English"${actual === 'en' ? ' aria-current="page"' : ''}>EN</a>
        </span>
      </div>
    </div>
    ${o.sinTraduccion ? `<p class="im-hd__aviso">${esc(t.sinTraduccion)}</p>` : ''}
  </header>`;
}

function pie(o, t, lang) {
  const s = sitio(lang);
  const legal = MARCA.legal[lang === 'en' ? 'en' : 'es'];
  const grupo = (id, titulo, enlaces) => `<nav aria-labelledby="im-ft-${id}">
        <p class="im-ft__titulo" id="im-ft-${id}">${esc(titulo)}</p>
        <ul>${enlaces.map((e) => `<li>${e}</li>`).join('')}</ul>
      </nav>`;
  const enlace = (href, texto, extra = '') => `<a href="${esc(href)}"${extra}>${esc(texto)}</a>`;
  const eventos = (Array.isArray(o.eventos) ? o.eventos : []).map((e) => {
    const url = lang === 'en' ? `/en/catalogo/${CARPETA_EN[e.key] || e.key}/` : e.url;
    const nombre = lang === 'en' ? (EVENTOS_EN[e.key] ? `${EVENTOS_EN[e.key]} invitations` : e.label) : e.label;
    return enlace(url, nombre);
  });
  const actualizado = fechaHumana(o.actualizado, lang);
  return `<footer class="im-ft">
    <div class="wrap">
      <div class="im-ft__grid">
        <div class="im-ft__marca">
          <img src="${esc(LOGO_URL)}" width="420" height="129" alt="${esc(MARCA.nombre)}" loading="lazy">
          <p>${esc(t.pie.marca)}</p>
          <p class="im-ft__contacto">${enlace(MARCA.telefonoHref, MARCA.telefono)}${enlace(MARCA.whatsapp, t.nav.wa, ' rel="noopener" target="_blank"')}</p>
        </div>
        ${grupo('catalogo', t.pie.catalogo, [enlace(lang === 'en' ? '/en/catalogo/' : '/catalogo/', lang === 'en' ? 'All designs' : 'Todos los diseños'), ...eventos])}
        ${grupo('ayuda', t.pie.ayuda, [enlace(s.precios, t.nav.precios), enlace(s.como, t.nav.como), enlace(MARCA.blog, t.pie.blog, ' rel="noopener"')])}
        ${grupo('legal', t.pie.legal, [enlace(legal.privacidad, t.pie.privacidad, ' rel="noopener"'), enlace(legal.terminos, t.pie.terminos, ' rel="noopener"'), `<button type="button" data-im-consent="abrir">${esc(t.pie.cookies)}</button>`])}
      </div>
      <div class="im-ft__legal">
        <p>© ${new Date().getFullYear()} ${esc(MARCA.nombre)}. ${esc(t.pie.derechos)}</p>
        ${actualizado ? `<p>${esc(t.pie.actualizado)}: ${esc(actualizado)}</p>` : ''}
      </div>
    </div>
  </footer>`;
}

function cuerpo(o, t, lang) {
  const legal = MARCA.legal[lang === 'en' ? 'en' : 'es'];
  const enlaceLegal = (href, texto) => `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(texto)}</a>`;
  const consentimiento = esc(t.sms.consentimiento)
    .replace('{privacidad}', enlaceLegal(legal.privacidad, t.sms.privacidad))
    .replace('{terminos}', enlaceLegal(legal.terminos, t.sms.terminos));
  return `<div class="im-ck" data-im-cookie role="dialog" aria-label="${esc(t.cookies.titulo)}" hidden>
    <div class="im-ck__row">
      <p>${esc(t.cookies.texto)}</p>
      <div class="im-ck__botones">
        <button type="button" class="btn btn-ghost" data-im-consent="denied">${esc(t.cookies.rechazar)}</button>
        <button type="button" class="btn btn-primary" data-im-consent="granted">${esc(t.cookies.aceptar)}</button>
      </div>
    </div>
  </div>
  <div class="im-sms" data-im-sms-dialog hidden>
    <div class="im-sms__panel" role="dialog" aria-modal="true" aria-labelledby="im-sms-titulo">
      <button type="button" class="im-sms__cerrar" data-im-sms-cerrar aria-label="${esc(t.sms.cerrar)}">×</button>
      <form novalidate>
        <h2 id="im-sms-titulo">${esc(t.sms.titulo)}</h2>
        <p class="im-sms__plan" data-im-sms-plan aria-live="polite"></p>
        <div class="im-sms__cantidad" data-im-sms-cantidad>
          <label for="im-sms-num">${esc(t.sms.cantidad)}</label>
          <select id="im-sms-num" data-im-sms-num></select>
        </div>
        <label for="im-sms-tel">${esc(t.sms.numero)}</label>
        <input id="im-sms-tel" type="tel" inputmode="tel" autocomplete="tel" placeholder="${esc(t.sms.placeholder)}" data-im-sms-tel>
        <label class="im-sms__check"><input type="checkbox" data-im-sms-ok><span>${consentimiento}</span></label>
        <p class="im-sms__error" data-im-sms-error role="alert" hidden></p>
        <div class="im-sms__acciones">
          <button type="button" class="btn btn-ghost" data-im-sms-cerrar>${esc(t.sms.cancelar)}</button>
          <button type="submit" class="btn btn-primary">${esc(t.sms.aceptar)}</button>
        </div>
      </form>
    </div>
  </div>
  <div class="im-sticky" data-im-sticky>
    <span data-im-sticky-precio></span>
    <a class="btn btn-primary" href="#planes" data-im-cta="view_plans" data-im-loc="sticky_bar">${esc(t.barra.verPlanes)}</a>
  </div>
  <script src="${JS_CHROME_URL}"></script>`;
}

// ---------------------------------------------------------------------------
// Marcas del marco
// ---------------------------------------------------------------------------
const R_MARCA = /<!--im:chrome:([a-z]+)-->([\s\S]*?)<!--\/im:chrome:\1-->/g;
const R_MARCA_SUELTA = /<!--\/?im:chrome:[a-z]+-->/g;

/** La página sin su marco (ni contenido ni marcas). */
export function sinChrome(html) {
  return String(html || '').replace(R_MARCA, '').replace(R_MARCA_SUELTA, '');
}

/**
 * Asegura las cuatro marcas del marco (vacías), en su lugar: la página las
 * trae de su plantilla; si se perdieron (una traducción las quitó), se vuelven
 * a poner por estructura.
 */
export function conMarcadores(html) {
  let s = sinChrome(html);
  const marcar = (n) => `<!--im:chrome:${n}--><!--/im:chrome:${n}-->`;
  if (/<\/head>/i.test(s)) s = s.replace(/<\/head>/i, `  ${marcar('head')}\n</head>`);
  else if (/<html[^>]*>/i.test(s)) s = s.replace(/<html[^>]*>/i, (m) => `${m}\n${marcar('head')}`);
  const saltar = /<a class="skip"[^>]*>[^<]*<\/a>/.exec(s);
  const body = /<body[^>]*>/i.exec(s);
  if (saltar) s = s.replace(saltar[0], (m) => `${m}\n  ${marcar('encabezado')}`);
  else if (body) s = s.replace(body[0], (m) => `${m}\n  ${marcar('encabezado')}`);
  if (/<\/body>/i.test(s)) s = s.replace(/<\/body>/i, (m) => `  ${marcar('pie')}\n  ${marcar('cuerpo')}\n${m}`);
  else s += `\n${marcar('pie')}\n${marcar('cuerpo')}`;
  return s;
}

const R_JSON_CHROME = /<script type="application\/json" id="im-chrome">([\s\S]*?)<\/script>/;
const R_HREFLANG_EN = /\n?[ \t]*<link rel="alternate" hreflang="en-US"[^>]*>/;
const R_OG_ALT_EN = /\n?[ \t]*<meta property="og:locale:alternate" content="en_US">/;
const R_TRADUCCION_LD = /,"workTranslation":\{[^{}]*\}(?=,"dateModified")/;

/**
 * Le pone el marco a una página, en el idioma que se pidió.
 * @param {string} html Página con las marcas del marco.
 * @param {{ lang?: 'es'|'en', rutaEs?: string, rutaEn?: string, sinVersionEn?: boolean,
 *           sinTraduccion?: boolean, pagina?: string }} o `rutaEs`/`rutaEn` son
 *   las dos direcciones de la misma página; `sinVersionEn`: el diseño todavía
 *   no tiene página en inglés (no se anuncia una versión alterna que no
 *   existe); `sinTraduccion`: la dirección en inglés se muestra en español.
 *   Lo propio de la página (eventos del pie, fecha de actualización, enlaces
 *   alternos) sale de su bloque #im-chrome.
 */
export function conChrome(html, o = {}) {
  let s = conMarcadores(html);
  const m = R_JSON_CHROME.exec(s);
  let propio = {};
  try { propio = m ? JSON.parse(m[1]) : {}; } catch { propio = {}; }
  const lang = o.lang === 'en' ? 'en' : 'es';
  const op = { ...propio, ...o, lang };
  const t = TEXTO[lang];
  if (lang === 'es' && op.sinVersionEn === true) s = s.replace(R_HREFLANG_EN, '').replace(R_OG_ALT_EN, '').replace(R_TRADUCCION_LD, '');
  if (op.sinTraduccion === true) {
    // Los buscadores la dejan fuera, y no lleva canónica ni hreflang propios:
    // eso lo declara la página en español, que es la que existe.
    s = s.replace(/<meta name="robots"[^>]*>/, '<meta name="robots" content="noindex, follow">')
      .replace(/\n?[ \t]*<link rel="canonical"[^>]*>/, '')
      .replace(/\n?[ \t]*<link rel="alternate" hreflang="[^"]*"[^>]*>/g, '');
  }
  // El marco va en el idioma de la dirección, aunque el contenido venga en español.
  s = s.replace(/<html([^>]*)>/, (m2, attrs) => (/\bdata-im-chrome-lang=/.test(attrs) ? m2 : `<html${attrs} data-im-chrome-lang="${lang}">`));
  // La dirección en inglés del diseño (para quien tiene el generador en inglés).
  const alt = lang === 'es' && op.rutaEn ? ` data-im-alt-en="${esc(op.rutaEn)}"` : '';
  const piezas = {
    head: PRELOAD_FUENTES,
    encabezado: encabezado(op, t, lang).replace(/<a href="([^"]*)" lang="en"/, (m2, h) => `<a href="${h}"${alt} lang="en"`),
    pie: pie(op, t, lang),
    cuerpo: cuerpo(op, t, lang)
  };
  return s.replace(R_MARCA, (todo, nombre) => `<!--im:chrome:${nombre}-->${nombre in piezas ? piezas[nombre] : ''}<!--/im:chrome:${nombre}-->`);
}

/** El bloque con lo propio de la página que el marco necesita al armarse. */
export const datosDeChrome = (datos) => `<script type="application/json" id="im-chrome">${JSON.stringify(datos || {}).replace(/</g, '\\u003c')}</script>`;
