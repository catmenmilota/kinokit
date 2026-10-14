import { Document, Packer, PageOrientation } from 'docx';
import type { Project } from './domain';
import { productionScenes, productionShots } from './production';
import { TAKE_STATUS_LABELS, type ShootingTake } from './shooting';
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
export function montageReportSections(project: Project, takes: ShootingTake[]): ReportSection[] {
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
    footers:{default:reportDocxFooter(project.title)}, children:[...reportDocxTitle('Монтажный лист',project.title),...montageReportSections(project,takes).flatMap(reportDocxSection)],
  }] });
  download(project,await Packer.toBlob(document),'docx');
}
export function printMontage(project: Project, takes: ShootingTake[]) {
  const popup = window.open('','_blank'); if (!popup) throw new Error('Разрешите всплывающее окно для печати.');
  popup.document.write(reportHtml('Монтажный лист',project.title,montageReportSections(project,takes),true)); popup.document.close(); popup.focus();
}
