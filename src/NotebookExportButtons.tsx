import { useState } from 'react';
import type { Project } from './domain';
import { exportProjectNotebookCsv, exportProjectNotebookDocx, exportProjectNotebookXlsx, printProjectNotebook, type NotebookSection } from './projectNotebookExport';

export default function NotebookExportButtons({project,section,onError}:{project:Project;section:NotebookSection;onError:(message:string)=>void}) {
  const [busy,setBusy]=useState(false);
  const run=(format:'csv'|'docx'|'pdf'|'xlsx')=>{
    if(busy)return;
    try {
      if(format==='csv')exportProjectNotebookCsv(project,section);
      else if(format==='pdf')printProjectNotebook(project,section);
      else {setBusy(true);void (format==='xlsx'?exportProjectNotebookXlsx(project,section):exportProjectNotebookDocx(project,section)).catch(error=>onError(error instanceof Error?error.message:String(error))).finally(()=>setBusy(false));}
    } catch(error){onError(error instanceof Error?error.message:String(error));}
  };
  return <div role="group" aria-label="Экспорт всего раздела" style={{display:'flex',flexWrap:'wrap',gap:8,alignItems:'center',margin:'0 0 16px'}}>
    <span style={{fontSize:12,color:'var(--text-muted)'}}>Весь раздел:</span><button className="outline-button" disabled={busy} onClick={()=>run('xlsx')}>Excel</button><button className="outline-button" disabled={busy} onClick={()=>run('csv')}>Таблица CSV</button>
    <button className="outline-button" disabled={busy} onClick={()=>run('docx')}>{busy?'Подготовка…':'Word'}</button><button className="outline-button" disabled={busy} onClick={()=>run('pdf')}>Печать / PDF</button>
  </div>;
}
