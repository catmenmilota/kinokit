import { TableLayoutScope } from './ReorderableTable';
import { useEffect, useState } from 'react';
import App from './App';
import AccountPanel from './AccountPanel';
import { fetchShared, SHARE_SCOPES, type ShareScope, type Access, type Snapshot } from './sharing';
import { downloadProject } from './io';
import SharedView from './sharedViews';
import {usePresence,type PresencePeer} from './presence';
import PresenceBar from './PresenceBar';
import GuestIdentity, { useGuestIdentity } from './GuestIdentity';
import { useRememberSharedProject } from './availableProjects';
import './sharing.css';

function Reader({initial,access}:{initial:Snapshot;access:Access}) {
  const [snapshot,setSnapshot]=useState(initial); const [error,setError]=useState('');
  const [scope,setScope]=useState<ShareScope>(initial.scopes?.[0]??'script');const [blockId,setBlockId]=useState<string>();
  const allowed=snapshot.scopes??Object.keys(SHARE_SCOPES) as ShareScope[];
  const currentScope=allowed.includes(scope)?scope:allowed[0];
  const identity=useGuestIdentity(snapshot.permission==='view'?access:undefined);
  const availableProject=useRememberSharedProject(snapshot.permission==='view'?access:undefined,identity.accountId);
  const presence=usePresence(identity.access,{tab:currentScope,blockId:currentScope==='script'?blockId:undefined},identity.name);
  const follow=(peer:PresencePeer)=>{if(!allowed.includes(peer.tab as ShareScope))return;setScope(peer.tab as ShareScope);if(peer.blockId){setBlockId(peer.blockId);setTimeout(()=>document.getElementById(`reader-block-${peer.blockId}`)?.scrollIntoView({block:'center',behavior:'smooth'}),100);}};
  useEffect(()=>{let alive=true;const timer=setInterval(()=>{void fetchShared(access).then(next=>{if(alive){setSnapshot(next);setError('');}}).catch(e=>{if(alive)setError(`Нет обновлений: ${e.message}`);});},2500);return()=>{alive=false;clearInterval(timer);};},[access]);
  const p=snapshot.project;
  if(snapshot.permission!=='view')return <App initialShared={{access,snapshot}}/>;
  return <TableLayoutScope id={p.id}><main className="shared-reader">{identity.prompt&&<GuestIdentity onConfirm={identity.confirm}/>}<header>{availableProject.error&&<p role="status">{availableProject.error} <button onClick={availableProject.retry}>Повторить</button></p>}<h1>{p.title}</h1><p>Общий проект · Только чтение · версия {snapshot.revision}</p>{!snapshot.scopes&&<button onClick={()=>downloadProject(p)}>Скачать проект</button>}<a href={location.pathname}>Мои проекты</a><PresenceBar peers={presence.peers} onFollow={follow}/>{presence.error&&<small role="status">Участники временно недоступны: {presence.error}</small>}<nav className="shared-tabs" aria-label="Доступные разделы">{allowed.map(key=><button key={key} aria-current={currentScope===key?'page':undefined} onClick={()=>{setScope(key);setBlockId(undefined);}}>{SHARE_SCOPES[key]}</button>)}</nav>{error&&<p role="status">{error}</p>}</header><SharedView snapshot={snapshot} scope={currentScope} onBlock={setBlockId} peers={presence.peers}/></main></TableLayoutScope>;
}
export default function SharedEntry({access}:{access:Access}) {
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null);const [error,setError]=useState('');
  const load=async()=>{try{setSnapshot(await fetchShared(access));setError('');}catch(e){setError(e instanceof Error?e.message:String(e));}};
  useEffect(()=>{void load();},[access]);
  if(snapshot?.permission==='view') return <Reader initial={snapshot} access={access}/>;
  if(snapshot) return <App initialShared={{access,snapshot}}/>;
  return <main className="sharing-entry"><h1>Общий проект КИНОКИТ</h1><p role="status">{error||'Подключение…'}</p><AccountPanel onChange={()=>void load()}/><button onClick={()=>void load()}>Повторить подключение</button><a href={location.pathname}>Мои проекты</a></main>;
}
