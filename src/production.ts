import type { Project } from './domain';
import { AlignmentType, Document, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';

export interface ScheduledScene {
  blockId: string; sourceTitle: string; sourceSignature: string; start: string; end: string; notes: string;
}
export interface ShootDay {
  id: string; date: string; start: string; end: string; location: string; address: string; notes: string;
  scenes: ScheduledScene[]; callOverrides: Record<string, string>; callNotes: string;
}
export interface CastMember {
  id: string; character: string; actor: string; contact: string; call: string; rate: number;
}
export interface CrewMember { id: string; role: string; name: string; contact: string; call: string; rate: number }
export interface EquipmentItem { id: string; name: string; quantity: number; rate: number }
export interface ProductionData { days: ShootDay[]; roster: CastMember[]; crew: CrewMember[]; equipment: EquipmentItem[] }
export interface ProductionScene {
  blockId: string; number: number; title: string; signature: string; characters: string[];
}
export const emptyProduction = (): ProductionData => ({ days: [], roster: [], crew: [], equipment: [] });
export function createShootDay(): ShootDay {
  return { id: crypto.randomUUID(), date: '', start: '09:00', end: '18:00', location: '', address: '',
    notes: '', scenes: [], callOverrides: {}, callNotes: '' };
}
export const characterKey = (name: string) => name.replace(/\s*(?:\([^)]*\)\s*)+$/, '').replace(/\s+/g, ' ').trim().toLocaleUpperCase('ru');
function unassignedCastId(character: string, data: ProductionData): string {
  const used = new Set([...data.roster, ...data.crew].map(row => row.id));
  const base = `cast:${character}`;
  let id = base; let suffix = 1;
  while (used.has(id)) id = `${base}:${++suffix}`;
  return id;
}
function signature(text: string): string {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16);
}
export function productionScenes(project: Project): ProductionScene[] {
  const scenes: ProductionScene[] = [];
  project.blocks.forEach((block, index) => {
    if (block.type !== 'scene') return;
    const following = project.blocks.slice(index + 1);
    const next = following.findIndex(b => b.type === 'scene');
    const content = next < 0 ? following : following.slice(0, next);
    const characters = Array.from(new Set(content.flatMap(b => b.type === 'character' ? [b.text]
      : b.type === 'participants' ? b.text.split(/[,;\n]+/) : [])
      .map(characterKey).filter(Boolean)));
    scenes.push({ blockId: block.id, number: scenes.length + 1, title: block.text || 'Без названия',
      signature: signature(JSON.stringify([block, ...content].map(b => [b.type, b.text]))), characters });
  });
  return scenes;
}
export function sceneStatus(ref: ScheduledScene, scenes: ProductionScene[]): 'current' | 'changed' | 'deleted' {
  const current = scenes.find(scene => scene.blockId === ref.blockId);
  return !current ? 'deleted' : current.signature !== ref.sourceSignature ? 'changed' : 'current';
}
/** Add only unplanned scenes and new cast entries. Manual dates, order and assignments survive. */
export function synchronizeProduction(project: Project): ProductionData {
  const data = structuredClone(project.production ?? emptyProduction());
  const scenes = productionScenes(project);
  const assigned = new Set(data.days.flatMap(day => day.scenes.map(scene => scene.blockId)));
  const missing = scenes.filter(scene => !assigned.has(scene.blockId));
  if (missing.length && !data.days.length) data.days.push(createShootDay());
  if (missing.length) data.days[data.days.length - 1].scenes.push(...missing.map(scene => ({
    blockId: scene.blockId, sourceTitle: scene.title, sourceSignature: scene.signature, start: '', end: '', notes: '',
  })));
  const cast = new Set(data.roster.map(member => characterKey(member.character)));
  for (const name of new Set(scenes.flatMap(scene => scene.characters))) {
    if (!cast.has(name)) {
      data.roster.push({ id: unassignedCastId(name, data), character: name, actor: '', contact: '', call: '', rate: 0 });
      cast.add(name);
    }
  }
  return data;
}
export function castForDay(day: ShootDay, data: ProductionData, scenes: ProductionScene[]): CastMember[] {
  const characters = new Set(day.scenes.flatMap(ref => scenes.find(s => s.blockId === ref.blockId)?.characters ?? []));
  const cast = data.roster.filter(member => characters.has(characterKey(member.character)));
  const represented = new Set(cast.map(member => characterKey(member.character)));
  for (const character of characters) {
    if (!represented.has(character)) cast.push({ id: unassignedCastId(character, data), character, actor: '', contact: '', call: '', rate: 0 });
  }
  return cast;
}
export function dayCost(day: ShootDay, data: ProductionData, scenes: ProductionScene[]) {
  const cast = castForDay(day, data, scenes).reduce((sum, item) => sum + item.rate, 0);
  const crew = data.crew.reduce((sum, item) => sum + item.rate, 0);
  const equipment = data.equipment.reduce((sum, item) => sum + item.rate * item.quantity, 0);
  return { cast, crew, equipment, total: cast + crew + equipment };
}
export function productionCost(project: Project): number {
  const data = project.production ?? emptyProduction();
  const scenes = productionScenes(project);
  return data.days.reduce((sum, day) => sum + dayCost(day, data, scenes).total, 0);
}
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function strings(value: Record<string, unknown>, names: string[]) { return names.every(name => typeof value[name] === 'string'); }
function amount(value: unknown) { return typeof value === 'number' && Number.isFinite(value) && value >= 0; }
function uniqueIds(rows: Record<string, unknown>[]) {
  return rows.every(row => typeof row.id === 'string' && row.id.length > 0)
    && new Set(rows.map(row => row.id)).size === rows.length;
}
export function validateProduction(value: unknown): ProductionData {
  if (!record(value) || !['days', 'roster', 'crew', 'equipment'].every(key => Array.isArray(value[key])))
    throw new Error('Повреждены данные съёмочного плана.');
  const { days, roster, crew, equipment } = value as unknown as ProductionData;
  const ids = new Set<string>();
  const validDays = days.every(day => record(day) && strings(day, ['id', 'date', 'start', 'end', 'location', 'address', 'notes', 'callNotes'])
    && Array.isArray(day.scenes) && day.scenes.every(ref => {
      if (!record(ref) || !strings(ref, ['blockId', 'sourceTitle', 'sourceSignature', 'start', 'end', 'notes']) || ids.has(ref.blockId as string)) return false;
      ids.add(ref.blockId as string); return true;
    }) && record(day.callOverrides) && Object.values(day.callOverrides).every(v => typeof v === 'string'));
  if (!validDays || !uniqueIds(days as unknown as Record<string, unknown>[])
    || !roster.every(row => record(row) && strings(row, ['id', 'character', 'actor', 'contact', 'call']) && amount(row.rate))
    || !crew.every(row => record(row) && strings(row, ['id', 'role', 'name', 'contact', 'call']) && amount(row.rate))
    || !equipment.every(row => record(row) && strings(row, ['id', 'name']) && amount(row.rate) && amount(row.quantity))
    || ![roster, crew, equipment].every(rows => uniqueIds(rows as unknown as Record<string, unknown>[]))
    || new Set([...roster, ...crew].map(row => row.id)).size !== roster.length + crew.length)
    throw new Error('Повреждены дни, участники или оборудование съёмочного плана.');
  return structuredClone(value) as unknown as ProductionData;
}

export interface ProductionSection { heading: string; rows: string[][] }
export interface ProductionReport { title: string; subtitle: string; sections: ProductionSection[] }
const currency = (value: number) => `${value.toLocaleString('ru-RU')} ₽`;
export function productionReport(project: Project, mode: 'schedule' | 'calls', dayId?: string): ProductionReport {
  const data = project.production ?? emptyProduction();
  const scenes = productionScenes(project);
  const days = mode === 'calls' ? data.days.filter(day => day.id === dayId) : data.days;
  if (!days.length) throw new Error('Добавьте съёмочный день для экспорта.');
  const sections: ProductionSection[] = [];
  days.forEach(day => {
    const number = data.days.indexOf(day) + 1;
    sections.push({ heading: `День ${number} · ${day.date || 'Дата не назначена'}`, rows: [
      ['Смена', `${day.start || '—'} — ${day.end || '—'}`], ['Локация', day.location || '—'],
      ['Адрес', day.address || '—'], ['Примечания', day.notes || '—'],
    ] });
    sections.push({ heading: 'Сцены', rows: [['№', 'Время', 'Сцена', 'Примечания'], ...day.scenes.map(ref => {
      const scene = scenes.find(s => s.blockId === ref.blockId);
      const status = sceneStatus(ref, scenes);
      return [scene ? String(scene.number) : '—', `${ref.start || '—'} — ${ref.end || '—'}`,
        `${scene?.title ?? ref.sourceTitle}${status === 'deleted' ? ' [удалена из сценария]' : status === 'changed' ? ' [изменена]' : ''}`, ref.notes];
    })] });
    if (mode === 'calls') {
      sections.push({ heading: 'Актёры', rows: [['Персонаж', 'Актёр', 'Вызов', 'Контакт'],
        ...castForDay(day, data, scenes).map(member => [member.character, member.actor || 'Не назначен', day.callOverrides[member.id] ?? (member.call || day.start), member.contact])] });
      sections.push({ heading: 'Группа', rows: [['Должность', 'Имя', 'Вызов', 'Контакт'],
        ...data.crew.map(member => [member.role, member.name, day.callOverrides[member.id] ?? (member.call || day.start), member.contact])] });
      sections.push({ heading: 'Оборудование', rows: [['Наименование', 'Количество'], ...data.equipment.map(item => [item.name, String(item.quantity)])] });
      if (day.callNotes) sections.push({ heading: 'Указания для группы', rows: [[day.callNotes]] });
    } else {
      const cost = dayCost(day, data, scenes);
      sections.push({ heading: 'Расчёт смены', rows: [['Актёры', currency(cost.cast)], ['Группа', currency(cost.crew)],
        ['Оборудование', currency(cost.equipment)], ['Всего', currency(cost.total)]] });
    }
  });
  if (mode === 'schedule') {
    sections.push({ heading: 'Состав и ставки актёров', rows: [['Персонаж', 'Актёр', '₽ / смена'],
      ...data.roster.map(member => [member.character, member.actor || 'Не назначен', currency(member.rate)])] });
    sections.push({ heading: 'Съёмочная группа и ставки', rows: [['Должность', 'Имя', '₽ / смена'],
      ...data.crew.map(member => [member.role, member.name, currency(member.rate)])] });
    sections.push({ heading: 'Оборудование и ставки', rows: [['Наименование', 'Количество', '₽ / единицу / смену'],
      ...data.equipment.map(item => [item.name, String(item.quantity), currency(item.rate)])] });
    sections.push({ heading: 'Бюджет КПП', rows: [['Итого по сменам', currency(productionCost(project))],
      ['Основа расчёта', 'Актёры назначенных сцен, вся съёмочная группа и оборудование. Ставки за смену. Налоги, переработки и дополнительные расходы не включены.']] });
  }
  return { title: mode === 'calls' ? 'Вызывной лист' : 'Календарно-постановочный план', subtitle: project.title, sections };
}
export async function exportProductionDocx(project: Project, mode: 'schedule' | 'calls', dayId?: string) {
  const report = productionReport(project, mode, dayId);
  const document = new Document({ styles: { default: { document: { run: { font: 'Arial', size: 22 } } } }, sections: [{
    properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 850, right: 850, bottom: 850, left: 850 } } },
    children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: report.title, bold: true, size: 32 })] }),
      new Paragraph({ alignment: AlignmentType.CENTER, text: report.subtitle, spacing: { after: 240 } }),
      ...report.sections.flatMap(section => [new Paragraph({ children: [new TextRun({ text: section.heading, bold: true, size: 26 })], keepNext: true, spacing: { before: 240, after: 120 } }),
        new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: section.rows.map((row, index) => new TableRow({
          cantSplit: true, children: row.map(text => new TableCell({ children: [new Paragraph({ children: [new TextRun({ text, bold: index === 0 && row.length > 2 })] })] })),
        })) })])],
  }] });
  const url = URL.createObjectURL(await Packer.toBlob(document));
  const link = window.document.createElement('a');
  link.href = url; link.download = `${project.title.replace(/[<>:"/\\|?*]/g, '_') || 'KinoKIT'} — ${report.title}.docx`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const escapeHTML = (text: string) => text.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!));
export function printProduction(project: Project, mode: 'schedule' | 'calls', dayId?: string): void {
  const report = productionReport(project, mode, dayId);
  const printWindow = window.open('', '_blank', 'width=1000,height=800');
  if (!printWindow) throw new Error('Разрешите всплывающие окна для печати КПП и вызывных листов.');
  printWindow.document.write(`<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${escapeHTML(report.title)}</title><style>
    body{font:12pt Arial,sans-serif;color:#111;margin:24px}h1{font-size:20pt}h2{font-size:14pt;break-after:avoid}table{width:100%;border-collapse:collapse;margin-bottom:16px}td{border:1px solid #aaa;padding:7px;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere}tr{break-inside:avoid}button{padding:10px 18px}@page{size:A4;margin:15mm}@media print{button{display:none}body{margin:0}}
    </style></head><body><button onclick="window.print()">Печать / сохранить PDF</button><h1>${escapeHTML(report.title)}</h1><p>${escapeHTML(report.subtitle)}</p>${report.sections.map(section => `<h2>${escapeHTML(section.heading)}</h2><table>${section.rows.map(row => `<tr>${row.map(cell => `<td>${escapeHTML(cell)}</td>`).join('')}</tr>`).join('')}</table>`).join('')}</body></html>`);
  printWindow.document.close(); printWindow.focus();
}
