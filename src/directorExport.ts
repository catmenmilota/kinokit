import { fieldTextRuns, textRunsHtml } from './richTextModel';
import type { Project } from './domain';
import { formatDirectorDuration, getDirector, getDirectorCell, getDirectorStatistics, getShotSourceStatus, groupDirectorShots } from './director';
import { reportDocxFooter, reportDocxSection, reportDocxTitle, reportEscape as escapeHTML } from './reportDesign';
const sourceLabels = { manual: 'Ручной кадр', current: 'Связан с текстом', changed: 'Исходник изменён', deleted: 'Исходник удалён' };
function loadImage(data: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = () => reject(new Error('Не удалось прочитать изображение раскадровки.')); image.src = data; });
}
function filename(title: string) { return title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'Сценарий'; }

export interface DirectorExportSelection { overview?:boolean; details?:boolean; dialogue?:boolean; storyboards?:boolean; fields?:string[] }
const selectedDirectorColumns = (selection:DirectorExportSelection) => [0,1,2,3,4,5,6,7].filter(index => !selection.fields || index === 0 || selection.fields.includes(index===1?'text':index===6?'duration':index===7?'storyboards':'technical')).filter(index=>index!==7 || selection.storyboards!==false);
export async function createDirectorDocxDocument(project: Project, selection:DirectorExportSelection = {}) {
  const { Document, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, PageOrientation, ImageRun, ShadingType } = await import('docx');
  const director = getDirector(project); const statistics = getDirectorStatistics(project);
  const columns = selectedDirectorColumns(selection);
  const headings = ['Кадр', 'Описание', 'План / крупность', 'Камера', 'Движение', 'Звук', 'Сек.', 'Раскадровка'];
  const children: (InstanceType<typeof Paragraph> | InstanceType<typeof Table>)[] = [
    ...reportDocxTitle('Режиссёрский сценарий', project.title),
    ...(selection.overview !== false ? [new Paragraph({ children: [new TextRun({ text: `${statistics.shots} кадров · указанный хронометраж ${formatDirectorDuration(statistics.duration)}`, color: '586A70', size: 20 })], spacing: { after: 200 } })] : []),
  ];
  const widths = [6, 25, 9, 9, 9, 12, 5, 25];
  const textCell = (text: string, header = false, width = 12, formatKey?:string) => new TableCell({ width: { size: width, type: WidthType.PERCENTAGE }, margins: { top: 90, bottom: 90, left: 90, right: 90 }, children: [new Paragraph({ children: fieldTextRuns(project, formatKey ?? '', text || '—').flatMap(run => run.text.split('\n').map((line,index) => new TextRun({ text:line || ' ', break:index ? 1 : undefined, font:'Arial', size:header?18:17, bold:header||run.bold, italics:run.italic, underline:run.underline?{}:undefined, color:header?'FFFFFF':'183A42' }))), spacing:{after:55} })], shading: header ? { type: ShadingType.CLEAR, fill: '183A42' } : undefined });
  let frame = 0;
  for (const group of groupDirectorShots(project).filter(item => item.shots.length)) {
    children.push(new Paragraph({ keepNext: true, children: [new TextRun({ text: `${group.number ? `${group.number}. ` : ''}${group.title}`, font: 'Arial', size: 25, bold: true, color: '176473' })], spacing: { before: 240, after: 140 } }));
    const firstFrame = frame + 1;
    const rows = [new TableRow({ tableHeader: true, cantSplit: true, children: columns.map(index => textCell(headings[index], true, widths[index])) })];
    for (const shot of group.shots) {
      frame++;
      const imageParagraphs: InstanceType<typeof Paragraph>[] = [];
      for (const image of selection.storyboards !== false && columns.includes(7) ? shot.storyboards : []) {
        try {
          const decoded = await loadImage(image.data);
          let data = image.data; let type: 'jpg' | 'png' | 'gif' = image.mimeType === 'image/jpeg' ? 'jpg' : image.mimeType === 'image/gif' ? 'gif' : 'png';
          if (image.mimeType === 'image/webp') {
            const canvas = document.createElement('canvas'); canvas.width = decoded.naturalWidth; canvas.height = decoded.naturalHeight;
            const context = canvas.getContext('2d'); if (!context) throw new Error('Не удалось подготовить WebP к экспорту.');
            context.drawImage(decoded, 0, 0); data = canvas.toDataURL('image/png'); type = 'png';
          }
          const ratio = Math.min(125 / decoded.naturalWidth, 95 / decoded.naturalHeight, 1);
          imageParagraphs.push(new Paragraph({ children: [new ImageRun({ type, data, transformation: { width: Math.max(1, Math.round(decoded.naturalWidth * ratio)), height: Math.max(1, Math.round(decoded.naturalHeight * ratio)) }, altText: { name: image.name, description: image.name, title: image.name } })], spacing: { after: 80 } }));
          imageParagraphs.push(new Paragraph({ children: [new TextRun({ text: image.name, size: 14 })] }));
        } catch (error) { throw new Error(`Кадр ${frame}, «${image.name}»: ${error instanceof Error ? error.message : String(error)}`); }
      }
      const imageCell = new TableCell({ width: { size: widths[7], type: WidthType.PERCENTAGE }, children: imageParagraphs.length ? imageParagraphs : [new Paragraph('—')] });
      const state = getShotSourceStatus(project, shot);
      const cells = [`${frame}\n${sourceLabels[state]}`, shot.description, shot.framing, shot.camera, shot.movement, shot.sound, shot.duration ? String(shot.duration) : '—'].map((text, index) => textCell(text, false, widths[index], index>0 && index<6 ? `director:${shot.id}:${['','description','framing','camera','movement','sound'][index]}` : undefined)).concat(imageCell);
      rows.push(new TableRow({ children: columns.map(index=>cells[index]) }));
    }
    if (selection.details !== false) children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows }));
    if (selection.dialogue !== false && (!selection.fields || selection.fields.includes('dialogue')) && director.columns.length) children.push(...reportDocxSection({ heading: 'Реплики и дополнительные поля кадров', header: true, columnWidths: [8, 20, 72], rows: [['Кадр', 'Поле', 'Содержание'],
      ...group.shots.flatMap((shot, index) => director.columns.map(column => [String(firstFrame + index), column.name, getDirectorCell(project, shot, column)]))], formats:Object.fromEntries(group.shots.flatMap(shot => director.columns.map(column => ({shot,column}))).map(({shot,column},index) => [index+1,{2:fieldTextRuns(project,`director:${shot.id}:cell:${column.id}`,getDirectorCell(project,shot,column))}])) }));
  }
  const output = new Document({ creator: 'КИНОКИТ', title: `${project.title} — режиссёрский сценарий`, styles: { default: { document: { run: { font: 'Arial', size: 18 } } } }, sections: [{ properties: { page: { size: { orientation: PageOrientation.LANDSCAPE, width: 16838, height: 11906 }, margin: { top: 680, right: 680, bottom: 680, left: 680 } } }, footers: { default: reportDocxFooter(project.title) }, children }] });
  return output;
}

export function directorPrintHtml(project: Project, selection:DirectorExportSelection = {}): string {
  const director = getDirector(project); const statistics = getDirectorStatistics(project); let frame = 0;
  const columns = selectedDirectorColumns(selection);
  const headings = ['Кадр', 'Описание', 'План / крупность', 'Камера', 'Движение', 'Звук', 'Сек.', 'Раскадровка'];
  const tables = groupDirectorShots(project).filter(group => group.shots.length).map(group => {
    const firstFrame = frame + 1;
    return `<section><h2>${escapeHTML(`${group.number ? `${group.number}. ` : ''}${group.title}`)}</h2>${selection.details !== false ? `<table class="shots"><thead><tr>${columns.map(index => `<th scope="col">${escapeHTML(headings[index])}</th>`).join('')}</tr></thead><tbody>${group.shots.map(shot => {
    const cells = [String(++frame), shot.description, shot.framing, shot.camera, shot.movement, shot.sound, shot.duration ? String(shot.duration) : '—'];
    const rendered = cells.map((cell,index) => `<td>${index>0 && index<6 ? textRunsHtml(fieldTextRuns(project,`director:${shot.id}:${['','description','framing','camera','movement','sound'][index]}`,cell)) : escapeHTML(cell)}</td>`).concat(`<td class="storyboard-cell">${(selection.storyboards !== false ? shot.storyboards : []).map(image => `<figure><img src="${escapeHTML(image.data)}" alt="${escapeHTML(image.name)}"/><figcaption>${escapeHTML(image.name)}</figcaption></figure>`).join('') || '—'}</td>`); return `<tr>${columns.map(index=>rendered[index]).join('')}</tr>`;
  }).join('')}</tbody></table>` : ''}${selection.dialogue !== false && (!selection.fields || selection.fields.includes('dialogue')) && director.columns.length ? `<h3>Реплики и дополнительные поля кадров</h3><table class="details"><thead><tr><th scope="col">Кадр</th><th scope="col">Поле</th><th scope="col">Содержание</th></tr></thead><tbody>${group.shots.flatMap((shot, index) => director.columns.map(column => `<tr><td>${firstFrame + index}</td><td>${escapeHTML(column.name)}</td><td>${textRunsHtml(fieldTextRuns(project,`director:${shot.id}:cell:${column.id}`,getDirectorCell(project, shot, column) || '—'))}</td></tr>`)).join('')}</tbody></table>` : ''}</section>`;
  }).join('');
  return `<!doctype html><html lang="ru"><head><meta charset="UTF-8"/><title>${escapeHTML(project.title)} — режиссёрский сценарий</title><style>@page{size:A4 landscape;margin:10mm;@top-right{content:counter(page);font:8pt Arial}}*{box-sizing:border-box}body{margin:28px auto;max-width:1250px;padding:0 20px;color:#183a42;font:10pt/1.4 Arial,sans-serif}header{border-bottom:3px solid #176473;padding-bottom:18px;margin-bottom:20px}.brand{color:#176473;letter-spacing:.1em;font-size:9pt;font-weight:700}h3{font-size:11pt;color:#176473;break-after:avoid}footer{border-top:1px solid #d9e4e7;margin-top:20px;padding-top:10px;font-size:8pt;color:#586a70}h1{font-size:25pt;margin:8px 0}h2{font-size:13pt;color:#176473;margin:25px 0 10px;break-after:avoid}table{width:100%;border-collapse:collapse;table-layout:fixed}thead{display:table-header-group}thead tr{break-inside:avoid}tbody tr:nth-child(even){background:#eef5f6}th,td{border-bottom:1px solid #d9e4e7;padding:7px;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere}th{background:#183a42;color:white;text-align:left;font-size:9pt}.shots th:first-child{width:6%}.shots th:nth-child(2){width:25%}.shots th:nth-child(7){width:5%}.shots th:nth-child(8){width:25%}.details th:first-child{width:8%}.details th:nth-child(2){width:20%}.details td:last-child{font-size:10pt;line-height:1.5}figure{margin:0 0 7px}img{display:block;width:100%;height:auto;max-height:160px;object-fit:contain}figcaption{font-size:8px;margin-top:3px}p{color:#4c5866}.print-hint{background:#edf3f5;padding:12px;border-radius:8px;font-size:12px}@media print{body{margin:0;padding:0;max-width:none}.print-hint{display:none}h1{font-size:22pt}td,th{padding:5px;font-size:8pt}th{background:#eef5f6;color:#183a42;border-top:1px solid #183a42;border-bottom:1px solid #183a42}}</style></head><body><div class="print-hint">В диалоге печати выберите «Сохранить как PDF». Формат: A4, альбомная ориентация.</div><header><p class="brand">КИНОКИТ · ПРОИЗВОДСТВО</p><h1>Режиссёрский сценарий</h1><p>${escapeHTML(project.title)}</p></header>${selection.overview !== false ? `<p>${statistics.shots} кадров · указанный хронометраж ${formatDirectorDuration(statistics.duration)}</p>` : ""}${tables}<footer>КИНОКИТ · ${escapeHTML(project.title)} · Режиссёрский сценарий</footer></body></html>`;
}

export async function printDirector(project: Project): Promise<void> {
  const popup = window.open('', '_blank'); if (!popup) throw new Error('Разрешите всплывающее окно для печати режиссёрского сценария.');
  popup.document.write(directorPrintHtml(project));
  popup.document.close();
  try {
    await Promise.all(Array.from(popup.document.images).map(image => image.complete ? image.naturalWidth ? Promise.resolve() : Promise.reject(new Error(`Не удалось прочитать «${image.alt}».`)) : new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error(`Не удалось прочитать «${image.alt}».`)); })));
    popup.focus(); popup.print();
  } catch (error) { popup.close(); throw error; }
}

export async function exportDirectorDocx(project: Project): Promise<void> {
  const { Packer } = await import('docx');
  const blob = await Packer.toBlob(await createDirectorDocxDocument(project));
  const url = URL.createObjectURL(blob); const link = document.createElement('a');
  link.href = url; link.download = `${filename(project.title)} — режиссёрский сценарий.docx`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
