// Prueba de los espacios de foto del asistente (components/wizard/fotoSlots.ts):
// qué fotos de la invitación se ofrecen para cambiar y cómo se sustituyen. Se
// prueba el caso real que rompió el estilo de una sección: el fondo declarado
// en una hoja de estilos (al sustituirlo quedaba url('…'') y el navegador
// descartaba las reglas del módulo). La lógica se corre en un navegador real
// (Chromium) y el resultado se vuelve a abrir para comprobar, con su intérprete
// de CSS, que la hoja sigue válida.
//
//   node scripts/_test-fotos-asistente.mjs
import puppeteer from 'puppeteer';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const RAIZ = dirname(dirname(fileURLToPath(import.meta.url)));
const ts = createRequire(import.meta.url)('typescript');

let fallos = 0;
const check = (ok, nombre) => { if (!ok) fallos++; console.log(`  ${ok ? '✓' : '✗ FALLO'} ${nombre}`); };
const igual = (salio, esperado, nombre) => {
  const ok = JSON.stringify(salio) === JSON.stringify(esperado);
  check(ok, `${nombre}${ok ? '' : ` — salió ${JSON.stringify(salio)}`}`);
};

// La lógica tal cual está en la aplicación, pasada a JavaScript del navegador.
const fuente = readFileSync(join(RAIZ, 'components', 'wizard', 'fotoSlots.ts'), 'utf-8');
const js = ts.transpileModule(fuente, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText
  + '\nwindow.__fotoSlots = { detectarSlots, reemplazarSlots, slotsVisibles, limiteDeFotos };';

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'], protocolTimeout: 60000 });

/** Una foto de la persona (el asistente las guarda así: JPEG incrustado). */
const FOTO = (n) => `data:image/jpeg;base64,/${n}9jFOTO${n}`;
/** Una foto de stock de las que traen los diseños. */
const stock = (nombre, n) => `https://loremflickr.com/1920/1080/${nombre}?lock=${n}`;

/** Una invitación como las que arma el generador: secciones con su hoja de estilos. */
const seccion = (id, clase, interior, css) => `<section data-gemini-id="${id}" class="${clase}"><style>${css}</style>${interior}</section>`;
const PORTADA = seccion('portada-nombre', 'em-por', `
  <img src="data:image/jpeg;base64,BBBB" alt="Retrato" data-gemini-id="portada-nombre__portada-retrato">
  <img src="https://ejemplo.com/adorno.png" alt="adorno externo" data-gemini-id="portada-nombre__adorno">
  <h1 data-gemini-id="portada-nombre__portada-nombre">Nombre</h1>`,
  `.em-por{min-height:100svh;background-image:url('data:image/png;base64,/9jCCCC')}`);
const UBICACION = seccion('ubicacion-mapa', 'em-ubi', `
  <i aria-hidden="true" style="position:absolute;inset:0;z-index:-1;background:url('${stock('salon', 11)}') center/cover"></i>
  <img src="${stock('venue', 12)}" alt="Vista del lugar" data-gemini-id="ubicacion-mapa__ubicacion-foto">
  <img src="/img/xv-anos/lugar.jpg" alt="Del stock local" data-gemini-id="ubicacion-mapa__ubicacion-foto-2">
  <h2 data-gemini-id="ubicacion-mapa__ubicacion-lugar">Salón</h2>`,
  `.em-ubi{font-family:'Jost',sans-serif;background-image:url("data:image/jpeg;base64,AAAA");color:#123456}
   .em-ubi h2{margin:0}`);
const PADRINOS = seccion('padrinos-elegancia', 'em-pdr', `
  <i aria-hidden="true" style="position:absolute;inset:0;z-index:-1;background:url(${stock('anillos', 21)}) center/cover"></i>
  <img src="${stock('padrino', 22)}" alt="Padrinos de anillo" data-gemini-id="padrinos-elegancia__padrinos-foto-1">
  <img src="${stock('padrino', 23)}" alt="Padrinos de arras" data-gemini-id="padrinos-elegancia__padrinos-foto-2">
  <h2 data-gemini-id="padrinos-elegancia__padrinos-titulo">Mis padrinos</h2>`,
  `.em-pdr .marco{border:2px solid #b76e79;mask-image:url(${stock('marco', 25)})}
   .em-pdr .lista{list-style-image:url(${stock('vineta', 26)})}`);
// La forma del módulo de confirmación donde se vio el fallo.
const CONFIRMACION = seccion('confirmacion-texto', 'px5', `
  <h2 class="px5__title" data-gemini-id="confirmacion-texto__confirmacion-titulo">Confirma</h2>
  <div class="px5__f"><input class="campo" placeholder=" "><label>Nombre</label></div>
  <button class="px5__btn"><svg class="px5__ck"><path/></svg><span>Enviar</span></button>`,
  `.px5{--p:#b76e79;font-family:'Great Vibes',cursive;text-align:center;padding:40px 20px;background:linear-gradient(rgba(255,255,255,.8),rgba(255,255,255,.9)),url('https://loremflickr.com/1920/1080/elegant,rsvp?lock=405') center/cover;background-color:#f2f2f2}
   .px5__title{font-size:2rem;margin:0 0 .8rem}
   .px5__f{position:relative;text-align:left}
   .px5__f input{width:100%;padding:1.35rem 1rem .5rem;border:1px solid #ccc;border-radius:.9rem;font-family:'Segoe UI',Arial,sans-serif}
   .px5__f label{position:absolute;left:1rem;top:1rem;pointer-events:none}
   .px5__ck{display:none;width:1.3rem;height:1.3rem}
   .px5__btn{display:flex;justify-content:center;width:100%;border:0;border-radius:99px;background:#b76e79;color:#fff;font-size:.8rem}`);
const GENERAL = `<style>.fondo-general{background: url(https://loremflickr.com/800/600/textura?lock=9) repeat}</style>`;
const INVITACION = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">${GENERAL}</head><body><p class="fondo-general"></p>${PORTADA}${UBICACION}${PADRINOS}${CONFIRMACION}</body></html>`;

// Una foto para cada espacio (11).
const FOTOS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) => FOTO(n));

try {
  const pagina = await browser.newPage();
  await pagina.setContent('<!DOCTYPE html><html><body></body></html>');
  await pagina.addScriptTag({ content: js, type: 'module' });
  await pagina.waitForFunction(() => !!window.__fotoSlots, { timeout: 10000 });
  const correr = (fn, ...args) => pagina.evaluate(fn, ...args);
  const detectar = (html, lang = 'es') => correr((h, l) => window.__fotoSlots.detectarSlots(h, l), html, lang);
  const reemplazar = (html, fotos) => correr((h, f) => window.__fotoSlots.reemplazarSlots(h, f), html, fotos);

  console.log('1. Qué fotos se ofrecen, en orden (las fotos de cada sección, sus fondos en style inline y al final las hojas de estilo)');
  {
    const r = await detectar(INVITACION);
    igual(r.map((s) => `${s.tipo}|${s.etiqueta}${s.fondo ? '' : '*'}`), [
      'portada|Portada*',
      'ubicacion|Ubicación*',
      'ubicacion|Ubicación*',
      'ubicacion|Ubicación (fondo)',
      'padrinos|Padrinos*',
      'padrinos|Padrinos*',
      'padrinos|Padrinos (fondo)',
      'css|Fondo de sección',
      'portada|Portada (fondo)',
      'ubicacion|Ubicación (fondo)',
      'confirmacion|Confirmación (fondo)',
    ], 'cada foto de stock, cada fondo de sección y el fondo suelto de la hoja general (* = foto, no fondo)');
  }

  console.log('2. Cuántos se muestran según lo que la persona llenó');
  {
    const todos = await detectar(INVITACION);
    const visibles = (data) => correr((t, d) => window.__fotoSlots.slotsVisibles(t, d).map((s) => s.etiqueta), todos, data);
    const de = (lista, prefijo) => lista.filter((x) => x.startsWith(prefijo));
    // Antes: con un padrino llenado solo se ofrecía SU foto; el fondo de la
    // sección quedaba oculto y su foto de stock se publicaba sin forma de cambiarla.
    const uno = await visibles({ padrinos: [{ rol: 'Anillo', nombres: 'Ana y Luis' }] });
    igual(de(uno, 'Padrinos'), ['Padrinos', 'Padrinos (fondo)'], 'un padrino: su foto Y el fondo de la sección');
    const dos = await visibles({ padrinos: [{ rol: 'Anillo', nombres: 'Ana y Luis' }, { rol: 'Arras', nombres: 'Rosa y Paz' }] });
    igual(de(dos, 'Padrinos'), ['Padrinos', 'Padrinos', 'Padrinos (fondo)'], 'dos padrinos: sus dos fotos y el fondo');
    const cero = await visibles({ padrinos: [] });
    igual(de(cero, 'Padrinos'), [], 'sin padrinos: ninguno (la sección no se publica)');
    igual(de(uno, 'Portada'), ['Portada'], 'la portada sigue ofreciendo solo su retrato');
    igual(de(uno, 'Ubicación'), ['Ubicación', 'Ubicación', 'Ubicación (fondo)', 'Ubicación (fondo)'], 'las demás secciones no se limitan');
    check(uno.includes('Fondo de sección') && uno.includes('Confirmación (fondo)'), 'y los fondos de las hojas de estilo también');
    igual(await correr(() => [window.__fotoSlots.limiteDeFotos('portada', {}), window.__fotoSlots.limiteDeFotos('ubicacion', {}), window.__fotoSlots.limiteDeFotos('padrinos', { padrinos: [{ rol: 'A' }, { rol: 'B' }, {}] })]), [1, null, 2], 'el límite: portada 1, secciones sin personas sin límite, y tantas filas con dato tenga el grupo');
  }

  console.log('3. La sustitución deja cada hoja de estilos válida (el caso que rompió el formulario de confirmación)');
  {
    const salida = await reemplazar(INVITACION, FOTOS);
    const malCerradas = [`''`, `""`, `'")`, `"'`];
    check(!malCerradas.some((c) => salida.includes(c)), 'no queda ninguna comilla duplicada ni mezclada');
    // Se abre el resultado en otra página: el navegador interpreta la hoja.
    const vista = await browser.newPage();
    await vista.setContent(salida);
    const css = await vista.evaluate(() => {
      const reglas = [...document.styleSheets].map((h) => { try { return h.cssRules.length; } catch { return -1; } });
      const cs = (sel, prop) => { const el = document.querySelector(sel); return el ? getComputedStyle(el)[prop] : null; };
      return {
        reglas,
        fondos: [cs('.fondo-general', 'backgroundImage'), cs('.em-por', 'backgroundImage'), cs('.em-ubi', 'backgroundImage'), cs('.px5', 'backgroundImage')].map((v) => String(v)),
        px5: { fuente: cs('.px5', 'fontFamily'), alineacion: cs('.px5', 'textAlign') },
        titulo: cs('.px5__title', 'fontSize'),
        campo: `${cs('.px5__f input', 'borderTopWidth')} / ${cs('.px5__f input', 'paddingTop')}`,
        etiqueta: cs('.px5__f label', 'position'),
        palomita: cs('.px5__ck', 'display'),
        boton: cs('.px5__btn', 'borderRadius'),
        ubicacion: `${cs('.em-ubi', 'fontFamily')} / ${cs('.em-ubi h2', 'margin')}`,
        retrato: document.querySelector('.em-por img').getAttribute('src'),
        capa: document.querySelector('.em-ubi > i').getAttribute('style'),
      };
    });
    igual(css.reglas, [1, 1, 2, 2, 7], 'cada hoja conserva TODAS sus reglas');
    check(css.fondos[0].includes(FOTO(8)) && css.fondos[1].includes(FOTO(9)) && css.fondos[2].includes(FOTO(10)) && css.fondos[3].includes(FOTO(11)), `los cuatro fondos de hoja de estilos llevan la foto nueva: ${css.fondos.map((f) => f.replace(/data:image\/jpeg;base64,\/(\d+)9jFOTO\d+/, 'foto $1')).join(' · ')}`);
    check(css.px5.fuente.includes('Great Vibes') && css.px5.alineacion === 'center', `la regla principal de la confirmación se aplica (letra "${css.px5.fuente}", centrado)`);
    igual(css.titulo, '32px', 'el título conserva su tamaño');
    igual(css.campo, '1px / 21.6px', 'los campos del formulario conservan borde y relleno (antes quedaban invisibles)');
    check(css.etiqueta === 'absolute' && css.palomita === 'none' && css.boton === '99px', `etiquetas en su lugar, palomita oculta y botón redondeado (antes la palomita salía gigante): ${css.etiqueta}, ${css.palomita}, ${css.boton}`);
    check(css.ubicacion.includes('Jost') && css.ubicacion.includes('0px'), 'y en la ubicación también: letra y reglas siguientes');
    check(css.retrato === FOTO(1) && css.capa.includes(FOTO(4)), 'el retrato y el fondo en style inline llevan su foto');
    await vista.close();
  }

  console.log('4. Cada forma de escribir el fondo se sustituye bien');
  {
    const casos = [
      ['stock con comillas simples', `background-image:url('${stock('a', 31)}');`, `background-image:url('${FOTO(1)}');`],
      ['stock con comillas dobles', `background-image:url("${stock('a', 31)}");`, `background-image:url("${FOTO(1)}");`],
      ['stock sin comillas', `background-image:url(${stock('a', 31)});`, `background-image:url(${FOTO(1)});`],
      ['incrustada con comillas dobles', `background:url("data:image/jpeg;base64,AAAA") center/cover;`, `background:url('${FOTO(1)}') center/cover;`],
      ['incrustada con comillas simples', `background:url('data:image/jpeg;base64,AAAA') center/cover;`, `background:url('${FOTO(1)}') center/cover;`],
      ['incrustada sin comillas', `background:url(data:image/png;base64,AAAA) center/cover;`, `background:url('${FOTO(1)}') center/cover;`],
    ];
    for (const [nombre, antes, despues] of casos) {
      const html = `<!DOCTYPE html><html><body><section data-gemini-id="countdown-x"><style>.c{${antes}color:red}</style><p class="c">x</p></section></body></html>`;
      const out = await reemplazar(html, [FOTO(1)]);
      const regla = (out.match(/\.c\{[^}]*\}/) || ['(sin la regla)'])[0].replace(FOTO(1), 'FOTO');
      check(out.includes(`.c{${despues}color:red}`), `${nombre}: ${regla.slice(0, 80)}`);
    }
  }

  console.log('5. Lo que no es el fondo de la sección no se toca');
  {
    // Igual que cuando la persona llena un padrino: el fondo de la portada y
    // la segunda foto de padrinos no se le ofrecen y no llevan foto.
    const fotos = FOTOS.map((f, i) => (i === 8 || i === 5 ? null : f));
    const salida = await reemplazar(INVITACION, fotos);
    check(salida.includes(stock('marco', 25)) && salida.includes(stock('vineta', 26)), 'las imágenes de adorno de otras reglas (una máscara, una viñeta) se quedan');
    check(salida.includes('https://ejemplo.com/adorno.png'), 'una imagen de otro sitio que no es de stock no cuenta como espacio');
    check(salida.includes(`background:url('${FOTO(4)}') center/cover`) && !salida.includes(stock('salon', 11)), 'el fondo en style inline de la ubicación se cambia');
    check(salida.includes("data:image/png;base64,/9jCCCC"), 'un espacio al que no se puso foto (el fondo de la portada) se conserva');
    check(salida.includes(`src="${stock('padrino', 23)}"`), 'y una foto de stock sin foto asignada también');
  }

  console.log('6. En inglés');
  {
    const r = await detectar(INVITACION, 'en');
    igual(r.slice(0, 4).map((s) => s.etiqueta), ['Cover', 'Location', 'Location', 'Location (background)'], 'los espacios llevan el nombre del módulo en inglés');
    check(r[7].etiqueta === 'Section background' && r.some((s) => s.etiqueta === 'Godparents (background)') && r[r.length - 1].etiqueta === 'RSVP (background)', 'los fondos también');
  }

  console.log('7. Sin fotos, la invitación no cambia');
  {
    const talCual = await reemplazar(INVITACION, [null, null]);
    check(talCual === INVITACION, 'sin fotos: se devuelve tal cual');
    igual(await detectar('<html><body><p>sin fotos</p></body></html>'), [], 'una invitación sin espacios da una lista vacía');
  }
} finally {
  await browser.close();
}
console.log(fallos === 0 ? '\nFOTOS DEL ASISTENTE OK' : `\n${fallos} FALLOS`);
process.exit(fallos === 0 ? 0 : 1);
