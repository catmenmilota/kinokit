import { BLOCK_LABELS, type Project } from './domain';
import { downloadXlsx, reportXlsxSheets, type XlsxSheet } from './xlsx';
import { budgetReportSections } from './budgetExport';
import { directorReportSections } from './directorExport';
import { notebookReportSections, NOTEBOOK_TITLES, type NotebookSection } from './projectNotebookExport';
import { resourceCatalogReportSections, resourceTrackingReportSections } from './resourceTrackingExport';
import { montageReportSections, progressXlsxSheets } from './shootingExport';
import { productionXlsxSheets } from './productionExcel';
import { groupDirectorShots } from './director';
import type { ReportSection } from './reportDesign';

function screenplaySections(project: Project): ReportSection[] {
  let scene = 0;
  return [{heading:'Титульный лист',header:true,rows:[['Поле','Значение'],['Проект',project.title],...Object.entries(project.development?.titlePage??{}).map(([key,value])=>[({title:'Название',genre:'Жанр',author:'Автор',additional:'Дополнительно',contacts:'Контакты',year:'Год'} as Record<string,string>)[key]??key,value])]},
    {heading:'Сценарий',header:true,rows:[['Сцена','Тип','Текст','Примечание','Маркер'],...project.blocks.map(block=>{if(block.type==='scene')scene++;return [scene?String(scene):'',BLOCK_LABELS[block.type],block.text,block.note??'',block.marker??''];})]}];
}
export function screenplayXlsxSheets(project: Project): XlsxSheet[] { return reportXlsxSheets(screenplaySections(project), 'Сценарий'); }
/** Joins complete reports into one worksheet, preserving numbers and section/header styling. */
function joinSheets(name: string, sheets: XlsxSheet[]): XlsxSheet {
  const rows:XlsxSheet['rows']=[]; const headerRows:number[]=[],sectionRows:number[]=[];
  for(const sheet of sheets){
    if(rows.length)rows.push([]);
    const offset=rows.length;
    rows.push(...sheet.rows);
    const style=sheet as XlsxSheet & {headerRows?:number[];sectionRows?:number[]};
    headerRows.push(...(style.headerRows??(sheet.headerRow!==undefined?[sheet.headerRow]:[])).map(row=>row+offset));
    sectionRows.push(...(style.sectionRows??[]).map(row=>row+offset));
  }
  return {name,rows,headerRows,sectionRows,freezeRows:1} as XlsxSheet;
}
export async function exportScreenplayXlsx(project: Project): Promise<void> {
  await downloadXlsx(`${project.title} — сценарий`, screenplayXlsxSheets(project));
}
/** Uses only the supplied project: never reads storage or fetches unrestricted data. */
export function allProjectXlsxSheets(project: Project): XlsxSheet[] {
  const general:XlsxSheet[] = reportXlsxSheets(screenplaySections(project), 'Общий');
  const add=(sections:ReportSection[])=>general.push(...reportXlsxSheets(sections));
  add(budgetReportSections(project));
  add(resourceCatalogReportSections(project,false));
  add(resourceTrackingReportSections(project));
  add(montageReportSections(project,project.shooting?.takes??[]));
  general.push(...progressXlsxSheets(project));
  for(const mode of Object.keys(NOTEBOOK_TITLES) as NotebookSection[])add(notebookReportSections(project,mode,false));
  add([{heading:'Комментарии сценария',header:true,rows:[['Место','Текст','Дата','Состояние'],...project.comments.map(comment=>{
    const block=project.blocks.find(row=>row.id===comment.blockId);
    return [block?`${BLOCK_LABELS[block.type]}: ${block.text}`:'Блок удалён',comment.text,comment.createdAt,comment.resolved?'Закрыт':'Открыт'];
  })]}]);
  for(const version of project.versions)add([{heading:`Версия: ${version.name} · ${version.createdAt}`,header:true,rows:[['Тип','Текст','Примечание'],...version.blocks.map(block=>[BLOCK_LABELS[block.type],block.text,block.note??''])]}]);
  const days=project.production?.days??[], shots=project.director?.shots??[];
  const explicit=new Set(days.flatMap(day=>(day.shots??[]).map(ref=>ref.shotId)));
  const selectedByDay=days.map(day=>new Set([...day.shots?.map(ref=>ref.shotId)??[],...shots.filter(shot=>shot.sceneId&&day.scenes.some(scene=>scene.blockId===shot.sceneId)&&!explicit.has(shot.id)).map(shot=>shot.id)]));
  const assigned=new Set(selectedByDay.flatMap(set=>[...set]));
  const numbers=new Map(groupDirectorShots(project).flatMap(group=>group.shots).map((shot,index)=>[shot.id,String(index+1)]));
  const directorSections=(ids:Set<string>):ReportSection[]=>{
    const projection={...project,director:{...(project.director??{columns:[],ignoredSourceBlockIds:[]}),shots:shots.filter(shot=>ids.has(shot.id))}};
    const sections=directorReportSections(projection);const groups=groupDirectorShots(projection).filter(group=>group.shots.length);
    return sections.map((section,index)=>({...section,rows:section.rows.map((row,rowIndex)=>rowIndex?[numbers.get(groups[index].shots[rowIndex-1].id)??'Кадр удалён',...row.slice(1)]:row)}));
  };
  const unassigned=new Set(shots.filter(shot=>!assigned.has(shot.id)).map(shot=>shot.id));
  if(unassigned.size){add([{heading:'Режиссёрские кадры вне смен',rows:[['Кадры, не назначенные ни на одну смену.']]}]);add(directorSections(unassigned));}
  const sheets:XlsxSheet[]=[joinSheets('Общий',general)];
  days.forEach((day,index)=>{
    const number=String(index+1).padStart(2,'0');
    sheets.push(joinSheets(`КПП ${number}`,productionXlsxSheets(project,'schedule',day.id)));
    const sections=directorSections(selectedByDay[index]);
    sheets.push(joinSheets(`Режиссёрский ${number}`,reportXlsxSheets([{heading:`Смена ${index+1} · ${day.date||'Дата не задана'}`,rows:[[day.location||'Локация не указана']]},...(sections.length?sections:[{heading:'Кадры',rows:[['На эту смену не назначены режиссёрские кадры.']]}])])));
    sheets.push(joinSheets(`Вызывной ${number}`,productionXlsxSheets(project,'calls',day.id)));
  });
  return sheets;
}
export async function exportAllProjectXlsx(project: Project): Promise<void> {
  await downloadXlsx(`${project.title} — весь проект`, allProjectXlsxSheets(project));
}
