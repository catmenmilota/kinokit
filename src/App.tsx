import { exportScreenplayXlsx, exportAllProjectXlsx } from './projectExcel';
import { TableLayoutScope } from './ReorderableTable';
import { useEffect, useRef, useState } from 'react';
import { createBlock, createProject, getScenes, getStatistics, synchronizeCharacters, type Project } from './domain';
import { loadProject, saveProject, listProjects, deleteProject } from './storage';
import { downloadProject, importProject, exportDocx } from './io';
import DevelopmentPanel, { type DevelopmentMode } from './DevelopmentPanel';
import { ProductionPanel } from './ProductionPanel';
import ResourceTrackingPanel from './ResourceTrackingPanel';
import ScreenplayEditor from './ScreenplayEditor';
import DirectorPanel from './DirectorPanel';
import StatisticsPanel from './StatisticsPanel';
import BudgetPanel from './BudgetPanel';
import PlanningPanel from './PlanningPanel';
import HomePanel from './HomePanel';
import CharactersPanel from './CharactersPanel';
import ShootingPanel from './ShootingPanel';
import VersionsPanel from './VersionsPanel';
import { recordProjectHistory, checkpointProjectHistory, restoreProjectHistory, deleteProjectHistory, type HistoryEntry } from './projectHistory';
import { RichTextProvider } from './richText';
import { normalizeProjectTextFormats } from './richTextModel';
import GuestIdentity, { useGuestIdentity } from './GuestIdentity';
import { shareUrl, sharingRequest, roomPath, forgetOwnerAccess, type Access } from './sharing';
import { printScreenplay } from './screenplayPrint';
import { getScreenplayExportSettings } from './screenplayExportSettings';
import { useRememberSharedProject } from './availableProjects';
import SharingPanel from './SharingPanel';
import AccountPanel from './AccountPanel';
import { useSharing, type InitialShared } from './useSharing';
import { usePresence } from './presence';
import PresenceBar from './PresenceBar';
import { usePreferences } from './preferences';
import { useMobileLayout, useMobileDialog } from './mobileLayout';


import { reconcileCommentAnchors } from './review';

import './App.css';
import './screenplay.css';
import './theme.css';
import './ui.css';
import './modern-ui.css';
import './writer-ui.css';
import './mobile-panels.css';
import './mobile.css';
import './notebook-theme.css';
import './layout-polish.css';
import './controls.css';
import './navigation-layout.css';

type Tab = 'resources'|'rentals'|'home'|'projects'|'script'|'characters'|'versions'|'stats'|'schedule'|'calls'|'director'|'budget'|'notes'|'tasks'|'sharing'|'account'|'footage'|'editing'|'progress'|DevelopmentMode;
const navigation:{key:Tab;label:string;icon:string;group:string}[]=[
  {key:'home',label:'Проекты',icon:'⌂',group:'ПРОЕКТ'},

  {key:'sharing',label:'Совместная работа',icon:'↗',group:'ПРОЕКТ'},
  {key:'account',label:'Аккаунт',icon:'♙',group:'ПРОЕКТ'},
  {key:'notes',label:'Заметки',icon:'✎',group:'ПРОЕКТ'},
  {key:'tasks',label:'Задачи',icon:'☷',group:'ПРОЕКТ'},
  {key:'development',label:'Замысел и титульник',icon:'◇',group:'ИСТОРИЯ'},
  {key:'cards',label:'Карточки сцен',icon:'▦',group:'ИСТОРИЯ'},
  {key:'script',label:'Сценарий',icon:'▤',group:'ИСТОРИЯ'},
  {key:'characters',label:'Персонажи',icon:'♙',group:'ИСТОРИЯ'},
  {key:'locations',label:'Локации истории',icon:'⌖',group:'ИСТОРИЯ'},
  {key:'documents',label:'Материалы проекта',icon:'▧',group:'ИСТОРИЯ'},
  {key:'versions',label:'Версии',icon:'◷',group:'ИСТОРИЯ'},
  {key:'director',label:'Режиссёрский сценарий',icon:'▧',group:'ПРЕДПРОДАКШЕН'},

  {key:'resources',label:'Команда и ресурсы',icon:'▦',group:'ПРЕДПРОДАКШЕН'},
  {key:'rentals',label:'Техника и аренда',icon:'▣',group:'ПРЕДПРОДАКШЕН'},
  {key:'schedule',label:'План съёмок (КПП)',icon:'▥',group:'ПРЕДПРОДАКШЕН'},
  {key:'calls',label:'Вызывные листы',icon:'▣',group:'ПРЕДПРОДАКШЕН'},
  {key:'budget',label:'Смета и расходы',icon:'₽',group:'ПРЕДПРОДАКШЕН'},
  {key:'footage',label:'Журнал съёмки',icon:'●',group:'ПРОДАКШЕН'},
  {key:'editing',label:'Монтажные листы',icon:'▤',group:'ПРОДАКШЕН'},
  {key:'progress',label:'Выполнение КПП',icon:'↗',group:'ПРОДАКШЕН'},
  {key:'stats',label:'Статистика',icon:'▥',group:'ИНСТРУМЕНТЫ'},
  {key:'tools',label:'Инструменты',icon:'⚒',group:'ИНСТРУМЕНТЫ'},
  {key:'settings',label:'Настройки',icon:'⚙',group:'ИНСТРУМЕНТЫ'},
];
const sample=()=>{const p=createProject('Пока город спит');p.blocks=[createBlock('scene','НАТ. КРЫША ДОМА — УТРО'),createBlock('action','Город ещё спит. Первые лучи солнца скользят по крышам.'),createBlock('character','АННА'),createBlock('dialogue','Кажется, сегодня всё будет по-другому.'),createBlock('character','МАКСИМ'),createBlock('dialogue','Ты опять встречаешь рассвет без меня?'),createBlock('scene','ИНТ. КОФЕЙНЯ — УТРО'),createBlock('action','Анна и Максим сидят у окна. Между ними — карта города.')];return synchronizeCharacters(p);};
export default function App({initialShared}:{initialShared?:InitialShared}){
  const mobile=useMobileLayout();
  const [menuOpen,setMenuOpen]=useState(false);
  const [navigationCollapsed,setNavigationCollapsed]=useState(()=>{try{return localStorage.getItem('kinokit.navigation-collapsed')==='true';}catch{return false;}});
  useEffect(()=>{try{localStorage.setItem('kinokit.navigation-collapsed',String(navigationCollapsed));}catch{/* Navigation remains available when browser storage is unavailable. */}},[navigationCollapsed]);
  const menuPanel=useRef<HTMLElement>(null);
  const menuToggle=useRef<HTMLButtonElement>(null);
  useMobileDialog(mobile&&menuOpen,menuPanel,()=>setMenuOpen(false),menuToggle);
  useEffect(()=>{if(!mobile)setMenuOpen(false);},[mobile]);
  const [preferences]=usePreferences();
  useEffect(()=>{document.documentElement.dataset.preset=preferences.themePreset;},[preferences.themePreset]);
  const [theme,setTheme]=useState<'dark'|'light'>(()=>{try{return localStorage.getItem('kinokit.theme')==='light'?'light':'dark';}catch{return 'dark';}});
  useEffect(()=>{document.documentElement.dataset.theme=theme;try{localStorage.setItem('kinokit.theme',theme);}catch{/* Theme can still be switched when storage is unavailable. */}},[theme]);
  const [initial]=useState(()=>{try{return {project:synchronizeCharacters(initialShared?.snapshot.project??loadProject()??sample()),error:''};}catch(error){return {project:sample(),error:String(error)};}});
  const [project,setProject]=useState(initial.project);const [tab,setTab]=useState<Tab>(initialShared?'script':'home');
  const [active,setActive]=useState(project.blocks[0].id);const [zen,setZen]=useState(false);
  const [productionDay,setProductionDay]=useState('');
  useEffect(()=>{setProductionDay('');},[project.id]);
  const [status,setStatus]=useState('Сохранение…');const [message,setMessage]=useState(initial.error);
  const [exportOpen,setExportOpen]=useState(false);
  const file=useRef<HTMLInputElement>(null);const latest=useRef(project);latest.current=project;
  const scenes=getScenes(project.blocks);const stats=getStatistics(project);

  const sharing=useSharing(project,next=>{latest.current=next;setProject(next);},initialShared);
  const sharedRoom=sharing.session?.access.roomId;
  const sharedRoomRef=useRef(sharedRoom);sharedRoomRef.current=sharedRoom;
  const [cursor,setCursor]=useState<{blockId:string;from:number;to:number}|undefined>();
  const presenceTab=tab==='resources'||tab==='rentals'?'production':tab==='stats'?'statistics':tab==='calls'?'schedule':['footage','editing','progress'].includes(tab)?'shooting':['characters','cards','locations','documents'].includes(tab)?'development':tab;
  const identity=useGuestIdentity(sharing.session?.access);
  const availableProject=useRememberSharedProject(sharing.session?.access,identity.accountId);
  const presence=usePresence(identity.access,{tab:presenceTab,...(tab==='script'?{blockId:active,from:cursor?.blockId===active?cursor.from:0,to:cursor?.blockId===active?cursor.to:0}:{})},identity.name);

  const title=navigation.find(item=>item.key===tab)?.label??'КИНОКИТ';
  const update=(next:Project,historyLabel?:string,historyKind:HistoryEntry['kind']='change')=>{const current=latest.current;if(sharing.session?.snapshot.permission==='view'){setMessage('Доступ изменён на просмотр. Для правок сохраните локальную копию в меню «Совместная работа».');setProject({...current});return;}const comments=next.comments===current.comments?reconcileCommentAnchors(next.comments,current.blocks,next.blocks):next.comments;const result=normalizeProjectTextFormats(synchronizeCharacters({...next,comments,updatedAt:new Date().toISOString()}));if(!sharing.session)void recordProjectHistory(current,result,historyLabel,historyKind).then(history=>{if(history.error)setMessage(history.error);}).catch(error=>setMessage(String(error)));latest.current=result;setProject(result);sharing.edit(result);};
  useEffect(()=>{if(!sharing.session&&!initialShared)void recordProjectHistory(project,project).then(history=>{if(history.error)setMessage(history.error);}).catch(error=>setMessage(String(error)));},[project.id]);
  const restoreHistory=async(snapshot:Project,label:string)=>{if(sharing.session?.pending)throw new Error('Дождитесь синхронизации и разрешите конфликт перед откатом.');const current=latest.current;if(!sharing.session){const history=await checkpointProjectHistory(current,`Перед восстановлением: ${label}`);if(history.error)throw new Error(history.error);if(latest.current!==current)throw new Error('Проект изменился во время подготовки отката. Повторите восстановление.');}const restored=restoreProjectHistory(latest.current,snapshot);update(restored,`Восстановлено: ${label}`,'restore');setActive(restored.blocks[0]?.id??'');setProductionDay('');setMessage(`Восстановлено: ${label}. Предыдущее состояние осталось в истории.`);};
  useEffect(()=>{setStatus('Сохранение…');const timeout=setTimeout(()=>{try{saveProject(sharedRoom?{...project,id:`shared-draft-${sharedRoom}`,title:`${project.title} — копия общего проекта`}:project);setStatus(sharedRoom?'Резервная копия сохранена в браузере':'Все изменения сохранены локально');}catch(error){setStatus('Ошибка сохранения');setMessage(String(error));}},400);return()=>clearTimeout(timeout);},[project,sharedRoom]);
  useEffect(()=>{const flush=()=>{try{const room=sharedRoomRef.current;saveProject(room?{...latest.current,id:`shared-draft-${room}`,title:`${latest.current.title} — копия общего проекта`}:latest.current);}catch{/* Visible autosave status reports errors. */}};window.addEventListener('pagehide',flush);return()=>window.removeEventListener('pagehide',flush);},[]);
  useEffect(()=>{const warn=(event:BeforeUnloadEvent)=>{if(sharing.session?.pending){event.preventDefault();event.returnValue='';}};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[sharing.session]);
  useEffect(()=>{if(!project.blocks.some(block=>block.id===active))setActive(project.blocks[0]?.id??'');},[project.blocks,active]);
  useEffect(()=>{const handler=(event:KeyboardEvent)=>{if(event.key==='F5'){event.preventDefault();setZen(value=>!value);}if(event.key==='Escape'){setZen(false);setExportOpen(false);}};window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler);},[]);
  const navigate=(next:Tab)=>{setZen(false);setTab(next);setMenuOpen(false);};
  const returnToLanding=async()=>{try{const room=sharedRoomRef.current;saveProject(room?{...latest.current,id:`shared-draft-${room}`,title:`${latest.current.title} — копия общего проекта`}:latest.current);if(sharing.session?.pending){await sharing.session.tick();if(sharing.session.pending){setMessage('Изменения сохранены в браузере. Дождитесь синхронизации или разрешите конфликт в разделе «Совместная работа», затем вернитесь на лендинг.');return;}}location.hash='';}catch(error){setMessage(String(error));}};
  const exportFile=async(kind:'project'|'docx'|'pdf'|'xlsx'|'project-xlsx')=>{setExportOpen(false);try{if(kind==='xlsx')await exportScreenplayXlsx(project);else if(kind==='project-xlsx')await exportAllProjectXlsx(project);else if(kind==='project')downloadProject(project);else if(kind==='docx')await exportDocx(project,getScreenplayExportSettings(project,{sceneNumbers:preferences.showSceneNumbers,dialogueNumbers:preferences.showDialogueNumbers}));else printScreenplay(project,getScreenplayExportSettings(project,{sceneNumbers:preferences.showSceneNumbers,dialogueNumbers:preferences.showDialogueNumbers}));}catch(error){setMessage(String(error));}};
  const openStoredProject=(next:Project,destination:Tab='script')=>{try{if(sharing.session?.pending)throw new Error('Сначала сохраните или разрешите конфликт общего проекта в меню «Совместная работа».');if(!initialShared)saveProject(latest.current);saveProject(next);sharing.detach();setProject(synchronizeCharacters(next));setActive(next.blocks[0].id);setProductionDay('');navigate(destination);}catch(error){setMessage(String(error));}};
  const newProject=()=>openStoredProject(createProject(),'development');
  const replaceDeletedProject=()=>{const next=loadProject()??createProject();sharing.detach();latest.current=next;setProject(synchronizeCharacters(next));setActive(next.blocks[0].id);navigate('home');if(initialShared){saveProject(next);location.hash='app';}};
  const removeLocalProject=async(id:string)=>{if(sharing.session?.pending)throw new Error('Сначала сохраните или разрешите конфликт общего проекта.');deleteProject(id);if(!sharing.session&&latest.current.id===id)replaceDeletedProject();try{await deleteProjectHistory(id);}catch(error){setMessage(`Проект удалён, но не удалось удалить его историю из браузера: ${String(error)}`);}};
  const removeServerProject=async(access:Access)=>{if(sharing.session?.access.roomId===access.roomId&&sharing.session.pending)throw new Error('Сначала сохраните или разрешите конфликт общего проекта.');await sharingRequest(roomPath(access),access,'DELETE');try{forgetOwnerAccess(access.roomId);}catch{/* Server deletion is already complete. */}if(sharing.session?.access.roomId===access.roomId)replaceDeletedProject();};
  const removeSharedAccess=async(roomId:string)=>{if(sharing.session?.access.roomId===roomId&&sharing.session.pending)throw new Error('Сначала сохраните или разрешите конфликт общего проекта.');await sharingRequest(`/projects/${encodeURIComponent(roomId)}`,undefined,'DELETE');if(sharing.session?.access.roomId===roomId)replaceDeletedProject();};
  const openImportedProject=(imported:Project)=>{
    if(sharing.session?.pending)throw new Error('Сначала сохраните или разрешите конфликт общего проекта.');
    if(!initialShared)saveProject(latest.current);
    const duplicate=listProjects().some(item=>item.id===imported.id);
    const next=duplicate?{...imported,id:crypto.randomUUID(),title:`${imported.title} (копия)`}:imported;
    saveProject(next);sharing.detach();setProject(synchronizeCharacters(next));setActive(next.blocks[0].id);setProductionDay('');navigate('script');
    setMessage(`Открыт «${next.title}». Остальные проекты сохранены в меню «Проекты».`);
  };
  return <TableLayoutScope id={project.id}><RichTextProvider project={project} onChange={update}><div className={`app ${zen?'zen':''}`} data-mobile-menu={menuOpen} data-navigation-collapsed={navigationCollapsed} data-density={preferences.density} data-highlight-blocks={preferences.highlightBlocks}>{identity.prompt&&<GuestIdentity onConfirm={identity.confirm}/>}
    <header className="topbar" inert={(mobile&&menuOpen)||identity.prompt}><button ref={menuToggle} className="mobile-menu-button" aria-label="Открыть меню проекта" aria-expanded={menuOpen} aria-controls="project-navigation" onClick={()=>setMenuOpen(true)}>☰</button><a className="brand" href="#" aria-label="КИНОКИТ — вернуться на лендинг" onClick={event=>{event.preventDefault();void returnToLanding();}}><span className="brand-mark"><svg viewBox="0 0 56 44" role="img" aria-label="Кит"><path d="M44 18c4-1 7-4 8-9-5 0-9 2-11 6-7-6-22-5-29 1C6 21 7 30 14 33c10 6 28 3 32-8 2 2 5 3 9 2-2-5-5-8-11-9Z" fill="currentColor"/><path d="M18 16c-4-4-3-8 0-11 1 4 3 6 6 8M22 12c2-4 5-6 9-5-1 4-4 6-7 7" fill="currentColor"/><circle cx="16" cy="22" r="1.5"/><path d="M10 27c5 3 10 4 16 2" fill="none" strokeWidth="1.5"/></svg></span><b>КИНО<span>КИТ</span></b></a><button className="outline-button desktop-navigation-toggle" aria-expanded={!navigationCollapsed} aria-controls="project-navigation" onClick={()=>setNavigationCollapsed(value=>!value)}>{navigationCollapsed?"☰ Показать меню":"☰ Скрыть меню"}</button><div className="project-name"><span className="file-icon">▤</span><input aria-label="Название проекта" value={project.title} onChange={e=>update({...project,title:e.target.value})}/></div><div className="top-actions"><button className="outline-button theme-switch" aria-label={theme==='dark'?'Включить светлую тему':'Включить тёмную тему'} title={theme==='dark'?'Светлая тема':'Тёмная тема'} onClick={()=>setTheme(value=>value==='dark'?'light':'dark')}>{theme==='dark'?'☀':'☾'}</button><button className="outline-button" onClick={()=>file.current?.click()}>Открыть</button><div className="export-container"><button className="gold-button" onClick={()=>setExportOpen(value=>!value)}>Экспорт ⌄</button>{exportOpen&&<div className="dropdown"><button onClick={()=>exportFile('project')}>Проект .kinokit</button><button onClick={()=>exportFile('project-xlsx')}>Проект Excel .xlsx</button><button onClick={()=>exportFile('xlsx')}>Сценарий Excel .xlsx</button><button onClick={()=>exportFile('docx')}>Сценарий Word .docx</button><button onClick={()=>exportFile('pdf')}>Сценарий PDF / печать</button></div>}</div></div></header>
    <div className="workspace">{mobile&&menuOpen&&<button className="mobile-menu-backdrop" aria-label="Закрыть меню" tabIndex={-1} onClick={()=>setMenuOpen(false)}/>}<aside inert={identity.prompt} id="project-navigation" ref={menuPanel} role={mobile&&menuOpen?'dialog':undefined} aria-modal={mobile&&menuOpen?true:undefined} aria-label="Навигация по проекту" className="sidebar"><div className="mobile-drawer-heading"><b>Проект и сцены</b><button aria-label="Закрыть меню проекта" onClick={()=>setMenuOpen(false)}>✕</button></div><nav aria-label="Разделы проекта">{Array.from(new Set(navigation.map(item=>item.group))).map(group=><details key={group} className="navigation-section" open={navigation.some(item=>item.group===group&&item.key===tab)||undefined}><summary>{({ПРОЕКТ:"Проект и команда",ИСТОРИЯ:"Сценарий и материалы",ПРЕДПРОДАКШЕН:"Подготовка съёмок",ПРОДАКШЕН:"На съёмке",ИНСТРУМЕНТЫ:"Инструменты и настройки"} as Record<string,string>)[group]??group}</summary>{navigation.filter(item=>item.group===group).map(item=><button key={item.key} className={tab===item.key?"current":""} aria-current={tab===item.key?"page":undefined} onClick={()=>navigate(item.key)}><span>{item.icon}</span>{item.label}{item.key==="script"&&<small>{scenes.length}</small>}</button>)}</details>)}</nav><div className="legal-links"><a href="/legal/terms.html" target="_blank" rel="noopener noreferrer">Условия</a><a href="/legal/privacy.html" target="_blank" rel="noopener noreferrer">Конфиденциальность</a></div><div className="sidebar-separator"/>{tab==='script'&&<><div className="scene-heading">СЦЕНЫ <span>{scenes.length}</span></div><div className="scene-list">{scenes.map(scene=><button className={`scene ${active===scene.id?'selected':''}`} key={scene.id} onClick={()=>{setActive(scene.id);navigate('script');}}>{preferences.showSceneNumbers&&<span className="scene-number">{String(scene.number).padStart(2,'0')}</span>}<span><b>{scene.title}</b>{preferences.navigatorPreview&&<small className="scene-preview" style={{WebkitLineClamp:preferences.navigatorLines}}>{project.blocks.slice(scene.blockIndex+1,scenes.find(next=>next.blockIndex>scene.blockIndex)?.blockIndex??project.blocks.length).find(block=>block.type==='action')?.text||'Нет описания'}</small>}</span></button>)}</div><button className="add-scene" onClick={()=>{const block=createBlock('scene');update({...project,blocks:[...project.blocks,block]});setActive(block.id);setMenuOpen(false);}}>＋ Новая сцена</button></>}<div className="sidebar-footer"><span className="avatar">К</span><div><b>{sharing.session?'Общий проект':'Локальный проект'}</b><small>{sharing.session?(sharing.session.snapshot.permission==='owner'?'Владелец · серверная синхронизация':sharing.session.snapshot.permission==='edit'?'Редактор · серверная синхронизация':'Доступ на просмотр'):'Сохраняется в браузере'}</small></div></div></aside>
      <main className="main" inert={(mobile&&menuOpen)||identity.prompt}><div className="editor-heading"><div><span className="eyebrow">ПРОЕКТ / {title.toLocaleUpperCase()}</span><h1>{tab==='script'?'Редактор сценария':title}<span className="heading-dot"/></h1></div><div className="save-indicator"><span className={(sharing.session?sharing.status:status).startsWith('Все')?'saved-dot':'pending-dot'}/>{sharing.session?sharing.status:status}{sharing.session?.conflict&&<button className="outline-button" onClick={()=>navigate('sharing')}>Разрешить конфликт</button>}</div></div>
        {identity.legalNeedsReview&&tab!=="account"&&<div className="legal-review-notice" role="status"><span>Обновлены условия использования и политика конфиденциальности.</span><button className="outline-button" onClick={()=>navigate("account")}>Ознакомиться</button></div>}{availableProject.error&&<p role="status" className="presence-error">{availableProject.error} <button onClick={availableProject.retry}>Повторить</button></p>}{sharing.session&&<><PresenceBar peers={presence.peers} onFollow={peer=>{const target=peer.tab==='statistics'?'stats':peer.tab==='shooting'?'footage':peer.tab;if(navigation.some(item=>item.key===target))navigate(target as Tab);if(peer.blockId)setActive(peer.blockId);}}/>{presence.error&&<p className="presence-error" role="status">{presence.error}</p>}</>}{tab==='script'?<ScreenplayEditor key={project.id} project={project} onChange={update} active={active} onActive={setActive} participants={presence.peers} onCursor={setCursor} zen={zen} onZen={()=>setZen(value=>!value)}/>
        :tab==='rentals'?<ResourceTrackingPanel key={project.id} project={project} onChange={update} onCatalog={()=>navigate('resources')} onSchedule={()=>navigate('schedule')}/>
        :tab==='schedule'||tab==='calls'||tab==='resources'?<ProductionPanel key={`${project.id}-${tab}`} project={project} onChange={update} mode={tab} initialDayId={productionDay}/>
        :tab==='footage'||tab==='editing'||tab==='progress'?<ShootingPanel key={project.id} project={project} onChange={update} mode={tab}/>
        :tab==='director'?<DirectorPanel key={project.id} project={project} onChange={update} onSchedule={()=>navigate('schedule')}/>
        :tab==='characters'?<CharactersPanel project={project} onChange={update}/>
        :tab==='stats'?<StatisticsPanel project={project}/>
        :tab==='budget'?<BudgetPanel key={project.id} project={project} onChange={update}/>
        :tab==='notes'||tab==='tasks'?<PlanningPanel key={`${project.id}-${tab}`} project={project} onChange={update} mode={tab} onScene={id=>{setActive(id);navigate('script');}} onDay={id=>{setProductionDay(id);navigate('calls');}}/>
        :tab==='home'||tab==='projects'?<HomePanel project={project} sharedAccess={sharing.session?.access} onDeleteLocal={removeLocalProject} onDeleteServer={removeServerProject} onRemoveAccess={removeSharedAccess} onNavigate={next=>navigate(next as Tab)} onOpenShared={access=>{if(sharing.session?.pending){setMessage('Сначала разрешите несохранённые изменения общего проекта.');return;}location.href=shareUrl(access);}} onOpen={(next,destination)=>openStoredProject(next,(destination??'script') as Tab)} onCreate={newProject} onImport={()=>file.current?.click()} onExport={item=>{try{downloadProject(item);}catch(error){setMessage(String(error));}}}/>
        :tab==='sharing'?<SharingPanel key={project.id} project={project} sharing={sharing}/>
        :tab==='account'?<div className="sharing-panel"><section className="sharing-card"><AccountPanel/></section></div>
        
        :['development','cards','locations','documents','settings','tools'].includes(tab)?<DevelopmentPanel key={project.id} project={project} onChange={update} mode={tab as DevelopmentMode}/>
        :<div className="dashboard-content">
          {tab==='versions'&&<VersionsPanel key={project.id} project={project} onRestore={restoreHistory} onNotice={setMessage} access={sharing.session?.access} pending={!!sharing.session?.pending}/>}

        </div>}
      </main>
    </div>
    {message&&<div className="toast" role="status"><span>{message}</span><button onClick={()=>setMessage('')}>×</button></div>}
    {zen&&<button className="exit-zen" onClick={()=>setZen(false)}>Выйти из фокуса · F5</button>}
    <input className="hidden-input" ref={file} type="file" accept=".kinokit,.json,.kitsp" onChange={async e=>{const selected=e.target.files?.[0];if(!selected)return;try{openImportedProject(await importProject(selected));}catch(error){setMessage(String(error));}e.target.value='';}}/>
  </div></RichTextProvider></TableLayoutScope>;
}
