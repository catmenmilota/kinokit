import type { Project } from './domain';
import type { ShareScope } from './sharing';
import { emptyProduction, productionScenes, productionShots, sceneResourceWarnings, equipmentForDay, missingDayEquipment, missingDayLocations, castForDay, crewForDay } from './production';
import { bookingsForDay, validBookingDate } from './resourceTracking';

export type ExportDocumentId = 'screenplay' | 'director' | 'schedule' | 'calls' | 'budget' | 'shooting' | 'editing' | 'progress' | 'resources' | 'rentals' | 'notes' | 'tasks' | 'characters' | 'development' | 'cards' | 'locations' | 'documents' | 'statistics';
export type ExportFormat = 'docx' | 'pdf' | 'csv';
export type ExportDetail = 'brief' | 'standard' | 'full';
export interface ExportDocumentOptions { parts: string[]; fields: string[] }
export interface ExportSettings {
  format: ExportFormat; detail: ExportDetail; documents: ExportDocumentId[];
  options: Partial<Record<ExportDocumentId, ExportDocumentOptions>>; dayIds: string[]; includeChecklist: boolean;
}
export interface ExportDefinition {
  id: ExportDocumentId; label: string; group: string; formats: ExportFormat[];
  parts: { id: string; label: string }[]; fields: { id: string; label: string }[]; scope: ShareScope;
}
const labels: Record<string, string> = {
  overview: 'Сводка', details: 'Подробные записи', assignments: 'Назначения ресурсов', plan: 'План', actual: 'Фактические данные',
  cast: 'Актёры', crew: 'Съёмочная группа', equipment: 'Техника', locations: 'Локации', dialogue: 'Реплики и ремарки',
  storyboards: 'Раскадровки', title: 'Титульный лист', body: 'Основной текст', documents: 'Материалы и документы',
  contacts: 'Контакты', rates: 'Ставки и суммы', notes: 'Примечания', ids: 'Идентификаторы', dates: 'Даты и время',
  responsible: 'Ответственные', supplier: 'Поставщик и место получения', status: 'Состояние и статус', quantities: 'Количество',
  links: 'Ссылки и файлы', text: 'Текст и описание', technical: 'Технические параметры', duration: 'Хронометраж',
};
function definition(id: ExportDocumentId, label: string, group: string, scope: ShareScope, parts: string[], fields: string[]): ExportDefinition {
  return { id, label, group, scope, formats: id === 'screenplay' ? ['docx', 'pdf'] : ['docx', 'pdf', 'csv'],
    parts: parts.map(id => ({ id, label: labels[id] ?? id })), fields: fields.map(id => ({ id, label: labels[id] ?? id })) };
}
export const EXPORT_DEFINITIONS: ExportDefinition[] = [
  definition('screenplay', 'Сценарий', 'Сценарий и материалы', 'script', ['title', 'body'], ['text']),
  definition('director', 'Режиссёрский сценарий', 'Сценарий и материалы', 'director', ['overview', 'plan', 'dialogue', 'storyboards'], ['text', 'technical', 'duration', 'dialogue', 'storyboards', 'notes']),
  definition('characters', 'Персонажи', 'Сценарий и материалы', 'development', ['overview', 'details'], ['text', 'notes']),
  definition('development', 'Разработка', 'Сценарий и материалы', 'development', ['title', 'body', 'locations', 'documents'], ['text', 'notes', 'contacts', 'links']),
  definition('cards', 'Карточки сцен', 'Сценарий и материалы', 'development', ['overview', 'details'], ['text', 'status', 'notes']),
  definition('locations', 'Локации истории', 'Сценарий и материалы', 'development', ['overview', 'details'], ['text', 'notes']),
  definition('documents', 'Материалы проекта', 'Сценарий и материалы', 'development', ['overview', 'details'], ['text', 'links', 'notes']),
  definition('resources', 'Съёмочные ресурсы', 'Подготовка съёмок', 'production', ['cast', 'crew', 'equipment', 'locations', 'assignments'], ['text', 'contacts', 'rates', 'quantities', 'locations', 'dates']),
  definition('rentals', 'Техника и аренда', 'Подготовка съёмок', 'production', ['equipment', 'locations'], ['text', 'quantities', 'supplier', 'responsible', 'contacts', 'dates', 'locations', 'status', 'notes']),
  definition('schedule', 'Календарно-постановочный план', 'Подготовка съёмок', 'schedule', ['overview', 'plan', 'assignments'], ['text', 'dates', 'locations', 'duration', 'notes', 'quantities', 'contacts']),
  definition('calls', 'Вызывные листы', 'Подготовка съёмок', 'schedule', ['overview', 'cast', 'crew', 'equipment', 'locations'], ['dates', 'text', 'contacts', 'locations', 'notes', 'quantities']),
  definition('budget', 'Смета', 'Подготовка съёмок', 'budget', ['overview', 'details'], ['text', 'rates', 'quantities', 'dates', 'responsible', 'notes']),
  definition('shooting', 'Журнал съёмки', 'На съёмке', 'shooting', ['overview', 'actual'], ['text', 'dates', 'status', 'technical', 'links', 'notes', 'responsible']),
  definition('editing', 'Монтажные листы', 'На съёмке', 'shooting', ['overview', 'details'], ['text', 'dates', 'technical', 'duration', 'links', 'status', 'notes']),
  definition('progress', 'Выполнение КПП', 'На съёмке', 'shooting', ['overview', 'plan', 'actual'], ['text', 'dates', 'status', 'duration', 'notes']),
  definition('notes', 'Заметки', 'Проект и команда', 'notes', ['overview', 'details'], ['text', 'dates', 'status', 'notes']),
  definition('tasks', 'Задачи', 'Проект и команда', 'tasks', ['overview', 'details'], ['text', 'responsible', 'dates', 'status', 'notes']),
  definition('statistics', 'Статистика', 'Проект и команда', 'statistics', ['overview', 'details'], ['text', 'quantities', 'duration', 'rates', 'dates']),
];
export function getAllowedExportDocuments(scopes?: ShareScope[]): ExportDocumentId[] {
  return EXPORT_DEFINITIONS.filter(def => scopes === undefined || scopes.includes(def.scope)).map(def => def.id);
}
const briefParts = new Set(['overview', 'title', 'body']);
const briefFields = new Set(['text', 'dates', 'status', 'quantities']);
function detailOptions(def: ExportDefinition, detail: ExportDetail): ExportDocumentOptions {
  const parts = detail === 'full' ? def.parts : detail === 'standard' ? def.parts.filter(part => part.id !== 'storyboards' && part.id !== 'documents')
    : def.parts.filter(part => briefParts.has(part.id));
  return { parts: (parts.length ? parts : def.parts.slice(0, 1)).map(part => part.id),
    fields: def.fields.filter(field => detail === 'full' || (detail === 'brief' ? briefFields.has(field.id) : !['ids', 'storyboards'].includes(field.id))).map(field => field.id) };
}
export function selectDetail(settings: ExportSettings, detail: ExportDetail): ExportSettings {
  return { ...settings, detail, options: Object.fromEntries(EXPORT_DEFINITIONS.map(def => [def.id, detailOptions(def, detail)])) };
}
export function createDefaultExportSettings(): ExportSettings {
  return selectDetail({ format: 'pdf', detail: 'standard', documents: ['screenplay'], options: {}, dayIds: [], includeChecklist: false }, 'standard');
}
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
function strings(value: unknown, allowed?: string[]): string[] {
  return Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === 'string' && (!allowed || allowed.includes(item))))] : [];
}
export function normalizeExportSettings(value: unknown, allowed = getAllowedExportDocuments()): ExportSettings {
  const defaults = createDefaultExportSettings();
  const row = object(value) ? value : {};
  const detail: ExportDetail = ['brief', 'standard', 'full'].includes(String(row.detail)) ? row.detail as ExportDetail : defaults.detail;
  const settings = selectDetail(defaults, detail);
  settings.format = ['pdf', 'docx', 'csv'].includes(String(row.format)) ? row.format as ExportFormat : defaults.format;
  settings.documents = strings(row.documents ?? defaults.documents, allowed) as ExportDocumentId[];
  settings.dayIds = strings(row.dayIds).slice(0, 10000);
  settings.includeChecklist = row.includeChecklist === true;
  for (const def of EXPORT_DEFINITIONS) {
    const option = object(row.options) ? row.options[def.id] : undefined;
    if (object(option)) settings.options[def.id] = {
      parts: option.parts === undefined ? settings.options[def.id]!.parts : strings(option.parts, def.parts.map(part => part.id)),
      fields: option.fields === undefined ? settings.options[def.id]!.fields : strings(option.fields, def.fields.map(field => field.id)),
    };
    if (!allowed.includes(def.id)) delete settings.options[def.id];
  }
  return settings;
}
export interface ExportPreset {
  id: string; label: string; description: string; documents: ExportDocumentId[]; detail?: ExportDetail;
  options?: Partial<Record<ExportDocumentId, ExportDocumentOptions>>;
}
const rentalFields = ['text', 'quantities', 'supplier', 'responsible', 'contacts', 'dates', 'locations', 'status', 'notes'];
export const EXPORT_PRESETS: ExportPreset[] = [
  { id: 'rental-pickup', label: 'Получение техники', description: 'Количество, поставщик, даты и ответственный. Проверьте комплектацию при выдаче.', documents: ['rentals'], detail: 'full', options: { rentals: { parts: ['equipment'], fields: [...rentalFields] } } },
  { id: 'rental-return', label: 'Возврат в рентал', description: 'Список техники, даты и статус возврата. Состояние и комплект сверяются вручную.', documents: ['rentals'], detail: 'full', options: { rentals: { parts: ['equipment'], fields: [...rentalFields] } } },
  { id: 'schedule', label: 'План съёмок', description: 'КПП с назначениями и выполнением плана.', documents: ['schedule', 'progress'], detail: 'full' },
  { id: 'call-sheet', label: 'Документы на смену', description: 'Вызывные и КПП с контактами, временем и ресурсами.', documents: ['calls', 'schedule'], detail: 'standard' },
  { id: 'manual', label: 'Свой состав', description: 'Выберите документы, подпункты и поля вручную.', documents: [], detail: 'standard' },
];
export interface ExportChecklistItem { id: string; label: string; status: 'ok' | 'warning' | 'info'; message: string; documentId?: ExportDocumentId }
const minutes = (time: string): number | null => /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) : null;
function interval(start: string, end: string): number | null {
  const a = minutes(start), b = minutes(end); return a === null || b === null || a === b ? null : (b - a + 1440) % 1440;
}
/** This is a preparation aid, never a claim of legal or production readiness. */
export function getExportChecklist(project: Project, settings: ExportSettings): ExportChecklistItem[] {
  const result: ExportChecklistItem[] = [];
  const add = (id: string, label: string, status: ExportChecklistItem['status'], message: string, documentId?: ExportDocumentId) => result.push({ id, label, status, message, documentId });
  const data = project.production ?? emptyProduction();
  const selected = new Set(settings.documents);
  if (selected.has('rentals')) {
    const parts = settings.options.rentals?.parts ?? ['equipment', 'locations'];
    const fields = settings.options.rentals?.fields ?? rentalFields;
    const days = data.days.filter(day => settings.dayIds.includes(day.id));
    const bookingIds = settings.dayIds.length ? new Set(days.flatMap(day => [...bookingsForDay(day, data, 'equipment'), ...bookingsForDay(day, data, 'location')]).map(row => row.id)) : undefined;
    const rows = (data.resourceBookings ?? []).filter(row => row.status !== 'cancelled' && (!bookingIds || bookingIds.has(row.id)) && parts.includes(row.resourceType === 'equipment' ? 'equipment' : 'locations'));
    add('rental-count', 'Записи аренды', rows.length ? 'ok' : 'warning', `Записей: ${rows.length}${fields.includes('quantities') ? `; единиц техники: ${rows.filter(row => row.resourceType === 'equipment').reduce((sum, row) => sum + row.quantity, 0)}` : ''}.`, 'rentals');
    for (const row of rows) {
      const name = fields.includes('text') ? row.resourceName || 'Без названия' : `Запись аренды ${rows.indexOf(row) + 1}`; const missing: string[] = [];
      if (!row.supplier.trim()) missing.push('поставщик');
      if (!row.contact.trim()) missing.push('контакт');
      if (!row.responsible.trim()) missing.push('ответственный');
      if (!row.pickup.trim()) missing.push('место получения');
      if (!(row.quantity > 0)) missing.push('количество');
      if (!validBookingDate(row.startDate) || !validBookingDate(row.endDate) || row.startDate > row.endDate) missing.push('корректный период аренды');
      if (row.status === 'received' && !row.currentLocation.trim()) missing.push('текущее местонахождение');
      if (row.status === 'returned' && (!validBookingDate(row.returnedDate) || row.returnedDate < row.startDate)) missing.push('корректная дата возврата');
      const catalog = row.resourceType === 'equipment' ? data.equipment : data.locations ?? [];
      if (!catalog.some(item => item.id === row.resourceId)) missing.push('связь с каталогом');
      add(`rental-${row.id}`, name, missing.length ? 'warning' : 'ok', missing.length ? `Проверьте: ${missing.join(', ')}.` : 'Основные поля записи заполнены; сверка комплекта и состояния остаётся ручной.', 'rentals');
      if (row.status === 'received' && fields.includes('status')) add(`return-${row.id}`, `Возврат: ${name}`, 'info', `На руках. ${fields.includes('dates') ? `Согласуйте сдачу до ${row.endDate || 'указания даты'} и отметьте фактический возврат.` : 'Согласуйте сдачу и отметьте фактический возврат.'}`, 'rentals');
    }
    add('rental-manual', 'При выдаче и возврате', 'info', 'Сверьте серийные номера, комплектность, аксессуары, батареи и состояние; зафиксируйте расхождения в примечаниях. Журнал не заменяет акт рентала.', 'rentals');
  }
  if (['schedule', 'calls', 'progress'].some(id => selected.has(id as ExportDocumentId))) {
    const doc: ExportDocumentId = selected.has('calls') ? 'calls' : selected.has('schedule') ? 'schedule' : 'progress';
    const days = data.days.filter(day => !settings.dayIds.length || settings.dayIds.includes(day.id));
    const scenes = productionScenes(project), shots = productionShots(project);
    add('days-count', 'Выбранные смены', days.length ? 'ok' : 'warning', `Смен в документе: ${days.length}.`, doc);
    const seenScenes = new Set<string>(), seenShots = new Set<string>();
    for (const day of days) {
      const warnings: string[] = [];
      if (!validBookingDate(day.date)) warnings.push('дата смены');
      const shift = interval(day.start, day.end);
      if (shift === null) warnings.push('начало и конец смены');
      if (!day.location.trim() || !day.address.trim()) warnings.push('локация и адрес');
      if (!day.scenes.length && !day.shots?.length) warnings.push('сцены или кадры в плане');
      if (!day.lunch) warnings.push('обед');
      else {
        const lunch = interval(day.lunch.start, day.lunch.end);
        const offset = minutes(day.start) !== null && minutes(day.lunch.start) !== null ? (minutes(day.lunch.start)! - minutes(day.start)! + 1440) % 1440 : null;
        if (lunch === null || shift === null || offset === null || offset + lunch > shift) warnings.push('время обеда внутри смены');
      }
      for (const ref of day.scenes) {
        if (!scenes.some(scene => scene.blockId === ref.blockId)) warnings.push('ссылка на удалённую сцену');
        if (seenScenes.has(ref.blockId)) warnings.push('повторное назначение сцены'); seenScenes.add(ref.blockId);
        if (interval(ref.start, ref.end) === null) warnings.push('время сцены');
      }
      for (const ref of day.shots ?? []) {
        if (!shots.some(shot => shot.shotId === ref.shotId)) warnings.push('ссылка на удалённый кадр');
        if (seenShots.has(ref.shotId)) warnings.push('повторное назначение кадра'); seenShots.add(ref.shotId);
        if (interval(ref.start, ref.end) === null) warnings.push('время кадра');
      }
      if (missingDayEquipment(day, data, scenes).length || missingDayLocations(day, data, scenes).length) warnings.push('ресурсы, отсутствующие в каталоге');
      if (equipmentForDay(day, data, scenes).some(item => item.quantity <= 0)) warnings.push('количество техники');
      const messages = [...new Set(warnings)];
      const fields = settings.options[doc]?.fields ?? [];
      add(`day-${day.id}`, fields.includes('dates') ? `Смена ${day.date || 'без даты'}` : `Смена ${days.indexOf(day) + 1}`, messages.length ? 'warning' : 'ok', messages.length ? `Проверьте: ${messages.join(', ')}.` : 'Основные поля плана заполнены. Подтвердите договорённости с командой.', doc);
      if (selected.has('calls')) {
        const parts = settings.options.calls?.parts ?? [];
        const fields = settings.options.calls?.fields ?? [];
        const cast = parts.includes('cast') ? castForDay(day, data, scenes) : [];
        const crew = parts.includes('crew') ? crewForDay(day, data, scenes) : [];
        const incomplete = [...cast.map(row => ({ id: row.id, name: row.actor || row.character, contact: row.contact, call: row.call })), ...crew]
          .filter(row => (fields.includes('contacts') && !row.contact.trim()) || (fields.includes('dates') && minutes(day.callOverrides[row.id] ?? (row.call || day.start)) === null));
        if (incomplete.length) add(`calls-${day.id}`, 'Контакты и вызов', 'warning', fields.includes('text') ? `Уточните контакт или время вызова: ${incomplete.map(row => row.name || 'Без имени').join(', ')}.` : `Проверьте выбранные поля контактов и времени вызова: незаполненных записей ${incomplete.length}.`, 'calls');
        if ((parts.includes('cast') || parts.includes('crew')) && !cast.length && !crew.length) add(`people-${day.id}`, 'Участники смены', 'warning', 'Не найдены участники для выбранных разделов вызывного листа.', 'calls');
      }
    }
    for (const ref of data.sceneResources ?? []) {
      if (!days.some(day => day.scenes.some(scene => scene.blockId === ref.sceneId) || day.shots?.some(shot => shots.some(source => source.shotId === shot.shotId && source.sceneId === ref.sceneId)))) continue;
      const warnings = sceneResourceWarnings(project, ref);
      if (warnings.length && (settings.options[doc]?.parts.includes('assignments') || doc === 'calls')) add(`assignment-${ref.sceneId}`, 'Назначения на сцену', 'warning', settings.options[doc]?.fields.includes('text') ? warnings.join(' ') : `Проверьте ссылки на ресурсы: замечаний ${warnings.length}.`, doc);
    }
  }
  for (const id of settings.documents) {
    const def = EXPORT_DEFINITIONS.find(def => def.id === id);
    if (def && !def.formats.includes(settings.format)) add(`format-${id}`, def.label, 'warning', 'Для этого документа выбранный формат недоступен. Выберите PDF или DOCX.', id);
    if (!settings.options[id]?.parts.length) add(`parts-${id}`, def?.label ?? id, 'warning', 'Не выбраны подпункты документа.', id);
  }
  add('manual-review', 'Перед отправкой', 'info', 'Проверьте полученный файл, состав разделов и персональные данные получателей. Отсутствие предупреждений не подтверждает готовность документа.');
  return result;
}
