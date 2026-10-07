import { useEffect, useRef, useState } from 'react';
import { getScenes, type Project } from './domain';
import { MAX_STORYBOARD_SIZE, MAX_STORYBOARD_TOTAL, createDirectorShot, formatDirectorDuration, generateDirector, getDirector, getDirectorCell, getDirectorStatistics, getShotSourceStatus, groupDirectorShots, insertDirectorShotAfter, removeDirectorShot, reorderDirectorShot, sourceActions, type DirectorData, type DirectorShot, type StoryboardImage } from './director';
import './director.css';

export interface DirectorPanelProps { project: Project; onChange: (next: Project) => void; onSchedule?: () => void }
const bytes = (size: number) => `${(size / 1024 / 1024).toFixed(2)} МиБ`;
const sourceLabels = { manual: 'Ручной кадр', current: 'Связан с текстом', changed: 'Исходник изменён', deleted: 'Исходник удалён' };
const uuid = () => crypto.randomUUID();
function escapeHTML(value: string) { return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]!)); }
function loadImage(data: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = () => reject(new Error('Не удалось прочитать изображение раскадровки.')); image.src = data; });
}
function readImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error(`Не удалось прочитать ${file.name}.`)); reader.readAsDataURL(file); });
}
function filename(title: string) { return title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'Сценарий'; }

export async function exportDirectorDocx(project: Project): Promise<void> {
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, PageOrientation, AlignmentType, Header, PageNumber, ImageRun, HeadingLevel } = await import('docx');
  const director = getDirector(project); const statistics = getDirectorStatistics(project);
  const headings = ['Кадр', 'Описание', 'План / крупность', 'Камера', 'Движение', 'Звук', 'Сек.', 'Раскадровка', ...director.columns.map(column => column.name)];
  const children: (InstanceType<typeof Paragraph> | InstanceType<typeof Table>)[] = [
    new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: project.title, font: 'Arial', size: 32 })] }),
    new Paragraph({ children: [new TextRun({ text: `Режиссёрский сценарий · ${statistics.shots} кадров · указанный хронометраж ${formatDirectorDuration(statistics.duration)}`, size: 20 })], spacing: { after: 200 } }),
  ];
  const textCell = (text: string, header = false) => new TableCell({ children: text.split('\n').map(line => new Paragraph({ children: [new TextRun({ text: line, font: 'Arial', size: header ? 17 : 16, bold: header })], spacing: { after: 70 } })), shading: header ? { fill: 'DDE7EB' } : undefined });
  let frame = 0;
  for (const group of groupDirectorShots(project).filter(item => item.shots.length)) {
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: `${group.number ? `${group.number}. ` : ''}${group.title}`, font: 'Arial', size: 23 })], spacing: { before: 240, after: 140 } }));
    const rows = [new TableRow({ tableHeader: true, children: headings.map(heading => textCell(heading, true)) })];
    for (const shot of group.shots) {
      frame++;
      const imageParagraphs: InstanceType<typeof Paragraph>[] = [];
      for (const image of shot.storyboards) {
        try {
          const decoded = await loadImage(image.data);
          let data = image.data; let type: 'jpg' | 'png' | 'gif' = image.mimeType === 'image/jpeg' ? 'jpg' : image.mimeType === 'image/gif' ? 'gif' : 'png';
          if (image.mimeType === 'image/webp') {
            const canvas = document.createElement('canvas'); canvas.width = decoded.naturalWidth; canvas.height = decoded.naturalHeight;
            const context = canvas.getContext('2d'); if (!context) throw new Error('Не удалось подготовить WebP к экспорту.');
            context.drawImage(decoded, 0, 0); data = canvas.toDataURL('image/png'); type = 'png';
          }
          const ratio = Math.min(125 / decoded.naturalWidth, 95 / decoded.naturalHeight, 1);
          imageParagraphs.push(new Paragraph({ children: [new ImageRun({ type, data, transformation: { width: Math.max(1, Math.round(decoded.naturalWidth * ratio)), height: Math.max(1, Math.round(decoded.naturalHeight * ratio)) }, altText: { name: image.name, description: image.name, title: image.name } })], spacing: { after: 80 } }));
          imageParagraphs.push(new Paragraph({ children: [new TextRun({ text: image.name, size: 14 })] }));
        } catch (error) { throw new Error(`Кадр ${frame}, «${image.name}»: ${error instanceof Error ? error.message : String(error)}`); }
      }
      const imageCell = new TableCell({ children: imageParagraphs.length ? imageParagraphs : [new Paragraph('—')] });
      const state = getShotSourceStatus(project, shot);
      rows.push(new TableRow({ children: [textCell(`${frame}\n${sourceLabels[state]}`), textCell(shot.description), textCell(shot.framing), textCell(shot.camera), textCell(shot.movement), textCell(shot.sound), textCell(shot.duration ? String(shot.duration) : '—'), imageCell, ...director.columns.map(column => textCell(getDirectorCell(project, shot, column)))] }));
    }
    children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows }));
  }
  const output = new Document({ creator: 'KinoKIT', title: `${project.title} — режиссёрский сценарий`, sections: [{ properties: { page: { size: { orientation: PageOrientation.LANDSCAPE, width: 16838, height: 11906 }, margin: { top: 567, right: 567, bottom: 567, left: 567 } } }, headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ children: [PageNumber.CURRENT], size: 16 })] })] }) }, children }] });
  const blob = await Packer.toBlob(output); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `${filename(project.title)} — режиссёрский сценарий.docx`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function printDirector(project: Project): Promise<void> {
  const popup = window.open('', '_blank'); if (!popup) throw new Error('Разрешите всплывающее окно для печати режиссёрского сценария.');
  const director = getDirector(project); const statistics = getDirectorStatistics(project); let frame = 0;
  const headings = ['Кадр', 'Описание', 'План / крупность', 'Камера', 'Движение', 'Звук', 'Сек.', 'Раскадровка', ...director.columns.map(column => column.name)];
  const tables = groupDirectorShots(project).filter(group => group.shots.length).map(group => `<section><h2>${escapeHTML(`${group.number ? `${group.number}. ` : ''}${group.title}`)}</h2><table><thead><tr>${headings.map(heading => `<th>${escapeHTML(heading)}</th>`).join('')}</tr></thead><tbody>${group.shots.map(shot => {
    const cells = [String(++frame), shot.description, shot.framing, shot.camera, shot.movement, shot.sound, shot.duration ? String(shot.duration) : '—'];
    return `<tr>${cells.map(cell => `<td>${escapeHTML(cell)}</td>`).join('')}<td class="storyboard-cell">${shot.storyboards.map(image => `<figure><img src="${escapeHTML(image.data)}" alt="${escapeHTML(image.name)}"/><figcaption>${escapeHTML(image.name)}</figcaption></figure>`).join('')}</td>${director.columns.map(column => `<td>${escapeHTML(getDirectorCell(project, shot, column))}</td>`).join('')}</tr>`;
  }).join('')}</tbody></table></section>`).join('');
  popup.document.write(`<!doctype html><html lang="ru"><head><meta charset="UTF-8"/><title>${escapeHTML(project.title)} — режиссёрский сценарий</title><style>@page{size:A4 landscape;margin:10mm;@top-right{content:counter(page);font:8pt Arial}}*{box-sizing:border-box}body{margin:15px;color:#222;font:10px/1.45 Arial,sans-serif}h1{font-size:23px;margin-bottom:8px}h2{font-size:14px;margin:25px 0 10px;break-after:avoid}table{width:100%;border-collapse:collapse;table-layout:fixed}thead{display:table-header-group}tr{break-inside:avoid}th,td{border:1px solid #87949e;padding:7px;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere}th{background:#e2ecef;text-align:left;font-size:9px}th:first-child{width:5%}th:nth-child(2){width:22%}th:nth-child(7){width:5%}.storyboard-cell{width:16%}figure{margin:0 0 7px}img{display:block;width:100%;height:auto;max-height:160px;object-fit:contain}figcaption{font-size:8px;margin-top:3px}p{color:#4c5866}.print-hint{background:#edf3f5;padding:12px;border-radius:8px;font-size:12px}@media print{body{margin:0}.print-hint{display:none}h1{font-size:18px}td,th{padding:5px;font-size:8px}}</style></head><body><div class="print-hint">В диалоге печати выберите «Сохранить как PDF». Формат: A4, альбомная ориентация.</div><h1>${escapeHTML(project.title)}</h1><p>Режиссёрский сценарий · ${statistics.shots} кадров · указанный хронометраж ${formatDirectorDuration(statistics.duration)}</p>${tables}</body></html>`);
  popup.document.close();
  try {
    await Promise.all(Array.from(popup.document.images).map(image => image.complete ? image.naturalWidth ? Promise.resolve() : Promise.reject(new Error(`Не удалось прочитать «${image.alt}».`)) : new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error(`Не удалось прочитать «${image.alt}».`)); })));
    popup.focus(); popup.print();
  } catch (error) { popup.close(); throw error; }
}

export default function DirectorPanel({ project, onChange, onSchedule }: DirectorPanelProps) {
  const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<StoryboardImage | null>(null);
  const [newColumn, setNewColumn] = useState(''); const [columnsOpen, setColumnsOpen] = useState(false);
  const [targetScene, setTargetScene] = useState(project.blocks.find(block => block.type === 'scene')?.id ?? '');
  const latest = useRef(project); latest.current = project; const input = useRef<HTMLInputElement>(null); const uploadTarget = useRef<string | null>(null);
  const descriptions = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const pendingFocus = useRef<string | null>(null);
  useEffect(() => {
    if (!pendingFocus.current) return;
    const target = descriptions.current[pendingFocus.current];
    if (target) { target.focus(); target.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' }); pendingFocus.current = null; }
  }, [project.director]);
  const director = getDirector(project); const scenes = getScenes(project.blocks); const groups = groupDirectorShots(project); const statistics = getDirectorStatistics(project);
  const sources = new Map(sourceActions(project).map(source => [source.blockId, source]));
  const update = (fn: (data: DirectorData) => DirectorData) => onChange({ ...project, director: fn(getDirector(project)) });
  const patch = (shotId: string, values: Partial<DirectorShot>) => update(data => ({ ...data, shots: data.shots.map(shot => shot.id === shotId ? { ...shot, ...values } : shot) }));
  const generate = () => { const before = director.shots.length; const next = generateDirector(project); onChange(next); setNotice(`Добавлено кадров: ${(next.director?.shots.length ?? 0) - before}. Ваши описания и ручные правки сохранены.`); };
  const addManual = () => { const sceneId = scenes.some(scene => scene.id === targetScene) ? targetScene : null; const shot = createDirectorShot(sceneId); pendingFocus.current = shot.id; update(data => ({ ...data, shots: [...data.shots, shot] })); setNotice('Добавлен ручной кадр.'); };
  const addAfter = (shot: DirectorShot) => { const next = createDirectorShot(shot.sceneId); pendingFocus.current = next.id; onChange(insertDirectorShotAfter(project, shot.id, next)); setNotice('Ручной кадр добавлен сразу после выбранного, в той же сцене.'); };
  const exportFile = async (kind: 'docx' | 'pdf') => { setBusy(true); setNotice(''); try { if (kind === 'docx') await exportDirectorDocx(project); else await printDirector(project); } catch (error) { setNotice(error instanceof Error ? error.message : String(error)); } finally { setBusy(false); } };
  const acceptImages = async (files: FileList | null) => {
    const targetId = uploadTarget.current; if (!files?.length || !targetId) return;
    setBusy(true); const images: StoryboardImage[] = []; const errors: string[] = [];
    let total = getDirector(latest.current).shots.reduce((sum, shot) => sum + shot.storyboards.reduce((count, image) => count + image.size, 0), 0);
    for (const file of Array.from(files)) {
      if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) { errors.push(`${file.name}: поддерживаются PNG, JPG, GIF и WebP.`); continue; }
      if (file.size > MAX_STORYBOARD_SIZE) { errors.push(`${file.name}: максимум ${bytes(MAX_STORYBOARD_SIZE)} на изображение.`); continue; }
      if (total + file.size > MAX_STORYBOARD_TOTAL) { errors.push(`${file.name}: общий лимит раскадровки ${bytes(MAX_STORYBOARD_TOTAL)}.`); continue; }
      try { const data = await readImage(file); await loadImage(data); images.push({ id: uuid(), name: file.name, mimeType: file.type, data, size: file.size }); total += file.size; }
      catch (error) { errors.push(`${file.name}: ${error instanceof Error ? error.message : String(error)}`); }
    }
    const current = latest.current; const data = getDirector(current); const exists = data.shots.some(shot => shot.id === targetId);
    const actualSize = data.shots.reduce((sum, shot) => sum + shot.storyboards.reduce((count, image) => count + image.size, 0), 0) + images.reduce((sum, image) => sum + image.size, 0);
    if (images.length && exists && actualSize <= MAX_STORYBOARD_TOTAL) onChange({ ...current, director: { ...data, shots: data.shots.map(shot => shot.id === targetId ? { ...shot, storyboards: [...shot.storyboards, ...images] } : shot) } });
    else if (images.length) errors.push(exists ? 'Общий лимит изображений превышен.' : 'Кадр был удалён во время загрузки.');
    setNotice(errors.length ? errors.join(' ') : `Добавлено изображений: ${images.length}.`); setBusy(false);
  };
  const sourceInfo = (shot: DirectorShot) => {
    const source = shot.sourceBlockId ? sources.get(shot.sourceBlockId) : undefined;
    const status = !shot.sourceBlockId ? 'manual' : !source ? 'deleted' : source.text !== shot.sourceText || source.sceneId !== shot.sceneId ? 'changed' : 'current';
    return <><span className={`shot-source-state ${status}`}>{sourceLabels[status]}</span>{shot.sourceBlockId && <details className="shot-source-details"><summary>Исходный абзац</summary><p>{shot.sourceText || 'Пустой абзац'}</p>{status === 'changed' && source && <><b>Текущий текст</b><p>{source.text || 'Пустой абзац'}</p><button onClick={() => patch(shot.id, { sourceText: source.text, sceneId: source.sceneId })}>Обновить отметку</button><button onClick={() => patch(shot.id, { sourceText: source.text, sceneId: source.sceneId, description: source.text })}>Взять текст в описание</button></>}{status === 'deleted' && <small>Кадр сохранён. Исходный блок больше не является описанием действия или был удалён.</small>}</details>}</>;
  };
  let frame = 0;
  return <div className="director-panel">
    <div className="director-summary"><div><h2>От текста — к кадру</h2><p>Один абзац действия становится одним кадром. Описания кадров живут отдельно от сценарного текста.</p></div><button className="director-primary" onClick={generate}>↻ Сформировать из сценария</button></div>
    <div className="director-statbar"><span><b>{statistics.shots}</b> кадров</span><span><b>{formatDirectorDuration(statistics.duration)}</b> указанный хронометраж</span><span>{statistics.timedShots} с длительностью</span><span>{statistics.storyboardImages} изображений</span>{statistics.changedShots > 0 && <span className="director-warning">{statistics.changedShots} изменённых исходников</span>}{statistics.deletedSources > 0 && <span className="director-warning">{statistics.deletedSources} удалённых исходников</span>}</div>
    {notice && <div className="director-notice" role="status"><span>{notice}</span><button aria-label="Закрыть уведомление" onClick={() => setNotice('')}>×</button></div>}
    <div className="director-actions"><div className="director-add"><select aria-label="Сцена для нового кадра" value={targetScene} onChange={event => setTargetScene(event.target.value)}><option value="">Вне сцены</option>{scenes.map(scene => <option key={scene.id} value={scene.id}>{scene.number}. {scene.title}</option>)}</select><button className="director-secondary" onClick={addManual}>＋ Ручной кадр</button></div><div>{onSchedule && <button className="director-secondary" onClick={onSchedule}>КПП →</button>}<button className="director-secondary" onClick={() => setColumnsOpen(value => !value)}>▥ Колонки</button><button className="director-secondary" disabled={busy || !director.shots.length} onClick={() => void exportFile('docx')}>DOCX</button><button className="director-secondary" disabled={busy || !director.shots.length} onClick={() => void exportFile('pdf')}>Печать / PDF</button></div></div>
    {columnsOpen && <section className="director-columns">
      <h3>Дополнительные колонки</h3>
      <p>Свободные колонки хранят ваши значения. «Реплики» автоматически показывают имена персонажей, ремарки и диалоги из сценария; редактируйте их в редакторе сценария.</p>
      <button className="director-secondary" disabled={director.columns.some(column => column.kind === 'dialogue')} onClick={() => update(data => ({ ...data, columns: [...data.columns, { id: uuid(), name: 'РЕПЛИКИ', kind: 'dialogue' }] }))}>＋ Реплики из сценария</button>
      {director.columns.map(column => <div className="director-column-row" key={column.id}>
        <input aria-label="Название колонки" value={column.name} onChange={event => update(data => ({ ...data, columns: data.columns.map(item => item.id === column.id ? { ...item, name: event.target.value } : item) }))}/>
        <select aria-label={`Тип колонки ${column.name}`} value={column.kind ?? 'custom'} onChange={event => update(data => ({ ...data, columns: data.columns.map(item => item.id === column.id ? { ...item, kind: event.target.value === 'dialogue' ? 'dialogue' : undefined } : item) }))}><option value="custom">Свободная</option><option value="dialogue">Реплики</option></select>
        <button onClick={() => { if (window.confirm(`Удалить колонку «${column.name}» и её значения?`)) update(data => ({ ...data, columns: data.columns.filter(item => item.id !== column.id), shots: data.shots.map(shot => ({ ...shot, cells: Object.fromEntries(Object.entries(shot.cells).filter(([key]) => key !== column.id)) })) })); }}>Удалить</button>
      </div>)}
      <div className="director-column-row"><input aria-label="Новая колонка" placeholder="Название новой колонки" value={newColumn} onChange={event => setNewColumn(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && newColumn.trim()) { update(data => ({ ...data, columns: [...data.columns, { id: uuid(), name: newColumn.trim() }] })); setNewColumn(''); } }}/><button disabled={!newColumn.trim()} onClick={() => { update(data => ({ ...data, columns: [...data.columns, { id: uuid(), name: newColumn.trim() }] })); setNewColumn(''); }}>Добавить</button></div>
      <p>Для исходного кадра реплики берутся после его абзаца действия до следующего действия или сцены. Ручной кадр показывает реплики всей сцены. Текст обновляется автоматически и одинаково выводится в DOCX и PDF.</p>
    </section>}
    {director.ignoredSourceBlockIds.length > 0 && <div className="director-ignored"><span>{director.ignoredSourceBlockIds.length} удалённых вручную исходных кадров исключены из повторного формирования.</span><button onClick={() => { const next = { ...project, director: { ...director, ignoredSourceBlockIds: [] } }; onChange(generateDirector(next)); setNotice('Исключённые кадры снова включены в формирование.'); }}>Вернуть в формирование</button></div>}
    {!director.shots.length ? <div className="director-empty"><span>▣</span><h3>Начните режиссёрскую разработку</h3><p>Сформируйте кадры из описаний действия или добавьте первый кадр вручную. Сценарий останется самостоятельным текстом.</p></div> : groups.filter(group => group.shots.length).map(group => <section className="director-scene" key={group.sceneId ?? 'no-scene'}><header><span>{group.number ? String(group.number).padStart(2, '0') : '—'}</span><h3>{group.title}</h3><small>{group.shots.length} кадров · {formatDirectorDuration(group.shots.reduce((sum, shot) => sum + shot.duration, 0))}</small></header><div className="director-table-scroll"><table className="director-table"><thead><tr><th>Кадр</th><th>Описание кадра</th><th>План / крупность</th><th>Камера</th><th>Движение</th><th>Звук</th><th>Сек.</th><th>Раскадровка</th>{director.columns.map(column => <th key={column.id}>{column.name}</th>)}</tr></thead><tbody>{group.shots.map((shot, index) => { const number = ++frame; return <tr key={shot.id}><td className="director-frame-cell"><b>{String(number).padStart(3, '0')}</b>{sourceInfo(shot)}<small className="shot-schedule-state">{project.production?.days.flatMap((day,index) => day.shots?.some(ref => ref.shotId === shot.id) ? [`Смена ${index+1}${day.date ? ' · '+day.date : ''}`] : []).join(', ') || 'Вне КПП'}</small><label className="shot-scene-selector">Сцена<select value={shot.sceneId ?? ''} onChange={event => patch(shot.id, { sceneId: event.target.value || null })}><option value="">Вне сцены</option>{scenes.map(scene => <option key={scene.id} value={scene.id}>{scene.number}. {scene.title}</option>)}{shot.sceneId && !scenes.some(scene => scene.id === shot.sceneId) && <option value={shot.sceneId}>Удалённая сцена</option>}</select></label><div className="shot-order"><button disabled={index === 0} onClick={() => onChange(reorderDirectorShot(project, shot.id, -1))} aria-label={`Кадр ${number} выше`}>↑</button><button disabled={index === group.shots.length - 1} onClick={() => onChange(reorderDirectorShot(project, shot.id, 1))} aria-label={`Кадр ${number} ниже`}>↓</button><button className="shot-remove" onClick={() => { if (window.confirm(`Удалить кадр ${number}? Остальные кадры и сценарий сохранятся.`)) onChange(removeDirectorShot(project, shot.id)); }} aria-label={`Удалить кадр ${number}`}>×</button></div><button className="director-secondary" style={{ marginTop: 12, width: '100%', whiteSpace: 'normal' }} onClick={() => addAfter(shot)}>＋ Добавить кадр после</button></td>{(['description', 'framing', 'camera', 'movement', 'sound'] as const).map(field => <td key={field}><textarea ref={element => { if (field === 'description') descriptions.current[shot.id] = element; }} data-shot-description={field === 'description' ? shot.id : undefined} aria-label={`${{ description: 'Описание', framing: 'План', camera: 'Камера', movement: 'Движение', sound: 'Звук' }[field]} кадра ${number}`} value={shot[field]} rows={field === 'description' ? 6 : 4} placeholder={field === 'description' ? 'Что зритель видит в кадре…' : field === 'framing' ? 'Общий / средний / крупный' : field === 'camera' ? 'Ракурс, объектив' : field === 'movement' ? 'Статика, панорама…' : 'Реплики, музыка, шумы'} onChange={event => patch(shot.id, { [field]: event.target.value })}/></td>)}<td><input type="number" min={0} step={0.1} aria-label={`Длительность кадра ${number}, секунд`} value={shot.duration} onChange={event => { const duration = Number(event.target.value); if (Number.isFinite(duration) && duration >= 0) patch(shot.id, { duration }); }}/></td><td className="director-storyboard">{shot.storyboards.map(image => <figure key={image.id}><button className="storyboard-preview-button" onClick={() => setPreview(image)} title="Открыть раскадровку"><img src={image.data} alt={image.name}/></button><figcaption><span>{image.name}</span><button onClick={() => patch(shot.id, { storyboards: shot.storyboards.filter(item => item.id !== image.id) })} aria-label={`Удалить ${image.name}`}>×</button></figcaption></figure>)}<button className="storyboard-add" disabled={busy} onClick={() => { uploadTarget.current = shot.id; input.current?.click(); }}>＋ Изображение</button></td>{director.columns.map(column => <td key={column.id}><textarea aria-label={`${column.name}, кадр ${number}`} rows={4} readOnly={column.kind === 'dialogue'} value={getDirectorCell(project, shot, column)} onChange={event => { if (column.kind !== 'dialogue') patch(shot.id, { cells: { ...shot.cells, [column.id]: event.target.value } }); }}/>{column.kind === 'dialogue' && <small style={{ display: 'block', marginTop: 8, fontSize: 9, lineHeight: 1.7, opacity: .7 }}>{shot.sourceBlockId ? 'Живой текст после исходного действия до следующего действия или сцены.' : 'Ручной кадр: реплики всей выбранной сцены.'}</small>}</td>)}</tr>; })}</tbody></table></div></section>)}
    <p className="director-caption">Хронометраж складывается из введённой длительности кадров. Значение 0 означает, что длительность не указана. Раскадровка: PNG, JPG, GIF, WebP до {bytes(MAX_STORYBOARD_SIZE)} на файл и {bytes(MAX_STORYBOARD_TOTAL)} на режиссёрский сценарий. Все данные входят в .kinokit.</p>
    {preview && <div className="storyboard-modal" role="dialog" aria-modal="true" aria-label={preview.name} onClick={() => setPreview(null)}><div onClick={event => event.stopPropagation()}><header><span>{preview.name}</span><a href={preview.data} download={preview.name}>Скачать</a><button onClick={() => setPreview(null)} aria-label="Закрыть раскадровку">×</button></header><img src={preview.data} alt={preview.name}/></div></div>}
    <input className="director-file-input" ref={input} type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple onChange={event => { void acceptImages(event.target.files); event.target.value = ''; }}/>
  </div>;
}



