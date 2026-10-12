import { useEffect, useState } from 'react';
import './theme.css';
import './landing.css';

export interface LandingPageProps { onOpen: () => void }

function Whale({ className = '' }: { className?: string }) {
  return <svg className={className} viewBox="0 0 120 80" fill="none" aria-hidden="true">
    <path d="M19 42c4-15 21-25 40-22 15 2 22 12 27 23 12 3 19-1 24-10 3 15-4 25-18 27C77 78 32 78 18 58c-4-6-3-12 1-16Z" fill="currentColor"/>
    <path d="M85 43c6-9 15-12 25-10-6 6-14 10-25 10Z" fill="currentColor"/>
    <path d="M57 55c-1 12 7 16 18 10-7-1-11-5-12-10" fill="var(--landing-background)"/>
    <circle cx="30" cy="43" r="2.8" fill="var(--landing-background)"/>
    <path d="M32 54c7 5 15 7 25 5" stroke="var(--landing-background)" strokeWidth="2.5" strokeLinecap="round"/>
    <path d="M43 13c-1-6-4-9-9-10M47 12c2-7 6-10 11-10" stroke="currentColor" strokeWidth="4" strokeLinecap="round"/>
  </svg>;
}

function Arrow({ diagonal = false }: { diagonal?: boolean }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d={diagonal?'M6 18 18 6M6 6h12v12':'M4 12h15m-6-6 6 6-6 6'} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg>;
}

function Scribble({ className = '' }: { className?: string }) {
  return <svg className={className} viewBox="0 0 180 60" fill="none" aria-hidden="true"><path d="M5 34c30-27 42 30 68 6s32-24 51-3 30 4 50-18M155 18l20-1-5 20" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/></svg>;
}

function Preview({ src, alt, label, onOpen, hero = false }: { src: string; alt: string; label: string; onOpen: () => void; hero?: boolean }) {
  const [unavailable, setUnavailable] = useState(false);
  return <figure className={`landing-preview${hero?' landing-preview-hero':''}`}>
    <div className="landing-preview-chrome"><span className="landing-preview-dots" aria-hidden="true"><i/><i/><i/></span><span>КИНОКИТ / {label}</span><span className="landing-preview-tag">Рабочее пространство</span></div>
    {unavailable?<div className="landing-preview-unavailable"><Whale/><strong>{label}</strong><p>Посмотрите инструменты внутри рабочего пространства.</p><button onClick={onOpen}>Открыть КИНОКИТ <Arrow/></button></div>:<img src={src} alt={alt} loading={hero?'eager':'lazy'} onError={()=>setUnavailable(true)}/>}
    <figcaption>{label}</figcaption>
  </figure>;
}

const features = [
  { number: '01', title: 'Сценарий', text: 'Пишите сплошным полотном или по страницам. Находите и заменяйте текст, автодополняйте имена, объединяйте блоки Backspace и обсуждайте выделенные реплики.', detail: 'Текст → сцены' },
  { number: '02', title: 'Режиссёрский сценарий', text: 'Разложите действие на кадры. Опишите план, камеру, звук и хронометраж, добавьте изображения раскадровки.', detail: 'Сцены → кадры' },
  { number: '03', title: 'Календарный план', text: 'Распределяйте сцены и кадры по съёмочным дням. Назначайте актёров, группу, оборудование и локации.', detail: 'Кадры → смены' },
  { number: '04', title: 'Вызывные листы', text: 'Время вызова — в начале листа, рядом с именами и контактами. Обед, расписание и ресурсы смены собраны в документ для команды.', detail: 'Смена → команда' },
  { number: '05', title: 'Смета и расходы', text: 'Сведите ставки ресурсов и дополнительные статьи. Вносите фактические расходы и сравнивайте их с планом.', detail: 'План → факт' },
  { number: '06', title: 'Продакшен', text: 'Ведите журнал дублей, отмечайте зачёт и брак. Сравнивайте снятые кадры с КПП и готовьте монтажные листы с файлами и таймкодами.', detail: 'Съёмка → монтаж' },
  { number: '07', title: 'Персонажи', text: 'Соберите биографию, мотивацию, отношения и особенности героя. Переименуйте его в сценарии вне реплик, сохраняя историю версий.', detail: 'Имя → характер' },
  { number: '08', title: 'Заметки и задачи', text: 'Сохраняйте идеи и ведите задачи на доске. Связывайте их со сценами и сменами, чтобы возвращаться к контексту.', detail: 'Идеи → действия' },
];

const productionPreviews = [
  { key: 'shooting-log', label: 'Журнал съёмки', title: 'Каждый дубль на своём месте', text: 'Кадр, смена, оценка дубля, файл и таймкоды. Зафиксируйте результат, пока детали ещё свежи.', alt: 'Журнал съёмки КИНОКИТ с дублями демонстрационного проекта' },
  { key: 'montage-sheet', label: 'Монтажные листы', title: 'Передайте монтажёру контекст', text: 'Отберите дубли по смене и оценке, добавьте примечания и выгрузите лист в CSV, Word или PDF.', alt: 'Монтажный лист КИНОКИТ с файлами, таймкодами и примечаниями' },
  { key: 'schedule-progress', label: 'Выполнение КПП', title: 'Сверяйте план со снятым', text: 'Зачётные дубли закрывают кадры. Смотрите отставание, опережение и незакрытые кадры на выбранную дату.', alt: 'План и факт съёмок КИНОКИТ с выполнением кадров по сменам' },
];

export default function LandingPage({ onOpen }: LandingPageProps) {
  const [preview,setPreview]=useState<'editor'|'schedule'|'budget'>('editor');
  const previews={editor:{label:'Сценарий',alt:'Редактор сценария КИНОКИТ'},schedule:{label:'Съёмочный план',alt:'КПП КИНОКИТ'},budget:{label:'Смета',alt:'Смета и фактические расходы КИНОКИТ'}};
  const [theme, setTheme] = useState<'dark'|'light'>(()=>{
    try { return localStorage.getItem('kinokit.theme')==='light'?'light':'dark'; } catch { return 'dark'; }
  });
  useEffect(()=>{
    document.documentElement.dataset.theme=theme;
    try { localStorage.setItem('kinokit.theme',theme); } catch { /* The theme still works without local storage. */ }
  },[theme]);
  return <div className="landing-page">
    <a className="landing-skip" href="#landing-content">Перейти к содержимому</a>
    <header className="landing-header landing-container">
      <a className="landing-brand" href="#" aria-label="КИНОКИТ — начало"><Whale/><span>КИНО<span>КИТ</span></span></a>
      <nav aria-label="Навигация по странице"><a href="#landing-tools">Инструменты</a><a href="#landing-space">Ваше пространство</a><a href="#landing-team">Совместная работа</a></nav>
      <div className="landing-header-actions"><button className="landing-theme" onClick={()=>setTheme(theme==='dark'?'light':'dark')} aria-label={theme==='dark'?'Включить светлую тему':'Включить тёмную тему'} title={theme==='dark'?'Светлая тема':'Тёмная тема'}>{theme==='dark'?'☼':'◐'}</button><button className="landing-open" onClick={onOpen}>Открыть <Arrow diagonal/></button></div>
    </header>
    <main id="landing-content">
      <section className="landing-hero landing-container">
        <div className="landing-hero-copy"><div className="landing-eyebrow"><span/>Рабочее пространство для кино</div>
          <h1>Ваша история.<br/>Ваше <span>кино.</span></h1>
          <p className="landing-lead">Сначала — идея на полях. Потом — сценарий, кадры и съёмочная площадка. КИНОКИТ помогает собрать всё в один проект.</p>
          <button className="landing-primary" onClick={onOpen}>Открыть КИНОКИТ <Arrow/></button>
          <p className="landing-access-note">Локально — без аккаунта. Вместе — по ссылке.<br/>Регистрация аккаунта — по приглашению.</p>
        </div>
        <div className="landing-hero-visual"><div className="landing-orbit" aria-hidden="true"/><span className="landing-sticker landing-hero-sticker" aria-hidden="true">Снято с идеи!</span><Scribble className="landing-hero-scribble"/><div className="landing-preview-switch" role="group" aria-label="Превью инструментов">{(['editor','schedule','budget'] as const).map(key=><button key={key} aria-pressed={preview===key} onClick={()=>setPreview(key)}>{previews[key].label}</button>)}</div><Preview key={preview} src={`/landing/${preview}.jpg`} alt={previews[preview].alt} label={previews[preview].label} onOpen={onOpen} hero/><div className="landing-visual-caption"><span><i/> Интерфейс КИНОКИТ · демонстрационный проект</span><Whale/></div></div>
      </section>
      <div className="landing-route landing-container" aria-label="Этапы работы"><span>ОДИН ПРОЕКТ</span><span>Сценарий</span><Arrow/><span>Кадры</span><Arrow/><span>Смены</span><Arrow/><span>Съёмка</span><Arrow/><span>Монтажный лист</span></div>
      <section id="landing-tools" className="landing-section landing-container">
        <div className="landing-section-heading"><div><p className="landing-eyebrow">ИНСТРУМЕНТЫ</p><h2>Всё начинается<br/>с хорошей истории.</h2></div><p>Переходите от текста к подготовке съёмок, сохраняя связь со сценами и кадрами.</p></div>
        <div className="landing-features">{features.map(feature=><article key={feature.number} className={`landing-feature landing-feature-${feature.number}`}><span className="landing-feature-number">{feature.number} / ИНСТРУМЕНТ</span><h3>{feature.title}</h3><p>{feature.text}</p>{feature.number==='01'&&<div className="landing-script-fragment" aria-hidden="true"><span>НАТ. МОРСКОЙ БЕРЕГ — РАССВЕТ</span><p>У берега покачивается лодка.<br/>История начинается здесь.</p><b>АННА</b><p>Берём курс на север.</p></div>}{feature.number==='03'&&<div className="landing-day-fragment" aria-hidden="true"><span>СМЕНА 01</span><strong>06:00 <span>→</span> 16:00</strong><div><i/><span>Морской берег</span><i/><span>Маяк</span></div></div>}<span className="landing-feature-detail">{feature.detail}<Arrow diagonal/></span></article>)}</div>
      </section>
      <section id="landing-resources" className="landing-section landing-container"><div className="landing-section-heading"><div><p className="landing-eyebrow">ПОНЯТНАЯ ПОДГОТОВКА</p><h2>Ресурсы отдельно.<br/>План — по сменам.</h2></div><p>Общие каталоги, получение техники и съёмочный план связаны, но каждый решает свою задачу.</p></div><div className="landing-showcases"><div><Preview src="/landing/resources.jpg" alt="Отдельные каталоги техники и команды КИНОКИТ" label="Команда и ресурсы" onOpen={onOpen}/><h3>Настройте состав один раз</h3><p>Актёры, группа, техника и площадки. Имена и ставки используются в сменах, вызывных и смете.</p></div><div><Preview src="/landing/rentals.jpg" alt="Журнал техники и аренды КИНОКИТ со сроками и ответственными" label="Техника и аренда" onOpen={onOpen}/><h3>Знайте, что взято и когда вернуть</h3><p>Поставщик, получение и хранение, ответственный, период и возврат. CSV, Word и PDF по кнопке.</p></div></div><Preview src="/landing/projects.jpg" alt="Стартовый экран проектов КИНОКИТ с новой навигацией" label="Проекты и понятные разделы" onOpen={onOpen}/></section>
      <section id="landing-production" className="landing-section landing-container">
        <div className="landing-section-heading"><div><p className="landing-eyebrow">НА ПЛОЩАДКЕ И ПОСЛЕ</p><h2>Мотор. Снято.<br/><span className="landing-heading-mark">Записано.</span></h2></div><p>Продакшен продолжает план: связывайте фактические дубли с кадрами режиссёрского сценария и сменами КПП.</p></div>
        <div className="landing-production-gallery">{productionPreviews.map((item,index)=><article className="landing-production-item" key={item.key}><div className="landing-production-copy"><span className="landing-sticker">{String(index+1).padStart(2,'0')} / {item.label}</span><h3>{item.title}</h3><p>{item.text}</p></div><Preview src={`/landing/${item.key}.jpg`} alt={item.alt} label={item.label} onOpen={onOpen}/></article>)}</div>
        <p className="landing-gallery-note">Интерфейсы показаны на демонстрационном проекте. Файлы и таймкоды в журнале — записи о материале; видео загружать не требуется.</p>
      </section>
      <section id="landing-workflow" className="landing-section landing-workflow landing-container">
        <div className="landing-section-heading"><div><p className="landing-eyebrow">ОТ ТЕКСТА К ПЛОЩАДКЕ</p><h2>Держите план<br/>перед глазами.</h2></div><p>КПП помогает распределять работу по сменам. Смета собирает плановые расходы, а фактические записи показывают, что уже внесено.</p></div>
        <div className="landing-showcases"><div><Preview src="/landing/schedule.jpg" alt="Календарно-постановочный план КИНОКИТ с назначенными сценами и съёмочными днями" label="КПП и съёмочные дни" onOpen={onOpen}/><h3>У каждой сцены — своё место в плане</h3><p>Целые сцены и отдельные кадры, состав смены, ресурсы и вызывные листы.</p></div><div><Preview src="/landing/budget.jpg" alt="Смета и фактические расходы КИНОКИТ с итогами и статьями расходов" label="Смета и факт" onOpen={onOpen}/><h3>План и расходы в одном контексте</h3><p>Ставки участников и ресурсов, дополнительные статьи, внесённые расходы и статус оплаты.</p></div></div>
      </section>
      <section id="landing-space" className="landing-section landing-container">
        <div className="landing-section-heading"><div><p className="landing-eyebrow">ВАШЕ РАБОЧЕЕ ПРОСТРАНСТВО</p><h2>В вашем темпе.<br/>На вашем экране.</h2></div><p>От короткой заметки на телефоне до документа, который удобно взять на съёмочную площадку.</p></div>
        <div className="landing-mobile-showcase"><div className="landing-mobile-copy"><p className="landing-eyebrow">ПРОЕКТ С ВАМИ</p><h3>Идея не ждёт<br/>большого экрана.</h3><p>Продолжайте сценарий на телефоне. Меню проекта открывает сцены, план, заметки и остальные инструменты.</p><span>Скриншоты демонстрационного проекта</span></div><figure className="landing-phone"><img src="/landing/mobile-editor.jpg" alt="Сценарий КИНОКИТ на экране телефона" loading="lazy"/><figcaption>Редактор по ширине экрана</figcaption></figure><figure className="landing-phone"><img src="/landing/mobile-menu.jpg" alt="Открытое мобильное меню КИНОКИТ" loading="lazy"/><figcaption>Всё пространство в меню</figcaption></figure></div>
        <div className="landing-space-grid">
          <article className="landing-feature"><span className="landing-feature-number">НА ЛЮБОМ ЭКРАНЕ</span><h3>Продолжайте на телефоне</h3><p>Сценарий по ширине экрана, выдвижное меню и отдельная панель комментариев. Формы и задачи адаптируются к узкому окну.</p><ul><li>Крупные кнопки и читаемый текст</li><li>Полное меню проекта и навигация по сценам</li><li>Левая и правая панели редактора по выбору</li></ul></article>
          <article className="landing-feature"><span className="landing-feature-number">ЛИЧНЫЕ НАСТРОЙКИ</span><h3>Редактор под вашу привычку</h3><p>Выберите океанский стиль, киноблокнот как на этих снимках или KIT Scenarist, светлую или тёмную тему. Настройте плотность, подсветку и переходы Enter/Tab.</p><ul><li>Номера сцен и реплик, превью навигатора</li><li>Диагностика структуры и цель по словам</li><li>Типографика с просмотром изменений</li></ul></article>
          <article className="landing-feature"><span className="landing-feature-number">ДОКУМЕНТЫ ДЛЯ КОМАНДЫ</span><h3>Главное видно сразу</h3><p>Вызывные, КПП, смета и режиссёрский сценарий получили общее оформление для Word и печати в PDF.</p><ul><li>Время вызова в начале вызывного</li><li>Контакты рядом с участниками, обед отдельным блоком</li><li>Раскадровки, реплики и дополнительные поля в экспорте</li></ul></article>
        </div>
      </section>
      <section id="landing-team" className="landing-team landing-container">
        <div className="landing-team-mark" aria-hidden="true"><Whale/></div><div className="landing-team-copy"><p className="landing-eyebrow">РАБОТА НАД ОБЩИМ ПРОЕКТОМ</p><h2>Одна история.<br/>Несколько взглядов.</h2><p>Видьте участников, их открытые разделы, курсоры и выделения в сценарии. Нажмите на участника, чтобы перейти к его месту в проекте.</p><ul className="landing-team-benefits"><li><b>Ссылка для каждого.</b> Разрешите редактирование или создайте именованную ссылку чтения с выбранными разделами: от сценария до сметы и вызывных.</li><li><b>Понятный доступ.</b> Анонимная работа по ссылке или доступ разрешённых аккаунтов. Регистрация — по приглашению, без почтовых рассылок.</li><li><b>Контекст рядом.</b> Комментарии к тексту, заметки и задачи остаются в общем проекте.</li></ul><p className="landing-collaboration-note">Участники и правки обновляются периодически. Независимые изменения объединяются автоматически; пересекающиеся требуют выбора варианта.</p></div>
      </section>
      <section className="landing-section landing-container"><div className="landing-section-heading"><div><p className="landing-eyebrow">КОМАНДА В ТЕКСТЕ</p><h2>Видно, кто<br/>над чем работает.</h2></div><p>Имена, курсоры и выделения участников помогают обсуждать одну и ту же сцену. Здесь показан демонстрационный проект с примером присутствия участников.</p></div><Preview src="/landing/collaboration.jpg" alt="Демонстрация курсоров Алисы и Максима в общем сценарии КИНОКИТ" label="Курсоры и выделения участников" onOpen={onOpen}/></section>
      <section className="landing-cta landing-container"><div><p className="landing-eyebrow">ВАША СЛЕДУЮЩАЯ ИСТОРИЯ</p><h2>Начните с первой реплики.</h2><p>Откройте проект и продолжите работу там, где вам удобно.</p></div><button className="landing-primary" onClick={onOpen}>Открыть КИНОКИТ <Arrow/></button></section>
    </main>
    <footer className="landing-footer landing-container"><a className="landing-brand" href="#" aria-label="КИНОКИТ — начало"><Whale/><span>КИНО<span>КИТ</span></span></a><span>От истории к съёмке.</span><a href="/legal/terms.html">Условия использования</a><a href="/legal/privacy.html">Конфиденциальность</a><a href="#landing-tools">Инструменты ↑</a></footer>
  </div>;
}
