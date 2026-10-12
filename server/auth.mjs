import { randomBytes, scrypt as scryptCallback, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { secureRequest } from './requestOrigin.mjs';
import { recordLegalAcceptance } from './legal.mjs';

const scrypt = promisify(scryptCallback);
const lifetime = 14 * 24 * 60 * 60 * 1000;
const invitationLifetime = 7 * 24 * 60 * 60 * 1000;
const digest = value => createHash('sha256').update(value).digest('hex');
const publicAccount = ({ id, email, name, role, limits, legalAcceptance }) => ({ id, email, name, role, limits, legalAcceptance });
const publicInvitation = ({ invitationId, createdAt, expiresAt, usedAt }) => ({ invitationId, createdAt, expiresAt, usedAt: usedAt || null });
const problem = (status, message) => Object.assign(new Error(message), { status });
export const normalizeEmail = value => typeof value === 'string' ? value.trim().toLowerCase() : '';

export async function createAuth(directory, saveJson) {
  const bootstrapToken = process.env.KINOKIT_BOOTSTRAP_TOKEN || '';
  if (bootstrapToken && (!/^[A-Za-z0-9_-]{32,256}$/.test(bootstrapToken))) {
    throw new Error('KINOKIT_BOOTSTRAP_TOKEN должен содержать от 32 до 256 символов: буквы, цифры, дефис или подчёркивание.');
  }
  const file = join(directory, 'accounts.json');
  let data;
  try { data = JSON.parse(await readFile(file, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; data = { version: 1, accounts: [], sessions: [] }; }
  data.invitations ||= [];
  // Older prototype stores had no roles: the first account becomes the administrator.
  data.accounts = data.accounts.map((account, index) => {
    const role = account.role === 'admin' ? 'admin' : account.role === undefined && index === 0 ? 'admin' : 'member';
    return { ...account, role, disabled: account.disabled === true,
      limits: { storageLimitBytes: null, projectLimit: null, invitationLimit: role === 'admin' ? null : 0, ...account.limits },
      invitationsIssued: account.invitationsIssued ?? data.invitations.filter(item => item.creatorId === account.id).length };
  });
  // Legacy room-bound invitations remain invalid; delegated invitations are account-bound.
  data.invitations = data.invitations.filter(invitation => !invitation.roomId
    && data.accounts.some(account => account.id === invitation.creatorId));
  let pending = Promise.resolve();
  const attempts = new Map();
  async function serial(action) {
    const next = pending.catch(() => {}).then(action);
    pending = next;
    return next;
  }
  function limit(req) {
    const key = req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    if (attempts.size > 10000) for (const [ip, value] of attempts) if (now - value.start > 60000) attempts.delete(ip);
    const old = attempts.get(key);
    const entry = !old || now - old.start > 60000 ? { start: now, count: 0 } : old;
    entry.count += 1;
    attempts.set(key, entry);
    if (entry.count > 30) throw problem(429, 'Слишком много попыток. Повторите через минуту.');
  }
  function cookieToken(req) {
    const match = /(?:^|;\s*)kinokit_session=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.cookie || '');
    return match?.[1];
  }
  function cookie(req, res, value, age) {
    const secure = secureRequest(req);
    res.setHeader('Set-Cookie', `kinokit_session=${value}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`);
  }
  async function session(req) {
    await pending.catch(() => {});
    const value = cookieToken(req);
    if (!value) return null;
    const found = data.sessions.find(item => item.hash === digest(value) && item.expiresAt > Date.now());
    return found ? data.accounts.find(account => account.id === found.accountId && !account.disabled) || null : null;
  }
  async function persist(next) { await saveJson(file, next); data = next; }
  function registrationInvitation(value) {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{32,256}$/.test(value)) {
      throw problem(403, 'Регистрация доступна только по действующему приглашению.');
    }
    const candidate = digest(value);
    const same = stored => timingSafeEqual(Buffer.from(candidate, 'hex'), Buffer.from(stored, 'hex'));
    if (!data.accounts.length && bootstrapToken && same(digest(bootstrapToken))) return null;
    const invitation = data.invitations.find(item => !item.usedAt && Date.parse(item.expiresAt) > Date.now() && same(item.tokenHash)
      && data.accounts.some(account => account.id === item.creatorId && !account.disabled));
    if (!invitation) throw problem(403, 'Приглашение недействительно, истекло или уже использовано.');
    return invitation;
  }
  async function signIn(req, res, account) {
    const value = randomBytes(32).toString('base64url');
    const old = cookieToken(req);
    await serial(async () => {
      if (!data.accounts.some(item => item.id === account.id && !item.disabled)) throw problem(401, 'Учётная запись отключена.');
      const next = { ...data, sessions: data.sessions.filter(item => item.expiresAt > Date.now() && (!old || item.hash !== digest(old))) };
      next.sessions.push({ hash: digest(value), accountId: account.id, expiresAt: Date.now() + lifetime });
      next.accounts = next.accounts.map(item => item.id === account.id ? { ...item, lastLoginAt: new Date().toISOString() } : item);
      await persist(next);
    });
    cookie(req, res, value, Math.floor(lifetime / 1000));
    return { user: publicAccount(account) };
  }
  return {
    async hideProject(req, roomId) {
      const account = await session(req);
      if (!account) throw problem(401, 'Для изменения списка проектов войдите в аккаунт.');
      await serial(async () => {
        const current = data.accounts.find(item => item.id === account.id && !item.disabled);
        if (!current) throw problem(401, 'Учётная запись отключена.');
        const hiddenProjects = [...new Set([...(current.hiddenProjects || []), roomId])];
        if (hiddenProjects.length > 10000) throw problem(400, 'Достигнут лимит скрытых проектов.');
        await persist({ ...data, accounts: data.accounts.map(item => item.id === current.id ? { ...item, hiddenProjects, availableProjects: (item.availableProjects || []).filter(project => project.roomId !== roomId) } : item) });
      });
    },
    async hiddenProjects(req) { return (await session(req))?.hiddenProjects || []; },
    async availableProjects(req) {
      const account = await session(req);
      return account?.availableProjects || [];
    },
    async rememberProject(req, roomId, linkId) {
      const account = await session(req);
      if (!account) throw problem(401, 'Войдите, чтобы сохранить проект в «Доступные мне».');
      await serial(async () => {
        const current = data.accounts.find(item => item.id === account.id && !item.disabled);
        if (!current) throw problem(401, 'Учётная запись отключена.');
        const existing = current.availableProjects || [];
        if (existing.some(item => item.roomId === roomId && item.linkId === linkId) && !(current.hiddenProjects || []).includes(roomId)) return;
        if (!existing.some(item => item.roomId === roomId) && existing.length >= 10000) throw problem(400, 'Достигнут лимит сохранённых проектов.');
        const availableProjects = [...existing.filter(item => item.roomId !== roomId), { roomId, linkId }];
        await persist({ ...data, accounts: data.accounts.map(item => item.id === current.id ? { ...item, availableProjects, hiddenProjects: (item.hiddenProjects || []).filter(id => id !== roomId) } : item) });
      });
    },
    async requireAdmin(req) {
      const account = await session(req);
      if (!account || account.role !== 'admin') throw problem(403, 'Доступно только администратору.');
      return publicAccount(account);
    },
    async accounts() {
      await pending.catch(() => {});
      return data.accounts.map(account => ({ ...publicAccount(account), disabled: account.disabled,
        createdAt: account.createdAt || null, lastLoginAt: account.lastLoginAt || null,
        invitationsIssued: account.invitationsIssued }));
    },
    async limits(accountId) {
      await pending.catch(() => {});
      const account = data.accounts.find(item => item.id === accountId);
      if (!account) return null;
      if (account.disabled) throw problem(403, 'Учётная запись владельца проекта отключена.');
      return account.limits;
    },
    async updateAccount(req, accountId, input) {
      const administrator = await session(req);
      if (!administrator || administrator.role !== 'admin') throw problem(403, 'Доступно только администратору.');
      return serial(async () => {
        if (!data.accounts.some(item => item.id === administrator.id && item.role === 'admin' && !item.disabled)) throw problem(403, 'Доступно только администратору.');
        const account = data.accounts.find(item => item.id === accountId);
        if (!account) throw problem(404, 'Учётная запись не найдена.');
        if (!input || typeof input !== 'object' || Array.isArray(input)) throw problem(400, 'Некорректные настройки аккаунта.');
        const updated = { ...account, limits: { ...account.limits } };
        if (input.disabled !== undefined) {
          if (typeof input.disabled !== 'boolean') throw problem(400, 'Некорректный статус аккаунта.');
          updated.disabled = input.disabled;
        }
        if (input.role !== undefined) {
          if (!['admin', 'member'].includes(input.role)) throw problem(400, 'Некорректная роль.');
          updated.role = input.role;
        }
        if (input.limits !== undefined) {
          if (!input.limits || typeof input.limits !== 'object' || Array.isArray(input.limits)) throw problem(400, 'Некорректные лимиты.');
          for (const [key, value] of Object.entries(input.limits)) {
            if (!['storageLimitBytes', 'projectLimit', 'invitationLimit'].includes(key)
              || (value !== null && (!Number.isSafeInteger(value) || value < 0))) throw problem(400, 'Лимит должен быть целым неотрицательным числом или null.');
            updated.limits[key] = value;
          }
        }
        if (account.role === 'admin' && (updated.role !== 'admin' || updated.disabled)
          && !data.accounts.some(item => item.id !== accountId && item.role === 'admin' && !item.disabled)) throw problem(409, 'Нельзя отключить или понизить последнего администратора.');
        await persist({ ...data, accounts: data.accounts.map(item => item.id === accountId ? updated : item),
          sessions: updated.disabled ? data.sessions.filter(item => item.accountId !== accountId) : data.sessions });
        return { ...publicAccount(updated), disabled: updated.disabled, createdAt: updated.createdAt || null,
          lastLoginAt: updated.lastLoginAt || null, invitationsIssued: updated.invitationsIssued };
      });
    },
    account: async req => { const account = await session(req); return account ? publicAccount(account) : null; },
    find: async email => { await pending.catch(() => {}); const account = data.accounts.find(item => item.email === normalizeEmail(email) && !item.disabled); return account ? publicAccount(account) : null; },
    async handle(path, req, res, input) {
      const invitationRoute = /^invitations(?:\/([a-f0-9]{32}))?$/.exec(path);
      if (invitationRoute) {
        const administrator = await session(req);
        if (!administrator) throw problem(401, 'Войдите, чтобы управлять приглашениями.');
        const invitationId = invitationRoute[1];
        if (!invitationId && req.method === 'GET') return { status: 200, body: { invitations: data.invitations.filter(item => administrator.role === 'admin' || item.creatorId === administrator.id).map(publicInvitation) } };
        if (!invitationId && req.method === 'POST') return serial(async () => {
          const issuer = data.accounts.find(item => item.id === administrator.id && !item.disabled);
          if (!issuer) throw problem(403, 'Учётная запись отключена.');
          if (issuer.limits.invitationLimit !== null && issuer.invitationsIssued >= issuer.limits.invitationLimit) throw problem(403, 'Лимит выданных приглашений исчерпан.');
          if (data.invitations.length >= 10000) throw problem(400, 'Достигнут лимит хранения приглашений. Удалите старые приглашения.');
          const inviteToken = randomBytes(32).toString('base64url');
          const invitation = { invitationId: randomBytes(16).toString('hex'), creatorId: administrator.id, tokenHash: digest(inviteToken),
            createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + invitationLifetime).toISOString(), usedAt: null };
          await persist({ ...data, invitations: [...data.invitations, invitation], accounts: data.accounts.map(item => item.id === issuer.id ? { ...item, invitationsIssued: item.invitationsIssued + 1 } : item) });
          return { status: 201, body: { ...publicInvitation(invitation), inviteToken } };
        });
        if (invitationId && req.method === 'DELETE') return serial(async () => {
          if (!data.invitations.some(item => item.invitationId === invitationId && (administrator.role === 'admin' || item.creatorId === administrator.id))) throw problem(404, 'Приглашение не найдено.');
          await persist({ ...data, invitations: data.invitations.filter(item => item.invitationId !== invitationId) });
          return { status: 204 };
        });
        throw problem(405, 'Метод не поддерживается.');
      }
      if (path === 'me' && req.method === 'GET') { const account = await session(req); return { status: 200, body: { user: account ? publicAccount(account) : null } }; }
      if (path === 'acceptance' && req.method === 'POST') {
        const account = await session(req);
        if (!account) throw problem(401, 'Войдите, чтобы подтвердить документы сервиса.');
        const legalAcceptance = recordLegalAcceptance(input);
        return serial(async () => {
          const current = data.accounts.find(item => item.id === account.id && !item.disabled);
          if (!current) throw problem(401, 'Учётная запись отключена.');
          // Repeated requests for the same edition preserve the original confirmation time.
          if (current.legalAcceptance?.termsVersion === legalAcceptance.termsVersion
            && current.legalAcceptance?.privacyVersion === legalAcceptance.privacyVersion) {
            return { status: 200, body: { user: publicAccount(current) } };
          }
          const updated = { ...current, legalAcceptance,
            legalAcceptanceHistory: [...(current.legalAcceptanceHistory || (current.legalAcceptance ? [current.legalAcceptance] : [])), legalAcceptance] };
          await persist({ ...data, accounts: data.accounts.map(item => item.id === current.id ? updated : item) });
          return { status: 200, body: { user: publicAccount(updated) } };
        });
      }
      if (path === 'logout' && req.method === 'POST') {
        const value = cookieToken(req);
        if (value) await serial(() => persist({ ...data, sessions: data.sessions.filter(item => item.hash !== digest(value)) }));
        cookie(req, res, '', 0);
        return { status: 204 };
      }
      if (!['register', 'login'].includes(path) || req.method !== 'POST') throw problem(405, 'Метод не поддерживается.');
      limit(req);
      const email = normalizeEmail(input?.email);
      const password = input?.password;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254
        || typeof password !== 'string' || password.length < 8 || password.length > 1024) {
        throw problem(400, 'Введите email и пароль длиной от 8 до 1024 символов.');
      }
      if (path === 'register') {
        const legalAcceptance = recordLegalAcceptance(input);
        const name = typeof input.name === 'string' ? input.name.trim() : '';
        if (!name || name.length > 120) throw problem(400, 'Введите имя длиной до 120 символов.');
        await pending.catch(() => {});
        registrationInvitation(input.inviteToken);
        const salt = randomBytes(16).toString('hex');
        const passwordHash = (await scrypt(password, salt, 64)).toString('hex');
        const account = { id: randomBytes(16).toString('hex'), email, name, salt, passwordHash, role: 'member', disabled: false,
          legalAcceptance, legalAcceptanceHistory: [legalAcceptance],
          createdAt: new Date().toISOString(), lastLoginAt: new Date().toISOString(), invitationsIssued: 0,
          limits: { storageLimitBytes: null, projectLimit: null, invitationLimit: 0 } };
        const sessionToken = randomBytes(32).toString('base64url');
        await serial(async () => {
          const invitation = registrationInvitation(input.inviteToken);
          account.role = invitation ? 'member' : 'admin';
          if (account.role === 'admin') account.limits.invitationLimit = null;
          if (data.accounts.some(item => item.email === email)) throw problem(409, 'Учётная запись с этим email уже существует.');
          const usedAt = new Date().toISOString();
          await persist({ ...data, accounts: [...data.accounts, account],
            invitations: data.invitations.map(item => item.invitationId === invitation?.invitationId ? { ...item, usedAt } : item),
            sessions: [...data.sessions.filter(item => item.expiresAt > Date.now()),
              { hash: digest(sessionToken), accountId: account.id, expiresAt: Date.now() + lifetime }] });
        });
        cookie(req, res, sessionToken, Math.floor(lifetime / 1000));
        return { status: 201, body: { user: publicAccount(account) } };
      }
      await pending.catch(() => {});
      const account = data.accounts.find(item => item.email === email);
      const actual = await scrypt(password, account?.salt || 'invalid-account-salt', 64);
      const expected = account ? Buffer.from(account.passwordHash, 'hex') : Buffer.alloc(64);
      if (!account || account.disabled || !timingSafeEqual(actual, expected)) throw problem(401, 'Неверный email или пароль, либо аккаунт отключён.');
      return { status: 200, body: await signIn(req, res, account) };
    },
  };
}
