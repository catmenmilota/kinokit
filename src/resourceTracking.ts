import type { ProductionData, ShootDay } from './production';

export interface ResourceBooking {
  id: string; resourceType: 'equipment' | 'location'; resourceId: string; resourceName: string;
  quantity: number; supplier: string; contact: string; pickup: string; currentLocation: string;
  responsible: string; startDate: string; endDate: string; returnedDate: string; notes: string;
  status: 'planned' | 'received' | 'returned' | 'cancelled';
}
export const bookingStatus = { planned: 'Запланировано', received: 'На руках', returned: 'Возвращено', cancelled: 'Отменено' };
export function validBookingDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export function bookingsForDay(day: ShootDay, data: ProductionData, type: ResourceBooking['resourceType']): ResourceBooking[] {
  return (data.resourceBookings ?? []).filter(row => row.resourceType === type && row.status !== 'cancelled'
    && validBookingDate(day.date) && validBookingDate(row.startDate) && validBookingDate(row.endDate)
    && row.startDate <= day.date && day.date <= row.endDate);
}
export function mergeBookingQuantities(selection: { id: string; quantity: number }[], bookings: ResourceBooking[]) {
  const quantities = new Map(selection.map(row => [row.id, row.quantity]));
  const rented = new Map<string, number>();
  for (const row of bookings) rented.set(row.resourceId, (rented.get(row.resourceId) ?? 0) + row.quantity);
  for (const [id, quantity] of rented) quantities.set(id, Math.max(quantities.get(id) ?? 0, quantity));
  return [...quantities].map(([id, quantity]) => ({ id, quantity }));
}
export function validateResourceBookings(value: unknown): ResourceBooking[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 10000) throw new Error('Повреждён журнал техники и аренды.');
  const ids = new Set<string>();
  for (const row of value) {
    if (!row || typeof row !== 'object' || !['equipment', 'location'].includes(row.resourceType)
      || !['planned', 'received', 'returned', 'cancelled'].includes(row.status)
      || !['id', 'resourceId', 'resourceName', 'supplier', 'contact', 'pickup', 'currentLocation', 'responsible', 'startDate', 'endDate', 'returnedDate', 'notes'].every(key => typeof row[key] === 'string' && row[key].length <= 16000)
      || !row.id || !row.resourceId || ids.has(row.id) || !Number.isFinite(row.quantity) || row.quantity < 0
      || !['startDate', 'endDate', 'returnedDate'].every(key => !row[key] || validBookingDate(row[key]))) throw new Error('Повреждена запись техники и аренды.');
    ids.add(row.id);
  }
  return structuredClone(value) as ResourceBooking[];
}
