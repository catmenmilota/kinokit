import { createServer } from 'node:http';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createAuth } from './auth.mjs';
import { assertRequestOrigin } from './requestOrigin.mjs';
import { createPresence, linkOptions, projectForAccess } from './sharedAccess.mjs';
import { createMetrics, roomInventory, accountUsage, assertQuota } from './adminMetrics.mjs';
import { readHistory, historyMetadata, prepareHistory, commitHistory, removeHistory, requireHistoryAccess } from './projectHistory.mjs';

const directory = resolve(process.env.KINOKIT_DATA_DIR || '/data');
const port = Number(process.env.PORT || 8787);
const maxBody = 16 * 1024 * 1024;
const queues = new Map();
const presence = createPresence();
const blockTypes = new Set(['scene', 'action', 'character', 'dialogue', 'lyrics', 'parenthetical', 'title', 'transition', 'participants', 'note', 'textnote']);
const id = () => randomBytes(16).toString('hex');
const token = () => randomBytes(32).toString('base64url');
const hash = value => createHash('sha256').update(value).digest('hex');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const problem = (status, message) => Object.assign(new Error(message), { status });

function validateBlocks(blocks) {
  if (!Array.isArray(blocks) || !blocks.length || blocks.length > 100000) return false;
  const seen = new Set();
  return blocks.every(block => {
    if (!object(block) || typeof block.id !== 'string' || !block.id || seen.has(block.id)
      || !blockTypes.has(block.type) || typeof block.text !== 'string') return false;
    seen.add(block.id);
    return block.runs === undefined || (Array.isArray(block.runs)
      && block.runs.every(run => object(run) && typeof run.text === 'string')
      && block.runs.map(run => run.text).join('') === block.text);
  });
}

function validateProject(project) {
  const production = project?.production;
  const validValues = values => values === undefined || (object(values) && Object.values(values).every(value => typeof value === 'string'));
  const validTime = value => typeof value === 'string' && (value === '' || /^([01]\d|2[0-3]):[0-5]\d$/.test(value));
  const validDuration = value => Number.isInteger(value) && value >= 0 && value <= 1439;
  if (production?.customFields !== undefined && (!Array.isArray(production.customFields)
    || !production.customFields.every(field => object(field) && typeof field.id === 'string' && field.id && typeof field.name === 'string' && ['day','scene','shot'].includes(field.target))
    || new Set(production.customFields.map(field => field.id)).size !== production.customFields.length)) throw problem(400, 'Некорректные дополнительные поля КПП.');
  if (production?.days !== undefined && (!Array.isArray(production.days) || !production.days.every(day => object(day) && validValues(day.customValues)
    && (day.crewCall === undefined || validTime(day.crewCall))
    && (day.scenes === undefined || (Array.isArray(day.scenes) && day.scenes.every(row => object(row) && validValues(row.customValues))))
    && (day.shots === undefined || (Array.isArray(day.shots) && day.shots.every(row => object(row) && (row.sceneAssignmentId === undefined || (typeof row.sceneAssignmentId === 'string' && !!row.sceneAssignmentId)) && validValues(row.customValues)
      && (row.timing === undefined || (object(row.timing) && validDuration(row.timing.makeupMinutes) && validDuration(row.timing.setupMinutes) && validTime(row.timing.motor))))))))) throw problem(400, 'Некорректные поля или время съёмочного плана.');
  for (const [key, idKey, sourceKey] of [['unassignedScenes','blockId','sourceTitle'],['unassignedShots','shotId','sourceDescription']]) {
    const pending = production?.[key];
    if (pending === undefined) continue;
    const assigned = new Set((production?.days || []).flatMap(day => (day[idKey === 'blockId' ? 'scenes' : 'shots'] || []).map(row => row[idKey])));
    if (!Array.isArray(pending) || pending.length > 100000 || !pending.every(row => {
      if (!object(row) || ![idKey,sourceKey,'sourceSignature','start','end','notes'].every(field => typeof row[field] === 'string') || !row[idKey] || assigned.has(row[idKey]) || !validValues(row.customValues)) return false;
      if (row.sceneAssignmentId !== undefined && (typeof row.sceneAssignmentId !== 'string' || !row.sceneAssignmentId)) return false;
      if (row.timing !== undefined && (!object(row.timing) || !validDuration(row.timing.makeupMinutes) || !validDuration(row.timing.setupMinutes) || !validTime(row.timing.motor))) return false;
      assigned.add(row[idKey]); return true;
    })) throw problem(400, 'Некорректные неназначенные сцены или кадры КПП.');
  }
  const bookings = project?.production?.resourceBookings;
  if (bookings !== undefined) {
    const ids = new Set();
    const fields = ['id', 'resourceId', 'resourceName', 'supplier', 'contact', 'pickup', 'currentLocation', 'responsible', 'startDate', 'endDate', 'returnedDate', 'notes'];
    if (!Array.isArray(bookings) || bookings.length > 10000 || !bookings.every(row => {
      if (!object(row) || !fields.every(key => typeof row[key] === 'string' && row[key].length <= 16000)
        || !row.id || !row.resourceId || ids.has(row.id) || !Number.isFinite(row.quantity) || row.quantity < 0
        || !['equipment', 'location'].includes(row.resourceType) || !['planned', 'received', 'returned', 'cancelled'].includes(row.status)
        || !['startDate', 'endDate', 'returnedDate'].every(key => !row[key] || (/^\d{4}-\d{2}-\d{2}$/.test(row[key])
          && Number.isFinite(Date.parse(`${row[key]}T00:00:00Z`)) && new Date(`${row[key]}T00:00:00Z`).toISOString().slice(0, 10) === row[key]))) return false;
      ids.add(row.id); return true;
    })) throw problem(400, 'Некорректный журнал техники и аренды.');
  }
  if (!object(project) || typeof project.id !== 'string' || !project.id || project.id.length > 256
    || typeof project.title !== 'string' || typeof project.updatedAt !== 'string'
    || !Number.isFinite(Date.parse(project.updatedAt)) || !validateBlocks(project.blocks)
    || !Array.isArray(project.comments) || !Array.isArray(project.characters) || !Array.isArray(project.versions)
    || !project.characters.every(character => object(character) && typeof character.id === 'string'
      && typeof character.name === 'string' && typeof character.description === 'string')
    || !project.comments.every(comment => object(comment) && typeof comment.id === 'string'
      && typeof comment.blockId === 'string' && typeof comment.text === 'string')
    || !project.versions.every(version => object(version) && typeof version.id === 'string'
      && typeof version.name === 'string' && typeof version.createdAt === 'string' && validateBlocks(version.blocks))) {
    throw problem(400, 'Некорректный проект КИНОКИТ.');
  }
  // Keep every project field, including optional production and planning data.
  return project;
}

async function readRoom(roomId) {
  try { return JSON.parse(await readFile(join(directory, `${roomId}.json`), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') throw problem(404, 'Совместный проект не найден.'); throw error; }
}

async function saveJson(file, value) {
  const temporary = `${file}.${id()}.tmp`;
  let handle;
  try {
    handle = await open(temporary, 'wx', 0o600);
    await handle.writeFile(JSON.stringify(value));
    await handle.sync();
    await handle.close();
    handle = undefined;
    await rename(temporary, file);
    // Flush the rename on Linux, where the production volume is hosted.
    if (process.platform === 'linux') {
      const folder = await open(directory, 'r');
      try { await folder.sync(); } finally { await folder.close(); }
    }
  } finally {
    if (handle) await handle.close();
    await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}
const saveRoom = room => saveJson(join(directory, `${room.roomId}.json`), room);

async function serial(roomId, action) {
  const previous = queues.get(roomId) || Promise.resolve();
  const pending = previous.catch(() => {}).then(action);
  queues.set(roomId, pending);
  try { return await pending; }
  finally { if (queues.get(roomId) === pending) queues.delete(roomId); }
}

async function permission(req, room) {
  if (!req.headers.authorization) {
    const account = await auth.account(req);
    if (account && account.id === room.ownerAccountId) return { permission: 'owner', credential: account.id };
    const member = account && (room.members || []).find(item => item.accountId === account.id);
    if (member) return { permission: member.permission, credential: account.id };
    const saved = account && (await auth.availableProjects(req)).find(item => item.roomId === room.roomId);
    const savedLink = saved && room.links.find(item => item.linkId === saved.linkId);
    if (savedLink) return { permission: savedLink.permission, scopes: savedLink.permission === 'view' ? savedLink.scopes : undefined, credential: savedLink.linkId };
    throw problem(401, 'Для доступа нужна действующая ссылка или разрешённая учётная запись.');
  }
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization || '');
  if (!match) throw problem(401, 'Для доступа нужна действующая ссылка.');
  const candidate = Buffer.from(hash(match[1]), 'hex');
  const matches = stored => timingSafeEqual(candidate, Buffer.from(stored, 'hex'));
  if (matches(room.ownerHash)) return { permission: 'owner', credential: room.ownerHash };
  const link = room.links.find(item => matches(item.tokenHash));
  if (!link) throw problem(401, 'Ссылка недействительна или отозвана.');
  return { permission: link.permission, scopes: link.permission === 'view' ? link.scopes : undefined, credential: link.linkId };
}

const snapshot = (room, access) => ({ roomId: room.roomId, revision: room.revision, project: projectForAccess(room.project, access.scopes), permission: access.permission, ...(access.scopes ? { scopes: access.scopes } : {}) });
const publicLink = ({ linkId, permission: access, createdAt, name, scopes }) => ({ linkId, permission: access, createdAt, ...(name ? { name } : {}), ...(scopes ? { scopes } : {}) });

function body(req) {
  return new Promise((resolveBody, reject) => {
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
      req.resume(); reject(problem(415, 'Ожидается JSON.')); return;
    }
    let size = 0;
    let chunks = [];
    let rejected = false;
    req.on('data', chunk => {
      if (rejected) return;
      size += chunk.length;
      if (size > maxBody) {
        rejected = true; chunks = []; reject(problem(413, 'Проект превышает ограничение 16 МБ.')); return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (rejected) return;
      try { resolveBody(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(problem(400, 'Некорректный JSON.')); }
    });
    req.on('error', () => reject(problem(400, 'Передача запроса прервана.')));
    req.on('aborted', () => reject(problem(400, 'Передача запроса прервана.')));
  });
}

function send(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(value === undefined ? undefined : JSON.stringify(value));
}

await mkdir(directory, { recursive: true, mode: 0o700 });
const auth = await createAuth(directory, saveJson);
const metrics = await createMetrics(directory, saveJson);
let quotaQueue = Promise.resolve();
async function quotaSerial(action) {
  const pending = quotaQueue.catch(() => {}).then(action);
  quotaQueue = pending;
  return pending;
}
const server = createServer(async (req, res) => {
  metrics.recordRequest(req, res);
  try {
    assertRequestOrigin(req);
    const path = new URL(req.url, 'http://localhost').pathname;
    if (path === '/api/visits' && req.method === 'POST') {
      metrics.visit(await body(req));
      send(res, 204);
      return;
    }
    const hiddenProject = /^\/api\/projects\/([a-f0-9]{32})$/.exec(path);
    if (hiddenProject && req.method === 'DELETE') { await auth.hideProject(req, hiddenProject[1]); send(res, 204); return; }
    if (path === '/api/projects' && req.method === 'GET') {
      const account = await auth.account(req);
      if (!account) throw problem(401, 'Войдите, чтобы увидеть серверные проекты.');
      const inventory = await roomInventory(directory);
      const available = await auth.availableProjects(req);
      const hidden = await auth.hiddenProjects(req);
      const projects = inventory.rooms.flatMap(({ room }) => {
        if (hidden.includes(room.roomId) && room.ownerAccountId !== account.id) return [];
        const member = (room.members || []).find(item => item.accountId === account.id);
        const saved = available.find(item => item.roomId === room.roomId);
        const link = saved && room.links.find(item => item.linkId === saved.linkId);
        const direct = room.ownerAccountId === account.id ? 'owner' : member?.permission;
        const access = direct || link?.permission;
        if (!access) return [];
        const scopes = !direct && link?.permission === 'view' ? link.scopes : undefined;
        const project = projectForAccess(room.project, scopes);
        return [{ roomId: room.roomId, title: room.project.title, updatedAt: room.project.updatedAt, permission: access,
          source: direct ? (access === 'owner' ? 'owned' : 'member') : 'link', ...(scopes ? { scopes } : {}),
          sceneCount: project.blocks.filter(block => block.type === 'scene').length,
          dayCount: Array.isArray(project.production?.days) ? project.production.days.length : 0 }];
      }).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
      send(res, 200, { projects });
      return;
    }
    const adminRoute = /^\/api\/admin\/(stats|accounts)(?:\/([a-f0-9]{32}))?$/.exec(path);
    if (adminRoute) {
      await auth.requireAdmin(req);
      const [, resource, accountId] = adminRoute;
      if (resource === 'stats' && !accountId && req.method === 'GET') {
        send(res, 200, await metrics.stats(auth, await roomInventory(directory)));
        return;
      }
      if (resource === 'accounts' && !accountId && req.method === 'GET') {
        const inventory = await roomInventory(directory);
        send(res, 200, { accounts: (await auth.accounts()).map(account => ({ ...account,
          usage: { ...accountUsage(inventory, account.id), invitationsIssued: account.invitationsIssued } })) });
        return;
      }
      if (resource === 'accounts' && accountId && req.method === 'PATCH') {
        const account = await auth.updateAccount(req, accountId, await body(req));
        send(res, 200, { ...account, usage: { ...accountUsage(await roomInventory(directory), accountId), invitationsIssued: account.invitationsIssued } });
        return;
      }
      throw problem(405, 'Метод не поддерживается.');
    }
    const authRoute = /^\/api\/auth\/(register|login|me|logout|acceptance|invitations(?:\/[a-f0-9]{32})?)$/.exec(path);
    if (authRoute) {
      const input = req.method === 'POST' && authRoute[1] !== 'logout' ? await body(req) : undefined;
      const result = await auth.handle(authRoute[1], req, res, input);
      send(res, result.status, result.body);
      return;
    }
    if (path === '/api/rooms' && req.method === 'POST') {
      const data = await body(req);
      const project = validateProject(data?.project);
      const ownerToken = token();
      const account = await auth.account(req);
      const room = { version: 1, roomId: id(), ownerHash: hash(ownerToken), ownerAccountId: account?.id || null, revision: 1, project, links: [], members: [] };
      await quotaSerial(async () => {
        const prepared = await prepareHistory(directory, null, room, account?.name || 'Владелец по ссылке');
        await assertQuota(directory, auth, account?.id, room, undefined, prepared.extraBytes);
        await commitHistory(directory, saveJson, null, room, prepared, saveRoom);
      });
      send(res, 201, { ...snapshot(room, { permission: 'owner' }), ownerToken });
      return;
    }
    const route = /^\/api\/rooms\/([a-f0-9]{32})(?:\/(links|members|presence|bookmark|history)(?:\/([A-Za-z0-9_-]{8,80}))?)?$/.exec(path);
    if (!route) throw problem(404, 'Адрес не найден.');
    const [, roomId, collection, linkId] = route;
    // Read mutation bodies before holding the room queue, so slow uploads do not block other clients.
    const data = ['POST', 'PUT'].includes(req.method) ? await body(req) : undefined;
    await serial(roomId, async () => {
      const room = await readRoom(roomId);
      const access = await permission(req, room);
      if (collection === 'history') {
        requireHistoryAccess(access);
        if (req.method !== 'GET') throw problem(405, 'История записывается при сохранении проекта.');
        const history = await readHistory(directory, room);
        if (!linkId) { send(res, 200, { entries: history.entries.map(historyMetadata).reverse() }); return; }
        const entry = history.entries.find(item => item.id === linkId);
        if (!entry) throw problem(404, 'Момент истории не найден.');
        send(res, 200, entry);
        return;
      }
      if (collection === 'bookmark' && !linkId && req.method === 'POST') {
        const account = await auth.account(req);
        if (!account) throw problem(401, 'Войдите, чтобы сохранить проект в «Доступные мне».');
        const link = room.links.find(item => item.linkId === access.credential);
        if (link) await auth.rememberProject(req, roomId, link.linkId);
        send(res, 204);
        return;
      }
      if (collection === 'presence') {
        if (!linkId && req.method === 'GET') { send(res, 200, { peers: presence.list(room, access.scopes) }); return; }
        if (!linkId && req.method === 'POST') {
          presence.update(room, access, await auth.account(req), data);
          send(res, 200, { peers: presence.list(room, access.scopes) }); return;
        }
        if (linkId && req.method === 'DELETE') { presence.remove(roomId, linkId, access); send(res, 204); return; }
      }
      if (!collection && req.method === 'GET') { send(res, 200, snapshot(room, access)); return; }
      if (!collection && req.method === 'DELETE') {
        if (access.permission !== 'owner') throw problem(403, 'Удалить серверный проект может только владелец.');
        await quotaSerial(async () => {
          await unlink(join(directory, `${roomId}.json`));
          await removeHistory(directory, roomId);
        });
        send(res, 204); return;
      }
      if (!collection && req.method === 'PUT') {
        if (access.permission === 'view') throw problem(403, 'Эта ссылка позволяет только просмотр.');
        if (!Number.isSafeInteger(data?.revision) || data.revision < 1) throw problem(400, 'Некорректная версия проекта.');
        if (data.revision !== room.revision) { send(res, 409, { ...snapshot(room, access), error: 'Проект уже изменён другим участником.' }); return; }
        const project = validateProject(data.project);
        if (project.id !== room.project.id) throw problem(400, 'Нельзя заменить идентификатор совместного проекта.');
        const next = { ...room, project, revision: room.revision + 1 };
        await quotaSerial(async () => {
          const account = await auth.account(req);
          const author = account?.name || (access.permission === 'owner' ? 'Владелец по ссылке' : 'Анонимный редактор');
          const prepared = await prepareHistory(directory, room, next, author);
          await assertQuota(directory, auth, room.ownerAccountId, next, room, prepared.extraBytes);
          await commitHistory(directory, saveJson, room, next, prepared, saveRoom);
        });
        room.project = project;
        room.revision = next.revision;
        send(res, 200, snapshot(room, access));
        return;
      }
      if (collection === 'members') {
        if (access.permission !== 'owner') throw problem(403, 'Управлять участниками может только владелец.');
        room.members ||= [];
        if (!linkId && req.method === 'GET') { send(res, 200, { members: room.members }); return; }
        if (!linkId && req.method === 'POST') {
          if (!['view', 'edit'].includes(data?.permission)) throw problem(400, 'Выберите просмотр или редактирование.');
          const account = await auth.find(data.email);
          if (!account) throw problem(404, 'Пользователь ещё не создал учётную запись.');
          if (account.id === room.ownerAccountId) throw problem(400, 'Владелец уже имеет полный доступ.');
          const member = { accountId: account.id, email: account.email, name: account.name, permission: data.permission };
          if (!room.members.some(item => item.accountId === account.id) && room.members.length >= 256) throw problem(400, 'Достигнут лимит участников.');
          room.members = [...room.members.filter(item => item.accountId !== account.id), member];
          await quotaSerial(async () => { const previous = await readRoom(room.roomId); await assertQuota(directory, auth, room.ownerAccountId, room, previous); await saveRoom(room); });
          send(res, 201, member);
          return;
        }
        if (linkId && req.method === 'DELETE') {
          if (!room.members.some(item => item.accountId === linkId)) throw problem(404, 'Участник не найден.');
          room.members = room.members.filter(item => item.accountId !== linkId);
          await quotaSerial(async () => { const previous = await readRoom(room.roomId); await assertQuota(directory, auth, room.ownerAccountId, room, previous); await saveRoom(room); });
          send(res, 204);
          return;
        }
      }
      if (collection === 'links') {
        if (access.permission !== 'owner') throw problem(403, 'Управлять ссылками может только владелец.');
        if (!linkId && req.method === 'GET') { send(res, 200, { links: room.links.map(publicLink) }); return; }
        if (!linkId && req.method === 'POST') {
          if (!['view', 'edit'].includes(data?.permission)) throw problem(400, 'Выберите просмотр или редактирование.');
          if (room.links.length >= 256) throw problem(400, 'Слишком много ссылок. Отзовите неиспользуемые.');
          const capability = token();
          const link = { linkId: id(), permission: data.permission, createdAt: new Date().toISOString(), tokenHash: hash(capability), ...linkOptions(data) };
          room.links.push(link);
          await quotaSerial(async () => { const previous = await readRoom(room.roomId); await assertQuota(directory, auth, room.ownerAccountId, room, previous); await saveRoom(room); });
          send(res, 201, { ...publicLink(link), token: capability });
          return;
        }
        if (linkId && req.method === 'DELETE') {
          if (!room.links.some(link => link.linkId === linkId)) throw problem(404, 'Ссылка не найдена.');
          room.links = room.links.filter(link => link.linkId !== linkId);
          await quotaSerial(async () => { const previous = await readRoom(room.roomId); await assertQuota(directory, auth, room.ownerAccountId, room, previous); await saveRoom(room); });
          send(res, 204);
          return;
        }
      }
      throw problem(405, 'Метод не поддерживается.');
    });
  } catch (error) {
    if (!res.destroyed && !res.headersSent) send(res, error.status || 500, { error: error.status ? error.message : 'Не удалось сохранить или загрузить совместный проект.' });
    // Do not log payloads, URLs, credentials or filesystem error details.
    if (!error.status) console.error('Ошибка хранилища совместных проектов.');
  }
});
server.requestTimeout = 60000;
server.headersTimeout = 15000;
server.listen(port, process.env.HOST || '0.0.0.0', () => console.log(`КИНОКИТ: сервис совместной работы запущен на порту ${port}.`));
