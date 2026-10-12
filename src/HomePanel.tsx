import { useEffect, useState } from 'react';
import { getStatistics, type Project } from './domain';
import { getDirectorStatistics } from './director';
import { listProjects } from './storage';
import { rememberedOwner, sharingRequest, SharingError, type Access, type Permission } from './sharing';
import './home.css';

interface ServerProject {
  roomId: string; title: string; updatedAt: string; permission: Permission; sceneCount: number; dayCount: number; source?: 'owned'|'member'|'link'; scopes?: string[];
}
interface Props {
  project: Project; sharedAccess?: Access;
  onOpen: (project: Project, destination?: string) => void;
  onCreate: () => void; onImport: () => void; onExport: (project: Project) => void;
  onOpenShared: (access: Access) => void; onNavigate: (tab: string) => void;
  onDeleteLocal: (id: string) => Promise<void>;
  onDeleteServer: (access: Access) => Promise<void>;
  onRemoveAccess: (roomId: string) => Promise<void>;
}
const WELCOME_KEY = 'kinokit.onboarding.v1';
const roles: Record<Permission, string> = { owner: 'Владелец', edit: 'Редактирование', view: 'Чтение' };
const formatDate = (value: string) => Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' }) : 'Дата неизвестна';

export default function HomePanel({ project, sharedAccess, onOpen, onCreate, onImport, onExport, onOpenShared, onNavigate, onDeleteLocal, onDeleteServer, onRemoveAccess }: Props) {
  const [deleting,setDeleting]=useState(false);
  const [deleteError,setDeleteError]=useState('');
  const remove=async(title:string,kind:'local'|'server'|'access',id:string,access?:Access)=>{
    if(!window.confirm(kind==='server'?`Удалить «${title}» с сервера для всех участников? Все ссылки перестанут работать. Это действие нельзя отменить. Локальные копии сохранятся.`:kind==='local'?`Удалить «${title}» из этого браузера? Серверный проект останется. Скачайте .kinokit, если нужна резервная копия.`:`Убрать «${title}» из «Доступные мне»? Сам проект останется у владельца.`))return;
    setDeleting(true);setDeleteError('');
    try{if(kind==='local')await onDeleteLocal(id);else if(kind==='server')await onDeleteServer(access??{roomId:id});else await onRemoveAccess(id);setReload(value=>value+1);}
    catch(error){setDeleteError(error instanceof Error?error.message:String(error));}finally{setDeleting(false);}
  };
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<'all' | 'local' | 'server' | 'shared'>('all');
  const [local, setLocal] = useState<Project[]>([]);
  const [localError, setLocalError] = useState('');
  const [server, setServer] = useState<ServerProject[]>([]);
  const [serverError, setServerError] = useState('');
  const [signedOut, setSignedOut] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [welcome, setWelcome] = useState(() => { try { return localStorage.getItem(WELCOME_KEY) !== 'done'; } catch { return true; } });
  useEffect(() => {
    try { setLocal(listProjects()); setLocalError(''); }
    catch (error) { setLocalError(error instanceof Error ? error.message : String(error)); }
  }, [project, reload]);
  useEffect(() => {
    const refresh = () => setReload(value => value + 1);
    window.addEventListener('kinokit-account-change', refresh);
    window.addEventListener('kinokit-account-changed', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('kinokit-account-change', refresh);
      window.removeEventListener('kinokit-account-changed', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);
  useEffect(() => {
    let active = true;
    setLoading(true); setServerError(''); setSignedOut(false);
    void sharingRequest<{ projects: ServerProject[] }>('/projects').then(result => {
      if (!Array.isArray(result.projects) || result.projects.some(item => !item || typeof item.roomId !== 'string' || typeof item.title !== 'string' || !Object.hasOwn(roles, item.permission))) throw new Error('Сервер вернул некорректный список проектов.');
      if (active) setServer(result.projects);
    }).catch(error => {
      if (!active) return;
      setServer([]);
      if (error instanceof SharingError && error.status === 401) setSignedOut(true);
      else setServerError(error instanceof Error ? error.message : String(error));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reload, sharedAccess?.roomId]);
  const dismissWelcome = () => { setWelcome(false); try { localStorage.setItem(WELCOME_KEY, 'done'); } catch { /* The guide remains dismissible without storage. */ } };
  const localProjects = (sharedAccess ? local : [...local.filter(item => item.id !== project.id), project]).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const remembered = localProjects.flatMap(item => {
    const access = rememberedOwner(item.id);
    return access && !server.some(remote => remote.roomId === access.roomId) ? [{ item, access }] : [];
  }).filter((entry, index, entries) => entries.findIndex(other => other.access.roomId === entry.access.roomId) === index);
  const match = (title: string) => title.toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru'));
  const filteredLocal = localProjects.filter(item => match(item.title));
  const filteredServer = server.filter(item => match(item.title) && (source !== 'shared' || item.permission !== 'owner'));
  const filteredRemembered = remembered.filter(({ item }) => source !== 'shared' && match(item.title));
  const stats = getStatistics(project);
  const director = getDirectorStatistics(project);
  const continueProject = (destination = 'script') => sharedAccess ? onNavigate(destination) : onOpen(project, destination);
  return <div className="home-panel">
    <section className="home-intro">
      <div><span className="eyebrow">РАБОЧЕЕ ПРОСТРАНСТВО</span><h2>Ваши истории и проекты</h2><p>Откройте работу на этом устройстве или продолжите общий проект с командой.</p></div>
      <div className="home-actions"><button className="gold-button" onClick={onCreate}>＋ Новый проект</button><button className="outline-button" onClick={onImport}>Импортировать</button><button className="outline-button" onClick={() => setWelcome(true)}>Как начать</button></div>
    </section>
    {welcome && <section className="home-onboarding" aria-label="Знакомство с КИНОКИТ">
      <div className="home-section-heading"><div><h3>От первой сцены до съёмки</h3><p>Короткий маршрут. К нему можно вернуться кнопкой «Как начать».</p></div><button className="outline-button" onClick={dismissWelcome}>Понятно, скрыть</button></div>
      <div className="home-guide-grid">
        {[
          { number: '01', title: 'Создайте историю', text: 'Новый проект или импорт .kinokit / KIT Scenarist. Разработка хранит логлайн, синопсис и материалы.', action: 'Открыть разработку', tab: 'development' },
          { number: '02', title: 'Пишите в потоке', text: 'Enter создаёт следующий блок, Tab меняет его тип, Backspace в начале объединяет блоки. На телефоне меню открывается кнопкой ☰.', action: 'К сценарию', tab: 'script' },
          { number: '03', title: 'Спланируйте съёмку', text: 'Разложите сцены по сменам в КПП, назначьте команду и ресурсы, подготовьте вызывные и смету.', action: 'Открыть КПП', tab: 'schedule' },
          { number: '04', title: 'Ведите съёмку', text: 'Записывайте дубли, отмечайте зачётные кадры и следите за выполнением КПП. Для монтажа выгружайте лист с файлами и таймкодами.', action: 'Журнал съёмки', tab: 'footage' },
          { number: '05', title: 'Пригласите команду', text: 'Опубликуйте проект на сервере. Ссылки разрешают чтение или редактирование; в ссылке чтения можно выбрать разделы.', action: 'Совместная работа', tab: 'sharing' },
        ].map(step => <article key={step.number}><span>{step.number}</span><h4>{step.title}</h4><p>{step.text}</p><button className="outline-button" onClick={() => onNavigate(step.tab)}>{step.action}</button></article>)}
      </div>
      <p className="home-storage-note">Локальные проекты доступны только в этом браузере. Общие проекты хранятся на сервере. Скачивайте .kinokit для резервной копии; PDF и DOCX доступны в меню экспорта.</p>
    </section>}
    <section className="home-current">
      <div><span className="home-badge">{sharedAccess ? 'Сейчас открыт · сервер' : 'Сейчас открыт · этот браузер'}</span><h3>{project.title || 'Без названия'}</h3><p>{stats.words.toLocaleString('ru-RU')} слов · {stats.scenes} сцен · {project.characters.length} персонажей</p><small>Изменён {formatDate(project.updatedAt)}</small></div>
      <button className="gold-button" onClick={() => continueProject()}>Продолжить сценарий →</button>
      <div className="home-current-stats">{[
        ['Разработка', 'История и материалы', 'development'], ['Режиссёрский', `${director.shots} кадров`, 'director'], ['План съёмок', `${project.production?.days.length ?? 0} смен`, 'schedule'], ['Ресурсы', 'Команда, техника и площадки', 'resources'], ['Аренда', 'Получение и возврат', 'rentals'], ['Смета', 'План и расходы', 'budget'], ['Продакшен', 'Дубли и выполнение КПП', 'footage'],
      ].map(([label, value, tab]) => <button key={tab} onClick={() => continueProject(tab)}><span>{label}</span><b>{value}</b></button>)}</div>
    </section>
    {deleteError&&<p role="alert" className="home-alert">{deleteError}</p>}<section className="home-library" aria-label="Библиотека проектов">
      <div className="home-section-heading"><div><h3>Библиотека проектов</h3><p>Переключение сохраняет текущую работу.</p></div><button className="outline-button" disabled={loading} onClick={() => setReload(value => value + 1)}>{loading ? 'Загрузка…' : 'Обновить список'}</button></div>
      <div className="home-library-controls"><div className="home-source-tabs" role="group" aria-label="Где хранится проект">{([['all', 'Все'], ['shared', 'Доступные мне'], ['local', `На устройстве · ${localProjects.length}`], ['server', `На сервере${loading ? '' : ` · ${server.length + remembered.length}`}`]] as const).map(([value, label]) => <button key={value} className={source === value ? 'selected' : ''} aria-pressed={source === value} onClick={() => setSource(value)}>{label}</button>)}</div><label className="home-search"><span>Найти проект</span><input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Название проекта"/></label></div>
      {source !== 'server' && source !== 'shared' && <div className="home-project-section"><h4>На этом устройстве</h4>{localError && <p className="home-alert" role="alert">{localError}</p>}<div className="home-project-grid">{filteredLocal.map(item => {
        const itemStats = getStatistics(item); const current = !sharedAccess && item.id === project.id;
        return <article className={`home-project-card ${current ? 'current' : ''}`} key={item.id}><span className="home-badge">{current ? 'Открыт сейчас' : 'Локальный проект'}</span><h4>{item.title || 'Без названия'}</h4><p>{itemStats.scenes} сцен · {item.characters.length} персонажей · {item.production?.days.length ?? 0} смен</p><small>{formatDate(item.updatedAt)}</small><div><button className="gold-button" onClick={() => onOpen(item, 'script')}>Открыть</button><button className="outline-button" onClick={() => onExport(item)}>Скачать .kinokit</button><button className="outline-button" disabled={deleting} onClick={()=>void remove(item.title,'local',item.id)}>Удалить</button></div></article>;
      })}</div>{!filteredLocal.length && !localError && <p className="home-empty">{query ? 'Локальных проектов с таким названием нет.' : 'Здесь пока нет сохранённых проектов. Создайте новый или импортируйте файл.'}</p>}</div>}
      {source !== 'local' && <div className="home-project-section"><h4>На сервере</h4>{loading && <p role="status">Получаем доступные проекты…</p>}{signedOut && <div className="home-empty"><p>Войдите, чтобы увидеть свои серверные проекты и проекты, в которые вас пригласили.</p><button className="outline-button" onClick={() => onNavigate('account')}>Войти в аккаунт</button></div>}{serverError && <p className="home-alert" role="alert">Не удалось загрузить серверные проекты: {serverError} Локальные проекты доступны выше.</p>}
        <div className="home-project-grid">{filteredServer.map(item => <article className={`home-project-card ${sharedAccess?.roomId === item.roomId ? 'current' : ''}`} key={item.roomId}><span className="home-badge">{item.source==='link'?'Доступные мне · по ссылке':item.permission==='owner'?'Мой проект · сервер':'Доступные мне · персонально'} · {roles[item.permission]}</span><h4>{item.title || 'Без названия'}</h4><p>{item.sceneCount ?? 0} сцен · {item.dayCount ?? 0} смен</p><small>{formatDate(item.updatedAt)}</small><div><button className="gold-button" onClick={() => onOpenShared({ roomId: item.roomId })}>Открыть общий проект</button><button className="outline-button" disabled={deleting} onClick={()=>void remove(item.title,item.permission==='owner'?'server':'access',item.roomId)}>{item.permission==='owner'?'Удалить с сервера':'Убрать из списка'}</button></div></article>)}
          {filteredRemembered.map(({ item, access }) => <article className="home-project-card" key={access.roomId}><span className="home-badge">Сохранённый доступ владельца</span><h4>{item.title || 'Без названия'}</h4><p>Ссылка сохранена в этом браузере. Актуальные данные загрузятся при открытии.</p><div><button className="gold-button" onClick={() => onOpenShared(access)}>Открыть на сервере</button><button className="outline-button" disabled={deleting} onClick={()=>void remove(item.title,'server',access.roomId,access)}>Удалить с сервера</button></div></article>)}
        </div>{!loading && !signedOut && !serverError && !filteredServer.length && !filteredRemembered.length && <div className="home-empty"><p>{query ? 'Серверных проектов с таким названием нет.' : 'У вас пока нет доступных серверных проектов. Опубликуйте текущую работу или попросите владельца добавить ваш аккаунт.'}</p>{!query && <button className="outline-button" onClick={() => onNavigate('sharing')}>Настроить совместную работу</button>}</div>}
        <p className="home-storage-note">Список аккаунта включает ваши проекты и проекты с персональным доступом. Проекты, открытые по ссылке после входа, автоматически появляются в «Доступные мне». Отзыв ссылки закрывает доступ; выбранные владельцем разделы сохраняются.</p>
      </div>}
    </section>
  </div>;
}
