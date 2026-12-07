import ExcelJS from 'exceljs';
import {
  MasterPORecord,
  PPCartonRow,
  PPDatabaseRow,
  PPWorkspaceState,
  STANDARD_SIZES,
} from '@/types/pp';

type SheetMatrix = (string | number | boolean | null | undefined)[][];

interface HeaderDetection {
  headerRowIdx: number;
  colWsvPo: number;
  colFactoryPo: number;
  colBuyerItem: number;
  colColorWay: number;
  colCtns: number;
  colPairs: number;
}

const normPoKey = (wsvPo: string, factoryPo: string) =>
  `${String(wsvPo || '').trim().toUpperCase()}__${String(factoryPo || '').trim().toUpperCase()}`;

function normalizeText(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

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

function normalizeSizeLabel(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number' && Number.isFinite(val)) {
    return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(2)));
  }
  const raw = normalizeText(val)
    .replace(/^(size|sz|no\.?)\s*[:\-]?\s*/i, '')
    .trim();
  if (!raw) return '';
  const num = Number(raw);
  if (Number.isFinite(num) && num > 0 && num <= 25) {
    return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(2)));
  }
  return raw;
}

function compareSizes(a: string, b: string): number {
  const ia = STANDARD_SIZES.indexOf(a);
  const ib = STANDARD_SIZES.indexOf(b);
  if (ia >= 0 && ib >= 0) return ia - ib;
  if (ia >= 0) return -1;
  if (ib >= 0) return 1;
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  return a.localeCompare(b);
}

function unwrapCellValue(val: ExcelJS.CellValue): string | number | boolean | null {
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

function worksheetToMatrix(ws: ExcelJS.Worksheet): SheetMatrix {
  const matrix: SheetMatrix = [];
  ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    const rowArr: (string | number | boolean | null)[] = [];
    const maxCol = Math.max(row.cellCount, 40);
    for (let c = 1; c <= maxCol; c++) {
      rowArr.push(unwrapCellValue(row.getCell(c).value));
    }
    matrix[rowNumber - 1] = rowArr;
  });
  for (let i = 0; i < matrix.length; i++) {
    if (!matrix[i]) matrix[i] = [];
  }
  return matrix;
}

function extractPoFromFileName(fileName: string): {
  wsvPo: string;
  factoryPo: string;
  ctnsFromName: number;
} {
  const wsvMatch = fileName.match(/(WSV[A-Z0-9_-]+)/i);
  const poMatch = fileName.match(/(PO[A-Z0-9_-]+)/i);
  const ctnMatch = fileName.match(/(\d+)\s*ctns?/i);
  return {
    wsvPo: wsvMatch ? wsvMatch[1].toUpperCase() : '',
    factoryPo: poMatch ? poMatch[1].toUpperCase() : '',
    ctnsFromName: ctnMatch ? Number(ctnMatch[1]) : 0,
  };
}

function extractPoFromSheetMetadata(matrix: SheetMatrix): {
  wsvPo: string;
  factoryPo: string;
  buyerItem: string;
  colorWay: string;
} {
  let wsvPo = '';
  let factoryPo = '';
  let buyerItem = '';
  let colorWay = '';

  const limit = Math.min(matrix.length, 25);
  for (let r = 0; r < limit; r++) {
    const row = matrix[r] || [];
    for (let c = 0; c < row.length; c++) {
      const cellStr = normalizeText(row[c]);
      if (!cellStr) continue;
      const h = normalizeHeader(cellStr);
      const nextVal = normalizeText(row[c + 1]);

      if (!wsvPo && (h === 'wsvpo' || h.includes('wsvpo') || h === 'factorypo')) {
        if (nextVal && normalizeHeader(nextVal) !== 'wsvpo') wsvPo = nextVal;
      }
      if (
        !factoryPo &&
        (h === 'onpo' ||
          h === 'customerpo' ||
          h === 'buyerpo' ||
          h === 'pono' ||
          h.includes('onpo'))
      ) {
        if (nextVal && normalizeHeader(nextVal) !== 'onpo') factoryPo = nextVal;
      }
      if (
        !buyerItem &&
        (h === 'buyeritem' || h === 'item' || h === 'style' || h === 'sku')
      ) {
        if (nextVal) buyerItem = nextVal;
      }
      if (
        !colorWay &&
        (h === 'colorway' || h === 'color' || h === 'colour')
      ) {
        if (nextVal) colorWay = nextVal;
      }

      if (!wsvPo) {
        const mWsv = cellStr.match(/\b(WSV[A-Z0-9_-]{4,})\b/i);
        if (mWsv) wsvPo = mWsv[1].toUpperCase();
      }
      if (!factoryPo) {
        const mPo = cellStr.match(/\b(PO[0-9]{5,}[A-Z0-9_-]*)\b/i);
        if (mPo) factoryPo = mPo[1].toUpperCase();
      }
    }
  }

  return { wsvPo, factoryPo, buyerItem, colorWay };
}

function detectHeaderRow(
  matrix: SheetMatrix,
  maxScanRows = 50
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
    let colCtns = -1;
    let colPairs = -1;

    for (let c = 0; c < row.length; c++) {
      const h =
        normalizeHeader(row[c]) ||
        (row[c] ? '' : normalizeHeader(nextRow[c]));
      if (!h) continue;

      if (
        colWsvPo < 0 &&
        (h === 'wsvpo' ||
          h === 'wsvpono' ||
          h === 'wsvorder' ||
          h === 'factorypo' ||
          h === 'so' ||
          h === 'sono' ||
          h.includes('wsvpo'))
      ) {
        colWsvPo = c;
      } else if (
        colFactoryPo < 0 &&
        (h === 'onpo' ||
          h === 'onpono' ||
          h === 'customerpo' ||
          h === 'buyerpo' ||
          h === 'pono' ||
          h === 'po' ||
          h.includes('onpo') ||
          h.includes('customerpo') ||
          h.includes('buyerpo'))
      ) {
        colFactoryPo = c;
      } else if (
        colBuyerItem < 0 &&
        (h === 'buyeritem' ||
          h === 'item' ||
          h === 'style' ||
          h === 'styleno' ||
          h === 'sku' ||
          h === 'article' ||
          h.includes('buyeritem') ||
          h.includes('styleno'))
      ) {
        colBuyerItem = c;
      } else if (
        colColorWay < 0 &&
        (h === 'colorway' ||
          h === 'color' ||
          h === 'colour' ||
          h === 'colourway' ||
          h.includes('colorway') ||
          h.includes('color'))
      ) {
        colColorWay = c;
      } else if (
        colCtns < 0 &&
        (h === 'ctns' ||
          h === 'ctn' ||
          h === 'cartons' ||
          h === 'totalctns' ||
          h === 'totalcartons' ||
          h === 'box' ||
          h === 'boxes' ||
          h.includes('ctn') ||
          h.includes('carton'))
      ) {
        colCtns = c;
      } else if (
        colPairs < 0 &&
        (h === 'pairs' ||
          h === 'pair' ||
          h === 'prs' ||
          h === 'pr' ||
          h === 'qty' ||
          h === 'quantity' ||
          h === 'totalpairs' ||
          h === 'totalprs' ||
          h === 'totalqty' ||
          h === 'orderqty' ||
          h === 'ttlpairs' ||
          h === 'ttlprs' ||
          h.includes('pair') ||
          h.includes('prs') ||
          h.includes('qty'))
      ) {
        colPairs = c;
      }
    }

    let score = 0;
    if (colWsvPo >= 0) score += 3;
    if (colFactoryPo >= 0) score += 3;
    if (colBuyerItem >= 0) score += 1;
    if (colColorWay >= 0) score += 1;
    if (colCtns >= 0) score += 2;
    if (colPairs >= 0) score += 3;

    if (score > bestScore && (colWsvPo >= 0 || colFactoryPo >= 0)) {
      bestScore = score;
      best = {
        headerRowIdx: r,
        colWsvPo,
        colFactoryPo,
        colBuyerItem,
        colColorWay,
        colCtns,
        colPairs,
      };
    }
  }

  return bestScore >= 3 ? best : null;
}

function isSummaryOrEmptyRow(textValues: string[]): boolean {
  const joined = textValues.join(' ').toLowerCase();
  if (!joined.trim()) return true;
  if (
    /^(total|grand total|sub total|subtotal|tổng|tổng cộng)\b/.test(
      joined.trim()
    )
  ) {
    return true;
  }
  return false;
}

/**
 * Đọc file Master Plan Excel (.xlsx)
 */
export async function parseMasterPlanBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  lang: 'vi' | 'en' = 'vi'
): Promise<MasterPORecord[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  const recordMap = new Map<string, MasterPORecord>();

  for (const ws of wb.worksheets) {
    if (ws.state === 'hidden' || ws.state === 'veryHidden') continue;
    const matrix = worksheetToMatrix(ws);
    const header = detectHeaderRow(matrix, 50);
    if (!header) continue;

    for (let r = header.headerRowIdx + 1; r < matrix.length; r++) {
      const row = matrix[r] || [];
      const wsvPo =
        header.colWsvPo >= 0 ? normalizeText(row[header.colWsvPo]) : '';
      const factoryPo =
        header.colFactoryPo >= 0
          ? normalizeText(row[header.colFactoryPo])
          : '';
      const buyerItem =
        header.colBuyerItem >= 0
          ? normalizeText(row[header.colBuyerItem])
          : '';
      const colorWay =
        header.colColorWay >= 0
          ? normalizeText(row[header.colColorWay])
          : '';
      const totalCtns =
        header.colCtns >= 0 ? Math.round(parseNumeric(row[header.colCtns])) : 0;
      const totalPairs =
        header.colPairs >= 0
          ? Math.round(parseNumeric(row[header.colPairs]))
          : 0;

      if (isSummaryOrEmptyRow([wsvPo, factoryPo, buyerItem, colorWay])) {
        continue;
      }
      if (!wsvPo && !factoryPo) continue;
      if (
        normalizeHeader(wsvPo) === 'wsvpo' ||
        normalizeHeader(factoryPo) === 'onpo'
      ) {
        continue;
      }

      const key = normPoKey(wsvPo, factoryPo);
      const existing = recordMap.get(key);
      if (existing) {
        existing.totalCtns += totalCtns;
        existing.totalPairs += totalPairs;
        if (!existing.buyerItem && buyerItem) existing.buyerItem = buyerItem;
        if (!existing.colorWay && colorWay) existing.colorWay = colorWay;
      } else {
        recordMap.set(key, {
          wsvPo,
          factoryPo,
          buyerItem,
          colorWay,
          totalCtns,
          totalPairs,
          sourceFile: fileName,
        });
      }
    }
  }

  const results = Array.from(recordMap.values());
  if (!results.length) {
    throw new Error(
      lang === 'vi'
        ? `Không tìm thấy bảng PO hợp lệ trong file "${fileName}".`
        : `No valid PO table found in "${fileName}".`
    );
  }
  return results;
}

/**
 * Tìm vị trí cột Size trên dòng header (hỗ trợ bảng ngang 14 cột Size hoặc nhiều hơn)
 */
function detectSizeColumns(row: SheetMatrix[number]): Map<number, string> {
  const sizeCols = new Map<number, string>();
  for (let c = 0; c < row.length; c++) {
    const raw = normalizeText(row[c]);
    if (!raw) continue;
    const cleaned = normalizeSizeLabel(raw);
    if (
      STANDARD_SIZES.includes(cleaned) ||
      (/^(sz|size)\s*\d+(\.5)?$/i.test(raw) && cleaned !== '')
    ) {
      sizeCols.set(c, cleaned);
    }
  }
  return sizeCols;
}

/**
 * Parse chi tiết từng thùng từ sheet General hoặc sheet chi tiết thùng
 */
function parseCartonDetailSheet(
  matrix: SheetMatrix,
  defaultWsvPo: string,
  defaultFactoryPo: string
): Map<string, PPCartonRow[]> {
  const result = new Map<string, PPCartonRow[]>();

  let headerIdx = -1;
  let colWsvPo = -1;
  let colFactoryPo = -1;
  let colCartonFrom = -1;
  let colCartonTo = -1;
  let colSingleSize = -1;
  let colQty = -1;
  let sizeColumns = new Map<number, string>();

  const scanLimit = Math.min(matrix.length, 50);
  for (let r = 0; r < scanLimit; r++) {
    const row = matrix[r] || [];
    let cWsv = -1;
    let cFac = -1;
    let cFrom = -1;
    let cTo = -1;
    let cSize = -1;
    let cQty = -1;

    for (let c = 0; c < row.length; c++) {
      const h = normalizeHeader(row[c]);
      if (!h) continue;
      if (cWsv < 0 && (h === 'wsvpo' || h.includes('wsvpo'))) cWsv = c;
      else if (
        cFac < 0 &&
        (h === 'onpo' ||
          h === 'customerpo' ||
          h === 'buyerpo' ||
          h === 'pono' ||
          h.includes('onpo'))
      ) {
        cFac = c;
      } else if (
        cFrom < 0 &&
        (h === 'ctnno' ||
          h === 'cartonno' ||
          h === 'ctn' ||
          h === 'carton' ||
          h === 'from' ||
          h === 'start' ||
          h === 'ctnfrom' ||
          h === 'cartonfrom' ||
          h === 'no' ||
          h.includes('ctnno') ||
          h.includes('cartonno'))
      ) {
        cFrom = c;
      } else if (
        cTo < 0 &&
        (h === 'to' || h === 'end' || h === 'ctnto' || h === 'cartonto')
      ) {
        cTo = c;
      } else if (
        cSize < 0 &&
        (h === 'size' || h === 'sz' || h.includes('size'))
      ) {
        cSize = c;
      } else if (
        cQty < 0 &&
        (h === 'qty' ||
          h === 'pairs' ||
          h === 'pair' ||
          h === 'prs' ||
          h === 'total' ||
          h === 'totalpairs' ||
          h === 'qtyctn' ||
          h.includes('qty') ||
          h.includes('pair') ||
          h.includes('prs'))
      ) {
        cQty = c;
      }
    }

    const detectedSizes = detectSizeColumns(row);
    if (
      (cFrom >= 0 && (detectedSizes.size >= 1 || cSize >= 0 || cQty >= 0)) ||
      (detectedSizes.size >= 2 && (cFrom >= 0 || cQty >= 0))
    ) {
      headerIdx = r;
      colWsvPo = cWsv;
      colFactoryPo = cFac;
      colCartonFrom = cFrom >= 0 ? cFrom : 0;
      colCartonTo = cTo;
      colSingleSize = cSize;
      colQty = cQty;
      sizeColumns = detectedSizes;
      break;
    }
  }

  if (headerIdx < 0) return result;

  let lastWsvPo = defaultWsvPo;
  let lastFactoryPo = defaultFactoryPo;
  let sequentialCtn = 0;

  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const row = matrix[r] || [];
    const rowWsv = colWsvPo >= 0 ? normalizeText(row[colWsvPo]) : '';
    const rowFac = colFactoryPo >= 0 ? normalizeText(row[colFactoryPo]) : '';
    if (rowWsv) lastWsvPo = rowWsv;
    if (rowFac) lastFactoryPo = rowFac;

    const rawFrom = normalizeText(row[colCartonFrom]);
    if (/^(total|grand|sub|tổng)/i.test(rawFrom)) continue;

    let startCtn = 0;
    let endCtn = 0;
    const rangeMatch = rawFrom.match(/^(\d+)\s*[-~]\s*(\d+)$/);
    if (rangeMatch) {
      startCtn = Number(rangeMatch[1]);
      endCtn = Number(rangeMatch[2]);
    } else if (parseNumeric(rawFrom) > 0) {
      startCtn = Math.round(parseNumeric(rawFrom));
      endCtn =
        colCartonTo >= 0 && parseNumeric(row[colCartonTo]) > 0
          ? Math.round(parseNumeric(row[colCartonTo]))
          : startCtn;
    }

    const wsvPo = lastWsvPo || defaultWsvPo;
    const factoryPo = lastFactoryPo || defaultFactoryPo;
    const poKey = normPoKey(wsvPo, factoryPo);
    if (poKey === '__') continue;

    if (!result.has(poKey)) result.set(poKey, []);
    const targetList = result.get(poKey)!;

    if (sizeColumns.size >= 1) {
      const activeSizes: { size: string; qtyPerCtn: number }[] = [];
      for (const [colIdx, szLabel] of sizeColumns.entries()) {
        const val = Math.round(parseNumeric(row[colIdx]));
        if (val > 0) {
          activeSizes.push({ size: szLabel, qtyPerCtn: val });
        }
      }
      if (!activeSizes.length) continue;

      if (startCtn <= 0) {
        sequentialCtn += 1;
        startCtn = sequentialCtn;
        endCtn = sequentialCtn;
      } else if (endCtn < startCtn || endCtn - startCtn > 5000) {
        continue;
      }

      const isMix = activeSizes.length > 1;
      for (let cNo = startCtn; cNo <= endCtn; cNo++) {
        for (const item of activeSizes) {
          targetList.push({
            wsvPo,
            factoryPo,
            cartonNo: cNo,
            size: item.size,
            qty: item.qtyPerCtn,
            isMix,
          });
        }
      }
    } else if (colSingleSize >= 0 && colQty >= 0) {
      const szLabel = normalizeSizeLabel(row[colSingleSize]);
      const qtyVal = Math.round(parseNumeric(row[colQty]));
      if (!szLabel || qtyVal <= 0) continue;

      if (startCtn <= 0) {
        sequentialCtn += 1;
        startCtn = sequentialCtn;
        endCtn = sequentialCtn;
      } else if (endCtn < startCtn || endCtn - startCtn > 5000) {
        continue;
      }

      const ctnSpan = endCtn - startCtn + 1;
      const qtyPerCtn =
        ctnSpan > 1 && qtyVal % ctnSpan === 0 ? qtyVal / ctnSpan : qtyVal;

      for (let cNo = startCtn; cNo <= endCtn; cNo++) {
        targetList.push({
          wsvPo,
          factoryPo,
          cartonNo: cNo,
          size: szLabel,
          qty: qtyPerCtn,
          isMix: false,
        });
      }
    }
  }

  for (const rows of result.values()) {
    const sizesPerCarton = new Map<number, Set<string>>();
    for (const item of rows) {
      if (!sizesPerCarton.has(item.cartonNo)) {
        sizesPerCarton.set(item.cartonNo, new Set());
      }
      sizesPerCarton.get(item.cartonNo)!.add(item.size);
    }
    for (const item of rows) {
      item.isMix = (sizesPerCarton.get(item.cartonNo)?.size || 0) > 1;
    }
  }

  return result;
}

/**
 * Tạo danh sách thùng từ phân bổ size tổng hợp nếu file PP không có bảng carton chi tiết
 */
function synthesizeCartonsFromSizeQty(
  wsvPo: string,
  factoryPo: string,
  totalCtns: number,
  sizeQty: Record<string, number>
): PPCartonRow[] {
  const entries = Object.entries(sizeQty)
    .filter(([, q]) => q > 0)
    .sort(([a], [b]) => compareSizes(a, b));

  if (!entries.length) return [];

  const totalPairs = entries.reduce((s, [, q]) => s + q, 0);
  const rows: PPCartonRow[] = [];

  if (totalCtns <= 0 || totalCtns === 1) {
    const isMix = entries.length > 1;
    for (const [sz, qty] of entries) {
      rows.push({
        wsvPo,
        factoryPo,
        cartonNo: 1,
        size: sz,
        qty,
        isMix,
      });
    }
    return rows;
  }

  const avgPairsPerCtn = totalPairs / totalCtns;
  if (avgPairsPerCtn >= 1) {
    let currentCtn = 1;
    for (const [sz, qty] of entries) {
      let remaining = qty;
      const estimatedCtns = Math.max(
        1,
        Math.round((qty / totalPairs) * totalCtns)
      );
      const perCtn = Math.max(1, Math.floor(qty / estimatedCtns));
      while (remaining > 0 && currentCtn <= totalCtns) {
        const take =
          currentCtn === totalCtns ? remaining : Math.min(remaining, perCtn);
        rows.push({
          wsvPo,
          factoryPo,
          cartonNo: currentCtn,
          size: sz,
          qty: take,
          isMix: false,
        });
        remaining -= take;
        currentCtn++;
      }
      if (remaining > 0) {
        rows.push({
          wsvPo,
          factoryPo,
          cartonNo: Math.max(1, currentCtn - 1),
          size: sz,
          qty: remaining,
          isMix: true,
        });
      }
    }
  }

  return rows;
}

/**
 * Đọc một file PP Excel (.xlsx) và trả về dữ liệu Database + Carton chi tiết theo từng PO
 */
export async function parseSinglePPBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  lang: 'vi' | 'en' = 'vi'
): Promise<{
  databaseRows: PPDatabaseRow[];
  cartonRowsByPo: Record<string, PPCartonRow[]>;
}> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  const nowIso = new Date().toISOString();
  const filePo = extractPoFromFileName(fileName);

  const poAggMap = new Map<
    string,
    {
      wsvPo: string;
      factoryPo: string;
      buyerItem: string;
      colorWay: string;
      totalCtns: number;
      totalPairs: number;
      sizeQty: Record<string, number>;
    }
  >();

  let generalCartonMap = new Map<string, PPCartonRow[]>();
  const sheetCartonMap = new Map<string, PPCartonRow[]>();

  let metaWsv = filePo.wsvPo;
  let metaFactory = filePo.factoryPo;
  let metaItem = '';
  let metaColor = '';

  for (const ws of wb.worksheets) {
    if (ws.state === 'hidden' || ws.state === 'veryHidden') continue;
    const matrix = worksheetToMatrix(ws);
    const sheetMeta = extractPoFromSheetMetadata(matrix);
    if (!metaWsv && sheetMeta.wsvPo) metaWsv = sheetMeta.wsvPo;
    if (!metaFactory && sheetMeta.factoryPo) metaFactory = sheetMeta.factoryPo;
    if (!metaItem && sheetMeta.buyerItem) metaItem = sheetMeta.buyerItem;
    if (!metaColor && sheetMeta.colorWay) metaColor = sheetMeta.colorWay;

    const header = detectHeaderRow(matrix, 50);
    if (!header) continue;

    const headerRow = matrix[header.headerRowIdx] || [];
    const sizeCols = detectSizeColumns(headerRow);

    for (let r = header.headerRowIdx + 1; r < matrix.length; r++) {
      const row = matrix[r] || [];
      const wsvPo =
        (header.colWsvPo >= 0 ? normalizeText(row[header.colWsvPo]) : '') ||
        metaWsv;
      const factoryPo =
        (header.colFactoryPo >= 0
          ? normalizeText(row[header.colFactoryPo])
          : '') || metaFactory;
      const buyerItem =
        (header.colBuyerItem >= 0
          ? normalizeText(row[header.colBuyerItem])
          : '') || metaItem;
      const colorWay =
        (header.colColorWay >= 0
          ? normalizeText(row[header.colColorWay])
          : '') || metaColor;

      if (isSummaryOrEmptyRow([wsvPo, factoryPo, buyerItem, colorWay])) {
        continue;
      }
      if (!wsvPo && !factoryPo) continue;
      if (
        normalizeHeader(wsvPo) === 'wsvpo' ||
        normalizeHeader(factoryPo) === 'onpo'
      ) {
        continue;
      }

      const rowSizeQty: Record<string, number> = {};
      let sizeSum = 0;
      for (const [colIdx, szLabel] of sizeCols.entries()) {
        const q = Math.round(parseNumeric(row[colIdx]));
        if (q > 0) {
          rowSizeQty[szLabel] = (rowSizeQty[szLabel] || 0) + q;
          sizeSum += q;
        }
      }

      const totalCtns =
        header.colCtns >= 0 ? Math.round(parseNumeric(row[header.colCtns])) : 0;
      let totalPairs =
        header.colPairs >= 0
          ? Math.round(parseNumeric(row[header.colPairs]))
          : 0;
      if (totalPairs <= 0 && sizeSum > 0) totalPairs = sizeSum;

      const key = normPoKey(wsvPo, factoryPo);
      const existing = poAggMap.get(key);
      if (existing) {
        existing.totalCtns += totalCtns;
        existing.totalPairs += totalPairs;
        if (!existing.buyerItem && buyerItem) existing.buyerItem = buyerItem;
        if (!existing.colorWay && colorWay) existing.colorWay = colorWay;
        for (const [sz, q] of Object.entries(rowSizeQty)) {
          existing.sizeQty[sz] = (existing.sizeQty[sz] || 0) + q;
        }
      } else {
        poAggMap.set(key, {
          wsvPo,
          factoryPo,
          buyerItem,
          colorWay,
          totalCtns,
          totalPairs,
          sizeQty: rowSizeQty,
        });
      }
    }
  }

  const firstPoEntry = Array.from(poAggMap.values())[0];
  const fallbackWsv = firstPoEntry?.wsvPo || metaWsv || '';
  const fallbackFactory = firstPoEntry?.factoryPo || metaFactory || '';

  for (const ws of wb.worksheets) {
    if (ws.state === 'hidden' || ws.state === 'veryHidden') continue;
    const matrix = worksheetToMatrix(ws);
    const parsedMap = parseCartonDetailSheet(
      matrix,
      fallbackWsv,
      fallbackFactory
    );
    if (parsedMap.size === 0) continue;

    if (ws.name.trim().toLowerCase() === 'general') {
      generalCartonMap = parsedMap;
    } else {
      for (const [k, rows] of parsedMap.entries()) {
        const cur = sheetCartonMap.get(k) || [];
        cur.push(...rows);
        sheetCartonMap.set(k, cur);
      }
    }
  }

  const activeCartonSource =
    generalCartonMap.size > 0 ? generalCartonMap : sheetCartonMap;

  if (poAggMap.size === 0 && activeCartonSource.size > 0) {
    for (const [key, cartons] of activeCartonSource.entries()) {
      if (!cartons.length) continue;
      const sample = cartons[0];
      const uniqueCtns = new Set(cartons.map((c) => c.cartonNo)).size;
      const sumPairs = cartons.reduce((s, c) => s + c.qty, 0);
      const sizeQty: Record<string, number> = {};
      for (const c of cartons) {
        sizeQty[c.size] = (sizeQty[c.size] || 0) + c.qty;
      }
      poAggMap.set(key, {
        wsvPo: sample.wsvPo || fallbackWsv,
        factoryPo: sample.factoryPo || fallbackFactory,
        buyerItem: metaItem,
        colorWay: metaColor,
        totalCtns:
          filePo.ctnsFromName > 0 ? filePo.ctnsFromName : uniqueCtns,
        totalPairs: sumPairs,
        sizeQty,
      });
    }
  }

  if (poAggMap.size === 0) {
    throw new Error(
      lang === 'vi'
        ? `Không đọc được dữ liệu PO hoặc chi tiết thùng từ file "${fileName}".`
        : `Could not extract PO or carton data from "${fileName}".`
    );
  }

  const databaseRows: PPDatabaseRow[] = [];
  const cartonRowsByPo: Record<string, PPCartonRow[]> = {};

  for (const [key, info] of poAggMap.entries()) {
    let cartons =
      generalCartonMap.get(key) ||
      sheetCartonMap.get(key) ||
      [];

    if (
      cartons.length === 0 &&
      poAggMap.size === 1 &&
      activeCartonSource.size === 1
    ) {
      const onlyRows = Array.from(activeCartonSource.values())[0] || [];
      cartons = onlyRows.map((c) => ({
        ...c,
        wsvPo: info.wsvPo,
        factoryPo: info.factoryPo,
      }));
    }

    const effectiveDeclaredCtns =
      info.totalCtns > 0 ? info.totalCtns : filePo.ctnsFromName;

    if (cartons.length === 0 && Object.keys(info.sizeQty).length > 0) {
      cartons = synthesizeCartonsFromSizeQty(
        info.wsvPo,
        info.factoryPo,
        effectiveDeclaredCtns,
        info.sizeQty
      );
    }

    const cartonNumbers = Array.from(
      new Set(cartons.map((c) => c.cartonNo))
    ).sort((a, b) => a - b);

    let sequenceValid = true;
    let emptyCount = 0;
    if (cartonNumbers.length > 0) {
      const minCtn = cartonNumbers[0];
      const maxCtn = cartonNumbers[cartonNumbers.length - 1];
      if (minCtn !== 1) sequenceValid = false;
      emptyCount = Math.max(0, maxCtn - cartonNumbers.length);
      if (emptyCount > 0) sequenceValid = false;
    }

    const cartonPairsSum = cartons.reduce((s, c) => s + c.qty, 0);
    const effectiveTotalCtns =
      cartonNumbers.length > 0 ? cartonNumbers.length : effectiveDeclaredCtns;
    const effectiveTotalPairs =
      cartonPairsSum > 0 ? cartonPairsSum : info.totalPairs;

    if (
      info.totalPairs > 0 &&
      cartonPairsSum > 0 &&
      info.totalPairs !== cartonPairsSum
    ) {
      sequenceValid = false;
    }

    const mergedSizeQty: Record<string, number> = { ...info.sizeQty };
    if (Object.keys(mergedSizeQty).length === 0 && cartons.length > 0) {
      for (const c of cartons) {
        mergedSizeQty[c.size] = (mergedSizeQty[c.size] || 0) + c.qty;
      }
    }

    databaseRows.push({
      id: `${key}__${fileName}`,
      wsvPo: info.wsvPo,
      factoryPo: info.factoryPo,
      buyerItem: info.buyerItem,
      colorWay: info.colorWay,
      totalCtns: effectiveTotalCtns,
      totalPairs: effectiveTotalPairs,
      emptyCount,
      sequenceValid,
      sizeQty: mergedSizeQty,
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

/**
 * Hợp nhất dữ liệu mới import vào state hiện tại của PPWorkspace
 */
export function mergePPWorkspace(
  current: PPWorkspaceState,
  incoming: Partial<PPWorkspaceState>
): PPWorkspaceState {
  const masterMap = new Map<string, MasterPORecord>();
  for (const m of current.masterRecords || []) {
    masterMap.set(normPoKey(m.wsvPo, m.factoryPo), m);
  }
  for (const m of incoming.masterRecords || []) {
    masterMap.set(normPoKey(m.wsvPo, m.factoryPo), m);
  }

  const activeMasterMap = new Map<string, MasterPORecord>();
  for (const m of current.activeMasterRecords || []) {
    activeMasterMap.set(normPoKey(m.wsvPo, m.factoryPo), m);
  }
  for (const m of incoming.activeMasterRecords || []) {
    activeMasterMap.set(normPoKey(m.wsvPo, m.factoryPo), m);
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
    nextCartons[normPoKey(w, f)] = rows;
  }

  return {
    masterRecords: Array.from(masterMap.values()),
    activeMasterRecords: Array.from(activeMasterMap.values()),
    databaseRows: Array.from(dbMap.values()),
    cartonRowsByPo: nextCartons,
    selectedWsvPo: incoming.selectedWsvPo ?? current.selectedWsvPo ?? '',
    selectedFactoryPo:
      incoming.selectedFactoryPo ?? current.selectedFactoryPo ?? '',
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Xuất workbook Excel Packing List theo định dạng Phiếu in_2.xlsx
 */
export async function generatePhieuInWorkbook(
  items: {
    wsvPo: string;
    factoryPo: string;
    buyerItem: string;
    colorWay: string;
    cartons: PPCartonRow[];
  }[]
): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'WSV Packing Workspace';
  wb.created = new Date();

  const usedSheetNames = new Set<string>();

  for (const item of items) {
    const rawName = `${item.wsvPo || 'PO'}_${item.factoryPo || ''}`
      .replace(/[\\/*?:[\]]/g, '_')
      .slice(0, 28);
    let sheetName = rawName || 'PackingList';
    let suffix = 2;
    while (usedSheetNames.has(sheetName)) {
      sheetName = `${rawName.slice(0, 25)}_${suffix++}`;
    }
    usedSheetNames.add(sheetName);

    const ws = wb.addWorksheet(sheetName, {
      pageSetup: {
        paperSize: 9,
        orientation: 'portrait',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
      },
    });

    ws.columns = [
      { width: 16 },
      { width: 34 },
      { width: 18 },
      { width: 22 },
    ];

    ws.mergeCells('A1:D1');
    const titleCell = ws.getCell('A1');
    titleCell.value = 'PACKING LIST';
    titleCell.font = {
      name: 'Arial',
      size: 16,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
    titleCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF14263D' },
    };
    ws.getRow(1).height = 28;

    ws.mergeCells('A2:D2');
    const subCell = ws.getCell('A2');
    subCell.value = 'CARTON DETAIL • SHIPMENT PACKING RECORD';
    subCell.font = {
      name: 'Arial',
      size: 9,
      bold: true,
      color: { argb: 'FF7CE0EC' },
    };
    subCell.alignment = { horizontal: 'center', vertical: 'middle' };
    subCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF14263D' },
    };
    ws.getRow(2).height = 18;

    const metaRows: [string, string, string, string][] = [
      [
        'CUSTOMER PO:',
        item.factoryPo || '—',
        'FACTORY PO:',
        item.wsvPo || '—',
      ],
      [
        'COLOR:',
        item.colorWay || '—',
        'BUYER ITEM:',
        item.buyerItem || '—',
      ],
    ];

    metaRows.forEach((mr, idx) => {
      const rIdx = 4 + idx;
      const row = ws.getRow(rIdx);
      row.height = 20;
      row.values = mr;
      [1, 3].forEach((c) => {
        const cell = row.getCell(c);
        cell.font = {
          name: 'Arial',
          size: 10,
          bold: true,
          color: { argb: 'FF475569' },
        };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF1F5F9' },
        };
      });
      [2, 4].forEach((c) => {
        const cell = row.getCell(c);
        cell.font = {
          name: 'Arial',
          size: 10,
          bold: true,
          color: { argb: 'FF0F172A' },
        };
      });
    });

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
    const totalCartons = sortedCartonNos.length;
    const totalPairs = Array.from(sizeTotals.values()).reduce(
      (s, q) => s + q,
      0
    );

    const sumRow = ws.getRow(7);
    sumRow.height = 22;
    sumRow.values = [
      `TOTAL SIZE: ${sizeTotals.size}`,
      `TOTAL CARTONS: ${totalCartons}`,
      `TOTAL PAIRS: ${totalPairs}`,
      '',
    ];
    for (let c = 1; c <= 3; c++) {
      const cell = sumRow.getCell(c);
      cell.font = {
        name: 'Arial',
        size: 10,
        bold: true,
        color: { argb: 'FF143A4B' },
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFDCEEF1' },
      };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    }

    ws.mergeCells('A9:C9');
    const secHeader = ws.getCell('A9');
    secHeader.value = 'CARTON BREAKDOWN';
    secHeader.font = {
      name: 'Arial',
      size: 11,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    secHeader.alignment = { horizontal: 'center', vertical: 'middle' };
    secHeader.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF14263D' },
    };
    ws.getRow(9).height = 22;

    const tblHeadRow = ws.getRow(10);
    tblHeadRow.height = 22;
    tblHeadRow.values = ['CARTON NO.', 'SIZE', 'QTY (PRS)'];
    for (let c = 1; c <= 3; c++) {
      const cell = tblHeadRow.getCell(c);
      cell.font = {
        name: 'Arial',
        size: 10,
        bold: true,
        color: { argb: 'FFFFFFFF' },
      };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF087E8B' },
      };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    }

    sortedCartonNos.forEach((cNo, idx) => {
      const entries = Array.from(byCarton.get(cNo)!.entries()).sort(([a], [b]) =>
        compareSizes(a, b)
      );
      const qtySum = entries.reduce((s, [, q]) => s + q, 0);
      const isMix = entries.length > 1;
      const sizeText = isMix
        ? entries.map(([sz, q]) => `${sz}(${q})`).join(', ')
        : entries[0]?.[0] || '';

      const rIdx = 11 + idx;
      const row = ws.getRow(rIdx);
      row.height = 19;
      row.values = [cNo, sizeText, qtySum];

      for (let c = 1; c <= 3; c++) {
        const cell = row.getCell(c);
        cell.font = {
          name: 'Arial',
          size: 10,
          bold: c === 2 && isMix,
          color: { argb: 'FF24364B' },
        };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        if (idx % 2 === 1) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFF2F4F7' },
          };
        }
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        };
      }
    });
  }

  return await wb.xlsx.writeBuffer();
}