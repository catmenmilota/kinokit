import { Document, Packer } from 'docx';
import { BLOCK_LABELS, CHARACTER_PROFILE_FIELDS, getScenes, getStatistics, normalizeCharacterName, type Project } from './domain';
import { getDevelopment, parsedSceneLocation } from './development';
import { getPlanning, getPlanningStatistics, getPlanningWarnings, TASK_PRIORITY_LABELS, TASK_STATUS_LABELS, type PlanningLink } from './planning';
import { formatDirectorDuration, getDirectorStatistics, groupDirectorShots } from './director';
import { dayCost, getDayShotDuration, getLunchHours, getProductionStatistics, productionScenes, productionShots, shiftHours } from './production';
import { getBudgetSummary } from './budget';
import { getReviewStatistics } from './review';
import { getShootingProgress, shootingDate } from './shooting';
import { fieldTextRuns } from './richTextModel';
import { reportDocxFooter, reportDocxSection, reportDocxTitle, reportHtml, type ReportSection } from './reportDesign';

export type NotebookSection = 'notes' | 'tasks' | 'characters' | 'development' | 'cards' | 'locations' | 'documents' | 'statistics';
export const NOTEBOOK_TITLES: Record<NotebookSection, string> = { notes: 'Заметки проекта', tasks: 'Задачи проекта', characters: 'Библия персонажей', development: 'Замысел и титульная страница', cards: 'Карточки сцен', locations: 'Локации истории', documents: 'Реестр материалов проекта', statistics: 'Статистика проекта' };

function statisticsSections(project: Project): ReportSection[] {
  const script=getStatistics(project), director=getDirectorStatistics(project), production=getProductionStatistics(project), budget=getBudgetSummary(project);
  const review=getReviewStatistics(project), planning=getPlanningStatistics(project), filming=getShootingProgress(project), scenes=productionScenes(project), shots=productionShots(project);
  const number=(value:number)=>value.toLocaleString('ru-RU',{maximumFractionDigits:2});
  const money=(value:number)=>value.toLocaleString('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2});
  const metrics=(heading:string,data:object,labels:Record<string,string>):ReportSection=>({heading,header:true,numericColumns:[1],columnWidths:[72,28],rows:[['Показатель','Значение'],...Object.entries(labels).map(([key,label])=>[label,typeof (data as Record<string,unknown>)[key]==='number'?number((data as Record<string,number>)[key]):String((data as Record<string,unknown>)[key]||'—')])]});
  const result:ReportSection[]=[
    metrics('Литературный сценарий',script,{words:'Слов',characters:'Знаков',scenes:'Сцен',pages:'Страниц, примерно',minutes:'Минут, примерно',dialogues:'Блоков диалога'}),
    {heading:'Материалы проекта',numericRows:[0,1,2,3],rows:[['Персонажей',String(project.characters.length)],['Версий текста',String(project.versions.length)],['Локаций истории',String(project.development?.locations.length??0)],['Документов',String(project.development?.documents.length??0)]]},
    {heading:'Структура текста',header:true,numericColumns:[1],rows:[['Тип блока','Количество'],...Object.entries(BLOCK_LABELS).map(([key,label])=>[label,String(project.blocks.filter(block=>block.type===key).length)])]},
    metrics('Режиссёрский сценарий',director,{shots:'Кадров',duration:'Хронометраж кадров, секунд',timedShots:'Кадров с длительностью',storyboardImages:'Изображений раскадровки',changedShots:'Изменённых источников',deletedSources:'Удалённых источников'}),
    metrics('Съёмочный план и ресурсы',production,{days:'Смен',scheduledScenes:'Целых сцен в КПП, включая удалённые',currentScenes:'Сцен в сценарии',currentScheduledScenes:'Существующих сцен в КПП',unplannedScenes:'Сцен без назначения целиком',changedScenes:'Изменённых сцен в КПП',deletedScenes:'Удалённых сцен в КПП',plannedShots:'Кадров в КПП, включая удалённые',scenesWithPlannedShots:'Сцен с кадрами в КПП',unplannedShots:'Кадров вне КПП',changedShots:'Изменённых кадров в КПП',deletedShots:'Удалённых кадров в КПП',plannedShotDuration:'Хронометраж кадров в КПП, секунд',cast:'Актёрских назначений',crew:'Членов группы',equipmentCatalog:'Позиций техники в каталоге',locationsCatalog:'Арендуемых локаций в каталоге',equipmentSelectedUnits:'Единиц техники по сменам',locationRentalUnits:'Единиц аренды по сменам',sceneResourceAssignments:'Назначений ресурсов на сцены',rentalBookings:'Записей техники и аренды',resourcesReceived:'На руках',resourcesReturned:'Возвращено',orphanSceneResourceAssignments:'Назначений удалённых сцен',totalHours:'Часов смен, всего',lunchHours:'Часов обеда',workingHours:'Рабочих часов',dateStart:'Начало периода съёмок',dateEnd:'Конец периода съёмок'}),
    metrics(`Продакшен · на ${shootingDate()}`,filming,{planned:'Уникальных кадров в КПП',totalCompleted:'Кадров с зачётом',expected:'Кадров по КПП к сегодняшнему дню',totalTakes:'Дублей к сегодняшнему дню',goodTakes:'Зачётных дублей',unreviewedTakes:'Дублей без оценки',recordedSeconds:'Длительность записанных дублей, секунд',completedExpected:'Выполнено из ожидаемых кадров',ahead:'Снято заранее, кадров',behind:'Отставание, кадров',unscheduledCompleted:'Снято вне КПП, кадров',rejectedTakes:'Бракованных дублей',usableTakes:'Зачётных и запасных дублей',missingShotRefs:'Отсутствующих ссылок на кадры',untrackedScenePlans:'Сцен без покадрового плана'}),
    metrics('Рецензирование',review,{total:'Замечаний',open:'Открытых',resolved:'Решённых',range:'К выделенным фрагментам',commentsNeedingReview:'Привязок требуют проверки'}),
    metrics('Заметки и задачи',planning,{notes:'Заметок',total:'Задач',open:'Открытых',todo:'К выполнению',doing:'В работе',done:'Готово',overdue:'Просроченных',highPriority:'Открытых с высоким приоритетом'}),
    {heading:'Плановая смета',numericRows:[0,1,2,3,4,5,6],rows:Object.entries({Всего:budget.planned.total,Актёры:budget.planned.cast,'Съёмочная группа':budget.planned.crew,Оборудование:budget.planned.equipment,'Аренда локаций':budget.planned.locations,'Дополнительные статьи':budget.planned.additional,'Средняя стоимость смены':production.days?budget.planned.total/production.days:0}).map(([label,value])=>[label,money(value)])},
    {heading:'Фактические расходы',numericRows:[0,1,2,3,4,5,6],rows:[['Факт',money(budget.actual.total)],['Факт − план',money(budget.actual.variance)],['Оплачено',money(budget.actual.paid)],['Не оплачено',money(budget.actual.unpaid)],['Общепроектный план',money(budget.project.planned)],['Факт без смены',money(budget.project.actual)],['Разница без смены',money(budget.project.variance)]]},
    {heading:'План по категориям',header:true,numericColumns:[1,2,3],rows:[['Категория','Из КПП','Дополнительно','Всего план'],...budget.categories.map(row=>[row.label,money(row.automatic),money(row.additional),money(row.planned)])]},
    {heading:'Факт по категориям',header:true,numericColumns:[1,2,3,4],rows:[['Категория','Факт','Факт − план','Оплачено','Не оплачено'],...budget.categories.map(row=>[row.label,money(row.actual),money(row.variance),money(row.paid),money(row.unpaid)])]},
  ];
  result.push({heading:'Дополнительные показатели',numericRows:[0,1,2,3,4],rows:[
    ['Кадров без длительности',String(director.shots-director.timedShots)],['Дублей во всём журнале',String(project.shooting?.takes.length??0)],
    ['Связей задач и заметок требуют уточнения',String(getPlanningWarnings(project).length)],
    ['Оплачено без смены',money(budget.project.paid)],['Не оплачено без смены',money(budget.project.unpaid)],
  ]});
  for(const [index,day] of (project.production?.days??[]).entries()) {
    const cost=dayCost(day,project.production!,scenes),hours=shiftHours(day.start,day.end),financial=budget.days.find(row=>row.dayId===day.id),progress=filming.days.find(row=>row.dayId===day.id);
    result.push({heading:`Смена ${index+1} · ${day.date||'Без даты'}`,numericRows:[3,4,5,6,7,8,9,10,11,12,13,15,16],rows:[
      ['Сцен / кадров в плане',`${day.scenes.length} / ${day.shots?.length??0}`],['Хронометраж кадров',formatDirectorDuration(getDayShotDuration(day,shots))],
      ['Часов смены / обед / работа',`${number(hours)} / ${number(getLunchHours(day))} / ${number(Math.max(0,hours-getLunchHours(day)))}`],
      ...Object.entries({Актёры:cost.cast,Группа:cost.crew,Оборудование:cost.equipment,Локации:cost.locations,Дополнительно:cost.additional,'План всего':cost.total,Факт:financial?.actual??0,'Факт − план':(financial?.actual??0)-cost.total,Оплачено:financial?.paid??0,'Не оплачено':financial?.unpaid??0}).map(([label,value])=>[label,money(value)]),
      ['Кадров выполнено из плана',String(progress?.completed??0)],['Отставание / снято заранее',`${progress?.behind??0} / ${progress?.ahead??0}`],['Фактически снятых кадров этой смены',String(progress?.actual??0)],['Сцен без покадрового учёта',String(progress?.untrackedScenes??0)],
    ]});
  }
  const groups=groupDirectorShots(project),literary=getScenes(project.blocks);
  result.push({heading:'Сцены и хронометраж кадров',header:true,numericColumns:[1,2,3],columnWidths:[38,10,12,10,30],rows:[['Сцена','Слов','Персонажей','Кадров','Смены / хрон'],...literary.map((scene,index)=>{
    const group=groups.find(row=>row.sceneId===scene.id),source=scenes.find(row=>row.blockId===scene.id);
    const days=(project.production?.days??[]).flatMap((day,i)=>day.scenes.some(row=>row.blockId===scene.id)||(day.shots??[]).some(ref=>shots.some(shot=>shot.shotId===ref.shotId&&shot.sceneId===scene.id))?[`${i+1} · ${day.date||'Без даты'}`]:[]);
    return [`${scene.number}. ${scene.title}`,String(getStatistics(project.blocks.slice(scene.blockIndex,literary[index+1]?.blockIndex)).words),String(source?.characters.length??0),String(group?.shots.length??0),`${days.join('\n')||'Вне плана'}\n${formatDirectorDuration(group?.shots.reduce((sum,shot)=>sum+shot.duration,0)??0)}`];
  })]});
  const names=[...new Set((project.planning?.tasks??[]).map(task=>task.assignee.trim()||'Без ответственного'))].sort((a,b)=>a.localeCompare(b,'ru'));
  result.push({heading:'Задачи по ответственным',header:true,numericColumns:[1,2,3,4,5],rows:[['Ответственный','Всего','Открыто','В работе','Готово','Просрочено'],...names.map(name=>{const summary=getPlanningStatistics({...project,planning:{notes:[],tasks:(project.planning?.tasks??[]).filter(task=>(task.assignee.trim()||'Без ответственного')===name)}});return [name,summary.total,summary.open,summary.doing,summary.done,summary.overdue].map(String);})]});
  result.push({heading:'Ограничения расчёта',rows:[['Страницы и минуты литературного сценария — оценка по объёму текста. Хрон кадров — сумма введённых длительностей. Выполнение КПП — уникальные кадры с зачётными дублями к концу текущего дня. Факт включает только введённые расходы, отрицательная разница не означает итоговую экономию.'],...budget.warnings.map(warning=>[warning]),...getPlanningWarnings(project).map(warning=>[`${warning.title||'Без названия'}: ${warning.messages.join(' ')}`])]});
  return result;
}

function linked(project: Project, item: PlanningLink): string[][] {
  const scene = getScenes(project.blocks).find(row => row.id === item.sceneId);
  const dayIndex = (project.production?.days ?? []).findIndex(row => row.id === item.dayId);
  return [['Сцена', !item.sceneId ? 'Без связи' : scene ? `${scene.number}. ${scene.title}` : 'Удалённая сцена'],
    ['Смена', !item.dayId ? 'Без связи' : dayIndex < 0 ? 'Удалённая смена' : `Смена ${dayIndex + 1} · ${project.production!.days[dayIndex].date || 'Без даты'}`]];
}
function record(project: Project, heading: string, values: [string, string, string?][]): ReportSection {
  const section: ReportSection = { heading, columnWidths: [28, 72], rows: values.map(([label, text]) => [label, text]) };
  values.forEach(([, text, key], index) => {
    if (key && project.textFormats?.[key]) { section.formats ??= {}; section.formats[index] = { 1: fieldTextRuns(project, key, text) }; }
  });
  return section;
}

function notebookReportSectionsWithIds(project: Project, mode: NotebookSection): ReportSection[] {
  if(mode==='statistics')return statisticsSections(project);
  const result: ReportSection[] = [];
  const scenes = getScenes(project.blocks);
  const data = getDevelopment(project);
  const planning = getPlanning(project);
  if (mode === 'notes') planning.notes.forEach((note, index) => result.push(record(project, `${index + 1}. ${note.title || 'Без названия'}`, [
    ['Текст', note.text, `notes:${note.id}:text`], ...linked(project, note).map(([a,b]) => [a,b] as [string,string]),
    ['Цвет', note.color || 'По умолчанию'], ['Создано', note.createdAt], ['Изменено', note.updatedAt], ['ID', note.id],
  ])));
  if (mode === 'tasks') planning.tasks.forEach((task, index) => result.push(record(project, `${index + 1}. ${task.title || 'Без названия'}`, [
    ['Описание', task.description, `tasks:${task.id}:description`], ['Статус', TASK_STATUS_LABELS[task.status]], ['Приоритет', TASK_PRIORITY_LABELS[task.priority]],
    ['Ответственный', task.assignee], ['Срок', task.dueDate], ...linked(project, task).map(([a,b]) => [a,b] as [string,string]),
    ['Создано', task.createdAt], ['Изменено', task.updatedAt], ['ID', task.id],
  ])));
  if (mode === 'characters') project.characters.forEach((character, index) => {
    const speaking = scenes.filter((scene, i) => project.blocks.slice(scene.blockIndex, scenes[i+1]?.blockIndex).some(block => block.type === 'character' && normalizeCharacterName(block.text) === normalizeCharacterName(character.name)));
    result.push(record(project, `${index + 1}. ${character.name || 'Без имени'}`, [
      ['Общее описание', character.description, `development:character:${character.id}:description`],
      ...Object.entries(CHARACTER_PROFILE_FIELDS).map(([key,label]) => [label, character.profile?.[key as keyof typeof CHARACTER_PROFILE_FIELDS] || '', `development:character:${character.id}:profile:${key}`] as [string,string,string]),
      ['Сцены с репликами', speaking.map(scene => `${scene.number}. ${scene.title}`).join('\n')], ['ID', character.id],
    ]));
  });
  if (mode === 'development') result.push(record(project, 'Паспорт истории', [
    ['Название', data.titlePage.title || project.title], ['Жанр', data.titlePage.genre], ['Автор', data.titlePage.author], ['Год', data.titlePage.year],
    ['Дополнительно', data.titlePage.additional, 'development:title:additional'], ['Контакты', data.titlePage.contacts, 'development:title:contacts'],
    ['Логлайн', data.logline, 'development:logline'], ['Синопсис', data.synopsis, 'development:synopsis'],
  ]));
  if (mode === 'cards') {
    for (const sceneId of [...new Set([...scenes.map(scene=>scene.id), ...Object.keys(data.sceneCards)])]) {
      const scene = scenes.find(row => row.id === sceneId); const card = data.sceneCards[sceneId];
      result.push(record(project, scene ? `Сцена ${scene.number}. ${scene.title}` : 'Карточка удалённой сцены', [
        ['Описание', card?.synopsis || '', `development:scene:${sceneId}:synopsis`], ['Цвет', card?.color || 'По умолчанию'], ['ID сцены', sceneId],
      ]));
    }
  }
  if (mode === 'locations') {
    const names = [...new Set([...data.locations.map(row=>row.name), ...scenes.map(scene=>parsedSceneLocation(scene.title)).filter(Boolean)])];
    for (const name of names) {
      const locations = data.locations.filter(row => row.name === name);
      const linkedScenes = scenes.filter(scene => parsedSceneLocation(scene.title).toLocaleLowerCase('ru') === name.toLocaleLowerCase('ru'));
      if (!locations.length) result.push(record(project, name, [['Описание', 'Место найдено в заголовках сценария; карточка локации ещё не создана.'], ['Связанные сцены', linkedScenes.map(scene=>`${scene.number}. ${scene.title}`).join('\n')]]));
      locations.forEach(location => result.push(record(project, location.name || 'Без названия', [['Описание', location.description, `development:location:${location.id}:description`], ['Связанные сцены', linkedScenes.map(scene=>`${scene.number}. ${scene.title}`).join('\n')], ['ID', location.id]])));
    }
  }
  if (mode === 'documents') {
    result.push({ heading: 'Реестр вложений', header: true, numericColumns:[2], columnWidths: [38, 25, 12, 25], rows: [['Название', 'Тип', 'Байт', 'Добавлено'], ...data.documents.map(row=>[row.name,row.mimeType,String(row.size),row.createdAt])] });
    data.documents.forEach(document => result.push(record(project, document.name || 'Без названия', [
      ['ID', document.id], ['Тип', document.mimeType], ['Размер, байт', String(document.size)], ['Добавлено', document.createdAt],
      ['Содержимое', document.mimeType.startsWith('image/') || document.data.startsWith('data:') ? 'Изображение / двоичное вложение: скачайте исходный файл отдельно во вкладке «Материалы проекта».' : document.data],
    ])));
    result.push({ heading: 'О вложениях', rows: [['Документ содержит реестр и полные тексты текстовых материалов. Изображения и двоичные вложения не встроены. Исходные файлы доступны через кнопку «Скачать» материала и сохраняются внутри .kinokit.']] });
  }
  if (!result.length) result.push({ heading: 'Раздел пуст', rows: [['В этом разделе проекта пока нет записей.']] });
  return result;
}

function download(project: Project, mode: NotebookSection, blob: Blob, extension: string) {
  const url=URL.createObjectURL(blob); const link=document.createElement('a'); link.href=url;
  link.download=`${project.title.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').trim() || 'КИНОКИТ'} — ${NOTEBOOK_TITLES[mode]}.${extension}`;
  link.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function exportProjectNotebookCsv(project: Project, mode: NotebookSection): void {
  const cell=(value:string)=>`"${(/^\s*[=+@-]/.test(value)?`'${value}`:value).replace(/"/g,'""')}"`;
  const rows=[[NOTEBOOK_TITLES[mode],project.title],...notebookReportSections(project,mode).flatMap(section=>[[],[section.heading],...section.rows])];
  download(project,mode,new Blob(['\uFEFF',rows.map(row=>row.map(cell).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}),'csv');
}
export async function exportProjectNotebookDocx(project: Project, mode: NotebookSection): Promise<void> {
  const document=new Document({creator:'КИНОКИТ',title:`${project.title} — ${NOTEBOOK_TITLES[mode]}`,styles:{default:{document:{run:{font:'Arial',size:19}}}},sections:[{
    properties:{page:{size:{width:11906,height:16838},margin:{top:850,bottom:850,left:850,right:850}}},footers:{default:reportDocxFooter(project.title)},
    children:[...reportDocxTitle(NOTEBOOK_TITLES[mode],project.title),...notebookReportSections(project,mode).flatMap(reportDocxSection)],
  }]}); download(project,mode,await Packer.toBlob(document),'docx');
}
export function printProjectNotebook(project: Project, mode: NotebookSection): void {
  const popup=window.open('','_blank','width=1000,height=800'); if(!popup)throw new Error('Разрешите всплывающее окно для печати документа.');
  popup.document.write(reportHtml(NOTEBOOK_TITLES[mode],project.title,notebookReportSections(project,mode))); popup.document.close();popup.focus();
}

export async function exportProjectNotebookXlsx(project: Project, mode: NotebookSection): Promise<void> {
  const { downloadXlsx, reportXlsxSheets } = await import('./xlsx');
  await downloadXlsx(`${project.title} — ${NOTEBOOK_TITLES[mode]}`, reportXlsxSheets(notebookReportSections(project, mode, false)));
}

export function notebookReportSections(project: Project, mode: NotebookSection, includeIds = true): ReportSection[] {
  const sections = notebookReportSectionsWithIds(project, mode);
  return includeIds ? sections : sections.map(section => ({...section, rows: section.header ? section.rows : section.rows.filter(row => row[0] !== 'ID' && row[0] !== 'ID сцены')}));
}
