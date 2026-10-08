import { validateDevelopment, type DevelopmentData } from './development';
import { characterKey, validateProduction, type ProductionData } from './production';
import { validateDirector, type DirectorData } from './director';
import { validatePlanning, type PlanningData } from './planning';
import { reconcileCommentAnchors, validateComments } from './review';
import { validateScreenplayExport, type ScreenplayExportSettings } from './screenplayExportSettings';
import { validateTextFormats, type TextFormats } from './richTextModel';
import { validateShooting, type ShootingData } from './shooting';

export const BLOCK_LABELS = {
  scene: 'Место и время', action: 'Описание действия', character: 'Имя персонажа',
  dialogue: 'Реплика', lyrics: 'Лирика', parenthetical: 'Ремарка', title: 'Титр', transition: 'Переход',
  participants: 'Участники сцены', note: 'Примечание', textnote: 'Заметка по тексту',
} as const;
export type BlockType = keyof typeof BLOCK_LABELS;
export const NEXT_BLOCK_TYPE: Record<BlockType, BlockType> = {
  scene: 'action', action: 'action', character: 'dialogue', dialogue: 'character',
  lyrics: 'lyrics', parenthetical: 'dialogue', title: 'action', transition: 'scene',
  participants: 'action', note: 'action', textnote: 'action',
};
export interface ScriptRun { text: string; bold?: boolean; italic?: boolean; underline?: boolean; highlight?: boolean }
export interface ScriptBlock {
  id: string; type: BlockType; text: string; bold?: boolean; italic?: boolean;
  underline?: boolean; note?: string; marker?: string; runs?: ScriptRun[];
}
export interface CommentAnchor { blockId: string; from: number; to: number; quote: string; status: 'current' | 'changed' | 'deleted' }
export interface Comment { id: string; blockId: string; text: string; createdAt: string; anchors?: CommentAnchor[]; resolved?: boolean }
export interface Character {
  id: string; name: string; description: string; sourceBlockId?: string; autoCreated?: boolean;
  profile?: Partial<Record<CharacterProfileField, string>>;
}
export const CHARACTER_PROFILE_FIELDS = {
  role: 'Роль в истории', age: 'Возраст', pronouns: 'Пол и обращение', occupation: 'Занятие и положение',
  appearance: 'Внешность', mannerisms: 'Привычки и пластика', voice: 'Речь и голос', personality: 'Характер',
  strengths: 'Сильные стороны', weaknesses: 'Слабости', goal: 'Внешняя цель', need: 'Внутренняя потребность',
  motivation: 'Мотивация', conflict: 'Внутренний конфликт', fear: 'Страхи', secret: 'Тайна',
  backstory: 'Предыстория', relationships: 'Отношения', arc: 'Развитие персонажа', notes: 'Авторские заметки',
} as const;
export type CharacterProfileField = keyof typeof CHARACTER_PROFILE_FIELDS;
export interface Version { id: string; name: string; createdAt: string; blocks: ScriptBlock[] }
export interface Project {
  id: string; title: string; blocks: ScriptBlock[]; comments: Comment[];
  characters: Character[]; versions: Version[]; updatedAt: string; strictFormatting?: boolean;
  scriptAlignment?: 'left' | 'justify';
  screenplayView?: 'continuous' | 'pages';
  screenplayExport?: ScreenplayExportSettings;
  textFormats?: TextFormats;
  development?: DevelopmentData; production?: ProductionData; director?: DirectorData; planning?: PlanningData;
  shooting?: ShootingData;
}
export function createBlock(type: BlockType = 'action', text = ''): ScriptBlock {
  return { id: crypto.randomUUID(), type, text };
}
export function createProject(title = 'Новый сценарий'): Project {
  return { id: crypto.randomUUID(), title, blocks: [createBlock('scene')], comments: [],
    characters: [], versions: [], updatedAt: new Date().toISOString(), strictFormatting: true };
}
export function normalizeCharacterName(name: string): string { return characterKey(name); }
/** Rename exact name mentions outside spoken dialogue; historical versions remain snapshots. */
export function renameCharacter(project: Project, id: string, name: string): Project {
  const card = project.characters.find(character => character.id === id);
  const nextName = normalizeCharacterName(name);
  if (!card || !nextName || project.characters.some(other => other.id !== id && normalizeCharacterName(other.name) === nextName)) return project;
  const oldName = normalizeCharacterName(card.name);
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])${oldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}_])`, 'giu');
  const blocks = project.blocks.map(block => {
    if (block.type === 'dialogue' || block.type === 'lyrics' || !oldName) return block;
    const matches = [...block.text.matchAll(pattern)];
    if (!matches.length) return block;
    const replacement = (original: string) => {
      if(original === original.toLocaleUpperCase('ru')) return nextName;
      if(original === original.toLocaleLowerCase('ru')) return name.trim().toLocaleLowerCase('ru');
      // Character cards often use all caps; narrative names retain ordinary title case.
      return name.trim() === name.trim().toLocaleUpperCase('ru')
        ? name.trim().toLocaleLowerCase('ru').replace(/(^|\s)(\p{L})/gu,(_,space:string,letter:string)=>space+letter.toLocaleUpperCase('ru')) : name.trim();
    };
    const sourceRuns = block.runs?.length ? block.runs : [{text:block.text}];
    const runs: ScriptRun[] = [];
    const slice = (from: number, to: number) => { let offset = 0; for (const run of sourceRuns) {
      const start = Math.max(from,offset), end = Math.min(to,offset+run.text.length);
      if (end > start) runs.push({...run,text:run.text.slice(start-offset,end-offset)}); offset+=run.text.length;
    }};
    let cursor = 0;
    for (const match of matches) {
      const from = match.index!; slice(cursor,from);
      let offset = 0; const style = sourceRuns.find(run => {const contains=offset+run.text.length>from;offset+=run.text.length;return contains;});
      runs.push({...style,text:replacement(match[0])}); cursor = from+match[0].length;
    }
    slice(cursor,block.text.length);
    const text = runs.map(run=>run.text).join('');
    // Speaker states, e.g. (ЗК), survive because only the exact name is replaced.
    return {...block,text,runs:block.runs ? runs : undefined};
  });
  return {
    ...project, blocks, comments:reconcileCommentAnchors(project.comments,project.blocks,blocks),
    characters: project.characters.map(character => character.id === id
      ? { ...character, name, autoCreated: false, sourceBlockId: undefined } : character),
    production: project.production ? { ...project.production, roster: project.production.roster.map(member =>
      oldName && normalizeCharacterName(member.character) === oldName ? { ...member, character: nextName } : member) } : undefined,
  };
}
/** Keep automatically discovered characters stable while a speaker cue is being edited. */
export function synchronizeCharacters(project: Project): Project {
  const cues = project.blocks.flatMap((block, index) => block.type === 'character'
    && ['dialogue', 'parenthetical'].includes(project.blocks[index + 1]?.type ?? '')
    && normalizeCharacterName(block.text)
    ? [{ id: block.id, name: normalizeCharacterName(block.text) }] : []);
  const cueById = new Map(cues.map(cue => [cue.id, cue]));
  let cards = [...project.characters];
  let changed = false;
  for (const original of project.characters) {
    const index = cards.findIndex(card => card.id === original.id);
    const card = cards[index];
    if (!card?.autoCreated || !card.sourceBlockId) continue;
    const source = cueById.get(card.sourceBlockId);
    if (!source) continue;
    const oldName = normalizeCharacterName(card.name);
    if (oldName === source.name) continue;
    const otherOldCue = cues.find(cue => cue.id !== source.id && cue.name === oldName);
    if (otherOldCue) {
      cards[index] = { ...card, sourceBlockId: otherOldCue.id };
      changed = true;
      continue;
    }
    const targetIndex = cards.findIndex(other => other.id !== card.id && normalizeCharacterName(other.name) === source.name);
    if (targetIndex >= 0) {
      const target = cards[targetIndex];
      const extra = card.description.trim();
      const description = extra && !target.description.includes(card.description)
        ? [target.description, card.description].filter(Boolean).join('\n\n') : target.description;
      const profile = {...target.profile};
      for (const key of Object.keys(CHARACTER_PROFILE_FIELDS) as CharacterProfileField[]) {
        const incoming=card.profile?.[key]; if(!incoming)continue;
        profile[key]=profile[key] && !profile[key]!.includes(incoming) ? `${profile[key]}\n\n${incoming}` : profile[key] || incoming;
      }
      cards[targetIndex] = { ...target, description, ...(Object.keys(profile).length ? {profile} : {}) };
      cards = cards.filter(other => other.id !== card.id);
    } else {
      cards[index] = { ...card, name: source.name };
    }
    changed = true;
  }
  for (const cue of cues) {
    const index = cards.findIndex(card => normalizeCharacterName(card.name) === cue.name);
    if (index < 0) {
      cards.push({ id: crypto.randomUUID(), name: cue.name, description: '', sourceBlockId: cue.id, autoCreated: true });
      changed = true;
    } else {
      const card = cards[index];
      if (card.autoCreated && (!card.sourceBlockId || cueById.get(card.sourceBlockId)?.name !== cue.name)) {
        cards[index] = { ...card, sourceBlockId: cue.id };
        changed = true;
      }
    }
  }
  return changed ? { ...project, characters: cards } : project;
}
export function getScenes(blocks: ScriptBlock[]) {
  return blocks.flatMap((block, blockIndex) => block.type === 'scene'
    ? [{ id: block.id, title: block.text || 'Новая сцена', blockIndex }] : [])
    .map((scene, index) => ({ ...scene, number: index + 1 }));
}
export function getStatistics(input: Project | ScriptBlock[]) {
  const blocks = Array.isArray(input) ? input : input.blocks;
  const text = blocks.map(b => b.text).join('\n');
  const words = text.match(/[\p{L}\p{N}]+(?:[-’'][\p{L}\p{N}]+)*/gu)?.length ?? 0;
  // Approximation; explicit paragraphs and wrapped Courier lines both consume space.
  const lines = blocks.reduce((sum, b) => sum + b.text.split('\n').reduce((n, line) =>
    n + Math.max(1, Math.ceil(line.length / (b.type === 'dialogue' ? 35 : 60))), 0)
    + (['scene', 'action', 'transition'].includes(b.type) ? 1 : 0), 0);
  const pages = Math.max(1, Math.ceil(lines / 55));
  return { words, characters: text.length, scenes: getScenes(blocks).length,
    pages, minutes: Math.round(lines / 55 * 10) / 10,
    dialogues: blocks.filter(b => b.type === 'dialogue').length };
}
function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function validBlocks(value: unknown): value is ScriptBlock[] {
  if (!Array.isArray(value) || !value.length) return false;
  const ids = new Set<string>();
  return value.every(b => {
    if (!object(b) || typeof b.id !== 'string' || !b.id || ids.has(b.id)
      || typeof b.text !== 'string' || typeof b.type !== 'string' || !Object.hasOwn(BLOCK_LABELS, b.type)) return false;
    ids.add(b.id);
    if (b.runs !== undefined && (!Array.isArray(b.runs) || !b.runs.every(run => object(run) && typeof run.text === 'string'
      && ['bold', 'italic', 'underline', 'highlight'].every(key => run[key] === undefined || typeof run[key] === 'boolean'))
      || b.runs.map(run => run.text).join('') !== b.text)) return false;
    return ['bold', 'italic', 'underline'].every(k => b[k] === undefined || typeof b[k] === 'boolean')
      && ['note', 'marker'].every(k => b[k] === undefined || typeof b[k] === 'string');
  });
}
export function validateProject(value: unknown): Project {
  if (!object(value) || typeof value.id !== 'string' || !value.id || typeof value.title !== 'string'
    || typeof value.updatedAt !== 'string' || !Number.isFinite(Date.parse(value.updatedAt))
    || !validBlocks(value.blocks) || !Array.isArray(value.comments) || !Array.isArray(value.characters)
    || !Array.isArray(value.versions) || (value.strictFormatting !== undefined && typeof value.strictFormatting !== 'boolean')
    || (value.scriptAlignment !== undefined && value.scriptAlignment !== 'left' && value.scriptAlignment !== 'justify')
    || (value.screenplayView !== undefined && value.screenplayView !== 'continuous' && value.screenplayView !== 'pages'))
    throw new Error('Файл не содержит корректный проект KinoKIT.');
  const comments = validateComments(value.comments, value.blocks);
  if (!value.characters.every(c => object(c) && typeof c.id === 'string' && typeof c.name === 'string' && typeof c.description === 'string'
      && (c.sourceBlockId === undefined || typeof c.sourceBlockId === 'string')
      && (c.profile === undefined || (object(c.profile) && Object.entries(c.profile).every(([key,item]) => Object.hasOwn(CHARACTER_PROFILE_FIELDS,key) && typeof item === 'string')))
      && (c.autoCreated === undefined || typeof c.autoCreated === 'boolean'))
    || !value.versions.every(v => object(v) && typeof v.id === 'string' && typeof v.name === 'string'
      && typeof v.createdAt === 'string' && validBlocks(v.blocks)))
    throw new Error('В проекте повреждены комментарии, персонажи или версии.');
  const project = structuredClone(value) as unknown as Project;
  if (value.textFormats !== undefined && !validateTextFormats(value.textFormats)) throw new Error('В проекте повреждено форматирование текстовых полей.');
  project.comments = comments;
  if (value.screenplayExport !== undefined) project.screenplayExport = validateScreenplayExport(value.screenplayExport);
  if (value.development !== undefined) project.development = validateDevelopment(value.development);
  if (value.production !== undefined) project.production = validateProduction(value.production);
  if (value.director !== undefined) project.director = validateDirector(value.director);
  if (value.planning !== undefined) project.planning = validatePlanning(value.planning);
  if (value.shooting !== undefined) project.shooting = validateShooting(value.shooting);
  return project;
}
