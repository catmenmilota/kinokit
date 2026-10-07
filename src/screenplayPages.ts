import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';

interface PageBreak { pos: number; space: number; page: number; tail?: boolean }
interface PageState { enabled: boolean; revision: number; breaks: PageBreak[]; decorations: DecorationSet }
const pageKey = new PluginKey<PageState>('screenplayPages');
const CONTENT_HEIGHT = 981.25; // A4 at 96 dpi, 25 mm top and 12.5 mm bottom.
const PAGE_CHROME = 47.25 + 24 + 94.5;

export function refreshScreenplayPages(editor: Editor, enabled: boolean): void {
  if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(pageKey, { enabled }));
}
export const screenplayPages = Extension.create({
  name: 'screenplayPages',
  addProseMirrorPlugins() {
    return [new Plugin<PageState>({
      key: pageKey,
      state: {
        init: () => ({ enabled: false, revision: 0, breaks: [], decorations: DecorationSet.empty }),
        apply(tr, old) {
          const meta = tr.getMeta(pageKey) as { enabled?: boolean; breaks?: PageBreak[] } | undefined;
          if (meta?.enabled !== undefined) return { ...old, enabled: meta.enabled, revision: old.revision + 1, breaks: meta.enabled ? old.breaks : [],
            decorations: meta.enabled ? old.decorations.map(tr.mapping, tr.doc) : DecorationSet.empty };
          if (meta?.breaks) {
            const decorations = meta.breaks.map(point => Decoration.widget(point.pos, () => {
              const gap = document.createElement('div');
              gap.className = point.tail ? 'screenplay-page-tail' : 'screenplay-page-gap';
              gap.contentEditable = 'false'; gap.setAttribute('aria-hidden', 'true');
              gap.style.height = `${point.space + (point.tail ? 0 : PAGE_CHROME)}px`;
              gap.style.setProperty('--page-unused', `${point.space}px`);
              if (!point.tail) { const label = document.createElement('span'); label.textContent = `Страница ${point.page}`; gap.append(label); }
              return gap;
            }, { side: -1, key: `page-${point.page}-${point.pos}-${point.space}` }));
            return { ...old, breaks: meta.breaks, decorations: DecorationSet.create(tr.doc, decorations) };
          }
          return { ...old, decorations: old.decorations.map(tr.mapping, tr.doc) };
        },
      },
      props: { decorations: state => pageKey.getState(state)?.decorations },
      view(initialView) {
        let frame = 0; let disposed = false;
        const measure = (view: EditorView) => {
          if (disposed || !pageKey.getState(view.state)?.enabled || view.composing) return;
          const positions = new Map<string, number>();
          view.state.doc.descendants((node, pos) => { if (node.isTextblock) { positions.set(String(node.attrs.id), pos); return false; } });
          const article = view.dom.closest<HTMLElement>('.screenplay');
          const zoom = Number.parseFloat(article?.style.zoom || '1') || 1;
          const rows = Array.from(view.dom.querySelectorAll<HTMLElement>(':scope > p[data-block-id]'));
          const breaks: PageBreak[] = []; let used = 0; let page = 1;
          rows.forEach((row, index) => {
            const style = getComputedStyle(row);
            const size = row.getBoundingClientRect().height / zoom + Number.parseFloat(style.marginTop || '0') + Number.parseFloat(style.marginBottom || '0');
            // Keep a character cue or scene heading together with its next paragraph when it fits.
            const next = rows[index + 1];
            const keepNext = ['scene', 'character', 'parenthetical'].includes(row.dataset.kind || '') && next;
            const nextSize = keepNext && next ? next.getBoundingClientRect().height / zoom + Number.parseFloat(getComputedStyle(next).marginTop || '0') : 0;
            const needed = size + (size + nextSize <= CONTENT_HEIGHT ? nextSize : 0);
            const pos = positions.get(row.dataset.blockId || '');
            if (used > 0 && used + needed > CONTENT_HEIGHT && pos !== undefined) {
              breaks.push({ pos, space: Math.max(0, CONTENT_HEIGHT - used), page: ++page }); used = 0;
            }
            used += size;
          });
          breaks.push({ pos: view.state.doc.content.size, space: Math.max(0, CONTENT_HEIGHT - used), page, tail: true });
          const old = pageKey.getState(view.state)?.breaks ?? [];
          if (JSON.stringify(old) !== JSON.stringify(breaks)) view.dispatch(view.state.tr.setMeta(pageKey, { breaks }));
        };
        const schedule = (view: EditorView) => {
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(() => measure(view));
        };
        const observer = new ResizeObserver(() => schedule(initialView)); observer.observe(initialView.dom);
        return {
          update(view, previous) {
            if (view.state.doc !== previous.doc || pageKey.getState(view.state)?.revision !== pageKey.getState(previous)?.revision) schedule(view);
          },
          destroy() { disposed = true; cancelAnimationFrame(frame); observer.disconnect(); },
        };
      },
    })];
  },
});
