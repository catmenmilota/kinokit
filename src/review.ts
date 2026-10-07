import type { Comment, CommentAnchor, Project, ScriptBlock } from './domain';

export interface CommentSelection { blockId: string; from: number; to: number }
function validOffset(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0; }
function record(value: unknown): value is Record<string, unknown> { return !!value && typeof value === 'object' && !Array.isArray(value); }

export function createCommentAnchors(blocks: ScriptBlock[], selections: CommentSelection[]): CommentAnchor[] {
  return selections.flatMap(selection => {
    const block = blocks.find(block => block.id === selection.blockId);
    if (!block || !validOffset(selection.from) || !validOffset(selection.to) || selection.to < selection.from || selection.to > block.text.length)
      throw new Error('Выделение комментария больше не соответствует тексту. Выделите диапазон заново.');
    return selection.to === selection.from ? [] : [{ ...selection, quote: block.text.slice(selection.from, selection.to), status: 'current' as const }];
  });
}
export function createRangeComment(text: string, anchors: CommentAnchor[]): Comment {
  if (!anchors.length || !text.trim()) throw new Error('Выделите текст и напишите комментарий.');
  return { id: crypto.randomUUID(), blockId: anchors[0].blockId, text, anchors: structuredClone(anchors),
    resolved: false, createdAt: new Date().toISOString() };
}
function reconcileAnchor(anchor: CommentAnchor, oldBlocks: Map<string, ScriptBlock>, newBlocks: Map<string, ScriptBlock>): CommentAnchor {
  const after = newBlocks.get(anchor.blockId);
  if (!after) return anchor.status === 'deleted' ? anchor : { ...anchor, status: 'deleted' };
  // A later undo/version restoration never silently approves an anchor already requiring review.
  if (anchor.status !== 'current') return anchor;
  const before = oldBlocks.get(anchor.blockId);
  if (!before || anchor.to > before.text.length || before.text.slice(anchor.from, anchor.to) !== anchor.quote)
    return { ...anchor, status: 'changed' };
  if (before.text === after.text) return anchor;
  const oldText = before.text; const newText = after.text;
  let prefix = 0;
  while (prefix < Math.min(oldText.length, newText.length) && oldText[prefix] === newText[prefix]) prefix++;
  let suffix = 0;
  while (suffix < oldText.length - prefix && suffix < newText.length - prefix
    && oldText[oldText.length - suffix - 1] === newText[newText.length - suffix - 1]) suffix++;
  let fullSuffix = 0;
  while (fullSuffix < Math.min(oldText.length, newText.length)
    && oldText[oldText.length - fullSuffix - 1] === newText[newText.length - fullSuffix - 1]) fullSuffix++;
  // Repeated text can slide an insertion/deletion across several equally plausible boundaries.
  // Conservatively widen that region; never search for a quote and pick an arbitrary occurrence.
  const editStart = Math.min(prefix, oldText.length - fullSuffix, newText.length - fullSuffix);
  const oldEditEnd = oldText.length - suffix;
  let from = anchor.from; let to = anchor.to;
  if (from === to && editStart === oldEditEnd && from === editStart) return { ...anchor, status: 'changed' };
  if (to <= editStart) {
    // The entire anchored range lies before every possible edit boundary.
  } else if (from >= oldEditEnd) {
    const delta = newText.length - oldText.length;
    from += delta; to += delta;
  } else return { ...anchor, status: 'changed' };
  if (from < 0 || to > newText.length || newText.slice(from, to) !== anchor.quote) return { ...anchor, status: 'changed' };
  return from === anchor.from && to === anchor.to ? anchor : { ...anchor, from, to };
}
export function reconcileCommentAnchors(comments: Comment[], oldblocks: ScriptBlock[], newblocks: ScriptBlock[]): Comment[] {
  const before = new Map(oldblocks.map(block => [block.id, block]));
  const after = new Map(newblocks.map(block => [block.id, block]));
  return comments.map(comment => {
    if (!comment.anchors?.length) return comment;
    const anchors = comment.anchors.map(anchor => reconcileAnchor(anchor, before, after));
    return anchors.some((anchor, index) => anchor !== comment.anchors![index]) ? { ...comment, anchors } : comment;
  });
}
export function validateComments(value: unknown, blocks: ScriptBlock[]): Comment[] {
  const texts = new Map(blocks.map(block => [block.id, block.text]));
  if (!Array.isArray(value) || !value.every(comment => record(comment) && typeof comment.id === 'string' && !!comment.id
    && typeof comment.blockId === 'string' && !!comment.blockId && typeof comment.text === 'string' && typeof comment.createdAt === 'string'
    && (comment.resolved === undefined || typeof comment.resolved === 'boolean')
    && (comment.anchors === undefined || (Array.isArray(comment.anchors) && comment.anchors.every(anchor => {
      if (!record(anchor) || typeof anchor.blockId !== 'string' || !anchor.blockId || !validOffset(anchor.from) || !validOffset(anchor.to)
        || anchor.to < anchor.from || typeof anchor.quote !== 'string' || typeof anchor.status !== 'string'
        || !['current', 'changed', 'deleted'].includes(anchor.status)) return false;
      const text = texts.get(anchor.blockId);
      return anchor.status !== 'current' || text === undefined || (anchor.to <= text.length && text.slice(anchor.from, anchor.to) === anchor.quote);
    })))) || new Set(value.map(comment => comment.id)).size !== value.length)
    throw new Error('В проекте повреждены комментарии или привязки к выделенному тексту.');
  return structuredClone(value) as Comment[];
}
export function getReviewStatistics(project: Project) {
  const blockIds = new Set(project.blocks.map(block => block.id));
  return { total: project.comments.length, open: project.comments.filter(comment => !comment.resolved).length,
    resolved: project.comments.filter(comment => comment.resolved).length,
    range: project.comments.filter(comment => Boolean(comment.anchors?.length)).length,
    commentsNeedingReview: project.comments.filter(comment => comment.anchors?.length
      ? comment.anchors.some(anchor => anchor.status !== 'current' || !blockIds.has(anchor.blockId)) : !blockIds.has(comment.blockId)).length };
}
