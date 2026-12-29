import type {
  MemberStatus,
  MessagePriority,
  PaymentMethod,
  RoutineLevel,
  TransactionType,
} from '../types/gym';

export function normalizeDni(dni: string | undefined | null): string {
  return String(dni ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '');
}

export function normalizePin(pin: string | undefined | null): string {
  return String(pin ?? '')
    .replace(/\D/g, '')
    .slice(0, 4);
}

export function generateMemberPin(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return String(num);
}

export async function computePortalKey(
  rawDni: string | undefined | null,
  rawPin: string | undefined | null,
): Promise<string> {
  const cleanDni = normalizeDni(rawDni);
  const cleanPin = normalizePin(rawPin);
  if (!cleanDni || !/^[0-9]{4}$/.test(cleanPin)) {
    return '';
  }
  const payload = new TextEncoder().encode(`forja_portal_v1:${cleanDni}:${cleanPin}`);
  const hashBuffer = await crypto.subtle.digest('SHA-256', payload);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function normalizeWhatsappDigits(phone: string | undefined | null): string {
  return String(phone ?? '').replace(/\D/g, '');
}

export function getRoutineLevelLabel(level: RoutineLevel | '' | undefined): string {
  switch (level) {
    case 'beginner':
      return 'Inicial / Principiante';
    case 'intermediate':
      return 'Intermedio';
    case 'advanced':
      return 'Avanzado';
    default:
      return 'General';
  }
}

export function sanitizeHttpsUrl(url: string | undefined | null, maxLen = 300): string {
  const trimmed = String(url ?? '').trim().slice(0, maxLen);
  if (!trimmed) return '';
  return trimmed.startsWith('https://') ? trimmed : '';
}

const DATA_IMAGE_REGEX = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;

export function sanitizeLogoUrl(url: string | undefined | null): string {
  const trimmed = String(url ?? '').trim();
  if (!trimmed || trimmed.length > 80000) return '';
  if (trimmed.startsWith('https://') && trimmed.length <= 500) {
    return trimmed;
  }
  if (DATA_IMAGE_REGEX.test(trimmed)) {
    return trimmed;
  }
  return '';
}

export async function compressLogoFileToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecciona un archivo de imagen válido (PNG, JPG, WebP o SVG).');
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error('La imagen supera los 8 MB. Elige un archivo más liviano.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
      el.src = objectUrl;
    });

    const maxDim = 160;
    const srcW = img.naturalWidth || img.width || maxDim;
    const srcH = img.naturalHeight || img.height || maxDim;
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('No se pudo procesar la imagen en este navegador.');
    }
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    let dataUrl = canvas.toDataURL('image/webp', 0.86);
    if (!DATA_IMAGE_REGEX.test(dataUrl) || dataUrl.length > 70000) {
      dataUrl = canvas.toDataURL('image/png');
    }
    if (!DATA_IMAGE_REGEX.test(dataUrl) || dataUrl.length > 70000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    }
    if (!DATA_IMAGE_REGEX.test(dataUrl) || dataUrl.length > 78000) {
      throw new Error('El logo sigue siendo demasiado pesado incluso comprimido. Prueba otra imagen más simple.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function extractYouTubeVideoId(url: string | undefined | null): string | null {
  const safe = sanitizeHttpsUrl(url, 300);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    let candidate = '';
    if (host === 'youtu.be') {
      candidate = parsed.pathname.split('/').filter(Boolean)[0] || '';
    } else if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      if (parsed.pathname === '/watch') {
        candidate = parsed.searchParams.get('v') || '';
      } else if (parsed.pathname.startsWith('/shorts/')) {
        candidate = parsed.pathname.split('/')[2] || '';
      } else if (parsed.pathname.startsWith('/embed/')) {
        candidate = parsed.pathname.split('/')[2] || '';
      } else if (parsed.pathname.startsWith('/live/')) {
        candidate = parsed.pathname.split('/')[2] || '';
      }
    }
    return /^[a-zA-Z0-9_-]{11}$/.test(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

export function getExerciseMediaType(url: string | undefined | null): 'youtube' | 'image' | 'none' {
  const safe = sanitizeHttpsUrl(url, 300);
  if (!safe) return 'none';
  return extractYouTubeVideoId(safe) ? 'youtube' : 'image';
}

export function getMessagePriorityLabel(priority: MessagePriority): string {
  switch (priority) {
    case 'urgent':
      return 'Aviso urgente';
    case 'payment_reminder':
      return 'Recordatorio de pago';
    case 'info':
    default:
      return 'Aviso del gimnasio';
  }
}

export function getTodayDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getCurrentTimeStr(date: Date = new Date()): string {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  const base = dateKey ? new Date(`${dateKey}T12:00:00`) : new Date();
  if (Number.isNaN(base.getTime())) {
    const now = new Date();
    now.setDate(now.getDate() + days);
    return getTodayDateKey(now);
  }
  base.setDate(base.getDate() + days);
  return getTodayDateKey(base);
}

export function getRecentDateKeys(daysCount: number, endDate: Date = new Date()): string[] {
  const keys: string[] = [];
  for (let i = daysCount - 1; i >= 0; i--) {
    const d = new Date(endDate);
    d.setDate(d.getDate() - i);
    keys.push(getTodayDateKey(d));
  }
  return keys;
}

export function formatShortDate(dateKey: string): string {
  if (!dateKey) return '—';
  const parts = dateKey.split('-');
  if (parts.length !== 3) return dateKey;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatDayMonth(dateKey: string): string {
  if (!dateKey) return '';
  const parts = dateKey.split('-');
  if (parts.length !== 3) return dateKey;
  return `${parts[2]}/${parts[1]}`;
}

export function formatWeekdayShort(dateKey: string): string {
  const d = new Date(`${dateKey}T12:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('es-AR', { weekday: 'short' }).replace('.', '');
}

export function formatCurrency(amount: number, symbol = '$'): string {
  const absVal = Math.abs(amount);
  const formatted = new Intl.NumberFormat('es-AR', {
    minimumFractionDigits: absVal % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(absVal);
  if (amount < 0) return `-${symbol} ${formatted}`;
  return `${symbol} ${formatted}`;
}

export function getPaymentMethodLabel(method: PaymentMethod): string {
  switch (method) {
    case 'cash':
      return 'Efectivo';
    case 'transfer':
      return 'Transferencia';
    case 'debit':
      return 'Débito';
    case 'credit':
      return 'Crédito';
    case 'qr':
      return 'QR / Billetera';
    case 'account':
      return 'Cuenta Corriente';
    default:
      return method;
  }
}

export function getMemberStatusLabel(status: MemberStatus): string {
  switch (status) {
    case 'active':
      return 'Activo';
    case 'paused':
      return 'Pausado';
    case 'expired':
      return 'Vencido';
    default:
      return status;
  }
}

export function getTransactionTypeLabel(type: TransactionType): string {
  switch (type) {
    case 'payment':
      return 'Pago recibido';
    case 'charge':
      return 'Cargo / Cuota';
    case 'expense':
      return 'Gasto del gimnasio';
    case 'discount':
      return 'Descuento pronto pago';
    default:
      return type;
  }
}

export function isDateExpired(dateKey: string, todayKey: string = getTodayDateKey()): boolean {
  if (!dateKey) return false;
  return dateKey < todayKey;
}

export function exportToCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escapeCell = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvContent =
    '\uFEFF' +
    [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
