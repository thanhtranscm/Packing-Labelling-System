'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  generatePhieuInWorkbook,
  isMasterPlanWorkbook,
  mergePPWorkspace,
  parseMasterPlanBuffer,
  parseSinglePPBuffer,
  SupportedLang,
} from '@/lib/pp-manager';
import {
  MasterPORecord,
  PPCartonRow,
  PPDatabaseRow,
  PPWorkspaceState,
} from '@/types/pp';
import ExcelJS from 'exceljs';

interface PPPackingWorkspaceProps {
  ppWorkspace: PPWorkspaceState;
  masterRows: Record<string, unknown>[];
  onSavePPWorkspace: (nextState: PPWorkspaceState) => Promise<void>;
  language?: SupportedLang;
  isAdmin?: boolean;
  company?: string;
}

interface UnifiedPORow {
  key: string;
  wsvPo: string;
  factoryPo: string;
  buyerItem: string;
  colorWay: string;
  ctns: number;
  pairs: number;
  sourceFile: string;
  hasDetailPP: boolean;
  checkStatus: '' | 'CHECK';
}

const I18N = {
  en: {
    title: 'PP & Packing List',
    importMasterBtn: 'Import',
    importMasterTitle: 'Import master Packing Plan file (.xlsx)',
    importPPBtn: 'Import PP',
    importPPTitle: 'Import one or multiple detail PP files (.xlsx)',
    searchPlaceholder: 'Search WSV PO, ON PO, Buyer Item, Color...',
    clearSearch: 'Clear',
    exportBtn: 'Export Packing List',
    exportCount: (n: number) => `Export Packing List (${n} PO${n > 1 ? 's' : ''})`,
    clearAllBtn: 'Clear Data',
    clearConfirm: 'Clear all imported PP & Master data in this workspace?',
    tableTitle: 'PO & PP Database',
    showingCount: (shown: number, total: number) => `Showing ${shown} / ${total} POs`,
    selectedCount: (n: number) => `${n} selected`,
    selectAll: 'Select all',
    colWsvPo: "WSV' PO",
    colOnPo: "ON' PO",
    colBuyerItem: 'Buyer Item',
    colColorWay: 'Color Way',
    colCtns: 'CTNS',
    colPairs: 'PAIRS',
    colCheck: 'CHECK',
    colSource: 'Source File',
    emptyAdmin: 'No PO data yet. Click "Import" for the master file or "Import PP" for detail PP files.',
    emptyUser: 'No PO data available yet. Please contact an Admin to import PP files.',
    noMatch: 'No PO matches your search filter.',
    masterOnlyBadge: 'Master only',
    importing: 'Importing...',
    exporting: 'Exporting...',
    importMasterSuccess: (count: number, file: string) =>
      `Imported ${count} POs from master file "${file}".`,
    importPPSuccess: (poCount: number, fileCount: number) =>
      `Imported ${poCount} POs from ${fileCount} PP file(s).`,
    noPrintableSelected:
      'Selected PO(s) only have master file data. Please import their detail PP file(s) before exporting a Packing List.',
    selectAtLeastOne: 'Please select at least 1 PO to export.',
    readOnlyNotice: 'View & Print mode (User role)',
  },
  vi: {
    title: 'PP & Phiếu In',
    importMasterBtn: 'Import',
    importMasterTitle: 'Import file tổng Packing Plan (.xlsx)',
    importPPBtn: 'Import PP',
    importPPTitle: 'Import 1 hoặc nhiều file PP chi tiết (.xlsx)',
    searchPlaceholder: 'Tìm WSV PO, ON PO, Mã hàng, Màu sắc...',
    clearSearch: 'Xóa',
    exportBtn: 'Xuất Phiếu in',
    exportCount: (n: number) => `Xuất Phiếu in (${n} PO)`,
    clearAllBtn: 'Xóa dữ liệu',
    clearConfirm: 'Xóa toàn bộ dữ liệu PP và file tổng đã nhập?',
    tableTitle: 'Danh sách PO & PP Database',
    showingCount: (shown: number, total: number) => `Hiển thị ${shown} / ${total} PO`,
    selectedCount: (n: number) => `Đã chọn ${n} PO`,
    selectAll: 'Chọn tất cả',
    colWsvPo: "WSV' PO",
    colOnPo: "ON' PO",
    colBuyerItem: 'Buyer Item',
    colColorWay: 'Color Way',
    colCtns: 'CTNS',
    colPairs: 'PAIRS',
    colCheck: 'CHECK',
    colSource: 'File nguồn',
    emptyAdmin: 'Chưa có dữ liệu PO. Bấm "Import" để tải file tổng hoặc "Import PP" để tải file PP chi tiết.',
    emptyUser: 'Chưa có dữ liệu PO. Vui lòng liên hệ Admin để tải dữ liệu lên.',
    noMatch: 'Không tìm thấy PO nào khớp từ khóa tìm kiếm.',
    masterOnlyBadge: 'File tổng',
    importing: 'Đang nhập...',
    exporting: 'Đang xuất...',
    importMasterSuccess: (count: number, file: string) =>
      `Đã nhập ${count} PO từ file tổng "${file}".`,
    importPPSuccess: (poCount: number, fileCount: number) =>
      `Đã nhập ${poCount} PO từ ${fileCount} file PP.`,
    noPrintableSelected:
      'PO đang chọn mới có dữ liệu từ file tổng. Cần import file PP chi tiết của PO này để xuất Phiếu in.',
    selectAtLeastOne: 'Vui lòng tick chọn ít nhất 1 PO để xuất Phiếu in.',
    readOnlyNotice: 'Chế độ Xem & Xuất Phiếu in (Tài khoản User)',
  },
};

export default function PPPackingWorkspace({
  ppWorkspace,
  masterRows,
  onSavePPWorkspace,
  language = 'en',
  isAdmin = true,
  company = 'WSV',
}: PPPackingWorkspaceProps) {
  const lang: SupportedLang = language === 'vi' ? 'vi' : 'en';
  const t = I18N[lang];

  const masterInputRef = useRef<HTMLInputElement | null>(null);
  const ppInputRef = useRef<HTMLInputElement | null>(null);

  const [localSearch, setLocalSearch] = useState<string>('');
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [isImporting, setIsImporting] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');

  const masterLookup = useMemo(() => {
    const map = new Map<string, { pairs: number; ctns: number; record?: MasterPORecord }>();
    for (const row of masterRows || []) {
      const wsv = String(row["WSV' PO"] ?? row.wsvPo ?? '').trim();
      const on = String(row["ON' PO"] ?? row.factoryPo ?? '').trim();
      if (!wsv && !on) continue;
      const key = `${wsv}__${on}`;
      const pairs = Number(row['QUANTITY (PRS)'] ?? row.totalPairs ?? 0) || 0;
      const ctns = Number(row['CARTON NO. (CTNS)'] ?? row.totalCtns ?? 0) || 0;
      const prev = map.get(key);
      map.set(key, {
        pairs: (prev?.pairs || 0) + pairs,
        ctns: (prev?.ctns || 0) + ctns,
      });
    }
    for (const m of ppWorkspace.masterRecords || []) {
      const key = `${m.wsvPo}__${m.factoryPo}`;
      map.set(key, { pairs: m.totalPairs, ctns: m.totalCtns, record: m });
    }
    return map;
  }, [masterRows, ppWorkspace.masterRecords]);

  const unifiedRows = useMemo<UnifiedPORow[]>(() => {
    const grouped = new Map<string, UnifiedPORow>();

    for (const d of ppWorkspace.databaseRows || []) {
      const key = `${d.wsvPo}__${d.factoryPo}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.ctns += d.totalCtns;
        existing.pairs += d.totalPairs;
        existing.hasDetailPP = true;
      } else {
        grouped.set(key, {
          key,
          wsvPo: d.wsvPo,
          factoryPo: d.factoryPo,
          buyerItem: d.buyerItem,
          colorWay: d.colorWay,
          ctns: d.totalCtns,
          pairs: d.totalPairs,
          sourceFile: d.sourceFile,
          hasDetailPP: true,
          checkStatus: '',
        });
      }
    }

    for (const m of ppWorkspace.masterRecords || []) {
      const key = `${m.wsvPo}__${m.factoryPo}`;
      if (!grouped.has(key)) {
        grouped.set(key, {
          key,
          wsvPo: m.wsvPo,
          factoryPo: m.factoryPo,
          buyerItem: m.buyerItem,
          colorWay: m.colorWay,
          ctns: m.totalCtns,
          pairs: m.totalPairs,
          sourceFile: m.sourceFile,
          hasDetailPP: false,
          checkStatus: '',
        });
      }
    }

    const list = Array.from(grouped.values());
    for (const item of list) {
      if (item.hasDetailPP) {
        const ref = masterLookup.get(item.key);
        if (ref && (ref.pairs > 0 || ref.ctns > 0)) {
          if (ref.pairs !== item.pairs || (ref.ctns > 0 && ref.ctns !== item.ctns)) {
            item.checkStatus = 'CHECK';
          }
        }
      }
    }

    return list;
  }, [ppWorkspace.databaseRows, ppWorkspace.masterRecords, masterLookup]);

  const filteredRows = useMemo(() => {
    const q = localSearch.trim().toLowerCase();
    if (!q) return unifiedRows;
    return unifiedRows.filter(
      (r) =>
        r.wsvPo.toLowerCase().includes(q) ||
        r.factoryPo.toLowerCase().includes(q) ||
        r.buyerItem.toLowerCase().includes(q) ||
        r.colorWay.toLowerCase().includes(q)
    );
  }, [unifiedRows, localSearch]);

  const allFilteredSelected =
    filteredRows.length > 0 && filteredRows.every((r) => selectedKeys.has(r.key));

  const toggleSelectAllFiltered = () => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const r of filteredRows) next.delete(r.key);
      } else {
        for (const r of filteredRows) next.add(r.key);
      }
      return next;
    });
  };

  const toggleRowKey = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleImportMasterFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!isAdmin) return;
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setIsImporting(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      let nextState = ppWorkspace;
      let totalMasterCount = 0;
      for (const file of files) {
        const buf = await file.arrayBuffer();
        const records = await parseMasterPlanBuffer(buf, file.name, lang);
        totalMasterCount += records.length;
        nextState = mergePPWorkspace(nextState, { masterRecords: records });
      }
      await onSavePPWorkspace(nextState);
      setStatusMessage(t.importMasterSuccess(totalMasterCount, files[0].name));
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsImporting(false);
    }
  };

  const handleImportPPFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!isAdmin) return;
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setIsImporting(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      let nextState = ppWorkspace;
      let totalPOs = 0;
      for (const file of files) {
        const buf = await file.arrayBuffer();
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(buf);
        if (isMasterPlanWorkbook(wb)) {
          const records = await parseMasterPlanBuffer(buf, file.name, lang);
          totalPOs += records.length;
          nextState = mergePPWorkspace(nextState, { masterRecords: records });
        } else {
          const parsed = await parseSinglePPBuffer(buf, file.name, lang);
          totalPOs += parsed.databaseRows.length;
          nextState = mergePPWorkspace(nextState, parsed);
        }
      }
      await onSavePPWorkspace(nextState);
      setStatusMessage(t.importPPSuccess(totalPOs, files.length));
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsImporting(false);
    }
  };

  const handleClearData = async () => {
    if (!isAdmin) return;
    if (!window.confirm(t.clearConfirm)) return;
    setErrorMessage('');
    setStatusMessage('');
    setSelectedKeys(new Set());
    await onSavePPWorkspace({
      databaseRows: [],
      cartonRowsByPo: {},
      masterRecords: [],
      selectedWsvPo: '',
      selectedFactoryPo: '',
      updatedAt: new Date().toISOString(),
    });
  };

  const handleExportSelected = async () => {
    if (selectedKeys.size === 0) {
      setErrorMessage(t.selectAtLeastOne);
      return;
    }

    setIsExporting(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const selectedRows = unifiedRows.filter((r) => selectedKeys.has(r.key));
      const printableItems: {
        wsvPo: string;
        factoryPo: string;
        buyerItem: string;
        colorWay: string;
        cartons: PPCartonRow[];
      }[] = [];

      for (const row of selectedRows) {
        const cartons = ppWorkspace.cartonRowsByPo?.[row.key] || [];
        if (row.hasDetailPP && cartons.length > 0) {
          printableItems.push({
            wsvPo: row.wsvPo,
            factoryPo: row.factoryPo,
            buyerItem: row.buyerItem,
            colorWay: row.colorWay,
            cartons,
          });
        }
      }

      if (printableItems.length === 0) {
        setErrorMessage(t.noPrintableSelected);
        return;
      }

      const buffer = await generatePhieuInWorkbook(printableItems);
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        printableItems.length === 1
          ? `Phieu_in_${printableItems[0].wsvPo}_${printableItems[0].factoryPo}.xlsx`
          : `Phieu_in_${company}_${printableItems.length}_POs.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{t.title}</h1>
          <div className="mt-1 flex items-center gap-2">
            <span className="inline-flex items-center rounded-full bg-[#14263D] px-3 py-0.5 text-xs font-semibold text-white">
              {company}
            </span>
            {!isAdmin && (
              <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                {t.readOnlyNotice}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Action & Dedicated Local Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <>
              <input
                ref={masterInputRef}
                type="file"
                accept=".xlsx,.xls"
                onChange={handleImportMasterFiles}
                className="hidden"
              />
              <button
                type="button"
                disabled={isImporting}
                onClick={() => masterInputRef.current?.click()}
                title={t.importMasterTitle}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                <span>+ {isImporting ? t.importing : t.importMasterBtn}</span>
              </button>

              <input
                ref={ppInputRef}
                type="file"
                accept=".xlsx,.xls"
                multiple
                onChange={handleImportPPFiles}
                className="hidden"
              />
              <button
                type="button"
                disabled={isImporting}
                onClick={() => ppInputRef.current?.click()}
                title={t.importPPTitle}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                <span>+ {isImporting ? t.importing : t.importPPBtn}</span>
              </button>
            </>
          )}

          {/* Standalone Local PO Search Input (completely separate from top global search bar) */}
          <div className="relative min-w-[260px] flex-1 sm:w-80">
            <input
              type="text"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="w-full rounded-lg border border-slate-300 bg-slate-50 py-2 pl-3 pr-12 text-sm text-slate-800 placeholder:text-slate-400 focus:border-[#087E8B] focus:bg-white focus:outline-none"
            />
            {localSearch && (
              <button
                type="button"
                onClick={() => setLocalSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-xs font-medium text-slate-500 hover:bg-slate-200"
              >
                {t.clearSearch}
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && unifiedRows.length > 0 && (
            <button
              type="button"
              onClick={handleClearData}
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-100"
            >
              {t.clearAllBtn}
            </button>
          )}

          <button
            type="button"
            disabled={isExporting || selectedKeys.size === 0}
            onClick={handleExportSelected}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#087E8B] px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-[#066873] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
          >
            {isExporting
              ? t.exporting
              : selectedKeys.size > 0
                ? t.exportCount(selectedKeys.size)
                : t.exportBtn}
          </button>
        </div>
      </div>

      {errorMessage && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {errorMessage}
        </div>
      )}

      {statusMessage && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {statusMessage}
        </div>
      )}

      {/* PO & PP Table with Multi-Select Checkboxes */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-bold text-slate-900">
              {t.tableTitle} ({unifiedRows.length})
            </h2>
            {selectedKeys.size > 0 && (
              <span className="rounded-full bg-[#087E8B]/10 px-2.5 py-0.5 text-xs font-semibold text-[#087E8B]">
                {t.selectedCount(selectedKeys.size)}
              </span>
            )}
          </div>
          <span className="text-xs text-slate-500">
            {t.showingCount(filteredRows.length, unifiedRows.length)}
          </span>
        </div>

        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-700">
              <tr>
                <th className="w-10 px-3 py-2.5 text-center">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={toggleSelectAllFiltered}
                    aria-label={t.selectAll}
                    className="h-4 w-4 rounded border-slate-300 text-[#087E8B] focus:ring-[#087E8B]"
                  />
                </th>
                <th className="px-3 py-2.5">{t.colWsvPo}</th>
                <th className="px-3 py-2.5">{t.colOnPo}</th>
                <th className="px-3 py-2.5">{t.colBuyerItem}</th>
                <th className="px-3 py-2.5">{t.colColorWay}</th>
                <th className="px-3 py-2.5 text-right">{t.colCtns}</th>
                <th className="px-3 py-2.5 text-right">{t.colPairs}</th>
                <th className="px-3 py-2.5 text-center">{t.colCheck}</th>
                <th className="px-3 py-2.5">{t.colSource}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {unifiedRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-sm text-slate-500">
                    {isAdmin ? t.emptyAdmin : t.emptyUser}
                  </td>
                </tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-sm text-slate-500">
                    {t.noMatch}
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const isChecked = selectedKeys.has(row.key);
                  return (
                    <tr
                      key={row.key}
                      onClick={() => toggleRowKey(row.key)}
                      className={`cursor-pointer transition-colors ${
                        isChecked ? 'bg-[#087E8B]/5' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td
                        className="px-3 py-2 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleRowKey(row.key)}
                          className="h-4 w-4 rounded border-slate-300 text-[#087E8B] focus:ring-[#087E8B]"
                        />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-semibold text-slate-900">
                        {row.wsvPo}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                        {row.factoryPo}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                        {row.buyerItem}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                        {row.colorWay}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-medium text-slate-800">
                        {row.ctns.toLocaleString()}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-medium text-slate-800">
                        {row.pairs.toLocaleString()}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-center">
                        {row.checkStatus === 'CHECK' ? (
                          <span className="inline-flex rounded bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">
                            CHECK
                          </span>
                        ) : !row.hasDetailPP ? (
                          <span className="inline-flex rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
                            {t.masterOnlyBadge}
                          </span>
                        ) : (
                          ''
                        )}
                      </td>
                      <td className="max-w-[220px] truncate px-3 py-2 text-xs text-slate-500">
                        {row.sourceFile}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}