import { useEffect, useState, type FormEvent } from 'react';
import { notifyAccountChange, type Account } from './account';
import { fetchAdminAccounts, fetchAdminStats, formatBytes, updateAdminAccount, type AdminAccount, type AdminStats } from './admin';
import './admin.css';

function AccountEditor({ account, currentId, onSaved }: { account: AdminAccount; currentId: string; onSaved: () => void }) {
  const [storage, setStorage] = useState(account.limits.storageLimitBytes === null ? '' : String(account.limits.storageLimitBytes / 1048576));
  const [projects, setProjects] = useState(account.limits.projectLimit === null ? '' : String(account.limits.projectLimit));
  const [invitations, setInvitations] = useState(account.limits.invitationLimit === null ? '' : String(account.limits.invitationLimit));
  const [role, setRole] = useState<Account['role']>(account.role);
  const [disabled, setDisabled] = useState(Boolean(account.disabled));
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const self = account.id === currentId;
  useEffect(() => {
    setStorage(account.limits.storageLimitBytes === null ? '' : String(account.limits.storageLimitBytes / 1048576));
    setProjects(account.limits.projectLimit === null ? '' : String(account.limits.projectLimit));
    setInvitations(account.limits.invitationLimit === null ? '' : String(account.limits.invitationLimit));
    setRole(account.role); setDisabled(Boolean(account.disabled));
  }, [account]);
  async function save(event: FormEvent) {
    event.preventDefault(); if (busy) return; setBusy(true); setError('');
    try {
      const limit = (text: string, scale = 1) => { if (!text.trim()) return null; const value = Number(text) * scale; if (!Number.isSafeInteger(value) || value < 0) throw new Error('Лимиты должны быть неотрицательными числами; пустое поле означает отсутствие лимита.'); return value; };
      await updateAdminAccount(account.id, { limits: { storageLimitBytes: limit(storage, 1048576), projectLimit: limit(projects), invitationLimit: limit(invitations) }, disabled, role });
      onSaved(); notifyAccountChange();
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { setBusy(false); }
  }
  return <form className="admin-account" onSubmit={save}>
    <div className="admin-account-title"><div><strong>{account.name || account.email}{self ? ' · вы' : ''}</strong><small>{account.email}</small></div><span>{account.disabled ? 'Заблокирован' : account.role === 'admin' ? 'Администратор' : 'Пользователь'}</span></div>
    <p className="admin-account-usage">Проекты: {account.usage.projects} · Данные: {formatBytes(account.usage.storageBytes)} · Приглашений выдано: {account.usage.invitationsIssued}</p>
    <p className="admin-note">Создан: {account.createdAt ? new Date(account.createdAt).toLocaleString('ru-RU') : 'Нет данных'} · Последний вход: {account.lastLoginAt ? new Date(account.lastLoginAt).toLocaleString('ru-RU') : 'Пока не входил'}</p>
    <div className="admin-fields">
      <label>Хранение, МиБ<input type="number" min="0" step="any" placeholder="Без ограничений" value={storage} onChange={event => setStorage(event.target.value)} disabled={busy}/></label>
      <label>Количество проектов<input type="number" min="0" step="1" placeholder="Без ограничений" value={projects} onChange={event => setProjects(event.target.value)} disabled={busy}/></label>
      <label>Приглашений за всё время<input type="number" min="0" step="1" placeholder="Без ограничений" value={invitations} onChange={event => setInvitations(event.target.value)} disabled={busy}/></label>
      <label>Роль<select value={role} disabled={busy || self} onChange={event => setRole(event.target.value as Account['role'])}><option value="member">Пользователь</option><option value="admin">Администратор</option></select></label>
    </div>
    <p className="admin-note">Пустой лимит — без ограничений; 0 — запрет. Отзыв или использование приглашений не возвращает квоту. Лимит хранения касается серверных проектов владельца.</p>
    <div className="admin-account-actions"><label className="admin-check"><input type="checkbox" checked={disabled} onChange={event => setDisabled(event.target.checked)} disabled={busy || self}/>Заблокировать вход</label><button className="gold-button" disabled={busy} type="submit">{busy ? 'Сохраняем…' : 'Сохранить изменения'}</button></div>
    {self && <small className="admin-note">Собственную роль и блокировку нельзя изменить здесь.</small>}
    {error && <p className="admin-error" role="alert">{error}</p>}
  </form>;
}

export default function AdminPanel({ currentId }: { currentId: string }) {
  const [stats, setStats] = useState<AdminStats | null>(null); const [accounts, setAccounts] = useState<AdminAccount[]>([]);
  const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [revision, setRevision] = useState(0);
  const [updated, setUpdated] = useState('');
  useEffect(() => {
    let active = true; setLoading(true); setError('');
    Promise.allSettled([fetchAdminStats(), fetchAdminAccounts()]).then(results => {
      if (!active) return; const failures: string[] = [];
      if (results[0].status === 'fulfilled') setStats(results[0].value); else failures.push(String(results[0].reason?.message || results[0].reason));
      if (results[1].status === 'fulfilled') setAccounts(results[1].value); else failures.push(String(results[1].reason?.message || results[1].reason));
      setError(failures.join(' ')); setUpdated(new Date().toLocaleTimeString('ru-RU')); setLoading(false);
    }); return () => { active = false; };
  }, [revision]);
  return <section className="admin-panel" aria-label="Администрирование сервера">
    <div className="admin-heading"><h3>Сервер и пользователи</h3><button type="button" className="outline-button" disabled={loading} onClick={() => setRevision(value => value + 1)}>Обновить данные</button></div>
    {loading && <p role="status">Загружаем статистику…</p>}{error && <p className="admin-error" role="alert">{error}</p>}
    {stats && <>
      <div className="admin-metrics">
        <article><span>Данные KinoKIT</span><strong>{formatBytes(stats.storage.dataBytes)}</strong><small>Свободно на диске: {formatBytes(stats.storage.freeBytes)} из {formatBytes(stats.storage.totalBytes)}</small></article>
        <article><span>Память процесса</span><strong>{formatBytes(stats.memory.rssBytes)}</strong><small>JS: {formatBytes(stats.memory.heapUsedBytes)} из {formatBytes(stats.memory.heapTotalBytes)}</small></article>
        <article><span>Память среды сервера</span><strong>{formatBytes(stats.memory.hostTotalBytes - stats.memory.hostFreeBytes)}</strong><small>Всего: {formatBytes(stats.memory.hostTotalBytes)} · Свободно: {formatBytes(stats.memory.hostFreeBytes)}</small></article>
        <article><span>Пользователи / проекты</span><strong>{stats.accounts.total} / {stats.projects.total}</strong><small>Администраторов: {stats.accounts.admins} · Заблокировано: {stats.accounts.disabled}</small></article>
        <article><span>Посещения за всё время учёта</span><strong>{stats.traffic.pageViews.toLocaleString('ru-RU')}</strong><small>Посетителей сегодня (UTC): {stats.traffic.uniqueVisitors.toLocaleString('ru-RU')} · Авторизованных сессий: {stats.traffic.uniqueSessions.toLocaleString('ru-RU')}</small></article>
        <article><span>Запросы / ошибки</span><strong>{stats.traffic.requests.toLocaleString('ru-RU')} / {stats.traffic.errors.toLocaleString('ru-RU')}</strong><small>Работает {Math.floor(stats.uptimeSeconds / 3600)} ч {Math.floor(stats.uptimeSeconds % 3600 / 60)} мин · Обновлено {updated}</small></article>
      </div>
      <p className="admin-note">Посещения учитываются при открытии интерфейса с момента установки этого обновления. Уникальные посетители — браузеры, а не подтверждённые люди. Дни считаются по UTC. Память и свободный диск относятся к среде, где работает сервер; в Docker это может отличаться от лимитов контейнера.</p>
      <details className="admin-traffic"><summary>Посещения по дням · последние 90 дней</summary><div className="admin-table-scroll"><table><thead><tr><th>Дата (UTC)</th><th>Открытия</th><th>Посетители</th><th>Запросы</th><th>Ошибки</th></tr></thead><tbody>{stats.traffic.days.map(day => <tr key={day.date}><td>{day.date}</td><td>{day.pageViews}</td><td>{day.uniqueVisitors}</td><td>{day.requests}</td><td>{day.errors}</td></tr>)}</tbody></table></div>{!stats.traffic.days.length && <p className="admin-note">Пока нет данных.</p>}</details>
    </>}
    <h4>Аккаунты и лимиты</h4>
    {accounts.map(account => <AccountEditor key={account.id} account={account} currentId={currentId} onSaved={() => setRevision(value => value + 1)}/>)}
  </section>;
}
