import {
  addDaysToDateKey,
  generateMemberPin,
  getCurrentTimeStr,
  getTodayDateKey,
  normalizeDni,
  normalizePin,
  sanitizeLogoUrl,
} from '../lib/formatters';
import {
  DISCOUNT_CATEGORY,
  SURCHARGE_CATEGORY,
  DEFAULT_BILLING_ADJUST,
  getBillingAdjustSettings,
  toBillingAdjustFields,
} from '../lib/billingAdjust';
import {
  FIELD_LIMITS,
  type AttendanceRecord,
  type GymMessage,
  type GymProfile,
  type Member,
  type MemberStatus,
  type MessagePriority,
  type MessageTargetMode,
  type PaymentMethod,
  type Plan,
  type PortalMessage,
  type PortalSummary,
  type Routine,
  type RoutineExercise,
  type RoutineLevel,
  type Transaction,
} from '../types/gym';
import type { CreateMemberInput, GymSettingsUpdateInput } from './gymService';

const STORAGE_KEY = 'forja_gym_admin_store_v1';
const ADMIN_SESSION_KEY = 'forja_gym_admin_session_v1';
const MIGRATED_UIDS_KEY = 'forja_gym_migrated_uids_v1';

export interface LocalGymState {
  gym: GymProfile;
  plans: Plan[];
  routines: Routine[];
  members: Member[];
  transactions: Transaction[];
  attendance: AttendanceRecord[];
  messages: GymMessage[];
  portalMessages: PortalMessage[];
}

const BRANDING_CACHE_KEY = 'forja_gym_branding_cache_v1';

export interface GymBrandingCache {
  gymName: string;
  logoUrl: string;
}

export function loadBrandingCache(): GymBrandingCache | null {
  try {
    const raw = localStorage.getItem(BRANDING_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GymBrandingCache>;
    const gymName = typeof parsed.gymName === 'string' ? parsed.gymName.trim() : '';
    const logoUrl = sanitizeLogoUrl(parsed.logoUrl);
    if (!gymName && !logoUrl) return null;
    return { gymName: gymName || 'Forja Gym', logoUrl };
  } catch {
    return null;
  }
}

export function saveBrandingCache(gymName: string | undefined, logoUrl: string | undefined): void {
  try {
    const cleanName = String(gymName ?? '').trim().slice(0, 100) || 'Forja Gym';
    const cleanLogo = sanitizeLogoUrl(logoUrl);
    localStorage.setItem(BRANDING_CACHE_KEY, JSON.stringify({ gymName: cleanName, logoUrl: cleanLogo }));
  } catch {
    // ignore storage errors
  }
}

export function hasMeaningfulLocalData(state: LocalGymState): boolean {
  const g = state.gym;
  const hasCustomGym = Boolean(
    g.paymentBank ||
      g.paymentHolder ||
      g.paymentAlias ||
      g.paymentCbu ||
      g.paymentLink ||
      g.paymentWhatsapp ||
      g.paymentInstructions ||
      g.logoUrl ||
      (g.gymName && g.gymName !== 'Forja Gym'),
  );
  return (
    hasCustomGym ||
    state.plans.length > 0 ||
    state.routines.length > 0 ||
    state.members.length > 0 ||
    state.transactions.length > 0 ||
    state.attendance.length > 0 ||
    state.messages.length > 0
  );
}

export function isLocalMigrationDoneForUid(uid: string): boolean {
  try {
    const raw = localStorage.getItem(MIGRATED_UIDS_KEY);
    if (!raw) return false;
    const list = JSON.parse(raw) as unknown;
    return Array.isArray(list) && list.includes(uid);
  } catch {
    return false;
  }
}

export function markLocalMigrationDoneForUid(uid: string): void {
  try {
    const raw = localStorage.getItem(MIGRATED_UIDS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    const list = Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    if (!list.includes(uid)) {
      list.push(uid);
      localStorage.setItem(MIGRATED_UIDS_KEY, JSON.stringify(list));
    }
    localStorage.removeItem(ADMIN_SESSION_KEY);
  } catch {
    // ignore storage errors
  }
}

export function clearLocalGymStorage(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(ADMIN_SESSION_KEY);
  } catch {
    // ignore storage errors
  }
}

function genId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function defaultState(): LocalGymState {
  return {
    gym: {
      id: 'admin_local',
      ownerId: 'admin_local',
      gymName: 'Forja Gym',
      ownerName: 'Administrador',
      ownerEmail: 'mauri24serassio@gmail.com',
      currencySymbol: '$',
      paymentBank: '',
      paymentHolder: '',
      paymentAlias: '',
      paymentCbu: '',
      paymentLink: '',
      paymentWhatsapp: '',
      paymentInstructions: '',
      logoUrl: '',
    },
    plans: [],
    routines: [],
    members: [],
    transactions: [],
    attendance: [],
    messages: [],
    portalMessages: [],
  };
}

export function isLocalAdminSessionActive(): boolean {
  try {
    return localStorage.getItem(ADMIN_SESSION_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setLocalAdminSessionActive(active: boolean): void {
  try {
    if (active) {
      localStorage.setItem(ADMIN_SESSION_KEY, 'true');
    } else {
      localStorage.removeItem(ADMIN_SESSION_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function loadLocalGymState(): LocalGymState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw) as Partial<LocalGymState>;
    const base = defaultState();
    return {
      gym: { ...base.gym, ...(parsed.gym || {}) },
      plans: Array.isArray(parsed.plans) ? parsed.plans : [],
      routines: Array.isArray(parsed.routines) ? parsed.routines : [],
      members: Array.isArray(parsed.members) ? parsed.members : [],
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
      attendance: Array.isArray(parsed.attendance) ? parsed.attendance : [],
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      portalMessages: Array.isArray(parsed.portalMessages) ? parsed.portalMessages : [],
    };
  } catch {
    return defaultState();
  }
}

let localPersistenceEnabled = true;

export function setLocalPersistenceEnabled(enabled: boolean): void {
  localPersistenceEnabled = enabled;
}

export function saveLocalGymState(state: LocalGymState): LocalGymState {
  const sorted: LocalGymState = {
    gym: state.gym,
    plans: [...state.plans].sort((a, b) => a.price - b.price),
    routines: [...state.routines].sort((a, b) => a.title.localeCompare(b.title, 'es')),
    members: [...state.members].sort((a, b) => a.fullName.localeCompare(b.fullName, 'es')),
    transactions: [...state.transactions].sort((a, b) => {
      const d = b.dateKey.localeCompare(a.dateKey);
      return d !== 0 ? d : b.timeStr.localeCompare(a.timeStr);
    }),
    attendance: [...state.attendance].sort((a, b) => {
      const d = b.dateKey.localeCompare(a.dateKey);
      return d !== 0 ? d : b.timeStr.localeCompare(a.timeStr);
    }),
    messages: [...state.messages].sort((a, b) => {
      const d = b.dateKey.localeCompare(a.dateKey);
      return d !== 0 ? d : b.timeStr.localeCompare(a.timeStr);
    }),
    portalMessages: [...state.portalMessages].sort((a, b) => {
      const d = b.dateKey.localeCompare(a.dateKey);
      return d !== 0 ? d : b.timeStr.localeCompare(a.timeStr);
    }),
  };
  if (localPersistenceEnabled) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(sorted));
    } catch {
      // ignore quota errors
    }
  }
  return sorted;
}

export function localUpdateGymSettings(
  state: LocalGymState,
  updates: GymSettingsUpdateInput,
): LocalGymState {
  const cleanLink = updates.paymentLink.trim();
  return saveLocalGymState({
    ...state,
    gym: {
      ...state.gym,
      gymName: updates.gymName.trim() || 'Forja Gym',
      ownerName: updates.ownerName.trim() || 'Administrador',
      currencySymbol: updates.currencySymbol.trim() || '$',
      paymentBank: updates.paymentBank.trim(),
      paymentHolder: updates.paymentHolder.trim(),
      paymentAlias: updates.paymentAlias.trim(),
      paymentCbu: updates.paymentCbu.trim(),
      paymentLink: cleanLink.startsWith('https://') ? cleanLink : '',
      paymentWhatsapp: updates.paymentWhatsapp.trim(),
      paymentInstructions: updates.paymentInstructions.trim(),
      logoUrl: sanitizeLogoUrl(updates.logoUrl),
      ...(updates.billingAdjust ? toBillingAdjustFields(updates.billingAdjust) : {}),
    },
  });
}

export function localSavePlan(
  state: LocalGymState,
  input: {
    id?: string;
    name: string;
    price: number;
    durationDays: number;
    sessionsPerWeek: number;
    description: string;
    active: boolean;
  },
): LocalGymState {
  if (input.id) {
    return saveLocalGymState({
      ...state,
      plans: state.plans.map((p) =>
        p.id === input.id
          ? {
              ...p,
              name: input.name,
              price: input.price,
              durationDays: input.durationDays,
              sessionsPerWeek: input.sessionsPerWeek,
              description: input.description,
              active: input.active,
            }
          : p,
      ),
      members: state.members.map((m) =>
        m.planId === input.id ? { ...m, planName: input.name } : m,
      ),
    });
  }
  const newPlan: Plan = {
    id: genId('plan'),
    ownerId: 'admin_local',
    name: input.name,
    price: input.price,
    durationDays: input.durationDays,
    sessionsPerWeek: input.sessionsPerWeek,
    description: input.description,
    active: input.active,
  };
  return saveLocalGymState({
    ...state,
    plans: [...state.plans, newPlan],
  });
}

export function localDeletePlan(state: LocalGymState, planId: string): LocalGymState {
  return saveLocalGymState({
    ...state,
    plans: state.plans.filter((p) => p.id !== planId),
  });
}

export function localCreateMember(
  state: LocalGymState,
  input: CreateMemberInput,
): LocalGymState {
  const memberId = genId('mem');
  const chargeAmt = Math.max(0, input.initialChargeAmount);
  const paidAmt = Math.max(0, input.initialPaymentAmount);
  const todayKey = getTodayDateKey();
  const timeStr = getCurrentTimeStr();

  const newMember: Member = {
    id: memberId,
    ownerId: 'admin_local',
    fullName: input.fullName.trim(),
    dni: input.dni.trim(),
    portalPin: normalizePin(input.portalPin) || generateMemberPin(),
    phone: input.phone.trim(),
    email: input.email.trim(),
    planId: input.planId,
    planName: input.planName.trim(),
    status: input.status,
    membershipExpiresAt: input.membershipExpiresAt,
    balance: paidAmt - chargeAmt,
    totalCharged: chargeAmt,
    totalPaid: paidAmt,
    totalVisits: 0,
    lastVisitDate: '',
    notes: input.notes.trim(),
    routineId: input.routineId || '',
    routineTitle: input.routineTitle || '',
  };

  const addedTxs: Transaction[] = [];
  if (chargeAmt > 0) {
    addedTxs.push({
      id: genId('tx'),
      ownerId: 'admin_local',
      type: 'charge',
      memberId,
      memberName: newMember.fullName,
      amount: chargeAmt,
      paymentMethod: 'account',
      category: input.planName || 'Cuota inicial',
      description: `Alta de membresía${input.planName ? ` · ${input.planName}` : ''}`,
      dateKey: todayKey,
      timeStr,
    });
  }
  if (paidAmt > 0) {
    addedTxs.push({
      id: genId('tx'),
      ownerId: 'admin_local',
      type: 'payment',
      memberId,
      memberName: newMember.fullName,
      amount: paidAmt,
      paymentMethod: input.initialPaymentMethod === 'account' ? 'cash' : input.initialPaymentMethod,
      category: input.planName || 'Pago inicial',
      description: 'Abono al momento del alta',
      dateKey: todayKey,
      timeStr,
    });
  }

  return saveLocalGymState({
    ...state,
    members: [...state.members, newMember],
    transactions: [...state.transactions, ...addedTxs],
  });
}

export function localUpdateMemberProfile(
  state: LocalGymState,
  memberId: string,
  updates: {
    fullName: string;
    dni: string;
    portalPin?: string;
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
): LocalGymState {
  return saveLocalGymState({
    ...state,
    members: state.members.map((m) =>
      m.id === memberId
        ? {
            ...m,
            fullName: updates.fullName.trim(),
            dni: updates.dni.trim(),
            portalPin: normalizePin(updates.portalPin) || m.portalPin || generateMemberPin(),
            phone: updates.phone.trim(),
            email: updates.email.trim(),
            planId: updates.planId,
            planName: updates.planName.trim(),
            status: updates.status,
            membershipExpiresAt: updates.membershipExpiresAt,
            notes: updates.notes.trim(),
            routineId: updates.routineId !== undefined ? updates.routineId : m.routineId,
            routineTitle: updates.routineTitle !== undefined ? updates.routineTitle : m.routineTitle,
          }
        : m,
    ),
  });
}

export function localDeleteMember(state: LocalGymState, memberId: string): LocalGymState {
  return saveLocalGymState({
    ...state,
    members: state.members.filter((m) => m.id !== memberId),
  });
}

export function localRecordPayment(
  state: LocalGymState,
  member: Member,
  input: {
    amount: number;
    paymentMethod: PaymentMethod;
    category: string;
    description: string;
    dateKey?: string;
    timeStr?: string;
    adjustment?: { kind: 'discount' | 'surcharge'; amount: number };
  },
): LocalGymState {
  const dateKey = input.dateKey || getTodayDateKey();
  const timeStr = input.timeStr || getCurrentTimeStr();
  const extraTx: Transaction[] = [];
  let balanceDelta = 0;
  let chargedDelta = 0;
  const adj = input.adjustment;
  if (adj && adj.amount > 0) {
    const adjAmount = Math.round(adj.amount);
    const isDiscount = adj.kind === 'discount';
    extraTx.push({
      id: genId('tx'),
      ownerId: 'admin_local',
      type: isDiscount ? 'discount' : 'charge',
      memberId: member.id,
      memberName: member.fullName,
      amount: adjAmount,
      paymentMethod: 'account',
      category: isDiscount ? DISCOUNT_CATEGORY : SURCHARGE_CATEGORY,
      description: isDiscount
        ? 'Descuento aplicado por pagar dentro de los primeros días del mes'
        : 'Recargo aplicado por pagar fuera de término',
      dateKey,
      timeStr,
    });
    balanceDelta = isDiscount ? adjAmount : -adjAmount;
    chargedDelta = isDiscount ? -adjAmount : adjAmount;
  }
  const tx: Transaction = {
    id: genId('tx'),
    ownerId: 'admin_local',
    type: 'payment',
    memberId: member.id,
    memberName: member.fullName,
    amount: input.amount,
    paymentMethod: input.paymentMethod === 'account' ? 'cash' : input.paymentMethod,
    category: input.category || 'Abono de cuota',
    description: input.description || 'Pago registrado en cuenta',
    dateKey,
    timeStr,
  };

  return saveLocalGymState({
    ...state,
    members: state.members.map((m) =>
      m.id === member.id
        ? {
            ...m,
            balance: m.balance + balanceDelta + input.amount,
            totalPaid: m.totalPaid + input.amount,
            totalCharged: Math.max(0, m.totalCharged + chargedDelta),
          }
        : m,
    ),
    transactions: [...state.transactions, ...extraTx, tx],
  });
}

export function localRecordCharge(
  state: LocalGymState,
  member: Member,
  input: {
    amount: number;
    category: string;
    description: string;
    newPlanId?: string;
    newPlanName?: string;
    newExpiresAt?: string;
    activateMember?: boolean;
    dateKey?: string;
  },
): LocalGymState {
  const tx: Transaction = {
    id: genId('tx'),
    ownerId: 'admin_local',
    type: 'charge',
    memberId: member.id,
    memberName: member.fullName,
    amount: input.amount,
    paymentMethod: 'account',
    category: input.category || 'Cuota / Cargo',
    description: input.description || 'Cargo a cuenta corriente',
    dateKey: input.dateKey || getTodayDateKey(),
    timeStr: getCurrentTimeStr(),
  };

  return saveLocalGymState({
    ...state,
    members: state.members.map((m) =>
      m.id === member.id
        ? {
            ...m,
            balance: m.balance - input.amount,
            totalCharged: m.totalCharged + input.amount,
            planId: input.newPlanId !== undefined ? input.newPlanId : m.planId,
            planName: input.newPlanName !== undefined ? input.newPlanName : m.planName,
            membershipExpiresAt:
              input.newExpiresAt !== undefined ? input.newExpiresAt : m.membershipExpiresAt,
            status: input.activateMember ? 'active' : m.status,
          }
        : m,
    ),
    transactions: [...state.transactions, tx],
  });
}

export function localRecordExpense(
  state: LocalGymState,
  input: {
    amount: number;
    paymentMethod: PaymentMethod;
    category: string;
    description: string;
    dateKey?: string;
  },
): LocalGymState {
  const tx: Transaction = {
    id: genId('tx'),
    ownerId: 'admin_local',
    type: 'expense',
    memberId: '',
    memberName: 'Gasto Operativo',
    amount: input.amount,
    paymentMethod: input.paymentMethod === 'account' ? 'cash' : input.paymentMethod,
    category: input.category || 'Servicios',
    description: input.description || 'Egreso del gimnasio',
    dateKey: input.dateKey || getTodayDateKey(),
    timeStr: getCurrentTimeStr(),
  };

  return saveLocalGymState({
    ...state,
    transactions: [...state.transactions, tx],
  });
}

export function localRecordCheckIn(
  state: LocalGymState,
  member: Member,
  input?: { dateKey?: string; timeStr?: string; notes?: string },
): LocalGymState {
  const dateKey = input?.dateKey || getTodayDateKey();
  const timeStr = input?.timeStr || getCurrentTimeStr();
  const att: AttendanceRecord = {
    id: genId('att'),
    ownerId: 'admin_local',
    memberId: member.id,
    memberName: member.fullName,
    planName: member.planName || 'Sin plan',
    entryType: 'member',
    dateKey,
    timeStr,
    balanceAtCheckIn: member.balance,
    notes: input?.notes || '',
  };

  const latestVisit =
    !member.lastVisitDate || dateKey >= member.lastVisitDate ? dateKey : member.lastVisitDate;

  return saveLocalGymState({
    ...state,
    members: state.members.map((m) =>
      m.id === member.id
        ? {
            ...m,
            totalVisits: m.totalVisits + 1,
            lastVisitDate: latestVisit,
          }
        : m,
    ),
    attendance: [...state.attendance, att],
  });
}

export function localRecordDayPass(
  state: LocalGymState,
  input: {
    guestName: string;
    amountPaid: number;
    paymentMethod: PaymentMethod;
    dateKey?: string;
    notes?: string;
  },
): LocalGymState {
  const dateKey = input.dateKey || getTodayDateKey();
  const timeStr = getCurrentTimeStr();
  const cleanName = input.guestName.trim() || 'Invitado Pase Diario';
  const att: AttendanceRecord = {
    id: genId('att'),
    ownerId: 'admin_local',
    memberId: '',
    memberName: cleanName,
    planName: 'Pase Diario',
    entryType: 'day_pass',
    dateKey,
    timeStr,
    balanceAtCheckIn: 0,
    notes: input.notes || '',
  };

  const addedTxs: Transaction[] = [];
  if (input.amountPaid > 0) {
    addedTxs.push({
      id: genId('tx'),
      ownerId: 'admin_local',
      type: 'payment',
      memberId: '',
      memberName: cleanName,
      amount: input.amountPaid,
      paymentMethod: input.paymentMethod === 'account' ? 'cash' : input.paymentMethod,
      category: 'Pase Diario',
      description: `Ingreso por el día · ${cleanName}`,
      dateKey,
      timeStr,
    });
  }

  return saveLocalGymState({
    ...state,
    attendance: [...state.attendance, att],
    transactions: [...state.transactions, ...addedTxs],
  });
}

export function localDeleteAttendance(
  state: LocalGymState,
  record: AttendanceRecord,
): LocalGymState {
  return saveLocalGymState({
    ...state,
    attendance: state.attendance.filter((a) => a.id !== record.id),
    members: record.memberId
      ? state.members.map((m) =>
          m.id === record.memberId
            ? { ...m, totalVisits: Math.max(0, m.totalVisits - 1) }
            : m,
        )
      : state.members,
  });
}

export function localDeleteTransaction(
  state: LocalGymState,
  tx: Transaction,
): LocalGymState {
  return saveLocalGymState({
    ...state,
    transactions: state.transactions.filter((t) => t.id !== tx.id),
    members:
      tx.memberId && tx.type !== 'expense'
        ? state.members.map((m) => {
            if (m.id !== tx.memberId) return m;
            if (tx.type === 'payment') {
              return {
                ...m,
                balance: m.balance - tx.amount,
                totalPaid: Math.max(0, m.totalPaid - tx.amount),
              };
            }
            if (tx.type === 'discount') {
              return {
                ...m,
                balance: m.balance - tx.amount,
                totalCharged: m.totalCharged + tx.amount,
              };
            }
            return {
              ...m,
              balance: m.balance + tx.amount,
              totalCharged: Math.max(0, m.totalCharged - tx.amount),
            };
          })
        : state.members,
  });
}

export function localSendGymMessage(
  state: LocalGymState,
  input: {
    targetMode: MessageTargetMode;
    targetMember?: Member | null;
    title: string;
    body: string;
    priority: MessagePriority;
  },
): { nextState: LocalGymState; sentCount: number } {
  let recipients: Member[] = [];
  let targetLabel = 'Todos los socios';
  let targetMemberId = '';

  if (input.targetMode === 'single' && input.targetMember) {
    recipients = [input.targetMember];
    targetLabel = input.targetMember.fullName;
    targetMemberId = input.targetMember.id;
  } else if (input.targetMode === 'debtors') {
    recipients = state.members.filter((m) => m.balance < 0 || m.status === 'expired');
    targetLabel = 'Socios con deuda o cuota vencida';
  } else {
    recipients = state.members;
    targetLabel = 'Todos los socios';
  }

  const recipientsWithDni = recipients.filter((m) => normalizeDni(m.dni).length > 0);
  const dateKey = getTodayDateKey();
  const timeStr = getCurrentTimeStr();
  const msgId = genId('msg');

  const outboxMsg: GymMessage = {
    id: msgId,
    ownerId: 'admin_local',
    targetMode: input.targetMode,
    targetMemberId,
    targetLabel,
    title: input.title.trim(),
    body: input.body.trim(),
    priority: input.priority,
    recipientCount: recipientsWithDni.length,
    dateKey,
    timeStr,
  };

  const inboxMsgs: PortalMessage[] = recipientsWithDni.map((r) => {
    const portalKey = `local_${normalizeDni(r.dni)}_${normalizePin(r.portalPin) || '0000'}`;
    return {
      id: `${msgId}_${normalizeDni(r.dni)}`,
      ownerId: 'admin_local',
      targetPortalKey: portalKey,
      senderName: state.gym.gymName || 'Forja Gym',
      title: input.title.trim(),
      body: input.body.trim(),
      priority: input.priority,
      read: false,
      dateKey,
      timeStr,
    };
  });

  const nextState = saveLocalGymState({
    ...state,
    messages: [outboxMsg, ...state.messages],
    portalMessages: [...inboxMsgs, ...state.portalMessages],
  });

  return { nextState, sentCount: recipientsWithDni.length };
}

export function localDeleteGymMessage(state: LocalGymState, messageId: string): LocalGymState {
  return saveLocalGymState({
    ...state,
    messages: state.messages.filter((m) => m.id !== messageId),
    portalMessages: state.portalMessages.filter((pm) => !pm.id.startsWith(`${messageId}_`)),
  });
}

export function localSaveRoutine(
  state: LocalGymState,
  input: {
    id?: string;
    title: string;
    goal: string;
    level: RoutineLevel;
    daysPerWeek: number;
    notes: string;
    exercises: RoutineExercise[];
  },
): { nextState: LocalGymState; routineId: string } {
  const cleanTitle = input.title.trim();
  const cleanGoal = input.goal.trim();
  const cleanNotes = input.notes.trim();
  const cleanExercises = input.exercises
    .filter((ex) => ex.name.trim().length > 0)
    .slice(0, FIELD_LIMITS.ROUTINE_EXERCISES_MAX)
    .map((ex, idx) => {
      const rawMedia = String(ex.mediaUrl ?? '').trim().slice(0, 300);
      return {
        id: ex.id || `ex_${idx + 1}`,
        dayLabel: ex.dayLabel.trim() || 'Día 1',
        name: ex.name.trim(),
        sets: Math.max(1, Math.min(30, Math.trunc(ex.sets || 3))),
        reps: ex.reps.trim() || '10-12',
        restSeconds: Math.max(0, Math.min(600, Math.trunc(ex.restSeconds || 60))),
        notes: ex.notes.trim(),
        mediaUrl: rawMedia.startsWith('https://') ? rawMedia : '',
      };
    });

  if (input.id) {
    const routineId = input.id;
    const nextState = saveLocalGymState({
      ...state,
      routines: state.routines.map((r) =>
        r.id === routineId
          ? {
              ...r,
              title: cleanTitle,
              goal: cleanGoal,
              level: input.level,
              daysPerWeek: input.daysPerWeek,
              notes: cleanNotes,
              exercises: cleanExercises,
            }
          : r,
      ),
      members: state.members.map((m) =>
        m.routineId === routineId ? { ...m, routineTitle: cleanTitle } : m,
      ),
    });
    return { nextState, routineId };
  }

  const routineId = genId('rt');
  const newRoutine: Routine = {
    id: routineId,
    ownerId: 'admin_local',
    title: cleanTitle,
    goal: cleanGoal,
    level: input.level,
    daysPerWeek: input.daysPerWeek,
    notes: cleanNotes,
    exercises: cleanExercises,
  };
  const nextState = saveLocalGymState({
    ...state,
    routines: [...state.routines, newRoutine],
  });
  return { nextState, routineId };
}

export function localDeleteRoutine(state: LocalGymState, routineId: string): LocalGymState {
  return saveLocalGymState({
    ...state,
    routines: state.routines.filter((r) => r.id !== routineId),
    members: state.members.map((m) =>
      m.routineId === routineId ? { ...m, routineId: '', routineTitle: '' } : m,
    ),
  });
}

export function localAssignRoutineToMembers(
  state: LocalGymState,
  routine: Routine | null,
  memberIds: string[],
): LocalGymState {
  const idSet = new Set(memberIds);
  const nextId = routine ? routine.id : '';
  const nextTitle = routine ? routine.title : '';
  return saveLocalGymState({
    ...state,
    members: state.members.map((m) =>
      idSet.has(m.id) ? { ...m, routineId: nextId, routineTitle: nextTitle } : m,
    ),
  });
}

export function localLookupPortalByDni(rawDni: string): {
  summary: PortalSummary;
  messages: PortalMessage[];
  memberTransactions: Transaction[];
  memberAttendance: AttendanceRecord[];
} | null {
  const cleanDni = normalizeDni(rawDni);
  if (!cleanDni) return null;
  const state = loadLocalGymState();
  const member = state.members.find((m) => normalizeDni(m.dni) === cleanDni);
  if (!member) return null;

  const plan = state.plans.find((p) => p.id === member.planId);
  const routine = member.routineId
    ? state.routines.find((r) => r.id === member.routineId)
    : undefined;

  const summary: PortalSummary = {
    ownerId: state.gym.ownerId,
    gymName: state.gym.gymName || 'Forja Gym',
    logoUrl: sanitizeLogoUrl(state.gym.logoUrl),
    memberName: member.fullName,
    planName: member.planName || plan?.name || 'Sin plan asignado',
    planIncludes: plan?.description || 'Acceso al gimnasio según condiciones vigentes.',
    sessionsPerWeek: plan?.sessionsPerWeek ?? 7,
    durationDays: plan?.durationDays ?? 30,
    planPrice: plan?.price ?? 0,
    status: member.status,
    membershipExpiresAt: member.membershipExpiresAt,
    balance: member.balance,
    totalCharged: member.totalCharged,
    totalPaid: member.totalPaid,
    totalVisits: member.totalVisits,
    lastVisitDate: member.lastVisitDate,
    currencySymbol: state.gym.currencySymbol || '$',
    paymentBank: state.gym.paymentBank || '',
    paymentHolder: state.gym.paymentHolder || '',
    paymentAlias: state.gym.paymentAlias || '',
    paymentCbu: state.gym.paymentCbu || '',
    paymentLink: state.gym.paymentLink || '',
    paymentWhatsapp: state.gym.paymentWhatsapp || '',
    paymentInstructions: state.gym.paymentInstructions || '',
    ...toBillingAdjustFields(getBillingAdjustSettings(state.gym)),
    routineTitle: routine?.title || '',
    routineGoal: routine?.goal || '',
    routineLevel: routine?.level || '',
    routineDaysPerWeek: routine?.daysPerWeek ?? 0,
    routineNotes: routine?.notes || '',
    routineExercises: routine?.exercises || [],
  };

  const targetKey = `local_${cleanDni}_${normalizePin(member.portalPin) || '0000'}`;
  const messages = state.portalMessages.filter((m) => m.targetPortalKey === targetKey);
  const memberTransactions = state.transactions.filter((t) => t.memberId === member.id);
  const memberAttendance = state.attendance.filter((a) => a.memberId === member.id);

  return { summary, messages, memberTransactions, memberAttendance };
}

export function localMarkPortalMessageRead(rawDni: string, messageId: string): PortalMessage[] {
  const cleanDni = normalizeDni(rawDni);
  const state = loadLocalGymState();
  const member = state.members.find((m) => normalizeDni(m.dni) === cleanDni);
  const targetKey = member
    ? `local_${cleanDni}_${normalizePin(member.portalPin) || '0000'}`
    : '';
  const next = saveLocalGymState({
    ...state,
    portalMessages: state.portalMessages.map((pm) =>
      pm.id === messageId && (!targetKey || pm.targetPortalKey === targetKey)
        ? { ...pm, read: true }
        : pm,
    ),
  });
  return targetKey
    ? next.portalMessages.filter((pm) => pm.targetPortalKey === targetKey)
    : next.portalMessages;
}

export function localSeedSampleData(state: LocalGymState): LocalGymState {
  if (state.plans.length > 0 || state.members.length > 0) return state;

  const today = getTodayDateKey();
  const yesterday = addDaysToDateKey(today, -1);

  const p1: Plan = {
    id: genId('plan'),
    ownerId: 'admin_local',
    name: 'Pase Libre Mensual',
    price: 28000,
    durationDays: 30,
    sessionsPerWeek: 7,
    description: 'Acceso ilimitado a sala de musculación, cardio y clases grupales todos los días.',
    active: true,
  };
  const p2: Plan = {
    id: genId('plan'),
    ownerId: 'admin_local',
    name: '3 Veces por Semana',
    price: 21000,
    durationDays: 30,
    sessionsPerWeek: 3,
    description: 'Entrenamiento de fuerza o funcional hasta 3 días por semana con seguimiento en sala.',
    active: true,
  };
  const p3: Plan = {
    id: genId('plan'),
    ownerId: 'admin_local',
    name: 'Pase Diario',
    price: 4500,
    durationDays: 1,
    sessionsPerWeek: 1,
    description: 'Acceso por una jornada completa para invitados.',
    active: true,
  };

  const r1: Routine = {
    id: genId('rt'),
    ownerId: 'admin_local',
    title: 'Full Body Inicial · 3 Días',
    goal: 'Acondicionamiento y fuerza general',
    level: 'beginner',
    daysPerWeek: 3,
    notes: 'Realizar 8 min de movilidad articular antes de empezar. Controlar la técnica en cada serie.',
    exercises: [
      { id: 'ex1', dayLabel: 'Día 1', name: 'Sentadilla goblet con mancuerna', sets: 3, reps: '12', restSeconds: 75, notes: 'Espalda neutra, bajar controlado.' },
      { id: 'ex2', dayLabel: 'Día 1', name: 'Press de pecho con mancuernas', sets: 3, reps: '10-12', restSeconds: 75, notes: 'Escápulas apoyadas en el banco.' },
      { id: 'ex3', dayLabel: 'Día 1', name: 'Remo en polea baja', sets: 3, reps: '12', restSeconds: 60, notes: 'Pausa de 1 seg atrás.' },
      { id: 'ex4', dayLabel: 'Día 2', name: 'Peso muerto rumano con barra', sets: 3, reps: '10', restSeconds: 90, notes: 'Cadera hacia atrás, rodillas semi-flexionadas.' },
      { id: 'ex5', dayLabel: 'Día 2', name: 'Press militar sentado', sets: 3, reps: '10', restSeconds: 75, notes: 'Abdomen firme.' },
      { id: 'ex6', dayLabel: 'Día 2', name: 'Plancha abdominal', sets: 3, reps: '40 seg', restSeconds: 45, notes: 'Evitar arquear zona lumbar.' },
    ],
  };
  const r2: Routine = {
    id: genId('rt'),
    ownerId: 'admin_local',
    title: 'Hipertrofia Torso / Pierna · 4 Días',
    goal: 'Ganancia muscular y fuerza',
    level: 'intermediate',
    daysPerWeek: 4,
    notes: 'Mantener 1-2 repeticiones en recámara en las series principales.',
    exercises: [
      { id: 'ex1', dayLabel: 'Día 1 · Torso', name: 'Press plano con barra', sets: 4, reps: '8-10', restSeconds: 90, notes: 'Pies firmes en el piso.' },
      { id: 'ex2', dayLabel: 'Día 1 · Torso', name: 'Jalón al pecho en polea', sets: 4, reps: '10-12', restSeconds: 75, notes: 'Llevar la barra a la parte superior del pecho.' },
      { id: 'ex3', dayLabel: 'Día 1 · Torso', name: 'Vuelos laterales con mancuernas', sets: 3, reps: '12-15', restSeconds: 60, notes: 'Subir sin balanceo.' },
      { id: 'ex4', dayLabel: 'Día 2 · Piernas', name: 'Sentadilla con barra', sets: 4, reps: '8', restSeconds: 120, notes: 'Profundidad paralela o mayor.' },
      { id: 'ex5', dayLabel: 'Día 2 · Piernas', name: 'Prensa 45°', sets: 3, reps: '12', restSeconds: 90, notes: 'No bloquear rodillas arriba.' },
      { id: 'ex6', dayLabel: 'Día 2 · Piernas', name: 'Curl femoral sentado', sets: 3, reps: '12-15', restSeconds: 60, notes: 'Control excéntrico.' },
    ],
  };

  const m1: Member = {
    id: genId('mem'),
    ownerId: 'admin_local',
    fullName: 'Lucía Fernández',
    dni: '38451209',
    portalPin: '1234',
    phone: '11 5432-8910',
    email: 'lucia.f@ejemplo.com',
    planId: p1.id,
    planName: p1.name,
    status: 'active',
    membershipExpiresAt: addDaysToDateKey(today, 22),
    balance: 0,
    totalCharged: 28000,
    totalPaid: 28000,
    totalVisits: 1,
    lastVisitDate: today,
    notes: 'Cuota del mes abonada por transferencia.',
    routineId: r1.id,
    routineTitle: r1.title,
  };
  const m2: Member = {
    id: genId('mem'),
    ownerId: 'admin_local',
    fullName: 'Martín Gómez',
    dni: '35910442',
    portalPin: '5678',
    phone: '11 6120-3344',
    email: 'martin.g@ejemplo.com',
    planId: p2.id,
    planName: p2.name,
    status: 'active',
    membershipExpiresAt: addDaysToDateKey(today, 12),
    balance: -11000,
    totalCharged: 21000,
    totalPaid: 10000,
    totalVisits: 1,
    lastVisitDate: yesterday,
    notes: 'Abonó seña de $10.000, resta saldo.',
    routineId: r2.id,
    routineTitle: r2.title,
  };
  const m3: Member = {
    id: genId('mem'),
    ownerId: 'admin_local',
    fullName: 'Sofía Pereyra',
    dni: '40112987',
    portalPin: '9012',
    phone: '11 4988-7712',
    email: 'sofia.p@ejemplo.com',
    planId: p1.id,
    planName: p1.name,
    status: 'expired',
    membershipExpiresAt: addDaysToDateKey(today, -3),
    balance: -28000,
    totalCharged: 28000,
    totalPaid: 0,
    totalVisits: 0,
    lastVisitDate: '',
    notes: 'Membresía vencida hace 3 días.',
    routineId: '',
    routineTitle: '',
  };

  const txs: Transaction[] = [
    {
      id: genId('tx'),
      ownerId: 'admin_local',
      type: 'payment',
      memberId: m1.id,
      memberName: m1.fullName,
      amount: 28000,
      paymentMethod: 'transfer',
      category: p1.name,
      description: 'Pago completo cuota mensual',
      dateKey: today,
      timeStr: '08:45',
    },
    {
      id: genId('tx'),
      ownerId: 'admin_local',
      type: 'payment',
      memberId: m2.id,
      memberName: m2.fullName,
      amount: 10000,
      paymentMethod: 'cash',
      category: p2.name,
      description: 'Pago parcial / seña mensual',
      dateKey: yesterday,
      timeStr: '18:20',
    },
  ];

  const atts: AttendanceRecord[] = [
    {
      id: genId('att'),
      ownerId: 'admin_local',
      memberId: m1.id,
      memberName: m1.fullName,
      planName: p1.name,
      entryType: 'member',
      dateKey: today,
      timeStr: '09:10',
      balanceAtCheckIn: 0,
      notes: 'Entrenamiento matutino',
    },
    {
      id: genId('att'),
      ownerId: 'admin_local',
      memberId: m2.id,
      memberName: m2.fullName,
      planName: p2.name,
      entryType: 'member',
      dateKey: yesterday,
      timeStr: '18:30',
      balanceAtCheckIn: -11000,
      notes: '',
    },
  ];

  const sampleMsgId = genId('msg');
  const outboxMsg: GymMessage = {
    id: sampleMsgId,
    ownerId: 'admin_local',
    targetMode: 'debtors',
    targetMemberId: '',
    targetLabel: 'Socios con deuda o cuota vencida',
    title: 'Recordatorio de saldo mensual',
    body: 'Hola! Te recordamos acercarte por recepción para regularizar el saldo pendiente de tu cuota.',
    priority: 'payment_reminder',
    recipientCount: 2,
    dateKey: today,
    timeStr: '09:00',
  };

  const portalMsgs: PortalMessage[] = [
    {
      id: `${sampleMsgId}_35910442`,
      ownerId: 'admin_local',
      targetPortalKey: 'local_35910442_5678',
      senderName: state.gym.gymName || 'Forja Gym',
      title: outboxMsg.title,
      body: outboxMsg.body,
      priority: 'payment_reminder',
      read: false,
      dateKey: today,
      timeStr: '09:00',
    },
    {
      id: `${sampleMsgId}_40112987`,
      ownerId: 'admin_local',
      targetPortalKey: 'local_40112987_9012',
      senderName: state.gym.gymName || 'Forja Gym',
      title: outboxMsg.title,
      body: outboxMsg.body,
      priority: 'payment_reminder',
      read: false,
      dateKey: today,
      timeStr: '09:00',
    },
  ];

  return saveLocalGymState({
    ...state,
    gym: {
      ...state.gym,
      paymentBank: state.gym.paymentBank || 'Mercado Pago / Transferencia',
      paymentHolder: state.gym.paymentHolder || state.gym.gymName || 'Forja Gym',
      paymentAlias: state.gym.paymentAlias || 'forja.gym.cuotas',
      paymentCbu: state.gym.paymentCbu || '0000003100048291045210',
      paymentWhatsapp: state.gym.paymentWhatsapp || '5491155443322',
      paymentInstructions:
        state.gym.paymentInstructions ||
        'Al transferir, envía el comprobante por WhatsApp indicando tu nombre completo y DNI.',
    },
    plans: [p1, p2, p3],
    routines: [r1, r2],
    members: [m1, m2, m3],
    transactions: txs,
    attendance: atts,
    messages: [outboxMsg],
    portalMessages: portalMsgs,
  });
}

export const DEMO_SAMPLE_PORTAL_CREDENTIALS = {
  dni: '38451209',
  pin: '1234',
  memberName: 'Lucía Fernández',
} as const;

function getSameMonthDateKey(todayKey: string, daysBack: number): string {
  const candidate = addDaysToDateKey(todayKey, -daysBack);
  const currentMonth = todayKey.slice(0, 7);
  return candidate.startsWith(currentMonth) ? candidate : `${currentMonth}-01`;
}

export function createDemoGymState(): LocalGymState {
  const today = getTodayDateKey();
  const monthDay = (daysBack: number) => getSameMonthDateKey(today, daysBack);

  const gym: GymProfile = {
    id: 'demo_gym',
    ownerId: 'demo_gym',
    gymName: 'Forja Gym Demo',
    ownerName: 'Mauricio Serassio (Demo)',
    ownerEmail: 'demo@forjagym.app',
    currencySymbol: '$',
    paymentBank: 'Mercado Pago / Banco Galicia',
    paymentHolder: 'Forja Gym Demo SRL',
    paymentAlias: 'forja.gym.demo',
    paymentCbu: '0000003100094827165432',
    paymentLink: '',
    paymentWhatsapp: '5491155443322',
    paymentInstructions:
      'Al transferir tu cuota por Mercado Pago o banco, envía el comprobante por WhatsApp con tu nombre y DNI.',
    logoUrl: '',
    ...toBillingAdjustFields({ ...DEFAULT_BILLING_ADJUST, enabled: true }),
  };

  const pMusc: Plan = {
    id: 'demo_plan_musc',
    ownerId: 'demo_gym',
    name: 'Musculación 3x semana',
    price: 22000,
    durationDays: 30,
    sessionsPerWeek: 3,
    description: 'Acceso a sala de musculación y seguimiento de rutina personalizada hasta 3 veces por semana.',
    active: true,
  };
  const pLibre: Plan = {
    id: 'demo_plan_libre',
    ownerId: 'demo_gym',
    name: 'Pase libre',
    price: 29500,
    durationDays: 30,
    sessionsPerWeek: 7,
    description: 'Acceso ilimitado todos los días a musculación, zona cardio y clases grupales.',
    active: true,
  };
  const pFunc: Plan = {
    id: 'demo_plan_func',
    ownerId: 'demo_gym',
    name: 'Funcional',
    price: 24000,
    durationDays: 30,
    sessionsPerWeek: 4,
    description: 'Clases grupales de entrenamiento funcional de alta intensidad hasta 4 días por semana.',
    active: true,
  };

  const r1: Routine = {
    id: 'demo_rt_1',
    ownerId: 'demo_gym',
    title: 'Full Body Inicial · 3 Días',
    goal: 'Acondicionamiento y fuerza general',
    level: 'beginner',
    daysPerWeek: 3,
    notes: 'Realizar 8 min de movilidad articular antes de empezar. Controlar la técnica en cada serie.',
    exercises: [
      {
        id: 'd1_ex1',
        dayLabel: 'Día 1',
        name: 'Sentadilla goblet con mancuerna',
        sets: 3,
        reps: '12',
        restSeconds: 75,
        notes: 'Espalda neutra, bajar controlado.',
        mediaUrl: 'https://www.youtube.com/watch?v=MeIiIdhvXT4',
      },
      {
        id: 'd1_ex2',
        dayLabel: 'Día 1',
        name: 'Press de pecho con mancuernas',
        sets: 3,
        reps: '10-12',
        restSeconds: 75,
        notes: 'Escápulas apoyadas en el banco.',
        mediaUrl: 'https://www.youtube.com/watch?v=VmB1G1K7v94',
      },
      {
        id: 'd1_ex3',
        dayLabel: 'Día 1',
        name: 'Remo en polea baja',
        sets: 3,
        reps: '12',
        restSeconds: 60,
        notes: 'Pausa de 1 seg atrás.',
        mediaUrl: 'https://www.youtube.com/watch?v=GZbfZ033f74',
      },
      {
        id: 'd1_ex4',
        dayLabel: 'Día 2',
        name: 'Peso muerto rumano con barra',
        sets: 3,
        reps: '10',
        restSeconds: 90,
        notes: 'Cadera hacia atrás, rodillas semi-flexionadas.',
      },
      {
        id: 'd1_ex5',
        dayLabel: 'Día 2',
        name: 'Press militar sentado',
        sets: 3,
        reps: '10',
        restSeconds: 75,
        notes: 'Abdomen firme.',
      },
      {
        id: 'd1_ex6',
        dayLabel: 'Día 2',
        name: 'Plancha abdominal',
        sets: 3,
        reps: '40 seg',
        restSeconds: 45,
        notes: 'Evitar arquear zona lumbar.',
      },
    ],
  };

  const r2: Routine = {
    id: 'demo_rt_2',
    ownerId: 'demo_gym',
    title: 'Hipertrofia Torso / Pierna · 4 Días',
    goal: 'Ganancia muscular y fuerza',
    level: 'intermediate',
    daysPerWeek: 4,
    notes: 'Mantener 1-2 repeticiones en recámara en las series principales.',
    exercises: [
      {
        id: 'd2_ex1',
        dayLabel: 'Día 1 · Torso',
        name: 'Press plano con barra',
        sets: 4,
        reps: '8-10',
        restSeconds: 90,
        notes: 'Pies firmes en el piso.',
        mediaUrl: 'https://www.youtube.com/watch?v=rT7DgCr-3pg',
      },
      {
        id: 'd2_ex2',
        dayLabel: 'Día 1 · Torso',
        name: 'Jalón al pecho en polea',
        sets: 4,
        reps: '10-12',
        restSeconds: 75,
        notes: 'Llevar la barra a la parte superior del pecho.',
        mediaUrl: 'https://www.youtube.com/watch?v=CAwf7n6Luuc',
      },
      {
        id: 'd2_ex3',
        dayLabel: 'Día 1 · Torso',
        name: 'Vuelos laterales con mancuernas',
        sets: 3,
        reps: '12-15',
        restSeconds: 60,
        notes: 'Subir sin balanceo.',
      },
      {
        id: 'd2_ex4',
        dayLabel: 'Día 2 · Piernas',
        name: 'Sentadilla con barra',
        sets: 4,
        reps: '8',
        restSeconds: 120,
        notes: 'Profundidad paralela o mayor.',
        mediaUrl: 'https://www.youtube.com/watch?v=ultWZbUMPL8',
      },
      {
        id: 'd2_ex5',
        dayLabel: 'Día 2 · Piernas',
        name: 'Prensa 45°',
        sets: 3,
        reps: '12',
        restSeconds: 90,
        notes: 'No bloquear rodillas arriba.',
      },
      {
        id: 'd2_ex6',
        dayLabel: 'Día 2 · Piernas',
        name: 'Curl femoral sentado',
        sets: 3,
        reps: '12-15',
        restSeconds: 60,
        notes: 'Control excéntrico.',
      },
    ],
  };

  // 10 members: 6 al día, 3 con deuda, 1 vencido
  const members: Member[] = [
    {
      id: 'demo_mem_1',
      ownerId: 'demo_gym',
      fullName: 'Lucía Fernández',
      dni: '38451209',
      portalPin: '1234',
      phone: '11 5432-8910',
      email: 'lucia.f@ejemplo.com',
      planId: pLibre.id,
      planName: pLibre.name,
      status: 'active',
      membershipExpiresAt: addDaysToDateKey(today, 22),
      balance: 0,
      totalCharged: 29500,
      totalPaid: 29500,
      totalVisits: 3,
      lastVisitDate: today,
      notes: 'Cuota del mes abonada por transferencia.',
      routineId: r1.id,
      routineTitle: r1.title,
    },
    {
      id: 'demo_mem_2',
      ownerId: 'demo_gym',
      fullName: 'Tomás Villalba',
      dni: '39120455',
      portalPin: '2468',
      phone: '11 5890-1122',
      email: 'tomas.v@ejemplo.com',
      planId: pMusc.id,
      planName: pMusc.name,
      status: 'active',
      membershipExpiresAt: addDaysToDateKey(today, 18),
      balance: 0,
      totalCharged: 22000,
      totalPaid: 22000,
      totalVisits: 2,
      lastVisitDate: today,
      notes: 'Entrena por la mañana.',
      routineId: r2.id,
      routineTitle: r2.title,
    },
    {
      id: 'demo_mem_3',
      ownerId: 'demo_gym',
      fullName: 'Camila Sosa',
      dni: '41203891',
      portalPin: '3579',
      phone: '11 4312-9988',
      email: 'camila.s@ejemplo.com',
      planId: pFunc.id,
      planName: pFunc.name,
      status: 'active',
      membershipExpiresAt: addDaysToDateKey(today, 25),
      balance: 0,
      totalCharged: 24000,
      totalPaid: 24000,
      totalVisits: 2,
      lastVisitDate: addDaysToDateKey(today, -1),
      notes: 'Turno Funcional 19:00 hs.',
      routineId: r1.id,
      routineTitle: r1.title,
    },
    {
      id: 'demo_mem_4',
      ownerId: 'demo_gym',
      fullName: 'Nicolás Herrera',
      dni: '36789012',
      portalPin: '4812',
      phone: '11 6001-2233',
      email: 'nicolas.h@ejemplo.com',
      planId: pLibre.id,
      planName: pLibre.name,
      status: 'active',
      membershipExpiresAt: addDaysToDateKey(today, 14),
      balance: 0,
      totalCharged: 29500,
      totalPaid: 29500,
      totalVisits: 2,
      lastVisitDate: addDaysToDateKey(today, -2),
      notes: '',
      routineId: r2.id,
      routineTitle: r2.title,
    },
    {
      id: 'demo_mem_5',
      ownerId: 'demo_gym',
      fullName: 'Valentina Ruiz',
      dni: '42551903',
      portalPin: '7391',
      phone: '11 5223-4411',
      email: 'valentina.r@ejemplo.com',
      planId: pFunc.id,
      planName: pFunc.name,
      status: 'active',
      membershipExpiresAt: addDaysToDateKey(today, 20),
      balance: 0,
      totalCharged: 24000,
      totalPaid: 24000,
      totalVisits: 2,
      lastVisitDate: addDaysToDateKey(today, -1),
      notes: 'Apto físico vigente.',
      routineId: r1.id,
      routineTitle: r1.title,
    },
    {
      id: 'demo_mem_6',
      ownerId: 'demo_gym',
      fullName: 'Federico Castro',
      dni: '34890211',
      portalPin: '6150',
      phone: '11 6334-7788',
      email: 'federico.c@ejemplo.com',
      planId: pMusc.id,
      planName: pMusc.name,
      status: 'active',
      membershipExpiresAt: addDaysToDateKey(today, 27),
      balance: 3000,
      totalCharged: 22000,
      totalPaid: 25000,
      totalVisits: 1,
      lastVisitDate: addDaysToDateKey(today, -3),
      notes: 'Dejó $3.000 a favor para la próxima cuota.',
      routineId: r2.id,
      routineTitle: r2.title,
    },
    {
      id: 'demo_mem_7',
      ownerId: 'demo_gym',
      fullName: 'Martín Gómez',
      dni: '35910442',
      portalPin: '5678',
      phone: '11 6120-3344',
      email: 'martin.g@ejemplo.com',
      planId: pMusc.id,
      planName: pMusc.name,
      status: 'active',
      membershipExpiresAt: addDaysToDateKey(today, 11),
      balance: -12000,
      totalCharged: 22000,
      totalPaid: 10000,
      totalVisits: 2,
      lastVisitDate: addDaysToDateKey(today, -2),
      notes: 'Abonó seña de $10.000, resta saldo.',
      routineId: r2.id,
      routineTitle: r2.title,
    },
    {
      id: 'demo_mem_8',
      ownerId: 'demo_gym',
      fullName: 'Julieta Morales',
      dni: '40883120',
      portalPin: '8240',
      phone: '11 5776-9012',
      email: 'julieta.m@ejemplo.com',
      planId: pFunc.id,
      planName: pFunc.name,
      status: 'active',
      membershipExpiresAt: addDaysToDateKey(today, 9),
      balance: -10000,
      totalCharged: 24000,
      totalPaid: 14000,
      totalVisits: 1,
      lastVisitDate: addDaysToDateKey(today, -4),
      notes: 'Pendiente completar segunda mitad de cuota.',
      routineId: r1.id,
      routineTitle: r1.title,
    },
    {
      id: 'demo_mem_9',
      ownerId: 'demo_gym',
      fullName: 'Mateo Benítez',
      dni: '37612940',
      portalPin: '9305',
      phone: '11 4990-1234',
      email: 'mateo.b@ejemplo.com',
      planId: pLibre.id,
      planName: pLibre.name,
      status: 'active',
      membershipExpiresAt: addDaysToDateKey(today, 6),
      balance: -14500,
      totalCharged: 29500,
      totalPaid: 15000,
      totalVisits: 1,
      lastVisitDate: addDaysToDateKey(today, -5),
      notes: 'Acordó cancelar saldo el viernes.',
      routineId: r2.id,
      routineTitle: r2.title,
    },
    {
      id: 'demo_mem_10',
      ownerId: 'demo_gym',
      fullName: 'Sofía Pereyra',
      dni: '40112987',
      portalPin: '9012',
      phone: '11 4988-7712',
      email: 'sofia.p@ejemplo.com',
      planId: pLibre.id,
      planName: pLibre.name,
      status: 'expired',
      membershipExpiresAt: addDaysToDateKey(today, -4),
      balance: 0,
      totalCharged: 29500,
      totalPaid: 29500,
      totalVisits: 1,
      lastVisitDate: addDaysToDateKey(today, -6),
      notes: 'Membresía vencida hace 4 días.',
      routineId: '',
      routineTitle: '',
    },
  ];

  // Current month payments & expenses
  const transactions: Transaction[] = [
    {
      id: 'demo_tx_1',
      ownerId: 'demo_gym',
      type: 'payment',
      memberId: 'demo_mem_1',
      memberName: 'Lucía Fernández',
      amount: 29500,
      paymentMethod: 'transfer',
      category: pLibre.name,
      description: 'Pago completo cuota mensual',
      dateKey: today,
      timeStr: '09:15',
    },
    {
      id: 'demo_tx_2',
      ownerId: 'demo_gym',
      type: 'payment',
      memberId: 'demo_mem_2',
      memberName: 'Tomás Villalba',
      amount: 22000,
      paymentMethod: 'cash',
      category: pMusc.name,
      description: 'Pago cuota mensual en recepción',
      dateKey: today,
      timeStr: '10:30',
    },
    {
      id: 'demo_tx_3',
      ownerId: 'demo_gym',
      type: 'payment',
      memberId: 'demo_mem_3',
      memberName: 'Camila Sosa',
      amount: 24000,
      paymentMethod: 'qr',
      category: pFunc.name,
      description: 'Pago con QR Mercado Pago',
      dateKey: monthDay(1),
      timeStr: '18:10',
    },
    {
      id: 'demo_tx_4',
      ownerId: 'demo_gym',
      type: 'payment',
      memberId: 'demo_mem_4',
      memberName: 'Nicolás Herrera',
      amount: 29500,
      paymentMethod: 'debit',
      category: pLibre.name,
      description: 'Pago mensual con débito',
      dateKey: monthDay(2),
      timeStr: '11:20',
    },
    {
      id: 'demo_tx_5',
      ownerId: 'demo_gym',
      type: 'payment',
      memberId: 'demo_mem_5',
      memberName: 'Valentina Ruiz',
      amount: 24000,
      paymentMethod: 'transfer',
      category: pFunc.name,
      description: 'Transferencia mensual',
      dateKey: monthDay(3),
      timeStr: '16:45',
    },
    {
      id: 'demo_tx_6',
      ownerId: 'demo_gym',
      type: 'payment',
      memberId: 'demo_mem_6',
      memberName: 'Federico Castro',
      amount: 25000,
      paymentMethod: 'cash',
      category: pMusc.name,
      description: 'Abono mensual + saldo a favor',
      dateKey: monthDay(4),
      timeStr: '08:50',
    },
    {
      id: 'demo_tx_7',
      ownerId: 'demo_gym',
      type: 'payment',
      memberId: 'demo_mem_7',
      memberName: 'Martín Gómez',
      amount: 10000,
      paymentMethod: 'cash',
      category: pMusc.name,
      description: 'Seña parcial de cuota',
      dateKey: monthDay(2),
      timeStr: '19:05',
    },
    {
      id: 'demo_tx_8',
      ownerId: 'demo_gym',
      type: 'payment',
      memberId: 'demo_mem_8',
      memberName: 'Julieta Morales',
      amount: 14000,
      paymentMethod: 'transfer',
      category: pFunc.name,
      description: 'Entrega parcial mensual',
      dateKey: monthDay(4),
      timeStr: '17:30',
    },
    {
      id: 'demo_tx_9',
      ownerId: 'demo_gym',
      type: 'payment',
      memberId: 'demo_mem_9',
      memberName: 'Mateo Benítez',
      amount: 15000,
      paymentMethod: 'qr',
      category: pLibre.name,
      description: 'Adelanto de cuota',
      dateKey: monthDay(5),
      timeStr: '14:15',
    },
    {
      id: 'demo_tx_10',
      ownerId: 'demo_gym',
      type: 'payment',
      memberId: '',
      memberName: 'Invitado Pase Diario',
      amount: 5500,
      paymentMethod: 'cash',
      category: 'Pase Diario',
      description: 'Ingreso por el día · Lucas Paz',
      dateKey: today,
      timeStr: '11:40',
    },
    {
      id: 'demo_tx_exp_1',
      ownerId: 'demo_gym',
      type: 'expense',
      memberId: '',
      memberName: 'Gasto Operativo',
      amount: 42000,
      paymentMethod: 'transfer',
      category: 'Servicios',
      description: 'Luz, agua e internet fibra óptica del gimnasio',
      dateKey: monthDay(3),
      timeStr: '12:00',
    },
    {
      id: 'demo_tx_exp_2',
      ownerId: 'demo_gym',
      type: 'expense',
      memberId: '',
      memberName: 'Gasto Operativo',
      amount: 18500,
      paymentMethod: 'cash',
      category: 'Insumos',
      description: 'Artículos de limpieza, alcohol y papel',
      dateKey: monthDay(1),
      timeStr: '15:20',
    },
    {
      id: 'demo_tx_exp_3',
      ownerId: 'demo_gym',
      type: 'expense',
      memberId: '',
      memberName: 'Gasto Operativo',
      amount: 27000,
      paymentMethod: 'transfer',
      category: 'Mantenimiento',
      description: 'Cambio de cable de polea y lubricación de cintas',
      dateKey: monthDay(5),
      timeStr: '10:00',
    },
  ];

  // Attendance across the last 7 days
  const attendance: AttendanceRecord[] = [
    {
      id: 'demo_att_1',
      ownerId: 'demo_gym',
      memberId: 'demo_mem_1',
      memberName: 'Lucía Fernández',
      planName: pLibre.name,
      entryType: 'member',
      dateKey: today,
      timeStr: '08:30',
      balanceAtCheckIn: 0,
      notes: 'Entrenamiento matutino',
    },
    {
      id: 'demo_att_2',
      ownerId: 'demo_gym',
      memberId: 'demo_mem_2',
      memberName: 'Tomás Villalba',
      planName: pMusc.name,
      entryType: 'member',
      dateKey: today,
      timeStr: '10:35',
      balanceAtCheckIn: 0,
      notes: '',
    },
    {
      id: 'demo_att_3',
      ownerId: 'demo_gym',
      memberId: '',
      memberName: 'Lucas Paz',
      planName: 'Pase Diario',
      entryType: 'day_pass',
      dateKey: today,
      timeStr: '11:40',
      balanceAtCheckIn: 0,
      notes: 'Clase de prueba',
    },
    {
      id: 'demo_att_4',
      ownerId: 'demo_gym',
      memberId: 'demo_mem_3',
      memberName: 'Camila Sosa',
      planName: pFunc.name,
      entryType: 'member',
      dateKey: addDaysToDateKey(today, -1),
      timeStr: '19:00',
      balanceAtCheckIn: 0,
      notes: '',
    },
    {
      id: 'demo_att_5',
      ownerId: 'demo_gym',
      memberId: 'demo_mem_5',
      memberName: 'Valentina Ruiz',
      planName: pFunc.name,
      entryType: 'member',
      dateKey: addDaysToDateKey(today, -1),
      timeStr: '19:05',
      balanceAtCheckIn: 0,
      notes: '',
    },
    {
      id: 'demo_att_6',
      ownerId: 'demo_gym',
      memberId: 'demo_mem_1',
      memberName: 'Lucía Fernández',
      planName: pLibre.name,
      entryType: 'member',
      dateKey: addDaysToDateKey(today, -2),
      timeStr: '09:10',
      balanceAtCheckIn: 0,
      notes: '',
    },
    {
      id: 'demo_att_7',
      ownerId: 'demo_gym',
      memberId: 'demo_mem_4',
      memberName: 'Nicolás Herrera',
      planName: pLibre.name,
      entryType: 'member',
      dateKey: addDaysToDateKey(today, -2),
      timeStr: '17:45',
      balanceAtCheckIn: 0,
      notes: '',
    },
    {
      id: 'demo_att_8',
      ownerId: 'demo_gym',
      memberId: 'demo_mem_7',
      memberName: 'Martín Gómez',
      planName: pMusc.name,
      entryType: 'member',
      dateKey: addDaysToDateKey(today, -2),
      timeStr: '18:55',
      balanceAtCheckIn: -12000,
      notes: '',
    },
    {
      id: 'demo_att_9',
      ownerId: 'demo_gym',
      memberId: 'demo_mem_2',
      memberName: 'Tomás Villalba',
      planName: pMusc.name,
      entryType: 'member',
      dateKey: addDaysToDateKey(today, -3),
      timeStr: '10:15',
      balanceAtCheckIn: 0,
      notes: '',
    },
    {
      id: 'demo_att_10',
      ownerId: 'demo_gym',
      memberId: 'demo_mem_6',
      memberName: 'Federico Castro',
      planName: pMusc.name,
      entryType: 'member',
      dateKey: addDaysToDateKey(today, -3),
      timeStr: '08:50',
      balanceAtCheckIn: 3000,
      notes: '',
    },
    {
      id: 'demo_att_11',
      ownerId: 'demo_gym',
      memberId: 'demo_mem_3',
      memberName: 'Camila Sosa',
      planName: pFunc.name,
      entryType: 'member',
      dateKey: addDaysToDateKey(today, -4),
      timeStr: '19:00',
      balanceAtCheckIn: 0,
      notes: '',
    },
    {
      id: 'demo_att_12',
      ownerId: 'demo_gym',
      memberId: 'demo_mem_8',
      memberName: 'Julieta Morales',
      planName: pFunc.name,
      entryType: 'member',
      dateKey: addDaysToDateKey(today, -4),
      timeStr: '18:20',
      balanceAtCheckIn: -10000,
      notes: '',
    },
    {
      id: 'demo_att_13',
      ownerId: 'demo_gym',
      memberId: 'demo_mem_1',
      memberName: 'Lucía Fernández',
      planName: pLibre.name,
      entryType: 'member',
      dateKey: addDaysToDateKey(today, -5),
      timeStr: '09:00',
      balanceAtCheckIn: 0,
      notes: '',
    },
    {
      id: 'demo_att_14',
      ownerId: 'demo_gym',
      memberId: 'demo_mem_9',
      memberName: 'Mateo Benítez',
      planName: pLibre.name,
      entryType: 'member',
      dateKey: addDaysToDateKey(today, -5),
      timeStr: '14:25',
      balanceAtCheckIn: -14500,
      notes: '',
    },
    {
      id: 'demo_att_15',
      ownerId: 'demo_gym',
      memberId: 'demo_mem_4',
      memberName: 'Nicolás Herrera',
      planName: pLibre.name,
      entryType: 'member',
      dateKey: addDaysToDateKey(today, -6),
      timeStr: '17:30',
      balanceAtCheckIn: 0,
      notes: '',
    },
    {
      id: 'demo_att_16',
      ownerId: 'demo_gym',
      memberId: 'demo_mem_5',
      memberName: 'Valentina Ruiz',
      planName: pFunc.name,
      entryType: 'member',
      dateKey: addDaysToDateKey(today, -6),
      timeStr: '19:10',
      balanceAtCheckIn: 0,
      notes: '',
    },
    {
      id: 'demo_att_17',
      ownerId: 'demo_gym',
      memberId: 'demo_mem_7',
      memberName: 'Martín Gómez',
      planName: pMusc.name,
      entryType: 'member',
      dateKey: addDaysToDateKey(today, -6),
      timeStr: '20:05',
      balanceAtCheckIn: -12000,
      notes: '',
    },
    {
      id: 'demo_att_18',
      ownerId: 'demo_gym',
      memberId: 'demo_mem_10',
      memberName: 'Sofía Pereyra',
      planName: pLibre.name,
      entryType: 'member',
      dateKey: addDaysToDateKey(today, -6),
      timeStr: '11:00',
      balanceAtCheckIn: 0,
      notes: '',
    },
  ];

  // 2 sent messages + portal inbox copies
  const msg1: GymMessage = {
    id: 'demo_msg_1',
    ownerId: 'demo_gym',
    targetMode: 'all',
    targetMemberId: '',
    targetLabel: 'Todos los socios',
    title: 'Nuevos horarios de Funcional y sala',
    body: 'Hola! Sumamos un nuevo turno de Funcional a las 20:00 hs de lunes a viernes. Ya podés ver tu rutina con videos explicativos en tu portal.',
    priority: 'info',
    recipientCount: members.length,
    dateKey: today,
    timeStr: '09:30',
  };

  const debtorTargets = members.filter((m) => m.balance < 0 || m.status === 'expired');
  const msg2: GymMessage = {
    id: 'demo_msg_2',
    ownerId: 'demo_gym',
    targetMode: 'debtors',
    targetMemberId: '',
    targetLabel: 'Socios con deuda o cuota vencida',
    title: 'Recordatorio de saldo mensual',
    body: 'Te recordamos que podés abonar el saldo pendiente de tu cuota por transferencia o Mercado Pago directo desde el botón de tu portal.',
    priority: 'payment_reminder',
    recipientCount: debtorTargets.length,
    dateKey: addDaysToDateKey(today, -1),
    timeStr: '18:00',
  };

  const portalMessages: PortalMessage[] = [
    ...members.map((m) => ({
      id: `${msg1.id}_${normalizeDni(m.dni)}`,
      ownerId: 'demo_gym',
      targetPortalKey: `local_${normalizeDni(m.dni)}_${normalizePin(m.portalPin) || '0000'}`,
      senderName: gym.gymName,
      title: msg1.title,
      body: msg1.body,
      priority: msg1.priority,
      read: false,
      dateKey: msg1.dateKey,
      timeStr: msg1.timeStr,
    })),
    ...debtorTargets.map((m) => ({
      id: `${msg2.id}_${normalizeDni(m.dni)}`,
      ownerId: 'demo_gym',
      targetPortalKey: `local_${normalizeDni(m.dni)}_${normalizePin(m.portalPin) || '0000'}`,
      senderName: gym.gymName,
      title: msg2.title,
      body: msg2.body,
      priority: msg2.priority,
      read: false,
      dateKey: msg2.dateKey,
      timeStr: msg2.timeStr,
    })),
  ];

  const wasEnabled = localPersistenceEnabled;
  localPersistenceEnabled = false;
  try {
    return saveLocalGymState({
      gym,
      plans: [pMusc, pLibre, pFunc],
      routines: [r1, r2],
      members,
      transactions,
      attendance,
      messages: [msg1, msg2],
      portalMessages,
    });
  } finally {
    localPersistenceEnabled = wasEnabled;
  }
}

export function localLookupPortalByDniAndPinInState(
  state: LocalGymState,
  rawDni: string,
  rawPin: string,
): {
  portalKey: string;
  summary: PortalSummary;
  messages: PortalMessage[];
  memberTransactions: Transaction[];
  memberAttendance: AttendanceRecord[];
} | null {
  const cleanDni = normalizeDni(rawDni);
  const cleanPin = normalizePin(rawPin);
  if (!cleanDni || !/^[0-9]{4}$/.test(cleanPin)) return null;

  const member = state.members.find(
    (m) => normalizeDni(m.dni) === cleanDni && normalizePin(m.portalPin) === cleanPin,
  );
  if (!member) return null;

  const plan = state.plans.find((p) => p.id === member.planId);
  const routine = member.routineId
    ? state.routines.find((r) => r.id === member.routineId)
    : undefined;

  const summary: PortalSummary = {
    ownerId: state.gym.ownerId,
    gymName: state.gym.gymName || 'Forja Gym Demo',
    logoUrl: sanitizeLogoUrl(state.gym.logoUrl),
    memberName: member.fullName,
    planName: member.planName || plan?.name || 'Sin plan asignado',
    planIncludes: plan?.description || 'Acceso al gimnasio según condiciones vigentes.',
    sessionsPerWeek: plan?.sessionsPerWeek ?? 7,
    durationDays: plan?.durationDays ?? 30,
    planPrice: plan?.price ?? 0,
    status: member.status,
    membershipExpiresAt: member.membershipExpiresAt,
    balance: member.balance,
    totalCharged: member.totalCharged,
    totalPaid: member.totalPaid,
    totalVisits: member.totalVisits,
    lastVisitDate: member.lastVisitDate,
    currencySymbol: state.gym.currencySymbol || '$',
    paymentBank: state.gym.paymentBank || '',
    paymentHolder: state.gym.paymentHolder || '',
    paymentAlias: state.gym.paymentAlias || '',
    paymentCbu: state.gym.paymentCbu || '',
    paymentLink: state.gym.paymentLink || '',
    paymentWhatsapp: state.gym.paymentWhatsapp || '',
    paymentInstructions: state.gym.paymentInstructions || '',
    ...toBillingAdjustFields(getBillingAdjustSettings(state.gym)),
    routineTitle: routine?.title || '',
    routineGoal: routine?.goal || '',
    routineLevel: routine?.level || '',
    routineDaysPerWeek: routine?.daysPerWeek ?? 0,
    routineNotes: routine?.notes || '',
    routineExercises: routine?.exercises || [],
  };

  const portalKey = `local_${cleanDni}_${cleanPin}`;
  const messages = state.portalMessages.filter((m) => m.targetPortalKey === portalKey);
  const memberTransactions = state.transactions.filter((t) => t.memberId === member.id);
  const memberAttendance = state.attendance.filter((a) => a.memberId === member.id);

  return { portalKey, summary, messages, memberTransactions, memberAttendance };
}

export function localMarkPortalMessageReadInState(
  state: LocalGymState,
  portalKey: string,
  messageId: string,
): LocalGymState {
  return saveLocalGymState({
    ...state,
    portalMessages: state.portalMessages.map((pm) =>
      pm.id === messageId && pm.targetPortalKey === portalKey ? { ...pm, read: true } : pm,
    ),
  });
}
