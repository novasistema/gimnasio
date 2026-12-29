export const FIELD_LIMITS = {
  GYM_NAME_MAX: 100,
  OWNER_NAME_MAX: 100,
  OWNER_EMAIL_MAX: 150,
  CURRENCY_MAX: 5,
  PAYMENT_BANK_MAX: 80,
  PAYMENT_HOLDER_MAX: 100,
  PAYMENT_ALIAS_MAX: 80,
  PAYMENT_CBU_MAX: 40,
  PAYMENT_LINK_MAX: 240,
  PAYMENT_WHATSAPP_MAX: 40,
  PAYMENT_INSTRUCTIONS_MAX: 300,
  LOGO_URL_MAX: 80000,
  PLAN_NAME_MAX: 80,
  PLAN_DESC_MAX: 300,
  MEMBER_NAME_MAX: 120,
  DNI_MAX: 30,
  PIN_LENGTH: 4,
  PHONE_MAX: 40,
  EMAIL_MAX: 120,
  NOTES_MAX: 500,
  ROUTINE_TITLE_MAX: 100,
  ROUTINE_GOAL_MAX: 100,
  ROUTINE_NOTES_MAX: 500,
  ROUTINE_EXERCISES_MAX: 25,
  EXERCISE_ID_MAX: 40,
  EXERCISE_DAY_MAX: 40,
  EXERCISE_NAME_MAX: 100,
  EXERCISE_REPS_MAX: 30,
  EXERCISE_NOTES_MAX: 200,
  EXERCISE_MEDIA_URL_MAX: 300,
  TX_CATEGORY_MAX: 60,
  TX_DESC_MAX: 240,
  ATTENDANCE_NOTES_MAX: 200,
  MSG_TITLE_MAX: 100,
  MSG_BODY_MAX: 600,
  MAX_AMOUNT: 100000000,
  MIN_PLAN_DAYS: 1,
  MAX_PLAN_DAYS: 3650,
} as const;

export const FIELD_PATTERNS = {
  ID: /^[a-zA-Z0-9_-]+$/,
  PIN: /^[0-9]{4}$/,
  DATE_KEY: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
  TIME_STR: /^[0-9]{2}:[0-9]{2}$/,
} as const;

export type MemberStatus = 'active' | 'paused' | 'expired';
export type TransactionType = 'payment' | 'charge' | 'expense' | 'discount';
export type PaymentMethod = 'cash' | 'transfer' | 'debit' | 'credit' | 'qr' | 'account';
export type AttendanceEntryType = 'member' | 'day_pass';
export type MessageTargetMode = 'single' | 'debtors' | 'all';
export type MessagePriority = 'info' | 'payment_reminder' | 'urgent';
export type RoutineLevel = 'beginner' | 'intermediate' | 'advanced';

export interface GymProfile {
  id: string;
  ownerId: string;
  gymName: string;
  ownerName: string;
  ownerEmail: string;
  currencySymbol: string;
  paymentBank?: string;
  paymentHolder?: string;
  paymentAlias?: string;
  paymentCbu?: string;
  paymentLink?: string;
  paymentWhatsapp?: string;
  paymentInstructions?: string;
  logoUrl?: string;
  billingAdjustEnabled?: boolean;
  earlyDiscountType?: 'percent' | 'fixed';
  earlyDiscountValue?: number;
  earlyDiscountLastDay?: number;
  lateFeeType?: 'percent' | 'fixed';
  lateFeeValue?: number;
  lateFeeFromDay?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Plan {
  id: string;
  ownerId: string;
  name: string;
  price: number;
  durationDays: number;
  sessionsPerWeek: number;
  description: string;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RoutineExercise {
  id: string;
  dayLabel: string;
  name: string;
  sets: number;
  reps: string;
  restSeconds: number;
  notes: string;
  mediaUrl?: string;
}

export interface Routine {
  id: string;
  ownerId: string;
  title: string;
  goal: string;
  level: RoutineLevel;
  daysPerWeek: number;
  notes: string;
  exercises: RoutineExercise[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Member {
  id: string;
  ownerId: string;
  fullName: string;
  dni: string;
  portalPin?: string;
  phone: string;
  email: string;
  planId: string;
  planName: string;
  status: MemberStatus;
  membershipExpiresAt: string;
  balance: number;
  totalCharged: number;
  totalPaid: number;
  totalVisits: number;
  lastVisitDate: string;
  notes: string;
  routineId?: string;
  routineTitle?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Transaction {
  id: string;
  ownerId: string;
  type: TransactionType;
  memberId: string;
  memberName: string;
  amount: number;
  paymentMethod: PaymentMethod;
  category: string;
  description: string;
  dateKey: string;
  timeStr: string;
  createdAt?: unknown;
}

export interface AttendanceRecord {
  id: string;
  ownerId: string;
  memberId: string;
  memberName: string;
  planName: string;
  entryType: AttendanceEntryType;
  dateKey: string;
  timeStr: string;
  balanceAtCheckIn: number;
  notes: string;
  createdAt?: unknown;
}

export interface GymMessage {
  id: string;
  ownerId: string;
  targetMode: MessageTargetMode;
  targetMemberId: string;
  targetLabel: string;
  title: string;
  body: string;
  priority: MessagePriority;
  recipientCount: number;
  dateKey: string;
  timeStr: string;
  createdAt?: unknown;
}

export interface PortalSummary {
  ownerId: string;
  gymName: string;
  logoUrl?: string;
  memberName: string;
  planName: string;
  planIncludes: string;
  sessionsPerWeek: number;
  durationDays: number;
  planPrice: number;
  status: MemberStatus;
  membershipExpiresAt: string;
  balance: number;
  totalCharged: number;
  totalPaid: number;
  totalVisits: number;
  lastVisitDate: string;
  currencySymbol: string;
  paymentBank?: string;
  paymentHolder?: string;
  paymentAlias?: string;
  paymentCbu?: string;
  paymentLink?: string;
  paymentWhatsapp?: string;
  paymentInstructions?: string;
  billingAdjustEnabled?: boolean;
  earlyDiscountType?: 'percent' | 'fixed';
  earlyDiscountValue?: number;
  earlyDiscountLastDay?: number;
  lateFeeType?: 'percent' | 'fixed';
  lateFeeValue?: number;
  lateFeeFromDay?: number;
  routineTitle?: string;
  routineGoal?: string;
  routineLevel?: '' | RoutineLevel;
  routineDaysPerWeek?: number;
  routineNotes?: string;
  routineExercises?: RoutineExercise[];
  updatedAt?: unknown;
}

export interface PortalMessage {
  id: string;
  ownerId: string;
  targetPortalKey: string;
  senderName: string;
  title: string;
  body: string;
  priority: MessagePriority;
  read: boolean;
  dateKey: string;
  timeStr: string;
  createdAt?: unknown;
}

export type ActiveTab =
  | 'dashboard'
  | 'members'
  | 'routines'
  | 'attendance'
  | 'finance'
  | 'messages'
  | 'plans';
