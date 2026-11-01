import { AlignmentType, BorderStyle, Footer, PageNumber, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import type { ScriptRun } from './domain';
import { textRunsHtml } from './richTextModel';

export interface ReportSection {
  heading: string;
  rows: string[][];
  header?: boolean;
  columnWidths?: number[];
  /** Zero-based schema-owned numeric columns for header tables. */
  numericColumns?: number[];
  /** Zero-based numeric value rows (column 1) for headerless records. */
  numericRows?: number[];
  kind?: 'calls' | 'summary' | 'break' | 'warning' | 'day';
  formats?: Record<number, Record<number, ScriptRun[]>>;
}
const ink = '183A42';
const accent = '176473';
const pale = 'EEF5F6';
export const reportEscape = (text: string) => text.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!));

/** Shared production-report layout; screenplay typography is intentionally independent. */
export function reportDocxTitle(title: string, subtitle: string): Paragraph[] {
  return [new Paragraph({ children: [new TextRun({ text: 'КИНОКИТ · ПРОИЗВОДСТВО', size: 18, bold: true, color: accent })], spacing: { after: 100 } }),
    new Paragraph({ children: [new TextRun({ text: title, size: 38, bold: true, color: ink })], keepNext: true, spacing: { after: 90 } }),
    new Paragraph({ children: [new TextRun({ text: subtitle, size: 24, color: ink })], spacing: { after: 220 } })];
}
export function reportDocxFooter(title: string): Footer {
  return new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [
    new TextRun({ text: `${title} · `, size: 16, color: '586A70' }), new TextRun({ children: [PageNumber.CURRENT], size: 16, color: '586A70' }),
  ] })] });
}
export function reportDocxSection(section: ReportSection): (Paragraph | Table)[] {
  const special = section.kind === 'summary' || section.kind === 'break';
  return [new Paragraph({ children: [new TextRun({ text: section.heading, bold: true, size: special ? 28 : 24, color: accent })],
    keepNext: true, spacing: { before: 250, after: 110 } }),
  new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: section.rows.map((row, index) => {
    const header = section.header === true && index === 0;
    return new TableRow({ tableHeader: header, cantSplit: header, children: row.map((text, column) => new TableCell({
      width: { size: section.columnWidths?.[column] ?? (section.kind === 'calls' && row.length === 4 ? [15, 28, 27, 30][column] : special && row.length === 2 ? [35, 65][column] : 100 / row.length), type: WidthType.PERCENTAGE },
      margins: { top: 100, bottom: 100, left: 110, right: 110 },
      shading: { type: ShadingType.CLEAR, fill: header ? ink : special || index % 2 === 1 ? pale : 'FFFFFF' },
      borders: { top: { style: BorderStyle.SINGLE, size: 2, color: 'D9E4E7' }, bottom: { style: BorderStyle.SINGLE, size: 2, color: 'D9E4E7' }, left: { style: BorderStyle.NONE }, right: { style: BorderStyle.NONE } },
      children: [new Paragraph({ spacing: { after: 45 }, children: (section.formats?.[index]?.[column] ?? [{text:text || '—'}]).flatMap(run => run.text.split('\n').map((line,lineIndex) => new TextRun({ text: line || ' ', break:lineIndex ? 1 : undefined,
        font: 'Arial', size: special && column === 1 ? 24 : 19, color: header ? 'FFFFFF' : ink,
        bold: run.bold || header || (section.kind === 'calls' && column === 0) || (special && column === 1), italics:run.italic, underline:run.underline ? {} : undefined,
      }))) })],
    })) });
  }) })];
}

export function reportHtml(title: string, subtitle: string, sections: ReportSection[], landscape = false): string {
  const esc = reportEscape;
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${esc(title)} · ${esc(subtitle)}</title><style>
    *{box-sizing:border-box}body{font:10pt/1.4 Arial,sans-serif;color:#183a42;background:#fff;margin:28px auto;max-width:${landscape ? '1200' : '850'}px;padding:0 24px}
    .toolbar{margin-bottom:24px;display:flex;align-items:center;gap:16px;color:#586a70}button{border:0;border-radius:8px;background:#183a42;color:white;padding:12px 20px;font:inherit;cursor:pointer}
    header{border-bottom:3px solid #176473;padding-bottom:20px;margin-bottom:24px}.brand{font-size:9pt;letter-spacing:.1em;font-weight:700;color:#176473;margin:0 0 8px}h1{font-size:25pt;line-height:1.15;margin:0 0 8px}.project{font-size:13pt;margin:0}
    h2{font-size:12pt;color:#176473;margin:22px 0 9px;break-after:avoid}table{width:100%;border-collapse:collapse;margin-bottom:16px;table-layout:fixed}
    td,th{border-bottom:1px solid #d9e4e7;padding:8px 9px;text-align:left;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere}thead{display:table-header-group}th{background:#183a42;color:#fff;font-size:9pt}tbody tr:nth-child(even){background:#eef5f6}thead tr{break-inside:avoid}td:only-child{line-height:1.5}
    .summary table,.break table{border:1px solid #aac9ce;background:#eef5f6}.summary td:first-child,.break td:first-child{width:35%;color:#176473}.summary td:nth-child(2),.break td:nth-child(2){font-size:13pt;font-weight:700}.calls th:first-child,.calls td:first-child{width:15%;font-weight:700}.calls td:first-child{font-size:12pt}.warning{border-left:3px solid #94631d;padding-left:12px}.warning h2{color:#775014}
    footer{font-size:8pt;color:#586a70;border-top:1px solid #d9e4e7;padding-top:10px;margin-top:24px}
    @page{size:A4${landscape ? ' landscape' : ''};margin:14mm}@media print{body{max-width:none;margin:0;padding:0;font-size:9pt}.toolbar{display:none}header{margin-bottom:16px}h1{font-size:22pt}h2{margin-top:16px}td,th{padding:6px 7px}th{background:#eef5f6;color:#183a42;border-top:1px solid #183a42;border-bottom:1px solid #183a42}td:only-child{break-inside:auto}footer{margin-top:16px}}
    </style></head><body><div class="toolbar"><button onclick="window.print()">Печать / сохранить PDF</button><span>Проверьте поля и ориентацию в окне печати.</span></div><header><p class="brand">КИНОКИТ · ПРОИЗВОДСТВО</p><h1>${esc(title)}</h1><p class="project">${esc(subtitle)}</p></header>
    ${sections.map(section => {
      const renderRow = (row: string[], header: boolean, rowIndex:number) => `<tr>${row.map((value,column) => `<${header ? 'th scope="col"' : 'td'}>${section.formats?.[rowIndex]?.[column] ? textRunsHtml(section.formats[rowIndex][column]) : esc(value || '—')}</${header ? 'th' : 'td'}>`).join('')}</tr>`;
      return `<section class="${section.kind ?? ''}"><h2>${esc(section.heading)}</h2><table>${section.header ? `<thead>${renderRow(section.rows[0], true,0)}</thead>` : ''}<tbody>${section.rows.slice(section.header ? 1 : 0).map((row,index) => renderRow(row, false,index+(section.header?1:0))).join('')}</tbody></table></section>`;
    }).join('')}<footer>КИНОКИТ · ${esc(subtitle)} · ${esc(title)}</footer></body></html>`;
}
