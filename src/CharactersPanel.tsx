import { useEffect, useState } from 'react';
import { CHARACTER_PROFILE_FIELDS, getScenes, normalizeCharacterName, renameCharacter, type Character, type CharacterProfileField, type Project } from './domain';
import { RichTextField } from './richText';
import './characters.css';
import NotebookExportButtons from './NotebookExportButtons';

const groups: {title:string;fields:CharacterProfileField[]}[] = [
  {title:'Паспорт и образ',fields:['role','age','pronouns','occupation','appearance','mannerisms','voice']},
  {title:'Характер и конфликт',fields:['personality','strengths','weaknesses','goal','need','motivation','conflict','fear','secret']},
  {title:'История и развитие',fields:['backstory','relationships','arc','notes']},
];
function CharacterDetail({project,character,onChange}:{project:Project;character:Character;onChange:(project:Project)=>void}) {
  const [name,setName]=useState(character.name); const [error,setError]=useState('');
  useEffect(()=>{setName(character.name);setError('');},[character.id,character.name]);
  const update=(change:Partial<Character>)=>onChange({...project,characters:project.characters.map(item=>item.id===character.id?{...item,...change,autoCreated:false}:item)});
  const commit=()=>{
    if(!normalizeCharacterName(name)){setError('Укажите имя персонажа.');return;}
    if(project.characters.some(item=>item.id!==character.id&&normalizeCharacterName(item.name)===normalizeCharacterName(name))){setError('Персонаж с таким именем уже существует. Выберите другое имя.');return;}
    onChange(renameCharacter(project,character.id,name.trim()));setError('');
  };
  const cues=project.blocks.filter(block=>block.type==='character'&&normalizeCharacterName(block.text)===normalizeCharacterName(character.name));
  const scenes=getScenes(project.blocks).filter((scene,index,all)=>project.blocks.slice(scene.blockIndex,all[index+1]?.blockIndex).some(block=>cues.some(cue=>cue.id===block.id)));
  return <article className="character-detail">
    <header><div><p className="character-eyebrow">БИБЛИЯ ПЕРСОНАЖА</p><h2>{character.name}</h2><p>{cues.length} обозначений говорящего · {scenes.length} сцен</p></div></header>
    <section className="character-detail-section"><h3>Имя в сценарии</h3><div className="character-rename"><input aria-label="Новое имя персонажа" value={name} onChange={event=>{setName(event.target.value);setError('');}} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();commit();}if(event.key==='Escape')setName(character.name);}}/><button className="gold-button" disabled={name.trim()===character.name} onClick={commit}>Переименовать везде</button></div>{error&&<p role="alert" className="character-error">{error}</p>}<p className="character-help">Обновляет полное имя в заголовках, действиях, ремарках и обозначениях говорящего, а также в КПП. Реплики, лирика и сохранённые версии сохраняют исходный текст. Склонения и псевдонимы можно заменить через поиск редактора.</p></section>
    <section className="character-detail-section"><h3>Общее описание</h3><label><span>Кто этот персонаж?</span><RichTextField formatKey={`development:character:${character.id}:description`} rows={5} value={character.description} placeholder="Краткий портрет, место в истории, особенности…" onChange={event=>update({description:event.target.value})}/></label></section>
    {groups.map(group=><details className="character-detail-section" open key={group.title}><summary>{group.title}</summary><div className="character-fields">{group.fields.map(field=><label key={field}><span>{CHARACTER_PROFILE_FIELDS[field]}</span><RichTextField formatKey={`development:character:${character.id}:profile:${field}`} rows={field==='backstory'||field==='arc'||field==='relationships'?5:3} value={character.profile?.[field]??''} placeholder={CHARACTER_PROFILE_FIELDS[field]} onChange={event=>update({profile:{...character.profile,[field]:event.target.value}})}/></label>)}</div></details>)}
    <section className="character-detail-section"><h3>Сцены с репликами персонажа</h3>{scenes.length?<ol className="character-scenes">{scenes.map(scene=><li key={scene.id}><b>{scene.number}.</b> {scene.title}</li>)}</ol>:<p className="character-help">Сцены появятся после добавления реплик этого персонажа.</p>}</section>
    <section className="character-detail-section"><p className="character-help">Удаление карточки сохраняет текст сценария. Если персонаж участвует в диалоге, карточка снова создастся из сценария.</p><button className="danger-button" onClick={()=>{if(window.confirm(`Удалить описание персонажа «${character.name}»? Текст сценария останется.`))onChange({...project,characters:project.characters.filter(item=>item.id!==character.id)});}}>Удалить карточку</button></section>
  </article>;
}
export default function CharactersPanel({project,onChange}:{project:Project;onChange:(project:Project)=>void}) {
  const [selectedId,setSelectedId]=useState(''); const [query,setQuery]=useState('');
  const [notice,setNotice]=useState('');
  const selected=project.characters.find(item=>item.id===selectedId)??project.characters[0];
  const items=project.characters.filter(item=>`${item.name} ${item.description}`.toLocaleLowerCase('ru').includes(query.toLocaleLowerCase('ru')));
  const create=()=>{let number=1;let name='Новый персонаж';while(project.characters.some(item=>normalizeCharacterName(item.name)===normalizeCharacterName(name)))name=`Новый персонаж ${++number}`;const id=crypto.randomUUID();onChange({...project,characters:[...project.characters,{id,name,description:''}]});setSelectedId(id);setQuery('');};
  return <div className="characters-panel"><aside className="character-directory"><div className="character-directory-heading"><h2>Персонажи <small>{project.characters.length}</small></h2><button className="gold-button" onClick={create}>＋ Добавить</button></div><NotebookExportButtons project={project} section="characters" onError={setNotice}/>{notice&&<p className="character-error" role="status">{notice}</p>}<input type="search" value={query} aria-label="Найти персонажа" placeholder="Найти персонажа…" onChange={event=>setQuery(event.target.value)}/><nav aria-label="Персонажи проекта">{items.map((item,index)=><button key={item.id} className={selected?.id===item.id?'selected':''} onClick={()=>setSelectedId(item.id)}><span>{index+1}</span><div><b>{item.name}</b><small>{item.profile?.role||'Карточка персонажа'}</small></div></button>)}</nav>{!items.length&&<p className="character-help">{query?'Персонажи не найдены.':'Имена перед репликами создают карточки автоматически.'}</p>}</aside>{selected?<CharacterDetail key={selected.id} project={project} character={selected} onChange={onChange}/>:<section className="character-detail character-empty"><h2>Создайте героев вашей истории</h2><p>Сохраните подробный портрет, мотивацию, отношения и развитие каждого персонажа.</p><button className="gold-button" onClick={create}>Добавить первого персонажа</button></section>}</div>;
}
