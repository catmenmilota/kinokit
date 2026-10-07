import { useEffect, useState } from 'react';
import { getStatistics, type Project } from './domain';
import { listProjects } from './storage';
import './projects.css';

export default function ProjectsPanel({ project, onOpen, onCreate, onImport, onExport }: {
  project: Project; onOpen: (project: Project) => void; onCreate: () => void;
  onImport: () => void; onExport: (project: Project) => void;
}) {
  const [query, setQuery] = useState('');
  const [saved, setSaved] = useState<Project[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    try { setSaved(listProjects()); setError(''); }
    catch (failure) { setError(String(failure)); }
  }, [project]);
  const projects = [...saved.filter(item => item.id !== project.id), project]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .filter(item => item.title.toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru')));
  return <div className="projects-panel">
    <div className="projects-actions"><p>Все проекты, сохранённые в этом браузере. Переключение сохраняет текущую работу.</p><button className="gold-button" onClick={onCreate}>＋ Новый проект</button><button className="outline-button" onClick={onImport}>Импорт .kinokit / KIT</button></div>
    <label className="projects-search">Найти проект<input value={query} onChange={event => setQuery(event.target.value)} placeholder="Название проекта…"/></label>
    {error && <p role="alert">{error}</p>}
    <div className="projects-grid">{projects.map(item => {
      const stats = getStatistics(item); const active = item.id === project.id;
      return <section className={`project-card ${active ? 'active' : ''}`} key={item.id}>
        <span className="project-card-status">{active ? 'Текущий проект' : 'Сохранённый проект'}</span>
        <h2>{item.title || 'Без названия'}</h2>
        <p>{stats.scenes} сцен · {item.characters.length} персонажей · {item.production?.days.length ?? 0} смен</p>
        <small>Изменён {new Date(item.updatedAt).toLocaleString('ru-RU')}</small>
        <div><button className="gold-button" onClick={() => onOpen(item)}>{active ? 'Продолжить сценарий' : 'Открыть'}</button><button className="outline-button" onClick={() => onExport(item)}>Скачать .kinokit</button></div>
      </section>;
    })}</div>
    {!projects.length && <p>Проектов с таким названием нет.</p>}
    <p className="projects-caption">Проекты хранятся локально. Для переноса и резервной копии скачайте .kinokit; другой браузер или устройство имеет свой список.</p>
  </div>;
}
