import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CreditCard,
  Download,
  PlusCircle,
  Search,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import {
  exportToCsv,
  formatCurrency,
  formatShortDate,
  getMemberStatusLabel,
  getTodayDateKey,
  isDateExpired,
} from '../lib/formatters';
import type { Member } from '../types/gym';

interface MembersViewProps {
  members: Member[];
  currencySymbol: string;
  onOpenNewMember: () => void;
  onOpenMemberDetail: (member: Member) => void;
  onOpenPayment: (member: Member) => void;
  onOpenCharge: (member: Member) => void;
  onCheckInMember: (member: Member) => Promise<void>;
}

type MemberFilter = 'all' | 'debt' | 'settled' | 'expired' | 'paused';

export function MembersView({
  members,
  currencySymbol,
  onOpenNewMember,
  onOpenMemberDetail,
  onOpenPayment,
  onOpenCharge,
  onCheckInMember,
}: MembersViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<MemberFilter>('all');
  const [checkedId, setCheckedId] = useState<string | null>(null);
  const today = getTodayDateKey();

  const counts = useMemo(() => {
    return {
      all: members.length,
      debt: members.filter((m) => m.balance < 0).length,
      settled: members.filter((m) => m.balance >= 0).length,
      expired: members.filter((m) => isDateExpired(m.membershipExpiresAt, today) || m.status === 'expired').length,
      paused: members.filter((m) => m.status === 'paused').length,
    };
  }, [members, today]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter((m) => {
      if (filter === 'debt' && m.balance >= 0) return false;
      if (filter === 'settled' && m.balance < 0) return false;
      if (filter === 'expired' && !isDateExpired(m.membershipExpiresAt, today) && m.status !== 'expired') {
        return false;
      }
      if (filter === 'paused' && m.status !== 'paused') return false;

      if (!q) return true;
      return (
        m.fullName.toLowerCase().includes(q) ||
        m.dni.toLowerCase().includes(q) ||
        m.phone.toLowerCase().includes(q) ||
        m.planName.toLowerCase().includes(q)
      );
    });
  }, [members, search, filter, today]);

  const totals = useMemo(() => {
    return filteredMembers.reduce(
      (acc, m) => {
        acc.totalPaid += m.totalPaid;
        if (m.balance < 0) acc.totalDebt += Math.abs(m.balance);
        if (m.balance > 0) acc.totalCredit += m.balance;
        return acc;
      },
      { totalPaid: 0, totalDebt: 0, totalCredit: 0 },
    );
  }, [filteredMembers]);

  const handleExportCsv = () => {
    exportToCsv(
      `socios-gimnasio-${today}.csv`,
      [
        'Nombre',
        'DNI',
        'PIN Portal',
        'Teléfono',
        'Email',
        'Plan',
        'Estado',
        'Vencimiento',
        'Total Cargado',
        'Total Abonado',
        'Balance',
        'Visitas Totales',
        'Última Visita',
      ],
      filteredMembers.map((m) => [
        m.fullName,
        m.dni,
        m.portalPin || '',
        m.phone,
        m.email,
        m.planName,
        getMemberStatusLabel(m.status),
        m.membershipExpiresAt,
        m.totalCharged,
        m.totalPaid,
        m.balance,
        m.totalVisits,
        m.lastVisitDate,
      ]),
    );
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              { id: 'all', label: `Todos (${counts.all})` },
              { id: 'debt', label: `Con deuda (${counts.debt})` },
              { id: 'settled', label: `Al día (${counts.settled})` },
              { id: 'expired', label: `Vencidos (${counts.expired})` },
              { id: 'paused', label: `Pausados (${counts.paused})` },
            ] as { id: MemberFilter; label: string }[]
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                filter === item.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar nombre, DNI, teléfono..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
            />
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredMembers.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar CSV
          </button>
          <button
            type="button"
            onClick={onOpenNewMember}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4" />
            Nuevo socio
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex items-center justify-between">
          <span className="text-xs text-slate-500">Total abonado (listado)</span>
          <span className="text-base font-mono font-bold tabular-nums text-emerald-700">
            {formatCurrency(totals.totalPaid, currencySymbol)}
          </span>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex items-center justify-between">
          <span className="text-xs text-slate-500">Deuda acumulada a cobrar</span>
          <span className="text-base font-mono font-bold tabular-nums text-red-700">
            {formatCurrency(totals.totalDebt, currencySymbol)}
          </span>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex items-center justify-between">
          <span className="text-xs text-slate-500">Saldos a favor</span>
          <span className="text-base font-mono font-bold tabular-nums text-slate-900">
            {formatCurrency(totals.totalCredit, currencySymbol)}
          </span>
        </div>
      </div>

      {/* Members Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filteredMembers.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm text-slate-600 mb-4">
              {members.length === 0
                ? 'Aún no registraste socios en el gimnasio.'
                : 'No hay socios que coincidan con el filtro seleccionado.'}
            </p>
            {members.length === 0 && (
              <button
                type="button"
                onClick={onOpenNewMember}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                Agregar primer socio
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-slate-200">
              {filteredMembers.map((member) => {
                const expired = isDateExpired(member.membershipExpiresAt, today);
                return (
                  <div key={member.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => onOpenMemberDetail(member)}
                        className="text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <p className="font-semibold text-slate-900 truncate">{member.fullName}</p>
                        <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                          {member.dni ? `DNI ${member.dni}` : 'Sin DNI'}
                          {member.portalPin ? ` · PIN ${member.portalPin}` : ''}
                          {member.phone ? ` · ${member.phone}` : ''}
                        </p>
                      </button>

                      <div className="text-right font-mono tabular-nums shrink-0">
                        {member.balance < 0 ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            Debe {formatCurrency(Math.abs(member.balance), currencySymbol)}
                          </span>
                        ) : member.balance > 0 ? (
                          <span className="text-xs font-semibold text-emerald-700">
                            A favor {formatCurrency(member.balance, currencySymbol)}
                          </span>
                        ) : (
                          <span className="text-xs text-emerald-700 font-medium">Al día</span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                      <span>
                        {member.planName || 'Sin plan'}
                        {member.routineTitle ? ` · ${member.routineTitle}` : ''}
                      </span>
                      <span
                        className={
                          member.status === 'paused'
                            ? 'text-amber-700 font-medium'
                            : expired || member.status === 'expired'
                              ? 'text-red-700 font-medium'
                              : 'text-emerald-700 font-medium'
                        }
                      >
                        {expired && member.status === 'active'
                          ? 'Vencido'
                          : getMemberStatusLabel(member.status)}
                        {member.membershipExpiresAt
                          ? ` · ${formatShortDate(member.membershipExpiresAt)}`
                          : ''}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onOpenPayment(member)}
                        className="inline-flex items-center justify-center gap-1 py-2 px-2 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-lg cursor-pointer"
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        Abonar
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenCharge(member)}
                        className="inline-flex items-center justify-center gap-1 py-2 px-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                      >
                        <PlusCircle className="w-3.5 h-3.5" />
                        Cargo
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await onCheckInMember(member);
                          setCheckedId(member.id);
                          setTimeout(() => setCheckedId(null), 1800);
                        }}
                        className="inline-flex items-center justify-center gap-1 py-2 px-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                      >
                        {checkedId === member.id ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <UserCheck className="w-3.5 h-3.5" />
                        )}
                        {checkedId === member.id ? 'OK' : 'Ingreso'}
                      </button>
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
                    <th className="py-3 px-4">Socio</th>
                    <th className="py-3 px-4">Plan, rutina y vencimiento</th>
                    <th className="py-3 px-4 text-right">Asistencias</th>
                    <th className="py-3 px-4 text-right">Abonado</th>
                    <th className="py-3 px-4 text-right">Balance</th>
                    <th className="py-3 px-4 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredMembers.map((member) => {
                    const expired = isDateExpired(member.membershipExpiresAt, today);
                    return (
                      <tr key={member.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => onOpenMemberDetail(member)}
                            className="text-left group cursor-pointer"
                          >
                            <p className="font-semibold text-slate-900 group-hover:underline">
                              {member.fullName}
                            </p>
                            <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                              {member.dni ? `DNI ${member.dni}` : 'Sin DNI'}
                              {member.portalPin ? ` · PIN ${member.portalPin}` : ''}
                              {member.phone ? ` · ${member.phone}` : ''}
                            </p>
                          </button>
                        </td>
                        <td className="py-3 px-4">
                          <p className="text-sm text-slate-800">{member.planName || 'Sin plan'}</p>
                          <p className="text-xs mt-0.5">
                            <span
                              className={
                                member.status === 'paused'
                                  ? 'text-amber-700 font-medium'
                                  : expired || member.status === 'expired'
                                    ? 'text-red-700 font-medium'
                                    : 'text-emerald-700 font-medium'
                              }
                            >
                              {expired && member.status === 'active'
                                ? 'Vencido'
                                : getMemberStatusLabel(member.status)}
                            </span>
                            {member.membershipExpiresAt && (
                              <span className="text-slate-500 font-mono tabular-nums">
                                {' · '}Vence {formatShortDate(member.membershipExpiresAt)}
                              </span>
                            )}
                            {member.routineTitle && (
                              <span className="text-slate-500">
                                {' · '}Rutina: {member.routineTitle}
                              </span>
                            )}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          <p className="text-slate-900 font-medium">{member.totalVisits}</p>
                          <p className="text-xs text-slate-500">
                            {member.lastVisitDate ? formatShortDate(member.lastVisitDate) : 'Sin visitas'}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          {formatCurrency(member.totalPaid, currencySymbol)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {member.balance < 0 ? (
                            <span className="inline-flex items-center justify-end gap-1 font-semibold text-red-700">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                              Debe {formatCurrency(Math.abs(member.balance), currencySymbol)}
                            </span>
                          ) : member.balance > 0 ? (
                            <span className="font-semibold text-emerald-700">
                              A favor {formatCurrency(member.balance, currencySymbol)}
                            </span>
                          ) : (
                            <span className="text-emerald-700 font-medium">Al día</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => onOpenPayment(member)}
                              title="Registrar pago"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              Abonar
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenCharge(member)}
                              title="Cargar cuota o consumo"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <PlusCircle className="w-3.5 h-3.5" />
                              Cargo
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await onCheckInMember(member);
                                setCheckedId(member.id);
                                setTimeout(() => setCheckedId(null), 1800);
                              }}
                              title="Registrar asistencia hoy"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                            >
                              {checkedId === member.id ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : (
                                <UserCheck className="w-3.5 h-3.5" />
                              )}
                              {checkedId === member.id ? 'OK' : 'Ingreso'}
                            </button>
                          </div>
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
