import React from 'react';
import { X, Share2, ExternalLink, Copy, Check, Lock } from 'lucide-react';
import { useLanguage, eventLabel } from '../i18n';

interface InvitationPreviewModalProps {
  slug?: string;
  publicUrl?: string;
  previewUrl?: string;
  eventType: string;
  /** false = guardada o borrador: solo visible para su dueño, sin enlace público. */
  isPublic?: boolean;
  onClose: () => void;
  onShare?: () => void;
}

export const InvitationPreviewModal: React.FC<InvitationPreviewModalProps> = ({
  slug,
  publicUrl,
  previewUrl,
  eventType,
  isPublic = true,
  onClose,
  onShare
}) => {
  const [copied, setCopied] = React.useState(false);
  const { t, lang } = useLanguage();
  const puedeCompartir = isPublic && !!publicUrl && !!onShare;

  const handleCopyUrl = async () => {
    if (!publicUrl) return;
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Error al copiar:', err);
    }
  };

  const handleOpenInNewTab = () => {
    if (publicUrl) window.open(publicUrl, '_blank');
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="w-full h-full max-w-6xl max-h-[95vh] bg-white rounded-2xl shadow-2xl flex flex-col overflow-hidden m-4">
        
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 bg-gradient-to-r from-pink-50 to-rose-50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-gradient-to-br from-pink-500 to-rose-500 rounded-xl flex items-center justify-center">
              <span className="text-white text-lg">✓</span>
            </div>
            <div>
              <h2 className="text-lg font-semibold text-gray-800">{t('dash.preview')}</h2>
              <p className="text-sm text-gray-500">{eventLabel(eventType, lang)}</p>
            </div>
            {!isPublic && (
              <span className="ml-1 inline-flex items-center gap-1 text-[11px] bg-white text-pink-700 border border-pink-200 px-2.5 py-1 rounded-full font-semibold">
                <Lock className="w-3 h-3" /> {t('dash.private')}
              </span>
            )}
          </div>
          
          <div className="flex items-center gap-2">
            {puedeCompartir && (
              <button
                onClick={onShare}
                className="flex items-center gap-2 px-4 py-2 bg-pink-600 text-white rounded-xl font-medium hover:bg-pink-700 transition-all shadow-lg shadow-pink-500/25"
              >
                <Share2 className="w-4 h-4" />
                <span>{t('dash.share')}</span>
              </button>
            )}
            <button
              onClick={onClose}
              className="p-2 hover:bg-gray-100 rounded-xl transition-colors"
              aria-label={t('ready.close')}
            >
              <X className="w-5 h-5 text-gray-500" />
            </button>
          </div>
        </div>

        <div className="flex-1 bg-gray-100 p-4 overflow-hidden">
          <div className="w-full h-full bg-white rounded-xl shadow-lg overflow-hidden">
            <iframe
              src={previewUrl || publicUrl}
              className="w-full h-full border-0"
              title={t('dash.viewInvitation')}
            />
          </div>
        </div>

        <div className="px-6 py-4 border-t border-gray-100 bg-gray-50">
          {puedeCompartir ? (
            <div className="flex items-center gap-3">
              <div className="flex-1 flex items-center gap-2 bg-white border border-gray-200 rounded-xl px-4 py-2">
                <span className="text-sm text-gray-500 truncate flex-1">{publicUrl}</span>
              </div>
              <button
                onClick={handleCopyUrl}
                className="flex items-center gap-2 px-4 py-2 bg-white border border-gray-200 hover:bg-gray-50 rounded-xl transition-colors"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4 text-green-500" />
                    <span className="text-sm text-green-600">{t('share.copied')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 text-gray-500" />
                    <span className="text-sm text-gray-600">{t('share.copy')}</span>
                  </>
                )}
              </button>
              <button
                onClick={handleOpenInNewTab}
                className="flex items-center gap-2 px-4 py-2 bg-white border border-gray-200 hover:bg-gray-50 rounded-xl transition-colors"
              >
                <ExternalLink className="w-4 h-4 text-gray-500" />
                <span className="text-sm text-gray-600">{t('dash.newTab')}</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-sm text-gray-500">
              <Lock className="w-4 h-4 text-pink-500 shrink-0" />
              <span>{t('dash.privateNotice')}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
