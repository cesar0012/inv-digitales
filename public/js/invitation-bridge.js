/*
 * Puente entre una invitación y la app de invitaciones (RSVP).
 *
 * La invitación se muestra dentro de la app en un iframe (su enlace termina en
 * ?embed=true). Este script, común a todos los diseños, hace tres cosas:
 *   1. Avisa que la invitación está lista (INVITATION_READY).
 *   2. Informa su altura (INVITATION_RESIZE) para que la app ajuste el iframe
 *      y no haya doble scroll.
 *   3. Cuando el invitado oprime «Confirmar asistencia», avisa a la app
 *      (OPEN_RSVP). Un aviso por clic o por activación con teclado. El clic no
 *      confirma nada: el formulario y el registro los pone la app.
 * Si la app manda el estado del RSVP (RSVP_STATE / RSVP_CONFIRMED), el botón se
 * acomoda: se desactiva si ya no se puede responder y cambia de texto cuando
 * la respuesta ya quedó guardada.
 *
 * Abierta directo en una pestaña (sin iframe) o sin ?embed=true no hace nada:
 * ahí la invitación solo muestra el aviso del enlace personal.
 *
 * Nunca viajan aquí tokens, teléfonos, nombres ni correos.
 */
(() => {
  if (window.__rsvpPuente) return;
  window.__rsvpPuente = true;

  const APP = "https://app.invitacionesmodernas.com";
  const html = document.documentElement;
  if (html.getAttribute("data-rsvp-embed") !== "1" || window.parent === window) return;

  const enviar = (mensaje) => window.parent.postMessage(mensaje, APP);
  const textos = /^en\b/i.test(html.lang || "")
    ? { confirmar: "Confirm attendance", modificar: "Modify my response", cerrado: "The deadline to confirm has passed." }
    : { confirmar: "Confirmar asistencia", modificar: "Modificar mi respuesta", cerrado: "El plazo para confirmar ha terminado." };

  // Estado que manda la app: pending | confirmed | declined | closed | disabled.
  function pintar(estado, puede) {
    for (const seccion of document.querySelectorAll("[data-rsvp-comun]")) {
      const boton = seccion.querySelector('[data-action="open-rsvp"]');
      if (!boton) continue;
      const etiqueta = boton.querySelector("[data-rsvp-label]");
      const nota = seccion.querySelector("[data-rsvp-note]");
      const responde = puede && (estado === "pending" || estado === "confirmed" || estado === "declined");
      // Cerrado o sin permiso: el botón se oculta (ver los estilos de la sección).
      seccion.removeAttribute("data-rsvp-estado");
      if (estado === "closed" || estado === "disabled") seccion.setAttribute("data-rsvp-estado", estado === "closed" ? "cerrado" : "desactivado");
      boton.disabled = !responde;
      if (etiqueta && estado) etiqueta.textContent = estado === "pending" ? textos.confirmar : textos.modificar;
      if (nota && estado === "closed") nota.textContent = textos.cerrado;
    }
  }

  for (const boton of document.querySelectorAll('[data-rsvp-comun] [data-action="open-rsvp"]')) {
    boton.addEventListener("click", (evento) => {
      evento.preventDefault();
      if (boton.disabled) return;
      enviar({ type: "OPEN_RSVP" });
    });
  }

  // Altura natural del contenido: el cuerpo de la invitación con su margen.
  // (La del documento no sirve: nunca baja del alto que ya tenga el iframe.)
  let anterior = 0;
  let pendiente = false;
  function medir() {
    pendiente = false;
    const cuerpo = document.body ? document.body.getBoundingClientRect() : null;
    if (!cuerpo) return;
    const margen = parseFloat(getComputedStyle(document.body).marginBottom) || 0;
    const altura = Math.ceil(cuerpo.height + margen);
    if (altura > 0 && altura !== anterior) {
      anterior = altura;
      enviar({ type: "INVITATION_RESIZE", height: altura });
    }
  }
  const programar = () => {
    if (pendiente) return;
    pendiente = true;
    requestAnimationFrame(medir);
  };
  if ("ResizeObserver" in window && document.body) {
    const observador = new ResizeObserver(programar);
    observador.observe(document.body);
    observador.observe(document.documentElement);
  }
  window.addEventListener("load", programar);
  window.addEventListener("resize", programar);
  // Fuentes e imágenes tardías cambian la altura sin avisar: se re-mide unas veces.
  [400, 1200, 3000].forEach((ms) => setTimeout(programar, ms));

  // Solo se obedece a la app, y solo si el mensaje viene del iframe que la contiene.
  window.addEventListener("message", (evento) => {
    if (evento.origin !== APP || evento.source !== window.parent) return;
    const datos = evento.data;
    if (!datos || typeof datos !== "object") return;
    if (datos.type === "RSVP_STATE") pintar(String(datos.status || ""), datos.canRespond === true);
    else if (datos.type === "RSVP_CONFIRMED") pintar("confirmed", datos.canRespond !== false);
  });

  enviar({ type: "INVITATION_READY" });
  medir();
})();
