import { useEffect, useState } from 'react';
import { Edit3, ImagePlus, Plus, Save, Trash2, X } from 'lucide-react';
import { compressLogoFileToDataUrl, formatCurrency, sanitizeLogoUrl } from '../lib/formatters';
import type { GymSettingsUpdateInput } from '../services/gymService';
import type { GymProfile, Plan } from '../types/gym';
import {
  describeAdjustValue,
  getBillingAdjustSettings,
  normalizeBillingAdjust,
  type AdjustValueType,
} from '../lib/billingAdjust';
import { GymLogo } from './GymLogo';

interface PlansViewProps {
  gym: GymProfile | null;
  plans: Plan[];
  onSavePlan: (input: {
    id?: string;
    name: string;
    price: number;
    durationDays: number;
    sessionsPerWeek: number;
    description: string;
    active: boolean;
  }) => Promise<void>;
  onDeletePlan: (planId: string) => Promise<void>;
  onUpdateGymSettings: (updates: GymSettingsUpdateInput) => Promise<void>;
}

export function PlansView({
  gym,
  plans,
  onSavePlan,
  onDeletePlan,
  onUpdateGymSettings,
}: PlansViewProps) {
  const currencySymbol = gym?.currencySymbol || '$';

  // Plan editor state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [durationDays, setDurationDays] = useState('30');
  const [sessionsPerWeek, setSessionsPerWeek] = useState('7');
  const [description, setDescription] = useState('');
  const [active, setActive] = useState(true);
  const [savingPlan, setSavingPlan] = useState(false);

  // Gym settings & student payment info state
  const [gymName, setGymName] = useState(gym?.gymName || 'Forja Gym');
  const [ownerName, setOwnerName] = useState(gym?.ownerName || '');
  const [currency, setCurrency] = useState(gym?.currencySymbol || '$');
  const [paymentBank, setPaymentBank] = useState(gym?.paymentBank || '');
  const [paymentHolder, setPaymentHolder] = useState(gym?.paymentHolder || '');
  const [paymentAlias, setPaymentAlias] = useState(gym?.paymentAlias || '');
  const [paymentCbu, setPaymentCbu] = useState(gym?.paymentCbu || '');
  const [paymentWhatsapp, setPaymentWhatsapp] = useState(gym?.paymentWhatsapp || '');
  const [paymentLink, setPaymentLink] = useState(gym?.paymentLink || '');
  const [paymentInstructions, setPaymentInstructions] = useState(gym?.paymentInstructions || '');
  const [logoUrl, setLogoUrl] = useState(gym?.logoUrl || '');
  const initialAdjust = getBillingAdjustSettings(gym);
  const [adjEnabled, setAdjEnabled] = useState(initialAdjust.enabled);
  const [discountType, setDiscountType] = useState<AdjustValueType>(initialAdjust.discountType);
  const [discountValue, setDiscountValue] = useState(String(initialAdjust.discountValue));
  const [discountLastDay, setDiscountLastDay] = useState(String(initialAdjust.discountLastDay));
  const [surchargeType, setSurchargeType] = useState<AdjustValueType>(initialAdjust.surchargeType);
  const [surchargeValue, setSurchargeValue] = useState(String(initialAdjust.surchargeValue));
  const [surchargeFromDay, setSurchargeFromDay] = useState(String(initialAdjust.surchargeFromDay));
  const [logoUploading, setLogoUploading] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [savingGym, setSavingGym] = useState(false);
  const [gymSavedMsg, setGymSavedMsg] = useState(false);

  useEffect(() => {
    if (!gym) return;
    setGymName(gym.gymName || 'Forja Gym');
    setOwnerName(gym.ownerName || '');
    setCurrency(gym.currencySymbol || '$');
    setPaymentBank(gym.paymentBank || '');
    setPaymentHolder(gym.paymentHolder || '');
    setPaymentAlias(gym.paymentAlias || '');
    setPaymentCbu(gym.paymentCbu || '');
    setPaymentWhatsapp(gym.paymentWhatsapp || '');
    setPaymentLink(gym.paymentLink || '');
    setPaymentInstructions(gym.paymentInstructions || '');
    setLogoUrl(gym.logoUrl || '');
    const adj = getBillingAdjustSettings(gym);
    setAdjEnabled(adj.enabled);
    setDiscountType(adj.discountType);
    setDiscountValue(String(adj.discountValue));
    setDiscountLastDay(String(adj.discountLastDay));
    setSurchargeType(adj.surchargeType);
    setSurchargeValue(String(adj.surchargeValue));
    setSurchargeFromDay(String(adj.surchargeFromDay));
  }, [
    gym?.gymName,
    gym?.ownerName,
    gym?.currencySymbol,
    gym?.paymentBank,
    gym?.paymentHolder,
    gym?.paymentAlias,
    gym?.paymentCbu,
    gym?.paymentWhatsapp,
    gym?.paymentLink,
    gym?.paymentInstructions,
    gym?.logoUrl,
    gym?.billingAdjustEnabled,
    gym?.earlyDiscountType,
    gym?.earlyDiscountValue,
    gym?.earlyDiscountLastDay,
    gym?.lateFeeType,
    gym?.lateFeeValue,
    gym?.lateFeeFromDay,
  ]);

  const resetPlanForm = () => {
    setEditingId(null);
    setName('');
    setPrice('');
    setDurationDays('30');
    setSessionsPerWeek('7');
    setDescription('');
    setActive(true);
  };

  const startEdit = (plan: Plan) => {
    setEditingId(plan.id);
    setName(plan.name);
    setPrice(String(plan.price));
    setDurationDays(String(plan.durationDays));
    setSessionsPerWeek(String(plan.sessionsPerWeek));
    setDescription(plan.description);
    setActive(plan.active);
  };

  const handlePlanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSavingPlan(true);
    try {
      await onSavePlan({
        id: editingId || undefined,
        name: name.trim(),
        price: Math.max(0, Number(price) || 0),
        durationDays: Math.max(1, Number(durationDays) || 30),
        sessionsPerWeek: Math.min(7, Math.max(1, Number(sessionsPerWeek) || 7)),
        description: description.trim(),
        active,
      });
      resetPlanForm();
    } finally {
      setSavingPlan(false);
    }
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSettingsError(null);
    setLogoUploading(true);
    try {
      const compressed = await compressLogoFileToDataUrl(file);
      setLogoUrl(compressed);
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'No se pudo cargar el logo.');
    } finally {
      setLogoUploading(false);
    }
  };

  const handleGymSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanLink = paymentLink.trim();
    if (cleanLink && !cleanLink.startsWith('https://')) {
      setSettingsError('El link de pago debe comenzar con https://');
      return;
    }

    const trimmedLogo = logoUrl.trim();
    const cleanLogo = sanitizeLogoUrl(trimmedLogo);
    if (trimmedLogo && !cleanLogo) {
      setSettingsError(
        'El logo debe ser una imagen subida desde tu dispositivo o una URL que comience con https://',
      );
      return;
    }

    setSettingsError(null);
    setSavingGym(true);
    try {
      await onUpdateGymSettings({
        gymName: gymName.trim() || 'Forja Gym',
        ownerName: ownerName.trim() || 'Administrador',
        currencySymbol: currency.trim() || '$',
        paymentBank: paymentBank.trim(),
        paymentHolder: paymentHolder.trim(),
        paymentAlias: paymentAlias.trim(),
        paymentCbu: paymentCbu.trim(),
        paymentLink: cleanLink,
        paymentWhatsapp: paymentWhatsapp.trim(),
        paymentInstructions: paymentInstructions.trim(),
        logoUrl: cleanLogo,
        billingAdjust: normalizeBillingAdjust({
          enabled: adjEnabled,
          discountType,
          discountValue: Number(discountValue),
          discountLastDay: Number(discountLastDay),
          surchargeType,
          surchargeValue: Number(surchargeValue),
          surchargeFromDay: Number(surchargeFromDay),
        }),
      });
      setGymSavedMsg(true);
      setTimeout(() => setGymSavedMsg(false), 2500);
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'No se pudieron guardar los ajustes.');
    } finally {
      setSavingGym(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Plans List & Form */}
      <div className="lg:col-span-7 space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="font-display text-lg font-semibold text-slate-900 mb-1">
            {editingId ? 'Editar plan o tarifa' : 'Crear nuevo plan o tarifa'}
          </h2>
          <p className="text-xs text-slate-500 mb-5">
            Define las cuotas mensuales, pases por semana o pases diarios que ofrece tu gimnasio.
          </p>

          <form onSubmit={handlePlanSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nombre del plan *
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ej. Pase Libre Mensual"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Precio ({currencySymbol}) *
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  step="any"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="28000"
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Duración (días)
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={3650}
                  value={durationDays}
                  onChange={(e) => setDurationDays(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Días por semana
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={7}
                  value={sessionsPerWeek}
                  onChange={(e) => setSessionsPerWeek(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={(e) => setActive(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 accent-slate-900"
                  />
                  <span>Plan activo</span>
                </label>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Qué incluye este plan (visible en el portal del socio)
              </label>
              <input
                type="text"
                maxLength={300}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ej. Acceso a musculación, cardio, vestuarios y clases grupales..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
              />
            </div>

            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={savingPlan}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-60 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {savingPlan ? 'Guardando...' : editingId ? 'Actualizar plan' : 'Agregar plan'}
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={resetPlanForm}
                  className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Cancelar edición
                </button>
              )}
            </div>
          </form>
        </div>

        {/* Plans List */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h3 className="font-display text-base font-semibold text-slate-900">
              Planes configurados ({plans.length})
            </h3>
          </div>
          {plans.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Todavía no creaste planes. Usa el formulario superior para agregar tus tarifas.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {plans.map((plan) => (
                <div key={plan.id} className="px-5 py-4 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-slate-900">{plan.name}</p>
                      <span className={`text-xs font-medium ${plan.active ? 'text-emerald-700' : 'text-slate-400'}`}>
                        · {plan.active ? 'Activo' : 'Inactivo'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      <span className="font-mono tabular-nums">{plan.durationDays} días</span>
                      {' · '}
                      <span className="font-mono tabular-nums">{plan.sessionsPerWeek}x semana</span>
                      {plan.description ? ` · ${plan.description}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-base font-mono font-bold tabular-nums text-slate-900">
                      {formatCurrency(plan.price, currencySymbol)}
                    </span>
                    <button
                      type="button"
                      onClick={() => startEdit(plan)}
                      aria-label="Editar plan"
                      className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeletePlan(plan.id)}
                      aria-label="Eliminar plan"
                      className="p-1.5 text-slate-400 hover:text-red-700 rounded-md hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Gym Settings & Payment Info for Students */}
      <div className="lg:col-span-5 space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="font-display text-lg font-semibold text-slate-900 mb-1">
            Datos del gimnasio y cobros a alumnos
          </h2>
          <p className="text-xs text-slate-500 mb-5">
            Configura el nombre del establecimiento y los datos bancarios o de Mercado Pago que usará el botón «Pagar cuota» en el portal del socio según el precio y días de su plan.
          </p>

          <form onSubmit={handleGymSubmit} className="space-y-4">
            {settingsError && (
              <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
                {settingsError}
              </div>
            )}

            {/* Gym Logo Picker */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex items-center gap-3.5">
                <GymLogo
                  logoUrl={logoUrl}
                  gymName={gymName}
                  sizeClass="w-16 h-16 rounded-xl"
                  iconClass="w-7 h-7"
                />
                <div className="min-w-0 flex-1 space-y-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-900">Logo del gimnasio</p>
                    <p className="text-[11px] text-slate-500">
                      Se mostrará en el panel y en el portal de tus socios.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer">
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>{logoUploading ? 'Procesando...' : logoUrl ? 'Cambiar logo' : 'Subir logo'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                        onChange={handleLogoFileChange}
                        disabled={logoUploading}
                        className="sr-only"
                      />
                    </label>
                    {logoUrl && (
                      <button
                        type="button"
                        onClick={() => setLogoUrl('')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-red-700 bg-white border border-slate-300 hover:border-red-200 rounded-lg transition-colors cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        Quitar
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  O pega un enlace URL de imagen (opcional)
                </label>
                <input
                  type="url"
                  value={logoUrl.startsWith('data:') ? '' : logoUrl}
                  onChange={(e) => setLogoUrl(e.target.value)}
                  placeholder={
                    logoUrl.startsWith('data:')
                      ? 'Imagen cargada desde tu dispositivo'
                      : 'https://tu-sitio.com/logo.png'
                  }
                  className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nombre del gimnasio
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={gymName}
                  onChange={(e) => setGymName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Responsable / Admin
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Símbolo de moneda
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-slate-900"
              >
                <option value="$">$ (Pesos / Dólares)</option>
                <option value="USD">USD</option>
                <option value="€">€ (Euros)</option>
                <option value="S/">S/ (Soles)</option>
                <option value="Gs">Gs (Guaraníes)</option>
              </select>
            </div>

            <div className="pt-3 border-t border-slate-200 space-y-3">
              <p className="text-xs font-semibold text-slate-900">
                Datos de pago visibles para los alumnos
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Banco / Billetera
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={paymentBank}
                    onChange={(e) => setPaymentBank(e.target.value)}
                    placeholder="Ej. Mercado Pago / Galicia"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Titular de la cuenta
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={paymentHolder}
                    onChange={(e) => setPaymentHolder(e.target.value)}
                    placeholder="Nombre o Razón Social"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Alias</label>
                  <input
                    type="text"
                    maxLength={80}
                    value={paymentAlias}
                    onChange={(e) => setPaymentAlias(e.target.value)}
                    placeholder="ej. forja.gym.cuotas"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">CBU / CVU</label>
                  <input
                    type="text"
                    maxLength={40}
                    value={paymentCbu}
                    onChange={(e) => setPaymentCbu(e.target.value)}
                    placeholder="22 dígitos"
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    WhatsApp para comprobantes
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    value={paymentWhatsapp}
                    onChange={(e) => setPaymentWhatsapp(e.target.value)}
                    placeholder="Ej. 5491155443322"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Link de pago (opcional)
                  </label>
                  <input
                    type="url"
                    maxLength={240}
                    value={paymentLink}
                    onChange={(e) => setPaymentLink(e.target.value)}
                    placeholder="https://mpago.la/..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Instrucciones para el alumno
                </label>
                <textarea
                  rows={2}
                  maxLength={300}
                  value={paymentInstructions}
                  onChange={(e) => setPaymentInstructions(e.target.value)}
                  placeholder="Ej. Envía el comprobante con tu nombre y DNI para acreditar el mes."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900 resize-none"
                />
              </div>
            </div>

            <div className="pt-4 mt-2 border-t border-slate-200 space-y-3">
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={adjEnabled}
                  onChange={(e) => setAdjEnabled(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  <span className="block text-sm font-semibold text-slate-900">
                    Descuento por pronto pago y recargo por mora
                  </span>
                  <span className="block text-xs text-slate-500">
                    Se calcula sobre el precio del plan al registrar el pago de la cuota, una vez por mes y por socio.
                  </span>
                </span>
              </label>

              {adjEnabled && (
                <div className="grid grid-cols-1 gap-3">
                  <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 space-y-2">
                    <p className="text-xs font-semibold text-emerald-900">Descuento por pronto pago</p>
                    <div className="flex gap-2">
                      <select
                        value={discountType}
                        onChange={(e) => setDiscountType(e.target.value as AdjustValueType)}
                        className="px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="percent">%</option>
                        <option value="fixed">{currency || '$'} fijo</option>
                      </select>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={discountValue}
                        onChange={(e) => setDiscountValue(e.target.value)}
                        className="w-full px-2 py-1.5 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                    <label className="flex items-center gap-2 text-xs text-emerald-900">
                      Pagando hasta el día
                      <input
                        type="number"
                        min="1"
                        max="28"
                        value={discountLastDay}
                        onChange={(e) => setDiscountLastDay(e.target.value)}
                        className="w-16 px-2 py-1 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                      del mes
                    </label>
                  </div>

                  <div className="p-3 rounded-lg border border-amber-200 bg-amber-50 space-y-2">
                    <p className="text-xs font-semibold text-amber-900">Recargo por pago fuera de término</p>
                    <div className="flex gap-2">
                      <select
                        value={surchargeType}
                        onChange={(e) => setSurchargeType(e.target.value as AdjustValueType)}
                        className="px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="percent">%</option>
                        <option value="fixed">{currency || '$'} fijo</option>
                      </select>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={surchargeValue}
                        onChange={(e) => setSurchargeValue(e.target.value)}
                        className="w-full px-2 py-1.5 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                    <label className="flex items-center gap-2 text-xs text-amber-900">
                      Pagando desde el día
                      <input
                        type="number"
                        min="2"
                        max="31"
                        value={surchargeFromDay}
                        onChange={(e) => setSurchargeFromDay(e.target.value)}
                        className="w-16 px-2 py-1 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                      en adelante
                    </label>
                  </div>

                  <p className="text-xs text-slate-500">
                    Resumen: {describeAdjustValue(discountType, Number(discountValue) || 0, currency || '$')} de descuento
                    pagando hasta el día {discountLastDay || '-'}; {describeAdjustValue(surchargeType, Number(surchargeValue) || 0, currency || '$')} de
                    recargo desde el día {surchargeFromDay || '-'}. Entre esos días se cobra el precio normal. Los socios lo ven en su portal.
                  </p>
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={savingGym}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {savingGym
                ? 'Guardando...'
                : gymSavedMsg
                  ? 'Datos y medios de pago guardados'
                  : 'Guardar ajustes y datos de pago'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
