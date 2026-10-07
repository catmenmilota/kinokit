import type { Node as EditorNode } from '@tiptap/pm/model';

interface Endpoint { blockId: string | null; offset: number; index: number; position: number; text: string }
export interface EditorSelectionSnapshot { anchor: Endpoint; head: Endpoint; order: string[] }
function blocks(doc: EditorNode) {
  const result: { id: string; start: number; length: number; text: string }[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    result.push({ id: String(node.attrs.id ?? ''), start: pos + 1, length: node.content.size, text: node.textBetween(0,node.content.size,'\n','\n') });
    return false;
  });
  return result;
}
export function captureEditorSelection(doc: EditorNode, selection: { anchor: number; head: number }): EditorSelectionSnapshot {
  const rows = blocks(doc);
  const endpoint = (position: number): Endpoint => {
    const index = rows.findIndex(row => position >= row.start && position <= row.start + row.length);
    const row = rows[index];
    return { blockId: row?.id ?? null, offset: row ? position - row.start : 0, index, position, text: row?.text ?? '' };
  };
  return { anchor: endpoint(selection.anchor), head: endpoint(selection.head), order: rows.map(row => row.id) };
}
export function restoreEditorSelection(doc: EditorNode, snapshot: EditorSelectionSnapshot): { anchor: number; head: number } {
  const rows = blocks(doc);
  const endpoint = (point: Endpoint) => {
    const same = rows.find(row => row.id === point.blockId);
    if (same) {
      let offset = point.offset;
      if (point.text !== same.text) {
        let prefix = 0; let suffix = 0;
        while (prefix < Math.min(point.text.length,same.text.length) && point.text[prefix] === same.text[prefix]) prefix++;
        while (suffix < point.text.length-prefix && suffix < same.text.length-prefix
          && point.text[point.text.length-suffix-1] === same.text[same.text.length-suffix-1]) suffix++;
        const oldEnd = point.text.length-suffix;
        if (offset >= oldEnd) offset += same.text.length-point.text.length;
        else if (offset > prefix) offset = same.text.length-suffix;
      }
      return same.start + Math.max(0,Math.min(offset,same.length));
    }
    if (point.index >= 0) {
      for (let index = point.index + 1; index < snapshot.order.length; index++) {
        const after = rows.find(row => row.id === snapshot.order[index]);
        if (after) return after.start;
      }
      for (let index = point.index - 1; index >= 0; index--) {
        const before = rows.find(row => row.id === snapshot.order[index]);
        if (before) return before.start + before.length;
      }
    }
    return Math.max(0, Math.min(point.position, Math.max(0, doc.content.size - 1)));
  };
  return { anchor: endpoint(snapshot.anchor), head: endpoint(snapshot.head) };
}
