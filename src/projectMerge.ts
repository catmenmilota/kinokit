import { synchronizeCharacters, validateProject, type Project, type ScriptBlock } from './domain';
import { reconcileCommentAnchors } from './review';

type ObjectValue=Record<string,unknown>;
const object=(v:unknown):v is ObjectValue=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const equal=(a:unknown,b:unknown):boolean=>{
  if(a===b)return true;
  if(Array.isArray(a)&&Array.isArray(b))return a.length===b.length&&a.every((item,i)=>equal(item,b[i]));
  if(object(a)&&object(b)){const keys=new Set([...Object.keys(a),...Object.keys(b)]);return [...keys].every(key=>equal(a[key],b[key]));}
  return false;
};
function textChange(base:string,next:string){
  let from=0;while(from<base.length&&from<next.length&&base[from]===next[from])from++;
  let to=base.length,end=next.length;while(to>from&&end>from&&base[to-1]===next[end-1]){to--;end--;}
  return {from,to,text:next.slice(from,end)};
}
function mergeText(base:string,local:string,remote:string):string|null{
  const l=textChange(base,local),r=textChange(base,remote);
  if(l.from===r.from||Math.max(l.from,r.from)<Math.min(l.to,r.to)
    ||(l.from===l.to&&r.from<l.from&&l.from<r.to)
    ||(r.from===r.to&&l.from<r.from&&r.from<l.to))return null;
  const first=l.from<r.from?l:r,second=first===l?r:l;
  return base.slice(0,first.from)+first.text+base.slice(first.to,second.from)+second.text+base.slice(second.to);
}

export function describeMergeConflict(path:string,project:Project):string{
  const blockId=path.match(/^Проект\.blocks\[([^\]]+)\]/)?.[1];
  if(blockId){const block=project.blocks.find(item=>item.id===blockId);return block?`Текст, оформление или удаление блока «${block.text.slice(0,70)||'Пустой блок'}»`:'Удалённый блок сценария';}
  if(path.startsWith('Проект.blocks'))return 'Порядок блоков сценария';
  if(path.startsWith('Проект.comments'))return 'Комментарии к сценарию';
  if(path.startsWith('Проект.characters'))return 'Карточки персонажей';
  if(path.startsWith('Проект.shooting'))return 'Журнал съёмки и монтажные листы';
  if(path.startsWith('Проект.production'))return 'Съёмочный план, ресурсы или расходы';
  if(path.startsWith('Проект.director'))return 'Режиссёрский сценарий';
  if(path.startsWith('Проект.planning'))return 'Заметки или задачи';
  if(path.startsWith('Проект.development'))return 'Разработка и настройки проекта';
  if(path.startsWith('Проект.versions'))return 'Версии сценария';
  if(path==='Проект.title')return 'Название проекта';
  return 'Данные проекта или права доступа';
}
const plainBlock=(v:ObjectValue)=>!v.bold&&!v.italic&&!v.underline&&(!v.runs||(Array.isArray(v.runs)&&v.runs.every(run=>object(run)&&!run.bold&&!run.italic&&!run.underline&&!run.highlight)));
const idArray=(v:unknown[]):v is ObjectValue[]=>v.every(item=>object(item)&&typeof item.id==='string'&&!!item.id)&&new Set(v.map(item=>(item as ObjectValue).id)).size===v.length;

/** Conservative three-way merge; an unresolved branch never becomes a saved project. */
export function mergeProjects(base:Project,local:Project,remote:Project):{project:Project|null;conflicts:string[]}{
  const conflicts:string[]=[];
  const fail=(path:string,value:unknown)=>{conflicts.push(path);return value;};
  function merge(b:unknown,l:unknown,r:unknown,path:string):unknown{
    if(equal(l,r))return l;
    if(equal(b,l))return r;
    if(equal(b,r))return l;
    if(l===undefined||r===undefined)return fail(path,l);
    if(Array.isArray(l)&&Array.isArray(r)&&(b===undefined||Array.isArray(b))&&idArray(l)&&idArray(r)&&idArray((b??[]) as unknown[])){
      const original=(b??[]) as ObjectValue[];
      const bm=new Map(original.map(v=>[v.id,v])),lm=new Map(l.map(v=>[v.id,v])),rm=new Map(r.map(v=>[v.id,v]));
      const values=new Map<unknown,unknown>();
      for(const id of new Set([...bm.keys(),...lm.keys(),...rm.keys()])){const value=merge(bm.get(id),lm.get(id),rm.get(id),`${path}[${id}]`);if(value!==undefined)values.set(id,value);}
      const kept=new Set([...bm.keys()].filter(id=>values.has(id)));
      const baseOrder=original.map(v=>v.id).filter(id=>kept.has(id));
      const localOrder=l.map(v=>v.id).filter(id=>kept.has(id)),remoteOrder=r.map(v=>v.id).filter(id=>kept.has(id));
      const localMoved=!equal(localOrder,baseOrder),remoteMoved=!equal(remoteOrder,baseOrder);
      if(localMoved&&remoteMoved&&!equal(localOrder,remoteOrder))return fail(`${path}.порядок`,l);
      // Reordering alongside concurrent insertions is ambiguous: keep an explicit conflict.
      const hasNew=(list:ObjectValue[])=>list.some(item=>!bm.has(item.id));
      if((localMoved&&hasNew(r))||(remoteMoved&&hasNew(l)))return fail(`${path}.порядок`,l);
      const primary=localMoved?l:r,secondary=localMoved?r:l;
      const order=primary.map(v=>v.id).filter(id=>values.has(id));
      for(let i=0;i<secondary.length;i++){
        const id=secondary[i].id;if(!values.has(id)||order.includes(id))continue;
        const following=secondary.slice(i+1).find(item=>order.includes(item.id));
        if(following)order.splice(order.indexOf(following.id),0,id);else order.push(id);
      }
      return order.map(id=>values.get(id));
    }
    if(object(l)&&object(r)&&(b===undefined||object(b))){
      const before=(b??{}) as ObjectValue;
      // Text and inline runs form one value. Merge unformatted disjoint edits only.
      if(typeof before.text==='string'&&typeof l.text==='string'&&typeof r.text==='string'&&typeof l.type==='string'&&typeof r.type==='string'){
        const plain=plainBlock(before)&&plainBlock(l)&&plainBlock(r);
        const bContent=plain?{text:before.text}:{text:before.text,runs:before.runs,bold:before.bold,italic:before.italic,underline:before.underline};
        const lContent=plain?{text:l.text}:{text:l.text,runs:l.runs,bold:l.bold,italic:l.italic,underline:l.underline};
        const rContent=plain?{text:r.text}:{text:r.text,runs:r.runs,bold:r.bold,italic:r.italic,underline:r.underline};
        let content: ObjectValue;
        if(equal(lContent,rContent))content=lContent;
        else if(equal(bContent,lContent))content=rContent;
        else if(equal(bContent,rContent))content=lContent;
        else if(plain&&!equal(l.text,before.text)&&!equal(r.text,before.text)){
          const text=mergeText(before.text,l.text,r.text);if(text===null)return fail(`${path}.текст`,l);
          content={text,runs:text?[{text}]:[]};
        }else return fail(`${path}.текст или форматирование`,l);
        const out:ObjectValue={...content};
        for(const key of new Set([...Object.keys(before),...Object.keys(l),...Object.keys(r)])){
          if(['text','runs','bold','italic','underline'].includes(key))continue;
          const value=merge(before[key],l[key],r[key],`${path}.${key}`);if(value!==undefined)out[key]=value;
        }
        return out;
      }
      const out:ObjectValue={};
      for(const key of new Set([...Object.keys(before),...Object.keys(l),...Object.keys(r)])){
        if(key==='updatedAt'&&typeof l[key]==='string'&&typeof r[key]==='string'){out[key]=(l[key] as string)>(r[key] as string)?l[key]:r[key];continue;}
        const value=merge(before[key],l[key],r[key],`${path}.${key}`);if(value!==undefined)out[key]=value;
      }
      return out;
    }
    return fail(path,l);
  }
  const merged=merge(base,local,remote,'Проект') as Project;
  if(conflicts.length)return {project:null,conflicts};
  try{
    // A quote is retained, but ambiguity about its new range is never silently accepted.
    const comments=merged.comments.map(comment=>{
      const fromRemote=remote.comments.find(item=>item.id===comment.id);
      const fromLocal=local.comments.find(item=>item.id===comment.id);
      const origin=equal(comment,fromRemote)?remote.blocks:equal(comment,fromLocal)?local.blocks:base.blocks;
      return reconcileCommentAnchors([comment],origin,merged.blocks as ScriptBlock[])[0];
    });
    return {project:validateProject(synchronizeCharacters({...merged,comments})),conflicts:[]};
  }catch{return {project:null,conflicts:['Проект.структура после объединения']};}
}
