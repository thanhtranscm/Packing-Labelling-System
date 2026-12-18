import ExcelJS from 'exceljs';
import {
  MasterPORecord,
  PPCartonRow,
  PPDatabaseRow,
  PPWorkspaceState,
  STANDARD_SIZES,
} from '@/types/pp';

type SheetMatrix = (string | number | boolean | null | undefined)[][];

interface FastWorksheetData {
  name: string;
  state: string;
  matrix: SheetMatrix;
}

interface HeaderDetection {
  headerRowIdx: number;
  colWsvPo: number;
  colFactoryPo: number;
  colBuyerItem: number;
  colColorWay: number;
  colPackingPlanNo: number;
  colNewPackingPlanNo: number;
  colCountry: number;
  colCtns: number;
  colPairs: number;
}

interface ParsedCartonEntry extends PPCartonRow {
  buyerItem: string;
  colorWay: string;
}

function normalizeText(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizePackingPlanNo(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw === 0) return '';
    return Number.isInteger(raw)
      ? String(raw)
      : raw.toLocaleString('fullwide', { useGrouping: false });
  }
  const text = normalizeText(raw);
  if (
    !text ||
    text === '-' ||
    text === '—' ||
    text === '0' ||
    text.toLowerCase() === 'n/a'
  ) {
    return '';
  }
  return text;
}

export function cleanWsvPo(raw: unknown): string {
  return normalizeText(raw).toUpperCase();
}

export function cleanOnPo(raw: unknown): string {
  return normalizeText(raw).toUpperCase();
}

export const normPoKey = (wsvPo: unknown, factoryPo: unknown) =>
  `${cleanWsvPo(wsvPo)}__${cleanOnPo(factoryPo)}`;

function normalizeHeader(val: unknown): string {
  return normalizeText(val)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function parseNumeric(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val === null || val === undefined) return 0;
  const cleaned = String(val)
    .replace(/,/g, '')
    .replace(/[^\d.-]/g, '')
    .trim();
  if (!cleaned || cleaned === '-' || cleaned === '.') return 0;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

const INVALID_SIZE_TOKENS = new Set([
  'total',
  'subtotal',
  'grandtotal',
  'ttl',
  'sum',
  'empty',
  'emptybox',
  'emptyboxes',
  'color',
  'colour',
  'colorway',
  'size',
  'shoessize',
  'carton',
  'cartons',
  'ctn',
  'ctns',
  'pair',
  'pairs',
  'prs',
  'qty',
  'quantity',
  'nw',
  'gw',
  'cbm',
  'volume',
  'customerpo',
  'customerpono',
  'factorypo',
  'factoryponumber',
  'buyeritem',
  'buyeritemnumber',
  'firstcarton',
  'lastcarton',
]);

function formatSizeNum(num: number): string {
  return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(2)));
}

function normalizeSizeLabel(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number' && Number.isFinite(val)) {
    if (val <= 0 || val > 25) return '';
    return formatSizeNum(val);
  }

  let raw = normalizeText(val)
    .replace(/^(size|sz|shoes\s*size|shoe\s*size|no\.?)\s*[:\-]?\s*/i, '')
    .trim();
  if (!raw) return '';

  const token = normalizeHeader(raw);
  if (!token || INVALID_SIZE_TOKENS.has(token)) return '';

  // EU sizes like "EU 42", "EU42.5"
  const euMatch = raw.match(/^eu\s*[:\-]?\s*(\d{1,2}(?:[.,]\d{1,2})?)$/i);
  if (euMatch) {
    const euNum = Number(euMatch[1].replace(',', '.'));
    if (Number.isFinite(euNum) && euNum >= 15 && euNum <= 55) {
      return `EU${formatSizeNum(euNum)}`;
    }
    return '';
  }

  // Strip leading region marker when followed by gender/kids/number (e.g. "US M9", "US W7.5", "US 10")
  raw = raw.replace(/^(us|uk)\s*[:\-]?\s*(?=[mwukyc\d])/i, '').trim();

  // Normalize gender words only when followed by a number
  raw = raw
    .replace(/^(women'?s?|wmns|ladies|female)\s*[:\-]?\s*(?=\d)/i, 'W')
    .replace(/^(men'?s?|male)\s*[:\-]?\s*(?=\d)/i, 'M')
    .replace(/^unisex\s*[:\-]?\s*(?=\d)/i, 'U')
    .trim();

  // Pure numeric (supports comma decimal like "9,5")
  const plainNumCandidate = /^\d{1,2}(?:[.,]\d{1,2})?$/.test(raw)
    ? raw.replace(',', '.')
    : raw;
  const num = Number(plainNumCandidate);
  if (Number.isFinite(num)) {
    if (num > 0 && num <= 25) {
      return formatSizeNum(num);
    }
    return '';
  }

  // Dual gender sizes like "M7/W8.5", "M9 / W10.5", "M10-W11.5"
  const dualMatch = raw.match(
    /^([mwu])\s*[-.]?\s*(\d{1,2}(?:[.,]\d{1,2})?)\s*[\/\-]\s*([mwu])\s*[-.]?\s*(\d{1,2}(?:[.,]\d{1,2})?)$/i
  );
  if (dualMatch) {
    const n1 = Number(dualMatch[2].replace(',', '.'));
    const n2 = Number(dualMatch[4].replace(',', '.'));
    if (
      Number.isFinite(n1) &&
      n1 > 0 &&
      n1 <= 25 &&
      Number.isFinite(n2) &&
      n2 > 0 &&
      n2 <= 25
    ) {
      return `${dualMatch[1].toUpperCase()}${formatSizeNum(n1)}/${dualMatch[3].toUpperCase()}${formatSizeNum(n2)}`;
    }
    return '';
  }

  // Gender-prefixed sizes like "M9", "M9.5", "M 10", "M-10.5", "W7", "W7.5", "U9"
  const prefixMatch = raw.match(
    /^([mwu])\s*[-.]?\s*(\d{1,2}(?:[.,]\d{1,2})?)$/i
  );
  if (prefixMatch) {
    const n = Number(prefixMatch[2].replace(',', '.'));
    if (Number.isFinite(n) && n > 0 && n <= 25) {
      return `${prefixMatch[1].toUpperCase()}${formatSizeNum(n)}`;
    }
    return '';
  }

  // Suffixed sizes like "10C", "3.5Y", "5K", "9M", "9.5W"
  const suffixMatch = raw.match(/^(\d{1,2}(?:[.,]\d{1,2})?)\s*([cykmw])$/i);
  if (suffixMatch) {
    const n = Number(suffixMatch[1].replace(',', '.'));
    if (Number.isFinite(n) && n > 0 && n <= 25) {
      return `${formatSizeNum(n)}${suffixMatch[2].toUpperCase()}`;
    }
    return '';
  }

  // Apparel sizes
  if (/^(xxxs|xxs|xs|s|m|l|xl|xxl|xxxl|[2-5]xl|os)$/i.test(raw)) {
    return raw.toUpperCase();
  }

  return '';
}

function isSummaryLabel(val: unknown): boolean {
  const h = normalizeHeader(val);
  if (!h) return false;
  return (
    h === 'total' ||
    h === 'subtotal' ||
    h === 'grandtotal' ||
    h === 'ttl' ||
    h.startsWith('total') ||
    h.startsWith('subtotal')
  );
}

function isPairPerCartonHeader(h: string): boolean {
  return (
    h === 'pairpercarton' ||
    h === 'pairspercarton' ||
    h === 'pairperctn' ||
    h === 'pairsperctn' ||
    h === 'pairctn' ||
    h === 'pairsctn' ||
    h === 'prsperctn' ||
    h === 'prspercarton' ||
    h === 'prsctn' ||
    h === 'prscarton' ||
    h === 'qtypercarton' ||
    h === 'qtyperctn' ||
    h === 'qtyctn' ||
    h === 'qtycarton' ||
    h === 'pcsperctn' ||
    h === 'pcspercarton' ||
    h === 'pcsctn' ||
    h === 'pcscarton' ||
    h === 'stdpack'
  );
}

function isEmptyBoxHeader(h: string): boolean {
  return (
    h === 'empty' ||
    h === 'emptybox' ||
    h === 'emptyboxes' ||
    h === 'emptyctn' ||
    h === 'emptyctns' ||
    h === 'emptyqty'
  );
}

function isFirstCartonHeader(h: string): boolean {
  return (
    h === 'firstcarton' ||
    h === 'firstcartonno' ||
    h === 'firstctn' ||
    h === 'firstctnno' ||
    h === 'fromctn' ||
    h === 'fromcarton' ||
    h === 'cartonfrom' ||
    h === 'ctnfrom' ||
    h === 'startcarton' ||
    h === 'startctn'
  );
}

function isLastCartonHeader(h: string): boolean {
  return (
    h === 'lastcarton' ||
    h === 'lastcartonno' ||
    h === 'lastctn' ||
    h === 'lastctnno' ||
    h === 'toctn' ||
    h === 'tocarton' ||
    h === 'cartonto' ||
    h === 'ctnto' ||
    h === 'endcarton' ||
    h === 'endctn'
  );
}

function isSingleCartonHeader(h: string): boolean {
  return (
    h === 'cartonno' ||
    h === 'ctnno' ||
    h === 'cartonnumber' ||
    h === 'ctnnumber' ||
    h === 'carton' ||
    h === 'ctn' ||
    h === 'cartonrange' ||
    h === 'ctnrange'
  );
}

function isSizeBandHeader(h: string): boolean {
  if (!h) return true;
  return (
    h === 'size' ||
    h === 'sizes' ||
    h === 'sz' ||
    h === 'shoessize' ||
    h === 'shoesize' ||
    h === 'ussize' ||
    h === 'uksize' ||
    h === 'eusize' ||
    h === 'sizerun' ||
    h === 'sizebreakdown' ||
    h === 'mensize' ||
    h === 'menssize' ||
    h === 'womensize' ||
    h === 'womenssize' ||
    h === 'gender' ||
    h.includes('size')
  );
}

function parseCartonRange(
  firstVal: unknown,
  lastVal?: unknown
): { start: number; end: number } | null {
  const hasSeparateLast = lastVal !== undefined;
  const fText = normalizeText(firstVal);
  const lText = hasSeparateLast ? normalizeText(lastVal) : '';

  if (fText) {
    const rangeMatch = fText.match(/^(\d+)\s*(?:-|–|—|~|\.\.|to)\s*(\d+)$/i);
    if (rangeMatch) {
      const s = Number(rangeMatch[1]);
      const e = Number(rangeMatch[2]);
      if (s > 0 && e >= s) return { start: s, end: e };
    }
  }

  const fNum = Math.round(parseNumeric(firstVal));
  const lNum = hasSeparateLast ? Math.round(parseNumeric(lastVal)) : 0;

  if (fNum > 0) {
    return {
      start: fNum,
      end: lNum >= fNum ? lNum : fNum,
    };
  }
  if (lNum > 0 && !/[-–—]/.test(lText)) {
    return { start: lNum, end: lNum };
  }
  return null;
}

function parseSizeSortKey(sz: string): {
  group: number;
  num: number;
  raw: string;
} {
  const s = sz.trim().toUpperCase();
  const stdIdx = STANDARD_SIZES.indexOf(s);
  if (stdIdx >= 0) return { group: 0, num: stdIdx, raw: s };
  if (/^\d+(\.\d+)?$/.test(s)) {
    return { group: 0, num: Number(s) + 100, raw: s };
  }

  const dualMatch = s.match(/^([MWU])(\d+(?:\.\d+)?)\/[MWU](\d+(?:\.\d+)?)$/);
  if (dualMatch) {
    const g = dualMatch[1] === 'M' ? 1 : dualMatch[1] === 'W' ? 2 : 3;
    return { group: g, num: Number(dualMatch[2]), raw: s };
  }

  const prefixMatch = s.match(/^([MWU]|EU)(\d+(?:\.\d+)?)$/);
  if (prefixMatch) {
    const g =
      prefixMatch[1] === 'M'
        ? 1
        : prefixMatch[1] === 'W'
        ? 2
        : prefixMatch[1] === 'U'
        ? 3
        : 4;
    return { group: g, num: Number(prefixMatch[2]), raw: s };
  }

  const suffixMatch = s.match(/^(\d+(?:\.\d+)?)([CYKMW])$/);
  if (suffixMatch) {
    const g =
      suffixMatch[2] === 'C'
        ? 5
        : suffixMatch[2] === 'K'
        ? 6
        : suffixMatch[2] === 'Y'
        ? 7
        : 8;
    return { group: g, num: Number(suffixMatch[1]), raw: s };
  }

  const apparelOrder = [
    'XXXS',
    'XXS',
    'XS',
    'S',
    'M',
    'L',
    'XL',
    '2XL',
    'XXL',
    '3XL',
    'XXXL',
    '4XL',
    '5XL',
    'OS',
  ];
  const appIdx = apparelOrder.indexOf(s);
  if (appIdx >= 0) return { group: 9, num: appIdx, raw: s };

  return { group: 10, num: 0, raw: s };
}

export function compareSizes(a: string, b: string): number {
  const ka = parseSizeSortKey(a);
  const kb = parseSizeSortKey(b);
  if (ka.group !== kb.group) return ka.group - kb.group;
  if (ka.num !== kb.num) return ka.num - kb.num;
  return ka.raw.localeCompare(kb.raw);
}

interface ZipCentralEntry {
  method: number;
  compSize: number;
  localHeaderOffset: number;
}

function isZipBuffer(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 4) return false;
  const view = new DataView(buffer);
  return view.getUint32(0, true) === 0x04034b50;
}

function indexZipEntries(buffer: ArrayBuffer): Map<string, ZipCentralEntry> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const len = bytes.length;
  const decoder = new TextDecoder('utf-8');
  const entries = new Map<string, ZipCentralEntry>();

  const minSearch = Math.max(0, len - 65557);
  let eocdPos = -1;
  for (let i = len - 22; i >= minSearch; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos < 0) return entries;

  const cdCount = view.getUint16(eocdPos + 10, true);
  let ptr = view.getUint32(eocdPos + 16, true);

  for (let i = 0; i < cdCount && ptr + 46 <= len; i++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    entries.set(name, { method, compSize, localHeaderOffset });

    ptr += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

async function readZipEntryText(
  buffer: ArrayBuffer,
  entry: ZipCentralEntry
): Promise<string> {
  const view = new DataView(buffer);
  const offset = entry.localHeaderOffset;
  if (offset + 30 > buffer.byteLength) return '';

  const localNameLen = view.getUint16(offset + 26, true);
  const localExtraLen = view.getUint16(offset + 28, true);
  const dataStart = offset + 30 + localNameLen + localExtraLen;
  const compressedSlice = new Uint8Array(
    buffer,
    dataStart,
    Math.min(entry.compSize, buffer.byteLength - dataStart)
  );

  if (entry.method === 0) {
    return new TextDecoder('utf-8').decode(compressedSlice);
  }

  if (entry.method === 8 && typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([compressedSlice]).stream().pipeThrough(ds);
    return await new Response(stream).text();
  }

  throw new Error('UNSUPPORTED_ZIP_COMPRESSION');
}

function colRefToZeroBasedIndex(cellRef: string): number {
  let col = 0;
  for (let i = 0; i < cellRef.length; i++) {
    const code = cellRef.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      col = col * 26 + (code - 64);
    } else if (code >= 97 && code <= 122) {
      col = col * 26 + (code - 96);
    } else {
      break;
    }
  }
  return col - 1;
}

function getXmlTags(parent: Document | Element, localName: string): Element[] {
  const nsNodes = parent.getElementsByTagNameNS('*', localName);
  const out: Element[] = [];
  for (let i = 0; i < nsNodes.length; i++) {
    out.push(nsNodes[i]);
  }
  return out;
}

function parseXmlStrict(xmlText: string): Document {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('INVALID_XML');
  }
  return doc;
}

function resolveZipTarget(target: string): string {
  const cleaned = target.replace(/\\/g, '/').trim();
  const raw = cleaned.startsWith('/')
    ? cleaned.slice(1)
    : cleaned.startsWith('xl/')
    ? cleaned
    : `xl/${cleaned}`;
  const parts: string[] = [];
  for (const part of raw.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  return parts.join('/');
}

function parseSharedStringsXml(xmlText: string): string[] {
  if (!xmlText) return [];
  const doc = parseXmlStrict(xmlText);
  const siNodes = getXmlTags(doc, 'si');
  const strings: string[] = new Array(siNodes.length);

  for (let i = 0; i < siNodes.length; i++) {
    const si = siNodes[i];
    let text = '';
    for (
      let child = si.firstElementChild;
      child;
      child = child.nextElementSibling
    ) {
      const tag = child.localName || child.nodeName;
      if (tag === 't') {
        text += child.textContent || '';
      } else if (tag === 'r') {
        const tNodes = getXmlTags(child, 't');
        for (let j = 0; j < tNodes.length; j++) {
          text += tNodes[j].textContent || '';
        }
      }
    }
    strings[i] = text;
  }

  return strings;
}

function parseWorksheetXmlToMatrix(
  xmlText: string,
  sharedStrings: string[]
): SheetMatrix {
  const doc = parseXmlStrict(xmlText);
  const rowNodes = getXmlTags(doc, 'row');
  const matrix: SheetMatrix = [];
  let maxRowIdx = -1;

  for (let r = 0; r < rowNodes.length; r++) {
    const rowEl = rowNodes[r];
    const rAttr = rowEl.getAttribute('r');
    const rowIdx = rAttr ? Number(rAttr) - 1 : r;
    if (rowIdx < 0) continue;

    const cells = getXmlTags(rowEl, 'c');
    if (cells.length === 0) continue;

    let rowArr: (string | number | boolean | null)[] | null = null;
    let fallbackCol = 0;

    for (let c = 0; c < cells.length; c++) {
      const cEl = cells[c];
      const ref = cEl.getAttribute('r');
      const colIdx = ref ? colRefToZeroBasedIndex(ref) : fallbackCol;
      fallbackCol = colIdx + 1;
      if (colIdx < 0) continue;

      const type = cEl.getAttribute('t');
      let parsedVal: string | number | boolean | null = null;

      if (type === 'inlineStr') {
        const tNodes = getXmlTags(cEl, 't');
        let joined = '';
        for (let k = 0; k < tNodes.length; k++) {
          joined += tNodes[k].textContent || '';
        }
        if (joined !== '') parsedVal = joined;
      } else {
        const vNodes = getXmlTags(cEl, 'v');
        const rawV = vNodes.length > 0 ? vNodes[0].textContent : null;
        if (rawV !== null && rawV !== '') {
          if (type === 's') {
            const sIdx = Number(rawV);
            parsedVal = sharedStrings[sIdx] ?? '';
          } else if (type === 'b') {
            parsedVal = rawV === '1';
          } else if (type === 'str' || type === 'e') {
            parsedVal = rawV;
          } else {
            const num = Number(rawV);
            parsedVal = Number.isFinite(num) ? num : rawV;
          }
        }
      }

      if (parsedVal !== null && parsedVal !== '') {
        if (!rowArr) rowArr = [];
        rowArr[colIdx] = parsedVal;
      }
    }

    if (rowArr) {
      matrix[rowIdx] = rowArr;
      if (rowIdx > maxRowIdx) maxRowIdx = rowIdx;
    }
  }

  for (let i = 0; i <= maxRowIdx; i++) {
    if (!matrix[i]) matrix[i] = [];
  }
  return matrix;
}

async function loadFastXlsxSheets(
  buffer: ArrayBuffer,
  skipSheetPredicate?: (sheetName: string) => boolean
): Promise<FastWorksheetData[]> {
  const entries = indexZipEntries(buffer);
  const wbEntry = entries.get('xl/workbook.xml');
  const relsEntry = entries.get('xl/_rels/workbook.xml.rels');
  if (!wbEntry || !relsEntry) {
    throw new Error('INVALID_XLSX_STRUCTURE');
  }

  const [wbXml, relsXml, ssXml] = await Promise.all([
    readZipEntryText(buffer, wbEntry),
    readZipEntryText(buffer, relsEntry),
    entries.has('xl/sharedStrings.xml')
      ? readZipEntryText(buffer, entries.get('xl/sharedStrings.xml')!)
      : Promise.resolve(''),
  ]);

  const relDoc = parseXmlStrict(relsXml);
  const relMap = new Map<string, string>();
  const relNodes = getXmlTags(relDoc, 'Relationship');
  for (let i = 0; i < relNodes.length; i++) {
    const rel = relNodes[i];
    const id = rel.getAttribute('Id') || '';
    const target = rel.getAttribute('Target') || '';
    if (!id || !target) continue;
    relMap.set(id, resolveZipTarget(target));
  }

  const wbDoc = parseXmlStrict(wbXml);
  const sheetNodes = getXmlTags(wbDoc, 'sheet');
  const sharedStrings = parseSharedStringsXml(ssXml);

  const sheetsOut: FastWorksheetData[] = [];
  for (let i = 0; i < sheetNodes.length; i++) {
    const sh = sheetNodes[i];
    const name = sh.getAttribute('name') || `Sheet${i + 1}`;
    const state = sh.getAttribute('state') || 'visible';
    if (state === 'hidden' || state === 'veryHidden') continue;
    if (skipSheetPredicate && skipSheetPredicate(name)) continue;

    const rid =
      sh.getAttribute('r:id') ||
      sh.getAttributeNS(
        'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
        'id'
      ) ||
      '';
    const targetPath = relMap.get(rid);
    if (!targetPath) continue;

    const sheetEntry = entries.get(targetPath);
    if (!sheetEntry) continue;

    const sheetXml = await readZipEntryText(buffer, sheetEntry);
    const matrix = parseWorksheetXmlToMatrix(sheetXml, sharedStrings);
    sheetsOut.push({ name, state, matrix });
  }

  return sheetsOut;
}

function unwrapCellValue(
  val: ExcelJS.CellValue
): string | number | boolean | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'object') {
    if ('result' in val && val.result !== undefined) {
      return unwrapCellValue(val.result as ExcelJS.CellValue);
    }
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text || '').join('');
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text;
    }
    if (val instanceof Date) {
      return val.toISOString().slice(0, 10);
    }
    return String(val);
  }
  return val;
}

async function loadWorkbookSheetsFallback(
  buffer: ArrayBuffer,
  skipSheetPredicate?: (sheetName: string) => boolean
): Promise<FastWorksheetData[]> {
  if (isZipBuffer(buffer) && typeof DOMParser !== 'undefined') {
    try {
      const fastSheets = await loadFastXlsxSheets(buffer, skipSheetPredicate);
      if (fastSheets.some((s) => s.matrix.length > 0)) {
        return fastSheets;
      }
    } catch {
      // Fallback
    }
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const sheetsOut: FastWorksheetData[] = [];

  for (const ws of wb.worksheets) {
    if (ws.state === 'hidden' || ws.state === 'veryHidden') continue;
    if (skipSheetPredicate && skipSheetPredicate(ws.name)) continue;

    const matrix: SheetMatrix = [];
    ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      const rowArr: (string | number | boolean | null)[] = [];
      row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
        rowArr[colNumber - 1] = unwrapCellValue(cell.value);
      });
      matrix[rowNumber - 1] = rowArr;
    });
    for (let i = 0; i < matrix.length; i++) {
      if (!matrix[i]) matrix[i] = [];
    }
    sheetsOut.push({
      name: ws.name,
      state: ws.state || 'visible',
      matrix,
    });
  }

  return sheetsOut;
}

function isIgnoredPoSheet(sheetName: string): boolean {
  const s = normalizeHeader(sheetName);
  return (
    s.includes('firstlabel') ||
    s.includes('airlabel') ||
    s === 'template' ||
    s === 'admin' ||
    s === 'user'
  );
}

function extractPoFromFileName(fileName: string): {
  wsvPo: string;
  factoryPo: string;
  ctnsFromName: number;
} {
  const wsvMatch = fileName.match(/(?:^|[^A-Z0-9])(WSV[A-Z0-9]+)/i);
  const onMatch = fileName.match(/(?:^|[^A-Z0-9])(\d+ON[A-Z0-9]+)/i);
  const poMatch = fileName.match(/(?:^|[^A-Z0-9])(PO\d[A-Z0-9]*)/i);
  const ctnMatch = fileName.match(/(\d+)\s*ctns?/i);
  return {
    wsvPo: wsvMatch ? wsvMatch[1].toUpperCase() : '',
    factoryPo: onMatch
      ? onMatch[1].toUpperCase()
      : poMatch
      ? poMatch[1].toUpperCase()
      : '',
    ctnsFromName: ctnMatch ? Number(ctnMatch[1]) : 0,
  };
}

function detectHeaderRow(
  matrix: SheetMatrix,
  maxScanRows = 30
): HeaderDetection | null {
  let bestScore = 0;
  let best: HeaderDetection | null = null;

  const limit = Math.min(matrix.length, maxScanRows);
  for (let r = 0; r < limit; r++) {
    const row = matrix[r] || [];
    const nextRow = matrix[r + 1] || [];
    let colWsvPo = -1;
    let colFactoryPo = -1;
    let colBuyerItem = -1;
    let colColorWay = -1;
    let colPackingPlanNo = -1;
    let colNewPackingPlanNo = -1;
    let colCountryExact = -1;
    let colCountryPartial = -1;
    let colDestination = -1;
    let colMarket = -1;
    let colCtns = -1;
    let colPairs = -1;

    const maxCols = Math.min(Math.max(row.length, nextRow.length), 120);
    for (let c = 0; c < maxCols; c++) {
      const hTop = normalizeHeader(row[c]);
      const hBot = normalizeHeader(nextRow[c]);
      const candidates =
        hTop && hBot && hTop !== hBot
          ? [hTop, hBot]
          : hTop
          ? [hTop]
          : hBot
          ? [hBot]
          : [];
      if (!candidates.length) continue;

      for (const h of candidates) {
        if (
          colWsvPo < 0 &&
          (h === 'wsvpo' ||
            h === 'wsvpono' ||
            h === 'factorypo' ||
            h.includes('wsvpo'))
        ) {
          colWsvPo = c;
        } else if (
          colFactoryPo < 0 &&
          (h === 'onpo' ||
            h === 'onpono' ||
            h === 'customerpo' ||
            h === 'buyerpo' ||
            h.includes('onpo') ||
            h.includes('customerpo'))
        ) {
          colFactoryPo = c;
        } else if (
          colBuyerItem < 0 &&
          (h === 'buyeritem' ||
            h === 'item' ||
            h === 'style' ||
            h === 'sku' ||
            h.includes('buyeritem'))
        ) {
          colBuyerItem = c;
        } else if (
          colColorWay < 0 &&
          (h === 'colorway' ||
            h === 'color' ||
            h === 'colour' ||
            h.includes('colorway'))
        ) {
          colColorWay = c;
        } else if (
          colNewPackingPlanNo < 0 &&
          (h === 'newpackingplanno' ||
            h === 'newpackingplan' ||
            (h.includes('new') && h.includes('packingplan')))
        ) {
          colNewPackingPlanNo = c;
        } else if (
          colPackingPlanNo < 0 &&
          (h === 'packingplanno' ||
            h === 'packingplan' ||
            h.includes('packingplan'))
        ) {
          colPackingPlanNo = c;
        } else if (
          colCountryExact < 0 &&
          (h === 'country' ||
            h === 'countryname' ||
            h === 'shiptocountry' ||
            h === 'shipcountry' ||
            h === 'destinationcountry' ||
            h === 'deliverycountry' ||
            h === 'customercountry' ||
            h === 'countryregion' ||
            h === 'quocgia' ||
            h === 'nuoc')
        ) {
          colCountryExact = c;
        } else if (
          colCountryPartial < 0 &&
          h.includes('country') &&
          !h.includes('origin') &&
          !h.includes('factory') &&
          !h.includes('vendor')
        ) {
          colCountryPartial = c;
        } else if (
          colDestination < 0 &&
          (h === 'destination' ||
            h === 'finaldestination' ||
            h === 'dest' ||
            h === 'shipto' ||
            h === 'shiptoparty')
        ) {
          colDestination = c;
        } else if (colMarket < 0 && (h === 'market' || h === 'region')) {
          colMarket = c;
        } else if (
          colCtns < 0 &&
          (h === 'ctns' ||
            h === 'ctn' ||
            h === 'cartonnoctns' ||
            h === 'totalctns' ||
            h.includes('ctn') ||
            h.includes('carton'))
        ) {
          colCtns = c;
        } else if (
          colPairs < 0 &&
          (h === 'pairs' ||
            h === 'pair' ||
            h === 'prs' ||
            h === 'qty' ||
            h === 'quantity' ||
            h === 'quantityprs' ||
            h === 'quantitypair' ||
            h === 'totalpairs' ||
            h === 'orderqty' ||
            h.includes('pair') ||
            h.includes('prs') ||
            h.includes('qty'))
        ) {
          colPairs = c;
        }
      }
    }

    const resolvedCountryCol =
      colCountryExact >= 0
        ? colCountryExact
        : colCountryPartial >= 0
        ? colCountryPartial
        : colDestination >= 0
        ? colDestination
        : colMarket;

    let score = 0;
    if (colWsvPo >= 0) score += 3;
    if (colFactoryPo >= 0) score += 3;
    if (colBuyerItem >= 0) score += 1;
    if (colColorWay >= 0) score += 1;
    if (colPackingPlanNo >= 0) score += 1;
    if (colNewPackingPlanNo >= 0) score += 1;
    if (resolvedCountryCol >= 0) score += 1;
    if (colCtns >= 0) score += 2;
    if (colPairs >= 0) score += 3;

    if (score > bestScore && colWsvPo >= 0 && colFactoryPo >= 0) {
      bestScore = score;
      best = {
        headerRowIdx: r,
        colWsvPo,
        colFactoryPo,
        colBuyerItem,
        colColorWay,
        colPackingPlanNo,
        colNewPackingPlanNo,
        colCountry: resolvedCountryCol,
        colCtns,
        colPairs,
      };
    }
  }

  return bestScore >= 6 ? best : null;
}

function isInvalidPoRow(wsvPo: string, factoryPo: string): boolean {
  const w = normalizeHeader(wsvPo);
  const f = normalizeHeader(factoryPo);
  if (!w && !f) return true;
  if (w === 'wsvpo' || f === 'onpo') return true;
  const junkTokens = new Set([
    'destination',
    'warehouse',
    'model',
    'buyeritem',
    'packingplan',
    'packingplanno',
    'workcell',
    'qtypairs',
    'qtycarton',
    'qtylabel',
    'etd',
    'total',
    'grandtotal',
    'subtotal',
  ]);
  if (junkTokens.has(w) || junkTokens.has(f)) return true;
  return false;
}

export async function parseMasterPlanBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  lang: 'vi' | 'en' = 'vi'
): Promise<MasterPORecord[]> {
  const sheets = await loadWorkbookSheetsFallback(buffer, isIgnoredPoSheet);

  const results: MasterPORecord[] = [];
  const seenKeys = new Set<string>();

  for (const sh of sheets) {
    const matrix = sh.matrix;
    const header = detectHeaderRow(matrix, 30);
    if (!header) continue;

    for (let r = header.headerRowIdx + 1; r < matrix.length; r++) {
      const row = matrix[r];
      if (!row || row.length === 0) continue;

      const rawWsv = header.colWsvPo >= 0 ? row[header.colWsvPo] : null;
      const rawFactory =
        header.colFactoryPo >= 0 ? row[header.colFactoryPo] : null;
      if (
        (rawWsv === null || rawWsv === undefined || rawWsv === '') &&
        (rawFactory === null || rawFactory === undefined || rawFactory === '')
      ) {
        continue;
      }

      const wsvPo = cleanWsvPo(rawWsv);
      const factoryPo = cleanOnPo(rawFactory);
      if (isInvalidPoRow(wsvPo, factoryPo)) continue;

      const buyerItem =
        header.colBuyerItem >= 0
          ? normalizeText(row[header.colBuyerItem])
          : '';
      const colorWay =
        header.colColorWay >= 0
          ? normalizeText(row[header.colColorWay])
          : '';
      const basePackingPlanNo =
        header.colPackingPlanNo >= 0
          ? normalizePackingPlanNo(row[header.colPackingPlanNo])
          : '';
      const newPackingPlanNo =
        header.colNewPackingPlanNo >= 0
          ? normalizePackingPlanNo(row[header.colNewPackingPlanNo])
          : '';
      const packingPlanNo = newPackingPlanNo || basePackingPlanNo;
      const country =
        header.colCountry >= 0 ? normalizeText(row[header.colCountry]) : '';

      const totalCtns =
        header.colCtns >= 0 ? Math.round(parseNumeric(row[header.colCtns])) : 0;
      const totalPairs =
        header.colPairs >= 0
          ? Math.round(parseNumeric(row[header.colPairs]))
          : 0;

      const key = normPoKey(wsvPo, factoryPo);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      results.push({
        wsvPo,
        factoryPo,
        buyerItem,
        colorWay,
        totalCtns,
        totalPairs,
        packingPlanNo,
        country,
        sourceFile: fileName,
      });
    }
  }

  if (!results.length) {
    throw new Error(
      lang === 'vi'
        ? `Không tìm thấy bảng PO hợp lệ trong file "${fileName}".`
        : `No valid PO table found in "${fileName}".`
    );
  }
  return results;
}

export function mergeCartonListsSafely(
  existing: PPCartonRow[],
  incoming: PPCartonRow[]
): PPCartonRow[] {
  if (!existing.length) return incoming;
  if (!incoming.length) return existing;

  const incomingCartonNos = new Set(incoming.map((c) => Number(c.cartonNo)));
  const hasOverlap = existing.some((c) =>
    incomingCartonNos.has(Number(c.cartonNo))
  );

  if (hasOverlap) {
    return incoming;
  }

  return [...existing, ...incoming];
}

function parseDetailsMatrixSheet(
  matrix: SheetMatrix,
  fallbackWsvPo: string,
  fallbackFactoryPo: string
): ParsedCartonEntry[] {
  const rowsOut: ParsedCartonEntry[] = [];

  let headerIdx = -1;
  let colFirst = -1;
  let colLast = -1;
  let colWsvPo = -1;
  let colFactoryPo = -1;
  let colBuyerItem = -1;
  let colColorWay = -1;
  let colPairPerCtn = -1;
  let colTotalPair = -1;
  let colEmpty = -1;
  let sizeCols: { col: number; size: string }[] = [];

  const scanHeader = (allowTwoRow: boolean): boolean => {
    const scanLimit = Math.min(matrix.length, 40);
    for (let r = 0; r < scanLimit; r++) {
      const row = matrix[r] || [];
      const nextRow = allowTwoRow ? matrix[r + 1] || [] : [];
      const maxCols = Math.min(Math.max(row.length, nextRow.length), 120);

      let fIdx = -1;
      let lIdx = -1;
      let ctnNoIdx = -1;
      let wsvIdx = -1;
      let onIdx = -1;
      let itemIdx = -1;
      let colorIdx = -1;
      let ppcIdx = -1;
      let tpIdx = -1;
      let emptyIdx = -1;
      let hasGeneralSizeCol = false;
      let hasGeneralQtyCol = false;
      const foundSizes: { col: number; size: string }[] = [];

      for (let c = 0; c < maxCols; c++) {
        const hTop = normalizeHeader(row[c]);
        const hBot = allowTwoRow ? normalizeHeader(nextRow[c]) : '';
        const hCandidates =
          allowTwoRow && hBot && hBot !== hTop
            ? [hTop, hBot].filter(Boolean)
            : hTop
            ? [hTop]
            : [];

        if (
          hTop === 'size' ||
          hTop === 'shoessize' ||
          hTop === 'shoesize' ||
          hTop === 'sz'
        ) {
          hasGeneralSizeCol = true;
        }
        if (
          hTop &&
          !isPairPerCartonHeader(hTop) &&
          !isEmptyBoxHeader(hTop) &&
          (hTop === 'qty' ||
            hTop === 'quantity' ||
            hTop === 'pairs' ||
            hTop === 'quantitypair' ||
            hTop === 'quantitypairs' ||
            hTop === 'qtypairs' ||
            hTop === 'qtypair')
        ) {
          hasGeneralQtyCol = true;
        }

        let matchedMeta = false;
        for (const h of hCandidates) {
          if (fIdx < 0 && isFirstCartonHeader(h)) {
            fIdx = c;
            matchedMeta = true;
            break;
          } else if (lIdx < 0 && isLastCartonHeader(h)) {
            lIdx = c;
            matchedMeta = true;
            break;
          } else if (ctnNoIdx < 0 && isSingleCartonHeader(h)) {
            ctnNoIdx = c;
            matchedMeta = true;
            break;
          } else if (
            wsvIdx < 0 &&
            (h === 'factoryponumber' ||
              h === 'factorypo' ||
              h === 'wsvpo' ||
              h === 'wsvpono' ||
              h.includes('wsvpo'))
          ) {
            wsvIdx = c;
            matchedMeta = true;
            break;
          } else if (
            onIdx < 0 &&
            (h === 'customerpono' ||
              h === 'customerpo' ||
              h === 'onpo' ||
              h === 'onpono' ||
              h === 'buyerpo' ||
              h === 'buyerpono' ||
              h === 'buyerponumber' ||
              h === 'ponumber' ||
              h === 'pono' ||
              h === 'po' ||
              h.includes('customerpo') ||
              h.includes('onpo'))
          ) {
            onIdx = c;
            matchedMeta = true;
            break;
          } else if (
            itemIdx < 0 &&
            (h === 'buyeritemnumber' ||
              h === 'buyeritem' ||
              h === 'sku' ||
              h === 'item' ||
              h.includes('buyeritem'))
          ) {
            itemIdx = c;
            matchedMeta = true;
            break;
          } else if (
            colorIdx < 0 &&
            (h === 'color' ||
              h === 'colour' ||
              h === 'colorway' ||
              h.includes('colorway'))
          ) {
            colorIdx = c;
            matchedMeta = true;
            break;
          } else if (ppcIdx < 0 && isPairPerCartonHeader(h)) {
            ppcIdx = c;
            matchedMeta = true;
            break;
          } else if (
            tpIdx < 0 &&
            (h === 'totalpair' ||
              h === 'totalpairs' ||
              h === 'totalprs' ||
              h === 'ttlpair' ||
              h === 'ttlpairs' ||
              h === 'totalqty' ||
              h === 'ttlqty' ||
              h === 'total' ||
              h === 'ttl')
          ) {
            tpIdx = c;
            matchedMeta = true;
            break;
          } else if (emptyIdx < 0 && isEmptyBoxHeader(h)) {
            emptyIdx = c;
            matchedMeta = true;
            break;
          }
        }

        if (matchedMeta) continue;

        if (allowTwoRow) {
          if (
            isSizeBandHeader(hTop) &&
            nextRow[c] !== null &&
            nextRow[c] !== undefined &&
            nextRow[c] !== ''
          ) {
            const szBot = normalizeSizeLabel(nextRow[c]);
            if (szBot) foundSizes.push({ col: c, size: szBot });
          }
        } else {
          const szTop = normalizeSizeLabel(row[c]);
          if (szTop) foundSizes.push({ col: c, size: szTop });
        }
      }

      if (allowTwoRow) {
        if (hasGeneralSizeCol && hasGeneralQtyCol) continue;
        const ctnCheckCol = fIdx >= 0 ? fIdx : lIdx >= 0 ? lIdx : ctnNoIdx;
        if (
          ctnCheckCol >= 0 &&
          parseCartonRange(nextRow[ctnCheckCol]) !== null
        ) {
          continue;
        }
      }

      const hasCartonCol = fIdx >= 0 || lIdx >= 0 || ctnNoIdx >= 0;
      if (foundSizes.length >= 2 && hasCartonCol) {
        headerIdx = allowTwoRow ? r + 1 : r;
        colFirst = fIdx >= 0 ? fIdx : lIdx >= 0 ? lIdx : ctnNoIdx;
        colLast = lIdx >= 0 ? lIdx : fIdx >= 0 ? fIdx : ctnNoIdx;
        colWsvPo = wsvIdx;
        colFactoryPo = onIdx;
        colBuyerItem = itemIdx;
        colColorWay = colorIdx;
        colPairPerCtn = ppcIdx;
        colTotalPair = tpIdx;
        colEmpty = emptyIdx;
        sizeCols = foundSizes;
        return true;
      }
    }
    return false;
  };

  if (!scanHeader(false)) {
    scanHeader(true);
  }

  if (headerIdx < 0 || sizeCols.length === 0) return rowsOut;

  let activeStart = 0;
  let activeEnd = 0;
  let activeWsvPo = fallbackWsvPo;
  let activeFactoryPo = fallbackFactoryPo;
  let activeBuyerItem = '';
  let activeColorWay = '';

  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const row = matrix[r] || [];

    const checkSummaryCols = [
      colWsvPo,
      colFactoryPo,
      colBuyerItem,
      colColorWay,
      colFirst,
      0,
      1,
      2,
      3,
    ].filter((idx) => idx >= 0);
    if (checkSummaryCols.some((idx) => isSummaryLabel(row[idx]))) {
      activeStart = 0;
      activeEnd = 0;
      continue;
    }

    const rowWsv = colWsvPo >= 0 ? cleanWsvPo(row[colWsvPo]) : '';
    const rowOn = colFactoryPo >= 0 ? cleanOnPo(row[colFactoryPo]) : '';
    const rowItem = colBuyerItem >= 0 ? normalizeText(row[colBuyerItem]) : '';
    const rowColor = colColorWay >= 0 ? normalizeText(row[colColorWay]) : '';

    if (rowWsv) activeWsvPo = rowWsv;
    if (rowOn) activeFactoryPo = rowOn;
    if (rowItem) activeBuyerItem = rowItem;
    if (rowColor) activeColorWay = rowColor;

    const sizeValues: { size: string; qty: number }[] = [];
    for (const sc of sizeCols) {
      const q = parseNumeric(row[sc.col]);
      if (q > 0) {
        sizeValues.push({ size: sc.size, qty: q });
      }
    }

    const parsedRange =
      colFirst === colLast
        ? parseCartonRange(row[colFirst])
        : parseCartonRange(row[colFirst], row[colLast]);

    if (parsedRange) {
      activeStart = parsedRange.start;
      activeEnd = parsedRange.end;
    } else if (sizeValues.length === 0) {
      activeStart = 0;
      activeEnd = 0;
      continue;
    }

    if (
      sizeValues.length === 0 ||
      activeStart <= 0 ||
      activeEnd < activeStart
    ) {
      continue;
    }

    const span = activeEnd - activeStart + 1;
    const rowSizeSum = sizeValues.reduce((s, item) => s + item.qty, 0);
    const ppcVal = colPairPerCtn >= 0 ? parseNumeric(row[colPairPerCtn]) : 0;
    const tpVal = colTotalPair >= 0 ? parseNumeric(row[colTotalPair]) : 0;
    const emptyVal = colEmpty >= 0 ? parseNumeric(row[colEmpty]) : 0;

    const divideBySpan =
      span > 1 &&
      tpVal > 0 &&
      Math.abs(rowSizeSum - tpVal) < 0.01 &&
      (ppcVal === 0 || Math.abs(rowSizeSum / span - ppcVal) < 0.01);

    const perCtnTotalPairs = divideBySpan ? rowSizeSum / span : rowSizeSum;
    const rowCapacity =
      ppcVal > 0
        ? Math.round(ppcVal)
        : emptyVal > 0 && span > 0
        ? Math.round(perCtnTotalPairs + emptyVal / span)
        : undefined;

    const wsvPo = activeWsvPo || fallbackWsvPo;
    const factoryPo = activeFactoryPo || fallbackFactoryPo;
    if (!wsvPo && !factoryPo) continue;

    for (let cNo = activeStart; cNo <= activeEnd; cNo++) {
      for (const sv of sizeValues) {
        const perCtnQty = divideBySpan
          ? Math.round(sv.qty / span)
          : Math.round(sv.qty);
        if (perCtnQty <= 0) continue;
        rowsOut.push({
          wsvPo,
          factoryPo,
          buyerItem: activeBuyerItem,
          colorWay: activeColorWay,
          cartonNo: cNo,
          size: sv.size,
          qty: perCtnQty,
          isMix: false,
          ...(rowCapacity && rowCapacity > 0 ? { capacity: rowCapacity } : {}),
        });
      }
    }
  }

  return rowsOut;
}

function parseGeneralCartonSheet(
  matrix: SheetMatrix,
  fallbackWsvPo: string,
  fallbackFactoryPo: string
): ParsedCartonEntry[] {
  const rowsOut: ParsedCartonEntry[] = [];

  let headerIdx = -1;
  let colFirst = -1;
  let colLast = -1;
  let colSize = -1;
  let colQty = -1;
  let colWsvPo = -1;
  let colFactoryPo = -1;
  let colBuyerItem = -1;
  let colColorWay = -1;
  let colPairPerCtn = -1;
  let colEmpty = -1;

  for (let r = 0; r < Math.min(matrix.length, 40); r++) {
    const row = matrix[r] || [];
    let fIdx = -1;
    let lIdx = -1;
    let ctnNoIdx = -1;
    let sIdx = -1;
    let qIdx = -1;
    let wsvIdx = -1;
    let onIdx = -1;
    let itemIdx = -1;
    let colorIdx = -1;
    let ppcIdx = -1;
    let emptyIdx = -1;

    for (let c = 0; c < row.length; c++) {
      const h = normalizeHeader(row[c]);
      if (!h) continue;
      if (fIdx < 0 && isFirstCartonHeader(h)) {
        fIdx = c;
      } else if (lIdx < 0 && isLastCartonHeader(h)) {
        lIdx = c;
      } else if (ctnNoIdx < 0 && isSingleCartonHeader(h)) {
        ctnNoIdx = c;
      } else if (
        sIdx < 0 &&
        (h === 'shoessize' || h === 'size' || h === 'sz' || h.includes('size'))
      ) {
        sIdx = c;
      } else if (
        qIdx < 0 &&
        !isPairPerCartonHeader(h) &&
        !isEmptyBoxHeader(h) &&
        (h === 'quantitypair' ||
          h === 'quantitypairs' ||
          h === 'qtypair' ||
          h === 'qtypairs' ||
          h === 'totalpair' ||
          h === 'totalpairs' ||
          h === 'qty' ||
          h === 'pairs' ||
          h === 'prs' ||
          h.includes('quantity') ||
          h.includes('pair'))
      ) {
        qIdx = c;
      } else if (
        wsvIdx < 0 &&
        (h === 'factoryponumber' ||
          h === 'factorypo' ||
          h === 'wsvpo' ||
          h === 'wsvpono' ||
          h.includes('wsvpo'))
      ) {
        wsvIdx = c;
      } else if (
        onIdx < 0 &&
        (h === 'customerpono' ||
          h === 'customerpo' ||
          h === 'onpo' ||
          h === 'onpono' ||
          h === 'buyerpo' ||
          h === 'buyerpono' ||
          h === 'buyerponumber' ||
          h === 'ponumber' ||
          h === 'pono' ||
          h === 'po' ||
          h.includes('customerpo') ||
          h.includes('onpo'))
      ) {
        onIdx = c;
      } else if (
        itemIdx < 0 &&
        (h === 'buyeritemnumber' ||
          h === 'buyeritem' ||
          h === 'sku' ||
          h === 'item' ||
          h.includes('buyeritem'))
      ) {
        itemIdx = c;
      } else if (
        colorIdx < 0 &&
        (h === 'color' ||
          h === 'colour' ||
          h === 'colorway' ||
          h.includes('colorway'))
      ) {
        colorIdx = c;
      } else if (ppcIdx < 0 && isPairPerCartonHeader(h)) {
        ppcIdx = c;
      } else if (emptyIdx < 0 && isEmptyBoxHeader(h)) {
        emptyIdx = c;
      }
    }

    const hasCartonCol = fIdx >= 0 || lIdx >= 0 || ctnNoIdx >= 0;
    if (sIdx >= 0 && qIdx >= 0 && hasCartonCol) {
      headerIdx = r;
      colFirst = fIdx >= 0 ? fIdx : lIdx >= 0 ? lIdx : ctnNoIdx;
      colLast = lIdx >= 0 ? lIdx : fIdx >= 0 ? fIdx : ctnNoIdx;
      colSize = sIdx;
      colQty = qIdx;
      colWsvPo = wsvIdx;
      colFactoryPo = onIdx;
      colBuyerItem = itemIdx;
      colColorWay = colorIdx;
      colPairPerCtn = ppcIdx;
      colEmpty = emptyIdx;
      break;
    }
  }

  if (headerIdx < 0) return rowsOut;

  let activeStart = 0;
  let activeEnd = 0;
  let activeWsvPo = fallbackWsvPo;
  let activeFactoryPo = fallbackFactoryPo;
  let activeBuyerItem = '';
  let activeColorWay = '';

  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const row = matrix[r] || [];

    if (
      isSummaryLabel(row[colSize]) ||
      isSummaryLabel(row[colFirst]) ||
      (colWsvPo >= 0 && isSummaryLabel(row[colWsvPo]))
    ) {
      activeStart = 0;
      activeEnd = 0;
      continue;
    }

    const rowWsv = colWsvPo >= 0 ? cleanWsvPo(row[colWsvPo]) : '';
    const rowOn = colFactoryPo >= 0 ? cleanOnPo(row[colFactoryPo]) : '';
    const rowItem = colBuyerItem >= 0 ? normalizeText(row[colBuyerItem]) : '';
    const rowColor = colColorWay >= 0 ? normalizeText(row[colColorWay]) : '';

    if (rowWsv) activeWsvPo = rowWsv;
    if (rowOn) activeFactoryPo = rowOn;
    if (rowItem) activeBuyerItem = rowItem;
    if (rowColor) activeColorWay = rowColor;

    const sz = normalizeSizeLabel(row[colSize]);
    const qty = Math.round(parseNumeric(row[colQty]));
    const ppcVal = colPairPerCtn >= 0 ? parseNumeric(row[colPairPerCtn]) : 0;
    const emptyVal = colEmpty >= 0 ? parseNumeric(row[colEmpty]) : 0;

    const parsedRange =
      colFirst === colLast
        ? parseCartonRange(row[colFirst])
        : parseCartonRange(row[colFirst], row[colLast]);

    if (parsedRange) {
      activeStart = parsedRange.start;
      activeEnd = parsedRange.end;
    }

    if (!sz || qty <= 0 || activeStart <= 0 || activeEnd < activeStart) {
      continue;
    }

    const wsvPo = activeWsvPo || fallbackWsvPo;
    const factoryPo = activeFactoryPo || fallbackFactoryPo;
    if (!wsvPo && !factoryPo) continue;

    const span = activeEnd - activeStart + 1;
    let perCtnQty = qty;
    if (span > 1) {
      if (ppcVal > 0 && Math.abs(qty - ppcVal) < 0.01) {
        perCtnQty = qty;
      } else if (ppcVal > 0 && Math.abs(qty / span - ppcVal) < 0.01) {
        perCtnQty = Math.round(qty / span);
      } else if (qty % span === 0) {
        perCtnQty = Math.round(qty / span);
      }
    }

    const rowCapacity =
      ppcVal > 0
        ? Math.round(ppcVal)
        : emptyVal > 0 && span > 0
        ? Math.round(perCtnQty + emptyVal / span)
        : undefined;

    for (let cNo = activeStart; cNo <= activeEnd; cNo++) {
      rowsOut.push({
        wsvPo,
        factoryPo,
        buyerItem: activeBuyerItem,
        colorWay: activeColorWay,
        cartonNo: cNo,
        size: sz,
        qty: perCtnQty,
        isMix: false,
        ...(rowCapacity && rowCapacity > 0 ? { capacity: rowCapacity } : {}),
      });
    }
  }

  return rowsOut;
}

export function calculateEmptyBoxCount(cartons: PPCartonRow[]): number {
  const byCarton = new Map<number, { qty: number; capacity: number }>();

  for (const c of cartons || []) {
    const cNo = Number(c.cartonNo);
    const qty = Number(c.qty || 0);
    if (!Number.isFinite(cNo) || cNo <= 0 || qty <= 0) continue;

    const cap = Number(c.capacity || 0);
    const prev = byCarton.get(cNo);
    if (prev) {
      prev.qty += qty;
      if (cap > prev.capacity) prev.capacity = cap;
    } else {
      byCarton.set(cNo, { qty, capacity: cap > 0 ? cap : 0 });
    }
  }

  const grouped = Array.from(byCarton.values());
  if (!grouped.length) return 0;

  const fallbackCapacity = grouped.reduce(
    (max, item) => Math.max(max, item.qty),
    0
  );

  return grouped.reduce((sum, item) => {
    const effectiveCap = item.capacity > 0 ? item.capacity : fallbackCapacity;
    return sum + Math.max(0, effectiveCap - item.qty);
  }, 0);
}

export async function parseSinglePPBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  lang: 'vi' | 'en' = 'vi'
): Promise<{
  databaseRows: PPDatabaseRow[];
  cartonRowsByPo: Record<string, PPCartonRow[]>;
}> {
  const visibleMatrices = await loadWorkbookSheetsFallback(buffer);

  const nowIso = new Date().toISOString();
  const fileInfo = extractPoFromFileName(fileName);

  const sortedMatrices = [...visibleMatrices].sort((a, b) => {
    const aIsTpl = a.name.trim().toLowerCase() === 'template' ? 0 : 1;
    const bIsTpl = b.name.trim().toLowerCase() === 'template' ? 0 : 1;
    return aIsTpl - bIsTpl;
  });

  let parsedEntries: ParsedCartonEntry[] = [];
  const seenCartonsByPo = new Map<string, Set<number>>();

  for (const item of sortedMatrices) {
    const entries = parseDetailsMatrixSheet(
      item.matrix,
      fileInfo.wsvPo,
      fileInfo.factoryPo
    );
    if (entries.length === 0) continue;

    const byPoInSheet = new Map<string, ParsedCartonEntry[]>();
    for (const e of entries) {
      const k = normPoKey(
        e.wsvPo || fileInfo.wsvPo,
        e.factoryPo || fileInfo.factoryPo
      );
      if (k === '__') continue;
      if (!byPoInSheet.has(k)) byPoInSheet.set(k, []);
      byPoInSheet.get(k)!.push(e);
    }

    for (const [k, sheetPoEntries] of byPoInSheet.entries()) {
      const existingCtns = seenCartonsByPo.get(k);
      const hasOverlap =
        existingCtns &&
        sheetPoEntries.some((e) => existingCtns.has(e.cartonNo));
      if (hasOverlap) continue;

      parsedEntries.push(...sheetPoEntries);
      const nextSet = existingCtns || new Set<number>();
      for (const e of sheetPoEntries) nextSet.add(e.cartonNo);
      seenCartonsByPo.set(k, nextSet);
    }
  }

  if (parsedEntries.length === 0) {
    for (const item of visibleMatrices) {
      const entries = parseGeneralCartonSheet(
        item.matrix,
        fileInfo.wsvPo,
        fileInfo.factoryPo
      );
      if (entries.length > 0) {
        parsedEntries = entries;
        if (item.name.trim().toLowerCase() === 'general') break;
      }
    }
  }

  if (parsedEntries.length === 0) {
    throw new Error(
      lang === 'vi'
        ? `Không đọc được dữ liệu PO, thùng hoặc size từ file PP "${fileName}".`
        : `Could not extract PO or carton data from "${fileName}".`
    );
  }

  const entriesByPo = new Map<string, ParsedCartonEntry[]>();
  for (const entry of parsedEntries) {
    const w = cleanWsvPo(entry.wsvPo || fileInfo.wsvPo);
    const f = cleanOnPo(entry.factoryPo || fileInfo.factoryPo);
    const key = normPoKey(w, f);
    if (key === '__') continue;
    if (!entriesByPo.has(key)) entriesByPo.set(key, []);
    entriesByPo.get(key)!.push({
      ...entry,
      wsvPo: w,
      factoryPo: f,
    });
  }

  if (entriesByPo.size === 0) {
    throw new Error(
      lang === 'vi'
        ? `Không đọc được mã WSV PO / ON PO từ file "${fileName}".`
        : `Could not extract WSV PO / ON PO from "${fileName}".`
    );
  }

  const databaseRows: PPDatabaseRow[] = [];
  const cartonRowsByPo: Record<string, PPCartonRow[]> = {};

  for (const [key, poEntries] of entriesByPo.entries()) {
    const sizesPerCarton = new Map<number, Set<string>>();
    for (const item of poEntries) {
      if (!sizesPerCarton.has(item.cartonNo)) {
        sizesPerCarton.set(item.cartonNo, new Set());
      }
      sizesPerCarton.get(item.cartonNo)!.add(item.size);
    }

    const cartons: PPCartonRow[] = poEntries.map((item) => ({
      wsvPo: item.wsvPo,
      factoryPo: item.factoryPo,
      cartonNo: item.cartonNo,
      size: item.size,
      qty: item.qty,
      isMix: (sizesPerCarton.get(item.cartonNo)?.size || 0) > 1,
      ...(item.capacity && item.capacity > 0 ? { capacity: item.capacity } : {}),
    }));

    const cartonNumbers = Array.from(
      new Set(cartons.map((c) => c.cartonNo))
    ).sort((a, b) => a - b);

    let sequenceValid = true;
    if (cartonNumbers.length > 0) {
      const minCtn = cartonNumbers[0];
      const maxCtn = cartonNumbers[cartonNumbers.length - 1];
      const missingCartons = Math.max(0, maxCtn - cartonNumbers.length);
      if (minCtn !== 1 || missingCartons > 0) sequenceValid = false;
    }

    const emptyCount = calculateEmptyBoxCount(cartons);
    const totalPairs = cartons.reduce((s, c) => s + c.qty, 0);
    const totalCtns =
      cartonNumbers.length > 0
        ? cartonNumbers.length
        : entriesByPo.size === 1
        ? fileInfo.ctnsFromName
        : 0;

    const sizeQty: Record<string, number> = {};
    for (const c of cartons) {
      sizeQty[c.size] = (sizeQty[c.size] || 0) + c.qty;
    }

    const firstEntry = poEntries[0];
    const buyerItem = poEntries.find((e) => e.buyerItem)?.buyerItem || '';
    const colorWay = poEntries.find((e) => e.colorWay)?.colorWay || '';

    databaseRows.push({
      id: `${key}__${fileName}`,
      wsvPo: firstEntry.wsvPo,
      factoryPo: firstEntry.factoryPo,
      buyerItem,
      colorWay,
      totalCtns,
      totalPairs,
      emptyCount,
      sequenceValid,
      sizeQty,
      sourceFile: fileName,
      importedAt: nowIso,
    });

    cartonRowsByPo[key] = cartons;
  }

  return {
    databaseRows,
    cartonRowsByPo,
  };
}

export function mergePPWorkspace(
  current: PPWorkspaceState,
  incoming: Partial<PPWorkspaceState>
): PPWorkspaceState {
  const masterMap = new Map<string, MasterPORecord>();
  for (const m of current.masterRecords || []) {
    masterMap.set(normPoKey(m.wsvPo, m.factoryPo), m);
  }
  for (const m of incoming.masterRecords || []) {
    const key = normPoKey(m.wsvPo, m.factoryPo);
    const prev = masterMap.get(key);
    masterMap.set(key, {
      ...m,
      buyerItem: m.buyerItem || prev?.buyerItem || '',
      colorWay: m.colorWay || prev?.colorWay || '',
      totalCtns:
        Number(m.totalCtns || 0) > 0
          ? Number(m.totalCtns)
          : Number(prev?.totalCtns || 0),
      totalPairs:
        Number(m.totalPairs || 0) > 0
          ? Number(m.totalPairs)
          : Number(prev?.totalPairs || 0),
      packingPlanNo: m.packingPlanNo || prev?.packingPlanNo || '',
      country: m.country || prev?.country || '',
    });
  }

  const activeMasterMap = new Map<string, MasterPORecord>();
  for (const m of current.activeMasterRecords || []) {
    activeMasterMap.set(normPoKey(m.wsvPo, m.factoryPo), m);
  }
  for (const m of incoming.activeMasterRecords || []) {
    const key = normPoKey(m.wsvPo, m.factoryPo);
    const prev = activeMasterMap.get(key);
    activeMasterMap.set(key, {
      ...m,
      buyerItem: m.buyerItem || prev?.buyerItem || '',
      colorWay: m.colorWay || prev?.colorWay || '',
      totalCtns:
        Number(m.totalCtns || 0) > 0
          ? Number(m.totalCtns)
          : Number(prev?.totalCtns || 0),
      totalPairs:
        Number(m.totalPairs || 0) > 0
          ? Number(m.totalPairs)
          : Number(prev?.totalPairs || 0),
      packingPlanNo: m.packingPlanNo || prev?.packingPlanNo || '',
      country: m.country || prev?.country || '',
    });
  }

  const dbMap = new Map<string, PPDatabaseRow>();
  for (const d of current.databaseRows || []) {
    dbMap.set(normPoKey(d.wsvPo, d.factoryPo), d);
  }
  for (const d of incoming.databaseRows || []) {
    dbMap.set(normPoKey(d.wsvPo, d.factoryPo), d);
  }

  const nextCartons: Record<string, PPCartonRow[]> = {
    ...(current.cartonRowsByPo || {}),
  };
  for (const [rawKey, rows] of Object.entries(incoming.cartonRowsByPo || {})) {
    const [w = '', f = ''] = rawKey.split('__');
    const cleanKey = normPoKey(w, f);
    nextCartons[cleanKey] = mergeCartonListsSafely(
      nextCartons[cleanKey] || [],
      rows || []
    );
  }

  return {
    masterRecords: Array.from(masterMap.values()),
    activeMasterRecords: Array.from(activeMasterMap.values()),
    databaseRows: Array.from(dbMap.values()),
    cartonRowsByPo: nextCartons,
    standaloneDatabaseRows:
      incoming.standaloneDatabaseRows ?? current.standaloneDatabaseRows ?? [],
    standaloneCartonRowsByPo:
      incoming.standaloneCartonRowsByPo ??
      current.standaloneCartonRowsByPo ??
      {},
    primaryProductLabel:
      incoming.primaryProductLabel ?? current.primaryProductLabel,
    secondaryProductLabel:
      incoming.secondaryProductLabel ?? current.secondaryProductLabel,
    selectedWsvPo: incoming.selectedWsvPo ?? current.selectedWsvPo ?? '',
    selectedFactoryPo:
      incoming.selectedFactoryPo ?? current.selectedFactoryPo ?? '',
    updatedAt: new Date().toISOString(),
  };
}

export async function generatePhieuInWorkbook(
  items: {
    wsvPo: string;
    factoryPo: string;
    buyerItem: string;
    colorWay: string;
    country?: string;
    cartons: PPCartonRow[];
  }[]
): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'WSV Packing Workspace';
  wb.created = new Date();

  const usedSheetNames = new Set<string>();

  const borderOuter: Partial<ExcelJS.Border> = {
    style: 'medium',
    color: { argb: 'FF000000' },
  };
  const borderThin: Partial<ExcelJS.Border> = {
    style: 'thin',
    color: { argb: 'FF000000' },
  };

  for (const item of items) {
    const baseName =
      items.length === 1
        ? 'PACKING LIST'
        : `${item.wsvPo || 'PO'}_${item.factoryPo || ''}`
            .replace(/[\\/*?:[\]]/g, '_')
            .slice(0, 28) || 'PACKING LIST';
    let sheetName = baseName;
    let suffix = 2;
    while (usedSheetNames.has(sheetName)) {
      sheetName = `${baseName.slice(0, 25)}_${suffix++}`;
    }
    usedSheetNames.add(sheetName);

    const ws = wb.addWorksheet(sheetName, {
      pageSetup: {
        paperSize: 9,
        orientation: 'portrait',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        horizontalCentered: true,
        printTitlesRow: '1:15',
      },
      pageMargins: {
        left: 0.2,
        right: 0.2,
        top: 0.25,
        bottom: 0.25,
        header: 0.1,
        footer: 0.1,
      },
    });

    ws.columns = [
      { width: 14.5 },
      { width: 16.5 },
      { width: 11.5 },
      { width: 5.2 },
      { width: 5.2 },
      { width: 5.2 },
      { width: 5.2 },
      { width: 5.2 },
      { width: 5.2 },
      { width: 5.2 },
      { width: 5.2 },
      { width: 5.2 },
      { width: 5.2 },
    ];

    ws.mergeCells('A1:M2');
    const titleCell = ws.getCell('A1');
    titleCell.value = 'PACKING LIST';
    titleCell.font = {
      name: 'Aptos',
      size: 22,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
    titleCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF14263D' },
    };
    titleCell.border = {
      top: borderOuter,
      bottom: borderThin,
      left: borderOuter,
      right: borderOuter,
    };
    ws.getRow(1).height = 24;
    ws.getRow(2).height = 26;

    ws.mergeCells('A3:M3');
    const subCell = ws.getCell('A3');
    subCell.value = 'CARTON DETAIL  •  SHIPMENT PACKING RECORD';
    subCell.font = {
      name: 'Aptos',
      size: 12,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    subCell.alignment = { horizontal: 'center', vertical: 'middle' };
    subCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF087E8B' },
    };
    subCell.border = {
      top: borderThin,
      bottom: borderThin,
      left: borderOuter,
      right: borderOuter,
    };
    ws.getRow(3).height = 30;

    ws.getRow(4).height = 12;
    ws.getCell(4, 1).border = { left: borderOuter };
    ws.getCell(4, 13).border = { right: borderOuter };

    ws.mergeCells('B5:C5');
    ws.mergeCells('D5:F5');
    ws.mergeCells('G5:J5');
    const r5 = ws.getRow(5);
    r5.height = 24;
    r5.getCell(1).value = 'CUSTOMER PO';
    r5.getCell(2).value = item.factoryPo || '';
    r5.getCell(4).value = 'FACTORY PO';
    r5.getCell(7).value = item.wsvPo || '';

    [1, 4, 5, 6].forEach((c) => {
      const cell = r5.getCell(c);
      cell.font = {
        name: 'Aptos',
        size: 11,
        bold: true,
        color: { argb: 'FF24364B' },
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF1F5F9' },
      };
      cell.alignment = { horizontal: 'left', vertical: 'middle' };
    });
    [2, 3, 7, 8, 9, 10].forEach((c) => {
      const cell = r5.getCell(c);
      cell.font = {
        name: 'Aptos',
        size: 12,
        bold: true,
        color: { argb: 'FF14263D' },
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF8FAFC' },
      };
      cell.alignment = { horizontal: 'left', vertical: 'middle' };
    });
    r5.getCell(1).border = { left: borderOuter };
    r5.getCell(13).border = { right: borderOuter };

    ws.getRow(6).height = 12;
    ws.getCell(6, 1).border = { left: borderOuter };
    ws.getCell(6, 13).border = { right: borderOuter };

    ws.mergeCells('B7:C7');
    ws.mergeCells('D7:F7');
    ws.mergeCells('G7:J7');
    const r7 = ws.getRow(7);
    r7.height = 24;
    r7.getCell(1).value = 'COLOR';
    r7.getCell(2).value = item.colorWay || '';
    r7.getCell(4).value = 'BUYER ITEM';
    r7.getCell(7).value = item.buyerItem || '';

    [1, 4, 5, 6].forEach((c) => {
      const cell = r7.getCell(c);
      cell.font = {
        name: 'Aptos',
        size: 11,
        bold: true,
        color: { argb: 'FF24364B' },
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF1F5F9' },
      };
      cell.alignment = { horizontal: 'left', vertical: 'middle' };
    });
    [2, 3, 7, 8, 9, 10].forEach((c) => {
      const cell = r7.getCell(c);
      cell.font = {
        name: 'Aptos',
        size: 12,
        bold: true,
        color: { argb: 'FF14263D' },
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF8FAFC' },
      };
      cell.alignment = { horizontal: 'left', vertical: 'middle' };
    });
    r7.getCell(1).border = { left: borderOuter };
    r7.getCell(13).border = { right: borderOuter };

    ws.getRow(8).height = 12;
    ws.getCell(8, 1).border = { left: borderOuter };
    ws.getCell(8, 13).border = { right: borderOuter };

    const byCarton = new Map<number, Map<string, number>>();
    const sizeTotals = new Map<string, number>();

    for (const c of item.cartons || []) {
      const cNo = Number(c.cartonNo);
      const sz = String(c.size || '').trim();
      const qty = Number(c.qty || 0);
      if (!Number.isFinite(cNo) || cNo <= 0 || qty <= 0) continue;
      if (!byCarton.has(cNo)) byCarton.set(cNo, new Map());
      const szMap = byCarton.get(cNo)!;
      szMap.set(sz, (szMap.get(sz) || 0) + qty);
      sizeTotals.set(sz, (sizeTotals.get(sz) || 0) + qty);
    }

    const sortedCartonNos = Array.from(byCarton.keys()).sort((a, b) => a - b);
    const startDataRow = 16;
    const endDataRow = Math.max(
      startDataRow,
      startDataRow + sortedCartonNos.length - 1
    );

    const summaryDefs: {
      rowNum: number;
      label: string;
      val: string | number | { formula: string };
      bg: string;
      fg: string;
    }[] = [
      {
        rowNum: 9,
        label: 'TOTAL SIZE',
        val: sizeTotals.size,
        bg: 'FFDCEEF1',
        fg: 'FF143A4B',
      },
      {
        rowNum: 10,
        label: 'TOTAL CARTONS',
        val: { formula: `COUNT(A${startDataRow}:A${endDataRow})` },
        bg: 'FFEAF3F7',
        fg: 'FF183153',
      },
      {
        rowNum: 11,
        label: 'TOTAL PAIRS',
        val: { formula: `SUM(C${startDataRow}:C${endDataRow})` },
        bg: 'FFEAF3F7',
        fg: 'FF183153',
      },
      {
        rowNum: 12,
        label: 'CHECK CARTONS',
        val: '',
        bg: 'FFEAF3F7',
        fg: 'FF183153',
      },
      {
        rowNum: 13,
        label: 'CHECK PAIRS',
        val: '',
        bg: 'FFEAF3F7',
        fg: 'FF183153',
      },
    ];

    for (const s of summaryDefs) {
      const row = ws.getRow(s.rowNum);
      row.height = 24;
      const lblCell = row.getCell(1);
      lblCell.value = s.label;
      lblCell.font = {
        name: 'Times New Roman',
        size: 12,
        bold: true,
        color: { argb: s.fg },
      };
      lblCell.alignment = {
        horizontal: 'left',
        vertical: 'middle',
      };

      const valCell = row.getCell(3);
      if (s.val !== '') {
        valCell.value = s.val;
        valCell.numFmt = '#,##0';
      }
      valCell.font = {
        name: 'Times New Roman',
        size: 12,
        bold: true,
        color: { argb: s.fg },
      };
      valCell.alignment = {
        horizontal: 'right',
        vertical: 'middle',
      };

      for (let c = 1; c <= 3; c++) {
        row.getCell(c).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: s.bg },
        };
      }

      if (s.rowNum === 13) {
        for (let c = 1; c <= 13; c++) {
          row.getCell(c).border = {
            bottom: borderThin,
            left: c === 1 ? borderOuter : undefined,
            right: c === 13 ? borderOuter : undefined,
          };
        }
      } else {
        row.getCell(1).border = { left: borderOuter };
        row.getCell(13).border = { right: borderOuter };
      }
    }

    ws.mergeCells('D9:F9');
    ws.mergeCells('G9:J9');
    const r9 = ws.getRow(9);
    [4, 5, 6].forEach((c) => {
      const cell = r9.getCell(c);
      if (c === 4) cell.value = 'COUNTRY';
      cell.font = {
        name: 'Aptos',
        size: 11,
        bold: true,
        color: { argb: 'FF24364B' },
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF1F5F9' },
      };
      cell.alignment = { horizontal: 'left', vertical: 'middle' };
    });

    [7, 8, 9, 10].forEach((c) => {
      const cell = r9.getCell(c);
      if (c === 7) cell.value = item.country || '';
      cell.font = {
        name: 'Aptos',
        size: 12,
        bold: true,
        color: { argb: 'FF14263D' },
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF8FAFC' },
      };
      cell.alignment = { horizontal: 'left', vertical: 'middle' };
    });

    ws.mergeCells('D11:K11');
    const chkCell = ws.getRow(11).getCell(4);
    chkCell.value = 'CHECKED BY: ______________________';
    chkCell.font = {
      name: 'Times New Roman',
      size: 12,
      bold: false,
      color: { argb: 'FF0F172A' },
    };
    chkCell.alignment = { vertical: 'middle' };

    ws.mergeCells('A14:M14');
    const secCell = ws.getCell('A14');
    secCell.value = 'CARTON BREAKDOWN';
    secCell.font = {
      name: 'Aptos',
      size: 12,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    secCell.alignment = { horizontal: 'center', vertical: 'middle' };
    secCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF14263D' },
    };
    secCell.border = {
      top: borderThin,
      bottom: borderThin,
      left: borderOuter,
      right: borderOuter,
    };
    ws.getRow(14).height = 34;

    const r15 = ws.getRow(15);
    r15.height = 52;
    const headLabels: Record<number, string> = {
      1: 'CARTON NO.',
      2: 'SIZE',
      3: 'QTY (PRS)',
    };
    for (let c = 1; c <= 13; c++) {
      const cell = r15.getCell(c);
      if (headLabels[c]) {
        cell.value = headLabels[c];
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      } else {
        cell.alignment = { vertical: 'middle' };
      }
      cell.font = {
        name: 'Aptos',
        size: 13,
        bold: true,
        color: { argb: c <= 3 ? 'FFFFFFFF' : 'FF24364B' },
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: c <= 3 ? 'FF087E8B' : 'FFFFFFFF' },
      };
      cell.border = {
        top: borderThin,
        bottom: borderThin,
        left: c === 1 ? borderOuter : borderThin,
        right: c === 13 ? borderOuter : borderThin,
      };
    }

    sortedCartonNos.forEach((cNo, idx) => {
      const entries = Array.from(byCarton.get(cNo)!.entries()).sort(([a], [b]) =>
        compareSizes(a, b)
      );
      const qtySum = entries.reduce((s, [, q]) => s + q, 0);
      const isMix = entries.length > 1;
      const sizeCellValue: string | number = isMix
        ? entries.map(([sz, q]) => `${sz}(${q})`).join('\n')
        : Number.isFinite(Number(entries[0]?.[0]))
        ? Number(entries[0][0])
        : entries[0]?.[0] || '';

      const rIdx = startDataRow + idx;
      const row = ws.getRow(rIdx);
      row.height = isMix ? Math.max(38, entries.length * 22 + 10) : 38;
      row.getCell(1).value = cNo;
      row.getCell(2).value = sizeCellValue;
      row.getCell(3).value = qtySum;
      row.getCell(3).numFmt = '#,##0';

      const zebraBg = idx % 2 === 1 ? 'FFF2F4F7' : 'FFFFFFFF';
      const isLastRow = idx === sortedCartonNos.length - 1;

      for (let c = 1; c <= 13; c++) {
        const cell = row.getCell(c);
        cell.font = {
          name: 'Aptos',
          size: 13,
          bold: c === 2,
          color: { argb: 'FF24364B' },
        };
        if (c <= 3) {
          cell.alignment = {
            horizontal: 'center',
            vertical: 'middle',
            ...(c === 2 && isMix ? { wrapText: true } : {}),
          };
        } else {
          cell.alignment = { vertical: 'middle' };
        }
        const cellBg = c === 2 ? 'FFDCEEF1' : zebraBg;
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: cellBg },
        };
        cell.border = {
          top: borderThin,
          bottom: isLastRow ? borderOuter : borderThin,
          left: c === 1 ? borderOuter : borderThin,
          right: c === 13 ? borderOuter : borderThin,
        };
      }
    });
  }

  return await wb.xlsx.writeBuffer();
}

export async function generateSelectedPOListWorkbook(
  rows: {
    wsvPo: string;
    factoryPo: string;
    buyerItem: string;
    country?: string;
    colorWay: string;
    totalCtns: number;
    totalPairs: number;
    packingPlanNo: string;
  }[]
): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'WSV Packing Workspace';
  wb.created = new Date();

  const ws = wb.addWorksheet('PO LIST', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  ws.columns = [
    { key: 'wsvPo', width: 18 },
    { key: 'factoryPo', width: 18 },
    { key: 'buyerItem', width: 18 },
    { key: 'country', width: 18 },
    { key: 'colorWay', width: 28 },
    { key: 'totalCtns', width: 12 },
    { key: 'totalPairs', width: 14 },
    { key: 'packingPlanNo', width: 22 },
  ];

  const headers = [
    'WSV PO',
    'ON PO',
    'BUYER ITEM',
    'COUNTRY',
    'COLOR WAY',
    'CTNS',
    'PAIRS',
    'PACKING PLAN NO',
  ];

  const borderThin: Partial<ExcelJS.Border> = {
    style: 'thin',
    color: { argb: 'FFCBD5E1' },
  };
  const headerBorder: Partial<ExcelJS.Border> = {
    style: 'thin',
    color: { argb: 'FF0F172A' },
  };

  const headerRow = ws.getRow(1);
  headerRow.height = 28;
  headers.forEach((label, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = label;
    cell.font = {
      name: 'Aptos',
      size: 11,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF14263D' },
    };
    cell.alignment = {
      horizontal: 'center',
      vertical: 'middle',
    };
    cell.border = {
      top: headerBorder,
      bottom: headerBorder,
      left: headerBorder,
      right: headerBorder,
    };
  });

  rows.forEach((item, idx) => {
    const r = ws.getRow(idx + 2);
    r.height = 24;

    const ctns = Number(item.totalCtns || 0);
    const pairs = Number(item.totalPairs || 0);

    r.getCell(1).value = item.wsvPo || '';
    r.getCell(2).value = item.factoryPo || '';
    r.getCell(3).value = item.buyerItem || '';
    r.getCell(4).value = item.country || '';
    r.getCell(5).value = item.colorWay || '';
    r.getCell(6).value = ctns > 0 ? ctns : 0;
    r.getCell(7).value = pairs > 0 ? pairs : 0;
    r.getCell(8).value = item.packingPlanNo || '';

    const rowBg = idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';

    for (let c = 1; c <= 8; c++) {
      const cell = r.getCell(c);
      cell.font = {
        name: 'Aptos',
        size: 11,
        bold: c === 1,
        color: { argb: 'FF1E293B' },
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: rowBg },
      };
      cell.border = {
        top: borderThin,
        bottom: borderThin,
        left: borderThin,
        right: borderThin,
      };

      if (c === 6 || c === 7) {
        cell.numFmt = '#,##0';
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
      } else if (c === 8) {
        cell.numFmt = '@';
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      } else if (c === 5) {
        cell.alignment = {
          horizontal: 'left',
          vertical: 'middle',
          wrapText: true,
        };
      } else {
        cell.alignment = { horizontal: 'left', vertical: 'middle' };
      }
    }
  });

  return await wb.xlsx.writeBuffer();
}