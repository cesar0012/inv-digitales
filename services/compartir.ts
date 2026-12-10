/**
 * Cómo se comparte una invitación: el mensaje y los enlaces de WhatsApp,
 * Facebook y X. Lo usan la pantalla "Invitación lista" y la ventana de
 * compartir del panel.
 * En inglés (`lang = 'en'`) el mensaje y el nombre del evento van en inglés.
 */
import { eventLabel, Lang } from '../i18n';

export const enlacesParaCompartir = (publicUrl: string, eventType: string, lang: Lang = 'es') => {
  const nombre = (lang === 'en' ? eventLabel(eventType, lang) : eventType).trim();
  const saludo = !nombre ? (lang === 'en' ? "You're invited!" : '¡Te invito!')
    : lang === 'en' ? `You're invited to my ${nombre}!` : `¡Te invito a mi ${nombre}!`;
  const aviso = lang === 'en'
    ? `${saludo} 🎉\n\nClick here to view the invitation:`
    : `${saludo} 🎉\n\nHaz clic aquí para ver la invitación:`;
  const texto = encodeURIComponent(aviso);
  const url = encodeURIComponent(publicUrl);
  return {
    whatsapp: `https://wa.me/?text=${texto}%20${url}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${url}`,
    twitter: `https://twitter.com/intent/tweet?text=${texto}&url=${url}`
  };
};
