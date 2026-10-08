import { validateProject, type Project } from './domain';
export const STORAGE_KEY = 'kinokit.project.v1';
export const PROJECTS_KEY = 'kinokit.projects.v1';
interface ProjectLibrary { version: 1; activeId: string | null; projects: Project[] }
function readLibrary(): ProjectLibrary {
  const raw = localStorage.getItem(PROJECTS_KEY);
  if (!raw) {
    const legacy = localStorage.getItem(STORAGE_KEY);
    const project = legacy ? validateProject(JSON.parse(legacy)) : null;
    return { version: 1, activeId: project?.id ?? null, projects: project ? [project] : [] };
  }
  const value = JSON.parse(raw) as ProjectLibrary;
  if (!value || value.version !== 1 || !Array.isArray(value.projects)
    || (value.activeId !== null && typeof value.activeId !== 'string')) throw new Error('Повреждён список проектов.');
  const projects = value.projects.map(validateProject);
  if (new Set(projects.map(project => project.id)).size !== projects.length
    || (value.activeId !== null && !projects.some(project => project.id === value.activeId))) throw new Error('Повреждён список проектов.');
  return { version: 1, activeId: value.activeId, projects };
}
export function listProjects(): Project[] {
  try { return readLibrary().projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)); }
  catch { throw new Error('Не удалось прочитать список проектов. Сохранённые данные не изменены.'); }
}
export function loadProject(): Project | null {
  try {
    const library = readLibrary();
    return library.projects.find(project => project.id === library.activeId) ?? library.projects[0] ?? null;
  } catch { throw new Error('Не удалось прочитать локальные проекты. Сохранённые данные не изменены.'); }
}
export function saveProject(project: Project): void {
  try {
    const library = readLibrary();
    const next = validateProject(project);
    const index = library.projects.findIndex(item => item.id === next.id);
    if (index < 0) library.projects.push(next); else library.projects[index] = next;
    library.activeId = next.id;
    localStorage.setItem(PROJECTS_KEY, JSON.stringify(library));
  }
  catch { throw new Error('Не удалось сохранить проект: хранилище заполнено, заблокировано или данные повреждены. Экспортируйте текущую работу в .kinokit.'); }
}
export function deleteProject(id: string): void {
  const library = readLibrary();
  library.projects = library.projects.filter(project => project.id !== id);
  if (library.activeId === id) library.activeId = library.projects[0]?.id ?? null;
  try { localStorage.setItem(PROJECTS_KEY, JSON.stringify(library)); }
  catch { throw new Error('Не удалось удалить проект из хранилища браузера.'); }
}
