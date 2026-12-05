'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownAZ,
  ArrowUpZA,
  CloudUpload,
  Download,
  Eye,
  FileSpreadsheet,
  Filter,
  Search,
  Trash2,
  Upload,
  X,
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

type FilterColumnKey =
  | 'wsvPo'
  | 'factoryPo'
  | 'buyerItem'
  | 'colorWay'
  | 'totalCtns'
  | 'totalPairs'
  | 'checkStatus'
  | 'sourceFile';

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
  const filterPopoverRef = useRef<HTMLDivElement | null>(null);

  const [isImporting, setIsImporting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  // Modal state for "Show" button
  const [isShowModalOpen, setIsShowModalOpen] = useState(false);
  const [modalPoKeys, setModalPoKeys] = useState<string[]>([]);
  const [activeModalKey, setActiveModalKey] = useState<string>('');

  // Column filter & sort state
  const [openFilterCol, setOpenFilterCol] = useState<FilterColumnKey | null>(
    null
  );
  const [filterSearchTerm, setFilterSearchTerm] = useState('');
  const [columnFilters, setColumnFilters] = useState<
    Partial<Record<FilterColumnKey, string[]>>
  >({});
  const [sortConfig, setSortConfig] = useState<{
    key: FilterColumnKey;
    dir: 'asc' | 'desc';
  } | null>(null);

  const vi = language === 'VI';

  // Close filter dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        filterPopoverRef.current &&
        !filterPopoverRef.current.contains(e.target as Node)
      ) {
        setOpenFilterCol(null);
        setFilterSearchTerm('');
      }
    };
    if (openFilterCol) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [openFilterCol]);

  // Close Show modal on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isShowModalOpen) {
        setIsShowModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isShowModalOpen]);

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

    // Reconcile PP totals vs Master totals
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

    // Admin also sees Master-only POs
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

  const getCellFilterValue = (row: AggregatedPORow, col: FilterColumnKey) => {
    if (col === 'checkStatus') {
      return row.checkStatus === '' ? '(OK / Blank)' : row.checkStatus;
    }
    const raw = String(row[col] ?? '').trim();
    return raw === '' ? '(Blank)' : raw;
  };

  // Unique values per column for filter dropdowns
  const uniqueColumnValues = useMemo(() => {
    const map: Record<FilterColumnKey, string[]> = {
      wsvPo: [],
      factoryPo: [],
      buyerItem: [],
      colorWay: [],
      totalCtns: [],
      totalPairs: [],
      checkStatus: [],
      sourceFile: [],
    };
    const keys = Object.keys(map) as FilterColumnKey[];
    for (const col of keys) {
      const set = new Set<string>();
      for (const row of roleDatabaseRows) {
        set.add(getCellFilterValue(row, col));
      }
      const arr = Array.from(set);
      if (col === 'totalCtns' || col === 'totalPairs') {
        arr.sort((a, b) => Number(a) - Number(b));
      } else {
        arr.sort((a, b) => a.localeCompare(b));
      }
      map[col] = arr;
    }
    return map;
  }, [roleDatabaseRows]);

  const activeFilterCount = useMemo(
    () =>
      Object.values(columnFilters).filter(
        (vals) => Array.isArray(vals) && vals.length > 0
      ).length,
    [columnFilters]
  );

  // Combined global search + column filters + sort
  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = roleDatabaseRows.filter((d) => {
      if (q) {
        const matchSearch = [
          d.wsvPo,
          d.factoryPo,
          d.buyerItem,
          d.colorWay,
          d.sourceFile,
          d.checkStatus,
        ]
          .join(' ')
          .toLowerCase()
          .includes(q);
        if (!matchSearch) return false;
      }

      for (const [colKey, allowedVals] of Object.entries(columnFilters)) {
        if (allowedVals && allowedVals.length > 0) {
          const val = getCellFilterValue(d, colKey as FilterColumnKey);
          if (!allowedVals.includes(val)) return false;
        }
      }
      return true;
    });

    if (sortConfig) {
      const { key, dir } = sortConfig;
      list = [...list].sort((a, b) => {
        let cmp = 0;
        if (key === 'totalCtns' || key === 'totalPairs') {
          cmp = Number(a[key] || 0) - Number(b[key] || 0);
        } else {
          cmp = String(a[key] || '').localeCompare(String(b[key] || ''));
        }
        return dir === 'asc' ? cmp : -cmp;
      });
    }

    return list;
  }, [roleDatabaseRows, searchQuery, columnFilters, sortConfig]);

  const visibleKeySet = useMemo(
    () => new Set(filteredRows.map((d) => d.key)),
    [filteredRows]
  );

  const validSelectedKeys = useMemo(
    () =>
      selectedKeys.filter((k) => roleDatabaseRows.some((d) => d.key === k)),
    [selectedKeys, roleDatabaseRows]
  );

  const selectedRowsWithPp = useMemo(
    () =>
      roleDatabaseRows.filter(
        (d) =>
          validSelectedKeys.includes(d.key) &&
          (normalizedCartonsMap.get(d.key) || []).length > 0
      ),
    [roleDatabaseRows, validSelectedKeys, normalizedCartonsMap]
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

  // Open Show modal for selected POs
  const handleOpenShowModal = (overrideKeys?: string[]) => {
    const keysToOpen =
      overrideKeys && overrideKeys.length > 0
        ? overrideKeys
        : selectedRowsWithPp.map((r) => r.key);

    if (!keysToOpen.length) {
      setErrorMessage(
        vi
          ? 'Vui lòng tích chọn ít nhất 1 PO đã có dữ liệu PP trước khi bấm Show.'
          : 'Please select at least 1 PO with PP data before clicking Show.'
      );
      return;
    }

    setErrorMessage('');
    setModalPoKeys(keysToOpen);
    setActiveModalKey(keysToOpen[0]);
    setIsShowModalOpen(true);
  };

  const activeModalRow = useMemo(
    () => roleDatabaseRows.find((d) => d.key === activeModalKey) || null,
    [roleDatabaseRows, activeModalKey]
  );

  const activeModalCartons = useMemo(() => {
    if (!activeModalKey) return [];
    return normalizedCartonsMap.get(activeModalKey) || [];
  }, [normalizedCartonsMap, activeModalKey]);

  const activeModalSizeSummary = useMemo(() => {
    if (!activeModalRow) return [];
    const entries = Object.entries(activeModalRow.sizeQty || {}).filter(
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
  }, [activeModalRow]);

  // Toggle filter value in column dropdown
  const toggleColumnFilterValue = (col: FilterColumnKey, val: string) => {
    setColumnFilters((prev) => {
      const current = prev[col] || [];
      const next = current.includes(val)
        ? current.filter((v) => v !== val)
        : [...current, val];
      return {
        ...prev,
        [col]: next,
      };
    });
  };

  const clearColumnFilter = (col: FilterColumnKey) => {
    setColumnFilters((prev) => {
      const copy = { ...prev };
      delete copy[col];
      return copy;
    });
  };

  const clearAllFilters = () => {
    setColumnFilters({});
    setSortConfig(null);
    setSearchQuery('');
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

  // Delete only selected POs
  const handleDeleteSelectedPOs = async () => {
    if (!isAdmin || validSelectedKeys.length === 0) return;

    setIsImporting(true);
    setErrorMessage('');
    setStatusMessage('');

    try {
      const removeSet = new Set(validSelectedKeys);

      const nextDbRows = (ppWorkspace.databaseRows || []).filter(
        (d) => !removeSet.has(normPoKey(d.wsvPo, d.factoryPo))
      );

      const nextMasterRecords = (ppWorkspace.masterRecords || []).filter(
        (m) => !removeSet.has(normPoKey(m.wsvPo, m.factoryPo))
      );

      const nextCartonRowsByPo: Record<string, PPCartonRow[]> = {};
      for (const [rawKey, rows] of Object.entries(
        ppWorkspace.cartonRowsByPo || {}
      )) {
        const [w = '', f = ''] = rawKey.split('__');
        if (!removeSet.has(normPoKey(w, f))) {
          nextCartonRowsByPo[rawKey] = rows;
        }
      }

      await onSavePPWorkspace({
        ...ppWorkspace,
        databaseRows: nextDbRows,
        masterRecords: nextMasterRecords,
        cartonRowsByPo: nextCartonRowsByPo,
        updatedAt: new Date().toISOString(),
      });

      const deletedCount = validSelectedKeys.length;
      setSelectedKeys([]);
      setStatusMessage(
        vi
          ? `Đã xóa ${deletedCount} PO đã chọn.`
          : `Deleted ${deletedCount} selected PO(s).`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : vi
          ? 'Lỗi khi xóa các PO đã chọn.'
          : 'Failed to delete selected POs.'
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
    await onSavePPWorkspace({
      ...EMPTY_PP_WORKSPACE,
      updatedAt: new Date().toISOString(),
    });
    setStatusMessage(
      vi ? 'Đã xóa toàn bộ dữ liệu PP.' : 'Cleared all PP & database data.'
    );
  };

  const handleExportPackingList = async (overrideRows?: AggregatedPORow[]) => {
    const candidateRows =
      overrideRows && overrideRows.length > 0
        ? overrideRows
        : validSelectedKeys.length > 0
        ? roleDatabaseRows.filter((d) => validSelectedKeys.includes(d.key))
        : [];

    const targetRows = candidateRows.filter(
      (d) => (normalizedCartonsMap.get(d.key) || []).length > 0
    );

    if (!targetRows.length) {
      setErrorMessage(
        vi
          ? 'Vui lòng tích chọn ít nhất một PO đã có dữ liệu PP để xuất Packing List.'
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

  const columns: { key: FilterColumnKey; label: string }[] = [
    { key: 'wsvPo', label: 'WSV PO' },
    { key: 'factoryPo', label: 'ON PO' },
    { key: 'buyerItem', label: 'BUYER ITEM' },
    { key: 'colorWay', label: 'COLOR WAY' },
    { key: 'totalCtns', label: 'CTNS' },
    { key: 'totalPairs', label: 'PAIRS' },
    { key: 'checkStatus', label: 'CHECK' },
    { key: 'sourceFile', label: 'SOURCE FILE' },
  ];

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

            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search
                size={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{ paddingLeft: '36px' }}
                placeholder={
                  vi
                    ? 'Tìm WSV PO, ON PO, Buyer Item, Color...'
                    : 'Search WSV PO, ON PO, Buyer Item, Color...'
                }
                className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
              />
            </div>

            {(activeFilterCount > 0 || sortConfig || searchQuery.trim()) && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
              >
                <X size={13} />
                {vi ? 'Xóa bộ lọc' : 'Reset Filters'}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Show button: opens large modal for checked PO(s) */}
            <button
              type="button"
              disabled={selectedRowsWithPp.length === 0}
              onClick={() => handleOpenShowModal()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
            >
              <Eye size={15} />
              {vi ? 'Show' : 'Show'}
              {selectedRowsWithPp.length > 0
                ? ` (${selectedRowsWithPp.length})`
                : ''}
            </button>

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

            {/* Delete Selected POs button */}
            {isAdmin && validSelectedKeys.length > 0 && (
              <button
                type="button"
                disabled={isImporting}
                onClick={handleDeleteSelectedPOs}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-sm font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
              >
                <Trash2 size={15} />
                {vi
                  ? `Xóa PO đã chọn (${validSelectedKeys.length})`
                  : `Delete Selected (${validSelectedKeys.length})`}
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
                {vi ? 'Xóa tất cả' : 'Clear All'}
              </button>
            )}

            <button
              type="button"
              disabled={isExporting || selectedRowsWithPp.length === 0}
              onClick={() => handleExportPackingList()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <Download size={15} />
              {vi ? 'Xuất Packing List' : 'Export Packing List'}
              {selectedRowsWithPp.length > 0
                ? ` (${selectedRowsWithPp.length})`
                : ''}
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

          <div className="overflow-x-auto rounded-xl border border-slate-200 min-h-[340px]">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  <th className="w-11 px-3 py-2.5 text-center align-middle">
                    <div className="flex items-center justify-center">
                      <input
                        type="checkbox"
                        checked={allVisibleChecked}
                        onChange={toggleSelectAllVisible}
                        aria-label="Select all visible POs"
                        className="h-4 w-4 rounded border-slate-300 cursor-pointer"
                      />
                    </div>
                  </th>

                  {columns.map((col) => {
                    const isFiltered =
                      (columnFilters[col.key]?.length || 0) > 0;
                    const isSorted = sortConfig?.key === col.key;
                    const isOpen = openFilterCol === col.key;
                    const colOptions = (
                      uniqueColumnValues[col.key] || []
                    ).filter((v) =>
                      v
                        .toLowerCase()
                        .includes(filterSearchTerm.trim().toLowerCase())
                    );

                    return (
                      <th
                        key={col.key}
                        className="relative px-3 py-2.5 text-left align-middle select-none"
                      >
                        <div className="inline-flex items-center gap-1.5">
                          <span>{col.label}</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isOpen) {
                                setOpenFilterCol(null);
                                setFilterSearchTerm('');
                              } else {
                                setOpenFilterCol(col.key);
                                setFilterSearchTerm('');
                              }
                            }}
                            title={
                              vi ? `Lọc cột ${col.label}` : `Filter ${col.label}`
                            }
                            className={`rounded p-1 transition-colors ${
                              isFiltered || isSorted
                                ? 'bg-blue-100 text-blue-700'
                                : 'text-slate-400 hover:bg-slate-200/70 hover:text-slate-700'
                            }`}
                          >
                            <Filter size={12} />
                          </button>
                        </div>

                        {isOpen && (
                          <div
                            ref={filterPopoverRef}
                            onClick={(e) => e.stopPropagation()}
                            className="absolute left-2 top-full z-40 mt-1 w-60 rounded-xl border border-slate-200 bg-white p-2.5 text-xs font-normal normal-case tracking-normal text-slate-700 shadow-xl"
                          >
                            <div className="mb-2 flex items-center gap-1 border-b border-slate-100 pb-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setSortConfig({ key: col.key, dir: 'asc' })
                                }
                                className={`flex flex-1 items-center justify-center gap-1 rounded px-2 py-1 text-[11px] font-medium ${
                                  sortConfig?.key === col.key &&
                                  sortConfig?.dir === 'asc'
                                    ? 'bg-blue-600 text-white'
                                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                }`}
                              >
                                <ArrowDownAZ size={13} />
                                {vi ? 'Tăng dần' : 'Sort A-Z'}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setSortConfig({ key: col.key, dir: 'desc' })
                                }
                                className={`flex flex-1 items-center justify-center gap-1 rounded px-2 py-1 text-[11px] font-medium ${
                                  sortConfig?.key === col.key &&
                                  sortConfig?.dir === 'desc'
                                    ? 'bg-blue-600 text-white'
                                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                }`}
                              >
                                <ArrowUpZA size={13} />
                                {vi ? 'Giảm dần' : 'Sort Z-A'}
                              </button>
                            </div>

                            <input
                              type="text"
                              value={filterSearchTerm}
                              onChange={(e) =>
                                setFilterSearchTerm(e.target.value)
                              }
                              placeholder={
                                vi ? 'Tìm giá trị lọc...' : 'Filter values...'
                              }
                              className="mb-2 w-full rounded-md border border-slate-300 px-2 py-1 text-xs focus:border-blue-500 focus:outline-none"
                            />

                            <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
                              {colOptions.length === 0 ? (
                                <div className="py-2 text-center text-[11px] text-slate-400">
                                  {vi ? 'Không có kết quả' : 'No matches'}
                                </div>
                              ) : (
                                colOptions.map((val) => {
                                  const checked = (
                                    columnFilters[col.key] || []
                                  ).includes(val);
                                  return (
                                    <label
                                      key={val}
                                      className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 hover:bg-slate-50"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() =>
                                          toggleColumnFilterValue(col.key, val)
                                        }
                                        className="h-3.5 w-3.5 rounded border-slate-300"
                                      />
                                      <span className="truncate">{val}</span>
                                    </label>
                                  );
                                })
                              )}
                            </div>

                            <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2">
                              <button
                                type="button"
                                onClick={() => clearColumnFilter(col.key)}
                                className="text-[11px] font-medium text-slate-500 hover:text-red-600"
                              >
                                {vi ? 'Bỏ lọc cột này' : 'Clear filter'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenFilterCol(null);
                                  setFilterSearchTerm('');
                                }}
                                className="rounded bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-700"
                              >
                                {vi ? 'Xong' : 'Done'}
                              </button>
                            </div>
                          </div>
                        )}
                      </th>
                    );
                  })}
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
                          ? 'Chưa có dữ liệu PO phù hợp. Hãy bấm "+ Nhập Master" hoặc "+ Nhập PP" để tải file lên.'
                          : 'No matching PO data found. Click "+ Import" or "+ Import PP" to upload files.'
                        : vi
                        ? 'Chưa có PO nào có dữ liệu PP phù hợp.'
                        : 'No matching POs with PP data available.'}
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((d) => {
                    const isChecked = validSelectedKeys.includes(d.key);
                    const hasCartons =
                      (normalizedCartonsMap.get(d.key) || []).length > 0;

                    return (
                      <tr
                        key={d.key}
                        onClick={() => toggleSelectRow(d.key)}
                        onDoubleClick={() => {
                          if (hasCartons) {
                            handleOpenShowModal([d.key]);
                          }
                        }}
                        className={`cursor-pointer transition-colors ${
                          isChecked ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td
                          className="w-11 px-3 py-2 text-center align-middle"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center justify-center">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleSelectRow(d.key)}
                              aria-label={`Select ${d.wsvPo}`}
                              className="h-4 w-4 rounded border-slate-300 cursor-pointer"
                            />
                          </div>
                        </td>
                        <td className="px-3 py-2 text-left font-bold text-slate-900">
                          {d.wsvPo || '—'}
                        </td>
                        <td className="px-3 py-2 text-left text-slate-700">
                          {d.factoryPo || '—'}
                        </td>
                        <td className="px-3 py-2 text-left text-slate-700">
                          {d.buyerItem || '—'}
                        </td>
                        <td className="px-3 py-2 text-left text-slate-700">
                          {d.colorWay || '—'}
                        </td>
                        <td className="px-3 py-2 text-left font-medium tabular-nums text-slate-800">
                          {Number(d.totalCtns || 0).toLocaleString()}
                        </td>
                        <td className="px-3 py-2 text-left font-medium tabular-nums text-slate-800">
                          {Number(d.totalPairs || 0).toLocaleString()}
                        </td>
                        <td className="px-3 py-2 text-left">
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
                        <td className="max-w-[260px] truncate px-3 py-2 text-left text-slate-500">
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

      {/* Large Modal Window for Showing Selected PO Packing List */}
      {isShowModalOpen && activeModalRow && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[1px]"
          onClick={() => setIsShowModalOpen(false)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-base font-bold text-slate-900">
                  PACKING LIST — {activeModalRow.wsvPo}
                </h2>
                <span className="rounded-md bg-white border border-slate-200 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                  ON PO: {activeModalRow.factoryPo}
                </span>
                {activeModalRow.buyerItem && (
                  <span className="rounded-md bg-white border border-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                    SKU: {activeModalRow.buyerItem}
                  </span>
                )}
                {activeModalRow.colorWay && (
                  <span className="rounded-md bg-white border border-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                    {activeModalRow.colorWay}
                  </span>
                )}
                {activeModalRow.checkStatus === 'CHECK' && (
                  <span className="rounded bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700">
                    CHECK
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => handleExportPackingList([activeModalRow])}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                >
                  <Download size={14} />
                  {vi ? 'Xuất PO này' : 'Export This PO'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsShowModalOpen(false)}
                  aria-label="Close modal"
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* PO Switcher Tabs if multiple POs were selected */}
            {modalPoKeys.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-200 bg-white px-5 py-2">
                {modalPoKeys.map((k) => {
                  const po = roleDatabaseRows.find((r) => r.key === k);
                  if (!po) return null;
                  const active = k === activeModalKey;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setActiveModalKey(k)}
                      className={`shrink-0 rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {po.wsvPo} ({po.factoryPo})
                    </button>
                  );
                })}
              </div>
            )}

            {/* Modal Summary & Size Breakdown */}
            <div className="border-b border-slate-200 bg-white px-5 py-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="text-slate-500">
                  {vi ? 'File nguồn:' : 'Source File:'}{' '}
                  <span className="font-medium text-slate-800">
                    {activeModalRow.sourceFile || '—'}
                  </span>
                </div>
                <div className="flex items-center gap-4 text-sm font-bold text-slate-900">
                  <span>
                    CTNS: {activeModalRow.totalCtns.toLocaleString()}
                  </span>
                  <span>
                    PAIRS: {activeModalRow.totalPairs.toLocaleString()}
                  </span>
                </div>
              </div>

              {activeModalSizeSummary.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="mr-1 font-semibold text-slate-600">
                    {vi ? 'Phân bổ Size:' : 'Size Breakdown:'}
                  </span>
                  {activeModalSizeSummary.map(([sz, qty]) => (
                    <span
                      key={sz}
                      className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-medium text-slate-700"
                    >
                      Size {sz}: <strong>{qty.toLocaleString()}</strong>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Scrollable Carton Breakdown Table */}
            <div className="flex-1 overflow-auto p-5">
              <div className="overflow-x-auto rounded-xl border border-slate-300">
                <table className="w-full border-collapse text-xs">
                  <thead className="sticky top-0 z-10">
                    <tr className="bg-slate-800 text-white">
                      <th className="border border-slate-600 px-3 py-2 text-center">
                        CARTON NO.
                      </th>
                      <th className="border border-slate-600 px-3 py-2 text-center">
                        SIZE
                      </th>
                      <th className="border border-slate-600 px-3 py-2 text-center">
                        QTY (PRS)
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeModalCartons.map((c: PPCartonRow, idx: number) => (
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
                        <td className="border border-slate-300 px-3 py-1.5 text-center font-semibold">
                          {c.qty}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}