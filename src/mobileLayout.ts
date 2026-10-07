import { useEffect, useState, type RefObject } from 'react';

export function useMobileLayout(manageViewport=true): boolean {
  const [mobile,setMobile]=useState(()=>window.matchMedia('(max-width: 760px)').matches);
  useEffect(()=>{
    const media=window.matchMedia('(max-width: 760px)');
    const changed=()=>setMobile(media.matches);
    media.addEventListener('change',changed);
    if(!manageViewport)return()=>media.removeEventListener('change',changed);
    const viewport=window.visualViewport;
    let baseline=window.innerHeight;
    const size=()=>{
      const height=viewport?.height??window.innerHeight;
      if(height>baseline)baseline=height;
      document.documentElement.style.setProperty('--mobile-viewport-height',`${height}px`);
      const focused=document.activeElement;
      const editing=focused instanceof HTMLElement&&(focused.isContentEditable||focused.matches('input,textarea,select'));
      document.documentElement.dataset.mobileKeyboard=String(media.matches&&editing&&(viewport?.scale??1)<1.1&&height<baseline-150);
    };
    const orientation=()=>{baseline=window.innerHeight;size();};
    size();viewport?.addEventListener('resize',size);window.addEventListener('resize',size);
    document.addEventListener('focusin',size);document.addEventListener('focusout',size);window.addEventListener('orientationchange',orientation);
    return()=>{media.removeEventListener('change',changed);viewport?.removeEventListener('resize',size);window.removeEventListener('resize',size);document.removeEventListener('focusin',size);document.removeEventListener('focusout',size);window.removeEventListener('orientationchange',orientation);};
  },[manageViewport]);
  return mobile;
}

export function useMobileDialog(open:boolean,ref:RefObject<HTMLElement|null>,close:()=>void,returnFocus?:RefObject<HTMLElement|null>):void {
  useEffect(()=>{
    if(!open||!ref.current)return;
    const previous=returnFocus?.current??document.activeElement as HTMLElement|null;
    const panel=ref.current;
    const focusable=()=>[...panel.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),textarea:not(:disabled),select:not(:disabled),[tabindex="0"]')].filter(el=>el.getClientRects().length>0);
    focusable()[0]?.focus();
    const key=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){event.preventDefault();close();return;}
      if(event.key!=='Tab')return;
      const items=focusable();const first=items[0];const last=items.at(-1);
      if(!first){event.preventDefault();return;}
      if(event.shiftKey&&(document.activeElement===first||!panel.contains(document.activeElement))){event.preventDefault();last?.focus();}
      else if(!event.shiftKey&&(document.activeElement===last||!panel.contains(document.activeElement))){event.preventDefault();first.focus();}
    };
    document.addEventListener('keydown',key);
    return()=>{document.removeEventListener('keydown',key);if(previous?.isConnected)previous.focus({preventScroll:true});};
  },[open,ref]); // The close action only sets the dialog's boolean state.
}
