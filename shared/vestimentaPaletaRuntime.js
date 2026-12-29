/**
 * Runtime de la paleta de código de vestimenta.
 *
 * Se inyecta como <script data-vestimenta-paleta-runtime="true"> en la
 * invitación y aplica data-vestimenta-paleta sobre las muestras reales de
 * cada módulo de vestimenta (25 diseños distintos: variables CSS, atributos
 * de datos, SVG, canvas y gradientes). Sin paleta personalizada no toca nada:
 * el módulo se ve y se comporta igual que siempre.
 *
 * Todo vive dentro de la función (ES5, sin imports): el texto se obtiene con
 * toString() para inyectarlo tal cual en el HTML.
 */
export function runtimeVestimentaPaleta() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__imVestimentaPaletaRuntime) return;
  window.__imVestimentaPaletaRuntime = true;

  var ATTR_PALETA = 'data-vestimenta-paleta';
  var MAX = 8;
  var INDICE_ATTRS = ['data-bjm-sw', 'data-dn-swatch', 'data-gg-sw', 'data-inv-gem', 'data-ne-sw', 'data-np-i'];

  var KITS = [
    { clave: 'acuarela', cont: '[data-wa-swatches]', items: 'li.wa-ve__sw', especial: 'acuarela' },
    { clave: 'aurum', cont: '[data-au-palette]', items: 'li.au-ve__sw' },
    { clave: 'bajo-el-mar', cont: '[data-bjm-swatches]', items: 'button.bjm-ve__sw' },
    { clave: 'boho', cont: '[data-ve-swatches]', items: 'button.bh-ve__sw' },
    { clave: 'bosque', cont: '[data-be-swatches]', items: 'button.be-ves__drop' },
    { clave: 'carnaval', cont: '[data-cv-swatches]', items: 'button.cv-ve__sw' },
    { clave: 'cenicienta', cont: '[data-cnc-palette]', items: 'li.cnc-ves__sw', especial: 'cenicienta' },
    { clave: 'cerezos', cont: '[data-ck-flower]', items: 'path.ck-ves__petal', especial: 'cerezos' },
    { clave: 'charra', cont: '[data-ch-spools]', items: 'button.ch35-ve__spool' },
    { clave: 'elegancia', cont: '[data-em-swatches]', items: 'button.em-ves__sw' },
    { clave: 'estrellada', cont: '[data-ne-swatches]', items: 'button.ne-ve__sw' },
    { clave: 'galaxia', cont: '[data-gx-palette]', items: 'button.gx-ve__sw' },
    { clave: 'gatsby', cont: '.gzvs__fan', items: 'button.gzvs__blade', especial: 'gatsby' },
    { clave: 'gotico', cont: '[data-gg-swatches]', items: 'button.gg-vs__sw' },
    { clave: 'invierno', cont: '[data-inv-swatches]', items: 'button.inv-ves__gem' },
    { clave: 'metamorfosis', cont: '[data-mm-palette]', items: 'li.mm-vest__sw' },
    { clave: 'neon', cont: '[data-dn-swatches]', items: 'button.dn-ve__swatch' },
    { clave: 'orbita', cont: '.ob12__orbit', items: '.ob12__s', especial: 'orbita' },
    { clave: 'paris', cont: '[data-np-bulbs]', items: 'button.np-ve__bulb', especial: 'paris' },
    { clave: 'premium', cont: '.pv-vest__franjaz', items: '.pv-vest__franja', especial: 'premium' },
    { clave: 'prisma', cont: '.px12__sw', items: 'li' },
    { clave: 'rustico', cont: '[data-rr-swatches]', items: 'button.rr-vs__sw' },
    { clave: 'tropical', cont: '[data-ptr-swatches]', items: 'button.ptr-ves__sw' },
    { clave: 'vaquera', cont: '[data-vq-wheel]', items: 'button.vq-vst__sw', especial: 'vaquera' },
    { clave: 'vinedo', cont: '[data-vc-swatches]', items: 'button.vc-ve__sw' }
  ];

  function aLista(nodos) {
    var out = [];
    if (!nodos) return out;
    for (var i = 0; i < nodos.length; i++) out.push(nodos[i]);
    return out;
  }

  function normalizarHex(valor) {
    var s = String(valor || '').trim();
    if (!s) return '';
    if (/^#[0-9a-f]{3}$/i.test(s)) return ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toLowerCase();
    if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
    if (/^#[0-9a-f]{8}$/i.test(s)) return s.slice(0, 7).toLowerCase();
    var m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(s);
    if (m) {
      var hex = '#';
      for (var i = 1; i <= 3; i++) {
        var n = Math.max(0, Math.min(255, Math.round(+m[i])));
        hex += (n < 16 ? '0' : '') + n.toString(16);
      }
      return hex;
    }
    return '';
  }

  function parsearPaleta(valor) {
    if (!valor) return [];
    var colores = [];
    var partes = String(valor).split(',');
    for (var i = 0; i < partes.length; i++) {
      var h = normalizarHex(partes[i]);
      if (h) colores.push(h);
      if (colores.length >= MAX) break;
    }
    return colores;
  }

  function esColorish(v) {
    return typeof v === 'string' && /#[0-9a-f]{3,8}\b|var\(|color-mix\(|rgba?\(|hsla?\(/i.test(v);
  }

  function esColorConcreto(v) {
    return !!normalizarHex(v);
  }

  function aRgb(hex) {
    var h = normalizarHex(hex);
    if (!h) return null;
    return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  }

  function buscarKit(sec) {
    for (var i = 0; i < KITS.length; i++) {
      var k = KITS[i];
      var cont = sec.querySelector(k.cont);
      if (!cont) continue;
      var items;
      if (k.especial === 'cerezos') {
        items = [];
        var flor = sec.querySelector('[data-ck-flower]');
        if (flor) {
          for (var c = 0; c < flor.children.length; c++) {
            var ch = flor.children[c];
            if (ch.tagName && ch.tagName.toLowerCase() === 'g' && !/(?:^|\s)ck-ves__heart(?:\s|$)/.test(ch.getAttribute('class') || '')) items.push(ch);
          }
        }
        if (!items.length) continue;
      } else {
        items = aLista(cont.querySelectorAll(k.items));
        if (!items.length && (k.items === 'li' || k.items === '.ob12__s')) {
          // aún sin muestras generadas por el script del módulo
          continue;
        }
      }
      return { kit: k, cont: cont, items: items };
    }
    // Genérico para módulos de vestimenta que no estén en la lista.
    var candidatos = aLista(sec.querySelectorAll('[class*="swatch"],[class*="palette"],[class*="paleta"],[role="group"]'));
    for (var j = 0; j < candidatos.length; j++) {
      var cand = candidatos[j];
      var hijos = [];
      for (var h = 0; h < cand.children.length; h++) {
        var hijo = cand.children[h];
        var tag = (hijo.tagName || '').toLowerCase();
        var tieneBoton = tag === 'button' || (hijo.getAttribute && hijo.getAttribute('role') === 'button') ||
          (hijo.querySelector && hijo.querySelector('button,[role="button"]'));
        if (tieneBoton) hijos.push(hijo);
      }
      if (hijos.length >= 2) return { kit: { clave: 'generico', especial: null }, cont: cand, items: hijos };
    }
    return null;
  }

  function quitarAtributo(el, nombre) {
    if (el && el.removeAttribute) el.removeAttribute(nombre);
  }

  function limpiarClon(clon) {
    var nodos = [clon].concat(aLista(clon.querySelectorAll ? clon.querySelectorAll('*') : []));
    for (var i = 0; i < nodos.length; i++) {
      var n = nodos[i];
      if (!n.getAttribute) continue;
      quitarAtributo(n, 'id');
      quitarAtributo(n, 'data-gemini-id');
      quitarAtributo(n, 'data-be-reserved');
      quitarAtributo(n, 'data-reserved');
      quitarAtributo(n, 'data-prohibida');
      quitarAtributo(n, 'data-pv-step');
      quitarAtributo(n, 'data-wa-on');
      quitarAtributo(n, 'data-in');
      quitarAtributo(n, 'data-on');
      if (n.getAttribute('aria-disabled') !== null) quitarAtributo(n, 'aria-disabled');
      if (n.getAttribute('aria-pressed') !== null) n.setAttribute('aria-pressed', 'false');
      var cls = n.getAttribute('class');
      if (cls && /pv-vest__franjaNombre/.test(cls) && n.textContent) n.textContent = '';
    }
  }

  function asegurarItems(est, n) {
    var faltan = n - est.originales.length - est.clones.length;
    for (var c = 0; c < faltan; c++) {
      var idx = est.clones.length;
      var plantilla = est.originales[idx % est.originales.length];
      if (!plantilla) break;
      var clon = plantilla.cloneNode(true);
      limpiarClon(clon);
      var corazon = est.cont.querySelector ? est.cont.querySelector('.ck-ves__heart') : null;
      if (corazon && corazon.parentNode === est.cont) est.cont.insertBefore(clon, corazon);
      else est.cont.appendChild(clon);
      est.clones.push(clon);
    }
    var todos = est.originales.concat(est.clones);
    for (var i = 0; i < todos.length; i++) {
      var el = todos[i];
      if (!el.style) continue;
      if (i < n) {
        if (el.getAttribute('data-im-vs-oculto') === '1') {
          el.style.removeProperty('display');
          el.removeAttribute('data-im-vs-oculto');
        }
      } else if (el.getAttribute('data-im-vs-oculto') !== '1') {
        el.style.setProperty('display', 'none', 'important');
        el.setAttribute('data-im-vs-oculto', '1');
      }
    }
    return todos.slice(0, n);
  }

  function aplicarColorEnItem(item, color, indice) {
    var els = [item].concat(aLista(item.querySelectorAll ? item.querySelectorAll('*') : []));
    for (var e = 0; e < els.length; e++) {
      var el = els[e];
      if (el.style && el.style.length) {
        for (var p = el.style.length - 1; p >= 0; p--) {
          var prop = el.style[p];
          var val = String(el.style.getPropertyValue(prop) || '').trim();
          if (prop.indexOf('--') === 0) {
            if (esColorish(val)) el.style.setProperty(prop, color);
          } else if (/^(background|background-color|fill)$/i.test(prop)) {
            if (esColorConcreto(val)) el.style.setProperty(prop, color);
          }
        }
      }
      if (el.attributes) {
        for (var a = 0; a < el.attributes.length; a++) {
          var att = el.attributes[a];
          var nom = att.name;
          var v = att.value || '';
          if (/^data-.*(?:color|colour)$/i.test(nom) && esColorConcreto(v)) {
            el.setAttribute(nom, color);
          } else if (nom === 'fill' && esColorConcreto(v)) {
            el.setAttribute('fill', color);
          } else if ((nom === 'aria-label' || nom === 'title') && /#[0-9a-f]{6}\b/i.test(v)) {
            el.setAttribute(nom, v.replace(/#[0-9a-f]{6}\b/gi, function (m) {
              return /^#[0-9A-F]{6}$/.test(m) || /[A-F]/.test(m.slice(1)) ? color.toUpperCase() : color;
            }));
          }
        }
      }
      if (el.children && el.children.length === 0) {
        var txt = String(el.textContent || '').trim();
        if (/^#[0-9a-f]{6}$/i.test(txt)) {
          el.textContent = /[A-F]/.test(txt.slice(1)) ? color.toUpperCase() : color;
        }
      }
    }
    for (var e2 = 0; e2 < els.length; e2++) {
      var el2 = els[e2];
      if (el2.style && el2.style.length) {
        for (var p2 = 0; p2 < el2.style.length; p2++) {
          var prop2 = el2.style[p2];
          if (prop2 === '--i' || prop2 === '--k') {
            var v2 = String(el2.style.getPropertyValue(prop2) || '').trim();
            if (/^\d+$/.test(v2)) el2.style.setProperty(prop2, String(indice));
          }
        }
      }
      for (var b = 0; b < INDICE_ATTRS.length; b++) {
        if (el2.hasAttribute && el2.hasAttribute(INDICE_ATTRS[b])) el2.setAttribute(INDICE_ATTRS[b], String(indice));
      }
    }
  }

  function pintarMancha(cv, color, semilla) {
    var ctx = cv.getContext && cv.getContext('2d');
    if (!ctx) return;
    var w = cv.width || 0, h = cv.height || 0;
    if (!w || !h) {
      var r = cv.getBoundingClientRect ? cv.getBoundingClientRect() : { width: 0, height: 0 };
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = Math.max(64, Math.round((r.width || 80) * dpr));
      h = Math.max(64, Math.round((r.height || 80) * dpr));
      cv.width = w;
      cv.height = h;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    var rgb = aRgb(color);
    if (!rgb) return;
    var s = (semilla || 7) >>> 0;
    function rnd() { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }
    var cx = w / 2, cy = h / 2, R = Math.min(w, h) * 0.34;
    var tinta = rgb.join(',');
    ctx.globalCompositeOperation = 'source-over';
    for (var i = 0; i < 12; i++) {
      var ang = rnd() * 6.2832;
      var dist = rnd() * R * 0.32;
      var rr = R * (0.5 + rnd() * 0.45);
      var x = cx + Math.cos(ang) * dist;
      var y = cy + Math.sin(ang) * dist;
      var g = ctx.createRadialGradient(x, y, 0, x, y, rr);
      g.addColorStop(0, 'rgba(' + tinta + ',' + (0.12 + rnd() * 0.1).toFixed(3) + ')');
      g.addColorStop(0.62, 'rgba(' + tinta + ',' + (0.05 + rnd() * 0.05).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(' + tinta + ',0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      if (ctx.ellipse) ctx.ellipse(x, y, rr, rr * (0.8 + rnd() * 0.14), rnd() * 3.14, 0, 6.2832);
      else ctx.arc(x, y, rr, 0, 6.2832);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(' + tinta + ',0.26)';
    ctx.beginPath();
    if (ctx.ellipse) ctx.ellipse(cx, cy, R * 0.72, R * 0.62, 0.2, 0, 6.2832);
    else ctx.arc(cx, cy, R * 0.72, 0, 6.2832);
    ctx.fill();
  }

  function ajustesEspeciales(est, pal, visibles) {
    var esp = est.kit.especial;
    var n = visibles.length, i;
    if (esp === 'cerezos') {
      for (i = 0; i < n; i++) {
        var g = visibles[i];
        if (!g || g.tagName.toLowerCase() !== 'g') continue;
        var path = g.querySelector ? g.querySelector('path') : null;
        var ang = i * 360 / Math.max(1, n);
        g.setAttribute('transform', 'rotate(' + ang + ') translate(0 -6) scale(.8 1)');
        if (path) {
          path.style.setProperty('--i', String(i));
          path.setAttribute('fill', pal[i]);
        }
      }
    } else if (esp === 'gatsby') {
      var spread = 124;
      for (i = 0; i < n; i++) {
        var angG = n > 1 ? -spread / 2 + i * spread / (n - 1) : 0;
        visibles[i].style.setProperty('--gzvs-r', angG.toFixed(1) + 'deg');
        visibles[i].style.zIndex = String(1 + Math.round(n / 2 - Math.abs(i - (n - 1) / 2)));
      }
    } else if (esp === 'orbita') {
      for (i = 0; i < n; i++) {
        var s = visibles[i];
        s.style.setProperty('--a', (i * 360 / Math.max(1, n)) + 'deg');
        var b = s.querySelector ? s.querySelector('button') : null;
        if (b) b.style.setProperty('--i', String(i));
      }
    } else if (esp === 'paris') {
      for (i = 0; i < n; i++) {
        var bp = visibles[i];
        var u = (i + 0.5) / Math.max(1, n);
        var wireY = (2 + 136 * u * (1 - u)) / 90 * 5.5;
        bp.style.marginTop = (wireY - 1.2).toFixed(2) + 'rem';
        bp.style.setProperty('--np-drop', (1.3 + (i % 2) * 0.9).toFixed(2) + 'rem');
        bp.style.setProperty('--np-c', pal[i]);
      }
    } else if (esp === 'vaquera') {
      var radio = est.originales[0] && est.originales[0].style ? est.originales[0].style.getPropertyValue('--vq-r') : '';
      for (i = 0; i < n; i++) {
        var bv = visibles[i];
        var av = -90 + i * (360 / Math.max(1, n));
        bv.style.setProperty('--vq-a', av + 'deg');
        bv.setAttribute('data-vq-angle', String(av));
        if (radio) bv.style.setProperty('--vq-r', radio);
        bv.style.background = pal[i];
      }
    } else if (esp === 'cenicienta') {
      // El módulo pinta sus muestras con color-mix()/var() del tema: aquí se
      // fija el color concreto en el botón para que la paleta mande.
      for (i = 0; i < n; i++) {
        var liC = visibles[i];
        var bC = liC && liC.querySelector ? liC.querySelector('button') : null;
        if (!bC) continue;
        bC.style.background = pal[i];
        bC.setAttribute('data-cnc-color', pal[i]);
      }
    } else if (esp === 'premium') {
      for (i = 0; i < n; i++) {
        var c = pal[i];
        var rgbP = aRgb(c) || [0, 0, 0];
        var claro = '#' + rgbP.map(function (v) {
          var x = Math.round(v + (255 - v) * 0.42);
          return (x < 16 ? '0' : '') + x.toString(16);
        }).join('');
        visibles[i].style.background = 'linear-gradient(180deg, ' + claro + ', ' + c + ' 78%)';
      }
    } else if (esp === 'acuarela') {
      for (i = 0; i < n; i++) {
        var cv = visibles[i].querySelector ? visibles[i].querySelector('canvas') : null;
        if (cv) pintarMancha(cv, pal[i], 3422 + i * 2);
      }
    }
  }

  function bloquearClics(cont) {
    if (!cont || cont.__imVsClickBlock) return;
    cont.__imVsClickBlock = true;
    var fn = function (ev) {
      if (ev.__imVsInterno) return;
      var sec = cont.closest ? cont.closest('section') : null;
      if (!sec) return;
      var pal = parsearPaleta(sec.getAttribute(ATTR_PALETA) || '');
      if (!pal.length) return; // paleta del diseño: comportamiento original intacto
      ev.stopPropagation();
      ev.stopImmediatePropagation();
      if (ev.type === 'click' && ev.preventDefault) ev.preventDefault();
    };
    cont.addEventListener('click', fn, true);
    cont.addEventListener('keydown', fn, true);
  }

  /** Clic de confianza del runtime: pasa el bloqueo y detiene ciclos automáticos. */
  function clicInterno(el) {
    if (!el || !el.dispatchEvent) return;
    try {
      var ev = new MouseEvent('click', { bubbles: true, cancelable: true, view: window });
      ev.__imVsInterno = true;
      el.dispatchEvent(ev);
    } catch (e) {
      try {
        var ev2 = document.createEvent('MouseEvents');
        ev2.initEvent('click', true, true);
        ev2.__imVsInterno = true;
        el.dispatchEvent(ev2);
      } catch (e2) { /* sin clic interno */ }
    }
  }

  /**
   * Con una paleta propia los nombres de color del diseño ("Rosa palo",
   * "Obsidiana"…) ya no corresponden: las muestras pasan a llamarse Color 1…N
   * y los indicadores de "color elegido" siguen el primer color elegido.
   */
  function ajustarEtiquetas(est, pal, visibles, sec) {
    var clave = est.kit.clave;
    var doc = sec.ownerDocument || document;
    for (var i = 0; i < visibles.length; i++) {
      var it = visibles[i];
      if (!it || !it.querySelector) continue;
      var nom = 'Color ' + (i + 1);
      var lab = null;
      if (clave === 'acuarela') {
        var spans = it.querySelectorAll('span');
        for (var s = 0; s < spans.length; s++) {
          if (!/blot/.test(spans[s].getAttribute('class') || '') && (spans[s].textContent || '').trim()) lab = spans[s];
        }
      } else if (clave === 'aurum') lab = it.querySelector('.au-ve__nm');
      else if (clave === 'cenicienta') lab = it.querySelector('.cnc-ves__swname');
      else if (clave === 'charra') lab = it.querySelector('.ch35-ve__name');
      else if (clave === 'galaxia') lab = it.querySelector('.gx-ve__swname');
      else if (clave === 'metamorfosis') lab = it.querySelector('.mm-vest__name');
      else if (clave === 'neon') {
        var sn = it.querySelectorAll('span');
        for (var n = 0; n < sn.length; n++) if (sn[n].textContent && sn[n].textContent.trim()) lab = sn[n];
      } else if (clave === 'paris') lab = it.querySelector('.np-ve__bulb-name');
      else if (clave === 'prisma') lab = it.querySelector('.px12__nm');
      else if (clave === 'tropical') lab = it.querySelector('.ptr-ves__sw-name');
      if (lab) lab.textContent = nom;
      var btn = it.tagName && it.tagName.toLowerCase() === 'button' ? it : (it.querySelector ? it.querySelector('button') : null);
      if (btn && clave !== 'metamorfosis') btn.setAttribute('aria-label', nom);
      if (clave === 'metamorfosis') {
        var bp = it.querySelector('button.mm-vest__pick') || btn;
        if (bp) bp.setAttribute('aria-label', nom + ' ' + pal[i] + ', copiar código');
      }
      if (clave === 'cerezos') {
        var path = it.querySelector ? it.querySelector('path') : null;
        if (path) path.setAttribute('aria-label', nom);
      }
    }
    if (clave === 'galaxia') {
      var picked = sec.querySelector('[data-gx-picked]');
      if (picked) picked.textContent = 'Color 1';
      for (var g = 0; g < visibles.length; g++) {
        if (visibles[g] && visibles[g].setAttribute) visibles[g].setAttribute('aria-pressed', g === 0 ? 'true' : 'false');
      }
    } else if (clave === 'paris') {
      // El módulo pasea solo el foco entre focos: se detiene con un clic
      // interno en el primero y el indicador queda en el color elegido.
      if (!sec.__imVsAutoOff) {
        sec.__imVsAutoOff = true;
        clicInterno(visibles[0]);
      }
      var dotP = sec.querySelector('[data-np-dot]');
      var auraP = sec.querySelector('[data-np-aura]');
      var curP = sec.querySelector('[data-np-current]');
      if (dotP) dotP.style.backgroundColor = pal[0];
      if (auraP) auraP.style.backgroundColor = pal[0];
      if (curP) curP.textContent = 'Color 1';
    } else if (clave === 'vaquera') {
      if (!sec.__imVsAutoOff) {
        sec.__imVsAutoOff = true;
        clicInterno(visibles[0]);
      }
      sec.style.setProperty('--vq-sel', pal[0]);
      var nomV = sec.querySelector('[data-vq-name]');
      if (nomV) nomV.textContent = 'Color 1';
    } else if (clave === 'cerezos') {
      var pickC = sec.querySelector('[data-ck-pick]');
      if (pickC) {
        pickC.textContent = '';
        var chip = doc.createElement('span');
        chip.className = 'ck-ves__chip';
        chip.style.setProperty('--ck-chip', pal[0]);
        pickC.appendChild(chip);
        pickC.appendChild(doc.createTextNode('Color 1'));
      }
    }
  }

  function aplicarSeccion(sec) {
    if (!sec || !sec.getAttribute) return;
    var pal = parsearPaleta(sec.getAttribute(ATTR_PALETA) || '');
    if (!pal.length) return;
    var info = buscarKit(sec);
    if (!info || !info.items.length) return;
    var est = sec.__imVest;
    if (!est || est.cont !== info.cont || est.kit.clave !== info.kit.clave) {
      est = sec.__imVest = { kit: info.kit, cont: info.cont, originales: info.items.slice(), clones: [] };
    }
    bloquearClics(info.cont);
    var n = Math.max(1, Math.min(MAX, pal.length));
    var visibles = asegurarItems(est, n);
    for (var i = 0; i < n; i++) {
      if (!visibles[i]) break;
      aplicarColorEnItem(visibles[i], pal[i], i);
    }
    ajustesEspeciales(est, pal, visibles);
    ajustarEtiquetas(est, pal, visibles, sec);
    if (est.kit.especial === 'acuarela' && typeof ResizeObserver !== 'undefined' && !sec.__imVsRO) {
      var tm = 0;
      sec.__imVsRO = new ResizeObserver(function () {
        clearTimeout(tm);
        tm = setTimeout(function () { aplicarSeccion(sec); }, 320);
      });
      sec.__imVsRO.observe(sec);
    }
  }

  function aplicarTodo() {
    var secs = document.querySelectorAll('section[' + ATTR_PALETA + ']');
    for (var i = 0; i < secs.length; i++) {
      try { aplicarSeccion(secs[i]); } catch (e) { /* una sección no debe tumbar las demás */ }
    }
  }

  window.__imVestimentaPaletaAplicar = function (root) {
    try {
      if (!root || root === document) { aplicarTodo(); return; }
      if (root.nodeType === 1) {
        if (root.tagName && root.tagName.toLowerCase() === 'section') { aplicarSeccion(root); return; }
        if (root.closest) {
          var s = root.closest('section');
          if (s) { aplicarSeccion(s); return; }
        }
        var dentro = root.querySelectorAll ? root.querySelectorAll('section[' + ATTR_PALETA + ']') : [];
        for (var i = 0; i < dentro.length; i++) aplicarSeccion(dentro[i]);
        return;
      }
      aplicarTodo();
    } catch (e) { /* noop */ }
  };

  var intentos = [0, 150, 500, 1100, 2200, 3800];
  for (var k = 0; k < intentos.length; k++) {
    (function (ms) { setTimeout(aplicarTodo, ms); })(intentos[k]);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', aplicarTodo);
  window.addEventListener('load', aplicarTodo);
}

/** Código JS del runtime, listo para meter dentro de un <script>. */
export function textoRuntimeVestimenta() {
  return '(' + runtimeVestimentaPaleta.toString() + ')();';
}
