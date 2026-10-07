import { randomBytes, scrypt as scryptCallback, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { secureRequest } from './requestOrigin.mjs';

const scrypt = promisify(scryptCallback);
const lifetime = 14 * 24 * 60 * 60 * 1000;
const invitationLifetime = 7 * 24 * 60 * 60 * 1000;
const digest = value => createHash('sha256').update(value).digest('hex');
const publicAccount = ({ id, email, name, role }) => ({ id, email, name, role });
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
  data.accounts = data.accounts.map((account, index) => ({ ...account,
    role: account.role === 'admin' ? 'admin' : account.role === undefined && index === 0 ? 'admin' : 'member' }));
  // Legacy invitations issued by room owners cannot bypass administrator-only registration.
  data.invitations = data.invitations.filter(invitation => !invitation.roomId
    && data.accounts.some(account => account.id === invitation.creatorId && account.role === 'admin'));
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
    return found ? data.accounts.find(account => account.id === found.accountId) || null : null;
  }
  async function persist(next) { await saveJson(file, next); data = next; }
  function registrationInvitation(value) {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{32,256}$/.test(value)) {
      throw problem(403, 'Регистрация доступна только по действующему приглашению.');
    }
    const candidate = digest(value);
    const same = stored => timingSafeEqual(Buffer.from(candidate, 'hex'), Buffer.from(stored, 'hex'));
    if (!data.accounts.length && bootstrapToken && same(digest(bootstrapToken))) return null;
    const invitation = data.invitations.find(item => !item.usedAt && Date.parse(item.expiresAt) > Date.now() && same(item.tokenHash));
    if (!invitation) throw problem(403, 'Приглашение недействительно, истекло или уже использовано.');
    return invitation;
  }
  async function signIn(req, res, account) {
    const value = randomBytes(32).toString('base64url');
    const old = cookieToken(req);
    await serial(async () => {
      const next = { ...data, sessions: data.sessions.filter(item => item.expiresAt > Date.now() && (!old || item.hash !== digest(old))) };
      next.sessions.push({ hash: digest(value), accountId: account.id, expiresAt: Date.now() + lifetime });
      await persist(next);
    });
    cookie(req, res, value, Math.floor(lifetime / 1000));
    return { user: publicAccount(account) };
  }
  return {
    account: async req => { const account = await session(req); return account ? publicAccount(account) : null; },
    find: async email => { await pending.catch(() => {}); const account = data.accounts.find(item => item.email === normalizeEmail(email)); return account ? publicAccount(account) : null; },
    async handle(path, req, res, input) {
      const invitationRoute = /^invitations(?:\/([a-f0-9]{32}))?$/.exec(path);
      if (invitationRoute) {
        const administrator = await session(req);
        if (!administrator || administrator.role !== 'admin') throw problem(403, 'Приглашения создаёт и отзывает только администратор.');
        const invitationId = invitationRoute[1];
        if (!invitationId && req.method === 'GET') return { status: 200, body: { invitations: data.invitations.map(publicInvitation) } };
        if (!invitationId && req.method === 'POST') return serial(async () => {
          if (data.invitations.length >= 1000) throw problem(400, 'Достигнут лимит приглашений. Удалите старые приглашения.');
          const inviteToken = randomBytes(32).toString('base64url');
          const invitation = { invitationId: randomBytes(16).toString('hex'), creatorId: administrator.id, tokenHash: digest(inviteToken),
            createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + invitationLifetime).toISOString(), usedAt: null };
          await persist({ ...data, invitations: [...data.invitations, invitation] });
          return { status: 201, body: { ...publicInvitation(invitation), inviteToken } };
        });
        if (invitationId && req.method === 'DELETE') return serial(async () => {
          if (!data.invitations.some(item => item.invitationId === invitationId)) throw problem(404, 'Приглашение не найдено.');
          await persist({ ...data, invitations: data.invitations.filter(item => item.invitationId !== invitationId) });
          return { status: 204 };
        });
        throw problem(405, 'Метод не поддерживается.');
      }
      if (path === 'me' && req.method === 'GET') { const account = await session(req); return { status: 200, body: { user: account ? publicAccount(account) : null } }; }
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
        const name = typeof input.name === 'string' ? input.name.trim() : '';
        if (!name || name.length > 120) throw problem(400, 'Введите имя длиной до 120 символов.');
        await pending.catch(() => {});
        registrationInvitation(input.inviteToken);
        const salt = randomBytes(16).toString('hex');
        const passwordHash = (await scrypt(password, salt, 64)).toString('hex');
        const account = { id: randomBytes(16).toString('hex'), email, name, salt, passwordHash, role: 'member' };
        const sessionToken = randomBytes(32).toString('base64url');
        await serial(async () => {
          const invitation = registrationInvitation(input.inviteToken);
          account.role = invitation ? 'member' : 'admin';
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
      if (!account || !timingSafeEqual(actual, expected)) throw problem(401, 'Неверный email или пароль.');
      return { status: 200, body: await signIn(req, res, account) };
    },
  };
}
