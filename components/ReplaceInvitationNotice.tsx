import React, { useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useLanguage } from '../i18n';

interface Props {
  /** Enlace que hoy está publicado y dejaría de abrir. */
  enlaceAnterior: string;
  onReemplazar: () => void;
  onSeguirSinGuardar: () => void;
}

/**
 * "¿Publicar este diseño?": aparece cuando se va a guardar un diseño nuevo y
 * el plan ya tiene una invitación publicada. Guardar publica el enlace nuevo y
 * deja sin abrir el anterior, así que no se hace sin avisar.
 */
export const ReplaceInvitationNotice: React.FC<Props> = ({ enlaceAnterior, onReemplazar, onSeguirSinGuardar }) => {
  const { t } = useLanguage();

  // Un toque accidental no debería reemplazar el enlace publicado: por eso el
  // foco y la tecla Esc van a "seguir sin guardar".
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onSeguirSinGuardar(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onSeguirSinGuardar]);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" role="dialog" aria-modal="true" aria-labelledby="aviso-reemplazo-titulo">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden border border-pink-100">
        <div className="px-6 pt-7 pb-5 text-center bg-pink-50 border-b border-pink-100">
          <div className="w-14 h-14 rounded-2xl mx-auto mb-3 bg-white shadow-lg shadow-pink-500/15 flex items-center justify-center">
            <AlertTriangle className="w-7 h-7 text-pink-600" aria-hidden="true" />
          </div>
          <h2 id="aviso-reemplazo-titulo" className="font-display text-2xl sm:text-3xl font-semibold text-gray-800">{t('ready.replace.title')}</h2>
          <p className="text-sm text-gray-500 mt-2">{t('ready.replace.text')}</p>
        </div>

        <div className="px-6 py-5 space-y-3">
          <label className="text-sm font-medium text-gray-600 block" htmlFor="aviso-reemplazo-enlace">{t('ready.replace.currentLink')}</label>
          <input
            id="aviso-reemplazo-enlace"
            type="text"
            value={enlaceAnterior}
            readOnly
            onFocus={(e) => e.target.select()}
            className="w-full bg-pink-50 border border-pink-200 rounded-xl px-4 py-3 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-pink-200"
          />
          <p className="text-sm text-gray-500">{t('ready.replace.recover')}</p>
        </div>

        <div className="px-6 py-4 bg-pink-50 border-t border-pink-100 flex flex-col-reverse sm:flex-row sm:items-center gap-3">
          <button
            type="button"
            onClick={onSeguirSinGuardar}
            autoFocus
            className="inline-flex items-center justify-center px-5 py-3 bg-white border border-pink-200 text-pink-700 hover:bg-pink-50 rounded-xl text-sm font-medium transition-colors"
          >
            {t('ready.replace.later')}
          </button>
          <button
            type="button"
            onClick={onReemplazar}
            className="sm:ml-auto inline-flex items-center justify-center gap-2 px-5 py-3 bg-pink-600 hover:bg-pink-700 text-white rounded-xl text-sm font-semibold transition-colors shadow-sm"
          >
            <AlertTriangle className="w-4 h-4" />
            {t('ready.replace.confirm')}
          </button>
        </div>
      </div>
    </div>
  );
};
