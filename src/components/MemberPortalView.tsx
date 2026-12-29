import { useEffect, useMemo, useRef, useState } from 'react';
import {
  computeAdjustAmount,
  describeAdjustValue,
  getBillingAdjustSettings,
} from '../lib/billingAdjust';
import {
  AlertCircle,
  Bell,
  BellRing,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Dumbbell,
  ExternalLink,
  LogOut,
  MessageCircle,
  Pause,
  Play,
  RotateCcw,
  Timer,
  Wallet,
  X,
  Youtube,
} from 'lucide-react';
import {
  extractYouTubeVideoId,
  formatCurrency,
  formatShortDate,
  getExerciseMediaType,
  getMemberStatusLabel,
  getMessagePriorityLabel,
  getRoutineLevelLabel,
  getTodayDateKey,
  isDateExpired,
  normalizeWhatsappDigits,
  sanitizeHttpsUrl,
} from '../lib/formatters';
import type {
  AttendanceRecord,
  PortalMessage,
  PortalSummary,
  Transaction,
} from '../types/gym';
import { GymLogo } from './GymLogo';

interface MemberPortalViewProps {
  dni: string;
  summary: PortalSummary;
  messages: PortalMessage[];
  recentTransactions?: Transaction[];
  recentAttendance?: AttendanceRecord[];
  onMarkRead: (messageId: string) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onExit: () => void;
}

type PortalTab = 'account' | 'routine' | 'messages';

interface RestTimerState {
  exerciseName: string;
  secondsLeft: number;
  running: boolean;
}

function playRestChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {
    // ignore audio restrictions on mobile browsers
  }
}

function formatTimerClock(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function MemberPortalView({
  dni,
  summary,
  messages,
  recentTransactions = [],
  recentAttendance = [],
  onMarkRead,
  onMarkAllRead,
  onExit,
}: MemberPortalViewProps) {
  const today = getTodayDateKey();
  const expired = isDateExpired(summary.membershipExpiresAt, today);
  const hasDebt = summary.balance < 0;
  const portalAdjust = getBillingAdjustSettings(summary);
  const isMonthPaid = !hasDebt && !expired && summary.status === 'active';

  const unreadMessages = messages.filter((m) => !m.read);
  const unreadCount = unreadMessages.length;
  const notifiedIdsRef = useRef<Set<string>>(new Set());

  const [activeTab, setActiveTab] = useState<PortalTab>('account');
  const [copiedField, setCopiedField] = useState<'alias' | 'cbu' | 'amount' | null>(null);
  const [paySheetOpen, setPaySheetOpen] = useState(false);
  const [payMode, setPayMode] = useState<'debt' | 'plan'>(() => (hasDebt ? 'debt' : 'plan'));
  const [playingVideoIds, setPlayingVideoIds] = useState<Record<string, boolean>>({});
  const [failedImgIds, setFailedImgIds] = useState<Record<string, boolean>>({});
  const [zoomedImage, setZoomedImage] = useState<{ name: string; url: string } | null>(null);

  const [notifPermission, setNotifPermission] = useState<string>(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      return window.Notification.permission;
    }
    return 'unsupported';
  });

  // Routine interactive day & set tracking (persisted locally per member DNI & day)
  const exercises = useMemo(() => summary.routineExercises || [], [summary.routineExercises]);
  const dayLabels = useMemo(() => {
    const seen: string[] = [];
    for (const ex of exercises) {
      if (!seen.includes(ex.dayLabel)) seen.push(ex.dayLabel);
    }
    return seen;
  }, [exercises]);

  const [selectedDay, setSelectedDay] = useState<string>(() => dayLabels[0] || 'ALL');
  useEffect(() => {
    if (dayLabels.length === 0) {
      setSelectedDay('ALL');
    } else if (selectedDay !== 'ALL' && !dayLabels.includes(selectedDay)) {
      setSelectedDay(dayLabels[0]);
    }
  }, [dayLabels, selectedDay]);

  const workoutStorageKey = `forja_workout_${dni}_${today}`;
  const [completedSets, setCompletedSets] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem(workoutStorageKey);
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });

  const updateCompletedSets = (next: Record<string, boolean>) => {
    setCompletedSets(next);
    try {
      localStorage.setItem(workoutStorageKey, JSON.stringify(next));
    } catch {
      // ignore storage quota
    }
  };

  const toggleSet = (exerciseId: string, setNumber: number) => {
    const key = `${exerciseId}_${setNumber}`;
    const next = { ...completedSets, [key]: !completedSets[key] };
    updateCompletedSets(next);
  };

  // Rest countdown timer
  const [restTimer, setRestTimer] = useState<RestTimerState | null>(null);

  useEffect(() => {
    if (!restTimer || !restTimer.running) return;
    if (restTimer.secondsLeft <= 0) {
      playRestChime();
      setRestTimer((prev) => (prev ? { ...prev, running: false } : null));
      return;
    }
    const timer = window.setInterval(() => {
      setRestTimer((prev) => {
        if (!prev || !prev.running) return prev;
        if (prev.secondsLeft <= 1) {
          playRestChime();
          return { ...prev, secondsLeft: 0, running: false };
        }
        return { ...prev, secondsLeft: prev.secondsLeft - 1 };
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [restTimer?.running, restTimer?.secondsLeft]);

  const startRestTimer = (exerciseName: string, seconds: number) => {
    if (seconds <= 0) return;
    setRestTimer({
      exerciseName,
      secondsLeft: seconds,
      running: true,
    });
  };

  // Trigger native browser notification for newly arrived unread messages when permitted
  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (window.Notification.permission !== 'granted') return;

    for (const msg of unreadMessages) {
      if (!notifiedIdsRef.current.has(msg.id)) {
        notifiedIdsRef.current.add(msg.id);
        try {
          new window.Notification(`${summary.gymName}: ${msg.title}`, {
            body: msg.body,
          });
        } catch {
          // ignore browser notification restriction inside sandboxed iframes
        }
      }
    }
  }, [unreadMessages, summary.gymName]);

  const handleEnableBrowserNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const res = await window.Notification.requestPermission();
      setNotifPermission(res);
    } catch {
      // ignore
    }
  };

  const handleCopy = async (field: 'alias' | 'cbu' | 'amount', value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 2500);
    } catch {
      // clipboard blocked fallback ignored
    }
  };

  const visibleExercises = useMemo(() => {
    if (selectedDay === 'ALL') return exercises;
    return exercises.filter((ex) => ex.dayLabel === selectedDay);
  }, [exercises, selectedDay]);

  const dayStats = useMemo(() => {
    let total = 0;
    let done = 0;
    for (const ex of visibleExercises) {
      total += ex.sets;
      for (let s = 1; s <= ex.sets; s++) {
        if (completedSets[`${ex.id}_${s}`]) done += 1;
      }
    }
    return {
      total,
      done,
      pct: total > 0 ? Math.round((done / total) * 100) : 0,
    };
  }, [visibleExercises, completedSets]);

  const planDaysLabel =
    summary.sessionsPerWeek === 7
      ? 'Todos los días (Pase libre)'
      : summary.sessionsPerWeek > 0
        ? `${summary.sessionsPerWeek} ${summary.sessionsPerWeek === 1 ? 'día' : 'días'} por semana`
        : 'Según plan';

  const pendingDebtAmount = summary.balance < 0 ? Math.abs(summary.balance) : 0;
  const planQuotaAmount = summary.planPrice > 0 ? summary.planPrice : 0;
  const defaultQuotaAmount = pendingDebtAmount > 0 ? pendingDebtAmount : planQuotaAmount;
  const activePayAmount =
    payMode === 'debt' && pendingDebtAmount > 0
      ? pendingDebtAmount
      : planQuotaAmount || pendingDebtAmount;

  const copyTransferIdentifier = () => {
    if (summary.paymentAlias) {
      void handleCopy('alias', summary.paymentAlias);
    } else if (summary.paymentCbu) {
      void handleCopy('cbu', summary.paymentCbu);
    }
  };

  const handleOpenPaySheet = () => {
    setPayMode(pendingDebtAmount > 0 ? 'debt' : 'plan');
    copyTransferIdentifier();
    setPaySheetOpen(true);
  };

  const hasTransferData = Boolean(
    summary.paymentBank ||
      summary.paymentHolder ||
      summary.paymentAlias ||
      summary.paymentCbu ||
      summary.paymentInstructions,
  );
  const hasPaymentDetails = Boolean(
    hasTransferData || summary.paymentLink || summary.paymentWhatsapp,
  );
  const whatsappDigits = normalizeWhatsappDigits(summary.paymentWhatsapp);
  const safePaymentLink =
    summary.paymentLink && summary.paymentLink.startsWith('https://')
      ? summary.paymentLink
      : '';
  const mercadoPagoUrl = safePaymentLink || 'https://www.mercadopago.com.ar/home';

  const buildWhatsappHref = (amount: number) => {
    if (!whatsappDigits) return '';
    const amountText =
      amount > 0 ? ` por ${formatCurrency(amount, summary.currencySymbol)}` : '';
    const planText = summary.planName ? ` (${summary.planName} · ${planDaysLabel})` : '';
    return `https://wa.me/${whatsappDigits}?text=${encodeURIComponent(
      `Hola ${summary.gymName}! Soy ${summary.memberName} (DNI ${dni}). Envío mi comprobante de pago de cuota${amountText}${planText}.`,
    )}`;
  };
  const whatsappHref = buildWhatsappHref(defaultQuotaAmount);
  const sheetWhatsappHref = buildWhatsappHref(activePayAmount);

  const hasRoutine = Boolean(summary.routineTitle && exercises.length > 0);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col overflow-x-hidden">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 h-14 sm:h-16 bg-white border-b border-slate-200 px-3 sm:px-8 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <GymLogo
            logoUrl={summary.logoUrl}
            gymName={summary.gymName}
            sizeClass="w-8 h-8 rounded-lg"
            iconClass="w-4 h-4"
          />
          <div className="min-w-0">
            <span className="font-display text-base sm:text-lg font-bold text-slate-900 truncate block">
              {summary.gymName}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('messages')}
            aria-label={`Tienes ${unreadCount} mensajes sin leer`}
            className="relative inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap min-h-[36px]"
          >
            {unreadCount > 0 ? (
              <BellRing className="w-4 h-4 text-orange-600" />
            ) : (
              <Bell className="w-4 h-4 text-slate-500" />
            )}
            <span className="hidden sm:inline">Mensajes</span>
            <span
              className={`font-mono tabular-nums font-semibold ${
                unreadCount > 0 ? 'text-orange-700' : 'text-slate-500'
              }`}
            >
              ({unreadCount})
            </span>
          </button>

          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap min-h-[36px]"
          >
            <LogOut className="w-3.5 h-3.5" />
            Salir
          </button>
        </div>
      </header>

      <main
        className={`flex-1 max-w-4xl w-full mx-auto p-3.5 sm:p-6 lg:p-8 space-y-5 ${
          restTimer ? 'pb-40 sm:pb-24' : 'pb-24 sm:pb-10'
        }`}
      >
        {/* Welcome Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <p className="text-xs font-mono tabular-nums text-slate-500 mb-0.5">
              Portal del socio · DNI {dni}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
              Hola, {summary.memberName}
            </h1>
          </div>

          {notifPermission === 'default' && (
            <button
              type="button"
              onClick={handleEnableBrowserNotifications}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap self-start sm:self-auto min-h-[40px]"
            >
              <Bell className="w-3.5 h-3.5 text-orange-600" />
              Activar alertas en este dispositivo
            </button>
          )}
        </div>

        {/* Immediate Unread Notification Banner */}
        {unreadCount > 0 && activeTab !== 'messages' && (
          <div className="bg-orange-50 border border-orange-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <BellRing className="w-5 h-5 text-orange-700 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-orange-800">
                  Tienes {unreadCount} {unreadCount === 1 ? 'mensaje nuevo' : 'mensajes nuevos'} del gimnasio
                </p>
                <p className="text-sm font-semibold text-slate-900 mt-0.5">
                  {unreadMessages[0].title}
                </p>
                <p className="text-xs text-slate-700 mt-1 line-clamp-2">
                  {unreadMessages[0].body}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('messages')}
                className="flex-1 sm:flex-initial px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap min-h-[38px]"
              >
                Ver mensajes
              </button>
              <button
                type="button"
                onClick={() => onMarkRead(unreadMessages[0].id)}
                className="flex-1 sm:flex-initial px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap min-h-[38px]"
              >
                Marcar leído
              </button>
            </div>
          </div>
        )}

        {/* Desktop / Tablet Section Switcher */}
        <div className="hidden sm:grid grid-cols-3 gap-1.5 p-1 bg-slate-200/70 rounded-xl">
          <button
            type="button"
            onClick={() => setActiveTab('account')}
            className={`flex items-center justify-center gap-2 py-2.5 px-3 text-sm font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'account'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Wallet className="w-4 h-4" />
            Cuenta y pagos
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('routine')}
            className={`flex items-center justify-center gap-2 py-2.5 px-3 text-sm font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'routine'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Dumbbell className="w-4 h-4" />
            Mi rutina
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('messages')}
            className={`flex items-center justify-center gap-2 py-2.5 px-3 text-sm font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'messages'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Bell className="w-4 h-4" />
            Mensajes ({unreadCount > 0 ? `${unreadCount} nuevos` : messages.length})
          </button>
        </div>

        {/* TAB 1: ACCOUNT & PAYMENTS */}
        {activeTab === 'account' && (
          <div className="space-y-5">
            {/* Monthly Payment & Account Status */}
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div
                className={`px-4 sm:px-6 py-4 sm:py-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  isMonthPaid ? 'bg-emerald-50/50' : 'bg-red-50/40'
                }`}
              >
                <div className="flex items-start gap-3">
                  {isMonthPaid ? (
                    <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-6 h-6 text-red-700 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <p className="text-xs font-medium text-slate-600">Estado de tu cuota mensual</p>
                    <h2
                      className={`font-display text-lg sm:text-xl font-bold mt-0.5 ${
                        isMonthPaid ? 'text-emerald-800' : 'text-red-800'
                      }`}
                    >
                      {hasDebt
                        ? `Saldo pendiente: debes ${formatCurrency(Math.abs(summary.balance), summary.currencySymbol)}`
                        : expired || summary.status === 'expired'
                          ? 'Membresía vencida — pendiente de renovación'
                          : summary.status === 'paused'
                            ? 'Membresía pausada'
                            : 'Mes abonado — cuenta al día'}
                    </h2>
                    <p className="text-xs text-slate-600 mt-1">
                      Estado: <span className="font-medium">{getMemberStatusLabel(summary.status)}</span>
                      {summary.membershipExpiresAt && (
                        <>
                          {' · '}
                          <span className="font-mono tabular-nums">
                            {expired ? 'Venció el ' : 'Vence el '}
                            {formatShortDate(summary.membershipExpiresAt)}
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:items-end gap-2 shrink-0">
                  {summary.balance > 0 && (
                    <div className="text-left sm:text-right">
                      <p className="text-xs text-slate-500">Saldo a favor</p>
                      <p className="font-mono text-lg font-bold text-emerald-700 tabular-nums">
                        {formatCurrency(summary.balance, summary.currencySymbol)}
                      </p>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleOpenPaySheet}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#009EE3] hover:bg-[#0087C2] rounded-lg transition-colors cursor-pointer whitespace-nowrap min-h-[44px] w-full sm:w-auto shadow-sm"
                  >
                    <CreditCard className="w-4 h-4 shrink-0" />
                    <span>
                      {defaultQuotaAmount > 0
                        ? `Pagar cuota · ${formatCurrency(defaultQuotaAmount, summary.currencySymbol)}`
                        : 'Pagar cuota'}
                    </span>
                  </button>
                  <p className="text-[11px] text-slate-600 sm:text-right">
                    {summary.planName || 'Plan'} · {planDaysLabel}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
                <div className="p-4 sm:p-5">
                  <p className="text-xs text-slate-500">Total abonado</p>
                  <p className="font-mono text-base sm:text-lg font-bold tabular-nums text-emerald-700 mt-1">
                    {formatCurrency(summary.totalPaid, summary.currencySymbol)}
                  </p>
                </div>
                <div className="p-4 sm:p-5">
                  <p className="text-xs text-slate-500">Total cargos</p>
                  <p className="font-mono text-base sm:text-lg font-bold tabular-nums text-slate-900 mt-1">
                    {formatCurrency(summary.totalCharged, summary.currencySymbol)}
                  </p>
                </div>
                <div className="p-4 sm:p-5">
                  <p className="text-xs text-slate-500">Balance de cuenta</p>
                  <p
                    className={`font-mono text-base sm:text-lg font-bold tabular-nums mt-1 ${
                      summary.balance < 0 ? 'text-red-700' : 'text-emerald-700'
                    }`}
                  >
                    {summary.balance < 0
                      ? `-${formatCurrency(Math.abs(summary.balance), summary.currencySymbol)}`
                      : formatCurrency(summary.balance, summary.currencySymbol)}
                  </p>
                </div>
                <div className="p-4 sm:p-5">
                  <p className="text-xs text-slate-500">Asistencias totales</p>
                  <p className="font-mono text-base sm:text-lg font-bold tabular-nums text-slate-900 mt-1">
                    {summary.totalVisits}
                  </p>
                </div>
              </div>
            </section>

            {/* Payment Details for Students */}
            <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-200">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    Datos para realizar tu pago
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Importe calculado según tu plan ({planDaysLabel} · {summary.durationDays} días).
                  </p>
                </div>
                {defaultQuotaAmount > 0 && (
                  <div className="sm:text-right">
                    <p className="text-xs text-slate-500">
                      {pendingDebtAmount > 0 ? 'Saldo pendiente a abonar' : 'Valor de tu cuota'}
                    </p>
                    <p
                      className={`font-mono text-lg font-bold tabular-nums ${
                        pendingDebtAmount > 0 ? 'text-red-700' : 'text-slate-900'
                      }`}
                    >
                      {formatCurrency(defaultQuotaAmount, summary.currencySymbol)}
                    </p>
                  </div>
                )}
              </div>

              {!hasPaymentDetails ? (
                <div className="pt-4 space-y-3">
                  <p className="text-sm text-slate-600">
                    El gimnasio todavía no cargó los datos de transferencia o link de pago. Consulta
                    directamente en recepción para abonar tu cuota.
                  </p>
                  <button
                    type="button"
                    onClick={handleOpenPaySheet}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#009EE3] hover:bg-[#0087C2] rounded-lg transition-colors cursor-pointer min-h-[44px] w-full sm:w-auto"
                  >
                    <CreditCard className="w-4 h-4" />
                    {defaultQuotaAmount > 0
                      ? `Pagar cuota con Mercado Pago · ${formatCurrency(defaultQuotaAmount, summary.currencySymbol)}`
                      : 'Pagar cuota con Mercado Pago'}
                  </button>
                </div>
              ) : (
                <div className="pt-4 space-y-4">
                  {(summary.paymentBank || summary.paymentHolder) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                      {summary.paymentBank && (
                        <div>
                          <p className="text-xs text-slate-500">Banco / Billetera</p>
                          <p className="font-semibold text-slate-900 mt-0.5">
                            {summary.paymentBank}
                          </p>
                        </div>
                      )}
                      {summary.paymentHolder && (
                        <div>
                          <p className="text-xs text-slate-500">Titular de la cuenta</p>
                          <p className="font-semibold text-slate-900 mt-0.5">
                            {summary.paymentHolder}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {summary.paymentAlias && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="min-w-0">
                        <p className="text-xs text-slate-500">Alias para transferir</p>
                        <p className="font-mono text-sm sm:text-base font-bold text-slate-900 break-all mt-0.5">
                          {summary.paymentAlias}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy('alias', summary.paymentAlias || '')}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap min-h-[40px]"
                      >
                        {copiedField === 'alias' ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-700" />
                            Alias copiado
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            Copiar Alias
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {summary.paymentCbu && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="min-w-0">
                        <p className="text-xs text-slate-500">CBU / CVU</p>
                        <p className="font-mono text-sm font-bold text-slate-900 break-all mt-0.5">
                          {summary.paymentCbu}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy('cbu', summary.paymentCbu || '')}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap min-h-[40px]"
                      >
                        {copiedField === 'cbu' ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-700" />
                            CBU copiado
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            Copiar CBU
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {summary.paymentInstructions && (
                    <p className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                      {summary.paymentInstructions}
                    </p>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={handleOpenPaySheet}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#009EE3] hover:bg-[#0087C2] rounded-lg transition-colors cursor-pointer min-h-[44px] w-full sm:w-auto"
                    >
                      <CreditCard className="w-4 h-4" />
                      {defaultQuotaAmount > 0
                        ? `Pagar cuota con Mercado Pago · ${formatCurrency(defaultQuotaAmount, summary.currencySymbol)}`
                        : 'Pagar cuota con Mercado Pago'}
                    </button>
                    {whatsappHref && (
                      <a
                        href={whatsappHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors min-h-[44px] w-full sm:w-auto"
                      >
                        <MessageCircle className="w-4 h-4" />
                        Enviar comprobante por WhatsApp
                      </a>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* Plan & What It Includes */}
            <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-200">
                <div>
                  <p className="text-xs font-medium text-slate-500">Tu plan contratado</p>
                  <h2 className="font-display text-xl font-bold text-slate-900 mt-0.5">
                    {summary.planName || 'Sin plan asignado'}
                  </h2>
                </div>
                {summary.planPrice > 0 && (
                  <span className="font-mono text-lg font-bold tabular-nums text-slate-900">
                    {formatCurrency(summary.planPrice, summary.currencySymbol)} / período
                  </span>
                )}
              </div>

              {portalAdjust.enabled && summary.planPrice > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 py-4 border-b border-slate-100 text-xs">
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900">
                    <p className="font-semibold">Pagando hasta el día {portalAdjust.discountLastDay}</p>
                    <p className="font-mono text-base font-bold tabular-nums mt-0.5">
                      {formatCurrency(
                        Math.max(0, summary.planPrice - computeAdjustAmount(portalAdjust.discountType, portalAdjust.discountValue, summary.planPrice)),
                        summary.currencySymbol,
                      )}
                    </p>
                    <p className="opacity-80">
                      {describeAdjustValue(portalAdjust.discountType, portalAdjust.discountValue, summary.currencySymbol)} de descuento
                    </p>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-800">
                    <p className="font-semibold">
                      Del día {portalAdjust.discountLastDay + 1} al {portalAdjust.surchargeFromDay - 1}
                    </p>
                    <p className="font-mono text-base font-bold tabular-nums mt-0.5">
                      {formatCurrency(summary.planPrice, summary.currencySymbol)}
                    </p>
                    <p className="opacity-80">Precio normal</p>
                  </div>
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
                    <p className="font-semibold">Desde el día {portalAdjust.surchargeFromDay}</p>
                    <p className="font-mono text-base font-bold tabular-nums mt-0.5">
                      {formatCurrency(
                        summary.planPrice + computeAdjustAmount(portalAdjust.surchargeType, portalAdjust.surchargeValue, summary.planPrice),
                        summary.currencySymbol,
                      )}
                    </p>
                    <p className="opacity-80">
                      {describeAdjustValue(portalAdjust.surchargeType, portalAdjust.surchargeValue, summary.currencySymbol)} de recargo
                    </p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 py-4 border-b border-slate-100 text-sm">
                <div>
                  <p className="text-xs text-slate-500">Frecuencia semanal</p>
                  <p className="font-semibold text-slate-900 mt-0.5 font-mono tabular-nums">
                    {summary.sessionsPerWeek === 7
                      ? 'Todos los días (Pase libre)'
                      : `${summary.sessionsPerWeek} ${summary.sessionsPerWeek === 1 ? 'día' : 'días'} por semana`}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Duración del ciclo</p>
                  <p className="font-semibold text-slate-900 mt-0.5 font-mono tabular-nums">
                    {summary.durationDays} días
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Última visita</p>
                  <p className="font-semibold text-slate-900 mt-0.5 font-mono tabular-nums">
                    {summary.lastVisitDate ? formatShortDate(summary.lastVisitDate) : 'Sin visitas aún'}
                  </p>
                </div>
              </div>

              <div className="pt-4">
                <p className="text-xs font-semibold text-slate-700 mb-1.5">Qué incluye tu plan</p>
                <p className="text-sm text-slate-700 leading-relaxed">
                  {summary.planIncludes || 'Acceso al gimnasio según las condiciones vigentes en recepción.'}
                </p>
              </div>
            </section>

            {/* Optional Local Activity History */}
            {(recentTransactions.length > 0 || recentAttendance.length > 0) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200">
                    <h3 className="font-display text-sm font-semibold text-slate-900">
                      Últimos movimientos de tu cuenta
                    </h3>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {recentTransactions.slice(0, 6).map((tx) => (
                      <div key={tx.id} className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-900 truncate">{tx.category}</p>
                          <p className="text-[11px] font-mono tabular-nums text-slate-500">
                            {formatShortDate(tx.dateKey)}
                          </p>
                        </div>
                        <span
                          className={`text-xs font-mono font-semibold tabular-nums ${
                            tx.type === 'payment' || tx.type === 'discount' ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {tx.type === 'payment' || tx.type === 'discount' ? '+' : '-'}
                          {formatCurrency(tx.amount, summary.currencySymbol)}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200">
                    <h3 className="font-display text-sm font-semibold text-slate-900">
                      Tus últimas asistencias
                    </h3>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {recentAttendance.slice(0, 6).map((att) => (
                      <div key={att.id} className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
                        <span className="text-xs font-mono tabular-nums text-slate-900">
                          {formatShortDate(att.dateKey)} · {att.timeStr} hs
                        </span>
                        <span className="text-xs text-slate-500 truncate">{att.planName}</span>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: INTERACTIVE WORKOUT ROUTINE */}
        {activeTab === 'routine' && (
          <div className="space-y-4">
            {!hasRoutine ? (
              <section className="bg-white border border-slate-200 rounded-xl p-8 text-center">
                <Dumbbell className="w-8 h-8 text-slate-400 mx-auto mb-3" />
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  Todavía no tienes una rutina asignada
                </h2>
                <p className="text-sm text-slate-600 mt-1 max-w-md mx-auto">
                  Pídele a tu profesor o al administrador que te asigne tu rutina de entrenamiento para
                  poder seguir tus series y descansos desde aquí.
                </p>
              </section>
            ) : (
              <>
                <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-orange-700">
                        Tu rutina asignada
                        {summary.routineLevel
                          ? ` · ${getRoutineLevelLabel(summary.routineLevel)}`
                          : ''}
                        {summary.routineDaysPerWeek
                          ? ` · ${summary.routineDaysPerWeek} ${
                              summary.routineDaysPerWeek === 1 ? 'día' : 'días'
                            }/sem`
                          : ''}
                      </p>
                      <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 mt-0.5">
                        {summary.routineTitle}
                      </h2>
                      {summary.routineGoal && (
                        <p className="text-xs sm:text-sm text-slate-600 mt-1">
                          Objetivo: {summary.routineGoal}
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => updateCompletedSets({})}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap self-start min-h-[38px]"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reiniciar series de hoy
                    </button>
                  </div>

                  {summary.routineNotes && (
                    <p className="mt-3 pt-3 border-t border-slate-100 text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                      {summary.routineNotes}
                    </p>
                  )}

                  {/* Day Filter */}
                  {dayLabels.length > 1 && (
                    <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap gap-2">
                      {dayLabels.map((day) => (
                        <button
                          key={day}
                          type="button"
                          onClick={() => setSelectedDay(day)}
                          className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer min-h-[40px] ${
                            selectedDay === day
                              ? 'bg-slate-900 text-white'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          {day}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setSelectedDay('ALL')}
                        className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer min-h-[40px] ${
                          selectedDay === 'ALL'
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        Todos ({exercises.length})
                      </button>
                    </div>
                  )}

                  {/* Daily Progress */}
                  <div className="mt-4">
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="font-medium text-slate-700">
                        Progreso de hoy{selectedDay !== 'ALL' ? ` · ${selectedDay}` : ''}
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {dayStats.done} / {dayStats.total} series ({dayStats.pct}%)
                      </span>
                    </div>
                    <div className="h-2.5 bg-slate-100 rounded-md overflow-hidden">
                      <div
                        className="h-full bg-emerald-600 transition-all duration-200"
                        style={{ width: `${dayStats.pct}%` }}
                      />
                    </div>
                  </div>
                </section>

                {/* Exercise Cards */}
                <div className="space-y-3">
                  {visibleExercises.map((ex, idx) => {
                    let doneCount = 0;
                    for (let s = 1; s <= ex.sets; s++) {
                      if (completedSets[`${ex.id}_${s}`]) doneCount += 1;
                    }
                    const allDone = doneCount === ex.sets;

                    return (
                      <section
                        key={ex.id}
                        className={`bg-white border rounded-xl p-4 sm:p-5 transition-colors ${
                          allDone ? 'border-emerald-300 bg-emerald-50/20' : 'border-slate-200'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-xs font-mono tabular-nums text-slate-500">
                              {selectedDay === 'ALL' ? `${ex.dayLabel} · ` : ''}Ejercicio {idx + 1}
                            </p>
                            <h3 className="font-display text-base sm:text-lg font-bold text-slate-900 mt-0.5">
                              {ex.name}
                            </h3>
                          </div>
                          {allDone && (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 shrink-0">
                              <CheckCircle2 className="w-4 h-4" />
                              Listo
                            </span>
                          )}
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-slate-700">
                          <span>
                            Series:{' '}
                            <strong className="font-mono tabular-nums text-slate-900">
                              {ex.sets}
                            </strong>
                          </span>
                          <span>
                            Repeticiones:{' '}
                            <strong className="font-mono tabular-nums text-slate-900">
                              {ex.reps}
                            </strong>
                          </span>
                          <span>
                            Descanso:{' '}
                            <strong className="font-mono tabular-nums text-slate-900">
                              {ex.restSeconds > 0 ? `${ex.restSeconds}s` : 'Libre'}
                            </strong>
                          </span>
                        </div>

                        {ex.notes && (
                          <p className="mt-2 text-xs text-slate-600 leading-relaxed">{ex.notes}</p>
                        )}

                        {(() => {
                          const safeMedia = sanitizeHttpsUrl(ex.mediaUrl, 300);
                          const mediaType = getExerciseMediaType(safeMedia);
                          if (mediaType === 'youtube') {
                            const ytId = extractYouTubeVideoId(safeMedia);
                            if (!ytId) return null;
                            const isPlaying = Boolean(playingVideoIds[ex.id]);
                            const watchUrl = `https://www.youtube.com/watch?v=${ytId}`;

                            return (
                              <div className="mt-3 space-y-1.5">
                                {isPlaying ? (
                                  <div className="aspect-video w-full rounded-lg overflow-hidden bg-slate-950 border border-slate-200">
                                    <iframe
                                      src={`https://www.youtube-nocookie.com/embed/${ytId}?rel=0&autoplay=1`}
                                      title={`Demostración: ${ex.name}`}
                                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                      allowFullScreen
                                      className="w-full h-full"
                                    />
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPlayingVideoIds((prev) => ({ ...prev, [ex.id]: true }))
                                    }
                                    className="relative w-full aspect-video rounded-lg overflow-hidden bg-slate-900 border border-slate-200 group cursor-pointer block"
                                  >
                                    <img
                                      src={`https://img.youtube.com/vi/${ytId}/hqdefault.jpg`}
                                      alt={`Video explicativo de ${ex.name}`}
                                      referrerPolicy="no-referrer"
                                      className="w-full h-full object-cover opacity-90 group-hover:opacity-100 transition-opacity"
                                    />
                                    <div className="absolute inset-0 bg-slate-950/35 flex items-center justify-center">
                                      <span className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-red-600 text-white text-xs sm:text-sm font-semibold shadow-md">
                                        <Play className="w-4 h-4 fill-current" />
                                        Ver video del ejercicio
                                      </span>
                                    </div>
                                  </button>
                                )}

                                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                                  <a
                                    href={watchUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-slate-900"
                                  >
                                    <Youtube className="w-3.5 h-3.5 text-red-600" />
                                    Abrir en YouTube
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                  {isPlaying && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPlayingVideoIds((prev) => ({ ...prev, [ex.id]: false }))
                                      }
                                      className="text-slate-600 hover:text-slate-900 font-medium cursor-pointer"
                                    >
                                      Ocultar video
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          }

                          if (mediaType === 'image' && safeMedia) {
                            if (failedImgIds[ex.id]) {
                              return (
                                <div className="mt-3">
                                  <a
                                    href={safeMedia}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 text-xs font-medium text-orange-700 hover:text-orange-800"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                    Ver imagen de técnica del ejercicio
                                  </a>
                                </div>
                              );
                            }

                            return (
                              <div className="mt-3">
                                <button
                                  type="button"
                                  onClick={() => setZoomedImage({ name: ex.name, url: safeMedia })}
                                  className="w-full rounded-lg overflow-hidden border border-slate-200 bg-slate-50 cursor-pointer block text-left"
                                >
                                  <img
                                    src={safeMedia}
                                    alt={`Cómo realizar ${ex.name}`}
                                    referrerPolicy="no-referrer"
                                    onError={() =>
                                      setFailedImgIds((prev) => ({ ...prev, [ex.id]: true }))
                                    }
                                    className="w-full max-h-60 object-contain mx-auto"
                                  />
                                </button>
                                <p className="text-[11px] text-slate-500 mt-1">
                                  Toca la imagen para ampliarla
                                </p>
                              </div>
                            );
                          }

                          return null;
                        })()}

                        <div className="mt-3.5 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-2">
                            {Array.from({ length: ex.sets }, (_, i) => i + 1).map((setNum) => {
                              const checked = Boolean(completedSets[`${ex.id}_${setNum}`]);
                              return (
                                <button
                                  key={setNum}
                                  type="button"
                                  onClick={() => toggleSet(ex.id, setNum)}
                                  aria-label={`Marcar serie ${setNum} de ${ex.name}`}
                                  aria-pressed={checked}
                                  className={`min-w-[44px] min-h-[44px] px-3 rounded-lg font-mono text-sm font-bold tabular-nums border transition-colors cursor-pointer inline-flex items-center justify-center gap-1 ${
                                    checked
                                      ? 'bg-emerald-700 border-emerald-700 text-white'
                                      : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                                  }`}
                                >
                                  {checked && <Check className="w-3.5 h-3.5" />}
                                  {setNum}
                                </button>
                              );
                            })}
                          </div>

                          {ex.restSeconds > 0 && (
                            <button
                              type="button"
                              onClick={() => startRestTimer(ex.name, ex.restSeconds)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-orange-800 bg-orange-50 border border-orange-200 hover:bg-orange-100 rounded-lg transition-colors cursor-pointer min-h-[44px]"
                            >
                              <Timer className="w-4 h-4" />
                              Descanso {ex.restSeconds}s
                            </button>
                          )}
                        </div>
                      </section>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 3: ADMIN MESSAGES INBOX */}
        {activeTab === 'messages' && (
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  Mensajes del administrador ({messages.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Comunicados, recordatorios de pago y avisos enviados para ti.
                </p>
              </div>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap min-h-[38px] self-start sm:self-auto"
                >
                  <Check className="w-3.5 h-3.5" />
                  Marcar todos leídos
                </button>
              )}
            </div>

            {messages.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                No tienes mensajes nuevos del gimnasio por el momento.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`p-4 sm:p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-3 ${
                      !msg.read ? 'bg-orange-50/40' : ''
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1">
                        <span className="font-mono tabular-nums">
                          {formatShortDate(msg.dateKey)} · {msg.timeStr}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-medium ${
                            msg.priority === 'urgent'
                              ? 'text-red-700'
                              : msg.priority === 'payment_reminder'
                                ? 'text-amber-700'
                                : 'text-slate-700'
                          }`}
                        >
                          {getMessagePriorityLabel(msg.priority)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={!msg.read ? 'text-orange-700 font-semibold' : 'text-slate-400'}>
                          {!msg.read ? 'Sin leer' : 'Leído'}
                        </span>
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900">{msg.title}</h3>
                      <p className="text-sm text-slate-700 mt-1 whitespace-pre-line">{msg.body}</p>
                    </div>

                    {!msg.read && (
                      <button
                        type="button"
                        onClick={() => onMarkRead(msg.id)}
                        className="inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 self-start min-h-[38px]"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Marcar leído
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Sticky Rest Countdown Timer Bar */}
      {restTimer && (
        <div className="fixed bottom-[64px] sm:bottom-4 inset-x-3 sm:inset-x-auto sm:right-6 sm:w-96 z-40 bg-slate-900 text-white rounded-xl p-3.5 shadow-lg border border-slate-700 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-slate-300 truncate">{restTimer.exerciseName}</p>
            <p
              className={`font-mono text-2xl font-bold tabular-nums leading-tight ${
                restTimer.secondsLeft === 0 ? 'text-emerald-400' : 'text-white'
              }`}
            >
              {restTimer.secondsLeft === 0 ? '¡Listo!' : formatTimerClock(restTimer.secondsLeft)}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                setRestTimer((prev) =>
                  prev
                    ? { ...prev, secondsLeft: prev.secondsLeft + 15, running: true }
                    : null,
                )
              }
              className="px-2.5 py-2 text-xs font-mono font-semibold bg-slate-800 hover:bg-slate-700 rounded-lg cursor-pointer min-h-[38px]"
            >
              +15s
            </button>
            <button
              type="button"
              onClick={() =>
                setRestTimer((prev) =>
                  prev && prev.secondsLeft > 0 ? { ...prev, running: !prev.running } : prev,
                )
              }
              aria-label={restTimer.running ? 'Pausar descanso' : 'Reanudar descanso'}
              className="p-2 bg-orange-600 hover:bg-orange-700 rounded-lg cursor-pointer min-h-[38px] min-w-[38px] flex items-center justify-center"
            >
              {restTimer.running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setRestTimer(null)}
              aria-label="Cerrar cronómetro"
              className="p-2 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg cursor-pointer min-h-[38px] min-w-[38px] flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Mercado Pago Quota Payment Sheet */}
      {paySheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Pagar cuota con Mercado Pago"
        >
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-t-2xl sm:rounded-xl shadow-xl overflow-hidden max-h-[92dvh] flex flex-col">
            <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-200 shrink-0">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Pagar cuota con Mercado Pago
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {summary.planName || 'Plan asignado'} · {planDaysLabel} ({summary.durationDays} días)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPaySheetOpen(false)}
                aria-label="Cerrar ventana de pago"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {pendingDebtAmount > 0 &&
                planQuotaAmount > 0 &&
                pendingDebtAmount !== planQuotaAmount && (
                  <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setPayMode('debt')}
                      className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                        payMode === 'debt'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Saldo pendiente ({formatCurrency(pendingDebtAmount, summary.currencySymbol)})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPayMode('plan')}
                      className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                        payMode === 'plan'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Plan completo ({formatCurrency(planQuotaAmount, summary.currencySymbol)})
                    </button>
                  </div>
                )}

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-slate-500">Importe a transferir</p>
                  <p className="font-mono text-2xl font-bold tabular-nums text-slate-900 mt-0.5">
                    {activePayAmount > 0
                      ? formatCurrency(activePayAmount, summary.currencySymbol)
                      : 'A confirmar en recepción'}
                  </p>
                </div>
                {activePayAmount > 0 && (
                  <button
                    type="button"
                    onClick={() => handleCopy('amount', String(activePayAmount))}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer min-h-[38px]"
                  >
                    {copiedField === 'amount' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-700" />
                        Importe copiado
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copiar importe
                      </>
                    )}
                  </button>
                )}
              </div>

              {hasTransferData ? (
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-slate-700">
                    Datos de transferencia del gimnasio
                  </p>
                  {(summary.paymentBank || summary.paymentHolder) && (
                    <div className="text-xs text-slate-600 flex flex-wrap gap-x-4 gap-y-1">
                      {summary.paymentBank && (
                        <span>
                          Entidad: <strong className="text-slate-900">{summary.paymentBank}</strong>
                        </span>
                      )}
                      {summary.paymentHolder && (
                        <span>
                          Titular: <strong className="text-slate-900">{summary.paymentHolder}</strong>
                        </span>
                      )}
                    </div>
                  )}

                  {summary.paymentAlias && (
                    <div className="flex items-center justify-between gap-2 p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="min-w-0">
                        <p className="text-[11px] text-slate-500">Alias</p>
                        <p className="font-mono text-sm font-bold text-slate-900 break-all">
                          {summary.paymentAlias}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy('alias', summary.paymentAlias || '')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0 min-h-[38px]"
                      >
                        {copiedField === 'alias' ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-700" />
                            Copiado
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            Copiar
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {summary.paymentCbu && (
                    <div className="flex items-center justify-between gap-2 p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="min-w-0">
                        <p className="text-[11px] text-slate-500">CBU / CVU</p>
                        <p className="font-mono text-xs sm:text-sm font-bold text-slate-900 break-all">
                          {summary.paymentCbu}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy('cbu', summary.paymentCbu || '')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0 min-h-[38px]"
                      >
                        {copiedField === 'cbu' ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-700" />
                            Copiado
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            Copiar
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {summary.paymentInstructions && (
                    <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                      {summary.paymentInstructions}
                    </p>
                  )}
                </div>
              ) : (
                !safePaymentLink && (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
                    El gimnasio aún no cargó su Alias, CBU o link de pago desde Planes y ajustes.
                  </p>
                )
              )}

              <div className="space-y-2.5 pt-1">
                <a
                  href={mercadoPagoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={copyTransferIdentifier}
                  className="inline-flex items-center justify-center gap-2 w-full px-4 py-3 text-sm font-semibold text-white bg-[#009EE3] hover:bg-[#0087C2] rounded-lg transition-colors min-h-[48px]"
                >
                  <ExternalLink className="w-4 h-4" />
                  {safePaymentLink
                    ? activePayAmount > 0
                      ? `Abrir link de Mercado Pago · ${formatCurrency(activePayAmount, summary.currencySymbol)}`
                      : 'Abrir link de Mercado Pago'
                    : activePayAmount > 0
                      ? `Abrir Mercado Pago para transferir · ${formatCurrency(activePayAmount, summary.currencySymbol)}`
                      : 'Abrir Mercado Pago para transferir'}
                </a>

                {safePaymentLink && (summary.paymentAlias || summary.paymentCbu) && (
                  <a
                    href="https://www.mercadopago.com.ar/home"
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={copyTransferIdentifier}
                    className="inline-flex items-center justify-center gap-2 w-full px-4 py-2.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors min-h-[42px]"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    O abrir Mercado Pago para transferir por Alias/CBU
                  </a>
                )}

                {(summary.paymentAlias || summary.paymentCbu) && (
                  <p className="text-[11px] text-slate-500 text-center leading-relaxed">
                    Al abrir Mercado Pago copiamos automáticamente tu{' '}
                    {summary.paymentAlias ? 'Alias' : 'CBU'} para que lo pegues e ingreses el importe.
                  </p>
                )}

                {sheetWhatsappHref && (
                  <a
                    href={sheetWhatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 w-full px-4 py-3 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors min-h-[46px]"
                  >
                    <MessageCircle className="w-4 h-4" />
                    Enviar comprobante por WhatsApp
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Exercise Image Lightbox */}
      {zoomedImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setZoomedImage(null)}
        >
          <div
            className="w-full max-w-2xl bg-white rounded-xl overflow-hidden border border-slate-200 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
              <p className="font-display text-sm sm:text-base font-bold text-slate-900 truncate">
                {zoomedImage.name}
              </p>
              <button
                type="button"
                onClick={() => setZoomedImage(null)}
                aria-label="Cerrar imagen"
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-3 bg-slate-50">
              <img
                src={zoomedImage.url}
                alt={zoomedImage.name}
                referrerPolicy="no-referrer"
                className="w-full max-h-[75dvh] object-contain mx-auto rounded-lg"
              />
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Navegación del portal"
        className="sm:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-3">
          <button
            type="button"
            onClick={() => setActiveTab('account')}
            className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-semibold cursor-pointer ${
              activeTab === 'account' ? 'text-slate-900' : 'text-slate-500'
            }`}
          >
            <Wallet className={`w-5 h-5 ${activeTab === 'account' ? 'text-orange-600' : ''}`} />
            <span>Cuenta y pago</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('routine')}
            className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-semibold cursor-pointer ${
              activeTab === 'routine' ? 'text-slate-900' : 'text-slate-500'
            }`}
          >
            <Dumbbell className={`w-5 h-5 ${activeTab === 'routine' ? 'text-orange-600' : ''}`} />
            <span>Mi rutina</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('messages')}
            className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-semibold cursor-pointer relative ${
              activeTab === 'messages' ? 'text-slate-900' : 'text-slate-500'
            }`}
          >
            <Bell className={`w-5 h-5 ${activeTab === 'messages' ? 'text-orange-600' : ''}`} />
            <span>
              Mensajes{unreadCount > 0 ? ` (${unreadCount})` : ''}
            </span>
          </button>
        </div>
      </nav>
    </div>
  );
}
