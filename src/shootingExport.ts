import { Document, Packer, PageOrientation } from 'docx';
import type { Project } from './domain';
import { productionScenes, productionShots } from './production';
import { getShootingProgress, shootingDate, TAKE_STATUS_LABELS, type ShootingTake } from './shooting';
import { reportDocxFooter, reportDocxSection, reportDocxTitle, reportHtml, type ReportSection } from './reportDesign';
import { fieldTextRuns } from './richTextModel';

export const takeStatusLabel = TAKE_STATUS_LABELS;
export function montageRows(project: Project, takes: ShootingTake[]): string[][] {
  const scenes = productionScenes(project); const shots = productionShots(project);
  return takes.map(take => {
    const shot = shots.find(item => item.shotId === take.shotId);
    const scene = scenes.find(item => item.blockId === (take.sceneId ?? shot?.sceneId));
    const day = project.production?.days.find(item => item.id === take.dayId);
    return [scene ? String(scene.number) : take.sceneId ? 'Удалена' : '—', shot ? String(shot.number) : take.shotId ? 'Удалён' : '—',
      String(take.takeNumber), takeStatusLabel[take.status], `${day?.date || '—'} / факт ${take.recordedAt.slice(0,10)}`, take.roll, take.file,
      take.timecodeIn, take.timecodeOut, take.duration ? String(take.duration) : '', take.description || shot?.description || '', take.notes];
  });
}
const headers = ['Сцена', 'Кадр', 'Дубль', 'Оценка', 'Смена / дата съёмки', 'Карта / носитель', 'Файл', 'TC IN', 'TC OUT', 'Сек.', 'Описание', 'Монтажные заметки'];
function sections(project: Project, takes: ShootingTake[]): ReportSection[] {
  const rows = montageRows(project, takes);
  return [{ heading: `Монтажный лист · ${takes.length} дублей`, header: true,
    columnWidths:[9,7,10,10,28,27,9],
    rows: [['Сцена / кадр','Дубль','Оценка','Смена','Носитель / файл','TC IN → OUT','Сек.'],
      ...rows.map(row=>[`${row[0]} / ${row[1]}`,row[2],row[3],row[4],[row[5],row[6]].filter(Boolean).join('\n'),`${row[7]||'—'} → ${row[8]||'—'}`,row[9]])] },
    {heading:'Описание и монтажные заметки',header:true,columnWidths:[14,38,48],rows:[['Кадр / дубль','Описание','Заметки'],...rows.map(row=>[`${row[1]} / ${row[2]}`,row[10],row[11]])],
      formats:Object.fromEntries(takes.map((take,index)=>[index+1,{1:fieldTextRuns(project,`shooting:${take.id}:description`,rows[index][10]),2:fieldTextRuns(project,`shooting:${take.id}:notes`,take.notes)}])) }];
}
function download(project: Project, blob: Blob, extension: string) {
  const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url;
  link.download = `${project.title.replace(/[<>:"/\\|?*]/g,'_') || 'Проект'} — монтажный лист.${extension}`;
  link.click(); setTimeout(() => URL.revokeObjectURL(url),1000);
}
export function exportMontageCsv(project: Project, takes: ShootingTake[]) {
  const cell = (value:string) => `"${(/^\s*[=+@-]/.test(value) ? `'${value}` : value).replace(/"/g,'""')}"`;
  const csv = [headers,...montageRows(project,takes)].map(row => row.map(cell).join(';')).join('\r\n');
  download(project,new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}),'csv');
}
export async function exportMontageDocx(project: Project, takes: ShootingTake[]) {
  const document = new Document({ creator:'КИНОКИТ', title:`${project.title} — монтажный лист`, sections:[{
    properties:{page:{size:{orientation:PageOrientation.LANDSCAPE,width:16838,height:11906},margin:{top:680,bottom:680,left:680,right:680}}},
    footers:{default:reportDocxFooter(project.title)}, children:[...reportDocxTitle('Монтажный лист',project.title),...sections(project,takes).flatMap(reportDocxSection)],
  }] });
  download(project,await Packer.toBlob(document),'docx');
}
export function printMontage(project: Project, takes: ShootingTake[]) {
  const popup = window.open('','_blank'); if (!popup) throw new Error('Разрешите всплывающее окно для печати.');
  popup.document.write(reportHtml('Монтажный лист',project.title,sections(project,takes),true)); popup.document.close(); popup.focus();
}

export function montageReportSections(project: Project, takes: ShootingTake[]): ReportSection[] {
  return [{ heading: 'Монтажные листы', header: true, numericColumns: [9], rows: [headers, ...montageRows(project, takes)] }];
}

export async function exportMontageXlsx(project: Project, takes: ShootingTake[]): Promise<void> {
  const { downloadXlsx, reportXlsxSheets } = await import('./xlsx');
  const rows = montageRows(project, takes);
  await downloadXlsx(`${project.title} — монтажный лист`, reportXlsxSheets([{ heading: 'Монтажные листы', header: true, numericColumns: [9], rows: [headers, ...rows] }]));
}

export function progressXlsxSheets(project: Project, asOfDate = shootingDate()): import('./xlsx').XlsxSheet[] {
  const progress = getShootingProgress(project, asOfDate);
  const metrics: [string, number][] = [
    ['Кадров в КПП', progress.planned], ['Принято всего', progress.totalCompleted], ['Ожидалось к дате', progress.expected],
    ['Принято из ожидаемых', progress.completedExpected], ['Отставание', progress.behind], ['Опережение', progress.ahead],
    ['Баланс КПП', progress.ahead - progress.behind], ['Принято вне КПП', progress.unscheduledCompleted],
    ['Дублей до выбранной даты', progress.totalTakes], ['Принятых дублей', progress.goodTakes], ['Без оценки', progress.unreviewedTakes],
    ['Забракованных дублей', progress.rejectedTakes], ['Пригодных дублей', progress.usableTakes], ['Записанный хрон, сек.', progress.recordedSeconds],
    ['Ссылок на удалённые кадры', progress.missingShotRefs], ['Сцен без кадров', progress.untrackedScenePlans],
  ];
  const shots = productionShots(project);
  return [
    { name: 'План и факт — итоги', headerRow: 2, rows: [[`План и факт на ${asOfDate}`], ['Кадр закрывается принятым дублем. Это сравнение КПП, а не учёт фактически отработанных часов.'], ['Показатель', 'Значение'], ...metrics] },
    { name: 'План и факт — смены', headerRow: 2, rows: [[`Состояние на ${asOfDate}`], [], ['Смена', 'Дата', 'Локация', 'План кадров', 'Принято к дате', 'Отставание', 'Зачётно в смену', 'Из других смен / вне плана', 'Сцен без кадров'],
      ...progress.days.map((day,index) => [index+1, day.date, project.production?.days.find(row => row.id === day.dayId)?.location ?? '', day.planned, day.completed, day.behind, day.actual, day.ahead, day.untrackedScenes])] },
    { name: 'План и факт — кадры', headerRow: 2, rows: [[`Состояние на ${asOfDate}`], [], ['Состояние', 'Номер кадра', 'Сцена', 'Описание'],
      ...[...progress.completedShotIds.map(id => ({ id, label: 'Принят' })), ...progress.overdueShotIds.map(id => ({ id, label: 'Остался по КПП' }))].map(({ id, label }) => {
        const shot = shots.find(row => row.shotId === id); return [label, shot ? String(shot.number) : 'Удалённый кадр', shot?.sceneTitle ?? '', shot?.description ?? ''];
      })] },
  ];
}
export async function exportProgressXlsx(project: Project, asOfDate = shootingDate()): Promise<void> {
  const { downloadXlsx } = await import('./xlsx');
  await downloadXlsx(`${project.title} — план и факт на ${asOfDate}`, progressXlsxSheets(project, asOfDate));
}
