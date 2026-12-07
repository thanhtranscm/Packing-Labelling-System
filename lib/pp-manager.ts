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
  let templateSummaryPairs = 0;
  let templateSummaryCtns = 0;
  const templateSummarySizeQty: Record<string, number> = {};
  const topSizeCols: { col: number; size: string }[] = [];

  const topScanLimit = Math.max(12, detailHeaderRow - 1);
  for (let r = 1; r <= topScanLimit; r++) {
    const row = templateSheet.getRow(r);
    let isTopSizeHeader = false;
    row.eachCell((cell) => {
      const h = normalizeHeader(cell.value);
      if (h === 'total') totalColIdx = cell.col;
      if (h === 'size') isTopSizeHeader = true;
    });
    if (isTopSizeHeader && topSizeCols.length === 0) {
      row.eachCell((cell, colNumber) => {
        const sz = normalizeSizeLabel(cell.value);
        if (STANDARD_SIZES.includes(sz)) {
          topSizeCols.push({ col: colNumber, size: sz });
        }
      });
    }
  }

  for (let r = 1; r <= topScanLimit; r++) {
    const row = templateSheet.getRow(r);
    let rowLabel = '';
    row.eachCell((cell) => {
      const h = normalizeHeader(cell.value);
      if (h.includes('inner box empty')) rowLabel = 'empty';
      else if (h.includes('quantity (pair)') || h.includes('quantity (prs)'))
        rowLabel = 'pairs';
      else if (h.includes('no. of carton')) rowLabel = 'ctns';
    });

    if (rowLabel === 'empty') {
      emptyCount = cleanNum(row.getCell(totalColIdx).value);
    } else if (rowLabel === 'pairs') {
      const tot = cleanNum(row.getCell(totalColIdx).value);
      if (tot > 0) templateSummaryPairs += tot;
      for (const sc of topSizeCols) {
        const q = cleanNum(row.getCell(sc.col).value);
        if (q > 0) {
          templateSummarySizeQty[sc.size] =
            (templateSummarySizeQty[sc.size] || 0) + q;
        }
      }
    } else if (rowLabel === 'ctns') {
      const tot = cleanNum(row.getCell(totalColIdx).value);
      if (tot > 0) templateSummaryCtns += tot;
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
      hasExplicitDetailCtns: boolean;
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
        hasExplicitDetailCtns: colTotalCtns > 0,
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
    } else if (
      isMergedSubRow &&
      perCartonSizes.length > 0 &&
      agg.nextFallbackCartonNo > 1
    ) {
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
          // Additional size inside the same mixed-size carton block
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
  const isSinglePoWorkbook = poAggMap.size === 1;

  for (const [poKey, agg] of poAggMap.entries()) {
    const rawCartons =
      generalCartons.length > 0 ? generalCartons : agg.fallbackCartons;
    const cartons = [...rawCartons].sort((a, b) => a.cartonNo - b.cartonNo);
    const firstCarton = cartons[0]?.cartonNo ?? 0;
    const lastCarton = cartons[cartons.length - 1]?.cartonNo ?? 0;
    const uniqueCartonCount = new Set(cartons.map((c) => c.cartonNo)).size;
    const cartonPairsSum = cartons.reduce((sum, c) => sum + Number(c.qty || 0), 0);

    // Build accurate PO-wide size quantities when Details table lacks a carton-count column
    let effectiveSizeQty = agg.sizeQty;
    let effectiveTotalCtns = agg.totalCtns;
    let effectiveTotalPairs = agg.totalPairs;

    if (!agg.hasExplicitDetailCtns || effectiveTotalCtns === 0) {
      if (isSinglePoWorkbook && templateSummaryCtns > 0 && templateSummaryPairs > 0) {
        effectiveTotalCtns = templateSummaryCtns;
        effectiveTotalPairs = templateSummaryPairs;
        if (Object.keys(templateSummarySizeQty).length > 0) {
          effectiveSizeQty = templateSummarySizeQty;
        }
      } else if (cartons.length > 0) {
        effectiveTotalCtns = uniqueCartonCount;
        effectiveTotalPairs = cartonPairsSum;
        const fromCartons: Record<string, number> = {};
        for (const c of cartons) {
          fromCartons[c.size] = (fromCartons[c.size] || 0) + Number(c.qty || 0);
        }
        effectiveSizeQty = fromCartons;
      }
    }

    const finalSeqValid =
      sequenceValid &&
      uniqueCartonCount > 0 &&
      firstCarton === 1 &&
      lastCarton === effectiveTotalCtns &&
      uniqueCartonCount === effectiveTotalCtns &&
      cartonPairsSum === effectiveTotalPairs;

    cartonRowsByPo[poKey] = cartons;
    databaseRows.push({
      id: `${poKey}__${fileName}`,
      wsvPo: agg.wsvPo,
      factoryPo: agg.factoryPo,
      buyerItem: agg.buyerItem,
      colorWay: agg.colorWay,
      sizeQty: effectiveSizeQty,
      totalPairs: effectiveTotalPairs,
      totalCtns: effectiveTotalCtns,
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

interface GroupedCartonLine {
  cartonNo: number;
  sizeDisplay: string | number;
  totalQty: number;
}

function groupCartonsForPhieuIn(cartons: PPCartonRow[]): {
  lines: GroupedCartonLine[];
  distinctSizeCount: number;
  totalPairs: number;
} {
  const byCarton = new Map<number, Map<string, number>>();
  const allSizes = new Set<string>();

  for (const c of cartons) {
    const cNo = Number(c.cartonNo);
    const sz = normalizeSizeLabel(c.size);
    const qty = Number(c.qty || 0);
    if (!Number.isFinite(cNo) || cNo <= 0 || qty <= 0) continue;

    if (sz) allSizes.add(sz);
    let szMap = byCarton.get(cNo);
    if (!szMap) {
      szMap = new Map<string, number>();
      byCarton.set(cNo, szMap);
    }
    szMap.set(sz, (szMap.get(sz) || 0) + qty);
  }

  const sortedCartonNos = Array.from(byCarton.keys()).sort((a, b) => a - b);
  let totalPairs = 0;

  const lines: GroupedCartonLine[] = sortedCartonNos.map((cNo) => {
    const szMap = byCarton.get(cNo)!;
    const entries = Array.from(szMap.entries()).sort(([a], [b]) =>
      compareSizes(a, b)
    );
    const linePairs = entries.reduce((sum, [, q]) => sum + q, 0);
    totalPairs += linePairs;

    let sizeDisplay: string | number;
    if (entries.length === 1) {
      const onlySize = entries[0][0];
      const numSize = Number(onlySize);
      sizeDisplay =
        onlySize !== '' && Number.isFinite(numSize) ? numSize : onlySize;
    } else {
      sizeDisplay = entries.map(([sz, q]) => `${sz}(${q})`).join(', ');
    }

    return {
      cartonNo: cNo,
      sizeDisplay,
      totalQty: linePairs,
    };
  });

  return {
    lines,
    distinctSizeCount: allSizes.size,
    totalPairs,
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
  const usedNames = new Set<string>();

  for (const item of items) {
    let baseName =
      items.length === 1
        ? 'PACKING LIST'
        : `${item.wsvPo || 'PO'}_${item.factoryPo || ''}`
            .replace(/[\\/*?:[\]]/g, '_')
            .slice(0, 31) || 'PACKING LIST';

    if (usedNames.has(baseName)) {
      let suffix = 2;
      while (usedNames.has(`${baseName.slice(0, 28)}_${suffix}`)) {
        suffix++;
      }
      baseName = `${baseName.slice(0, 28)}_${suffix}`;
    }
    usedNames.add(baseName);

    const ws = wb.addWorksheet(baseName);
    const { lines, distinctSizeCount, totalPairs } = groupCartonsForPhieuIn(
      item.cartons
    );

    // Exact column widths matching Phiếu in_2.xlsx
    ws.columns = [
      { key: 'A', width: 15.5 },
      { key: 'B', width: 21 },
      { key: 'C', width: 11.5 },
      { key: 'D', width: 3.5 },
      { key: 'E', width: 14.5 },
      { key: 'F', width: 15 },
      { key: 'G', width: 11 },
      { key: 'H', width: 11 },
    ];

    const navyHex = 'FF14263D';
    const tealHex = 'FF087E8B';
    const slateLabelText = 'FF24364B';
    const slateLabelFill = 'FFF1F5F9';
    const slateValFill = 'FFF8FAFC';
    const sizeSummaryFill = 'FFDCEEF1';
    const sizeSummaryText = 'FF143A4B';
    const summaryFill = 'FFEAF3F7';
    const summaryText = 'FF183153';
    const zebraFill = 'FFF2F4F7';
    const hairBorderHex = 'FFCBD5E1';

    // Row 1-2: Title banner (A1:H2)
    ws.mergeCells('A1:H2');
    ws.getRow(1).height = 12;
    ws.getRow(2).height = 42.5;
    const titleCell = ws.getCell('A1');
    titleCell.value = 'PACKING LIST';
    titleCell.font = {
      name: 'Aptos',
      size: 20,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    titleCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: navyHex },
    };
    titleCell.alignment = { horizontal: 'center', vertical: 'center' };

    // Row 3: Subtitle bar (A3:H3)
    ws.mergeCells('A3:H3');
    ws.getRow(3).height = 29;
    const subCell = ws.getCell('A3');
    subCell.value = 'CARTON DETAIL  •  SHIPMENT PACKING RECORD';
    subCell.font = {
      name: 'Aptos',
      size: 12,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    subCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: tealHex },
    };
    subCell.alignment = { horizontal: 'center', vertical: 'center' };

    // Spacer rows 4, 6, 8
    ws.getRow(4).height = 14.5;
    ws.getRow(6).height = 14.5;
    ws.getRow(8).height = 14.5;

    // Row 5: CUSTOMER PO & FACTORY PO
    ws.getRow(5).height = 18;
    ws.mergeCells('B5:C5');
    ws.mergeCells('F5:G5');

    ws.getCell('A5').value = 'CUSTOMER PO';
    ws.getCell('B5').value = item.factoryPo || '';
    ws.getCell('E5').value = 'FACTORY PO';
    ws.getCell('F5').value = item.wsvPo || '';

    // Row 7: COLOR & BUYER ITEM
    ws.getRow(7).height = 18;
    ws.mergeCells('B7:C7');
    ws.mergeCells('F7:G7');

    ws.getCell('A7').value = 'COLOR';
    ws.getCell('B7').value = item.colorWay || '';
    ws.getCell('E7').value = 'BUYER ITEM';
    ws.getCell('F7').value = item.buyerItem || '';

    for (const r of [5, 7]) {
      for (const col of ['A', 'E'] as const) {
        const c = ws.getCell(`${col}${r}`);
        c.font = {
          name: 'Aptos',
          size: 11,
          bold: true,
          color: { argb: slateLabelText },
        };
        c.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: slateLabelFill },
        };
        c.alignment = { vertical: 'center' };
      }
      for (const col of ['B', 'C', 'F', 'G'] as const) {
        const c = ws.getCell(`${col}${r}`);
        c.font = {
          name: 'Aptos',
          size: 12,
          bold: true,
          color: { argb: navyHex },
        };
        c.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: slateValFill },
        };
        c.alignment = { vertical: 'center' };
      }
    }

    // Rows 9-13: Summary & Warehouse Verification Block
    const startDataRow = 16;
    const endDataRow = startDataRow + Math.max(lines.length, 1) - 1;

    ws.getRow(9).height = 19;
    ws.getCell('A9').value = 'TOTAL SIZE';
    ws.getCell('C9').value = distinctSizeCount;
    for (const col of ['A', 'B', 'C'] as const) {
      const c = ws.getCell(`${col}9`);
      c.font = {
        name: 'Times New Roman',
        size: 12,
        bold: true,
        color: { argb: sizeSummaryText },
      };
      c.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: sizeSummaryFill },
      };
      c.alignment = {
        horizontal: col === 'C' ? 'right' : 'left',
        vertical: 'center',
      };
    }

    const summarySpecs: Array<{
      row: number;
      label: string;
      val: ExcelJS.CellValue;
      numFmt?: string;
    }> = [
      {
        row: 10,
        label: 'TOTAL CARTONS',
        val:
          lines.length > 0
            ? {
                formula: `COUNT(A${startDataRow}:A${endDataRow})`,
                result: lines.length,
              }
            : 0,
        numFmt: '#,##0',
      },
      {
        row: 11,
        label: 'TOTAL PAIRS',
        val:
          lines.length > 0
            ? {
                formula: `SUM(C${startDataRow}:C${endDataRow})`,
                result: totalPairs,
              }
            : 0,
        numFmt: '#,##0',
      },
      { row: 12, label: 'CHECK CARTONS', val: null },
      { row: 13, label: 'CHECK PAIRS', val: null },
    ];

    for (const spec of summarySpecs) {
      ws.getRow(spec.row).height = 19;
      ws.getCell(`A${spec.row}`).value = spec.label;
      ws.getCell(`C${spec.row}`).value = spec.val;
      if (spec.numFmt) {
        ws.getCell(`C${spec.row}`).numFmt = spec.numFmt;
      }
      for (const col of ['A', 'B', 'C'] as const) {
        const c = ws.getCell(`${col}${spec.row}`);
        c.font = {
          name: 'Times New Roman',
          size: 12,
          bold: true,
          color: { argb: summaryText },
        };
        c.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: summaryFill },
        };
        c.alignment = {
          horizontal: col === 'C' ? 'right' : 'left',
          vertical: 'center',
        };
      }
    }

    ws.getCell('E11').value = 'CHECKED BY: __________________';
    ws.getCell('E11').font = { name: 'Times New Roman', size: 12 };
    ws.getCell('E11').alignment = { vertical: 'center' };

    // Outer thin frame around Rows 1..13 (A..H)
    for (let r = 1; r <= 13; r++) {
      for (let c = 1; c <= 8; c++) {
        const cell = ws.getCell(r, c);
        cell.border = {
          top: r === 1 ? { style: 'thin' } : cell.border?.top,
          bottom: r === 13 ? { style: 'thin' } : cell.border?.bottom,
          left: c === 1 ? { style: 'thin' } : cell.border?.left,
          right: c === 8 ? { style: 'thin' } : cell.border?.right,
        };
      }
    }

    // Row 14: CARTON BREAKDOWN Banner (A14:H14)
    ws.mergeCells('A14:H14');
    ws.getRow(14).height = 34.5;
    const breakdownBanner = ws.getCell('A14');
    breakdownBanner.value = 'CARTON BREAKDOWN';
    breakdownBanner.font = {
      name: 'Aptos',
      size: 11,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    breakdownBanner.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: navyHex },
    };
    breakdownBanner.alignment = { horizontal: 'center', vertical: 'center' };
    ws.getCell('A14').border = {
      left: { style: 'medium', color: { argb: navyHex } },
    };
    ws.getCell('H14').border = {
      right: { style: 'medium', color: { argb: navyHex } },
    };

    // Row 15: Table Header
    ws.getRow(15).height = 31.5;
    const headers = ['CARTON NO.', 'SIZE', 'QTY (PRS)', '', '', '', '', ''];
    for (let c = 1; c <= 8; c++) {
      const cell = ws.getCell(15, c);
      cell.value = headers[c - 1] || null;
      cell.font = {
        name: 'Aptos',
        size: c <= 3 ? 12 : 11,
        bold: true,
        color: { argb: 'FFFFFFFF' },
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: tealHex },
      };
      cell.alignment = { horizontal: 'center', vertical: 'center' };
      cell.border = {
        left:
          c === 1
            ? { style: 'medium', color: { argb: navyHex } }
            : c === 5 || c === 6 || c === 8
            ? { style: 'thin', color: { argb: 'FFFFFFFF' } }
            : undefined,
        right:
          c === 8
            ? { style: 'medium', color: { argb: navyHex } }
            : undefined,
      };
    }

    // Rows 16+: Carton Rows (1 row per carton, mixed cartons formatted as "10.5(3), 11(3)")
    lines.forEach((line, idx) => {
      const r = startDataRow + idx;
      const isLast = idx === lines.length - 1;
      const rowBg = idx % 2 === 1 ? zebraFill : 'FFFFFFFF';

      ws.getRow(r).height = 29.5;
      ws.getCell(r, 1).value = line.cartonNo;
      ws.getCell(r, 2).value = line.sizeDisplay;
      ws.getCell(r, 3).value = line.totalQty;

      ws.getCell(r, 1).numFmt = '0';
      ws.getCell(r, 2).numFmt = '@';
      ws.getCell(r, 3).numFmt = '#,##0';

      for (let c = 1; c <= 8; c++) {
        const cell = ws.getCell(r, c);
        cell.font = {
          name: 'Aptos',
          size: 12,
          bold: false,
          color: { argb: slateLabelText },
        };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: rowBg },
        };
        if (c <= 3) {
          cell.alignment = { horizontal: 'center', vertical: 'center' };
        }
        cell.border = {
          top: { style: 'hair', color: { argb: hairBorderHex } },
          bottom: isLast
            ? { style: 'medium', color: { argb: navyHex } }
            : undefined,
          left:
            c === 1
              ? { style: 'medium', color: { argb: navyHex } }
              : { style: 'hair', color: { argb: hairBorderHex } },
          right:
            c === 8
              ? { style: 'medium', color: { argb: navyHex } }
              : { style: 'hair', color: { argb: hairBorderHex } },
        };
      }
    });

    // Print setup matching Phiếu in_2.xlsx
    ws.pageSetup = {
      orientation: 'portrait',
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: '14:15',
    };
    ws.pageMargins = {
      left: 0.7,
      right: 0.7,
      top: 0.25,
      bottom: 0.75,
      header: 0.2,
      footer: 0.2,
    };
  }

  const out = await wb.xlsx.writeBuffer();
  return out as ArrayBuffer;
}