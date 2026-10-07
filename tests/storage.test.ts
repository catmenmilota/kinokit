import { afterEach, describe, expect, it, vi } from 'vitest';
import { createProject } from '../src/domain';
import { loadProject, saveProject, STORAGE_KEY } from '../src/storage';
afterEach(() => vi.unstubAllGlobals());
describe('autosave', () => {
  it('restores saved work and returns null for an empty browser', () => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value) });
    expect(loadProject()).toBeNull();
    const project = createProject('Работа');
    saveProject(project);
    expect(loadProject()).toEqual(project);
    data.set(STORAGE_KEY, '{broken');
    expect(() => loadProject()).toThrow('Не удалось прочитать');
  });
  it('surfaces quota failure instead of reporting saved', () => {
    vi.stubGlobal('localStorage', { setItem: () => { throw new Error('QuotaExceededError'); } });
    expect(() => saveProject(createProject())).toThrow('Экспортируйте проект');
  });
});
