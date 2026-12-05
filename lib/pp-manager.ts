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
  if (typeof val === 'object' && 'text' in (val as Record<string, unknown>)) {
    return String((val as { text?: unknown }).text ?? '').trim();
  }
  if (typeof val === 'object' && 'result' in (val as Record<string, unknown>)) {
    return String((val as { result?: unknown }).result ?? '').trim();
  }
  return String(val).trim();
}

function cleanNum(val: unknown): number {
  if (typeof val === 'number' && !Number.isNaN(val)) return val;
  if (typeof val === 'object' && val !== null && 'result' in (val as Record<string, unknown>)) {
    const res = Number((val as { result?: unknown }).result);
    return Number.isNaN(res) ? 0 : res;
  }
  const parsed = Number(String(val ?? '').replace(/,/g, '').trim());
  return Number.isNaN(parsed) ? 0 : parsed;
}

function normalizeHeader(val: unknown): string {
  return cleanStr(val).toLowerCase().replace(/\s+/g, ' ');
}

function normalizeSizeLabel(val: unknown): string {
  const raw = cleanStr(val);
  if (!raw) return '';
  const num = Number(raw);
  if (!Number.isNaN(num)) {
    return Number.isInteger(num) ? String(num) : String(num);
  }
  return raw;
}

export function isMasterPlanWorkbook(workbook: ExcelJS.Workbook): boolean {
  const sheet2026 = workbook.getWorksheet('2026');
  if (sheet2026) return true;
  for (const ws of workbook.worksheets) {
    for (let r = 1; r <= Math.min(10, ws.rowCount); r++) {
      const row = ws.getRow(r);
      let hasWsv = false;
      let hasOn = false;
      row.eachCell((cell) => {
        const text = normalizeHeader(cell.value);
        if (text.includes("wsv' po") || text === 'wsv po') hasWsv = true;
        if (text.includes("on' po") || text === 'on po') hasOn = true;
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
          if (normalizeHeader(c.value).includes("wsv' po")) found = true;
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
      else if (h.includes("on' po") || h === 'on po' || h === 'customer po') tempMap.factoryPo = colNumber;
      else if (h === 'buyer item') tempMap.buyerItem = colNumber;
      else if (h === 'color way' || h === 'color') tempMap.colorWay = colNumber;
      else if (h === 'model') tempMap.model = colNumber;
      else if (h === 'etd') tempMap.etd = colNumber;
      else if (h.includes('quantity') && h.includes('prs')) tempMap.totalPairs = colNumber;
      else if (h.includes('carton') && h.includes('ctn')) tempMap.totalCtns = colNumber;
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
    if (!wsvPo && !factoryPo) continue;

    const buyerItem = colMap.buyerItem ? cleanStr(row.getCell(colMap.buyerItem).value) : '';
    const colorWay = colMap.colorWay ? cleanStr(row.getCell(colMap.colorWay).value) : '';
    const model = colMap.model ? cleanStr(row.getCell(colMap.model).value) : '';
    const etd = colMap.etd ? cleanStr(row.getCell(colMap.etd).value) : '';
    const totalPairs = colMap.totalPairs ? cleanNum(row.getCell(colMap.totalPairs).value) : 0;
    const totalCtns = colMap.totalCtns ? cleanNum(row.getCell(colMap.totalCtns).value) : 0;

    const key = `${wsvPo}__${factoryPo}`;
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
    workbook.getWorksheet('Template') ||
    workbook.worksheets.find((ws) => {
      for (let r = 1; r <= Math.min(25, ws.rowCount); r++) {
        let hasCustomer = false;
        let hasColor = false;
        ws.getRow(r).eachCell((cell) => {
          const t = normalizeHeader(cell.value);
          if (t.includes('customer po')) hasCustomer = true;
          if (t === 'color' || t === 'color way') hasColor = true;
        });
        if (hasCustomer && hasColor) return true;
      }
      return false;
    });

  if (!templateSheet) {
    throw new Error(
      lang === 'vi'
        ? `File "${fileName}" không đúng mẫu PP chi tiết (không tìm thấy bảng Customer PO / Factory PO / COLOR). Nếu đây là file tổng, hãy dùng nút "Import".`
        : `File "${fileName}" is not a detail PP template (missing Customer PO / Factory PO / COLOR headers). If this is the master file, use the "Import" button.`
    );
  }

  let detailHeaderRow = -1;
  for (let r = 1; r <= Math.min(30, templateSheet.rowCount); r++) {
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
        ? `File "${fileName}" thiếu dòng tiêu đề Details packing list.`
        : `File "${fileName}" is missing the Details packing list header row.`
    );
  }

  const headerRow = templateSheet.getRow(detailHeaderRow);
  let colCustomerPo = 1;
  let colFactoryPo = 2;
  let colBuyerItem = 3;
  let colColor = 4;
  let colTotalPair = -1;
  let colTotalCtns = -1;
  let colFirstCtn = -1;
  let colLastCtn = -1;
  const sizeCols: { col: number; size: string }[] = [];

  headerRow.eachCell((cell, colNumber) => {
    const raw = cleanStr(cell.value);
    const norm = normalizeHeader(raw);
    if (norm.includes('customer po')) colCustomerPo = colNumber;
    else if (norm.includes('factory po')) colFactoryPo = colNumber;
    else if (norm.includes('buyer item')) colBuyerItem = colNumber;
    else if (norm === 'color' || norm === 'color way') colColor = colNumber;
    else if (norm === 'total pair' || norm === 'total pairs') colTotalPair = colNumber;
    else if (norm === 'total ctns' || norm === 'total carton') colTotalCtns = colNumber;
    else if (norm.includes('first carton')) colFirstCtn = colNumber;
    else if (norm.includes('last carton')) colLastCtn = colNumber;
    else {
      const sz = normalizeSizeLabel(raw);
      if (STANDARD_SIZES.includes(sz)) {
        sizeCols.push({ col: colNumber, size: sz });
      }
    }
  });

  const databaseRows: PPDatabaseRow[] = [];
  const cartonRowsByPo: Record<string, PPCartonRow[]> = {};

  for (let r = detailHeaderRow + 1; r <= templateSheet.rowCount; r++) {
    const row = templateSheet.getRow(r);
    const factoryPo = cleanStr(row.getCell(colCustomerPo).value);
    const wsvPo = cleanStr(row.getCell(colFactoryPo).value);
    if (!wsvPo && !factoryPo) continue;

    const buyerItem = cleanStr(row.getCell(colBuyerItem).value);
    const colorWay = cleanStr(row.getCell(colColor).value);

    const sizeQty: Record<string, number> = {};
    let rowPairsSum = 0;
    for (const sc of sizeCols) {
      const q = cleanNum(row.getCell(sc.col).value);
      if (q > 0) {
        sizeQty[sc.size] = (sizeQty[sc.size] || 0) + q;
        rowPairsSum += q;
      }
    }

    const totalPairs = colTotalPair > 0 ? cleanNum(row.getCell(colTotalPair).value) || rowPairsSum : rowPairsSum;
    const firstCarton = colFirstCtn > 0 ? cleanNum(row.getCell(colFirstCtn).value) : 0;
    const lastCarton = colLastCtn > 0 ? cleanNum(row.getCell(colLastCtn).value) : 0;
    const totalCtns =
      colTotalCtns > 0
        ? cleanNum(row.getCell(colTotalCtns).value)
        : firstCarton > 0 && lastCarton >= firstCarton
          ? lastCarton - firstCarton + 1
          : 0;

    if (totalPairs === 0 && totalCtns === 0) continue;

    databaseRows.push({
      id: `${wsvPo}__${factoryPo}__${r}`,
      wsvPo,
      factoryPo,
      buyerItem,
      colorWay,
      sizeQty,
      totalPairs,
      totalCtns,
      firstCarton,
      lastCarton,
      sourceFile: fileName,
    });

    const poKey = `${wsvPo}__${factoryPo}`;
    if (!cartonRowsByPo[poKey]) cartonRowsByPo[poKey] = [];

    const activeSizes = Object.entries(sizeQty).filter(([, q]) => q > 0);
    if (firstCarton > 0 && lastCarton >= firstCarton && activeSizes.length === 1) {
      const [sz, totalSzPairs] = activeSizes[0];
      const ctnCount = lastCarton - firstCarton + 1;
      const perCtn = ctnCount > 0 ? Math.round(totalSzPairs / ctnCount) : totalSzPairs;
      for (let c = firstCarton; c <= lastCarton; c++) {
        cartonRowsByPo[poKey].push({
          cartonNo: c,
          size: sz,
          qty: perCtn,
        });
      }
    } else if (activeSizes.length > 0) {
      let cNo = cartonRowsByPo[poKey].length + 1;
      for (const [sz, q] of activeSizes) {
        cartonRowsByPo[poKey].push({
          cartonNo: cNo++,
          size: sz,
          qty: q,
        });
      }
    }
  }

  for (const key of Object.keys(cartonRowsByPo)) {
    cartonRowsByPo[key].sort((a, b) => a.cartonNo - b.cartonNo);
  }

  return { databaseRows, cartonRowsByPo };
}

export function mergePPWorkspace(
  current: PPWorkspaceState,
  incoming: {
    databaseRows?: PPDatabaseRow[];
    cartonRowsByPo?: Record<string, PPCartonRow[]>;
    masterRecords?: MasterPORecord[];
  }
): PPWorkspaceState {
  const nextDb = [...(current.databaseRows || [])];
  const nextCartons = { ...(current.cartonRowsByPo || {}) };
  const masterMap = new Map<string, MasterPORecord>();

  for (const m of current.masterRecords || []) {
    masterMap.set(`${m.wsvPo}__${m.factoryPo}`, m);
  }
  for (const m of incoming.masterRecords || []) {
    masterMap.set(`${m.wsvPo}__${m.factoryPo}`, m);
  }

  if (incoming.databaseRows && incoming.databaseRows.length > 0) {
    const incomingPoKeys = new Set(
      incoming.databaseRows.map((r) => `${r.wsvPo}__${r.factoryPo}`)
    );
    const filteredOld = nextDb.filter(
      (r) => !incomingPoKeys.has(`${r.wsvPo}__${r.factoryPo}`)
    );
    nextDb.splice(0, nextDb.length, ...filteredOld, ...incoming.databaseRows);
  }

  if (incoming.cartonRowsByPo) {
    for (const [k, rows] of Object.entries(incoming.cartonRowsByPo)) {
      nextCartons[k] = rows;
    }
  }

  return {
    ...current,
    databaseRows: nextDb,
    cartonRowsByPo: nextCartons,
    masterRecords: Array.from(masterMap.values()),
    updatedAt: new Date().toISOString(),
  };
}

function buildSafeSheetName(raw: string, usedNames: Set<string>): string {
  const cleaned = raw.replace(/[\\/*?:[\]]/g, '_').slice(0, 28) || 'PACKING LIST';
  let candidate = cleaned;
  let counter = 2;
  while (usedNames.has(candidate)) {
    candidate = `${cleaned.slice(0, 24)}_${counter++}`;
  }
  usedNames.add(candidate);
  return candidate;
}

export async function generatePhieuInWorkbook(
  items: {
    wsvPo: string;
    factoryPo: string;
    buyerItem: string;
    colorWay: string;
    cartons: PPCartonRow[];
  }[]
): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  const usedSheetNames = new Set<string>();

  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx];
    const sheetTitle =
      items.length === 1
        ? 'PACKING LIST'
        : buildSafeSheetName(item.wsvPo || `PO_${idx + 1}`, usedSheetNames);

    const ws = workbook.addWorksheet(sheetTitle);
    ws.columns = [
      { width: 16 },
      { width: 22 },
      { width: 12 },
      { width: 3 },
      { width: 15 },
      { width: 18 },
      { width: 13 },
      { width: 13 },
    ];

    ws.mergeCells('A1:H2');
    const titleCell = ws.getCell('A1');
    titleCell.value = 'PACKING LIST';
    titleCell.font = { name: 'Calibri', size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
    titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF14263D' } };
    titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

    ws.mergeCells('A3:H3');
    const subCell = ws.getCell('A3');
    subCell.value = 'CARTON DETAIL  •  SHIPMENT PACKING RECORD';
    subCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF087E8B' } };
    subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

    const metaRows: [number, string, string, string, string][] = [
      [5, 'CUSTOMER PO', item.factoryPo, 'FACTORY PO', item.wsvPo],
      [7, 'COLOR', item.colorWay, 'BUYER ITEM', item.buyerItem],
    ];

    for (const [r, lbl1, val1, lbl2, val2] of metaRows) {
      ws.mergeCells(`B${r}:C${r}`);
      ws.mergeCells(`F${r}:H${r}`);
      const cA = ws.getCell(`A${r}`);
      const cB = ws.getCell(`B${r}`);
      const cE = ws.getCell(`E${r}`);
      const cF = ws.getCell(`F${r}`);

      cA.value = lbl1;
      cA.font = { bold: true, size: 10 };
      cA.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };

      cB.value = val1;
      cB.font = { bold: true, size: 10 };
      cB.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };

      cE.value = lbl2;
      cE.font = { bold: true, size: 10 };
      cE.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };

      cF.value = val2;
      cF.font = { bold: true, size: 10 };
      cF.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
    }

    const distinctSizes = new Set(item.cartons.map((c) => c.size).filter(Boolean)).size;
    const endDataRow = Math.max(16, 15 + item.cartons.length);

    ws.getCell('A9').value = 'TOTAL SIZE';
    ws.getCell('A9').font = { bold: true, size: 10 };
    ws.getCell('C9').value = distinctSizes;
    ws.getCell('C9').font = { bold: true, size: 10 };

    ws.getCell('A10').value = 'TOTAL CARTONS';
    ws.getCell('A10').font = { bold: true, size: 10 };
    ws.getCell('C10').value = { formula: `COUNT(A16:A${endDataRow})` };
    ws.getCell('C10').font = { bold: true, size: 10 };

    ws.getCell('A11').value = 'TOTAL PAIRS';
    ws.getCell('A11').font = { bold: true, size: 10 };
    ws.getCell('C11').value = { formula: `SUM(C16:C${endDataRow})` };
    ws.getCell('C11').font = { bold: true, size: 10 };
    ws.getCell('E11').value = 'CHECKED BY: __________________';

    ws.getCell('A12').value = 'CHECK CARTONS';
    ws.getCell('A12').font = { bold: true, size: 10 };
    ws.getCell('A13').value = 'CHECK PAIRS';
    ws.getCell('A13').font = { bold: true, size: 10 };

    ws.mergeCells('A14:H14');
    const secCell = ws.getCell('A14');
    secCell.value = 'CARTON BREAKDOWN';
    secCell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    secCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF14263D' } };

    const headers = ['CARTON NO.', 'SIZE', 'QTY (PRS)'];
    headers.forEach((h, i) => {
      const cell = ws.getCell(15, i + 1);
      cell.value = h;
      cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF087E8B' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    });

    item.cartons.forEach((c, rIdx) => {
      const rowNum = 16 + rIdx;
      const isStriped = rIdx % 2 === 1;
      const fillArgb = isStriped ? 'FFF2F4F7' : 'FFFFFFFF';
      const vals: (string | number)[] = [c.cartonNo, Number(c.size) || c.size, c.qty];
      vals.forEach((v, cIdx) => {
        const cell = ws.getCell(rowNum, cIdx + 1);
        cell.value = v;
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillArgb } };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        };
      });
    });
  }

  const out = await workbook.xlsx.writeBuffer();
  return out as ArrayBuffer;
}