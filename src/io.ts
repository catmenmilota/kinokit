import initSqlJs, { type Database } from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { DOMParser } from '@xmldom/xmldom';
import { AlignmentType, Document, Footer, Header, Packer, PageNumber, Paragraph, TextRun } from 'docx';
import { createBlock, createProject, validateProject, type BlockType, type Project, type ScriptBlock } from './domain';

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
  shot: 'action', transition: 'transition', scene_characters: 'action',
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
      continue;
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
export function projectFromKitDatabase(db: Database): Project {
  const tables = new Set(query(db, "SELECT name FROM sqlite_master WHERE type='table'").map(r => r.name));
  if (!tables.has('scenario')) throw new Error('В базе отсутствует сценарий KIT Scenarist.');
  const rows = query(db, 'SELECT text FROM scenario WHERE is_draft=0 ORDER BY id LIMIT 1');
  if (!rows.length || typeof rows[0].text !== 'string') throw new Error('В базе отсутствует основной сценарий.');
  const metadata = tables.has('scenario_data') ? query(db, "SELECT data_value FROM scenario_data WHERE data_name='name'") : [];
  const project = createProject(typeof metadata[0]?.data_value === 'string' ? metadata[0].data_value : 'Импорт KIT Scenarist');
  project.blocks = parseKitScript(rows[0].text);
  if (tables.has('research')) project.characters = query(db, 'SELECT name, description FROM research WHERE type=101 ORDER BY sort_order,id')
    .map(c => ({ id: crypto.randomUUID(), name: String(c.name ?? ''), description: String(c.description ?? '') }));
  if (tables.has('script_versions')) {
    for (const row of query(db, 'SELECT name, datetime, script_text FROM script_versions ORDER BY id')) {
      if (typeof row.script_text === 'string' && row.script_text.includes('<scenario')) {
        project.versions.push({ id: crypto.randomUUID(), name: String(row.name ?? 'Версия KIT Scenarist'),
          createdAt: Number.isFinite(Date.parse(String(row.datetime))) ? new Date(String(row.datetime)).toISOString() : project.updatedAt,
          blocks: parseKitScript(row.script_text) });
      }
    }
  }
  return project;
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
function scriptParagraph(block: ScriptBlock, strict: boolean, previous?: ScriptBlock): Paragraph[] {
  const uppercase = block.type === 'scene' || block.type === 'character' || block.type === 'transition';
  let text = uppercase ? block.text.toLocaleUpperCase('ru') : block.text;
  if (block.type === 'parenthetical' && text.trim() && !text.trim().startsWith('(')) text = `(${text.trim()})`;
  if (block.type === 'title') text = text.replace(/^\s*\(/, '').replace(/\)\s*$/, '');
  const indent = block.type === 'character' ? { left: cm(6.75) }
    : block.type === 'dialogue' || block.type === 'lyrics' ? { left: cm(3.75), right: cm(3.75) }
    : block.type === 'parenthetical' || block.type === 'title' ? { left: cm(5.5), right: cm(4.5) } : undefined;
  const paragraph = new Paragraph({
    children: text.split('\n').flatMap((line, index) => [new TextRun({ text: line, break: index ? 1 : undefined,
      font: 'Courier New', size: 24, bold: !strict && block.bold, italics: !strict && block.italic,
      underline: !strict && block.underline ? {} : undefined })]),
    indent, alignment: block.type === 'transition' ? AlignmentType.RIGHT : AlignmentType.LEFT,
    spacing: { before: ['scene', 'action', 'transition', 'title'].includes(block.type)
      || (block.type === 'character' && previous && ['action', 'dialogue', 'lyrics'].includes(previous.type)) ? 240 : 0, after: 0, line: 240 },
    keepNext: ['scene', 'character', 'parenthetical'].includes(block.type),
    keepLines: ['parenthetical', 'title'].includes(block.type),
  });
  return block.type === 'title' ? [new Paragraph({ text: 'ТИТР:', spacing: { before: 240, after: 240 }, keepNext: true }), paragraph] : [paragraph];
}
export function createDocxDocument(project: Project): Document {
  return new Document({ styles: { default: { document: { run: { font: 'Courier New', size: 24 } } } },
    sections: [{ properties: { page: { size: { width: cm(21), height: cm(29.7) },
      margin: { top: cm(2.5), bottom: cm(1.25), left: cm(3.75), right: cm(2.5), header: cm(1.25) } } },
      headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT,
        children: [new TextRun({ children: [PageNumber.CURRENT], font: 'Courier New', size: 24 })] })] }) },
      footers: { default: new Footer({ children: [] }) },
      children: project.blocks.flatMap((block, index) => scriptParagraph(block, project.strictFormatting !== false, project.blocks[index - 1])) }] });
}
export async function exportDocx(project: Project): Promise<void> {
  download(await Packer.toBlob(createDocxDocument(project)), `${filename(project.title)}.docx`);
}
