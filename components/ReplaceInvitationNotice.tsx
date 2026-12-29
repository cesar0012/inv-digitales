import React, { useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useLanguage } from '../i18n';

interface Props {
  /** Enlace que hoy está publicado y dejaría de abrir si se reemplaza. */
  enlaceAnterior: string;
  /** Guarda el diseño como invitación guardada (privada), sin tocar lo publicado. */
  onGuardar: () => void;
  /** Guarda el diseño y además lo destaca, reemplazando el enlace publicado. */
  onReemplazar: () => void;
  onSeguirSinGuardar: () => void;
}

/**
 * Aparece al guardar un borrador cuando el plan ya tiene una invitación
 * destacada. Ahora hay dos caminos claros: Guardar (se queda en Guardadas sin
 * tocar el enlace público) o Guardar y reemplazar (la nueva pasa a ser la
 * destacada). Un toque accidental nunca reemplaza el enlace.
 */
export const ReplaceInvitationNotice: React.FC<Props> = ({ enlaceAnterior, onGuardar, onReemplazar, onSeguirSinGuardar }) => {
  const { t } = useLanguage();

  // El foco y la tecla Esc van a la opción segura: seguir editando.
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

        <div className="px-6 py-5 space-y-4">
          <div className="rounded-2xl border border-pink-100 bg-pink-50/60 p-4">
            <p className="text-sm font-semibold text-gray-800">{t('ready.replace.save')}</p>
            <p className="text-sm text-gray-500 mt-1">{t('ready.replace.saveHint')}</p>
          </div>
          <div className="rounded-2xl border border-pink-100 p-4">
            <label className="text-sm font-medium text-gray-600 block mb-2" htmlFor="aviso-reemplazo-enlace">{t('ready.replace.currentLink')}</label>
            <input
              id="aviso-reemplazo-enlace"
              type="text"
              value={enlaceAnterior}
              readOnly
              onFocus={(e) => e.target.select()}
              className="w-full bg-pink-50 border border-pink-200 rounded-xl px-4 py-3 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-pink-200"
            />
            <p className="text-sm text-gray-500 mt-2">{t('ready.replace.confirmHint')}</p>
            <p className="text-xs text-gray-400 mt-1">{t('ready.replace.recover')}</p>
          </div>
        </div>

        <div className="px-6 py-4 bg-pink-50 border-t border-pink-100 flex flex-col gap-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onGuardar}
              className="inline-flex items-center justify-center px-5 py-3 bg-white border border-pink-300 text-pink-700 hover:bg-pink-50 rounded-xl text-sm font-semibold transition-colors"
            >
              {t('ready.replace.saveButton')}
            </button>
            <button
              type="button"
              onClick={onReemplazar}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 bg-pink-600 hover:bg-pink-700 text-white rounded-xl text-sm font-semibold transition-colors shadow-sm"
            >
              <AlertTriangle className="w-4 h-4" />
              {t('ready.replace.confirm')}
            </button>
          </div>
          <button
            type="button"
            onClick={onSeguirSinGuardar}
            autoFocus
            className="w-full inline-flex items-center justify-center px-5 py-2.5 text-pink-700 hover:text-pink-900 rounded-xl text-sm font-medium transition-colors"
          >
            {t('ready.replace.later')}
          </button>
        </div>
      </div>
    </div>
  );
};
