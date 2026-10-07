import { useEffect, useRef, useState } from 'react';
import type { Project } from './domain';
import { SharedSession, parseSnapshot, sharingRequest, fetchShared, rememberOwner, rememberedOwner, type Access, type Snapshot } from './sharing';

export interface InitialShared { access: Access; snapshot: Snapshot }
export function useSharing(project:Project, apply:(p:Project)=>void, initial?:InitialShared) {
  const session=useRef<SharedSession|null>(null);
  const applyRef=useRef(apply); applyRef.current=apply;
  const projectRef=useRef(project); projectRef.current=project;
  const [status,setStatus]=useState('Локальный проект');
  const [,refresh]=useState(0);
  const notify=()=>refresh(value=>value+1);
  const attach=(access:Access,snapshot:Snapshot)=>{
    session.current?.stop(); session.current=new SharedSession(access,snapshot,p=>applyRef.current(p),setStatus,notify); session.current.start(); notify();
  };
  useEffect(()=>{if(initial)attach(initial.access,initial.snapshot);return()=>session.current?.stop();},[]);
  const detach=()=>{session.current?.stop();session.current=null;setStatus('Локальный проект');notify();};
  const publish=async()=>{
    const sent=projectRef.current;
    const value=await sharingRequest<Snapshot&{ownerToken:string}>('/rooms',undefined,'POST',{project:sent});
    const access={roomId:value.roomId,token:value.ownerToken};
    try { rememberOwner(sent.id,access); } catch { if(projectRef.current.id===sent.id){attach(access,parseSnapshot(value));setStatus('Проект опубликован. Хранилище недоступно: сохраните ссылку владельца отдельно.');if(projectRef.current!==sent)session.current?.edit(projectRef.current);}return; }
    if(projectRef.current.id!==sent.id)return;
    attach(access,parseSnapshot(value));
    if(projectRef.current!==sent)session.current?.edit(projectRef.current);
  };
  const reconnect=async()=>{
    const access=rememberedOwner(project.id); if(!access)throw new Error('В этом браузере нет сохранённого доступа владельца.');
    const snapshot=await fetchShared(access); if(projectRef.current.id!==project.id)return; attach(access,snapshot);
    // Keep locally saved work until the owner explicitly resolves stale copies.
    if(JSON.stringify(projectRef.current)!==JSON.stringify(snapshot.project)) {session.current!.pending=projectRef.current;session.current!.conflict=snapshot;setStatus('Локальная копия отличается от серверной');notify();}
  };
  return {session:session.current,status,publish,reconnect,detach,edit:(next:Project)=>session.current?.edit(next),hasOwner:!!rememberedOwner(project.id)};
}
