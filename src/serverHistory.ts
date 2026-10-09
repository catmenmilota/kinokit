import { validateProject, type Project } from './domain';
import { roomPath, sharingRequest, type Access } from './sharing';

export interface ServerHistoryEntry {
  id: string;
  createdAt: string;
  revision: number;
  author: string;
  label: string;
}
export interface ServerHistorySnapshot extends ServerHistoryEntry { project: Project }
export async function fetchServerHistory(access: Access): Promise<ServerHistoryEntry[]> {
  const result = await sharingRequest<{ entries: ServerHistoryEntry[] }>(`${roomPath(access)}/history`, access);
  return result.entries;
}
export async function fetchServerHistorySnapshot(access: Access, entryId: string): Promise<ServerHistorySnapshot> {
  const result = await sharingRequest<ServerHistorySnapshot>(`${roomPath(access)}/history/${encodeURIComponent(entryId)}`, access);
  return { ...result, project: validateProject(result.project) };
}
