import {useEffect,useRef,useState} from 'react';
import {roomPath,sharingRequest,type Access} from './sharing';
export interface PresenceLocation {tab:string;blockId?:string;from?:number;to?:number}
export interface PresencePeer extends PresenceLocation {sessionId:string;name:string;color:string;updatedAt:number}
const COLORS=['#49c5d6','#b58be9','#eea65b','#7cc685','#e784a4','#77a9ed'];
export function usePresence(access:Access|undefined,location:PresenceLocation,displayName?:string){
  const [sessionId]=useState(()=>crypto.randomUUID());
  const [color]=useState(()=>COLORS[Math.floor(Math.random()*COLORS.length)]);
  const [name,setNameState]=useState(()=>{try{return localStorage.getItem('kinokit.presence-name')||'Гость';}catch{return 'Гость';}});
  const [peers,setPeers]=useState<PresencePeer[]>([]);const [error,setError]=useState('');
  const current=useRef({...location,name});current.current={...location,name:displayName||name,...(location.blockId?{from:location.from??0,to:location.to??location.from??0}:{})};
  const refresh=useRef<()=>Promise<void>>(async()=>{});
  const setName=(value:string)=>{const next=value.trim().slice(0,80)||'Гость';setNameState(next);try{localStorage.setItem('kinokit.presence-name',next);}catch{/* Optional preference. */}};
  useEffect(()=>{
    setPeers([]);setError('');if(!access)return;
    let alive=true;let busy=false;let queued=false;const path=`${roomPath(access)}/presence`;
    const withdraw=()=>{void sharingRequest(`${path}/${sessionId}`,access,'DELETE').catch(()=>{});};
    const heartbeat=async()=>{
      if(!alive||document.hidden)return;if(busy){queued=true;return;}busy=true;
      try{const result=await sharingRequest<{peers:PresencePeer[]}>(path,access,'POST',{sessionId,color,...current.current});if(alive){setPeers(result.peers.filter(peer=>peer.sessionId!==sessionId&&/^#[a-f0-9]{6}$/i.test(peer.color)&&Date.now()-peer.updatedAt<20000));setError('');}}
      catch(e){if(alive){setPeers([]);setError(e instanceof Error?e.message:String(e));}}finally{busy=false;if(queued&&alive){queued=false;void heartbeat();}}
    };
    refresh.current=heartbeat;
    const visibility=()=>{if(document.hidden){withdraw();setPeers([]);}else void heartbeat();};
    void heartbeat();const timer=setInterval(()=>void heartbeat(),5000);
    document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',withdraw);
    return()=>{alive=false;refresh.current=async()=>{};clearInterval(timer);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',withdraw);withdraw();};
  },[access?.roomId,access?.token,sessionId,color]);
  useEffect(()=>{const timer=setTimeout(()=>void refresh.current(),350);return()=>clearTimeout(timer);},[location.tab,location.blockId,location.from,location.to,name,displayName]);
  return {peers,error,name,setName};
}
