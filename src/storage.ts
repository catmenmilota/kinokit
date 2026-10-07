import { validateProject, type Project } from './domain';
export const STORAGE_KEY = 'kinokit.project.v1';
export function loadProject(): Project | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? validateProject(JSON.parse(raw)) : null;
  } catch { throw new Error('Не удалось прочитать локальный проект. Импортируйте сохранённый файл .kinokit.'); }
}
export function saveProject(project: Project): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(project)); }
  catch { throw new Error('Автосохранение недоступно: хранилище браузера заполнено или заблокировано. Экспортируйте проект в файл.'); }
}
