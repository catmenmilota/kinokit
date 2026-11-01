import { useState, type ReactNode } from 'react';
import type { Project } from './domain';
import { createShootDay, getDayShotDuration, productionScenes, productionShots, type ProductionData, type ScheduledScene, type ScheduledShot, type ShootDay } from './production';
import { productionFields } from './productionFields';
import { moveBoardDay, patchBoardItem, placeBoardItem, unplaceBoardItem, type BoardItem } from './scheduleBoardModel';
import HorizontalTableScroll from './HorizontalTableScroll';
import ShotTimingFields from './ShotTimingFields';
import { RichTextField } from './richText';
import './schedule-board.css';

type DragItem=BoardItem|{kind:'day';id:string};
export default function ScheduleBoard({project,data,onChange,renderDayExtras}:{project:Project;data:ProductionData;onChange:(data:ProductionData)=>void;renderDayExtras:(day:ShootDay)=>ReactNode}) {
  const [drag,setDrag]=useState<DragItem|null>(null),[query,setQuery]=useState('');
  const scenes=productionScenes(project),shots=productionShots(project);
  const sceneIds=new Set(data.days.flatMap(day=>day.scenes.map(row=>row.blockId))),shotIds=new Set(data.days.flatMap(day=>(day.shots??[]).map(row=>row.shotId)));
  const currentProject={...project,production:data};
  const patchDay=(day:ShootDay,patch:Partial<ShootDay>)=>onChange({...data,days:data.days.map(row=>row.id===day.id?{...row,...patch}:row)});
  const matches=(text:string)=>!query.trim()||text.toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru'));
  const begin=(event:React.DragEvent,item:DragItem)=>{setDrag(item);event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',item.id);};
  const drop=(event:React.DragEvent,day:ShootDay,before?:BoardItem)=>{
    if(!drag)return;event.preventDefault();event.stopPropagation();
    if(drag.kind==='day'){const target=data.days.findIndex(row=>row.id===day.id);onChange(moveBoardDay(data,drag.id,target));}
    else onChange(placeBoardItem(currentProject,drag,day.id,before?.kind===drag.kind?before.id:undefined));
    setDrag(null);
  };
  const card=(item:BoardItem,day?:ShootDay,ref?:ScheduledScene|ScheduledShot,index=0)=>{
    const scene=item.kind==='scene'?scenes.find(row=>row.blockId===item.id):undefined;
    const shot=item.kind==='shot'?shots.find(row=>row.shotId===item.id):undefined;
    const title=scene?.title??shot?.description??(ref&&('sourceTitle'in ref?ref.sourceTitle:ref.sourceDescription))??'Источник удалён';
    const number=scene?.number??shot?.number??'—',characters=scene?.characters??shot?.characters??[];
    if(!matches(`${title} ${characters.join(' ')} ${number} ${ref?.notes??''}`))return null;
    const patch=(values:Partial<ScheduledScene&ScheduledShot>)=>onChange(patchBoardItem(data,item,values));
    const rows=day?(item.kind==='scene'?day.scenes:day.shots??[]):[];
    return <article className={`schedule-strip schedule-strip-${item.kind}`} key={`${item.kind}:${item.id}`} onDragOver={event=>{if(day&&drag)event.preventDefault();}} onDrop={event=>day&&drop(event,day,item)}>
      <header><b>{item.kind==='scene'?'Сцена':'Кадр'} {number}</b><button type="button" className="schedule-drag" draggable onDragStart={event=>begin(event,item)} onDragEnd={()=>setDrag(null)} aria-label={`Перетащить ${item.kind==='scene'?'сцену':'кадр'} ${number}`}>⠿</button></header>
      <p className="schedule-strip-title">{title||'Без описания'}</p>{characters.length>0&&<p className="schedule-strip-cast">{characters.join(', ')}</p>}
      {shot&&<small>{shot.sceneNumber?`Сцена ${shot.sceneNumber} · `:''}{shot.duration} сек. экранного времени</small>}
      {ref&&<p className="schedule-strip-time">{ref.start||'—'} — {ref.end||'—'}</p>}
      <label className="schedule-strip-move">Смена<select aria-label={`Смена ${item.kind==='scene'?'сцены':'кадра'} ${number}`} value={day?.id??''} onChange={event=>{onChange(event.target.value?placeBoardItem(currentProject,item,event.target.value):unplaceBoardItem(data,item));}}><option value="">Не назначена</option>{data.days.map((row,i)=><option value={row.id} key={row.id}>День {i+1} · {row.date||'без даты'}</option>)}</select></label>
      {ref&&<>{day&&<div className="schedule-strip-order"><button type="button" disabled={index===0} onClick={()=>onChange(placeBoardItem(currentProject,item,day.id,item.kind==='scene'?(rows[index-1] as ScheduledScene).blockId:(rows[index-1] as ScheduledShot).shotId))} aria-label={`Выше: ${item.kind} ${number}`}>↑</button><button type="button" disabled={index===rows.length-1} onClick={()=>{const next=rows[index+2];onChange(placeBoardItem(currentProject,item,day.id,next?(item.kind==='scene'?(next as ScheduledScene).blockId:(next as ScheduledShot).shotId):undefined));}} aria-label={`Ниже: ${item.kind} ${number}`}>↓</button></div>}
        <details><summary>Время, примечания и поля</summary>{item.kind==='shot'?<ShotTimingFields shot={ref as ScheduledShot} label={`кадра ${number}`} editable onChange={patch}/>:<div className="schedule-strip-clock"><label>Начало<input type="time" value={ref.start} onChange={event=>patch({start:event.target.value})}/></label><label>Конец<input type="time" value={ref.end} onChange={event=>patch({end:event.target.value})}/></label></div>}
        <label>Примечания<RichTextField rows={3} value={ref.notes} formatKey={`production:${day?.id??'backlog'}:${item.id}:notes`} onChange={event=>patch({notes:event.target.value})}/></label>
        {productionFields(data,item.kind).map(field=><label key={field.id}>{field.name}<RichTextField rows={2} value={ref.customValues?.[field.id]??''} formatKey={`production:${day?.id??'backlog'}:${item.id}:custom:${field.id}`} onChange={event=>patch({customValues:{...ref.customValues,[field.id]:event.target.value}})}/></label>)}</details>
      </>}
    </article>;
  };
  const unplannedScenes=[...new Set([...scenes.map(scene=>scene.blockId),...(data.unassignedScenes??[]).map(ref=>ref.blockId)])].filter(id=>!sceneIds.has(id));
  const unplannedShots=[...new Set([...shots.map(shot=>shot.shotId),...(data.unassignedShots??[]).map(ref=>ref.shotId)])].filter(id=>!shotIds.has(id));
  return <section className="schedule-board" aria-label="Таблица съёмочных смен">
    <div className="schedule-board-tools"><label>Поиск сцен и кадров<input type="search" value={query} onChange={event=>setQuery(event.target.value)} placeholder="Описание, номер, персонаж…"/></label><button type="button" className="outline-button" onClick={()=>onChange({...data,days:[...data.days,createShootDay()]})}>＋ Съёмочный день</button></div>
    <p className="schedule-board-hint">Переносите карточки за ⠿ в нужную смену или выбирайте её в списке. Сцены и кадры имеют отдельный порядок. Изменения общие с карточками дней и вызывными.</p>
    <HorizontalTableScroll label="Таблица смен: горизонтальная прокрутка"><div className="schedule-board-columns">
      <section className="schedule-board-day schedule-board-unassigned" onDragOver={event=>{if(drag&&drag.kind!=='day')event.preventDefault();}} onDrop={event=>{if(drag&&drag.kind!=='day'){event.preventDefault();onChange(unplaceBoardItem(data,drag));setDrag(null);}}}><header><h3>Не назначены</h3><small>{unplannedScenes.length} сцен · {unplannedShots.length} кадров</small></header><h4>Сцены</h4>{unplannedScenes.map(id=>card({kind:'scene',id},undefined,data.unassignedScenes?.find(ref=>ref.blockId===id)))}<h4>Кадры</h4>{unplannedShots.map(id=>card({kind:'shot',id},undefined,data.unassignedShots?.find(ref=>ref.shotId===id)))}{!unplannedScenes.length&&!unplannedShots.length&&<p>Все сцены и кадры назначены.</p>}</section>
      {data.days.map((day,index)=><section className={`schedule-board-day ${drag?'schedule-board-drop':''}`} key={day.id} aria-label={`Смена ${index+1}`} onDragOver={event=>{if(drag)event.preventDefault();}} onDrop={event=>drop(event,day)}>
        <header><div><h3>День {index+1}</h3><small>{day.date||'Дата не назначена'}</small></div><button type="button" className="schedule-drag" draggable onDragStart={event=>begin(event,{kind:'day',id:day.id})} onDragEnd={()=>setDrag(null)} aria-label={`Перетащить день ${index+1}`}>⠿</button></header>
        <div className="schedule-day-order"><button type="button" disabled={index===0} onClick={()=>onChange(moveBoardDay(data,day.id,index-1))} aria-label={`День ${index+1} влево`}>←</button><button type="button" disabled={index===data.days.length-1} onClick={()=>onChange(moveBoardDay(data,day.id,index+1))} aria-label={`День ${index+1} вправо`}>→</button></div>
        <p>Вызов группы: <b>{day.crewCall||day.start||'—'}</b><br/>{day.location||'Локация не указана'}</p>
        <details className="schedule-day-settings"><summary>Параметры смены</summary><label>Дата<input type="date" value={day.date} onChange={event=>patchDay(day,{date:event.target.value})}/></label><div className="schedule-strip-clock"><label>Начало<input type="time" value={day.start} onChange={event=>patchDay(day,{start:event.target.value})}/></label><label>Конец<input type="time" value={day.end} onChange={event=>patchDay(day,{end:event.target.value})}/></label></div><label>Вызов группы<input type="time" value={day.crewCall??''} onChange={event=>patchDay(day,{crewCall:event.target.value})}/></label><label>Локация<input value={day.location} onChange={event=>patchDay(day,{location:event.target.value})}/></label><label>Адрес<input value={day.address} onChange={event=>patchDay(day,{address:event.target.value})}/></label><label>Примечания<RichTextField value={day.notes} rows={3} formatKey={`production:${day.id}:notes`} onChange={event=>patchDay(day,{notes:event.target.value})}/></label>{renderDayExtras(day)}</details>
        <h4>Сцены · {day.scenes.length}</h4>{day.scenes.map((ref,i)=>card({kind:'scene',id:ref.blockId},day,ref,i))}
        <h4>Кадры · {day.shots?.length??0}</h4>{(day.shots??[]).map((ref,i)=>card({kind:'shot',id:ref.shotId},day,ref,i))}
        <footer>Экранный хрон кадров: {getDayShotDuration(day,shots)} сек.{!day.scenes.length&&!day.shots?.length&&<p>Перенесите сюда сцену или кадр.</p>}</footer>
      </section>)}
    </div></HorizontalTableScroll>
  </section>;
}
