import type { Project } from './domain';

export type TaskStatus = 'todo' | 'doing' | 'done';
export type TaskPriority = 'low' | 'normal' | 'high';
export interface PlanningLink { sceneId: string | null; dayId: string | null }
export interface ProjectNote extends PlanningLink {
  id: string; title: string; text: string; color?: string; createdAt: string; updatedAt: string;
}
export interface ProjectTask extends PlanningLink {
  id: string; title: string; description: string; status: TaskStatus; priority: TaskPriority;
  assignee: string; dueDate: string; createdAt: string; updatedAt: string;
}
export interface PlanningData { notes: ProjectNote[]; tasks: ProjectTask[] }
export const TASK_STATUS_LABELS: Record<TaskStatus, string> = { todo: 'К выполнению', doing: 'В работе', done: 'Готово' };
export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> = { low: 'Низкий', normal: 'Обычный', high: 'Высокий' };
export function getPlanning(project: Project): PlanningData {
  return structuredClone(project.planning ?? { notes: [], tasks: [] });
}
export function createNote(title = 'Новая заметка'): ProjectNote {
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), title, text: '', sceneId: null, dayId: null, createdAt: now, updatedAt: now };
}
export function createTask(title = 'Новая задача'): ProjectTask {
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), title, description: '', status: 'todo', priority: 'normal', assignee: '', dueDate: '',
    sceneId: null, dayId: null, createdAt: now, updatedAt: now };
}
export function updateNote(data: PlanningData, id: string, patch: Partial<Omit<ProjectNote, 'id' | 'createdAt' | 'updatedAt'>>): PlanningData {
  return { ...data, notes: data.notes.map(note => note.id === id
    ? { ...note, ...patch, id: note.id, createdAt: note.createdAt, updatedAt: new Date().toISOString() } : note) };
}
export function updateTask(data: PlanningData, id: string, patch: Partial<Omit<ProjectTask, 'id' | 'createdAt' | 'updatedAt'>>): PlanningData {
  return { ...data, tasks: data.tasks.map(task => task.id === id
    ? { ...task, ...patch, id: task.id, createdAt: task.createdAt, updatedAt: new Date().toISOString() } : task) };
}
/** Move to a column before an optional target card, preserving all task content and stable IDs. */
export function placeTask(data: PlanningData, id: string, status: TaskStatus, beforeId?: string | null): PlanningData {
  const task = data.tasks.find(task => task.id === id);
  if (!task || beforeId === id) return data;
  const tasks = data.tasks.filter(task => task.id !== id);
  const beforeIndex = beforeId ? tasks.findIndex(task => task.id === beforeId && task.status === status) : -1;
  const lastTarget = tasks.reduce((last, task, index) => task.status === status ? index : last, -1);
  const position = beforeIndex >= 0 ? beforeIndex : lastTarget >= 0 ? lastTarget + 1 : tasks.length;
  tasks.splice(position, 0, { ...task, status, updatedAt: new Date().toISOString() });
  return { ...data, tasks };
}
export function moveTask(data: PlanningData, id: string, status: TaskStatus): PlanningData {
  return placeTask(data, id, status);
}
export function reorderTask(data: PlanningData, id: string, direction: -1 | 1): PlanningData {
  const task = data.tasks.find(task => task.id === id);
  if (!task) return data;
  const column = data.tasks.filter(other => other.status === task.status);
  const index = column.findIndex(other => other.id === id); const target = column[index + direction];
  if (!target) return data;
  const tasks = [...data.tasks];
  const from = tasks.findIndex(other => other.id === id); const to = tasks.findIndex(other => other.id === target.id);
  [tasks[from], tasks[to]] = [tasks[to], { ...task, updatedAt: new Date().toISOString() }];
  return { ...data, tasks };
}
export function reorderNote(data: PlanningData, id: string, direction: -1 | 1): PlanningData {
  const from = data.notes.findIndex(note => note.id === id); const to = from + direction;
  if (from < 0 || to < 0 || to >= data.notes.length) return data;
  const notes = [...data.notes];
  [notes[from], notes[to]] = [notes[to], { ...notes[from], updatedAt: new Date().toISOString() }];
  return { ...data, notes };
}
export function removeNote(data: PlanningData, id: string): PlanningData { return { ...data, notes: data.notes.filter(note => note.id !== id) }; }
export function removeTask(data: PlanningData, id: string): PlanningData { return { ...data, tasks: data.tasks.filter(task => task.id !== id) }; }
export function planningLinkWarnings(project: Project, link: PlanningLink): string[] {
  const warnings: string[] = [];
  if (link.sceneId !== null && !project.blocks.some(block => block.id === link.sceneId && block.type === 'scene'))
    warnings.push('Связанная сцена удалена или отсутствует. Связь сохранена; выберите другую сцену при необходимости.');
  if (link.dayId !== null && !project.production?.days.some(day => day.id === link.dayId))
    warnings.push('Связанная смена удалена или отсутствует. Связь сохранена; выберите другую смену при необходимости.');
  return warnings;
}
export function getPlanningWarnings(project: Project) {
  const data = project.planning ?? { notes: [], tasks: [] };
  return [...data.notes.map(note => ({ id: note.id, kind: 'note' as const, title: note.title, messages: planningLinkWarnings(project, note) })),
    ...data.tasks.map(task => ({ id: task.id, kind: 'task' as const, title: task.title, messages: planningLinkWarnings(project, task) }))]
    .filter(item => item.messages.length > 0);
}
export function isValidPlanningDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
function localToday(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
export function getPlanningStatistics(project: Project, today = localToday()) {
  const data = project.planning ?? { notes: [], tasks: [] };
  return { notes: data.notes.length, total: data.tasks.length,
    open: data.tasks.filter(task => task.status !== 'done').length,
    todo: data.tasks.filter(task => task.status === 'todo').length,
    doing: data.tasks.filter(task => task.status === 'doing').length,
    done: data.tasks.filter(task => task.status === 'done').length,
    overdue: isValidPlanningDate(today) ? data.tasks.filter(task => task.status !== 'done'
      && isValidPlanningDate(task.dueDate) && task.dueDate < today).length : 0,
    highPriority: data.tasks.filter(task => task.status !== 'done' && task.priority === 'high').length };
}
function record(value: unknown): value is Record<string, unknown> { return !!value && typeof value === 'object' && !Array.isArray(value); }
function links(value: Record<string, unknown>) {
  return ['sceneId', 'dayId'].every(key => value[key] === null || (typeof value[key] === 'string' && !!value[key]));
}
function timestamp(value: unknown) {
  return typeof value === 'string' && isValidPlanningDate(value.slice(0, 10)) && value[10] === 'T' && Number.isFinite(Date.parse(value));
}
function base(value: unknown): value is Record<string, unknown> {
  return record(value) && typeof value.id === 'string' && !!value.id && typeof value.title === 'string'
    && links(value) && timestamp(value.createdAt) && timestamp(value.updatedAt);
}
export function validatePlanning(value: unknown): PlanningData {
  if (!record(value) || !Array.isArray(value.notes) || !Array.isArray(value.tasks)
    || !value.notes.every(note => base(note) && typeof note.text === 'string' && (note.color === undefined || typeof note.color === 'string'))
    || !value.tasks.every(task => base(task) && ['description', 'assignee', 'dueDate'].every(key => typeof task[key] === 'string')
      && (task.dueDate === '' || isValidPlanningDate(task.dueDate as string))
      && typeof task.status === 'string' && Object.hasOwn(TASK_STATUS_LABELS, task.status)
      && typeof task.priority === 'string' && Object.hasOwn(TASK_PRIORITY_LABELS, task.priority)))
    throw new Error('Повреждены заметки или задачи проекта.');
  const all = [...value.notes, ...value.tasks];
  if (new Set(all.map(item => item.id)).size !== all.length) throw new Error('В заметках и задачах повторяются идентификаторы.');
  return structuredClone(value) as unknown as PlanningData;
}
