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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Checkbox } from '@/components/ui/checkbox';
import ColumnFilter from '@/app/column-filter';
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

interface GroupedModalCarton {
  cartonNo: number;
  sizeDisplay: string;
  totalQty: number;
  isMix: boolean;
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

  // Column filter state matching PO Control
  const [filter, setFilter] = useState<Record<string, string[]>>({});

  const vi = language === 'VI';

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsShowModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    if (!onRefreshWorkspace) return;
    Promise.resolve(onRefreshWorkspace()).catch(() => {});
  }, [isAdmin]);

  useEffect(() => {
    if (!onRefreshWorkspace || isAdmin) return;
    const timer = window.setInterval(() => {
      Promise.resolve(onRefreshWorkspace()).catch(() => {});
    }, 5000);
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

  const columns: [ColumnKey, string][] = [
    ['wsvPo', 'WSV PO'],
    ['factoryPo', 'ON PO'],
    ['buyerItem', 'BUYER ITEM'],
    ['colorWay', 'COLOR WAY'],
    ['totalCtns', 'CTNS'],
    ['totalPairs', 'PAIRS'],
    ['checkStatus', 'CHECK'],
    ['sourceFile', 'SOURCE FILE'],
  ];

  const cellFilterDisplayValue = (row: AggregatedPORow, key: ColumnKey): string => {
    if (key === 'totalCtns' || key === 'totalPairs') {
      const num = Number(row[key] ?? 0);
      return num > 0 ? String(num) : '—';
    }
    return String(row[key] || '—');
  };

  const filterOptions = useMemo(() => {
    return Object.fromEntries(
      columns.map(([key]) => {
        const distinct = Array.from(
          new Set(roleDatabaseRows.map((row) => cellFilterDisplayValue(row, key)))
        ).sort((a, b) =>
          key === 'totalCtns' || key === 'totalPairs'
            ? a === '—'
              ? -1
              : b === '—'
              ? 1
              : Number(a) - Number(b)
            : a.localeCompare(b)
        );
        return [key, distinct];
      })
    ) as Record<ColumnKey, string[]>;
  }, [roleDatabaseRows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return roleDatabaseRows.filter((d) => {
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

      return columns.every(([k]) => {
        const sel = filter[k];
        if (!sel || sel.length === 0) return true;
        return sel.includes(cellFilterDisplayValue(d, k));
      });
    });
  }, [roleDatabaseRows, searchQuery, filter]);

  const validSelectedKeys = useMemo(
    () =>
      selectedKeys.filter((k) => roleDatabaseRows.some((d) => d.key === k)),
    [selectedKeys, roleDatabaseRows]
  );

  const selectedKeySet = useMemo(
    () => new Set(validSelectedKeys),
    [validSelectedKeys]
  );

  const selectedRowsWithPp = useMemo(
    () =>
      roleDatabaseRows.filter(
        (d) =>
          selectedKeySet.has(d.key) &&
          (normalizedCartonsMap.get(d.key) || []).length > 0
      ),
    [roleDatabaseRows, selectedKeySet, normalizedCartonsMap]
  );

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
    const bySize = new Map<string, number>();
    for (const c of activeModalCartons) {
      const sz = String(c.size ?? '').trim();
      const qty = Number(c.qty || 0);
      if (sz && qty > 0) {
        bySize.set(sz, (bySize.get(sz) || 0) + qty);
      }
    }
    if (bySize.size === 0 && activeModalRow?.sizeQty) {
      for (const [sz, qty] of Object.entries(activeModalRow.sizeQty)) {
        if (Number(qty) > 0) bySize.set(sz, Number(qty));
      }
    }
    return Array.from(bySize.entries()).sort(([a], [b]) =>
      compareSizes(a, b)
    );
  }, [activeModalCartons, activeModalRow]);

  // Group mixed cartons into 1 row matching Phiếu in_2.xlsx ("10.5(3), 11(3)")
  const groupedModalCartons = useMemo<GroupedModalCarton[]>(() => {
    const byCarton = new Map<number, Map<string, number>>();

    for (const c of activeModalCartons) {
      const cNo = Number(c.cartonNo);
      const sz = String(c.size ?? '').trim();
      const qty = Number(c.qty || 0);
      if (!Number.isFinite(cNo) || cNo <= 0 || qty <= 0) continue;

      let szMap = byCarton.get(cNo);
      if (!szMap) {
        szMap = new Map<string, number>();
        byCarton.set(cNo, szMap);
      }
      szMap.set(sz, (szMap.get(sz) || 0) + qty);
    }

    return Array.from(byCarton.keys())
      .sort((a, b) => a - b)
      .map((cNo) => {
        const entries = Array.from(byCarton.get(cNo)!.entries()).sort(
          ([a], [b]) => compareSizes(a, b)
        );
        const totalQty = entries.reduce((sum, [, q]) => sum + q, 0);
        const isMix = entries.length > 1;
        const sizeDisplay = isMix
          ? entries.map(([sz, q]) => `${sz}(${q})`).join(', ')
          : entries[0]?.[0] || '';

        return {
          cartonNo: cNo,
          sizeDisplay,
          totalQty,
          isMix,
        };
      });
  }, [activeModalCartons]);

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
        ? roleDatabaseRows.filter((d) => selectedKeySet.has(d.key))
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

  return (
    <>
      <section className="panel">
        <div className="panel-body">
          <div className="row wrap">
            {isAdmin && (
              <>
                <input
                  ref={masterInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  multiple
                  hidden
                  onChange={handleImportMasterFiles}
                />
                <button
                  type="button"
                  className="primary"
                  disabled={isImporting}
                  onClick={() => masterInputRef.current?.click()}
                >
                  <Upload size={16} />
                  Master File
                </button>

                <input
                  ref={ppInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  multiple
                  hidden
                  onChange={handleImportPPFiles}
                />
                <button
                  type="button"
                  disabled={isImporting}
                  onClick={() => ppInputRef.current?.click()}
                >
                  <FileSpreadsheet size={16} />
                  {vi ? 'Nhập PP' : 'Import PP'}
                </button>

                <button
                  type="button"
                  className="danger"
                  disabled={isImporting || validSelectedKeys.length === 0}
                  onClick={handleDeleteSelectedPOs}
                >
                  <Trash2 size={16} />
                  {validSelectedKeys.length > 0
                    ? `${vi ? 'Xóa mục đã chọn' : 'Delete selected'} (${validSelectedKeys.length})`
                    : vi
                    ? 'Xóa mục đã chọn'
                    : 'Delete selected'}
                </button>

                <button
                  type="button"
                  className="danger"
                  disabled={isImporting || roleDatabaseRows.length === 0}
                  onClick={handleClearData}
                >
                  <Trash2 size={16} />
                  {vi ? 'Xóa toàn bộ' : 'Clear All'}
                </button>

                {hasUnsyncedLocalData && (
                  <button
                    type="button"
                    className="orange"
                    disabled={isImporting}
                    onClick={() => onSavePPWorkspace(ppWorkspace)}
                  >
                    <CloudUpload size={16} />
                    {vi
                      ? `Sync lên Server (${(ppWorkspace.databaseRows || []).length} PO)`
                      : `Sync to Server (${(ppWorkspace.databaseRows || []).length} POs)`}
                  </button>
                )}
              </>
            )}

            {onRefreshWorkspace && (
              <button
                type="button"
                disabled={isRefreshing}
                onClick={handleManualRefresh}
              >
                <RefreshCw
                  size={16}
                  className={isRefreshing ? 'animate-spin' : ''}
                />
                {vi ? 'Đồng bộ' : 'Sync'}
              </button>
            )}

            <button
              type="button"
              className="primary"
              disabled={selectedRowsWithPp.length === 0}
              onClick={() => handleOpenShowModal()}
            >
              <Eye size={16} />
              Show
              {selectedRowsWithPp.length > 0
                ? ` (${selectedRowsWithPp.length})`
                : ''}
            </button>

            <button
              type="button"
              className="export-usage"
              disabled={isExporting || selectedRowsWithPp.length === 0}
              onClick={() => handleExportPackingList()}
            >
              <Download size={16} />
              {vi ? 'Xuất Packing List' : 'Export Packing List'}
              {selectedRowsWithPp.length > 0
                ? ` (${selectedRowsWithPp.length})`
                : ''}
            </button>

            <div className="row grow" style={{ minWidth: '220px' }}>
              <Search size={16} />
              <input
                className="grow"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  vi
                    ? 'Tìm WSV PO, ON PO, Buyer Item, Color...'
                    : 'Search WSV PO, ON PO, Buyer Item, Color...'
                }
              />
            </div>
          </div>

          {statusMessage && (
            <p className="mt" style={{ color: '#15803d', fontWeight: 600 }}>
              {statusMessage}
            </p>
          )}
          {errorMessage && <p className="error mt">{errorMessage}</p>}
        </div>

        <div className="toolbar">
          <span>
            {vi ? 'Tổng PO' : 'Total POs'}: <b>{roleDatabaseRows.length}</b> ·{' '}
            {vi ? 'PO đã chọn' : 'Selected POs'}:{' '}
            <b>{validSelectedKeys.length}</b> ·{' '}
            {vi ? 'PO đang hiện' : 'Visible POs'}: <b>{filteredRows.length}</b>
          </span>
          <div className="row">
            <button
              type="button"
              onClick={() =>
                setSelectedKeys([
                  ...new Set([
                    ...validSelectedKeys,
                    ...filteredRows.map((o) => o.key),
                  ]),
                ])
              }
            >
              {vi ? 'Chọn tất cả đang hiện' : 'Select all shown'}
            </button>
            <button
              type="button"
              onClick={() =>
                setSelectedKeys(
                  validSelectedKeys.filter(
                    (id) => !filteredRows.some((o) => o.key === id)
                  )
                )
              }
            >
              {vi ? 'Bỏ chọn tất cả' : 'Unselect all shown'}
            </button>
            <button
              type="button"
              onClick={() => {
                setFilter({});
                setSearchQuery('');
              }}
            >
              {vi ? 'Xóa bộ lọc' : 'Clear Filter'}
            </button>
          </div>
        </div>

        <div className="po-scroll full-po-list">
          <Table>
            <colgroup>
              {[3, 12, 12, 13, 13, 8, 8, 8, 23].map((width, i) => (
                <col key={i} style={{ width: width + '%' }} />
              ))}
            </colgroup>
            <TableHeader>
              <TableRow>
                <TableHead>
                  <div className="po-column-heading po-select-heading">✓</div>
                  <div className="po-filter-space" aria-hidden="true" />
                </TableHead>
                {columns.map(([key, label]) => (
                  <TableHead key={key}>
                    <div className="po-column-heading">{label}</div>
                    <ColumnFilter
                      label={label}
                      values={filterOptions[key] || []}
                      numeric={key === 'totalCtns' || key === 'totalPairs'}
                      selected={filter[key] || []}
                      language={language}
                      display={(value) =>
                        key === 'totalCtns' || key === 'totalPairs'
                          ? value === '—'
                            ? '—'
                            : Number(value).toLocaleString()
                          : value
                      }
                      onChange={(values) =>
                        setFilter((current) => ({ ...current, [key]: values }))
                      }
                    />
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {!filteredRows.length && (
                <TableRow>
                  <TableCell
                    colSpan={columns.length + 1}
                    className="po-empty-result"
                  >
                    {vi
                      ? 'Không có PO phù hợp.'
                      : 'No POs match the filters.'}
                  </TableCell>
                </TableRow>
              )}
              {filteredRows.map((d) => {
                const isChecked = selectedKeySet.has(d.key);
                const hasCartons =
                  (normalizedCartonsMap.get(d.key) || []).length > 0;

                return (
                  <TableRow
                    key={d.key}
                    className="selectable-po-row"
                    data-selected={isChecked}
                    onClick={(e) => {
                      if (
                        (e.target as HTMLElement).closest(
                          'button,a,input,[role=checkbox]'
                        )
                      ) {
                        return;
                      }
                      toggleSelectRow(d.key);
                    }}
                    onDoubleClick={() => {
                      if (hasCartons) {
                        handleOpenShowModal([d.key]);
                      }
                    }}
                  >
                    <TableCell>
                      <Checkbox
                        aria-label={'Select ' + d.wsvPo}
                        checked={isChecked}
                        onCheckedChange={(c) =>
                          setSelectedKeys((prev) =>
                            c
                              ? [...new Set([...prev, d.key])]
                              : prev.filter((k) => k !== d.key)
                          )
                        }
                      />
                    </TableCell>
                    <TableCell>
                      <b className="po-number">{d.wsvPo || '—'}</b>
                    </TableCell>
                    <TableCell>{d.factoryPo || '—'}</TableCell>
                    <TableCell>{d.buyerItem || '—'}</TableCell>
                    <TableCell>{d.colorWay || '—'}</TableCell>
                    <TableCell>
                      {Number(d.totalCtns || 0) > 0
                        ? Number(d.totalCtns).toLocaleString()
                        : '—'}
                    </TableCell>
                    <TableCell>
                      {Number(d.totalPairs || 0) > 0
                        ? Number(d.totalPairs).toLocaleString()
                        : '—'}
                    </TableCell>
                    <TableCell>
                      {d.checkStatus === 'CHECK' ? (
                        <span className="badge status-Cancelled">CHECK</span>
                      ) : d.checkStatus === 'Master only' ? (
                        <span className="badge">Master only</span>
                      ) : (
                        ''
                      )}
                    </TableCell>
                    <TableCell>{d.sourceFile || '—'}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </section>

      {/* Modal matching Phiếu in_2.xlsx layout */}
      {isShowModalOpen && activeModalRow && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[1px]"
          onClick={() => setIsShowModalOpen(false)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header matching Phiếu in_2.xlsx */}
            <div className="bg-[#14263D] px-5 py-3 text-center text-white">
              <div className="flex items-center justify-between">
                <div className="w-24" />
                <div>
                  <h2 className="text-lg font-bold tracking-wide">
                    PACKING LIST
                  </h2>
                  <p className="mt-0.5 text-[11px] font-semibold tracking-wider text-[#7CE0EC]">
                    CARTON DETAIL • SHIPMENT PACKING RECORD
                  </p>
                </div>
                <div className="row">
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={() => handleExportPackingList([activeModalRow])}
                  >
                    <Download size={14} />
                    {vi ? 'Xuất PO này' : 'Export'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsShowModalOpen(false)}
                    aria-label="Close modal"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>
            </div>

            {modalPoKeys.length > 1 && (
              <div className="row wrap border-b border-slate-200 bg-white px-5 py-2">
                {modalPoKeys.map((k) => {
                  const po = roleDatabaseRows.find((r) => r.key === k);
                  if (!po) return null;
                  const active = k === activeModalKey;
                  return (
                    <button
                      key={k}
                      type="button"
                      className={active ? 'primary' : ''}
                      onClick={() => setActiveModalKey(k)}
                    >
                      {po.wsvPo} ({po.factoryPo})
                    </button>
                  );
                })}
              </div>
            )}

            {/* Metadata & Summary block matching Phiếu in_2.xlsx */}
            <div className="border-b border-slate-200 bg-white px-5 py-3 space-y-2.5 text-xs">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded bg-slate-100 px-2.5 py-1.5">
                  <div className="text-[10px] font-bold text-slate-500">
                    CUSTOMER PO
                  </div>
                  <div className="font-bold text-slate-900">
                    {activeModalRow.factoryPo || '—'}
                  </div>
                </div>
                <div className="rounded bg-slate-100 px-2.5 py-1.5">
                  <div className="text-[10px] font-bold text-slate-500">
                    FACTORY PO
                  </div>
                  <div className="font-bold text-slate-900">
                    {activeModalRow.wsvPo || '—'}
                  </div>
                </div>
                <div className="rounded bg-slate-100 px-2.5 py-1.5">
                  <div className="text-[10px] font-bold text-slate-500">
                    COLOR
                  </div>
                  <div className="font-bold text-slate-900">
                    {activeModalRow.colorWay || '—'}
                  </div>
                </div>
                <div className="rounded bg-slate-100 px-2.5 py-1.5">
                  <div className="text-[10px] font-bold text-slate-500">
                    BUYER ITEM
                  </div>
                  <div className="font-bold text-slate-900">
                    {activeModalRow.buyerItem || '—'}
                  </div>
                </div>
              </div>

              <div className="row spread wrap">
                <div className="row wrap">
                  <span className="rounded bg-[#DCEEF1] px-2.5 py-1 font-bold text-[#143A4B]">
                    TOTAL SIZE: {activeModalSizeSummary.length}
                  </span>
                  <span className="rounded bg-[#EAF3F7] px-2.5 py-1 font-bold text-[#183153]">
                    TOTAL CARTONS: {groupedModalCartons.length.toLocaleString()}
                  </span>
                  <span className="rounded bg-[#EAF3F7] px-2.5 py-1 font-bold text-[#183153]">
                    TOTAL PAIRS:{' '}
                    {groupedModalCartons
                      .reduce((s, r) => s + r.totalQty, 0)
                      .toLocaleString()}
                  </span>
                  <span className="rounded bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
                    EMPTY: {Number(activeModalRow.emptyCount || 0).toLocaleString()}
                  </span>
                </div>
                <span className="text-slate-500">
                  Source: <b>{activeModalRow.sourceFile || '—'}</b>
                </span>
              </div>

              {activeModalSizeSummary.length > 0 && (
                <div className="row wrap">
                  <b>{vi ? 'Tổng theo size:' : 'Size Breakdown:'}</b>
                  {activeModalSizeSummary.map(([sz, qty]) => (
                    <span key={sz} className="badge">
                      Size {sz}: <strong>{qty.toLocaleString()}</strong>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* CARTON BREAKDOWN Table matching Phiếu in_2.xlsx */}
            <div className="flex-1 overflow-auto p-5">
              <div className="overflow-hidden rounded-xl border border-[#14263D]">
                <div className="bg-[#14263D] py-2 text-center text-xs font-bold tracking-wider text-white">
                  CARTON BREAKDOWN
                </div>
                <table className="w-full border-collapse text-xs">
                  <thead className="sticky top-0 z-10">
                    <tr className="bg-[#087E8B] text-white">
                      <th className="border-r border-slate-300/30 px-3 py-2.5 text-center">
                        CARTON NO.
                      </th>
                      <th className="border-r border-slate-300/30 px-3 py-2.5 text-center">
                        SIZE
                      </th>
                      <th className="px-3 py-2.5 text-center">QTY (PRS)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groupedModalCartons.map((row, idx) => (
                      <tr
                        key={row.cartonNo}
                        className={
                          idx % 2 === 1 ? 'bg-[#F2F4F7]' : 'bg-white'
                        }
                      >
                        <td className="border-t border-r border-slate-300 px-3 py-2 text-center font-medium text-[#24364B]">
                          {row.cartonNo}
                        </td>
                        <td
                          className={`border-t border-r border-slate-300 px-3 py-2 text-center text-[#24364B] ${
                            row.isMix ? 'font-semibold' : ''
                          }`}
                        >
                          {row.sizeDisplay}
                        </td>
                        <td className="border-t border-slate-300 px-3 py-2 text-center font-medium text-[#24364B]">
                          {row.totalQty.toLocaleString()}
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
    </>
  );
}