import { validateProject, type Project } from './domain';

export interface HistoryChange { path: string; before: string; after: string }
export interface HistoryEntry {
  id: string; projectId: string; createdAt: string; label: string;
  kind: 'baseline'|'change'|'checkpoint'|'restore'; author: string;
  sections: string[]; details: HistoryChange[]; project: Project;
}
export interface HistoryResult { entries: HistoryEntry[]; error?: string }
const labels: Record<string,string> = {title:'Название',blocks:'Сценарий',characters:'Персонажи',comments:'Комментарии',versions:'Старые версии',development:'Разработка',production:'КПП, ресурсы и смета',director:'Режиссёрский сценарий',planning:'Заметки и задачи',shooting:'Продакшен',textFormats:'Форматирование',screenplayExport:'Экспорт',strictFormatting:'Шаблон',scriptAlignment:'Выравнивание',screenplayView:'Вид сценария',text:'Текст',name:'Имя',description:'Описание',notes:'Заметки',profile:'Профиль',type:'Тип',id:'Идентификатор'};
export function historyPathLabel(path: string): string { return path.split('.').map(part=>labels[part]??part).join(' / '); }
function flatten(value: unknown, path='', out: Record<string,string>={}): Record<string,string> {
  if (Array.isArray(value)) {
    if(!value.length) out[path]='[]';
    value.forEach((item,index)=>flatten(item,`${path}.${item&&typeof item==='object'&&'id' in item ? String(item.id) : index}`,out));
    // The order of stable entities is also part of the project.
    if(value.some(item=>item&&typeof item==='object'&&'id' in item))out[`${path}.порядок`]=value.map(item=>item?.id??'').join(', ');
  } else if(value&&typeof value==='object') {
    const entries=Object.entries(value); if(!entries.length)out[path]='{}';
    for(const [key,child] of entries)if(key!=='updatedAt')flatten(child,path?`${path}.${key}`:key,out);
  } else if(value!==undefined)out[path]=value===null?'null':String(value);
  return out;
}
export function diffProjectHistory(before: Project, after: Project): HistoryChange[] {
  const a=flatten(before),b=flatten(after);
  return [...new Set([...Object.keys(a),...Object.keys(b)])].filter(path=>a[path]!==b[path]).map(path=>({path,before:a[path]??'',after:b[path]??''}));
}
let database: Promise<IDBDatabase>|undefined;
function db(): Promise<IDBDatabase> {
  if(!database)database=new Promise((resolve,reject)=>{
    const request=indexedDB.open('kinokit.project-history.v1',1);
    request.onupgradeneeded=()=>{const store=request.result.createObjectStore('entries',{keyPath:'id'});store.createIndex('projectId','projectId');};
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>{database=undefined;reject(request.error);};
    request.onblocked=()=>{database=undefined;reject(new Error('Хранилище истории заблокировано другой вкладкой.'));};
  });
  return database;
}
function failure(error: unknown): string {return `История не сохранена: ${error instanceof Error?error.message:String(error)}. Текущий проект остаётся доступен. Освободите место в хранилище браузера.`;}
export async function listProjectHistory(projectId: string): Promise<HistoryResult> {
  try {const database=await db();return await new Promise((resolve,reject)=>{const request=database.transaction('entries').objectStore('entries').index('projectId').getAll(projectId);request.onsuccess=()=>resolve({entries:(request.result as HistoryEntry[]).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||b.id.localeCompare(a.id))});request.onerror=()=>reject(request.error);});}
  catch(error){return {entries:[],error:failure(error)};}
}
async function store(entries: HistoryEntry[]): Promise<void>{const database=await db();await new Promise<void>((resolve,reject)=>{const transaction=database.transaction('entries','readwrite');for(const entry of entries)transaction.objectStore('entries').add(entry);transaction.oncomplete=()=>resolve();transaction.onerror=()=>reject(transaction.error);transaction.onabort=()=>reject(transaction.error);});window.dispatchEvent(new Event('kinokit-history-change'));}
let lastTimestamp=0;
function entry(project:Project,label:string,kind:HistoryEntry['kind'],details:HistoryChange[]):HistoryEntry{lastTimestamp=Math.max(Date.now(),lastTimestamp+1);return{id:crypto.randomUUID(),projectId:project.id,createdAt:new Date(lastTimestamp).toISOString(),label,kind,author:'Этот браузер',sections:[...new Set(details.map(detail=>labels[detail.path.split('.')[0]]??detail.path.split('.')[0]))],details,project:structuredClone(project)};}
let queue: Promise<unknown>=Promise.resolve();
function queued(operation:()=>Promise<HistoryResult>):Promise<HistoryResult>{const result=queue.then(operation,operation);queue=result;return result;}
const initialized=new Set<string>();
async function hasHistory(projectId:string):Promise<boolean>{if(initialized.has(projectId))return true;const database=await db();const count=await new Promise<number>((resolve,reject)=>{const request=database.transaction('entries').objectStore('entries').index('projectId').count(projectId);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});if(count>0)initialized.add(projectId);return count>0;}
export function recordProjectHistory(before:Project,next:Project,label?:string,kind:HistoryEntry['kind']='change'):Promise<HistoryResult>{
  // Capture immediately: the asynchronous queue must never read a later mutation.
  const previous=structuredClone(before),current=structuredClone(next);
  return queued(async()=>{try{const exists=await hasHistory(current.id),details=diffProjectHistory(previous,current);if(!details.length&&exists)return{entries:[]};const records:HistoryEntry[]=[];if(!exists)records.push(entry(previous,'До начала журнала','baseline',[]));if(details.length){const summary=[...new Set(details.map(detail=>labels[detail.path.split('.')[0]]??detail.path.split('.')[0]))].join(', ');records.push(entry(current,label??`Изменено: ${summary}`,kind,details));}await store(records);initialized.add(current.id);return{entries:records.reverse()};}catch(error){return{entries:[],error:failure(error)};}
  });
}
export function checkpointProjectHistory(project:Project,name:string):Promise<HistoryResult>{const snapshot=structuredClone(project);return queued(async()=>{const history=await listProjectHistory(snapshot.id);if(history.error)return history;try{const saved=entry(snapshot,name.trim()||'Именованный снимок','checkpoint',[]);await store([saved]);return{entries:[saved,...history.entries]};}catch(error){return{...history,error:failure(error)};}});}
export async function getProjectHistory(projectId:string,id:string):Promise<Project|null>{const history=await listProjectHistory(projectId);if(history.error)throw new Error(history.error);const snapshot=history.entries.find(item=>item.id===id);return snapshot?validateProject(structuredClone(snapshot.project)):null;}
export function restoreProjectHistory(current:Project,snapshot:Project):Project{return {...validateProject(structuredClone(snapshot)),id:current.id,updatedAt:new Date().toISOString()};}
export async function deleteProjectHistory(projectId:string):Promise<void>{
  const operation=queue.then(async()=>{const database=await db();await new Promise<void>((resolve,reject)=>{
    const transaction=database.transaction('entries','readwrite');const cursor=transaction.objectStore('entries').index('projectId').openCursor(IDBKeyRange.only(projectId));
    cursor.onsuccess=()=>{const row=cursor.result;if(row){row.delete();row.continue();}};
    transaction.oncomplete=()=>resolve();transaction.onerror=()=>reject(transaction.error);transaction.onabort=()=>reject(transaction.error);
  });initialized.delete(projectId);window.dispatchEvent(new Event('kinokit-history-change'));});queue=operation.catch(()=>{});await operation;
}
