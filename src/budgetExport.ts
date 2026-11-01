import { getBudgetSummary, budgetCategoryLabel } from './budget';
import type { Project } from './domain';
import { Document, Packer, PageOrientation } from 'docx';
import { reportDocxFooter, reportDocxSection, reportDocxTitle, reportHtml, type ReportSection } from './reportDesign';
import { fieldTextRuns } from './richTextModel';

type Section = { title: string; rows: string[][] };
const money = (value: number) => value.toLocaleString('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 2 });
const category = budgetCategoryLabel;
const filename = (title: string) => `${title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'КИНОКИТ'} — смета и расходы`;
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
  const document = new Document({ title: 'Смета и фактические расходы', creator: 'КИНОКИТ', styles: { default: { document: { run: { font: 'Arial', size: 19 } } } },
    sections: [{ properties: { page: { size: { width: 16838, height: 11906, orientation: PageOrientation.LANDSCAPE }, margin: { top: 850, bottom: 850, left: 850, right: 850 } } },
    footers: { default: reportDocxFooter(project.title) }, children: [
    ...reportDocxTitle('Смета и фактические расходы', project.title),
    ...budgetReportSections(project).flatMap(reportDocxSection),
  ] }] });
  download(await Packer.toBlob(document), `${filename(project.title)}.docx`);
}
export function budgetReportSections(project: Project): ReportSection[] {
  return sections(project).map(section => {
    const numericColumns: Record<string, number[]> = {
      'Итоги проекта': [1], 'По категориям': [1, 2, 3, 4, 5], 'По сменам': [1, 2, 3, 4, 5],
      'Дополнительные статьи сметы': [3, 4, 5], 'Фактические расходы': [4],
    };
    const report:ReportSection = { heading:section.title, rows:section.rows, header:section.title !== 'Основа расчёта', numericColumns:numericColumns[section.title], kind:section.title === 'Итоги проекта' ? 'summary' : undefined };
    const items = section.title === 'Дополнительные статьи сметы' ? project.production?.budgetItems : section.title === 'Фактические расходы' ? project.production?.actualExpenses : undefined;
    items?.forEach((item,index) => { const key=`budget:${item.id}:notes`; if(project.textFormats?.[key]) { report.formats ??= {}; report.formats[index+1] = {6:fieldTextRuns(project,key,item.notes)}; } });
    return report;
  });
}
export function printBudget(project: Project): void {
  const data = budgetReportSections(project);
  const popup = window.open('', '_blank', 'width=1100,height=800');
  if (!popup) throw new Error('Разрешите всплывающее окно для печати сметы.');
  popup.document.write(reportHtml('Смета и фактические расходы', project.title, data, true));
  popup.document.close(); popup.focus();
}

export async function exportBudgetXlsx(project: Project): Promise<void> {
  const { downloadXlsx, reportXlsxSheets } = await import('./xlsx');
  await downloadXlsx(`${project.title} — смета`, reportXlsxSheets(budgetReportSections(project)));
}
