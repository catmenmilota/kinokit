import { getBudgetSummary, budgetCategoryLabel } from './budget';
import type { Project } from './domain';
import { Document, Packer, PageOrientation, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';

type Section = { title: string; rows: string[][] };
const money = (value: number) => value.toLocaleString('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 2 });
const category = budgetCategoryLabel;
const filename = (title: string) => `${title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'KinoKIT'} — смета и расходы`;
function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob); const link = document.createElement('a');
  link.href = url; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function sections(project: Project): Section[] {
  const summary = getBudgetSummary(project);
  const days = project.production?.days ?? [];
  const scope = (dayId: string | null) => {
    if (!dayId) return 'Весь проект';
    const index = days.findIndex(day => day.id === dayId);
    return index >= 0 ? `Смена ${index + 1} · ${days[index].date || 'Без даты'}` : 'Удалённая смена · учтено в расходах проекта';
  };
  return [
    { title: 'Итоги проекта', rows: [['Показатель', 'Сумма'], ['План', money(summary.planned.total)], ['Фактические расходы', money(summary.actual.total)], ['Факт − план', money(summary.actual.variance)], ['Оплачено', money(summary.actual.paid)], ['Не оплачено', money(summary.actual.unpaid)]] },
    { title: 'По категориям', rows: [['Категория', 'Из КПП', 'Дополнительный план', 'Всего план', 'Факт', 'Факт − план'], ...summary.categories.map(row => [row.label, money(row.automatic), money(row.additional), money(row.planned), money(row.actual), money(row.variance)])] },
    { title: 'По сменам', rows: [['Смена', 'План', 'Факт', 'Факт − план', 'Оплачено', 'Не оплачено'], ...summary.days.map(row => [`${row.number} · ${row.date || 'Без даты'}`, money(row.planned), money(row.actual), money(row.variance), money(row.paid), money(row.unpaid)]), ['Весь проект / удалённые смены', money(summary.project.planned), money(summary.project.actual), money(summary.project.variance), money(summary.project.paid), money(summary.project.unpaid)]] },
    { title: 'Дополнительные статьи сметы', rows: [['Наименование', 'Категория', 'Назначение', 'Количество', 'Ставка', 'Сумма', 'Примечание'], ...(project.production?.budgetItems ?? []).map(row => [row.name, category(row.category), scope(row.dayId), String(row.quantity), money(row.rate), money(row.quantity * row.rate), row.notes])] },
    { title: 'Фактические расходы', rows: [['Наименование', 'Категория', 'Назначение', 'Дата', 'Сумма', 'Оплата', 'Примечание'], ...(project.production?.actualExpenses ?? []).map(row => [row.name, category(row.category), scope(row.dayId), row.date, money(row.amount), row.paid ? 'Оплачено' : 'Не оплачено', row.notes])] },
    { title: 'Основа расчёта', rows: [['План включает ставки и назначения ресурсов КПП и дополнительные статьи. Факт включает только введённые расходы. Отрицательная разница не означает итоговую экономию: учёт факта может быть неполным.'], ...summary.warnings.map(warning => [warning])] },
  ];
}
export function exportBudgetCsv(project: Project): void {
  const cell = (value: string) => {
    const plain = /^[=+\-@]/.test(value) ? `'${value}` : value;
    return `"${plain.replace(/"/g, '""')}"`;
  };
  const rows = [[project.title], ...sections(project).flatMap(section => [[], [section.title], ...section.rows])];
  download(new Blob(['\ufeff', rows.map(row => row.map(cell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), `${filename(project.title)}.csv`);
}
export async function exportBudgetDocx(project: Project): Promise<void> {
  const document = new Document({ sections: [{ properties: { page: { size: { width: 16838, height: 11906, orientation: PageOrientation.LANDSCAPE }, margin: { top: 850, bottom: 850, left: 850, right: 850 } } }, children: [
    new Paragraph({ children: [new TextRun({ text: project.title, size: 32, bold: true })] }),
    new Paragraph({ text: 'Смета и фактические расходы', spacing: { after: 220 } }),
    ...sections(project).flatMap(section => [new Paragraph({ children: [new TextRun({ text: section.title, bold: true, size: 24 })], keepNext: true, spacing: { before: 220, after: 100 } }),
      new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: section.rows.map((row, index) => new TableRow({ tableHeader: index === 0, children: row.map(value => new TableCell({ children: value.split('\n').map(text => new Paragraph({ children: [new TextRun({ text, font: 'Arial', size: 18, bold: index === 0 })] })) })) })) })]),
  ] }] });
  download(await Packer.toBlob(document), `${filename(project.title)}.docx`);
}
const escape = (value: string) => value.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!));
export function printBudget(project: Project): void {
  const data = sections(project);
  const popup = window.open('', '_blank', 'width=1100,height=800');
  if (!popup) throw new Error('Разрешите всплывающее окно для печати сметы.');
  popup.document.write(`<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${escape(filename(project.title))}</title><style>body{font:11pt Arial;color:#111;margin:24px}h1{font-size:20pt}h2{font-size:14pt;break-after:avoid}table{border-collapse:collapse;width:100%;margin-bottom:18px}td,th{border:1px solid #a5b5bd;padding:7px;text-align:left;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere}th{background:#edf3f5}tr{break-inside:avoid}button{padding:10px 18px}@page{size:A4 landscape;margin:12mm}@media print{button{display:none}body{margin:0}}</style></head><body><button onclick="window.print()">Печать / сохранить PDF</button><h1>${escape(project.title)}</h1><p>Смета и фактические расходы · полный проект</p>${data.map(section => `<h2>${escape(section.title)}</h2><table>${section.rows.map((row, index) => `<tr>${row.map(value => index === 0 ? `<th>${escape(value)}</th>` : `<td>${escape(value)}</td>`).join('')}</tr>`).join('')}</table>`).join('')}</body></html>`);
  popup.document.close(); popup.focus();
}
