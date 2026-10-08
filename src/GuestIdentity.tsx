import { useEffect, useRef, useState } from 'react';
import { useAccount } from './account';
import type { Access } from './sharing';
import './guest-identity.css';
import { useMobileDialog } from './mobileLayout';

export function useGuestIdentity(access?: Access) {
  const { account, loading } = useAccount();
  const [name, setName] = useState(() => { try { return localStorage.getItem('kinokit.presence-name') || ''; } catch { return ''; } });
  const [confirmed, setConfirmed] = useState(false);
  const prompt = Boolean(access && !loading && !account && !name && !confirmed);
  const confirm = (value: string) => {
    const next = value.trim().slice(0, 80) || 'Гость';
    setName(next); setConfirmed(true);
    try { localStorage.setItem('kinokit.presence-name', next); } catch { /* Session name still works. */ }
  };
  useEffect(() => { setConfirmed(false); }, [access?.roomId]);
  return { prompt, confirm, accountId: account?.id, name: account?.name || account?.email || name || 'Гость', access: loading || prompt ? undefined : access };
}

export default function GuestIdentity({ onConfirm }: { onConfirm: (name: string) => void }) {
  const [name, setName] = useState('');
  const panel = useRef<HTMLElement>(null);
  useMobileDialog(true, panel, () => onConfirm('Гость'));
  return <div className="guest-identity-overlay"><section ref={panel} role="dialog" aria-modal="true" aria-labelledby="guest-identity-title" className="guest-identity-card"><h2 id="guest-identity-title">Как вас представить?</h2><p>Имя будет видно другим участникам общего проекта. Аккаунт для доступа по ссылке не требуется.</p><form onSubmit={event => { event.preventDefault(); onConfirm(name); }}><label>Ваше имя<input autoFocus maxLength={80} value={name} onChange={event => setName(event.target.value)} placeholder="Например, Алексей" /></label><button className="gold-button" type="submit">Войти в проект</button><button type="button" onClick={() => onConfirm('Гость')}>Продолжить как гость</button></form></section></div>;
}
