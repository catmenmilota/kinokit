import { Children, Fragment, cloneElement, createContext, isValidElement, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement, type ReactNode, type TableHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { moveTableColumn, normalizeColumnOrder, visibleColumnOrder } from './columnOrder';
import { useMobileDialog } from './mobileLayout';
import './table-columns.css';

const LayoutScope=createContext('application');
export function TableLayoutScope({id,children}:{id:string;children:ReactNode}) {return <LayoutScope.Provider value={id}>{children}</LayoutScope.Provider>;}
const memory=new Map<string,string>();
const eventName='kinokit-column-order';
function read(key:string):string {try{return memory.get(key)??localStorage.getItem(key)??'';}catch{return memory.get(key)??'';}}
function flat(nodes:ReactNode):ReactNode[] {return Children.toArray(nodes).flatMap(node=>isValidElement<{children?:ReactNode}>(node)&&node.type===Fragment?flat(node.props.children):[node]);}
function text(node:ReactNode):string {return flat(node).map(item=>typeof item==='string'||typeof item==='number'?String(item):isValidElement<{children?:ReactNode}>(item)?text(item.props.children):'').join(' ').trim();}
type Element=ReactElement<{children?:ReactNode;colSpan?:number;rowSpan?:number;style?:React.CSSProperties}>;
function element(node:ReactNode):node is Element {return isValidElement(node);}

export default function ReorderableTable({tableId,columnIds,columnWidths,children,...props}:TableHTMLAttributes<HTMLTableElement>&{tableId:string;columnIds?:string[];columnWidths?:number[]}) {
  const scope=useContext(LayoutScope), key=`kinokit.table-columns.v1:${scope}:${tableId}`;
  const subscribe=useMemo(()=>(listener:()=>void)=>{
    const local=(event:Event)=>{if((event as CustomEvent<string>).detail===key)listener();};
    const external=(event:StorageEvent)=>{if(event.key===key||event.key===null){memory.delete(key);listener();}};
    window.addEventListener(eventName,local);window.addEventListener('storage',external);
    return()=>{window.removeEventListener(eventName,local);window.removeEventListener('storage',external);};
  },[key]);
  const raw=useSyncExternalStore(subscribe,()=>read(key),()=>''), saved=useMemo(()=>{try{return normalizeColumnOrder(JSON.parse(raw));}catch{return [];}},[raw]);
  const sections=flat(children), head=sections.find(node=>element(node)&&node.type==='thead') as Element|undefined;
  const headerRow=head&&flat(head.props.children).find(node=>element(node)&&node.type==='tr') as Element|undefined;
  const headers=headerRow?flat(headerRow.props.children).filter(element):[];
  const usedIds=new Set<string>();
  const ids=headers.map((_,index)=>{
    const base=columnIds?.[index]??`column:${index}`;
    let id=base,suffix=0;while(usedIds.has(id))id=`${base}:${index}:${++suffix}`;
    usedIds.add(id);return id;
  });
  const order=visibleColumnOrder(ids,saved), indices=order.map(id=>ids.indexOf(id));
  const names=new Map(ids.map((id,index)=>[id,text(headers[index].props.children)||'Действия']));
  const [open,setOpen]=useState(false), [notice,setNotice]=useState(''), [dragging,setDragging]=useState<string|null>(null);
  const dialog=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!open)return;
    const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
    const nodes=[...document.body.children].filter((node):node is HTMLElement=>node instanceof HTMLElement&&!node.classList.contains('column-order-backdrop'));
    const states=nodes.map(node=>({node,inert:node.inert})),overflow=document.body.style.overflow;
    nodes.forEach(node=>{node.inert=true;});document.body.style.overflow='hidden';
    return()=>{states.forEach(({node,inert})=>{node.inert=inert;});document.body.style.overflow=overflow;requestAnimationFrame(()=>{if(previous?.isConnected)previous.focus({preventScroll:true});});};
  },[open]);
  useMobileDialog(open,dialog,()=>setOpen(false));
  const write=(value:string[])=>{const encoded=JSON.stringify(value);try{localStorage.setItem(key,encoded);memory.delete(key);setNotice('');}catch{memory.set(key,encoded);setNotice('Порядок изменён до закрытия приложения: сохранение на устройстве недоступно.');}window.dispatchEvent(new CustomEvent(eventName,{detail:key}));};
  const move=(id:string,to:number)=>write(moveTableColumn(ids,saved,id,to));
  const cells=(row:Element,header:boolean)=>{
    const source=flat(row.props.children).filter(element);
    if(source.length!==ids.length||source.some(cell=>(cell.props.colSpan??1)>1||(cell.props.rowSpan??1)>1))return row;
    return cloneElement(row,{},indices.map((sourceIndex,position)=>{
      const cell=source[sourceIndex],id=ids[sourceIndex],name=names.get(id)!;
      const style=columnWidths?.[sourceIndex]!==undefined?{...cell.props.style,width:columnWidths[sourceIndex]}:cell.props.style;
      const attributes={key:id,style,'data-column-index':sourceIndex,'data-column-last':sourceIndex===ids.length-1?true:undefined};
      if(!header)return cloneElement(cell,attributes);
      return cloneElement(cell,{...attributes,
        onDragOver:(event:React.DragEvent)=>{if(dragging){event.preventDefault();event.dataTransfer.dropEffect='move';}},
        onDrop:(event:React.DragEvent)=>{if(dragging){event.preventDefault();move(dragging,position);setDragging(null);}},
      } as Partial<typeof cell.props>,<div className="table-column-heading"><span>{cell.props.children}</span><button type="button" className="table-column-handle" draggable onDragStart={event=>{setDragging(id);event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',id);}} onDragEnd={()=>setDragging(null)} onClick={()=>setOpen(true)} title={`Перетащить столбец «${name}» или настроить порядок`} aria-label={`Порядок столбцов: ${name}`}>↔</button></div>);
    }));
  };
  const renderSection=(section:ReactNode):ReactNode=>{
    if(!element(section)||!['thead','tbody','tfoot'].includes(String(section.type)))return section;
    return cloneElement(section,{},flat(section.props.children).map(row=>element(row)&&row.type==='tr'?cells(row,section.type==='thead'):row));
  };
  return <><table {...props} data-reorderable-table={tableId}>{sections.map(renderSection)}</table>{open&&createPortal(<div className="column-order-backdrop" onClick={event=>{if(event.target===event.currentTarget)setOpen(false);}}><div className="column-order-dialog" role="dialog" aria-modal="true" aria-labelledby="column-order-title" ref={dialog}>
    <header><h2 id="column-order-title">Порядок столбцов</h2><button type="button" className="outline-button" aria-label="Закрыть порядок столбцов" onClick={()=>setOpen(false)}>✕</button></header>
    <p>Перетаскивайте ↔ в заголовках таблицы или используйте кнопки ниже. Порядок сохраняется в этом браузере для проекта.</p>
    <ol>{order.map((id,index)=><li key={id}><span>{names.get(id)}</span><button type="button" className="outline-button" disabled={index===0} onClick={()=>move(id,index-1)} aria-label={`${names.get(id)}: влево`}>←</button><button type="button" className="outline-button" disabled={index===order.length-1} onClick={()=>move(id,index+1)} aria-label={`${names.get(id)}: вправо`}>→</button></li>)}</ol>
    {notice&&<p role="status">{notice}</p>}<button type="button" className="outline-button" onClick={()=>write([])}>Исходный порядок</button>
  </div></div>,document.body)}</>;
}
