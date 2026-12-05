import ExcelJS from 'exceljs';
import {
  PPCartonRow,
  PPDatabaseRow,
  PPWorkspaceState,
  STANDARD_SIZES,
} from '@/types/pp';

function normalizeStr(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object' && 'text' in (val as Record<string, unknown>)) {
    return String((val as { text: unknown }).text ?? '').trim();
  }
  if (typeof val === 'object' && 'result' in (val as Record<string, unknown>)) {
    return String((val as { result: unknown }).result ?? '').trim();
  }
  return String(val).trim();
}

function normalizeNum(val: unknown): number {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'object' && 'result' in (val as Record<string, unknown>)) {
    return normalizeNum((val as { result: unknown }).result);
  }
  const cleaned = String(val).replace(/,/g, '').trim();
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeSizeLabel(raw: string): string {
  const s = raw.replace(/w$/i, '').trim();
  const num = Number(s);
  if (!Number.isNaN(num) && s !== '') {
    return String(num);
  }
  return s;
}

export async function parseSinglePPBuffer(
  buffer: ArrayBuffer,
  fileName: string
): Promise<{ dbRows: PPDatabaseRow[]; cartons: PPCartonRow[] }> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const sheet =
    workbook.getWorksheet('Template') ||
    workbook.worksheets[0];

  if (!sheet) {
    throw new Error(`Không tìm thấy sheet dữ liệu trong file ${fileName}`);
  }

  const style = normalizeStr(sheet.getCell('B3').value);
  const gender = normalizeStr(sheet.getCell('B4').value);
  const orderType = normalizeStr(sheet.getCell('B5').value);

  // Tìm dòng tiêu đề của bảng "Details packing list"
  let headerRowIdx = -1;
  sheet.eachRow((row, rowNumber) => {
    if (headerRowIdx !== -1) return;
    const c1 = normalizeStr(row.getCell(1).value).toLowerCase();
    const c2 = normalizeStr(row.getCell(2).value).toLowerCase();
    const c4 = normalizeStr(row.getCell(4).value).toLowerCase();
    if (
      (c1.includes('customer po') || c2.includes('factory po')) &&
      c4.includes('color')
    ) {
      headerRowIdx = rowNumber;
    }
  });

  if (headerRowIdx === -1) {
    throw new Error(
      `File ${fileName} không đúng mẫu Details packing list (không tìm thấy dòng tiêu đề Customer PO / Factory PO / COLOR).`
    );
  }

  const headerRow = sheet.getRow(headerRowIdx);
  const sizeColMap: { col: number; size: string }[] = [];
  let pairPerCartonCol = -1;
  let totalPairCol = -1;
  let totalCtnsCol = -1;

  headerRow.eachCell((cell, colNumber) => {
    const text = normalizeStr(cell.value);
    const lower = text.toLowerCase();

    if (lower.includes('pair per carton')) {
      pairPerCartonCol = colNumber;
    } else if (lower === 'total pair' || lower === 'total pairs') {
      totalPairCol = colNumber;
    } else if (lower === 'total ctns' || lower === 'total cartons') {
      totalCtnsCol = colNumber;
    } else if (colNumber >= 5) {
      const normalizedSize = normalizeSizeLabel(text);
      if (
        STANDARD_SIZES.includes(normalizedSize) ||
        /^\d+(\.5)?$/.test(normalizedSize)
      ) {
        sizeColMap.push({ col: colNumber, size: normalizedSize });
      }
    }
  });

  // Fallback vị trí cột chuẩn theo mẫu PP
  if (pairPerCartonCol === -1) pairPerCartonCol = 27;
  if (totalPairCol === -1) totalPairCol = 33;
  if (totalCtnsCol === -1) totalCtnsCol = 34;

  const groupedMap = new Map<string, PPDatabaseRow>();
  const cartonCounterByPo = new Map<string, number>();
  const cartons: PPCartonRow[] = [];
  const nowIso = new Date().toISOString();

  for (let r = headerRowIdx + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const factoryPo = normalizeStr(row.getCell(1).value); // Customer PO No. (VD: PO38OM002932)
    const wsvPo = normalizeStr(row.getCell(2).value);     // Factory PO Number (VD: WSV26060034A)
    const buyerItem = normalizeStr(row.getCell(3).value);
    const colorWay = normalizeStr(row.getCell(4).value);

    if (!wsvPo && !factoryPo) continue;
    if (
      wsvPo.toLowerCase().includes('total') ||
      factoryPo.toLowerCase().includes('total')
    ) {
      continue;
    }

    const rowCtns = Math.round(normalizeNum(row.getCell(totalCtnsCol).value));
    const pairPerCtn = Math.round(normalizeNum(row.getCell(pairPerCartonCol).value));
    const rowTotalPairs = Math.round(normalizeNum(row.getCell(totalPairCol).value));

    if (rowCtns <= 0 && rowTotalPairs <= 0) continue;

    // Xác định các size có số lượng trên dòng này
    const activeSizes: { size: string; perCtn: number }[] = [];
    for (const sc of sizeColMap) {
      const val = normalizeNum(row.getCell(sc.col).value);
      if (val > 0) {
        activeSizes.push({ size: sc.size, perCtn: val });
      }
    }

    const poKey = `${wsvPo}__${factoryPo}__${buyerItem}__${colorWay}`;
    let dbEntry = groupedMap.get(poKey);
    if (!dbEntry) {
      dbEntry = {
        id: `${poKey}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        wsvPo,
        factoryPo,
        buyerItem,
        colorWay,
        style,
        gender,
        orderType,
        totalCartons: 0,
        totalPairs: 0,
        sizeBreakdown: {},
        sourceFile: fileName,
        importedAt: nowIso,
      };
      groupedMap.set(poKey, dbEntry);
    }

    dbEntry.totalCartons += rowCtns;
    dbEntry.totalPairs += rowTotalPairs > 0 ? rowTotalPairs : rowCtns * pairPerCtn;

    for (const s of activeSizes) {
      const addedPairs = s.perCtn * rowCtns;
      dbEntry.sizeBreakdown[s.size] =
        (dbEntry.sizeBreakdown[s.size] || 0) + addedPairs;
    }

    // Sinh từng dòng thùng cho Phiếu in
    const counterKey = `${wsvPo}__${factoryPo}`;
    let currentCtnNo = cartonCounterByPo.get(counterKey) || 0;

    if (activeSizes.length === 1) {
      const single = activeSizes[0];
      const qtyEach = single.perCtn > 0 ? single.perCtn : pairPerCtn;
      for (let i = 0; i < rowCtns; i++) {
        currentCtnNo += 1;
        cartons.push({
          id: `${counterKey}_${currentCtnNo}_${Math.random().toString(36).slice(2, 6)}`,
          wsvPo,
          factoryPo,
          buyerItem,
          colorWay,
          style,
          gender,
          orderType,
          cartonNo: currentCtnNo,
          size: single.size,
          qtyPairs: qtyEach,
          sourceFile: fileName,
        });
      }
    } else if (activeSizes.length > 1) {
      // Thùng mix nhiều size: ghi rõ các size trong thùng
      const mixLabel = activeSizes
        .map((s) => `${s.size}(${s.perCtn})`)
        .join(', ');
      const totalInCtn = activeSizes.reduce((acc, s) => acc + s.perCtn, 0);
      for (let i = 0; i < rowCtns; i++) {
        currentCtnNo += 1;
        cartons.push({
          id: `${counterKey}_${currentCtnNo}_${Math.random().toString(36).slice(2, 6)}`,
          wsvPo,
          factoryPo,
          buyerItem,
          colorWay,
          style,
          gender,
          orderType,
          cartonNo: currentCtnNo,
          size: mixLabel,
          qtyPairs: totalInCtn || pairPerCtn,
          sourceFile: fileName,
        });
      }
    } else {
      for (let i = 0; i < rowCtns; i++) {
        currentCtnNo += 1;
        cartons.push({
          id: `${counterKey}_${currentCtnNo}_${Math.random().toString(36).slice(2, 6)}`,
          wsvPo,
          factoryPo,
          buyerItem,
          colorWay,
          style,
          gender,
          orderType,
          cartonNo: currentCtnNo,
          size: '-',
          qtyPairs: pairPerCtn,
          sourceFile: fileName,
        });
      }
    }

    cartonCounterByPo.set(counterKey, currentCtnNo);
  }

  return {
    dbRows: Array.from(groupedMap.values()),
    cartons,
  };
}

export function mergePPWorkspace(
  existing: PPWorkspaceState,
  incomingDb: PPDatabaseRow[],
  incomingCartons: PPCartonRow[]
): PPWorkspaceState {
  const replacedKeys = new Set(
    incomingDb.map((d) => `${d.wsvPo}__${d.factoryPo}`)
  );

  const keptDb = existing.databaseRows.filter(
    (d) => !replacedKeys.has(`${d.wsvPo}__${d.factoryPo}`)
  );
  const keptCartons = existing.cartonRows.filter(
    (c) => !replacedKeys.has(`${c.wsvPo}__${c.factoryPo}`)
  );

  const mergedDb = [...keptDb, ...incomingDb];
  const mergedCartons = [...keptCartons, ...incomingCartons];

  const firstItem = incomingDb[0] || mergedDb[0];
  return {
    databaseRows: mergedDb,
    cartonRows: mergedCartons,
    selectedWsvPo: firstItem ? firstItem.wsvPo : '',
    selectedFactoryPo: firstItem ? firstItem.factoryPo : '',
  };
}

export async function generatePhieuInWorkbook(params: {
  wsvPo: string;
  factoryPo: string;
  cartons: PPCartonRow[];
  masterRows: Record<string, unknown>[];
}): Promise<Uint8Array> {
  const { wsvPo, factoryPo, cartons, masterRows } = params;

  const sortedCartons = [...cartons].sort((a, b) => a.cartonNo - b.cartonNo);
  const first = sortedCartons[0];
  const buyerItem = first?.buyerItem || '';
  const colorWay = first?.colorWay || '';

  const totalCartons = sortedCartons.length;
  const totalPairs = sortedCartons.reduce((sum, c) => sum + c.qtyPairs, 0);
  const distinctSizes = new Set(sortedCartons.map((c) => c.size)).size;

  // Đối chiếu với sheet 2026: c8 = WSV' PO, c9 = ON' PO, c22 = QUANTITY (PRS), c23 = CARTON NO. (CTNS)
  const matchedMasterRows = masterRows.filter((r) => {
    const rWsv = String(r.c8 ?? '').trim();
    const rOn = String(r.c9 ?? '').trim();
    if (wsvPo && factoryPo) {
      return rWsv === wsvPo && rOn === factoryPo;
    }
    if (wsvPo) return rWsv === wsvPo;
    if (factoryPo) return rOn === factoryPo;
    return false;
  });

  let checkCartonsText = '';
  let checkPairsText = '';

  if (matchedMasterRows.length > 0) {
    const masterPairs = matchedMasterRows.reduce(
      (sum, r) => sum + normalizeNum(r.c22),
      0
    );
    const masterCartons = matchedMasterRows.reduce(
      (sum, r) => sum + normalizeNum(r.c23),
      0
    );
    // Khớp thì để trống, lệch mới hiện "CHECK"
    if (masterCartons !== totalCartons) {
      checkCartonsText = 'CHECK';
    }
    if (masterPairs !== totalPairs) {
      checkPairsText = 'CHECK';
    }
  }

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('PACKING LIST', {
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });

  ws.columns = [
    { width: 18 },
    { width: 22 },
    { width: 16 },
    { width: 6 },
    { width: 18 },
    { width: 22 },
  ];

  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FF1F2937' } },
    left: { style: 'thin', color: { argb: 'FF1F2937' } },
    bottom: { style: 'thin', color: { argb: 'FF1F2937' } },
    right: { style: 'thin', color: { argb: 'FF1F2937' } },
  };

  // Tiêu đề chính
  ws.mergeCells('A1:F1');
  const titleCell = ws.getCell('A1');
  titleCell.value = 'PACKING LIST';
  titleCell.font = { name: 'Arial', size: 16, bold: true };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 28;

  ws.mergeCells('A3:F3');
  const subTitleCell = ws.getCell('A3');
  subTitleCell.value = 'CARTON DETAIL  •  SHIPMENT PACKING RECORD';
  subTitleCell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF374151' } };
  subTitleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(3).height = 20;

  // Thông tin PO
  ws.getRow(5).height = 22;
  ws.getCell('A5').value = 'CUSTOMER PO';
  ws.getCell('A5').font = { name: 'Arial', size: 10, bold: true };
  ws.getCell('B5').value = factoryPo;
  ws.getCell('B5').font = { name: 'Arial', size: 11, bold: true };

  ws.getCell('E5').value = 'FACTORY PO';
  ws.getCell('E5').font = { name: 'Arial', size: 10, bold: true };
  ws.getCell('F5').value = wsvPo;
  ws.getCell('F5').font = { name: 'Arial', size: 11, bold: true };

  ws.getRow(7).height = 22;
  ws.getCell('A7').value = 'COLOR';
  ws.getCell('A7').font = { name: 'Arial', size: 10, bold: true };
  ws.getCell('B7').value = colorWay;
  ws.getCell('B7').font = { name: 'Arial', size: 10 };

  ws.getCell('E7').value = 'BUYER ITEM';
  ws.getCell('E7').font = { name: 'Arial', size: 10, bold: true };
  ws.getCell('F7').value = buyerItem;
  ws.getCell('F7').font = { name: 'Arial', size: 10, bold: true };

  // Tổng hợp & đối chiếu
  ws.getRow(9).height = 20;
  ws.getCell('A9').value = 'TOTAL SIZE';
  ws.getCell('A9').font = { name: 'Arial', size: 10, bold: true };
  ws.getCell('C9').value = distinctSizes;
  ws.getCell('C9').font = { name: 'Arial', size: 11, bold: true };
  ws.getCell('C9').alignment = { horizontal: 'center' };

  ws.getRow(10).height = 20;
  ws.getCell('A10').value = 'TOTAL CARTONS';
  ws.getCell('A10').font = { name: 'Arial', size: 10, bold: true };
  ws.getCell('C10').value = totalCartons;
  ws.getCell('C10').font = { name: 'Arial', size: 11, bold: true };
  ws.getCell('C10').alignment = { horizontal: 'center' };

  ws.getRow(11).height = 20;
  ws.getCell('A11').value = 'TOTAL PAIRS';
  ws.getCell('A11').font = { name: 'Arial', size: 10, bold: true };
  ws.getCell('C11').value = totalPairs;
  ws.getCell('C11').font = { name: 'Arial', size: 11, bold: true };
  ws.getCell('C11').alignment = { horizontal: 'center' };
  ws.getCell('E11').value = 'CHECKED BY: __________________';
  ws.getCell('E11').font = { name: 'Arial', size: 10, bold: true };

  ws.getRow(12).height = 20;
  ws.getCell('A12').value = 'CHECK CARTONS';
  ws.getCell('A12').font = { name: 'Arial', size: 10, bold: true };
  ws.getCell('C12').value = checkCartonsText;
  ws.getCell('C12').font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FFDC2626' } };
  ws.getCell('C12').alignment = { horizontal: 'center' };

  ws.getRow(13).height = 20;
  ws.getCell('A13').value = 'CHECK PAIRS';
  ws.getCell('A13').font = { name: 'Arial', size: 10, bold: true };
  ws.getCell('C13').value = checkPairsText;
  ws.getCell('C13').font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FFDC2626' } };
  ws.getCell('C13').alignment = { horizontal: 'center' };

  // Bảng chi tiết từng thùng
  ws.getRow(14).height = 22;
  ws.getCell('A14').value = 'CARTON BREAKDOWN';
  ws.getCell('A14').font = { name: 'Arial', size: 11, bold: true };

  const headerRow = ws.getRow(15);
  headerRow.height = 22;
  headerRow.getCell(1).value = 'CARTON NO.';
  headerRow.getCell(2).value = 'SIZE';
  headerRow.getCell(3).value = 'QTY (PRS)';

  for (let c = 1; c <= 3; c++) {
    const cell = headerRow.getCell(c);
    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF111827' },
    };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = thinBorder;
  }

  sortedCartons.forEach((item, index) => {
    const rowIdx = 16 + index;
    const row = ws.getRow(rowIdx);
    row.height = 20;

    row.getCell(1).value = item.cartonNo;
    row.getCell(2).value = Number.isNaN(Number(item.size))
      ? item.size
      : Number(item.size);
    row.getCell(3).value = item.qtyPairs;

    const isShaded = index % 2 === 1;
    for (let c = 1; c <= 3; c++) {
      const cell = row.getCell(c);
      cell.font = { name: 'Arial', size: 10, bold: c === 1 };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = thinBorder;
      if (isShaded) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFE5E7EB' },
        };
      }
    }
  });

  const buffer = await wb.xlsx.writeBuffer();
  return new Uint8Array(buffer);
}