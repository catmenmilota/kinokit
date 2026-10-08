import type { Project, ScriptBlock } from './domain';

export interface ScreenplayExportSettings {
  sceneNumbers: boolean;
  dialogueNumbers: boolean;
  pageNumbers: boolean;
  header: string;
  footer: string;
}
export const DEFAULT_SCREENPLAY_EXPORT: ScreenplayExportSettings = {
  sceneNumbers: true, dialogueNumbers: false, pageNumbers: true, header: '', footer: '',
};
export function getScreenplayExportSettings(project: Project, fallback?: Partial<ScreenplayExportSettings>): ScreenplayExportSettings {
  return { ...DEFAULT_SCREENPLAY_EXPORT, ...fallback, ...project.screenplayExport };
}
export function validateScreenplayExport(value: unknown): ScreenplayExportSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Повреждены настройки экспорта сценария.');
  const settings = value as Record<string, unknown>;
  if (!['sceneNumbers', 'dialogueNumbers', 'pageNumbers'].every(key => typeof settings[key] === 'boolean')
    || !['header', 'footer'].every(key => typeof settings[key] === 'string' && settings[key].length <= 160 && !/[\r\n]/.test(settings[key])))
    throw new Error('Повреждены настройки экспорта сценария.');
  return { sceneNumbers: settings.sceneNumbers as boolean, dialogueNumbers: settings.dialogueNumbers as boolean,
    pageNumbers: settings.pageNumbers as boolean, header: settings.header as string, footer: settings.footer as string };
}
/** Derived markers are presentation only; screenplay text and rich runs stay intact. */
export function getScreenplayBlockNumbers(blocks: ScriptBlock[]): Map<string, { scene?: number; dialogue?: number }> {
  let scene = 0; let dialogue = 0;
  const numbers = new Map<string, { scene?: number; dialogue?: number }>();
  for (const block of blocks) {
    if (block.type === 'scene') numbers.set(block.id, { scene: ++scene });
    if (block.type === 'dialogue') numbers.set(block.id, { dialogue: ++dialogue });
  }
  return numbers;
}
