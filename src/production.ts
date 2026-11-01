import { productionFields } from './productionFields';
import type { Project } from './domain';
import { bookingsForDay, mergeBookingQuantities, validateResourceBookings, type ResourceBooking } from './resourceTracking';
import { groupDirectorShots, type StoryboardImage } from './director';
import { budgetCategoryLabel, getBudgetSummary, validateActualExpenses, validateBudgetItems, type ActualExpense, type BudgetItem } from './budget';
import { Document, Packer } from 'docx';
import { reportDocxFooter, reportDocxSection, reportDocxTitle, reportHtml, type ReportSection } from './reportDesign';
import { fieldTextRuns } from './richTextModel';

export interface ScheduledScene {
  blockId: string; sourceTitle: string; sourceSignature: string; start: string; end: string; notes: string;
  customValues?: Record<string, string>;
}
export interface ScheduledShot {
  sceneAssignmentId?: string;
  timing?: { makeupMinutes: number; setupMinutes: number; motor: string };
  shotId: string; sourceDescription: string; sourceSignature: string; start: string; end: string; notes: string;
  customValues?: Record<string, string>;
}
export interface LunchSlot { start: string; end: string; notes: string }
export interface ShootDay {
  id: string; date: string; start: string; end: string; location: string; address: string; notes: string;
  crewCall?: string;
  scenes: ScheduledScene[]; callOverrides: Record<string, string>; callNotes: string;
  /** Undefined occurs only in old projects, where every catalog item applied to every day. */
  equipment?: DayEquipment[];
  equipmentMode?: 'day' | 'scenes';
  locationRentals?: DayLocationRental[];
  locationRentalsMode?: 'day' | 'scenes';
  shots?: ScheduledShot[];
  lunch?: LunchSlot;
  customValues?: Record<string, string>;
}
export interface ProductionCustomField { id: string; name: string; target: 'day' | 'scene' | 'shot' }
export interface DayEquipment { equipmentId: string; quantity: number }
export interface DayLocationRental { locationId: string; quantity: number }
export interface RentalLocation { id: string; name: string; address: string; rate: number }
export interface SceneResources {
  sceneId: string; castIds?: string[]; crewIds?: string[];
  equipment?: DayEquipment[]; locationRentals?: DayLocationRental[];
}
export interface CastMember {
  id: string; character: string; actor: string; contact: string; call: string; rate: number;
}
export interface CrewMember { id: string; role: string; name: string; contact: string; call: string; rate: number }
export interface EquipmentItem { id: string; name: string; quantity: number; rate: number }
export interface ProductionData {
  customFields?: ProductionCustomField[];
  unassignedScenes?: ScheduledScene[]; unassignedShots?: ScheduledShot[];
  resourceBookings?: ResourceBooking[];
  days: ShootDay[]; roster: CastMember[]; crew: CrewMember[]; equipment: EquipmentItem[]; locations?: RentalLocation[];
  budgetItems?: BudgetItem[]; actualExpenses?: ActualExpense[];
  sceneResources?: SceneResources[];
}
export interface ProductionScene {
  blockId: string; number: number; title: string; signature: string; characters: string[]; shotIds?: string[];
}
export interface ProductionShot {
  shotId: string; number: number; sceneId: string | null; sceneNumber: number | null; sceneTitle: string;
  description: string; sourceSignature: string; framing: string; camera: string; movement: string;
  sound: string; duration: number; characters: string[];
}
export const emptyProduction = (): ProductionData => ({ days: [], roster: [], crew: [], equipment: [], locations: [], budgetItems: [], actualExpenses: [], sceneResources: [] });
export function createShootDay(): ShootDay {
  return { id: crypto.randomUUID(), date: '', start: '09:00', end: '18:00', location: '', address: '',
    notes: '', scenes: [], callOverrides: {}, callNotes: '', equipmentMode: 'scenes', locationRentalsMode: 'scenes', shots: [] };
}
export function initializeProductionEquipment(data: ProductionData): ProductionData {
  if (data.locations !== undefined && data.budgetItems !== undefined && data.actualExpenses !== undefined && data.sceneResources !== undefined
    && data.days.every(day => (day.equipment !== undefined || day.equipmentMode === 'scenes')
      && (day.locationRentals !== undefined || day.locationRentalsMode === 'scenes') && day.shots !== undefined)) return data;
  return { ...data, locations: data.locations ?? [], budgetItems: data.budgetItems ?? [], actualExpenses: data.actualExpenses ?? [], sceneResources: data.sceneResources ?? [], days: data.days.map(day => ({ ...day,
    equipment: day.equipment ?? (day.equipmentMode === 'scenes' ? undefined : data.equipment.map(item => ({ equipmentId: item.id, quantity: item.quantity }))),
    locationRentals: day.locationRentals ?? (day.locationRentalsMode === 'scenes' ? undefined : []), shots: day.shots ?? [] })) };
}
export function activeSceneIdsForDay(day: ShootDay, scenes: ProductionScene[]): string[] {
  const whole = new Set(day.scenes.map(ref => ref.blockId));
  const shots = new Set((day.shots ?? []).map(ref => ref.shotId));
  return scenes.filter(scene => whole.has(scene.blockId) || scene.shotIds?.some(id => shots.has(id))).map(scene => scene.blockId);
}
function inheritedSceneIds(day: ShootDay, scenes?: ProductionScene[]): string[] {
  return scenes ? activeSceneIdsForDay(day, scenes) : [...new Set(day.scenes.map(ref => ref.blockId))];
}
function equipmentRefsForDay(day: ShootDay, data: ProductionData, scenes?: ProductionScene[]): DayEquipment[] {
  if (day.equipment !== undefined) return day.equipment;
  if (day.equipmentMode !== 'scenes') return data.equipment.map(item => ({ equipmentId: item.id, quantity: item.quantity }));
  const quantities = new Map<string, number>();
  for (const id of inheritedSceneIds(day, scenes)) {
    const refs = data.sceneResources?.find(ref => ref.sceneId === id)?.equipment ?? [];
    refs.forEach(ref => quantities.set(ref.equipmentId, Math.max(quantities.get(ref.equipmentId) ?? 0, ref.quantity)));
  }
  return [...quantities].map(([equipmentId, quantity]) => ({ equipmentId, quantity }));
}
function locationRefsForDay(day: ShootDay, data: ProductionData, scenes?: ProductionScene[]): DayLocationRental[] {
  if (day.locationRentals !== undefined) return day.locationRentals;
  if (day.locationRentalsMode !== 'scenes') return [];
  const quantities = new Map<string, number>();
  for (const id of inheritedSceneIds(day, scenes)) {
    const refs = data.sceneResources?.find(ref => ref.sceneId === id)?.locationRentals ?? [];
    refs.forEach(ref => quantities.set(ref.locationId, Math.max(quantities.get(ref.locationId) ?? 0, ref.quantity)));
  }
  return [...quantities].map(([locationId, quantity]) => ({ locationId, quantity }));
}
export function equipmentForDay(day: ShootDay, data: ProductionData, scenes?: ProductionScene[]): EquipmentItem[] {
  const selection = mergeBookingQuantities(equipmentRefsForDay(day, data, scenes).map(row => ({ id: row.equipmentId, quantity: row.quantity })), bookingsForDay(day, data, 'equipment'));
  return selection.flatMap(ref => {
    const item = data.equipment.find(item => item.id === ref.id);
    return item ? [{ ...item, quantity: ref.quantity }] : [];
  });
}
export function missingDayEquipment(day: ShootDay, data: ProductionData, scenes?: ProductionScene[]): DayEquipment[] {
  return mergeBookingQuantities(equipmentRefsForDay(day, data, scenes).map(row => ({ id: row.equipmentId, quantity: row.quantity })), bookingsForDay(day, data, 'equipment'))
    .filter(ref => !data.equipment.some(item => item.id === ref.id)).map(ref => ({ equipmentId: ref.id, quantity: ref.quantity }));
}
export function locationsForDay(day: ShootDay, data: ProductionData, scenes?: ProductionScene[]): (RentalLocation & { quantity: number })[] {
  return mergeBookingQuantities(locationRefsForDay(day, data, scenes).map(row => ({ id: row.locationId, quantity: row.quantity })), bookingsForDay(day, data, 'location')).flatMap(ref => {
    const location = (data.locations ?? []).find(location => location.id === ref.id);
    return location ? [{ ...location, quantity: ref.quantity }] : [];
  });
}
export function missingDayLocations(day: ShootDay, data: ProductionData, scenes?: ProductionScene[]): DayLocationRental[] {
  return mergeBookingQuantities(locationRefsForDay(day, data, scenes).map(row => ({ id: row.locationId, quantity: row.quantity })), bookingsForDay(day, data, 'location'))
    .filter(ref => !(data.locations ?? []).some(location => location.id === ref.id)).map(ref => ({ locationId: ref.id, quantity: ref.quantity }));
}
export function setSceneResources(data: ProductionData, sceneId: string, patch: Partial<Omit<SceneResources, 'sceneId'>>): ProductionData {
  const existing = data.sceneResources?.find(ref => ref.sceneId === sceneId);
  const next = { ...existing, ...patch, sceneId };
  return { ...data, sceneResources: existing ? (data.sceneResources ?? []).map(ref => ref.sceneId === sceneId ? next : ref)
    : [...(data.sceneResources ?? []), next] };
}
export function removeSceneResources(data: ProductionData, sceneId: string): ProductionData {
  return { ...data, sceneResources: (data.sceneResources ?? []).filter(ref => ref.sceneId !== sceneId) };
}
export function sceneResourceWarnings(project: Project, ref: SceneResources): string[] {
  const data = project.production ?? emptyProduction(); const warnings: string[] = [];
  if (!project.blocks.some(block => block.id === ref.sceneId && block.type === 'scene')) warnings.push('Сцена назначения удалена или отсутствует. Назначения сохранены.');
  const missing = [
    ['актёров', ref.castIds?.filter(id => !data.roster.some(item => item.id === id)).length ?? 0],
    ['участников группы', ref.crewIds?.filter(id => !data.crew.some(item => item.id === id)).length ?? 0],
    ['оборудования', ref.equipment?.filter(item => !data.equipment.some(row => row.id === item.equipmentId)).length ?? 0],
    ['локаций', ref.locationRentals?.filter(item => !(data.locations ?? []).some(row => row.id === item.locationId)).length ?? 0],
  ] as const;
  missing.forEach(([label, count]) => { if (count) warnings.push(`В каталоге отсутствует назначенных ${label}: ${count}. Ссылки сохранены; отсутствующие ресурсы не включены в расчёт.`); });
  return warnings;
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
const storyboardSignatures = new WeakMap<StoryboardImage, { data: string; signature: string }>();
function storyboardSignature(image: StoryboardImage): string {
  const cached = storyboardSignatures.get(image);
  if (cached?.data === image.data) return cached.signature;
  const contentSignature = signature(image.data);
  storyboardSignatures.set(image, { data: image.data, signature: contentSignature });
  return contentSignature;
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
      signature: signature(JSON.stringify([block, ...content].map(b => [b.type, b.text]))), characters,
      shotIds: (project.director?.shots ?? []).filter(shot => shot.sceneId === block.id).map(shot => shot.id) });
  });
  return scenes;
}
export function sceneStatus(ref: ScheduledScene, scenes: ProductionScene[]): 'current' | 'changed' | 'deleted' {
  const current = scenes.find(scene => scene.blockId === ref.blockId);
  return !current ? 'deleted' : current.signature !== ref.sourceSignature ? 'changed' : 'current';
}
export function productionShots(project: Project): ProductionShot[] {
  const scenes = productionScenes(project);
  return groupDirectorShots(project).flatMap(group => group.shots).map((shot, index) => {
    const scene = scenes.find(scene => scene.blockId === shot.sceneId);
    return {
      shotId: shot.id, number: index + 1, sceneId: shot.sceneId, sceneNumber: scene?.number ?? null,
      sceneTitle: scene?.title ?? (shot.sceneId ? 'Исходная сцена удалена' : 'Кадр вне сцены'),
      description: shot.description,
      sourceSignature: signature(JSON.stringify({ sceneId: shot.sceneId, description: shot.description,
        framing: shot.framing, camera: shot.camera, movement: shot.movement, sound: shot.sound, duration: shot.duration,
        cells: Object.entries(shot.cells).sort(([a], [b]) => a.localeCompare(b)), storyboards: shot.storyboards.map(image => ({
          id: image.id, name: image.name, mimeType: image.mimeType, size: image.size, contentSignature: storyboardSignature(image),
        })) })),
      framing: shot.framing, camera: shot.camera, movement: shot.movement, sound: shot.sound,
      duration: shot.duration, characters: scene?.characters ?? [],
    };
  });
}
export function shotStatus(ref: ScheduledShot, shots: ProductionShot[]): 'current' | 'changed' | 'deleted' {
  const shot = shots.find(shot => shot.shotId === ref.shotId);
  return !shot ? 'deleted' : shot.sourceSignature !== ref.sourceSignature ? 'changed' : 'current';
}
export function shotsForDay(day: ShootDay, shots: ProductionShot[]): ProductionShot[] {
  return (day.shots ?? []).flatMap(ref => {
    const shot = shots.find(shot => shot.shotId === ref.shotId);
    return shot ? [shot] : [];
  });
}
export function getDayShotDuration(day: ShootDay, shots: ProductionShot[]): number {
  return shotsForDay(day, shots).reduce((sum, shot) => sum + shot.duration, 0);
}
function shotReference(shot: ProductionShot): ScheduledShot {
  return { shotId: shot.shotId, sourceDescription: shot.description, sourceSignature: shot.sourceSignature, start: '', end: '', notes: '' };
}
/** Follow moved scene assignments only for shots that were attached automatically. */
export function applySceneShotAssignments(project: Project, next: ProductionData): ProductionData {
  const previous = new Map((project.production?.days ?? []).flatMap(day => day.scenes.map(ref => [ref.blockId,day.id] as const)));
  const destination = new Map(next.days.flatMap(day => day.scenes.map(ref => [ref.blockId,day.id] as const)));
  if(previous.size===destination.size&&[...destination].every(([id,day])=>previous.get(id)===day))return next;
  const data = structuredClone(next);
  for (const [sceneId] of previous) {
    if (destination.has(sceneId)) continue;
    for (const day of data.days) {
      const moving = (day.shots ?? []).filter(ref => ref.sceneAssignmentId === sceneId);
      if (moving.length) {
        data.unassignedShots = [...(data.unassignedShots ?? []).filter(ref => !moving.some(row => row.shotId === ref.shotId)),...moving];
        day.shots = (day.shots ?? []).filter(ref => ref.sceneAssignmentId !== sceneId);
      }
    }
  }
  const sources = productionShots(project);
  for (const [sceneId,dayId] of destination) {
    if (previous.get(sceneId) === dayId) continue;
    const target = data.days.find(day => day.id === dayId)!;
    const linked = [...data.days.flatMap(day => day.shots ?? []),...(data.unassignedShots ?? [])].filter(ref => ref.sceneAssignmentId === sceneId);
    for (const ref of linked) {
      for (const day of data.days) day.shots = (day.shots ?? []).filter(row => row.shotId !== ref.shotId);
      data.unassignedShots = (data.unassignedShots ?? []).filter(row => row.shotId !== ref.shotId);
      target.shots = [...(target.shots ?? []),ref];
    }
    for (const shot of sources.filter(shot => shot.sceneId === sceneId)) {
      if (data.days.some(day => day.shots?.some(ref => ref.shotId === shot.shotId))) continue;
      const saved = data.unassignedShots?.find(ref => ref.shotId === shot.shotId);
      target.shots = [...(target.shots ?? []),{...(saved ?? shotReference(shot)),sceneAssignmentId:sceneId}];
      data.unassignedShots = (data.unassignedShots ?? []).filter(ref => ref.shotId !== shot.shotId);
    }
  }
  return data;
}
export function moveScheduledShot(data: ProductionData, shotId: string, dayId: string): ProductionData {
  if (!data.days.some(day => day.id === dayId)) return data;
  const from = data.days.find(day => day.shots?.some(ref => ref.shotId === shotId));
  const ref = from?.shots?.find(ref => ref.shotId === shotId);
  if (!from || !ref || from.id === dayId) return data;
  return { ...data, days: data.days.map(day => day.id === from.id ? { ...day, shots: (day.shots ?? []).filter(ref => ref.shotId !== shotId) }
    : day.id === dayId ? { ...day, shots: [...(day.shots ?? []), { ...ref, sceneAssignmentId: undefined }] } : day) };
}
export function removeScheduledShot(data: ProductionData, shotId: string): ProductionData {
  const ref = data.days.flatMap(day => day.shots ?? []).find(row => row.shotId === shotId);
  if (!ref) return data;
  return { ...data, unassignedShots: [...(data.unassignedShots ?? []).filter(row => row.shotId !== shotId), {...ref,sceneAssignmentId:undefined}], days: data.days.map(day => ({ ...day, shots: (day.shots ?? []).filter(row => row.shotId !== shotId) })) };
}
export function assignProductionShot(project: Project, shotId: string, dayId: string): ProductionData {
  const data = initializeProductionEquipment(project.production ?? emptyProduction());
  const assigned = data.days.some(day => day.shots?.some(ref => ref.shotId === shotId));
  if (assigned) return moveScheduledShot(data, shotId, dayId);
  const shot = productionShots(project).find(shot => shot.shotId === shotId);
  if (!shot || !data.days.some(day => day.id === dayId)) return data;
  return { ...data, unassignedShots: (data.unassignedShots ?? []).filter(ref => ref.shotId !== shotId), days: data.days.map(day => day.id === dayId ? { ...day, shots: [...(day.shots ?? []), {...(data.unassignedShots?.find(ref => ref.shotId === shotId) ?? shotReference(shot)),sceneAssignmentId:undefined}] } : day) };
}
/** Explicitly add only unassigned director shots, keeping every manual date, time and assignment. */
export function synchronizeProductionShots(project: Project): ProductionData {
  const data = structuredClone(initializeProductionEquipment(project.production ?? emptyProduction()));
  const shots = productionShots(project);
  const assigned = new Set(data.days.flatMap(day => (day.shots ?? []).map(ref => ref.shotId)));
  const missing = shots.filter(shot => !assigned.has(shot.shotId));
  if (missing.length && !data.days.length) data.days.push(createShootDay());
  for (const shot of missing) {
    const sceneDay = data.days.find(day => day.scenes.some(ref => ref.blockId === shot.sceneId));
    const target = sceneDay ?? data.days[data.days.length - 1];
    const ref = data.unassignedShots?.find(ref => ref.shotId === shot.shotId) ?? shotReference(shot);
    target.shots!.push(sceneDay ? {...ref,sceneAssignmentId:shot.sceneId!} : ref);
  }
  data.unassignedShots = (data.unassignedShots ?? []).filter(ref => !missing.some(shot => shot.shotId === ref.shotId));
  const represented = new Set(data.roster.map(member => characterKey(member.character)));
  for (const character of new Set(shots.flatMap(shot => shot.characters))) {
    if (!represented.has(character)) {
      data.roster.push({ id: unassignedCastId(character, data), character, actor: '', contact: '', call: '', rate: 0 });
      represented.add(character);
    }
  }
  return data;
}
/** Add only unplanned scenes and new cast entries. Manual dates, order and assignments survive. */
export function synchronizeProduction(project: Project): ProductionData {
  const data = structuredClone(initializeProductionEquipment(project.production ?? emptyProduction()));
  const scenes = productionScenes(project);
  const assigned = new Set(data.days.flatMap(day => day.scenes.map(scene => scene.blockId)));
  const missing = scenes.filter(scene => !assigned.has(scene.blockId));
  if (missing.length && !data.days.length) data.days.push(createShootDay());
  if (missing.length) data.days[data.days.length - 1].scenes.push(...missing.map(scene => data.unassignedScenes?.find(ref => ref.blockId === scene.blockId) ?? ({
    blockId: scene.blockId, sourceTitle: scene.title, sourceSignature: scene.signature, start: '', end: '', notes: '',
  })));
  data.unassignedScenes = (data.unassignedScenes ?? []).filter(ref => !missing.some(scene => scene.blockId === ref.blockId));
  const cast = new Set(data.roster.map(member => characterKey(member.character)));
  for (const name of new Set(scenes.flatMap(scene => scene.characters))) {
    if (!cast.has(name)) {
      data.roster.push({ id: unassignedCastId(name, data), character: name, actor: '', contact: '', call: '', rate: 0 });
      cast.add(name);
    }
  }
  return synchronizeProductionShots({...project,production:applySceneShotAssignments(project,data)});
}
function castForScene(scene: ProductionScene, data: ProductionData): CastMember[] {
  const ref = data.sceneResources?.find(ref => ref.sceneId === scene.blockId);
  if (ref?.castIds !== undefined) return ref.castIds.flatMap(id => {
    const member = data.roster.find(member => member.id === id); return member ? [member] : [];
  });
  const characters = new Set(scene.characters);
  const cast = data.roster.filter(member => characters.has(characterKey(member.character)));
  const represented = new Set(cast.map(member => characterKey(member.character)));
  for (const character of characters) {
    if (!represented.has(character)) cast.push({ id: unassignedCastId(character, data), character, actor: '', contact: '', call: '', rate: 0 });
  }
  return cast;
}
export function castForDay(day: ShootDay, data: ProductionData, scenes: ProductionScene[]): CastMember[] {
  const active = new Set(activeSceneIdsForDay(day, scenes));
  return [...new Map(scenes.filter(scene => active.has(scene.blockId)).flatMap(scene => castForScene(scene, data))
    .map(member => [member.id, member] as const)).values()];
}
export function crewForDay(day: ShootDay, data: ProductionData, scenes: ProductionScene[]): CrewMember[] {
  const active = activeSceneIdsForDay(day, scenes);
  if (!active.length) return data.crew;
  const ids = new Set(active.flatMap(sceneId => data.sceneResources?.find(ref => ref.sceneId === sceneId)?.crewIds
    ?? data.crew.map(member => member.id)));
  return data.crew.filter(member => ids.has(member.id));
}
export function resourcesForScene(project: Project, sceneId: string) {
  const data = project.production ?? emptyProduction();
  const scene = productionScenes(project).find(scene => scene.blockId === sceneId);
  const ref = data.sceneResources?.find(ref => ref.sceneId === sceneId) ?? { sceneId };
  const warnings = sceneResourceWarnings(project, ref);
  if (!scene) return { cast: [] as CastMember[], crew: [] as CrewMember[], equipment: [] as EquipmentItem[],
    locations: [] as (RentalLocation & { quantity: number })[], warnings };
  const crew = ref.crewIds === undefined ? data.crew : data.crew.filter(member => ref.crewIds!.includes(member.id));
  const equipment = (ref.equipment ?? []).flatMap(selected => {
    const item = data.equipment.find(item => item.id === selected.equipmentId); return item ? [{ ...item, quantity: selected.quantity }] : [];
  });
  const locations = (ref.locationRentals ?? []).flatMap(selected => {
    const location = data.locations?.find(location => location.id === selected.locationId); return location ? [{ ...location, quantity: selected.quantity }] : [];
  });
  return { cast: castForScene(scene, data), crew, equipment, locations, warnings };
}
export function dayCost(day: ShootDay, data: ProductionData, scenes: ProductionScene[]) {
  const cast = castForDay(day, data, scenes).reduce((sum, item) => sum + item.rate, 0);
  const crew = crewForDay(day, data, scenes).reduce((sum, item) => sum + item.rate, 0);
  const equipment = equipmentForDay(day, data, scenes).reduce((sum, item) => sum + item.rate * item.quantity, 0);
  const locations = locationsForDay(day, data, scenes).reduce((sum, location) => sum + location.rate * location.quantity, 0);
  const additional = (data.budgetItems ?? []).filter(item => item.dayId === day.id).reduce((sum, item) => sum + item.quantity * item.rate, 0);
  return { cast, crew, equipment, locations, additional, total: cast + crew + equipment + locations + additional };
}
export function productionCost(project: Project): number {
  return getBudgetSummary(project).planned.total;
}
function clockMinutes(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  return match && Number(match[1]) < 24 && Number(match[2]) < 60 ? Number(match[1]) * 60 + Number(match[2]) : null;
}
export function shiftHours(start: string, end: string): number {
  const from = clockMinutes(start); const to = clockMinutes(end);
  if (from === null || to === null) return 0;
  return ((to - from + 1440) % 1440) / 60;
}
export function productionCallTime(day: ShootDay, member: CastMember | CrewMember, kind: 'cast' | 'crew'): string {
  return day.callOverrides[member.id] ?? (kind === 'crew' ? day.crewCall || member.call || day.start : member.call || day.start);
}
export function shotWorkMinutes(shot: ScheduledShot): number { return Math.round(shiftHours(shot.start, shot.end) * 60); }
export function shotEndForDuration(start: string, minutes: number): string {
  const from = clockMinutes(start);
  if (from === null || !Number.isInteger(minutes) || minutes < 0 || minutes > 1439) return '';
  const end = (from + minutes) % 1440;
  return `${String(Math.floor(end / 60)).padStart(2,'0')}:${String(end % 60).padStart(2,'0')}`;
}
export function shotTimingWarning(shot: ScheduledShot): string {
  if (!shot.timing) return '';
  const total = shotWorkMinutes(shot), start = clockMinutes(shot.start), motor = clockMinutes(shot.timing.motor);
  if (start === null || !shot.end || !total) return 'Укажите начало и конец работы над кадром.';
  if (shot.timing.makeupMinutes + shot.timing.setupMinutes > total) return 'Перегрим и перестройка занимают больше общего времени кадра.';
  if (motor !== null && (motor - start + 1440) % 1440 >= total) return 'Время «Мотор» должно находиться внутри интервала работы над кадром.';
  return '';
}
export function shotTimingText(shot: ScheduledShot): string {
  return [`${shot.start || '—'} — ${shot.end || '—'}`,
    `Перегрим: ${shot.timing?.makeupMinutes ?? '—'} мин.`, `Перестройка: ${shot.timing?.setupMinutes ?? '—'} мин.`,
    `Мотор: ${shot.timing?.motor || '—'}`, `Всего: ${shot.start && shot.end ? shotWorkMinutes(shot) : '—'} мин.`,
    shotTimingWarning(shot)].filter(Boolean).join('\n');
}
export function getLunchWarning(day: ShootDay): string {
  if (!day.lunch) return '';
  const shiftStart = clockMinutes(day.start);
  const shiftDuration = Math.round(shiftHours(day.start, day.end) * 60);
  if (shiftStart === null || shiftDuration === 0) return 'Укажите начало и конец смены, чтобы учесть обед.';
  const lunchStart = clockMinutes(day.lunch.start); const lunchEnd = clockMinutes(day.lunch.end);
  if (lunchStart === null || lunchEnd === null) return 'Укажите начало и конец обеда.';
  const duration = ((lunchEnd - lunchStart + 1440) % 1440);
  if (!duration) return 'Начало и конец обеда совпадают. Укажите длительность перерыва.';
  const absoluteStart = lunchStart < shiftStart ? lunchStart + 1440 : lunchStart;
  if (absoluteStart < shiftStart || absoluteStart + duration > shiftStart + shiftDuration)
    return 'Обед должен целиком находиться внутри смены. Проверьте время и порядок начала и конца.';
  return '';
}
export function getLunchHours(day: ShootDay): number {
  if (!day.lunch || getLunchWarning(day)) return 0;
  return Math.max(0, Math.min(shiftHours(day.start, day.end), shiftHours(day.lunch.start, day.lunch.end)));
}
export function createLunchSlot(day: ShootDay): LunchSlot {
  const from = clockMinutes(day.start); const duration = Math.round(shiftHours(day.start, day.end) * 60);
  if (from === null || !duration) return { start: '13:00', end: '14:00', notes: '' };
  const length = Math.min(60, duration);
  const start = from + Math.floor((duration - length) / 2);
  const clock = (value: number) => `${String(Math.floor((value % 1440) / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
  return { start: clock(start), end: clock(start + length), notes: '' };
}
export function getProductionStatistics(project: Project) {
  const data = project.production ?? emptyProduction();
  const scenes = productionScenes(project);
  const refs = data.days.flatMap(day => day.scenes);
  const scheduled = new Set(refs.map(ref => ref.blockId));
  const current = new Set(scenes.map(scene => scene.blockId));
  const shots = productionShots(project);
  const shotRefs = data.days.flatMap(day => day.shots ?? []);
  const plannedShots = new Set(shotRefs.map(ref => ref.shotId));
  const currentShotIds = new Set(shots.map(shot => shot.shotId));
  const dates = data.days.map(day => day.date).filter(date => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const parsed = new Date(`${date}T00:00:00Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
  }).sort();
  const financials = getBudgetSummary(project);
  const budget = financials.planned;
  return {
    days: data.days.length, scheduledScenes: scheduled.size, currentScenes: scenes.length,
    currentScheduledScenes: [...scheduled].filter(id => current.has(id)).length,
    unplannedScenes: scenes.filter(scene => !scheduled.has(scene.blockId)).length,
    changedScenes: new Set(refs.filter(ref => sceneStatus(ref, scenes) === 'changed').map(ref => ref.blockId)).size,
    deletedScenes: [...scheduled].filter(id => !current.has(id)).length,
    plannedShots: plannedShots.size,
    scenesWithPlannedShots: new Set(shots.filter(shot => plannedShots.has(shot.shotId) && shot.sceneId && current.has(shot.sceneId))
      .map(shot => shot.sceneId)).size,
    unplannedShots: shots.filter(shot => !plannedShots.has(shot.shotId)).length,
    changedShots: new Set(shotRefs.filter(ref => shotStatus(ref, shots) === 'changed').map(ref => ref.shotId)).size,
    deletedShots: [...plannedShots].filter(id => !currentShotIds.has(id)).length,
    plannedShotDuration: shots.filter(shot => plannedShots.has(shot.shotId)).reduce((sum, shot) => sum + shot.duration, 0),
    cast: data.roster.length, crew: data.crew.length, equipmentCatalog: data.equipment.length, locationsCatalog: data.locations?.length ?? 0,
    equipmentSelectedUnits: data.days.reduce((sum, day) => sum + equipmentForDay(day, data, scenes).reduce((n, item) => n + item.quantity, 0), 0),
    locationRentalUnits: data.days.reduce((sum, day) => sum + locationsForDay(day, data, scenes).reduce((n, location) => n + location.quantity, 0), 0),
    sceneResourceAssignments: data.sceneResources?.length ?? 0,
    rentalBookings: data.resourceBookings?.length ?? 0,
    resourcesReceived: (data.resourceBookings ?? []).filter(row => row.status === 'received').length,
    resourcesReturned: (data.resourceBookings ?? []).filter(row => row.status === 'returned').length,
    orphanSceneResourceAssignments: (data.sceneResources ?? []).filter(ref => !current.has(ref.sceneId)).length,
    totalHours: Math.round(data.days.reduce((sum, day) => sum + shiftHours(day.start, day.end), 0) * 100) / 100,
    lunchHours: Math.round(data.days.reduce((sum, day) => sum + getLunchHours(day), 0) * 100) / 100,
    workingHours: Math.round(data.days.reduce((sum, day) => sum + Math.max(0, shiftHours(day.start, day.end) - getLunchHours(day)), 0) * 100) / 100,
    dateStart: dates[0] ?? '', dateEnd: dates[dates.length - 1] ?? '', budget, actual: financials.actual,
  };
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
function validResourceIds(value: unknown): boolean {
  return Array.isArray(value) && value.every(id => typeof id === 'string' && !!id) && new Set(value).size === value.length;
}
function validSceneResources(value: unknown): value is SceneResources[] {
  return Array.isArray(value) && value.every(ref => record(ref) && typeof ref.sceneId === 'string' && !!ref.sceneId
    && (ref.castIds === undefined || validResourceIds(ref.castIds)) && (ref.crewIds === undefined || validResourceIds(ref.crewIds))
    && (ref.equipment === undefined || (Array.isArray(ref.equipment) && ref.equipment.every(item => record(item)
      && typeof item.equipmentId === 'string' && !!item.equipmentId && amount(item.quantity))
      && new Set(ref.equipment.map(item => item.equipmentId)).size === ref.equipment.length))
    && (ref.locationRentals === undefined || (Array.isArray(ref.locationRentals) && ref.locationRentals.every(item => record(item)
      && typeof item.locationId === 'string' && !!item.locationId && amount(item.quantity))
      && new Set(ref.locationRentals.map(item => item.locationId)).size === ref.locationRentals.length)))
    && new Set(value.map(ref => ref.sceneId)).size === value.length;
}
const validCustomValues = (value: unknown) => value === undefined || (record(value) && Object.values(value).every(item => typeof item === 'string'));
export function validateProduction(value: unknown): ProductionData {
  if (!record(value) || !['days', 'roster', 'crew', 'equipment'].every(key => Array.isArray(value[key])))
    throw new Error('Повреждены данные съёмочного плана.');
  if (value.customFields !== undefined && (!Array.isArray(value.customFields) || !value.customFields.every(field => record(field) && strings(field, ['id', 'name']) && ['day','scene','shot'].includes(String(field.target))) || !uniqueIds(value.customFields as Record<string,unknown>[]))) throw new Error('Повреждены дополнительные поля КПП.');
  const { days, roster, crew, equipment } = value as unknown as ProductionData;
  const locations = (value.locations === undefined ? [] : value.locations) as unknown;
  const sceneResources = value.sceneResources === undefined ? [] : value.sceneResources;
  const resourceBookings = validateResourceBookings(value.resourceBookings);
  if (!validSceneResources(sceneResources)) throw new Error('Повреждены назначения съёмочных ресурсов на сцены.');
  const budgetItems = validateBudgetItems(value.budgetItems === undefined ? [] : value.budgetItems);
  const actualExpenses = validateActualExpenses(value.actualExpenses === undefined ? [] : value.actualExpenses);
  if (new Set([...budgetItems, ...actualExpenses].map(row => row.id)).size !== budgetItems.length + actualExpenses.length)
    throw new Error('В смете и фактических расходах повторяются идентификаторы записей.');
  const ids = new Set<string>();
  const shotIds = new Set<string>();
  if ((value.unassignedScenes !== undefined && !Array.isArray(value.unassignedScenes)) || (value.unassignedShots !== undefined && !Array.isArray(value.unassignedShots))) throw new Error('Повреждены неназначенные сцены или кадры.');
  const backlogDay: ShootDay = { id: 'backlog', date: '', start: '', end: '', location: '', address: '', notes: '', callNotes: '', callOverrides: {}, scenes: (value.unassignedScenes ?? []) as ScheduledScene[], shots: (value.unassignedShots ?? []) as ScheduledShot[] };
  const validDays = [...days,backlogDay].every(day => record(day) && strings(day, ['id', 'date', 'start', 'end', 'location', 'address', 'notes', 'callNotes']) && validCustomValues(day.customValues)
    && (day.crewCall === undefined || (typeof day.crewCall === 'string' && (day.crewCall === '' || clockMinutes(day.crewCall) !== null)))
    && Array.isArray(day.scenes) && day.scenes.every(ref => {
      if (!record(ref) || !validCustomValues(ref.customValues) || !strings(ref, ['blockId', 'sourceTitle', 'sourceSignature', 'start', 'end', 'notes']) || ids.has(ref.blockId as string)) return false;
      ids.add(ref.blockId as string); return true;
    }) && record(day.callOverrides) && Object.values(day.callOverrides).every(v => typeof v === 'string')
    && (day.lunch === undefined || (record(day.lunch) && strings(day.lunch, ['start', 'end', 'notes'])))
    && (day.equipmentMode === undefined || ['day', 'scenes'].includes(day.equipmentMode))
    && (day.locationRentalsMode === undefined || ['day', 'scenes'].includes(day.locationRentalsMode))
    && (day.equipment === undefined || (Array.isArray(day.equipment)
      && day.equipment.every(ref => record(ref) && typeof ref.equipmentId === 'string' && !!ref.equipmentId && amount(ref.quantity))
      && new Set(day.equipment.map(ref => ref.equipmentId)).size === day.equipment.length))
    && (day.locationRentals === undefined || (Array.isArray(day.locationRentals)
      && day.locationRentals.every(ref => record(ref) && typeof ref.locationId === 'string' && !!ref.locationId && amount(ref.quantity))
      && new Set(day.locationRentals.map(ref => ref.locationId)).size === day.locationRentals.length))
    && (day.shots === undefined || (Array.isArray(day.shots) && day.shots.every(ref => {
      if (!record(ref) || (ref.sceneAssignmentId !== undefined && (typeof ref.sceneAssignmentId !== 'string' || !ref.sceneAssignmentId)) || !validCustomValues(ref.customValues) || !strings(ref, ['shotId', 'sourceDescription', 'sourceSignature', 'start', 'end', 'notes'])
        || !ref.shotId || shotIds.has(ref.shotId as string)) return false;
      if (ref.timing !== undefined && (!record(ref.timing) || !amount(ref.timing.makeupMinutes) || !Number.isInteger(ref.timing.makeupMinutes) || Number(ref.timing.makeupMinutes) > 1439 || !amount(ref.timing.setupMinutes) || !Number.isInteger(ref.timing.setupMinutes) || Number(ref.timing.setupMinutes) > 1439 || typeof ref.timing.motor !== 'string' || (ref.timing.motor !== '' && clockMinutes(ref.timing.motor) === null))) return false;
      shotIds.add(ref.shotId as string); return true;
    }))));
  if (!validDays || !uniqueIds(days as unknown as Record<string, unknown>[])
    || !roster.every(row => record(row) && strings(row, ['id', 'character', 'actor', 'contact', 'call']) && amount(row.rate))
    || !crew.every(row => record(row) && strings(row, ['id', 'role', 'name', 'contact', 'call']) && amount(row.rate))
    || !equipment.every(row => record(row) && strings(row, ['id', 'name']) && amount(row.rate) && amount(row.quantity))
    || !Array.isArray(locations) || !locations.every(row => record(row) && strings(row, ['id', 'name', 'address']) && amount(row.rate))
    || !uniqueIds(locations as Record<string, unknown>[])
    || ![roster, crew, equipment].every(rows => uniqueIds(rows as unknown as Record<string, unknown>[]))
    || new Set([...roster, ...crew].map(row => row.id)).size !== roster.length + crew.length)
    throw new Error('Повреждены дни, участники или оборудование съёмочного плана.');
  return initializeProductionEquipment({ ...structuredClone(value) as unknown as ProductionData, budgetItems, actualExpenses, resourceBookings,
    sceneResources: structuredClone(sceneResources) });
}

export interface ProductionSection extends ReportSection {}
export interface ProductionReport { title: string; subtitle: string; sections: ProductionSection[] }
const currency = (value: number) => `${value.toLocaleString('ru-RU')} ₽`;
export function productionReport(project: Project, mode: 'schedule' | 'calls', dayId?: string, onlySelectedDay = false): ProductionReport {
  const data = project.production ?? emptyProduction();
  const scenes = productionScenes(project);
  const shots = productionShots(project);
  const financials = mode === 'schedule' ? getBudgetSummary(project) : undefined;
  const days = mode === 'calls' || onlySelectedDay ? data.days.filter(day => day.id === dayId) : data.days;
  if (!days.length) throw new Error('Добавьте съёмочный день для экспорта.');
  const sections: ProductionSection[] = [];
  days.forEach(day => {
    const sectionStart = sections.length;
    const number = data.days.indexOf(day) + 1;
    if (mode === 'calls') {
      sections.push({ heading: 'ВЫЗОВ НА СМЕНУ', kind: 'summary', rows: [
        ['Вызов группы', day.crewCall || day.start || 'Не назначено'], ['Начало смены', day.start || 'Не назначено'], ['Смена / дата', `${number} · ${day.date || 'Дата не назначена'}`],
        ['Место сбора', day.location || 'Не назначено'], ['Адрес', day.address || 'Не указан'],
        ['Окончание смены', day.end || 'Не назначено'],
      ] });
      const callTime = (member: CastMember | CrewMember) => productionCallTime(day, member, 'character' in member ? 'cast' : 'crew');
      // Chronological call order is for the report only; production assignments remain unchanged.
      const byCall = (a: CastMember | CrewMember, b: CastMember | CrewMember) => (callTime(a) || '99:99').localeCompare(callTime(b) || '99:99');
      sections.push({ heading: 'Вызов актёров', kind: 'calls', header: true, rows: [['Вызов', 'Актёр', 'Персонаж', 'Контакт'],
        ...castForDay(day, data, scenes).sort(byCall).map(member => [callTime(member) || 'Не назначен', member.actor || 'Не назначен', member.character, member.contact])] });
      sections.push({ heading: 'Вызов съёмочной группы', kind: 'calls', header: true, rows: [['Вызов', 'Имя', 'Должность', 'Контакт'],
        ...crewForDay(day, data, scenes).sort(byCall).map(member => [callTime(member) || 'Не назначен', member.name, member.role, member.contact])] });
      if (day.callNotes) sections.push({ heading: 'Важные указания для группы', rows: [[day.callNotes]] });
    }
    if (mode === 'schedule') {
    sections.push({ heading: `День ${number} · ${day.date || 'Дата не назначена'}`, rows: [
      ['Смена', `${day.start || '—'} — ${day.end || '—'}`], ['Вызов группы', day.crewCall || day.start || '—'], ['Локация', day.location || '—'],
      ['Адрес', day.address || '—'], ['Примечания', day.notes || '—'],
    ] });
    } else if (day.notes) sections.push({ heading: 'Примечания к смене', rows: [[day.notes]] });
    const dayFields = productionFields(data, 'day');
    if (dayFields.length) sections.push({ heading: 'Дополнительные поля смены', rows: dayFields.map(field => [field.name, day.customValues?.[field.id] ?? '']) });
    if (day.lunch) {
      const warning = getLunchWarning(day);
      sections.push({ heading: 'Обед · перерыв для группы', kind: 'break', rows: [['Время перерыва', `${day.lunch.start || '—'} — ${day.lunch.end || '—'}`],
        ['Примечания', day.lunch.notes || '—'], ['Длительность, часов', String(getLunchHours(day))],
        ...(warning ? [['Проверьте время', `${warning} Перерыв не вычтен из рабочего времени.`]] : [])] });
    }
    const sceneFields = productionFields(data, 'scene'), shotFields = productionFields(data, 'shot');
    sections.push({ heading: 'Сцены', rows: [['№', 'Время', 'Сцена', 'Примечания', ...sceneFields.map(field => field.name)], ...day.scenes.map(ref => {
      const scene = scenes.find(s => s.blockId === ref.blockId);
      const status = sceneStatus(ref, scenes);
      return [scene ? String(scene.number) : '—', `${ref.start || '—'} — ${ref.end || '—'}`,
        `${scene?.title ?? ref.sourceTitle}${status === 'deleted' ? ' [удалена из сценария]' : status === 'changed' ? ' [изменена]' : ''}`, ref.notes, ...sceneFields.map(field => ref.customValues?.[field.id] ?? '')];
    })] });
    if (day.shots?.length) {
      sections.push({ heading: 'Кадры смены', rows: [['Кадр / описание', 'Исходная сцена', 'Время', 'Крупность / камера', 'Длит., с', 'Примечания', ...shotFields.map(field => field.name)],
        ...day.shots.map(ref => {
          const shot = shots.find(shot => shot.shotId === ref.shotId);
          const status = shotStatus(ref, shots);
          return [`${shot ? `№ ${shot.number}` : '—'}${status === 'deleted' ? ' [кадр удалён]' : status === 'changed' ? ' [кадр изменён]' : ''}\n${shot?.description ?? ref.sourceDescription}`,
            shot ? `${shot.sceneNumber ? `№ ${shot.sceneNumber} · ` : ''}${shot.sceneTitle}` : '—', shotTimingText(ref),
            shot ? [shot.framing, shot.camera, shot.movement].filter(Boolean).join('\n') : '—', shot ? String(shot.duration) : '—',
            [ref.notes, shot?.sound ? `Звук: ${shot.sound}` : ''].filter(Boolean).join('\n'), ...shotFields.map(field => ref.customValues?.[field.id] ?? '')];
        })] });
      sections.push({ heading: 'Хронометраж выбранных кадров', rows: [['Суммарная длительность, секунд', String(getDayShotDuration(day, shots))]] });
    }
    const rentals = locationsForDay(day, data, scenes);
    sections.push({ heading: 'Арендованные локации', rows: mode === 'calls'
      ? [['Наименование', 'Адрес'], ...rentals.map(location => [location.name, location.address])]
      : [['Наименование / адрес', 'Единиц аренды', '₽ / единицу', 'Стоимость'], ...rentals.map(location =>
        [[location.name, location.address].filter(Boolean).join('\n'), String(location.quantity), currency(location.rate), currency(location.rate * location.quantity)])] });
    if (mode === 'calls') {
      sections.push({ heading: 'Оборудование', rows: [['Наименование', 'Количество'], ...equipmentForDay(day, data, scenes).map(item => [item.name, String(item.quantity)])] });
    } else {
      sections.push({ heading: 'Оборудование смены', rows: [['Наименование', 'Количество', '₽ / единицу', 'Стоимость'],
        ...equipmentForDay(day, data, scenes).map(item => [item.name, String(item.quantity), currency(item.rate), currency(item.rate * item.quantity)])] });
      sections.push({ heading: 'Группа смены', rows: [['Должность', 'Имя', 'Ставка'],
        ...crewForDay(day, data, scenes).map(member => [member.role, member.name, currency(member.rate)])] });
      const cost = dayCost(day, data, scenes);
      sections.push({ heading: 'Дополнительные статьи смены', rows: [['Статья / категория', 'Количество', '₽ / единицу', 'Стоимость / примечания'],
        ...(data.budgetItems ?? []).filter(item => item.dayId === day.id).map(item => [
          `${item.name || 'Без названия'}\n${budgetCategoryLabel(item.category)}`, String(item.quantity), currency(item.rate), `${currency(item.quantity * item.rate)}\n${item.notes}`])] });
      sections.push({ heading: 'Расчёт смены', rows: [['Актёры', currency(cost.cast)], ['Группа', currency(cost.crew)],
        ['Оборудование', currency(cost.equipment)], ['Аренда локаций', currency(cost.locations)], ['Дополнительные статьи', currency(cost.additional)], ['Всего', currency(cost.total)]] });
      sections.push({ heading: 'Фактические расходы смены', rows: [['Дата', 'Статья / категория', 'Сумма / статус', 'Примечания'],
        ...(data.actualExpenses ?? []).filter(expense => expense.dayId === day.id).map(expense => [expense.date,
          `${expense.name || 'Без названия'}\n${budgetCategoryLabel(expense.category)}`, `${currency(expense.amount)}\n${expense.paid ? 'Оплачено' : 'Не оплачено'}`, expense.notes])] });
      const actualDay = financials!.days.find(row => row.dayId === day.id)!;
      sections.push({ heading: 'План и факт смены', rows: [['План', currency(actualDay.planned)], ['Факт', currency(actualDay.actual)],
        ['Оплачено', currency(actualDay.paid)], ['Не оплачено', currency(actualDay.unpaid)], ['Отклонение (факт − план)', currency(actualDay.variance)]] });
    }
    const missing = missingDayEquipment(day, data, scenes);
    if (missing.length) sections.push({ heading: 'Требует уточнения', rows: [[`Из каталога удалено назначенных позиций оборудования: ${missing.length}. Они не включены в стоимость.`]] });
    const missingLocations = missingDayLocations(day, data, scenes);
    if (missingLocations.length) sections.push({ heading: 'Требует уточнения', rows: [[`Из каталога удалено арендованных локаций: ${missingLocations.length}. Они не включены в стоимость.`]] });
    const resourceWarnings = activeSceneIdsForDay(day, scenes).flatMap(sceneId => {
      const ref = data.sceneResources?.find(ref => ref.sceneId === sceneId);
      return ref ? sceneResourceWarnings(project, ref) : [];
    });
    if (resourceWarnings.length) sections.push({ heading: 'Назначения сцен: требует уточнения', rows: [...new Set(resourceWarnings)].map(message => [message]) });
    for (const section of sections.slice(sectionStart)) {
      const add = (row: number, column: number, key: string, text: string, suffix = '', prefix = '') => {
        if (!project.textFormats?.[key]) return;
        section.formats ??= {}; section.formats[row] ??= {};
        section.formats[row][column] = [...(prefix ? [{text:prefix}] : []), ...fieldTextRuns(project,key,text), ...(suffix ? [{text:suffix}] : [])];
      };
      if (section.heading === 'Важные указания для группы') add(0,0,`production:${day.id}:callNotes`,day.callNotes);
      if (section.heading === 'Примечания к смене') add(0,0,`production:${day.id}:notes`,day.notes);
      if (section.heading.startsWith('День ')) add(4,1,`production:${day.id}:notes`,day.notes);
      if (section.heading === 'Сцены') day.scenes.forEach((ref,index) => add(index+1,3,`production:${day.id}:${ref.blockId}:notes`,ref.notes));
      if (section.heading === 'Кадры смены') (day.shots ?? []).forEach((ref,index) => {
        const sound = shots.find(shot => shot.shotId === ref.shotId)?.sound;
        add(index+1,5,`production:${day.id}:${ref.shotId}:notes`,ref.notes,sound ? `${ref.notes ? '\n' : ''}Звук: ${sound}` : '');
      });
      if (section.heading === 'Дополнительные поля смены') dayFields.forEach((field,index) => add(index,1,`production:${day.id}:custom:${field.id}`,day.customValues?.[field.id] ?? ''));
      if (section.heading === 'Сцены') day.scenes.forEach((ref,row) => sceneFields.forEach((field,column) => add(row+1,column+4,`production:${day.id}:${ref.blockId}:custom:${field.id}`,ref.customValues?.[field.id] ?? '')));
      if (section.heading === 'Кадры смены') (day.shots ?? []).forEach((ref,row) => shotFields.forEach((field,column) => add(row+1,column+6,`production:${day.id}:${ref.shotId}:custom:${field.id}`,ref.customValues?.[field.id] ?? '')));
      if (section.heading === 'Обед · перерыв для группы' && day.lunch) add(1,1,`production:${day.id}:lunch:notes`,day.lunch.notes);
      if (section.heading === 'Дополнительные статьи смены') (data.budgetItems ?? []).filter(item => item.dayId === day.id).forEach((item,index) => add(index+1,3,`budget:${item.id}:notes`,item.notes,'',`${currency(item.quantity*item.rate)}\n`));
      if (section.heading === 'Фактические расходы смены') (data.actualExpenses ?? []).filter(item => item.dayId === day.id).forEach((item,index) => add(index+1,3,`budget:${item.id}:notes`,item.notes));
    }
  });
  if (mode === 'schedule' && !onlySelectedDay) {
    const selectedCast = [...new Map(data.days.flatMap(day => castForDay(day, data, scenes)).map(member => [member.id, member] as const)).values()];
    const selectedCrew = [...new Map(data.days.flatMap(day => crewForDay(day, data, scenes)).map(member => [member.id, member] as const)).values()];
    sections.push({ heading: 'Выбранные актёры и ставки', rows: [['Персонаж', 'Актёр', '₽ / смена'],
      ...selectedCast.map(member => [member.character, member.actor || 'Не назначен', currency(member.rate)])] });
    sections.push({ heading: 'Съёмочная группа и ставки', rows: [['Должность', 'Имя', '₽ / смена'],
      ...selectedCrew.map(member => [member.role, member.name, currency(member.rate)])] });
    const knownDays = new Set(data.days.map(day => day.id));
    sections.push({ heading: 'Дополнительные статьи проекта без смены', rows: [['Статья / категория', 'Количество', '₽ / единицу', 'Стоимость / примечания'],
      ...(data.budgetItems ?? []).filter(item => item.dayId === null || !knownDays.has(item.dayId)).map(item => [
        `${item.name || 'Без названия'}\n${budgetCategoryLabel(item.category)}`, String(item.quantity), currency(item.rate), `${currency(item.quantity * item.rate)}\n${item.notes}`])] });
    sections.push({ heading: 'Фактические расходы проекта без смены', rows: [['Дата', 'Статья / категория', 'Сумма / статус', 'Примечания'],
      ...(data.actualExpenses ?? []).filter(expense => expense.dayId === null || !knownDays.has(expense.dayId)).map(expense => [expense.date,
        `${expense.name || 'Без названия'}\n${budgetCategoryLabel(expense.category)}`, `${currency(expense.amount)}\n${expense.paid ? 'Оплачено' : 'Не оплачено'}`, expense.notes])] });
    for (const [heading,items,planned] of [
      ['Дополнительные статьи проекта без смены',(data.budgetItems ?? []).filter(item => item.dayId === null || !knownDays.has(item.dayId)),true],
      ['Фактические расходы проекта без смены',(data.actualExpenses ?? []).filter(item => item.dayId === null || !knownDays.has(item.dayId)),false],
    ] as const) {
      const section=sections.find(section => section.heading === heading)!;
      items.forEach((item,index) => { const key=`budget:${item.id}:notes`; if(!project.textFormats?.[key]) return;
        section.formats ??= {}; section.formats[index+1] = {3:[...(planned && 'quantity' in item ? [{text:`${currency(item.quantity*item.rate)}\n`}] : []), ...fieldTextRuns(project,key,item.notes)]};
      });
    }
    const budget = financials!.planned;
    sections.push({ heading: 'Бюджет КПП', rows: [['Актёры', currency(budget.cast)], ['Группа', currency(budget.crew)],
      ['Оборудование', currency(budget.equipment)], ['Аренда локаций', currency(budget.locations)], ['Дополнительные статьи', currency(budget.additional)], ['Итого по проекту', currency(budget.total)],
      ['Фактические расходы', currency(financials!.actual.total)], ['Оплачено', currency(financials!.actual.paid)], ['Не оплачено', currency(financials!.actual.unpaid)],
      ['Отклонение (факт − план)', currency(financials!.actual.variance)],
      ['Основа расчёта', 'Назначения актёров и группы объединяются без повторов внутри смены. У наследуемого оборудования и аренды берётся максимальное количество по сценам. Явные назначения смены имеют приоритет. Дополнительные проектные статьи учитываются один раз. Оплата отмечается вручную.']] });
    if (financials!.warnings.length) sections.push({ heading: 'Требует уточнения', rows: financials!.warnings.map(message => [message]) });
  }
  // Only fixed schema indices are numeric; custom fields always remain text.
  const numericColumns: Record<string, number[]> = {
    'Кадры смены': [4], 'Арендованные локации': mode === 'calls' ? [] : [1, 2, 3],
    'Оборудование': [1], 'Оборудование смены': [1, 2, 3], 'Группа смены': [2],
    'Дополнительные статьи смены': [1, 2], 'Дополнительные статьи проекта без смены': [1, 2],
    'Выбранные актёры и ставки': [2], 'Съёмочная группа и ставки': [2],
  };
  const numericRows: Record<string, number[]> = {
    'Обед · перерыв для группы': [2], 'Хронометраж выбранных кадров': [0],
    'Расчёт смены': [0, 1, 2, 3, 4, 5], 'План и факт смены': [0, 1, 2, 3, 4],
    'Бюджет КПП': [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  };
  return { title: mode === 'calls' ? 'Вызывной лист' : 'Календарно-постановочный план', subtitle: project.title,
    sections: sections.map(section => ({ ...section,
      numericColumns: numericColumns[section.heading], numericRows: numericRows[section.heading],
      header: section.header ?? (section.rows[0]?.length > 2 || ['Арендованные локации', 'Оборудование'].includes(section.heading)),
      kind: section.kind ?? (section.heading.includes('уточнения') ? 'warning' : section.heading.startsWith('День ') ? 'day' : undefined),
    })) };
}
export async function exportProductionDocx(project: Project, mode: 'schedule' | 'calls', dayId?: string) {
  const report = productionReport(project, mode, dayId);
  const document = new Document({ title: report.title, creator: 'КИНОКИТ', styles: { default: { document: { run: { font: 'Arial', size: 20 } } } }, sections: [{
    properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 850, right: 850, bottom: 850, left: 850 } } },
    footers: { default: reportDocxFooter(report.subtitle) },
    children: [...reportDocxTitle(report.title, report.subtitle), ...report.sections.flatMap(reportDocxSection)],
  }] });
  const url = URL.createObjectURL(await Packer.toBlob(document));
  const link = window.document.createElement('a');
  link.href = url; link.download = `${project.title.replace(/[<>:"/\\|?*]/g, '_') || 'КИНОКИТ'} — ${report.title}.docx`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function printProduction(project: Project, mode: 'schedule' | 'calls', dayId?: string): void {
  const report = productionReport(project, mode, dayId);
  const printWindow = window.open('', '_blank', 'width=1000,height=800');
  if (!printWindow) throw new Error('Разрешите всплывающие окна для печати КПП и вызывных листов.');
  printWindow.document.write(reportHtml(report.title, report.subtitle, report.sections));
  printWindow.document.close(); printWindow.focus();
}
