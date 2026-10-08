import { createContext, forwardRef, useContext, useLayoutEffect, useRef, type ReactNode, type TextareaHTMLAttributes } from 'react';
import type { Project, ScriptRun } from './domain';
import { markTextRuns, resolveTextRuns, type TextMark } from './richTextModel';
import './richText.css';

const Context = createContext<{ project: Project; onChange?: (next: Project) => void } | null>(null);
export function RichTextProvider({ project, onChange, children }: { project: Project; onChange?: (next: Project) => void; children: ReactNode }) {
  return <Context.Provider value={{ project, onChange }}>{children}</Context.Provider>;
}
export const RichTextField = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { formatKey: string; runs?: ScriptRun[]; onRunsChange?: (runs: ScriptRun[]) => void }>(function RichTextField({ formatKey, runs: localRuns, onRunsChange, ...props }, ref) {
  const context = useContext(Context); const input = useRef<HTMLTextAreaElement | null>(null); const overlay = useRef<HTMLDivElement | null>(null);
  const text = String(props.value ?? ''); const runs = resolveTextRuns(text, onRunsChange ? localRuns : context?.project.textFormats?.[formatKey]);
  const formatted = runs.some(run => run.bold || run.italic || run.underline);
  const disabled = props.readOnly || props.disabled || (!onRunsChange && !context?.onChange);
  const sync = () => {
    const field = input.current; const mirror = overlay.current; if (!field || !mirror) return;
    const css = getComputedStyle(field);
    for (const property of ['font-family','font-size','font-weight','font-style','line-height','letter-spacing','text-align','padding-top','padding-right','padding-bottom','padding-left','border-width','box-sizing','white-space','word-break']) mirror.style.setProperty(property, css.getPropertyValue(property));
    mirror.style.width = `${field.clientWidth}px`; mirror.style.height = `${field.clientHeight}px`; mirror.scrollTop = field.scrollTop; mirror.scrollLeft = field.scrollLeft;
  };
  useLayoutEffect(() => { sync(); const observer = new ResizeObserver(sync); if (input.current) observer.observe(input.current); return () => observer.disconnect(); }, [text, formatted]);
  const apply = (mark: TextMark) => {
    const field = input.current; if (!field || disabled) return;
    const from = field.selectionStart; const to = field.selectionEnd;
    if (from === to) { field.focus(); return; }
    const nextRuns = markTextRuns(text, runs, from, to, mark);
    if (onRunsChange) onRunsChange(nextRuns);
    else if (context?.onChange) context.onChange({ ...context.project, textFormats: { ...context.project.textFormats, [formatKey]: nextRuns } });
    requestAnimationFrame(() => { field.focus(); field.setSelectionRange(from, to); });
  };
  return <div className="rich-text-field"><div className="rich-text-toolbar" role="toolbar" aria-label="Форматирование выделенного текста">{(['bold','italic','underline'] as const).map(mark => <button key={mark} type="button" disabled={disabled} title={`${{bold:'Полужирный',italic:'Курсив',underline:'Подчёркнутый'}[mark]} — выделите текст (Ctrl+${{bold:'B',italic:'I',underline:'U'}[mark]})`} aria-label={{bold:'Полужирный',italic:'Курсив',underline:'Подчёркнутый'}[mark]} onMouseDown={event => event.preventDefault()} onClick={() => apply(mark)}><span style={{fontWeight:mark==='bold'?700:undefined,fontStyle:mark==='italic'?'italic':undefined,textDecoration:mark==='underline'?'underline':undefined}}>{{bold:'B',italic:'I',underline:'U'}[mark]}</span></button>)}</div><div className={`rich-text-surface ${formatted ? 'is-formatted' : ''}`}><textarea {...props} onChange={event => { if (onRunsChange) onRunsChange(resolveTextRuns(event.target.value, runs)); props.onChange?.(event); }} ref={field => { input.current = field; if (typeof ref === 'function') ref(field); else if (ref) ref.current = field; }} onScroll={event => { sync(); props.onScroll?.(event); }} onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && !event.altKey && ['b','i','u'].includes(event.key.toLowerCase()) && !disabled) { event.preventDefault(); apply(({b:'bold',i:'italic',u:'underline'} as const)[event.key.toLowerCase() as 'b'|'i'|'u']); } else props.onKeyDown?.(event); }}/>{formatted && <div ref={overlay} className="rich-text-mirror" aria-hidden="true">{runs.map((run,index) => <span key={index} style={{fontWeight:run.bold?700:undefined,fontStyle:run.italic?'italic':undefined,textDecoration:run.underline?'underline':undefined}}>{run.text}</span>)}{'\n'}</div>}</div></div>;
});
