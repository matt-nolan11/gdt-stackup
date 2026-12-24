/** Minimal .xlsx writer: values, formulas with stored results, a few fixed styles, links and pass/fail colouring. */
import { strToU8, zipSync } from 'fflate';

export type Style = 'text' | 'title' | 'head' | 'bold' | 'num' | 'pct' | 'link' | 'wrap' | 'input' | 'note';
export interface Cell { v?: string | number; /** Formula without the leading "=". `v` is its stored result. */ f?: string; s?: Style; link?: string }
export interface Sheet { name: string; widths: number[]; rows: (Cell | string | number | null)[][] }

const STYLES: Style[] = ['text', 'title', 'head', 'bold', 'num', 'pct', 'link', 'wrap', 'input', 'note'];
const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const col = (i: number): string => (i < 26 ? '' : col(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PKG = 'http://schemas.openxmlformats.org/package/2006';

/** Excel allows 31 characters, no []:*?/\ and no repeats. */
export function sheetName(want: string, taken: Set<string>): string {
  const base = want.replace(/[[\]:*?/\\]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 31) || 'Sheet';
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base.slice(0, 31 - String(n).length - 1)} ${n}`;
  taken.add(name.toLowerCase());
  return name;
}

function sheetXml(sheet: Sheet, links: string[]): string {
  const anchors: string[] = [];
  const rows = sheet.rows.map((cells, r) => `<row r="${r + 1}">${cells.map((raw, c) => {
    if (raw === null || raw === '') return '';
    const cell: Cell = typeof raw === 'object' ? raw : { v: raw }, at = `${col(c)}${r + 1}`, s = ` s="${STYLES.indexOf(cell.s ?? (typeof cell.v === 'number' ? 'num' : 'text'))}"`;
    if (cell.link) { links.push(cell.link); anchors.push(`<hyperlink ref="${at}" r:id="rId${links.length}"/>`); }
    if (cell.f) return typeof cell.v === 'number' ? `<c r="${at}"${s}><f>${esc(cell.f)}</f><v>${cell.v}</v></c>` : `<c r="${at}"${s} t="str"><f>${esc(cell.f)}</f><v>${esc(cell.v ?? '')}</v></c>`;
    if (typeof cell.v === 'number') return `<c r="${at}"${s}><v>${cell.v}</v></c>`;
    return `<c r="${at}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(cell.v ?? '')}</t></is></c>`;
  }).join('')}</row>`).join('');
  const all = `A1:${col(Math.max(...sheet.rows.map((x) => x.length), 1) - 1)}${Math.max(sheet.rows.length, 1)}`;
  const rule = (word: string, dxf: number) => `<cfRule type="cellIs" dxfId="${dxf}" priority="${dxf + 1}" operator="equal"><formula>"${word}"</formula></cfRule>`;
  return `${HEAD}<worksheet xmlns="${NS}" xmlns:r="${R}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><cols>${sheet.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows}</sheetData>`
    + `<conditionalFormatting sqref="${all}">${rule('PASS', 0)}${rule('FAIL', 1)}${rule('PASS, SHARED', 2)}</conditionalFormatting>`
    + (anchors.length ? `<hyperlinks>${anchors.join('')}</hyperlinks>` : '') + '<pageSetup orientation="landscape" fitToHeight="0"/></worksheet>';
}

function stylesXml(decimals: number): string {
  const font = (x: string) => `<font>${x}<name val="Calibri"/></font>`, xf = (n: number, f: number, fill = 0, border = 0, wrap = false) =>
    `<xf numFmtId="${n}" fontId="${f}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"${wrap ? ' applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>' : '/>'}`;
  const fill = (rgb: string) => `<fill><patternFill patternType="solid"><fgColor rgb="${rgb}"/></patternFill></fill>`;
  return `${HEAD}<styleSheet xmlns="${NS}"><numFmts count="2"><numFmt numFmtId="164" formatCode="0.${'0'.repeat(decimals)}"/><numFmt numFmtId="165" formatCode="0.0%"/></numFmts>`
    + `<fonts count="6">${font('<sz val="11"/>')}${font('<b/><sz val="15"/>')}${font('<b/><sz val="11"/><color rgb="FFFFFFFF"/>')}${font('<b/><sz val="11"/>')}${font('<u/><sz val="11"/><color rgb="FF0B57A4"/>')}${font('<i/><sz val="10"/><color rgb="FF555555"/>')}</fonts>`
    + `<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill('FF1B2C45')}${fill('FFFFF4D6')}</fills>`
    + `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFB9A36A"/></bottom><diagonal/></border></borders>`
    + `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${STYLES.length}">`
    + xf(0, 0) + xf(0, 1) + xf(0, 2, 2, 0, true) + xf(0, 3) + xf(164, 0) + xf(165, 0) + xf(0, 4) + xf(0, 0, 0, 0, true) + xf(164, 0, 3, 1) + xf(0, 5, 0, 0, false)
    + `</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="3"><dxf><font><b/><color rgb="FF1C6B3A"/></font></dxf><dxf><font><b/><color rgb="FFB3261E"/></font></dxf><dxf><font><b/><color rgb="FF8A5A00"/></font></dxf></dxfs></styleSheet>`;
}

export function writeXlsx(sheets: Sheet[], decimals: number): Uint8Array {
  const files: Record<string, string> = {}, type = 'application/vnd.openxmlformats-officedocument.spreadsheetml', n = sheets.length;
  sheets.forEach((s, i) => {
    const links: string[] = [];
    files[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(s, links);
    if (links.length) files[`xl/worksheets/_rels/sheet${i + 1}.xml.rels`] = `${HEAD}<Relationships xmlns="${PKG}/relationships">${links.map((l, k) => `<Relationship Id="rId${k + 1}" Type="${R}/hyperlink" Target="${esc(l)}" TargetMode="External"/>`).join('')}</Relationships>`;
  });
  files['xl/styles.xml'] = stylesXml(decimals);
  files['xl/workbook.xml'] = `${HEAD}<workbook xmlns="${NS}" xmlns:r="${R}"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`;
  files['xl/_rels/workbook.xml.rels'] = `${HEAD}<Relationships xmlns="${PKG}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${n + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`;
  files['_rels/.rels'] = `${HEAD}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  files['[Content_Types].xml'] = `${HEAD}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${type}.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/></Types>`;
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
}
