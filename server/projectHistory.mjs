import { readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const problem = (status, message) => Object.assign(new Error(message), { status });
export const historyFile = (directory, roomId) => join(directory, `${roomId}.history.json`);
export async function readHistory(directory, room) {
  try {
    const data = JSON.parse(await readFile(historyFile(directory, room.roomId), 'utf8'));
    // A crash between journal write and room commit must never expose an uncommitted revision.
    return { version: 1, entries: data.entries.filter(entry => entry.revision <= room.revision) };
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return { version: 1, entries: [] };
  }
}
export const historyMetadata = ({ project, ...entry }) => entry;
function entry(room, author, label) {
  return { id: randomBytes(16).toString('hex'), createdAt: new Date().toISOString(),
    revision: room.revision, author, label, project: room.project };
}
export async function prepareHistory(directory, previous, next, author) {
  const history = previous ? await readHistory(directory, previous) : { version: 1, entries: [] };
  // Existing deployments gain a baseline before the first change; earlier edits cannot be reconstructed.
  if (previous && !history.entries.length) history.entries.push(entry(previous, 'Ранее сохранённый проект', 'Исходное состояние'));
  history.entries.push(entry(next, author, previous ? `Сохранение · ревизия ${next.revision}` : 'Создание проекта'));
  let oldBytes = 0;
  try { oldBytes = (await readFile(historyFile(directory, next.roomId))).byteLength; }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  return { history, extraBytes: Buffer.byteLength(JSON.stringify(history)) - oldBytes };
}
export async function commitHistory(directory, saveJson, previous, next, prepared, saveRoom) {
  const file = historyFile(directory, next.roomId);
  let old;
  try { old = JSON.parse(await readFile(file, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  await saveJson(file, prepared.history);
  try { await saveRoom(next); }
  catch (error) {
    // Keep the current project untouched on failure and recover the journal whenever possible.
    try { if (old) await saveJson(file, old); else await unlink(file); } catch { /* Uncommitted revisions remain hidden. */ }
    throw error;
  }
}
export async function removeHistory(directory, roomId) {
  await unlink(historyFile(directory, roomId)).catch(error => { if (error.code !== 'ENOENT') throw error; });
}
export function requireHistoryAccess(access) {
  if (!['owner', 'edit'].includes(access.permission)) throw problem(403, 'История проекта доступна только владельцу и редакторам.');
}
