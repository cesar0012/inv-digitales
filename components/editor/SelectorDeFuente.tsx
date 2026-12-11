import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface OpcionDeFuente {
  value: string;
  /** El nombre de la fuente, tal como se lee. */
  nombre: string;
  /** Frase corta que la describe. Va en la letra de la interfaz. */
  ayuda?: string;
  /** Si el nombre no va en la propia opción (p. ej. "Como en el diseño"), la
   *  fuente con la que sí debe verse. Si falta, es la de `value`. */
  muestra?: string;
}

/** Cómo se escribe una fuente en CSS, con su repuesto si no carga. */
const letraDe = (fuente: string | undefined, generica: string) => (fuente ? `'${fuente.replace(/'/g, '')}', ${generica}` : undefined);

interface Posicion { left: number; width: number; top?: number; bottom?: number; maxHeight: number }

/**
 * Selector de fuentes de la barra lateral del editor.
 *
 * Cada opción se ve escrita en su propia fuente, para conocerla antes de
 * elegirla. Un menú nativo no sirve: en el celular ignora por completo la
 * letra de cada opción y, en el escritorio, solo las distingue si esa fuente
 * ya estaba cargada en la página (solo se cargaban las elegidas).
 *
 * La lista se dibuja fuera de la barra lateral, por encima de todo: así no la
 * corta el desplazamiento del panel ni la tapa nada, también en el celular.
 * El teclado funciona como en un menú nativo: flechas para moverse, Enter
 * para elegir, Esc para cerrar.
 */export const SelectorDeFuente: React.FC<{
  id: string;
  opciones: OpcionDeFuente[];
  valor: string;
  /** Repuesto si la fuente no carga: serif para títulos, sans-serif para textos. */
  generica: string;
  alElegir: (valor: string) => void;
  /** Se avisa una sola vez por selector, al abrirlo por primera vez (ahí se
   *  cargan las fuentes: no al entrar al editor, que casi nadie las usa). */
  alAbrir?: () => void;
}> = ({ id, opciones, valor, generica, alElegir, alAbrir }) => {
  const boton = useRef<HTMLButtonElement | null>(null);
  const lista = useRef<HTMLUListElement | null>(null);
  const [abierta, setAbierta] = useState(false);
  const [posicion, setPosicion] = useState<Posicion | null>(null);
  const [activa, setActiva] = useState(0);
  const avisado = useRef(false);
  const abrioCon = useRef<Event | null>(null);

  const indiceDe = (v: string) => Math.max(0, opciones.findIndex((o) => o.value === v));
  const elegida = opciones[indiceDe(valor)] || opciones[0];

  /** Dónde va la lista: debajo del botón, o encima si abajo no cabe. */
  const situar = (): Posicion => {
    const r = boton.current!.getBoundingClientRect();
    const margen = 8;
    const altoMaximo = 300;
    const abajo = window.innerHeight - r.bottom - margen;
    const arriba = r.top - margen;
    const left = Math.max(margen, Math.min(r.left, window.innerWidth - r.width - margen));
    if (abajo >= 160 || abajo >= arriba) {
      return { left, width: r.width, top: r.bottom + 6, maxHeight: Math.max(120, Math.min(altoMaximo, abajo)) };
    }
    return { left, width: r.width, bottom: window.innerHeight - r.top + 6, maxHeight: Math.max(120, Math.min(altoMaximo, arriba)) };
  };

  const abrir = (evento?: Event) => {
    if (!avisado.current) { avisado.current = true; alAbrir?.(); }
    // La tecla que abre no debe mover también el resaltado (le llega a la
    // lista en cuanto esta aparece).
    abrioCon.current = evento ?? null;
    setActiva(indiceDe(valor));
    setPosicion(situar());
    setAbierta(true);
  };
  const cerrar = (volverAlBoton = false) => {
    setAbierta(false);
    if (volverAlBoton) boton.current?.focus();
  };
  const elegir = (opcion: OpcionDeFuente) => {
    alElegir(opcion.value);
    cerrar(true);
  };

  useEffect(() => {
    if (!abierta) return;
    // Si la página se mueve, la lista se cierra: su lugar ya no corresponde.
    // (Desplazarse dentro de ella no cuenta.)
    const seMovio = (e: Event) => { if (!lista.current?.contains(e.target as Node)) cerrar(); };
    const tecla = (e: KeyboardEvent) => {
      if (e === abrioCon.current) return;
      if (e.key === 'Escape') { e.preventDefault(); cerrar(true); return; }
      if (e.key === 'Tab') { cerrar(); return; }
      const total = opciones.length;
      let destino = activa;
      if (e.key === 'ArrowDown') destino = (activa + 1) % total;
      else if (e.key === 'ArrowUp') destino = (activa - 1 + total) % total;
      else if (e.key === 'Home') destino = 0;
      else if (e.key === 'End') destino = total - 1;
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); elegir(opciones[activa]); return; }
      else return;
      e.preventDefault();
      setActiva(destino);
    };
    document.addEventListener('keydown', tecla);
    window.addEventListener('resize', seMovio);
    window.addEventListener('scroll', seMovio, true);
    return () => {
      document.removeEventListener('keydown', tecla);
      window.removeEventListener('resize', seMovio);
      window.removeEventListener('scroll', seMovio, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierta, activa, opciones]);

  // La opción resaltada siempre a la vista (la elegida puede quedar abajo).
  useEffect(() => {
    if (abierta) lista.current?.querySelector('[data-resaltada="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [abierta, activa]);

  return (
    <>
      <button
        type="button"
        id={id}
        ref={boton}
        aria-haspopup="listbox"
        aria-expanded={abierta}
        aria-controls={abierta ? `${id}-lista` : undefined}
        aria-activedescendant={abierta ? `${id}-opcion-${activa}` : undefined}
        onClick={() => (abierta ? cerrar() : abrir())}
        onKeyDown={(e) => {
          if (!abierta && ['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); abrir(e.nativeEvent); }
        }}
        className="w-full flex items-center justify-between gap-2 bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-2 text-sm text-gray-800 focus:outline-none focus:border-pink-400 focus:ring-1 focus:ring-pink-400 cursor-pointer text-left"
      >
        <span className="min-w-0">
          <span className="block truncate" style={{ fontFamily: letraDe(elegida.muestra ?? elegida.value, generica) }}>{elegida.nombre}</span>
          {elegida.ayuda && <span className="block text-[11px] leading-tight text-gray-500">{elegida.ayuda}</span>}
        </span>
        <ChevronDown className={`w-4 h-4 text-gray-400 shrink-0 transition-transform ${abierta ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {abierta && posicion && createPortal(
        <>
          {/* Un toque en cualquier otro lado cierra la lista, sin llegar a lo de
              abajo. Va sobre toda la página a propósito: la vista previa es otro
              documento y un clic ahí nunca le llegaría a esta página. */}
          <div className="fixed inset-0 z-[199]" onPointerDown={() => cerrar()} aria-hidden="true" />
          <ul
            ref={lista}
            id={`${id}-lista`}
            role="listbox"
            aria-labelledby={id}
            style={{ position: 'fixed', left: posicion.left, width: posicion.width, top: posicion.top, bottom: posicion.bottom, maxHeight: posicion.maxHeight }}
            className="z-[200] overflow-y-auto overscroll-contain bg-white border border-gray-200 rounded-lg shadow-xl py-1"
          >
          {opciones.map((opcion, i) => (
            <li
              key={opcion.value || 'diseno'}
              id={`${id}-opcion-${i}`}
              role="option"
              aria-selected={opcion.value === valor}
              data-resaltada={i === activa || undefined}
              // Al moverse el ratón (no al aparecer la lista debajo de un ratón
              // quieto: el resaltado saltaría solo y el teclado partiría de ahí).
              onMouseMove={() => { if (activa !== i) setActiva(i); }}
              // Sin quitarle el foco al botón: el teclado sigue mandando.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => elegir(opcion)}
              className={`flex items-center gap-2 px-2.5 py-2 cursor-pointer ${i === activa ? 'bg-pink-50' : ''}`}
            >
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] leading-tight text-gray-800 truncate" style={{ fontFamily: letraDe(opcion.muestra ?? opcion.value, generica) }}>{opcion.nombre}</span>
                {opcion.ayuda && <span className="block text-[11px] leading-tight text-gray-500 mt-0.5">{opcion.ayuda}</span>}
              </span>
              {opcion.value === valor && <Check className="w-4 h-4 text-pink-600 shrink-0" aria-label="Elegida" />}
            </li>
          ))}
          </ul>
        </>,
        document.body
      )}
    </>
  );
};
