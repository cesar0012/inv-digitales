/**
 * Cómo se comparte una invitación: el mensaje y los enlaces de WhatsApp,
 * Facebook y X. Lo usan la pantalla "Invitación lista" y la ventana de
 * compartir del panel.
 */
export const enlacesParaCompartir = (publicUrl: string, eventType: string) => {
  const texto = encodeURIComponent(`¡Te invito a mi ${eventType}! 🎉\n\nHaz clic aquí para ver la invitación:`);
  const url = encodeURIComponent(publicUrl);
  return {
    whatsapp: `https://wa.me/?text=${texto}%20${url}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${url}`,
    twitter: `https://twitter.com/intent/tweet?text=${texto}&url=${url}`
  };
};
