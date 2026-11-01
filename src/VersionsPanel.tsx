import { downloadXlsx, type XlsxSheet } from './xlsx';
import { useCallback, useEffect, useState } from 'react';
import type { Project } from './domain';
import type { Access } from './sharing';
import { fetchServerHistory, fetchServerHistorySnapshot } from './serverHistory';
import { checkpointProjectHistory, diffProjectHistory, historyPathLabel, listProjectHistory, type HistoryChange, type HistoryEntry } from './projectHistory';
import './versions.css';

interface LogItem {id:string;createdAt:string;author:string;label:string;revision?:number;local?:HistoryEntry}
interface Props {project:Project;onRestore:(snapshot:Project,label:string)=>void|Promise<void>;onNotice?:(message:string)=>void;access?:Access;pending?:boolean}
const time=(value:string)=>`${new Date(value).toLocaleDateString('ru-RU')} ${new Date(value).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit',second:'2-digit',fractionalSecondDigits:3})}`;
function readableHistorySheets(entries: {createdAt:string;author:string;label:string;project:Project;details?:HistoryChange[]}[]): XlsxSheet[] {
  const sectionLabels:Record<string,string>={title:'Название проекта',blocks:'Сценарий',characters:'Персонажи',comments:'Комментарии',versions:'Версии',development:'Разработка',production:'КПП и ресурсы',director:'Режиссёрский сценарий',planning:'Заметки и задачи',shooting:'Продакшен',textFormats:'Форматирование',screenplayExport:'Экспорт',strictFormatting:'Шаблон',scriptAlignment:'Выравнивание',screenplayView:'Вид сценария'};
  const fieldLabels:Record<string,string>={text:'Текст',name:'Название',description:'Описание',notes:'Примечания',date:'Дата',start:'Начало',end:'Конец',quantity:'Количество',rate:'Ставка',amount:'Сумма',status:'Статус',contact:'Контакт',call:'Вызов',actor:'Актёр',character:'Персонаж',role:'Должность',title:'Название',duration:'Хронометраж',порядок:'Порядок записей'};
  const changes:XlsxSheet['rows']=[['Снимок', 'Дата', 'Раздел', 'Изменённое поле', 'Было', 'Стало']];
  const chronological=[...entries].sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
  const summary:XlsxSheet['rows']=[['Снимок','Дата','Автор','Описание','Изменений полей','Проект','Блоков','Персонажей','Смен','Кадров','Дублей']];
  chronological.forEach((entry,index)=>{
    const details=entry.details??(index?diffProjectHistory(chronological[index-1].project,entry.project):[]);
    summary.push([index+1,time(entry.createdAt),entry.author,entry.label,details.length,entry.project.title,entry.project.blocks.length,entry.project.characters.length,entry.project.production?.days.length??0,entry.project.director?.shots.length??0,entry.project.shooting?.takes.length??0]);
    for(const detail of details){
      const parts=detail.path.split('.'),last=parts.at(-1)!;
      if(/^(?:id|projectId|blockId|sceneId|shotId|resourceId|equipmentId|locationId|sceneAssignmentId|castIds|crewIds)$/.test(last))continue;
      const custom=entry.project.production?.customFields?.find(field=>field.id===last)?.name??entry.project.director?.columns.find(column=>column.id===last)?.name;
      const value=(input:string)=>/^data:[^,]*;base64,/i.test(input)?'Двоичное вложение (содержимое в JSON)':last==='порядок'?'Порядок записей изменён':input;
      changes.push([index+1,time(entry.createdAt),sectionLabels[parts[0]]??'Параметры проекта',custom??fieldLabels[last]??'Состав или параметры записи',value(detail.before),value(detail.after)]);
    }
  });
  const offset=summary.length+2;return [{name:'Журнал версий',rows:[...summary,[],['Изменения по снимкам'],...changes],headerRows:[0,offset],sectionRows:[summary.length+1],freezeRows:1} as XlsxSheet];
}
export default function VersionsPanel({project,onRestore,onNotice,access,pending=false}:Props){
  const [entries,setEntries]=useState<LogItem[]>([]),[selected,setSelected]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [query,setQuery]=useState(''),[cutoff,setCutoff]=useState(''),[name,setName]=useState(''),[section,setSection]=useState('');
  const [snapshot,setSnapshot]=useState<Project|null>(null),[details,setDetails]=useState<HistoryChange[]>([]),[confirm,setConfirm]=useState(false);
  const reload=useCallback(async()=>{
    try{if(access){const result=await fetchServerHistory(access);setEntries(previous=>JSON.stringify(previous)===JSON.stringify(result)?previous:result);setError('');}
      else {const result=await listProjectHistory(project.id);setEntries(result.entries.map(local=>({...local,local})));setError(result.error??'');}}
    catch(error){setError(error instanceof Error?error.message:String(error));}
  },[project.id,access?.roomId,access?.token]);
  useEffect(()=>{setSelected('');setSnapshot(null);setConfirm(false);setSection('');void reload();},[reload]);
  useEffect(()=>{const changed=()=>{void reload();};window.addEventListener('kinokit-history-change',changed);return()=>window.removeEventListener('kinokit-history-change',changed);},[reload]);
  useEffect(()=>{if(!access)return;const interval=setInterval(()=>{void reload();},5000);return()=>clearInterval(interval);},[reload,access]);
  useEffect(()=>{let cancelled=false;setSnapshot(null);setDetails([]);setConfirm(false);const index=entries.findIndex(item=>item.id===selected);if(index<0)return;
    const item=entries[index];
    void(async()=>{try{const current=item.local?.project??(await fetchServerHistorySnapshot(access!,item.id)).project;
      let changes=item.local?.details??[];if(!item.local&&entries[index+1]){const previous=(await fetchServerHistorySnapshot(access!,entries[index+1].id)).project;changes=diffProjectHistory(previous,current);}
      if(!cancelled){setSnapshot(current);setDetails(changes);}}
      catch(error){if(!cancelled)setError(error instanceof Error?error.message:String(error));}})();return()=>{cancelled=true;};
  },[selected,entries,access?.roomId,access?.token]);
  const limit=cutoff?new Date(cutoff).getTime():Infinity;
  const visible=entries.filter(item=>new Date(item.createdAt).getTime()<=limit&&(!section||!item.local||item.local.details.some(detail=>detail.path.split('.')[0]===section))&&(!query||`${item.label} ${item.author} ${item.local?.details.map(change=>`${historyPathLabel(change.path)} ${change.before} ${change.after}`).join(' ')??''}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())));
  const active=entries.find(item=>item.id===selected);
  const changes=details.filter(change=>(!section||change.path.split('.')[0]===section)&&(!query||`${historyPathLabel(change.path)} ${change.before} ${change.after}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())));
  async function restore(value:Project,label:string){setBusy(true);try{await onRestore(value,label);setConfirm(false);await reload();}catch(error){setError(error instanceof Error?error.message:String(error));}finally{setBusy(false);}}
  async function checkpoint(){setBusy(true);const result=await checkpointProjectHistory(project,name);setBusy(false);if(result.error){setError(result.error);onNotice?.(result.error);}else{setName('');setSelected(result.entries[0].id);await reload();onNotice?.('Сохранён полный снимок проекта.');}}
  async function download(excel=false){setBusy(true);try{const snapshots=[];for(const item of entries){snapshots.push(item.local??await fetchServerHistorySnapshot(access!,item.id));}if(excel){await downloadXlsx(`${project.title} — полный журнал`,readableHistorySheets(snapshots));return;}const blob=new Blob([JSON.stringify({format:'kinokit-history',version:1,projectId:project.id,exportedAt:new Date().toISOString(),entries:snapshots},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=`kinokit-history-${project.id}.json`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(error){setError(`Не удалось скачать полный журнал: ${error instanceof Error?error.message:String(error)}`);}finally{setBusy(false);}}
  return <section className="versions-panel">
    <div className="versions-intro"><div><h2>Журнал изменений</h2><p>{access?'Полные серверные снимки после каждого сохранения.':'Полные снимки проекта после каждого изменения в этом браузере.'} Откат включает сценарий, персонажей, КПП, смету, заметки и остальные данные. История до включения журнала недоступна.{access?' Поиск списка работает по автору и описанию; поиск полей — внутри выбранного снимка.':''}</p></div><div className="versions-actions"><button className="outline-button" onClick={()=>void reload()}>Обновить журнал</button><button className="outline-button" disabled={busy||!entries.length} onClick={()=>void download(true)}>Журнал Excel</button><button className="outline-button" disabled={busy||!entries.length} onClick={()=>void download()}>Скачать полный журнал JSON</button></div></div>
    {error&&<p className="versions-error" role="alert">{error}</p>}
    {!access&&<div className="versions-checkpoint"><label>Именованный снимок<input value={name} onChange={event=>setName(event.target.value)} placeholder="Например: перед правками продюсера"/></label><button className="gold-button" disabled={busy} onClick={()=>void checkpoint()}>Сохранить снимок</button></div>}
    <div className="versions-filters"><label>Найти в журнале<input type="search" value={query} onChange={event=>setQuery(event.target.value)} placeholder={access?"Ревизия или автор":"Текст, поле или автор"}/></label><label>Состояние не позднее<input type="datetime-local" step="0.001" value={cutoff} onChange={event=>setCutoff(event.target.value)}/></label>{!access&&<label>Раздел<select value={section} onChange={event=>setSection(event.target.value)}><option value="">Все разделы</option>{[['blocks','Сценарий'],['characters','Персонажи'],['comments','Комментарии'],['development','Разработка'],['director','Режиссёрский сценарий'],['production','КПП, ресурсы и смета'],['planning','Заметки и задачи'],['shooting','Продакшен'],['textFormats','Форматирование'],['screenplayExport','Экспорт']].map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>}</div>
    {cutoff&&visible.length>0&&<p className="versions-cutoff">Ближайший доступный снимок до указанного момента: <button onClick={()=>setSelected(visible[0].id)}>{time(visible[0].createdAt)}</button></p>}
    <div className="versions-layout"><div className="versions-list" aria-label="Снимки проекта">{visible.length?visible.map(item=><button key={item.id} className={`versions-item ${item.id===selected?'selected':''}`} onClick={()=>setSelected(item.id)}><span><b>{item.label}</b><small>{time(item.createdAt)} · {item.author}{item.revision!==undefined?` · ревизия ${item.revision}`:''}</small></span>{item.local&&<span className="versions-count">{item.local.details.length} полей</span>}</button>):<p className="versions-empty">{entries.length?'Нет изменений по выбранным условиям.':'Журнал пока пуст. Сохраните снимок или внесите изменение.'}</p>}</div>
      <div className="versions-detail">{active?<><div className="versions-detail-heading"><div><h3>{active.label}</h3><p>{time(active.createdAt)} · {active.author}</p></div><button className="gold-button" disabled={!snapshot||busy||pending} onClick={()=>setConfirm(true)}>Восстановить этот момент</button></div>{pending&&<p role="status">Дождитесь сохранения текущих изменений перед откатом.</p>}{confirm&&snapshot&&<div className="versions-confirm" role="alert"><p>Все разделы проекта будут возвращены к выбранному снимку. Текущее состояние сохранится в журнале перед откатом.</p><div><button className="gold-button" disabled={busy||pending} onClick={()=>void restore(snapshot,active.label)}>Подтвердить восстановление</button><button className="outline-button" onClick={()=>setConfirm(false)}>Отмена</button></div></div>}
        {!snapshot?<p>Загрузка снимка…</p>:<><p className="versions-summary">{snapshot.blocks.length} блоков сценария · {snapshot.characters.length} персонажей · {snapshot.production?.days.length??0} съёмочных дней · {snapshot.director?.shots.length??0} кадров · {snapshot.shooting?.takes.length??0} дублей · {details.length} изменений полей относительно предыдущего снимка</p>{changes.map((change,index)=><details className="versions-change" key={`${change.path}-${index}`}><summary>{historyPathLabel(change.path)}</summary><div className="versions-diff"><div><b>До</b><pre>{change.before||'∅'}</pre></div><div><b>После</b><pre>{change.after||'∅'}</pre></div></div></details>)}{!changes.length&&<p className="versions-empty">{details.length?'Нет полей по выбранным условиям.':'Полный снимок сохранён без списка изменений (начальное состояние или именованный снимок).'}</p>}</>}
      </>:<p className="versions-empty">Выберите снимок, чтобы увидеть изменённые поля и восстановить проект.</p>}</div></div>
    {project.versions.length>0&&<details className="versions-legacy"><summary>Прежние снимки только сценария ({project.versions.length})</summary><p>Эти версии содержат только блоки сценария. Остальные разделы останутся текущими.</p>{project.versions.map(version=><div className="versions-legacy-row" key={version.id}><div><b>{version.name}</b><small>{time(version.createdAt)} · {version.blocks.length} блоков</small></div><button className="outline-button" disabled={busy||pending} onClick={()=>{if(window.confirm('Восстановить только текст сценария? Текущее состояние будет сохранено в журнале.'))void restore({...project,blocks:structuredClone(version.blocks)},`Сценарий: ${version.name}`);}}>Восстановить сценарий</button></div>)}</details>}
  </section>;
}
