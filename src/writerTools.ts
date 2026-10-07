import { BLOCK_LABELS, type ScriptBlock, type ScriptRun } from './domain';

export interface ScriptIssue { id:string; label:string; detail:string }
export function inspectScript(blocks:ScriptBlock[]): ScriptIssue[] {
  const issues:ScriptIssue[]=[]; const scenes=new Set<string>(); let speaker=false;
  for(const block of blocks) {
    if(!block.text.trim()) issues.push({id:block.id,label:'Пустой блок',detail:BLOCK_LABELS[block.type]});
    if(block.type==='scene') {
      speaker=false;const title=block.text.trim().replace(/\s+/g,' ').toLocaleUpperCase('ru');
      if(title && scenes.has(title)) issues.push({id:block.id,label:'Повторяющийся заголовок сцены',detail:block.text});
      if(title) scenes.add(title);
    } else if(block.type==='character') speaker=!!block.text.trim();
    else if(block.type==='dialogue'||block.type==='parenthetical') {
      if(!speaker) issues.push({id:block.id,label:'Реплика или ремарка без персонажа',detail:block.text||BLOCK_LABELS[block.type]});
    } else if(!['note','textnote'].includes(block.type)) speaker=false;
  }
  return issues;
}

/** Convert punctuation using spans, preserving formatting even when an edit spans several runs. */
export function typographyBlock(block:ScriptBlock,options:{ellipsis:boolean;quotes:boolean}):ScriptBlock {
  const edits:{from:number;to:number;text:string}[]=[];
  if(options.ellipsis) for(const match of block.text.matchAll(/\.{3}/g)) edits.push({from:match.index!,to:match.index!+3,text:'…'});
  if(options.quotes) for(const match of block.text.matchAll(/"([^"\n]+)"/g)) {
    edits.push({from:match.index!,to:match.index!+1,text:'«'});
    const end=match.index!+match[0].length;edits.push({from:end-1,to:end,text:'»'});
  }
  edits.sort((a,b)=>a.from-b.from);if(!edits.length)return block;
  const source=block.runs?.length?block.runs:[{text:block.text,bold:block.bold,italic:block.italic,underline:block.underline}];
  const spans=source.map((run,index)=>({run,from:source.slice(0,index).reduce((sum,r)=>sum+r.text.length,0)}));
  const out:ScriptRun[]=[];
  const append=(text:string,style:ScriptRun)=>{
    if(!text)return;const {bold,italic,underline,highlight}=style;const prev=out[out.length-1];
    if(prev&&prev.bold===bold&&prev.italic===italic&&prev.underline===underline&&prev.highlight===highlight)prev.text+=text;
    else out.push({text,...(bold?{bold}:{}),...(italic?{italic}:{}),...(underline?{underline}:{}),...(highlight?{highlight}:{})});
  };
  const slice=(from:number,to:number)=>{for(const {run,from:start} of spans){const end=start+run.text.length;const a=Math.max(from,start);const b=Math.min(to,end);if(b>a)append(run.text.slice(a-start,b-start),run);}};
  let position=0;
  for(const edit of edits){slice(position,edit.from);const style=spans.find(span=>span.from<=edit.from&&span.from+span.run.text.length>edit.from)?.run??source[0];append(edit.text,style);position=edit.to;}
  slice(position,block.text.length);
  return {...block,text:out.map(run=>run.text).join(''),...(block.runs?{runs:out}:{})};
}
