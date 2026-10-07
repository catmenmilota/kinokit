import { useState, type CSSProperties } from 'react';
import type { Project } from './domain';
import {
  castForDay, characterKey, createShootDay, dayCost, emptyProduction, exportProductionDocx,
  equipmentForDay, initializeProductionEquipment, missingDayEquipment,
  locationsForDay, missingDayLocations,
  printProduction, productionCost, productionScenes, sceneStatus, synchronizeProduction,
  type CastMember, type CrewMember, type EquipmentItem, type ProductionData, type ShootDay, type RentalLocation,
} from './production';

export interface ProductionPanelProps {
  project: Project; onChange: (next: Project) => void; mode: 'schedule' | 'calls';
}
const uid = () => crypto.randomUUID();
const money = (value: number) => `${value.toLocaleString('ru-RU')} ₽`;
const amount = (value: string) => Math.max(0, Number.isFinite(Number(value)) ? Number(value) : 0);
const field: CSSProperties = { width: '100%', minWidth: 70, color: 'inherit', background: '#0c1317', border: '1px solid #35434f', borderRadius: 6, padding: '8px 10px' };
const card: CSSProperties = { background: '#11191f', border: '1px solid #35434f', borderRadius: 12, padding: 18, marginBottom: 16 };
const flex: CSSProperties = { display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' };
const grid: CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 12, margin: '16px 0' };
const th: CSSProperties = { textAlign: 'left', fontSize: 12, fontWeight: 500, opacity: .8, padding: '8px 6px' };
const td: CSSProperties = { padding: '6px', verticalAlign: 'top' };
const label: CSSProperties = { display: 'grid', gap: 6, fontSize: 12 };

export function ProductionPanel({ project, onChange, mode }: ProductionPanelProps) {
  const [selectedId, setSelectedId] = useState('');
  const [section, setSection] = useState<'days' | 'roster' | 'crew' | 'equipment' | 'locations'>('days');
  const [message, setMessage] = useState('');
  const data = initializeProductionEquipment(project.production ?? emptyProduction());
  const scenes = productionScenes(project);
  const selected = data.days.find(day => day.id === selectedId) ?? data.days[0];
  const update = (next: ProductionData) => onChange({ ...project, production: next, updatedAt: new Date().toISOString() });
  const patchDay = (dayId: string, patch: Partial<ShootDay>) => update({ ...data, days: data.days.map(day => day.id === dayId ? { ...day, ...patch } : day) });
  const synchronize = () => {
    const next = synchronizeProduction(project);
    update(next);
    if (!selected) setSelectedId(next.days[0]?.id ?? '');
    setMessage('Новые сцены и персонажи добавлены. Ручные назначения и порядок сохранены. Изменения сцен отмечены в плане.');
  };
  const exportDocument = async () => {
    try { await exportProductionDocx(project, mode, selected?.id); setMessage('Документ подготовлен к скачиванию.'); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Не удалось подготовить документ.'); }
  };
  const print = () => {
    try { printProduction(project, mode, selected?.id); }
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
  const anomalies = data.days.flatMap(day => day.scenes.filter(ref => sceneStatus(ref, scenes) !== 'current'));
  const cast = selected ? castForDay(selected, data, scenes) : [];
  const expectedCast = selected ? new Set(selected.scenes.flatMap(ref => scenes.find(scene => scene.blockId === ref.blockId)?.characters ?? [])) : new Set<string>();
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
    days: data.days.map(day => ({ ...day, equipment: (day.equipment ?? []).filter(ref => ref.equipmentId !== equipmentId) })),
  });
  const selectEquipment = (day: ShootDay, equipmentId: string, checked: boolean) => {
    const refs = day.equipment ?? [];
    const item = data.equipment.find(item => item.id === equipmentId);
    patchDay(day.id, { equipment: checked
      ? item && !refs.some(ref => ref.equipmentId === equipmentId) ? [...refs, { equipmentId, quantity: item.quantity }] : refs
      : refs.filter(ref => ref.equipmentId !== equipmentId) });
  };
  const equipmentSelector = (day: ShootDay) => {
    const chosen = equipmentForDay(day, data);
    const missing = missingDayEquipment(day, data);
    return <div style={{ marginTop: 18 }}><h4 style={{ margin: '8px 0' }}>Оборудование на смену</h4>
      <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', minWidth: 480 }}><thead><tr>{['Выбрать', 'Оборудование', 'Количество в смене', '₽ / единицу', 'Стоимость'].map(title => <th style={th} key={title}>{title}</th>)}</tr></thead><tbody>{data.equipment.map(item => {
        const ref = day.equipment?.find(ref => ref.equipmentId === item.id);
        return <tr key={item.id}><td style={td}><input type="checkbox" aria-label={`Выбрать ${item.name || 'оборудование'} на смену`} checked={Boolean(ref)} onChange={e => selectEquipment(day, item.id, e.target.checked)} /></td>
          <td style={td}>{item.name || 'Без названия'}</td><td style={td}><input style={field} aria-label={`Количество ${item.name || 'оборудования'} на смену`} type="number" min={0} disabled={!ref} value={ref?.quantity ?? item.quantity} onChange={e => patchDay(day.id, { equipment: (day.equipment ?? []).map(row => row.equipmentId === item.id ? { ...row, quantity: amount(e.target.value) } : row) })} /></td>
          <td style={td}>{money(item.rate)}</td><td style={td}>{ref ? money(ref.quantity * item.rate) : '—'}</td></tr>;
      })}</tbody></table></div>{!data.equipment.length && <p>Добавьте оборудование в каталоге КПП, затем выберите его для этой смены.</p>}
      {missing.length > 0 && <p style={{ color: '#ffdf9b' }}>Из каталога удалено назначенных позиций: {missing.length}. Они не входят в расчёт. <button className="outline-button" onClick={() => patchDay(day.id, { equipment: (day.equipment ?? []).filter(ref => data.equipment.some(item => item.id === ref.equipmentId)) })}>Убрать отсутствующие</button></p>}
      <p style={{ opacity: .75, fontSize: 12 }}>Выбрано позиций: {chosen.length} · {money(chosen.reduce((sum, item) => sum + item.rate * item.quantity, 0))}. Добавление в каталог не назначает оборудование на смены.</p>
    </div>;
  };
  const patchLocation = (id: string, patch: Partial<RentalLocation>) => update({ ...data,
    locations: (data.locations ?? []).map(location => location.id === id ? { ...location, ...patch } : location) });
  const deleteLocation = (locationId: string) => update({ ...data,
    locations: (data.locations ?? []).filter(location => location.id !== locationId),
    days: data.days.map(day => ({ ...day, locationRentals: (day.locationRentals ?? []).filter(ref => ref.locationId !== locationId) })),
  });
  const locationSelector = (day: ShootDay) => {
    const chosen = locationsForDay(day, data);
    const missing = missingDayLocations(day, data);
    return <div style={{ marginTop: 18 }}><h4 style={{ margin: '8px 0' }}>Аренда локаций на смену</h4>
      <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', minWidth: 540 }}><thead><tr>{['Выбрать', 'Локация / адрес', 'Единиц аренды', '₽ / единицу', 'Стоимость'].map(title => <th style={th} key={title}>{title}</th>)}</tr></thead><tbody>{(data.locations ?? []).map(location => {
        const ref = day.locationRentals?.find(ref => ref.locationId === location.id);
        return <tr key={location.id}><td style={td}><input type="checkbox" aria-label={`Арендовать ${location.name || 'локацию'} на смену`} checked={Boolean(ref)} onChange={e => patchDay(day.id, { locationRentals: e.target.checked
          ? [...(day.locationRentals ?? []), { locationId: location.id, quantity: 1 }]
          : (day.locationRentals ?? []).filter(row => row.locationId !== location.id) })} /></td><td style={td}><b>{location.name || 'Без названия'}</b><div style={{ fontSize: 12, opacity: .8, marginTop: 5 }}>{location.address || 'Адрес не указан'}</div></td>
          <td style={td}><input style={field} type="number" min={0} aria-label={`Единиц аренды ${location.name || 'локации'}`} disabled={!ref} value={ref?.quantity ?? 1} onChange={e => patchDay(day.id, { locationRentals: (day.locationRentals ?? []).map(row => row.locationId === location.id ? { ...row, quantity: amount(e.target.value) } : row) })} /></td>
          <td style={td}>{money(location.rate)}</td><td style={td}>{ref ? money(ref.quantity * location.rate) : '—'}</td></tr>;
      })}</tbody></table></div>{!data.locations?.length && <p>Добавьте арендуемые площадки в КПП → «Локации и аренда».</p>}
      {missing.length > 0 && <p style={{ color: '#ffdf9b' }}>Из каталога удалено назначенных локаций: {missing.length}. Они не входят в расчёт. <button className="outline-button" onClick={() => patchDay(day.id, { locationRentals: (day.locationRentals ?? []).filter(ref => (data.locations ?? []).some(location => location.id === ref.locationId)) })}>Убрать отсутствующие</button></p>}
      <p style={{ opacity: .75, fontSize: 12 }}>Аренда смены: {money(chosen.reduce((sum, location) => sum + location.quantity * location.rate, 0))}. Одна единица по умолчанию равна одной смене аренды. Текстовые поля локации и адреса не добавляют расходы автоматически.</p>
    </div>;
  };

  const sceneRows = (day: ShootDay, editable: boolean) => <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', minWidth: editable ? 700 : 450 }}>
    <thead><tr>{['№ / сцена', 'Начало', 'Конец', 'Примечания', ...(editable ? ['Порядок / день'] : [])].map(title => <th style={th} key={title}>{title}</th>)}</tr></thead>
    <tbody>{day.scenes.map((ref, index) => {
      const scene = scenes.find(s => s.blockId === ref.blockId); const status = sceneStatus(ref, scenes);
      const patch = (values: Partial<typeof ref>) => patchDay(day.id, { scenes: day.scenes.map(r => r.blockId === ref.blockId ? { ...r, ...values } : r) });
      return <tr key={ref.blockId}><td style={{ ...td, minWidth: 220, width: '35%' }}><b>{scene?.number ?? '—'}. {scene?.title ?? ref.sourceTitle}</b>
        {status !== 'current' && <div style={{ color: status === 'deleted' ? '#ffaaa2' : '#ffdf9b', fontSize: 12, marginTop: 6 }}>{status === 'deleted' ? 'Удалена из сценария' : 'Сценарий изменён'}
          {status === 'changed' && editable && <button className="outline-button" style={{ marginTop: 6, padding: '4px 8px' }} onClick={() => patch({ sourceTitle: scene!.title, sourceSignature: scene!.signature })}>Учесть изменения</button>}</div>}
      </td><td style={td}>{editable ? <input aria-label={`Начало сцены ${scene?.number ?? index + 1}`} style={field} type="time" value={ref.start} onChange={e => patch({ start: e.target.value })} /> : ref.start || '—'}</td>
        <td style={td}>{editable ? <input aria-label={`Конец сцены ${scene?.number ?? index + 1}`} style={field} type="time" value={ref.end} onChange={e => patch({ end: e.target.value })} /> : ref.end || '—'}</td>
        <td style={td}>{editable ? <textarea aria-label={`Примечания сцены ${scene?.number ?? index + 1}`} style={field} rows={2} value={ref.notes} onChange={e => patch({ notes: e.target.value })} /> : ref.notes || '—'}</td>
        {editable && <td style={{ ...td, minWidth: 150 }}><div style={flex}><button className="outline-button" title="Выше" disabled={index === 0} onClick={() => shiftScene(day, index, -1)}>↑</button><button className="outline-button" title="Ниже" disabled={index === day.scenes.length - 1} onClick={() => shiftScene(day, index, 1)}>↓</button></div>
          <select aria-label="Перенести сцену на день" style={{ ...field, marginTop: 7 }} value={day.id} onChange={e => moveScene(day, ref.blockId, e.target.value)}>{data.days.map((d, i) => <option key={d.id} value={d.id}>День {i + 1} · {d.date || 'без даты'}</option>)}</select>
          <button className="outline-button" style={{ marginTop: 6 }} onClick={() => patchDay(day.id, { scenes: day.scenes.filter(r => r.blockId !== ref.blockId) })}>Убрать из плана</button></td>}
      </tr>;
    })}</tbody></table>{!day.scenes.length && <p>Сцен на этот день пока нет. Перенесите их из другого дня или обновите план из сценария.</p>}</div>;

  return <div className="production-panel" style={{ padding: '0 24px 32px', width: '100%', flex: '1 1 0', minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain' }}>
    <div style={{ ...flex, justifyContent: 'space-between', marginBottom: 18 }}><div><h2 style={{ margin: '0 0 8px' }}>{mode === 'schedule' ? 'Календарно-постановочный план' : 'Вызывные листы'}</h2><p style={{ margin: 0, opacity: .8 }}>{mode === 'schedule' ? 'Порядок съёмок, смены и стоимость. Связь со сценами сохраняется при перестановках в сценарии.' : 'Состав и вызовы группы для выбранной смены. Сцены и участники берутся из КПП.'}</p></div>
      <div style={flex}><button className="gold-button" onClick={synchronize}>Обновить из сценария</button><button className="outline-button" disabled={!data.days.length} onClick={exportDocument}>DOCX</button><button className="outline-button" disabled={!data.days.length} onClick={print}>Печать / PDF</button></div></div>
    {message && <div role="status" style={{ ...card, padding: 12 }}>{message}<button style={{ float: 'right' }} className="icon-button" aria-label="Закрыть сообщение" onClick={() => setMessage('')}>×</button></div>}
    {(unplanned.length > 0 || anomalies.length > 0) && <p style={{ color: '#ffdf9b' }}>Не назначено сцен: {unplanned.length}. Изменено или удалено: {anomalies.length}. Обновление добавит новые сцены в последний день; изменённые сцены требуют просмотра.</p>}
    {mode === 'schedule' && <div style={{ ...flex, marginBottom: 18 }}>{([['days', 'Съёмочные дни'], ['roster', 'Актёры и роли'], ['crew', 'Съёмочная группа'], ['equipment', 'Оборудование'], ['locations', 'Локации и аренда']] as const).map(([value, title]) => <button key={value} className={section === value ? 'gold-button' : 'outline-button'} onClick={() => setSection(value)}>{title}</button>)}<span style={{ marginLeft: 'auto' }}>Плановая стоимость: <b>{money(productionCost(project))}</b></span></div>}

    {mode === 'schedule' && section === 'days' && <><div style={{ ...flex, marginBottom: 16 }}><button className="outline-button" onClick={() => { const day = createShootDay(); update({ ...data, days: [...data.days, day] }); setSelectedId(day.id); }}>＋ Съёмочный день</button><span style={{ opacity: .75 }}>{data.days.length} дней · {data.days.reduce((sum, day) => sum + day.scenes.length, 0)} сцен в плане</span></div>
      {data.days.map((day, index) => <section key={day.id} style={card}><div style={{ ...flex, justifyContent: 'space-between' }}><h3 style={{ margin: 0 }}>День {index + 1}</h3><div style={flex}><button className="outline-button" disabled={index === 0} onClick={() => shiftDay(day.id, -1)}>↑</button><button className="outline-button" disabled={index === data.days.length - 1} onClick={() => shiftDay(day.id, 1)}>↓</button><button className="outline-button" disabled={day.scenes.length > 0} title="Сначала перенесите или уберите сцены" onClick={() => update({ ...data, days: data.days.filter(d => d.id !== day.id) })}>Удалить день</button></div></div>
        <div style={grid}><label style={label}>Дата<input style={field} type="date" value={day.date} onChange={e => patchDay(day.id, { date: e.target.value })} /></label><label style={label}>Начало смены<input style={field} type="time" value={day.start} onChange={e => patchDay(day.id, { start: e.target.value })} /></label><label style={label}>Конец смены<input style={field} type="time" value={day.end} onChange={e => patchDay(day.id, { end: e.target.value })} /></label><label style={label}>Локация<input style={field} value={day.location} onChange={e => patchDay(day.id, { location: e.target.value })} /></label><label style={label}>Адрес<input style={field} value={day.address} onChange={e => patchDay(day.id, { address: e.target.value })} /></label></div>
        <label style={label}>Примечания к смене<textarea style={field} rows={2} value={day.notes} onChange={e => patchDay(day.id, { notes: e.target.value })} /></label>
        {sceneRows(day, true)}{equipmentSelector(day)}{locationSelector(day)}<p style={{ textAlign: 'right', marginBottom: 0 }}>Стоимость смены: <b>{money(dayCost(day, data, scenes).total)}</b></p>
      </section>)}{!data.days.length && <section style={card}><h3>План ещё не создан</h3><p>Нажмите «Обновить из сценария», чтобы назначить сцены на первый день. Затем добавьте смены и распределите сцены.</p></section>}
      <p style={{ opacity: .7 }}>Ставки указаны в рублях за смену. В бюджет включены актёры сцен дня, вся группа, выбранное оборудование и аренда локаций. Налоги, переработки и другие расходы добавляются отдельно.</p></>}

    {mode === 'schedule' && section === 'roster' && <section style={card}><div style={{ ...flex, justifyContent: 'space-between' }}><h3>Актёры и роли</h3><button className="outline-button" onClick={() => update({ ...data, roster: [...data.roster, { id: uid(), character: '', actor: '', contact: '', call: '', rate: 0 }] })}>＋ Актёр</button></div>
      <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', minWidth: 720 }}><thead><tr>{['Персонаж', 'Актёр', 'Контакт', 'Обычный вызов', '₽ / смена', ''].map((title, index) => <th key={index} style={th}>{title}</th>)}</tr></thead><tbody>{data.roster.map(member => <tr key={member.id}>
        <td style={td}><input aria-label="Персонаж актёра" style={field} value={member.character} onChange={e => patchCast(member.id, { character: e.target.value })} /></td><td style={td}><input aria-label="Имя актёра" style={field} value={member.actor} onChange={e => patchCast(member.id, { actor: e.target.value })} /></td><td style={td}><input aria-label="Контакт актёра" style={field} value={member.contact} onChange={e => patchCast(member.id, { contact: e.target.value })} /></td><td style={td}><input aria-label="Обычное время вызова актёра" style={field} type="time" value={member.call} onChange={e => patchCast(member.id, { call: e.target.value })} /></td><td style={td}><input aria-label="Ставка актёра" style={field} type="number" min={0} value={member.rate} onChange={e => patchCast(member.id, { rate: amount(e.target.value) })} /></td><td style={td}><button className="outline-button" onClick={() => update({ ...data, roster: data.roster.filter(item => item.id !== member.id) })}>Удалить</button></td>
      </tr>)}</tbody></table></div>{!data.roster.length && <p>Обновите из сценария, чтобы добавить персонажей, или создайте запись вручную.</p>}<p style={{ opacity: .75 }}>Имя персонажа связывает актёра с репликами сценария; регистр и уточнения в скобках не влияют на связь.</p></section>}

    {mode === 'schedule' && section === 'crew' && <section style={card}><div style={{ ...flex, justifyContent: 'space-between' }}><h3>Съёмочная группа</h3><button className="outline-button" onClick={() => update({ ...data, crew: [...data.crew, { id: uid(), role: '', name: '', contact: '', call: '', rate: 0 }] })}>＋ Участник</button></div><div style={{ overflowX: 'auto' }}><table style={{ width: '100%', minWidth: 720 }}><thead><tr>{['Должность', 'Имя', 'Контакт', 'Обычный вызов', '₽ / смена', ''].map((title, index) => <th style={th} key={index}>{title}</th>)}</tr></thead><tbody>{data.crew.map(member => <tr key={member.id}><td style={td}><input style={field} aria-label="Должность" value={member.role} onChange={e => patchCrew(member.id, { role: e.target.value })} /></td><td style={td}><input style={field} aria-label="Имя участника группы" value={member.name} onChange={e => patchCrew(member.id, { name: e.target.value })} /></td><td style={td}><input style={field} aria-label="Контакт участника группы" value={member.contact} onChange={e => patchCrew(member.id, { contact: e.target.value })} /></td><td style={td}><input style={field} aria-label="Обычный вызов участника группы" type="time" value={member.call} onChange={e => patchCrew(member.id, { call: e.target.value })} /></td><td style={td}><input style={field} aria-label="Ставка участника группы" type="number" min={0} value={member.rate} onChange={e => patchCrew(member.id, { rate: amount(e.target.value) })} /></td><td style={td}><button className="outline-button" onClick={() => update({ ...data, crew: data.crew.filter(item => item.id !== member.id) })}>Удалить</button></td></tr>)}</tbody></table></div><p style={{ opacity: .75 }}>Группа включается во все смены; время вызова можно отдельно изменить в вызывном листе.</p></section>}

    {mode === 'schedule' && section === 'equipment' && <section style={card}><div style={{ ...flex, justifyContent: 'space-between' }}><h3>Каталог оборудования</h3><button className="outline-button" onClick={() => update({ ...data, equipment: [...data.equipment, { id: uid(), name: '', quantity: 1, rate: 0 }] })}>＋ Позиция</button></div><div style={{ overflowX: 'auto' }}><table style={{ width: '100%', minWidth: 540 }}><thead><tr>{['Наименование', 'Количество по умолчанию', '₽ / единицу / смену', 'При этом количестве', ''].map((title, index) => <th key={index} style={th}>{title}</th>)}</tr></thead><tbody>{data.equipment.map(item => <tr key={item.id}><td style={td}><input style={field} aria-label="Название оборудования" value={item.name} onChange={e => patchEquipment(item.id, { name: e.target.value })} /></td><td style={td}><input style={field} aria-label="Количество оборудования по умолчанию" type="number" min={0} value={item.quantity} onChange={e => patchEquipment(item.id, { quantity: amount(e.target.value) })} /></td><td style={td}><input style={field} aria-label="Ставка оборудования" type="number" min={0} value={item.rate} onChange={e => patchEquipment(item.id, { rate: amount(e.target.value) })} /></td><td style={td}>{money(item.rate * item.quantity)}</td><td style={td}><button className="outline-button" onClick={() => deleteEquipment(item.id)}>Удалить</button></td></tr>)}</tbody></table></div><p style={{ opacity: .75 }}>Каталог задаёт наименования и ставки. Выбор оборудования и количество на каждый день редактируются в съёмочных днях и вызывных листах. Новые позиции не добавляются на смены автоматически.</p></section>}

    {mode === 'schedule' && section === 'locations' && <section style={card}><div style={{ ...flex, justifyContent: 'space-between' }}><h3>Локации и аренда</h3><button className="outline-button" onClick={() => update({ ...data, locations: [...(data.locations ?? []), { id: uid(), name: '', address: '', rate: 0 }] })}>＋ Локация</button></div>
      <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', minWidth: 560 }}><thead><tr>{['Наименование', 'Адрес', '₽ / смену / единицу аренды', ''].map((title, index) => <th key={index} style={th}>{title}</th>)}</tr></thead><tbody>{(data.locations ?? []).map(location => <tr key={location.id}>
        <td style={td}><input style={field} aria-label="Название арендуемой локации" value={location.name} onChange={e => patchLocation(location.id, { name: e.target.value })} /></td><td style={td}><input style={field} aria-label="Адрес арендуемой локации" value={location.address} onChange={e => patchLocation(location.id, { address: e.target.value })} /></td>
        <td style={td}><input style={field} type="number" min={0} aria-label="Ставка аренды локации" value={location.rate} onChange={e => patchLocation(location.id, { rate: amount(e.target.value) })} /></td><td style={td}><button className="outline-button" onClick={() => deleteLocation(location.id)}>Удалить</button></td>
      </tr>)}</tbody></table></div><p style={{ opacity: .75 }}>Выберите площадку и количество единиц аренды в нужном съёмочном дне или вызывном листе. Стоимость рассчитывается как ставка × единицы аренды. Бесплатные площадки могут иметь нулевую ставку.</p>
    </section>}

    {mode === 'calls' && <><div style={{ ...flex, marginBottom: 18 }}><label style={{ ...label, minWidth: 280 }}>Съёмочный день<select style={field} value={selected?.id ?? ''} onChange={e => setSelectedId(e.target.value)}>{data.days.map((day, index) => <option key={day.id} value={day.id}>День {index + 1} · {day.date || 'Дата не назначена'}</option>)}</select></label></div>
      {!selected ? <section style={card}><h3>Создайте план съёмок</h3><p>Добавьте дни в КПП или нажмите «Обновить из сценария».</p></section> : <>
        <section style={card}><h3>{project.title} · День {data.days.indexOf(selected) + 1}</h3><div style={grid}><label style={label}>Дата<input style={field} type="date" value={selected.date} onChange={e => patchDay(selected.id, { date: e.target.value })} /></label><label style={label}>Начало<input style={field} type="time" value={selected.start} onChange={e => patchDay(selected.id, { start: e.target.value })} /></label><label style={label}>Конец<input style={field} type="time" value={selected.end} onChange={e => patchDay(selected.id, { end: e.target.value })} /></label><label style={label}>Локация<input style={field} value={selected.location} onChange={e => patchDay(selected.id, { location: e.target.value })} /></label><label style={label}>Адрес<input style={field} value={selected.address} onChange={e => patchDay(selected.id, { address: e.target.value })} /></label></div>
          <label style={label}>Примечания к смене<textarea style={field} rows={2} value={selected.notes} onChange={e => patchDay(selected.id, { notes: e.target.value })} /></label><h3>Сцены смены</h3>{sceneRows(selected, false)}</section>
        <section style={card}><h3>Актёры</h3>{missingCast.length > 0 && <p style={{ color: '#ffdf9b' }}>В сценарии есть персонажи без записи в составе: {missingCast.join(', ')}. Нажмите «Обновить из сценария».</p>}<div style={{ overflowX: 'auto' }}><table style={{ width: '100%', minWidth: 520 }}><thead><tr>{['Персонаж', 'Актёр', 'Вызов в этот день', 'Контакт'].map(title => <th style={th} key={title}>{title}</th>)}</tr></thead><tbody>{cast.map(member => <tr key={member.id}><td style={td}>{member.character}</td><td style={td}><input style={field} aria-label={`Актёр ${member.character}`} value={member.actor} placeholder="Не назначен" onChange={e => patchCast(member.id, { actor: e.target.value })} /></td><td style={td}><input style={field} type="time" aria-label={`Вызов ${member.character}`} value={selected.callOverrides[member.id] ?? (member.call || selected.start)} onChange={e => setCall(selected, member.id, e.target.value)} /><button className="outline-button" style={{ padding: '3px 8px', marginTop: 4 }} disabled={selected.callOverrides[member.id] === undefined} onClick={() => setCall(selected, member.id, '')}>Обычное время</button></td><td style={td}><input style={field} aria-label={`Контакт ${member.character}`} value={member.contact} onChange={e => patchCast(member.id, { contact: e.target.value })} /></td></tr>)}</tbody></table></div>{!cast.length && <p>Актёры появляются из блоков «Имя персонажа» и «Участники сцены» назначенных сцен.</p>}</section>
        <section style={card}><h3>Съёмочная группа</h3><div style={{ overflowX: 'auto' }}><table style={{ width: '100%', minWidth: 500 }}><thead><tr>{['Должность', 'Имя', 'Вызов в этот день', 'Контакт'].map(title => <th key={title} style={th}>{title}</th>)}</tr></thead><tbody>{data.crew.map(member => <tr key={member.id}><td style={td}>{member.role}</td><td style={td}>{member.name}</td><td style={td}><input style={field} type="time" aria-label={`Вызов ${member.name || member.role}`} value={selected.callOverrides[member.id] ?? (member.call || selected.start)} onChange={e => setCall(selected, member.id, e.target.value)} /><button className="outline-button" style={{ padding: '3px 8px', marginTop: 4 }} disabled={selected.callOverrides[member.id] === undefined} onClick={() => setCall(selected, member.id, '')}>Обычное время</button></td><td style={td}>{member.contact}</td></tr>)}</tbody></table></div>{!data.crew.length && <p>Добавьте группу в разделе КПП → «Съёмочная группа».</p>}</section>
        <section style={card}>{equipmentSelector(selected)}{locationSelector(selected)}<label style={label}>Указания для группы<textarea style={field} rows={4} placeholder="Парковка, доступ на площадку, костюм, питание, погодные условия…" value={selected.callNotes} onChange={e => patchDay(selected.id, { callNotes: e.target.value })} /></label></section>
      </>}
    </>}
  </div>;
}
export default ProductionPanel;
