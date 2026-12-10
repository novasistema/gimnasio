import { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Search,
  Ticket,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {
  addDaysToDateKey,
  formatCurrency,
  formatShortDate,
  formatWeekdayShort,
  getTodayDateKey,
} from '../lib/formatters';
import type { AttendanceRecord, Member } from '../types/gym';

interface AttendanceViewProps {
  members: Member[];
  attendance: AttendanceRecord[];
  currencySymbol: string;
  onCheckInMember: (member: Member, dateKey: string) => Promise<void>;
  onOpenDayPass: (dateKey: string) => void;
  onDeleteAttendance: (record: AttendanceRecord) => Promise<void>;
  onOpenMemberDetail: (member: Member) => void;
}

export function AttendanceView({
  members,
  attendance,
  currencySymbol,
  onCheckInMember,
  onOpenDayPass,
  onDeleteAttendance,
  onOpenMemberDetail,
}: AttendanceViewProps) {
  const today = getTodayDateKey();
  const [selectedDate, setSelectedDate] = useState(today);
  const [memberSearch, setMemberSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const dayRecords = useMemo(() => {
    return attendance
      .filter((a) => a.dateKey === selectedDate)
      .sort((a, b) => b.timeStr.localeCompare(a.timeStr));
  }, [attendance, selectedDate]);

  const dailySummary = useMemo(() => {
    const map = new Map<string, { total: number; members: number; dayPasses: number }>();
    for (const rec of attendance) {
      const prev = map.get(rec.dateKey) || { total: 0, members: 0, dayPasses: 0 };
      prev.total += 1;
      if (rec.entryType === 'day_pass') prev.dayPasses += 1;
      else prev.members += 1;
      map.set(rec.dateKey, prev);
    }
    const rows = Array.from(map.entries())
      .map(([dateKey, counts]) => ({ dateKey, ...counts }))
      .sort((a, b) => b.dateKey.localeCompare(a.dateKey));

    const avgPerDay =
      rows.length > 0
        ? Math.round((rows.reduce((acc, r) => acc + r.total, 0) / rows.length) * 10) / 10
        : 0;
    const peakDay = rows.reduce(
      (best, r) => (r.total > best.total ? r : best),
      { dateKey: '', total: 0, members: 0, dayPasses: 0 },
    );

    return { rows: rows.slice(0, 20), avgPerDay, peakDay };
  }, [attendance]);

  const matchingMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    const list = q
      ? members.filter(
          (m) =>
            m.fullName.toLowerCase().includes(q) ||
            m.dni.toLowerCase().includes(q),
        )
      : members;
    return list.slice(0, 8);
  }, [members, memberSearch]);

  const checkedInSelectedDate = useMemo(() => {
    return new Set(dayRecords.map((r) => r.memberId).filter(Boolean));
  }, [dayRecords]);

  return (
    <div className="space-y-6">
      {/* Date Selector Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSelectedDate(addDaysToDateKey(selectedDate, -1))}
            aria-label="Día anterior"
            className="p-2 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4 text-slate-700" />
          </button>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
            className="px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
          />
          <button
            type="button"
            onClick={() => setSelectedDate(addDaysToDateKey(selectedDate, 1))}
            aria-label="Día siguiente"
            className="p-2 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4 text-slate-700" />
          </button>
          {selectedDate !== today && (
            <button
              type="button"
              onClick={() => setSelectedDate(today)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer whitespace-nowrap"
            >
              Ir a hoy
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => onOpenDayPass(selectedDate)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
        >
          <Ticket className="w-4 h-4" />
          Registrar pase diario
        </button>
      </div>

      {/* Day KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">
            Personas el {formatShortDate(selectedDate)}
          </p>
          <p className="font-display text-3xl font-bold text-slate-900 tabular-nums mt-1.5">
            {dayRecords.length}
          </p>
          <p className="text-xs text-slate-500 mt-1.5">
            {dayRecords.filter((r) => r.entryType === 'member').length} socios ·{' '}
            {dayRecords.filter((r) => r.entryType === 'day_pass').length} pases diarios
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Promedio diario</p>
          <p className="font-display text-3xl font-bold text-slate-900 tabular-nums mt-1.5">
            {dailySummary.avgPerDay}
          </p>
          <p className="text-xs text-slate-500 mt-1.5">Personas por día con actividad</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Jornada de mayor concurrencia</p>
          <p className="font-display text-3xl font-bold text-slate-900 tabular-nums mt-1.5">
            {dailySummary.peakDay.total}
          </p>
          <p className="text-xs text-slate-500 mt-1.5 font-mono tabular-nums">
            {dailySummary.peakDay.dateKey
              ? `El ${formatShortDate(dailySummary.peakDay.dateKey)}`
              : 'Sin registros aún'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Check-in & Day List */}
        <div className="lg:col-span-8 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Anotar ingreso de socio para el {formatShortDate(selectedDate)}
              </h2>
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="Buscar socio por nombre o DNI..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
              />
            </div>

            {matchingMembers.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                {matchingMembers.map((m) => {
                  const isPresent = checkedInSelectedDate.has(m.id);
                  return (
                    <div
                      key={m.id}
                      className="px-3 py-2 rounded-lg border border-slate-200 flex items-center justify-between gap-2 bg-slate-50/60"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 truncate">{m.fullName}</p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {m.balance < 0
                            ? `Debe ${formatCurrency(Math.abs(m.balance), currencySymbol)}`
                            : 'Al día'}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busyId === m.id}
                        onClick={async () => {
                          setBusyId(m.id);
                          try {
                            await onCheckInMember(m, selectedDate);
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          isPresent
                            ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                            : 'bg-slate-900 text-white hover:bg-slate-800'
                        }`}
                      >
                        <UserCheck className="w-3 h-3" />
                        {isPresent ? 'Sumar otro' : 'Presente'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Day Attendance Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Ingresos del {formatShortDate(selectedDate)} ({dayRecords.length})
              </h3>
            </div>
            {dayRecords.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                No hay asistencias registradas para esta fecha.
              </div>
            ) : (
              <>
                {/* Mobile Card List */}
                <div className="md:hidden divide-y divide-slate-100">
                  {dayRecords.map((rec) => {
                    const member = rec.memberId
                      ? members.find((m) => m.id === rec.memberId)
                      : undefined;
                    return (
                      <div key={rec.id} className="p-4 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
                            <span>{rec.timeStr} hs</span>
                            <span>·</span>
                            <span className="font-sans">
                              {rec.entryType === 'day_pass' ? 'Pase Diario' : rec.planName}
                            </span>
                          </div>
                          {member ? (
                            <button
                              type="button"
                              onClick={() => onOpenMemberDetail(member)}
                              className="font-semibold text-sm text-slate-900 hover:underline text-left mt-0.5 cursor-pointer"
                            >
                              {rec.memberName}
                            </button>
                          ) : (
                            <p className="font-semibold text-sm text-slate-900 mt-0.5">{rec.memberName}</p>
                          )}
                          <p className="text-xs mt-0.5 font-mono tabular-nums">
                            {rec.balanceAtCheckIn < 0 ? (
                              <span className="text-red-700 font-medium">
                                Debía {formatCurrency(Math.abs(rec.balanceAtCheckIn), currencySymbol)}
                              </span>
                            ) : (
                              <span className="text-emerald-700">Al día</span>
                            )}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onDeleteAttendance(rec)}
                          aria-label="Eliminar registro de asistencia"
                          className="p-2 text-slate-400 hover:text-red-700 rounded-lg hover:bg-red-50 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-2.5 px-4">Hora</th>
                        <th className="py-2.5 px-4">Persona</th>
                        <th className="py-2.5 px-4">Tipo / Plan</th>
                        <th className="py-2.5 px-4 text-right">Saldo al ingresar</th>
                        <th className="py-2.5 px-4 text-right">Quitar</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {dayRecords.map((rec) => {
                        const member = rec.memberId
                          ? members.find((m) => m.id === rec.memberId)
                          : undefined;
                        return (
                          <tr key={rec.id} className="hover:bg-slate-50">
                            <td className="py-2.5 px-4 font-mono tabular-nums text-xs text-slate-600">
                              {rec.timeStr} hs
                            </td>
                            <td className="py-2.5 px-4 font-medium text-slate-900">
                              {member ? (
                                <button
                                  type="button"
                                  onClick={() => onOpenMemberDetail(member)}
                                  className="hover:underline cursor-pointer text-left"
                                >
                                  {rec.memberName}
                                </button>
                              ) : (
                                rec.memberName
                              )}
                              {rec.notes && (
                                <p className="text-xs text-slate-500 font-normal">{rec.notes}</p>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-xs text-slate-600">
                              {rec.entryType === 'day_pass' ? 'Pase Diario' : rec.planName}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs">
                              {rec.balanceAtCheckIn < 0 ? (
                                <span className="text-red-700 font-medium">
                                  Debía {formatCurrency(Math.abs(rec.balanceAtCheckIn), currencySymbol)}
                                </span>
                              ) : (
                                <span className="text-emerald-700">Al día</span>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => onDeleteAttendance(rec)}
                                aria-label="Eliminar registro de asistencia"
                                className="p-1.5 text-slate-400 hover:text-red-700 rounded-md hover:bg-red-50 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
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

        {/* Daily Breakdown Summary Sidebar */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden h-fit">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h3 className="font-display text-base font-semibold text-slate-900">
              Resumen de personas por día
            </h3>
            <p className="text-xs text-slate-500">Haz clic en un día para ver su detalle.</p>
          </div>
          {dailySummary.rows.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Aún no hay días registrados.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {dailySummary.rows.map((row) => (
                <button
                  key={row.dateKey}
                  type="button"
                  onClick={() => setSelectedDate(row.dateKey)}
                  className={`w-full px-5 py-3 flex items-center justify-between text-left hover:bg-slate-50 transition-colors cursor-pointer ${
                    row.dateKey === selectedDate ? 'bg-slate-50' : ''
                  }`}
                >
                  <div>
                    <p className="text-sm font-medium text-slate-900 font-mono tabular-nums">
                      {formatShortDate(row.dateKey)}
                    </p>
                    <p className="text-xs text-slate-500 capitalize">
                      {formatWeekdayShort(row.dateKey)} · {row.members} socios · {row.dayPasses} pases
                    </p>
                  </div>
                  <span className="text-sm font-mono font-bold tabular-nums text-slate-900">
                    {row.total}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
