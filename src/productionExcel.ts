import type { Project } from './domain';
import { productionReport, productionShots, shotWorkMinutes } from './production';
import type { ReportSection } from './reportDesign';
import { productionFields } from './productionFields';
import { downloadXlsx, reportXlsxSheets, type XlsxSheet } from './xlsx';

export function productionXlsxSheets(project:Project,mode:'schedule'|'calls',dayId?:string):XlsxSheet[] {
  const data=project.production;
  if(!data?.days.length)return [{name:'КПП',rows:[['Съёмочные смены не добавлены']]}];
  const days=dayId?data.days.filter(day=>day.id===dayId):mode==='calls'?[]:data.days;
  if(!days.length)throw new Error('Выберите съёмочный день для экспорта.');
  const fields=productionFields(data,'shot'),shots=productionShots(project),validTime=(time:string)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(time);
  return days.flatMap(day=>{
    const timing:ReportSection={heading:'Подробное время кадров',header:true,numericColumns:[5,6,8,9],rows:[
      ['Кадр','Сцена','Описание','Начало','Конец','Перегрим, мин.','Перестройка, мин.','Мотор','Общее время, мин.','Экранный хрон, сек.','Примечания',...fields.map(field=>field.name)],
      ...(day.shots??[]).map(ref=>{const shot=shots.find(row=>row.shotId===ref.shotId);return [shot?String(shot.number):'Кадр удалён',shot?.sceneTitle||'Вне сцены',shot?.description??ref.sourceDescription,ref.start,ref.end,ref.timing?String(ref.timing.makeupMinutes):'',ref.timing?String(ref.timing.setupMinutes):'',ref.timing?.motor??'',validTime(ref.start)&&validTime(ref.end)?String(shotWorkMinutes(ref)):'',shot?String(shot.duration):'',ref.notes,...fields.map(field=>ref.customValues?.[field.id]??'')];}),
    ]};
    const number=data.days.indexOf(day)+1,name=`${mode==='calls'?'Вызывной':'КПП'} ${String(number).padStart(2,'0')}`;
    return reportXlsxSheets([...productionReport(project,mode,day.id,true).sections,timing],name);
  });
}
export async function exportProductionXlsx(project:Project,mode:'schedule'|'calls',dayId?:string):Promise<void> {
  await downloadXlsx(`${project.title} — ${mode==='calls'?'Вызывной лист':'КПП'}.xlsx`,productionXlsxSheets(project,mode,dayId));
}
