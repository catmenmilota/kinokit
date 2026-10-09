import { readFile, readdir, stat, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { freemem, totalmem } from 'node:os';

const problem = (status, message) => Object.assign(new Error(message), { status });

// Room scans deliberately exclude credentials and project bodies from API results.
export async function roomInventory(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const rooms = [];
  const historyBytes = new Map();
  let dataBytes = 0;
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const file = join(directory, entry.name);
    let info;
    try { info = await stat(file); } catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    dataBytes += info.size;
    const history = /^([a-f0-9]{32})\.history\.json$/.exec(entry.name);
    if (history) historyBytes.set(history[1], info.size);
    if (!/^[a-f0-9]{32}\.json$/.test(entry.name)) continue;
    // Reads and writes use atomic rename, so a scan sees a complete room snapshot.
    let room;
    try { room = JSON.parse(await readFile(file, 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    if (room.roomId && room.project) rooms.push({ room, bytes: Buffer.byteLength(JSON.stringify(room)) });
  }
  for (const item of rooms) item.bytes += historyBytes.get(item.room.roomId) || 0;
  return { rooms, dataBytes };
}

export function accountUsage(inventory, accountId) {
  const owned = inventory.rooms.filter(item => item.room.ownerAccountId === accountId);
  return { projects: owned.length, storageBytes: owned.reduce((sum, item) => sum + item.bytes, 0) };
}

export async function assertQuota(directory, auth, accountId, nextRoom, previousRoom, extraStorageBytes = 0) {
  if (!accountId) return;
  const limits = await auth.limits(accountId);
  if (!limits) throw problem(403, 'Учётная запись владельца проекта не найдена.');
  const inventory = await roomInventory(directory);
  const usage = accountUsage(inventory, accountId);
  const nextBytes = Buffer.byteLength(JSON.stringify(nextRoom));
  const oldBytes = previousRoom ? Buffer.byteLength(JSON.stringify(previousRoom)) : 0;
  if (!previousRoom && limits.projectLimit !== null && usage.projects >= limits.projectLimit) throw problem(403, 'Лимит серверных проектов исчерпан.');
  // A lowered quota never deletes existing work and permits changes that shrink it.
  if (limits.storageLimitBytes !== null && usage.storageBytes + nextBytes - oldBytes + extraStorageBytes > limits.storageLimitBytes
    && nextBytes - oldBytes + extraStorageBytes > 0) throw problem(403, 'Лимит места владельца проекта исчерпан (включая историю). Обратитесь к администратору или уменьшите объём данных.');
}

export async function createMetrics(directory, saveJson) {
  const file = join(directory, 'metrics.json');
  let data;
  try { data = JSON.parse(await readFile(file, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  data ||= { version: 1, requests: 0, errors: 0, pageViews: 0, days: [] };
  data.days = data.days.slice(-90).map(entry => ({ ...entry, visitorHashes: entry.visitorHashes || [], sessionHashes: entry.sessionHashes || [] }));
  const visitors = new Map();
  let scheduled;
  let writing = Promise.resolve();
  function persistSoon() {
    if (scheduled) return;
    scheduled = setTimeout(() => {
      scheduled = undefined;
      const snapshot = JSON.parse(JSON.stringify(data));
      writing = writing.catch(() => {}).then(() => saveJson(file, snapshot)).catch(() => console.error('Не удалось сохранить статистику сервиса.'));
    }, 5000);
    scheduled.unref();
  }
  function day() {
    const date = new Date().toISOString().slice(0, 10);
    let entry = data.days.find(item => item.date === date);
    if (!entry) {
      entry = { date, requests: 0, errors: 0, pageViews: 0, visitorHashes: [], sessionHashes: [] };
      data.days.push(entry);
      data.days = data.days.slice(-90);
      visitors.clear();
    }
    return entry;
  }
  function recordRequest(req, res) {
    const entry = day();
    data.requests += 1;
    entry.requests += 1;
    const session = /(?:^|;\s*)kinokit_session=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
    if (session) {
      const pseudonym = createHash('sha256').update(`${entry.date}:${session}`).digest('hex');
      if (!entry.sessionHashes.includes(pseudonym) && entry.sessionHashes.length < 50000) entry.sessionHashes.push(pseudonym);
    }
    res.once('finish', () => {
      if (res.statusCode >= 400) { data.errors += 1; entry.errors += 1; }
      persistSoon();
    });
    persistSoon();
  }
  function visit(input) {
    if (!/^[a-f0-9]{32}$/.test(input?.visitorId || '') || !['home', 'app', 'share', 'landing'].includes(input?.path)) throw problem(400, 'Некорректные данные посещения.');
    const entry = day();
    const visitor = createHash('sha256').update(`${entry.date}:${input.visitorId}`).digest('hex');
    const previous = visitors.get(visitor);
    if (previous && Date.now() - previous < 10000) return;
    if (visitors.size >= 50000 && !visitors.has(visitor)) return;
    visitors.set(visitor, Date.now());
    data.pageViews += 1;
    entry.pageViews += 1;
    if (!entry.visitorHashes.includes(visitor) && entry.visitorHashes.length < 50000) entry.visitorHashes.push(visitor);
    persistSoon();
  }
  async function stats(auth, inventory) {
    const accounts = await auth.accounts();
    const mem = process.memoryUsage();
    let disk;
    try {
      const fs = await statfs(directory);
      disk = { freeBytes: fs.bavail * fs.bsize, totalBytes: fs.blocks * fs.bsize };
    } catch { disk = { freeBytes: null, totalBytes: null }; }
    return { uptimeSeconds: Math.floor(process.uptime()),
      memory: { rssBytes: mem.rss, heapUsedBytes: mem.heapUsed, heapTotalBytes: mem.heapTotal, hostTotalBytes: totalmem(), hostFreeBytes: freemem() },
      storage: { dataBytes: inventory.dataBytes, ...disk },
      accounts: { total: accounts.length, admins: accounts.filter(item => item.role === 'admin').length, disabled: accounts.filter(item => item.disabled).length },
      projects: { total: inventory.rooms.length },
      traffic: { requests: data.requests, errors: data.errors, pageViews: data.pageViews,
        uniqueVisitors: day().visitorHashes.length,
        uniqueSessions: day().sessionHashes.length,
        days: data.days.map(({ visitorHashes, sessionHashes, ...entry }) => ({ ...entry,
          uniqueVisitors: visitorHashes.length, uniqueSessions: sessionHashes.length })) } };
  }
  return { recordRequest, visit, stats };
}
