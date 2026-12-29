import { useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import {
  addDaysToDateKey,
  formatCurrency,
  generateMemberPin,
  getTodayDateKey,
  normalizePin,
} from '../lib/formatters';
import {
  FIELD_PATTERNS,
  type Member,
  type MemberStatus,
  type PaymentMethod,
  type Plan,
  type Routine,
  type Transaction,
} from '../types/gym';
import {
  getAdjustmentForDate,
  hasAdjustmentThisMonth,
  type BillingAdjustSettings,
} from '../lib/billingAdjust';

interface ModalShellProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}

function ModalShell({ title, subtitle, onClose, children }: ModalShellProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 p-0 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-t-2xl sm:rounded-xl shadow-lg overflow-hidden max-h-[92dvh] flex flex-col sm:my-auto">
        <div className="flex items-start justify-between gap-4 px-5 sm:px-6 py-4 border-b border-slate-200 shrink-0">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">{title}</h2>
            {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 sm:p-6 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

interface MemberFormModalProps {
  plans: Plan[];
  routines: Routine[];
  currencySymbol: string;
  editingMember?: Member | null;
  onClose: () => void;
  onSaveNew: (data: {
    fullName: string;
    dni: string;
    portalPin: string;
    phone: string;
    email: string;
    planId: string;
    planName: string;
    status: MemberStatus;
    membershipExpiresAt: string;
    notes: string;
    routineId?: string;
    routineTitle?: string;
    initialChargeAmount: number;
    initialPaymentAmount: number;
    initialPaymentMethod: PaymentMethod;
  }) => Promise<void>;
  onSaveEdit: (
    memberId: string,
    data: {
      fullName: string;
      dni: string;
      portalPin: string;
      phone: string;
      email: string;
      planId: string;
      planName: string;
      status: MemberStatus;
      membershipExpiresAt: string;
      notes: string;
      routineId?: string;
      routineTitle?: string;
    },
  ) => Promise<void>;
}

export function MemberFormModal({
  plans,
  routines,
  currencySymbol,
  editingMember,
  onClose,
  onSaveNew,
  onSaveEdit,
}: MemberFormModalProps) {
  const activePlans = plans.filter((p) => p.active);
  const defaultPlan = activePlans[0] || plans[0];
  const today = getTodayDateKey();

  const [fullName, setFullName] = useState(editingMember?.fullName || '');
  const [dni, setDni] = useState(editingMember?.dni || '');
  const [portalPin, setPortalPin] = useState(
    () => (editingMember?.portalPin && FIELD_PATTERNS.PIN.test(editingMember.portalPin)
      ? editingMember.portalPin
      : generateMemberPin()),
  );
  const [phone, setPhone] = useState(editingMember?.phone || '');
  const [email, setEmail] = useState(editingMember?.email || '');
  const [planId, setPlanId] = useState(editingMember?.planId ?? defaultPlan?.id ?? '');
  const [planName, setPlanName] = useState(editingMember?.planName ?? defaultPlan?.name ?? '');
  const [routineId, setRoutineId] = useState(editingMember?.routineId || '');
  const [routineTitle, setRoutineTitle] = useState(editingMember?.routineTitle || '');
  const [status, setStatus] = useState<MemberStatus>(editingMember?.status || 'active');
  const [membershipExpiresAt, setMembershipExpiresAt] = useState(
    editingMember?.membershipExpiresAt ||
      (defaultPlan ? addDaysToDateKey(today, defaultPlan.durationDays) : addDaysToDateKey(today, 30)),
  );
  const [notes, setNotes] = useState(editingMember?.notes || '');

  const [initialChargeAmount, setInitialChargeAmount] = useState<string>(
    defaultPlan ? String(defaultPlan.price) : '0',
  );
  const [initialPaymentAmount, setInitialPaymentAmount] = useState<string>(
    defaultPlan ? String(defaultPlan.price) : '0',
  );
  const [initialPaymentMethod, setInitialPaymentMethod] = useState<PaymentMethod>('cash');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePlanChange = (selectedId: string) => {
    setPlanId(selectedId);
    const found = plans.find((p) => p.id === selectedId);
    if (found) {
      setPlanName(found.name);
      if (!editingMember) {
        setMembershipExpiresAt(addDaysToDateKey(today, found.durationDays));
        setInitialChargeAmount(String(found.price));
        setInitialPaymentAmount(String(found.price));
      }
    } else {
      setPlanName('');
    }
  };

  const handleRoutineChange = (selectedId: string) => {
    setRoutineId(selectedId);
    const found = routines.find((r) => r.id === selectedId);
    setRoutineTitle(found ? found.title : '');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) {
      setError('Ingresa el nombre completo del socio.');
      return;
    }
    const cleanPin = normalizePin(portalPin);
    if (!FIELD_PATTERNS.PIN.test(cleanPin)) {
      setError('El PIN del socio debe tener exactamente 4 dígitos numéricos.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (editingMember) {
        await onSaveEdit(editingMember.id, {
          fullName: fullName.trim(),
          dni: dni.trim(),
          portalPin: cleanPin,
          phone: phone.trim(),
          email: email.trim(),
          planId,
          planName: planName.trim(),
          status,
          membershipExpiresAt,
          notes: notes.trim(),
          routineId,
          routineTitle,
        });
      } else {
        await onSaveNew({
          fullName: fullName.trim(),
          dni: dni.trim(),
          portalPin: cleanPin,
          phone: phone.trim(),
          email: email.trim(),
          planId,
          planName: planName.trim(),
          status,
          membershipExpiresAt,
          notes: notes.trim(),
          routineId,
          routineTitle,
          initialChargeAmount: Math.max(0, Number(initialChargeAmount) || 0),
          initialPaymentAmount: Math.max(0, Number(initialPaymentAmount) || 0),
          initialPaymentMethod,
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar el socio.');
    } finally {
      setSaving(false);
    }
  };

  const chargeVal = Math.max(0, Number(initialChargeAmount) || 0);
  const paidVal = Math.max(0, Number(initialPaymentAmount) || 0);
  const previewBalance = paidVal - chargeVal;

  return (
    <ModalShell
      title={editingMember ? 'Editar ficha del socio' : 'Registrar nuevo socio'}
      subtitle={
        editingMember
          ? 'Actualiza los datos personales y estado de membresía.'
          : 'Crea la ficha del socio con su plan y balance inicial.'
      }
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
            {error}
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Nombre y apellido *
          </label>
          <input
            type="text"
            required
            maxLength={120}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Ej. Lucas Martínez"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">DNI / Documento</label>
            <input
              type="text"
              maxLength={30}
              value={dni}
              onChange={(e) => setDni(e.target.value)}
              placeholder="Ej. 38123456"
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              PIN del portal (4 dígitos) *
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                inputMode="numeric"
                required
                maxLength={4}
                value={portalPin}
                onChange={(e) => setPortalPin(normalizePin(e.target.value))}
                placeholder="1234"
                className="w-full px-3 py-2 text-sm font-mono font-semibold tracking-widest border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
              />
              <button
                type="button"
                onClick={() => setPortalPin(generateMemberPin())}
                title="Generar nuevo PIN de 4 dígitos"
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Generar
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Teléfono / WhatsApp</label>
            <input
              type="text"
              maxLength={40}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Ej. 11 5544-3322"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Email (opcional)</label>
            <input
              type="email"
              maxLength={120}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="socio@correo.com"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Estado</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as MemberStatus)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-slate-900"
            >
              <option value="active">Activo</option>
              <option value="paused">Pausado</option>
              <option value="expired">Vencido</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Plan asignado</label>
            <select
              value={planId}
              onChange={(e) => handlePlanChange(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-slate-900"
            >
              <option value="">Sin plan asignado</option>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({formatCurrency(p.price, currencySymbol)})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Vencimiento</label>
            <input
              type="date"
              value={membershipExpiresAt}
              onChange={(e) => setMembershipExpiresAt(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Rutina de entrenamiento asignada (opcional)
          </label>
          <select
            value={routineId}
            onChange={(e) => handleRoutineChange(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-slate-900"
          >
            <option value="">Sin rutina asignada</option>
            {routines.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title} ({r.daysPerWeek}x sem · {r.exercises.length} ejercicios)
              </option>
            ))}
          </select>
        </div>

        {!editingMember && (
          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">
                Movimiento inicial en cuenta corriente
              </span>
              <span
                className={`text-xs font-mono font-semibold tabular-nums ${
                  previewBalance < 0
                    ? 'text-red-700'
                    : previewBalance > 0
                      ? 'text-emerald-700'
                      : 'text-slate-700'
                }`}
              >
                {previewBalance < 0
                  ? `Queda debiendo ${formatCurrency(Math.abs(previewBalance), currencySymbol)}`
                  : previewBalance > 0
                    ? `Saldo a favor ${formatCurrency(previewBalance, currencySymbol)}`
                    : 'Saldo al día ($ 0)'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-slate-600 mb-1">Valor cuota / cargo</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={initialChargeAmount}
                  onChange={(e) => setInitialChargeAmount(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Abona ahora</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={initialPaymentAmount}
                  onChange={(e) => setInitialPaymentAmount(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Medio de pago</label>
                <select
                  value={initialPaymentMethod}
                  onChange={(e) => setInitialPaymentMethod(e.target.value as PaymentMethod)}
                  className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                >
                  <option value="cash">Efectivo</option>
                  <option value="transfer">Transferencia</option>
                  <option value="debit">Débito</option>
                  <option value="credit">Crédito</option>
                  <option value="qr">QR / Billetera</option>
                </select>
              </div>
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Observaciones</label>
          <textarea
            rows={2}
            maxLength={500}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Apto físico, horarios preferidos, notas sobre pagos..."
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900 resize-none"
          />
        </div>

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-60 transition-colors cursor-pointer"
          >
            {saving ? 'Guardando...' : editingMember ? 'Guardar cambios' : 'Crear socio'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

interface PaymentModalProps {
  member: Member;
  currencySymbol: string;
  billingAdjust?: BillingAdjustSettings;
  planPrice?: number;
  transactions?: Transaction[];
  onClose: () => void;
  onConfirm: (data: {
    amount: number;
    paymentMethod: PaymentMethod;
    category: string;
    description: string;
    dateKey: string;
    adjustment?: { kind: 'discount' | 'surcharge'; amount: number };
  }) => Promise<void>;
}

export function PaymentModal({
  member,
  currencySymbol,
  billingAdjust,
  planPrice = 0,
  transactions = [],
  onClose,
  onConfirm,
}: PaymentModalProps) {
  const owed = member.balance < 0 ? Math.abs(member.balance) : 0;
  const initialDateKey = getTodayDateKey();
  const initialSuggestion = (() => {
    if (!billingAdjust) return null;
    const sug = getAdjustmentForDate(billingAdjust, planPrice, initialDateKey);
    if (!sug || hasAdjustmentThisMonth(transactions, member.id, initialDateKey, sug.kind)) return null;
    return sug;
  })();
  const initialOwed = initialSuggestion
    ? Math.max(0, owed + (initialSuggestion.kind === 'discount' ? -initialSuggestion.amount : initialSuggestion.amount))
    : owed;
  const [amount, setAmount] = useState(initialOwed > 0 ? String(initialOwed) : '');
  const [applyAdjust, setApplyAdjust] = useState(true);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [category, setCategory] = useState(member.planName || 'Abono de cuota');
  const [description, setDescription] = useState(
    owed > 0 ? 'Cancelación de saldo pendiente' : 'Abono en cuenta corriente',
  );
  const [dateKey, setDateKey] = useState(initialDateKey);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const suggestion = (() => {
    if (!billingAdjust) return null;
    const sug = getAdjustmentForDate(billingAdjust, planPrice, dateKey);
    if (!sug) return null;
    if (hasAdjustmentThisMonth(transactions, member.id, dateKey, sug.kind)) return null;
    return sug;
  })();
  const alreadyApplied = (() => {
    if (!billingAdjust) return null;
    const sug = getAdjustmentForDate(billingAdjust, planPrice, dateKey);
    if (sug && hasAdjustmentThisMonth(transactions, member.id, dateKey, sug.kind)) return sug.kind;
    return null;
  })();
  const activeAdjust = suggestion && applyAdjust ? suggestion : null;
  const adjustDelta = activeAdjust ? (activeAdjust.kind === 'discount' ? activeAdjust.amount : -activeAdjust.amount) : 0;

  const parsedAmount = Number(amount) || 0;
  const nextBalance = member.balance + adjustDelta + parsedAmount;
  const totalToCollect = Math.max(0, owed - adjustDelta);

  const handleDateChange = (next: string) => {
    setDateKey(next);
    if (!billingAdjust) return;
    const sug = getAdjustmentForDate(billingAdjust, planPrice, next);
    const valid = sug && !hasAdjustmentThisMonth(transactions, member.id, next, sug.kind) ? sug : null;
    const d = valid && applyAdjust ? (valid.kind === 'discount' ? valid.amount : -valid.amount) : 0;
    const total = Math.max(0, owed - d);
    if (owed > 0) setAmount(String(total));
  };

  const handleToggleAdjust = (checked: boolean) => {
    setApplyAdjust(checked);
    if (!suggestion || owed <= 0) return;
    const d = checked ? (suggestion.kind === 'discount' ? suggestion.amount : -suggestion.amount) : 0;
    setAmount(String(Math.max(0, owed - d)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedAmount <= 0) {
      setError('El monto abonado debe ser mayor a cero.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onConfirm({
        amount: parsedAmount,
        paymentMethod,
        category: category.trim() || 'Abono de cuota',
        description: description.trim(),
        dateKey,
        adjustment: activeAdjust ? { kind: activeAdjust.kind, amount: activeAdjust.amount } : undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el pago.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell
      title={`Registrar pago · ${member.fullName}`}
      subtitle={`Balance actual: ${
        member.balance < 0
          ? `Debe ${formatCurrency(Math.abs(member.balance), currencySymbol)}`
          : member.balance > 0
            ? `A favor ${formatCurrency(member.balance, currencySymbol)}`
            : `Al día (${formatCurrency(0, currencySymbol)})`
      }`}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Monto abonado ({currencySymbol}) *
            </label>
            <input
              type="number"
              required
              min="0.01"
              step="any"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              className="w-full px-3 py-2 text-base font-mono font-semibold tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Medio de pago</label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-slate-900"
            >
              <option value="cash">Efectivo</option>
              <option value="transfer">Transferencia</option>
              <option value="debit">Tarjeta Débito</option>
              <option value="credit">Tarjeta Crédito</option>
              <option value="qr">QR / Billetera</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Concepto / Categoría</label>
            <input
              type="text"
              maxLength={60}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Fecha de pago</label>
            <input
              type="date"
              required
              value={dateKey}
              onChange={(e) => handleDateChange(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
            />
          </div>
        </div>

        {suggestion && (
          <div
            className={`p-3.5 rounded-lg border text-xs space-y-2 ${
              suggestion.kind === 'discount'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={applyAdjust}
                onChange={(e) => handleToggleAdjust(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                <span className="font-semibold">
                  {'Aplicar '}
                  {suggestion.label}:{' '}
                  {suggestion.kind === 'discount' ? '−' : '+'}
                  {formatCurrency(suggestion.amount, currencySymbol)}
                </span>
                <span className="block opacity-80">
                  Calculado sobre el precio del plan ({formatCurrency(planPrice, currencySymbol)}).
                  {suggestion.kind === 'discount'
                    ? ' El descuento baja la deuda del socio, no suma a la caja.'
                    : ' El recargo se suma a la deuda del socio.'}
                </span>
              </span>
            </label>
            {owed > 0 && (
              <div className="flex items-center justify-between font-mono font-semibold tabular-nums">
                <span className="font-sans font-medium">Total a cobrar:</span>
                <span>{formatCurrency(totalToCollect, currencySymbol)}</span>
              </div>
            )}
          </div>
        )}

        {!suggestion && alreadyApplied && (
          <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-600">
            {alreadyApplied === 'discount'
              ? 'Este socio ya tiene aplicado el descuento por pronto pago de este mes.'
              : 'Este socio ya tiene aplicado el recargo de este mes.'}
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Detalle</label>
          <input
            type="text"
            maxLength={240}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Nota del pago..."
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
          />
        </div>

        <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
          <span className="text-slate-600">Nuevo balance del socio después del abono:</span>
          <span
            className={`font-mono font-semibold tabular-nums ${
              nextBalance < 0
                ? 'text-red-700'
                : nextBalance > 0
                  ? 'text-emerald-700'
                  : 'text-slate-900'
            }`}
          >
            {nextBalance < 0
              ? `Debe ${formatCurrency(Math.abs(nextBalance), currencySymbol)}`
              : nextBalance > 0
                ? `A favor ${formatCurrency(nextBalance, currencySymbol)}`
                : `Al día (${formatCurrency(0, currencySymbol)})`}
          </span>
        </div>

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-60 transition-colors cursor-pointer"
          >
            {saving ? 'Registrando...' : 'Confirmar pago'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

interface ChargeModalProps {
  member: Member;
  plans: Plan[];
  currencySymbol: string;
  onClose: () => void;
  onConfirm: (data: {
    amount: number;
    category: string;
    description: string;
    newPlanId?: string;
    newPlanName?: string;
    newExpiresAt?: string;
    activateMember?: boolean;
    dateKey: string;
  }) => Promise<void>;
}

export function ChargeModal({
  member,
  plans,
  currencySymbol,
  onClose,
  onConfirm,
}: ChargeModalProps) {
  const matchedPlan = plans.find((p) => p.id === member.planId) || plans[0];
  const today = getTodayDateKey();

  const [mode, setMode] = useState<'renew' | 'extra'>('renew');
  const [selectedPlanId, setSelectedPlanId] = useState(matchedPlan?.id || '');
  const [amount, setAmount] = useState(matchedPlan ? String(matchedPlan.price) : '');
  const [category, setCategory] = useState(matchedPlan?.name || 'Cuota Mensual');
  const [description, setDescription] = useState(
    matchedPlan ? `Renovación · ${matchedPlan.name}` : 'Renovación de cuota',
  );
  const [newExpiresAt, setNewExpiresAt] = useState(() => {
    const base = member.membershipExpiresAt && member.membershipExpiresAt > today ? member.membershipExpiresAt : today;
    return addDaysToDateKey(base, matchedPlan?.durationDays || 30);
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePlanChange = (pid: string) => {
    setSelectedPlanId(pid);
    const plan = plans.find((p) => p.id === pid);
    if (plan) {
      setAmount(String(plan.price));
      setCategory(plan.name);
      setDescription(`Renovación · ${plan.name}`);
      const base = member.membershipExpiresAt && member.membershipExpiresAt > today ? member.membershipExpiresAt : today;
      setNewExpiresAt(addDaysToDateKey(base, plan.durationDays));
    }
  };

  const handleModeChange = (nextMode: 'renew' | 'extra') => {
    setMode(nextMode);
    if (nextMode === 'extra') {
      setCategory('Suplemento / Producto');
      setDescription('Consumo en recepción');
      setAmount('');
    } else if (matchedPlan) {
      handlePlanChange(selectedPlanId || matchedPlan.id);
    }
  };

  const parsedAmount = Number(amount) || 0;
  const nextBalance = member.balance - parsedAmount;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedAmount <= 0) {
      setError('El importe del cargo debe ser mayor a cero.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const selectedPlan = plans.find((p) => p.id === selectedPlanId);
      await onConfirm({
        amount: parsedAmount,
        category: category.trim() || 'Cargo a cuenta',
        description: description.trim(),
        newPlanId: mode === 'renew' && selectedPlan ? selectedPlan.id : undefined,
        newPlanName: mode === 'renew' && selectedPlan ? selectedPlan.name : undefined,
        newExpiresAt: mode === 'renew' ? newExpiresAt : undefined,
        activateMember: mode === 'renew',
        dateKey: today,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar a la cuenta.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell
      title={`Cargar cuota o consumo · ${member.fullName}`}
      subtitle="Este cargo se suma a la deuda del socio hasta que registre un pago."
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => handleModeChange('renew')}
            className={`py-1.5 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              mode === 'renew' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Renovar cuota / plan
          </button>
          <button
            type="button"
            onClick={() => handleModeChange('extra')}
            className={`py-1.5 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              mode === 'extra' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Producto / clase extra
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
            {error}
          </div>
        )}

        {mode === 'renew' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Plan a cargar</label>
              <select
                value={selectedPlanId}
                onChange={(e) => handlePlanChange(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-slate-900"
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatCurrency(p.price, currencySymbol)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nuevo vencimiento
              </label>
              <input
                type="date"
                value={newExpiresAt}
                onChange={(e) => setNewExpiresAt(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Importe ({currencySymbol}) *
            </label>
            <input
              type="number"
              required
              min="0.01"
              step="any"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full px-3 py-2 text-base font-mono font-semibold tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Categoría</label>
            <input
              type="text"
              maxLength={60}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Descripción</label>
          <input
            type="text"
            maxLength={240}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
          />
        </div>

        <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
          <span className="text-slate-600">Nuevo balance en cuenta corriente:</span>
          <span
            className={`font-mono font-semibold tabular-nums ${
              nextBalance < 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {nextBalance < 0
              ? `Debe ${formatCurrency(Math.abs(nextBalance), currencySymbol)}`
              : `A favor ${formatCurrency(nextBalance, currencySymbol)}`}
          </span>
        </div>

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-60 transition-colors cursor-pointer"
          >
            {saving ? 'Cargando...' : 'Confirmar cargo'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

interface ExpenseModalProps {
  currencySymbol: string;
  onClose: () => void;
  onConfirm: (data: {
    amount: number;
    paymentMethod: PaymentMethod;
    category: string;
    description: string;
    dateKey: string;
  }) => Promise<void>;
}

export function ExpenseModal({ currencySymbol, onClose, onConfirm }: ExpenseModalProps) {
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [category, setCategory] = useState('Mantenimiento');
  const [description, setDescription] = useState('');
  const [dateKey, setDateKey] = useState(getTodayDateKey());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount) || 0;
    if (num <= 0) {
      setError('El monto del gasto debe ser mayor a cero.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onConfirm({
        amount: num,
        paymentMethod,
        category,
        description: description.trim() || category,
        dateKey,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al registrar gasto.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell
      title="Registrar gasto del gimnasio"
      subtitle="Descuenta del balance neto de caja diaria y mensual."
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Monto ({currencySymbol}) *
            </label>
            <input
              type="number"
              required
              min="0.01"
              step="any"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              className="w-full px-3 py-2 text-base font-mono font-semibold tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Categoría</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-slate-900"
            >
              <option value="Alquiler">Alquiler</option>
              <option value="Servicios">Servicios (Luz / Agua / Internet)</option>
              <option value="Sueldos">Sueldos / Profesores</option>
              <option value="Mantenimiento">Mantenimiento y Equipamiento</option>
              <option value="Insumos">Insumos y Limpieza</option>
              <option value="Otros">Otros gastos</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Pagado con</label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-slate-900"
            >
              <option value="cash">Efectivo</option>
              <option value="transfer">Transferencia</option>
              <option value="debit">Débito</option>
              <option value="qr">QR / Billetera</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Fecha</label>
            <input
              type="date"
              required
              value={dateKey}
              onChange={(e) => setDateKey(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Descripción</label>
          <input
            type="text"
            maxLength={240}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ej. Reposición de magnesio y limpieza"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
          />
        </div>

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 text-sm font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg disabled:opacity-60 transition-colors cursor-pointer"
          >
            {saving ? 'Guardando...' : 'Registrar gasto'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

interface DayPassModalProps {
  plans: Plan[];
  currencySymbol: string;
  defaultDateKey?: string;
  onClose: () => void;
  onConfirm: (data: {
    guestName: string;
    amountPaid: number;
    paymentMethod: PaymentMethod;
    dateKey: string;
    notes: string;
  }) => Promise<void>;
}

export function DayPassModal({
  plans,
  currencySymbol,
  defaultDateKey,
  onClose,
  onConfirm,
}: DayPassModalProps) {
  const dayPlan = plans.find((p) => p.durationDays === 1);
  const [guestName, setGuestName] = useState('');
  const [amountPaid, setAmountPaid] = useState(dayPlan ? String(dayPlan.price) : '4500');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [dateKey, setDateKey] = useState(defaultDateKey || getTodayDateKey());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guestName.trim()) {
      setError('Ingresa el nombre de la persona.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onConfirm({
        guestName: guestName.trim(),
        amountPaid: Math.max(0, Number(amountPaid) || 0),
        paymentMethod,
        dateKey,
        notes: notes.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al registrar pase diario.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell
      title="Ingreso con pase diario / invitado"
      subtitle="Suma una persona a la asistencia del día y registra su pago si abonó en el momento."
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
            {error}
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Nombre de la persona *
          </label>
          <input
            type="text"
            required
            maxLength={120}
            value={guestName}
            onChange={(e) => setGuestName(e.target.value)}
            placeholder="Ej. Tomás Roldán"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Abona ({currencySymbol})
            </label>
            <input
              type="number"
              min={0}
              step="any"
              value={amountPaid}
              onChange={(e) => setAmountPaid(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Medio de pago</label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-slate-900"
            >
              <option value="cash">Efectivo</option>
              <option value="transfer">Transferencia</option>
              <option value="debit">Débito</option>
              <option value="qr">QR / Billetera</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Fecha</label>
            <input
              type="date"
              required
              value={dateKey}
              onChange={(e) => setDateKey(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Nota (opcional)</label>
          <input
            type="text"
            maxLength={200}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ej. Invitado de socio / clase de prueba"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
          />
        </div>

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-60 transition-colors cursor-pointer"
          >
            {saving ? 'Registrando...' : 'Registrar ingreso'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
