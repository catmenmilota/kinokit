import type { Project } from './domain';

export interface StoryboardImage { id: string; name: string; mimeType: string; data: string; size: number }
export interface DirectorColumn { id: string; name: string; kind?: 'dialogue' }
export interface DirectorShot {
  id: string;
  sceneId: string | null;
  sourceBlockId?: string;
  /** Source snapshot; kept independent from the editable frame description. */
  sourceText?: string;
  description: string;
  framing: string;
  camera: string;
  movement: string;
  sound: string;
  /** Explicit duration in seconds. Zero means no estimate has been entered. */
  duration: number;
  storyboards: StoryboardImage[];
  cells: Record<string, string>;
}
export interface DirectorData {
  shots: DirectorShot[];
  columns: DirectorColumn[];
  /** Prevent regeneration from recreating a sourced shot the author deliberately removed. */
  ignoredSourceBlockIds: string[];
}
export const MAX_STORYBOARD_SIZE = 2 * 1024 * 1024;
export const MAX_STORYBOARD_TOTAL = 8 * 1024 * 1024;
export function defaultDirector(): DirectorData { return { shots: [], columns: [], ignoredSourceBlockIds: [] }; }
export function getDirector(project: Project): DirectorData { return structuredClone(project.director ?? defaultDirector()); }
export function createDirectorShot(sceneId: string | null = null): DirectorShot {
  return { id: crypto.randomUUID(), sceneId, description: '', framing: '', camera: '', movement: '', sound: '', duration: 0, storyboards: [], cells: {} };
}
/** Insert a manual frame without sharing or duplicating a screenplay source block ID. */
export function insertDirectorShotAfter(project: Project, afterShotId: string, shot: DirectorShot): Project {
  const director = getDirector(project);
  const index = director.shots.findIndex(item => item.id === afterShotId);
  if (index < 0 || director.shots.some(item => item.id === shot.id)) return project;
  director.shots.splice(index + 1, 0, { ...shot, sceneId: director.shots[index].sceneId });
  return { ...project, director };
}
/** Dialogue is live data. Manual frames use their whole scene; missing sources stay empty. */
export function getDirectorCell(project: Project, shot: DirectorShot, column: DirectorColumn): string {
  if (column.kind !== 'dialogue') return shot.cells[column.id] ?? '';
  let from: number; let to: number;
  if (shot.sourceBlockId) {
    const source = project.blocks.findIndex(block => block.id === shot.sourceBlockId && block.type === 'action');
    if (source < 0) return '';
    from = source + 1;
    const boundary = project.blocks.findIndex((block, index) => index >= from && (block.type === 'action' || block.type === 'scene'));
    to = boundary < 0 ? project.blocks.length : boundary;
  } else {
    const scene = project.blocks.findIndex(block => block.id === shot.sceneId && block.type === 'scene');
    if (scene < 0) return '';
    from = scene + 1;
    const boundary = project.blocks.findIndex((block, index) => index >= from && block.type === 'scene');
    to = boundary < 0 ? project.blocks.length : boundary;
  }
  let character = '';
  // A dialogue can resume after an action without repeating the preceding character cue.
  for (const block of project.blocks.slice(0, from)) {
    if (block.type === 'scene') character = '';
    else if (block.type === 'character') character = block.text.trim();
  }
  const result: string[] = []; let announcedCharacter = '';
  for (const block of project.blocks.slice(from, to)) {
    if (block.type === 'character') { character = block.text.trim(); announcedCharacter = ''; continue; }
    if (!['dialogue', 'parenthetical', 'lyrics'].includes(block.type) || !block.text.trim()) continue;
    if (character && character !== announcedCharacter) {
      if (result.length) result.push('');
      result.push(character); announcedCharacter = character;
    }
    const text = block.type === 'parenthetical' && !block.text.trim().startsWith('(') ? `(${block.text})` : block.text;
    result.push(text);
  }
  return result.join('\n');
}
export function sourceActions(project: Project) {
  let sceneId: string | null = null;
  return project.blocks.flatMap(block => {
    if (block.type === 'scene') sceneId = block.id;
    return block.type === 'action' ? [{ blockId: block.id, text: block.text, sceneId }] : [];
  });
}
/** Add newly encountered action paragraphs without replacing existing shots or their order. */
export function generateDirector(project: Project): Project {
  const director = getDirector(project);
  const known = new Set(director.shots.flatMap(shot => shot.sourceBlockId ? [shot.sourceBlockId] : []));
  const ignored = new Set(director.ignoredSourceBlockIds);
  const actions = sourceActions(project);
  const previousByScene = new Map<string | null, string>();
  for (const source of actions) {
    if (known.has(source.blockId)) { previousByScene.set(source.sceneId, source.blockId); continue; }
    if (ignored.has(source.blockId)) continue;
    const shot = { ...createDirectorShot(source.sceneId), sourceBlockId: source.blockId, sourceText: source.text, description: source.text };
    const previous = previousByScene.get(source.sceneId);
    const previousIndex = previous ? director.shots.findIndex(item => item.sourceBlockId === previous) : -1;
    if (previousIndex >= 0) director.shots.splice(previousIndex + 1, 0, shot);
    else director.shots.push(shot);
    known.add(source.blockId);
    previousByScene.set(source.sceneId, source.blockId);
  }
  return { ...project, director };
}
export type ShotSourceStatus = 'manual' | 'current' | 'changed' | 'deleted';
export function getShotSourceStatus(project: Project, shot: DirectorShot): ShotSourceStatus {
  if (!shot.sourceBlockId) return 'manual';
  const source = sourceActions(project).find(action => action.blockId === shot.sourceBlockId);
  if (!source) return 'deleted';
  return source.text !== shot.sourceText || source.sceneId !== shot.sceneId ? 'changed' : 'current';
}
export function removeDirectorShot(project: Project, shotId: string): Project {
  const director = getDirector(project); const shot = director.shots.find(item => item.id === shotId);
  return { ...project, director: { ...director, shots: director.shots.filter(item => item.id !== shotId),
    ignoredSourceBlockIds: shot?.sourceBlockId ? [...new Set([...director.ignoredSourceBlockIds, shot.sourceBlockId])] : director.ignoredSourceBlockIds } };
}
export function reorderDirectorShot(project: Project, shotId: string, direction: -1 | 1): Project {
  const director = getDirector(project); const shot = director.shots.find(item => item.id === shotId);
  if (!shot) return project;
  const group = director.shots.filter(item => item.sceneId === shot.sceneId);
  const index = group.findIndex(item => item.id === shotId); const target = group[index + direction];
  if (!target) return project;
  const from = director.shots.findIndex(item => item.id === shotId); const to = director.shots.findIndex(item => item.id === target.id);
  [director.shots[from], director.shots[to]] = [director.shots[to], director.shots[from]];
  return { ...project, director };
}
export function groupDirectorShots(project: Project) {
  const director = project.director ?? defaultDirector();
  const scenes = project.blocks.filter(block => block.type === 'scene');
  const groups: { sceneId: string | null; title: string; number: number | null; shots: DirectorShot[] }[] = scenes.map((scene, index) => ({
    sceneId: scene.id, title: scene.text || 'Без названия', number: index + 1, shots: director.shots.filter(shot => shot.sceneId === scene.id),
  }));
  const beforeScenes = director.shots.filter(shot => shot.sceneId === null);
  if (beforeScenes.length) groups.unshift({ sceneId: null, title: 'Кадры вне сцены', number: null, shots: beforeScenes });
  const known = new Set(scenes.map(scene => scene.id));
  for (const sceneId of new Set(director.shots.flatMap(shot => shot.sceneId && !known.has(shot.sceneId) ? [shot.sceneId] : []))) {
    groups.push({ sceneId, title: 'Исходная сцена удалена', number: null, shots: director.shots.filter(shot => shot.sceneId === sceneId) });
  }
  return groups;
}
export function getDirectorStatistics(project: Project) {
  const shots = project.director?.shots ?? [];
  const sources = new Map(sourceActions(project).map(source => [source.blockId, source]));
  let changedShots = 0; let deletedSources = 0;
  for (const shot of shots) {
    if (!shot.sourceBlockId) continue;
    const source = sources.get(shot.sourceBlockId);
    if (!source) deletedSources++;
    else if (source.text !== shot.sourceText || source.sceneId !== shot.sceneId) changedShots++;
  }
  return { shots: shots.length, duration: shots.reduce((sum, shot) => sum + shot.duration, 0),
    timedShots: shots.filter(shot => shot.duration > 0).length,
    storyboardImages: shots.reduce((sum, shot) => sum + shot.storyboards.length, 0),
    changedShots, deletedSources };
}
export function formatDirectorDuration(seconds: number) {
  const rounded = Math.round(seconds);
  return `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, '0')}`;
}
const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const strings = (value: Record<string, unknown>, keys: string[]) => keys.every(key => typeof value[key] === 'string');
export function validateDirector(value: unknown): DirectorData {
  const invalid = (): never => { throw new Error('В проекте повреждён режиссёрский сценарий.'); };
  if (!object(value) || !Array.isArray(value.shots) || !Array.isArray(value.columns) || !Array.isArray(value.ignoredSourceBlockIds)
    || !value.ignoredSourceBlockIds.every(item => typeof item === 'string')) return invalid();
  const shotIds = new Set<string>(); const sourceIds = new Set<string>(); const columnIds = new Set<string>(); const imageIds = new Set<string>();
  let imageBytes = 0;
  if (!value.columns.every(column => {
    if (!object(column) || !strings(column, ['id', 'name']) || !column.id || columnIds.has(column.id as string)
      || (column.kind !== undefined && column.kind !== 'dialogue')) return false;
    columnIds.add(column.id as string); return true;
  })) return invalid();
  if (!value.shots.every(shot => {
    if (!object(shot) || !strings(shot, ['id', 'description', 'framing', 'camera', 'movement', 'sound']) || !shot.id || shotIds.has(shot.id as string)
      || !(shot.sceneId === null || typeof shot.sceneId === 'string') || typeof shot.duration !== 'number' || !Number.isFinite(shot.duration) || shot.duration < 0
      || !Array.isArray(shot.storyboards) || !object(shot.cells) || !Object.values(shot.cells).every(cell => typeof cell === 'string')) return false;
    shotIds.add(shot.id as string);
    if (shot.sourceBlockId !== undefined) {
      if (typeof shot.sourceBlockId !== 'string' || !shot.sourceBlockId || sourceIds.has(shot.sourceBlockId) || typeof shot.sourceText !== 'string') return false;
      sourceIds.add(shot.sourceBlockId);
    } else if (shot.sourceText !== undefined && typeof shot.sourceText !== 'string') return false;
    return shot.storyboards.every(image => {
      if (!object(image) || !strings(image, ['id', 'name', 'mimeType', 'data']) || !image.id || imageIds.has(image.id as string)
        || typeof image.size !== 'number' || !Number.isFinite(image.size) || image.size < 0 || image.size > MAX_STORYBOARD_SIZE
        || !/^image\/(png|jpeg|gif|webp)$/.test(image.mimeType as string) || !(image.data as string).startsWith(`data:${image.mimeType};base64,`)) return false;
      imageIds.add(image.id as string); imageBytes += image.size; return true;
    });
  }) || imageBytes > MAX_STORYBOARD_TOTAL) return invalid();
  return structuredClone(value) as unknown as DirectorData;
}
