import type { Project } from './domain';

export const TAKE_STATUS_LABELS = { unreviewed: 'Не оценён', good: 'Зачёт', alternate: 'Запасной', reject: 'Брак' } as const;
export type TakeStatus = keyof typeof TAKE_STATUS_LABELS;
/** References are retained even if their source shot or schedule is later removed. */
export interface ShootingTake {
  id: string; shotId: string | null; sceneId: string | null; dayId: string | null;
  description: string; takeNumber: number; status: TakeStatus;
  roll: string; file: string; timecodeIn: string; timecodeOut: string;
  recordedAt: string; duration: number; notes: string;
}
export interface ShootingData { takes: ShootingTake[] }
export function shootingDate(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}
export function getShooting(project: Project): ShootingData { return structuredClone(project.shooting ?? { takes: [] }); }
export function createShootingTake(shotId: string | null = null, sceneId: string | null = null, dayId: string | null = null): ShootingTake {
  return { id: crypto.randomUUID(), shotId, sceneId, dayId, description: '', takeNumber: 1, status: 'unreviewed',
    roll: '', file: '', timecodeIn: '', timecodeOut: '', recordedAt: shootingDate(), duration: 0, notes: '' };
}
export function validateShooting(value: unknown): ShootingData {
  const object = (item: unknown): item is Record<string,unknown> => !!item && typeof item === 'object' && !Array.isArray(item);
  const nullableId = (item: unknown) => item === null || (typeof item === 'string' && !!item);
  const validDate = (item: unknown): boolean => {
    if (typeof item !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(item) || !Number.isFinite(Date.parse(item))) return false;
    const prefix = item.slice(0,10);
    const date = new Date(`${prefix}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === prefix;
  };
  if (!object(value) || !Array.isArray(value.takes) || value.takes.length > 100000) throw new Error('В проекте повреждён журнал съёмки.');
  const ids = new Set<string>();
  for (const take of value.takes) {
    if (!object(take) || typeof take.id !== 'string' || !take.id || ids.has(take.id)
      || !nullableId(take.shotId) || !nullableId(take.sceneId) || !nullableId(take.dayId)
      || !['description','roll','file','timecodeIn','timecodeOut','recordedAt','notes'].every(key => typeof take[key] === 'string')
      || typeof take.takeNumber !== 'number' || !Number.isSafeInteger(take.takeNumber) || take.takeNumber < 1
      || typeof take.duration !== 'number' || !Number.isFinite(take.duration) || take.duration < 0
      || typeof take.status !== 'string' || !Object.hasOwn(TAKE_STATUS_LABELS,take.status)
      || !validDate(take.recordedAt)) {
      throw new Error('В проекте повреждены данные дубля.');
    }
    ids.add(take.id);
  }
  return structuredClone(value) as unknown as ShootingData;
}
/** A frame is complete only after a good take. Alternate/rejected takes never imply completion.
 * Comparison is cumulative to a selected calendar date, with unique shot IDs across repeated plans.
 * Scene-only plans cannot be translated into a number of shot completions. */
export function getShootingProgress(project: Project, asOfDate = shootingDate()) {
  const shots = new Set((project.director?.shots ?? []).map(shot => shot.id));
  const days = project.production?.days ?? [];
  const takes = (project.shooting?.takes ?? []).filter(take => take.recordedAt.slice(0,10) <= asOfDate);
  const good = takes.filter(take => take.status === 'good');
  const completed = new Set(good.flatMap(take => take.shotId && shots.has(take.shotId) ? [take.shotId] : []));
  const planned = new Set<string>(); const expected = new Set<string>(); const missing = new Set<string>();
  for (const day of days) for (const ref of day.shots ?? []) {
    if (!shots.has(ref.shotId)) { missing.add(ref.shotId); continue; }
    planned.add(ref.shotId);
    if (day.date && day.date <= asOfDate) expected.add(ref.shotId);
  }
  for (const take of project.shooting?.takes ?? []) if (take.shotId && !shots.has(take.shotId)) missing.add(take.shotId);
  const overdueShotIds = [...expected].filter(id => !completed.has(id));
  const future = new Set(days.filter(day => day.date > asOfDate).flatMap(day => (day.shots ?? []).map(ref => ref.shotId)));
  const summaries = days.map(day => {
    const ids = new Set((day.shots ?? []).filter(ref => shots.has(ref.shotId)).map(ref => ref.shotId));
    const finished = [...ids].filter(id => completed.has(id)).length;
    const actual = new Set(good.filter(take => take.dayId === day.id && take.shotId && shots.has(take.shotId)).map(take => take.shotId!));
    return { dayId: day.id, date: day.date, planned: ids.size, completed: finished,
      behind: day.date && day.date <= asOfDate ? ids.size - finished : 0,
      ahead: [...actual].filter(id => !ids.has(id)).length, actual: actual.size,
      untrackedScenes: new Set(day.scenes.filter(ref => !(day.shots ?? []).some(plannedShot => project.director?.shots.some(shot => shot.id === plannedShot.shotId && shot.sceneId === ref.blockId))).map(ref => ref.blockId)).size };
  });
  return { planned: planned.size, totalCompleted: completed.size, expected: expected.size,
    totalTakes: takes.length, goodTakes: good.length, unreviewedTakes: takes.filter(take => take.status === 'unreviewed').length,
    recordedSeconds: takes.reduce((sum,take) => sum+take.duration,0),
    completedExpected: [...expected].filter(id => completed.has(id)).length,
    ahead: [...completed].filter(id => future.has(id) && !expected.has(id)).length,
    behind: overdueShotIds.length, unscheduledCompleted: [...completed].filter(id => !planned.has(id)).length,
    rejectedTakes: takes.filter(take => take.status === 'reject').length,
    usableTakes: takes.filter(take => take.status === 'good' || take.status === 'alternate').length,
    missingShotRefs: missing.size, untrackedScenePlans: summaries.reduce((sum,day) => sum+day.untrackedScenes,0),
    days: summaries, completedShotIds: [...completed], overdueShotIds };
}
