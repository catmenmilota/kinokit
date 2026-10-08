import type { Account, AccountLimits } from './account';

export interface AdminAccount extends Account {
  limits: AccountLimits;
  usage: { storageBytes: number; projects: number; invitationsIssued: number };
  createdAt: string | null;
  lastLoginAt: string | null;
}
export interface AdminStats {
  memory: { rssBytes: number; heapUsedBytes: number; heapTotalBytes: number; hostTotalBytes: number; hostFreeBytes: number };
  storage: { dataBytes: number; freeBytes: number | null; totalBytes: number | null };
  accounts: { total: number; admins: number; disabled: number };
  projects: { total: number };
  traffic: { requests: number; errors: number; pageViews: number; uniqueVisitors: number; uniqueSessions: number; days: { date: string; requests: number; errors: number; pageViews: number; uniqueVisitors: number; uniqueSessions: number }[] };
  uptimeSeconds: number;
}
async function request<T>(path: string, data?: unknown): Promise<T> {
  let response: Response;
  try { response = await fetch(`/api/admin/${path}`, { method: data === undefined ? 'GET' : 'PATCH', credentials: 'same-origin', headers: data === undefined ? undefined : { 'Content-Type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) }); }
  catch { throw new Error('Не удалось связаться с сервером администрирования.'); }
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || payload?.message || `Ошибка сервера (${response.status}).`);
  if (!payload) throw new Error('Сервер вернул пустой ответ.');
  return payload as T;
}
export function fetchAdminStats() { return request<AdminStats>('stats'); }
export async function fetchAdminAccounts() { return (await request<{ accounts: AdminAccount[] }>('accounts')).accounts; }
export async function updateAdminAccount(id: string, data: { limits: AccountLimits; disabled: boolean; role: Account['role'] }) {
  return request<AdminAccount>(`accounts/${encodeURIComponent(id)}`, data);
}
export function formatBytes(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'Недоступно';
  const units = ['Б', 'КиБ', 'МиБ', 'ГиБ', 'ТиБ']; let size = value; let unit = 0;
  while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit++; }
  return `${size.toLocaleString('ru-RU', { maximumFractionDigits: unit ? 1 : 0 })} ${units[unit]}`;
}
