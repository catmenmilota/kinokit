import type { Project } from './domain';
import { ExportActions } from './ExportCenter';
import { usePreferences } from './preferences';
import { getScreenplayExportSettings, type ScreenplayExportSettings } from './screenplayExportSettings';

export default function ScreenplayExportPanel({ project, onChange }: { project: Project; onChange: (project: Project) => void }) {
  const [preferences] = usePreferences();
  const settings = getScreenplayExportSettings(project, { sceneNumbers: preferences.showSceneNumbers, dialogueNumbers: preferences.showDialogueNumbers });
  const update = (patch: Partial<ScreenplayExportSettings>) => onChange({ ...project, screenplayExport: { ...settings, ...patch } });
  return <section className="dev-sheet screenplay-export-settings">
    <div className="dev-section-header"><h3>Экспорт литературного сценария</h3><ExportActions documents={['screenplay']}/></div>
    {([['sceneNumbers', 'Нумеровать сцены'], ['dialogueNumbers', 'Нумеровать реплики'], ['pageNumbers', 'Нумеровать страницы']] as const).map(([key, label]) =>
      <label className="dev-checkbox" key={key}><input type="checkbox" checked={settings[key]} onChange={event => update({ [key]: event.target.checked })}/>{label}</label>)}
    <div className="dev-form-grid">
      <label>Верхний колонтитул<input maxLength={160} value={settings.header} placeholder="Название проекта · версия" onChange={event => update({ header: event.target.value })}/></label>
      <label>Нижний колонтитул<input maxLength={160} value={settings.footer} placeholder="Автор · контакты" onChange={event => update({ footer: event.target.value })}/></label>
    </div>
    <p className="dev-caption">DOCX и печатный экспорт используют эти настройки. Титульный лист без номеров и колонтитулов; сценарий начинается со страницы 1. Номера сцен и реплик не изменяют текст. В строгом формате используется Courier New 12 pt.</p>
  </section>;
}
