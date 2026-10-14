import type { Project } from './domain';
import type { NotebookSection } from './projectNotebookExport';
import { ExportActions } from './ExportCenter';

export default function NotebookExportButtons({section}:{project:Project;section:NotebookSection;onError:(message:string)=>void}) {
  return <div className="notebook-export-actions"><ExportActions documents={[section]}/></div>;
}
