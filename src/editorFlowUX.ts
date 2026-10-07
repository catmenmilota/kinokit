import { Extension } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { canJoin } from '@tiptap/pm/transform';

/** Paragraph boundaries behave like a text editor, regardless of screenplay block kind. */
export const ordinaryTextEditing = Extension.create({
  name: 'ordinaryTextEditing',
  priority: 1100,
  addKeyboardShortcuts() {
    const join = (direction: -1 | 1) => {
      if (this.editor.view.composing) return false;
      return this.editor.commands.command(({ state, dispatch }) => {
        const { empty, $from } = state.selection;
        if (!empty) return false; // StarterKit handles deleting a selection.
        if ($from.depth !== 1 || !$from.parent.isTextblock) return false;
        if (direction === -1 && $from.parentOffset !== 0) return false;
        if (direction === 1 && $from.parentOffset !== $from.parent.content.size) return false;
        const boundary = direction === -1 ? $from.before() : $from.after();
        if (boundary <= 0 || boundary >= state.doc.content.size || !canJoin(state.doc, boundary)) return false;
        const point = state.doc.resolve(boundary);
        const left = point.nodeBefore; const right = point.nodeAfter;
        if (!left?.isTextblock || !right?.isTextblock) return false;
        if (dispatch) {
          const combine = (first: string, second: string) => [first, second].filter((value, index, all) => value && all.indexOf(value) === index).join('\n');
          const tr = state.tr.join(boundary);
          tr.setNodeMarkup(boundary - left.nodeSize, undefined, {
            ...left.attrs,
            note: combine(String(left.attrs.note ?? ''), String(right.attrs.note ?? '')),
            marker: combine(String(left.attrs.marker ?? ''), String(right.attrs.marker ?? '')),
          });
          tr.setSelection(TextSelection.create(tr.doc, boundary - 1));
          dispatch(tr.scrollIntoView());
        }
        return true;
      });
    };
    return { Backspace: () => join(-1), Delete: () => join(1) };
  },
});
