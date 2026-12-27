/**
 * ملف إكسل (xlsx) حقيقي بدون مكتبات: ZIP بلا ضغط + XML.
 * الأرقام أرقام والتواريخ تواريخ، فالفرز والجمع يشتغلوا بالإكسل مباشرة.
 */
export interface XCol<T> { title: string; width?: number; type?: 'text' | 'number' | 'date'; get: (r: T) => string | number | null | undefined }

// eslint-disable-next-line no-control-regex
const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (i: number): string => (i >= 26 ? colName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
/** YYYY-MM-DD → رقم اليوم بالإكسل */
const serial = (iso: string) => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000) + 25569;

const text = (ref: string, v: string, style: number) => `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;

export function sheetXml<T>(cols: XCol<T>[], rows: T[], heading: string[]): string {
  const head = heading.map((h, i) => `<row r="${i + 1}">${text(`A${i + 1}`, h, i === 0 ? 4 : 0)}</row>`);
  const hr = heading.length + 1;
  const last = colName(cols.length - 1);
  const body = rows.map((r, i) => {
    const n = hr + 1 + i;
    return `<row r="${n}">${cols.map((c, j) => {
      const v = c.get(r);
      const ref = `${colName(j)}${n}`;
      if (v === null || v === undefined || v === '') return `<c r="${ref}" s="0"/>`;
      if (c.type === 'number' && Number.isFinite(Number(v))) return `<c r="${ref}" s="2"><v>${Number(v)}</v></c>`;
      if (c.type === 'date' && /^\d{4}-\d{2}-\d{2}/.test(String(v))) return `<c r="${ref}" s="3"><v>${serial(String(v))}</v></c>`;
      return text(ref, String(v), 0);
    }).join('')}</row>`;
  });
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView rightToLeft="1" workbookViewId="0"><pane ySplit="${hr}" topLeftCell="A${hr + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width ?? 16}" customWidth="1"/>`).join('')}</cols><sheetData>${head.join('')}<row r="${hr}">${cols.map((c, j) => text(`${colName(j)}${hr}`, c.title, 1)).join('')}</row>${body.join('')}</sheetData><autoFilter ref="A${hr}:${last}${hr + rows.length}"/></worksheet>`;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.###"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font><font><b/><sz val="14"/><name val="Arial"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0B7A71"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/><xf fontId="2" applyFont="1"/></cellXfs></styleSheet>`;

let table: Uint32Array | null = null;
function crc32(b: Uint8Array): number {
  table ??= Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = table[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(files: Array<[string, string]>): Blob {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = []; const central: Uint8Array[] = [];
  let offset = 0;
  const header = (sig: number, extra: number[][]) => {
    const size = 4 + extra.reduce((a, [n]) => a + n, 0);
    const b = new Uint8Array(size); const d = new DataView(b.buffer);
    d.setUint32(0, sig, true);
    let p = 4;
    for (const [n, v] of extra) { if (n === 2) d.setUint16(p, v, true); else d.setUint32(p, v, true); p += n; }
    return b;
  };
  for (const [name, content] of files) {
    const nm = enc.encode(name); const data = enc.encode(content); const crc = crc32(data);
    const common = [[2, 0x0800], [2, 0], [2, 0], [2, 0x21], [4, crc], [4, data.length], [4, data.length], [2, nm.length], [2, 0]];
    parts.push(header(0x04034b50, [[2, 20], ...common]), nm, data);
    central.push(header(0x02014b50, [[2, 20], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]), nm);
    offset += 30 + nm.length + data.length;
  }
  const csize = central.reduce((a, x) => a + x.length, 0);
  const end = header(0x06054b50, [[2, 0], [2, 0], [2, files.length], [2, files.length], [4, csize], [4, offset], [2, 0]]);
  return new Blob([...parts, ...central, end] as BlobPart[], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export function buildXlsx<T>(sheet: string, cols: XCol<T>[], rows: T[], heading: string[]): Blob {
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const O = 'http://schemas.openxmlformats.org';
  return zip([
    ['[Content_Types].xml', `${X}<Types xmlns="${O}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ['_rels/.rels', `${X}<Relationships xmlns="${O}/package/2006/relationships"><Relationship Id="rId1" Type="${O}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${X}<workbook xmlns="${O}/spreadsheetml/2006/main" xmlns:r="${O}/officeDocument/2006/relationships"><sheets><sheet name="${esc(sheet)}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${X}<Relationships xmlns="${O}/package/2006/relationships"><Relationship Id="rId1" Type="${O}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${O}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STYLES],
    ['xl/worksheets/sheet1.xml', sheetXml(cols, rows, heading)],
  ]);
}

export function downloadXlsx<T>(file: string, sheet: string, cols: XCol<T>[], rows: T[], heading: string[]) {
  const url = URL.createObjectURL(buildXlsx(sheet, cols, rows, heading));
  const a = document.createElement('a');
  a.href = url; a.download = `${file}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
