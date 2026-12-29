import {
  DISCOUNT_CATEGORY,
  SURCHARGE_CATEGORY,
  getBillingAdjustSettings,
  toBillingAdjustFields,
  type BillingAdjustSettings,
} from '../lib/billingAdjust';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  addDaysToDateKey,
  computePortalKey,
  generateMemberPin,
  getCurrentTimeStr,
  getTodayDateKey,
  normalizeDni,
  normalizePin,
  sanitizeLogoUrl,
} from '../lib/formatters';
import {
  FIELD_LIMITS,
  FIELD_PATTERNS,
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
import type { LocalGymState } from './localGymService';

function clampStr(value: string | undefined | null, maxLen: number): string {
  return String(value ?? '').trim().slice(0, maxLen);
}

function clampNum(value: number, min: number, max: number): number {
  const num = Number.isFinite(value) ? value : 0;
  return Math.min(max, Math.max(min, Math.round(num * 100) / 100));
}

function clampInt(value: number, min: number, max: number): number {
  const num = Number.isFinite(value) ? Math.trunc(value) : min;
  return Math.min(max, Math.max(min, num));
}

function safeDateKey(value: string | undefined | null, fallback = ''): string {
  const trimmed = String(value ?? '').trim();
  if (FIELD_PATTERNS.DATE_KEY.test(trimmed)) return trimmed;
  return fallback;
}

function safeTimeStr(value: string | undefined | null): string {
  const trimmed = String(value ?? '').trim();
  if (FIELD_PATTERNS.TIME_STR.test(trimmed)) return trimmed;
  return getCurrentTimeStr();
}

function sanitizePaymentLink(value: string | undefined | null): string {
  const trimmed = clampStr(value, FIELD_LIMITS.PAYMENT_LINK_MAX);
  if (!trimmed) return '';
  return trimmed.startsWith('https://') ? trimmed : '';
}

function sanitizeRoutineExercises(exercises: RoutineExercise[] | undefined): RoutineExercise[] {
  const list = Array.isArray(exercises) ? exercises.slice(0, FIELD_LIMITS.ROUTINE_EXERCISES_MAX) : [];
  return list
    .map((ex, idx) => {
      const rawMedia = clampStr(ex.mediaUrl, FIELD_LIMITS.EXERCISE_MEDIA_URL_MAX);
      const mediaUrl = rawMedia.startsWith('https://') ? rawMedia : '';
      return {
        id: clampStr(ex.id || `ex_${idx + 1}`, FIELD_LIMITS.EXERCISE_ID_MAX) || `ex_${idx + 1}`,
        dayLabel: clampStr(ex.dayLabel || 'Día 1', FIELD_LIMITS.EXERCISE_DAY_MAX) || 'Día 1',
        name: clampStr(ex.name, FIELD_LIMITS.EXERCISE_NAME_MAX),
        sets: clampInt(ex.sets ?? 3, 1, 30),
        reps: clampStr(ex.reps || '10-12', FIELD_LIMITS.EXERCISE_REPS_MAX) || '10-12',
        restSeconds: clampInt(ex.restSeconds ?? 60, 0, 600),
        notes: clampStr(ex.notes, FIELD_LIMITS.EXERCISE_NOTES_MAX),
        mediaUrl,
      };
    })
    .filter((ex) => ex.name.length > 0);
}

export interface PortalSyncContext {
  gymName: string;
  logoUrl?: string;
  currencySymbol: string;
  paymentBank?: string;
  paymentHolder?: string;
  paymentAlias?: string;
  paymentCbu?: string;
  paymentLink?: string;
  paymentWhatsapp?: string;
  paymentInstructions?: string;
  billingAdjust?: BillingAdjustSettings;
  plans: Plan[];
  routines: Routine[];
}

function attachPortalSummaryWrite(
  batch: WriteBatch,
  uid: string,
  portalKey: string,
  member: {
    fullName: string;
    planId: string;
    planName: string;
    status: MemberStatus;
    membershipExpiresAt: string;
    balance: number;
    totalCharged: number;
    totalPaid: number;
    totalVisits: number;
    lastVisitDate: string;
    routineId?: string;
  },
  ctx?: PortalSyncContext,
) {
  if (!portalKey || !FIELD_PATTERNS.ID.test(portalKey)) return;

  const matchedPlan = ctx?.plans.find((p) => p.id === member.planId);
  const matchedRoutine = member.routineId
    ? ctx?.routines.find((r) => r.id === member.routineId)
    : undefined;
  const portalRef = doc(db, 'portalByDni', portalKey);
  batch.set(portalRef, {
    ownerId: uid,
    gymName: clampStr(ctx?.gymName || 'Forja Gym', FIELD_LIMITS.GYM_NAME_MAX) || 'Forja Gym',
    logoUrl: sanitizeLogoUrl(ctx?.logoUrl),
    memberName: clampStr(member.fullName, FIELD_LIMITS.MEMBER_NAME_MAX) || 'Socio',
    planName: clampStr(member.planName || matchedPlan?.name || 'Sin plan', FIELD_LIMITS.PLAN_NAME_MAX),
    planIncludes: clampStr(
      matchedPlan?.description || 'Acceso al gimnasio según condiciones vigentes.',
      FIELD_LIMITS.PLAN_DESC_MAX,
    ),
    sessionsPerWeek: clampInt(matchedPlan?.sessionsPerWeek ?? 7, 0, 7),
    durationDays: clampInt(matchedPlan?.durationDays ?? 30, 0, FIELD_LIMITS.MAX_PLAN_DAYS),
    planPrice: clampNum(matchedPlan?.price ?? 0, 0, 10000000),
    status: member.status,
    membershipExpiresAt: safeDateKey(member.membershipExpiresAt, ''),
    balance: clampNum(member.balance, -FIELD_LIMITS.MAX_AMOUNT, FIELD_LIMITS.MAX_AMOUNT),
    totalCharged: clampNum(member.totalCharged, 0, FIELD_LIMITS.MAX_AMOUNT),
    totalPaid: clampNum(member.totalPaid, 0, FIELD_LIMITS.MAX_AMOUNT),
    totalVisits: clampInt(member.totalVisits, 0, 100000),
    lastVisitDate: safeDateKey(member.lastVisitDate, ''),
    currencySymbol: clampStr(ctx?.currencySymbol || '$', FIELD_LIMITS.CURRENCY_MAX) || '$',
    paymentBank: clampStr(ctx?.paymentBank, FIELD_LIMITS.PAYMENT_BANK_MAX),
    paymentHolder: clampStr(ctx?.paymentHolder, FIELD_LIMITS.PAYMENT_HOLDER_MAX),
    paymentAlias: clampStr(ctx?.paymentAlias, FIELD_LIMITS.PAYMENT_ALIAS_MAX),
    paymentCbu: clampStr(ctx?.paymentCbu, FIELD_LIMITS.PAYMENT_CBU_MAX),
    paymentLink: sanitizePaymentLink(ctx?.paymentLink),
    paymentWhatsapp: clampStr(ctx?.paymentWhatsapp, FIELD_LIMITS.PAYMENT_WHATSAPP_MAX),
    paymentInstructions: clampStr(ctx?.paymentInstructions, FIELD_LIMITS.PAYMENT_INSTRUCTIONS_MAX),
    ...(ctx?.billingAdjust ? toBillingAdjustFields(ctx.billingAdjust) : {}),
    routineTitle: clampStr(matchedRoutine?.title || '', FIELD_LIMITS.ROUTINE_TITLE_MAX),
    routineGoal: clampStr(matchedRoutine?.goal || '', FIELD_LIMITS.ROUTINE_GOAL_MAX),
    routineLevel: (matchedRoutine?.level || '') as '' | RoutineLevel,
    routineDaysPerWeek: clampInt(matchedRoutine?.daysPerWeek ?? 0, 0, 7),
    routineNotes: clampStr(matchedRoutine?.notes || '', FIELD_LIMITS.ROUTINE_NOTES_MAX),
    routineExercises: matchedRoutine ? sanitizeRoutineExercises(matchedRoutine.exercises) : [],
    updatedAt: serverTimestamp(),
  });
}

async function safeDeletePortalDoc(batch: WriteBatch, docKey: string): Promise<void> {
  if (!docKey || !FIELD_PATTERNS.ID.test(docKey)) return;
  const ref = doc(db, 'portalByDni', docKey);
  const snap = await getDoc(ref);
  if (snap.exists()) {
    batch.delete(ref);
  }
}

export async function ensureGymProfile(user: User): Promise<GymProfile> {
  const gymPath = `gyms/${user.uid}`;
  const gymRef = doc(db, 'gyms', user.uid);
  try {
    const snap = await getDoc(gymRef);
    if (snap.exists()) {
      const data = snap.data();
      const normalized: GymProfile = {
        id: snap.id,
        ownerId: data.ownerId,
        gymName: data.gymName,
        ownerName: data.ownerName,
        ownerEmail: data.ownerEmail,
        currencySymbol: data.currencySymbol,
        paymentBank: typeof data.paymentBank === 'string' ? data.paymentBank : '',
        paymentHolder: typeof data.paymentHolder === 'string' ? data.paymentHolder : '',
        paymentAlias: typeof data.paymentAlias === 'string' ? data.paymentAlias : '',
        paymentCbu: typeof data.paymentCbu === 'string' ? data.paymentCbu : '',
        paymentLink: typeof data.paymentLink === 'string' ? data.paymentLink : '',
        paymentWhatsapp: typeof data.paymentWhatsapp === 'string' ? data.paymentWhatsapp : '',
        paymentInstructions: typeof data.paymentInstructions === 'string' ? data.paymentInstructions : '',
        logoUrl: sanitizeLogoUrl(typeof data.logoUrl === 'string' ? data.logoUrl : ''),
        ...toBillingAdjustFields(getBillingAdjustSettings(data)),
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      };
      return normalized;
    }

    const payload = {
      ownerId: user.uid,
      gymName: 'Forja Gym',
      ownerName: clampStr(user.displayName || 'Administrador', FIELD_LIMITS.OWNER_NAME_MAX) || 'Administrador',
      ownerEmail: clampStr(user.email || 'admin@forjagym.app', FIELD_LIMITS.OWNER_EMAIL_MAX) || 'admin@forjagym.app',
      currencySymbol: '$',
      paymentBank: '',
      paymentHolder: '',
      paymentAlias: '',
      paymentCbu: '',
      paymentLink: '',
      paymentWhatsapp: '',
      paymentInstructions: '',
      logoUrl: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(gymRef, payload);
    return {
      id: user.uid,
      ...payload,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, gymPath);
  }
}

export interface GymSettingsUpdateInput {
  gymName: string;
  ownerName: string;
  currencySymbol: string;
  paymentBank: string;
  paymentHolder: string;
  paymentAlias: string;
  paymentCbu: string;
  paymentLink: string;
  paymentWhatsapp: string;
  paymentInstructions: string;
  logoUrl?: string;
  billingAdjust?: BillingAdjustSettings;
}

export async function updateGymSettings(
  uid: string,
  updates: GymSettingsUpdateInput,
  ownerEmail: string,
  members: Member[] = [],
  plans: Plan[] = [],
  routines: Routine[] = [],
): Promise<void> {
  const gymPath = `gyms/${uid}`;
  try {
    const cleanGymName = clampStr(updates.gymName, FIELD_LIMITS.GYM_NAME_MAX) || 'Mi Gimnasio';
    const cleanCurrency = clampStr(updates.currencySymbol, FIELD_LIMITS.CURRENCY_MAX) || '$';
    const cleanBank = clampStr(updates.paymentBank, FIELD_LIMITS.PAYMENT_BANK_MAX);
    const cleanHolder = clampStr(updates.paymentHolder, FIELD_LIMITS.PAYMENT_HOLDER_MAX);
    const cleanAlias = clampStr(updates.paymentAlias, FIELD_LIMITS.PAYMENT_ALIAS_MAX);
    const cleanCbu = clampStr(updates.paymentCbu, FIELD_LIMITS.PAYMENT_CBU_MAX);
    const cleanLink = sanitizePaymentLink(updates.paymentLink);
    const cleanWhatsapp = clampStr(updates.paymentWhatsapp, FIELD_LIMITS.PAYMENT_WHATSAPP_MAX);
    const cleanInstructions = clampStr(updates.paymentInstructions, FIELD_LIMITS.PAYMENT_INSTRUCTIONS_MAX);
    const cleanLogoUrl = sanitizeLogoUrl(updates.logoUrl);

    const batch = writeBatch(db);
    batch.update(doc(db, 'gyms', uid), {
      gymName: cleanGymName,
      ownerName: clampStr(updates.ownerName, FIELD_LIMITS.OWNER_NAME_MAX) || 'Administrador',
      ownerEmail: clampStr(ownerEmail, FIELD_LIMITS.OWNER_EMAIL_MAX),
      currencySymbol: cleanCurrency,
      paymentBank: cleanBank,
      paymentHolder: cleanHolder,
      paymentAlias: cleanAlias,
      paymentCbu: cleanCbu,
      paymentLink: cleanLink,
      paymentWhatsapp: cleanWhatsapp,
      paymentInstructions: cleanInstructions,
      logoUrl: cleanLogoUrl,
      ...(updates.billingAdjust ? toBillingAdjustFields(updates.billingAdjust) : {}),
      updatedAt: serverTimestamp(),
    });

    const portalCtx: PortalSyncContext = {
      gymName: cleanGymName,
      logoUrl: cleanLogoUrl,
      currencySymbol: cleanCurrency,
      paymentBank: cleanBank,
      paymentHolder: cleanHolder,
      paymentAlias: cleanAlias,
      paymentCbu: cleanCbu,
      paymentLink: cleanLink,
      paymentWhatsapp: cleanWhatsapp,
      paymentInstructions: cleanInstructions,
      billingAdjust: updates.billingAdjust,
      plans,
      routines,
    };

    const portalEntries = await Promise.all(
      members.slice(0, 400).map(async (member) => ({
        member,
        portalKey: await computePortalKey(member.dni, member.portalPin),
      })),
    );

    for (const { member, portalKey } of portalEntries) {
      if (portalKey) {
        attachPortalSummaryWrite(batch, uid, portalKey, member, portalCtx);
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, gymPath);
  }
}

export function subscribePlans(
  uid: string,
  onData: (plans: Plan[]) => void,
  onError: (err: Error) => void,
): () => void {
  const path = `gyms/${uid}/plans`;
  const q = query(
    collection(db, 'gyms', uid, 'plans'),
    where('ownerId', '==', uid),
    limit(100),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: Plan[] = snapshot.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Plan, 'id'>),
        }))
        .sort((a, b) => a.price - b.price);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    },
  );
}

export function subscribeMembers(
  uid: string,
  onData: (members: Member[]) => void,
  onError: (err: Error) => void,
): () => void {
  const path = `gyms/${uid}/members`;
  const q = query(
    collection(db, 'gyms', uid, 'members'),
    where('ownerId', '==', uid),
    limit(500),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: Member[] = snapshot.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Member, 'id'>),
        }))
        .sort((a, b) => a.fullName.localeCompare(b.fullName, 'es'));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    },
  );
}

export function subscribeTransactions(
  uid: string,
  onData: (transactions: Transaction[]) => void,
  onError: (err: Error) => void,
): () => void {
  const path = `gyms/${uid}/transactions`;
  const q = query(
    collection(db, 'gyms', uid, 'transactions'),
    where('ownerId', '==', uid),
    limit(1000),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: Transaction[] = snapshot.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Transaction, 'id'>),
        }))
        .sort((a, b) => {
          const dateCmp = b.dateKey.localeCompare(a.dateKey);
          return dateCmp !== 0 ? dateCmp : b.timeStr.localeCompare(a.timeStr);
        });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    },
  );
}

export function subscribeAttendance(
  uid: string,
  onData: (records: AttendanceRecord[]) => void,
  onError: (err: Error) => void,
): () => void {
  const path = `gyms/${uid}/attendance`;
  const q = query(
    collection(db, 'gyms', uid, 'attendance'),
    where('ownerId', '==', uid),
    limit(1000),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: AttendanceRecord[] = snapshot.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AttendanceRecord, 'id'>),
        }))
        .sort((a, b) => {
          const dateCmp = b.dateKey.localeCompare(a.dateKey);
          return dateCmp !== 0 ? dateCmp : b.timeStr.localeCompare(a.timeStr);
        });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    },
  );
}

export function subscribeGymMessages(
  uid: string,
  onData: (messages: GymMessage[]) => void,
  onError: (err: Error) => void,
): () => void {
  const path = `gyms/${uid}/messages`;
  const q = query(
    collection(db, 'gyms', uid, 'messages'),
    where('ownerId', '==', uid),
    limit(200),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: GymMessage[] = snapshot.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<GymMessage, 'id'>),
        }))
        .sort((a, b) => {
          const dateCmp = b.dateKey.localeCompare(a.dateKey);
          return dateCmp !== 0 ? dateCmp : b.timeStr.localeCompare(a.timeStr);
        });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    },
  );
}

export async function savePlan(
  uid: string,
  input: {
    id?: string;
    name: string;
    price: number;
    durationDays: number;
    sessionsPerWeek: number;
    description: string;
    active: boolean;
  },
  members: Member[] = [],
  portalCtx?: PortalSyncContext,
): Promise<void> {
  const colPath = `gyms/${uid}/plans`;
  try {
    const cleanName = clampStr(input.name, FIELD_LIMITS.PLAN_NAME_MAX);
    if (!cleanName) throw new Error('El nombre del plan es obligatorio.');
    const cleanPrice = clampNum(input.price, 0, 10000000);
    const cleanDuration = clampInt(
      input.durationDays,
      FIELD_LIMITS.MIN_PLAN_DAYS,
      FIELD_LIMITS.MAX_PLAN_DAYS,
    );
    const cleanSessions = clampInt(input.sessionsPerWeek, 1, 7);
    const cleanDesc = clampStr(input.description, FIELD_LIMITS.PLAN_DESC_MAX);
    const cleanActive = Boolean(input.active);

    if (input.id) {
      const batch = writeBatch(db);
      const planRef = doc(db, 'gyms', uid, 'plans', input.id);
      batch.update(planRef, {
        name: cleanName,
        price: cleanPrice,
        durationDays: cleanDuration,
        sessionsPerWeek: cleanSessions,
        description: cleanDesc,
        active: cleanActive,
        updatedAt: serverTimestamp(),
      });

      if (portalCtx) {
        const updatedPlan: Plan = {
          id: input.id,
          ownerId: uid,
          name: cleanName,
          price: cleanPrice,
          durationDays: cleanDuration,
          sessionsPerWeek: cleanSessions,
          description: cleanDesc,
          active: cleanActive,
        };
        const nextCtx: PortalSyncContext = {
          ...portalCtx,
          plans: portalCtx.plans.some((p) => p.id === input.id)
            ? portalCtx.plans.map((p) => (p.id === input.id ? updatedPlan : p))
            : [...portalCtx.plans, updatedPlan],
        };
        const affectedMembers = members.filter((mem) => mem.planId === input.id).slice(0, 200);
        const portalKeys = await Promise.all(
          affectedMembers.map((m) => computePortalKey(m.dni, m.portalPin)),
        );
        affectedMembers.forEach((m, idx) => {
          if (m.planName !== cleanName) {
            batch.update(doc(db, 'gyms', uid, 'members', m.id), {
              planName: cleanName,
              updatedAt: serverTimestamp(),
            });
          }
          attachPortalSummaryWrite(batch, uid, portalKeys[idx], { ...m, planName: cleanName }, nextCtx);
        });
      }

      await batch.commit();
    } else {
      const planRef = doc(collection(db, 'gyms', uid, 'plans'));
      await setDoc(planRef, {
        ownerId: uid,
        name: cleanName,
        price: cleanPrice,
        durationDays: cleanDuration,
        sessionsPerWeek: cleanSessions,
        description: cleanDesc,
        active: cleanActive,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, input.id ? OperationType.UPDATE : OperationType.CREATE, colPath);
  }
}

export async function deletePlan(uid: string, planId: string): Promise<void> {
  const path = `gyms/${uid}/plans/${planId}`;
  try {
    await deleteDoc(doc(db, 'gyms', uid, 'plans', planId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface CreateMemberInput {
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
  initialChargeAmount: number;
  initialPaymentAmount: number;
  initialPaymentMethod: PaymentMethod;
}

export async function createMemberWithInitialLedger(
  uid: string,
  input: CreateMemberInput,
  portalCtx?: PortalSyncContext,
): Promise<string> {
  const membersPath = `gyms/${uid}/members`;
  try {
    const cleanName = clampStr(input.fullName, FIELD_LIMITS.MEMBER_NAME_MAX);
    if (!cleanName) throw new Error('El nombre del socio es obligatorio.');

    const batch = writeBatch(db);
    const memberRef = doc(collection(db, 'gyms', uid, 'members'));
    const chargeAmt = clampNum(input.initialChargeAmount, 0, FIELD_LIMITS.MAX_AMOUNT);
    const paidAmt = clampNum(input.initialPaymentAmount, 0, FIELD_LIMITS.MAX_AMOUNT);
    const initialBalance = clampNum(paidAmt - chargeAmt, -FIELD_LIMITS.MAX_AMOUNT, FIELD_LIMITS.MAX_AMOUNT);
    const cleanDni = clampStr(input.dni, FIELD_LIMITS.DNI_MAX);
    const rawPin = normalizePin(input.portalPin);
    const cleanPin = FIELD_PATTERNS.PIN.test(rawPin) ? rawPin : generateMemberPin();
    const cleanPlanId = clampStr(input.planId, 128);
    const cleanPlanName = clampStr(input.planName, FIELD_LIMITS.PLAN_NAME_MAX);
    const cleanExp = safeDateKey(input.membershipExpiresAt, '');
    const cleanRoutineId = clampStr(input.routineId, 128);
    const cleanRoutineTitle = clampStr(input.routineTitle, FIELD_LIMITS.ROUTINE_TITLE_MAX);
    const portalKey = await computePortalKey(cleanDni, cleanPin);

    batch.set(memberRef, {
      ownerId: uid,
      fullName: cleanName,
      dni: cleanDni,
      portalPin: cleanPin,
      phone: clampStr(input.phone, FIELD_LIMITS.PHONE_MAX),
      email: clampStr(input.email, FIELD_LIMITS.EMAIL_MAX),
      planId: cleanPlanId,
      planName: cleanPlanName,
      status: input.status,
      membershipExpiresAt: cleanExp,
      balance: initialBalance,
      totalCharged: chargeAmt,
      totalPaid: paidAmt,
      totalVisits: 0,
      lastVisitDate: '',
      notes: clampStr(input.notes, FIELD_LIMITS.NOTES_MAX),
      routineId: cleanRoutineId,
      routineTitle: cleanRoutineTitle,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    attachPortalSummaryWrite(
      batch,
      uid,
      portalKey,
      {
        fullName: cleanName,
        planId: cleanPlanId,
        planName: cleanPlanName,
        status: input.status,
        membershipExpiresAt: cleanExp,
        balance: initialBalance,
        totalCharged: chargeAmt,
        totalPaid: paidAmt,
        totalVisits: 0,
        lastVisitDate: '',
        routineId: cleanRoutineId,
      },
      portalCtx,
    );

    const todayKey = getTodayDateKey();
    const timeStr = getCurrentTimeStr();

    if (chargeAmt > 0) {
      const chargeRef = doc(collection(db, 'gyms', uid, 'transactions'));
      batch.set(chargeRef, {
        ownerId: uid,
        type: 'charge',
        memberId: memberRef.id,
        memberName: cleanName,
        amount: chargeAmt,
        paymentMethod: 'account',
        category: clampStr(input.planName || 'Cuota inicial', FIELD_LIMITS.TX_CATEGORY_MAX),
        description: clampStr(
          `Alta de membresía${input.planName ? ` · ${input.planName}` : ''}`,
          FIELD_LIMITS.TX_DESC_MAX,
        ),
        dateKey: todayKey,
        timeStr,
        createdAt: serverTimestamp(),
      });
    }

    if (paidAmt > 0) {
      const payRef = doc(collection(db, 'gyms', uid, 'transactions'));
      batch.set(payRef, {
        ownerId: uid,
        type: 'payment',
        memberId: memberRef.id,
        memberName: cleanName,
        amount: paidAmt,
        paymentMethod: input.initialPaymentMethod === 'account' ? 'cash' : input.initialPaymentMethod,
        category: clampStr(input.planName || 'Pago inicial', FIELD_LIMITS.TX_CATEGORY_MAX),
        description: clampStr('Abono al momento del alta', FIELD_LIMITS.TX_DESC_MAX),
        dateKey: todayKey,
        timeStr,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return memberRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, membersPath);
  }
}

export async function updateMemberProfile(
  uid: string,
  member: Member,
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
  portalCtx?: PortalSyncContext,
): Promise<void> {
  const path = `gyms/${uid}/members/${member.id}`;
  try {
    const cleanName = clampStr(updates.fullName, FIELD_LIMITS.MEMBER_NAME_MAX);
    if (!cleanName) throw new Error('El nombre del socio es obligatorio.');

    const batch = writeBatch(db);
    const cleanDni = clampStr(updates.dni, FIELD_LIMITS.DNI_MAX);
    const incomingPin = normalizePin(updates.portalPin);
    const existingPin = normalizePin(member.portalPin);
    const cleanPin = FIELD_PATTERNS.PIN.test(incomingPin)
      ? incomingPin
      : FIELD_PATTERNS.PIN.test(existingPin)
        ? existingPin
        : generateMemberPin();
    const cleanPlanId = clampStr(updates.planId, 128);
    const cleanPlanName = clampStr(updates.planName, FIELD_LIMITS.PLAN_NAME_MAX);
    const cleanExp = safeDateKey(updates.membershipExpiresAt, '');
    const cleanRoutineId = clampStr(updates.routineId ?? member.routineId ?? '', 128);
    const cleanRoutineTitle = clampStr(
      updates.routineTitle ?? member.routineTitle ?? '',
      FIELD_LIMITS.ROUTINE_TITLE_MAX,
    );

    batch.update(doc(db, 'gyms', uid, 'members', member.id), {
      fullName: cleanName,
      dni: cleanDni,
      portalPin: cleanPin,
      phone: clampStr(updates.phone, FIELD_LIMITS.PHONE_MAX),
      email: clampStr(updates.email, FIELD_LIMITS.EMAIL_MAX),
      planId: cleanPlanId,
      planName: cleanPlanName,
      status: updates.status,
      membershipExpiresAt: cleanExp,
      notes: clampStr(updates.notes, FIELD_LIMITS.NOTES_MAX),
      routineId: cleanRoutineId,
      routineTitle: cleanRoutineTitle,
      updatedAt: serverTimestamp(),
    });

    const oldPortalKey = await computePortalKey(member.dni, member.portalPin);
    const newPortalKey = await computePortalKey(cleanDni, cleanPin);
    const legacyDniKey = normalizeDni(member.dni);

    if (oldPortalKey && oldPortalKey !== newPortalKey) {
      await safeDeletePortalDoc(batch, oldPortalKey);
    }
    if (legacyDniKey && legacyDniKey !== newPortalKey && legacyDniKey !== oldPortalKey) {
      await safeDeletePortalDoc(batch, legacyDniKey);
    }

    attachPortalSummaryWrite(
      batch,
      uid,
      newPortalKey,
      {
        fullName: cleanName,
        planId: cleanPlanId,
        planName: cleanPlanName,
        status: updates.status,
        membershipExpiresAt: cleanExp,
        balance: member.balance,
        totalCharged: member.totalCharged,
        totalPaid: member.totalPaid,
        totalVisits: member.totalVisits,
        lastVisitDate: member.lastVisitDate,
        routineId: cleanRoutineId,
      },
      portalCtx,
    );

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMember(uid: string, member: Member): Promise<void> {
  const path = `gyms/${uid}/members/${member.id}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'gyms', uid, 'members', member.id));
    const portalKey = await computePortalKey(member.dni, member.portalPin);
    const legacyDniKey = normalizeDni(member.dni);
    if (portalKey) {
      await safeDeletePortalDoc(batch, portalKey);
    }
    if (legacyDniKey && legacyDniKey !== portalKey) {
      await safeDeletePortalDoc(batch, legacyDniKey);
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function recordMemberPayment(
  uid: string,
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
  portalCtx?: PortalSyncContext,
): Promise<void> {
  const path = `gyms/${uid}/transactions`;
  try {
    const amount = clampNum(input.amount, 0.01, FIELD_LIMITS.MAX_AMOUNT);
    const batch = writeBatch(db);
    const txRef = doc(collection(db, 'gyms', uid, 'transactions'));
    const memberRef = doc(db, 'gyms', uid, 'members', member.id);
    const portalKey = await computePortalKey(member.dni, member.portalPin);
    const txDateKey = safeDateKey(input.dateKey, getTodayDateKey());

    let baseBalance = member.balance;
    let nextCharged = member.totalCharged;
    const adj = input.adjustment;
    if (adj && adj.amount > 0) {
      const adjAmount = clampNum(Math.round(adj.amount), 1, FIELD_LIMITS.MAX_AMOUNT);
      const adjRef = doc(collection(db, 'gyms', uid, 'transactions'));
      const isDiscount = adj.kind === 'discount';
      batch.set(adjRef, {
        ownerId: uid,
        type: isDiscount ? 'discount' : 'charge',
        memberId: member.id,
        memberName: clampStr(member.fullName, FIELD_LIMITS.MEMBER_NAME_MAX),
        amount: adjAmount,
        paymentMethod: 'account',
        category: isDiscount ? DISCOUNT_CATEGORY : SURCHARGE_CATEGORY,
        description: isDiscount
          ? 'Descuento aplicado por pagar dentro de los primeros días del mes'
          : 'Recargo aplicado por pagar fuera de término',
        dateKey: txDateKey,
        timeStr: safeTimeStr(input.timeStr),
        createdAt: serverTimestamp(),
      });
      if (isDiscount) {
        baseBalance = baseBalance + adjAmount;
        nextCharged = Math.max(0, nextCharged - adjAmount);
      } else {
        baseBalance = baseBalance - adjAmount;
        nextCharged = nextCharged + adjAmount;
      }
    }
    nextCharged = clampNum(nextCharged, 0, FIELD_LIMITS.MAX_AMOUNT);

    const nextBalance = clampNum(baseBalance + amount, -FIELD_LIMITS.MAX_AMOUNT, FIELD_LIMITS.MAX_AMOUNT);
    const nextPaid = clampNum(member.totalPaid + amount, 0, FIELD_LIMITS.MAX_AMOUNT);

    batch.set(txRef, {
      ownerId: uid,
      type: 'payment',
      memberId: member.id,
      memberName: clampStr(member.fullName, FIELD_LIMITS.MEMBER_NAME_MAX),
      amount,
      paymentMethod: input.paymentMethod === 'account' ? 'cash' : input.paymentMethod,
      category: clampStr(input.category || 'Abono de cuota', FIELD_LIMITS.TX_CATEGORY_MAX),
      description: clampStr(input.description || 'Pago registrado en cuenta', FIELD_LIMITS.TX_DESC_MAX),
      dateKey: txDateKey,
      timeStr: safeTimeStr(input.timeStr),
      createdAt: serverTimestamp(),
    });

    batch.update(memberRef, {
      balance: nextBalance,
      totalPaid: nextPaid,
      ...(nextCharged !== member.totalCharged ? { totalCharged: nextCharged } : {}),
      updatedAt: serverTimestamp(),
    });

    attachPortalSummaryWrite(
      batch,
      uid,
      portalKey,
      {
        ...member,
        balance: nextBalance,
        totalPaid: nextPaid,
        totalCharged: nextCharged,
      },
      portalCtx,
    );

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function recordMemberCharge(
  uid: string,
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
  portalCtx?: PortalSyncContext,
): Promise<void> {
  const path = `gyms/${uid}/transactions`;
  try {
    const amount = clampNum(input.amount, 0.01, FIELD_LIMITS.MAX_AMOUNT);
    const batch = writeBatch(db);
    const txRef = doc(collection(db, 'gyms', uid, 'transactions'));
    const memberRef = doc(db, 'gyms', uid, 'members', member.id);

    const nextBalance = clampNum(member.balance - amount, -FIELD_LIMITS.MAX_AMOUNT, FIELD_LIMITS.MAX_AMOUNT);
    const nextCharged = clampNum(member.totalCharged + amount, 0, FIELD_LIMITS.MAX_AMOUNT);
    const nextPlanId = input.newPlanId !== undefined ? clampStr(input.newPlanId, 128) : member.planId;
    const nextPlanName =
      input.newPlanName !== undefined ? clampStr(input.newPlanName, FIELD_LIMITS.PLAN_NAME_MAX) : member.planName;
    const nextExp =
      input.newExpiresAt !== undefined
        ? safeDateKey(input.newExpiresAt, member.membershipExpiresAt)
        : member.membershipExpiresAt;
    const nextStatus: MemberStatus = input.activateMember ? 'active' : member.status;

    batch.set(txRef, {
      ownerId: uid,
      type: 'charge',
      memberId: member.id,
      memberName: clampStr(member.fullName, FIELD_LIMITS.MEMBER_NAME_MAX),
      amount,
      paymentMethod: 'account',
      category: clampStr(input.category || 'Cuota / Cargo', FIELD_LIMITS.TX_CATEGORY_MAX),
      description: clampStr(input.description || 'Cargo a cuenta corriente', FIELD_LIMITS.TX_DESC_MAX),
      dateKey: safeDateKey(input.dateKey, getTodayDateKey()),
      timeStr: getCurrentTimeStr(),
      createdAt: serverTimestamp(),
    });

    const memberUpdate: Record<string, unknown> = {
      balance: nextBalance,
      totalCharged: nextCharged,
      updatedAt: serverTimestamp(),
    };

    if (input.newPlanId !== undefined) memberUpdate.planId = nextPlanId;
    if (input.newPlanName !== undefined) memberUpdate.planName = nextPlanName;
    if (input.newExpiresAt !== undefined) memberUpdate.membershipExpiresAt = nextExp;
    if (input.activateMember) memberUpdate.status = 'active';

    batch.update(memberRef, memberUpdate);

    const portalKey = await computePortalKey(member.dni, member.portalPin);
    attachPortalSummaryWrite(
      batch,
      uid,
      portalKey,
      {
        ...member,
        planId: nextPlanId,
        planName: nextPlanName,
        membershipExpiresAt: nextExp,
        status: nextStatus,
        balance: nextBalance,
        totalCharged: nextCharged,
      },
      portalCtx,
    );

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function recordGymExpense(
  uid: string,
  input: {
    amount: number;
    paymentMethod: PaymentMethod;
    category: string;
    description: string;
    dateKey?: string;
  },
): Promise<void> {
  const path = `gyms/${uid}/transactions`;
  try {
    const amount = clampNum(input.amount, 0.01, FIELD_LIMITS.MAX_AMOUNT);
    const txRef = doc(collection(db, 'gyms', uid, 'transactions'));
    await setDoc(txRef, {
      ownerId: uid,
      type: 'expense',
      memberId: '',
      memberName: 'Gasto Operativo',
      amount,
      paymentMethod: input.paymentMethod === 'account' ? 'cash' : input.paymentMethod,
      category: clampStr(input.category || 'Servicios', FIELD_LIMITS.TX_CATEGORY_MAX),
      description: clampStr(input.description || 'Egreso del gimnasio', FIELD_LIMITS.TX_DESC_MAX),
      dateKey: safeDateKey(input.dateKey, getTodayDateKey()),
      timeStr: getCurrentTimeStr(),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function recordMemberCheckIn(
  uid: string,
  member: Member,
  input?: {
    dateKey?: string;
    timeStr?: string;
    notes?: string;
  },
  portalCtx?: PortalSyncContext,
): Promise<void> {
  const path = `gyms/${uid}/attendance`;
  try {
    const dateKey = safeDateKey(input?.dateKey, getTodayDateKey());
    const timeStr = safeTimeStr(input?.timeStr);
    const batch = writeBatch(db);
    const attRef = doc(collection(db, 'gyms', uid, 'attendance'));
    const memberRef = doc(db, 'gyms', uid, 'members', member.id);

    batch.set(attRef, {
      ownerId: uid,
      memberId: member.id,
      memberName: clampStr(member.fullName, FIELD_LIMITS.MEMBER_NAME_MAX),
      planName: clampStr(member.planName || 'Sin plan', FIELD_LIMITS.PLAN_NAME_MAX),
      entryType: 'member',
      dateKey,
      timeStr,
      balanceAtCheckIn: clampNum(member.balance, -FIELD_LIMITS.MAX_AMOUNT, FIELD_LIMITS.MAX_AMOUNT),
      notes: clampStr(input?.notes || '', FIELD_LIMITS.ATTENDANCE_NOTES_MAX),
      createdAt: serverTimestamp(),
    });

    const latestVisit =
      !member.lastVisitDate || dateKey >= member.lastVisitDate ? dateKey : member.lastVisitDate;
    const nextVisits = clampInt(member.totalVisits + 1, 0, 100000);

    batch.update(memberRef, {
      totalVisits: nextVisits,
      lastVisitDate: latestVisit,
      updatedAt: serverTimestamp(),
    });

    const portalKey = await computePortalKey(member.dni, member.portalPin);
    attachPortalSummaryWrite(
      batch,
      uid,
      portalKey,
      {
        ...member,
        totalVisits: nextVisits,
        lastVisitDate: latestVisit,
      },
      portalCtx,
    );

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function recordDayPassEntry(
  uid: string,
  input: {
    guestName: string;
    amountPaid: number;
    paymentMethod: PaymentMethod;
    dateKey?: string;
    notes?: string;
  },
): Promise<void> {
  const path = `gyms/${uid}/attendance`;
  try {
    const cleanName = clampStr(input.guestName, FIELD_LIMITS.MEMBER_NAME_MAX) || 'Invitado Pase Diario';
    const dateKey = safeDateKey(input.dateKey, getTodayDateKey());
    const timeStr = getCurrentTimeStr();
    const batch = writeBatch(db);

    const attRef = doc(collection(db, 'gyms', uid, 'attendance'));
    batch.set(attRef, {
      ownerId: uid,
      memberId: '',
      memberName: cleanName,
      planName: 'Pase Diario',
      entryType: 'day_pass',
      dateKey,
      timeStr,
      balanceAtCheckIn: 0,
      notes: clampStr(input.notes || '', FIELD_LIMITS.ATTENDANCE_NOTES_MAX),
      createdAt: serverTimestamp(),
    });

    const paid = clampNum(input.amountPaid, 0, FIELD_LIMITS.MAX_AMOUNT);
    if (paid > 0) {
      const txRef = doc(collection(db, 'gyms', uid, 'transactions'));
      batch.set(txRef, {
        ownerId: uid,
        type: 'payment',
        memberId: '',
        memberName: cleanName,
        amount: paid,
        paymentMethod: input.paymentMethod === 'account' ? 'cash' : input.paymentMethod,
        category: 'Pase Diario',
        description: clampStr(`Ingreso por el día · ${cleanName}`, FIELD_LIMITS.TX_DESC_MAX),
        dateKey,
        timeStr,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteAttendanceRecord(
  uid: string,
  record: AttendanceRecord,
  members: Member[],
  portalCtx?: PortalSyncContext,
): Promise<void> {
  const path = `gyms/${uid}/attendance/${record.id}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'gyms', uid, 'attendance', record.id));

    if (record.memberId) {
      const member = members.find((m) => m.id === record.memberId);
      if (member) {
        const nextVisits = clampInt(Math.max(0, member.totalVisits - 1), 0, 100000);
        batch.update(doc(db, 'gyms', uid, 'members', member.id), {
          totalVisits: nextVisits,
          updatedAt: serverTimestamp(),
        });
        const portalKey = await computePortalKey(member.dni, member.portalPin);
        attachPortalSummaryWrite(
          batch,
          uid,
          portalKey,
          { ...member, totalVisits: nextVisits },
          portalCtx,
        );
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteTransactionRecord(
  uid: string,
  tx: Transaction,
  members: Member[],
  portalCtx?: PortalSyncContext,
): Promise<void> {
  const path = `gyms/${uid}/transactions/${tx.id}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'gyms', uid, 'transactions', tx.id));

    if (tx.memberId && tx.type !== 'expense') {
      const member = members.find((m) => m.id === tx.memberId);
      if (member) {
        const portalKey = await computePortalKey(member.dni, member.portalPin);
        if (tx.type === 'payment') {
          const nextBalance = clampNum(member.balance - tx.amount, -FIELD_LIMITS.MAX_AMOUNT, FIELD_LIMITS.MAX_AMOUNT);
          const nextPaid = clampNum(Math.max(0, member.totalPaid - tx.amount), 0, FIELD_LIMITS.MAX_AMOUNT);
          batch.update(doc(db, 'gyms', uid, 'members', member.id), {
            balance: nextBalance,
            totalPaid: nextPaid,
            updatedAt: serverTimestamp(),
          });
          attachPortalSummaryWrite(
            batch,
            uid,
            portalKey,
            { ...member, balance: nextBalance, totalPaid: nextPaid },
            portalCtx,
          );
        } else if (tx.type === 'discount') {
          const nextBalance = clampNum(member.balance - tx.amount, -FIELD_LIMITS.MAX_AMOUNT, FIELD_LIMITS.MAX_AMOUNT);
          const nextCharged = clampNum(member.totalCharged + tx.amount, 0, FIELD_LIMITS.MAX_AMOUNT);
          batch.update(doc(db, 'gyms', uid, 'members', member.id), {
            balance: nextBalance,
            totalCharged: nextCharged,
            updatedAt: serverTimestamp(),
          });
          attachPortalSummaryWrite(
            batch,
            uid,
            portalKey,
            { ...member, balance: nextBalance, totalCharged: nextCharged },
            portalCtx,
          );
        } else if (tx.type === 'charge') {
          const nextBalance = clampNum(member.balance + tx.amount, -FIELD_LIMITS.MAX_AMOUNT, FIELD_LIMITS.MAX_AMOUNT);
          const nextCharged = clampNum(Math.max(0, member.totalCharged - tx.amount), 0, FIELD_LIMITS.MAX_AMOUNT);
          batch.update(doc(db, 'gyms', uid, 'members', member.id), {
            balance: nextBalance,
            totalCharged: nextCharged,
            updatedAt: serverTimestamp(),
          });
          attachPortalSummaryWrite(
            batch,
            uid,
            portalKey,
            { ...member, balance: nextBalance, totalCharged: nextCharged },
            portalCtx,
          );
        }
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function sendGymMessage(
  uid: string,
  input: {
    targetMode: MessageTargetMode;
    targetMember?: Member | null;
    title: string;
    body: string;
    priority: MessagePriority;
  },
  allMembers: Member[],
  portalCtx: PortalSyncContext,
): Promise<number> {
  const path = `gyms/${uid}/messages`;
  try {
    const cleanTitle = clampStr(input.title, FIELD_LIMITS.MSG_TITLE_MAX);
    const cleanBody = clampStr(input.body, FIELD_LIMITS.MSG_BODY_MAX);
    if (!cleanTitle || !cleanBody) {
      throw new Error('Completa el asunto y el mensaje.');
    }

    let recipients: Member[] = [];
    let targetLabel = 'Todos los socios';
    let targetMemberId = '';

    if (input.targetMode === 'single' && input.targetMember) {
      recipients = [input.targetMember];
      targetLabel = input.targetMember.fullName;
      targetMemberId = input.targetMember.id;
    } else if (input.targetMode === 'debtors') {
      recipients = allMembers.filter((m) => m.balance < 0 || m.status === 'expired');
      targetLabel = 'Socios con deuda o cuota vencida';
    } else {
      recipients = allMembers;
      targetLabel = 'Todos los socios';
    }

    const eligibleRecipients = (
      await Promise.all(
        recipients.slice(0, 400).map(async (recipient) => ({
          recipient,
          portalKey: await computePortalKey(recipient.dni, recipient.portalPin),
        })),
      )
    ).filter((entry) => entry.portalKey.length >= 64);

    const dateKey = getTodayDateKey();
    const timeStr = getCurrentTimeStr();
    const msgRef = doc(collection(db, 'gyms', uid, 'messages'));
    const batch = writeBatch(db);

    batch.set(msgRef, {
      ownerId: uid,
      targetMode: input.targetMode,
      targetMemberId,
      targetLabel: clampStr(targetLabel, FIELD_LIMITS.MEMBER_NAME_MAX),
      title: cleanTitle,
      body: cleanBody,
      priority: input.priority,
      recipientCount: eligibleRecipients.length,
      dateKey,
      timeStr,
      createdAt: serverTimestamp(),
    });

    for (const { recipient, portalKey } of eligibleRecipients) {
      attachPortalSummaryWrite(batch, uid, portalKey, recipient, portalCtx);
      const inboxRef = doc(db, 'portalByDni', portalKey, 'messages', msgRef.id);
      batch.set(inboxRef, {
        ownerId: uid,
        targetPortalKey: portalKey,
        senderName: clampStr(portalCtx.gymName || 'Forja Gym', FIELD_LIMITS.GYM_NAME_MAX) || 'Forja Gym',
        title: cleanTitle,
        body: cleanBody,
        priority: input.priority,
        read: false,
        dateKey,
        timeStr,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return eligibleRecipients.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteGymMessage(uid: string, messageId: string): Promise<void> {
  const path = `gyms/${uid}/messages/${messageId}`;
  try {
    await deleteDoc(doc(db, 'gyms', uid, 'messages', messageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function lookupPortalByDniAndPin(
  rawDni: string,
  rawPin: string,
): Promise<{ portalKey: string; summary: PortalSummary } | null> {
  const portalKey = await computePortalKey(rawDni, rawPin);
  if (!portalKey || !FIELD_PATTERNS.ID.test(portalKey)) return null;
  const path = `portalByDni/${portalKey}`;
  try {
    const snap = await getDoc(doc(db, 'portalByDni', portalKey));
    if (!snap.exists()) return null;
    return {
      portalKey,
      summary: snap.data() as PortalSummary,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribePortalSummary(
  portalKey: string,
  onData: (summary: PortalSummary | null) => void,
  onError: (err: Error) => void,
): () => void {
  if (!portalKey || !FIELD_PATTERNS.ID.test(portalKey)) {
    return () => {};
  }
  const path = `portalByDni/${portalKey}`;
  return onSnapshot(
    doc(db, 'portalByDni', portalKey),
    (snap) => {
      onData(snap.exists() ? (snap.data() as PortalSummary) : null);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    },
  );
}

export function subscribePortalMessages(
  portalKey: string,
  onData: (messages: PortalMessage[]) => void,
  onError: (err: Error) => void,
): () => void {
  if (!portalKey || !FIELD_PATTERNS.ID.test(portalKey)) {
    return () => {};
  }
  const path = `portalByDni/${portalKey}/messages`;
  const q = query(
    collection(db, 'portalByDni', portalKey, 'messages'),
    where('targetPortalKey', '==', portalKey),
    limit(100),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: PortalMessage[] = snapshot.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PortalMessage, 'id'>),
        }))
        .sort((a, b) => {
          const dateCmp = b.dateKey.localeCompare(a.dateKey);
          return dateCmp !== 0 ? dateCmp : b.timeStr.localeCompare(a.timeStr);
        });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    },
  );
}

export async function markPortalMessageAsRead(portalKey: string, messageId: string): Promise<void> {
  if (!portalKey || !FIELD_PATTERNS.ID.test(portalKey)) return;
  const path = `portalByDni/${portalKey}/messages/${messageId}`;
  try {
    await updateDoc(doc(db, 'portalByDni', portalKey, 'messages', messageId), {
      read: true,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeRoutines(
  uid: string,
  onData: (routines: Routine[]) => void,
  onError: (err: Error) => void,
): () => void {
  const path = `gyms/${uid}/routines`;
  const q = query(
    collection(db, 'gyms', uid, 'routines'),
    where('ownerId', '==', uid),
    limit(100),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: Routine[] = snapshot.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Routine, 'id'>),
        }))
        .sort((a, b) => a.title.localeCompare(b.title, 'es'));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    },
  );
}

export async function saveRoutine(
  uid: string,
  input: {
    id?: string;
    title: string;
    goal: string;
    level: RoutineLevel;
    daysPerWeek: number;
    notes: string;
    exercises: RoutineExercise[];
  },
  members: Member[],
  portalCtx: PortalSyncContext,
): Promise<string> {
  const path = `gyms/${uid}/routines`;
  try {
    const cleanTitle = clampStr(input.title, FIELD_LIMITS.ROUTINE_TITLE_MAX);
    const cleanExercises = sanitizeRoutineExercises(input.exercises);
    if (!cleanTitle) throw new Error('El título de la rutina es obligatorio.');
    if (cleanExercises.length === 0) throw new Error('Agrega al menos un ejercicio a la rutina.');

    const cleanGoal = clampStr(input.goal, FIELD_LIMITS.ROUTINE_GOAL_MAX);
    const cleanLevel: RoutineLevel = input.level;
    const cleanDays = clampInt(input.daysPerWeek, 1, 7);
    const cleanNotes = clampStr(input.notes, FIELD_LIMITS.ROUTINE_NOTES_MAX);

    const batch = writeBatch(db);
    let routineId = input.id;

    if (routineId) {
      const ref = doc(db, 'gyms', uid, 'routines', routineId);
      batch.update(ref, {
        title: cleanTitle,
        goal: cleanGoal,
        level: cleanLevel,
        daysPerWeek: cleanDays,
        notes: cleanNotes,
        exercises: cleanExercises,
        updatedAt: serverTimestamp(),
      });

      const updatedRoutine: Routine = {
        id: routineId,
        ownerId: uid,
        title: cleanTitle,
        goal: cleanGoal,
        level: cleanLevel,
        daysPerWeek: cleanDays,
        notes: cleanNotes,
        exercises: cleanExercises,
      };

      const nextCtx: PortalSyncContext = {
        ...portalCtx,
        routines: portalCtx.routines.some((r) => r.id === routineId)
          ? portalCtx.routines.map((r) => (r.id === routineId ? updatedRoutine : r))
          : [...portalCtx.routines, updatedRoutine],
      };

      const affectedMembers = members.filter((mem) => mem.routineId === routineId).slice(0, 200);
      const portalKeys = await Promise.all(
        affectedMembers.map((m) => computePortalKey(m.dni, m.portalPin)),
      );
      affectedMembers.forEach((m, idx) => {
        batch.update(doc(db, 'gyms', uid, 'members', m.id), {
          routineId,
          routineTitle: cleanTitle,
          updatedAt: serverTimestamp(),
        });
        attachPortalSummaryWrite(
          batch,
          uid,
          portalKeys[idx],
          { ...m, routineId },
          nextCtx,
        );
      });
    } else {
      const ref = doc(collection(db, 'gyms', uid, 'routines'));
      routineId = ref.id;
      batch.set(ref, {
        ownerId: uid,
        title: cleanTitle,
        goal: cleanGoal,
        level: cleanLevel,
        daysPerWeek: cleanDays,
        notes: cleanNotes,
        exercises: cleanExercises,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return routineId;
  } catch (error) {
    handleFirestoreError(error, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteRoutine(
  uid: string,
  routineId: string,
  members: Member[],
  portalCtx: PortalSyncContext,
): Promise<void> {
  const path = `gyms/${uid}/routines/${routineId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'gyms', uid, 'routines', routineId));

    const nextCtx: PortalSyncContext = {
      ...portalCtx,
      routines: portalCtx.routines.filter((r) => r.id !== routineId),
    };

    const affectedMembers = members.filter((mem) => mem.routineId === routineId).slice(0, 200);
    const portalKeys = await Promise.all(
      affectedMembers.map((m) => computePortalKey(m.dni, m.portalPin)),
    );
    affectedMembers.forEach((m, idx) => {
      batch.update(doc(db, 'gyms', uid, 'members', m.id), {
        routineId: '',
        routineTitle: '',
        updatedAt: serverTimestamp(),
      });
      attachPortalSummaryWrite(batch, uid, portalKeys[idx], { ...m, routineId: '' }, nextCtx);
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function assignRoutineToMembers(
  uid: string,
  routine: Routine | null,
  memberIds: string[],
  allMembers: Member[],
  portalCtx: PortalSyncContext,
): Promise<void> {
  const path = `gyms/${uid}/members`;
  try {
    const batch = writeBatch(db);
    const idSet = new Set(memberIds);
    const nextRoutineId = routine ? routine.id : '';
    const nextRoutineTitle = routine ? clampStr(routine.title, FIELD_LIMITS.ROUTINE_TITLE_MAX) : '';

    const nextCtx: PortalSyncContext = routine
      ? {
          ...portalCtx,
          routines: portalCtx.routines.some((r) => r.id === routine.id)
            ? portalCtx.routines
            : [...portalCtx.routines, routine],
        }
      : portalCtx;

    const affectedMembers = allMembers.filter((mem) => idSet.has(mem.id)).slice(0, 200);
    const portalKeys = await Promise.all(
      affectedMembers.map((m) => computePortalKey(m.dni, m.portalPin)),
    );
    affectedMembers.forEach((m, idx) => {
      batch.update(doc(db, 'gyms', uid, 'members', m.id), {
        routineId: nextRoutineId,
        routineTitle: nextRoutineTitle,
        updatedAt: serverTimestamp(),
      });
      attachPortalSummaryWrite(
        batch,
        uid,
        portalKeys[idx],
        { ...m, routineId: nextRoutineId },
        nextCtx,
      );
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function seedSampleGymData(uid: string, gymName = 'Forja Gym', currencySymbol = '$'): Promise<void> {
  const path = `gyms/${uid}`;
  try {
    const existingPlans = await getDocs(
      query(collection(db, 'gyms', uid, 'plans'), where('ownerId', '==', uid), limit(1)),
    );
    const existingMembers = await getDocs(
      query(collection(db, 'gyms', uid, 'members'), where('ownerId', '==', uid), limit(1)),
    );
    if (!existingPlans.empty || !existingMembers.empty) {
      return;
    }

    const today = getTodayDateKey();
    const yesterday = addDaysToDateKey(today, -1);
    const batch = writeBatch(db);

    const paymentDetails = {
      paymentBank: 'Mercado Pago / Transferencia',
      paymentHolder: gymName,
      paymentAlias: 'forja.gym.cuotas',
      paymentCbu: '0000003100048291045210',
      paymentLink: '',
      paymentWhatsapp: '5491155443322',
      paymentInstructions: 'Al transferir, envía el comprobante por WhatsApp indicando tu nombre y DNI.',
    };

    batch.update(doc(db, 'gyms', uid), {
      ...paymentDetails,
      updatedAt: serverTimestamp(),
    });

    const planFreeRef = doc(collection(db, 'gyms', uid, 'plans'));
    const plan3xRef = doc(collection(db, 'gyms', uid, 'plans'));

    const planFree: Plan = {
      id: planFreeRef.id,
      ownerId: uid,
      name: 'Pase Libre Mensual',
      price: 28000,
      durationDays: 30,
      sessionsPerWeek: 7,
      description: 'Acceso ilimitado a sala de musculación, cardio y clases grupales todos los días.',
      active: true,
    };
    const plan3x: Plan = {
      id: plan3xRef.id,
      ownerId: uid,
      name: '3 Veces por Semana',
      price: 21000,
      durationDays: 30,
      sessionsPerWeek: 3,
      description: 'Entrenamiento de fuerza, funcional o musculación hasta 3 días por semana.',
      active: true,
    };

    batch.set(planFreeRef, {
      ...planFree,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(plan3xRef, {
      ...plan3x,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const routineFullRef = doc(collection(db, 'gyms', uid, 'routines'));
    const routineFull: Routine = {
      id: routineFullRef.id,
      ownerId: uid,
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

    batch.set(routineFullRef, {
      ...routineFull,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const ctx: PortalSyncContext = {
      gymName,
      currencySymbol,
      ...paymentDetails,
      plans: [planFree, plan3x],
      routines: [routineFull],
    };

    const m1Ref = doc(collection(db, 'gyms', uid, 'members'));
    const m2Ref = doc(collection(db, 'gyms', uid, 'members'));
    const m3Ref = doc(collection(db, 'gyms', uid, 'members'));

    const m1Data = {
      ownerId: uid,
      fullName: 'Lucía Fernández',
      dni: '38451209',
      portalPin: generateMemberPin(),
      phone: '11 5432-8910',
      email: 'lucia.f@ejemplo.com',
      planId: planFreeRef.id,
      planName: 'Pase Libre Mensual',
      status: 'active' as MemberStatus,
      membershipExpiresAt: addDaysToDateKey(today, 22),
      balance: 0,
      totalCharged: 28000,
      totalPaid: 28000,
      totalVisits: 1,
      lastVisitDate: today,
      notes: 'Cuota del mes abonada por transferencia.',
      routineId: routineFullRef.id,
      routineTitle: routineFull.title,
    };
    const m2Data = {
      ownerId: uid,
      fullName: 'Martín Gómez',
      dni: '35910442',
      portalPin: generateMemberPin(),
      phone: '11 6120-3344',
      email: 'martin.g@ejemplo.com',
      planId: plan3xRef.id,
      planName: '3 Veces por Semana',
      status: 'active' as MemberStatus,
      membershipExpiresAt: addDaysToDateKey(today, 12),
      balance: -11000,
      totalCharged: 21000,
      totalPaid: 10000,
      totalVisits: 1,
      lastVisitDate: yesterday,
      notes: 'Abonó seña de $10.000, resta saldo.',
      routineId: routineFullRef.id,
      routineTitle: routineFull.title,
    };
    const m3Data = {
      ownerId: uid,
      fullName: 'Sofía Pereyra',
      dni: '40112987',
      portalPin: generateMemberPin(),
      phone: '11 4988-7712',
      email: 'sofia.p@ejemplo.com',
      planId: planFreeRef.id,
      planName: 'Pase Libre Mensual',
      status: 'expired' as MemberStatus,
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

    batch.set(m1Ref, { ...m1Data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    batch.set(m2Ref, { ...m2Data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    batch.set(m3Ref, { ...m3Data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });

    const [k1, k2, k3] = await Promise.all([
      computePortalKey(m1Data.dni, m1Data.portalPin),
      computePortalKey(m2Data.dni, m2Data.portalPin),
      computePortalKey(m3Data.dni, m3Data.portalPin),
    ]);
    attachPortalSummaryWrite(batch, uid, k1, m1Data, ctx);
    attachPortalSummaryWrite(batch, uid, k2, m2Data, ctx);
    attachPortalSummaryWrite(batch, uid, k3, m3Data, ctx);

    const tx1Ref = doc(collection(db, 'gyms', uid, 'transactions'));
    batch.set(tx1Ref, {
      ownerId: uid,
      type: 'payment',
      memberId: m1Ref.id,
      memberName: 'Lucía Fernández',
      amount: 28000,
      paymentMethod: 'transfer',
      category: 'Pase Libre Mensual',
      description: 'Pago completo cuota mensual',
      dateKey: today,
      timeStr: '08:45',
      createdAt: serverTimestamp(),
    });

    const att1Ref = doc(collection(db, 'gyms', uid, 'attendance'));
    batch.set(att1Ref, {
      ownerId: uid,
      memberId: m1Ref.id,
      memberName: 'Lucía Fernández',
      planName: 'Pase Libre Mensual',
      entryType: 'member',
      dateKey: today,
      timeStr: '09:10',
      balanceAtCheckIn: 0,
      notes: 'Entrenamiento matutino',
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function hasCloudGymData(uid: string): Promise<boolean> {
  const path = `gyms/${uid}`;
  try {
    const [plansSnap, membersSnap, routinesSnap] = await Promise.all([
      getDocs(query(collection(db, 'gyms', uid, 'plans'), where('ownerId', '==', uid), limit(1))),
      getDocs(query(collection(db, 'gyms', uid, 'members'), where('ownerId', '==', uid), limit(1))),
      getDocs(query(collection(db, 'gyms', uid, 'routines'), where('ownerId', '==', uid), limit(1))),
    ]);
    return !plansSnap.empty || !membersSnap.empty || !routinesSnap.empty;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

class ChunkedBatchQueue {
  private batch = writeBatch(db);
  private ops = 0;
  private commits: Promise<void>[] = [];

  add(fn: (b: WriteBatch) => void) {
    fn(this.batch);
    this.ops += 1;
    if (this.ops >= 350) {
      const current = this.batch;
      this.commits.push(current.commit());
      this.batch = writeBatch(db);
      this.ops = 0;
    }
  }

  async flush() {
    if (this.ops > 0) {
      this.commits.push(this.batch.commit());
      this.batch = writeBatch(db);
      this.ops = 0;
    }
    if (this.commits.length > 0) {
      await Promise.all(this.commits);
      this.commits = [];
    }
  }
}

export interface MigrationResult {
  plans: number;
  routines: number;
  members: number;
  transactions: number;
  attendance: number;
  messages: number;
}

export async function migrateLocalStateToCloud(
  uid: string,
  ownerEmail: string,
  localState: LocalGymState,
): Promise<MigrationResult> {
  const path = `gyms/${uid}`;
  try {
    const phase1 = new ChunkedBatchQueue();

    const cleanGymName = clampStr(localState.gym.gymName, FIELD_LIMITS.GYM_NAME_MAX) || 'Forja Gym';
    const cleanOwnerName =
      clampStr(localState.gym.ownerName, FIELD_LIMITS.OWNER_NAME_MAX) || 'Administrador';
    const rawEmail = ownerEmail || localState.gym.ownerEmail || 'admin@forjagym.app';
    const cleanOwnerEmail =
      clampStr(rawEmail, FIELD_LIMITS.OWNER_EMAIL_MAX).length >= 3
        ? clampStr(rawEmail, FIELD_LIMITS.OWNER_EMAIL_MAX)
        : 'admin@forjagym.app';
    const cleanCurrency = clampStr(localState.gym.currencySymbol, FIELD_LIMITS.CURRENCY_MAX) || '$';
    const cleanBank = clampStr(localState.gym.paymentBank, FIELD_LIMITS.PAYMENT_BANK_MAX);
    const cleanHolder = clampStr(localState.gym.paymentHolder, FIELD_LIMITS.PAYMENT_HOLDER_MAX);
    const cleanAlias = clampStr(localState.gym.paymentAlias, FIELD_LIMITS.PAYMENT_ALIAS_MAX);
    const cleanCbu = clampStr(localState.gym.paymentCbu, FIELD_LIMITS.PAYMENT_CBU_MAX);
    const cleanLink = sanitizePaymentLink(localState.gym.paymentLink);
    const cleanWhatsapp = clampStr(localState.gym.paymentWhatsapp, FIELD_LIMITS.PAYMENT_WHATSAPP_MAX);
    const cleanInstructions = clampStr(
      localState.gym.paymentInstructions,
      FIELD_LIMITS.PAYMENT_INSTRUCTIONS_MAX,
    );
    const cleanLogoUrl = sanitizeLogoUrl(localState.gym.logoUrl);

    const hasCustomGym = Boolean(
      cleanBank ||
        cleanHolder ||
        cleanAlias ||
        cleanCbu ||
        cleanLink ||
        cleanWhatsapp ||
        cleanInstructions ||
        cleanLogoUrl ||
        (cleanGymName && cleanGymName !== 'Forja Gym'),
    );

    if (hasCustomGym) {
      phase1.add((b) =>
        b.update(doc(db, 'gyms', uid), {
          gymName: cleanGymName,
          ownerName: cleanOwnerName,
          ownerEmail: cleanOwnerEmail,
          currencySymbol: cleanCurrency,
          paymentBank: cleanBank,
          paymentHolder: cleanHolder,
          paymentAlias: cleanAlias,
          paymentCbu: cleanCbu,
          paymentLink: cleanLink,
          paymentWhatsapp: cleanWhatsapp,
          paymentInstructions: cleanInstructions,
          logoUrl: cleanLogoUrl,
          updatedAt: serverTimestamp(),
        }),
      );
    }

    const planIdMap = new Map<string, string>();
    const migratedPlans: Plan[] = [];
    for (const p of localState.plans) {
      const cleanName = clampStr(p.name, FIELD_LIMITS.PLAN_NAME_MAX);
      if (!cleanName) continue;
      const planRef = doc(collection(db, 'gyms', uid, 'plans'));
      const planData: Plan = {
        id: planRef.id,
        ownerId: uid,
        name: cleanName,
        price: clampNum(p.price, 0, 10000000),
        durationDays: clampInt(
          p.durationDays,
          FIELD_LIMITS.MIN_PLAN_DAYS,
          FIELD_LIMITS.MAX_PLAN_DAYS,
        ),
        sessionsPerWeek: clampInt(p.sessionsPerWeek, 1, 7),
        description: clampStr(p.description, FIELD_LIMITS.PLAN_DESC_MAX),
        active: Boolean(p.active),
      };
      planIdMap.set(p.id, planRef.id);
      migratedPlans.push(planData);
      phase1.add((b) =>
        b.set(planRef, {
          ownerId: uid,
          name: planData.name,
          price: planData.price,
          durationDays: planData.durationDays,
          sessionsPerWeek: planData.sessionsPerWeek,
          description: planData.description,
          active: planData.active,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
    }

    const routineIdMap = new Map<string, string>();
    const migratedRoutines: Routine[] = [];
    for (const r of localState.routines) {
      const cleanTitle = clampStr(r.title, FIELD_LIMITS.ROUTINE_TITLE_MAX);
      const cleanExercises = sanitizeRoutineExercises(r.exercises);
      if (!cleanTitle || cleanExercises.length === 0) continue;
      const level: RoutineLevel =
        r.level === 'beginner' || r.level === 'intermediate' || r.level === 'advanced'
          ? r.level
          : 'beginner';
      const ref = doc(collection(db, 'gyms', uid, 'routines'));
      const routineData: Routine = {
        id: ref.id,
        ownerId: uid,
        title: cleanTitle,
        goal: clampStr(r.goal, FIELD_LIMITS.ROUTINE_GOAL_MAX),
        level,
        daysPerWeek: clampInt(r.daysPerWeek, 1, 7),
        notes: clampStr(r.notes, FIELD_LIMITS.ROUTINE_NOTES_MAX),
        exercises: cleanExercises,
      };
      routineIdMap.set(r.id, ref.id);
      migratedRoutines.push(routineData);
      phase1.add((b) =>
        b.set(ref, {
          ownerId: uid,
          title: routineData.title,
          goal: routineData.goal,
          level: routineData.level,
          daysPerWeek: routineData.daysPerWeek,
          notes: routineData.notes,
          exercises: routineData.exercises,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
    }

    const memberIdMap = new Map<string, string>();
    const migratedMembers: Member[] = [];
    for (const m of localState.members) {
      const cleanName = clampStr(m.fullName, FIELD_LIMITS.MEMBER_NAME_MAX);
      if (!cleanName) continue;
      const memberRef = doc(collection(db, 'gyms', uid, 'members'));
      const mappedPlanId = m.planId ? planIdMap.get(m.planId) || '' : '';
      const mappedRoutineId = m.routineId ? routineIdMap.get(m.routineId) || '' : '';
      const mappedRoutine = mappedRoutineId
        ? migratedRoutines.find((rt) => rt.id === mappedRoutineId)
        : undefined;
      const status: MemberStatus =
        m.status === 'active' || m.status === 'paused' || m.status === 'expired'
          ? m.status
          : 'active';

      const rawPin = normalizePin(m.portalPin);
      const cleanPin = FIELD_PATTERNS.PIN.test(rawPin) ? rawPin : generateMemberPin();

      const memberData: Member = {
        id: memberRef.id,
        ownerId: uid,
        fullName: cleanName,
        dni: clampStr(m.dni, FIELD_LIMITS.DNI_MAX),
        portalPin: cleanPin,
        phone: clampStr(m.phone, FIELD_LIMITS.PHONE_MAX),
        email: clampStr(m.email, FIELD_LIMITS.EMAIL_MAX),
        planId: mappedPlanId,
        planName: clampStr(m.planName, FIELD_LIMITS.PLAN_NAME_MAX),
        status,
        membershipExpiresAt: safeDateKey(m.membershipExpiresAt, ''),
        balance: clampNum(m.balance, -FIELD_LIMITS.MAX_AMOUNT, FIELD_LIMITS.MAX_AMOUNT),
        totalCharged: clampNum(m.totalCharged, 0, FIELD_LIMITS.MAX_AMOUNT),
        totalPaid: clampNum(m.totalPaid, 0, FIELD_LIMITS.MAX_AMOUNT),
        totalVisits: clampInt(m.totalVisits, 0, 100000),
        lastVisitDate: safeDateKey(m.lastVisitDate, ''),
        notes: clampStr(m.notes, FIELD_LIMITS.NOTES_MAX),
        routineId: mappedRoutineId,
        routineTitle: mappedRoutine ? mappedRoutine.title : '',
      };

      memberIdMap.set(m.id, memberRef.id);
      migratedMembers.push(memberData);
      phase1.add((b) =>
        b.set(memberRef, {
          ownerId: uid,
          fullName: memberData.fullName,
          dni: memberData.dni,
          portalPin: memberData.portalPin,
          phone: memberData.phone,
          email: memberData.email,
          planId: memberData.planId,
          planName: memberData.planName,
          status: memberData.status,
          membershipExpiresAt: memberData.membershipExpiresAt,
          balance: memberData.balance,
          totalCharged: memberData.totalCharged,
          totalPaid: memberData.totalPaid,
          totalVisits: memberData.totalVisits,
          lastVisitDate: memberData.lastVisitDate,
          notes: memberData.notes,
          routineId: memberData.routineId || '',
          routineTitle: memberData.routineTitle || '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
    }

    // Commit plans, routines, and members first so existsAfter() checks on transactions/attendance succeed.
    await phase1.flush();

    const phase2 = new ChunkedBatchQueue();
    const portalCtx: PortalSyncContext = {
      gymName: cleanGymName,
      logoUrl: cleanLogoUrl,
      currencySymbol: cleanCurrency,
      paymentBank: cleanBank,
      paymentHolder: cleanHolder,
      paymentAlias: cleanAlias,
      paymentCbu: cleanCbu,
      paymentLink: cleanLink,
      paymentWhatsapp: cleanWhatsapp,
      paymentInstructions: cleanInstructions,
      plans: migratedPlans,
      routines: migratedRoutines,
    };

    const dniToPortalKey = new Map<string, string>();
    const portalKeySet = new Set<string>();
    const migratedPortalEntries = await Promise.all(
      migratedMembers.map(async (member) => ({
        member,
        portalKey: await computePortalKey(member.dni, member.portalPin),
      })),
    );
    for (const { member, portalKey } of migratedPortalEntries) {
      if (portalKey) {
        const dniKey = normalizeDni(member.dni);
        if (dniKey) dniToPortalKey.set(dniKey, portalKey);
        portalKeySet.add(portalKey);
        phase2.add((b) => attachPortalSummaryWrite(b, uid, portalKey, member, portalCtx));
      }
    }

    let txCount = 0;
    for (const tx of localState.transactions) {
      const amount = clampNum(tx.amount, 0, FIELD_LIMITS.MAX_AMOUNT);
      if (amount <= 0) continue;
      const mappedMemberId = tx.memberId ? memberIdMap.get(tx.memberId) || '' : '';
      const txType =
        tx.type === 'payment' || tx.type === 'charge' || tx.type === 'expense'
          ? tx.type
          : 'payment';
      const validMethods: PaymentMethod[] = [
        'cash',
        'transfer',
        'debit',
        'credit',
        'qr',
        'account',
      ];
      const paymentMethod: PaymentMethod = validMethods.includes(tx.paymentMethod)
        ? tx.paymentMethod
        : 'cash';
      const txRef = doc(collection(db, 'gyms', uid, 'transactions'));
      txCount += 1;
      phase2.add((b) =>
        b.set(txRef, {
          ownerId: uid,
          type: txType,
          memberId: mappedMemberId,
          memberName: clampStr(tx.memberName, FIELD_LIMITS.MEMBER_NAME_MAX) || 'Movimiento',
          amount,
          paymentMethod,
          category: clampStr(tx.category, FIELD_LIMITS.TX_CATEGORY_MAX) || 'Cuota',
          description: clampStr(tx.description, FIELD_LIMITS.TX_DESC_MAX),
          dateKey: safeDateKey(tx.dateKey, getTodayDateKey()),
          timeStr: safeTimeStr(tx.timeStr),
          createdAt: serverTimestamp(),
        }),
      );
    }

    let attCount = 0;
    for (const att of localState.attendance) {
      const mappedMemberId = att.memberId ? memberIdMap.get(att.memberId) || '' : '';
      const entryType = att.entryType === 'day_pass' ? 'day_pass' : 'member';
      const attRef = doc(collection(db, 'gyms', uid, 'attendance'));
      attCount += 1;
      phase2.add((b) =>
        b.set(attRef, {
          ownerId: uid,
          memberId: mappedMemberId,
          memberName: clampStr(att.memberName, FIELD_LIMITS.MEMBER_NAME_MAX) || 'Socio',
          planName: clampStr(att.planName, FIELD_LIMITS.PLAN_NAME_MAX) || 'Sin plan',
          entryType,
          dateKey: safeDateKey(att.dateKey, getTodayDateKey()),
          timeStr: safeTimeStr(att.timeStr),
          balanceAtCheckIn: clampNum(
            att.balanceAtCheckIn,
            -FIELD_LIMITS.MAX_AMOUNT,
            FIELD_LIMITS.MAX_AMOUNT,
          ),
          notes: clampStr(att.notes, FIELD_LIMITS.ATTENDANCE_NOTES_MAX),
          createdAt: serverTimestamp(),
        }),
      );
    }

    let msgCount = 0;
    for (const msg of localState.messages) {
      const cleanTitle = clampStr(msg.title, FIELD_LIMITS.MSG_TITLE_MAX);
      const cleanBody = clampStr(msg.body, FIELD_LIMITS.MSG_BODY_MAX);
      if (!cleanTitle || !cleanBody) continue;
      const targetMode: MessageTargetMode =
        msg.targetMode === 'single' || msg.targetMode === 'debtors' || msg.targetMode === 'all'
          ? msg.targetMode
          : 'all';
      const priority: MessagePriority =
        msg.priority === 'info' || msg.priority === 'payment_reminder' || msg.priority === 'urgent'
          ? msg.priority
          : 'info';
      const mappedTargetMemberId = msg.targetMemberId
        ? memberIdMap.get(msg.targetMemberId) || ''
        : '';
      const msgRef = doc(collection(db, 'gyms', uid, 'messages'));
      msgCount += 1;
      phase2.add((b) =>
        b.set(msgRef, {
          ownerId: uid,
          targetMode,
          targetMemberId: mappedTargetMemberId,
          targetLabel:
            clampStr(msg.targetLabel, FIELD_LIMITS.MEMBER_NAME_MAX) || 'Todos los socios',
          title: cleanTitle,
          body: cleanBody,
          priority,
          recipientCount: clampInt(msg.recipientCount, 0, 5000),
          dateKey: safeDateKey(msg.dateKey, getTodayDateKey()),
          timeStr: safeTimeStr(msg.timeStr),
          createdAt: serverTimestamp(),
        }),
      );
    }

    await phase2.flush();

    const phase3 = new ChunkedBatchQueue();
    for (const pm of localState.portalMessages) {
      const legacyTargetDni = normalizeDni((pm as { targetDni?: string }).targetDni);
      const rawTargetPortalKey = String(pm.targetPortalKey ?? '').trim();
      const targetPortalKey =
        rawTargetPortalKey && portalKeySet.has(rawTargetPortalKey)
          ? rawTargetPortalKey
          : legacyTargetDni
            ? dniToPortalKey.get(legacyTargetDni) || ''
            : '';
      const cleanTitle = clampStr(pm.title, FIELD_LIMITS.MSG_TITLE_MAX);
      const cleanBody = clampStr(pm.body, FIELD_LIMITS.MSG_BODY_MAX);
      if (
        !targetPortalKey ||
        targetPortalKey.length < 64 ||
        !FIELD_PATTERNS.ID.test(targetPortalKey) ||
        !cleanTitle ||
        !cleanBody
      ) {
        continue;
      }
      const priority: MessagePriority =
        pm.priority === 'info' || pm.priority === 'payment_reminder' || pm.priority === 'urgent'
          ? pm.priority
          : 'info';
      const inboxRef = doc(collection(db, 'portalByDni', targetPortalKey, 'messages'));
      phase3.add((b) =>
        b.set(inboxRef, {
          ownerId: uid,
          targetPortalKey,
          senderName: clampStr(pm.senderName || cleanGymName, FIELD_LIMITS.GYM_NAME_MAX) || cleanGymName,
          title: cleanTitle,
          body: cleanBody,
          priority,
          read: Boolean(pm.read),
          dateKey: safeDateKey(pm.dateKey, getTodayDateKey()),
          timeStr: safeTimeStr(pm.timeStr),
          createdAt: serverTimestamp(),
        }),
      );
    }

    await phase3.flush();

    return {
      plans: migratedPlans.length,
      routines: migratedRoutines.length,
      members: migratedMembers.length,
      transactions: txCount,
      attendance: attCount,
      messages: msgCount,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
