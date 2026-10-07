import type { Project } from './domain';
import { dayCost, emptyProduction, productionScenes, sceneResourceWarnings } from './production';

export const BUDGET_CATEGORIES: Record<string, string> = {
  cast: 'Актёры', crew: 'Съёмочная группа', equipment: 'Оборудование', locations: 'Аренда локаций',
  transport: 'Транспорт', catering: 'Питание', art: 'Художественное оформление', post: 'Постпродакшн', other: 'Прочее',
};
export interface BudgetItem {
  id: string; name: string; category: string; quantity: number; rate: number; dayId: string | null; notes: string;
}
export interface ActualExpense {
  id: string; name: string; category: string; amount: number; dayId: string | null; date: string; paid: boolean; notes: string;
}
export function createBudgetItem(dayId: string | null = null): BudgetItem {
  return { id: crypto.randomUUID(), name: '', category: 'other', quantity: 1, rate: 0, dayId, notes: '' };
}
export function createActualExpense(dayId: string | null = null): ActualExpense {
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return { id: crypto.randomUUID(), name: '', category: 'other', amount: 0, dayId, date, paid: false, notes: '' };
}
function record(value: unknown): value is Record<string, unknown> { return !!value && typeof value === 'object' && !Array.isArray(value); }
function amount(value: unknown): value is number { return typeof value === 'number' && Number.isFinite(value) && value >= 0; }
function common(value: unknown): value is Record<string, unknown> {
  return record(value) && ['id', 'name', 'category', 'notes'].every(key => typeof value[key] === 'string')
    && Boolean(value.id) && (value.dayId === null || (typeof value.dayId === 'string' && value.dayId.length > 0));
}
export function validateBudgetItems(value: unknown): BudgetItem[] {
  if (!Array.isArray(value) || !value.every(row => common(row) && amount(row.quantity) && amount(row.rate)
    && Number.isFinite(row.quantity * row.rate)) || new Set(value.map(row => row.id)).size !== value.length)
    throw new Error('Повреждены дополнительные статьи сметы.');
  return structuredClone(value) as BudgetItem[];
}
export function validateActualExpenses(value: unknown): ActualExpense[] {
  if (!Array.isArray(value) || !value.every(row => common(row) && amount(row.amount) && typeof row.date === 'string'
    && typeof row.paid === 'boolean') || new Set(value.map(row => row.id)).size !== value.length)
    throw new Error('Повреждены фактические расходы.');
  return structuredClone(value) as ActualExpense[];
}
export function budgetCategoryLabel(category: string): string {
  return Object.hasOwn(BUDGET_CATEGORIES, category) ? BUDGET_CATEGORIES[category] : category.trim() || BUDGET_CATEGORIES.other;
}
export function getBudgetSummary(project: Project) {
  const data = project.production ?? emptyProduction();
  const scenes = productionScenes(project);
  const items = data.budgetItems ?? []; const expenses = data.actualExpenses ?? [];
  const dayIds = new Set(data.days.map(day => day.id));
  const projectItems = items.filter(item => item.dayId === null || !dayIds.has(item.dayId));
  const projectExpenses = expenses.filter(expense => expense.dayId === null || !dayIds.has(expense.dayId));
  const categoryKeys = [...new Set([...Object.keys(BUDGET_CATEGORIES), ...items.map(item => item.category || 'other'), ...expenses.map(expense => expense.category || 'other')])];
  const automatic = { cast: 0, crew: 0, equipment: 0, locations: 0 };
  const days = data.days.map((day, index) => {
    const cost = dayCost(day, data, scenes);
    automatic.cast += cost.cast; automatic.crew += cost.crew; automatic.equipment += cost.equipment; automatic.locations += cost.locations;
    const actual = expenses.filter(expense => expense.dayId === day.id);
    const total = actual.reduce((sum, expense) => sum + expense.amount, 0);
    const paid = actual.filter(expense => expense.paid).reduce((sum, expense) => sum + expense.amount, 0);
    return { dayId: day.id, date: day.date, number: index + 1, automatic: cost.cast + cost.crew + cost.equipment + cost.locations,
      additional: cost.additional, planned: cost.total, actual: total, paid, unpaid: total - paid, variance: total - cost.total };
  });
  const additional = items.reduce((sum, item) => sum + item.quantity * item.rate, 0);
  const planned = { ...automatic, additional, total: automatic.cast + automatic.crew + automatic.equipment + automatic.locations + additional };
  const actualTotal = expenses.reduce((sum, expense) => sum + expense.amount, 0);
  const paid = expenses.filter(expense => expense.paid).reduce((sum, expense) => sum + expense.amount, 0);
  const projectPlanned = projectItems.reduce((sum, item) => sum + item.quantity * item.rate, 0);
  const projectActual = projectExpenses.reduce((sum, expense) => sum + expense.amount, 0);
  const projectPaid = projectExpenses.filter(expense => expense.paid).reduce((sum, expense) => sum + expense.amount, 0);
  const categories = categoryKeys.map(category => {
    const auto = Object.hasOwn(automatic, category) ? automatic[category as keyof typeof automatic] : 0;
    const extra = items.filter(item => (item.category || 'other') === category).reduce((sum, item) => sum + item.quantity * item.rate, 0);
    const actualRows = expenses.filter(expense => (expense.category || 'other') === category);
    const actual = actualRows.reduce((sum, expense) => sum + expense.amount, 0);
    const paid = actualRows.filter(expense => expense.paid).reduce((sum, expense) => sum + expense.amount, 0);
    return { category, label: budgetCategoryLabel(category), automatic: auto, additional: extra, planned: auto + extra,
      actual, paid, unpaid: actual - paid, variance: actual - auto - extra };
  });
  const warnings = [...items, ...expenses].filter(row => row.dayId !== null && !dayIds.has(row.dayId)).map(row =>
    `«${row.name || 'Без названия'}»: связанная смена удалена или отсутствует. Сумма сохранена в расходах проекта без смены.`);
  for (const ref of data.sceneResources ?? []) warnings.push(...sceneResourceWarnings(project, ref));
  return { planned, actual: { total: actualTotal, paid, unpaid: actualTotal - paid, variance: actualTotal - planned.total }, categories, days,
    project: { planned: projectPlanned, actual: projectActual, paid: projectPaid, unpaid: projectActual - projectPaid, variance: projectActual - projectPlanned }, warnings };
}
