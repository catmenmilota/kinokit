import { useEffect, useState } from 'react';
import App from './App';
import AccountPanel from './AccountPanel';
import { fetchShared, type Access, type Snapshot } from './sharing';
import { downloadProject } from './io';
import './sharing.css';

function Reader({initial,access}:{initial:Snapshot;access:Access}) {
  const [snapshot,setSnapshot]=useState(initial); const [error,setError]=useState('');
  useEffect(()=>{let alive=true;const timer=setInterval(()=>{void fetchShared(access).then(next=>{if(alive){setSnapshot(next);setError('');}}).catch(e=>{if(alive)setError(`Нет обновлений: ${e.message}`);});},2500);return()=>{alive=false;clearInterval(timer);};},[access]);
  const p=snapshot.project;
  return <main className="shared-reader"><header><h1>{p.title}</h1><p>Просмотр · версия {snapshot.revision}</p><button onClick={()=>downloadProject(p)}>Скачать проект</button><a href={location.pathname}>Мои проекты</a>{error&&<p role="status">{error}</p>}</header><article className={`screenplay continuous ${p.strictFormatting?'strict-format':''}`} data-text-align={p.scriptAlignment??'left'}><div className="script-document">{p.blocks.map(block=><p key={block.id} className={`type-${block.type}`}>{(block.runs??[{text:block.text}]).map((run,i)=><span key={i} style={p.strictFormatting?undefined:{fontWeight:run.bold?'bold':undefined,fontStyle:run.italic?'italic':undefined,textDecoration:run.underline?'underline':undefined,background:run.highlight?'#49c5d655':undefined}}>{run.text}</span>)}</p>)}</div></article></main>;
}
export default function SharedEntry({access}:{access:Access}) {
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null);const [error,setError]=useState('');
  const load=async()=>{try{setSnapshot(await fetchShared(access));setError('');}catch(e){setError(e instanceof Error?e.message:String(e));}};
  useEffect(()=>{void load();},[access]);
  if(snapshot?.permission==='view') return <Reader initial={snapshot} access={access}/>;
  if(snapshot) return <App initialShared={{access,snapshot}}/>;
  return <main className="sharing-entry"><h1>Общий проект KinoKIT</h1><p role="status">{error||'Подключение…'}</p><AccountPanel onChange={()=>void load()}/><button onClick={()=>void load()}>Повторить подключение</button><a href={location.pathname}>Мои проекты</a></main>;
}
