import { useMemo, useState } from 'react';
import { isSurchargeTransaction } from '../lib/billingAdjust';
import {
  CreditCard,
  Download,
  MinusCircle,
  Search,
  Trash2,
} from 'lucide-react';
import {
  addDaysToDateKey,
  exportToCsv,
  formatCurrency,
  formatShortDate,
  getPaymentMethodLabel,
  getTodayDateKey,
  getTransactionTypeLabel,
} from '../lib/formatters';
import type { Member, PaymentMethod, Transaction, TransactionType } from '../types/gym';

interface FinanceViewProps {
  transactions: Transaction[];
  members: Member[];
  currencySymbol: string;
  onOpenExpense: () => void;
  onOpenPaymentForMember: (member: Member) => void;
  onDeleteTransaction: (tx: Transaction) => Promise<void>;
  onOpenMemberDetail: (member: Member) => void;
  onOpenPaymentSettings?: () => void;
}

type PeriodFilter = 'today' | 'week' | 'month' | 'all';

export function FinanceView({
  transactions,
  members,
  currencySymbol,
  onOpenExpense,
  onOpenPaymentForMember,
  onDeleteTransaction,
  onOpenMemberDetail,
  onOpenPaymentSettings,
}: FinanceViewProps) {
  const today = getTodayDateKey();
  const weekAgo = addDaysToDateKey(today, -6);
  const monthPrefix = today.slice(0, 7);

  const [period, setPeriod] = useState<PeriodFilter>('month');
  const [typeFilter, setTypeFilter] = useState<'all' | TransactionType>('all');
  const [methodFilter, setMethodFilter] = useState<'all' | PaymentMethod>('all');
  const [search, setSearch] = useState('');
  const [quickPayMemberId, setQuickPayMemberId] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const periodTransactions = useMemo(() => {
    return transactions.filter((t) => {
      if (period === 'today') return t.dateKey === today;
      if (period === 'week') return t.dateKey >= weekAgo && t.dateKey <= today;
      if (period === 'month') return t.dateKey.startsWith(monthPrefix);
      return true;
    });
  }, [transactions, period, today, weekAgo, monthPrefix]);

  const summary = useMemo(() => {
    let totalIncome = 0;
    let totalCharges = 0;
    let totalDiscounts = 0;
    let totalSurcharges = 0;
    let totalExpenses = 0;
    let cashNet = 0;
    let transferNet = 0;
    let digitalNet = 0;

    for (const tx of periodTransactions) {
      if (tx.type === 'payment') {
        totalIncome += tx.amount;
        if (tx.paymentMethod === 'cash') cashNet += tx.amount;
        else if (tx.paymentMethod === 'transfer') transferNet += tx.amount;
        else digitalNet += tx.amount;
      } else if (tx.type === 'charge') {
        totalCharges += tx.amount;
        if (isSurchargeTransaction(tx)) totalSurcharges += tx.amount;
      } else if (tx.type === 'discount') {
        totalDiscounts += tx.amount;
      } else if (tx.type === 'expense') {
        totalExpenses += tx.amount;
        if (tx.paymentMethod === 'cash') cashNet -= tx.amount;
        else if (tx.paymentMethod === 'transfer') transferNet -= tx.amount;
        else digitalNet -= tx.amount;
      }
    }

    return {
      totalIncome,
      totalCharges,
      totalDiscounts,
      totalSurcharges,
      totalExpenses,
      netBalance: totalIncome - totalExpenses,
      cashNet,
      transferNet,
      digitalNet,
    };
  }, [periodTransactions]);

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return periodTransactions.filter((t) => {
      if (typeFilter !== 'all' && t.type !== typeFilter) return false;
      if (methodFilter !== 'all' && t.paymentMethod !== methodFilter) return false;
      if (!q) return true;
      return (
        t.memberName.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q)
      );
    });
  }, [periodTransactions, typeFilter, methodFilter, search]);

  const handleExportCsv = () => {
    exportToCsv(
      `caja-gimnasio-${period}-${today}.csv`,
      ['Fecha', 'Hora', 'Tipo', 'Persona / Origen', 'Categoría', 'Descripción', 'Medio de Pago', 'Monto'],
      filteredList.map((t) => [
        t.dateKey,
        t.timeStr,
        getTransactionTypeLabel(t.type),
        t.memberName,
        t.category,
        t.description,
        getPaymentMethodLabel(t.paymentMethod),
        t.type === 'expense' ? -t.amount : t.amount,
      ]),
    );
  };

  const handleQuickPaySelect = (memberId: string) => {
    setQuickPayMemberId(memberId);
    const found = members.find((m) => m.id === memberId);
    if (found) {
      onOpenPaymentForMember(found);
      setQuickPayMemberId('');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Action & Period Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              { id: 'today', label: 'Hoy' },
              { id: 'week', label: 'Últimos 7 días' },
              { id: 'month', label: 'Este mes' },
              { id: 'all', label: 'Todo el historial' },
            ] as { id: PeriodFilter; label: string }[]
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setPeriod(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                period === item.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {members.length > 0 && (
            <div className="flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-emerald-700 shrink-0 hidden sm:block" />
              <select
                value={quickPayMemberId}
                onChange={(e) => handleQuickPaySelect(e.target.value)}
                className="px-3 py-2 text-xs font-medium border border-emerald-300 bg-emerald-50 text-emerald-900 rounded-lg focus:outline-none cursor-pointer"
              >
                <option value="">+ Cobrar a un socio...</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName} {m.balance < 0 ? `(Debe ${formatCurrency(Math.abs(m.balance), currencySymbol)})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={onOpenExpense}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <MinusCircle className="w-3.5 h-3.5" />
            Registrar gasto
          </button>

          {onOpenPaymentSettings && (
            <button
              type="button"
              onClick={onOpenPaymentSettings}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              Configurar Alias / CBU
            </button>
          )}

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredList.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
        </div>
      </div>

      {/* Financial Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Dinero abonado (Ingresos)</p>
          <p className="font-display text-2xl font-bold text-emerald-700 tabular-nums mt-1.5">
            {formatCurrency(summary.totalIncome, currencySymbol)}
          </p>
          <p className="text-xs text-slate-500 mt-1.5 tabular-nums">
            Cuotas cargadas: {formatCurrency(summary.totalCharges, currencySymbol)}
          </p>
          {(summary.totalDiscounts > 0 || summary.totalSurcharges > 0) && (
            <p className="text-xs text-slate-500 mt-1 tabular-nums">
              Descuentos: <span className="text-emerald-700">{formatCurrency(summary.totalDiscounts, currencySymbol)}</span>
              {' · '}Recargos: <span className="text-amber-700">{formatCurrency(summary.totalSurcharges, currencySymbol)}</span>
            </p>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Gastos operativos</p>
          <p className="font-display text-2xl font-bold text-red-700 tabular-nums mt-1.5">
            {formatCurrency(summary.totalExpenses, currencySymbol)}
          </p>
          <p className="text-xs text-slate-500 mt-1.5">Alquiler, servicios, insumos y mantenimiento</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Balance neto de caja</p>
          <p
            className={`font-display text-2xl font-bold tabular-nums mt-1.5 ${
              summary.netBalance < 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {formatCurrency(summary.netBalance, currencySymbol)}
          </p>
          <p className="text-xs text-slate-500 mt-1.5">Ingresos abonados menos gastos</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Desglose neto por medio</p>
          <div className="mt-2 space-y-1 text-xs font-mono tabular-nums">
            <div className="flex justify-between">
              <span className="text-slate-600 font-sans">Efectivo:</span>
              <span className="font-semibold text-slate-900">{formatCurrency(summary.cashNet, currencySymbol)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600 font-sans">Transferencia:</span>
              <span className="font-semibold text-slate-900">{formatCurrency(summary.transferNet, currencySymbol)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600 font-sans">Tarjeta / QR:</span>
              <span className="font-semibold text-slate-900">{formatCurrency(summary.digitalNet, currencySymbol)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Filters & Ledger Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | TransactionType)}
              className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white focus:outline-none"
            >
              <option value="all">Todos los movimientos</option>
              <option value="payment">Solo pagos recibidos</option>
              <option value="charge">Solo cargos a cuenta</option>
              <option value="expense">Solo gastos del gimnasio</option>
              <option value="discount">Solo descuentos por pronto pago</option>
            </select>

            <select
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value as 'all' | PaymentMethod)}
              className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white focus:outline-none"
            >
              <option value="all">Todos los medios</option>
              <option value="cash">Efectivo</option>
              <option value="transfer">Transferencia</option>
              <option value="debit">Débito</option>
              <option value="credit">Crédito</option>
              <option value="qr">QR / Billetera</option>
              <option value="account">Cuenta Corriente</option>
            </select>
          </div>

          <div className="relative sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar socio o concepto..."
              className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
            />
          </div>
        </div>

        {filteredList.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            No hay movimientos financieros para los filtros seleccionados.
          </div>
        ) : (
          <>
            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredList.map((tx) => {
                const member = tx.memberId
                  ? members.find((m) => m.id === tx.memberId)
                  : undefined;
                return (
                  <div key={tx.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-[11px] text-slate-500">
                          <span className="font-mono tabular-nums">
                            {formatShortDate(tx.dateKey)} · {tx.timeStr}
                          </span>
                          <span>·</span>
                          <span
                            className={
                              tx.type === 'payment' || tx.type === 'discount'
                                ? 'text-emerald-700 font-medium'
                                : tx.type === 'expense'
                                  ? 'text-red-700 font-medium'
                                  : 'text-amber-700 font-medium'
                            }
                          >
                            {getTransactionTypeLabel(tx.type)}
                          </span>
                        </div>
                        {member ? (
                          <button
                            type="button"
                            onClick={() => onOpenMemberDetail(member)}
                            className="font-semibold text-sm text-slate-900 hover:underline text-left mt-0.5 cursor-pointer"
                          >
                            {tx.memberName}
                          </button>
                        ) : (
                          <p className="font-semibold text-sm text-slate-900 mt-0.5">{tx.memberName}</p>
                        )}
                      </div>

                      <span
                        className={`text-sm font-mono font-bold tabular-nums shrink-0 ${
                          tx.type === 'payment'
                            ? 'text-emerald-700'
                            : tx.type === 'expense'
                              ? 'text-red-700'
                              : 'text-slate-700'
                        }`}
                      >
                        {tx.type === 'payment' ? '+' : tx.type === 'expense' ? '-' : ''}
                        {formatCurrency(tx.amount, currencySymbol)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="truncate">
                        {tx.category} · {getPaymentMethodLabel(tx.paymentMethod)}
                      </span>
                      {confirmDeleteId === tx.id ? (
                        <div className="inline-flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteTransaction(tx);
                              setConfirmDeleteId(null);
                            }}
                            className="px-2 py-1 text-xs font-semibold text-white bg-red-700 rounded cursor-pointer"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="text-xs text-slate-500 cursor-pointer"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(tx.id)}
                          className="p-1.5 text-slate-400 hover:text-red-700 rounded-md cursor-pointer shrink-0"
                          aria-label="Anular movimiento"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Fecha y hora</th>
                    <th className="py-3 px-4">Tipo</th>
                    <th className="py-3 px-4">Persona / Detalle</th>
                    <th className="py-3 px-4">Medio</th>
                    <th className="py-3 px-4 text-right">Importe</th>
                    <th className="py-3 px-4 text-right">Anular</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredList.map((tx) => {
                    const member = tx.memberId
                      ? members.find((m) => m.id === tx.memberId)
                      : undefined;
                    return (
                      <tr key={tx.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                          {formatShortDate(tx.dateKey)} · {tx.timeStr}
                        </td>
                        <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                          <span
                            className={
                              tx.type === 'payment'
                                ? 'text-emerald-700'
                                : tx.type === 'expense'
                                  ? 'text-red-700'
                                  : 'text-amber-700'
                            }
                          >
                            {getTransactionTypeLabel(tx.type)}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          {member ? (
                            <button
                              type="button"
                              onClick={() => onOpenMemberDetail(member)}
                              className="font-semibold text-slate-900 hover:underline cursor-pointer text-left"
                            >
                              {tx.memberName}
                            </button>
                          ) : (
                            <span className="font-semibold text-slate-900">{tx.memberName}</span>
                          )}
                          <p className="text-xs text-slate-500">
                            {tx.category}
                            {tx.description ? ` — ${tx.description}` : ''}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                          {getPaymentMethodLabel(tx.paymentMethod)}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                            tx.type === 'payment'
                              ? 'text-emerald-700'
                              : tx.type === 'expense'
                                ? 'text-red-700'
                                : 'text-slate-700'
                          }`}
                        >
                          {tx.type === 'payment' ? '+' : tx.type === 'expense' ? '-' : ''}
                          {formatCurrency(tx.amount, currencySymbol)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {confirmDeleteId === tx.id ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={async () => {
                                  await onDeleteTransaction(tx);
                                  setConfirmDeleteId(null);
                                }}
                                className="px-2 py-1 text-xs font-semibold text-white bg-red-700 rounded cursor-pointer"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(tx.id)}
                              title="Anular y revertir en cuenta"
                              className="p-1.5 text-slate-400 hover:text-red-700 rounded-md hover:bg-red-50 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
