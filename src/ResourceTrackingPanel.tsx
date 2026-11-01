import { exportResourceTrackingCsv, exportResourceTrackingDocx, exportResourceTrackingXlsx, printResourceTracking } from './resourceTrackingExport';
import { useState } from 'react';
import type { Project } from './domain';
import { emptyProduction, initializeProductionEquipment, equipmentForDay, locationsForDay, productionScenes } from './production';
import { bookingStatus, validBookingDate, type ResourceBooking } from './resourceTracking';
import './resources.css';

const quantityValue = (value: string) => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;
const today = () => { const date = new Date(); return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`; };
export default function ResourceTrackingPanel({ project, onChange, onCatalog, onSchedule }: { project: Project; onChange: (project: Project) => void; onCatalog: () => void; onSchedule: () => void }) {
  const data = initializeProductionEquipment(project.production ?? emptyProduction());
  const bookings = data.resourceBookings ?? [];
  const [query, setQuery] = useState('');
  const [exportBusy, setExportBusy] = useState(false);
  const [filter, setFilter] = useState('all');
  const [type, setType] = useState<ResourceBooking['resourceType']>('equipment');
  const [resourceId, setResourceId] = useState('');
  const [newName, setNewName] = useState('');
  const [notice, setNotice] = useState('');
  const catalog = type === 'equipment' ? data.equipment : data.locations ?? [];
  const save = (rows: ResourceBooking[]) => onChange({ ...project, production: { ...data, resourceBookings: rows }, updatedAt: new Date().toISOString() });
  const patch = (id: string, changes: Partial<ResourceBooking>) => save(bookings.map(row => row.id === id ? { ...row, ...changes } : row));
  const name = (row: ResourceBooking) => (row.resourceType === 'equipment' ? data.equipment : data.locations ?? []).find(item => item.id === row.resourceId)?.name ?? row.resourceName;
  const overdue = (row: ResourceBooking) => row.status === 'received' && validBookingDate(row.endDate) && row.endDate < today();
  const add = () => {
    let resource = catalog.find(item => item.id === resourceId);
    if (!resource && !newName.trim()) { setNotice('Выберите ресурс из каталога или укажите название нового.'); return; }
    const id = resource?.id ?? crypto.randomUUID();
    const resourceName = resource?.name ?? newName.trim();
    const row: ResourceBooking = { id: crypto.randomUUID(), resourceType: type, resourceId: id, resourceName, quantity: 1, supplier: '', contact: '', pickup: '', currentLocation: '', responsible: '', startDate: today(), endDate: today(), returnedDate: '', notes: '', status: 'planned' };
    const next = resource ? data : type === 'equipment' ? { ...data, equipment: [...data.equipment, { id, name: resourceName, quantity: 1, rate: 0 }] } : { ...data, locations: [...(data.locations ?? []), { id, name: resourceName, address: '', rate: 0 }] };
    onChange({ ...project, production: { ...next, resourceBookings: [...bookings, row] }, updatedAt: new Date().toISOString() });
    setNewName(''); setNotice('Запись добавлена. Укажите срок, поставщика и место получения.');
  };
  const exportDocument = async (format: 'csv'|'docx'|'pdf'|'xlsx') => { if(exportBusy)return; setExportBusy(true); try { if (format === 'xlsx') await exportResourceTrackingXlsx(project); else if (format === 'csv') exportResourceTrackingCsv(project); else if (format === 'docx') await exportResourceTrackingDocx(project); else printResourceTracking(project); setNotice('Выгружен полный журнал, независимо от фильтра.'); } catch (error) { setNotice(error instanceof Error ? error.message : String(error)); } finally { setExportBusy(false); } };
  const scenes = productionScenes(project);
  const visible = bookings.filter(row => (filter === 'all' || (filter === 'overdue' ? overdue(row) : row.status === filter)) && [name(row), row.supplier, row.responsible, row.currentLocation].join(' ').toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  return <div className="resource-tracking-panel">
    <section className="resource-intro"><div><h2>Что взяли, где находится и когда вернуть</h2><p>Одна запись связана с общим каталогом. Её период автоматически добавляет ресурс в смены, вызывные, смету и статистику.</p></div><div className="resource-actions"><button className="outline-button" disabled={exportBusy||!bookings.length} onClick={()=>void exportDocument('xlsx')}>Excel</button><button className="outline-button" disabled={exportBusy||!bookings.length} onClick={()=>void exportDocument('csv')}>CSV</button><button className="outline-button" disabled={exportBusy||!bookings.length} onClick={()=>void exportDocument('docx')}>Word</button><button className="outline-button" disabled={exportBusy||!bookings.length} onClick={()=>void exportDocument('pdf')}>PDF / печать</button><button className="outline-button" onClick={onCatalog}>Открыть каталог</button><button className="outline-button" onClick={onSchedule}>Перейти к сменам</button></div></section>
    <div className="resource-summary"><span>Всего записей <b>{bookings.length}</b></span><span>На руках <b>{bookings.filter(row => row.status === 'received').length}</b></span><span>Пора вернуть <b>{bookings.filter(overdue).length}</b></span></div>
    <section className="resource-card"><h3>Добавить технику или аренду</h3><div className="resource-fields">
      <label>Тип<select value={type} onChange={event => { setType(event.target.value as typeof type); setResourceId(''); }}><option value="equipment">Техника</option><option value="location">Площадка</option></select></label>
      <label>Из общего каталога<select value={resourceId} onChange={event => setResourceId(event.target.value)}><option value="">Новый ресурс</option>{catalog.map(item => <option value={item.id} key={item.id}>{item.name || 'Без названия'}</option>)}</select></label>
      {!resourceId && <label>Название нового ресурса<input value={newName} maxLength={500} onChange={event => setNewName(event.target.value)} placeholder="Камера, свет, студия…"/></label>}
      <button className="gold-button" onClick={add}>Добавить запись</button>
    </div>{notice && <p role="status">{notice}</p>}</section>
    <div className="resource-filters"><label>Поиск<input value={query} onChange={event => setQuery(event.target.value)} placeholder="Техника, поставщик, ответственный…"/></label><label>Показать<select value={filter} onChange={event => setFilter(event.target.value)}><option value="all">Все записи</option>{Object.entries(bookingStatus).map(([key, title]) => <option key={key} value={key}>{title}</option>)}<option value="overdue">Пора вернуть</option></select></label></div>
    {!visible.length && <section className="resource-card"><h3>{bookings.length ? 'Нет записей по этому фильтру' : 'Журнал пока пуст'}</h3><p>Добавьте ресурс выше, затем укажите, где и на какой период он взят. Каталог и съёмочный план останутся связаны.</p></section>}
    {visible.map(row => {
      const exists = (row.resourceType === 'equipment' ? data.equipment : data.locations ?? []).some(item => item.id === row.resourceId);
      const days = data.days.filter(day => (row.resourceType === 'equipment' ? equipmentForDay(day, data, scenes) : locationsForDay(day, data, scenes)).some(item => item.id === row.resourceId) && day.date >= row.startDate && day.date <= row.endDate && row.status !== 'cancelled');
      const field = (key: 'supplier'|'contact'|'pickup'|'currentLocation'|'responsible'|'startDate'|'endDate'|'returnedDate', title: string, inputType = 'text') => <label>{title}<input type={inputType} value={row[key]} maxLength={1000} onChange={event => patch(row.id, { [key]: event.target.value })}/></label>;
      return <section className="resource-card" key={row.id}><div className="resource-card-heading"><div><small>{row.resourceType === 'equipment' ? 'Техника' : 'Аренда площадки'}</small><h3>{name(row) || 'Без названия'}</h3></div><span className={overdue(row) ? 'resource-warning' : ''}>{overdue(row) ? 'Пора вернуть' : bookingStatus[row.status]}</span></div>
        {!exists && <p className="resource-warning">Ресурс удалён из каталога. Запись сохранена, но не участвует в назначениях и смете.</p>}
        <div className="resource-fields"><label>Статус<select value={row.status} onChange={event => patch(row.id, { status: event.target.value as ResourceBooking['status'], returnedDate: event.target.value === 'returned' ? row.returnedDate || today() : row.returnedDate })}>{Object.entries(bookingStatus).map(([key, title]) => <option key={key} value={key}>{title}</option>)}</select></label><label>Количество<input type="number" min="0" value={row.quantity} onChange={event => patch(row.id, { quantity: quantityValue(event.target.value) })}/></label>
          {field('supplier', 'У кого взято')}{field('contact', 'Контакт поставщика')}{field('pickup', 'Где получить')}{field('currentLocation', 'Где находится сейчас')}{field('responsible', 'Ответственный')}{field('startDate', 'С какой даты', 'date')}{field('endDate', 'До какой даты включительно', 'date')}{row.status === 'returned' && field('returnedDate', 'Фактически возвращено', 'date')}
        </div><label className="resource-notes">Комплектация, состояние и примечания<textarea value={row.notes} maxLength={16000} onChange={event => patch(row.id, { notes: event.target.value })}/></label>
        {(!validBookingDate(row.startDate) || !validBookingDate(row.endDate) || row.endDate < row.startDate) && <p className="resource-warning">Для связи со сменами укажите корректный период. Черновик записи сохраняется.</p>}
        <p className="resource-caption">Смены в периоде: {days.length ? days.map(day => `${data.days.indexOf(day)+1} (${day.date})`).join(', ') : 'пока нет'}. Возврат фиксирует факт; плановый период сохраняется для истории и расчётов. Отмена исключает запись из назначений.</p>
        <button className="outline-button" onClick={() => { if (window.confirm('Удалить запись? Каталог и ручные назначения сохранятся; автоматические назначения этой записи исчезнут.')) save(bookings.filter(item => item.id !== row.id)); }}>Удалить запись</button>
      </section>;
    })}
    <p className="resource-caption">В смете учитываются только съёмочные смены по ставкам общего каталога, не календарные дни вне КПП. Для залогов и иной стоимости используйте дополнительные статьи сметы. Несколько записей одного ресурса суммируют количество; явное назначение и аренда объединяются по максимуму.</p>
  </div>;
}
