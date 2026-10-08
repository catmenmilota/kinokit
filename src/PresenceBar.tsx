import {SHARE_SCOPES} from './sharing';
import type {PresencePeer} from './presence';
export default function PresenceBar({peers,onFollow}:{peers:PresencePeer[];onFollow?:(peer:PresencePeer)=>void}){
  return <div className="presence-bar" aria-label="Участники проекта"><span className="presence-label">В проекте</span>{!peers.length&&<small>Сейчас только вы</small>}{peers.map(peer=><button key={peer.sessionId} className="presence-peer" style={{borderColor:peer.color}} onClick={()=>onFollow?.(peer)} disabled={!onFollow} title={`${peer.name} · ${SHARE_SCOPES[peer.tab as keyof typeof SHARE_SCOPES]??peer.tab}${peer.blockId?' · в тексте':''}`}><span style={{background:peer.color}}>{peer.name.slice(0,1).toUpperCase()}</span><b>{peer.name}</b><small>{SHARE_SCOPES[peer.tab as keyof typeof SHARE_SCOPES]??peer.tab}</small></button>)}</div>;
}
