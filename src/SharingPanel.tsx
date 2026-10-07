import { useEffect, useState } from 'react';
import type { Project } from './domain';
import { downloadProject } from './io';
import { saveProject } from './storage';
import AccountPanel from './AccountPanel';
import { describeMergeConflict } from './projectMerge';
import { roomPath, shareUrl, sharingRequest, SHARE_SCOPES, type ShareScope, type SharedLink, type Member } from './sharing';
import type { useSharing } from './useSharing';
import './sharing.css';

export default function SharingPanel({project,sharing}:{project:Project;sharing:ReturnType<typeof useSharing>}) {
  const [links,setLinks]=useState<SharedLink[]>([]); const [members,setMembers]=useState<Member[]>([]);
  const [email,setEmail]=useState(''); const [permission,setPermission]=useState<'view'|'edit'>('view');
  const [message,setMessage]=useState(''); const [busy,setBusy]=useState(false);
  const [linkName,setLinkName]=useState('');const [scopes,setScopes]=useState<ShareScope[]>(['script']);
  const session=sharing.session; const access=session?.access;
  const owner=session?.snapshot.permission==='owner';
  const run=async(action:()=>Promise<void>)=>{setBusy(true);setMessage('');try{await action();}catch(e){setMessage(e instanceof Error?e.message:String(e));}finally{setBusy(false);}};
  const load=async()=>{
    if(!access||!owner)return;
    const [l,m]=await Promise.all([sharingRequest<{links:SharedLink[]}>(`${roomPath(access)}/links`,access),sharingRequest<{members:Member[]}>(`${roomPath(access)}/members`,access)]);
    setLinks(previous=>l.links.map(link=>({...link,url:previous.find(item=>item.linkId===link.linkId)?.url})));setMembers(m.members);
  };
  useEffect(()=>{setLinks([]);setMembers([]);if(owner)void run(load);},[access?.roomId,owner]);
  const backup=()=>saveProject({...structuredClone(project),id:crypto.randomUUID(),title:`${project.title} — локальный вариант ${new Date().toLocaleString('ru-RU')}`});
  return <div className="sharing-panel">
    <section className="sharing-card"><h2>Совместная работа</h2><p>{sharing.status}</p>
      {!session?<><p>Публикация создаёт серверную копию всего проекта: сценарий, смету, заметки, задачи и производственные данные. Доступ получают только выбранные аккаунты или обладатели созданных ссылок.</p><button className="gold-button" disabled={busy} onClick={()=>void run(sharing.publish)}>Опубликовать проект</button>{sharing.hasOwner&&<button className="outline-button" disabled={busy} onClick={()=>void run(sharing.reconnect)}>Подключить сохранённый общий проект</button>}</>
      :<><p>Изменения отправляются автоматически. Правки других участников появляются примерно каждые 2,5 секунды. Независимые изменения объединяются; при пересечении текста, форматирования или порядка появится выбор вариантов.</p><button className="outline-button" onClick={()=>void run(async()=>{backup();sharing.detach();setMessage('Полная копия сохранена в локальных проектах.');})}>Сохранить локальную копию и отключиться</button><button className="outline-button" onClick={()=>downloadProject(project)}>Скачать резервную копию</button></>}
      {session?.conflict&&<div className="sharing-conflict" role="alert"><h3>Два варианта проекта</h3><p>Другой участник сохранил изменения раньше. Ваш текст остаётся в этой вкладке. Перед заменой выбранного варианта оба проекта сохранятся в локальную библиотеку.</p><button className="outline-button" onClick={()=>void run(async()=>{backup();saveProject({...session.conflict!.project,id:crypto.randomUUID(),title:`${session.conflict!.project.title} — серверный вариант`});session.acceptRemote();})}>Открыть вариант сервера</button><button className="outline-button" onClick={()=>void run(async()=>{backup();saveProject({...session.conflict!.project,id:crypto.randomUUID(),title:`${session.conflict!.project.title} — серверный вариант`});session.keepLocal();})}>Сохранить мой вариант на сервер</button></div>}
      {session?.conflict&&session.conflictPaths.length>0&&<div className="review-warning"><p>Требуют вашего выбора:</p><ul>{[...new Set(session.conflictPaths.map(path=>describeMergeConflict(path,project)))].map(label=><li key={label}>{label}</li>)}</ul></div>}
    </section>
    {owner&&access&&<>
      <section className="sharing-card"><h2>Публичные ссылки</h2><p>Любой человек со ссылкой получает выбранное право. Ссылки не публикуются в каталоге; их можно отозвать.</p><div className="sharing-actions">{(['view','edit'] as const).map(mode=><button key={mode} className="outline-button" disabled={busy} onClick={()=>void run(async()=>{const link=await sharingRequest<SharedLink&{token:string}>(`${roomPath(access)}/links`,access,'POST',{permission:mode});setLinks(items=>[...items,{...link,url:shareUrl({roomId:access.roomId,token:link.token})}]);})}>{mode==='view'?'＋ Ссылка на просмотр':'＋ Ссылка на редактирование'}</button>)}</div>
        <form className="sharing-custom-link" onSubmit={e=>{e.preventDefault();void run(async()=>{const link=await sharingRequest<SharedLink&{token:string}>(`${roomPath(access)}/links`,access,'POST',{permission:'view',scopes,name:linkName});setLinks(items=>[...items,{...link,url:shareUrl({roomId:access.roomId,token:link.token})}]);setLinkName('');});}}><h3>Ссылка на выбранные разделы</h3><p>Только чтение. Недоступные разделы не передаются посетителю; скачать весь проект по этой ссылке нельзя.</p><input aria-label="Название ссылки" placeholder="Например: для оператора" value={linkName} maxLength={100} onChange={e=>setLinkName(e.target.value)}/><fieldset className="sharing-scopes"><legend>Что можно видеть</legend>{(Object.entries(SHARE_SCOPES) as [ShareScope,string][]).map(([key,label])=><label key={key}><input type="checkbox" checked={scopes.includes(key)} onChange={e=>setScopes(old=>e.target.checked?[...old,key]:old.filter(item=>item!==key))}/>{label}</label>)}</fieldset><small>Статистика учитывает только выбранные разделы. КПП, смета и режиссёрский сценарий могут включать связанные сведения, необходимые для их просмотра.</small><button className="gold-button" disabled={busy||!scopes.length}>Создать ссылку на чтение</button></form>
        {access.token&&<details><summary>Сохранить доступ владельца</summary><p>Эта ссылка позволяет управлять проектом и доступом. Сохраните её для себя.</p><input aria-label="Ссылка владельца" readOnly value={shareUrl(access)} onFocus={e=>e.currentTarget.select()}/></details>}
        {links.map(link=><div className="sharing-row" key={link.linkId}><span>{link.name&&<b>{link.name} · </b>}{link.permission==='edit'?'Редактирование':'Просмотр'} · {new Date(link.createdAt).toLocaleString('ru-RU')}<small className="sharing-link-scope">{link.scopes?link.scopes.map(scope=>SHARE_SCOPES[scope]).join(', '):'Все разделы проекта'}</small></span>{link.url?<input aria-label="Публичная ссылка" readOnly value={link.url} onFocus={e=>e.currentTarget.select()}/>:<small>Ссылка была показана при создании. Для новой ссылки отзовите эту и создайте другую.</small>}<button className="outline-button" disabled={busy} onClick={()=>void run(async()=>{await sharingRequest(`${roomPath(access)}/links/${link.linkId}`,access,'DELETE');await load();})}>Отозвать</button></div>)}
      </section>
      <section className="sharing-card"><h2>Доступ аккаунтов</h2><p>Добавьте зарегистрированного участника. Эту ссылку на проект можно передать участнику; она требует входа в разрешённый аккаунт.</p><input aria-label="Ссылка для аккаунтов" readOnly value={shareUrl({roomId:access.roomId})} onFocus={e=>e.currentTarget.select()}/><form className="sharing-actions" onSubmit={e=>{e.preventDefault();void run(async()=>{await sharingRequest(`${roomPath(access)}/members`,access,'POST',{email,permission});setEmail('');await load();});}}><input aria-label="Email участника" type="email" placeholder="Email участника" required value={email} onChange={e=>setEmail(e.target.value)}/><select aria-label="Право участника" value={permission} onChange={e=>setPermission(e.target.value as 'view'|'edit')}><option value="view">Просмотр</option><option value="edit">Редактирование</option></select><button className="gold-button" disabled={busy}>Добавить</button></form>{members.map(member=><div className="sharing-row" key={member.accountId}><span>{member.name} · {member.email} · {member.permission==='edit'?'Редактирование':'Просмотр'}</span><button className="outline-button" disabled={busy} onClick={()=>void run(async()=>{await sharingRequest(`${roomPath(access)}/members/${member.accountId}`,access,'DELETE');await load();})}>Убрать доступ</button></div>)}</section>
    </>}
    <section className="sharing-card"><AccountPanel/></section>
    {message&&<p role="status">{message}</p>}
  </div>;
}
