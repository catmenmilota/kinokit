import { useCallback, useEffect, useState } from 'react';
import type { LegalAcceptance, LegalConfirmation } from './legal';

export interface AccountLimits {
  storageLimitBytes: number | null;
  projectLimit: number | null;
  invitationLimit: number | null;
}

export interface Account {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'member';
  limits?: AccountLimits;
  disabled?: boolean;
  legalAcceptance?: LegalAcceptance;
}

export interface RegistrationInvitation {
  invitationId: string;
  expiresAt: string;
  createdAt: string;
  usedAt: string | null;
}

export interface CreatedRegistrationInvitation extends Omit<RegistrationInvitation, 'usedAt'> {
  inviteToken: string;
}

async function invitationsRequest<T>(method: 'GET' | 'POST' | 'DELETE', invitationId?: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/auth/invitations${invitationId ? `/${encodeURIComponent(invitationId)}` : ''}`, {
      method, credentials: 'same-origin',
      headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
      body: method === 'POST' ? '{}' : undefined,
    });
  } catch { throw new Error('Не удалось связаться с сервером. Повторите попытку.'); }
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || payload?.message || `Не удалось выполнить запрос (${response.status}).`);
  if (method !== 'DELETE' && !payload) throw new Error('Сервер вернул некорректный ответ.');
  return payload as T;
}

export async function listRegistrationInvitations(): Promise<RegistrationInvitation[]> {
  const response = await invitationsRequest<{ invitations: RegistrationInvitation[] }>('GET');
  if (!Array.isArray(response.invitations)) throw new Error('Сервер вернул некорректный список приглашений.');
  return response.invitations;
}
export function createRegistrationInvitation(): Promise<CreatedRegistrationInvitation> {
  return invitationsRequest<CreatedRegistrationInvitation>('POST');
}
export async function revokeRegistrationInvitation(invitationId: string): Promise<void> {
  await invitationsRequest('DELETE', invitationId);
}

async function accountRequest(path: string, data?: Record<string, unknown>): Promise<Account | null> {
  let response: Response;
  try {
    response = await fetch(`/api/auth/${path}`, {
      method: data === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      headers: data === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
  } catch {
    throw new Error('Не удалось связаться с сервером. Проверьте соединение и повторите попытку.');
  }
  if (response.status === 401 && path === 'me') return null;
  const payload = await response.json().catch(() => null) as { user?: Account | null; error?: string; message?: string } | null;
  if (!response.ok) throw new Error(payload?.error || payload?.message || `Не удалось выполнить запрос (${response.status}).`);
  if (path === 'logout') return null;
  if (!payload || !('user' in payload)) throw new Error('Сервер учётных записей недоступен или вернул некорректный ответ.');
  return payload.user ?? null;
}

export function fetchAccount(): Promise<Account | null> { return accountRequest('me'); }
export function notifyAccountChange() { window.dispatchEvent(new Event('kinokit-account-change')); }
export async function registerAccount(email: string, password: string, name: string, inviteToken: string, confirmation: LegalConfirmation): Promise<Account | null> {
  const result = await accountRequest('register', { email: email.trim(), password, name: name.trim(), inviteToken: inviteToken.trim(), ...confirmation });
  notifyAccountChange(); return result;
}
export async function acceptAccountDocuments(confirmation: LegalConfirmation): Promise<Account | null> {
  const result = await accountRequest('acceptance', { ...confirmation });
  notifyAccountChange(); return result;
}
export async function loginAccount(email: string, password: string): Promise<Account | null> {
  const result = await accountRequest('login', { email: email.trim(), password });
  notifyAccountChange(); return result;
}
export async function logoutAccount(): Promise<void> { await accountRequest('logout', {}); notifyAccountChange(); }

export function useAccount() {
  const [account, setAccount] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  useEffect(() => {
    window.addEventListener('kinokit-account-change', refresh);
    return () => window.removeEventListener('kinokit-account-change', refresh);
  }, [refresh]);
  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    fetchAccount().then(value => { if (active) setAccount(value); })
      .catch(failure => { if (active) setError(failure instanceof Error ? failure.message : String(failure)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [revision]);
  return { account, loading, error, refresh };
}
