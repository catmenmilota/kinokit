import { Document, Packer, PageOrientation } from 'docx';
import type { Project } from './domain';
import { emptyProduction, productionScenes, resourcesForScene } from './production';
import { bookingStatus, bookingsForDay, validBookingDate, type ResourceBooking } from './resourceTracking';
import { reportDocxFooter, reportDocxSection, reportDocxTitle, reportHtml, type ReportSection } from './reportDesign';

const title = 'Журнал техники и аренды';
const dateLabel = (value: string) => validBookingDate(value) ? `${value.slice(8, 10)}.${value.slice(5, 7)}.${value.slice(0, 4)}` : value || '—';
const headers = ['№', 'Тип', 'Название', 'Количество', 'У кого взято', 'Контакт поставщика', 'Где получить', 'Где находится сейчас', 'Ответственный', 'С какой даты', 'До какой даты включительно', 'Фактически возвращено', 'Статус', 'Примечания', 'Смены в периоде', 'Связь с каталогом'];

function entries(project: Project) {
  const data = project.production ?? emptyProduction();
  return (data.resourceBookings ?? []).map((booking, index) => {
    const catalog = booking.resourceType === 'equipment' ? data.equipment : data.locations ?? [];
    const resource = catalog.find(item => item.id === booking.resourceId);
    const name = resource?.name || booking.resourceName || 'Без названия';
    const shifts = data.days.flatMap((day, dayIndex) => bookingsForDay(day, data, booking.resourceType).some(row => row.id === booking.id)
      ? [`Смена ${dayIndex + 1} · ${dateLabel(day.date)}`] : []);
    const catalogStatus = resource ? 'В общем каталоге' : 'Ресурс отсутствует в каталоге; не участвует в назначениях и смете';
    return { booking, number: index + 1, name, shifts, catalogStatus, missing: !resource };
  });
}

function rowValues(booking: ResourceBooking, number: number, name: string, shifts: string[], catalogStatus: string): string[] {
  return [String(number), booking.resourceType === 'equipment' ? 'Техника' : 'Аренда площадки', name, String(booking.quantity),
    booking.supplier, booking.contact, booking.pickup, booking.currentLocation, booking.responsible, booking.startDate, booking.endDate,
    booking.returnedDate, bookingStatus[booking.status], booking.notes, shifts.join('\n'), catalogStatus];
}

export function resourceTrackingReportSections(project: Project): ReportSection[] {
  const all = entries(project);
  const rows = all.map(({ booking, number, name, missing }) => [String(number), `${name}${missing ? '\nНет в каталоге' : ''}`,
    String(booking.quantity), `${dateLabel(booking.startDate)} → ${dateLabel(booking.endDate)}`, bookingStatus[booking.status], booking.responsible]);
  const result: ReportSection[] = [{ heading: `Все записи · ${all.length}`, header: true, numericColumns: [2], columnWidths: [5, 28, 9, 24, 16, 18],
    rows: [['№', 'Техника / площадка', 'Кол-во', 'Период включительно', 'Статус', 'Ответственный'], ...rows] }];
  if (!all.length) result.push({ heading: 'Журнал пуст', rows: [['В проекте пока нет записей техники и аренды.']] });
  for (const { booking, number, name, shifts, catalogStatus, missing } of all) {
    result.push({ heading: `${number}. ${name}`, columnWidths: [28, 72], rows: [
      ['Тип / количество', `${booking.resourceType === 'equipment' ? 'Техника' : 'Аренда площадки'} · ${booking.quantity}`],
      ['Статус', bookingStatus[booking.status]],
      ['Период включительно', `${dateLabel(booking.startDate)} → ${dateLabel(booking.endDate)}`],
      ['Фактически возвращено', dateLabel(booking.returnedDate)], ['У кого взято', booking.supplier], ['Контакт поставщика', booking.contact],
      ['Где получить', booking.pickup], ['Где находится сейчас', booking.currentLocation], ['Ответственный', booking.responsible],
      ['Комплектация и примечания', booking.notes], ['Связь с каталогом', catalogStatus],
      ['Смены в периоде', shifts.length ? `${shifts.join('\n')}${missing ? '\nСовпадение по датам; ресурс отсутствует в каталоге.' : ''}` : 'Нет'],
    ] });
  }
  result.push({ heading: 'Как читать журнал', rows: [[
    'Выгружены все записи проекта, включая возвращённые и отменённые. Поиск и фильтры экрана не ограничивают документ. '
    + 'Смены связаны по плановому периоду включительно; отменённая запись не связывается со сменами. Факт возврата не сокращает исторический плановый период. '
    + 'Смета учитывает ставки каталога на съёмочные смены; залоги и расходы вне КПП оформляются отдельными статьями. Это рабочий журнал, а не акт приёма-передачи.',
  ]] });
  return result;
}

function download(project: Project, blob: Blob, extension: string, suffix = 'техника и аренда'): void {
  const safeTitle = project.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'КИНОКИТ';
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = `${safeTitle} — ${suffix}.${extension}`;
  link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportResourceTrackingCsv(project: Project): void {
  const cell = (value: string) => `"${(/^\s*[=+@-]/.test(value) ? `'${value}` : value).replace(/"/g, '""')}"`;
  const rows = [headers, ...entries(project).map(({ booking, number, name, shifts, catalogStatus }) => rowValues(booking, number, name, shifts, catalogStatus))];
  download(project, new Blob(['\uFEFF', rows.map(row => row.map(cell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), 'csv');
}

export async function exportResourceTrackingDocx(project: Project): Promise<void> {
  const document = new Document({ creator: 'КИНОКИТ', title: `${project.title} — ${title}`, styles: { default: { document: { run: { font: 'Arial', size: 19 } } } },
    sections: [{ properties: { page: { size: { width: 16838, height: 11906, orientation: PageOrientation.LANDSCAPE }, margin: { top: 850, bottom: 850, left: 850, right: 850 } } },
      footers: { default: reportDocxFooter(project.title) }, children: [...reportDocxTitle(title, project.title), ...resourceTrackingReportSections(project).flatMap(reportDocxSection)] }] });
  download(project, await Packer.toBlob(document), 'docx');
}

export function printResourceTracking(project: Project): void {
  const popup = window.open('', '_blank', 'width=1100,height=800');
  if (!popup) throw new Error('Разрешите всплывающее окно для печати журнала техники и аренды.');
  popup.document.write(reportHtml(title, project.title, resourceTrackingReportSections(project), true));
  popup.document.close(); popup.focus();
}

const catalogTitle = 'Каталоги команды и ресурсов';
const rateLabel = (value: number) => value.toLocaleString('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 2 });
export function resourceCatalogReportSections(project: Project, includeIds = false): ReportSection[] {
  const data = project.production ?? emptyProduction();
  const sections: ReportSection[] = [
    { heading: 'Актёры', header: true, numericColumns: [4], rows: [['Персонаж', 'Актёр', 'Контакт', 'Вызов по умолчанию', 'Ставка за смену', ...(includeIds ? ['ID'] : [])],
      ...data.roster.map(row => [row.character, row.actor, row.contact, row.call, rateLabel(row.rate), ...(includeIds ? [row.id] : [])])] },
    { heading: 'Съёмочная группа', header: true, numericColumns: [4], rows: [['Должность', 'Имя', 'Контакт', 'Вызов по умолчанию', 'Ставка за смену', ...(includeIds ? ['ID'] : [])],
      ...data.crew.map(row => [row.role, row.name, row.contact, row.call, rateLabel(row.rate), ...(includeIds ? [row.id] : [])])] },
    { heading: 'Техника', header: true, numericColumns: [1, 2], rows: [['Название', 'Количество в каталоге', 'Ставка за единицу / смену', ...(includeIds ? ['ID'] : [])],
      ...data.equipment.map(row => [row.name, String(row.quantity), rateLabel(row.rate), ...(includeIds ? [row.id] : [])])] },
    { heading: 'Локации', header: true, numericColumns: [2], rows: [['Название', 'Адрес', 'Ставка за единицу / смену', ...(includeIds ? ['ID'] : [])],
      ...(data.locations ?? []).map(row => [row.name, row.address, rateLabel(row.rate), ...(includeIds ? [row.id] : [])])] },
  ];
  const scenes = productionScenes(project);
  const sceneIds = [...new Set([...scenes.map(scene => scene.blockId), ...(data.sceneResources ?? []).map(row => row.sceneId)])];
  const named = (name: string, id: string) => `${name || 'Без названия'}${includeIds ? ` [${id}]` : ''}`;
  const missing = (id: string) => includeIds ? `Нет в каталоге [${id}]` : 'Нет в каталоге';
  for (const sceneId of sceneIds) {
    const scene = scenes.find(row => row.blockId === sceneId);
    const assigned = resourcesForScene(project, sceneId);
    const refs = data.sceneResources?.find(row => row.sceneId === sceneId);
    const actorName = (row: typeof data.roster[number]) => named([row.character, row.actor].filter(Boolean).join(' · '), row.id);
    const crewName = (row: typeof data.crew[number]) => named([row.role, row.name].filter(Boolean).join(' · '), row.id);
    // Effective assignments come from the shared model. Keep unresolved explicit references visible too.
    const cast = scene ? assigned.cast.map(actorName) : (refs?.castIds ?? []).map(id => {
      const row = data.roster.find(item => item.id === id); return row ? actorName(row) : missing(id);
    });
    const crew = scene ? assigned.crew.map(crewName) : (refs?.crewIds ?? []).map(id => {
      const row = data.crew.find(item => item.id === id); return row ? crewName(row) : missing(id);
    });
    if (scene) {
      (refs?.castIds ?? []).filter(id => !data.roster.some(row => row.id === id)).forEach(id => cast.push(missing(id)));
      (refs?.crewIds ?? []).filter(id => !data.crew.some(row => row.id === id)).forEach(id => crew.push(missing(id)));
    }
    const equipment = (refs?.equipment ?? []).map(ref => {
      const item = data.equipment.find(row => row.id === ref.equipmentId);
      return `${item ? named(item.name, item.id) : missing(ref.equipmentId)} × ${ref.quantity}`;
    });
    const locations = (refs?.locationRentals ?? []).map(ref => {
      const item = (data.locations ?? []).find(row => row.id === ref.locationId);
      return `${item ? named(item.name, item.id) : missing(ref.locationId)} × ${ref.quantity}`;
    });
    sections.push({ heading: scene ? `Назначения · сцена ${scene.number}: ${scene.title}` : (includeIds ? `Назначения · удалённая сцена [${sceneId}]` : 'Назначения · удалённая сцена'),
      columnWidths: [25, 75], rows: [
        ['Сцена', scene ? `${scene.number}. ${scene.title}${includeIds ? ` [${sceneId}]` : ''}` : (includeIds ? `Сцена отсутствует [${sceneId}]` : 'Удалённая сцена')],
        ['Актёры', cast.join('\n') || 'Не назначены'], ['Съёмочная группа', crew.join('\n') || 'Не назначена'],
        ['Техника', equipment.join('\n') || 'Не назначена'], ['Локации', locations.join('\n') || 'Не назначены'],
        ['Замечания', assigned.warnings.join('\n') || 'Нет'],
      ] });
  }
  sections.push({ heading: 'Пояснения', rows: [[
    'Полные каталоги и назначения сцен текущего проекта. Вызов в каталоге — значение по умолчанию: конкретное время вызова уточняется в вызывном листе смены. '
    + 'При отсутствии ручного выбора актёры определяются по персонажам сцены, съёмочная группа наследуется из каталога. '
    + 'Отсутствующие ссылки сохранены и отмечены; они не участвуют в расчётах. Аренда по датам и назначения на конкретные смены выгружаются в журнале аренды и документах КПП.',
  ]] });
  return sections;
}

export function exportResourceCatalogCsv(project: Project): void {
  const cell = (value: string) => `"${(/^\s*[=+@-]/.test(value) ? `'${value}` : value).replace(/"/g, '""')}"`;
  const rows = [[catalogTitle, project.title], ...resourceCatalogReportSections(project, true).flatMap(section => [[], [section.heading], ...section.rows])];
  download(project, new Blob(['\uFEFF', rows.map(row => row.map(cell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), 'csv', 'каталоги и назначения');
}

export async function exportResourceCatalogDocx(project: Project): Promise<void> {
  const document = new Document({ creator: 'КИНОКИТ', title: `${project.title} — ${catalogTitle}`, styles: { default: { document: { run: { font: 'Arial', size: 19 } } } },
    sections: [{ properties: { page: { size: { width: 16838, height: 11906, orientation: PageOrientation.LANDSCAPE }, margin: { top: 850, bottom: 850, left: 850, right: 850 } } },
      footers: { default: reportDocxFooter(project.title) }, children: [...reportDocxTitle(catalogTitle, project.title), ...resourceCatalogReportSections(project).flatMap(reportDocxSection)] }] });
  download(project, await Packer.toBlob(document), 'docx', 'каталоги и назначения');
}

export function printResourceCatalog(project: Project): void {
  const popup = window.open('', '_blank', 'width=1100,height=800');
  if (!popup) throw new Error('Разрешите всплывающее окно для печати каталогов.');
  popup.document.write(reportHtml(catalogTitle, project.title, resourceCatalogReportSections(project), true));
  popup.document.close(); popup.focus();
}

export async function exportResourceTrackingXlsx(project: Project): Promise<void> {
  const { downloadXlsx, reportXlsxSheets } = await import('./xlsx');
  await downloadXlsx(`${project.title} — техника и аренда`, reportXlsxSheets(resourceTrackingReportSections(project)));
}

export async function exportResourceCatalogXlsx(project: Project): Promise<void> {
  const { downloadXlsx, reportXlsxSheets } = await import('./xlsx');
  await downloadXlsx(`${project.title} — каталоги`, reportXlsxSheets(resourceCatalogReportSections(project, false)));
}
