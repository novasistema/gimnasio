import { useState } from 'react';
import {
  Bell,
  Check,
  Copy,
  CreditCard,
  Dumbbell,
  Edit3,
  PlusCircle,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  formatCurrency,
  formatShortDate,
  getMemberStatusLabel,
  getPaymentMethodLabel,
  getTransactionTypeLabel,
  isDateExpired,
} from '../lib/formatters';
import type { AttendanceRecord, Member, Routine, Transaction } from '../types/gym';

interface MemberDetailModalProps {
  member: Member;
  routines: Routine[];
  transactions: Transaction[];
  attendance: AttendanceRecord[];
  currencySymbol: string;
  onClose: () => void;
  onEdit: (member: Member) => void;
  onRecordPayment: (member: Member) => void;
  onRecordCharge: (member: Member) => void;
  onCheckIn: (member: Member) => Promise<void>;
  onSendMessage: (member: Member) => void;
  onAssignRoutine: (member: Member, routine: Routine | null) => Promise<void>;
  onDeleteMember: (member: Member) => Promise<void>;
}

export function MemberDetailModal({
  member,
  routines,
  transactions,
  attendance,
  currencySymbol,
  onClose,
  onEdit,
  onRecordPayment,
  onRecordCharge,
  onCheckIn,
  onSendMessage,
  onAssignRoutine,
  onDeleteMember,
}: MemberDetailModalProps) {
  const [subTab, setSubTab] = useState<'ledger' | 'attendance'>('ledger');
  const [checkingIn, setCheckingIn] = useState(false);
  const [savingRoutine, setSavingRoutine] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [checkedTodayDone, setCheckedTodayDone] = useState(false);
  const [copiedAccess, setCopiedAccess] = useState(false);

  const memberTxs = transactions.filter((t) => t.memberId === member.id);
  const memberAtts = attendance.filter((a) => a.memberId === member.id);
  const expired = isDateExpired(member.membershipExpiresAt);

  const handleCopyPortalAccess = async () => {
    const accessText = `DNI: ${member.dni || 'Sin DNI'} · PIN: ${member.portalPin || 'Sin PIN'}`;
    try {
      await navigator.clipboard.writeText(accessText);
      setCopiedAccess(true);
      window.setTimeout(() => setCopiedAccess(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleQuickCheckIn = async () => {
    setCheckingIn(true);
    try {
      await onCheckIn(member);
      setCheckedTodayDone(true);
      setTimeout(() => setCheckedTodayDone(false), 2000);
    } finally {
      setCheckingIn(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-end bg-slate-950/45"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-2xl h-full bg-white border-l border-slate-200 flex flex-col overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 text-xs text-slate-500 mb-1">
              <span>{member.planName || 'Sin plan'}</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  member.status === 'active' && !expired
                    ? 'text-emerald-700 font-medium'
                    : member.status === 'paused'
                      ? 'text-amber-700 font-medium'
                      : 'text-red-700 font-medium'
                }
              >
                {expired && member.status === 'active'
                  ? 'Cuota vencida'
                  : getMemberStatusLabel(member.status)}
              </span>
              {member.dni && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">DNI {member.dni}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums font-semibold text-slate-800">
                PIN {member.portalPin || 'Sin PIN'}
              </span>
            </div>
            <h2 className="font-display text-2xl font-bold text-slate-900 truncate">
              {member.fullName}
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              {member.phone || 'Sin teléfono'}
              {member.email ? ` · ${member.email}` : ''}
              {member.membershipExpiresAt
                ? ` · Vence el ${formatShortDate(member.membershipExpiresAt)}`
                : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ficha"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 py-4 bg-slate-50 border-b border-slate-200">
          <div className="grid grid-cols-3 gap-4 mb-4">
            <div>
              <p className="text-xs text-slate-500">Total cargado</p>
              <p className="text-lg font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
                {formatCurrency(member.totalCharged, currencySymbol)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Total abonado</p>
              <p className="text-lg font-mono font-semibold tabular-nums text-emerald-700 mt-0.5">
                {formatCurrency(member.totalPaid, currencySymbol)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Balance actual</p>
              <p
                className={`text-lg font-mono font-bold tabular-nums mt-0.5 ${
                  member.balance < 0
                    ? 'text-red-700'
                    : member.balance > 0
                      ? 'text-emerald-700'
                      : 'text-slate-900'
                }`}
              >
                {member.balance < 0
                  ? `Debe ${formatCurrency(Math.abs(member.balance), currencySymbol)}`
                  : member.balance > 0
                    ? `A favor ${formatCurrency(member.balance, currencySymbol)}`
                    : `Al día (${formatCurrency(0, currencySymbol)})`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onRecordPayment(member)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <CreditCard className="w-3.5 h-3.5" />
              Registrar pago
            </button>
            <button
              type="button"
              onClick={() => onRecordCharge(member)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              Cargar cuota / consumo
            </button>
            <button
              type="button"
              onClick={handleQuickCheckIn}
              disabled={checkingIn}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
            >
              {checkedTodayDone ? <Check className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
              {checkedTodayDone ? 'Ingreso registrado' : 'Asistencia hoy'}
            </button>
            <button
              type="button"
              onClick={() => onSendMessage(member)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-orange-800 bg-orange-50 hover:bg-orange-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Bell className="w-3.5 h-3.5" />
              Enviar aviso
            </button>
            <button
              type="button"
              onClick={() => onEdit(member)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200/70 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Editar datos
            </button>
            {member.dni && member.portalPin && (
              <button
                type="button"
                onClick={handleCopyPortalAccess}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                {copiedAccess ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                    Acceso copiado
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copiar DNI + PIN
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        <div className="px-6 pt-3 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => setSubTab('ledger')}
              className={`pb-3 text-sm font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                subTab === 'ledger'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Cuenta corriente ({memberTxs.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('attendance')}
              className={`pb-3 text-sm font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                subTab === 'attendance'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Historial de asistencias ({member.totalVisits})
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {/* Assigned Routine Quick Selector */}
          <div className="mb-4 p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 text-xs">
              <Dumbbell className="w-4 h-4 text-orange-600 shrink-0" />
              <span className="font-semibold text-slate-900">Rutina asignada:</span>
            </div>
            <select
              value={member.routineId || ''}
              disabled={savingRoutine}
              onChange={async (e) => {
                const nextId = e.target.value;
                const found = routines.find((r) => r.id === nextId) || null;
                setSavingRoutine(true);
                try {
                  await onAssignRoutine(member, found);
                } finally {
                  setSavingRoutine(false);
                }
              }}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900 sm:min-w-[230px]"
            >
              <option value="">Sin rutina asignada</option>
              {routines.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title} ({r.daysPerWeek}x sem)
                </option>
              ))}
            </select>
          </div>

          {member.notes && (
            <div className="mb-5 p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
              <span className="font-semibold text-slate-900">Notas: </span>
              {member.notes}
            </div>
          )}

          {subTab === 'ledger' ? (
            memberTxs.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500">
                No hay pagos ni cargos registrados para este socio todavía.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                {memberTxs.map((tx) => (
                  <div key={tx.id} className="px-4 py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono tabular-nums">
                          {formatShortDate(tx.dateKey)} · {tx.timeStr}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{getTransactionTypeLabel(tx.type)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{getPaymentMethodLabel(tx.paymentMethod)}</span>
                      </div>
                      <p className="text-sm font-medium text-slate-900 truncate mt-0.5">
                        {tx.category}
                        {tx.description ? ` — ${tx.description}` : ''}
                      </p>
                    </div>
                    <span
                      className={`text-sm font-mono font-semibold tabular-nums shrink-0 ${
                        tx.type === 'payment' || tx.type === 'discount' ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {tx.type === 'payment' || tx.type === 'discount' ? '+' : '-'}
                      {formatCurrency(tx.amount, currencySymbol)}
                    </span>
                  </div>
                ))}
              </div>
            )
          ) : memberAtts.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Aún no registra ingresos al gimnasio.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
              {memberAtts.map((att) => (
                <div key={att.id} className="px-4 py-3 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-slate-900 font-mono tabular-nums">
                      {formatShortDate(att.dateKey)} · {att.timeStr} hs
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {att.planName}
                      {att.notes ? ` · ${att.notes}` : ''}
                    </p>
                  </div>
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      att.balanceAtCheckIn < 0 ? 'text-red-700' : 'text-slate-600'
                    }`}
                  >
                    {att.balanceAtCheckIn < 0
                      ? `Debía ${formatCurrency(Math.abs(att.balanceAtCheckIn), currencySymbol)}`
                      : 'Al ingresar: al día'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 hover:text-red-800 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Eliminar socio
            </button>
          ) : (
            <div className="flex items-center gap-3">
              <span className="text-xs text-red-700 font-medium">
                ¿Confirmar eliminación permanente del socio?
              </span>
              <button
                type="button"
                onClick={async () => {
                  await onDeleteMember(member);
                  onClose();
                }}
                className="px-3 py-1 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md cursor-pointer"
              >
                Sí, eliminar
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
