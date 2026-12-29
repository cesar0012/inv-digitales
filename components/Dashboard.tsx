import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FileText, Plus, Eye, Loader2, AlertCircle, ArrowRight, Share2,
  LogOut, Package, Pencil, Star, Trash2, Check, Lock, Save,
  Zap, RefreshCw, Clock3, Languages, LayoutGrid
} from 'lucide-react';
import { getUser, activateInvitation, deleteInvitation, discardInvitationDraft } from '../services/apiService';
import { useAuth } from '../contexts/AuthContext';
import { InvitationPreviewModal } from './InvitationPreviewModal';
import { ShareModal } from './ShareModal';
import { UserWithInvitations, InvitationFile } from '../types';
import { useLanguage, Lang, eventLabel } from '../i18n';
import { LOGOUT_URL, NO_SESSION_URL, salirDelGenerador } from '../services/noSessionRedirect';
import { archivoPublico, enlacePublicoDe, enlaceAlCatalogo } from '../services/publicUrl';

// Etiquetas de plan (la marca visual la lleva el rosa/rose del sitio;
// el chip mantiene un tono suave por plan solo como identificador).
const PLAN_STYLE: Record<string, { label: string; labelEn: string; tag: string; chip: string }> = {
  premium: { label: 'Premium', labelEn: 'Premium', tag: 'from-amber-400 to-pink-400', chip: 'bg-amber-50 text-amber-700 border-amber-200' },
  catalogo: { label: 'Catálogo', labelEn: 'Catalog', tag: 'from-pink-400 to-rose-400', chip: 'bg-pink-50 text-pink-700 border-pink-200' },
  creativa: { label: 'Creativa', labelEn: 'Creative', tag: 'from-pink-500 to-rose-500', chip: 'bg-rose-50 text-rose-700 border-rose-200' },
  standard: { label: 'Estándar', labelEn: 'Standard', tag: 'from-fuchsia-400 to-pink-400', chip: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200' },
  basic: { label: 'Básico', labelEn: 'Basic', tag: 'from-rose-300 to-pink-300', chip: 'bg-rose-50 text-gray-600 border-rose-200' }
};
// El mismo plan puede llegar con el código de Laravel ("catalog", "creative") o
// con el del generador ("catalogo", "creativa"): ambos tienen su estilo.
const EQUIVALENTES_DE_PLAN: Record<string, string> = {
  catalog: 'catalogo', catalogs: 'catalogo', catalogue: 'catalogo',
  creative: 'creativa', creativo: 'creativa',
  estandar: 'standard', 'estándar': 'standard',
  basico: 'basic', 'básico': 'basic', basica: 'basic'
};
const estiloDePlan = (slug: string) => {
  const clave = String(slug || '').toLowerCase();
  const equivalente = EQUIVALENTES_DE_PLAN[clave] || clave;
  return { estilo: PLAN_STYLE[equivalente] || PLAN_STYLE.basic, conocido: !!PLAN_STYLE[equivalente] };
};
const planStyle = (slug: string) => estiloDePlan(slug).estilo;
// Nombre del plan: el que le puso el administrador cuando su código no es de un
// plan conocido (antes esos salían como "Básico").
const nombreDePlan = (plan: { plan_slug?: string; plan_name?: string }, lang: Lang) => {
  const { estilo, conocido } = estiloDePlan(plan?.plan_slug || '');
  return conocido ? (lang === 'en' ? estilo.labelEn : estilo.label) : (plan?.plan_name || estilo.label);
};

export const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const { user: authUser, logout, token } = useAuth();
  const { lang, setLang, t } = useLanguage();
  const [userData, setUserData] = useState<UserWithInvitations | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  // Vista previa: las destacadas se pueden compartir; las guardadas y los
  // borradores son privados y no muestran enlace público.
  const [previewInvitation, setPreviewInvitation] = useState<{ inv: InvitationFile; publica: boolean } | null>(null);
  const [shareInvitation, setShareInvitation] = useState<InvitationFile | null>(null);
  const [actionLoadingId, setActionLoadingId] = useState<number | string | null>(null);
  // Qué se está confirmando: eliminar una invitación completa o descartar
  // solo los cambios sin guardar de una invitación guardada/destacada.
  const [confirmDelete, setConfirmDelete] = useState<{
    clave: string;
    inv: InvitationFile;
    accion: 'eliminar' | 'descartar';
  } | null>(null);
  // El botón fijo del catálogo entra cuando el enlace de arriba (el de debajo
  // de "Crear nueva invitación") sale de la pantalla: siempre hay un acceso al
  // catálogo a la vista, y nada queda tapado mientras el de arriba se ve.
  const [enlaceCatalogoVisible, setEnlaceCatalogoVisible] = useState(true);
  const enlaceCatalogoRef = React.useRef<HTMLAnchorElement>(null);

  const plans = userData?.plans || [];
  const selectedPlan = plans.find(p => p.purchase_id === selectedPlanId) || plans[0] || null;

  useEffect(() => {
    if (loading) return;
    const actualizar = () => {
      const enlace = enlaceCatalogoRef.current;
      if (!enlace) return;
      const r = enlace.getBoundingClientRect();
      setEnlaceCatalogoVisible(r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight);
    };
    actualizar();
    window.addEventListener('scroll', actualizar, { passive: true });
    window.addEventListener('resize', actualizar);
    return () => { window.removeEventListener('scroll', actualizar); window.removeEventListener('resize', actualizar); };
  }, [loading]);

  const refreshUserData = async () => {
    if (!authUser) return;
    const data = await getUser(authUser.id.toString(), token);
    setUserData(data);
  };

  useEffect(() => {
    const fetchData = async () => {
      if (!authUser) return;
      try {
        const data = await getUser(authUser.id.toString(), token);
        setUserData(data);
        if (data.plans?.length && !selectedPlanId) setSelectedPlanId(data.plans[0].purchase_id);
      } catch (err: any) {
        setError(err.message || 'Error al cargar datos');
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [authUser]);

  // Con sesión pero sin ningún plan no hay nada que hacer en el generador:
  // se lleva a la persona a los planes de Laravel (donde se contratan).
  // Solo cuando los datos ya cargaron bien: si falló la carga, se muestra el error.
  useEffect(() => {
    if (!loading && !error && userData && (userData.plans || []).length === 0) {
      window.location.replace(NO_SESSION_URL);
    }
  }, [loading, error, userData]);

  const handleCreateNew = () => { if (selectedPlan) navigate(`/editor?purchaseId=${selectedPlan.purchase_id}`); };
  const handleOpenEditor = (inv: InvitationFile) => {
    navigate(`/editor/${encodeURIComponent(inv.filename)}?purchaseId=${inv.purchase_id || selectedPlan?.purchase_id || ''}`);
  };
  const handleActivate = async (inv: InvitationFile, commitDraft = false) => {
    if (!inv.id) return;
    setActionLoadingId(inv.id);
    try { await activateInvitation(token, inv.id, { commitDraft }); await refreshUserData(); }
    catch (err: any) { alert(err.message); }
    finally { setActionLoadingId(null); }
  };
  const handleDelete = async (inv: InvitationFile) => {
    if (!inv.id) return;
    setActionLoadingId(inv.id);
    try { await deleteInvitation(token, inv.id); setConfirmDelete(null); await refreshUserData(); }
    catch (err: any) { alert(err.message); }
    finally { setActionLoadingId(null); }
  };
  // Descarta solo la copia de cambios sin guardar; la versión guardada o
  // destacada sigue intacta.
  const handleDiscardDraft = async (inv: InvitationFile) => {
    setActionLoadingId(inv.id ?? inv.filename);
    try {
      await discardInvitationDraft(authUser?.id?.toString() || '', inv.filename, token);
      setConfirmDelete(null);
      await refreshUserData();
    } catch (err: any) { alert(err.message); }
    finally { setActionLoadingId(null); }
  };
  // Nadie inicia sesión desde el generador: al salir se vuelve al sitio de Laravel.
  const handleLogout = async () => { await logout(); salirDelGenerador(LOGOUT_URL); };
  const formatDate = (iso?: string | null) => {
    if (!iso) return '';
    const fecha = new Date(iso);
    if (Number.isNaN(fecha.getTime())) return '';
    return fecha.toLocaleDateString(lang === 'en' ? 'en-US' : 'es-MX', { day: '2-digit', month: 'short', year: 'numeric' });
  };
  const userIdStr = authUser?.id?.toString() || '';

  if (loading) {
    return (
      <div className="min-h-screen w-full bg-gradient-to-br from-pink-50 via-rose-50 to-fuchsia-50 flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 border-[3px] border-pink-200 rounded-full border-t-pink-500 animate-spin" />
          <p className="text-gray-500 text-sm font-medium">{t('dash.loading')}</p>
        </div>
      </div>
    );
  }
  if (error) {
    return (
      <div className="min-h-screen w-full bg-gradient-to-br from-pink-50 via-rose-50 to-fuchsia-50 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl border border-pink-100 p-8 max-w-sm text-center shadow-xl shadow-pink-500/10">
          <AlertCircle className="w-10 h-10 text-pink-400 mx-auto mb-4" />
          <h2 className="text-lg font-semibold text-gray-800 mb-1">{t('dash.connError')}</h2>
          <p className="text-gray-500 text-sm mb-5">{error}</p>
          <button onClick={() => window.location.reload()} className="px-6 py-2.5 bg-pink-600 text-white rounded-xl text-sm font-medium hover:bg-pink-700 shadow-lg shadow-pink-500/25">{t('dash.retry')}</button>
        </div>
      </div>
    );
  }
  if (plans.length === 0) {
    return (
      <div className="min-h-screen w-full bg-gradient-to-br from-pink-50 via-rose-50 to-fuchsia-50 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl border border-pink-100 p-8 max-w-sm text-center shadow-xl shadow-pink-500/10">
          <div className="w-14 h-14 mx-auto mb-4 bg-gradient-to-br from-pink-400 to-rose-400 rounded-2xl flex items-center justify-center shadow-lg shadow-pink-500/20">
            <Package className="w-7 h-7 text-white" />
          </div>
          <h2 className="text-lg font-semibold text-gray-800 mb-1">{t('dash.noPlans')}</h2>
          <p className="text-gray-500 text-sm mb-5">{t('dash.noPlansHint')}</p>
          {/* Se está llevando a los planes de Laravel; el enlace es por si el navegador lo bloquea. */}
          <a href={NO_SESSION_URL} className="inline-block px-5 py-2 bg-pink-600 text-white rounded-xl text-sm font-medium hover:bg-pink-700">{t('dash.plans')}</a>
        </div>
      </div>
    );
  }

  const StatBlock: React.FC<{ icon: React.ReactNode; label: string; available: number; total: number }> =
    ({ icon, label, available, total }) => {
      const pct = total > 0 ? Math.round((available / total) * 100) : 0;
      return (
        <div className="flex-1 min-w-0 bg-gray-50/80 rounded-xl px-3 py-2.5">
          <div className="flex items-center gap-1.5 mb-1">
            <span className="text-pink-600">{icon}</span>
            <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider">{label}</span>
          </div>
          <p className="text-lg font-bold text-gray-800 leading-none mb-1.5">{available}<span className="text-xs text-gray-400 font-normal">/{total}</span></p>
          <div className="h-1 bg-pink-100/70 rounded-full overflow-hidden">
            <div className="h-full rounded-full bg-gradient-to-r from-pink-400 to-rose-400 transition-all duration-700" style={{ width: `${pct}%` }} />
          </div>
        </div>
      );
    };

  // Tres lugares claros para las invitaciones del plan: la destacada (pública),
  // las guardadas (privadas) y los borradores (privados, sin confirmar).
  const planInvs = selectedPlan?.plan_invitations || [];
  const prepararInv = (inv: InvitationFile, draftPreview = false): InvitationFile => ({
    ...inv,
    publicUrl: inv.publicUrl || getPublicUrlForSlug(inv.slug),
    previewUrl: getPreviewUrlForFilename(
      userIdStr,
      inv.filename,
      draftPreview,
      draftPreview ? (inv.draft_updated_at || inv.updated_at || inv.created_at) : (inv.updated_at || inv.created_at)
    )
  });
  const invActiva: InvitationFile | null = selectedPlan?.active_invitation ? prepararInv({
    id: selectedPlan.active_invitation.id,
    filename: selectedPlan.active_invitation.filename,
    slug: selectedPlan.active_invitation.slug,
    publicUrl: selectedPlan.active_invitation.publicUrl
      || selectedPlan.active_invitation.public_url
      || getPublicUrlForSlug(selectedPlan.active_invitation.slug),
    event_type: selectedPlan.active_invitation.event_type,
    created_at: '',
    size: 0,
    purchase_id: selectedPlan.purchase_id,
    plan_slug: selectedPlan.plan_slug,
    is_active: 1,
    status: selectedPlan.active_invitation.status || 'saved',
    has_draft: selectedPlan.active_invitation.has_draft || 0,
    draft_updated_at: selectedPlan.active_invitation.draft_updated_at || null,
    updated_at: selectedPlan.active_invitation.updated_at || null
  }) : null;
  const guardadas = planInvs
    .filter((inv) => inv.status !== 'draft' && inv.is_active !== 1)
    .map((inv) => prepararInv(inv, false));
  const borradores = planInvs
    .filter((inv) => inv.status === 'draft' || !!inv.has_draft)
    .map((inv) => prepararInv(inv, true));

  const renderTarjeta = (inv: InvitationFile, tipo: 'guardada' | 'borrador') => {
    const clave = `${tipo}-${inv.id ?? inv.filename}`;
    const isLoading = actionLoadingId !== null && actionLoadingId === (inv.id ?? inv.filename);
    const confirmando = confirmDelete?.clave === clave;
    const esBorradorCompleto = inv.status === 'draft';
    const esCambiosPendientes = !esBorradorCompleto && !!inv.has_draft;
    const accion: 'eliminar' | 'descartar' = tipo === 'borrador' && esCambiosPendientes ? 'descartar' : 'eliminar';
    const fechaVisible = tipo === 'borrador'
      ? (inv.draft_updated_at || inv.updated_at || inv.created_at)
      : (inv.updated_at || inv.created_at);

    return (
      <div key={clave} data-invitacion-tipo={tipo} className="bg-white/90 backdrop-blur-sm rounded-2xl border border-pink-100/70 overflow-hidden transition-all hover:shadow-xl hover:shadow-pink-500/10">
        <div className="aspect-[16/10] bg-pink-50/60 relative overflow-hidden cursor-pointer" onClick={() => setPreviewInvitation({ inv, publica: false })}>
          <iframe
            src={inv.previewUrl || getPreviewUrlForFilename(userIdStr, inv.filename, tipo === 'borrador', fechaVisible)}
            className="w-[200%] h-[200%] origin-top-left scale-[0.5] pointer-events-none"
            title={`Preview ${inv.filename}`}
          />
          <div className={`absolute top-2 right-2 px-2 py-0.5 rounded-md text-[10px] font-semibold flex items-center gap-1 shadow-sm ${
            tipo === 'guardada' || esCambiosPendientes
              ? 'bg-amber-100 text-amber-800 border border-amber-200'
              : 'bg-pink-100 text-pink-700 border border-pink-200'
          }`}>
            {tipo === 'guardada' ? (
              <><Lock className="w-2.5 h-2.5" /> {t('dash.private')}</>
            ) : esCambiosPendientes ? (
              <><Clock3 className="w-2.5 h-2.5" /> {t('dash.pendingDraft')}</>
            ) : (
              <><Pencil className="w-2.5 h-2.5" /> {t('dash.draft')}</>
            )}
          </div>
          {tipo === 'guardada' && inv.has_draft && (
            <div className="absolute top-2 left-2 px-2 py-0.5 bg-amber-100 text-amber-800 border border-amber-200 rounded-md text-[10px] font-semibold flex items-center gap-1 shadow-sm">
              <Clock3 className="w-2.5 h-2.5" /> {t('dash.pendingDraft')}
            </div>
          )}
        </div>
        <div className="p-3">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-medium text-gray-700 truncate">{eventLabel(inv.event_type, lang)}</p>
            <span className="text-[10px] text-gray-400 whitespace-nowrap">{formatDate(fechaVisible)}</span>
          </div>
          {confirmando ? (
            <div className="flex gap-1.5 items-center">
              <span className="text-[11px] text-gray-500 flex-1">
                {confirmDelete?.accion === 'descartar' ? t('dash.discardDraftConfirm') : t('dash.deleteConfirm')}
              </span>
              <button
                onClick={() => (confirmDelete?.accion === 'descartar' ? handleDiscardDraft(inv) : handleDelete(inv))}
                disabled={isLoading}
                className="px-2 py-1 bg-pink-600 text-white rounded-md text-[11px] font-medium hover:bg-pink-700 flex items-center gap-1"
              >
                {isLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                {confirmDelete?.accion === 'descartar' ? t('dash.discard') : t('dash.yes')}
              </button>
              <button onClick={() => setConfirmDelete(null)} className="px-2 py-1 bg-pink-50 text-gray-500 rounded-md text-[11px] font-medium hover:bg-pink-100">{t('dash.no')}</button>
            </div>
          ) : (
            <div className="flex items-center gap-1">
              <button onClick={() => setPreviewInvitation({ inv, publica: false })} className="flex-1 py-1.5 bg-pink-50 text-pink-600 hover:bg-pink-100 rounded-lg text-[11px] font-medium flex items-center justify-center gap-1 transition-colors"><Eye className="w-3 h-3" /> {t('dash.view')}</button>
              <button onClick={() => handleOpenEditor(inv)} className="py-1.5 px-2 bg-pink-50 text-pink-600 hover:bg-pink-100 rounded-lg transition-colors" title={t('dash.edit')}><Pencil className="w-3 h-3" /></button>
              {inv.is_active !== 1 ? (
                <button
                  onClick={() => handleActivate(inv, tipo === 'borrador' && esCambiosPendientes)}
                  disabled={isLoading || !inv.id}
                  className="py-1.5 px-2 bg-pink-50 text-pink-600 hover:bg-pink-100 rounded-lg transition-colors"
                  title={t('dash.featuredStar')}
                >
                  {isLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Star className="w-3 h-3" />}
                </button>
              ) : (
                <span className="py-1.5 px-2 bg-pink-100 text-pink-600 rounded-lg flex items-center" title={t('dash.isPublicStar')}><Star className="w-3 h-3" fill="currentColor" /></span>
              )}
              <button
                onClick={() => setConfirmDelete({ clave, inv, accion })}
                disabled={isLoading}
                className="py-1.5 px-2 bg-pink-50 text-pink-400 hover:bg-pink-100 rounded-lg transition-colors"
                title={accion === 'descartar' ? t('dash.discardDraftConfirm') : t('dash.deleteConfirm').replace('¿', '').replace('?', '')}
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-pink-50 via-rose-50 to-fuchsia-50 text-gray-800 relative">
      {/* Ambiente radial suave, mismo lenguaje del inicio */}
      <div className="absolute inset-0 pointer-events-none" style={{ backgroundImage: 'radial-gradient(circle at 15% 10%, rgba(183,110,121,0.10) 0%, transparent 45%), radial-gradient(circle at 85% 90%, rgba(183,110,121,0.10) 0%, transparent 45%)' }} />

      <div className="relative max-w-5xl mx-auto px-4 sm:px-6 py-8 pb-28">
        {/* Header — el monograma de la marca (el mismo de la pestaña y del sitio
            de precios) + selector de idioma */}
        <div className="flex items-center justify-between mb-8">
          <div className="flex items-center gap-3">
            <img src={archivoPublico('icon-192.png')} alt="" width="48" height="48" className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl shadow-lg shadow-pink-500/15" />
            <div>
              <h1 className="font-display text-lg sm:text-2xl font-semibold text-gray-800 tracking-tight">{t('dash.title')}</h1>
              <p className="text-xs text-gray-500 mt-0.5">{t('dash.welcome')}, {authUser?.name}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {/* Selector de idioma ES/EN — preferencia de la app del usuario */}
            <div className="flex items-center bg-white/90 border border-pink-200 rounded-xl overflow-hidden shadow-lg backdrop-blur-sm" title={t('dash.language')}>
              <Languages className="hidden sm:block w-4 h-4 text-pink-600 mx-2" />
              {(['es', 'en'] as Lang[]).map((l) => (
                <button key={l} onClick={() => setLang(l)}
                  className={`px-2.5 py-2 text-xs font-bold uppercase transition-colors ${lang === l ? 'bg-pink-600 text-white' : 'text-gray-400 hover:text-pink-600'}`}>
                  {l}
                </button>
              ))}
            </div>
            <button onClick={handleLogout} aria-label={t('dash.logout')} title={t('dash.logout')} className="flex items-center gap-2 px-3 sm:px-4 py-2 bg-white/90 border border-pink-200 text-gray-500 rounded-xl text-sm hover:bg-white hover:text-pink-700 transition-all shadow-lg hover:shadow-xl backdrop-blur-sm">
              <LogOut className="w-4 h-4" /> <span className="hidden sm:inline">{t('dash.logout')}</span>
            </button>
          </div>
        </div>

        {/* Planes siempre visibles */}
        <div className="mb-6">
          <div className="flex items-center gap-2 mb-3">
            <Package className="w-4 h-4 text-pink-600" />
            <h2 className="text-sm font-semibold text-gray-700">{plans.length > 1 ? t('dash.myPlans') : t('dash.myPlan')}</h2>
            {plans.length > 1 && <span className="text-[10px] text-gray-400">{t('dash.tapToSwitch')}</span>}
          </div>
          {/* grid-cols-1: sin una columna definida, en celular la tarjeta crecía
              más allá de la pantalla y se cortaban los contadores. */}
          <div className={`grid grid-cols-1 gap-3 ${plans.length > 1 ? 'sm:grid-cols-2' : ''}`}>
            {plans.map((plan) => {
              const st = planStyle(plan.plan_slug);
              const active = selectedPlan?.purchase_id === plan.purchase_id;
              return (
                <button key={plan.purchase_id} onClick={plans.length > 1 ? () => setSelectedPlanId(plan.purchase_id) : undefined}
                  className={`text-left bg-white/90 backdrop-blur-sm rounded-2xl border-2 p-4 transition-all ${active ? 'border-pink-300 shadow-xl shadow-pink-500/10' : 'border-pink-100/70 hover:border-pink-200 hover:shadow-lg hover:shadow-pink-500/5'}`}>
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <span className={`w-8 h-1.5 rounded-full bg-gradient-to-r ${st.tag}`} />
                      <span className="font-bold text-sm text-gray-800">{nombreDePlan(plan, lang)}</span>
                    </div>
                    {active && <span className="text-[10px] font-semibold text-white bg-pink-600 px-2.5 py-0.5 rounded-full shadow-sm">{t('dash.active')}</span>}
                  </div>
                  <div className="flex gap-2.5">
                    <StatBlock icon={<Zap className="w-3.5 h-3.5" />} label={t('dash.generation')} available={plan.generation_available} total={plan.generation_credits} />
                    <StatBlock icon={<RefreshCw className="w-3.5 h-3.5" />} label={t('dash.aiChanges')} available={plan.iteration_available} total={plan.iteration_credits} />
                    <StatBlock icon={<FileText className="w-3.5 h-3.5" />} label={t('dash.invitations')} available={plan.invites_available} total={plan.invites_included} />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {selectedPlan && (
          <>
            {/* CTA principal — gradiente rosa del sitio */}
            <button onClick={handleCreateNew}
              disabled={selectedPlan.generation_available < 1 || selectedPlan.invites_available < 1}
              className={`w-full mb-8 py-4 rounded-2xl font-semibold text-base flex items-center justify-center gap-3 transition-all ${selectedPlan.generation_available >= 1 && selectedPlan.invites_available >= 1 ? 'bg-pink-600 text-white hover:bg-pink-700 shadow-xl shadow-pink-500/25 hover:shadow-2xl hover:shadow-pink-500/30 hover:scale-[1.01] active:scale-[0.99]' : 'bg-white/70 text-gray-400 cursor-not-allowed border border-pink-100'}`}>
              <Plus className="w-5 h-5" />
              {selectedPlan.generation_available < 1 ? t('dash.noGeneration') : selectedPlan.invites_available < 1 ? t('dash.noInvites') : t('dash.create')}
              {selectedPlan.generation_available >= 1 && selectedPlan.invites_available >= 1 && <ArrowRight className="w-4 h-4 opacity-70" />}
            </button>
            {/* El otro camino a una invitación: elegir un diseño ya hecho del
                catálogo y ponerle los datos propios. */}
            <a
              ref={enlaceCatalogoRef}
              href={enlaceAlCatalogo(lang)}
              className="w-full mb-8 -mt-4 py-3 flex items-center justify-center gap-2 text-sm font-semibold text-pink-700 hover:text-pink-900 transition-colors"
            >
              <LayoutGrid className="w-4 h-4" /> {t('dash.catalogOr')}
            </a>

            {/* 1. Invitación destacada: la única pública del plan. */}
            {invActiva ? (
              <div className="mb-8" data-seccion="destacada">
                <div className="flex items-center gap-2 mb-3">
                  <Star className="w-4 h-4 text-pink-600" fill="currentColor" />
                  <h2 className="text-sm font-semibold text-gray-700">{t('dash.featured')}</h2>
                  <span className="text-[10px] bg-pink-100 text-pink-600 px-2 py-0.5 rounded-full font-medium border border-pink-200">{t('dash.public')}</span>
                  {invActiva.has_draft ? (
                    <span className="text-[10px] bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full font-medium border border-amber-200 flex items-center gap-1">
                      <Clock3 className="w-2.5 h-2.5" /> {t('dash.pendingDraft')}
                    </span>
                  ) : null}
                </div>
                <div className="bg-white/90 backdrop-blur-sm rounded-2xl border border-pink-100 overflow-hidden shadow-xl shadow-pink-500/10 hover:shadow-2xl hover:shadow-pink-500/15 transition-all max-w-sm">
                  <div className="aspect-[16/10] bg-pink-50/60 relative overflow-hidden cursor-pointer group" onClick={() => setPreviewInvitation({ inv: invActiva, publica: true })}>
                    <iframe src={invActiva.previewUrl} className="w-[200%] h-[200%] origin-top-left scale-[0.5] pointer-events-none" title={`Preview ${invActiva.filename}`} />
                    <div className="absolute inset-0 bg-gradient-to-t from-pink-900/30 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end justify-center pb-3">
                      <span className="flex items-center gap-1.5 text-white text-xs font-medium"><Eye className="w-3.5 h-3.5" /> {t('dash.viewInvitation')}</span>
                    </div>
                  </div>
                  <div className="p-4">
                    <div className="flex items-center justify-between mb-3">
                      <p className="text-sm font-medium text-gray-700">{eventLabel(invActiva.event_type, lang)}</p>
                      <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium border ${planStyle(selectedPlan.plan_slug).chip}`}>{lang === 'en' ? estiloDePlan(selectedPlan.plan_slug).estilo.labelEn : nombreDePlan(selectedPlan, lang)}</span>
                    </div>
                    <div className="flex gap-2">
                      <button onClick={() => setPreviewInvitation({ inv: invActiva, publica: true })} className="flex-1 py-2 bg-pink-50 text-pink-600 hover:bg-pink-100 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"><Eye className="w-3.5 h-3.5" /> {t('dash.view')}</button>
                      <button onClick={() => { setPreviewInvitation(null); setShareInvitation(invActiva); }} className="flex-1 py-2 bg-pink-600 text-white hover:bg-pink-700 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 transition-all shadow-md shadow-pink-500/20"><Share2 className="w-3.5 h-3.5" /> {t('dash.share')}</button>
                      <button onClick={() => handleOpenEditor(invActiva)} className="py-2 px-3 bg-pink-50 text-pink-600 hover:bg-pink-100 rounded-xl transition-colors" title={t('dash.edit')}><Pencil className="w-3.5 h-3.5" /></button>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="bg-white/70 backdrop-blur-sm rounded-2xl border border-dashed border-pink-200 p-10 text-center mb-8">
                <div className="w-12 h-12 mx-auto mb-3 bg-gradient-to-br from-pink-100 to-rose-100 rounded-2xl flex items-center justify-center">
                  <FileText className="w-6 h-6 text-pink-400" />
                </div>
                <h3 className="text-sm font-medium text-gray-600 mb-1">{t('dash.noFeatured')}</h3>
                <p className="text-xs text-gray-400">{t('dash.noFeaturedHint')}</p>
              </div>
            )}

            {/* 2. Guardadas: privadas, solo las ve su dueño. */}
            <div className="mb-8" data-seccion="guardadas">
              <div className="flex items-center gap-2 mb-3">
                <Save className="w-4 h-4 text-pink-600" />
                <h2 className="text-sm font-semibold text-gray-700">{t('dash.saved')} ({guardadas.length})</h2>
                <span className="text-[10px] bg-white text-pink-700 px-2 py-0.5 rounded-full font-medium border border-pink-200 flex items-center gap-1">
                  <Lock className="w-2.5 h-2.5" /> {t('dash.private')}
                </span>
              </div>
              {guardadas.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {guardadas.map((inv) => renderTarjeta(inv, 'guardada'))}
                </div>
              ) : (
                <div className="bg-white/70 backdrop-blur-sm rounded-2xl border border-dashed border-pink-200 p-6 text-center">
                  <p className="text-xs text-gray-400">{t('dash.savedEmpty')}</p>
                </div>
              )}
            </div>

            {/* 3. Borradores: se guardan solos al salir y también se pueden retomar. */}
            <div data-seccion="borradores">
              <div className="flex items-center gap-2 mb-3">
                <Clock3 className="w-4 h-4 text-pink-600" />
                <h2 className="text-sm font-semibold text-gray-700">{t('dash.drafts')} ({borradores.length})</h2>
                <span className="text-[10px] bg-white text-amber-800 px-2 py-0.5 rounded-full font-medium border border-amber-200 flex items-center gap-1">
                  <Pencil className="w-2.5 h-2.5" /> {t('dash.draft')}
                </span>
              </div>
              {borradores.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {borradores.map((inv) => renderTarjeta(inv, 'borrador'))}
                </div>
              ) : (
                <div className="bg-white/70 backdrop-blur-sm rounded-2xl border border-dashed border-pink-200 p-6 text-center">
                  <p className="text-xs text-gray-400">{t('dash.draftsEmpty')}</p>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Botón fijo: entra cuando el enlace de arriba sale de la pantalla, así
          el catálogo se ve siempre, aunque la página sea larga. En el idioma elegido. */}
      <a
        href={enlaceAlCatalogo(lang)}
        title={t('dash.catalogTitle')}
        aria-label={t('dash.catalogTitle')}
        aria-hidden={enlaceCatalogoVisible}
        tabIndex={enlaceCatalogoVisible ? -1 : undefined}
        className={`fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-40 flex items-center gap-2 px-4 py-3 bg-pink-600 text-white rounded-full text-sm font-semibold shadow-xl shadow-pink-600/30 hover:bg-pink-700 transition-all duration-200 ${enlaceCatalogoVisible ? 'opacity-0 translate-y-3 pointer-events-none' : 'opacity-100 translate-y-0'}`}
      >
        <LayoutGrid className="w-4 h-4" /> {t('dash.catalog')}
      </a>

      {previewInvitation && (
        <InvitationPreviewModal
          slug={previewInvitation.inv.slug}
          publicUrl={previewInvitation.publica ? previewInvitation.inv.publicUrl : undefined}
          previewUrl={previewInvitation.inv.previewUrl || (previewInvitation.inv.filename ? getPreviewUrlForFilename(userIdStr, previewInvitation.inv.filename) : undefined)}
          eventType={previewInvitation.inv.event_type}
          isPublic={previewInvitation.publica}
          onClose={() => setPreviewInvitation(null)}
          onShare={previewInvitation.publica ? () => { setPreviewInvitation(null); setShareInvitation(previewInvitation.inv); } : undefined}
        />
      )}
      {shareInvitation && (
        <ShareModal publicUrl={shareInvitation.publicUrl} eventType={shareInvitation.event_type} onClose={() => setShareInvitation(null)} />
      )}
    </div>
  );
};

const getPublicUrlForSlug = enlacePublicoDe;
const getPreviewUrlForFilename = (userId: string, filename: string, draft = false, version?: string | null): string => {
  const params = new URLSearchParams();
  if (draft) params.set('draft', '1');
  if (version) params.set('v', version);
  const qs = params.toString();
  return `${window.location.origin}/api/preview/${encodeURIComponent(userId)}/${encodeURIComponent(filename)}${qs ? `?${qs}` : ''}`;
};
