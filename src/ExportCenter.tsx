import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Project } from './domain';
import type { ShareScope } from './sharing';
import type { ScreenplayExportSettings } from './screenplayExportSettings';
import { downloadProject } from './io';
import { EXPORT_DEFINITIONS, EXPORT_PRESETS, createDefaultExportSettings, getAllowedExportDocuments, getExportChecklist, normalizeExportSettings, selectDetail, type ExportDocumentId, type ExportDocumentOptions, type ExportSettings } from './exportModel';
import { runProjectExport } from './exportEngine';
import './export-center.css';

interface ExportContextValue { openExport: (documents?: ExportDocumentId[], dayId?: string) => void }
const ExportContext = createContext<ExportContextValue | null>(null);
export function useExportCenter(): ExportContextValue {
  const context = useContext(ExportContext);
  if (!context) throw new Error('Окно экспорта недоступно в этом разделе.');
  return context;
}
export function ExportActions({ documents, dayId, label = 'Экспорт' }: { documents?: ExportDocumentId[]; dayId?: string; label?: string }) {
  const context = useContext(ExportContext);
  return <button type="button" className="outline-button export-launch" onClick={() => context?.openExport(documents, dayId)} disabled={!context} aria-haspopup="dialog"><span aria-hidden="true">↗</span>{label}</button>;
}
const formatNames = { docx: 'Word · DOCX', pdf: 'Печать · PDF', csv: 'Таблица · CSV' } as const;
const storageKey = (id: string) => `kinokit.export-options.v1.${id}`;
function compatibleFormat(settings: ExportSettings): ExportSettings {
  const selected = EXPORT_DEFINITIONS.filter(item => settings.documents.includes(item.id));
  if (selected.every(item => item.formats.includes(settings.format))) return settings;
  return { ...settings, format: (['pdf', 'docx', 'csv'] as const).find(format => selected.every(item => item.formats.includes(format))) ?? settings.format };
}
function readSettings(id: string, allowed: ExportDocumentId[]): ExportSettings {
  try { return normalizeExportSettings(JSON.parse(localStorage.getItem(storageKey(id)) ?? 'null'), allowed); }
  catch { return normalizeExportSettings(createDefaultExportSettings(), allowed); }
}

export function ExportProvider({ project, scopes, screenplayFallback, children, onError }: { project: Project; scopes?: ShareScope[]; screenplayFallback?: Partial<ScreenplayExportSettings>; children: ReactNode; onError?: (message: string) => void }) {
  const scopeKey = scopes?.join('|');
  const allowed = useMemo(() => getAllowedExportDocuments(scopes), [scopeKey]);
  const [settings, setSettings] = useState(() => readSettings(project.id, allowed));
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const dialog = useRef<HTMLDivElement>(null);
  const busyRef = useRef(false);
  const settingsProject = useRef(project.id);
  const close = useCallback(() => { if (!busyRef.current) setOpen(false); }, []);
  useEffect(() => { setSettings(readSettings(project.id, allowed)); setError(''); setNotice(''); }, [project.id, allowed]);
  useEffect(() => {
    if (settingsProject.current !== project.id) { settingsProject.current = project.id; return; }
    try { localStorage.setItem(storageKey(project.id), JSON.stringify(normalizeExportSettings(settings, allowed))); }
    catch { /* Export remains available when device storage is unavailable. */ }
  }, [project.id, settings, allowed]);
  useEffect(() => {
    if (!open) return;
    const old = document.body.style.overflow;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const background = [...document.body.children].filter((element): element is HTMLElement => element instanceof HTMLElement && !element.classList.contains('export-backdrop'));
    const inertState = background.map(element => ({ element, inert: element.inert }));
    background.forEach(element => { element.inert = true; });
    document.body.style.overflow = 'hidden';
    const panel = dialog.current;
    const focusable = () => [...(panel?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),summary,[tabindex="0"]') ?? [])].filter(element => element.getClientRects().length > 0);
    focusable()[0]?.focus();
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close(); return; }
      if (event.key !== 'Tab') return;
      const items = focusable(), first = items[0], last = items.at(-1);
      if (!first) { event.preventDefault(); return; }
      if (event.shiftKey && (document.activeElement === first || !panel?.contains(document.activeElement))) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !panel?.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', keyboard);
    return () => { document.body.style.overflow = old; inertState.forEach(({ element, inert }) => { element.inert = inert; }); document.removeEventListener('keydown', keyboard); if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true }); };
  }, [open, close]);
  const openExport = useCallback((documents?: ExportDocumentId[], dayId?: string) => {
    setSettings(previous => compatibleFormat(normalizeExportSettings({ ...previous, documents: documents ?? previous.documents, dayIds: documents ? (dayId ? [dayId] : []) : previous.dayIds }, allowed)));
    setError(''); setNotice(''); setOpen(true);
  }, [allowed]);
  const definitions = EXPORT_DEFINITIONS.filter(definition => allowed.includes(definition.id));
  const current = normalizeExportSettings(settings, allowed);
  const selected = definitions.filter(definition => current.documents.includes(definition.id));
  const unsupported = selected.filter(definition => !definition.formats.includes(current.format));
  const emptyParts = selected.filter(definition => !current.options[definition.id]?.parts.length);
  const checklist = getExportChecklist(project, current);
  const days = project.production?.days ?? [];
  const change = (patch: Partial<ExportSettings>) => { setSettings(previous => ({ ...previous, ...patch })); setError(''); setNotice(''); };
  const toggleDocument = (id: ExportDocumentId) => change({ documents: current.documents.includes(id) ? current.documents.filter(item => item !== id) : [...current.documents, id] });
  const toggleOption = (id: ExportDocumentId, key: keyof ExportDocumentOptions, value: string) => {
    const options = current.options[id] ?? { parts: [], fields: [] };
    change({ detail: current.detail, options: { ...current.options, [id]: { ...options, [key]: options[key].includes(value) ? options[key].filter(item => item !== value) : [...options[key], value] } } });
  };
  const save = () => {
    try { localStorage.setItem(storageKey(project.id), JSON.stringify(current)); }
    catch { setNotice('Не удалось сохранить настройки на устройстве. Экспорт доступен.'); }
  };
  const run = async () => {
    if (busyRef.current || !selected.length || unsupported.length || emptyParts.length) return;
    let printWindow: Window | null = null;
    if (current.format === 'pdf') {
      printWindow = window.open('', '_blank');
      if (!printWindow) { setError('Разрешите всплывающее окно для печати и повторите экспорт.'); return; }
      printWindow.document.title = 'КИНОКИТ · Подготовка документов';
      printWindow.document.body.textContent = 'Подготавливаем документы…';
    }
    busyRef.current = true; setBusy(true); setError(''); setNotice(''); save();
    try {
      await runProjectExport(project, current, { allowedDocuments: allowed, screenplayFallback, printWindow });
      setNotice(current.format === 'pdf' ? 'Документы открыты в окне печати. Выберите документ и сохраните его как PDF.' : selected.length > 1 ? 'Подготовлен архив с выбранными документами.' : 'Документ подготовлен.');
    } catch (cause) {
      printWindow?.close();
      const message = cause instanceof Error ? cause.message : 'Не удалось подготовить экспорт.';
      setError(message); onError?.(message);
    } finally { busyRef.current = false; setBusy(false); }
  };
  const backup = () => {
    try { downloadProject(project); setNotice('Резервная копия проекта подготовлена.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Не удалось сохранить проект.'); }
  };
  return <ExportContext.Provider value={{ openExport }}>{children}{open && createPortal(
    <div className="export-backdrop" onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <div className="export-center" ref={dialog} role="dialog" aria-modal="true" aria-labelledby="export-center-title" aria-busy={busy}>
        <header className="export-center-header"><div><small>КИНОКИТ · ДОКУМЕНТЫ</small><h2 id="export-center-title">Экспорт проекта</h2><p>{project.title}</p></div><button type="button" className="outline-button" aria-label="Закрыть экспорт" onClick={close} disabled={busy}>✕</button></header>
        <div className="export-center-content"><fieldset disabled={busy} className="export-center-form">
          <section className="export-settings-section"><h3>Для чего готовим документы</h3><div className="export-presets">{EXPORT_PRESETS.filter(preset => preset.documents.every(id => allowed.includes(id))).map(preset => <button type="button" key={preset.id} className="outline-button" title={preset.description} onClick={() => { const next = selectDetail({ ...current, documents: preset.documents, includeChecklist: true }, preset.detail ?? 'standard'); change(compatibleFormat({ ...next, options: { ...next.options, ...preset.options } })); }}>{preset.label}</button>)}</div><p className="export-help">Выберите готовый набор или настройте состав ниже. Любой пункт можно изменить.</p></section>
          <section className="export-settings-section"><h3>Формат и подробность</h3><div className="export-choice-grid"><label>Формат<select value={current.format} onChange={event => change({ format: event.target.value as ExportSettings['format'] })}>{Object.entries(formatNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label>Подробность<select value={current.detail} onChange={event => change(selectDetail(current, event.target.value as ExportSettings['detail']))}><option value="brief">Кратко — самое необходимое</option><option value="standard">Обычно — рабочий документ</option><option value="full">Подробно — все доступные поля</option></select></label></div><p className="export-help">Подробность выбирает разделы и поля. Затем их можно настроить вручную. Для нескольких документов Word и CSV скачивается архив; PDF печатается по документам.</p></section>
          <section className="export-settings-section"><div className="export-section-heading"><h3>Что экспортировать</h3><div className="export-inline-actions"><button type="button" className="outline-button" onClick={() => change({ documents: definitions.filter(item => item.formats.includes(current.format)).map(item => item.id) })}>Все в этом формате</button><button type="button" className="outline-button" onClick={() => change({ documents: [] })}>Снять выбор</button></div></div>{[...new Set(definitions.map(item => item.group))].map(group => <div className="export-document-group" key={group}><h4>{group}</h4><div className="export-document-grid">{definitions.filter(item => item.group === group).map(definition => <label className="export-check" key={definition.id}><input type="checkbox" checked={current.documents.includes(definition.id)} onChange={() => toggleDocument(definition.id)} /><span>{definition.label}{!definition.formats.includes(current.format) && <small>Выберите {definition.formats.map(format => formatNames[format]).join(' / ')}</small>}</span></label>)}</div></div>)}</section>
          {selected.map(definition => <details className="export-document-options" key={definition.id} open={selected.length === 1}><summary>{definition.label} — состав и поля</summary><div className="export-option-columns">{(['parts', 'fields'] as const).map(key => definition[key].length > 0 && <div key={key}><h4>{key === 'parts' ? 'Разделы документа' : 'Поля и столбцы'}</h4>{definition[key].map(option => <label className="export-check" key={option.id}><input type="checkbox" checked={current.options[definition.id]?.[key].includes(option.id) ?? false} onChange={() => toggleOption(definition.id, key, option.id)} /><span>{option.label}</span></label>)}</div>)}</div></details>)}
          {selected.some(item => ['schedule', 'calls', 'shooting', 'editing', 'progress', 'rentals', 'budget'].includes(item.id)) && <section className="export-settings-section"><h3>Съёмочные смены</h3><label className="export-check"><input type="checkbox" checked={current.dayIds.length === 0} onChange={() => change({ dayIds: [] })} /><span>Все смены</span></label>{days.length ? <div className="export-document-grid">{days.map((day, index) => <label className="export-check" key={day.id}><input type="checkbox" checked={current.dayIds.includes(day.id)} onChange={() => change({ dayIds: current.dayIds.includes(day.id) ? current.dayIds.filter(id => id !== day.id) : [...current.dayIds, day.id] })} /><span>Смена {index + 1} · {day.date || 'Дата не задана'}{day.location && <small>{day.location}</small>}</span></label>)}</div> : <p className="export-help">В проекте ещё нет съёмочных смен.</p>}<p className="export-help">Выбор смен применяется к документам со сменами. Пустой выбор означает все смены; остальные разделы экспортируются целиком.</p></section>}
          <section className="export-settings-section"><h3>Проверить перед передачей</h3><label className="export-check"><input type="checkbox" checked={current.includeChecklist} onChange={event => change({ includeChecklist: event.target.checked })} /><span>Включить подсказки и чек-лист в документы</span></label><p className="export-help">Подсказки основаны на заполненных данных. Состояние техники, контакты и условия передачи проверьте с командой.</p><ul className="export-checklist">{checklist.map(item => <li key={item.id} className={`export-checklist-${item.status}`}><span aria-hidden="true">{item.status === 'ok' ? '✓' : item.status === 'warning' ? '!' : 'i'}</span><div><b>{item.label}</b><p>{item.message}</p></div></li>)}</ul></section>
          {scopes === undefined && <section className="export-backup"><div><h3>Резервная копия</h3><p>Файл .kinokit сохраняет данные проекта для продолжения работы. Настройки состава документов на него не влияют.</p></div><button type="button" className="outline-button" onClick={backup}>Скачать .kinokit</button></section>}
        </fieldset></div>
        <footer className="export-center-footer"><div aria-live="polite">{emptyParts.length ? <p className="export-error">Выберите хотя бы один раздел в документах: {emptyParts.map(item => item.label).join(', ')}.</p> : error ? <p className="export-error" role="alert">{error}</p> : notice ? <p>{notice}</p> : unsupported.length ? <p className="export-error">В выбранном формате недоступны: {unsupported.map(item => item.label).join(', ')}.</p> : <p>{selected.length ? `Выбрано документов: ${selected.length}` : 'Выберите хотя бы один документ.'}</p>}</div><button type="button" className="gold-button" onClick={run} disabled={busy || !selected.length || unsupported.length > 0 || emptyParts.length > 0}>{busy ? 'Подготовка…' : current.format === 'pdf' ? 'Открыть печать / PDF' : 'Скачать документы'}</button></footer>
      </div>
    </div>, document.body)}</ExportContext.Provider>;
}
