'use client';

import React, { useMemo, useRef, useState } from 'react';
import ExcelJS from 'exceljs';
import {
  CloudUpload,
  Download,
  FileSpreadsheet,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  generatePPFinalWorkbook,
  mergePPWorkspace,
  parseSinglePPBuffer,
} from '@/lib/pp-manager';
import {
  EMPTY_PP_WORKSPACE,
  PPCartonRow,
  PPDatabaseRow,
  PPWorkspaceState,
  STANDARD_SIZES,
} from '@/types/pp';

interface PPPackingWorkspaceProps {
  ppWorkspace: PPWorkspaceState;
  masterRows: Record<string, unknown>[];
  onSavePPWorkspace: (nextState: PPWorkspaceState) => Promise<void>;
  isAdmin?: boolean;
  language?: 'EN' | 'VI';
  hasUnsyncedLocalData?: boolean;
}

const poKeyOf = (wsvPo: string, factoryPo: string) =>
  `${String(wsvPo || '').trim().toUpperCase()}__${String(factoryPo || '').trim().toUpperCase()}`;

function getCellPrimitive(val: ExcelJS.CellValue): string | number {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string' || typeof val === 'number') return val;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'object') {
    if ('result' in val && val.result !== undefined && val.result !== null) {
      return getCellPrimitive(val.result as ExcelJS.CellValue);
    }
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((t) => t.text || '').join('');
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text;
    }
  }
  return '';
}

async function parseMasterPlanBuffer(
  buffer: ArrayBuffer,
  fileName: string
): Promise<Record<string, unknown>[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  const ws =
    wb.worksheets.find((sheet) => sheet.name.trim() === '2026') ||
    wb.worksheets[0];
  if (!ws) return [];

  const raw: (string | number)[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const maxCol = Math.max(row.cellCount, 25);
    const cells: (string | number)[] = [];
    for (let c = 1; c <= maxCol; c++) {
      cells.push(getCellPrimitive(row.getCell(c).value));
    }
    raw.push(cells);
  });

  if (raw.length < 2) return [];

  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(10, raw.length); i++) {
    const joined = raw[i].map((c) => String(c || '').toUpperCase()).join('|');
    if (
      joined.includes('WSV') ||
      joined.includes('FACTORY PO') ||
      joined.includes('PRS')
    ) {
      headerRowIdx = i;
      break;
    }
  }

  const headers = raw[headerRowIdx].map((h) =>
    String(h || '')
      .trim()
      .toUpperCase()
  );

  const findCol = (patterns: string[], fallbackIdx: number) => {
    const idx = headers.findIndex((h) =>
      patterns.some((p) => h === p || h.includes(p))
    );
    return idx >= 0 ? idx : fallbackIdx;
  };

  const colWsv = findCol(['WSV PO', 'FACTORY PO', 'WSV'], 7);
  const colOn = findCol(["ON'S PO", 'ON PO', 'BUYER PO', 'CUSTOMER PO'], 8);
  const colSku = findCol(['BUYER ITEM', 'SKU', 'STYLE', 'ARTICLE'], 9);
  const colColor = findCol(['COLOR WAY', 'COLORWAY', 'COLOR'], 10);
  const colPairs = findCol(['PRS', 'PAIRS', 'TOTAL QTY', 'QTY'], 21);
  const colCtns = findCol(['CTNS', 'CARTONS', 'TOTAL CTN'], 22);

  const out: Record<string, unknown>[] = [];
  for (let r = headerRowIdx + 1; r < raw.length; r++) {
    const row = raw[r];
    if (!row) continue;
    const wsvPo = String(row[colWsv] || '').trim();
    const factoryPo = String(row[colOn] || '').trim();
    if (!wsvPo && !factoryPo) continue;
    if (/^(TOTAL|SUBTOTAL)/i.test(wsvPo) || /^(TOTAL|SUBTOTAL)/i.test(factoryPo)) {
      continue;
    }
    const pairs = Number(row[colPairs] || 0) || 0;
    const ctns = Number(row[colCtns] || 0) || 0;
    out.push({
      c8: wsvPo,
      c9: factoryPo,
      c10: String(row[colSku] || '').trim(),
      c11: String(row[colColor] || '').trim(),
      c22: pairs,
      c23: ctns,
      sourceFile: fileName,
    });
  }
  return out;
}

export default function PPPackingWorkspace({
  ppWorkspace,
  masterRows,
  onSavePPWorkspace,
  isAdmin = false,
  language = 'EN',
  hasUnsyncedLocalData = false,
}: PPPackingWorkspaceProps) {
  const masterInputRef = useRef<HTMLInputElement | null>(null);
  const ppInputRef = useRef<HTMLInputElement | null>(null);

  const [isImporting, setIsImporting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [previewKey, setPreviewKey] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const vi = language === 'VI';

  // Set of PO keys that actually have PP carton rows imported
  const ppCartonKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const c of ppWorkspace.cartonRows || []) {
      const k = poKeyOf(c.wsvPo, c.factoryPo);
      if (k !== '__') keys.add(k);
    }
    return keys;
  }, [ppWorkspace.cartonRows]);

  // Role-based PO list:
  // - Admin sees all rows (including "Master only" rows without PP yet)
  // - User ONLY sees POs that already have PP data imported
  const roleDatabaseRows = useMemo(() => {
    const all = ppWorkspace.databaseRows || [];
    if (isAdmin) return all;
    return all.filter((d) => {
      const k = poKeyOf(d.wsvPo, d.factoryPo);
      return ppCartonKeys.has(k) && d.checkStatus !== 'Master only';
    });
  }, [ppWorkspace.databaseRows, isAdmin, ppCartonKeys]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return roleDatabaseRows;
    return roleDatabaseRows.filter((d) =>
      [d.wsvPo, d.factoryPo, d.buyerItem, d.colorWay, d.sourceFile, d.checkStatus]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [roleDatabaseRows, searchQuery]);

  const activePreviewKey = useMemo(() => {
    if (
      previewKey &&
      roleDatabaseRows.some((d) => poKeyOf(d.wsvPo, d.factoryPo) === previewKey)
    ) {
      return previewKey;
    }
    if (ppWorkspace.selectedWsvPo || ppWorkspace.selectedFactoryPo) {
      const savedKey = poKeyOf(
        ppWorkspace.selectedWsvPo,
        ppWorkspace.selectedFactoryPo
      );
      if (
        roleDatabaseRows.some((d) => poKeyOf(d.wsvPo, d.factoryPo) === savedKey)
      ) {
        return savedKey;
      }
    }
    const first = roleDatabaseRows[0];
    return first ? poKeyOf(first.wsvPo, first.factoryPo) : '';
  }, [
    previewKey,
    roleDatabaseRows,
    ppWorkspace.selectedWsvPo,
    ppWorkspace.selectedFactoryPo,
  ]);

  const activeDbRow = useMemo(
    () =>
      roleDatabaseRows.find(
        (d) => poKeyOf(d.wsvPo, d.factoryPo) === activePreviewKey
      ) || null,
    [roleDatabaseRows, activePreviewKey]
  );

  const activeCartons = useMemo(() => {
    if (!activePreviewKey) return [];
    return (ppWorkspace.cartonRows || []).filter(
      (c) => poKeyOf(c.wsvPo, c.factoryPo) === activePreviewKey
    );
  }, [ppWorkspace.cartonRows, activePreviewKey]);

  const activeSizeColumns = useMemo(() => {
    const nonZero = STANDARD_SIZES.filter((sz) =>
      activeCartons.some((c) => Number(c.sizeQuantities?.[sz] || 0) > 0)
    );
    return nonZero.length > 0 ? nonZero : STANDARD_SIZES.slice(0, 12);
  }, [activeCartons]);

  const visibleKeySet = useMemo(
    () => new Set(filteredRows.map((d) => poKeyOf(d.wsvPo, d.factoryPo))),
    [filteredRows]
  );

  const validSelectedKeys = useMemo(
    () =>
      selectedKeys.filter((k) =>
        roleDatabaseRows.some((d) => poKeyOf(d.wsvPo, d.factoryPo) === k)
      ),
    [selectedKeys, roleDatabaseRows]
  );

  const allVisibleChecked =
    filteredRows.length > 0 &&
    filteredRows.every((d) =>
      validSelectedKeys.includes(poKeyOf(d.wsvPo, d.factoryPo))
    );

  const toggleSelectAllVisible = () => {
    if (allVisibleChecked) {
      setSelectedKeys((prev) => prev.filter((k) => !visibleKeySet.has(k)));
    } else {
      const next = new Set(validSelectedKeys);
      for (const d of filteredRows) {
        next.add(poKeyOf(d.wsvPo, d.factoryPo));
      }
      setSelectedKeys(Array.from(next));
    }
  };

  const toggleSelectRow = (key: string) => {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  // Import Master Packing Plan (.xlsx) -> creates/updates Master rows and checks against existing PP rows
  const handleImportMasterFiles = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length || !isAdmin) return;

    setIsImporting(true);
    setErrorMessage('');
    setStatusMessage('');

    try {
      const importedMasterRows: Record<string, unknown>[] = [];
      for (const file of files) {
        const buf = await file.arrayBuffer();
        const rows = await parseMasterPlanBuffer(buf, file.name);
        importedMasterRows.push(...rows);
      }

      if (!importedMasterRows.length) {
        throw new Error(
          vi
            ? 'Không tìm thấy dữ liệu PO hợp lệ trong file Master Excel.'
            : 'No valid PO rows found in the selected Master Excel file.'
        );
      }

      const dbMap = new Map<string, PPDatabaseRow>();
      for (const existing of ppWorkspace.databaseRows || []) {
        dbMap.set(poKeyOf(existing.wsvPo, existing.factoryPo), { ...existing });
      }

      for (const m of importedMasterRows) {
        const wsvPo = String(m.c8 || '').trim();
        const factoryPo = String(m.c9 || '').trim();
        const key = poKeyOf(wsvPo, factoryPo);
        if (key === '__') continue;

        const masterPairs = Number(m.c22 || 0);
        const masterCtns = Number(m.c23 || 0);
        const existing = dbMap.get(key);
        const hasPp = ppCartonKeys.has(key);

        if (existing && hasPp) {
          const mismatch =
            (masterCtns > 0 && existing.totalCartons !== masterCtns) ||
            (masterPairs > 0 && existing.totalPairs !== masterPairs);
          dbMap.set(key, {
            ...existing,
            buyerItem: existing.buyerItem || String(m.c10 || ''),
            colorWay: existing.colorWay || String(m.c11 || ''),
            checkStatus: mismatch ? 'CHECK' : '',
          });
        } else {
          dbMap.set(key, {
            wsvPo,
            factoryPo,
            buyerItem: String(m.c10 || ''),
            colorWay: String(m.c11 || ''),
            totalCartons: masterCtns,
            totalPairs: masterPairs,
            checkStatus: 'Master only',
            sourceFile: String(m.sourceFile || files[0].name),
          });
        }
      }

      const nextDbRows = Array.from(dbMap.values());
      const first = nextDbRows[0];
      const nextState: PPWorkspaceState = {
        ...ppWorkspace,
        databaseRows: nextDbRows,
        selectedWsvPo: ppWorkspace.selectedWsvPo || first?.wsvPo || '',
        selectedFactoryPo: ppWorkspace.selectedFactoryPo || first?.factoryPo || '',
        updatedAt: new Date().toISOString(),
      };

      await onSavePPWorkspace(nextState);
      setStatusMessage(
        vi
          ? `Đã nhập ${importedMasterRows.length} PO từ file Master và đồng bộ lên hệ thống.`
          : `Imported ${importedMasterRows.length} PO(s) from Master file and synced to server.`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : vi
          ? 'Lỗi khi nhập file Master.'
          : 'Failed to import Master file.'
      );
    } finally {
      setIsImporting(false);
    }
  };

  // Multi-file PP Import (+ Import PP)
  const handleImportPPFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length || !isAdmin) return;

    setIsImporting(true);
    setErrorMessage('');
    setStatusMessage('');

    try {
      const parsedBatch = [];
      for (const file of files) {
        const buf = await file.arrayBuffer();
        const parsed = parseSinglePPBuffer(buf, file.name);
        parsedBatch.push(parsed);
      }

      // Combine portal masterRows with any Master-only rows already imported in ppWorkspace
      const combinedMasterRows: Record<string, unknown>[] = [...masterRows];
      for (const d of ppWorkspace.databaseRows || []) {
        combinedMasterRows.push({
          c8: d.wsvPo,
          c9: d.factoryPo,
          c10: d.buyerItem,
          c11: d.colorWay,
          c22: d.totalPairs,
          c23: d.totalCartons,
        });
      }

      const merged = mergePPWorkspace(
        ppWorkspace,
        parsedBatch,
        combinedMasterRows
      );

      await onSavePPWorkspace(merged);
      if (parsedBatch[0]) {
        setPreviewKey(
          poKeyOf(parsedBatch[0].header.wsvPo, parsedBatch[0].header.factoryPo)
        );
      }
      setStatusMessage(
        vi
          ? `Đã nhập ${files.length} file PP và lưu lên hệ thống.`
          : `Imported ${files.length} PP file(s) and synced to server.`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : vi
          ? 'Lỗi khi nhập file PP.'
          : 'Failed to import PP files.'
      );
    } finally {
      setIsImporting(false);
    }
  };

  const handleClearData = async () => {
    if (!isAdmin) return;
    setErrorMessage('');
    setStatusMessage('');
    setSelectedKeys([]);
    setPreviewKey('');
    await onSavePPWorkspace({
      ...EMPTY_PP_WORKSPACE,
      updatedAt: new Date().toISOString(),
    });
    setStatusMessage(
      vi ? 'Đã xóa toàn bộ dữ liệu PP.' : 'Cleared all PP & database data.'
    );
  };

  const handleExportPackingList = async () => {
    const targetRows =
      validSelectedKeys.length > 0
        ? roleDatabaseRows.filter((d) =>
            validSelectedKeys.includes(poKeyOf(d.wsvPo, d.factoryPo))
          )
        : activeDbRow
        ? [activeDbRow]
        : [];

    if (!targetRows.length) {
      setErrorMessage(
        vi
          ? 'Vui lòng chọn ít nhất một PO đã có PP để xuất Packing List.'
          : 'Please select at least one PO with PP data to export.'
      );
      return;
    }

    setIsExporting(true);
    setErrorMessage('');
    try {
      const targetKeySet = new Set(
        targetRows.map((d) => poKeyOf(d.wsvPo, d.factoryPo))
      );
      const exportState: PPWorkspaceState = {
        ...ppWorkspace,
        databaseRows: targetRows,
        cartonRows: (ppWorkspace.cartonRows || []).filter((c) =>
          targetKeySet.has(poKeyOf(c.wsvPo, c.factoryPo))
        ),
        selectedWsvPo: targetRows[0].wsvPo,
        selectedFactoryPo: targetRows[0].factoryPo,
      };

      const bytes = generatePPFinalWorkbook(exportState);
      const blob = new Blob([bytes], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        targetRows.length === 1
          ? `Packing_List_${targetRows[0].wsvPo}_${targetRows[0].factoryPo}.xlsx`
          : `Packing_List_${targetRows.length}_POs.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : vi
          ? 'Lỗi khi xuất file Packing List.'
          : 'Failed to export Packing List.'
      );
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Toolbar (No duplicate page headings) */}
      <section className="panel">
        <div className="panel-body flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
            {isAdmin && (
              <>
                <input
                  ref={masterInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  multiple
                  className="hidden"
                  onChange={handleImportMasterFiles}
                />
                <button
                  type="button"
                  disabled={isImporting}
                  onClick={() => masterInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <Upload size={15} />
                  {vi ? '+ Nhập Master' : '+ Import'}
                </button>

                <input
                  ref={ppInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  multiple
                  className="hidden"
                  onChange={handleImportPPFiles}
                />
                <button
                  type="button"
                  disabled={isImporting}
                  onClick={() => ppInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <FileSpreadsheet size={15} />
                  {vi ? '+ Nhập PP' : '+ Import PP'}
                </button>
              </>
            )}

            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search
                size={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  vi
                    ? 'Tìm WSV PO, ON PO, Buyer Item, Color...'
                    : 'Search WSV PO, ON PO, Buyer Item, Color...'
                }
                className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-9 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && hasUnsyncedLocalData && (
              <button
                type="button"
                disabled={isImporting}
                onClick={() => onSavePPWorkspace(ppWorkspace)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-amber-700 disabled:opacity-50"
              >
                <CloudUpload size={15} />
                {vi
                  ? `Đồng bộ lên Server (${ppWorkspace.databaseRows.length} PO)`
                  : `Sync to Server (${ppWorkspace.databaseRows.length} POs)`}
              </button>
            )}

            {isAdmin && (
              <button
                type="button"
                disabled={isImporting || roleDatabaseRows.length === 0}
                onClick={handleClearData}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-red-50 hover:text-red-700 hover:border-red-300 disabled:opacity-50"
              >
                <Trash2 size={15} />
                {vi ? 'Xóa dữ liệu' : 'Clear Data'}
              </button>
            )}

            <button
              type="button"
              disabled={isExporting || roleDatabaseRows.length === 0}
              onClick={handleExportPackingList}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <Download size={15} />
              {vi ? 'Xuất Packing List' : 'Export Packing List'}
              {validSelectedKeys.length > 0 ? ` (${validSelectedKeys.length})` : ''}
            </button>
          </div>
        </div>

        {(statusMessage || errorMessage) && (
          <div className="px-4 pb-3">
            {statusMessage && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                {statusMessage}
              </div>
            )}
            {errorMessage && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                {errorMessage}
              </div>
            )}
          </div>
        )}
      </section>

      {/* PO & PP Database Table */}
      <section className="panel">
        <div className="panel-body">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900">
              {vi
                ? `Cơ sở dữ liệu PO & PP (${roleDatabaseRows.length})`
                : `PO & PP Database (${roleDatabaseRows.length})`}
            </h3>
            <span className="text-xs text-slate-500">
              {vi
                ? `Hiển thị ${filteredRows.length} / ${roleDatabaseRows.length} PO`
                : `Showing ${filteredRows.length} / ${roleDatabaseRows.length} POs`}
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  <th className="w-10 px-3 py-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={allVisibleChecked}
                      onChange={toggleSelectAllVisible}
                      aria-label="Select all visible POs"
                      className="h-4 w-4 rounded border-slate-300"
                    />
                  </th>
                  <th className="px-3 py-2.5">WSV PO</th>
                  <th className="px-3 py-2.5">ON PO</th>
                  <th className="px-3 py-2.5">Buyer Item</th>
                  <th className="px-3 py-2.5">Color Way</th>
                  <th className="px-3 py-2.5 text-right">CTNS</th>
                  <th className="px-3 py-2.5 text-right">PAIRS</th>
                  <th className="px-3 py-2.5 text-center">CHECK</th>
                  <th className="px-3 py-2.5">Source File</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-4 py-10 text-center text-sm text-slate-500"
                    >
                      {isAdmin
                        ? vi
                          ? 'Chưa có dữ liệu PO. Hãy bấm "+ Nhập Master" hoặc "+ Nhập PP" để tải file lên.'
                          : 'No PO data available yet. Click "+ Import" or "+ Import PP" to upload files.'
                        : vi
                        ? 'Chưa có PO nào có dữ liệu PP. Vui lòng liên hệ Admin để nhập file PP.'
                        : 'No POs with PP data available yet. Please contact an Admin to import PP files.'}
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((d) => {
                    const key = poKeyOf(d.wsvPo, d.factoryPo);
                    const isChecked = validSelectedKeys.includes(key);
                    const isActive = key === activePreviewKey;
                    return (
                      <tr
                        key={key}
                        onClick={() => setPreviewKey(key)}
                        className={`cursor-pointer transition-colors ${
                          isActive ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td
                          className="px-3 py-2 text-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectRow(key)}
                            aria-label={`Select ${d.wsvPo}`}
                            className="h-4 w-4 rounded border-slate-300"
                          />
                        </td>
                        <td className="px-3 py-2 font-bold text-slate-900">
                          {d.wsvPo || '—'}
                        </td>
                        <td className="px-3 py-2 text-slate-700">
                          {d.factoryPo || '—'}
                        </td>
                        <td className="px-3 py-2 text-slate-700">
                          {d.buyerItem || '—'}
                        </td>
                        <td className="px-3 py-2 text-slate-700">
                          {d.colorWay || '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-medium text-slate-800">
                          {Number(d.totalCartons || 0).toLocaleString()}
                        </td>
                        <td className="px-3 py-2 text-right font-medium text-slate-800">
                          {Number(d.totalPairs || 0).toLocaleString()}
                        </td>
                        <td className="px-3 py-2 text-center">
                          {d.checkStatus === 'CHECK' ? (
                            <span className="inline-block rounded bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-700">
                              CHECK
                            </span>
                          ) : d.checkStatus === 'Master only' ? (
                            <span className="inline-block rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                              Master only
                            </span>
                          ) : null}
                        </td>
                        <td className="max-w-[240px] truncate px-3 py-2 text-slate-500">
                          {d.sourceFile || '—'}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Packing List Preview for Active PO */}
      {activeDbRow && activeCartons.length > 0 && (
        <section className="panel">
          <div className="panel-body space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="text-sm font-bold text-slate-900">
                  PACKING LIST — {activeDbRow.wsvPo}
                </span>
                <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                  ON PO: {activeDbRow.factoryPo}
                </span>
                {activeDbRow.buyerItem && (
                  <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                    SKU: {activeDbRow.buyerItem}
                  </span>
                )}
                {activeDbRow.colorWay && (
                  <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                    {activeDbRow.colorWay}
                  </span>
                )}
              </div>
              <div className="text-xs font-semibold text-slate-700">
                CTNS: {activeDbRow.totalCartons.toLocaleString()} · PAIRS:{' '}
                {activeDbRow.totalPairs.toLocaleString()}
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-300">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-800 text-white">
                    <th className="border border-slate-600 px-2 py-1.5 text-center">
                      From
                    </th>
                    <th className="border border-slate-600 px-2 py-1.5 text-center">
                      To
                    </th>
                    <th className="border border-slate-600 px-2 py-1.5 text-center">
                      CTNs
                    </th>
                    {activeSizeColumns.map((sz) => (
                      <th
                        key={sz}
                        className="border border-slate-600 px-2 py-1.5 text-center"
                      >
                        {sz}
                      </th>
                    ))}
                    <th className="border border-slate-600 px-2 py-1.5 text-right">
                      Prs/CTN
                    </th>
                    <th className="border border-slate-600 px-2 py-1.5 text-right">
                      Total Prs
                    </th>
                    <th className="border border-slate-600 px-2 py-1.5 text-right">
                      NW
                    </th>
                    <th className="border border-slate-600 px-2 py-1.5 text-right">
                      GW
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {activeCartons.map((c: PPCartonRow, idx: number) => (
                    <tr
                      key={`${c.ctnFrom}-${c.ctnTo}-${idx}`}
                      className={idx % 2 === 1 ? 'bg-slate-100' : 'bg-white'}
                    >
                      <td className="border border-slate-300 px-2 py-1.5 text-center">
                        {c.ctnFrom}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-center">
                        {c.ctnTo}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-center font-semibold">
                        {c.cartonCount}
                      </td>
                      {activeSizeColumns.map((sz) => {
                        const qty = Number(c.sizeQuantities?.[sz] || 0);
                        return (
                          <td
                            key={sz}
                            className="border border-slate-300 px-2 py-1.5 text-center"
                          >
                            {qty > 0 ? qty : ''}
                          </td>
                        );
                      })}
                      <td className="border border-slate-300 px-2 py-1.5 text-right">
                        {c.pairsPerCarton}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right font-semibold">
                        {c.totalPairs}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right">
                        {c.netWeight ? Number(c.netWeight).toFixed(2) : ''}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right">
                        {c.grossWeight ? Number(c.grossWeight).toFixed(2) : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}