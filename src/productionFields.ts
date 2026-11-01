import type { ProductionCustomField, ProductionData } from './production';

export const PRODUCTION_FIELD_TARGETS = { day: 'Смена', scene: 'Сцена КПП', shot: 'Кадр КПП' } as const;
export const productionFields = (data: ProductionData, target: ProductionCustomField['target']) => (data.customFields ?? []).filter(field => field.target === target);
export function addProductionField(data: ProductionData, name: string, target: ProductionCustomField['target']): ProductionData {
  if (!name.trim()) return data;
  return { ...data, customFields: [...(data.customFields ?? []), { id: crypto.randomUUID(), name: name.trim(), target }] };
}
export function removeProductionField(data: ProductionData, id: string): ProductionData {
  const without = (values?: Record<string, string>) => values && Object.fromEntries(Object.entries(values).filter(([key]) => key !== id));
  return { ...data, customFields: (data.customFields ?? []).filter(field => field.id !== id),
    unassignedScenes:data.unassignedScenes?.map(row=>({...row,customValues:without(row.customValues)})),
    unassignedShots:data.unassignedShots?.map(row=>({...row,customValues:without(row.customValues)})), days: data.days.map(day => ({ ...day,
    customValues: without(day.customValues), scenes: day.scenes.map(row => ({ ...row, customValues: without(row.customValues) })),
    shots: day.shots?.map(row => ({ ...row, customValues: without(row.customValues) })),
  })) };
}
