import { useEffect, useRef, useState } from 'react';
import { useAccount } from './account';
import type { Access } from './sharing';
import './guest-identity.css';
import { useMobileDialog } from './mobileLayout';
import { isCurrentLegalAcceptance, LEGAL_VERSIONS } from './legal';

function storedName() {
  try { return localStorage.getItem('kinokit.presence-name') || ''; } catch { return ''; }
}

function guestHasCurrentDocuments(roomId?: string): boolean {
  if (!roomId) return false;
  try {
    const stored = JSON.parse(localStorage.getItem(`kinokit.guest-documents:${roomId}`) || 'null');
    return stored?.termsVersion === LEGAL_VERSIONS.terms && stored?.privacyVersion === LEGAL_VERSIONS.privacy
      && typeof stored?.confirmedAt === 'string';
  } catch { return false; }
}

export function useGuestIdentity(access?: Access) {
  const { account, loading } = useAccount();
  const [name, setName] = useState(storedName);
  const [confirmedRoom, setConfirmedRoom] = useState<string>();
  const prompt = Boolean(access && !loading && !account
    && confirmedRoom !== access.roomId && !guestHasCurrentDocuments(access.roomId));
  const confirm = (value: string) => {
    const next = value.trim().slice(0, 80) || 'Гость';
    setName(next); setConfirmedRoom(access?.roomId);
    try {
      localStorage.setItem('kinokit.presence-name', next);
      // This is a local acknowledgement, not a server receipt. Never store the link token.
      if (access?.roomId) localStorage.setItem(`kinokit.guest-documents:${access.roomId}`, JSON.stringify({
        termsVersion: LEGAL_VERSIONS.terms, privacyVersion: LEGAL_VERSIONS.privacy, confirmedAt: new Date().toISOString(),
      }));
    } catch { /* Confirmation and name still work for this session. */ }
  };
  useEffect(() => { setConfirmedRoom(undefined); }, [access?.roomId]);
  const legalNeedsReview = Boolean(account && !isCurrentLegalAcceptance(account.legalAcceptance));
  return { prompt, confirm, legalNeedsReview, accountId: account?.id, name: account?.name || account?.email || name || 'Гость', access: loading || prompt ? undefined : access };
}

export default function GuestIdentity({ onConfirm }: { onConfirm: (name: string) => void }) {
  const [name, setName] = useState(storedName);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAcknowledged, setPrivacyAcknowledged] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const ready = termsAccepted && privacyAcknowledged;
  const leave = () => { window.location.assign('/#app'); };
  useMobileDialog(true, panel, leave);
  const checkboxStyle = { width: 18, height: 18, minHeight: 18, margin: '5px 0 0', flexShrink: 0, accentColor: 'var(--accent-fill)' };
  return <div className="guest-identity-overlay" onClick={event => { if (event.target === event.currentTarget) leave(); }}>
    <section ref={panel} role="dialog" aria-modal="true" aria-labelledby="guest-identity-title" className="guest-identity-card" style={{ maxHeight: 'calc(100dvh - 40px)', overflowY: 'auto', boxSizing: 'border-box' }}>
      <h2 id="guest-identity-title">Добро пожаловать в КИНОКИТ</h2>
      <p>Как вас представить? Имя будет видно другим участникам общего проекта. Аккаунт для доступа по ссылке не требуется.</p>
      <form onSubmit={event => { event.preventDefault(); if (ready) onConfirm(name); }}>
        <label>Ваше имя<input autoFocus maxLength={80} value={name} onChange={event => setName(event.target.value)} placeholder="Например, Алексей" /></label>
        <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, lineHeight: 1.6 }}>
          <input style={checkboxStyle} type="checkbox" required checked={termsAccepted} onChange={event => setTermsAccepted(event.target.checked)}/>
          <span>Принимаю <a href="/legal/terms.html" target="_blank" rel="noopener noreferrer">условия использования</a>.</span>
        </label>
        <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, lineHeight: 1.6 }}>
          <input style={checkboxStyle} type="checkbox" required checked={privacyAcknowledged} onChange={event => setPrivacyAcknowledged(event.target.checked)}/>
          <span>Ознакомился с <a href="/legal/privacy.html" target="_blank" rel="noopener noreferrer">политикой конфиденциальности</a>.</span>
        </label>
        <small style={{ color: 'var(--text-muted)', lineHeight: 1.6 }}>Редакция {LEGAL_VERSIONS.terms}. Подтверждение гостя сохраняется в этом браузере для этого проекта. Это не согласие на рекламу или необязательную аналитику.</small>
        <button className="gold-button" type="submit" disabled={!ready}>Войти в проект</button>
        <button type="button" className="outline-button" disabled={!ready} onClick={() => { if (ready) onConfirm('Гость'); }}>Продолжить как гость</button>
        <button type="button" className="outline-button" onClick={leave}>Вернуться на главную</button>
      </form>
    </section>
  </div>;
}
