import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import SharedEntry from './SharedEntry';
import AccountPanel from './AccountPanel';
import { readShareUrl } from './sharing';
import LandingPage from './LandingPage';
import { recordVisit } from './visits';

function Root(){
  const [hash,setHash]=React.useState(location.hash);
  React.useEffect(()=>{recordVisit(hash.startsWith('#share/')?'share':hash==='#app'?'home':'landing');},[hash]);
  React.useEffect(()=>{const update=()=>setHash(location.hash);window.addEventListener('hashchange',update);return()=>window.removeEventListener('hashchange',update);},[]);
  const access=React.useMemo(()=>{try{return readShareUrl();}catch{return null;}},[hash]);
  if(access)return <SharedEntry access={access}/>;
  if(hash.startsWith('#register/'))return <main className="sharing-entry"><h1>Приглашение в KinoKIT</h1><AccountPanel/><a href="#app">Открыть KinoKIT</a></main>;
  if(hash==='#app')return <App/>;
  return <LandingPage onOpen={()=>{location.hash='app';}}/>;
}
ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><Root/></React.StrictMode>);
