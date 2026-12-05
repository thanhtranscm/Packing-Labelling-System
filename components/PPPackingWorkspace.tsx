'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  CloudUpload,
  Download,
  FileSpreadsheet,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  generatePhieuInWorkbook,
  mergePPWorkspace,
  parseMasterPlanBuffer,
  parseSinglePPBuffer,
} from '@/lib/pp-manager';
import {
  EMPTY_PP_WORKSPACE,
  MasterPORecord,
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

interface AggregatedPORow {
  key: string;
  rawPoKey: string;
  wsvPo: string;
  factoryPo: string;
  buyerItem: string;
  colorWay: string;
  totalCtns: number;
  totalPairs: number;
  sizeQty: Record<string, number>;
  checkStatus: '' | 'CHECK' | 'Master only';
  sourceFile: string;
  hasPp: boolean;
}

const normPoKey = (wsvPo: string, factoryPo: string) =>
  `${String(wsvPo || '').trim().toUpperCase()}__${String(factoryPo || '').trim().toUpperCase()}`;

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

  // Lookup Master PO totals from both workspace masterRecords and portal masterRows
  const masterLookup = useMemo(() => {
    const map = new Map<
      string,
      {
        wsvPo: string;
        factoryPo: string;
        buyerItem: string;
        colorWay: string;
        totalCtns: number;
        totalPairs: number;
        sourceFile: string;
      }
    >();

    for (const m of masterRows || []) {
      const wsvPo = String(m.c8 || '').trim();
      const factoryPo = String(m.c9 || '').trim();
      const key = normPoKey(wsvPo, factoryPo);
      if (key === '__') continue;
      map.set(key, {
        wsvPo,
        factoryPo,
        buyerItem: String(m.c10 || '').trim(),
        colorWay: String(m.c11 || '').trim(),
        totalPairs: Number(m.c22 || 0) || 0,
        totalCtns: Number(m.c23 || 0) || 0,
        sourceFile: String(m.sourceFile || 'Master Plan'),
      });
    }

    for (const m of ppWorkspace.masterRecords || []) {
      const key = normPoKey(m.wsvPo, m.factoryPo);
      if (key === '__') continue;
      map.set(key, {
        wsvPo: m.wsvPo,
        factoryPo: m.factoryPo,
        buyerItem: m.buyerItem || '',
        colorWay: m.colorWay || '',
        totalCtns: Number(m.totalCtns || 0),
        totalPairs: Number(m.totalPairs || 0),
        sourceFile: m.sourceFile || 'Master Plan',
      });
    }

    return map;
  }, [masterRows, ppWorkspace.masterRecords]);

  // Normalized lookup for cartonRowsByPo
  const normalizedCartonsMap = useMemo(() => {
    const map = new Map<string, PPCartonRow[]>();
    const rawMap = ppWorkspace.cartonRowsByPo || {};
    for (const [rawKey, rows] of Object.entries(rawMap)) {
      const [w = '', f = ''] = rawKey.split('__');
      const key = normPoKey(w, f);
      if (key !== '__') {
        map.set(key, rows || []);
      }
    }
    return map;
  }, [ppWorkspace.cartonRowsByPo]);

  // Group PP database rows by PO and compare totals against Master
  const roleDatabaseRows = useMemo<AggregatedPORow[]>(() => {
    const poMap = new Map<string, AggregatedPORow>();

    for (const d of ppWorkspace.databaseRows || []) {
      const key = normPoKey(d.wsvPo, d.factoryPo);
      if (key === '__') continue;

      const existing = poMap.get(key);
      if (existing) {
        existing.totalCtns += Number(d.totalCtns || 0);
        existing.totalPairs += Number(d.totalPairs || 0);
        if (!existing.buyerItem && d.buyerItem) existing.buyerItem = d.buyerItem;
        if (!existing.colorWay && d.colorWay) existing.colorWay = d.colorWay;
        if (d.sourceFile && !existing.sourceFile.includes(d.sourceFile)) {
          existing.sourceFile = existing.sourceFile
            ? `${existing.sourceFile}, ${d.sourceFile}`
            : d.sourceFile;
        }
        for (const [sz, qty] of Object.entries(d.sizeQty || {})) {
          existing.sizeQty[sz] = (existing.sizeQty[sz] || 0) + Number(qty || 0);
        }
      } else {
        poMap.set(key, {
          key,
          rawPoKey: `${d.wsvPo}__${d.factoryPo}`,
          wsvPo: d.wsvPo,
          factoryPo: d.factoryPo,
          buyerItem: d.buyerItem || '',
          colorWay: d.colorWay || '',
          totalCtns: Number(d.totalCtns || 0),
          totalPairs: Number(d.totalPairs || 0),
          sizeQty: { ...(d.sizeQty || {}) },
          checkStatus: '',
          sourceFile: d.sourceFile || '',
          hasPp: true,
        });
      }
    }

    // Reconcile PP totals vs Master totals (blank when matching, 'CHECK' on mismatch)
    for (const [key, row] of poMap.entries()) {
      const master = masterLookup.get(key);
      if (master) {
        if (!row.buyerItem && master.buyerItem) row.buyerItem = master.buyerItem;
        if (!row.colorWay && master.colorWay) row.colorWay = master.colorWay;
        const mismatch =
          (master.totalCtns > 0 && row.totalCtns !== master.totalCtns) ||
          (master.totalPairs > 0 && row.totalPairs !== master.totalPairs);
        row.checkStatus = mismatch ? 'CHECK' : '';
      }
    }

    // Admin also sees Master-only POs that do not have PP imported yet
    if (isAdmin) {
      for (const [key, master] of masterLookup.entries()) {
        if (!poMap.has(key)) {
          poMap.set(key, {
            key,
            rawPoKey: `${master.wsvPo}__${master.factoryPo}`,
            wsvPo: master.wsvPo,
            factoryPo: master.factoryPo,
            buyerItem: master.buyerItem,
            colorWay: master.colorWay,
            totalCtns: master.totalCtns,
            totalPairs: master.totalPairs,
            sizeQty: {},
            checkStatus: 'Master only',
            sourceFile: master.sourceFile,
            hasPp: false,
          });
        }
      }
    }

    return Array.from(poMap.values());
  }, [ppWorkspace.databaseRows, masterLookup, isAdmin]);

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
    if (previewKey && roleDatabaseRows.some((d) => d.key === previewKey)) {
      return previewKey;
    }
    if (ppWorkspace.selectedWsvPo || ppWorkspace.selectedFactoryPo) {
      const savedKey = normPoKey(
        ppWorkspace.selectedWsvPo || '',
        ppWorkspace.selectedFactoryPo || ''
      );
      if (roleDatabaseRows.some((d) => d.key === savedKey)) {
        return savedKey;
      }
    }
    const firstWithPp = roleDatabaseRows.find((d) => d.hasPp);
    return firstWithPp?.key || roleDatabaseRows[0]?.key || '';
  }, [
    previewKey,
    roleDatabaseRows,
    ppWorkspace.selectedWsvPo,
    ppWorkspace.selectedFactoryPo,
  ]);

  const activeDbRow = useMemo(
    () => roleDatabaseRows.find((d) => d.key === activePreviewKey) || null,
    [roleDatabaseRows, activePreviewKey]
  );

  const activeCartons = useMemo(() => {
    if (!activePreviewKey) return [];
    return normalizedCartonsMap.get(activePreviewKey) || [];
  }, [normalizedCartonsMap, activePreviewKey]);

  const activeSizeSummary = useMemo(() => {
    if (!activeDbRow) return [];
    const entries = Object.entries(activeDbRow.sizeQty || {}).filter(
      ([, q]) => Number(q) > 0
    );
    return entries.sort(([a], [b]) => {
      const ia = STANDARD_SIZES.indexOf(a);
      const ib = STANDARD_SIZES.indexOf(b);
      if (ia >= 0 && ib >= 0) return ia - ib;
      if (ia >= 0) return -1;
      if (ib >= 0) return 1;
      return a.localeCompare(b);
    });
  }, [activeDbRow]);

  const visibleKeySet = useMemo(
    () => new Set(filteredRows.map((d) => d.key)),
    [filteredRows]
  );

  const validSelectedKeys = useMemo(
    () =>
      selectedKeys.filter((k) => roleDatabaseRows.some((d) => d.key === k)),
    [selectedKeys, roleDatabaseRows]
  );

  const allVisibleChecked =
    filteredRows.length > 0 &&
    filteredRows.every((d) => validSelectedKeys.includes(d.key));

  const toggleSelectAllVisible = () => {
    if (allVisibleChecked) {
      setSelectedKeys((prev) => prev.filter((k) => !visibleKeySet.has(k)));
    } else {
      const next = new Set(validSelectedKeys);
      for (const d of filteredRows) {
        next.add(d.key);
      }
      setSelectedKeys(Array.from(next));
    }
  };

  const toggleSelectRow = (key: string) => {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  // Import Master Packing Plan (.xlsx)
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
      const importedMasterRecords: MasterPORecord[] = [];
      for (const file of files) {
        const buf = await file.arrayBuffer();
        const records = await parseMasterPlanBuffer(
          buf,
          file.name,
          vi ? 'vi' : 'en'
        );
        importedMasterRecords.push(...records);
      }

      if (!importedMasterRecords.length) {
        throw new Error(
          vi
            ? 'Không tìm thấy dữ liệu PO hợp lệ trong file Master Excel.'
            : 'No valid PO rows found in the selected Master Excel file.'
        );
      }

      const merged = mergePPWorkspace(ppWorkspace, {
        masterRecords: importedMasterRecords,
      });

      await onSavePPWorkspace(merged);
      setStatusMessage(
        vi
          ? `Đã nhập ${importedMasterRecords.length} PO từ file Master và đồng bộ lên hệ thống.`
          : `Imported ${importedMasterRecords.length} PO(s) from Master file and synced to server.`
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
      const batchDbRows: PPDatabaseRow[] = [];
      const batchCartonsByPo: Record<string, PPCartonRow[]> = {};

      for (const file of files) {
        const buf = await file.arrayBuffer();
        const parsed = await parseSinglePPBuffer(
          buf,
          file.name,
          vi ? 'vi' : 'en'
        );
        batchDbRows.push(...parsed.databaseRows);
        for (const [poKey, cartons] of Object.entries(parsed.cartonRowsByPo)) {
          if (!batchCartonsByPo[poKey]) {
            batchCartonsByPo[poKey] = [...cartons];
          } else {
            batchCartonsByPo[poKey].push(...cartons);
          }
        }
      }

      const merged = mergePPWorkspace(ppWorkspace, {
        databaseRows: batchDbRows,
        cartonRowsByPo: batchCartonsByPo,
      });

      await onSavePPWorkspace(merged);
      if (batchDbRows[0]) {
        setPreviewKey(normPoKey(batchDbRows[0].wsvPo, batchDbRows[0].factoryPo));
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
    const candidateRows =
      validSelectedKeys.length > 0
        ? roleDatabaseRows.filter((d) => validSelectedKeys.includes(d.key))
        : activeDbRow
        ? [activeDbRow]
        : [];

    const targetRows = candidateRows.filter(
      (d) => (normalizedCartonsMap.get(d.key) || []).length > 0
    );

    if (!targetRows.length) {
      setErrorMessage(
        vi
          ? 'Vui lòng chọn ít nhất một PO đã có dữ liệu PP để xuất Packing List.'
          : 'Please select at least one PO with PP carton data to export.'
      );
      return;
    }

    setIsExporting(true);
    setErrorMessage('');
    try {
      const items = targetRows.map((row) => ({
        wsvPo: row.wsvPo,
        factoryPo: row.factoryPo,
        buyerItem: row.buyerItem,
        colorWay: row.colorWay,
        cartons: normalizedCartonsMap.get(row.key) || [],
      }));

      const buffer = await generatePhieuInWorkbook(items);
      const blob = new Blob([buffer], {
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
      {/* Toolbar */}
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
                  ? `Đồng bộ lên Server (${(ppWorkspace.databaseRows || []).length} PO)`
                  : `Sync to Server (${(ppWorkspace.databaseRows || []).length} POs)`}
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
                    const isChecked = validSelectedKeys.includes(d.key);
                    const isActive = d.key === activePreviewKey;
                    return (
                      <tr
                        key={d.key}
                        onClick={() => setPreviewKey(d.key)}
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
                            onChange={() => toggleSelectRow(d.key)}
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
                          {Number(d.totalCtns || 0).toLocaleString()}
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
                CTNS: {activeDbRow.totalCtns.toLocaleString()} · PAIRS:{' '}
                {activeDbRow.totalPairs.toLocaleString()}
              </div>
            </div>

            {activeSizeSummary.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-semibold text-slate-600 mr-1">
                  {vi ? 'Phân bổ Size:' : 'Size Breakdown:'}
                </span>
                {activeSizeSummary.map(([sz, qty]) => (
                  <span
                    key={sz}
                    className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-medium text-slate-700"
                  >
                    Size {sz}: <strong>{qty.toLocaleString()}</strong>
                  </span>
                ))}
              </div>
            )}

            <div className="overflow-x-auto rounded-lg border border-slate-300">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-800 text-white">
                    <th className="border border-slate-600 px-3 py-1.5 text-center">
                      CARTON NO.
                    </th>
                    <th className="border border-slate-600 px-3 py-1.5 text-center">
                      SIZE
                    </th>
                    <th className="border border-slate-600 px-3 py-1.5 text-right">
                      QTY (PRS)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {activeCartons.map((c: PPCartonRow, idx: number) => (
                    <tr
                      key={`${c.cartonNo}-${c.size}-${idx}`}
                      className={idx % 2 === 1 ? 'bg-slate-100' : 'bg-white'}
                    >
                      <td className="border border-slate-300 px-3 py-1.5 text-center font-medium">
                        {c.cartonNo}
                      </td>
                      <td className="border border-slate-300 px-3 py-1.5 text-center">
                        {c.size}
                      </td>
                      <td className="border border-slate-300 px-3 py-1.5 text-right font-semibold">
                        {c.qty}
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