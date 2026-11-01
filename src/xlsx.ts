import JSZip from 'jszip';
import type { ReportSection } from './reportDesign';

export type XlsxCell = string | number | boolean | null | undefined;
/** headerRow is a zero-based index; omit it for a record or a headerless report. */
export interface XlsxSheet {
  name: string; rows: XlsxCell[][];
  /** A single direct table: enables an autofilter and repeated print header. */
  headerRow?: number;
  /** Mixed-report table headers and section titles; all indices are zero-based. */
  headerRows?: number[]; sectionRows?: number[]; freezeRows?: number;
}

const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MAX_ROWS = 1048576;
const MAX_COLUMNS = 16384;
const CHUNK_LENGTH = 32000;

function xml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[character]!));
}
/** SpreadsheetML escaped text preserves controls and literal _xHHHH_ sequences. */
function cellText(value: string): string {
  const protectedText = value.replace(/_x[0-9a-fA-F]{4}_/g, match => `_x005F_${match.slice(1)}`);
  let escaped = '';
  for (let index = 0; index < protectedText.length; index++) {
    const code = protectedText.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff && index + 1 < protectedText.length && protectedText.charCodeAt(index + 1) >= 0xdc00 && protectedText.charCodeAt(index + 1) <= 0xdfff) {
      escaped += protectedText[index] + protectedText[++index];
    } else if ((code < 32 && ![9, 10, 13].includes(code)) || (code >= 0xd800 && code <= 0xdfff) || code === 0xfffe || code === 0xffff) {
      escaped += `_x${code.toString(16).toUpperCase().padStart(4, '0')}_`;
    } else escaped += protectedText[index];
  }
  return xml(escaped).replace(/\r/g, '&#13;');
}
function clip(value: string, length: number): string {
  let end = Math.min(value.length, length);
  if (end < value.length && end > 0 && /[\uD800-\uDBFF]/.test(value[end - 1]) && /[\uDC00-\uDFFF]/.test(value[end])) end--;
  return value.slice(0, end);
}
function uniqueName(value: string, used: Set<string>): string {
  let base = value.replace(/[\\/*?:\[\]\u0000-\u001f\ufffe\uffff]/g, ' ').replace(/^'+|'+$/g, '').trim() || 'Лист';
  if (base.toLocaleLowerCase('en') === 'history') base += ' 1';
  base = clip(base, 31).replace(/^'+|'+$/g, '').trim() || 'Лист';
  let name = base;
  let serial = 2;
  while (used.has(name.toLocaleLowerCase('ru'))) {
    const suffix = ` (${serial++})`;
    name = clip(base, 31 - suffix.length).replace(/'+$/g, '') + suffix;
  }
  used.add(name.toLocaleLowerCase('ru'));
  return name;
}
function columnName(index: number): string {
  let result = '';
  for (let number = index + 1; number > 0; number = Math.floor((number - 1) / 26)) result = String.fromCharCode(65 + (number - 1) % 26) + result;
  return result;
}
/** Chunks preserve exact concatenation and stay within Excel's text/linefeed limits. */
function chunks(value: string): string[] {
  if (value.length <= 32767 && (value.match(/\n/g)?.length ?? 0) <= 253) return [value];
  const result: string[] = [];
  let start = 0;
  while (start < value.length) {
    let end = start;
    let newlines = 0;
    while (end < value.length && end - start < CHUNK_LENGTH) {
      if (value[end] === '\n' && newlines === 253) break;
      if (value[end] === '\n') newlines++;
      const code = value.charCodeAt(end);
      const pair = code >= 0xd800 && code <= 0xdbff && end + 1 < value.length && value.charCodeAt(end + 1) >= 0xdc00 && value.charCodeAt(end + 1) <= 0xdfff;
      if (pair && end - start + 2 > CHUNK_LENGTH) break;
      end += pair ? 2 : 1;
    }
    result.push(value.slice(start, end));
    start = end;
  }
  return result;
}
function normalizedSheets(input: XlsxSheet[]): XlsxSheet[] {
  if (!input.length) throw new Error('Для таблицы Excel не выбраны листы.');
  const used = new Set<string>(['продолжения']);
  const sheets: XlsxSheet[] = input.map(sheet => {
    if (sheet.rows.length > MAX_ROWS || sheet.rows.some(row => row.length > MAX_COLUMNS)) throw new Error('Таблица превышает лимит Excel: 1 048 576 строк или 16 384 столбца. Разделите экспорт.');
    if (sheet.headerRow !== undefined && (!Number.isInteger(sheet.headerRow) || sheet.headerRow < 0 || sheet.headerRow >= sheet.rows.length)) throw new Error('В таблице Excel неверно указана строка заголовков.');
    for (const indices of [sheet.headerRows, sheet.sectionRows]) if (indices?.some(index => !Number.isInteger(index) || index < 0 || index >= sheet.rows.length)) throw new Error('В таблице Excel неверно указаны строки оформления.');
    if (sheet.freezeRows !== undefined && (!Number.isInteger(sheet.freezeRows) || sheet.freezeRows < 0 || sheet.freezeRows > sheet.rows.length)) throw new Error('В таблице Excel неверно указано число закреплённых строк.');
    return { ...sheet, name: uniqueName(sheet.name, used), rows: sheet.rows.map(row => [...row]),
      headerRows: sheet.headerRows ? [...sheet.headerRows] : undefined, sectionRows: sheet.sectionRows ? [...sheet.sectionRows] : undefined };
  });
  const continuation: XlsxCell[][] = [['Исходный лист', 'Ячейка', 'Строка', 'Столбец', 'Часть', 'Всего частей', 'Текст фрагмента']];
  for (const sheet of sheets) for (let row = 0; row < sheet.rows.length; row++) for (let column = 0; column < sheet.rows[row].length; column++) {
    const value = sheet.rows[row][column];
    if (typeof value === 'number' && !Number.isFinite(value)) throw new Error(`«${sheet.name}», ${columnName(column)}${row + 1}: нечисловое или бесконечное значение. Исправьте исходные данные.`);
    if (typeof value !== 'string') continue;
    const parts = chunks(value);
    if (parts.length === 1) continue;
    const address = `${columnName(column)}${row + 1}`;
    // Store ALL fragments, including the previewed first fragment. Reconstruction
    // is a plain concatenation of column G ordered by part number, without separators.
    for (let part = 0; part < parts.length; part++) continuation.push([sheet.name, address, row + 1, column + 1, part + 1, parts.length, parts[part]]);
    sheet.rows[row][column] = `${clip(parts[0].split('\n').slice(0, 20).join('\n'), 2000)}\n[Полный текст — лист «Продолжения», ${sheet.name}!${address}; частей: ${parts.length}. Соединяйте фрагменты без разделителей.]`;
  }
  if (continuation.length > MAX_ROWS) throw new Error('Продолжения длинных текстов превышают лимит строк Excel. Экспортируйте разделы по отдельности.');
  if (continuation.length > 1) sheets.push({ name: 'Продолжения', rows: continuation, headerRow: 0 });
  return sheets;
}
function cellXml(value: XlsxCell, address: string, header: boolean, section = false): string {
  const style = section ? 3 : header ? 1 : typeof value === 'number' ? 2 : 0;
  if (value === null || value === undefined) return `<c r="${address}" s="${style}"/>`;
  if (typeof value === 'number') return `<c r="${address}" s="${style}" t="n"><v>${value}</v></c>`;
  if (typeof value === 'boolean') return `<c r="${address}" s="${style}" t="b"><v>${value ? 1 : 0}</v></c>`;
  // No <f> is ever emitted: text that starts with =, +, - or @ stays text.
  return `<c r="${address}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${cellText(value)}</t></is></c>`;
}
function sheetXml(sheet: XlsxSheet): string {
  const count = sheet.rows.reduce((max, row) => Math.max(max, row.length), 1);
  const end = `${columnName(count - 1)}${Math.max(1, sheet.rows.length)}`;
  const sections = new Set(sheet.sectionRows ?? []);
  const headers = new Set([...(sheet.headerRows ?? []), ...(sheet.headerRow === undefined ? [] : [sheet.headerRow])]);
  const widths = Array.from({ length: count }, (_, column) => {
    let longest = 0;
    for (let rowIndex = 0; rowIndex < sheet.rows.length; rowIndex++) {
      if (sections.has(rowIndex)) continue;
      const value = sheet.rows[rowIndex][column];
      if (value !== null && value !== undefined) for (const line of String(value).split('\n')) longest = Math.max(longest, Array.from(line.slice(0, 300)).length);
    }
    return Math.max(12, Math.min(55, longest + 3));
  });
  const header = sheet.headerRow;
  const freezeCount = Math.min(MAX_ROWS - 1, sheet.freezeRows ?? (header === undefined ? 0 : header + 1));
  const frozen = !freezeCount ? '' : `<pane ySplit="${freezeCount}" topLeftCell="A${freezeCount + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${freezeCount + 1}" sqref="A${freezeCount + 1}"/>`;
  const rows = sheet.rows.map((row, index) => {
    let lines = 1;
    row.forEach((value, column) => { if (value !== null && value !== undefined) lines = Math.max(lines, ...String(value).split('\n').map(line => Math.ceil(Math.min(line.length, 5000) / widths[column]) || 1)); });
    const height = sections.has(index) ? Math.max(35, Math.min(100, lines * 15)) : headers.has(index) ? 32 : Math.min(409, Math.max(25, lines * 15));
    return `<row r="${index + 1}" ht="${height}" customHeight="1">${row.map((value, column) => cellXml(value, `${columnName(column)}${index + 1}`, headers.has(index), sections.has(index))).join('')}</row>`;
  }).join('');
  const filter = header !== undefined && !sections.size && [...headers].every(index => index === header) ? `<autoFilter ref="A${header + 1}:${end}"/>` : '';
  const merged = [...sections].filter(index => count > 1 && sheet.rows[index].length <= 1).map(index => `<mergeCell ref="A${index + 1}:${columnName(count - 1)}${index + 1}"/>`);
  return `${XML}<worksheet xmlns="${NS}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${end}"/><sheetViews><sheetView workbookViewId="0">${frozen}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="25"/><cols>${widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('')}</cols><sheetData>${rows}</sheetData>${filter}${merged.length ? `<mergeCells count="${merged.length}">${merged.join('')}</mergeCells>` : ''}<printOptions horizontalCentered="1"/><pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="${count > 5 ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>&amp;LКИНОКИТ&amp;RСтраница &amp;P из &amp;N</oddFooter></headerFooter></worksheet>`;
}
const STYLES = `${XML}<styleSheet xmlns="${NS}"><fonts count="3"><font><sz val="11"/><color rgb="FF183A42"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="13"/><color rgb="FF183A42"/><name val="Calibri"/><family val="2"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF176473"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE3EFF1"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom><color rgb="FFD9E4E7"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="right" vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="2" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

function reportNumber(value: string): XlsxCell {
  const normalized = value.trim().replace(/−/g, '-');
  // Convert only schema-selected numeric cells with an unambiguous Russian format.
  if (!/^-?(?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)(?:[,.]\d+)?(?:[ \u00a0\u202f]*(?:₽|руб\.?))?$/.test(normalized)) return value;
  const numeric = normalized.replace(/[ \u00a0\u202f]/g, '').replace(/(?:₽|руб\.?)$/, '').replace(',', '.');
  // Leading zeros can identify stock, shot or custom-field codes; preserve them.
  if (/^-?0\d/.test(numeric)) return value;
  const significant = numeric.replace(/^-?0*/, '').replace('.', '').replace(/^0+/, '');
  // Excel retains 15 significant digits. Longer identifiers/precise values stay text.
  if (significant.length > 15) return value;
  const number = Number(numeric);
  return Number.isFinite(number) ? number : value;
}
/** Technical field labels only: values and arbitrary user text are never inspected. */
function technicalIdLabel(label: string): boolean {
  const normalized = label.trim().replace(/\s+/g, ' ');
  return /^(?:id(?:$|[\s:._/−-])|идентификатор(?:а|ы|ов)?(?:$|[\s:._/−-]))/i.test(normalized)
    || /^(?:сцена|кадр|смена|блок|персонаж|проект|ресурс|версия|заметка|задача) id$/i.test(normalized);
}
/** Consolidated report: headings, tables and records stay together on one sheet. */
export function reportXlsxSheets(sections: ReportSection[], name = 'Отчёт'): XlsxSheet[] {
  const result: XlsxSheet = { name, rows: [], headerRows: [], sectionRows: [], freezeRows: 1 };
  for (const section of sections) {
    const width = section.rows.reduce((max, row) => Math.max(max, row.length), 0);
    const columns = Array.from({ length: width }, (_, index) => index)
      .filter(index => !section.header || !technicalIdLabel(section.rows[0]?.[index] ?? ''));
    const retained = section.rows.map((row, originalRow) => ({ row, originalRow }))
      .filter(({ row }) => section.header || row.length < 2 || !technicalIdLabel(row[0] ?? ''));
    if (section.rows.length && (!columns.length || !retained.length)) continue;
    const rows = retained.map(({ row, originalRow }) => {
      // Evaluate number metadata against original indices, then select visible cells.
      // Removing an ID column/row must not turn its adjacent user text into a number.
      const selected = section.header ? columns : row.map((_, index) => index);
      return selected.map(originalColumn => {
        const value = row[originalColumn] ?? '';
        const numeric = section.header ? originalRow > 0 && section.numericColumns?.includes(originalColumn)
          : originalColumn === 1 && section.numericRows?.includes(originalRow);
        return numeric ? reportNumber(value) : value;
      });
    });
    if (result.rows.length) result.rows.push([]);
    result.sectionRows!.push(result.rows.length);
    result.rows.push([section.heading || 'Раздел']);
    if (section.header && rows.length) result.headerRows!.push(result.rows.length);
    if (result.sectionRows!.length === 1) result.freezeRows = section.header && rows.length ? 2 : 1;
    for (const row of rows) result.rows.push(row);
  }
  if (!result.rows.length) result.rows.push(['В выбранных разделах нет данных.']);
  return [result];
}
/** Generates an actual OOXML workbook, not CSV/HTML renamed to .xlsx. */
export async function downloadXlsx(filename: string, input: XlsxSheet[]): Promise<void> {
  const sheets = normalizedSheets(input);
  const zip = new JSZip();
  zip.file('[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`);
  zip.file('_rels/.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  zip.file('xl/workbook.xml', `${XML}<workbook xmlns="${NS}" xmlns:r="${REL}"><bookViews><workbookView/></bookViews><sheets>${sheets.map((sheet, index) => `<sheet name="${cellText(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('')}</sheets>${sheets.some(sheet => sheet.headerRow !== undefined) ? `<definedNames>${sheets.flatMap((sheet, index) => sheet.headerRow === undefined ? [] : [`<definedName name="_xlnm.Print_Titles" localSheetId="${index}">${xml(`'${sheet.name.replace(/'/g, "''")}'!$${sheet.headerRow + 1}:$${sheet.headerRow + 1}`)}</definedName>`]).join('')}</definedNames>` : ''}</workbook>`);
  zip.file('xl/_rels/workbook.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('')}<Relationship Id="rIdStyles" Type="${REL}/styles" Target="styles.xml"/></Relationships>`);
  zip.file('xl/styles.xml', STYLES);
  sheets.forEach((sheet, index) => zip.file(`xl/worksheets/sheet${index + 1}.xml`, sheetXml(sheet)));
  const blob = await zip.generateAsync({ type: 'blob', mimeType: MIME, compression: 'DEFLATE', compressionOptions: { level: 6 } });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  const safe = filename.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim() || 'КИНОКИТ';
  link.download = /\.xlsx$/i.test(safe) ? safe : `${safe}.xlsx`;
  link.style.display = 'none';
  document.body.append(link);
  try { link.click(); } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000); }
}
