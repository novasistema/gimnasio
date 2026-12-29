import type { GymProfile, Transaction } from '../types/gym';

export type AdjustValueType = 'percent' | 'fixed';
export type AdjustKind = 'discount' | 'surcharge';

export interface BillingAdjustSettings {
  enabled: boolean;
  discountType: AdjustValueType;
  discountValue: number;
  discountLastDay: number;
  surchargeType: AdjustValueType;
  surchargeValue: number;
  surchargeFromDay: number;
}

export const DISCOUNT_CATEGORY = 'Descuento por pronto pago';
export const SURCHARGE_CATEGORY = 'Recargo por pago fuera de término';

export const DEFAULT_BILLING_ADJUST: BillingAdjustSettings = {
  enabled: false,
  discountType: 'percent',
  discountValue: 10,
  discountLastDay: 5,
  surchargeType: 'percent',
  surchargeValue: 10,
  surchargeFromDay: 11,
};

const MAX_FIXED = 10000000;

function num(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

function cleanType(value: unknown): AdjustValueType {
  return value === 'fixed' ? 'fixed' : 'percent';
}

function cleanValue(type: AdjustValueType, value: unknown, fallback: number): number {
  const n = Math.max(0, num(value, fallback));
  return type === 'percent' ? Math.min(100, n) : Math.min(MAX_FIXED, n);
}

/** Normaliza la configuración (valores válidos y días coherentes). */
export function normalizeBillingAdjust(input: Partial<BillingAdjustSettings>): BillingAdjustSettings {
  const discountType = cleanType(input.discountType);
  const surchargeType = cleanType(input.surchargeType);
  const discountLastDay = clampInt(num(input.discountLastDay, DEFAULT_BILLING_ADJUST.discountLastDay), 1, 28);
  let surchargeFromDay = clampInt(num(input.surchargeFromDay, DEFAULT_BILLING_ADJUST.surchargeFromDay), 2, 31);
  if (surchargeFromDay <= discountLastDay) surchargeFromDay = Math.min(31, discountLastDay + 1);
  return {
    enabled: input.enabled === true,
    discountType,
    discountValue: cleanValue(discountType, input.discountValue, DEFAULT_BILLING_ADJUST.discountValue),
    discountLastDay,
    surchargeType,
    surchargeValue: cleanValue(surchargeType, input.surchargeValue, DEFAULT_BILLING_ADJUST.surchargeValue),
    surchargeFromDay,
  };
}

/** Lee la configuración guardada en el perfil del gimnasio (o en el resumen del portal). */
export function getBillingAdjustSettings(
  source?: Partial<Pick<GymProfile,
    'billingAdjustEnabled' | 'earlyDiscountType' | 'earlyDiscountValue' | 'earlyDiscountLastDay' |
    'lateFeeType' | 'lateFeeValue' | 'lateFeeFromDay'>> | null,
): BillingAdjustSettings {
  if (!source) return { ...DEFAULT_BILLING_ADJUST };
  return normalizeBillingAdjust({
    enabled: source.billingAdjustEnabled === true,
    discountType: source.earlyDiscountType,
    discountValue: source.earlyDiscountValue,
    discountLastDay: source.earlyDiscountLastDay,
    surchargeType: source.lateFeeType,
    surchargeValue: source.lateFeeValue,
    surchargeFromDay: source.lateFeeFromDay,
  });
}

/** Campos para guardar en Firestore (perfil del gimnasio y resumen del portal). */
export function toBillingAdjustFields(settings: BillingAdjustSettings) {
  const s = normalizeBillingAdjust(settings);
  return {
    billingAdjustEnabled: s.enabled,
    earlyDiscountType: s.discountType,
    earlyDiscountValue: s.discountValue,
    earlyDiscountLastDay: s.discountLastDay,
    lateFeeType: s.surchargeType,
    lateFeeValue: s.surchargeValue,
    lateFeeFromDay: s.surchargeFromDay,
  };
}

export function computeAdjustAmount(type: AdjustValueType, value: number, base: number): number {
  if (value <= 0) return 0;
  if (type === 'fixed') return Math.round(value);
  if (base <= 0) return 0;
  return Math.round((base * value) / 100);
}

function dayOfDateKey(dateKey: string): number {
  const parts = (dateKey || '').split('-');
  const d = Number(parts[2]);
  return Number.isFinite(d) ? d : 0;
}

export interface SuggestedAdjustment {
  kind: AdjustKind;
  amount: number;
  label: string;
}

/** Devuelve el descuento o recargo que corresponde según el día del pago. */
export function getAdjustmentForDate(
  settings: BillingAdjustSettings,
  planPrice: number,
  dateKey: string,
): SuggestedAdjustment | null {
  if (!settings.enabled) return null;
  const day = dayOfDateKey(dateKey);
  if (!day) return null;
  if (day <= settings.discountLastDay) {
    const amount = Math.min(computeAdjustAmount(settings.discountType, settings.discountValue, planPrice), Math.max(0, planPrice));
    if (amount <= 0) return null;
    return {
      kind: 'discount',
      amount,
      label: `${DISCOUNT_CATEGORY} (hasta el día ${settings.discountLastDay})`,
    };
  }
  if (day >= settings.surchargeFromDay) {
    const amount = computeAdjustAmount(settings.surchargeType, settings.surchargeValue, planPrice);
    if (amount <= 0) return null;
    return {
      kind: 'surcharge',
      amount,
      label: `${SURCHARGE_CATEGORY} (desde el día ${settings.surchargeFromDay})`,
    };
  }
  return null;
}

/** ¿Ya se aplicó este ajuste al socio en el mes del pago? (una sola vez por mes) */
export function hasAdjustmentThisMonth(
  transactions: Transaction[],
  memberId: string,
  dateKey: string,
  kind: AdjustKind,
): boolean {
  const monthPrefix = (dateKey || '').slice(0, 7);
  if (!monthPrefix) return false;
  return transactions.some(
    (t) =>
      t.memberId === memberId &&
      t.dateKey.startsWith(monthPrefix) &&
      (kind === 'discount'
        ? t.type === 'discount'
        : t.type === 'charge' && t.category === SURCHARGE_CATEGORY),
  );
}

export function isSurchargeTransaction(t: Pick<Transaction, 'type' | 'category'>): boolean {
  return t.type === 'charge' && t.category === SURCHARGE_CATEGORY;
}

/** Texto corto para mostrar la regla (ej. "10%" o "$ 2.000"). */
export function describeAdjustValue(type: AdjustValueType, value: number, currencySymbol: string): string {
  if (type === 'percent') return `${value}%`;
  return `${currencySymbol} ${Math.round(value).toLocaleString('es-AR')}`;
}
