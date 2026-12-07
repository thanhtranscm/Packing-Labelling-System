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
    .replace(/^(size|sz|shoes\s*size|no\.?)\s*[:\-]?\s*/i, '')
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
  const wsvMatch = fileName.match(/(WSV\d+)/i);
  const poMatch = fileName.match(/(PO\d+)/i);
  const ctnMatch = fileName.match(/(\d+)\s*ctns?/i);
  return {
    wsvPo: wsvMatch ? wsvMatch[1].toUpperCase() : '',
    factoryPo: poMatch ? poMatch[1].toUpperCase() : '',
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

    let score = 0;
    if (colWsvPo >= 0) score += 3;
    if (colFactoryPo >= 0) score += 3;
    if (colBuyerItem >= 0) score += 1;
    if (colColorWay >= 0) score += 1;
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
    if (isIgnoredPoSheet(ws.name)) continue;

    const matrix = worksheetToMatrix(ws);
    const header = detectHeaderRow(matrix, 30);
    if (!header) continue;

    for (let r = header.headerRowIdx + 1; r < matrix.length; r++) {
      const row = matrix[r] || [];
      const wsvPo =
        header.colWsvPo >= 0 ? normalizeText(row[header.colWsvPo]) : '';
      const factoryPo =
        header.colFactoryPo >= 0
          ? normalizeText(row[header.colFactoryPo])
          : '';
      if (isInvalidPoRow(wsvPo, factoryPo)) continue;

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
 * Parse chi tiết thùng từ sheet General (hỗ trợ dải thùng First carton # / Last carton #,
 * Shoes size, Quantity (pair), và các dòng thùng mix size kế thừa số thùng).
 */
function parseGeneralCartonSheet(
  matrix: SheetMatrix,
  wsvPo: string,
  factoryPo: string
): PPCartonRow[] {
  const rowsOut: PPCartonRow[] = [];

  let headerIdx = -1;
  let colFirst = -1;
  let colLast = -1;
  let colSize = -1;
  let colQty = -1;

  for (let r = 0; r < Math.min(matrix.length, 25); r++) {
    const row = matrix[r] || [];
    let fIdx = -1;
    let lIdx = -1;
    let sIdx = -1;
    let qIdx = -1;

    for (let c = 0; c < row.length; c++) {
      const h = normalizeHeader(row[c]);
      if (!h) continue;
      if (
        fIdx < 0 &&
        (h === 'firstcarton' ||
          h === 'firstcartonno' ||
          h === 'fromctn' ||
          h === 'cartonfrom')
      ) {
        fIdx = c;
      } else if (
        lIdx < 0 &&
        (h === 'lastcarton' ||
          h === 'lastcartonno' ||
          h === 'toctn' ||
          h === 'cartonto')
      ) {
        lIdx = c;
      } else if (
        sIdx < 0 &&
        (h === 'shoessize' || h === 'size' || h === 'sz' || h.includes('size'))
      ) {
        sIdx = c;
      } else if (
        qIdx < 0 &&
        (h === 'quantitypair' ||
          h === 'quantitypairs' ||
          h === 'qtypair' ||
          h === 'qtypairs' ||
          h === 'qty' ||
          h === 'pairs' ||
          h.includes('quantity') ||
          h.includes('pair'))
      ) {
        qIdx = c;
      }
    }

    if (sIdx >= 0 && qIdx >= 0 && (fIdx >= 0 || lIdx >= 0)) {
      headerIdx = r;
      colFirst = fIdx >= 0 ? fIdx : lIdx;
      colLast = lIdx >= 0 ? lIdx : fIdx;
      colSize = sIdx;
      colQty = qIdx;
      break;
    }
  }

  if (headerIdx < 0) return rowsOut;

  let activeStart = 0;
  let activeEnd = 0;

  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const row = matrix[r] || [];
    const rawFirst = row[colFirst];
    const rawLast = row[colLast];
    const sz = normalizeSizeLabel(row[colSize]);
    const qty = Math.round(parseNumeric(row[colQty]));

    const firstNum = Math.round(parseNumeric(rawFirst));
    const lastNum = Math.round(parseNumeric(rawLast));

    if (firstNum > 0) {
      activeStart = firstNum;
      activeEnd = lastNum >= firstNum ? lastNum : firstNum;
    } else if (lastNum > 0 && activeStart === 0) {
      activeStart = lastNum;
      activeEnd = lastNum;
    }

    if (!sz || qty <= 0 || activeStart <= 0 || activeEnd < activeStart) {
      continue;
    }

    const span = activeEnd - activeStart + 1;
    const perCtnQty =
      span > 1 && qty % span === 0 ? Math.round(qty / span) : qty;

    for (let cNo = activeStart; cNo <= activeEnd; cNo++) {
      rowsOut.push({
        wsvPo,
        factoryPo,
        cartonNo: cNo,
        size: sz,
        qty: perCtnQty,
        isMix: false,
      });
    }
  }

  const sizesPerCarton = new Map<number, Set<string>>();
  for (const item of rowsOut) {
    if (!sizesPerCarton.has(item.cartonNo)) {
      sizesPerCarton.set(item.cartonNo, new Set());
    }
    sizesPerCarton.get(item.cartonNo)!.add(item.size);
  }
  for (const item of rowsOut) {
    item.isMix = (sizesPerCarton.get(item.cartonNo)?.size || 0) > 1;
  }

  return rowsOut;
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
  const fileInfo = extractPoFromFileName(fileName);
  const wsvPo = fileInfo.wsvPo;
  const factoryPo = fileInfo.factoryPo;

  if (!wsvPo && !factoryPo) {
    throw new Error(
      lang === 'vi'
        ? `Không đọc được mã WSV PO / ON PO từ tên file "${fileName}".`
        : `Could not extract WSV PO / ON PO from file name "${fileName}".`
    );
  }

  let cartons: PPCartonRow[] = [];
  for (const ws of wb.worksheets) {
    if (ws.state === 'hidden' || ws.state === 'veryHidden') continue;
    const matrix = worksheetToMatrix(ws);
    const parsed = parseGeneralCartonSheet(matrix, wsvPo, factoryPo);
    if (parsed.length > 0) {
      cartons = parsed;
      if (ws.name.trim().toLowerCase() === 'general') break;
    }
  }

  if (!cartons.length) {
    throw new Error(
      lang === 'vi'
        ? `Không đọc được dữ liệu thùng hoặc size từ file PP "${fileName}".`
        : `Could not extract PO or carton data from "${fileName}".`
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

  const totalPairs = cartons.reduce((s, c) => s + c.qty, 0);
  const totalCtns =
    cartonNumbers.length > 0 ? cartonNumbers.length : fileInfo.ctnsFromName;

  const sizeQty: Record<string, number> = {};
  for (const c of cartons) {
    sizeQty[c.size] = (sizeQty[c.size] || 0) + c.qty;
  }

  const key = normPoKey(wsvPo, factoryPo);

  const databaseRow: PPDatabaseRow = {
    id: `${key}__${fileName}`,
    wsvPo,
    factoryPo,
    buyerItem: '',
    colorWay: '',
    totalCtns,
    totalPairs,
    emptyCount,
    sequenceValid,
    sizeQty,
    sourceFile: fileName,
    importedAt: nowIso,
  };

  return {
    databaseRows: [databaseRow],
    cartonRowsByPo: {
      [key]: cartons,
    },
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