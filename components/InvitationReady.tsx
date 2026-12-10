import React, { useEffect, useState } from 'react';
import { Copy, Check, ExternalLink, Pencil, LayoutDashboard, Share2 } from 'lucide-react';
import { archivoPublico } from '../services/publicUrl';
import { enlacesParaCompartir } from '../services/compartir';
import { useLanguage } from '../i18n';

interface Props {
  publicUrl: string;
  /** Tipo de evento, para el mensaje al compartir ("Boda", "XV Años"…). */
  eventType: string;
  onSeguirEditando: () => void;
  onMisInvitaciones: () => void;
}

/**
 * "¡Tu invitación está lista!": lo que se ve al crear una invitación. Trae el
 * enlace público y los botones para compartirlo, que antes solo aparecían en
 * el panel (y había que encontrarlos).
 */
export const InvitationReady: React.FC<Props> = ({ publicUrl, eventType, onSeguirEditando, onMisInvitaciones }) => {
  const { t, lang } = useLanguage();
  const [copiado, setCopiado] = useState(false);
  const enlaces = enlacesParaCompartir(publicUrl, eventType, lang);

  // El botón principal es "Seguir editando": un toque accidental no debería
  // quitársela a quien está leyendo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onSeguirEditando(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onSeguirEditando]);

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch (err) {
      console.error('Error al copiar:', err);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" role="dialog" aria-modal="true" aria-labelledby="invitacion-lista-titulo">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden border border-pink-100">
        <div className="relative px-6 pt-7 pb-5 text-center bg-pink-50 border-b border-pink-100">
          <button
            type="button"
            onClick={onSeguirEditando}
            aria-label={t('ready.close')}
            className="absolute top-4 right-4 p-2 hover:bg-pink-100 rounded-xl transition-colors"
          >
            <span aria-hidden="true" className="block w-5 h-5 text-gray-500 text-xl leading-none">&times;</span>
          </button>
          <img src={archivoPublico('icon-192.png')} alt="" width="56" height="56" className="w-14 h-14 rounded-2xl mx-auto mb-3 shadow-lg shadow-pink-500/15" />
          <h2 id="invitacion-lista-titulo" className="font-display text-2xl sm:text-3xl font-semibold text-gray-800">{t('ready.title')}</h2>
          <p className="text-sm text-gray-500 mt-1">{t('ready.subtitle')}</p>
        </div>

        <div className="px-6 py-5 space-y-5">
          <div>
            <label className="text-sm font-medium text-gray-600 mb-2 block" htmlFor="invitacion-lista-enlace">{t('ready.link')}</label>
            <div className="flex items-center gap-2">
              <input
                id="invitacion-lista-enlace"
                type="text"
                value={publicUrl}
                readOnly
                onFocus={(e) => e.target.select()}
                className="flex-1 min-w-0 bg-pink-50 border border-pink-200 rounded-xl px-4 py-3 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-pink-200"
              />
              <button
                type="button"
                onClick={copiar}
                className={`flex items-center gap-2 px-4 py-3 rounded-xl font-medium transition-colors shrink-0 ${copiado ? 'bg-green-600 text-white' : 'bg-pink-600 text-white hover:bg-pink-700'}`}
              >
                {copiado ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span className="text-sm">{copiado ? t('share.copied') : t('share.copy')}</span>
              </button>
            </div>
          </div>

          <div>
            <p className="text-sm font-medium text-gray-600 mb-3">{t('ready.shareIn')}</p>
            <div className="grid grid-cols-3 gap-3">
              <a
                href={enlaces.whatsapp}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col items-center gap-2 p-4 bg-green-50 hover:bg-green-100 border border-green-200 rounded-xl transition-colors"
              >
                <Share2 className="w-6 h-6 text-green-600" />
                <span className="text-sm font-medium text-green-700">WhatsApp</span>
              </a>
              <a
                href={enlaces.facebook}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col items-center gap-2 p-4 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-xl transition-colors"
              >
                <Share2 className="w-6 h-6 text-blue-600" />
                <span className="text-sm font-medium text-blue-700">Facebook</span>
              </a>
              <a
                href={enlaces.twitter}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col items-center gap-2 p-4 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-xl transition-colors"
              >
                <Share2 className="w-6 h-6 text-sky-600" />
                <span className="text-sm font-medium text-sky-700">X</span>
              </a>
            </div>
          </div>

          <p className="text-xs text-gray-500 text-center">{t('ready.note')}</p>
        </div>

        <div className="px-6 py-4 bg-pink-50 border-t border-pink-100 flex flex-col-reverse sm:flex-row sm:items-center gap-3">
          <button
            type="button"
            onClick={onMisInvitaciones}
            className="sm:mr-auto inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium text-gray-600 hover:text-pink-700 rounded-xl transition-colors"
          >
            <LayoutDashboard className="w-4 h-4" />
            {t('ready.mine')}
          </button>
          <a
            href={publicUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 px-4 py-3 bg-white border border-pink-200 text-pink-700 hover:bg-pink-50 rounded-xl text-sm font-medium transition-colors"
          >
            <ExternalLink className="w-4 h-4" />
            {t('ready.view')}
          </a>
          <button
            type="button"
            onClick={onSeguirEditando}
            autoFocus
            className="inline-flex items-center justify-center gap-2 px-5 py-3 bg-pink-600 hover:bg-pink-700 text-white rounded-xl text-sm font-semibold transition-colors shadow-sm"
          >
            <Pencil className="w-4 h-4" />
            {t('ready.edit')}
          </button>
        </div>
      </div>
    </div>
  );
};
