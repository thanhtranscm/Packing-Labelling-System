'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CloudUpload,
  Download,
  Eye,
  FileSpreadsheet,
  RefreshCw,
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
  masterRows?: Record<string, unknown>[];
  onSavePPWorkspace: (nextState: PPWorkspaceState) => Promise<void>;
  onRefreshWorkspace?: () => Promise<void> | void;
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
  emptyCount: number;
  sequenceValid: boolean;
  sizeQty: Record<string, number>;
  checkStatus: '' | 'CHECK' | 'Master only';
  sourceFile: string;
  hasPp: boolean;
}

type ColumnKey =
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
  onSavePPWorkspace,
  onRefreshWorkspace,
  isAdmin = false,
  language = 'EN',
  hasUnsyncedLocalData = false,
}: PPPackingWorkspaceProps) {
  const masterInputRef = useRef<HTMLInputElement | null>(null);
  const ppInputRef = useRef<HTMLInputElement | null>(null);
  const tableWrapRef = useRef<HTMLDivElement | null>(null);

  const [isImporting, setIsImporting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  // Modal state for "Show" button
  const [isShowModalOpen, setIsShowModalOpen] = useState(false);
  const [modalPoKeys, setModalPoKeys] = useState<string[]>([]);
  const [activeModalKey, setActiveModalKey] = useState<string>('');

  // Column filter state
  const [openFilterCol, setOpenFilterCol] = useState<ColumnKey | null>(null);
  const [popoverQuery, setPopoverQuery] = useState('');
  const [columnFilters, setColumnFilters] = useState<
    Partial<Record<ColumnKey, string[]>>
  >({});
  const [sortConfig, setSortConfig] = useState<{
    key: ColumnKey;
    dir: 'asc' | 'desc';
  } | null>(null);

  const vi = language === 'VI';

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsShowModalOpen(false);
        setOpenFilterCol(null);
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (
        tableWrapRef.current &&
        !tableWrapRef.current.contains(e.target as Node)
      ) {
        setOpenFilterCol(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // Refresh when switching to User view or periodically while in User view
  useEffect(() => {
    if (!onRefreshWorkspace) return;
    if (!isAdmin) {
      Promise.resolve(onRefreshWorkspace()).catch(() => {});
    }
  }, [isAdmin, onRefreshWorkspace]);

  useEffect(() => {
    if (!onRefreshWorkspace || isAdmin) return;
    const timer = window.setInterval(() => {
      Promise.resolve(onRefreshWorkspace()).catch(() => {});
    }, 4000);
    return () => window.clearInterval(timer);
  }, [onRefreshWorkspace, isAdmin]);

  const handleManualRefresh = async () => {
    if (!onRefreshWorkspace) return;
    setIsRefreshing(true);
    setErrorMessage('');
    try {
      await onRefreshWorkspace();
      setStatusMessage(
        vi ? 'Đã đồng bộ dữ liệu mới nhất.' : 'Workspace synced.'
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : vi
          ? 'Không thể tải lại dữ liệu.'
          : 'Failed to refresh workspace.'
      );
    } finally {
      setIsRefreshing(false);
    }
  };

  // ISOLATED: Only read Master records imported directly inside PP & Packing List workspace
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
  }, [ppWorkspace.masterRecords]);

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

  // Group PP database rows by PO and compare totals & carton sequence against isolated Master records
  const roleDatabaseRows = useMemo<AggregatedPORow[]>(() => {
    const poMap = new Map<string, AggregatedPORow>();

    for (const d of ppWorkspace.databaseRows || []) {
      const key = normPoKey(d.wsvPo, d.factoryPo);
      if (key === '__') continue;

      const existing = poMap.get(key);
      if (existing) {
        existing.totalCtns += Number(d.totalCtns || 0);
        existing.totalPairs += Number(d.totalPairs || 0);
        existing.emptyCount += Number(d.emptyCount || 0);
        if (d.sequenceValid === false) existing.sequenceValid = false;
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
          emptyCount: Number(d.emptyCount || 0),
          sequenceValid: d.sequenceValid !== false,
          sizeQty: { ...(d.sizeQty || {}) },
          checkStatus: '',
          sourceFile: d.sourceFile || '',
          hasPp: true,
        });
      }
    }

    for (const [key, row] of poMap.entries()) {
      const master = masterLookup.get(key);
      if (master) {
        if (!row.buyerItem && master.buyerItem) row.buyerItem = master.buyerItem;
        if (!row.colorWay && master.colorWay) row.colorWay = master.colorWay;
        const mismatch =
          !row.sequenceValid ||
          (master.totalCtns > 0 && row.totalCtns !== master.totalCtns) ||
          (master.totalPairs > 0 && row.totalPairs !== master.totalPairs);
        row.checkStatus = mismatch ? 'CHECK' : '';
      } else if (!row.sequenceValid) {
        row.checkStatus = 'CHECK';
      }
    }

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
            emptyCount: 0,
            sequenceValid: true,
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

  const getColumnValue = (row: AggregatedPORow, key: ColumnKey): string => {
    if (key === 'totalCtns' || key === 'totalPairs') {
      return String(Number(row[key] || 0));
    }
    return String(row[key] || '');
  };

  const getDistinctValues = (key: ColumnKey): string[] => {
    const set = new Set<string>();
    for (const r of roleDatabaseRows) {
      set.add(getColumnValue(r, key));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  };

  const hasActiveFilters = useMemo(() => {
    if (searchQuery.trim() || sortConfig) return true;
    return Object.values(columnFilters).some((arr) => arr && arr.length > 0);
  }, [searchQuery, sortConfig, columnFilters]);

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

      for (const [colKey, selectedVals] of Object.entries(columnFilters)) {
        if (selectedVals && selectedVals.length > 0) {
          const val = getColumnValue(d, colKey as ColumnKey);
          if (!selectedVals.includes(val)) return false;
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

  const toggleColumnFilterValue = (col: ColumnKey, value: string) => {
    setColumnFilters((prev) => {
      const current = prev[col] || [];
      const nextVals = current.includes(value)
        ? current.filter((v) => v !== value)
        : [...current, value];
      return { ...prev, [col]: nextVals };
    });
  };

  const clearColumnFilter = (col: ColumnKey) => {
    setColumnFilters((prev) => {
      const next = { ...prev };
      delete next[col];
      return next;
    });
    if (sortConfig?.key === col) {
      setSortConfig(null);
    }
  };

  const resetAllFilters = () => {
    setSearchQuery('');
    setColumnFilters({});
    setSortConfig(null);
    setOpenFilterCol(null);
    setPopoverQuery('');
  };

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
      if (onRefreshWorkspace) await Promise.resolve(onRefreshWorkspace());
      setStatusMessage(
        vi
          ? `Đã nhập ${importedMasterRecords.length} PO từ file gốc và đồng bộ lên hệ thống.`
          : `Imported ${importedMasterRecords.length} PO(s) from Master file and synced to server.`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : vi
          ? 'Lỗi khi nhập file gốc.'
          : 'Failed to import Master file.'
      );
    } finally {
      setIsImporting(false);
    }
  };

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
      if (onRefreshWorkspace) await Promise.resolve(onRefreshWorkspace());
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
      if (onRefreshWorkspace) await Promise.resolve(onRefreshWorkspace());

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
    setIsImporting(true);
    setErrorMessage('');
    setStatusMessage('');
    setSelectedKeys([]);
    try {
      await onSavePPWorkspace({
        ...EMPTY_PP_WORKSPACE,
        masterRecords: [],
        databaseRows: [],
        cartonRowsByPo: {},
        updatedAt: new Date().toISOString(),
      });
      if (onRefreshWorkspace) await Promise.resolve(onRefreshWorkspace());
      setStatusMessage(
        vi ? 'Đã xóa toàn bộ PO và PP.' : 'Cleared all PO & PP data.'
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : vi
          ? 'Lỗi khi xóa dữ liệu.'
          : 'Failed to clear data.'
      );
    } finally {
      setIsImporting(false);
    }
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

  const columns: { key: ColumnKey; label: string }[] = [
    { key: 'wsvPo', label: 'WSV PO' },
    { key: 'factoryPo', label: 'ON PO' },
    { key: 'buyerItem', label: 'BUYER ITEM' },
    { key: 'colorWay', label: 'COLOR WAY' },
    { key: 'totalCtns', label: 'CTNS' },
    { key: 'totalPairs', label: 'PAIRS' },
    { key: 'checkStatus', label: 'CHECK' },
    { key: 'sourceFile', label: 'SOURCE FILE' },
  ];

  const matchingPopoverValues = useMemo(() => {
    if (!openFilterCol) return [];
    const all = getDistinctValues(openFilterCol);
    const q = popoverQuery.trim().toLowerCase();
    if (!q) return all;
    return all.filter((v) => v.toLowerCase().includes(q));
  }, [openFilterCol, popoverQuery, roleDatabaseRows]);

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <section className="panel">
        <div className="panel-body space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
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

              <div className="relative flex-1 min-w-[240px] max-w-sm">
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

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200"
                >
                  <X size={13} />
                  {vi ? 'Clear Filter' : 'Clear Filter'}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onRefreshWorkspace && (
                <button
                  type="button"
                  disabled={isRefreshing}
                  onClick={handleManualRefresh}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <RefreshCw
                    size={15}
                    className={isRefreshing ? 'animate-spin' : ''}
                  />
                  {vi ? 'Sync' : 'Sync'}
                </button>
              )}

              <button
                type="button"
                disabled={selectedRowsWithPp.length === 0}
                onClick={() => handleOpenShowModal()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
              >
                <Eye size={15} />
                Show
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
                    ? `Sync to Server (${(ppWorkspace.databaseRows || []).length} PO)`
                    : `Sync to Server (${(ppWorkspace.databaseRows || []).length} POs)`}
                </button>
              )}

              {/* Always visible: dimmed when none selected, bright when selected */}
              {isAdmin && (
                <button
                  type="button"
                  disabled={isImporting || validSelectedKeys.length === 0}
                  onClick={handleDeleteSelectedPOs}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-semibold transition-all ${
                    validSelectedKeys.length > 0
                      ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100 cursor-pointer'
                      : 'border-slate-200 bg-slate-100 text-slate-400 opacity-60 cursor-not-allowed'
                  }`}
                >
                  <Trash2 size={15} />
                  {validSelectedKeys.length > 0
                    ? `Selected (${validSelectedKeys.length})`
                    : 'Selected'}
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
                  {vi ? 'Clear All' : 'Clear All'}
                </button>
              )}

              <button
                type="button"
                disabled={isExporting || selectedRowsWithPp.length === 0}
                onClick={() => handleExportPackingList()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                <Download size={15} />
                {vi ? 'Export Packing List' : 'Export Packing List'}
                {selectedRowsWithPp.length > 0
                  ? ` (${selectedRowsWithPp.length})`
                  : ''}
              </button>
            </div>
          </div>

          {(statusMessage || errorMessage) && (
            <div className="pt-1">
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
        </div>
      </section>

      {/* PO & PP Database Table — Full list shown without inner vertical scroll clipping */}
      <section className="panel" ref={tableWrapRef}>
        <div className="panel-body">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900">
              {vi
                ? `PO & PP Database (${roleDatabaseRows.length})`
                : `PO & PP Database (${roleDatabaseRows.length})`}
            </h3>
            <span className="text-xs text-slate-500">
              {vi
                ? `Showing ${filteredRows.length} / ${roleDatabaseRows.length} POs`
                : `Showing ${filteredRows.length} / ${roleDatabaseRows.length} POs`}
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-slate-800">
                  <th className="w-11 px-3 py-2.5 text-center align-middle">
                    <div className="flex items-center justify-center">
                      <input
                        type="checkbox"
                        checked={allVisibleChecked}
                        onChange={toggleSelectAllVisible}
                        aria-label="Select all visible POs"
                        style={{ width: '14px', height: '14px' }}
                        className="rounded border-slate-300 cursor-pointer"
                      />
                    </div>
                  </th>

                  {columns.map((col) => {
                    const activeVals = columnFilters[col.key] || [];
                    const isOpen = openFilterCol === col.key;
                    const summaryText =
                      activeVals.length === 0
                        ? 'ALL'
                        : activeVals.length === 1
                        ? activeVals[0] || '(Blank)'
                        : `${activeVals.length} sel`;

                    return (
                      <th
                        key={col.key}
                        className="relative px-3 py-2 text-left align-top font-normal normal-case whitespace-nowrap"
                      >
                        <div className="text-[12px] font-bold uppercase tracking-wide text-slate-800">
                          {col.label}
                        </div>

                        <div className="mt-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPopoverQuery('');
                              setOpenFilterCol(isOpen ? null : col.key);
                            }}
                            className={`inline-flex h-5 max-w-[74px] items-center justify-between gap-1 rounded border bg-white px-1.5 text-[10px] leading-none transition-colors ${
                              activeVals.length > 0 || isOpen
                                ? 'border-blue-400 font-semibold text-blue-700'
                                : 'border-slate-200 font-medium text-slate-400 hover:border-slate-300'
                            }`}
                          >
                            <span className="truncate">{summaryText}</span>
                            <span className="text-[8px] text-slate-400">▼</span>
                          </button>
                        </div>

                        {isOpen && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="fixed z-50 mt-1.5 w-64 rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-700 shadow-xl"
                          >
                            <input
                              type="text"
                              value={popoverQuery}
                              onChange={(e) => setPopoverQuery(e.target.value)}
                              placeholder="Type or paste to search..."
                              className="mb-2 w-full rounded-md border border-blue-400 px-2 py-1 text-xs text-slate-800 focus:outline-none"
                            />

                            <div className="mb-2 flex items-center justify-between gap-1.5 text-[10px]">
                              <button
                                type="button"
                                onClick={() =>
                                  setColumnFilters((prev) => ({
                                    ...prev,
                                    [col.key]: matchingPopoverValues,
                                  }))
                                }
                                className="rounded border border-slate-200 bg-white px-2 py-0.5 font-medium text-slate-700 hover:bg-slate-50"
                              >
                                Select results ({matchingPopoverValues.length})
                              </button>
                              <button
                                type="button"
                                onClick={() => clearColumnFilter(col.key)}
                                className="rounded border border-slate-200 bg-white px-2 py-0.5 font-medium text-slate-500 hover:bg-slate-50"
                              >
                                Clear selection
                              </button>
                            </div>

                            <div className="max-h-48 overflow-y-auto divide-y divide-slate-50">
                              {matchingPopoverValues.length === 0 ? (
                                <div className="py-3 text-center text-[11px] text-slate-400">
                                  No matches
                                </div>
                              ) : (
                                matchingPopoverValues.map((val) => {
                                  const checked = activeVals.includes(val);
                                  return (
                                    <label
                                      key={val || '(blank)'}
                                      onClick={() =>
                                        toggleColumnFilterValue(col.key, val)
                                      }
                                      className="flex cursor-pointer items-center gap-2 py-1.5 px-1 hover:bg-slate-50"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => {}}
                                        style={{
                                          width: '13px',
                                          height: '13px',
                                          minWidth: '13px',
                                        }}
                                        className="rounded border-slate-300 cursor-pointer"
                                      />
                                      <span className="truncate text-[11px] text-slate-700">
                                        {val || '(Blank)'}
                                      </span>
                                    </label>
                                  );
                                })
                              )}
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
                        <td className="w-11 px-3 py-2.5 text-center align-middle">
                          <div
                            className="flex items-center justify-center"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleSelectRow(d.key)}
                              aria-label={`Select ${d.wsvPo}`}
                              style={{ width: '14px', height: '14px' }}
                              className="rounded border-slate-300 cursor-pointer"
                            />
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-left font-bold text-slate-900 whitespace-nowrap">
                          {d.wsvPo || '—'}
                        </td>
                        <td className="px-3 py-2.5 text-left text-slate-700 whitespace-nowrap">
                          {d.factoryPo || '—'}
                        </td>
                        <td className="px-3 py-2.5 text-left text-slate-700 whitespace-nowrap">
                          {d.buyerItem || '—'}
                        </td>
                        <td className="px-3 py-2.5 text-left text-slate-700 whitespace-nowrap">
                          {d.colorWay || '—'}
                        </td>
                        <td className="px-3 py-2.5 text-left font-medium tabular-nums text-slate-800 whitespace-nowrap">
                          {Number(d.totalCtns || 0).toLocaleString()}
                        </td>
                        <td className="px-3 py-2.5 text-left font-medium tabular-nums text-slate-800 whitespace-nowrap">
                          {Number(d.totalPairs || 0).toLocaleString()}
                        </td>
                        <td className="px-3 py-2.5 text-left whitespace-nowrap">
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
                        <td className="px-3 py-2.5 text-left text-slate-500 whitespace-nowrap">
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
                  {vi ? 'Export This PO' : 'Export This PO'}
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

            <div className="border-b border-slate-200 bg-white px-5 py-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="text-slate-500">
                  {vi ? 'Source File:' : 'Source File:'}{' '}
                  <span className="font-medium text-slate-800">
                    {activeModalRow.sourceFile || '—'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-sm font-bold text-slate-900">
                  <span>
                    CTNS: {activeModalRow.totalCtns.toLocaleString()}
                  </span>
                  <span>
                    PAIRS: {activeModalRow.totalPairs.toLocaleString()}
                  </span>
                  <span>
                    EMPTY: {Number(activeModalRow.emptyCount || 0).toLocaleString()}
                  </span>
                </div>
              </div>

              {activeModalSizeSummary.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="mr-1 font-semibold text-slate-600">
                    {vi ? 'Size Breakdown:' : 'Size Breakdown:'}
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