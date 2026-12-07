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
    const obj = val as {
      text?: unknown;
      result?: unknown;
      richText?: Array<{ text?: string }>;
    };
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

function isMergedSlaveCell(cell: ExcelJS.Cell): boolean {
  return Boolean(
    cell.isMerged && cell.master && cell.address !== cell.master.address
  );
}

const normPoKey = (wsvPo: string, factoryPo: string) =>
  `${cleanStr(wsvPo).toUpperCase()}__${cleanStr(factoryPo).toUpperCase()}`;

function isCustomerPoHeader(norm: string): boolean {
  if (norm.includes('factory po') || norm.includes('wsv')) return false;
  return (
    norm.includes('customer po') ||
    norm.includes("on' po") ||
    norm === 'on po' ||
    norm === 'po number' ||
    norm === 'po no' ||
    norm === 'po no.' ||
    norm === 'po #'
  );
}

function isFactoryPoHeader(norm: string): boolean {
  return (
    norm.includes('factory po') ||
    norm.includes("wsv' po") ||
    norm === 'wsv po'
  );
}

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

  if (!workbook.worksheets.length) {
    throw new Error(
      lang === 'vi'
        ? `File "${fileName}" không có sheet dữ liệu nào.`
        : `File "${fileName}" contains no worksheets.`
    );
  }

  const orderedSheets = [
    ...workbook.worksheets.filter((s) =>
      normalizeHeader(s.name).includes('template')
    ),
    ...workbook.worksheets.filter(
      (s) => !normalizeHeader(s.name).includes('template')
    ),
  ];

  let templateSheet: ExcelJS.Worksheet | undefined;
  let detailHeaderRow = -1;

  for (const sheet of orderedSheets) {
    const maxScanRow = Math.min(80, sheet.rowCount);
    for (let r = 1; r <= maxScanRow; r++) {
      const row = sheet.getRow(r);
      let hasCustomer = false;
      let hasFactory = false;
      let hasColorOrDetailTotal = false;

      row.eachCell((cell) => {
        const t = normalizeHeader(cell.value);
        if (isCustomerPoHeader(t)) hasCustomer = true;
        if (isFactoryPoHeader(t)) hasFactory = true;
        if (
          t.includes('color') ||
          t.includes('colour') ||
          t.includes('total pair') ||
          t.includes('total ctn') ||
          t.includes('pair per carton')
        ) {
          hasColorOrDetailTotal = true;
        }
      });

      if (hasCustomer && hasFactory && hasColorOrDetailTotal) {
        templateSheet = sheet;
        detailHeaderRow = r;
        break;
      }
    }
    if (templateSheet && detailHeaderRow !== -1) break;
  }

  if (!templateSheet || detailHeaderRow === -1) {
    throw new Error(
      lang === 'vi'
        ? `File "${fileName}" không đúng mẫu PP (thiếu bảng Details packing list).`
        : `File "${fileName}" is not a valid PP file (missing Details packing list headers).`
    );
  }

  const generalSheet =
    workbook.worksheets.find((s) => normalizeHeader(s.name) === 'general') ||
    workbook.worksheets.find((s) => normalizeHeader(s.name).includes('general'));

  let emptyCount = 0;
  let totalColIdx = 27;
  const topScanLimit = Math.max(10, detailHeaderRow - 1);
  for (let r = 1; r <= topScanLimit; r++) {
    templateSheet.getRow(r).eachCell((cell, colNumber) => {
      if (normalizeHeader(cell.value) === 'total') {
        totalColIdx = colNumber;
      }
    });
  }
  for (let r = 1; r <= topScanLimit; r++) {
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
    if (isCustomerPoHeader(norm)) {
      colCustomerPo = colNumber;
    } else if (isFactoryPoHeader(norm)) {
      colFactoryPo = colNumber;
    } else if (norm.includes('buyer item')) {
      colBuyerItem = colNumber;
    } else if (norm.includes('color') || norm.includes('colour')) {
      colColor = colNumber;
    } else if (
      norm.includes('total pair') ||
      norm.includes('total prs') ||
      norm === 'total'
    ) {
      colTotalPair = colNumber;
    } else if (norm.includes('total ctn') || norm.includes('total carton')) {
      colTotalCtns = colNumber;
    } else {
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
      fallbackCartons: PPCartonRow[];
      nextFallbackCartonNo: number;
    }
  >();

  for (let r = detailHeaderRow + 1; r <= templateSheet.rowCount; r++) {
    const row = templateSheet.getRow(r);
    const factoryPo = cleanStr(row.getCell(colCustomerPo).value);
    const wsvPo = cleanStr(row.getCell(colFactoryPo).value);
    if (!wsvPo && !factoryPo) continue;
    if (/^total$/i.test(wsvPo) || /^total$/i.test(factoryPo)) continue;

    const ctnCell = colTotalCtns > 0 ? row.getCell(colTotalCtns) : null;
    const isMergedSubRow = ctnCell ? isMergedSlaveCell(ctnCell) : false;
    const rowCtns =
      ctnCell && !isMergedSubRow ? cleanNum(ctnCell.value) : 0;

    const buyerItem = cleanStr(row.getCell(colBuyerItem).value);
    const colorWay = cleanStr(row.getCell(colColor).value);

    const sizeQtyRow: Record<string, number> = {};
    const perCartonSizes: Array<{ size: string; qtyPerCtn: number }> = [];
    let perCtnSum = 0;

    for (const sc of sizeCols) {
      const q = cleanNum(row.getCell(sc.col).value);
      if (q > 0) {
        const linePairs = rowCtns > 0 ? q * rowCtns : q;
        sizeQtyRow[sc.size] = (sizeQtyRow[sc.size] || 0) + linePairs;
        perCtnSum += linePairs;
        perCartonSizes.push({ size: sc.size, qtyPerCtn: q });
      }
    }

    const pairCell = colTotalPair > 0 ? row.getCell(colTotalPair) : null;
    const isPairMergedSubRow = pairCell ? isMergedSlaveCell(pairCell) : false;
    const rowPairs =
      pairCell && !isPairMergedSubRow
        ? cleanNum(pairCell.value) || perCtnSum
        : perCtnSum;

    if (rowPairs === 0 && rowCtns === 0) continue;

    const poKey = normPoKey(wsvPo, factoryPo);
    let agg = poAggMap.get(poKey);
    if (!agg) {
      agg = {
        wsvPo,
        factoryPo,
        buyerItem,
        colorWay,
        sizeQty: {},
        totalPairs: 0,
        totalCtns: 0,
        fallbackCartons: [],
        nextFallbackCartonNo: 1,
      };
      poAggMap.set(poKey, agg);
    }

    agg.totalPairs += rowPairs;
    agg.totalCtns += rowCtns;
    if (!agg.buyerItem && buyerItem) agg.buyerItem = buyerItem;
    if (!agg.colorWay && colorWay) agg.colorWay = colorWay;
    for (const [sz, q] of Object.entries(sizeQtyRow)) {
      agg.sizeQty[sz] = (agg.sizeQty[sz] || 0) + q;
    }

    // Build fallback carton breakdown from Template (supports 1, 2, 3+ sizes per carton)
    if (rowCtns > 0 && perCartonSizes.length > 0) {
      for (let i = 0; i < rowCtns; i++) {
        const cNo = agg.nextFallbackCartonNo++;
        for (const item of perCartonSizes) {
          agg.fallbackCartons.push({
            cartonNo: cNo,
            size: item.size,
            qty: item.qtyPerCtn,
          });
        }
      }
    } else if (isMergedSubRow && perCartonSizes.length > 0 && agg.nextFallbackCartonNo > 1) {
      const lastFallbackCtn = agg.nextFallbackCartonNo - 1;
      for (const item of perCartonSizes) {
        agg.fallbackCartons.push({
          cartonNo: lastFallbackCtn,
          size: item.size,
          qty: item.qtyPerCtn,
        });
      }
    }
  }

  const generalCartons: PPCartonRow[] = [];
  let sequenceValid = true;

  if (generalSheet) {
    let genHeaderRow = -1;
    let colFirst = 1;
    let colLast = 2;
    let colSize = 4;
    let colNoCtns = 6;
    let colQtyPairs = 8;

    for (let r = 1; r <= Math.min(20, generalSheet.rowCount); r++) {
      const row = generalSheet.getRow(r);
      let foundFirst = false;
      let foundLast = false;
      row.eachCell((cell, colNumber) => {
        const h = normalizeHeader(cell.value);
        if (h.includes('first carton') || h.includes('from ctn')) {
          colFirst = colNumber;
          foundFirst = true;
        } else if (h.includes('last carton') || h.includes('to ctn')) {
          colLast = colNumber;
          foundLast = true;
        } else if (h === 'size' || h.includes('size')) {
          colSize = colNumber;
        } else if (h.includes('no. of carton') || h.includes('ctns')) {
          colNoCtns = colNumber;
        } else if (h.includes('quantity') || h.includes('pairs')) {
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
      let activeFirstCtn = 0;
      let activeLastCtn = 0;
      let activeCtnCount = 0;
      let activeMasterAddr = '';

      for (let r = genHeaderRow + 1; r <= generalSheet.rowCount; r++) {
        const row = generalSheet.getRow(r);
        const firstCell = row.getCell(colFirst);
        const lastCell = row.getCell(colLast);
        const isSlave = isMergedSlaveCell(firstCell);
        const masterAddr = firstCell.master?.address || firstCell.address;

        const rawFirstStr = isSlave ? '' : cleanStr(firstCell.value);
        if (/^total$/i.test(rawFirstStr)) {
          activeFirstCtn = 0;
          activeLastCtn = 0;
          activeCtnCount = 0;
          activeMasterAddr = '';
          continue;
        }

        const firstCtn = isSlave ? 0 : cleanNum(firstCell.value);
        const lastCtn = isSlave ? 0 : cleanNum(lastCell.value);
        const sz = normalizeSizeLabel(row.getCell(colSize).value);
        const totalLinePairs = cleanNum(row.getCell(colQtyPairs).value);

        if (firstCtn > 0 && lastCtn > 0) {
          if (firstCtn !== expectedNextCarton || lastCtn < firstCtn) {
            sequenceValid = false;
          }
          expectedNextCarton = lastCtn + 1;
          activeFirstCtn = firstCtn;
          activeLastCtn = lastCtn;
          activeCtnCount =
            cleanNum(row.getCell(colNoCtns).value) || lastCtn - firstCtn + 1;
          activeMasterAddr = masterAddr;
        } else if (
          (isSlave && masterAddr === activeMasterAddr && activeFirstCtn > 0) ||
          (!isSlave &&
            firstCtn === 0 &&
            lastCtn === 0 &&
            activeFirstCtn > 0 &&
            sz !== '' &&
            totalLinePairs > 0)
        ) {
          // 2nd, 3rd, or Nth size inside the same mixed-size carton block
        } else {
          activeFirstCtn = 0;
          activeLastCtn = 0;
          activeCtnCount = 0;
          activeMasterAddr = '';
          continue;
        }

        if (sz === '' || totalLinePairs <= 0 || activeCtnCount <= 0) continue;

        const baseQty = Math.floor(totalLinePairs / activeCtnCount);
        const remainder = totalLinePairs % activeCtnCount;

        for (let idx = 0; idx < activeCtnCount; idx++) {
          const c = activeFirstCtn + idx;
          const q = baseQty + (idx < remainder ? 1 : 0);
          if (q > 0) {
            generalCartons.push({
              cartonNo: c,
              size: sz,
              qty: q,
            });
          }
        }
      }
    }
  }

  const databaseRows: PPDatabaseRow[] = [];
  const cartonRowsByPo: Record<string, PPCartonRow[]> = {};

  for (const [poKey, agg] of poAggMap.entries()) {
    const rawCartons =
      generalCartons.length > 0 ? generalCartons : agg.fallbackCartons;
    const cartons = [...rawCartons].sort((a, b) => a.cartonNo - b.cartonNo);
    const firstCarton = cartons[0]?.cartonNo ?? 0;
    const lastCarton = cartons[cartons.length - 1]?.cartonNo ?? 0;
    const uniqueCartonCount = new Set(cartons.map((c) => c.cartonNo)).size;
    const cartonPairsSum = cartons.reduce((sum, c) => sum + Number(c.qty || 0), 0);

    const finalSeqValid =
      sequenceValid &&
      uniqueCartonCount > 0 &&
      firstCarton === 1 &&
      lastCarton === agg.totalCtns &&
      uniqueCartonCount === agg.totalCtns &&
      cartonPairsSum === agg.totalPairs;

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
    const uniqueCartons = new Set<number>();
    for (const c of item.cartons) {
      totalPairs += Number(c.qty || 0);
      uniqueCartons.add(Number(c.cartonNo));
      ws.addRow([c.cartonNo, c.size, c.qty]);
    }
    ws.addRow(['TOTAL', `${uniqueCartons.size} CTNS`, totalPairs]);
  }

  const out = await wb.xlsx.writeBuffer();
  return out as ArrayBuffer;
}