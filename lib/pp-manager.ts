import ExcelJS from 'exceljs';
import {
  MasterPORecord,
  PPCartonRow,
  PPDatabaseRow,
  PPWorkspaceState,
  STANDARD_SIZES,
} from '@/types/pp';

export type SupportedLang = 'en' | 'vi';

function cleanStr(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object' && val !== null) {
    const obj = val as { text?: unknown; result?: unknown; richText?: Array<{ text?: string }> };
    if (Array.isArray(obj.richText)) {
      return obj.richText.map((part) => part.text || '').join('').trim();
    }
    if (obj.result !== undefined && obj.result !== null) {
      return String(obj.result).trim();
    }
    if (obj.text !== undefined && obj.text !== null) {
      return String(obj.text).trim();
    }
  }
  return String(val).replace(/\s+/g, ' ').trim();
}

function cleanNum(val: unknown): number {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'object' && val !== null) {
    const obj = val as { result?: unknown; value?: unknown };
    if (obj.result !== undefined && obj.result !== null) {
      return cleanNum(obj.result);
    }
    if (obj.value !== undefined && obj.value !== null) {
      return cleanNum(obj.value);
    }
  }
  const s = String(val).replace(/,/g, '').trim();
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function normalizeHeader(val: unknown): string {
  return cleanStr(val)
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeSizeLabel(val: unknown): string {
  const s = cleanStr(val).replace(/^size\s*/i, '').trim();
  const num = Number(s);
  if (s !== '' && Number.isFinite(num)) {
    return String(num);
  }
  return s;
}

const normPoKey = (wsvPo: string, factoryPo: string) =>
  `${cleanStr(wsvPo).toUpperCase()}__${cleanStr(factoryPo).toUpperCase()}`;

export async function isMasterPlanWorkbook(buffer: ArrayBuffer): Promise<boolean> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  for (const sheet of workbook.worksheets) {
    for (let r = 1; r <= Math.min(10, sheet.rowCount); r++) {
      let hasWsv = false;
      let hasOn = false;
      sheet.getRow(r).eachCell((cell) => {
        const h = normalizeHeader(cell.value);
        if (h.includes("wsv' po") || h === 'wsv po') hasWsv = true;
        if (h.includes("on' po") || h === 'on po') hasOn = true;
      });
      if (hasWsv && hasOn) return true;
    }
  }
  return false;
}

export async function parseMasterPlanBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  lang: SupportedLang = 'en'
): Promise<MasterPORecord[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const ws =
    workbook.getWorksheet('2026') ||
    workbook.worksheets.find((sheet) => {
      for (let r = 1; r <= Math.min(10, sheet.rowCount); r++) {
        let found = false;
        sheet.getRow(r).eachCell((c) => {
          const h = normalizeHeader(c.value);
          if (h.includes("wsv' po") || h === 'wsv po') found = true;
        });
        if (found) return true;
      }
      return false;
    });

  if (!ws) {
    throw new Error(
      lang === 'vi'
        ? `File "${fileName}" không tìm thấy sheet dữ liệu tổng (cột WSV' PO / ON' PO).`
        : `File "${fileName}" is missing the master sheet headers (WSV' PO / ON' PO).`
    );
  }

  let headerRowIdx = -1;
  const colMap: Record<string, number> = {};

  for (let r = 1; r <= Math.min(12, ws.rowCount); r++) {
    const row = ws.getRow(r);
    const tempMap: Record<string, number> = {};
    row.eachCell((cell, colNumber) => {
      const h = normalizeHeader(cell.value);
      if (h.includes("wsv' po") || h === 'wsv po') tempMap.wsvPo = colNumber;
      else if (h.includes("on' po") || h === 'on po' || h === 'customer po')
        tempMap.factoryPo = colNumber;
      else if (h === 'buyer item') tempMap.buyerItem = colNumber;
      else if (h === 'color way' || h === 'color') tempMap.colorWay = colNumber;
      else if (h === 'model') tempMap.model = colNumber;
      else if (h === 'etd') tempMap.etd = colNumber;
      else if (h === 'reroute') tempMap.reroute = colNumber;
      else if (h.includes('quantity') && h.includes('prs'))
        tempMap.totalPairs = colNumber;
      else if (h.includes('carton') && h.includes('ctn'))
        tempMap.totalCtns = colNumber;
    });
    if (tempMap.wsvPo && tempMap.factoryPo) {
      headerRowIdx = r;
      Object.assign(colMap, tempMap);
      break;
    }
  }

  if (headerRowIdx === -1) {
    throw new Error(
      lang === 'vi'
        ? `Không tìm thấy dòng tiêu đề WSV' PO / ON' PO trong file "${fileName}".`
        : `Could not locate WSV' PO / ON' PO header row in "${fileName}".`
    );
  }

  const dedup = new Map<string, MasterPORecord>();
  for (let r = headerRowIdx + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const wsvPo = cleanStr(row.getCell(colMap.wsvPo).value);
    const factoryPo = cleanStr(row.getCell(colMap.factoryPo).value);
    if (!wsvPo || !factoryPo) continue;

    const reroute = colMap.reroute
      ? cleanStr(row.getCell(colMap.reroute).value)
      : '';
    const totalPairs = colMap.totalPairs
      ? cleanNum(row.getCell(colMap.totalPairs).value)
      : 0;
    const totalCtns = colMap.totalCtns
      ? cleanNum(row.getCell(colMap.totalCtns).value)
      : 0;

    if (/^shortage$/i.test(reroute) && totalCtns === 0) continue;

    const buyerItem = colMap.buyerItem
      ? cleanStr(row.getCell(colMap.buyerItem).value)
      : '';
    const colorWay = colMap.colorWay
      ? cleanStr(row.getCell(colMap.colorWay).value)
      : '';
    const model = colMap.model
      ? cleanStr(row.getCell(colMap.model).value)
      : '';
    const etd = colMap.etd ? cleanStr(row.getCell(colMap.etd).value) : '';

    const key = normPoKey(wsvPo, factoryPo);
    const existing = dedup.get(key);
    if (existing) {
      existing.totalPairs += totalPairs;
      existing.totalCtns += totalCtns;
    } else {
      dedup.set(key, {
        wsvPo,
        factoryPo,
        buyerItem,
        colorWay,
        model,
        etd,
        reroute,
        totalPairs,
        totalCtns,
        sourceFile: fileName,
      });
    }
  }

  return Array.from(dedup.values());
}

export async function parseSinglePPBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  lang: SupportedLang = 'en'
): Promise<{
  databaseRows: PPDatabaseRow[];
  cartonRowsByPo: Record<string, PPCartonRow[]>;
}> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const templateSheet =
    workbook.getWorksheet('Template') || workbook.worksheets[0];
  const generalSheet = workbook.getWorksheet('General');

  if (!templateSheet) {
    throw new Error(
      lang === 'vi'
        ? `File "${fileName}" không hợp lệ (thiếu sheet Template).`
        : `File "${fileName}" is invalid (missing Template sheet).`
    );
  }

  // 1. Đọc "Inner box empty adding" ở phần header trên của sheet Template
  let emptyCount = 0;
  let totalColIdx = 27; // AA
  for (let r = 1; r <= Math.min(10, templateSheet.rowCount); r++) {
    templateSheet.getRow(r).eachCell((cell, colNumber) => {
      if (normalizeHeader(cell.value) === 'total') {
        totalColIdx = colNumber;
      }
    });
  }
  for (let r = 1; r <= Math.min(10, templateSheet.rowCount); r++) {
    const row = templateSheet.getRow(r);
    let isEmptyRow = false;
    row.eachCell((cell) => {
      if (normalizeHeader(cell.value).includes('inner box empty')) {
        isEmptyRow = true;
      }
    });
    if (isEmptyRow) {
      emptyCount = cleanNum(row.getCell(totalColIdx).value);
      break;
    }
  }

  // 2. Tìm dòng tiêu đề Details packing list trên sheet Template
  let detailHeaderRow = -1;
  for (let r = 10; r <= Math.min(25, templateSheet.rowCount); r++) {
    const row = templateSheet.getRow(r);
    let hasCustomer = false;
    let hasFactory = false;
    let hasColor = false;
    row.eachCell((cell) => {
      const t = normalizeHeader(cell.value);
      if (t.includes('customer po')) hasCustomer = true;
      if (t.includes('factory po')) hasFactory = true;
      if (t === 'color' || t === 'color way') hasColor = true;
    });
    if (hasCustomer && hasFactory && hasColor) {
      detailHeaderRow = r;
      break;
    }
  }

  if (detailHeaderRow === -1) {
    throw new Error(
      lang === 'vi'
        ? `File "${fileName}" không đúng mẫu PP (thiếu bảng Details packing list).`
        : `File "${fileName}" is not a valid PP file (missing Details packing list headers).`
    );
  }

  const headerRow = templateSheet.getRow(detailHeaderRow);
  let colCustomerPo = 1;
  let colFactoryPo = 2;
  let colBuyerItem = 3;
  let colColor = 4;
  let colTotalPair = -1;
  let colTotalCtns = -1;
  const sizeCols: { col: number; size: string }[] = [];

  headerRow.eachCell((cell, colNumber) => {
    const raw = cleanStr(cell.value);
    const norm = normalizeHeader(raw);
    if (norm.includes('customer po')) colCustomerPo = colNumber;
    else if (norm.includes('factory po')) colFactoryPo = colNumber;
    else if (norm.includes('buyer item')) colBuyerItem = colNumber;
    else if (norm === 'color' || norm === 'color way') colColor = colNumber;
    else if (norm === 'total pair' || norm === 'total pairs')
      colTotalPair = colNumber;
    else if (norm === 'total ctns' || norm === 'total carton')
      colTotalCtns = colNumber;
    else {
      const sz = normalizeSizeLabel(raw);
      if (STANDARD_SIZES.includes(sz)) {
        sizeCols.push({ col: colNumber, size: sz });
      }
    }
  });

  const poAggMap = new Map<
    string,
    {
      wsvPo: string;
      factoryPo: string;
      buyerItem: string;
      colorWay: string;
      sizeQty: Record<string, number>;
      totalPairs: number;
      totalCtns: number;
    }
  >();

  for (let r = detailHeaderRow + 1; r <= templateSheet.rowCount; r++) {
    const row = templateSheet.getRow(r);
    const factoryPo = cleanStr(row.getCell(colCustomerPo).value);
    const wsvPo = cleanStr(row.getCell(colFactoryPo).value);
    if (!wsvPo && !factoryPo) continue;

    const buyerItem = cleanStr(row.getCell(colBuyerItem).value);
    const colorWay = cleanStr(row.getCell(colColor).value);
    const rowCtns =
      colTotalCtns > 0 ? cleanNum(row.getCell(colTotalCtns).value) : 0;

    const sizeQtyRow: Record<string, number> = {};
    let perCtnSum = 0;
    for (const sc of sizeCols) {
      const q = cleanNum(row.getCell(sc.col).value);
      if (q > 0) {
        const linePairs = rowCtns > 0 ? q * rowCtns : q;
        sizeQtyRow[sc.size] = (sizeQtyRow[sc.size] || 0) + linePairs;
        perCtnSum += linePairs;
      }
    }

    const rowPairs =
      colTotalPair > 0
        ? cleanNum(row.getCell(colTotalPair).value) || perCtnSum
        : perCtnSum;
    if (rowPairs === 0 && rowCtns === 0) continue;

    const poKey = normPoKey(wsvPo, factoryPo);
    const existing = poAggMap.get(poKey);
    if (existing) {
      existing.totalPairs += rowPairs;
      existing.totalCtns += rowCtns;
      if (!existing.buyerItem && buyerItem) existing.buyerItem = buyerItem;
      if (!existing.colorWay && colorWay) existing.colorWay = colorWay;
      for (const [sz, q] of Object.entries(sizeQtyRow)) {
        existing.sizeQty[sz] = (existing.sizeQty[sz] || 0) + q;
      }
    } else {
      poAggMap.set(poKey, {
        wsvPo,
        factoryPo,
        buyerItem,
        colorWay,
        sizeQty: sizeQtyRow,
        totalPairs: rowPairs,
        totalCtns: rowCtns,
      });
    }
  }

  // 3. Đọc bảng chi tiết thùng theo đúng thứ tự từ sheet "General"
  const generalCartons: PPCartonRow[] = [];
  let sequenceValid = true;

  if (generalSheet) {
    let genHeaderRow = -1;
    let colFirst = 1;
    let colLast = 2;
    let colSize = 4;
    let colNoCtns = 6;
    let colQtyPairs = 8;

    for (let r = 1; r <= Math.min(10, generalSheet.rowCount); r++) {
      const row = generalSheet.getRow(r);
      let foundFirst = false;
      let foundLast = false;
      row.eachCell((cell, colNumber) => {
        const h = normalizeHeader(cell.value);
        if (h.includes('first carton')) {
          colFirst = colNumber;
          foundFirst = true;
        } else if (h.includes('last carton')) {
          colLast = colNumber;
          foundLast = true;
        } else if (h === 'size') {
          colSize = colNumber;
        } else if (h.includes('no. of carton')) {
          colNoCtns = colNumber;
        } else if (h.includes('quantity')) {
          colQtyPairs = colNumber;
        }
      });
      if (foundFirst && foundLast) {
        genHeaderRow = r;
        break;
      }
    }

    if (genHeaderRow > 0) {
      let expectedNextCarton = 1;
      for (let r = genHeaderRow + 1; r <= generalSheet.rowCount; r++) {
        const row = generalSheet.getRow(r);
        const firstCtn = cleanNum(row.getCell(colFirst).value);
        const lastCtn = cleanNum(row.getCell(colLast).value);
        if (firstCtn <= 0 || lastCtn <= 0) continue;

        if (firstCtn !== expectedNextCarton || lastCtn < firstCtn) {
          sequenceValid = false;
        }
        expectedNextCarton = lastCtn + 1;

        const sz = normalizeSizeLabel(row.getCell(colSize).value);
        const ctnCount =
          cleanNum(row.getCell(colNoCtns).value) || (lastCtn - firstCtn + 1);
        const totalLinePairs = cleanNum(row.getCell(colQtyPairs).value);
        const prsPerCtn =
          ctnCount > 0 ? Math.round(totalLinePairs / ctnCount) : totalLinePairs;

        for (let c = firstCtn; c <= lastCtn; c++) {
          generalCartons.push({
            cartonNo: c,
            size: sz,
            qty: prsPerCtn,
          });
        }
      }
    }
  }

  const databaseRows: PPDatabaseRow[] = [];
  const cartonRowsByPo: Record<string, PPCartonRow[]> = {};

  for (const [poKey, agg] of poAggMap.entries()) {
    const cartons = [...generalCartons].sort((a, b) => a.cartonNo - b.cartonNo);
    const firstCarton = cartons[0]?.cartonNo ?? 0;
    const lastCarton = cartons[cartons.length - 1]?.cartonNo ?? 0;

    const finalSeqValid =
      sequenceValid &&
      cartons.length > 0 &&
      firstCarton === 1 &&
      lastCarton === agg.totalCtns &&
      cartons.length === agg.totalCtns;

    cartonRowsByPo[poKey] = cartons;
    databaseRows.push({
      id: `${poKey}__${fileName}`,
      wsvPo: agg.wsvPo,
      factoryPo: agg.factoryPo,
      buyerItem: agg.buyerItem,
      colorWay: agg.colorWay,
      sizeQty: agg.sizeQty,
      totalPairs: agg.totalPairs,
      totalCtns: agg.totalCtns,
      emptyCount,
      sequenceValid: finalSeqValid,
      firstCarton,
      lastCarton,
      sourceFile: fileName,
    });
  }

  return { databaseRows, cartonRowsByPo };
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
    databaseRows: Array.from(dbMap.values()),
    cartonRowsByPo: nextCartons,
    selectedWsvPo: incoming.selectedWsvPo ?? current.selectedWsvPo ?? '',
    selectedFactoryPo:
      incoming.selectedFactoryPo ?? current.selectedFactoryPo ?? '',
    updatedAt: new Date().toISOString(),
  };
}

export async function generatePhieuInWorkbook(
  items: Array<{
    wsvPo: string;
    factoryPo: string;
    buyerItem?: string;
    colorWay?: string;
    cartons: PPCartonRow[];
  }>
): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();

  for (const item of items) {
    const safeSheetName = `${item.wsvPo || 'PO'}_${item.factoryPo || ''}`
      .replace(/[\\/*?:[\]]/g, '_')
      .slice(0, 31);
    const ws = wb.addWorksheet(safeSheetName || 'Packing List');

    ws.addRow([
      `PACKING LIST — ${item.wsvPo}`,
      `ON PO: ${item.factoryPo}`,
      `SKU: ${item.buyerItem || ''}`,
      `COLOR: ${item.colorWay || ''}`,
    ]);
    ws.addRow(['CARTON NO.', 'SIZE', 'QTY (PRS)']);

    let totalPairs = 0;
    for (const c of item.cartons) {
      totalPairs += Number(c.qty || 0);
      ws.addRow([c.cartonNo, c.size, c.qty]);
    }
    ws.addRow(['TOTAL', `${item.cartons.length} CTNS`, totalPairs]);
  }

  const out = await wb.xlsx.writeBuffer();
  return out as ArrayBuffer;
}