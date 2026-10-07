import { useState } from 'react';
import { getStatistics, type Project } from './domain';
import { reconcileCommentAnchors } from './review';
import { usePreferences } from './preferences';
import { inspectScript, typographyBlock } from './writerTools';
import './customization.css';

export default function WriterToolsPanel({project,onChange}:{project:Project;onChange:(next:Project)=>void}) {
  const [preferences,update]=usePreferences();const [preview,setPreview]=useState(false);const [notice,setNotice]=useState('');
  const stats=getStatistics(project);const issues=inspectScript(project.blocks);
  const options={ellipsis:preferences.typographyEllipsis,quotes:preferences.typographyQuotes};
  const blocks=project.blocks.map(block=>typographyBlock(block,options));
  const changed=blocks.filter((block,index)=>block!==project.blocks[index]);
  const [snapshot,setSnapshot]=useState('');
  const stamp=JSON.stringify({blocks:project.blocks,options});const stale=preview&&snapshot!==stamp;
  return <div className="tools-grid writer-tools">
    <section className="dev-sheet"><h3>Проверка структуры</h3><p className="dev-caption">Замечания не являются ошибками автоматически: повтор сцены может быть намеренным.</p><p>{issues.length?`Замечаний: ${issues.length}`:'Пустых блоков, повторов сцен и реплик без персонажа не найдено.'}</p><ol className="writer-issues">{issues.map((issue,index)=><li key={`${issue.id}-${index}`}><b>{issue.label}</b><span>{issue.detail}</span><small>Блок {project.blocks.findIndex(block=>block.id===issue.id)+1}</small></li>)}</ol></section>
    <section className="dev-sheet"><h3>Темп и цель текста</h3><div className="preferences-fields"><label>Слов в минуту при чтении<input type="number" min={60} max={400} value={preferences.readingWpm} onChange={event=>{const n=Number(event.target.value);if(Number.isInteger(n)&&n>=60&&n<=400)update({readingWpm:n});}}/></label><label>Цель, слов<input type="number" min={100} max={100000} step={100} value={preferences.wordGoal} onChange={event=>{const n=Number(event.target.value);if(Number.isInteger(n)&&n>=100&&n<=100000)update({wordGoal:n});}}/></label></div><p><strong>{stats.words.toLocaleString('ru-RU')}</strong> / {preferences.wordGoal.toLocaleString('ru-RU')} слов</p><progress max={preferences.wordGoal} value={Math.min(stats.words,preferences.wordGoal)} aria-label="Прогресс цели текста"/><p>Чтение всего текста: ≈ {(stats.words/preferences.readingWpm).toFixed(1)} мин.<br/>Сценарный хронометраж по объёму: ≈ {stats.minutes} мин.</p><p className="dev-caption">Обе оценки приблизительны. Скорость чтения не учитывает паузы, действие и монтаж; это не длительность готового фильма.</p></section>
    <section className="dev-sheet"><h3>Типографика с предпросмотром</h3><label className="dev-checkbox"><input type="checkbox" checked={preferences.typographyEllipsis} onChange={event=>{update({typographyEllipsis:event.target.checked});setPreview(false);}}/>Три точки → многоточие</label><label className="dev-checkbox"><input type="checkbox" checked={preferences.typographyQuotes} onChange={event=>{update({typographyQuotes:event.target.checked});setPreview(false);}}/>Парные прямые кавычки → «ёлочки»</label><p className="dev-caption">Идентификаторы блоков и форматирование сохраняются. Непарные кавычки остаются как есть. Изменённые цитаты комментариев потребуют проверки.</p><button onClick={()=>{setSnapshot(stamp);setPreview(true);setNotice('');}}>Показать изменения</button>
      {preview&&<><p>Будет изменено блоков: {changed.length}</p><div className="typography-preview">{changed.map(block=><div key={block.id}><del>{project.blocks.find(item=>item.id===block.id)?.text}</del><ins>{block.text}</ins></div>)}</div>{stale&&<p role="status">Текст изменился после предпросмотра. Обновите предпросмотр.</p>}<button disabled={!changed.length||stale} onClick={()=>{if(snapshot!==JSON.stringify({blocks:project.blocks,options}))return;onChange({...project,blocks,comments:reconcileCommentAnchors(project.comments,project.blocks,blocks)});setPreview(false);setNotice(`Обработано блоков: ${changed.length}.`);}}>Применить {changed.length} изменений</button></>}{notice&&<p role="status">{notice}</p>}
    </section>
  </div>;
}
