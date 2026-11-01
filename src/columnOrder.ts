/** Column order is a view preference. It never changes row data or field identities. */
export function normalizeColumnOrder(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 500))].slice(0,1000) : [];
}
export function visibleColumnOrder(ids: string[], saved: string[]): string[] {
  const allowed = new Set(ids);
  return [...saved.filter(id => allowed.has(id)), ...ids.filter(id => !saved.includes(id))];
}
export function moveTableColumn(ids: string[], saved: string[], id: string, target: number): string[] {
  const visible = visibleColumnOrder(ids,saved), from = visible.indexOf(id);
  if (from < 0) return saved;
  const next = [...visible]; next.splice(from,1); next.splice(Math.max(0,Math.min(target,next.length)),0,id);
  // Retain slots belonging to temporarily hidden columns (e.g. row actions in read mode).
  const all = [...saved,...ids.filter(key => !saved.includes(key))];
  let index=0; const active=new Set(ids);
  return all.map(key => active.has(key) ? next[index++] : key);
}
