import { useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  ArrowRight,
  Bell,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  CloudUpload,
  Eye,
  IdCard,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  SlidersHorizontal,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AttendanceView } from './components/AttendanceView';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FinanceView } from './components/FinanceView';
import { GymLogo } from './components/GymLogo';
import { LoginScreen } from './components/LoginScreen';
import { MemberDetailModal } from './components/MemberDetailModal';
import { MemberPortalView } from './components/MemberPortalView';
import { MembersView } from './components/MembersView';
import { MessagesView } from './components/MessagesView';
import {
  ChargeModal,
  DayPassModal,
  ExpenseModal,
  MemberFormModal,
  PaymentModal,
} from './components/Modals';
import { PlansView } from './components/PlansView';
import { RoutinesView } from './components/RoutinesView';
import { isAuthorizedAdminEmail, UNAUTHORIZED_ADMIN_MESSAGE } from './lib/adminAuth';
import { getBillingAdjustSettings, toBillingAdjustFields } from './lib/billingAdjust';
import { auth } from './lib/firebase';
import {
  formatShortDate,
  getTodayDateKey,
  normalizeDni,
  normalizePin,
} from './lib/formatters';
import {
  assignRoutineToMembers,
  createMemberWithInitialLedger,
  deleteAttendanceRecord,
  deleteGymMessage,
  deleteMember,
  deletePlan,
  deleteRoutine,
  deleteTransactionRecord,
  ensureGymProfile,
  hasCloudGymData,
  lookupPortalByDniAndPin,
  markPortalMessageAsRead,
  migrateLocalStateToCloud,
  recordDayPassEntry,
  recordGymExpense,
  recordMemberCharge,
  recordMemberCheckIn,
  recordMemberPayment,
  savePlan,
  saveRoutine,
  seedSampleGymData,
  sendGymMessage,
  subscribeAttendance,
  subscribeGymMessages,
  subscribeMembers,
  subscribePlans,
  subscribePortalMessages,
  subscribePortalSummary,
  subscribeRoutines,
  subscribeTransactions,
  updateGymSettings,
  updateMemberProfile,
  type PortalSyncContext,
} from './services/gymService';
import {
  clearLocalGymStorage,
  createDemoGymState,
  DEMO_SAMPLE_PORTAL_CREDENTIALS,
  hasMeaningfulLocalData,
  isLocalMigrationDoneForUid,
  loadLocalGymState,
  localAssignRoutineToMembers,
  localCreateMember,
  localDeleteAttendance,
  localDeleteGymMessage,
  localDeleteMember,
  localDeletePlan,
  localDeleteRoutine,
  localDeleteTransaction,
  localLookupPortalByDniAndPinInState,
  localMarkPortalMessageReadInState,
  localRecordCharge,
  localRecordCheckIn,
  localRecordDayPass,
  localRecordExpense,
  localRecordPayment,
  localSavePlan,
  localSaveRoutine,
  localSendGymMessage,
  localUpdateGymSettings,
  localUpdateMemberProfile,
  markLocalMigrationDoneForUid,
  saveBrandingCache,
  setLocalAdminSessionActive,
  setLocalPersistenceEnabled,
  type LocalGymState,
} from './services/localGymService';
import {
  FIELD_PATTERNS,
  type ActiveTab,
  type AttendanceRecord,
  type GymMessage,
  type GymProfile,
  type Member,
  type Plan,
  type PortalMessage,
  type PortalSummary,
  type Routine,
  type Transaction,
} from './types/gym';

interface ActiveMemberPortalSession {
  dni: string;
  portalKey: string;
  summary: PortalSummary;
}

interface DemoPortalCredentialsSession {
  dni: string;
  pin: string;
}

function GymWorkspace() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [externalAdminError, setExternalAdminError] = useState<string | null>(null);

  // Ephemeral Demo Mode State (strictly local in-memory, never touches Firebase)
  const [demoState, setDemoState] = useState<LocalGymState | null>(null);
  const [demoPortalCreds, setDemoPortalCreds] = useState<DemoPortalCredentialsSession | null>(null);
  const [demoPortalModalOpen, setDemoPortalModalOpen] = useState(false);
  const [demoPortalDniInput, setDemoPortalDniInput] = useState<string>(
    DEMO_SAMPLE_PORTAL_CREDENTIALS.dni,
  );
  const [demoPortalPinInput, setDemoPortalPinInput] = useState<string>(
    DEMO_SAMPLE_PORTAL_CREDENTIALS.pin,
  );
  const [demoPortalError, setDemoPortalError] = useState<string | null>(null);

  // Member DNI + PIN Portal Session (Cloud Firestore)
  const [memberPortal, setMemberPortal] = useState<ActiveMemberPortalSession | null>(null);
  const [portalMessages, setPortalMessages] = useState<PortalMessage[]>([]);

  const [gym, setGym] = useState<GymProfile | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [routines, setRoutines] = useState<Routine[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [gymMessages, setGymMessages] = useState<GymMessage[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [runtimeError, setRuntimeError] = useState<Error | null>(null);

  // Legacy local-to-cloud migration state
  const [pendingLocalMigration, setPendingLocalMigration] = useState<LocalGymState | null>(null);
  const [migratingLocal, setMigratingLocal] = useState(false);
  const [migrationNotice, setMigrationNotice] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [messageTargetMemberId, setMessageTargetMemberId] = useState<string | undefined>(undefined);

  // Modal States
  const [memberFormOpen, setMemberFormOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [detailMemberId, setDetailMemberId] = useState<string | null>(null);
  const [paymentMember, setPaymentMember] = useState<Member | null>(null);
  const [chargeMember, setChargeMember] = useState<Member | null>(null);
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [dayPassDateKey, setDayPassDateKey] = useState<string | null>(null);

  const isDemoMode = demoState !== null;

  useEffect(() => {
    setLocalAdminSessionActive(false);
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      if (firebaseUser && !isAuthorizedAdminEmail(firebaseUser.email)) {
        setUser(null);
        setAuthReady(true);
        setExternalAdminError(UNAUTHORIZED_ADMIN_MESSAGE);
        setGym(null);
        setPlans([]);
        setRoutines([]);
        setMembers([]);
        setTransactions([]);
        setAttendance([]);
        setGymMessages([]);
        setPendingLocalMigration(null);
        setMigrationNotice(null);
        setDataLoading(false);
        void signOut(auth);
        return;
      }

      if (firebaseUser) {
        setExternalAdminError(null);
      }

      setUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        setGym(null);
        setPlans([]);
        setRoutines([]);
        setMembers([]);
        setTransactions([]);
        setAttendance([]);
        setGymMessages([]);
        setPendingLocalMigration(null);
        setMigrationNotice(null);
        setDataLoading(false);
      }
    });
    return unsubscribe;
  }, []);

  const uid = user?.uid;

  useEffect(() => {
    if (!authReady || !uid || !user || isDemoMode) return;
    if (!isAuthorizedAdminEmail(user.email)) return;
    let active = true;
    setDataLoading(true);
    setRuntimeError(null);

    let unsubPlans: (() => void) | undefined;
    let unsubRoutines: (() => void) | undefined;
    let unsubMembers: (() => void) | undefined;
    let unsubTransactions: (() => void) | undefined;
    let unsubAttendance: (() => void) | undefined;
    let unsubMessages: (() => void) | undefined;

    ensureGymProfile(user)
      .then(async (profile) => {
        if (!active) return;
        setGym(profile);
        saveBrandingCache(profile.gymName, profile.logoUrl);

        unsubPlans = subscribePlans(
          uid,
          (items) => setPlans(items),
          (err) => setRuntimeError(err),
        );
        unsubRoutines = subscribeRoutines(
          uid,
          (items) => setRoutines(items),
          (err) => setRuntimeError(err),
        );
        unsubMembers = subscribeMembers(
          uid,
          (items) => {
            setMembers(items);
            setDataLoading(false);
          },
          (err) => setRuntimeError(err),
        );
        unsubTransactions = subscribeTransactions(
          uid,
          (items) => setTransactions(items),
          (err) => setRuntimeError(err),
        );
        unsubAttendance = subscribeAttendance(
          uid,
          (items) => setAttendance(items),
          (err) => setRuntimeError(err),
        );
        unsubMessages = subscribeGymMessages(
          uid,
          (items) => setGymMessages(items),
          (err) => setRuntimeError(err),
        );

        // Migrate legacy browser-only data into Firebase automatically when cloud gym is empty
        const localData = loadLocalGymState();
        if (!isLocalMigrationDoneForUid(uid) && hasMeaningfulLocalData(localData)) {
          try {
            const alreadyHasCloud = await hasCloudGymData(uid);
            if (!active) return;
            if (!alreadyHasCloud) {
              setMigratingLocal(true);
              const result = await migrateLocalStateToCloud(uid, user.email || '', localData);
              const refreshedProfile = await ensureGymProfile(user);
              if (!active) return;
              setGym(refreshedProfile);
              saveBrandingCache(refreshedProfile.gymName, refreshedProfile.logoUrl);
              markLocalMigrationDoneForUid(uid);
              setMigrationNotice(
                `Se guardaron en Firebase tus datos anteriores (${result.members} socios, ${result.plans} planes y ${result.routines} rutinas).`,
              );
            } else {
              setPendingLocalMigration(localData);
            }
          } catch (err) {
            if (active) setRuntimeError(err as Error);
          } finally {
            if (active) setMigratingLocal(false);
          }
        }
      })
      .catch((err) => {
        if (active) setRuntimeError(err as Error);
      });

    return () => {
      active = false;
      unsubPlans?.();
      unsubRoutines?.();
      unsubMembers?.();
      unsubTransactions?.();
      unsubAttendance?.();
      unsubMessages?.();
    };
  }, [authReady, uid, user, isDemoMode]);

  // Live sync for both portal summary & messages while a member views their DNI + PIN portal
  const portalKey = memberPortal?.portalKey;
  useEffect(() => {
    if (!portalKey || isDemoMode) return;

    const unsubSummary = subscribePortalSummary(
      portalKey,
      (nextSummary) => {
        if (!nextSummary) return;
        saveBrandingCache(nextSummary.gymName, nextSummary.logoUrl);
        setMemberPortal((prev) =>
          prev && prev.portalKey === portalKey ? { ...prev, summary: nextSummary } : prev,
        );
      },
      (err) => setRuntimeError(err),
    );

    const unsubMessages = subscribePortalMessages(
      portalKey,
      (msgs) => setPortalMessages(msgs),
      (err) => setRuntimeError(err),
    );

    return () => {
      unsubSummary();
      unsubMessages();
    };
  }, [portalKey]);

  if (runtimeError) {
    throw runtimeError;
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-500">Iniciando sistema...</div>
      </div>
    );
  }

  const handleEnterMemberWithDniAndPin = async (
    rawDni: string,
    rawPin: string,
  ): Promise<string | null> => {
    const cleanDni = normalizeDni(rawDni);
    const cleanPin = normalizePin(rawPin);
    if (!cleanDni) {
      return 'Ingresa un número de DNI válido.';
    }
    if (!FIELD_PATTERNS.PIN.test(cleanPin)) {
      return 'Ingresa un PIN válido de 4 dígitos.';
    }

    try {
      const result = await lookupPortalByDniAndPin(cleanDni, cleanPin);
      if (result) {
        saveBrandingCache(result.summary.gymName, result.summary.logoUrl);
        setPortalMessages([]);
        setMemberPortal({
          dni: cleanDni,
          portalKey: result.portalKey,
          summary: result.summary,
        });
        return null;
      }
    } catch {
      return 'No pudimos conectar con Firebase para verificar tu DNI y PIN. Verifica tu conexión e inténtalo de nuevo.';
    }

    return 'DNI o PIN incorrectos. Verifica los datos o solicita tu PIN de 4 dígitos en recepción.';
  };

  const handleEnterDemo = () => {
    setLocalPersistenceEnabled(false);
    setDemoState(createDemoGymState());
    setDemoPortalCreds(null);
    setDemoPortalModalOpen(false);
    setDemoPortalDniInput(DEMO_SAMPLE_PORTAL_CREDENTIALS.dni);
    setDemoPortalPinInput(DEMO_SAMPLE_PORTAL_CREDENTIALS.pin);
    setDemoPortalError(null);
    setActiveTab('dashboard');
    setMobileMenuOpen(false);
    setMessageTargetMemberId(undefined);
    setMemberFormOpen(false);
    setEditingMember(null);
    setDetailMemberId(null);
    setPaymentMember(null);
    setChargeMember(null);
    setExpenseModalOpen(false);
    setDayPassDateKey(null);
  };

  const handleExitDemo = () => {
    setLocalPersistenceEnabled(true);
    setDemoState(null);
    setDemoPortalCreds(null);
    setDemoPortalModalOpen(false);
    setDemoPortalError(null);
    setMemberFormOpen(false);
    setEditingMember(null);
    setDetailMemberId(null);
    setPaymentMember(null);
    setChargeMember(null);
    setExpenseModalOpen(false);
    setDayPassDateKey(null);
    setMobileMenuOpen(false);
  };

  const handleOpenDemoPortalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!demoState) return;
    const cleanDni = normalizeDni(demoPortalDniInput);
    const cleanPin = normalizePin(demoPortalPinInput);
    if (!cleanDni) {
      setDemoPortalError('Ingresa un DNI de ejemplo.');
      return;
    }
    if (!FIELD_PATTERNS.PIN.test(cleanPin)) {
      setDemoPortalError('El PIN debe tener 4 dígitos.');
      return;
    }
    const found = localLookupPortalByDniAndPinInState(demoState, cleanDni, cleanPin);
    if (!found) {
      setDemoPortalError('DNI o PIN no coinciden con ningún socio de la demo.');
      return;
    }
    setDemoPortalError(null);
    setDemoPortalModalOpen(false);
    setDemoPortalCreds({ dni: cleanDni, pin: cleanPin });
  };

  const handleSignOut = async () => {
    if (isDemoMode) {
      handleExitDemo();
      return;
    }
    if (user) {
      await signOut(auth);
    }
    setLocalAdminSessionActive(false);
    setMemberPortal(null);
  };

  const handleConfirmPendingMigration = async () => {
    if (!user || !pendingLocalMigration) return;
    setMigratingLocal(true);
    try {
      const result = await migrateLocalStateToCloud(
        user.uid,
        user.email || '',
        pendingLocalMigration,
      );
      const refreshedProfile = await ensureGymProfile(user);
      setGym(refreshedProfile);
      saveBrandingCache(refreshedProfile.gymName, refreshedProfile.logoUrl);
      markLocalMigrationDoneForUid(user.uid);
      setPendingLocalMigration(null);
      setMigrationNotice(
        `Se subieron tus datos locales a Firebase (${result.members} socios, ${result.plans} planes y ${result.routines} rutinas).`,
      );
    } finally {
      setMigratingLocal(false);
    }
  };

  const handleDiscardPendingMigration = () => {
    if (user) {
      markLocalMigrationDoneForUid(user.uid);
    }
    clearLocalGymStorage();
    setPendingLocalMigration(null);
  };

  const demoBanner = isDemoMode ? (
    <div className="sticky top-0 z-50 bg-slate-900 text-white border-b border-slate-800 px-3 sm:px-6 py-2">
      <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="font-semibold text-orange-400">
            Modo demo — los cambios no se guardan
          </span>
          <span className="hidden sm:inline text-slate-500" aria-hidden="true">
            |
          </span>
          <span className="text-slate-200 font-mono tabular-nums">
            Portal socio: DNI {DEMO_SAMPLE_PORTAL_CREDENTIALS.dni} · PIN{' '}
            {DEMO_SAMPLE_PORTAL_CREDENTIALS.pin}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {demoPortalCreds ? (
            <button
              type="button"
              onClick={() => setDemoPortalCreds(null)}
              className="px-3 py-1.5 text-xs font-semibold text-slate-900 bg-white hover:bg-slate-100 rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              Volver al panel demo
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setDemoPortalDniInput(DEMO_SAMPLE_PORTAL_CREDENTIALS.dni);
                setDemoPortalPinInput(DEMO_SAMPLE_PORTAL_CREDENTIALS.pin);
                setDemoPortalError(null);
                setDemoPortalModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-900 bg-orange-400 hover:bg-orange-300 rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <Eye className="w-3.5 h-3.5" />
              Probar portal socio
            </button>
          )}
          <button
            type="button"
            onClick={handleExitDemo}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Salir de la demo
          </button>
        </div>
      </div>
    </div>
  ) : null;

  // Demo Member Portal View (100% local in-memory, zero Firebase reads/writes)
  if (isDemoMode && demoState && demoPortalCreds) {
    const demoPortalData = localLookupPortalByDniAndPinInState(
      demoState,
      demoPortalCreds.dni,
      demoPortalCreds.pin,
    );
    if (demoPortalData) {
      return (
        <div className="min-h-screen flex flex-col">
          {demoBanner}
          <div className="flex-1">
            <MemberPortalView
              dni={demoPortalCreds.dni}
              summary={demoPortalData.summary}
              messages={demoPortalData.messages}
              recentTransactions={demoPortalData.memberTransactions}
              recentAttendance={demoPortalData.memberAttendance}
              onMarkRead={async (msgId) => {
                setDemoState((prev) =>
                  prev
                    ? localMarkPortalMessageReadInState(prev, demoPortalData.portalKey, msgId)
                    : prev,
                );
              }}
              onMarkAllRead={async () => {
                setDemoState((prev) => {
                  if (!prev) return prev;
                  let next = prev;
                  for (const msg of demoPortalData.messages) {
                    if (!msg.read) {
                      next = localMarkPortalMessageReadInState(
                        next,
                        demoPortalData.portalKey,
                        msg.id,
                      );
                    }
                  }
                  return next;
                });
              }}
              onExit={() => setDemoPortalCreds(null)}
            />
          </div>
        </div>
      );
    }
  }

  // Member DNI + PIN Portal View (Firebase)
  if (memberPortal) {
    return (
      <MemberPortalView
        dni={memberPortal.dni}
        summary={memberPortal.summary}
        messages={portalMessages}
        onMarkRead={async (msgId) => {
          await markPortalMessageAsRead(memberPortal.portalKey, msgId);
        }}
        onMarkAllRead={async () => {
          const unread = portalMessages.filter((m) => !m.read);
          await Promise.all(
            unread.map((u) => markPortalMessageAsRead(memberPortal.portalKey, u.id)),
          );
        }}
        onExit={() => {
          setMemberPortal(null);
          setPortalMessages([]);
        }}
      />
    );
  }

  if (!user && !isDemoMode) {
    return (
      <LoginScreen
        onEnterMemberWithDniAndPin={handleEnterMemberWithDniAndPin}
        onEnterDemo={handleEnterDemo}
        externalAdminError={externalAdminError}
        onClearExternalAdminError={() => setExternalAdminError(null)}
      />
    );
  }

  const activeGym = isDemoMode ? demoState.gym : gym;
  const activePlans = isDemoMode ? demoState.plans : plans;
  const activeRoutines = isDemoMode ? demoState.routines : routines;
  const activeMembers = isDemoMode ? demoState.members : members;
  const activeTransactions = isDemoMode ? demoState.transactions : transactions;
  const activeAttendance = isDemoMode ? demoState.attendance : attendance;
  const activeMessages = isDemoMode ? demoState.messages : gymMessages;
  const activeUid = user?.uid || 'demo_gym';

  const currencySymbol = activeGym?.currencySymbol || '$';
  const portalCtx: PortalSyncContext = {
    gymName: activeGym?.gymName || 'Forja Gym',
    logoUrl: activeGym?.logoUrl || '',
    currencySymbol,
    paymentBank: activeGym?.paymentBank || '',
    paymentHolder: activeGym?.paymentHolder || '',
    paymentAlias: activeGym?.paymentAlias || '',
    paymentCbu: activeGym?.paymentCbu || '',
    paymentLink: activeGym?.paymentLink || '',
    paymentWhatsapp: activeGym?.paymentWhatsapp || '',
    paymentInstructions: activeGym?.paymentInstructions || '',
    billingAdjust: getBillingAdjustSettings(activeGym),
    plans: activePlans,
    routines: activeRoutines,
  };

  const detailMember = detailMemberId
    ? activeMembers.find((m) => m.id === detailMemberId) || null
    : null;

  const navItems: {
    id: ActiveTab;
    label: string;
    mobileLabel?: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'dashboard', label: 'Panel diario', mobileLabel: 'Panel', icon: LayoutDashboard },
    { id: 'members', label: 'Socios y saldos', mobileLabel: 'Socios', icon: Users },
    { id: 'routines', label: 'Rutinas', mobileLabel: 'Rutinas', icon: ClipboardList },
    { id: 'attendance', label: 'Asistencias', mobileLabel: 'Asist.', icon: CalendarCheck },
    { id: 'finance', label: 'Caja y pagos', mobileLabel: 'Caja', icon: Wallet },
    { id: 'messages', label: 'Mensajes', icon: Bell },
    { id: 'plans', label: 'Planes y ajustes', icon: SlidersHorizontal },
  ];

  const mobileQuickTabs = navItems.filter((item) => item.mobileLabel);

  const pageTitles: Record<ActiveTab, string> = {
    dashboard: 'Resumen diario',
    members: 'Socios y balances de cuenta',
    routines: 'Rutinas de entrenamiento',
    attendance: 'Control de asistencias por día',
    finance: 'Caja, cobros y gastos',
    messages: 'Mensajes y notificaciones a socios',
    plans: 'Planes, cobros y configuración',
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col overflow-x-hidden">
      {demoBanner}

      <div className="flex-1 flex min-w-0">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 bg-white border-r border-slate-200 flex-col justify-between">
        <div>
          <div className="h-16 px-6 border-b border-slate-200 flex items-center gap-2.5">
            <GymLogo
              logoUrl={activeGym?.logoUrl}
              gymName={activeGym?.gymName}
              sizeClass="w-8 h-8 rounded-lg"
              iconClass="w-4 h-4"
            />
            <span className="font-display text-lg font-bold text-slate-900 truncate">
              {activeGym?.gymName || 'Forja Gym'}
            </span>
          </div>

          <nav className="p-4 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id !== 'messages') setMessageTargetMemberId(undefined);
                    setActiveTab(item.id);
                  }}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-slate-200">
          <div className="mb-3 px-2">
            <p className="text-xs font-semibold text-slate-900 truncate">
              {isDemoMode
                ? 'Modo Demo'
                : user?.displayName || activeGym?.ownerName || 'Administrador'}
            </p>
            <p className="text-[11px] text-slate-500 truncate">
              {isDemoMode
                ? 'Datos locales de prueba'
                : user?.email || 'Administrador Firebase'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            {isDemoMode ? 'Salir de la demo' : 'Cerrar sesión'}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-white h-full flex flex-col justify-between border-r border-slate-200 z-10">
            <div>
              <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <GymLogo
                    logoUrl={activeGym?.logoUrl}
                    gymName={activeGym?.gymName}
                    sizeClass="w-7 h-7 rounded-md"
                    iconClass="w-3.5 h-3.5"
                  />
                  <span className="font-display text-lg font-bold text-slate-900 truncate">
                    {activeGym?.gymName || 'Forja Gym'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Cerrar menú"
                  className="p-1.5 text-slate-500 hover:text-slate-900"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="p-4 space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (item.id !== 'messages') setMessageTargetMemberId(undefined);
                        setActiveTab(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
            <div className="p-4 border-t border-slate-200">
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 rounded-lg cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                {isDemoMode ? 'Salir de la demo' : 'Cerrar sesión'}
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header
          className={`${
            isDemoMode ? 'relative' : 'sticky top-0 z-30'
          } h-14 sm:h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-3 shrink-0`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir navegación"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="lg:hidden">
              <GymLogo
                logoUrl={activeGym?.logoUrl}
                gymName={activeGym?.gymName}
                sizeClass="w-7 h-7 rounded-md"
                iconClass="w-3.5 h-3.5"
              />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-base sm:text-xl font-bold text-slate-900 truncate">
                {pageTitles[activeTab]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline text-xs font-mono tabular-nums text-slate-500">
              Hoy · {formatShortDate(getTodayDateKey())}
            </span>
            <button
              type="button"
              onClick={() => {
                setEditingMember(null);
                setMemberFormOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Nuevo socio</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-3.5 sm:p-6 lg:p-8 pb-24 lg:pb-8 max-w-[1440px] w-full mx-auto space-y-5">
          {!isDemoMode && migrationNotice && (
            <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <p className="text-xs sm:text-sm font-medium text-emerald-900">
                  {migrationNotice}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMigrationNotice(null)}
                aria-label="Cerrar aviso"
                className="text-emerald-700 hover:text-emerald-900 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {!isDemoMode && pendingLocalMigration && (
            <div className="p-4 rounded-xl border border-orange-200 bg-orange-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <CloudUpload className="w-4 h-4 text-orange-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs sm:text-sm font-semibold text-slate-900">
                    Tienes datos guardados anteriormente en este navegador ({pendingLocalMigration.members.length} socios, {pendingLocalMigration.plans.length} planes).
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    ¿Quieres subirlos a tu cuenta de Firebase para conservarlos en la web?
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={migratingLocal}
                  onClick={handleConfirmPendingMigration}
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {migratingLocal ? 'Subiendo...' : 'Subir datos locales a Firebase'}
                </button>
                <button
                  type="button"
                  disabled={migratingLocal}
                  onClick={handleDiscardPendingMigration}
                  className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                >
                  Descartar
                </button>
              </div>
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              members={activeMembers}
              transactions={activeTransactions}
              attendance={activeAttendance}
              currencySymbol={currencySymbol}
              loading={!isDemoMode && (dataLoading || migratingLocal)}
              onNavigate={setActiveTab}
              onCheckInMember={async (member) => {
                if (isDemoMode) {
                  setDemoState((prev) => (prev ? localRecordCheckIn(prev, member) : prev));
                  return;
                }
                await recordMemberCheckIn(activeUid, member, undefined, portalCtx);
              }}
              onOpenNewMember={() => {
                setEditingMember(null);
                setMemberFormOpen(true);
              }}
              onOpenDayPass={() => setDayPassDateKey(getTodayDateKey())}
              onOpenPayment={(member) => setPaymentMember(member)}
              onOpenMemberDetail={(member) => setDetailMemberId(member.id)}
              onSeedSampleData={async () => {
                if (isDemoMode) {
                  setDemoState(createDemoGymState());
                  return;
                }
                await seedSampleGymData(activeUid, portalCtx.gymName, currencySymbol);
              }}
            />
          )}

          {activeTab === 'members' && (
            <MembersView
              members={activeMembers}
              currencySymbol={currencySymbol}
              onOpenNewMember={() => {
                setEditingMember(null);
                setMemberFormOpen(true);
              }}
              onOpenMemberDetail={(member) => setDetailMemberId(member.id)}
              onOpenPayment={(member) => setPaymentMember(member)}
              onOpenCharge={(member) => setChargeMember(member)}
              onCheckInMember={async (member) => {
                if (isDemoMode) {
                  setDemoState((prev) => (prev ? localRecordCheckIn(prev, member) : prev));
                  return;
                }
                await recordMemberCheckIn(activeUid, member, undefined, portalCtx);
              }}
            />
          )}

          {activeTab === 'routines' && (
            <RoutinesView
              routines={activeRoutines}
              members={activeMembers}
              onSaveRoutine={async (input) => {
                if (isDemoMode && demoState) {
                  const res = localSaveRoutine(demoState, input);
                  setDemoState(res.nextState);
                  return res.routineId;
                }
                return await saveRoutine(activeUid, input, activeMembers, portalCtx);
              }}
              onDeleteRoutine={async (routineId) => {
                if (isDemoMode) {
                  setDemoState((prev) => (prev ? localDeleteRoutine(prev, routineId) : prev));
                  return;
                }
                await deleteRoutine(activeUid, routineId, activeMembers, portalCtx);
              }}
              onAssignRoutine={async (routine, memberIds) => {
                if (isDemoMode) {
                  setDemoState((prev) =>
                    prev ? localAssignRoutineToMembers(prev, routine, memberIds) : prev,
                  );
                  return;
                }
                await assignRoutineToMembers(activeUid, routine, memberIds, activeMembers, portalCtx);
              }}
            />
          )}

          {activeTab === 'attendance' && (
            <AttendanceView
              members={activeMembers}
              attendance={activeAttendance}
              currencySymbol={currencySymbol}
              onCheckInMember={async (member, dateKey) => {
                if (isDemoMode) {
                  setDemoState((prev) =>
                    prev ? localRecordCheckIn(prev, member, { dateKey }) : prev,
                  );
                  return;
                }
                await recordMemberCheckIn(activeUid, member, { dateKey }, portalCtx);
              }}
              onOpenDayPass={(dateKey) => setDayPassDateKey(dateKey)}
              onDeleteAttendance={async (record) => {
                if (isDemoMode) {
                  setDemoState((prev) => (prev ? localDeleteAttendance(prev, record) : prev));
                  return;
                }
                await deleteAttendanceRecord(activeUid, record, activeMembers, portalCtx);
              }}
              onOpenMemberDetail={(member) => setDetailMemberId(member.id)}
            />
          )}

          {activeTab === 'finance' && (
            <FinanceView
              transactions={activeTransactions}
              members={activeMembers}
              currencySymbol={currencySymbol}
              onOpenExpense={() => setExpenseModalOpen(true)}
              onOpenPaymentForMember={(member) => setPaymentMember(member)}
              onOpenPaymentSettings={() => setActiveTab('plans')}
              onDeleteTransaction={async (tx) => {
                if (isDemoMode) {
                  setDemoState((prev) => (prev ? localDeleteTransaction(prev, tx) : prev));
                  return;
                }
                await deleteTransactionRecord(activeUid, tx, activeMembers, portalCtx);
              }}
              onOpenMemberDetail={(member) => setDetailMemberId(member.id)}
            />
          )}

          {activeTab === 'messages' && (
            <MessagesView
              key={messageTargetMemberId || 'all'}
              members={activeMembers}
              messages={activeMessages}
              currencySymbol={currencySymbol}
              initialTargetMemberId={messageTargetMemberId}
              onSendMessage={async (input) => {
                if (isDemoMode && demoState) {
                  const res = localSendGymMessage(demoState, input);
                  setDemoState(res.nextState);
                  return res.sentCount;
                }
                return await sendGymMessage(activeUid, input, activeMembers, portalCtx);
              }}
              onDeleteMessage={async (messageId) => {
                if (isDemoMode) {
                  setDemoState((prev) => (prev ? localDeleteGymMessage(prev, messageId) : prev));
                  return;
                }
                await deleteGymMessage(activeUid, messageId);
              }}
            />
          )}

          {activeTab === 'plans' && (
            <PlansView
              gym={activeGym}
              plans={activePlans}
              onSavePlan={async (input) => {
                if (isDemoMode) {
                  setDemoState((prev) => (prev ? localSavePlan(prev, input) : prev));
                  return;
                }
                await savePlan(activeUid, input, activeMembers, portalCtx);
              }}
              onDeletePlan={async (planId) => {
                if (isDemoMode) {
                  setDemoState((prev) => (prev ? localDeletePlan(prev, planId) : prev));
                  return;
                }
                await deletePlan(activeUid, planId);
              }}
              onUpdateGymSettings={async (updates) => {
                if (isDemoMode) {
                  setDemoState((prev) => (prev ? localUpdateGymSettings(prev, updates) : prev));
                  return;
                }
                await updateGymSettings(
                  activeUid,
                  updates,
                  user?.email || '',
                  activeMembers,
                  activePlans,
                  activeRoutines,
                );
                setGym((prev) => {
                  if (!prev) return prev;
                  const { billingAdjust, ...rest } = updates;
                  return {
                    ...prev,
                    ...rest,
                    ...(billingAdjust ? toBillingAdjustFields(billingAdjust) : {}),
                  };
                });
                saveBrandingCache(updates.gymName, updates.logoUrl);
              }}
            />
          )}
        </main>
      </div>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Navegación rápida móvil"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5">
          {mobileQuickTabs.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id !== 'messages') setMessageTargetMemberId(undefined);
                  setActiveTab(item.id);
                }}
                className={`flex flex-col items-center justify-center gap-1 py-2 text-[11px] font-semibold transition-colors cursor-pointer ${
                  isActive ? 'text-slate-900' : 'text-slate-500'
                }`}
              >
                <Icon className={`w-5 h-5 ${isActive ? 'text-orange-600' : ''}`} />
                <span className="truncate max-w-full px-1">{item.mobileLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals */}
      {memberFormOpen && (
        <MemberFormModal
          plans={activePlans}
          routines={activeRoutines}
          currencySymbol={currencySymbol}
          editingMember={editingMember}
          onClose={() => {
            setMemberFormOpen(false);
            setEditingMember(null);
          }}
          onSaveNew={async (data) => {
            if (isDemoMode) {
              setDemoState((prev) => (prev ? localCreateMember(prev, data) : prev));
              return;
            }
            await createMemberWithInitialLedger(activeUid, data, portalCtx);
          }}
          onSaveEdit={async (_memberId, data) => {
            if (editingMember) {
              if (isDemoMode) {
                setDemoState((prev) =>
                  prev ? localUpdateMemberProfile(prev, editingMember.id, data) : prev,
                );
                return;
              }
              await updateMemberProfile(activeUid, editingMember, data, portalCtx);
            }
          }}
        />
      )}

      {detailMember && (
        <MemberDetailModal
          member={detailMember}
          routines={activeRoutines}
          transactions={activeTransactions}
          attendance={activeAttendance}
          currencySymbol={currencySymbol}
          onClose={() => setDetailMemberId(null)}
          onEdit={(member) => {
            setEditingMember(member);
            setMemberFormOpen(true);
          }}
          onRecordPayment={(member) => setPaymentMember(member)}
          onRecordCharge={(member) => setChargeMember(member)}
          onCheckIn={async (member) => {
            if (isDemoMode) {
              setDemoState((prev) => (prev ? localRecordCheckIn(prev, member) : prev));
              return;
            }
            await recordMemberCheckIn(activeUid, member, undefined, portalCtx);
          }}
          onSendMessage={(member) => {
            setDetailMemberId(null);
            setMessageTargetMemberId(member.id);
            setActiveTab('messages');
          }}
          onAssignRoutine={async (member, routine) => {
            if (isDemoMode) {
              setDemoState((prev) =>
                prev ? localAssignRoutineToMembers(prev, routine, [member.id]) : prev,
              );
              return;
            }
            await assignRoutineToMembers(
              activeUid,
              routine,
              [member.id],
              activeMembers,
              portalCtx,
            );
          }}
          onDeleteMember={async (member) => {
            if (isDemoMode) {
              setDemoState((prev) => (prev ? localDeleteMember(prev, member.id) : prev));
              return;
            }
            await deleteMember(activeUid, member);
          }}
        />
      )}

      {paymentMember && (
        <PaymentModal
          member={paymentMember}
          currencySymbol={currencySymbol}
          billingAdjust={getBillingAdjustSettings(activeGym)}
          planPrice={activePlans.find((p) => p.id === paymentMember.planId)?.price ?? 0}
          transactions={activeTransactions}
          onClose={() => setPaymentMember(null)}
          onConfirm={async (data) => {
            if (isDemoMode) {
              setDemoState((prev) =>
                prev ? localRecordPayment(prev, paymentMember, data) : prev,
              );
              return;
            }
            await recordMemberPayment(activeUid, paymentMember, data, portalCtx);
          }}
        />
      )}

      {chargeMember && (
        <ChargeModal
          member={chargeMember}
          plans={activePlans}
          currencySymbol={currencySymbol}
          onClose={() => setChargeMember(null)}
          onConfirm={async (data) => {
            if (isDemoMode) {
              setDemoState((prev) => (prev ? localRecordCharge(prev, chargeMember, data) : prev));
              return;
            }
            await recordMemberCharge(activeUid, chargeMember, data, portalCtx);
          }}
        />
      )}

      {expenseModalOpen && (
        <ExpenseModal
          currencySymbol={currencySymbol}
          onClose={() => setExpenseModalOpen(false)}
          onConfirm={async (data) => {
            if (isDemoMode) {
              setDemoState((prev) => (prev ? localRecordExpense(prev, data) : prev));
              return;
            }
            await recordGymExpense(activeUid, data);
          }}
        />
      )}

      {dayPassDateKey && (
        <DayPassModal
          plans={activePlans}
          currencySymbol={currencySymbol}
          defaultDateKey={dayPassDateKey}
          onClose={() => setDayPassDateKey(null)}
          onConfirm={async (data) => {
            if (isDemoMode) {
              setDemoState((prev) => (prev ? localRecordDayPass(prev, data) : prev));
              return;
            }
            await recordDayPassEntry(activeUid, data);
          }}
        />
      )}

      {/* Demo Member Portal Verification Modal */}
      {isDemoMode && demoPortalModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-t-2xl sm:rounded-xl shadow-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900 flex items-center gap-2">
                  <IdCard className="w-4 h-4 text-orange-600" />
                  Probar portal del socio (Demo)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Ingresa con el DNI y PIN de cualquier socio cargado en la demo.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDemoPortalModalOpen(false)}
                aria-label="Cerrar"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleOpenDemoPortalSubmit} className="p-5 space-y-4">
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
                <p className="font-semibold text-slate-900">Accesos de ejemplo:</p>
                <p className="font-mono tabular-nums">
                  Al día ({DEMO_SAMPLE_PORTAL_CREDENTIALS.memberName}): DNI{' '}
                  {DEMO_SAMPLE_PORTAL_CREDENTIALS.dni} · PIN{' '}
                  {DEMO_SAMPLE_PORTAL_CREDENTIALS.pin}
                </p>
                <p className="font-mono tabular-nums text-slate-600">
                  Con deuda (Martín Gómez): DNI 35910442 · PIN 5678
                </p>
              </div>

              {demoPortalError && (
                <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
                  {demoPortalError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <div className="sm:col-span-7">
                  <label className="block text-xs font-medium text-slate-700 mb-1">DNI</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={demoPortalDniInput}
                    onChange={(e) => setDemoPortalDniInput(e.target.value)}
                    placeholder="38451209"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div className="sm:col-span-5">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    PIN (4 dígitos)
                  </label>
                  <div className="relative">
                    <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      value={demoPortalPinInput}
                      onChange={(e) => setDemoPortalPinInput(normalizePin(e.target.value))}
                      placeholder="1234"
                      className="w-full pl-8 pr-3 py-2 text-sm font-mono tracking-widest border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setDemoPortalModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg cursor-pointer"
                >
                  <span>Entrar al portal demo</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <GymWorkspace />
    </ErrorBoundary>
  );
}
