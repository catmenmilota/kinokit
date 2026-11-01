import { exportProductionXlsx } from './productionExcel';
import { unplaceBoardItem } from './scheduleBoardModel';
import { withProductionData } from './productionTextFormats';
import ScheduleBoard from './ScheduleBoard';
import ReorderableTable from './ReorderableTable';
import ShotTimingFields from './ShotTimingFields';
import ProductionFieldsEditor from './ProductionFieldsEditor';
import { productionFields } from './productionFields';
import './production-tables.css';
import { exportResourceCatalogXlsx, exportResourceCatalogCsv, exportResourceCatalogDocx, printResourceCatalog } from './resourceTrackingExport';
import { RichTextField } from './richText';
import { useEffect, useState, type CSSProperties } from 'react';
import type { Project } from './domain';
import { formatDirectorDuration, getShotSourceStatus } from './director';
import {
  productionCallTime, castForDay, characterKey, createShootDay, dayCost, emptyProduction, exportProductionDocx,
  equipmentForDay, initializeProductionEquipment, missingDayEquipment,
  locationsForDay, missingDayLocations,
  assignProductionShot, getDayShotDuration, moveScheduledShot, productionShots, removeScheduledShot,
  shiftHours, shotStatus, synchronizeProductionShots, type ScheduledShot,
  createLunchSlot, getLunchHours, getLunchWarning,
  crewForDay, resourcesForScene, sceneResourceWarnings, setSceneResources, removeSceneResources, type SceneResources,
  printProduction, productionCost, productionScenes, sceneStatus, synchronizeProduction,
  type CastMember, type CrewMember, type EquipmentItem, type ProductionData, type ShootDay, type RentalLocation,
} from './production';

export interface ProductionPanelProps {
  project: Project; onChange: (next: Project) => void; mode: 'schedule' | 'calls' | 'resources'; initialDayId?: string;
}
const uid = () => crypto.randomUUID();
const money = (value: number) => `${value.toLocaleString('ru-RU')} ₽`;
const amount = (value: string) => Math.max(0, Number.isFinite(Number(value)) ? Number(value) : 0);
const field: CSSProperties = { width: '100%', minWidth: 70, color: 'var(--text-primary)', background: 'var(--surface-input)', border: '1px solid var(--border-color)', borderRadius: 8, padding: '8px 10px', fontSize: 13, lineHeight: 1.4 };
const card: CSSProperties = { minWidth: 0, color: 'var(--text-primary)', background: 'var(--surface-panel)', border: '1px solid var(--border-color)', borderRadius: 12, padding: 16, marginBottom: 14 };
const flex: CSSProperties = { display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' };
const grid: CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 12, margin: '14px 0' };
const th: CSSProperties = { textAlign: 'left', fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', padding: '10px 8px', borderBottom: '1px solid var(--border-color)', lineHeight: 1.4 };
const td: CSSProperties = { padding: '8px', verticalAlign: 'top', borderBottom: '1px solid var(--border-color)', lineHeight: 1.5 };
const label: CSSProperties = { display: 'grid', gap: 6, fontSize: 12, color: 'var(--text-primary)', lineHeight: 1.4 };

export function ProductionPanel({ project, onChange, mode, initialDayId = '' }: ProductionPanelProps) {
  const [selectedId, setSelectedId] = useState(initialDayId);
  const [customFieldsOpen,setCustomFieldsOpen] = useState(false);
  useEffect(()=>{setSelectedId(initialDayId);},[initialDayId,project.id]);
  const [section, setSection] = useState<'board' | 'days' | 'shots' | 'sceneResources' | 'roster' | 'crew' | 'equipment' | 'locations'>(mode === 'resources' ? 'roster' : 'days');
  const [resourceSceneId, setResourceSceneId] = useState('');
  useEffect(() => { setResourceSceneId(''); }, [project.id]);
  const [pickerDayId, setPickerDayId] = useState('');
  const [shotScene, setShotScene] = useState('all');
  const [shotQuery, setShotQuery] = useState('');
  const [message, setMessage] = useState('');
  const data = initializeProductionEquipment(project.production ?? emptyProduction());
  const scenes = productionScenes(project);
  const shots = productionShots(project);
  const selected = data.days.find(day => day.id === selectedId) ?? data.days[0];
  const update = (next: ProductionData) => onChange(withProductionData({ ...project, updatedAt: new Date().toISOString() },next));
  const patchDay = (dayId: string, patch: Partial<ShootDay>) => update({ ...data, days: data.days.map(day => day.id === dayId ? { ...day, ...patch } : day) });
  const customDayFields = (day: ShootDay) => productionFields(data,'day').length > 0 && <div style={grid}>{productionFields(data,'day').map(column=><label style={label} key={column.id}>{column.name}<RichTextField style={field} rows={2} aria-label={`${column.name} · смена ${data.days.indexOf(day)+1}`} formatKey={`production:${day.id}:custom:${column.id}`} value={day.customValues?.[column.id]??''} onChange={event=>patchDay(day.id,{customValues:{...day.customValues,[column.id]:event.target.value}})}/></label>)}</div>;
  const lunchEditor = (day: ShootDay) => {
    const warning = getLunchWarning(day);
    const gross = shiftHours(day.start, day.end); const lunch = getLunchHours(day);
    return <div style={{ margin: '18px 0', padding: 14, border: '1px solid var(--border-color)', borderRadius: 10 }}>
      <label style={{ ...flex, fontWeight: 600 }}><input type="checkbox" checked={Boolean(day.lunch)} onChange={event => patchDay(day.id, { lunch: event.target.checked ? createLunchSlot(day) : undefined })} />Обед</label>
      {day.lunch && <><div style={grid}><label style={label}>Начало обеда<input style={field} type="time" value={day.lunch.start} onChange={event => patchDay(day.id, { lunch: { ...day.lunch!, start: event.target.value } })} /></label>
        <label style={label}>Конец обеда<input style={field} type="time" value={day.lunch.end} onChange={event => patchDay(day.id, { lunch: { ...day.lunch!, end: event.target.value } })} /></label>
        <label style={label}>Примечания к обеду<RichTextField rows={2} formatKey={`production:${day.id}:lunch:notes`} style={field} value={day.lunch.notes} placeholder="Место питания, указания группе…" onChange={event => patchDay(day.id, { lunch: { ...day.lunch!, notes: event.target.value } })} /></label></div>
        {warning && <p role="status" style={{ color: 'var(--warning)', fontSize: 12 }}>{warning} Обед пока не вычтен из рабочего времени.</p>}</>}
      <p style={{ marginBottom: 0, color: 'var(--text-muted)', fontSize: 12 }}>Смена: {gross.toLocaleString('ru-RU')} ч · обед: {lunch.toLocaleString('ru-RU')} ч · рабочее время: {Math.max(0, gross - lunch).toLocaleString('ru-RU')} ч</p>
    </div>;
  };
  const synchronize = () => {
    const next = synchronizeProduction(project);
    update(next);
    if (!selected) setSelectedId(next.days[0]?.id ?? '');
    setMessage('Новые сцены и персонажи добавлены. Ручные назначения и порядок сохранены. Изменения сцен отмечены в плане.');
  };
  const synchronizeShots = () => {
    const before = data.days.reduce((sum, day) => sum + (day.shots?.length ?? 0), 0);
    const next = synchronizeProductionShots({ ...project, production: data });
    update(next);
    if (!selected) setSelectedId(next.days[0]?.id ?? '');
    const added = next.days.reduce((sum, day) => sum + (day.shots?.length ?? 0), 0) - before;
    setMessage(`Назначено новых кадров: ${added}. Кадры назначенных сцен добавлены в их смены, остальные — в последнюю. Порядок, время и примечания сохранены.`);
  };
  const exportCatalog = async (format: 'csv'|'docx'|'pdf'|'xlsx') => { try { if(format === 'xlsx') await exportResourceCatalogXlsx(project); else if(format === 'csv') exportResourceCatalogCsv(project); else if(format === 'docx') await exportResourceCatalogDocx(project); else printResourceCatalog(project); setMessage('Выгружены все каталоги и назначения сцен.'); } catch(error) { setMessage(error instanceof Error ? error.message : String(error)); } };
  const exportExcel = async () => {try{await exportProductionXlsx(project,mode==='calls'?'calls':'schedule',mode==='calls'?selected?.id:undefined);setMessage('Excel подготовлен.');}catch(error){setMessage(error instanceof Error?error.message:String(error));}};
  const exportDocument = async () => {
    try { await exportProductionDocx(project, mode === 'calls' ? 'calls' : 'schedule', selected?.id); setMessage('Документ подготовлен к скачиванию.'); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Не удалось подготовить документ.'); }
  };
  const print = () => {
    try { printProduction(project, mode === 'calls' ? 'calls' : 'schedule', selected?.id); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Не удалось открыть печать.'); }
  };
  const shiftDay = (dayId: string, delta: number) => {
    const rows = [...data.days]; const index = rows.findIndex(day => day.id === dayId); const target = index + delta;
    if (target < 0 || target >= rows.length) return;
    [rows[index], rows[target]] = [rows[target], rows[index]]; update({ ...data, days: rows });
  };
  const shiftScene = (day: ShootDay, sceneIndex: number, delta: number) => {
    const refs = [...day.scenes]; const target = sceneIndex + delta;
    if (target < 0 || target >= refs.length) return;
    [refs[sceneIndex], refs[target]] = [refs[target], refs[sceneIndex]]; patchDay(day.id, { scenes: refs });
  };
  const moveScene = (from: ShootDay, blockId: string, destinationId: string) => {
    if (!destinationId || destinationId === from.id) return;
    const ref = from.scenes.find(scene => scene.blockId === blockId);
    if (!ref) return;
    update({ ...data, days: data.days.map(day => day.id === from.id ? { ...day, scenes: day.scenes.filter(scene => scene.blockId !== blockId) }
      : day.id === destinationId ? { ...day, scenes: [...day.scenes, ref] } : day) });
  };
  const setCall = (day: ShootDay, memberId: string, value: string) => {
    const callOverrides = { ...day.callOverrides };
    if (value) callOverrides[memberId] = value; else delete callOverrides[memberId];
    const pendingCast = castForDay(day, data, scenes).find(member => member.id === memberId && !data.roster.some(row => row.id === memberId));
    update({ ...data, roster: pendingCast ? [...data.roster, pendingCast] : data.roster,
      days: data.days.map(row => row.id === day.id ? { ...row, callOverrides } : row) });
  };
  const unplanned = scenes.filter(scene => !data.days.some(day => day.scenes.some(ref => ref.blockId === scene.blockId)));
  const plannedShotIds = new Set(data.days.flatMap(day => (day.shots ?? []).map(ref => ref.shotId)));
  const unplannedShots = shots.filter(shot => !plannedShotIds.has(shot.shotId));
  const shotAnomalies = data.days.flatMap(day => (day.shots ?? []).filter(ref => shotStatus(ref, shots) !== 'current'));
  const anomalies = data.days.flatMap(day => day.scenes.filter(ref => sceneStatus(ref, scenes) !== 'current'));
  const cast = selected ? castForDay(selected, data, scenes) : [];
  const selectedCrew = selected ? crewForDay(selected, data, scenes) : [];
  const expectedCast = selected ? new Set(castForDay(selected, data, scenes).map(member => characterKey(member.character))) : new Set<string>();
  const missingCast = [...expectedCast].filter(name => !data.roster.some(member => characterKey(member.character) === name));
  const patchCast = (id: string, patch: Partial<CastMember>) => {
    const existing = data.roster.some(member => member.id === id);
    const pending = cast.find(member => member.id === id);
    update({ ...data, roster: existing ? data.roster.map(member => member.id === id ? { ...member, ...patch } : member)
      : pending ? [...data.roster, { ...pending, ...patch }] : data.roster });
  };
  const patchCrew = (id: string, patch: Partial<CrewMember>) => update({ ...data, crew: data.crew.map(member => member.id === id ? { ...member, ...patch } : member) });
  const patchEquipment = (id: string, patch: Partial<EquipmentItem>) => update({ ...data, equipment: data.equipment.map(item => item.id === id ? { ...item, ...patch } : item) });
  const deleteEquipment = (equipmentId: string) => update({ ...data,
    equipment: data.equipment.filter(item => item.id !== equipmentId),
  });
  const selectEquipment = (day: ShootDay, equipmentId: string, checked: boolean) => {
    const refs = day.equipment ?? [];
    const item = data.equipment.find(item => item.id === equipmentId);
    patchDay(day.id, { equipment: checked
      ? item && !refs.some(ref => ref.equipmentId === equipmentId) ? [...refs, { equipmentId, quantity: item.quantity }] : refs
      : refs.filter(ref => ref.equipmentId !== equipmentId) });
  };
  const equipmentSelector = (day: ShootDay) => {
    const chosen = equipmentForDay(day, data, scenes);
    const missing = missingDayEquipment(day, data, scenes);
    const manual = day.equipment !== undefined;
    return <div style={{ marginTop: 18 }}><h4 style={{ margin: '8px 0' }}>Оборудование на смену</h4>
      <label style={{ ...flex, fontSize: 12, margin: '13px 0' }}><input type="checkbox" checked={manual} onChange={event => patchDay(day.id, event.target.checked ? { equipment: equipmentForDay(day, { ...data, resourceBookings: [] }, scenes).map(item => ({ equipmentId: item.id, quantity: item.quantity })), equipmentMode: 'day' } : { equipment: undefined, equipmentMode: 'scenes' })}/>Назначить оборудование вручную на смену</label>
      <p style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6 }}>{manual ? 'Ручной список заменяет назначения сцен. Техника из журнала аренды за дату смены добавляется отдельно. Для её исключения измените период или отмените запись аренды.' : 'Оборудование наследуется от целых сцен и исходных сцен кадров этой смены. Измените выбор в разделе «Ресурсы сцен».'}</p>
      <div style={{ overflowX: 'auto' }}><ReorderableTable tableId="productionpanel-0" style={{ borderCollapse: 'collapse', width: '100%', minWidth: 480 }}><thead><tr>{['Выбрать', 'Оборудование', 'Количество в смене', '₽ / единицу', 'Стоимость'].map((title,columnIndex) => <th style={th} key={columnIndex}>{title}</th>)}</tr></thead><tbody>{data.equipment.map(item => {
        const manualRef = day.equipment?.find(ref => ref.equipmentId === item.id);
        const ref = chosen.find(ref => ref.id === item.id);
        return <tr key={item.id}><td style={td}><input type="checkbox" disabled={!manual} aria-label={`Выбрать ${item.name || 'оборудование'} на смену`} checked={Boolean(manual ? manualRef : ref)} onChange={e => selectEquipment(day, item.id, e.target.checked)} /></td>
          <td style={td}>{item.name || 'Без названия'}</td><td style={td}><input style={field} aria-label={`Количество ${item.name || 'оборудования'} на смену`} type="number" min={0} disabled={!manualRef || !manual} value={manualRef?.quantity ?? ref?.quantity ?? item.quantity} onChange={e => patchDay(day.id, { equipment: (day.equipment ?? []).map(row => row.equipmentId === item.id ? { ...row, quantity: amount(e.target.value) } : row) })} /></td>
          <td style={td}>{money(item.rate)}</td><td style={td}>{ref ? money(ref.quantity * item.rate) : '—'}</td></tr>;
      })}</tbody></ReorderableTable></div>{!data.equipment.length && <p>Добавьте технику в «Команда и ресурсы» → «Техника», затем выберите её для смены.</p>}
      {missing.length > 0 && <p style={{ color: 'var(--warning)' }}>Из каталога удалено назначенных позиций: {missing.length}. Они не входят в расчёт. {manual ? <button className="outline-button" onClick={() => patchDay(day.id, { equipment: (day.equipment ?? []).filter(ref => data.equipment.some(item => item.id === ref.equipmentId)) })}>Убрать отсутствующие</button> : <span>Проверьте сохранённые назначения в разделе «Ресурсы сцен».</span>}</p>}
      <p style={{ color: 'var(--text-muted)', fontSize: 12 }}>Выбрано позиций: {chosen.length} · {money(chosen.reduce((sum, item) => sum + item.rate * item.quantity, 0))}. Добавление в каталог не назначает оборудование на смены. Записи «Техника и аренда» добавляются по датам автоматически.</p>
    </div>;
  };
  const patchLocation = (id: string, patch: Partial<RentalLocation>) => update({ ...data,
    locations: (data.locations ?? []).map(location => location.id === id ? { ...location, ...patch } : location) });
  const deleteLocation = (locationId: string) => update({ ...data,
    locations: (data.locations ?? []).filter(location => location.id !== locationId),
  });
  const locationSelector = (day: ShootDay) => {
    const chosen = locationsForDay(day, data, scenes);
    const missing = missingDayLocations(day, data, scenes);
    const manual = day.locationRentals !== undefined;
    return <div style={{ marginTop: 18 }}><h4 style={{ margin: '8px 0' }}>Аренда локаций на смену</h4>
      <label style={{ ...flex, fontSize: 12, margin: '13px 0' }}><input type="checkbox" checked={manual} onChange={event => patchDay(day.id, event.target.checked ? { locationRentals: chosen.map(item => ({ locationId: item.id, quantity: item.quantity })), locationRentalsMode: 'day' } : { locationRentals: undefined, locationRentalsMode: 'scenes' })}/>Назначить аренду вручную на смену</label>
      <p style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6 }}>{manual ? 'Ручной список заменяет назначения сцен. Площадки из журнала аренды за дату смены добавляются отдельно.' : 'Аренда наследуется от целых сцен и исходных сцен кадров этой смены.'}</p>
      <div style={{ overflowX: 'auto' }}><ReorderableTable tableId="productionpanel-1" style={{ borderCollapse: 'collapse', width: '100%', minWidth: 540 }}><thead><tr>{['Выбрать', 'Локация / адрес', 'Единиц аренды', '₽ / единицу', 'Стоимость'].map((title,columnIndex) => <th style={th} key={columnIndex}>{title}</th>)}</tr></thead><tbody>{(data.locations ?? []).map(location => {
        const manualRef = day.locationRentals?.find(ref => ref.locationId === location.id);
        const ref = chosen.find(ref => ref.id === location.id);
        return <tr key={location.id}><td style={td}><input type="checkbox" disabled={!manual} aria-label={`Арендовать ${location.name || 'локацию'} на смену`} checked={Boolean(manual ? manualRef : ref)} onChange={e => patchDay(day.id, { locationRentals: e.target.checked
          ? [...(day.locationRentals ?? []), { locationId: location.id, quantity: 1 }]
          : (day.locationRentals ?? []).filter(row => row.locationId !== location.id) })} /></td><td style={td}><b>{location.name || 'Без названия'}</b><div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 5 }}>{location.address || 'Адрес не указан'}</div></td>
          <td style={td}><input style={field} type="number" min={0} aria-label={`Единиц аренды ${location.name || 'локации'}`} disabled={!manualRef || !manual} value={manualRef?.quantity ?? ref?.quantity ?? 1} onChange={e => patchDay(day.id, { locationRentals: (day.locationRentals ?? []).map(row => row.locationId === location.id ? { ...row, quantity: amount(e.target.value) } : row) })} />{manual && ref && <small style={{display:"block",marginTop:6}}>Всего на смене: {ref.quantity}</small>}</td>
          <td style={td}>{money(location.rate)}</td><td style={td}>{ref ? money(ref.quantity * location.rate) : '—'}</td></tr>;
      })}</tbody></ReorderableTable></div>{!data.locations?.length && <p>Добавьте арендуемые площадки в «Команда и ресурсы» → «Площадки».</p>}
      {missing.length > 0 && <p style={{ color: 'var(--warning)' }}>Из каталога удалено назначенных локаций: {missing.length}. Они не входят в расчёт. {manual ? <button className="outline-button" onClick={() => patchDay(day.id, { locationRentals: (day.locationRentals ?? []).filter(ref => (data.locations ?? []).some(location => location.id === ref.locationId)) })}>Убрать отсутствующие</button> : <span>Проверьте сохранённые назначения в разделе «Ресурсы сцен».</span>}</p>}
      <p style={{ color: 'var(--text-muted)', fontSize: 12 }}>Аренда смены: {money(chosen.reduce((sum, location) => sum + location.quantity * location.rate, 0))}. Одна единица по умолчанию равна одной смене аренды. Текстовые поля локации и адреса не добавляют расходы автоматически.</p>
    </div>;
  };

  const sceneResourcesEditor = () => {
    const sceneId = resourceSceneId || scenes[0]?.blockId || data.sceneResources?.[0]?.sceneId || '';
    const scene = scenes.find(item => item.blockId === sceneId);
    const ref = data.sceneResources?.find(item => item.sceneId === sceneId);
    const effective = resourcesForScene({ ...project, production: data }, sceneId);
    const warnings = ref ? sceneResourceWarnings({ ...project, production: data }, ref) : [];
    const orphanScenes = (data.sceneResources ?? []).filter(item => !scenes.some(scene => scene.blockId === item.sceneId));
    const patch = (values: Partial<Omit<SceneResources, 'sceneId'>>) => update(setSceneResources(data, sceneId, values));
    const toggle = (key: 'castIds' | 'crewIds' | 'equipment' | 'locationRentals', enabled: boolean) => {
      if (!enabled) { patch({ [key]: undefined }); return; }
      if (key === 'castIds') {
        const missing = effective.cast.filter(member => !data.roster.some(item => item.id === member.id));
        const next = missing.length ? { ...data, roster: [...data.roster, ...missing] } : data;
        update(setSceneResources(next, sceneId, { castIds: effective.cast.map(member => member.id) }));
      } else if (key === 'crewIds') patch({ crewIds: effective.crew.map(member => member.id) });
      else if (key === 'equipment') patch({ equipment: effective.equipment.map(item => ({ equipmentId: item.id, quantity: item.quantity })) });
      else patch({ locationRentals: effective.locations.map(item => ({ locationId: item.id, quantity: item.quantity })) });
    };
    const resourceHeading = (title: string, key: 'castIds' | 'crewIds' | 'equipment' | 'locationRentals', caption: string) => <><h3 style={{ margin: '0 0 14px' }}>{title}</h3><label style={{ ...flex, fontSize: 12 }}><input type="checkbox" checked={ref?.[key] !== undefined} onChange={event => toggle(key, event.target.checked)}/>Задать выбор для этой сцены</label><p style={{ fontSize: 12, lineHeight: 1.6, color: 'var(--text-muted)' }}>{ref?.[key] === undefined ? caption : 'Используется явный выбор ниже. Пустой список исключает этот вид ресурсов из сцены.'}</p></>;
    return <>
      <section style={card}><div style={{ ...flex, justifyContent: 'space-between' }}><div><h3 style={{ margin: '0 0 8px' }}>Съёмочные ресурсы сцены</h3><p style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6, margin: 0 }}>Выберите актёров, группу, оборудование и аренду для конкретной сцены. Каталоги ресурсов остаются общими для проекта.</p></div><button className="outline-button" disabled={!ref} onClick={() => { update(removeSceneResources(data, sceneId)); if (!scene) setResourceSceneId(''); setMessage('Явные назначения сцены убраны. Используются прежние правила состава.'); }}>Сбросить назначения сцены</button></div>
        <label style={{ ...label, maxWidth: 650, marginTop: 20 }}>Сцена<select style={field} value={sceneId} onChange={event => setResourceSceneId(event.target.value)}>{scenes.map(item => <option key={item.blockId} value={item.blockId}>{item.number}. {item.title}</option>)}{orphanScenes.map((item, index) => <option key={item.sceneId} value={item.sceneId}>Удалённая сцена {index + 1} · назначения сохранены</option>)}</select></label>
        <p style={{ fontSize: 12, lineHeight: 1.6, color: 'var(--text-muted)', marginBottom: 0 }}>Назначения переходят в смену через целые сцены и исходные сцены назначенных кадров. Актёры и группа объединяются без повторных ставок. Ручные списки оборудования и аренды смены имеют приоритет: отключите ручной выбор в смене, чтобы использовать назначения сцен.</p>
      </section>
      {!sceneId ? <section style={card}><p>Добавьте сцену в редакторе сценария, чтобы назначать съёмочные ресурсы.</p></section> : <>
        {!scene && <section style={card}><p role="status" style={{ margin: 0, lineHeight: 1.6 }}>Исходная сцена удалена. Её назначения сохранены для просмотра; в действующие смены они не наследуются. Можно явно убрать их кнопкой «Сбросить назначения сцены».</p></section>}
        {warnings.length > 0 && <section style={card}>{warnings.map((warning, index) => <p key={index} role="status" style={{ fontSize: 12, lineHeight: 1.6, margin: '7px 0' }}>{warning}</p>)}</section>}
        <section style={card}>{resourceHeading('Актёры', 'castIds', 'По умолчанию используются персонажи из блоков «Имя персонажа» и «Участники сцены». Включение выбора сохраняет текущий состав, затем его можно изменить.')}
          <div style={{ overflowX: 'auto' }}><ReorderableTable tableId="productionpanel-2" style={{ borderCollapse: 'collapse', width: '100%', minWidth: 510 }}><thead><tr>{['Выбрать', 'Персонаж', 'Актёр', 'Ставка за смену'].map(title => <th key={title} style={th}>{title}</th>)}</tr></thead><tbody>{data.roster.map(member => <tr key={member.id}><td style={td}><input type="checkbox" aria-label={`Актёр ${member.character} для сцены`} disabled={ref?.castIds === undefined} checked={ref?.castIds !== undefined ? ref.castIds.includes(member.id) : effective.cast.some(item => item.id === member.id)} onChange={event => patch({ castIds: event.target.checked ? [...(ref?.castIds ?? []), member.id] : (ref?.castIds ?? []).filter(id => id !== member.id) })}/></td><td style={td}>{member.character}</td><td style={td}>{member.actor || 'Не назначен'}</td><td style={td}>{money(member.rate)}</td></tr>)}</tbody></ReorderableTable></div>
          <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>В сцене: {effective.cast.map(member => member.character).join(', ') || 'никого'}. Актёров и ставки редактируйте в разделе «Актёры и роли».</p>
          {(ref?.castIds ?? []).some(id => !data.roster.some(member => member.id === id)) && <button className="outline-button" onClick={() => patch({ castIds: (ref?.castIds ?? []).filter(id => data.roster.some(member => member.id === id)) })}>Убрать отсутствующих актёров из сцены</button>}
        </section>
        <section style={card}>{resourceHeading('Съёмочная группа', 'crewIds', 'По умолчанию для сцены используется весь каталог съёмочной группы.')}
          <div style={{ overflowX: 'auto' }}><ReorderableTable tableId="productionpanel-3" style={{ borderCollapse: 'collapse', width: '100%', minWidth: 510 }}><thead><tr>{['Выбрать', 'Должность', 'Имя', 'Ставка за смену'].map(title => <th key={title} style={th}>{title}</th>)}</tr></thead><tbody>{data.crew.map(member => <tr key={member.id}><td style={td}><input type="checkbox" aria-label={`Группа ${member.name || member.role} для сцены`} disabled={ref?.crewIds === undefined} checked={ref?.crewIds !== undefined ? ref.crewIds.includes(member.id) : effective.crew.some(item => item.id === member.id)} onChange={event => patch({ crewIds: event.target.checked ? [...(ref?.crewIds ?? []), member.id] : (ref?.crewIds ?? []).filter(id => id !== member.id) })}/></td><td style={td}>{member.role}</td><td style={td}>{member.name || 'Не назначен'}</td><td style={td}>{money(member.rate)}</td></tr>)}</tbody></ReorderableTable></div>{!data.crew.length && <p style={{ fontSize: 12 }}>Добавьте людей в раздел «Съёмочная группа».</p>}
          {(ref?.crewIds ?? []).some(id => !data.crew.some(member => member.id === id)) && <button className="outline-button" onClick={() => patch({ crewIds: (ref?.crewIds ?? []).filter(id => data.crew.some(member => member.id === id)) })}>Убрать отсутствующую группу из сцены</button>}
        </section>
        <section style={card}>{resourceHeading('Оборудование', 'equipment', 'Без явного выбора оборудование сцене не назначено. Включите выбор и отметьте нужные позиции из каталога.')}
          <div style={{ overflowX: 'auto' }}><ReorderableTable tableId="productionpanel-4" style={{ borderCollapse: 'collapse', width: '100%', minWidth: 550 }}><thead><tr>{['Выбрать', 'Оборудование', 'Количество', 'Ставка за единицу'].map(title => <th key={title} style={th}>{title}</th>)}</tr></thead><tbody>{data.equipment.map(item => { const selection = ref?.equipment?.find(row => row.equipmentId === item.id); const inherited = effective.equipment.find(row => row.id === item.id); return <tr key={item.id}><td style={td}><input type="checkbox" aria-label={`${item.name || 'Оборудование'} для сцены`} disabled={ref?.equipment === undefined} checked={ref?.equipment !== undefined ? Boolean(selection) : Boolean(inherited)} onChange={event => patch({ equipment: event.target.checked ? [...(ref?.equipment ?? []), { equipmentId: item.id, quantity: item.quantity }] : (ref?.equipment ?? []).filter(row => row.equipmentId !== item.id) })}/></td><td style={td}>{item.name || 'Без названия'}</td><td style={td}><input aria-label={`Количество ${item.name || 'оборудования'} для сцены`} style={field} type="number" min={0} disabled={!selection || ref?.equipment === undefined} value={selection?.quantity ?? inherited?.quantity ?? item.quantity} onChange={event => patch({ equipment: (ref?.equipment ?? []).map(row => row.equipmentId === item.id ? { ...row, quantity: amount(event.target.value) } : row) })}/></td><td style={td}>{money(item.rate)}</td></tr>; })}</tbody></ReorderableTable></div>{!data.equipment.length && <p style={{ fontSize: 12 }}>Добавьте позиции в каталог «Оборудование».</p>}
          {(ref?.equipment ?? []).some(row => !data.equipment.some(item => item.id === row.equipmentId)) && <button className="outline-button" onClick={() => patch({ equipment: (ref?.equipment ?? []).filter(row => data.equipment.some(item => item.id === row.equipmentId)) })}>Убрать отсутствующее оборудование из сцены</button>}
        </section>
        <section style={card}>{resourceHeading('Аренда локаций', 'locationRentals', 'По умолчанию аренда локаций сцене не назначена. Каталог аренды ведётся в разделе «Локации и аренда».')}
          <div style={{ overflowX: 'auto' }}><ReorderableTable tableId="productionpanel-5" style={{ borderCollapse: 'collapse', width: '100%', minWidth: 570 }}><thead><tr>{['Выбрать', 'Локация / адрес', 'Единиц аренды', 'Ставка за единицу'].map(title => <th key={title} style={th}>{title}</th>)}</tr></thead><tbody>{(data.locations ?? []).map(item => { const selection = ref?.locationRentals?.find(row => row.locationId === item.id); const inherited = effective.locations.find(row => row.id === item.id); return <tr key={item.id}><td style={td}><input type="checkbox" aria-label={`${item.name || 'Локация'} для сцены`} disabled={ref?.locationRentals === undefined} checked={ref?.locationRentals !== undefined ? Boolean(selection) : Boolean(inherited)} onChange={event => patch({ locationRentals: event.target.checked ? [...(ref?.locationRentals ?? []), { locationId: item.id, quantity: 1 }] : (ref?.locationRentals ?? []).filter(row => row.locationId !== item.id) })}/></td><td style={td}><b>{item.name || 'Без названия'}</b><div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 5 }}>{item.address}</div></td><td style={td}><input style={field} aria-label={`Единиц аренды ${item.name || 'локации'} для сцены`} type="number" min={0} disabled={!selection || ref?.locationRentals === undefined} value={selection?.quantity ?? inherited?.quantity ?? 1} onChange={event => patch({ locationRentals: (ref?.locationRentals ?? []).map(row => row.locationId === item.id ? { ...row, quantity: amount(event.target.value) } : row) })}/></td><td style={td}>{money(item.rate)}</td></tr>; })}</tbody></ReorderableTable></div>{!data.locations?.length && <p style={{ fontSize: 12 }}>Добавьте площадки в каталог «Локации и аренда».</p>}
          {(ref?.locationRentals ?? []).some(row => !(data.locations ?? []).some(item => item.id === row.locationId)) && <button className="outline-button" onClick={() => patch({ locationRentals: (ref?.locationRentals ?? []).filter(row => (data.locations ?? []).some(item => item.id === row.locationId)) })}>Убрать отсутствующую аренду из сцены</button>}
        </section>
      </>}
    </>;
  };

  const assignShots = (shotIds: string[], dayId: string) => {
    let next = data;
    for (const shotId of shotIds) next = assignProductionShot({ ...project, production: next }, shotId, dayId);
    update(next);
    setMessage(`Назначено кадров: ${shotIds.length}. Смена ${data.days.findIndex(day => day.id === dayId) + 1}.`);
  };
  const shiftShot = (day: ShootDay, shotIndex: number, delta: number) => {
    const refs = [...(day.shots ?? [])]; const target = shotIndex + delta;
    if (target < 0 || target >= refs.length) return;
    [refs[shotIndex], refs[target]] = [refs[target], refs[shotIndex]];
    patchDay(day.id, { shots: refs });
  };
  const shotPicker = (day: ShootDay) => {
    if (pickerDayId !== day.id) return null;
    const available = unplannedShots.filter(shot => (shotScene === 'all' || (shotScene === 'none' ? shot.sceneId === null : shot.sceneId === shotScene))
      && (!shotQuery.trim() || `${shot.description} ${shot.sceneTitle} ${shot.framing}`.toLocaleLowerCase('ru').includes(shotQuery.toLocaleLowerCase('ru').trim())));
    return <section style={{ ...card, background: 'var(--surface-input)', margin: '17px 0 5px', padding: 16 }}>
      <div style={{ ...flex, justifyContent: 'space-between' }}><h4 style={{ margin: 0 }}>Неназначенные кадры · {unplannedShots.length}</h4><button className="outline-button" onClick={() => setPickerDayId('')}>Закрыть</button></div>
      <div style={{ ...flex, margin: '17px 0' }}><label style={{ ...label, flex: 1, minWidth: 180 }}>Сцена<select style={field} value={shotScene} onChange={event => setShotScene(event.target.value)}><option value="all">Все сцены</option><option value="none">Кадры вне сцены</option>{scenes.map(scene => <option key={scene.blockId} value={scene.blockId}>{scene.number}. {scene.title}</option>)}</select></label><label style={{ ...label, flex: 1, minWidth: 180 }}>Поиск по описанию и плану<input style={field} value={shotQuery} placeholder="Найти кадр…" onChange={event => setShotQuery(event.target.value)}/></label><button className="outline-button" style={{ alignSelf: 'end' }} disabled={!available.length} onClick={() => assignShots(available.map(shot => shot.shotId), day.id)}>{shotScene === 'all' ? 'Назначить найденные' : 'Назначить кадры сцены'} ({available.length})</button></div>
      {available.length ? <div style={{ maxHeight: 340, overflow: 'auto' }}><ReorderableTable tableId="productionpanel-6" style={{ borderCollapse: 'collapse', width: '100%', minWidth: 520 }}><thead><tr>{['Кадр / сцена', 'Описание / план', 'Хронометраж', 'Назначить'].map(title => <th key={title} style={th}>{title}</th>)}</tr></thead><tbody>{available.map(shot => <tr key={shot.shotId}><td style={{ ...td, width: '25%' }}><b>Кадр {shot.number}</b><div style={{ color: 'var(--text-muted)', fontSize: 12, marginTop: 7 }}>{shot.sceneNumber ? `${shot.sceneNumber}. ` : ''}{shot.sceneTitle}</div></td><td style={td}><div style={{ fontSize: 12, whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{shot.description || 'Описание не заполнено'}</div><small style={{ color: 'var(--text-muted)', display: 'block', marginTop: 7 }}>{shot.framing || 'План не указан'}</small></td><td style={td}>{shot.duration ? `${shot.duration} сек.` : 'Не указан'}</td><td style={td}><button className="outline-button" onClick={() => assignShots([shot.shotId], day.id)}>＋ В смену</button></td></tr>)}</tbody></ReorderableTable></div> : <p style={{ color: 'var(--text-muted)', fontSize: 12 }}>{unplannedShots.length ? 'Неназначенных кадров по этому фильтру нет.' : shots.length ? 'Все кадры уже распределены по сменам.' : 'Сначала создайте кадры в режиссёрском сценарии.'}</p>}
      <p style={{ color: 'var(--text-muted)', fontSize: 12, lineHeight: 1.6 }}>В списке кадры, не назначенные ни на одну смену. Для переноса уже назначенного кадра используйте выбор дня в таблице ниже.</p>
    </section>;
  };
  const shotRows = (day: ShootDay, editable: boolean) => <div style={{ marginTop: 23 }}>
    <div style={{ ...flex, justifyContent: 'space-between', marginBottom: 12 }}><div><h4 style={{ margin: '0 0 7px' }}>Кадры смены · {day.shots?.length ?? 0}</h4><span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Хронометраж кадров: {formatDirectorDuration(getDayShotDuration(day, shots))} · длительность съёмочной смены: {shiftHours(day.start, day.end).toLocaleString('ru-RU')} ч</span></div>{editable && <button className="outline-button" onClick={() => setPickerDayId(value => value === day.id ? '' : day.id)}>＋ Назначить кадры</button>}</div>
    {editable && shotPicker(day)}
    <div style={{ overflowX: 'auto' }}><ReorderableTable tableId="productionpanel-7" columnIds={['fixed:shot','fixed:duration','fixed:time','fixed:notes',...productionFields(data,'shot').map(column=>'custom:'+column.id),...(editable?['fixed:actions']:[])]} style={{ width: '100%', borderCollapse: 'collapse', minWidth: (editable ? 850 : 620) + productionFields(data,'shot').length*220 }}><thead><tr>{['Кадр / сцена', 'План / длительность', 'Время', 'Примечания', ...productionFields(data,'shot').map(column=>column.name), ...(editable ? ['Порядок / день'] : [])].map((title,columnIndex) => <th style={th} key={columnIndex}>{title}</th>)}</tr></thead><tbody>{(day.shots ?? []).map((ref, index) => {
      const shot = shots.find(item => item.shotId === ref.shotId); const status = shotStatus(ref, shots);
      const directorShot = project.director?.shots.find(item => item.id === ref.shotId);
      const screenplayStatus = directorShot ? getShotSourceStatus(project, directorShot) : null;
      const patch = (values: Partial<ScheduledShot>) => patchDay(day.id, { shots: (day.shots ?? []).map(item => item.shotId === ref.shotId ? { ...item, ...values } : item) });
      return <tr key={ref.shotId}><td style={{ ...td, minWidth: 260, width: '34%' }}><b>Кадр {shot?.number ?? '—'}</b><div style={{ fontSize: 12, color: 'var(--text-muted)', margin: '7px 0' }}>{shot ? `${shot.sceneNumber ? `${shot.sceneNumber}. ` : ''}${shot.sceneTitle}` : 'Режиссёрский кадр удалён'}</div><p style={{ fontSize: 12, whiteSpace: 'pre-wrap', lineHeight: 1.6, margin: '8px 0' }}>{shot?.description ?? ref.sourceDescription}</p>
        {status !== 'current' && <div style={{ color: status === 'deleted' ? 'var(--danger)' : 'var(--warning)', fontSize: 12, lineHeight: 1.6 }}>{status === 'deleted' ? 'Удалён из режиссёрского сценария. Назначение сохранено.' : 'Режиссёрский кадр изменён.'}{status === 'changed' && shot && editable && <><details><summary style={{ cursor: 'pointer' }}>Описание при назначении</summary><p style={{ whiteSpace: 'pre-wrap' }}>{ref.sourceDescription || 'Описание не заполнено'}</p></details><button className="outline-button" style={{ padding: '6px 10px', marginTop: 6 }} onClick={() => patch({ sourceDescription: shot.description, sourceSignature: shot.sourceSignature })}>Учесть изменения кадра</button></>}</div>}
        {(screenplayStatus === 'changed' || screenplayStatus === 'deleted') && <p style={{ color: 'var(--warning)', fontSize: 12, lineHeight: 1.6, margin: '10px 0 0' }}>{screenplayStatus === 'changed' ? 'Сценарный исходник кадра изменён.' : 'Сценарный исходник кадра удалён.'} Проверьте связь в режиссёрском сценарии.</p>}
      </td><td style={{ ...td, minWidth: 130 }}><span>{shot?.framing || '—'}</span><div style={{ color: 'var(--text-muted)', fontSize: 12, marginTop: 8 }}>{shot?.duration ? `${shot.duration} сек.` : 'Хронометраж не указан'}</div></td>
        <td style={{...td,minWidth:290}}><ShotTimingFields shot={ref} label={`кадра ${shot?.number??index+1}`} editable={editable} onChange={patch}/></td><td style={td}>{editable ? <RichTextField aria-label={`Примечания кадра ${shot?.number ?? index + 1}`} style={{ ...field, minWidth: 150 }} rows={3} formatKey={`production:${day.id}:${ref.shotId}:notes`} value={ref.notes} onChange={event => patch({ notes: event.target.value })}/> : ref.notes || '—'}</td>
        {productionFields(data,'shot').map(column=><td key={column.id} style={{...td,minWidth:220}}>{editable?<RichTextField rows={3} style={field} aria-label={`${column.name} · кадр ${shot?.number??index+1}`} formatKey={`production:${day.id}:${ref.shotId}:custom:${column.id}`} value={ref.customValues?.[column.id]??''} onChange={event=>patch({customValues:{...ref.customValues,[column.id]:event.target.value}})}/>:ref.customValues?.[column.id]||'—'}</td>)}
        {editable && <td style={{ ...td, minWidth: 150 }}><div style={flex}><button className="outline-button" disabled={index === 0} title="Кадр выше" onClick={() => shiftShot(day, index, -1)}>↑</button><button className="outline-button" disabled={index === (day.shots?.length ?? 0) - 1} title="Кадр ниже" onClick={() => shiftShot(day, index, 1)}>↓</button></div><select aria-label="Перенести кадр на день" style={{ ...field, marginTop: 7 }} value={day.id} onChange={event => update(moveScheduledShot(data, ref.shotId, event.target.value))}>{data.days.map((item, dayIndex) => <option key={item.id} value={item.id}>День {dayIndex + 1} · {item.date || 'без даты'}</option>)}</select><button className="outline-button" style={{ marginTop: 7 }} onClick={() => update(removeScheduledShot(data, ref.shotId))}>Убрать из плана</button></td>}
      </tr>;
    })}</tbody></ReorderableTable>{!day.shots?.length && <p style={{ color: 'var(--text-muted)', fontSize: 12 }}>Кадры на смену не назначены. Выберите их из списка или добавьте новые кнопкой «Обновить кадры».</p>}</div>
  </div>;

  const sceneRows = (day: ShootDay, editable: boolean) => <div style={{ overflowX: 'auto' }}><ReorderableTable tableId="productionpanel-8" columnIds={['fixed:scene','fixed:start','fixed:end','fixed:notes',...productionFields(data,'scene').map(column=>'custom:'+column.id),...(editable?['fixed:actions']:[])]} style={{ width: '100%', borderCollapse: 'collapse', minWidth: (editable ? 700 : 450) + productionFields(data,'scene').length*220 }}>
    <thead><tr>{['№ / сцена', 'Начало', 'Конец', 'Примечания', ...productionFields(data,'scene').map(column=>column.name), ...(editable ? ['Порядок / день'] : [])].map((title,columnIndex) => <th style={th} key={columnIndex}>{title}</th>)}</tr></thead>
    <tbody>{day.scenes.map((ref, index) => {
      const scene = scenes.find(s => s.blockId === ref.blockId); const status = sceneStatus(ref, scenes);
      const patch = (values: Partial<typeof ref>) => patchDay(day.id, { scenes: day.scenes.map(r => r.blockId === ref.blockId ? { ...r, ...values } : r) });
      return <tr key={ref.blockId}><td style={{ ...td, minWidth: 220, width: '35%' }}><b>{scene?.number ?? '—'}. {scene?.title ?? ref.sourceTitle}</b>
        {status !== 'current' && <div style={{ color: status === 'deleted' ? 'var(--danger)' : 'var(--warning)', fontSize: 12, marginTop: 6 }}>{status === 'deleted' ? 'Удалена из сценария' : 'Сценарий изменён'}
          {status === 'changed' && editable && <button className="outline-button" style={{ marginTop: 6, padding: '6px 10px' }} onClick={() => patch({ sourceTitle: scene!.title, sourceSignature: scene!.signature })}>Учесть изменения</button>}</div>}
      </td><td style={td}>{editable ? <input aria-label={`Начало сцены ${scene?.number ?? index + 1}`} style={field} type="time" value={ref.start} onChange={e => patch({ start: e.target.value })} /> : ref.start || '—'}</td>
        <td style={td}>{editable ? <input aria-label={`Конец сцены ${scene?.number ?? index + 1}`} style={field} type="time" value={ref.end} onChange={e => patch({ end: e.target.value })} /> : ref.end || '—'}</td>
        <td style={td}>{editable ? <RichTextField aria-label={`Примечания сцены ${scene?.number ?? index + 1}`} style={field} rows={2} formatKey={`production:${day.id}:${ref.blockId}:notes`} value={ref.notes} onChange={e => patch({ notes: e.target.value })} /> : ref.notes || '—'}</td>
        {productionFields(data,'scene').map(column=><td key={column.id} style={{...td,minWidth:220}}>{editable?<RichTextField rows={3} style={field} aria-label={`${column.name} · сцена ${scene?.number??index+1}`} formatKey={`production:${day.id}:${ref.blockId}:custom:${column.id}`} value={ref.customValues?.[column.id]??''} onChange={event=>patch({customValues:{...ref.customValues,[column.id]:event.target.value}})}/>:ref.customValues?.[column.id]||'—'}</td>)}
        {editable && <td style={{ ...td, minWidth: 150 }}><div style={flex}><button className="outline-button" title="Выше" disabled={index === 0} onClick={() => shiftScene(day, index, -1)}>↑</button><button className="outline-button" title="Ниже" disabled={index === day.scenes.length - 1} onClick={() => shiftScene(day, index, 1)}>↓</button></div>
          <select aria-label="Перенести сцену на день" style={{ ...field, marginTop: 7 }} value={day.id} onChange={e => moveScene(day, ref.blockId, e.target.value)}>{data.days.map((d, i) => <option key={d.id} value={d.id}>День {i + 1} · {d.date || 'без даты'}</option>)}</select>
          <button className="outline-button" style={{ marginTop: 6 }} onClick={() => update(unplaceBoardItem(data,{kind:'scene',id:ref.blockId}))}>Убрать из плана</button></td>}
      </tr>;
    })}</tbody></ReorderableTable>{!day.scenes.length && <p>Сцен на этот день пока нет. Перенесите их из другого дня или обновите план из сценария.</p>}</div>;

  return <div className="production-panel" style={{ padding: '0 24px 32px', width: '100%', flex: '1 1 0', minWidth: 0, minHeight: 0, color: 'var(--text-primary)', overflowY: 'auto', overscrollBehavior: 'contain' }}>
    <div style={{ ...flex, justifyContent: 'space-between', marginBottom: 18 }}><div><h2 style={{ margin: '0 0 8px' }}>{mode === 'resources' ? 'Команда и ресурсы проекта' : mode === 'schedule' ? 'План съёмочных смен' : 'Вызывные листы'}</h2><p style={{ margin: 0, color: 'var(--text-muted)' }}>{mode === 'resources' ? 'Настройте людей, технику и площадки здесь. Распределяйте их по сменам в отдельном плане съёмок.' : mode === 'schedule' ? 'Порядок съёмок, смены и стоимость. Связь со сценами сохраняется при перестановках в сценарии.' : 'Состав и вызовы группы для выбранной смены. Сцены и участники берутся из КПП.'}</p></div>
      {mode === 'resources' ? <div style={flex}><button className="outline-button" onClick={()=>void exportCatalog('csv')}>CSV</button><button className="outline-button" onClick={()=>void exportCatalog('docx')}>Word</button><button className="outline-button" onClick={()=>void exportCatalog('xlsx')}>Excel</button><button className="outline-button" onClick={()=>void exportCatalog('pdf')}>PDF / печать</button><button className="outline-button" onClick={() => update({ ...data, roster: synchronizeProduction(project).roster })}>Обновить актёров из сценария</button></div> : <div style={flex}><button className="gold-button" onClick={synchronize}>Обновить из сценария</button><button className="outline-button" onClick={synchronizeShots} disabled={!shots.length}>Обновить кадры</button><button className="outline-button" disabled={!data.days.length} onClick={exportDocument}>DOCX</button><button className="outline-button" disabled={!data.days.length} onClick={()=>void exportExcel()}>Excel</button><button className="outline-button" disabled={!data.days.length} onClick={print}>Печать / PDF</button></div>}</div>
    <p className="workflow-guide">{mode === 'resources' ? '1. Заполните общие каталоги. 2. В «Техника и аренда» укажите получение и возврат. 3. В «План съёмок» назначьте сцены и кадры на смены. Стоимость смотрите в «Смета и расходы».' : mode === 'schedule' ? 'Создайте смены → назначьте сцены или кадры → проверьте состав. Общие каталоги находятся в «Команда и ресурсы», а выдача и возврат — в «Техника и аренда».' : 'Выберите смену из плана и уточните время вызова. Общий состав редактируется в «Команда и ресурсы».'}</p>
    {mode === 'schedule' && <div style={{marginBottom:16}}><button className="outline-button" aria-expanded={customFieldsOpen} onClick={()=>setCustomFieldsOpen(value=>!value)}>▥ Свои поля</button></div>}
    {mode === 'schedule' && customFieldsOpen && <ProductionFieldsEditor data={data} onChange={update}/>}
    {mode === 'resources' && <div style={{ ...flex, marginBottom: 18 }}>{([['roster', 'Актёры'], ['crew', 'Группа'], ['equipment', 'Техника'], ['locations', 'Площадки']] as const).map(([value, title]) => <button key={value} className={section === value ? 'gold-button' : 'outline-button'} onClick={() => setSection(value)}>{title}</button>)}</div>}
    {message && <div role="status" style={{ ...card, padding: 12 }}>{message}<button style={{ float: 'right' }} className="icon-button" aria-label="Закрыть сообщение" onClick={() => setMessage('')}>×</button></div>}
    {(unplannedShots.length > 0 || shotAnomalies.length > 0) && <p style={{ color: 'var(--text-muted)', fontSize: 12, lineHeight: 1.6 }}>Кадры: не назначено {unplannedShots.length}; изменено или удалено {shotAnomalies.length}. «Обновить кадры» добавляет кадры в смены их сцен, остальные — в последнюю смену. Существующие назначения сохраняются.</p>}
    {(unplanned.length > 0 || anomalies.length > 0) && <p style={{ color: 'var(--warning)' }}>Не назначено сцен: {unplanned.length}. Изменено или удалено: {anomalies.length}. Обновление добавит новые сцены в последний день; изменённые сцены требуют просмотра.</p>}
    {mode === 'schedule' && <div style={{ ...flex, marginBottom: 18 }}>{([['days', 'Съёмочные дни'], ['board', 'Таблица смен'], ['shots', 'Кадры КПП'], ['sceneResources', 'Ресурсы сцен'], ] as const).map(([value, title]) => <button key={value} className={section === value ? 'gold-button' : 'outline-button'} onClick={() => setSection(value)}>{title}</button>)}<span style={{ marginLeft: 'auto' }}>Плановая стоимость: <b>{money(productionCost(project))}</b></span></div>}

    {mode === 'schedule' && section === 'days' && <><div style={{ ...flex, marginBottom: 16 }}><button className="outline-button" onClick={() => { const day = createShootDay(); update({ ...data, days: [...data.days, day] }); setSelectedId(day.id); }}>＋ Съёмочный день</button><span style={{ color: 'var(--text-muted)' }}>{data.days.length} дней · {data.days.reduce((sum, day) => sum + day.scenes.length, 0)} сцен в плане</span></div>
      {data.days.map((day, index) => <section key={day.id} style={card}><div style={{ ...flex, justifyContent: 'space-between' }}><h3 style={{ margin: 0 }}>День {index + 1}</h3><div style={flex}><button className="outline-button" disabled={index === 0} onClick={() => shiftDay(day.id, -1)}>↑</button><button className="outline-button" disabled={index === data.days.length - 1} onClick={() => shiftDay(day.id, 1)}>↓</button><button className="outline-button" disabled={day.scenes.length > 0 || Boolean(day.shots?.length)} title="Сначала перенесите или уберите сцены и кадры" onClick={() => update({ ...data, days: data.days.filter(d => d.id !== day.id) })}>Удалить день</button></div></div>
        <div style={grid}><label style={label}>Дата<input style={field} type="date" value={day.date} onChange={e => patchDay(day.id, { date: e.target.value })} /></label><label style={label}>Начало смены<input style={field} type="time" value={day.start} onChange={e => patchDay(day.id, { start: e.target.value })} /></label><label style={label}>Вызов группы<input style={field} type="time" value={day.crewCall??''} placeholder={day.start} onChange={e=>patchDay(day.id,{crewCall:e.target.value})}/></label><label style={label}>Конец смены<input style={field} type="time" value={day.end} onChange={e => patchDay(day.id, { end: e.target.value })} /></label><label style={label}>Локация<input style={field} value={day.location} onChange={e => patchDay(day.id, { location: e.target.value })} /></label><label style={label}>Адрес<input style={field} value={day.address} onChange={e => patchDay(day.id, { address: e.target.value })} /></label></div>
        {lunchEditor(day)}<label style={label}>Примечания к смене<RichTextField style={field} rows={2} formatKey={`production:${day.id}:notes`} value={day.notes} onChange={e => patchDay(day.id, { notes: e.target.value })} /></label>
        {customDayFields(day)}<h4 style={{ marginBottom: 12 }}>План сцен</h4>{sceneRows(day, true)}{shotRows(day, true)}{equipmentSelector(day)}{locationSelector(day)}<p style={{ textAlign: 'right', marginBottom: 0 }}>Стоимость смены: <b>{money(dayCost(day, data, scenes).total)}</b></p>
      </section>)}{!data.days.length && <section style={card}><h3>План ещё не создан</h3><p>Нажмите «Обновить из сценария», чтобы назначить сцены на первый день. Затем добавьте смены и распределите сцены.</p></section>}
      <p style={{ color: 'var(--text-muted)' }}>Ставки указаны в рублях за смену. В бюджет включены актёры сцен дня, группа исходных сцен, выбранное оборудование и аренда локаций. Налоги, переработки и другие расходы добавляются отдельно.</p></>}

    {mode === 'schedule' && section === 'board' && <ScheduleBoard project={project} data={data} onChange={update} renderDayExtras={day=><>{lunchEditor(day)}{customDayFields(day)}</>}/>}
    {mode === 'schedule' && section === 'sceneResources' && sceneResourcesEditor()}


    {mode === 'schedule' && section === 'shots' && <>
      <section style={card}><div style={{ ...flex, justifyContent: 'space-between' }}><div><h3 style={{ margin: '0 0 8px' }}>План съёмки по кадрам</h3><p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0, lineHeight: 1.6 }}>Назначайте кадры режиссёрского сценария на смены. План целых сцен остаётся отдельным.</p></div><button className="outline-button" onClick={() => { const day = createShootDay(); update({ ...data, days: [...data.days, day] }); setSelectedId(day.id); }}>＋ Съёмочный день</button></div><div style={{ ...flex, marginTop: 18 }}><label style={{ ...label, minWidth: 260 }}>Смена<select style={field} value={selected?.id ?? ''} onChange={event => { setSelectedId(event.target.value); setPickerDayId(''); }}>{data.days.map((day, index) => <option key={day.id} value={day.id}>День {index + 1} · {day.date || 'Дата не назначена'}</option>)}</select></label><span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Назначено: {plannedShotIds.size} из {shots.length} кадров · не назначено: {unplannedShots.length}</span></div></section>
      {selected ? <section style={card}><div style={{ ...flex, justifyContent: 'space-between' }}><h3 style={{ margin: 0 }}>День {data.days.indexOf(selected) + 1} · {selected.date || 'Без даты'}</h3><span style={{ color: 'var(--text-muted)', fontSize: 12 }}>{selected.start || '—'} — {selected.end || '—'} · {selected.location || 'Локация не указана'}</span></div>{customDayFields(selected)}{shotRows(selected, true)}<p style={{ textAlign: 'right', fontSize: 12, marginBottom: 0 }}>Стоимость смены с актёрами назначенных кадров: <b>{money(dayCost(selected, data, scenes).total)}</b></p></section> : <section style={card}><h3>Добавьте смену</h3><p style={{ color: 'var(--text-muted)', fontSize: 12, lineHeight: 1.6 }}>Создайте съёмочный день для ручного назначения или нажмите «Обновить кадры» — неназначенные кадры попадут в новую смену. Кадры создаются в режиссёрском сценарии.</p></section>}
      <p style={{ color: 'var(--text-muted)', fontSize: 12, lineHeight: 1.6 }}>Начало и конец кадра — время работы на площадке. Хронометраж кадра берётся из режиссёрского сценария и показывает длительность в готовом фильме. При переносе кадра сохраняются время и примечания.</p>
    </>}

    {mode === 'resources' && section === 'roster' && <section style={card}><div style={{ ...flex, justifyContent: 'space-between' }}><h3>Актёры и роли</h3><button className="outline-button" onClick={() => update({ ...data, roster: [...data.roster, { id: uid(), character: '', actor: '', contact: '', call: '', rate: 0 }] })}>＋ Актёр</button></div>
      <div style={{ overflowX: 'auto' }}><ReorderableTable tableId="productionpanel-9" style={{ borderCollapse: 'collapse', width: '100%', minWidth: 720 }}><thead><tr>{['Персонаж', 'Актёр', 'Контакт', 'Обычный вызов', '₽ / смена', ''].map((title, index) => <th key={index} style={th}>{title}</th>)}</tr></thead><tbody>{data.roster.map(member => <tr key={member.id}>
        <td style={td}><input aria-label="Персонаж актёра" style={field} value={member.character} onChange={e => patchCast(member.id, { character: e.target.value })} /></td><td style={td}><input aria-label="Имя актёра" style={field} value={member.actor} onChange={e => patchCast(member.id, { actor: e.target.value })} /></td><td style={td}><input aria-label="Контакт актёра" style={field} value={member.contact} onChange={e => patchCast(member.id, { contact: e.target.value })} /></td><td style={td}><input aria-label="Обычное время вызова актёра" style={field} type="time" value={member.call} onChange={e => patchCast(member.id, { call: e.target.value })} /></td><td style={td}><input aria-label="Ставка актёра" style={field} type="number" min={0} value={member.rate} onChange={e => patchCast(member.id, { rate: amount(e.target.value) })} /></td><td style={td}><button className="outline-button" onClick={() => update({ ...data, roster: data.roster.filter(item => item.id !== member.id) })}>Удалить</button></td>
      </tr>)}</tbody></ReorderableTable></div>{!data.roster.length && <p>Обновите из сценария, чтобы добавить персонажей, или создайте запись вручную.</p>}<p style={{ color: 'var(--text-muted)' }}>Имя персонажа связывает актёра с репликами сценария; регистр и уточнения в скобках не влияют на связь.</p></section>}

    {mode === 'resources' && section === 'crew' && <section style={card}><div style={{ ...flex, justifyContent: 'space-between' }}><h3>Съёмочная группа</h3><button className="outline-button" onClick={() => update({ ...data, crew: [...data.crew, { id: uid(), role: '', name: '', contact: '', call: '', rate: 0 }] })}>＋ Участник</button></div><div style={{ overflowX: 'auto' }}><ReorderableTable tableId="productionpanel-10" style={{ borderCollapse: 'collapse', width: '100%', minWidth: 720 }}><thead><tr>{['Должность', 'Имя', 'Контакт', 'Обычный вызов', '₽ / смена', ''].map((title, index) => <th style={th} key={index}>{title}</th>)}</tr></thead><tbody>{data.crew.map(member => <tr key={member.id}><td style={td}><input style={field} aria-label="Должность" value={member.role} onChange={e => patchCrew(member.id, { role: e.target.value })} /></td><td style={td}><input style={field} aria-label="Имя участника группы" value={member.name} onChange={e => patchCrew(member.id, { name: e.target.value })} /></td><td style={td}><input style={field} aria-label="Контакт участника группы" value={member.contact} onChange={e => patchCrew(member.id, { contact: e.target.value })} /></td><td style={td}><input style={field} aria-label="Обычный вызов участника группы" type="time" value={member.call} onChange={e => patchCrew(member.id, { call: e.target.value })} /></td><td style={td}><input style={field} aria-label="Ставка участника группы" type="number" min={0} value={member.rate} onChange={e => patchCrew(member.id, { rate: amount(e.target.value) })} /></td><td style={td}><button className="outline-button" onClick={() => update({ ...data, crew: data.crew.filter(item => item.id !== member.id) })}>Удалить</button></td></tr>)}</tbody></ReorderableTable></div><p style={{ color: 'var(--text-muted)' }}>Группа наследуется от целых сцен и исходных сцен кадров смены. Без явного выбора сцены сохраняется весь каталог группы; явный выбор ограничивает состав. Время вызова можно отдельно изменить в вызывном листе.</p></section>}

    {mode === 'resources' && section === 'equipment' && <section style={card}><div style={{ ...flex, justifyContent: 'space-between' }}><h3>Каталог оборудования</h3><button className="outline-button" onClick={() => update({ ...data, equipment: [...data.equipment, { id: uid(), name: '', quantity: 1, rate: 0 }] })}>＋ Позиция</button></div><div style={{ overflowX: 'auto' }}><ReorderableTable tableId="productionpanel-11" style={{ borderCollapse: 'collapse', width: '100%', minWidth: 540 }}><thead><tr>{['Наименование', 'Количество по умолчанию', '₽ / единицу / смену', 'При этом количестве', ''].map((title, index) => <th key={index} style={th}>{title}</th>)}</tr></thead><tbody>{data.equipment.map(item => <tr key={item.id}><td style={td}><input style={field} aria-label="Название оборудования" value={item.name} onChange={e => patchEquipment(item.id, { name: e.target.value })} /></td><td style={td}><input style={field} aria-label="Количество оборудования по умолчанию" type="number" min={0} value={item.quantity} onChange={e => patchEquipment(item.id, { quantity: amount(e.target.value) })} /></td><td style={td}><input style={field} aria-label="Ставка оборудования" type="number" min={0} value={item.rate} onChange={e => patchEquipment(item.id, { rate: amount(e.target.value) })} /></td><td style={td}>{money(item.rate * item.quantity)}</td><td style={td}><button className="outline-button" onClick={() => deleteEquipment(item.id)}>Удалить</button></td></tr>)}</tbody></ReorderableTable></div><p style={{ color: 'var(--text-muted)' }}>Каталог задаёт наименования и ставки. Выбор оборудования и количество на каждый день редактируются в съёмочных днях и вызывных листах. Новые позиции не добавляются на смены автоматически.</p></section>}

    {mode === 'resources' && section === 'locations' && <section style={card}><div style={{ ...flex, justifyContent: 'space-between' }}><h3>Локации и аренда</h3><button className="outline-button" onClick={() => update({ ...data, locations: [...(data.locations ?? []), { id: uid(), name: '', address: '', rate: 0 }] })}>＋ Локация</button></div>
      <div style={{ overflowX: 'auto' }}><ReorderableTable tableId="productionpanel-12" style={{ borderCollapse: 'collapse', width: '100%', minWidth: 560 }}><thead><tr>{['Наименование', 'Адрес', '₽ / смену / единицу аренды', ''].map((title, index) => <th key={index} style={th}>{title}</th>)}</tr></thead><tbody>{(data.locations ?? []).map(location => <tr key={location.id}>
        <td style={td}><input style={field} aria-label="Название арендуемой локации" value={location.name} onChange={e => patchLocation(location.id, { name: e.target.value })} /></td><td style={td}><input style={field} aria-label="Адрес арендуемой локации" value={location.address} onChange={e => patchLocation(location.id, { address: e.target.value })} /></td>
        <td style={td}><input style={field} type="number" min={0} aria-label="Ставка аренды локации" value={location.rate} onChange={e => patchLocation(location.id, { rate: amount(e.target.value) })} /></td><td style={td}><button className="outline-button" onClick={() => deleteLocation(location.id)}>Удалить</button></td>
      </tr>)}</tbody></ReorderableTable></div><p style={{ color: 'var(--text-muted)' }}>Выберите площадку и количество единиц аренды в нужном съёмочном дне или вызывном листе. Стоимость рассчитывается как ставка × единицы аренды. Бесплатные площадки могут иметь нулевую ставку.</p>
    </section>}

    {mode === 'calls' && <><div style={{ ...flex, marginBottom: 18 }}><label style={{ ...label, minWidth: 280 }}>Съёмочный день<select style={field} value={selected?.id ?? ''} onChange={e => setSelectedId(e.target.value)}>{data.days.map((day, index) => <option key={day.id} value={day.id}>День {index + 1} · {day.date || 'Дата не назначена'}</option>)}</select></label></div>
      {!selected ? <section style={card}><h3>Создайте план съёмок</h3><p>Добавьте дни в КПП или нажмите «Обновить из сценария».</p></section> : <>
        <section style={card}><h3>{project.title} · День {data.days.indexOf(selected) + 1}</h3><div style={grid}><label style={label}>Дата<input style={field} type="date" value={selected.date} onChange={e => patchDay(selected.id, { date: e.target.value })} /></label><label style={label}>Начало<input style={field} type="time" value={selected.start} onChange={e => patchDay(selected.id, { start: e.target.value })} /></label><label style={label}>Вызов группы<input style={field} type="time" value={selected.crewCall??''} onChange={e=>patchDay(selected.id,{crewCall:e.target.value})}/></label><label style={label}>Конец<input style={field} type="time" value={selected.end} onChange={e => patchDay(selected.id, { end: e.target.value })} /></label><label style={label}>Локация<input style={field} value={selected.location} onChange={e => patchDay(selected.id, { location: e.target.value })} /></label><label style={label}>Адрес<input style={field} value={selected.address} onChange={e => patchDay(selected.id, { address: e.target.value })} /></label></div>
          {lunchEditor(selected)}<label style={label}>Примечания к смене<RichTextField style={field} rows={2} formatKey={`production:${selected.id}:notes`} value={selected.notes} onChange={e => patchDay(selected.id, { notes: e.target.value })} /></label>{customDayFields(selected)}<h3>План сцен смены</h3>{sceneRows(selected, false)}{shotRows(selected, true)}</section>
        <section style={card}><h3>Актёры</h3>{missingCast.length > 0 && <p style={{ color: 'var(--warning)' }}>В сценарии есть персонажи без записи в составе: {missingCast.join(', ')}. Обновите состав кнопкой «Обновить из сценария» или «Обновить кадры».</p>}<div style={{ overflowX: 'auto' }}><ReorderableTable tableId="productionpanel-13" style={{ borderCollapse: 'collapse', width: '100%', minWidth: 520 }}><thead><tr>{['Персонаж', 'Актёр', 'Вызов в этот день', 'Контакт'].map((title,columnIndex) => <th style={th} key={columnIndex}>{title}</th>)}</tr></thead><tbody>{cast.map(member => <tr key={member.id}><td style={td}>{member.character}</td><td style={td}><input style={field} aria-label={`Актёр ${member.character}`} value={member.actor} placeholder="Не назначен" onChange={e => patchCast(member.id, { actor: e.target.value })} /></td><td style={td}><input style={field} type="time" aria-label={`Вызов ${member.character}`} value={productionCallTime(selected,member,'cast')} onChange={e => setCall(selected, member.id, e.target.value)} /><button className="outline-button" style={{ padding: '6px 10px', marginTop: 4 }} disabled={selected.callOverrides[member.id] === undefined} onClick={() => setCall(selected, member.id, '')}>Обычное время</button></td><td style={td}><input style={field} aria-label={`Контакт ${member.character}`} value={member.contact} onChange={e => patchCast(member.id, { contact: e.target.value })} /></td></tr>)}</tbody></ReorderableTable></div>{!cast.length && <p>Актёры появляются из блоков «Имя персонажа» и «Участники сцены» целиком назначенных сцен и исходных сцен назначенных кадров.</p>}</section>
        <section style={card}><h3>Съёмочная группа</h3><div style={{ overflowX: 'auto' }}><ReorderableTable tableId="productionpanel-14" style={{ borderCollapse: 'collapse', width: '100%', minWidth: 500 }}><thead><tr>{['Должность', 'Имя', 'Вызов в этот день', 'Контакт'].map(title => <th key={title} style={th}>{title}</th>)}</tr></thead><tbody>{selectedCrew.map(member => <tr key={member.id}><td style={td}>{member.role}</td><td style={td}>{member.name}</td><td style={td}><input style={field} type="time" aria-label={`Вызов ${member.name || member.role}`} value={productionCallTime(selected,member,'crew')} onChange={e => setCall(selected, member.id, e.target.value)} /><button className="outline-button" style={{ padding: '6px 10px', marginTop: 4 }} disabled={selected.callOverrides[member.id] === undefined} onClick={() => setCall(selected, member.id, '')}>Обычное время</button></td><td style={td}>{member.contact}</td></tr>)}</tbody></ReorderableTable></div>{!selectedCrew.length && <p>{data.crew.length ? 'Для сцен этой смены группа не выбрана. Измените выбор в КПП → «Ресурсы сцен».' : 'Добавьте группу в разделе КПП → «Съёмочная группа».'}</p>}</section>
        <section style={card}>{equipmentSelector(selected)}{locationSelector(selected)}<label style={label}>Указания для группы<RichTextField style={field} rows={4} placeholder="Парковка, доступ на площадку, костюм, питание, погодные условия…" formatKey={`production:${selected.id}:callNotes`} value={selected.callNotes} onChange={e => patchDay(selected.id, { callNotes: e.target.value })} /></label></section>
      </>}
    </>}
  </div>;
}
export default ProductionPanel;




