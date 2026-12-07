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

function normalizeText(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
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
  const wsvMatch = fileName.match(/(WSV[A-Z0-9]+)/i);
  const poMatch = fileName.match(/(PO[A-Z0-9]+)/i);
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

export async function parseMasterPlanBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  lang: 'vi' | 'en' = 'vi'
): Promise<MasterPORecord[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  const results: MasterPORecord[] = [];
  const seenKeys = new Set<string>();

  for (const ws of wb.worksheets) {
    if (ws.state === 'hidden' || ws.state === 'veryHidden') continue;
    if (isIgnoredPoSheet(ws.name)) continue;

    const matrix = worksheetToMatrix(ws);
    const header = detectHeaderRow(matrix, 30);
    if (!header) continue;

    for (let r = header.headerRowIdx + 1; r < matrix.length; r++) {
      const row = matrix[r] || [];
      const wsvPo =
        header.colWsvPo >= 0 ? cleanWsvPo(row[header.colWsvPo]) : '';
      const factoryPo =
        header.colFactoryPo >= 0 ? cleanOnPo(row[header.colFactoryPo]) : '';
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
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      results.push({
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

  if (!results.length) {
    throw new Error(
      lang === 'vi'
        ? `Không tìm thấy bảng PO hợp lệ trong file "${fileName}".`
        : `No valid PO table found in "${fileName}".`
    );
  }
  return results;
}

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
 * Xuất workbook Excel Packing List chuẩn viền đen tuyền 4 cạnh & lặp phần thông tin trên từ trang 2 khi in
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

  const borderOuter: Partial<ExcelJS.Border> = {
    style: 'medium',
    color: { argb: 'FF000000' },
  };
  const borderThin: Partial<ExcelJS.Border> = {
    style: 'thin',
    color: { argb: 'FF000000' },
  };
  const gridHair: Partial<ExcelJS.Border> = {
    style: 'hair',
    color: { argb: 'FFCBD5E1' },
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
        printTitleRows: '1:15',
      },
      pageMargins: {
        left: 0.4,
        right: 0.4,
        top: 0.35,
        bottom: 0.4,
        header: 0.2,
        footer: 0.2,
      },
    });

    ws.columns = [
      { width: 17.5 },
      { width: 21.5 },
      { width: 11.5 },
      { width: 3.0 },
      { width: 14.5 },
      { width: 14.5 },
      { width: 13.0 },
      { width: 13.0 },
    ];

    // 1. Title A1:H2 (viền đen tuyền #000000 trên, trái, phải)
    ws.mergeCells('A1:H2');
    const titleCell = ws.getCell('A1');
    titleCell.value = 'PACKING LIST';
    titleCell.font = {
      name: 'Aptos',
      size: 20,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
    for (let r = 1; r <= 2; r++) {
      for (let c = 1; c <= 8; c++) {
        const cell = ws.getCell(r, c);
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FF14263D' },
        };
        cell.border = {
          top: r === 1 ? borderOuter : undefined,
          bottom: r === 2 ? borderThin : undefined,
          left: c === 1 ? borderOuter : undefined,
          right: c === 8 ? borderOuter : undefined,
        };
      }
    }
    ws.getRow(1).height = 22;
    ws.getRow(2).height = 24;

    // 2. Subtitle A3:H3
    ws.mergeCells('A3:H3');
    const subCell = ws.getCell('A3');
    subCell.value = 'CARTON DETAIL  •  SHIPMENT PACKING RECORD';
    subCell.font = {
      name: 'Aptos',
      size: 12,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    subCell.alignment = { horizontal: 'center', vertical: 'middle' };
    for (let c = 1; c <= 8; c++) {
      const cell = ws.getCell(3, c);
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF087E8B' },
      };
      cell.border = {
        top: borderThin,
        bottom: borderThin,
        left: c === 1 ? borderOuter : undefined,
        right: c === 8 ? borderOuter : undefined,
      };
    }
    ws.getRow(3).height = 30;

    // Spacer Row 4
    ws.getRow(4).height = 15;
    ws.getCell(4, 1).border = { left: borderOuter };
    ws.getCell(4, 8).border = { right: borderOuter };

    // 3. Row 5: CUSTOMER PO | FACTORY PO
    ws.mergeCells('B5:C5');
    const r5 = ws.getRow(5);
    r5.height = 22;
    r5.getCell(1).value = 'CUSTOMER PO';
    r5.getCell(2).value = item.factoryPo || '—';
    r5.getCell(5).value = 'FACTORY PO';
    r5.getCell(6).value = item.wsvPo || '—';

    [1, 5].forEach((c) => {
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
    [2, 3, 6].forEach((c) => {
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
    r5.getCell(8).border = { right: borderOuter };

    // Spacer Row 6
    ws.getRow(6).height = 15;
    ws.getCell(6, 1).border = { left: borderOuter };
    ws.getCell(6, 8).border = { right: borderOuter };

    // 4. Row 7: COLOR | BUYER ITEM
    const r7 = ws.getRow(7);
    r7.height = 22;
    r7.getCell(1).value = 'COLOR';
    r7.getCell(2).value = item.colorWay || '—';
    r7.getCell(5).value = 'BUYER ITEM';
    r7.getCell(6).value = item.buyerItem || '—';

    [1, 5].forEach((c) => {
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
    [2, 3, 6].forEach((c) => {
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
    r7.getCell(8).border = { right: borderOuter };

    // Spacer Row 8
    ws.getRow(8).height = 15;
    ws.getCell(8, 1).border = { left: borderOuter };
    ws.getCell(8, 8).border = { right: borderOuter };

    // Gom nhóm thùng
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

    // 5. Summary Rows 9..13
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
        for (let c = 1; c <= 8; c++) {
          row.getCell(c).border = {
            bottom: borderThin,
            left: c === 1 ? borderOuter : undefined,
            right: c === 8 ? borderOuter : undefined,
          };
        }
      } else {
        row.getCell(1).border = { left: borderOuter };
        row.getCell(8).border = { right: borderOuter };
      }
    }

    const chkCell = ws.getRow(11).getCell(5);
    chkCell.value = 'CHECKED BY: __________________';
    chkCell.font = {
      name: 'Times New Roman',
      size: 12,
      bold: false,
      color: { argb: 'FF0F172A' },
    };
    chkCell.alignment = { vertical: 'middle' };

    // 6. CARTON BREAKDOWN A14:H14 (viền trái/phải #000000 liền mạch)
    ws.mergeCells('A14:H14');
    const secCell = ws.getCell('A14');
    secCell.value = 'CARTON BREAKDOWN';
    secCell.font = {
      name: 'Aptos',
      size: 11,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    secCell.alignment = { horizontal: 'center', vertical: 'middle' };
    for (let c = 1; c <= 8; c++) {
      const cell = ws.getCell(14, c);
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF14263D' },
      };
      cell.border = {
        top: borderThin,
        bottom: borderThin,
        left: c === 1 ? borderOuter : undefined,
        right: c === 8 ? borderOuter : undefined,
      };
    }
    ws.getRow(14).height = 35;

    // 7. Table Header Row 15 (D15 giữ trắng/trống)
    const r15 = ws.getRow(15);
    r15.height = 32;
    const headLabels: Record<number, string> = {
      1: 'CARTON NO.',
      2: 'SIZE',
      3: 'QTY (PRS)',
    };
    for (let c = 1; c <= 8; c++) {
      const cell = r15.getCell(c);
      if (headLabels[c]) {
        cell.value = headLabels[c];
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      } else {
        cell.alignment = { vertical: 'middle' };
      }
      cell.font = {
        name: 'Aptos',
        size: c <= 3 ? 12 : 11,
        bold: true,
        color: { argb: c === 4 ? 'FF24364B' : 'FFFFFFFF' },
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: c !== 4 ? 'FF087E8B' : 'FFFFFFFF' },
      };
      cell.border = {
        top: c !== 4 ? borderThin : undefined,
        bottom: c !== 4 ? borderThin : undefined,
        left: c === 1 ? borderOuter : [5, 6, 8].includes(c) ? gridHair : undefined,
        right: c === 8 ? borderOuter : [5, 6].includes(c) ? gridHair : undefined,
      };
    }

    // 8. Data Rows starting Row 16 (chạy nối tiếp số thứ tự thùng qua các trang)
    sortedCartonNos.forEach((cNo, idx) => {
      const entries = Array.from(byCarton.get(cNo)!.entries()).sort(([a], [b]) =>
        compareSizes(a, b)
      );
      const qtySum = entries.reduce((s, [, q]) => s + q, 0);
      const isMix = entries.length > 1;
      const sizeCellValue: string | number = isMix
        ? entries.map(([sz, q]) => `${sz}(${q})`).join(', ')
        : Number.isFinite(Number(entries[0]?.[0]))
        ? Number(entries[0][0])
        : entries[0]?.[0] || '';

      const rIdx = startDataRow + idx;
      const row = ws.getRow(rIdx);
      row.height = 42;
      row.getCell(1).value = cNo;
      row.getCell(2).value = sizeCellValue;
      row.getCell(3).value = qtySum;
      row.getCell(3).numFmt = '#,##0';

      const rowBg = idx % 2 === 1 ? 'FFF2F4F7' : 'FFFFFFFF';
      const isLastRow = idx === sortedCartonNos.length - 1;

      for (let c = 1; c <= 8; c++) {
        const cell = row.getCell(c);
        cell.font = {
          name: 'Aptos',
          size: 12,
          bold: c === 2 && isMix,
          color: { argb: 'FF24364B' },
        };
        if (c <= 3) {
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
        }
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: rowBg },
        };
        cell.border = {
          top: gridHair,
          bottom: isLastRow ? borderOuter : gridHair,
          left: c === 1 ? borderOuter : gridHair,
          right: c === 8 ? borderOuter : gridHair,
        };
      }
    });
  }

  return await wb.xlsx.writeBuffer();
}