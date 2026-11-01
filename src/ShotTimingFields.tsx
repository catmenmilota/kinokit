import { shotWorkMinutes, shotEndForDuration, shotTimingWarning, shotTimingText, type ScheduledShot } from './production';

export default function ShotTimingFields({shot,label,editable,onChange}:{shot:ScheduledShot;label:string;editable:boolean;onChange:(patch:Partial<ScheduledShot>)=>void}) {
  if(!editable)return <div style={{whiteSpace:'pre-wrap'}}>{shotTimingText(shot)}</div>;
  const timing=shot.timing??{makeupMinutes:0,setupMinutes:0,motor:''};
  const warning=shotTimingWarning(shot);
  return <div className="shot-timing-fields">
    <label>Начало<input aria-label={`Начало ${label}`} type="time" value={shot.start} onChange={event=>onChange({start:event.target.value})}/></label>
    <label>Конец<input aria-label={`Конец ${label}`} type="time" value={shot.end} onChange={event=>onChange({end:event.target.value})}/></label>
    <label>Перегрим, мин.<input aria-label={`Перегрим ${label}, минуты`} type="number" min={0} max={1439} step={1} value={shot.timing?.makeupMinutes??''} onChange={event=>onChange({timing:{...timing,makeupMinutes:Math.min(1439,Math.max(0,Math.floor(Number(event.target.value)||0)))}})}/></label>
    <label>Перестройка, мин.<input aria-label={`Перестройка ${label}, минуты`} type="number" min={0} max={1439} step={1} value={shot.timing?.setupMinutes??''} onChange={event=>onChange({timing:{...timing,setupMinutes:Math.min(1439,Math.max(0,Math.floor(Number(event.target.value)||0)))}})}/></label>
    <label>Мотор<input aria-label={`Мотор ${label}`} type="time" value={timing.motor} onChange={event=>onChange({timing:{...timing,motor:event.target.value}})}/></label>
    <label>Общее время, мин.<input aria-label={`Общее время ${label}, минуты`} type="number" min={0} max={1439} step={1} disabled={!shot.start} value={shot.start&&shot.end?shotWorkMinutes(shot):''} onChange={event=>onChange({end:event.target.value===''?'':shotEndForDuration(shot.start,Math.min(1439,Math.max(0,Math.floor(Number(event.target.value)||0))))})}/></label>
    <small>Общее время — от начала до конца, включая подготовку. Изменение длительности пересчитывает конец. Ночной переход через полночь учитывается.</small>
    {warning&&<p role="status" className="shot-timing-warning">{warning}</p>}
  </div>;
}
