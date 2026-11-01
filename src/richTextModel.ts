import type { Project, ScriptRun } from './domain';

export type TextFormats = Record<string, ScriptRun[]>;
export type TextMark = 'bold' | 'italic' | 'underline';
export function compactTextRuns(runs: ScriptRun[]): ScriptRun[] {
  const result: ScriptRun[] = [];
  for (const run of runs) {
    if (!run.text) continue;
    const prior = result.at(-1);
    if (prior && !!prior.bold === !!run.bold && !!prior.italic === !!run.italic && !!prior.underline === !!run.underline) prior.text += run.text;
    else result.push({ text: run.text, ...(run.bold ? { bold: true } : {}), ...(run.italic ? { italic: true } : {}), ...(run.underline ? { underline: true } : {}) });
  }
  return result;
}
/** Rebase formatting around one contiguous edit; inserted text inherits the preceding character. */
export function resolveTextRuns(text: string, stored?: ScriptRun[]): ScriptRun[] {
  if (!stored?.length) return [{ text }];
  const previous = stored.map(run => run.text).join('');
  if (previous === text) return stored;
  let start = 0; while (start < previous.length && start < text.length && previous[start] === text[start]) start++;
  let end = 0; while (end < previous.length - start && end < text.length - start && previous[previous.length - end - 1] === text[text.length - end - 1]) end++;
  const chars = stored.flatMap(run => Array.from({ length: run.text.length }, (_, index) => ({ ...run, text: run.text[index] })));
  const inherited = chars[Math.max(0, start - 1)] ?? { text: '' };
  return compactTextRuns([...chars.slice(0, start), { ...inherited, text: text.slice(start, text.length - end) }, ...(end ? chars.slice(-end) : [])]);
}
export function markTextRuns(text: string, stored: ScriptRun[] | undefined, from: number, to: number, mark: TextMark): ScriptRun[] {
  const chars = resolveTextRuns(text, stored).flatMap(run => Array.from({ length: run.text.length }, (_, index) => ({ ...run, text: run.text[index] })));
  const enabled = !chars.slice(from, to).every(run => run[mark]);
  return compactTextRuns(chars.map((run, index) => index >= from && index < to ? { ...run, [mark]: enabled } : run));
}
export function validateTextFormats(value: unknown): value is TextFormats {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return entries.length <= 20000 && entries.every(([key, runs]) => key.length <= 200 && Array.isArray(runs) && runs.length <= 10000 && runs.every(run => run && typeof run === 'object' && typeof run.text === 'string' && ['bold', 'italic', 'underline'].every(mark => run[mark] === undefined || typeof run[mark] === 'boolean')));
}
export function fieldTextRuns(project: { textFormats?: TextFormats }, key: string, text: string): ScriptRun[] {
  return resolveTextRuns(text, project.textFormats?.[key]);
}
/** Report callers supply a field key; no inference from unrelated project text. */
export function textRunsHtml(runs: ScriptRun[]): string {
  return runs.map(run => {
    let text = run.text.replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]!));
    if (run.bold) text = `<strong>${text}</strong>`;
    if (run.italic) text = `<em>${text}</em>`;
    if (run.underline) text = `<u>${text}</u>`;
    return text;
  }).join('');
}
/** Keep redundant run text synchronized atomically with the authoritative plain fields. */
export function normalizeProjectTextFormats(project: Project): Project {
  if (!project.textFormats) return project;
  const fields = new Map<string,string>();
  const add = (prefix:string, object:unknown) => {
    if (!object || typeof object !== 'object') return;
    for (const [field,value] of Object.entries(object)) if (typeof value === 'string') fields.set(`${prefix}:${field}`,value);
  };
  for (const day of project.production?.days ?? []) {
    add(`production:${day.id}`,day); add(`production:${day.id}:custom`,day.customValues);
    if(day.lunch) add(`production:${day.id}:lunch`,day.lunch);
    for(const ref of day.scenes) { add(`production:${day.id}:${ref.blockId}`,ref); add(`production:${day.id}:${ref.blockId}:custom`,ref.customValues); }
    for(const ref of day.shots ?? []) { add(`production:${day.id}:${ref.shotId}`,ref); add(`production:${day.id}:${ref.shotId}:custom`,ref.customValues); }
  }
  for(const ref of project.production?.unassignedScenes ?? []) { add(`production:backlog:${ref.blockId}`,ref); add(`production:backlog:${ref.blockId}:custom`,ref.customValues); }
  for(const ref of project.production?.unassignedShots ?? []) { add(`production:backlog:${ref.shotId}`,ref); add(`production:backlog:${ref.shotId}:custom`,ref.customValues); }
  for(const item of [...(project.production?.budgetItems ?? []),...(project.production?.actualExpenses ?? [])]) add(`budget:${item.id}`,item);
  for(const shot of project.director?.shots ?? []) { add(`director:${shot.id}`,shot); add(`director:${shot.id}:cell`,shot.cells); }
  for(const note of project.planning?.notes ?? []) add(`notes:${note.id}`,note);
  for(const task of project.planning?.tasks ?? []) add(`tasks:${task.id}`,task);
  for(const take of project.shooting?.takes ?? []) add(`shooting:${take.id}`,take);
  for(const comment of project.comments) add(`comments:${comment.id}`,comment);
  for(const block of project.blocks) add(`screenplay:${block.id}`,block);
  for(const character of project.characters) { add(`development:character:${character.id}`,character); add(`development:character:${character.id}:profile`,character.profile); }
  if(project.development) {
    add('development',project.development); add('development:title',project.development.titlePage);
    for(const location of project.development.locations) add(`development:location:${location.id}`,location);
    for(const [id,card] of Object.entries(project.development.sceneCards)) add(`development:scene:${id}`,card);
  }
  const formats:TextFormats = {}; let changed = false;
  for(const [key,runs] of Object.entries(project.textFormats)) {
    const text=fields.get(key); if(text === undefined || !text) {changed=true; continue;}
    const rebased=resolveTextRuns(text,runs);
    if(!rebased.some(run => run.bold || run.italic || run.underline)) {changed=true; continue;}
    formats[key]=rebased; if(rebased !== runs) changed=true;
  }
  return changed ? {...project,textFormats:formats} : project;
}
