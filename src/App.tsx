import { useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  Bell,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  CloudUpload,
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
  hasMeaningfulLocalData,
  isLocalMigrationDoneForUid,
  loadLocalGymState,
  markLocalMigrationDoneForUid,
  saveBrandingCache,
  setLocalAdminSessionActive,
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

function GymWorkspace() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [externalAdminError, setExternalAdminError] = useState<string | null>(null);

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
    if (!authReady || !uid || !user) return;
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
  }, [authReady, uid, user]);

  // Live sync for both portal summary & messages while a member views their DNI + PIN portal
  const portalKey = memberPortal?.portalKey;
  useEffect(() => {
    if (!portalKey) return;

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

  const handleSignOut = async () => {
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

  // Member DNI + PIN Portal View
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

  if (!user) {
    return (
      <LoginScreen
        onEnterMemberWithDniAndPin={handleEnterMemberWithDniAndPin}
        externalAdminError={externalAdminError}
        onClearExternalAdminError={() => setExternalAdminError(null)}
      />
    );
  }

  const currencySymbol = gym?.currencySymbol || '$';
  const portalCtx: PortalSyncContext = {
    gymName: gym?.gymName || 'Forja Gym',
    logoUrl: gym?.logoUrl || '',
    currencySymbol,
    paymentBank: gym?.paymentBank || '',
    paymentHolder: gym?.paymentHolder || '',
    paymentAlias: gym?.paymentAlias || '',
    paymentCbu: gym?.paymentCbu || '',
    paymentLink: gym?.paymentLink || '',
    paymentWhatsapp: gym?.paymentWhatsapp || '',
    paymentInstructions: gym?.paymentInstructions || '',
    plans,
    routines,
  };

  const detailMember = detailMemberId
    ? members.find((m) => m.id === detailMemberId) || null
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
    <div className="min-h-screen bg-slate-50 flex overflow-x-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 bg-white border-r border-slate-200 flex-col justify-between">
        <div>
          <div className="h-16 px-6 border-b border-slate-200 flex items-center gap-2.5">
            <GymLogo
              logoUrl={gym?.logoUrl}
              gymName={gym?.gymName}
              sizeClass="w-8 h-8 rounded-lg"
              iconClass="w-4 h-4"
            />
            <span className="font-display text-lg font-bold text-slate-900 truncate">
              {gym?.gymName || 'Forja Gym'}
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
              {user.displayName || gym?.ownerName || 'Administrador'}
            </p>
            <p className="text-[11px] text-slate-500 truncate">
              {user.email || 'Administrador Firebase'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Cerrar sesión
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
                    logoUrl={gym?.logoUrl}
                    gymName={gym?.gymName}
                    sizeClass="w-7 h-7 rounded-md"
                    iconClass="w-3.5 h-3.5"
                  />
                  <span className="font-display text-lg font-bold text-slate-900 truncate">
                    {gym?.gymName || 'Forja Gym'}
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
                Cerrar sesión
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-14 sm:h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-3 shrink-0">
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
                logoUrl={gym?.logoUrl}
                gymName={gym?.gymName}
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
          {migrationNotice && (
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

          {pendingLocalMigration && (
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
              members={members}
              transactions={transactions}
              attendance={attendance}
              currencySymbol={currencySymbol}
              loading={dataLoading || migratingLocal}
              onNavigate={setActiveTab}
              onCheckInMember={async (member) => {
                await recordMemberCheckIn(user.uid, member, undefined, portalCtx);
              }}
              onOpenNewMember={() => {
                setEditingMember(null);
                setMemberFormOpen(true);
              }}
              onOpenDayPass={() => setDayPassDateKey(getTodayDateKey())}
              onOpenPayment={(member) => setPaymentMember(member)}
              onOpenMemberDetail={(member) => setDetailMemberId(member.id)}
              onSeedSampleData={async () => {
                await seedSampleGymData(user.uid, portalCtx.gymName, currencySymbol);
              }}
            />
          )}

          {activeTab === 'members' && (
            <MembersView
              members={members}
              currencySymbol={currencySymbol}
              onOpenNewMember={() => {
                setEditingMember(null);
                setMemberFormOpen(true);
              }}
              onOpenMemberDetail={(member) => setDetailMemberId(member.id)}
              onOpenPayment={(member) => setPaymentMember(member)}
              onOpenCharge={(member) => setChargeMember(member)}
              onCheckInMember={async (member) => {
                await recordMemberCheckIn(user.uid, member, undefined, portalCtx);
              }}
            />
          )}

          {activeTab === 'routines' && (
            <RoutinesView
              routines={routines}
              members={members}
              onSaveRoutine={async (input) => {
                return await saveRoutine(user.uid, input, members, portalCtx);
              }}
              onDeleteRoutine={async (routineId) => {
                await deleteRoutine(user.uid, routineId, members, portalCtx);
              }}
              onAssignRoutine={async (routine, memberIds) => {
                await assignRoutineToMembers(user.uid, routine, memberIds, members, portalCtx);
              }}
            />
          )}

          {activeTab === 'attendance' && (
            <AttendanceView
              members={members}
              attendance={attendance}
              currencySymbol={currencySymbol}
              onCheckInMember={async (member, dateKey) => {
                await recordMemberCheckIn(user.uid, member, { dateKey }, portalCtx);
              }}
              onOpenDayPass={(dateKey) => setDayPassDateKey(dateKey)}
              onDeleteAttendance={async (record) => {
                await deleteAttendanceRecord(user.uid, record, members, portalCtx);
              }}
              onOpenMemberDetail={(member) => setDetailMemberId(member.id)}
            />
          )}

          {activeTab === 'finance' && (
            <FinanceView
              transactions={transactions}
              members={members}
              currencySymbol={currencySymbol}
              onOpenExpense={() => setExpenseModalOpen(true)}
              onOpenPaymentForMember={(member) => setPaymentMember(member)}
              onOpenPaymentSettings={() => setActiveTab('plans')}
              onDeleteTransaction={async (tx) => {
                await deleteTransactionRecord(user.uid, tx, members, portalCtx);
              }}
              onOpenMemberDetail={(member) => setDetailMemberId(member.id)}
            />
          )}

          {activeTab === 'messages' && (
            <MessagesView
              key={messageTargetMemberId || 'all'}
              members={members}
              messages={gymMessages}
              currencySymbol={currencySymbol}
              initialTargetMemberId={messageTargetMemberId}
              onSendMessage={async (input) => {
                return await sendGymMessage(user.uid, input, members, portalCtx);
              }}
              onDeleteMessage={async (messageId) => {
                await deleteGymMessage(user.uid, messageId);
              }}
            />
          )}

          {activeTab === 'plans' && (
            <PlansView
              gym={gym}
              plans={plans}
              onSavePlan={async (input) => {
                await savePlan(user.uid, input, members, portalCtx);
              }}
              onDeletePlan={async (planId) => {
                await deletePlan(user.uid, planId);
              }}
              onUpdateGymSettings={async (updates) => {
                await updateGymSettings(
                  user.uid,
                  updates,
                  user.email || '',
                  members,
                  plans,
                  routines,
                );
                setGym((prev) => (prev ? { ...prev, ...updates } : prev));
                saveBrandingCache(updates.gymName, updates.logoUrl);
              }}
            />
          )}
        </main>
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
          plans={plans}
          routines={routines}
          currencySymbol={currencySymbol}
          editingMember={editingMember}
          onClose={() => {
            setMemberFormOpen(false);
            setEditingMember(null);
          }}
          onSaveNew={async (data) => {
            await createMemberWithInitialLedger(user.uid, data, portalCtx);
          }}
          onSaveEdit={async (_memberId, data) => {
            if (editingMember) {
              await updateMemberProfile(user.uid, editingMember, data, portalCtx);
            }
          }}
        />
      )}

      {detailMember && (
        <MemberDetailModal
          member={detailMember}
          routines={routines}
          transactions={transactions}
          attendance={attendance}
          currencySymbol={currencySymbol}
          onClose={() => setDetailMemberId(null)}
          onEdit={(member) => {
            setEditingMember(member);
            setMemberFormOpen(true);
          }}
          onRecordPayment={(member) => setPaymentMember(member)}
          onRecordCharge={(member) => setChargeMember(member)}
          onCheckIn={async (member) => {
            await recordMemberCheckIn(user.uid, member, undefined, portalCtx);
          }}
          onSendMessage={(member) => {
            setDetailMemberId(null);
            setMessageTargetMemberId(member.id);
            setActiveTab('messages');
          }}
          onAssignRoutine={async (member, routine) => {
            await assignRoutineToMembers(user.uid, routine, [member.id], members, portalCtx);
          }}
          onDeleteMember={async (member) => {
            await deleteMember(user.uid, member);
          }}
        />
      )}

      {paymentMember && (
        <PaymentModal
          member={paymentMember}
          currencySymbol={currencySymbol}
          onClose={() => setPaymentMember(null)}
          onConfirm={async (data) => {
            await recordMemberPayment(user.uid, paymentMember, data, portalCtx);
          }}
        />
      )}

      {chargeMember && (
        <ChargeModal
          member={chargeMember}
          plans={plans}
          currencySymbol={currencySymbol}
          onClose={() => setChargeMember(null)}
          onConfirm={async (data) => {
            await recordMemberCharge(user.uid, chargeMember, data, portalCtx);
          }}
        />
      )}

      {expenseModalOpen && (
        <ExpenseModal
          currencySymbol={currencySymbol}
          onClose={() => setExpenseModalOpen(false)}
          onConfirm={async (data) => {
            await recordGymExpense(user.uid, data);
          }}
        />
      )}

      {dayPassDateKey && (
        <DayPassModal
          plans={plans}
          currencySymbol={currencySymbol}
          defaultDateKey={dayPassDateKey}
          onClose={() => setDayPassDateKey(null)}
          onConfirm={async (data) => {
            await recordDayPassEntry(user.uid, data);
          }}
        />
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
