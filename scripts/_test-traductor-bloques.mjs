// Test del traductor es→en por BLOQUES, con Gemini simulado (sin red):
// una frase partida por etiquetas se traduce entera, los atributos (meta,
// alt, aria-label) también, y lo que cambia etiquetas o números se rechaza.
import { mkdtempSync, rmSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const dataDir = mkdtempSync(join(tmpdir(), 'im-traductor-'));
process.env.DATA_DIR = dataDir;
const { traducirInvitacionAIngles, extraerTextos, esTraduccionValida } = await import('../server/invitationTranslator.js');

const html = `<!DOCTYPE html><html lang="es"><head><title>Invitación Digital XV años Mariposas | Personalízala</title>
<meta name="description" content="Invitación digital de XV años con tema de mariposas.">
<meta property="og:title" content="Invitación de XV años con toques púrpura">
<meta property="og:image" content="https://ejemplo.test/og.jpg">
<style>.a{color:red;background-image:url('data:image/png;base64,AAAA')}</style>
<script>var s = '<p>Mis padres en el script</p>';</script></head>
<body>
<a class="skip" href="#c">Saltar al contenido</a>
<h1>Invitación de <strong>XV años</strong> con toques púrpura</h1>
<p>Sábado 12 de junio de 2027 · 4:30 p.m. <time datetime="2027-06-12T16:30:00">Sábado 12 de junio de 2027</time></p>
<img src="data:image/png;base64,BBBB" alt="Retrato de la quinceañera">
<a class="btn" aria-label="Ver invitación — abrir" href="#"><svg viewBox="0 0 4 4"><rect width="4" height="4"/></svg></a>
<div class="x"><span>Evento:</span> <span>XV años</span></div>
<p>Isabella Martínez &amp; Daniel Torres</p>
<p>Confirma antes del 28 de mayo de 2027</p>
<p class="malo">Cuenta regresiva 15</p>
<p class="mala-etiqueta">Mis padrinos</p>
<p class="mala-marca">Mis <em>padrinos</em> de arras</p>
</body></html>`;

// --- 1. Extracción -----------------------------------------------------------
const { bloques, atributos } = extraerTextos(html);
let fallos = 0;
const check = (ok, nombre) => { if (!ok) fallos++; console.log(`  ${ok ? '✓' : '✗'} ${nombre}`); };
const textos = bloques.map((b) => b.fuente);
check(textos.includes('Invitación de <strong>XV años</strong> con toques púrpura'), 'la frase con <strong> sale como UN solo bloque con sus etiquetas');
check(textos.includes('<a class="skip" href="#c">Saltar al contenido</a>'), '"Saltar al contenido" (sin acentos ni palabras clave) sí se extrae, con su enlace');
check(textos.includes('<span>Evento:</span> <span>XV años</span>'), 'etiquetas en línea de apertura incluidas en el bloque');
check(textos.includes('Mis <em>padrinos</em> de arras'), 'bloque con una etiqueta en medio');
check(textos.includes('Sábado 12 de junio de 2027 · 4:30 p.m. <time datetime="2027-06-12T16:30:00">Sábado 12 de junio de 2027</time>'), '<time> dentro del bloque, con su atributo');
check(!textos.some((t) => /Mis padres en el script|color:red/.test(t)), 'script y style no se extraen');
check(new Set(atributos.map((a) => a.fuente)).size === 4 && atributos.every((a) => ['Invitación digital de XV años con tema de mariposas.', 'Invitación de XV años con toques púrpura', 'Retrato de la quinceañera', 'Ver invitación — abrir'].includes(a.fuente)), 'atributos: description, og:title, alt y aria-label (y nada más)');
check(atributos.some((a) => a.fuente === 'Invitación digital de XV años con tema de mariposas.'), 'meta description entre los atributos');
check(atributos.some((a) => a.fuente === 'Retrato de la quinceañera'), 'alt entre los atributos');
check(atributos.some((a) => a.fuente === 'Ver invitación — abrir'), 'aria-label de un enlace sin texto entre los atributos');
check(!atributos.some((a) => /ejemplo\.test/.test(a.fuente)), 'og:image (una dirección) no se traduce');

// --- 2. Revisión de traducciones ----------------------------------------------
check(esTraduccionValida('Mis <b>padres</b>', 'My <b>Parents</b>'), 'valida: mismas etiquetas');
check(!esTraduccionValida('Mis <b>padres</b>', 'My Parents'), 'rechaza: falta una etiqueta');
check(!esTraduccionValida('Mis padres', 'My <b>Parents</b>'), 'rechaza: sobra una etiqueta');
check(!esTraduccionValida('Mis padres', 'My <i>Parents</i>'), 'rechaza: etiqueta distinta');
check(!esTraduccionValida('12 de junio de 2027', 'June 13, 2027'), 'rechaza: cambia un número');
check(esTraduccionValida('Sábado 12 de junio de 2027 · 4:30 p.m.', 'Saturday, June 12, 2027 · 4:30 p.m.'), 'valida: la misma fecha escrita en inglés');
check(!esTraduccionValida('Mis padres', 'My < Parents'), 'rechaza: un < suelto');
check(!esTraduccionValida('Mis padres', ''), 'rechaza: vacío');

// --- 3. Traducción completa con el modelo simulado ---------------------------
const REEMPLAZOS = [
  ['<a class="skip" href="#c">Saltar al contenido</a>', '<a class="skip" href="#c">Skip to content</a>'],
  ['Invitación de <strong>XV años</strong> con toques púrpura', 'Invitation for <strong>Sweet Fifteen</strong> with purple touches'],
  ['Sábado 12 de junio de 2027 · 4:30 p.m. <time datetime="2027-06-12T16:30:00">Sábado 12 de junio de 2027</time>', 'Saturday, June 12, 2027 · 4:30 p.m. <time datetime="2027-06-12T16:30:00">Saturday, June 12, 2027</time>'],
  ['<span>Evento:</span> <span>XV años</span>', '<span>Event:</span> <span>Sweet Fifteen</span>'],
  ['Confirma antes del 28 de mayo de 2027', 'RSVP by May 28, 2027'],
  ['Invitación Digital XV años Mariposas | Personalízala', 'Digital Sweet Fifteen Butterflies Invitation | Customize It'],
  ['Invitación digital de XV años con tema de mariposas.', 'Digital Sweet Fifteen invitation with a butterfly theme.'],
  ['Invitación de XV años con toques púrpura', 'Sweet Fifteen invitation with purple touches'],
  ['Retrato de la quinceañera', 'Portrait of the quinceañera'],
  ['Ver invitación — abrir', 'View invitation — open'],
  // Dos respuestas a propósito malas: el traductor debe conservar el original.
  ['Cuenta regresiva 15', 'Countdown 16'],
  ['Mis padrinos', 'My <b>Godparents</b>'],
  ['Mis <em>padrinos</em> de arras', 'My Godparents of the arras coins']
];
// Al modelo no van las etiquetas sino marcadores ({{T1}}…): el simulador
// recibe y devuelve los mismos marcadores que manda el traductor.
const marcado = (texto) => { let k = 0; return texto.replace(/<[^>]*>/g, () => `{{T${++k}}}`); };
const REEMPLAZOS_MARCADOS = REEMPLAZOS.map(([de, a]) => [marcado(de), marcado(a)]);
const realFetch = global.fetch;
let llamadas = 0;
global.fetch = async (url, opts) => {
  if (String(url).includes('generativelanguage')) {
    llamadas++;
    const cuerpo = JSON.parse(opts.body);
    const texto = cuerpo.contents[0].parts[0].text;
    const strs = JSON.parse(texto.slice(texto.indexOf('JSON ARRAY:') + 'JSON ARRAY:'.length));
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(strs.map((s) => (REEMPLAZOS_MARCADOS.find(([de]) => de === s) || [null, s])[1])) }] } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  return realFetch(url, opts);
};

const r1 = await traducirInvitacionAIngles(html, { geminiKey: 'clave-de-prueba', geminiModel: 'gemini-flash-latest' });
check(llamadas > 0, `se llamó al modelo (${llamadas} llamadas)`);
check(r1.html.includes('<h1>Invitation for <strong>Sweet Fifteen</strong> with purple touches</h1>'), 'el título se tradujo entero, con su <strong>');
check(r1.html.includes('<title>Digital Sweet Fifteen Butterflies Invitation | Customize It</title>'), '<title> traducido');
check(r1.html.includes('content="Digital Sweet Fifteen invitation with a butterfly theme."'), 'meta description traducida');
check(r1.html.includes('property="og:title" content="Sweet Fifteen invitation with purple touches"'), 'og:title traducido');
check(r1.html.includes('alt="Portrait of the quinceañera"'), 'alt traducido');
check(r1.html.includes('aria-label="View invitation — open"'), 'aria-label traducido');
check(r1.html.includes('Saturday, June 12, 2027 · 4:30 p.m. <time datetime="2027-06-12T16:30:00">Saturday, June 12, 2027</time>'), 'fecha en inglés, con la misma etiqueta <time>');
check(r1.html.includes('RSVP by May 28, 2027'), 'fecha límite traducida (mismo número)');
check(r1.html.includes('Isabella Martínez &amp; Daniel Torres'), 'nombres y entidad &amp; intactos');
check(r1.html.includes('<p class="malo">Cuenta regresiva 15</p>'), 'si el modelo cambia un número, se conserva el original');
check(r1.html.includes('<p class="mala-etiqueta">Mis padrinos</p>'), 'si el modelo cambia una etiqueta, se conserva el original');
check(r1.html.includes('<p class="mala-marca">Mis <em>padrinos</em> de arras</p>'), 'si el modelo pierde un marcador, se conserva el original');
check(r1.html.includes(`var s = '<p>Mis padres en el script</p>';`), 'el script queda intacto');
check(r1.html.includes(".a{color:red;background-image:url('data:image/png;base64,AAAA')}"), 'el estilo queda intacto');
check((r1.html.match(/data:image/g) || []).length === (html.match(/data:image/g) || []).length, 'misma cantidad de data:image');
check(r1.traducidos === REEMPLAZOS.length - 3, `traducidos: ${r1.traducidos} (los tres malos no cuentan)`);
check(r1.errores === 0, 'sin lotes fallidos');

// 2ª pasada: solo se vuelve a pedir lo que el modelo contestó mal (una vez más).
const antes = llamadas;
const r2 = await traducirInvitacionAIngles(html, { geminiKey: 'clave-de-prueba', geminiModel: 'gemini-flash-latest' });
check(llamadas - antes === 1, `2ª pasada: una sola llamada, para los tres textos rechazados (${llamadas - antes} nuevas)`);
check(r2.html === r1.html, 'resultado idéntico con caché');
// Un dato distinto en la página: solo se pide lo nuevo.
const html3 = html.replace('Isabella Martínez &amp; Daniel Torres', 'Ana López &amp; Luis Pérez');
const r3 = await traducirInvitacionAIngles(html3, { geminiKey: 'clave-de-prueba', geminiModel: 'gemini-flash-latest' });
check(r3.html.includes('Ana López &amp; Luis Pérez') && r3.html.includes('Skip to content'), 'la misma página con otro dato: lo demás sale de la caché');
const antes4 = llamadas;
await traducirInvitacionAIngles(html, { geminiKey: 'clave-de-prueba', geminiModel: 'gemini-flash-latest' });
check(llamadas === antes4, `lo que el modelo contestó mal dos veces ya no se vuelve a pedir (${llamadas - antes4} nuevas)`);
await new Promise((r) => setTimeout(r, 2300));
check(existsSync(join(dataDir, 'storage', 'translation-cache', 'textos-es-en.json')), 'la caché se guardó en DATA_DIR/storage/translation-cache');

global.fetch = realFetch;
rmSync(dataDir, { recursive: true, force: true });
console.log(fallos === 0 ? '\nTRADUCTOR POR BLOQUES OK' : `\n${fallos} fallos`);
process.exit(fallos === 0 ? 0 : 1);
