import { validateProject, type Project } from './domain';
import { mergeProjects } from './projectMerge';

export type Permission = 'owner'|'edit'|'view';
export interface Access { roomId: string; token?: string }
export const SHARE_SCOPES = {script:'Сценарий',development:'Разработка',director:'Режиссёрский сценарий',schedule:'КПП и вызывные',production:'Съёмочные ресурсы',shooting:'Продакшен и монтажные листы',budget:'Смета',notes:'Заметки',tasks:'Задачи',statistics:'Статистика'} as const;
export type ShareScope = keyof typeof SHARE_SCOPES;
export interface Snapshot { roomId: string; revision: number; project: Project; permission: Permission; scopes?: ShareScope[] }
export interface SharedLink { linkId: string; permission: 'view'|'edit'; createdAt: string; url?: string; scopes?: ShareScope[]; name?: string }
export interface Member { accountId: string; email: string; name: string; permission: 'view'|'edit' }
export class SharingError extends Error {
  constructor(message: string, public status: number, public snapshot?: Snapshot) { super(message); }
}
export async function sharingRequest<T>(path: string, access?: Access, method='GET', body?: unknown): Promise<T> {
  const headers: Record<string,string> = {};
  if (access?.token) headers.Authorization=`Bearer ${access.token}`;
  if (body !== undefined) headers['Content-Type']='application/json';
  const response=await fetch(`/api${path}`,{method,headers,credentials:'same-origin',cache:'no-store',body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  if (response.status===204) return undefined as T;
  const data=await response.json().catch(()=>{throw new Error('Сервер совместной работы недоступен или вернул неверный ответ.');});
  if (!response.ok) throw new SharingError(data.error??'Не удалось выполнить запрос.',response.status,response.status===409?parseSnapshot(data):undefined);
  return data as T;
}
export function parseSnapshot(value: Snapshot): Snapshot {
  if (!value || !Number.isSafeInteger(value.revision) || value.revision<1 || !['owner','edit','view'].includes(value.permission)) throw new Error('Некорректная версия совместного проекта.');
  if(value.scopes!==undefined&&(!Array.isArray(value.scopes)||!value.scopes.length||value.scopes.some(scope=>!Object.hasOwn(SHARE_SCOPES,scope))||value.permission!=='view'))throw new Error('Некорректные права общего проекта.');
  return {...value,project:validateProject(value.project)};
}
export const roomPath=(access: Access)=>`/rooms/${encodeURIComponent(access.roomId)}`;
export async function fetchShared(access: Access): Promise<Snapshot> { return parseSnapshot(await sharingRequest<Snapshot>(roomPath(access),access)); }
export function shareUrl(access: Access): string {
  return `${location.origin}${location.pathname}#share/${encodeURIComponent(access.roomId)}${access.token?`/${encodeURIComponent(access.token)}`:''}`;
}
export function readShareUrl(): Access|null {
  const match=location.hash.match(/^#share\/([^/]+)(?:\/([^/]+))?$/);
  return match?{roomId:decodeURIComponent(match[1]),token:match[2]?decodeURIComponent(match[2]):undefined}:null;
}
const OWNER_KEY='kinokit.shared-owners.v1';
export function forgetOwnerAccess(roomId: string): void {
  const all=JSON.parse(localStorage.getItem(OWNER_KEY)??'{}');
  for(const [key,value] of Object.entries(all)) if((value as Access)?.roomId===roomId) delete all[key];
  localStorage.setItem(OWNER_KEY,JSON.stringify(all));
}
export function rememberedOwner(projectId: string): Access|null {
  try { const all=JSON.parse(localStorage.getItem(OWNER_KEY)??'{}'); const value=all[projectId]; return value&&typeof value.roomId==='string'&&typeof value.token==='string'?value:null; } catch { return null; }
}
export function rememberOwner(projectId: string, access: Access): void {
  const all=JSON.parse(localStorage.getItem(OWNER_KEY)??'{}'); all[projectId]=access; localStorage.setItem(OWNER_KEY,JSON.stringify(all));
}

// Optimistic whole-project revisions: conflicts are explicit, never last-writer-wins.
export class SharedSession {
  pending: Project|null=null;
  conflict: Snapshot|null=null;
  conflictPaths: string[]=[];
  snapshot: Snapshot;
  private busy=false;
  private stopped=false;
  private timer: ReturnType<typeof setTimeout>|undefined;
  private interval: ReturnType<typeof setInterval>|undefined;
  constructor(public access: Access, snapshot: Snapshot, private apply:(p:Project)=>void, private notify:(status:string)=>void, private changed:()=>void) { this.snapshot=snapshot; }
  start() { this.interval=setInterval(()=>{void this.tick();},2500); this.notify('Подключено к общему проекту'); }
  stop() { this.stopped=true; clearTimeout(this.timer); clearInterval(this.interval); }
  edit(project: Project) {
    if(this.snapshot.permission==='view'||this.stopped) return;
    this.pending=structuredClone(project); this.notify(this.conflict?'Конфликт: ваши изменения сохранены в открытой вкладке':'Отправка изменений…');
    clearTimeout(this.timer); this.timer=setTimeout(()=>{void this.tick();},700);
  }
  private receiveConcurrent(next:Snapshot){
    if(!this.pending)return;
    const result=next.permission==='view'?{project:null,conflicts:['Доступ изменён на просмотр']}:mergeProjects(this.snapshot.project,this.pending,next.project);
    if(result.project){
      this.snapshot=next;this.pending=result.project;this.conflict=null;this.conflictPaths=[];
      this.apply(result.project);this.notify('Независимые правки объединены. Отправка изменений…');
      clearTimeout(this.timer);this.timer=setTimeout(()=>{void this.tick();},0);
    }else{this.conflict=next;this.conflictPaths=result.conflicts;this.notify('Есть пересекающиеся правки: выберите вариант');}
    this.changed();
  }
  async tick() {
    if(this.busy||this.stopped||this.conflict) return;
    this.busy=true;
    try {
      const sent=this.pending;
      if(sent&&this.snapshot.permission==='view') {this.notify('Доступ изменён на просмотр. Сохраните локальную копию ваших правок.');return;}
      const next=sent?parseSnapshot(await sharingRequest<Snapshot>(roomPath(this.access),this.access,'PUT',{revision:this.snapshot.revision,project:sent})):await fetchShared(this.access);
      if(this.stopped) return;
      // An edit made while GET was in flight cannot be overwritten by that GET.
      if(!sent&&this.pending) {
        if(next.revision!==this.snapshot.revision) this.receiveConcurrent(next);
        return;
      }
      const previousRevision=this.snapshot.revision;
      this.snapshot=next;
      if(sent&&this.pending===sent) this.pending=null;
      if(!this.pending&&(sent||next.revision!==previousRevision)) this.apply(next.project);
      this.notify(this.pending?'Отправка изменений…':'Все изменения сохранены на сервере'); this.changed();
    } catch(error) {
      if(this.stopped) return;
      if(error instanceof SharingError&&error.status===409&&error.snapshot) this.receiveConcurrent(error.snapshot);
      else this.notify(`Нет синхронизации: ${error instanceof Error?error.message:String(error)}. Текст остаётся в этой вкладке.`);
    } finally { this.busy=false; }
  }
  acceptRemote() { if(!this.conflict) return; this.snapshot=this.conflict; this.pending=null; this.conflict=null;this.conflictPaths=[]; this.apply(this.snapshot.project); this.changed(); this.notify('Открыта версия сервера'); }
  keepLocal() { if(!this.conflict) return; this.snapshot=this.conflict; this.conflict=null;this.conflictPaths=[]; this.changed(); void this.tick(); }
}
