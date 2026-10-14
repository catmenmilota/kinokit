import initSqlJs, { type Database } from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { DOMParser } from '@xmldom/xmldom';
import { AlignmentType, Document, Footer, Header, Packer, PageNumber, Paragraph, TabStopType, TextRun } from 'docx';
import { createBlock, createProject, validateProject, type BlockType, type Project, type ScriptBlock } from './domain';
import { DEFAULT_BLOCK_STYLES, getDevelopment, type BlockStyle, type Suggestions } from './development';
import { getScreenplayBlockNumbers, getScreenplayExportSettings, type ScreenplayExportSettings } from './screenplayExportSettings';

export function exportProject(project: Project): string {
  return JSON.stringify({ format: 'kinokit', version: 1, project }, null, 2);
}
function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function filename(title: string) { return title.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').trim() || 'Сценарий'; }
export function downloadProject(project: Project): void {
  download(new Blob([exportProject(project)], { type: 'application/json;charset=utf-8' }), `${filename(project.title)}.kinokit`);
}
export function parseProjectJSON(text: string): Project {
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { throw new Error('Не удалось прочитать JSON проекта.'); }
  if (!parsed || typeof parsed !== 'object' || !('format' in parsed) || parsed.format !== 'kinokit'
    || !('version' in parsed) || parsed.version !== 1 || !('project' in parsed))
    throw new Error('Неподдерживаемый формат или версия .kinokit.');
  return validateProject(parsed.project);
}
export async function importProject(file: File): Promise<Project> {
  if (/\.kitsp$/i.test(file.name)) return importKitspBytes(new Uint8Array(await file.arrayBuffer()));
  if (/\.(kinokit|json)$/i.test(file.name)) return parseProjectJSON(await file.text());
  throw new Error('Выберите файл .kinokit или .kitsp (KIT Scenarist).');
}

const KIT_TYPES: Record<string, BlockType> = {
  scene_heading: 'scene', action: 'action', character: 'character', dialog: 'dialogue',
  dialogue: 'dialogue', lyrics: 'lyrics', parenthetical: 'parenthetical', title: 'title',
  shot: 'action', transition: 'transition', scene_characters: 'participants',
  note: 'note', textnote: 'textnote', text_note: 'textnote',
};
export function parseKitScript(xml: string): ScriptBlock[] {
  const errors: string[] = [];
  const document = new DOMParser({ onError: (level, message) => {
    if (level === 'error' || level === 'fatalError') errors.push(message);
  } }).parseFromString(xml, 'text/xml');
  if (errors.length || document.documentElement?.tagName !== 'scenario')
    throw new Error('Повреждена XML-разметка сценария KIT Scenarist.');
  const blocks: ScriptBlock[] = [];
  const usedIds = new Set<string>();
  for (let node = document.documentElement.firstChild; node; node = node.nextSibling) {
    if (node.nodeType !== 1) continue;
    const element = node as import('@xmldom/xmldom').Element;
    const values = Array.from(element.getElementsByTagName('v'));
    const text = values.map(v => v.textContent ?? '').join('\n');
    if (element.tagName === 'scene_characters') {
      const scene = [...blocks].reverse().find(b => b.type === 'scene');
      if (scene) scene.note = `Персонажи сцены (KIT Scenarist): ${text}`;
    }
    const type = KIT_TYPES[element.tagName] ?? 'action';
    const block = createBlock(type, text);
    const sourceId = element.getAttribute('uuid')?.replace(/[{}]/g, '');
    if (sourceId && !usedIds.has(sourceId)) block.id = sourceId;
    usedIds.add(block.id);
    if (!KIT_TYPES[element.tagName]) block.note = `Исходный тип KIT Scenarist: ${element.tagName}`;
    blocks.push(block);
  }
  if (!blocks.length) throw new Error('В файле KIT Scenarist нет блоков сценария.');
  return blocks;
}
function query(db: Database, sql: string): Record<string, unknown>[] {
  const result = db.exec(sql)[0];
  return result ? result.values.map(row => Object.fromEntries(result.columns.map((column, index) => [column, row[index]]))) : [];
}
// Qt rich-text fields carry HTML; import their readable text without embedding markup.
function researchText(value: unknown): string {
  if (typeof value !== 'string') return '';
  if (!/<(?:html|body|p|div|span|br)\b/i.test(value)) return value;
  const normalized = value.replace(/<(?:style|script)\b[^>]*>[\s\S]*?<\/(?:style|script)>/gi,'')
    .replace(/<br\s*\/?\s*>/gi, '\n').replace(/<(?:p|div|li|h[1-6])\b[^>]*>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6])\s*>/gi, '\n');
  const markup = /<html\b/i.test(normalized) ? normalized : `<html><body>${normalized}</body></html>`;
  let text: string;
  if (typeof globalThis.DOMParser === 'function') {
    // Qt stores HTML, including optional/unclosed tags. Browser HTML recovery is
    // required here; the screenplay itself continues to use strict XML parsing.
    const doc = new globalThis.DOMParser().parseFromString(markup, 'text/html');
    doc.querySelectorAll('script,style').forEach(node => node.remove());
    text = doc.body.textContent ?? '';
  } else {
    const parser = new DOMParser({ onError: () => {} });
    try {
      const doc = parser.parseFromString(markup, 'text/html');
      text = doc.getElementsByTagName('body')[0]?.textContent ?? doc.documentElement?.textContent ?? '';
    } catch {
      // Non-browser import tools have no HTML recovery parser. Preserve readable
      // content and decode HTML entities using a balanced text-only document.
      const plain = normalized.replace(/<[^>]*>/g, '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const doc = parser.parseFromString(`<html><body><div>${plain}</div></body></html>`, 'text/html');
      text = doc.getElementsByTagName('body')[0]?.textContent ?? plain;
    }
  }
  return text.replace(/\n{3,}/g, '\n\n').trim();
}
export function projectFromKitDatabase(db: Database): Project {
  const tables = new Set(query(db, "SELECT name FROM sqlite_master WHERE type='table'").map(r => r.name));
  if (!tables.has('scenario')) throw new Error('В базе отсутствует сценарий KIT Scenarist.');
  const rows = query(db, 'SELECT text FROM scenario WHERE is_draft=0 ORDER BY id LIMIT 1');
  if (!rows.length || typeof rows[0].text !== 'string') throw new Error('В базе отсутствует основной сценарий.');
  const metadata = Object.fromEntries((tables.has('scenario_data') ? query(db, 'SELECT data_name,data_value FROM scenario_data') : [])
    .map(row => [String(row.data_name), researchText(row.data_value)]));
  const project = createProject(metadata.name || 'Импорт KIT Scenarist');
  const development = getDevelopment(project);
  development.titlePage = { title: project.title, genre: metadata.genre || '', author: metadata.author || '',
    additional: metadata.additional_info || '', contacts: metadata.contacts || '', year: metadata.year || '' };
  development.logline = metadata.logline || '';
  development.synopsis = metadata.synopsis || '';
  const dictionaries: Array<[keyof Suggestions,string]> = [['scenePlaces','places'],['sceneTimes','times'],
    ['sceneDays','scenary_days'],['characterStates','character_states'],['transitions','transitions']];
  for (const [field,table] of dictionaries) {
    if (!tables.has(table) || !development.suggestions) continue;
    const values = query(db, `SELECT name FROM ${table} ORDER BY id`).map(row=>researchText(row.name)).filter(Boolean);
    if (values.length) development.suggestions[field] = [...new Set(values)];
  }
  project.development = development;
  project.blocks = parseKitScript(rows[0].text);
  if (tables.has('research')) {
    const entries = query(db, 'SELECT * FROM research ORDER BY sort_order,id');
    project.characters = entries.filter(c => Number(c.type) === 101)
      .map(c => ({ id: crypto.randomUUID(), name: researchText(c.name), description: researchText(c.description) }));
    development.locations = entries.filter(c => Number(c.type) === 201)
      .map(c => ({ id: crypto.randomUUID(), name: researchText(c.name), description: researchText(c.description) }));
    // Preserve readable research items and links. Image blobs and empty category nodes are intentionally omitted.
    development.documents = entries.filter(c => ![101,201].includes(Number(c.type)))
      .flatMap(c => {
        const text = researchText(c.description);
        const url = typeof c.url === 'string' ? c.url : '';
        const data = [text,url].filter(Boolean).join('\n\n');
        return data ? [{ id: crypto.randomUUID(), name: researchText(c.name) || 'Материал KIT Scenarist',
          mimeType: 'text/plain', data, size: new TextEncoder().encode(data).length, createdAt: project.updatedAt }] : [];
      });
  }
  if (tables.has('script_versions')) {
    for (const row of query(db, 'SELECT name, datetime, script_text FROM script_versions ORDER BY id')) {
      if (typeof row.script_text === 'string' && row.script_text.includes('<scenario')) {
        project.versions.push({ id: crypto.randomUUID(), name: String(row.name ?? 'Версия KIT Scenarist'),
          createdAt: Number.isFinite(Date.parse(String(row.datetime))) ? new Date(String(row.datetime)).toISOString() : project.updatedAt,
          blocks: parseKitScript(row.script_text) });
      }
    }
  }
  return validateProject(project);
}
export async function importKitspBytes(bytes: Uint8Array, wasmLocation = wasmUrl): Promise<Project> {
  if (new TextDecoder().decode(bytes.slice(0, 16)) !== 'SQLite format 3\0')
    throw new Error('Файл .kitsp не является базой SQLite KIT Scenarist.');
  const SQL = await initSqlJs({ locateFile: () => wasmLocation });
  let db: Database | undefined;
  try { db = new SQL.Database(bytes); return projectFromKitDatabase(db); }
  catch (error) { throw new Error(`Не удалось импортировать KIT Scenarist: ${error instanceof Error ? error.message : 'повреждён файл'}`); }
  finally { db?.close(); }
}

const cm = (value: number) => Math.round(value * 567);
function scriptParagraph(block: ScriptBlock, strict: boolean, previous?: ScriptBlock, justify = true, number?: number, style?: BlockStyle): Paragraph[] {
  if (block.type === 'note' || block.type === 'textnote') return [];
  const uppercase = ['scene','character','transition','participants'].includes(block.type);
  let text = uppercase ? block.text.toLocaleUpperCase('ru') : block.text;
  if (block.type === 'parenthetical' && text.trim() && !text.trim().startsWith('(')) text = `(${text.trim()})`;
  if (block.type === 'title') text = text.replace(/^\s*\(/, '').replace(/\)\s*$/, '');
  const indent = !strict && style ? { left: cm(style.indentLeft / 10), right: cm(style.indentRight / 10) } : block.type === 'character' ? { left: cm(6.75) }
    : block.type === 'dialogue' || block.type === 'lyrics' ? { left: cm(3.75), right: cm(3.75) }
    : block.type === 'parenthetical' || block.type === 'title' ? { left: cm(5.5), right: cm(4.5) } : undefined;
  const runs = block.runs?.length && block.runs.map(run=>run.text).join('') === block.text
    ? block.runs.map(run=>({...run,text:uppercase?run.text.toLocaleUpperCase('ru'):run.text}))
    : [{text,bold:block.bold,italic:block.italic,underline:block.underline}];
  if (block.type === 'title') {
    runs[0] = {...runs[0],text:runs[0].text.replace(/^\s*\(/,'')};
    runs[runs.length-1] = {...runs[runs.length-1],text:runs[runs.length-1].text.replace(/\)\s*$/,'')};
  }
  if (block.type === 'parenthetical' && runs.map(run=>run.text).join('') !== text) {
    runs[0] = {...runs[0],text:`(${runs[0].text.trimStart()}`};
    runs[runs.length-1] = {...runs[runs.length-1],text:`${runs[runs.length-1].text.trimEnd()})`};
  }
  const paragraph = new Paragraph({
    children: [ ...(number !== undefined ? [new TextRun({ text: `${number}. `, font: strict ? 'Courier New' : style?.fontFamily ?? 'Courier New', size: strict ? 24 : (style?.fontSize ?? 12) * 2 })] : []),
      ...runs.flatMap(run => run.text.split('\n').map((line,index) => new TextRun({ text: line, break: index ? 1 : undefined,
        font: strict ? 'Courier New' : style?.fontFamily ?? 'Courier New', size: strict ? 24 : (style?.fontSize ?? 12) * 2, bold: !strict && run.bold, italics: !strict && run.italic,
        underline: !strict && run.underline ? {} : undefined,
        highlight: !strict && 'highlight' in run && run.highlight ? 'yellow' : undefined }))) ],
    indent, alignment: block.type === 'transition' ? AlignmentType.RIGHT : justify && ['action','dialogue','lyrics'].includes(block.type) ? AlignmentType.JUSTIFIED : AlignmentType.LEFT,
    spacing: { before: ['scene', 'action', 'transition', 'title'].includes(block.type)
      || (block.type === 'character' && previous && ['action', 'dialogue', 'lyrics'].includes(previous.type)) ? 240 : 0, after: 0, line: 240 },
    keepNext: ['scene', 'character', 'parenthetical'].includes(block.type),
    keepLines: ['parenthetical', 'title'].includes(block.type),
  });
  return block.type === 'title' ? [new Paragraph({ text: 'ТИТР:', spacing: { before: 240, after: 240 }, keepNext: true }), paragraph] : [paragraph];
}
export function createDocxDocument(project: Project, fallback?: Partial<ScreenplayExportSettings>, parts: { title?: boolean; body?: boolean } = {}): Document {
  const development = getDevelopment(project);
  const title = development.titlePage;
  const settings = getScreenplayExportSettings(project, fallback);
  const numbers = getScreenplayBlockNumbers(project.blocks);
  const baseStyle = project.strictFormatting !== false ? DEFAULT_BLOCK_STYLES.action : development.settings.styles.action ?? DEFAULT_BLOCK_STYLES.action;
  const furnitureRun = (text: string) => new TextRun({ text, font: baseStyle.fontFamily, size: baseStyle.fontSize * 2 });
  const header = new Paragraph({ alignment: settings.header ? AlignmentType.LEFT : AlignmentType.RIGHT,
    tabStops: [{ type: TabStopType.RIGHT, position: cm(14.75) }],
    children: [ ...(settings.header ? [furnitureRun(settings.header)] : []), ...(settings.pageNumbers ? [
      ...(settings.header ? [furnitureRun('\t')] : []), new TextRun({ children: [PageNumber.CURRENT], font: baseStyle.fontFamily, size: baseStyle.fontSize * 2 }), furnitureRun('.') ] : []) ] });
  const titlePage = [
    new Paragraph({ text: title.title || project.title, alignment: AlignmentType.CENTER, spacing: { before: cm(6), after: 480 } }),
    ...[title.genre, title.author, title.additional].filter(Boolean).map(text => new Paragraph({ text, alignment: AlignmentType.CENTER, spacing: { after: 240 } })),
    ...title.contacts.split('\n').filter(Boolean).map(text => new Paragraph({ text, spacing: { after: 120 } })),
    ...(title.year ? [new Paragraph({ text: title.year, alignment: AlignmentType.CENTER, spacing: { before: 480 } })] : []),
  ];
  return new Document({ styles: { default: { document: { run: { font: 'Courier New', size: 24 } } } },
    sections: [...(parts.title !== false ? [{ properties: { page: { size: { width: cm(21), height: cm(29.7) },
      margin: { top: cm(2.5), bottom: cm(1.25), left: cm(3.75), right: cm(2.5) } } },
      children: titlePage }] : []),
    ...(parts.body !== false ? [{ properties: { page: { pageNumbers: { start: 1 }, size: { width: cm(21), height: cm(29.7) },
      margin: { top: cm(2.5), bottom: cm(1.25), left: cm(3.75), right: cm(2.5), header: cm(1.25), footer: cm(0.5) } } },
      headers: { default: new Header({ children: [header] }) },
      footers: { default: new Footer({ children: settings.footer ? [new Paragraph({ children: [furnitureRun(settings.footer)], alignment: AlignmentType.LEFT })] : [] }) },
      children: project.blocks.flatMap((block, index) => {
        const numbering = numbers.get(block.id);
        const number = block.type === 'scene' && settings.sceneNumbers ? numbering?.scene
          : block.type === 'dialogue' && settings.dialogueNumbers ? numbering?.dialogue : undefined;
        return scriptParagraph(block, project.strictFormatting !== false, project.blocks[index - 1], project.scriptAlignment !== 'left', number,
          development.settings.styles[block.type] ?? DEFAULT_BLOCK_STYLES[block.type]);
      }) }] : []) ]});
}
export async function exportDocx(project: Project, fallback?: Partial<ScreenplayExportSettings>): Promise<void> {
  download(await Packer.toBlob(createDocxDocument(project, fallback)), `${filename(project.title)}.docx`);
}
