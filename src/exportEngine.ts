import { Document, Packer, PageOrientation } from 'docx';
import JSZip from 'jszip';
import type { Project } from './domain';
import { EXPORT_DEFINITIONS, getExportChecklist, normalizeExportSettings, type ExportDocumentId, type ExportDocumentOptions, type ExportSettings } from './exportModel';
import { createDocxDocument } from './io';
import { screenplayPrintHtml } from './screenplayPrint';
import { getScreenplayExportSettings, type ScreenplayExportSettings } from './screenplayExportSettings';
import { createDirectorDocxDocument, directorPrintHtml, type DirectorExportSelection } from './directorExport';
import { getDirectorCell } from './director';
import { productionReport } from './production';
import { budgetReportSections } from './budgetExport';
import { montageReportSections } from './shootingExport';
import { rentalReportSections, resourceCatalogReportSections } from './resourceTrackingExport';
import { notebookReportSections, type NotebookSection } from './projectNotebookExport';
import { getShootingProgress } from './shooting';
import { bookingsForDay } from './resourceTracking';
import { reportDocxFooter, reportDocxSection, reportDocxTitle, reportHtml, type ReportSection } from './reportDesign';

export interface ExportEngineConfig { allowedDocuments?: ExportDocumentId[]; screenplayFallback?: Partial<ScreenplayExportSettings>; printWindow?: Window | null }
interface PreparedReport { title:string; sections:ReportSection[]; landscape:boolean }
function reportDocument(project:Project,report:PreparedReport):Document {
  return new Document({creator:'КИНОКИТ',title:`${project.title} — ${report.title}`,styles:{default:{document:{run:{font:'Arial',size:19}}}},sections:[{properties:{page:{size:report.landscape?{width:16838,height:11906,orientation:PageOrientation.LANDSCAPE}:{width:11906,height:16838},margin:{top:850,bottom:850,left:850,right:850}}},footers:{default:reportDocxFooter(project.title)},children:[...reportDocxTitle(report.title,project.title),...report.sections.flatMap(reportDocxSection)]}]});
}
function reportCsv(project:Project,report:PreparedReport):Blob {
  const cell=(value:string)=>`"${(/^[\s\u0000-\u001f]*[=+@-]/.test(value)?`'${value}`:value).replace(/"/g,'""')}"`;
  return new Blob(['\uFEFF',[[report.title,project.title],...report.sections.flatMap(section=>[[],[section.heading],...section.rows])].map(row=>row.map(cell).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'});
}
const safeName=(value:string)=>value.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').trim().slice(0,150)||'КИНОКИТ';
function download(blob:Blob,name:string):void {const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
function writePrintQueue(popup:Window,documents:{title:string;html:string}[]):void {
  popup.document.open();popup.document.write('<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>КИНОКИТ · Экспорт PDF</title><style>body{margin:0;background:#edf3f4;color:#183a42;font:15px Arial}header{padding:12px 18px;display:flex;gap:12px;align-items:center;flex-wrap:wrap;border-bottom:1px solid #aac9ce}select,button{font:inherit;padding:10px;border:1px solid #183a42;border-radius:8px}button{background:#183a42;color:white;cursor:pointer}iframe{display:block;width:100%;height:calc(100vh - 110px);border:0;background:white}p{padding:0 18px;font-size:13px}@media print{header,p{display:none}}</style></head><body><header><label>Документ <select id="document"></select></label><button id="print" type="button">Печать / сохранить PDF</button></header><p>Каждый документ сохраняется отдельно: это сохраняет его ориентацию, поля и стиль сценария. Проверьте предпросмотр печати.</p><iframe title="Предпросмотр документа"></iframe></body></html>');popup.document.close();
  const select=popup.document.querySelector('select')!;const frame=popup.document.querySelector('iframe')!;const button=popup.document.querySelector('button')!;
  documents.forEach((entry,index)=>{const option=popup.document.createElement('option');option.value=String(index);option.textContent=entry.title;select.append(option);});
  let generation=0;
  const show=()=>{generation++;button.disabled=true;frame.srcdoc=documents[Number(select.value)].html;};
  frame.onload=async()=>{const current=generation;try{await frame.contentDocument?.fonts.ready;await Promise.all(Array.from(frame.contentDocument?.images??[]).map(image=>image.complete?Promise.resolve():new Promise<void>(resolve=>{image.onload=()=>resolve();image.onerror=()=>resolve();})));if(current===generation)button.disabled=false;}catch{if(current===generation)button.disabled=false;}};
  select.onchange=show;button.onclick=()=>{frame.contentWindow?.focus();frame.contentWindow?.print();};show();popup.focus();
}
/** Uses only the passed, possibly scope-filtered snapshot; never reads storage. */
export async function runProjectExport(project:Project,input:ExportSettings,config:ExportEngineConfig={}):Promise<void> {
  if(config.allowedDocuments&&input.documents.some(id=>!config.allowedDocuments!.includes(id)))throw new Error('Один из выбранных разделов недоступен по этой ссылке.');
  const settings=normalizeExportSettings(input,config.allowedDocuments);if(!settings.documents.length)throw new Error('Выберите хотя бы один документ.');
  for(const id of settings.documents){const def=EXPORT_DEFINITIONS.find(def=>def.id===id)!;if(!def.formats.includes(settings.format))throw new Error(`«${def.label}» не поддерживает выбранный формат.`);if(!settings.options[id]?.parts.length)throw new Error(`«${def.label}»: выберите подпункты документа.`);}
  const dayProject=projectForDays(project,settings.dayIds);const files:{name:string;blob:Blob}[]=[];const prints:{title:string;html:string}[]=[];
  const prepare=async(title:string,doc:()=>Promise<Document>|Document,html:()=>string,csv?:()=>Blob)=>{if(settings.format==='pdf')prints.push({title,html:html()});else files.push({name:`${safeName(project.title)} — ${safeName(title)}.${settings.format}`,blob:settings.format==='docx'?await Packer.toBlob(await doc()):csv!()});};
  for(const id of settings.documents){const option=settings.options[id]!;const title=EXPORT_DEFINITIONS.find(def=>def.id===id)!.label;
    if(id==='screenplay'){
      if(!option.fields.includes('text'))throw new Error('Сценарий: включите поле «Текст и описание».');const parts={title:option.parts.includes('title'),body:option.parts.includes('body')};
      await prepare(title,()=>createDocxDocument(project,config.screenplayFallback,parts),()=>screenplayPrintHtml(project,getScreenplayExportSettings(project,config.screenplayFallback),parts));
    }else if(id==='director'&&settings.format!=='csv'){
      const selection:DirectorExportSelection={overview:option.parts.includes('overview'),details:option.parts.includes('plan'),dialogue:option.parts.includes('dialogue'),storyboards:option.parts.includes('storyboards'),fields:option.fields};
      await prepare(title,()=>createDirectorDocxDocument(project,selection),()=>directorPrintHtml(project,selection));
    }else{const report=prepareReport(['schedule','calls','budget','shooting','editing','progress','rentals'].includes(id)?dayProject:project,id,option);await prepare(title,()=>reportDocument(project,report),()=>reportHtml(title,project.title,report.sections,report.landscape),()=>reportCsv(project,report));}
  }
  if(settings.includeChecklist){const checklist=getExportChecklist(dayProject,settings);const report:PreparedReport={title:'Чек-лист подготовки',landscape:false,sections:[{heading:'Что проверить перед отправкой',header:true,rows:[['Пункт','Результат','Подсказка'],...checklist.map(item=>[item.label,{ok:'Основные поля заполнены',warning:'Проверьте',info:'Ручная сверка'}[item.status],item.message])]}]};await prepare(report.title,()=>reportDocument(project,report),()=>reportHtml(report.title,project.title,report.sections),()=>reportCsv(project,report));}
  if(settings.format==='pdf'){const popup=config.printWindow;if(!popup||popup.closed)throw new Error('Разрешите всплывающее окно и повторите экспорт PDF.');writePrintQueue(popup,prints);return;}
  if(files.length===1){download(files[0].blob,files[0].name);return;}const zip=new JSZip();for(const file of files)zip.file(file.name,await file.blob.arrayBuffer());download(await zip.generateAsync({type:'blob'}),`${safeName(project.title)} — документы.zip`);
}
// Exact labels from addressed report schemas; no heuristics, DOM or user text.
const fieldLabels:Record<string,string>={
  'Контакт':'contacts','Контакты':'contacts','Контакт поставщика':'contacts',
  'Ставка':'rates','Ставка за смену':'rates','Ставка за единицу / смену':'rates','₽ / смена':'rates','₽ / единицу':'rates','Сумма':'rates','Стоимость':'rates','План':'rates','Факт':'rates','Факт − план':'rates','Оплачено':'rates','Не оплачено':'rates','Из КПП':'rates','Дополнительный план':'rates','Всего план':'rates',
  'Примечания':'notes','Примечание':'notes','Заметки':'notes','Монтажные заметки':'notes','Комплектация и примечания':'notes','Замечания':'notes',
  'ID':'ids','ID сцены':'ids','Создано':'dates','Изменено':'dates','Добавлено':'dates','Дата':'dates','Срок':'dates','Смена':'dates','Время':'dates','Вызов':'dates','Вызов по умолчанию':'dates','Смена / дата':'dates','Смена / дата съёмки':'dates','Период включительно':'dates','Фактически возвращено':'dates','Общий вызов / начало смены':'dates','Окончание смены':'dates','Время перерыва':'dates','Смены в периоде':'dates',
  'Ответственный':'responsible','У кого взято':'supplier','Где получить':'supplier','Адрес':'locations','Локация':'locations','Место сбора':'locations','Где находится сейчас':'locations',
  'Статус':'status','Оценка':'status','Оплата':'status','Приоритет':'status','Цвет':'status',
  'Количество':'quantities','Кол-во':'quantities','Количество в каталоге':'quantities','Единиц аренды':'quantities','Тип / количество':'quantities','Байт':'quantities','Размер, байт':'quantities',
  'Сек.':'duration','Длит., с':'duration','Длительность, часов':'duration','Суммарная длительность, секунд':'duration',
  'Носитель / файл':'links','Связь с каталогом':'links','Сцены с репликами':'links','Связанные сцены':'links','TC IN → OUT':'technical','Крупность / камера':'technical',
};
const fieldFor=(label:string)=>fieldLabels[label]??'text';
function tag(section:ReportSection,part:string,record=false):ReportSection {
  return {...section,part,...(record?{rowFields:section.rows.map(row=>fieldFor(row[0]??''))}:section.header?{columnFields:section.rows[0]?.map(fieldFor)}:{})};
}
function selectSections(sections:ReportSection[],option:ExportDocumentOptions):ReportSection[] {
  return sections.filter(section=>option.parts.includes(section.part??'details')).flatMap(section=>{
    const rows=section.rows.map((_,index)=>index).filter(index=>!section.rowFields||!section.rowFields[index]||option.fields.includes(section.rowFields[index]!));
    const columns=(section.rows[0]??[]).map((_,index)=>index).filter(index=>!section.columnFields||!section.columnFields[index]||option.fields.includes(section.columnFields[index]!));
    if(!rows.length||!columns.length)return [];
    const formats:ReportSection['formats']={};rows.forEach((oldRow,row)=>columns.forEach((oldColumn,column)=>{const runs=section.formats?.[oldRow]?.[oldColumn];if(runs){formats[row]??={};formats[row][column]=runs;}}));
    const widths=section.columnWidths?columns.map(index=>section.columnWidths![index]??1):undefined;const total=widths?.reduce((sum,width)=>sum+width,0)??1;
    return [{...section,rows:rows.map(row=>columns.map(column=>section.rows[row][column]??'')),columnWidths:widths?.map(width=>width*100/total),formats}];
  });
}
/** A disposable report view. The source project and references remain unchanged. */
function projectForDays(project:Project,dayIds:string[]):Project {
  if(!dayIds.length||!project.production)return project;const days=project.production.days.filter(day=>dayIds.includes(day.id));if(!days.length)throw new Error('Выбранные смены больше не существуют. Выберите смены заново.');
  const rentalIds=new Set(days.flatMap(day=>[...bookingsForDay(day,project.production!,'equipment'),...bookingsForDay(day,project.production!,'location')].map(row=>row.id)));
  return {...project,production:{...project.production,days,budgetItems:project.production.budgetItems?.filter(row=>row.dayId!==null&&dayIds.includes(row.dayId)),actualExpenses:project.production.actualExpenses?.filter(row=>row.dayId!==null&&dayIds.includes(row.dayId)),resourceBookings:project.production.resourceBookings?.filter(row=>rentalIds.has(row.id))},shooting:project.shooting?{...project.shooting,takes:project.shooting.takes.filter(take=>take.dayId!==null&&dayIds.includes(take.dayId))}:undefined};
}
const productionParts:Record<string,string>={'ВЫЗОВ НА СМЕНУ':'overview','Вызов актёров':'cast','Вызов съёмочной группы':'crew','Важные указания для группы':'overview','Примечания к смене':'overview','Обед · перерыв для группы':'overview','Сцены':'plan','Кадры смены':'plan','Хронометраж выбранных кадров':'plan','Арендованные локации':'locations','Оборудование':'equipment','Оборудование смены':'equipment','Группа смены':'crew','Выбранные актёры и ставки':'cast','Съёмочная группа и ставки':'crew'};
function productionSections(project:Project,mode:'schedule'|'calls'):ReportSection[] {
  const days=project.production?.days??[];if(!days.length)throw new Error('Добавьте съёмочный день для экспорта.');
  const sections=mode==='schedule'?productionReport(project,mode).sections:days.flatMap(day=>productionReport(project,mode,day.id).sections.map(section=>({...tag(section,productionParts[section.heading]==='plan'?'overview':productionParts[section.heading]??'overview',!section.header&&section.rows.every(row=>row.length===2)),heading:`${day.date||'Без даты'} · ${section.heading}`})));
  if(mode==='calls')return sections;
  return sections.map(section=>{let part=productionParts[section.heading]??'overview';if(['cast','crew','equipment','locations'].includes(part))part='assignments';return tag(section,part,!section.header&&section.rows.every(row=>row.length===2));});
}
function notebookSections(project:Project,id:NotebookSection):ReportSection[] {
  const source=notebookReportSections(project,id);
  if(id==='development'){
    const passport=source[0];const titleRows=new Set(['Название','Жанр','Автор','Год','Дополнительно','Контакты']);
    const split=(heading:string,part:string,rows:string[][])=>tag({heading,rows,formats:Object.fromEntries(rows.map((row,index)=>[index,passport.formats?.[passport.rows.indexOf(row)]??{}]))},part,true);
    return [split('Паспорт истории','title',passport.rows.filter(row=>titleRows.has(row[0]))),split('Логлайн и синопсис','body',passport.rows.filter(row=>!titleRows.has(row[0]))),...notebookReportSections(project,'locations').map(section=>tag(section,'locations',!section.header)),...notebookReportSections(project,'documents').map(section=>tag(section,'documents',!section.header&&section.rows.every(row=>row.length===2)))];
  }
  if(id==='statistics')return source.map((section,index)=>tag(section,index<2?'overview':'details'));
  return [{heading:'Сводка раздела',part:'overview',header:true,columnFields:['text'],rows:[['Записи'],...source.filter(section=>section.heading!=='О вложениях').map(section=>[section.heading])]},...source.map(section=>tag(section,'details',!section.header&&section.rows.every(row=>row.length===2)))];
}
function progressSections(project:Project):ReportSection[] {
  const p=getShootingProgress(project);
  return [{heading:'Выполнение плана на текущую дату',part:'overview',rows:[['Кадров в плане',String(p.planned)],['Кадров с зачётным дублем',String(p.totalCompleted)],['Ожидалось к текущей дате',String(p.expected)],['Отставание, кадров',String(p.behind)],['Нагон, кадров',String(p.ahead)],['Сцены без покадрового учёта',String(p.untrackedScenePlans)]]},
    {heading:'План по сменам',part:'plan',header:true,columnFields:['dates','text','text','text','text'],rows:[['Смена','Запланировано кадров','Выполнено кадров','Отставание','Кадров вне плана смены'],...p.days.map(day=>[day.date||'Без даты',String(day.planned),String(day.completed),String(day.behind),String(day.ahead)])]},
    {heading:'Фактическая съёмка',part:'actual',rows:[['Дублей',String(p.totalTakes)],['Зачётных',String(p.goodTakes)],['Не оценено',String(p.unreviewedTakes)],['Записанный хронометраж, секунд',String(p.recordedSeconds)]],rowFields:['text','status','status','duration']},
    {heading:'Как читать выполнение',part:'overview',rows:[['Завершение кадра определяется зачётным дублем. Отставание и нагон сравниваются с текущей календарной датой; планы целых сцен без кадров учитываются отдельно.']]}];
}
function prepareReport(project:Project,id:ExportDocumentId,option:ExportDocumentOptions):PreparedReport {
  const title=EXPORT_DEFINITIONS.find(def=>def.id===id)!.label;let sections:ReportSection[];
  if(id==='schedule'||id==='calls')sections=productionSections(project,id);
  else if(id==='budget')sections=budgetReportSections(project).map((section,index)=>tag(section,index===0?'overview':'details'));
  else if(id==='resources'){
    const parts:Record<string,string>={'Актёры':'cast','Съёмочная группа':'crew','Техника':'equipment','Локации':'locations','Пояснения':'assignments'};
    sections=resourceCatalogReportSections(project).map(section=>tag(section,parts[section.heading]??'assignments',!section.header&&section.rows.every(row=>row.length===2)));
  }else if(id==='rentals'){
    const data=project.production;const view:Project=data?{...project,production:{...data,resourceBookings:data.resourceBookings?.filter(row=>option.parts.includes(row.resourceType==='equipment'?'equipment':'locations'))}}:project;
    sections=rentalReportSections(view).map(section=>tag(section,option.parts[0]??'equipment',!section.header&&section.rows.every(row=>row.length===2)));
  }else if(id==='shooting'||id==='editing')sections=montageReportSections(project,project.shooting?.takes??[]).map((section,index)=>tag(section,index===0?'overview':id==='shooting'?'actual':'details'));
  else if(id==='progress')sections=progressSections(project);
  else if(id==='director'){
    const columns=project.director?.columns??[];const shots=project.director?.shots??[];
    sections=[{heading:'Кадры',part:'plan',header:true,columnFields:[null,'text','technical','duration'],rows:[['Кадр','Описание','Технические параметры','Сек.'],...shots.map((shot,index)=>[String(index+1),shot.description,[shot.framing,shot.camera,shot.movement,shot.sound].filter(Boolean).join('\n'),String(shot.duration)])]},
      {heading:'Реплики и дополнительные поля',part:'dialogue',header:true,columnFields:[null,null,'dialogue'],rows:[['Кадр','Поле','Содержание'],...shots.flatMap((shot,index)=>columns.map(column=>[String(index+1),column.name,getDirectorCell(project,shot,column)]))]},
      {heading:'Раскадровки (имена файлов)',part:'storyboards',header:true,columnFields:[null,'storyboards'],rows:[['Кадр','Файлы'],...shots.map((shot,index)=>[String(index+1),shot.storyboards.map(image=>image.name).join('\n')])]},
      {heading:'Сводка',part:'overview',rows:[['Кадров',String(shots.length)]]}];
  }else sections=notebookSections(project,id as NotebookSection);
  const filtered=selectSections(sections,option);if(!filtered.length)throw new Error(`«${title}»: выбранные подпункты и поля не содержат данных. Измените состав документа.`);
  return {title,sections:filtered,landscape:['director','schedule','calls','budget','resources','rentals','shooting','editing','progress'].includes(id)};
}
