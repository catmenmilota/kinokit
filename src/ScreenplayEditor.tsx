import { useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor, type Editor, type JSONContent, type UseEditorOptions } from '@tiptap/react';
import { Extension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Paragraph from '@tiptap/extension-paragraph';
import Highlight from '@tiptap/extension-highlight';
import { EditorState, TextSelection, Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { BLOCK_LABELS, NEXT_BLOCK_TYPE, createBlock, normalizeCharacterName, getScenes, getStatistics, type BlockType, type Project, type ScriptBlock, type ScriptRun, type Comment, type CommentAnchor } from './domain';
import { createCommentAnchors, createRangeComment, reconcileCommentAnchors } from './review';
import { DEFAULT_BLOCK_STYLES, getDevelopment, getSuggestions, parsedSceneLocation } from './development';
import { ordinaryTextEditing } from './editorFlowUX';
import { screenplayPages, refreshScreenplayPages } from './screenplayPages';
import { captureEditorSelection, restoreEditorSelection } from './editorSelection';
import { getPreferences, usePreferences } from './preferences';
import type { PresencePeer } from './presence';
import { useMobileLayout, useMobileDialog } from './mobileLayout';
import { RichTextField } from './richText';
import { resolveTextRuns } from './richTextModel';
import './screenplay.css';
import './print-title.css';
import './review.css';
import './pages.css';
import './split-editor.css';
import './editor-search.css';

const reviewKey = new PluginKey<DecorationSet>('screenplayComments');
const presenceKey = new PluginKey<DecorationSet>('screenplayPresence');
const searchKey = new PluginKey<DecorationSet>('screenplaySearch');
const searchHighlights = Extension.create({name:'searchHighlights',addProseMirrorPlugins(){return [new Plugin<DecorationSet>({
  key:searchKey,state:{init:()=>DecorationSet.empty,apply(tr,previous){
    const ranges=tr.getMeta(searchKey) as {from:number;to:number;current:boolean}[]|undefined;
    return ranges?DecorationSet.create(tr.doc,ranges.map(range=>Decoration.inline(range.from,range.to,{class:range.current?'search-match search-match-current':'search-match'}))):previous.map(tr.mapping,tr.doc);
  }},props:{decorations:state=>searchKey.getState(state)},
})];}});
const presenceHighlights = Extension.create({name:'presenceHighlights',addProseMirrorPlugins(){return [new Plugin<DecorationSet>({
  key:presenceKey,state:{init:()=>DecorationSet.empty,apply(tr,previous){
    const markers=tr.getMeta(presenceKey) as Decoration[]|undefined;
    return markers?DecorationSet.create(tr.doc,markers):previous.map(tr.mapping,tr.doc);
  }},props:{decorations:state=>presenceKey.getState(state)},
})];}});
const commentHighlights = Extension.create({name:'commentHighlights',addProseMirrorPlugins(){return [new Plugin<DecorationSet>({
  key:reviewKey,
  state:{init:()=>DecorationSet.empty,apply(tr,previous){
    const ranges=tr.getMeta(reviewKey) as {from:number;to:number;active:boolean}[]|undefined;
    if(ranges)return DecorationSet.create(tr.doc,ranges.filter(range=>range.from<range.to&&range.to<=tr.doc.content.size).map(range=>Decoration.inline(range.from,range.to,{class:`review-range${range.active?' review-range-active':''}`})));
    return previous.map(tr.mapping,tr.doc);
  }},
  props:{decorations:state=>reviewKey.getState(state)},
})];}});

const types: BlockType[] = ['scene','participants','action','character','dialogue','parenthetical','title','note','transition','textnote','lyrics'];
const dictionaryLabels = {scenePlaces:'Места сцен',sceneTimes:'Времена сцен',sceneDays:'Дни сцен',characterStates:'Состояния персонажей',transitions:'Переходы'};
type Dictionary = keyof typeof dictionaryLabels;
const screenplayParagraph = Paragraph.extend({
  addAttributes() { return {
    id:{default:null,parseHTML:el=>el.getAttribute('data-block-id'),renderHTML:a=>({'data-block-id':a.id})},
    kind:{default:'action',parseHTML:el=>el.getAttribute('data-kind')||'action',renderHTML:a=>({'data-kind':a.kind,class:`type-${a.kind}`})},
    note:{default:'',renderHTML:()=>({})}, marker:{default:'',renderHTML:()=>({})},
  }; },
  addProseMirrorPlugins() { return [new Plugin({appendTransaction(transactions,_old,state){
    if(!transactions.some(t=>t.docChanged))return null;
    const seen=new Set<string>();const tr=state.tr;
    state.doc.descendants((node,pos)=>{if(node.type.name!=='paragraph')return;
      if(!node.attrs.id||seen.has(node.attrs.id)){const id=crypto.randomUUID();tr.setNodeMarkup(pos,undefined,{...node.attrs,id});seen.add(id);}
      else seen.add(node.attrs.id);
    });return tr.docChanged?tr:null;
  }})]; },
});
const flow = Extension.create({name:'screenplayFlow',priority:1000,addKeyboardShortcuts(){
  const cycle=(offset:number)=>{const current=this.editor.getAttributes('paragraph').kind as BlockType;
    return this.editor.commands.updateAttributes('paragraph',{kind:types[(types.indexOf(current)+offset+types.length)%types.length]});};
  const shortcuts:Record<string,()=>boolean>={
    Enter:()=>{let kind=this.editor.getAttributes('paragraph').kind as BlockType;
      const text=this.editor.state.selection.$from.parent.textContent.trim();
      if(kind==='action'){
        if(/^(?:ИНТ\.?|НАТ\.?|INT\.?|EXT\.?)\s/iu.test(text))kind='scene';
        else if(/^(?:КОНЕЦ|ЗАТЕМНЕНИЕ|НАПЛЫВ|СКЛЕЙКА|ПЕРЕХОД К|CUT TO|FADE OUT|DISSOLVE TO)[:.]?$/iu.test(text))kind='transition';
        else if(text.startsWith('(')&&text.endsWith(')'))kind='parenthetical';
        else if(text&&text.length<=60&&text===text.toLocaleUpperCase('ru')&&/^[\p{L}\s.’'()-]+$/u.test(text))kind='character';
      }
      const transition=getPreferences().transitions[kind];
      return this.editor.chain().updateAttributes('paragraph',{kind}).splitBlock().updateAttributes('paragraph',{id:crypto.randomUUID(),kind:(text?transition.enter:transition.emptyEnter)??NEXT_BLOCK_TYPE[kind]??'action',note:'',marker:''}).unsetAllMarks().run();},
    Tab:()=>{const {$from}=this.editor.state.selection;const kind=$from.parent.attrs.kind as BlockType;const rule=getPreferences().transitions[kind];return this.editor.commands.updateAttributes('paragraph',{kind:$from.parent.textContent.trim()?rule.tab:rule.emptyTab});},'Shift-Tab':()=>cycle(-1),
  };
  types.forEach((kind,index)=>{if(index<10)shortcuts[`Alt-${index}`]=()=>this.editor.commands.updateAttributes('paragraph',{kind});});
  return shortcuts;
}});
function documentOf(blocks:ScriptBlock[]):JSONContent { return {type:'doc',content:blocks.map(block=>({
  type:'paragraph',attrs:{id:block.id,kind:block.type,note:block.note??'',marker:block.marker??''},
  content:(block.runs??[{text:block.text,bold:block.bold,italic:block.italic,underline:block.underline}]).flatMap(run=>
    run.text.split('\n').flatMap((text,index)=>[
      ...(index?[{type:'hardBreak'}]:[]),
      ...(text?[{type:'text',text,marks:[...(run.bold?[{type:'bold'}]:[]),...(run.italic?[{type:'italic'}]:[]),...(run.underline?[{type:'underline'}]:[]),...(run.highlight?[{type:'highlight'}]:[])]}]:[])
    ])),
}))}; }
function blocksOf(editor:Editor):ScriptBlock[] { const document=editor.getJSON() as JSONContent; return (document.content??[]).map(node=>{
  const runs:ScriptRun[]=(node.content??[]).map(run=>({text:run.type==='hardBreak'?'\n':run.text??'',
    ...(run.marks?.some(m=>m.type==='bold')?{bold:true}:{}),...(run.marks?.some(m=>m.type==='italic')?{italic:true}:{}),
    ...(run.marks?.some(m=>m.type==='underline')?{underline:true}:{}),...(run.marks?.some(m=>m.type==='highlight')?{highlight:true}:{}),
  }));
  return {id:node.attrs?.id||crypto.randomUUID(),type:node.attrs?.kind??'action',text:runs.map(r=>r.text).join(''),runs,
    ...(node.attrs?.note?{note:node.attrs.note}:{}),...(node.attrs?.marker?{marker:node.attrs.marker}:{})};
}); }
type Suggestion = {items:string[];index:number;from:number;to:number;x:number;y:number};
export default function ScreenplayEditor({project,onChange,active,onActive,zen,onZen,participants=[],onCursor}: {
  project:Project;onChange:(project:Project)=>void;active:string;onActive:(id:string)=>void;zen:boolean;onZen:()=>void;
  participants?:PresencePeer[];onCursor?:(cursor:{blockId:string;from:number;to:number})=>void;
}) {
  const mobile=useMobileLayout(false);
  const inspectorPanel=useRef<HTMLElement>(null);
  const [preferences]=usePreferences();
  const cursorRef=useRef(onCursor);cursorRef.current=onCursor;
  const reportCursor=(editor:Editor)=>{const {$from,$to}=editor.state.selection;cursorRef.current?.({blockId:$from.parent.attrs.id,from:$from.parentOffset,to:$from.sameParent($to)?$to.parentOffset:$from.parentOffset});};
  const latest=useRef({project,onChange,onActive});latest.current={project,onChange,onActive};
  const [tick,setTick]=useState(0);const [split,setSplit]=useState(false);const [formatOpen,setFormatOpen]=useState(false);
  const [inspectorOpen,setInspectorOpen]=useState(false);const [fit,setFit]=useState(true);const [scale,setScale]=useState(1);
  useMobileDialog(mobile&&inspectorOpen&&!zen,inspectorPanel,()=>setInspectorOpen(false));
  const [activePane,setActivePane]=useState<'left'|'right'>('left');
  const activeSide=useRef<'left'|'right'>('left');
  const editors=useRef<{left:Editor|null;right:Editor|null}>({left:null,right:null});
  const syncing=useRef(false);
  const [rightFit,setRightFit]=useState(true);const [rightScale,setRightScale]=useState(1);
  const pageScroll=useRef<HTMLDivElement>(null);
  const rightScroll=useRef<HTMLDivElement>(null);
  const [searchOpen,setSearchOpen]=useState(false);const [query,setQuery]=useState('');const [replacement,setReplacement]=useState('');
  const [caseSensitive,setCaseSensitive]=useState(false);const [matchIndex,setMatchIndex]=useState(-1);
  const [wholeWords,setWholeWords]=useState(false);const [replaceOpen,setReplaceOpen]=useState(false);const [searchStatus,setSearchStatus]=useState('');
  const searchInput=useRef<HTMLInputElement>(null);const replacementInput=useRef<HTMLInputElement>(null);
  const [dictionary,setDictionary]=useState<Dictionary>('scenePlaces');const [candidate,setCandidate]=useState('');const [editing,setEditing]=useState<number|null>(null);
  const [comment,setComment]=useState('');const [suggestion,setSuggestion]=useState<Suggestion|null>(null);
  const [commentRuns,setCommentRuns]=useState<ScriptRun[]>([]);
  const commentInput=useRef<HTMLTextAreaElement>(null);
  const [commentScope,setCommentScope]=useState<'block'|'project'>('block');
  const [commentState,setCommentState]=useState<'open'|'all'|'resolved'>('open');
  const [focusedComment,setFocusedComment]=useState<string|null>(null);
  const [commentTarget,setCommentTarget]=useState<CommentAnchor[]>([]);
  const captureCommentTarget=(editor:Editor)=>{
    const {from,to,empty}=editor.state.selection;
    const selections:{blockId:string;from:number;to:number}[]=[];
    if(!empty)editor.state.doc.descendants((node,pos)=>{
      if(!node.isTextblock||!node.attrs.id)return;
      const start=Math.max(from,pos+1);const end=Math.min(to,pos+1+node.content.size);
      if(start<end)selections.push({blockId:node.attrs.id,from:start-pos-1,to:end-pos-1});
    });
    setCommentTarget(createCommentAnchors(blocksOf(editor),selections));
  };
  const suggestionRef=useRef<Suggestion|null>(null);suggestionRef.current=suggestion;
  const dismissed=useRef('');
  const strict=project.strictFormatting!==false;
  const acceptSuggestion=(editor:Editor,index:number)=>{
    const value=suggestionRef.current;if(!value)return false;
    const item=value.items[index];if(!item)return false;
    setSuggestion(null);dismissed.current='';
    editor.chain().focus().insertContentAt({from:value.from,to:value.to},{type:'text',text:item+' '}).run();return true;
  };
  const refreshSuggestion=(editor:Editor)=>{
    const {project}=latest.current;const {$from,empty}=editor.state.selection;
    if(!empty||!editor.isFocused){setSuggestion(null);return;}
    const before=$from.parent.textBetween(0,$from.parentOffset,'\n');const kind=$from.parent.attrs.kind;
    const key=`${$from.pos}:${before}`;if(key===dismissed.current)return;
    const dictionaries=getSuggestions(project);let pool:string[]=[];let token='';
    if(kind==='scene'){
      const separator=before.search(/\s[—–-]\s/);
      if(separator>=0){token=before.slice(separator+3);pool=[...dictionaries.sceneTimes,...dictionaries.sceneDays];}
      else if(/^(?:ИНТ\.?\/НАТ\.?|ИНТ\.?|НАТ\.?|INT\.?|EXT\.?)\s+/iu.test(before)){
        token=before.replace(/^(?:ИНТ\.?\/НАТ\.?|ИНТ\.?|НАТ\.?|INT\.?|EXT\.?)\s+/iu,'');
        pool=[...getDevelopment(project).locations.map(l=>l.name),...getScenes(project.blocks).filter(s=>s.id!==$from.parent.attrs.id).map(s=>parsedSceneLocation(s.title))];
      }else{token=before;pool=dictionaries.scenePlaces;}
    }else if((kind==='character'||kind==='participants')&&getPreferences().autocompleteCharacters){
      token=before.split(/[,]/).at(-1)?.trimStart()??before;
      pool=[...project.characters.map(c=>c.name),...project.blocks.filter(b=>b.type==='character').map(b=>b.text)];
      if(before.includes('(')){token=before.slice(before.lastIndexOf('('));pool=dictionaries.characterStates;}
    }else if(kind==='parenthetical'){token=before;pool=dictionaries.characterStates;}
    else if(kind==='transition'){token=before;pool=dictionaries.transitions;}
    if(!token.trim()&&!(kind==='character'&&getPreferences().autocompleteCharacters&&getPreferences().emptyCharacterSuggestions)){setSuggestion(null);return;}
    const items=[...new Set(pool)].filter(s=>s.toLocaleLowerCase().startsWith(token.toLocaleLowerCase())&&s.toLocaleLowerCase()!==token.toLocaleLowerCase()).slice(0,8);
    if(!items.length){setSuggestion(null);return;}
    const coords=editor.view.coordsAtPos($from.pos);
    const viewport=window.visualViewport;const top=viewport?.offsetTop??0;const bottom=top+(viewport?.height??window.innerHeight);
    const height=Math.min(240,items.length*44+28);
    setSuggestion({items,index:0,from:$from.pos-token.length,to:$from.pos,x:Math.max(8,Math.min(coords.left,(viewport?.width??window.innerWidth)-258)),y:Math.max(top+8,coords.bottom+height+5>bottom?coords.top-height-5:coords.bottom+5)});
  };
  const syncDocument=(target:Editor,content:JSONContent)=>{
    const snapshot=captureEditorSelection(target.state.doc,target.state.selection);
    const doc=target.schema.nodeFromJSON(content);const selection=restoreEditorSelection(doc,snapshot);
    // Reset the inactive editor's local history so it cannot undo a newer edit from its peer.
    target.view.updateState(EditorState.create({schema:target.schema,doc,plugins:target.state.plugins,selection:TextSelection.create(doc,selection.anchor,selection.head)}));
  };
  const options=(side:'left'|'right'):UseEditorOptions=>({
    extensions:[StarterKit.configure({paragraph:false,heading:false,blockquote:false,bulletList:false,orderedList:false,listItem:false,listKeymap:false,code:false,codeBlock:false,horizontalRule:false,link:false,strike:false,trailingNode:false}),screenplayParagraph,flow,ordinaryTextEditing,Highlight,commentHighlights,presenceHighlights,searchHighlights,screenplayPages],
    content:documentOf(project.blocks),
    editorProps:{attributes:{class:'script-document',role:'textbox','aria-label':side==='left'?'Сценарий — левая панель':'Сценарий — правая панель','aria-multiline':'true',lang:'ru'},
      handleKeyDown:(view,event)=>{
        const suggestion=suggestionRef.current;
        if(suggestion&&['ArrowDown','ArrowUp','Enter','Tab','Escape'].includes(event.key)){
          if(event.key==='Escape'){dismissed.current=`${view.state.selection.$from.pos}:${view.state.selection.$from.parent.textBetween(0,view.state.selection.$from.parentOffset,'\n')}`;setSuggestion(null);return true;}
          if(event.key==='ArrowDown'||event.key==='ArrowUp'){setSuggestion({...suggestion,index:(suggestion.index+(event.key==='ArrowDown'?1:-1)+suggestion.items.length)%suggestion.items.length});return true;}
          const source=editors.current[side];if(source)return acceptSuggestion(source,suggestion.index);
        }
        if(latest.current.project.strictFormatting!==false&&(event.ctrlKey||event.metaKey)&&['b','i','u'].includes(event.key.toLowerCase()))return true;
        if(event.key==='('&&!event.ctrlKey&&!event.metaKey&&getPreferences().autoParenthetical&&view.state.selection.$from.parent.attrs.kind==='dialogue'&&!view.state.selection.$from.parent.textContent){
          const source=editors.current[side];if(source)return source.chain().updateAttributes('paragraph',{kind:'parenthetical'}).insertContent({type:'text',text:'('}).run();
        }
        return false;
      }},
    onUpdate:({editor})=>{
      if(syncing.current)return;
      const {project,onChange,onActive}=latest.current;const blocks=blocksOf(editor);
      const next={...project,blocks,comments:[...reconcileCommentAnchors(project.comments,project.blocks,blocks)]};
      latest.current={...latest.current,project:next};
      const peer=editors.current[side==='left'?'right':'left'];
      if(peer&&!peer.isDestroyed){syncing.current=true;try{syncDocument(peer,editor.getJSON());}finally{syncing.current=false;}}
      // Structural edits can replace the current block without a selection event.
      // Publish its mapped caret block with the document, before parent navigation runs.
      const caretBlock=editor.state.selection.$from.parent.attrs.id;
      if(caretBlock)onActive(caretBlock);
      onChange(next);reportCursor(editor);captureCommentTarget(editor);setTick(n=>n+1);refreshSuggestion(editor);
    },
    onFocus:({editor})=>{if(syncing.current)return;activeSide.current=side;setActivePane(side);const id=editor.state.selection.$from.parent.attrs.id;if(id)latest.current.onActive(id);reportCursor(editor);captureCommentTarget(editor);refreshSuggestion(editor);},
    onSelectionUpdate:({editor})=>{if(syncing.current||activeSide.current!==side)return;const id=editor.state.selection.$from.parent.attrs.id;if(id)latest.current.onActive(id);reportCursor(editor);captureCommentTarget(editor);setTick(n=>n+1);refreshSuggestion(editor);},
    onBlur:()=>setSuggestion(null),
  });
  const leftEditor=useEditor(options('left'));const rightEditor=useEditor(options('right'));
  editors.current={left:leftEditor,right:rightEditor};
  const editor=split&&activePane==='right'?rightEditor:leftEditor;
  useEffect(()=>{
    for(const target of [leftEditor,rightEditor]){
      if(!target||target.isDestroyed)continue;
      const markers:Decoration[]=[];let sceneNumber=0;let dialogueNumber=0;
      target.state.doc.descendants((node,pos)=>{
        if(!node.isTextblock)return;
        if(node.attrs.kind==='scene')sceneNumber++;
        if(node.attrs.kind==='dialogue')dialogueNumber++;
        const attrs:Record<string,string>={};
        if(preferences.highlightActiveLine&&node.attrs.id===active)attrs.class='writer-active-block';
        if(preferences.showSceneNumbers&&node.attrs.kind==='scene')attrs['data-writer-number']=String(sceneNumber);
        if(preferences.showDialogueNumbers&&node.attrs.kind==='dialogue')attrs['data-writer-number']=String(dialogueNumber);
        if(Object.keys(attrs).length)markers.push(Decoration.node(pos,pos+node.nodeSize,attrs));
        for(const peer of participants.filter(item=>item.tab==='script'&&item.blockId===node.attrs.id)){
          const start=pos+1+Math.min(Math.max(0,peer.from??0),node.content.size);
          const end=pos+1+Math.min(Math.max(0,peer.to??peer.from??0),node.content.size);
          if(end>start)markers.push(Decoration.inline(start,end,{class:'collaborator-selection',style:`--peer-color:${peer.color}`}));
          markers.push(Decoration.widget(start,()=>{const cursor=document.createElement('span');cursor.className='collaborator-cursor';cursor.style.setProperty('--peer-color',peer.color);cursor.contentEditable='false';const label=document.createElement('span');label.textContent=peer.name;cursor.append(label);return cursor;},{key:peer.sessionId,side:1}));
        }
      });
      target.view.dispatch(target.state.tr.setMeta(presenceKey,markers));
    }
  },[leftEditor,rightEditor,participants,preferences,active,tick,project.blocks]);
  const toggleSplit=()=>{
    if(split&&activeSide.current==='right'&&leftEditor&&rightEditor){
      const snapshot=captureEditorSelection(rightEditor.state.doc,rightEditor.state.selection);
      const point=restoreEditorSelection(leftEditor.state.doc,snapshot);
      leftEditor.commands.setTextSelection({from:point.anchor,to:point.head});
      activeSide.current='left';setActivePane('left');leftEditor.commands.focus();
    }
    setSplit(value=>!value);
  };
  useEffect(()=>{
    const next=documentOf(project.blocks);syncing.current=true;
    try{[leftEditor,rightEditor].forEach(target=>{if(target&&!target.isDestroyed&&JSON.stringify(documentOf(blocksOf(target)))!==JSON.stringify(next))syncDocument(target,next);});}
    finally{syncing.current=false;}
    if(editor)captureCommentTarget(editor);
  },[leftEditor,rightEditor,project.blocks]);
  useEffect(()=>{
    if(!editor||!active)return;
    if(editor.state.selection.$from.parent.attrs.id===active)return;
    editor.state.doc.descendants((node,pos)=>{if(node.attrs.id===active){editor.chain().focus().setTextSelection(pos+1).scrollIntoView().run();return false;}});
  },[editor,active]);
  const selected=project.blocks.find(b=>b.id===active);const development=getDevelopment(project);
  const positionOf=(anchor:CommentAnchor,target:Editor|null=editor):{from:number;to:number}|null=>{
    if(!target||anchor.status!=='current')return null;
    let range:{from:number;to:number}|null=null;
    target.state.doc.descendants((node,pos)=>{
      if(node.attrs.id!==anchor.blockId)return;
      const text=node.textBetween(0,node.content.size,'\n','\n');
      if(anchor.from>=0&&anchor.to<=text.length&&text.slice(anchor.from,anchor.to)===anchor.quote)range={from:pos+1+anchor.from,to:pos+1+anchor.to};
      return false;
    });return range;
  };
  useEffect(()=>{
    [leftEditor,rightEditor].forEach(target=>{if(!target)return;const ranges=project.comments.filter(item=>!item.resolved).flatMap(item=>(item.anchors??[]).flatMap(anchor=>{const range=positionOf(anchor,target);return range?[{...range,active:item.id===focusedComment}]:[];}));target.view.dispatch(target.state.tr.setMeta(reviewKey,ranges));});
  },[leftEditor,rightEditor,project.comments,project.blocks,focusedComment]);
  useEffect(()=>{if(focusedComment&&!project.comments.some(item=>item.id===focusedComment&&!item.resolved))setFocusedComment(null);},[project.comments,focusedComment]);
  const changeComments=(transform:(items:Comment[])=>Comment[])=>{
    const current=latest.current.project;const next={...current,comments:transform(current.comments)};
    latest.current={...latest.current,project:next};onChange(next);
  };
  const jumpComment=(item:Comment)=>{
    if(!editor)return;setFocusedComment(item.id);
    const ranges=(item.anchors??[]).flatMap(anchor=>{const range=positionOf(anchor);return range?[range]:[];}).sort((a,b)=>a.from-b.from);
    if(ranges.length){editor.chain().focus().setTextSelection({from:ranges[0].from,to:ranges.at(-1)!.to}).scrollIntoView().run();}
    else if(!item.anchors?.length&&project.blocks.some(block=>block.id===item.blockId)){
      onActive(item.blockId);editor.state.doc.descendants((node,pos)=>{if(node.attrs.id===item.blockId){editor.chain().focus().setTextSelection(pos+1).scrollIntoView().run();return false;}});
    }
  };
  const shownComments=project.comments.filter(item=>(commentScope==='project'||item.blockId===active||item.anchors?.some(anchor=>anchor.blockId===active))&&(commentState==='all'||Boolean(item.resolved)===(commentState==='resolved')));
  useEffect(()=>{
    [leftEditor,rightEditor].forEach(target=>{if(!target)return;
    target.view.dom.setAttribute('spellcheck',String(development.settings.spellcheck));
    target.view.dom.querySelectorAll<HTMLElement>('p[data-kind]').forEach(el=>{
      const kind=el.dataset.kind as BlockType;const style=!strict?development.settings.styles[kind]:undefined;
      const base=style??DEFAULT_BLOCK_STYLES[kind];
      if(!base)return;
      el.style.fontFamily=base.fontFamily;el.style.fontSize=`${base.fontSize}pt`;
      // mm indents stay correct on the A4 canvas; the canvas scales on narrow screens.
      el.style.marginLeft=`${base.indentLeft}mm`;el.style.marginRight=`${base.indentRight}mm`;
    });refreshScreenplayPages(target,project.screenplayView==='pages');});
  },[leftEditor,rightEditor,development.settings,strict,tick,project.screenplayView,split,scale,rightScale]);
  useEffect(()=>{setComment('');setCommentRuns([]);setFocusedComment(null);setCommentTarget([]);},[project.id]);
  useEffect(()=>{
    const container=pageScroll.current;if(!container)return;
    const resize=new ResizeObserver(()=>{
      const style=getComputedStyle(container);const available=container.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
      setScale(Math.max(.25,available/794));
    });resize.observe(container);return()=>resize.disconnect();
  },[split]);
  useEffect(()=>{
    const container=rightScroll.current;if(!container)return;
    const resize=new ResizeObserver(()=>{const style=getComputedStyle(container);const available=container.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);setRightScale(Math.max(.25,available/794));});
    resize.observe(container);return()=>resize.disconnect();
  },[split]);
  const occurrences=editor&&query?(()=>{
    const result:{from:number;to:number}[]=[];
    editor.state.doc.descendants((node,pos)=>{if(!node.isTextblock)return;
      const text=node.textBetween(0,node.content.size,'\n');const source=caseSensitive?text:text.toLocaleLowerCase();
      const needle=caseSensitive?query:query.toLocaleLowerCase();let index=0;
      while((index=source.indexOf(needle,index))>=0){
        const end=index+query.length;const wordCharacter=/[\p{L}\p{N}_]/u;
        if(!wholeWords||(!wordCharacter.test(text[index-1]??'')&&!wordCharacter.test(text[end]??'')))result.push({from:pos+1+index,to:pos+1+end});
        index+=Math.max(1,query.length);
      }
    });return result;
  })():[];
  const moveMatch=(delta:number)=>{
    if(!editor||!occurrences.length)return;
    const index=matchIndex<0?(delta<0?occurrences.length-1:0):(matchIndex+delta+occurrences.length)%occurrences.length;
    setMatchIndex(index);editor.chain().focus().setTextSelection(occurrences[index]).scrollIntoView().run();
  };
  const replace=(all:boolean)=>{
    if(!editor||!editor.isEditable||!occurrences.length)return;
    const ranges=all?occurrences:[occurrences[Math.max(0,matchIndex)]??occurrences[0]];
    const tr=editor.state.tr;
    // Work backwards in one undoable transaction; inserted text inherits the first
    // character's formatting and all untouched runs and block IDs remain intact.
    [...ranges].reverse().forEach(range=>{
      const marks=editor.state.doc.resolve(range.from).nodeAfter?.marks??editor.state.doc.resolve(range.from).marks();
      if(replacement)tr.replaceWith(range.from,range.to,editor.schema.text(replacement,marks));
      else tr.delete(range.from,range.to);
    });
    editor.view.dispatch(tr);setMatchIndex(-1);setSearchStatus(`Заменено: ${ranges.length}`);
  };
  useEffect(()=>{
    for(const target of [leftEditor,rightEditor]){
      if(!target||target.isDestroyed)continue;
      target.view.dispatch(target.state.tr.setMeta(searchKey,searchOpen&&query?occurrences.map((range,index)=>({...range,current:index===matchIndex})):[]));
    }
  },[leftEditor,rightEditor,searchOpen,query,caseSensitive,wholeWords,matchIndex,tick,project.blocks,activePane]);
  const openSearch=(withReplace:boolean)=>{
    setSearchOpen(true);setReplaceOpen(withReplace);setSearchStatus('');setSuggestion(null);
    const selection=editor?.state.selection;
    if(editor&&selection&&!selection.empty){const selectedText=editor.state.doc.textBetween(selection.from,selection.to,'\n');if(selectedText&&!selectedText.includes('\n')){setQuery(selectedText);setMatchIndex(-1);}}
    window.requestAnimationFrame(()=>{searchInput.current?.focus();searchInput.current?.select();});
  };
  useEffect(()=>{const handler=(event:KeyboardEvent)=>{
    if((event.ctrlKey||event.metaKey)&&event.altKey&&event.key.toLowerCase()==='m'){
      event.preventDefault();if(editor)captureCommentTarget(editor);if(zen)onZen();setInspectorOpen(true);
      window.requestAnimationFrame(()=>commentInput.current?.focus());return;
    }
    if(event.key==='F2'){event.preventDefault();toggleSplit();}
    if(event.key==='F3'){event.preventDefault();moveMatch(event.shiftKey?-1:1);}
    if((event.ctrlKey||event.metaKey)&&!event.altKey&&['f','h'].includes(event.key.toLowerCase())){event.preventDefault();openSearch(event.key.toLowerCase()==='h');}
    if(event.key==='Escape'){setFormatOpen(false);setSearchOpen(false);}
  };window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler);});
  const setType=(kind:BlockType)=>editor?.chain().focus(undefined,{scrollIntoView:false}).updateAttributes('paragraph',{kind}).run();
  const moveBlock=(direction:number)=>{if(!editor)return;const index=project.blocks.findIndex(b=>b.id===active);const next=project.blocks[index+direction];
    if(next){onActive(next.id);editor.state.doc.descendants((node,pos)=>{if(node.attrs.id===next.id){editor.chain().focus().setTextSelection(pos+1).scrollIntoView().run();return false;}});}};
  const removeBlock=()=>{if(!editor)return;const {$from}=editor.state.selection;
    if(editor.state.doc.childCount===1){editor.commands.clearContent();return;}
    editor.chain().focus(undefined,{scrollIntoView:false}).deleteRange({from:$from.before(),to:$from.after()}).run();};
  const updateDictionary=()=>{
    const value=candidate.trim();if(!value)return;
    const suggestions=getSuggestions(project);const list=[...suggestions[dictionary]];
    if(editing===null){if(!list.includes(value))list.push(value);}else list[editing]=value;
    onChange({...project,development:{...development,suggestions:{...suggestions,[dictionary]:list}}});setCandidate('');setEditing(null);
  };
  const statistics=getStatistics(project);const currentScene=getScenes(project.blocks).filter(s=>s.blockIndex<=project.blocks.findIndex(b=>b.id===active)).at(-1);
  const sceneStart=currentScene?.blockIndex??-1;
  const nextScene=project.blocks.findIndex((block,index)=>index>sceneStart&&block.type==='scene');
  const sceneBlocks=sceneStart<0?[]:project.blocks.slice(sceneStart+1,nextScene<0?undefined:nextScene);
  const participantBlock=sceneBlocks.find(block=>block.type==='participants');
  const sceneCharacters=[...new Set(sceneBlocks.flatMap(block=>block.type==='character'?[normalizeCharacterName(block.text)]:block.type==='participants'?block.text.split(/[,;\n]+/).map(normalizeCharacterName):[]).filter(Boolean))];
  const writeParticipants=(text:string)=>{
    if(!currentScene)return;
    const blocks=[...project.blocks];
    if(participantBlock){const index=blocks.findIndex(block=>block.id===participantBlock.id);blocks[index]={...participantBlock,text,runs:undefined};}
    else blocks.splice(sceneStart+1,0,createBlock('participants',text));
    onChange({...project,blocks});
  };
  return <div className={`script-workspace ${zen?'script-zen':''} ${inspectorOpen?'inspector-open':''}`}>
    <div className="script-main" inert={mobile&&inspectorOpen&&!zen}>
      <div className="toolbar">
        <select aria-label="Тип блока" value={selected?.type??'action'} onChange={e=>setType(e.target.value as BlockType)}>{types.map(t=><option key={t} value={t}>{BLOCK_LABELS[t]}</option>)}</select>
        <button className="icon-button" title="Добавить блок после текущего" onMouseDown={event=>event.preventDefault()} onClick={()=>editor?.chain().focus(undefined,{scrollIntoView:false}).splitBlock().updateAttributes('paragraph',{id:crypto.randomUUID(),kind:'action'}).run()}>＋</button>
        <button className="icon-button" title="Удалить текущий блок" onMouseDown={event=>event.preventDefault()} onClick={removeBlock}>⌫</button><span className="toolbar-line"/>
        <button className="format-button" disabled={strict} onMouseDown={e=>e.preventDefault()} onClick={()=>editor?.chain().focus().toggleBold().run()} title="Полужирный выделенный текст (Ctrl+B)"><b>B</b></button>
        <button className="format-button" disabled={strict} onMouseDown={e=>e.preventDefault()} onClick={()=>editor?.chain().focus().toggleItalic().run()} title="Курсив выделенного текста (Ctrl+I)"><i>I</i></button>
        <button className="format-button" disabled={strict} onMouseDown={e=>e.preventDefault()} onClick={()=>editor?.chain().focus().toggleUnderline().run()} title="Подчёркивание (Ctrl+U)"><u>U</u></button>
        <button className="format-button" disabled={strict} onMouseDown={e=>e.preventDefault()} onClick={()=>editor?.chain().focus().toggleHighlight().run()} title="Выделить маркером">▰</button>
        <button className="icon-button" disabled={!editor?.can().undo()} onMouseDown={event=>event.preventDefault()} onClick={()=>editor?.chain().focus(undefined,{scrollIntoView:false}).undo().run()} title="Отменить Ctrl+Z">↶</button>
        <button className="icon-button" disabled={!editor?.can().redo()} onMouseDown={event=>event.preventDefault()} onClick={()=>editor?.chain().focus(undefined,{scrollIntoView:false}).redo().run()} title="Повторить Ctrl+Shift+Z">↷</button>
        <button className="format-button" aria-pressed={(project.scriptAlignment??'justify')==='justify'} title="Текст по ширине" onClick={()=>onChange({...project,scriptAlignment:(project.scriptAlignment??'justify')==='justify'?'left':'justify'})}>☰</button><div className="toolbar-spacer"/><button className="template-button active" onClick={()=>onChange({...project,strictFormatting:!strict})}>{strict?'Стандарт сценария':'Свободный формат'}</button>
        <button className="icon-button" title="Панель типов блоков" onClick={()=>{setFormatOpen(v=>!v);setInspectorOpen(true);}}>≡</button>
        <button className="icon-button" title="Комментарий к выделению или блоку · Ctrl+Alt+M" aria-label="Добавить комментарий" onMouseDown={event=>event.preventDefault()} onClick={()=>{if(editor)captureCommentTarget(editor);if(zen)onZen();setInspectorOpen(true);window.requestAnimationFrame(()=>commentInput.current?.focus());}}>✎</button>
        <button className="icon-button" aria-pressed={split} title="Две панели редактирования · F2" onClick={toggleSplit}>▥</button>
        <select className="screenplay-view-select" aria-label="Отображение сценария" value={project.screenplayView??'continuous'} title="Постраничный вид предварительный; длинные абзацы не разрываются" onChange={event=>onChange({...project,screenplayView:event.target.value as 'continuous'|'pages'})}><option value="continuous">Сплошное полотно</option><option value="pages">Постранично</option></select>
        <button className="outline-button editor-search-launch" title="Найти · Ctrl+F; заменить · Ctrl+H" aria-expanded={searchOpen} onClick={()=>searchOpen?setSearchOpen(false):openSearch(true)}>⌕ Найти и заменить</button>
        <button className="icon-button" title="Заметки и справочники" onClick={()=>setInspectorOpen(v=>!v)}>☷</button>
      </div>
      {searchOpen&&<div className="editor-search" role="search" aria-label="Поиск и замена в сценарии">
        <input ref={searchInput} aria-label="Найти в сценарии" placeholder="Найти в сценарии…" value={query} onChange={e=>{setQuery(e.target.value);setMatchIndex(-1);setSearchStatus('');}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();moveMatch(e.shiftKey?-1:1);}if(e.key==='Escape'){setSearchOpen(false);editor?.commands.focus();}}}/>
        <button className={caseSensitive?'on':''} aria-pressed={caseSensitive} title="Учитывать регистр" onClick={()=>{setCaseSensitive(v=>!v);setMatchIndex(-1);}}>Aa</button>
        <button className={wholeWords?'on':''} aria-pressed={wholeWords} title="Искать только целые слова" onClick={()=>{setWholeWords(v=>!v);setMatchIndex(-1);}}>Слово</button>
        <span aria-live="polite">{query?(occurrences.length?`${Math.min(Math.max(0,matchIndex+1),occurrences.length)} / ${occurrences.length}`:'Не найдено'):'Введите текст'}</span>
        <button disabled={!occurrences.length} aria-label="Предыдущее совпадение" title="Предыдущее · Shift+Enter / Shift+F3" onClick={()=>moveMatch(-1)}>↑</button><button disabled={!occurrences.length} aria-label="Следующее совпадение" title="Следующее · Enter / F3" onClick={()=>moveMatch(1)}>↓</button>
        <button aria-expanded={replaceOpen} onClick={()=>setReplaceOpen(v=>!v)}>Замена</button><button aria-label="Закрыть поиск" title="Закрыть · Escape" onClick={()=>{setSearchOpen(false);editor?.commands.focus();}}>×</button>
        {replaceOpen&&<div className="editor-replace-row"><input ref={replacementInput} aria-label="Заменить на" placeholder="Заменить на… (пусто — удалить)" value={replacement} onChange={e=>setReplacement(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();replace(e.ctrlKey||e.metaKey);}}}/><button disabled={!occurrences.length||!editor?.isEditable} onClick={()=>replace(false)}>Заменить</button><button disabled={!occurrences.length||!editor?.isEditable} onClick={()=>replace(true)}>Заменить все</button>{searchStatus&&<span role="status">{searchStatus}</span>}</div>}
      </div>}
      <div className={`writing-area ${split?'split':''}`}><div className={`page-scroll primary-editor ${activePane==='left'?'pane-active':''}`} ref={pageScroll}><div className="page-meta"><span>{split?(activePane==='left'?'ЛЕВАЯ ПАНЕЛЬ · АКТИВНА':'ЛЕВАЯ ПАНЕЛЬ'):(project.screenplayView==='pages'?'ПОСТРАНИЧНО':'СПЛОШНОЕ ПОЛОТНО')}</span><button className="page-fit" title="Масштаб листа" onClick={()=>setFit(v=>!v)}>{fit?'Лист по ширине':'100%'} · {Math.round((fit?scale:1)*100)}%</button></div><section className="print-title-page" aria-label="Титульная страница сценария"><div className="print-title-page-center"><h1>{development.titlePage.title||project.title}</h1>{development.titlePage.genre&&<p>{development.titlePage.genre}</p>}{development.titlePage.author&&<p>{development.titlePage.author}</p>}{development.titlePage.additional&&<p className="print-title-page-additional">{development.titlePage.additional}</p>}</div><footer><div className="print-title-page-contacts">{development.titlePage.contacts}</div><span className="print-title-page-year">{development.titlePage.year}</span></footer></section><article data-text-align={project.scriptAlignment??'justify'} style={{zoom:fit?scale:1}} className={`screenplay continuous ${project.screenplayView==='pages'?'screenplay-paged':''} ${strict?'strict-format':''}`}><EditorContent editor={leftEditor}/></article></div>
        {split&&<div className={`page-scroll secondary-editor ${activePane==='right'?'pane-active':''}`} ref={rightScroll}><div className="page-meta"><span>{activePane==='right'?'ПРАВАЯ ПАНЕЛЬ · АКТИВНА':'ПРАВАЯ ПАНЕЛЬ'}</span><button className="page-fit" onClick={()=>setRightFit(value=>!value)}>{rightFit?'Лист по ширине':'100%'} · {Math.round((rightFit?rightScale:1)*100)}%</button></div><article data-text-align={project.scriptAlignment??'justify'} style={{zoom:rightFit?rightScale:1}} className={`screenplay continuous ${project.screenplayView==='pages'?'screenplay-paged':''} ${strict?'strict-format':''}`}><EditorContent editor={rightEditor}/></article></div>}
      </div>
      <footer className="statusbar"><span>{statistics.words} слов · ≈ {statistics.pages} стр. · ≈ {statistics.minutes} мин.</span><span>Enter — следующий блок · Tab — тип · Backspace — объединить</span></footer>
    </div>
    {!zen&&<aside ref={inspectorPanel} role={mobile&&inspectorOpen?'dialog':undefined} aria-modal={mobile&&inspectorOpen?true:undefined} aria-label="Комментарии и справочники сценария" className="inspector screenplay-inspector">
      <div className="mobile-inspector-heading"><b>Сценарий · инструменты</b><button onClick={()=>setInspectorOpen(false)} aria-label="Закрыть панель сценария">✕</button></div>
      {formatOpen&&<div className="inspector-section quick-types"><button onClick={()=>moveBlock(-1)}>↑ Предыдущий блок</button>{types.map((type,index)=><button className={selected?.type===type?'current':''} key={type} onClick={()=>setType(type)}><kbd>{index}</kbd>{BLOCK_LABELS[type]}</button>)}<button onClick={()=>moveBlock(1)}>↓ Следующий блок</button></div>}
      <div className="inspector-section scene-participants"><label>ПЕРСОНАЖИ СЦЕНЫ</label><p>{sceneCharacters.join(', ')||'В этой сцене пока нет персонажей'}</p><textarea aria-label="Участники сцены" disabled={!currentScene} placeholder="Имена через запятую" value={participantBlock?.text??''} onChange={e=>writeParticipants(e.target.value)}/><button className="comment-submit" disabled={!currentScene||!sceneCharacters.length} onClick={()=>writeParticipants(sceneCharacters.join(', '))}>Вставить персонажей сцены</button></div><div className="inspector-section"><label>ОПИСАНИЕ СЦЕНЫ</label><RichTextField formatKey={`development:scene:${currentScene?.id??'none'}:synopsis`} aria-label="Описание текущей сцены" disabled={!currentScene} value={currentScene?development.sceneCards[currentScene.id]?.synopsis??'':''} onChange={e=>currentScene&&onChange({...project,development:{...development,sceneCards:{...development.sceneCards,[currentScene.id]:{...development.sceneCards[currentScene.id],synopsis:e.target.value}}}})}/><button className="comment-submit" disabled={!currentScene||!development.sceneCards[currentScene.id]?.synopsis} onClick={()=>editor?.chain().focus().insertContent({type:'text',text:development.sceneCards[currentScene!.id].synopsis}).run()}>Вставить описание в текст ↗</button></div>
      <div className="inspector-section"><label>ЗАМЕТКА К БЛОКУ</label><RichTextField formatKey={`screenplay:${selected?.id??'none'}:note`} disabled={!selected} aria-label="Заметка к блоку" value={selected?.note??''} onChange={e=>editor?.commands.updateAttributes('paragraph',{note:e.target.value})}/><label className="marker-label"><input type="checkbox" checked={Boolean(selected?.marker)} onChange={e=>editor?.commands.updateAttributes('paragraph',{marker:e.target.checked?'review':''})}/>Закладка для доработки</label></div>
      {project.blocks.some(b=>b.marker)&&<div className="inspector-section review-bookmarks"><label>ЗАКЛАДКИ</label>{project.blocks.filter(b=>b.marker).map(block=><button key={block.id} onClick={()=>onActive(block.id)}>● {block.text.slice(0,55)||BLOCK_LABELS[block.type]}</button>)}</div>}
      <div className="inspector-section review-comments">
        <label>КОММЕНТАРИИ · {project.comments.filter(item=>!item.resolved).length} открытых</label>
        <div className="review-filters"><select aria-label="Область комментариев" value={commentScope} onChange={event=>setCommentScope(event.target.value as 'block'|'project')}><option value="block">Текущий блок</option><option value="project">Весь проект</option></select><select aria-label="Статус комментариев" value={commentState} onChange={event=>setCommentState(event.target.value as 'open'|'all'|'resolved')}><option value="open">Открытые</option><option value="all">Все</option><option value="resolved">Закрытые</option></select></div>
        {shownComments.map(item=>{
          const missingBlock=!project.blocks.some(block=>block.id===item.blockId);
          const deletedFragment=item.anchors?.some(anchor=>anchor.status==='deleted'||!project.blocks.some(block=>block.id===anchor.blockId))||missingBlock;
          const warning=item.anchors?.some(anchor=>anchor.status!=='current')||deletedFragment;
          const canJump=item.anchors?.length?item.anchors.some(anchor=>positionOf(anchor)!==null):!missingBlock;
          return <article className={`review-comment${item.resolved?' review-resolved':''}${focusedComment===item.id?' review-focused':''}`} key={item.id}>
            <div className="review-comment-heading"><span>{item.resolved?'Закрыт':'Открыт'}</span><button aria-label="Удалить комментарий" title="Удалить комментарий навсегда" onClick={()=>{if(focusedComment===item.id)setFocusedComment(null);changeComments(items=>items.filter(other=>other.id!==item.id));}}>×</button></div>
            {item.anchors?.length?<blockquote>{item.anchors.map(anchor=>anchor.quote).join('\n')}</blockquote>:<small>Комментарий к блоку</small>}
            <RichTextField formatKey={`comments:${item.id}:text`} aria-label="Текст комментария" className="review-comment-text" value={item.text} onChange={event=>changeComments(items=>items.map(other=>other.id===item.id?{...other,text:event.target.value}:other))}/>
            {warning&&<p className="review-warning">{deletedFragment?'Исходный фрагмент удалён.':'Исходный фрагмент изменён; проверьте привязку.'} Цитата сохранена.</p>}
            <div className="review-actions"><button disabled={!canJump} onClick={()=>jumpComment(item)}>К тексту ↗</button><button title={item.resolved?'Вернуть в открытые комментарии':'Закрыть замечание и убрать подсветку текста'} onClick={()=>{if(focusedComment===item.id)setFocusedComment(null);changeComments(items=>items.map(other=>other.id===item.id?{...other,resolved:!other.resolved}:other));}}>{item.resolved?'Открыть снова':'Закрыть'}</button>
              <button disabled={!commentTarget.length} title="Заменить привязку текущим выделением в сценарии" onClick={()=>{changeComments(items=>items.map(other=>other.id===item.id?{...other,blockId:commentTarget[0].blockId,anchors:commentTarget.map(anchor=>({...anchor}))}:other));setFocusedComment(item.id);}}>Привязать к выделению</button>
            </div>
          </article>;
        })}
        {!shownComments.length&&<p className="review-empty">Замечаний по этому фильтру нет.</p>}
        <div className="review-target"><small>{commentTarget.length?`К выделению · ${commentTarget.length} ${commentTarget.length===1?'блок':'блоков'}`:'К текущему блоку'}</small>{commentTarget.length>0&&<blockquote>{commentTarget.map(anchor=>anchor.quote).join('\n')}</blockquote>}</div>
        <RichTextField formatKey="draft:comment:text" runs={commentRuns} onRunsChange={setCommentRuns} ref={commentInput} aria-label="Новый комментарий" value={comment} placeholder="Комментарий… · Ctrl+Alt+M" onChange={event=>setComment(event.target.value)}/>
        <button className="comment-submit" disabled={!comment.trim()||(!commentTarget.length&&!selected)} onClick={()=>{
          const item=commentTarget.length?createRangeComment(comment.trim(),commentTarget):{id:crypto.randomUUID(),blockId:active,text:comment.trim(),createdAt:new Date().toISOString()};
          const current=latest.current.project;
          const next={...current,comments:[...current.comments,item],textFormats:{...current.textFormats,[`comments:${item.id}:text`]:resolveTextRuns(item.text,commentRuns)}};
          latest.current={...latest.current,project:next};onChange(next);setComment('');setCommentRuns([]);setFocusedComment(item.id);setCommentState('open');
        }}>Добавить комментарий</button>
      </div>
      <div className="inspector-section dictionary"><select aria-label="Справочник автодополнения" value={dictionary} onChange={e=>{setDictionary(e.target.value as Dictionary);setCandidate('');setEditing(null);}}>{Object.entries(dictionaryLabels).map(([key,label])=><option value={key} key={key}>{label}</option>)}</select>
        <div className="dictionary-items">{getSuggestions(project)[dictionary].map((item,index)=><div key={index}><button onClick={()=>{setCandidate(item);setEditing(index);}} title="Изменить вариант">{item}</button><button title="Вставить в сценарий" onClick={()=>editor?.chain().focus().insertContent({type:'text',text:item+' '}).run()}>↗</button><button title="Удалить вариант" onClick={()=>{const suggestions=getSuggestions(project);onChange({...project,development:{...development,suggestions:{...suggestions,[dictionary]:suggestions[dictionary].filter((_,i)=>i!==index)}}});}}>×</button></div>)}</div>
        <input aria-label="Вариант автодополнения" placeholder="Новый вариант…" value={candidate} onChange={e=>setCandidate(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')updateDictionary();}}/><button className="comment-submit" onClick={updateDictionary}>{editing===null?'＋ Добавить вариант':'Сохранить изменение'}</button>
      </div><button className="comment-submit inspector-section" onClick={onZen}>Режим фокуса · F5</button>
    </aside>}
    {suggestion&&<div className="autocomplete" role="listbox" aria-label="Автодополнение" style={{left:suggestion.x,top:suggestion.y}}>{suggestion.items.map((item,index)=><button role="option" aria-selected={index===suggestion.index} className={index===suggestion.index?'current':''} key={item} onMouseDown={e=>{e.preventDefault();if(editor)acceptSuggestion(editor,index);}}>{item}</button>)}<small>↑↓ выбрать · Enter/Tab вставить · Esc закрыть</small></div>}
  </div>;
}

