import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CreditCard,
  Plus,
  Search,
  Ticket,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import {
  formatCurrency,
  formatDayMonth,
  formatShortDate,
  formatWeekdayShort,
  getPaymentMethodLabel,
  getRecentDateKeys,
  getTodayDateKey,
  isDateExpired,
} from '../lib/formatters';
import type { ActiveTab, AttendanceRecord, Member, Transaction } from '../types/gym';

interface DashboardViewProps {
  members: Member[];
  transactions: Transaction[];
  attendance: AttendanceRecord[];
  currencySymbol: string;
  loading: boolean;
  onNavigate: (tab: ActiveTab) => void;
  onCheckInMember: (member: Member) => Promise<void>;
  onOpenNewMember: () => void;
  onOpenDayPass: () => void;
  onOpenPayment: (member: Member) => void;
  onOpenMemberDetail: (member: Member) => void;
  onSeedSampleData: () => Promise<void>;
}

export function DashboardView({
  members,
  transactions,
  attendance,
  currencySymbol,
  loading,
  onNavigate,
  onCheckInMember,
  onOpenNewMember,
  onOpenDayPass,
  onOpenPayment,
  onOpenMemberDetail,
  onSeedSampleData,
}: DashboardViewProps) {
  const [quickQuery, setQuickQuery] = useState('');
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [recentCheckedId, setRecentCheckedId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  const today = getTodayDateKey();
  const currentMonthPrefix = today.slice(0, 7);

  const stats = useMemo(() => {
    const todayAttendance = attendance.filter((a) => a.dateKey === today);
    const todayPaid = transactions
      .filter((t) => t.type === 'payment' && t.dateKey === today)
      .reduce((acc, t) => acc + t.amount, 0);
    const monthPaid = transactions
      .filter((t) => t.type === 'payment' && t.dateKey.startsWith(currentMonthPrefix))
      .reduce((acc, t) => acc + t.amount, 0);
    const monthExpenses = transactions
      .filter((t) => t.type === 'expense' && t.dateKey.startsWith(currentMonthPrefix))
      .reduce((acc, t) => acc + t.amount, 0);
    const totalPendingDebt = members
      .filter((m) => m.balance < 0)
      .reduce((acc, m) => acc + Math.abs(m.balance), 0);
    const debtorsCount = members.filter((m) => m.balance < 0).length;
    const activeMembers = members.filter((m) => m.status === 'active').length;

    return {
      todayPeople: todayAttendance.length,
      todayDayPasses: todayAttendance.filter((a) => a.entryType === 'day_pass').length,
      todayPaid,
      monthPaid,
      monthNet: monthPaid - monthExpenses,
      totalPendingDebt,
      debtorsCount,
      activeMembers,
      todayAttendance,
    };
  }, [attendance, transactions, members, today, currentMonthPrefix]);

  const dailyBars = useMemo(() => {
    const keys = getRecentDateKeys(14);
    const countMap = new Map<string, number>();
    for (const rec of attendance) {
      countMap.set(rec.dateKey, (countMap.get(rec.dateKey) || 0) + 1);
    }
    const maxCount = Math.max(
      1,
      ...keys.map((k) => countMap.get(k) || 0),
    );
    return keys.map((k) => {
      const count = countMap.get(k) || 0;
      return {
        dateKey: k,
        count,
        heightPct: Math.round((count / maxCount) * 100),
      };
    });
  }, [attendance]);

  const quickSearchResults = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    if (!q) return members.slice(0, 6);
    return members
      .filter(
        (m) =>
          m.fullName.toLowerCase().includes(q) ||
          m.dni.toLowerCase().includes(q) ||
          m.phone.toLowerCase().includes(q),
      )
      .slice(0, 8);
  }, [members, quickQuery]);

  const pendingAccounts = useMemo(() => {
    return members
      .filter((m) => m.balance < 0 || isDateExpired(m.membershipExpiresAt, today))
      .sort((a, b) => a.balance - b.balance)
      .slice(0, 6);
  }, [members, today]);

  const todayCheckedMemberIds = useMemo(() => {
    return new Set(stats.todayAttendance.map((a) => a.memberId).filter(Boolean));
  }, [stats.todayAttendance]);

  const handleQuickCheckIn = async (member: Member) => {
    setCheckingId(member.id);
    try {
      await onCheckInMember(member);
      setRecentCheckedId(member.id);
      setTimeout(() => setRecentCheckedId(null), 2000);
    } finally {
      setCheckingId(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {members.length === 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Comienza cargando los socios de tu gimnasio
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Registra a tu primer socio con su cuota o carga datos de ejemplo para probar el control diario.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={async () => {
                setSeeding(true);
                try {
                  await onSeedSampleData();
                } finally {
                  setSeeding(false);
                }
              }}
              disabled={seeding}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              {seeding ? 'Cargando ejemplo...' : 'Cargar datos de ejemplo'}
            </button>
            <button
              type="button"
              onClick={onOpenNewMember}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4" />
              Registrar primer socio
            </button>
          </div>
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Personas hoy ({formatShortDate(today)})</p>
          <p className="font-display text-3xl font-bold text-slate-900 tabular-nums mt-2">
            {stats.todayPeople}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            {stats.todayPeople - stats.todayDayPasses} socios · {stats.todayDayPasses} pases diarios
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Dinero abonado hoy</p>
          <p className="font-display text-3xl font-bold text-emerald-700 tabular-nums mt-2">
            {formatCurrency(stats.todayPaid, currencySymbol)}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            Ingresos cobrados en la jornada
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Recaudación del mes</p>
          <p className="font-display text-3xl font-bold text-slate-900 tabular-nums mt-2">
            {formatCurrency(stats.monthPaid, currencySymbol)}
          </p>
          <p className="text-xs text-slate-500 mt-2 tabular-nums">
            Balance neto mes: {formatCurrency(stats.monthNet, currencySymbol)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Saldo pendiente por cobrar</p>
          <p
            className={`font-display text-3xl font-bold tabular-nums mt-2 ${
              stats.totalPendingDebt > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {formatCurrency(stats.totalPendingDebt, currencySymbol)}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            {stats.debtorsCount} {stats.debtorsCount === 1 ? 'persona con saldo' : 'personas con saldo'} · {stats.activeMembers} activos
          </p>
        </div>
      </div>

      {/* Main Workspace Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Quick Check-in Panel */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Ingreso rápido de hoy
              </h2>
              <p className="text-xs text-slate-500">
                Busca por nombre o DNI para registrar asistencia y revisar el saldo al instante.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenDayPass}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Ticket className="w-3.5 h-3.5" />
              Pase diario
            </button>
          </div>

          <div className="p-4 border-b border-slate-100">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                placeholder="Buscar socio por nombre, DNI o teléfono..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
              />
            </div>
          </div>

          <div className="divide-y divide-slate-100 flex-1">
            {quickSearchResults.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                {members.length === 0
                  ? 'Todavía no hay socios cargados.'
                  : 'No se encontraron socios con esa búsqueda.'}
              </div>
            ) : (
              quickSearchResults.map((member) => {
                const alreadyInToday = todayCheckedMemberIds.has(member.id);
                const expired = isDateExpired(member.membershipExpiresAt, today);

                return (
                  <div
                    key={member.id}
                    className="px-5 py-3 flex items-center justify-between gap-4 hover:bg-slate-50 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenMemberDetail(member)}
                      className="text-left min-w-0 flex-1 cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900 truncate">
                          {member.fullName}
                        </span>
                        {alreadyInToday && (
                          <span className="text-xs font-medium text-emerald-700 whitespace-nowrap">
                            · Ingresó hoy
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5">
                        <span>{member.planName || 'Sin plan'}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-mono tabular-nums font-medium ${
                            member.balance < 0
                              ? 'text-red-700'
                              : member.balance > 0
                                ? 'text-emerald-700'
                                : 'text-slate-600'
                          }`}
                        >
                          {member.balance < 0
                            ? `Debe ${formatCurrency(Math.abs(member.balance), currencySymbol)}`
                            : member.balance > 0
                              ? `A favor ${formatCurrency(member.balance, currencySymbol)}`
                              : 'Al día'}
                        </span>
                        {expired && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-700 font-medium">Cuota vencida</span>
                          </>
                        )}
                      </div>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      {member.balance < 0 && (
                        <button
                          type="button"
                          onClick={() => onOpenPayment(member)}
                          className="px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Cobrar
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleQuickCheckIn(member)}
                        disabled={checkingId === member.id}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        {recentCheckedId === member.id ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <UserCheck className="w-3.5 h-3.5" />
                        )}
                        {recentCheckedId === member.id ? 'Listo' : 'Registrar'}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={() => onNavigate('attendance')}
              className="font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
            >
              Ver planilla completa de asistencias →
            </button>
            <button
              type="button"
              onClick={onOpenNewMember}
              className="inline-flex items-center gap-1 font-semibold text-orange-700 hover:text-orange-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Nuevo socio
            </button>
          </div>
        </section>

        {/* Daily Attendance Chart (Last 14 Days) */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Personas por día
              </h2>
              <p className="text-xs text-slate-500">Últimas 14 jornadas registradas</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('attendance')}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
            >
              Historial
            </button>
          </div>

          <div className="p-5 flex-1 flex flex-col justify-end">
            <div className="h-48 flex items-end gap-1.5 pt-6">
              {dailyBars.map((bar) => {
                const isToday = bar.dateKey === today;
                return (
                  <div
                    key={bar.dateKey}
                    className="flex-1 flex flex-col items-center justify-end h-full group"
                    title={`${formatShortDate(bar.dateKey)}: ${bar.count} personas`}
                  >
                    <span className="text-[11px] font-mono tabular-nums text-slate-600 mb-1">
                      {bar.count > 0 ? bar.count : ''}
                    </span>
                    <div className="w-full flex items-end justify-center flex-1">
                      <div
                        style={{ height: `${Math.max(bar.count > 0 ? 12 : 4, bar.heightPct)}%` }}
                        className={`w-full max-w-[26px] rounded-t transition-colors ${
                          isToday
                            ? 'bg-orange-600'
                            : bar.count > 0
                              ? 'bg-slate-800 group-hover:bg-slate-600'
                              : 'bg-slate-200'
                        }`}
                      />
                    </div>
                    <span className="text-[10px] font-mono tabular-nums text-slate-500 mt-2">
                      {formatDayMonth(bar.dateKey)}
                    </span>
                    <span className="text-[10px] text-slate-400 capitalize">
                      {formatWeekdayShort(bar.dateKey)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
            <span>Hoy: <strong className="font-mono tabular-nums text-slate-900">{stats.todayPeople} personas</strong></span>
            <span>
              Total histórico: <strong className="font-mono tabular-nums text-slate-900">{attendance.length}</strong>
            </span>
          </div>
        </section>
      </div>

      {/* Bottom Split: Debtors & Today's Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Pending Balances / Expired Memberships */}
        <section className="bg-white border border-slate-200 rounded-xl">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Saldos pendientes y vencimientos
              </h2>
              <p className="text-xs text-slate-500">
                Personas con dinero pendiente por abonar o cuota vencida.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('members')}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
            >
              Ver todos →
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {pendingAccounts.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No hay socios con deuda o vencimientos pendientes.
              </div>
            ) : (
              pendingAccounts.map((member) => {
                const expired = isDateExpired(member.membershipExpiresAt, today);
                return (
                  <div
                    key={member.id}
                    className="px-5 py-3 flex items-center justify-between gap-4"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenMemberDetail(member)}
                      className="text-left min-w-0 cursor-pointer"
                    >
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {member.fullName}
                      </p>
                      <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5">
                        {member.balance < 0 && (
                          <span className="inline-flex items-center gap-1 text-red-700 font-medium font-mono tabular-nums">
                            <AlertCircle className="w-3.5 h-3.5" />
                            Debe {formatCurrency(Math.abs(member.balance), currencySymbol)}
                          </span>
                        )}
                        {expired && (
                          <span className="text-amber-700 font-medium">
                            {member.balance < 0 ? '· ' : ''}Venció el {formatShortDate(member.membershipExpiresAt)}
                          </span>
                        )}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenPayment(member)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      Registrar pago
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Recent Payments & Today's Check-ins */}
        <section className="bg-white border border-slate-200 rounded-xl">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Últimos pagos abonados
              </h2>
              <p className="text-xs text-slate-500">
                Ingresos recientes registrados en caja.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('finance')}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
            >
              Libro de caja →
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {transactions.filter((t) => t.type === 'payment').length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Aún no hay pagos registrados.
              </div>
            ) : (
              transactions
                .filter((t) => t.type === 'payment')
                .slice(0, 6)
                .map((tx) => (
                  <div
                    key={tx.id}
                    className="px-5 py-3 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {tx.memberName}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        <span className="font-mono tabular-nums">{formatShortDate(tx.dateKey)} · {tx.timeStr}</span>
                        {' · '}
                        {tx.category}
                        {' · '}
                        {getPaymentMethodLabel(tx.paymentMethod)}
                      </p>
                    </div>
                    <span className="text-sm font-mono font-semibold tabular-nums text-emerald-700 shrink-0">
                      +{formatCurrency(tx.amount, currencySymbol)}
                    </span>
                  </div>
                ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
