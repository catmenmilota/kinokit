import { useEffect, useRef, useState, type ReactNode } from 'react';

/** A second scrollbar above long tables, synchronized with native table scrolling. */
export default function HorizontalTableScroll({children,label}:{children:ReactNode;label:string}) {
  const table=useRef<HTMLDivElement>(null), rail=useRef<HTMLDivElement>(null);
  const [size,setSize]=useState({content:0,viewport:0});
  useEffect(()=>{
    const host=table.current;if(!host)return;
    const measure=()=>{setSize({content:host.scrollWidth,viewport:host.clientWidth});if(rail.current)rail.current.scrollLeft=host.scrollLeft;};
    const observer=new ResizeObserver(measure);observer.observe(host);if(host.firstElementChild)observer.observe(host.firstElementChild);
    measure();return()=>observer.disconnect();
  },[children]);
  const sync=(from:HTMLDivElement,to:HTMLDivElement|null)=>{if(to&&Math.abs(to.scrollLeft-from.scrollLeft)>1)to.scrollLeft=from.scrollLeft;};
  return <div className="horizontal-table-frame">
    {size.content>size.viewport+1&&<div className="horizontal-table-rail" ref={rail} role="region" aria-label={`${label}: прокрутка влево и вправо`} tabIndex={0} onScroll={event=>sync(event.currentTarget,table.current)}><div style={{width:size.content,height:1}}/></div>}
    <div className="director-table-scroll" ref={table} role="region" aria-label={label} tabIndex={0} onScroll={event=>sync(event.currentTarget,rail.current)}>{children}</div>
  </div>;
}
