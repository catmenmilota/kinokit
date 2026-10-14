import type { Project, ScriptBlock } from './domain';
import { DEFAULT_BLOCK_STYLES, getDevelopment } from './development';
import { getScreenplayBlockNumbers, getScreenplayExportSettings, type ScreenplayExportSettings } from './screenplayExportSettings';

const escapeHtml=(text:string)=>text.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!));
const cssString=(text:string)=>`"${text.replace(/[\\"<>\u0000-\u001f]/g,char=>`\\${char.codePointAt(0)!.toString(16)} `)}"`;

/** A separate document avoids leaking editor decorations or mobile layout into printed pages. */
export function screenplayPrintHtml(project:Project,settings:ScreenplayExportSettings=getScreenplayExportSettings(project),parts:{title?:boolean;body?:boolean}={}):string {
  const development=getDevelopment(project);const title=development.titlePage;
  const strict=project.strictFormatting!==false;
  const base=strict?DEFAULT_BLOCK_STYLES.action:{...DEFAULT_BLOCK_STYLES.action,...development.settings.styles.action};
  const numbers=getScreenplayBlockNumbers(project.blocks);
  const paragraphs=project.blocks.filter(block=>!['note','textnote'].includes(block.type)).map((block:ScriptBlock)=>{
    const style=strict?DEFAULT_BLOCK_STYLES[block.type]:{...DEFAULT_BLOCK_STYLES[block.type],...development.settings.styles[block.type]};
    const uppercase=['scene','character','transition','participants'].includes(block.type);
    let runs=block.runs?.length&&block.runs.map(run=>run.text).join('')===block.text?block.runs.map(run=>({...run})): [{text:block.text,bold:block.bold,italic:block.italic,underline:block.underline}];
    if(uppercase)runs=runs.map(run=>({...run,text:run.text.toLocaleUpperCase('ru')}));
    const text=runs.map(run=>run.text).join('');
    if(block.type==='parenthetical'&&text.trim()&&!text.trim().startsWith('(')){
      runs[0].text=`(${runs[0].text.trimStart()}`;runs[runs.length-1].text=`${runs.at(-1)!.text.trimEnd()})`;
    }
    const number=numbers.get(block.id);
    const prefix=block.type==='scene'&&settings.sceneNumbers?`${number?.scene}. `:block.type==='dialogue'&&settings.dialogueNumbers?`${number?.dialogue}. `:'';
    const content=runs.map(run=>{let value=escapeHtml(run.text);if(!strict){if(run.bold)value=`<strong>${value}</strong>`;if(run.italic)value=`<em>${value}</em>`;if(run.underline)value=`<u>${value}</u>`;if('highlight' in run&&run.highlight)value=`<mark>${value}</mark>`;}return value;}).join('');
    const alignment=block.type==='transition'?'right':project.scriptAlignment!=='left'&&['action','dialogue','lyrics'].includes(block.type)?'justify':'left';
    return `<p class="block type-${block.type}" style="font-family:${escapeHtml(cssString(style.fontFamily))};font-size:${style.fontSize}pt;margin-left:${style.indentLeft}mm;margin-right:${style.indentRight}mm;text-align:${alignment}">${escapeHtml(prefix)}${content||'&#160;'}</p>`;
  }).join('');
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${escapeHtml(project.title)} — сценарий</title><style>
    *{box-sizing:border-box}body{margin:0;background:#fff;color:#222;font:${base.fontSize}pt/1 ${cssString(base.fontFamily)},monospace}
    .print-controls{font:14px/1.5 system-ui;background:#edf4f6;color:#18343e;padding:16px;display:flex;gap:16px;align-items:center;flex-wrap:wrap}.print-controls button{font:inherit;padding:12px 16px;cursor:pointer;background:#174a58;color:#fff;border:0;border-radius:8px}
    .document{width:210mm;margin:20px auto;padding:25mm 25mm 12.5mm 37.5mm;background:#fff;box-shadow:0 0 0 1px #ccc}
    .title-page{display:flex;flex-direction:column;min-height:250mm;break-after:page;page-break-after:always;font:${base.fontSize}pt/1.5 ${cssString(base.fontFamily)},monospace}.title-center{text-align:center;padding-top:60mm}.title-center h1{font:inherit;text-transform:uppercase;margin:0 0 18mm}.title-center p{white-space:pre-wrap;margin:5mm 0}.title-page footer{margin-top:auto;display:flex;justify-content:space-between;gap:12mm;white-space:pre-wrap;padding-bottom:4mm}.title-contacts{max-width:110mm;overflow-wrap:anywhere}
    .block{white-space:pre-wrap;overflow-wrap:break-word;margin-top:0;margin-bottom:0;min-height:1em}.type-scene,.type-action,.type-transition,.type-title{margin-top:12pt;margin-bottom:12pt}.type-character{margin-top:12pt}.type-scene,.type-character,.type-parenthetical{break-after:avoid}.type-parenthetical,.type-title{break-inside:avoid}mark{color:inherit;background:#bdeaf0}
    @page{size:A4;margin:25mm 25mm 12.5mm 37.5mm;
      @top-left{content:${settings.header?cssString(settings.header):'none'};font:${base.fontSize}pt/1 ${cssString(base.fontFamily)},monospace;white-space:pre-wrap;width:120mm;vertical-align:middle}
      @top-right{content:${settings.pageNumbers?'counter(page) "."':'none'};font:${base.fontSize}pt/1 ${cssString(base.fontFamily)},monospace;vertical-align:middle}
      @bottom-left{content:${settings.footer?cssString(settings.footer):'none'};font:${base.fontSize}pt/1 ${cssString(base.fontFamily)},monospace;white-space:pre-wrap;vertical-align:middle}
    }
    ${parts.title !== false ? "@page:first{counter-reset:page 0;@top-left{content:none}@top-right{content:none}@bottom-left{content:none}}" : ""}
    @media print{.print-controls{display:none}.document{width:auto;margin:0;padding:0;box-shadow:none}}
    @media screen and (max-width:850px){.document{margin:12px 0}}
  </style></head><body><div class="print-controls"><button onclick="window.print()">Печать / сохранить PDF</button><span>A4 · Отключите стандартные колонтитулы браузера. Пользовательские колонтитулы и номера страниц поддерживаются в современных Chrome/Edge; проверьте предпросмотр.</span></div><main class="document">${parts.title !== false ? `<section class="title-page"><div class="title-center"><h1>${escapeHtml(title.title||project.title)}</h1>${[title.genre,title.author,title.additional].filter(Boolean).map(value=>`<p>${escapeHtml(value)}</p>`).join('')}</div><footer><span class="title-contacts">${escapeHtml(title.contacts)}</span><span>${escapeHtml(title.year)}</span></footer></section>` : ""}${parts.body !== false ? `<article>${paragraphs}</article>` : ""}</main></body></html>`;
}

export function printScreenplay(project:Project,settings:ScreenplayExportSettings):void {
  const html=screenplayPrintHtml(project,settings);
  const popup=window.open('','_blank','width=1000,height=850');
  if(!popup)throw new Error('Разрешите всплывающее окно для печати сценария.');
  popup.document.write(html);popup.document.close();popup.focus();
}
