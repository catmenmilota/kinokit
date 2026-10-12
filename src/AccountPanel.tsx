import { useEffect, useId, useState, type CSSProperties, type FormEvent } from 'react';
import { acceptAccountDocuments, createRegistrationInvitation, listRegistrationInvitations, loginAccount, logoutAccount, registerAccount, revokeRegistrationInvitation, useAccount, type RegistrationInvitation } from './account';
import AdminPanel from './AdminPanel';
import { isCurrentLegalAcceptance, LEGAL_VERSIONS } from './legal';

const fieldStyle: CSSProperties = {
  width: '100%', padding: '12px 14px', borderRadius: 12, fontSize: 16, minHeight: 44, boxSizing: 'border-box',
  border: '1px solid var(--border-color)', background: 'var(--surface-input)', color: 'var(--text-primary)',
};

function invitationFromHash(): string {
  const match = window.location.hash.match(/^#register\/(.+)$/);
  if (!match) return '';
  try { return decodeURIComponent(match[1]).trim(); }
  catch { return ''; }
}

export default function AccountPanel({ onChange }: { onChange?: () => void }) {
  const { account: user, loading, error: accountError, refresh } = useAccount();
  const [busy, setBusy] = useState(false);
  const [inviteToken, setInviteToken] = useState(invitationFromHash);
  const [mode, setMode] = useState<'login' | 'register'>(() => invitationFromHash() ? 'register' : 'login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAcknowledged, setPrivacyAcknowledged] = useState(false);
  const [invitations, setInvitations] = useState<RegistrationInvitation[]>([]);
  const [invitationLinks, setInvitationLinks] = useState<Record<string, string>>({});
  const [invitationsLoading, setInvitationsLoading] = useState(false);
  const [invitationBusy, setInvitationBusy] = useState(false);
  const [invitationError, setInvitationError] = useState('');
  const id = useId();
  const canInvite = Boolean(user && ((!user.limits && user.role === 'admin') || user.limits?.invitationLimit === null || (user.limits?.invitationLimit ?? 0) > 0));
  const confirmation = { termsAccepted, privacyAcknowledged, termsVersion: LEGAL_VERSIONS.terms, privacyVersion: LEGAL_VERSIONS.privacy };
  useEffect(() => { setTermsAccepted(false); setPrivacyAcknowledged(false); }, [user?.id, mode]);

  function documentCheckboxes() {
    return <fieldset style={{ border: '1px solid var(--border-subtle)', borderRadius: 12, padding: 14, display: 'grid', gap: 12, minWidth: 0 }}>
      <legend style={{ padding: '0 6px' }}>Документы сервиса · редакция {LEGAL_VERSIONS.terms}</legend>
      <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', lineHeight: 1.6 }}>
        <input type="checkbox" checked={termsAccepted} onChange={event => setTermsAccepted(event.target.checked)} required disabled={busy} style={{ marginTop: 6, flexShrink: 0, accentColor: 'var(--accent-fill)' }}/>
        <span>Принимаю <a href="/legal/terms.html" target="_blank" rel="noopener noreferrer">условия использования</a>.</span>
      </label>
      <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', lineHeight: 1.6 }}>
        <input type="checkbox" checked={privacyAcknowledged} onChange={event => setPrivacyAcknowledged(event.target.checked)} required disabled={busy} style={{ marginTop: 6, flexShrink: 0, accentColor: 'var(--accent-fill)' }}/>
        <span>Ознакомился с <a href="/legal/privacy.html" target="_blank" rel="noopener noreferrer">политикой конфиденциальности</a>.</span>
      </label>
      <small style={{ color: 'var(--text-muted)', lineHeight: 1.6 }}>Ознакомление с политикой фиксируется отдельно от принятия условий. Это не согласие на рекламные рассылки или необязательную аналитику.</small>
    </fieldset>;
  }

  async function confirmDocuments(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!termsAccepted || !privacyAcknowledged) { setError('Подтвердите оба пункта после ознакомления с документами.'); return; }
    setBusy(true); setError('');
    try {
      const account = await acceptAccountDocuments(confirmation);
      if (!account) throw new Error('Сервер не подтвердил сохранение. Повторите попытку.');
      refresh(); onChange?.();
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    let active = true;
    setInvitations([]); setInvitationLinks({}); setInvitationError('');
    if (!user) { setInvitationsLoading(false); return; }
    setInvitationsLoading(true);
    listRegistrationInvitations().then(items => { if (active) setInvitations(items); })
      .catch(failure => { if (active) setInvitationError(failure instanceof Error ? failure.message : String(failure)); })
      .finally(() => { if (active) setInvitationsLoading(false); });
    return () => { active = false; };
  }, [user?.id, user?.role, canInvite]);

  async function createInvitation() {
    if (invitationBusy) return;
    setInvitationBusy(true); setInvitationError('');
    try {
      const invitation = await createRegistrationInvitation();
      const url = new URL(window.location.href);
      url.search = ''; url.hash = `register/${encodeURIComponent(invitation.inviteToken)}`;
      setInvitationLinks(previous => ({ ...previous, [invitation.invitationId]: url.toString() }));
      setInvitations(previous => [{ invitationId: invitation.invitationId, createdAt: invitation.createdAt, expiresAt: invitation.expiresAt, usedAt: null }, ...previous]);
    } catch (failure) { setInvitationError(failure instanceof Error ? failure.message : String(failure)); }
    finally { setInvitationBusy(false); }
  }

  async function revokeInvitation(invitationId: string) {
    if (invitationBusy) return;
    setInvitationBusy(true); setInvitationError('');
    try {
      await revokeRegistrationInvitation(invitationId);
      setInvitations(previous => previous.filter(item => item.invitationId !== invitationId));
      setInvitationLinks(previous => { const next = { ...previous }; delete next[invitationId]; return next; });
    } catch (failure) { setInvitationError(failure instanceof Error ? failure.message : String(failure)); }
    finally { setInvitationBusy(false); }
  }

  async function refreshInvitations() {
    setInvitationsLoading(true); setInvitationError('');
    try { setInvitations(await listRegistrationInvitations()); }
    catch (failure) { setInvitationError(failure instanceof Error ? failure.message : String(failure)); }
    finally { setInvitationsLoading(false); }
  }

  useEffect(() => {
    function receiveInvitation() {
      const token = invitationFromHash();
      if (token) { setInviteToken(token); setMode('register'); setError(''); }
    }
    window.addEventListener('hashchange', receiveInvitation);
    return () => window.removeEventListener('hashchange', receiveInvitation);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (mode === 'register' && !inviteToken.trim()) { setError('Введите ключ приглашения для создания аккаунта.'); return; }
    if (mode === 'register' && (!termsAccepted || !privacyAcknowledged)) { setError('Примите условия использования и подтвердите ознакомление с политикой конфиденциальности.'); return; }
    setBusy(true); setError('');
    try {
      const account = mode === 'register'
        ? await registerAccount(email, password, name, inviteToken, confirmation)
        : await loginAccount(email, password);
      if (!account) throw new Error('Сервер не подтвердил вход. Повторите попытку.');
      refresh(); setPassword(''); setInviteToken(''); onChange?.();
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { setBusy(false); }
  }

  async function signOut() {
    setBusy(true); setError('');
    try { await logoutAccount(); refresh(); setPassword(''); onChange?.(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { setBusy(false); }
  }

  return <section aria-label="Учётная запись" style={{ maxWidth: user?.role === 'admin' ? 1000 : 520, width: '100%', boxSizing: 'border-box', padding: 'clamp(12px, 3vw, 24px)', margin: '0 auto', color: 'var(--text-primary)' }}>
    <h2 style={{ margin: '0 0 12px' }}>Учётная запись</h2>
    <p style={{ color: 'var(--text-muted)', lineHeight: 1.6 }}>Войдите, чтобы открывать проекты, доступ к которым разрешён вашему аккаунту. Ссылки для анонимного просмотра и редактирования работают без регистрации.</p>
    {loading ? <p role="status">Проверяем вход…</p> : user ? <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ background: 'var(--surface-panel)', border: '1px solid var(--border-subtle)', borderRadius: 16, padding: 20 }}>
        <strong style={{ display: 'block', overflowWrap: 'anywhere' }}>{user.name || user.email}</strong>
        <p style={{ color: 'var(--text-muted)', overflowWrap: 'anywhere', marginBottom: 0 }}>{user.email}</p>
        <p style={{ color: 'var(--text-muted)', marginBottom: 0 }}>{user.role === 'admin' ? 'Администратор' : 'Пользователь'}</p>
      </div>
      {!isCurrentLegalAcceptance(user.legalAcceptance) ? <form onSubmit={confirmDocuments} style={{ display: 'grid', gap: 14 }}>
        <h3 style={{ margin: 0 }}>Обновлены документы сервиса</h3>
        <p style={{ color: 'var(--text-muted)', lineHeight: 1.6, margin: 0 }}>Ознакомьтесь с текущей редакцией и подтвердите её здесь. Проекты и введённый текст сохраняются; подтверждение не переключает проект.</p>
        {documentCheckboxes()}
        <button type="submit" className="gold-button" disabled={busy}>{busy ? 'Сохраняем…' : 'Подтвердить документы'}</button>
      </form> : <p style={{ color: 'var(--text-muted)', lineHeight: 1.6, margin: 0 }}>Условия редакции {user.legalAcceptance?.termsVersion} приняты {new Date(user.legalAcceptance!.termsAcceptedAt).toLocaleDateString('ru-RU')}; ознакомление с политикой редакции {user.legalAcceptance?.privacyVersion} подтверждено.</p>}
      {(canInvite || invitations.length > 0 || invitationsLoading) && <section aria-label="Приглашения на регистрацию" style={{ display: 'grid', gap: 14 }}>
        <h3 style={{ margin: '12px 0 0' }}>Приглашения на регистрацию</h3>
        {user.limits && <p style={{ color: 'var(--text-muted)', lineHeight: 1.6, margin: 0 }}>Лимит выданных приглашений за всё время: {user.limits.invitationLimit === null ? 'без ограничений' : user.limits.invitationLimit}. Использованные и отозванные приглашения учитываются в лимите.</p>}
        <p style={{ color: 'var(--text-muted)', lineHeight: 1.6, margin: 0 }}>Создавайте одноразовые приглашения для новых аккаунтов. Скопируйте новую ссылку сразу: после закрытия панели её нельзя получить повторно. Доступ к конкретным проектам задаётся отдельно.</p>
        {canInvite && <button type="button" className="gold-button" disabled={busy || invitationBusy || invitationsLoading} onClick={createInvitation}>{invitationBusy ? 'Подождите…' : 'Создать приглашение'}</button>}
        <button type="button" className="outline-button" disabled={busy || invitationBusy || invitationsLoading} onClick={refreshInvitations}>Обновить список</button>
        {invitationsLoading && <p role="status">Загружаем приглашения…</p>}
        {invitationError && <p role="alert" style={{ color: 'var(--danger)', margin: 0 }}>{invitationError}</p>}
        {!invitationsLoading && !invitations.length && !invitationError && <p style={{ color: 'var(--text-muted)', margin: 0 }}>Приглашений пока нет.</p>}
        {invitations.map(invitation => {
          const expired = new Date(invitation.expiresAt).getTime() <= Date.now();
          const status = invitation.usedAt ? 'Использовано' : expired ? 'Истекло' : 'Действует';
          return <article key={invitation.invitationId} style={{ padding: 16, borderRadius: 14, background: 'var(--surface-panel)', border: '1px solid var(--border-subtle)', display: 'grid', gap: 10 }}>
            <strong>{status}</strong>
            <small style={{ color: 'var(--text-muted)' }}>Создано: {new Date(invitation.createdAt).toLocaleString('ru-RU')}<br/>До: {new Date(invitation.expiresAt).toLocaleString('ru-RU')}</small>
            {invitationLinks[invitation.invitationId] && !invitation.usedAt && !expired && <label style={{ display: 'grid', gap: 8 }}>Ссылка для регистрации<input style={fieldStyle} value={invitationLinks[invitation.invitationId]} readOnly onFocus={event => event.currentTarget.select()} aria-label="Ссылка приглашения: выделите и скопируйте"/></label>}
            <button type="button" className="outline-button" disabled={busy || invitationBusy || invitationsLoading} onClick={() => revokeInvitation(invitation.invitationId)}>{invitation.usedAt || expired ? 'Удалить из списка' : 'Отозвать приглашение'}</button>
          </article>;
        })}
      </section>}
      {user.role === 'admin' && <AdminPanel currentId={user.id}/>}
      <button type="button" className="outline-button" disabled={busy || invitationBusy || invitationsLoading} onClick={signOut}>{busy ? 'Выходим…' : 'Выйти из аккаунта'}</button>
    </div> : <>
      <div aria-label="Способ входа" style={{ display: 'flex', gap: 10, margin: '20px 0', flexWrap: 'wrap' }}>
        <button type="button" className={mode === 'login' ? 'gold-button' : 'outline-button'} aria-pressed={mode === 'login'} disabled={busy} onClick={() => { setMode('login'); setError(''); }}>Войти</button>
        <button type="button" className={mode === 'register' ? 'gold-button' : 'outline-button'} aria-pressed={mode === 'register'} disabled={busy} onClick={() => { setMode('register'); setError(''); }}>У меня есть приглашение</button>
      </div>
      <p style={{ color: 'var(--text-muted)', lineHeight: 1.6 }}>Регистрация только по приглашению. Откройте ссылку от администратора или введите ключ приглашения.</p>
      <form onSubmit={submit} style={{ display: 'grid', gap: 18 }}>
        {mode === 'register' && <label htmlFor={`${id}-invite`} style={{ display: 'grid', gap: 8 }}>Ключ приглашения<input id={`${id}-invite`} style={fieldStyle} value={inviteToken} onChange={event => setInviteToken(event.target.value)} autoComplete="off" spellCheck={false} required maxLength={1024} disabled={busy}/></label>}
        {(mode === 'login' || inviteToken.trim()) && <>
        {mode === 'register' && <label htmlFor={`${id}-name`} style={{ display: 'grid', gap: 8 }}>Имя<input id={`${id}-name`} style={fieldStyle} value={name} onChange={event => setName(event.target.value)} autoComplete="name" required maxLength={120} disabled={busy}/></label>}
        <label htmlFor={`${id}-email`} style={{ display: 'grid', gap: 8 }}>Email (логин)<input id={`${id}-email`} style={fieldStyle} type="email" value={email} onChange={event => setEmail(event.target.value)} autoComplete="email" required maxLength={254} disabled={busy}/></label>
        <label htmlFor={`${id}-password`} style={{ display: 'grid', gap: 8 }}>Пароль<input id={`${id}-password`} style={fieldStyle} type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} required minLength={mode === 'register' ? 8 : undefined} maxLength={1024} disabled={busy}/>{mode === 'register' && <small style={{ color: 'var(--text-muted)' }}>Не менее 8 символов.</small>}</label>
        {mode === 'register' && documentCheckboxes()}
        <button type="submit" className="gold-button" disabled={busy}>{busy ? 'Подождите…' : mode === 'register' ? 'Создать аккаунт' : 'Войти'}</button>
        </>}
      </form>
    </>}
    <p style={{fontSize:12,lineHeight:1.7,color:'var(--text-muted)'}}>Документы сервиса: <a href="/legal/terms.html" target="_blank" rel="noopener noreferrer">условия использования</a> · <a href="/legal/privacy.html" target="_blank" rel="noopener noreferrer">политика конфиденциальности</a>.</p>
    {error && <p role="alert" style={{ color: 'var(--danger)', lineHeight: 1.6, overflowWrap: 'anywhere' }}>{error}</p>}
    {accountError && <p role="alert" style={{ color: 'var(--danger)', lineHeight: 1.6, overflowWrap: 'anywhere' }}>{accountError}</p>}
  </section>;
}
