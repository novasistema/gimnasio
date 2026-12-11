export const AUTHORIZED_ADMIN_EMAILS = [
  'mauri24serassio@gmail.com',
  'EMAIL_DEL_DUEÑO_DEL_GIMNASIO',
] as const;

export const UNAUTHORIZED_ADMIN_MESSAGE = 'Esta cuenta no tiene acceso al panel';

export function isAuthorizedAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return AUTHORIZED_ADMIN_EMAILS.some((allowed) => allowed.trim().toLowerCase() === normalized);
}
