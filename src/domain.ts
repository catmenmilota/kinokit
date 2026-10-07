export const BLOCK_LABELS = {
  scene: 'Место и время', action: 'Описание действия', character: 'Имя персонажа',
  dialogue: 'Реплика', lyrics: 'Лирика', parenthetical: 'Ремарка', title: 'Титр', transition: 'Переход',
} as const;
export type BlockType = keyof typeof BLOCK_LABELS;
export const NEXT_BLOCK_TYPE: Record<BlockType, BlockType> = {
  scene: 'action', action: 'action', character: 'dialogue', dialogue: 'character',
  lyrics: 'lyrics', parenthetical: 'dialogue', title: 'action', transition: 'scene',
};
export interface ScriptBlock {
  id: string; type: BlockType; text: string; bold?: boolean; italic?: boolean;
  underline?: boolean; note?: string; marker?: string;
}
export interface Comment { id: string; blockId: string; text: string; createdAt: string }
export interface Character { id: string; name: string; description: string }
export interface Version { id: string; name: string; createdAt: string; blocks: ScriptBlock[] }
export interface Project {
  id: string; title: string; blocks: ScriptBlock[]; comments: Comment[];
  characters: Character[]; versions: Version[]; updatedAt: string; strictFormatting?: boolean;
}
export function createBlock(type: BlockType = 'action', text = ''): ScriptBlock {
  return { id: crypto.randomUUID(), type, text };
}
export function createProject(title = 'Новый сценарий'): Project {
  return { id: crypto.randomUUID(), title, blocks: [createBlock('scene')], comments: [],
    characters: [], versions: [], updatedAt: new Date().toISOString(), strictFormatting: true };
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
    return ['bold', 'italic', 'underline'].every(k => b[k] === undefined || typeof b[k] === 'boolean')
      && ['note', 'marker'].every(k => b[k] === undefined || typeof b[k] === 'string');
  });
}
export function validateProject(value: unknown): Project {
  if (!object(value) || typeof value.id !== 'string' || !value.id || typeof value.title !== 'string'
    || typeof value.updatedAt !== 'string' || !Number.isFinite(Date.parse(value.updatedAt))
    || !validBlocks(value.blocks) || !Array.isArray(value.comments) || !Array.isArray(value.characters)
    || !Array.isArray(value.versions) || (value.strictFormatting !== undefined && typeof value.strictFormatting !== 'boolean'))
    throw new Error('Файл не содержит корректный проект KinoKIT.');
  const ids = new Set(value.blocks.map(b => b.id));
  if (!value.comments.every(c => object(c) && typeof c.id === 'string' && typeof c.blockId === 'string'
    && ids.has(c.blockId) && typeof c.text === 'string' && typeof c.createdAt === 'string')
    || !value.characters.every(c => object(c) && typeof c.id === 'string' && typeof c.name === 'string' && typeof c.description === 'string')
    || !value.versions.every(v => object(v) && typeof v.id === 'string' && typeof v.name === 'string'
      && typeof v.createdAt === 'string' && validBlocks(v.blocks)))
    throw new Error('В проекте повреждены комментарии, персонажи или версии.');
  return structuredClone(value) as unknown as Project;
}
