'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  generatePhieuInWorkbook,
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
}

export default function PPPackingWorkspace({
  ppWorkspace,
  masterRows,
  onSavePPWorkspace,
}: PPPackingWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');

  const poOptions = useMemo(() => {
    const map = new Map<
      string,
      { key: string; wsvPo: string; factoryPo: string; buyerItem: string; colorWay: string }
    >();
    for (const d of ppWorkspace.databaseRows) {
      const key = `${d.wsvPo}__${d.factoryPo}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          wsvPo: d.wsvPo,
          factoryPo: d.factoryPo,
          buyerItem: d.buyerItem,
          colorWay: d.colorWay,
        });
      }
    }
    return Array.from(map.values());
  }, [ppWorkspace.databaseRows]);

  const activePoKey = useMemo(() => {
    if (ppWorkspace.selectedWsvPo || ppWorkspace.selectedFactoryPo) {
      const candidate = `${ppWorkspace.selectedWsvPo}__${ppWorkspace.selectedFactoryPo}`;
      if (poOptions.some((o) => o.key === candidate)) {
        return candidate;
      }
    }
    return poOptions[0]?.key || '';
  }, [ppWorkspace.selectedWsvPo, ppWorkspace.selectedFactoryPo, poOptions]);

  const activeOption = useMemo(
    () => poOptions.find((o) => o.key === activePoKey) || null,
    [poOptions, activePoKey]
  );

  const filteredCartons = useMemo(() => {
    if (!activeOption) return [];
    return ppWorkspace.cartonRows
      .filter(
        (c) =>
          c.wsvPo === activeOption.wsvPo &&
          c.factoryPo === activeOption.factoryPo
      )
      .sort((a, b) => a.cartonNo - b.cartonNo);
  }, [ppWorkspace.cartonRows, activeOption]);

  // Đối chiếu trực tiếp với sheet 2026
  const checkSummary = useMemo(() => {
    if (!activeOption) {
      return {
        ppCartons: 0,
        ppPairs: 0,
        masterCartons: null as number | null,
        masterPairs: null as number | null,
        cartonCheck: '',
        pairCheck: '',
      };
    }

    const ppCartons = filteredCartons.length;
    const ppPairs = filteredCartons.reduce((s, c) => s + c.qtyPairs, 0);

    const matched = masterRows.filter(
      (r) =>
        String(r.c8 ?? '').trim() === activeOption.wsvPo &&
        String(r.c9 ?? '').trim() === activeOption.factoryPo
    );

    if (matched.length === 0) {
      return {
        ppCartons,
        ppPairs,
        masterCartons: null,
        masterPairs: null,
        cartonCheck: '',
        pairCheck: '',
      };
    }

    const masterPairs = matched.reduce(
      (s, r) => s + (Number(r.c22) || 0),
      0
    );
    const masterCartons = matched.reduce(
      (s, r) => s + (Number(r.c23) || 0),
      0
    );

    return {
      ppCartons,
      ppPairs,
      masterCartons,
      masterPairs,
      cartonCheck: masterCartons === ppCartons ? '' : 'CHECK',
      pairCheck: masterPairs === ppPairs ? '' : 'CHECK',
    };
  }, [activeOption, filteredCartons, masterRows]);

  const handleImportFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setIsImporting(true);
    setErrorMessage('');
    setStatusMessage('');

    try {
      const allDb: PPDatabaseRow[] = [];
      const allCartons: PPCartonRow[] = [];

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const buffer = await file.arrayBuffer();
        const parsed = await parseSinglePPBuffer(buffer, file.name);
        allDb.push(...parsed.dbRows);
        allCartons.push(...parsed.cartons);
      }

      const nextState = mergePPWorkspace(ppWorkspace, allDb, allCartons);
      await onSavePPWorkspace(nextState);
      setStatusMessage(
        `Đã import ${files.length} file PP (${allCartons.length} thùng) và lưu tự động.`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Lỗi khi đọc file PP.'
      );
    } finally {
      setIsImporting(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleSelectPo = async (newKey: string) => {
    const found = poOptions.find((o) => o.key === newKey);
    if (!found) return;
    await onSavePPWorkspace({
      ...ppWorkspace,
      selectedWsvPo: found.wsvPo,
      selectedFactoryPo: found.factoryPo,
    });
  };

  const handleExportPhieuIn = async () => {
    if (!activeOption || filteredCartons.length === 0) return;
    setIsExporting(true);
    setErrorMessage('');

    try {
      const bytes = await generatePhieuInWorkbook({
        wsvPo: activeOption.wsvPo,
        factoryPo: activeOption.factoryPo,
        cartons: filteredCartons,
        masterRows,
      });

      const blob = new Blob([bytes], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Phieu_in_${activeOption.wsvPo}_${activeOption.factoryPo}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      setStatusMessage(
        `Đã xuất file Phieu_in_${activeOption.wsvPo}_${activeOption.factoryPo}.xlsx`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Lỗi khi xuất Phiếu in.'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleClearAllPP = async () => {
    if (!window.confirm('Xóa toàn bộ dữ liệu PP đã import?')) return;
    await onSavePPWorkspace(EMPTY_PP_WORKSPACE);
    setStatusMessage('Đã xóa dữ liệu PP.');
  };

  const activeSizeColumns = useMemo(() => {
    const used = new Set<string>();
    for (const d of ppWorkspace.databaseRows) {
      Object.keys(d.sizeBreakdown).forEach((s) => used.add(s));
    }
    return STANDARD_SIZES.filter((s) => used.has(s));
  }, [ppWorkspace.databaseRows]);

  return (
    <div className="space-y-6">
      {/* Thanh công cụ trên cùng */}
      <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xlsm"
            multiple
            onChange={handleImportFiles}
            className="hidden"
          />
          <button
            type="button"
            disabled={isImporting}
            onClick={() => fileInputRef.current?.click()}
            className="px-4 py-2 rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-700 disabled:opacity-50"
          >
            {isImporting ? 'Đang đọc file PP...' : '+ Import nhiều file PP (.xlsx)'}
          </button>

          <div className="flex items-center gap-2">
            <label className="text-sm font-semibold text-gray-700">
              Chọn PO (Phiếu in):
            </label>
            <select
              value={activePoKey}
              onChange={(e) => handleSelectPo(e.target.value)}
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm font-medium bg-white min-w-[280px]"
            >
              {poOptions.length === 0 ? (
                <option value="">-- Chưa có dữ liệu PP --</option>
              ) : (
                poOptions.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.wsvPo} | {opt.factoryPo} ({opt.buyerItem})
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isExporting || filteredCartons.length === 0}
            onClick={handleExportPhieuIn}
            className="px-4 py-2 rounded-lg bg-emerald-600 text-white font-medium hover:bg-emerald-700 disabled:opacity-50"
          >
            {isExporting ? 'Đang tạo file...' : 'Xuất Phiếu in.xlsx'}
          </button>

          {ppWorkspace.databaseRows.length > 0 && (
            <button
              type="button"
              onClick={handleClearAllPP}
              className="px-3 py-2 rounded-lg border border-red-200 text-red-600 text-sm font-medium hover:bg-red-50"
            >
              Xóa dữ liệu PP
            </button>
          )}
        </div>
      </div>

      {statusMessage && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-medium">
          {statusMessage}
        </div>
      )}

      {errorMessage && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm font-medium">
          {errorMessage}
        </div>
      )}

      {/* Khu vực 1: Phiếu in & Đối chiếu */}
      {activeOption && (
        <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-200 pb-4">
            <div>
              <h2 className="text-lg font-bold text-gray-900">
                PACKING LIST — {activeOption.wsvPo} / {activeOption.factoryPo}
              </h2>
              <p className="text-sm text-gray-600">
                Buyer Item: <span className="font-semibold">{activeOption.buyerItem}</span> • Color:{' '}
                <span className="font-semibold">{activeOption.colorWay}</span>
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div className="px-3 py-2 rounded-lg bg-gray-50 border border-gray-200">
                <div className="text-xs text-gray-500">TOTAL CARTONS</div>
                <div className="text-base font-bold text-gray-900">
                  {checkSummary.ppCartons}
                  {checkSummary.masterCartons !== null && (
                    <span className="text-xs font-normal text-gray-500">
                      {' '}
                      / 2026: {checkSummary.masterCartons}
                    </span>
                  )}
                </div>
              </div>

              <div className="px-3 py-2 rounded-lg bg-gray-50 border border-gray-200">
                <div className="text-xs text-gray-500">TOTAL PAIRS</div>
                <div className="text-base font-bold text-gray-900">
                  {checkSummary.ppPairs}
                  {checkSummary.masterPairs !== null && (
                    <span className="text-xs font-normal text-gray-500">
                      {' '}
                      / 2026: {checkSummary.masterPairs}
                    </span>
                  )}
                </div>
              </div>

              <div className="px-3 py-2 rounded-lg bg-gray-50 border border-gray-200">
                <div className="text-xs text-gray-500">CHECK CARTONS</div>
                <div className="text-base font-bold text-red-600 min-h-[24px]">
                  {checkSummary.cartonCheck}
                </div>
              </div>

              <div className="px-3 py-2 rounded-lg bg-gray-50 border border-gray-200">
                <div className="text-xs text-gray-500">CHECK PAIRS</div>
                <div className="text-base font-bold text-red-600 min-h-[24px]">
                  {checkSummary.pairCheck}
                </div>
              </div>
            </div>
          </div>

          {/* Bảng Carton Breakdown (sọc đen trắng xen kẽ dễ in) */}
          <div className="max-h-[420px] overflow-auto border border-gray-300 rounded-lg">
            <table className="w-full text-sm border-collapse">
              <thead className="bg-gray-900 text-white sticky top-0">
                <tr>
                  <th className="py-2 px-3 border border-gray-700 text-center w-32">
                    CARTON NO.
                  </th>
                  <th className="py-2 px-3 border border-gray-700 text-center">
                    SIZE
                  </th>
                  <th className="py-2 px-3 border border-gray-700 text-center w-36">
                    QTY (PRS)
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredCartons.map((c, idx) => (
                  <tr
                    key={c.id}
                    className={idx % 2 === 1 ? 'bg-gray-200' : 'bg-white'}
                  >
                    <td className="py-1.5 px-3 border border-gray-400 text-center font-semibold">
                      {c.cartonNo}
                    </td>
                    <td className="py-1.5 px-3 border border-gray-400 text-center">
                      {c.size}
                    </td>
                    <td className="py-1.5 px-3 border border-gray-400 text-center">
                      {c.qtyPairs}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Khu vực 2: PP Database tổng hợp các file đã import */}
      <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm space-y-3">
        <h3 className="text-base font-bold text-gray-900">
          PP Database ({ppWorkspace.databaseRows.length} PO)
        </h3>

        <div className="overflow-auto border border-gray-200 rounded-lg">
          <table className="w-full text-xs border-collapse whitespace-nowrap">
            <thead className="bg-gray-100 text-gray-800">
              <tr>
                <th className="p-2 border border-gray-200 text-left">WSV' PO</th>
                <th className="p-2 border border-gray-200 text-left">ON' PO</th>
                <th className="p-2 border border-gray-200 text-left">Buyer Item</th>
                <th className="p-2 border border-gray-200 text-left">Color Way</th>
                {activeSizeColumns.map((sz) => (
                  <th key={sz} className="p-2 border border-gray-200 text-center">
                    {sz}
                  </th>
                ))}
                <th className="p-2 border border-gray-200 text-right">CTNS</th>
                <th className="p-2 border border-gray-200 text-right">PAIRS</th>
                <th className="p-2 border border-gray-200 text-left">Source File</th>
              </tr>
            </thead>
            <tbody>
              {ppWorkspace.databaseRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={7 + activeSizeColumns.length}
                    className="p-6 text-center text-gray-500"
                  >
                    Chưa có file PP nào. Bấm nút "+ Import nhiều file PP (.xlsx)" ở trên để tải lên.
                  </td>
                </tr>
              ) : (
                ppWorkspace.databaseRows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => handleSelectPo(`${row.wsvPo}__${row.factoryPo}`)}
                    className={`cursor-pointer hover:bg-blue-50 ${
                      activePoKey === `${row.wsvPo}__${row.factoryPo}`
                        ? 'bg-blue-50/80 font-medium'
                        : 'bg-white'
                    }`}
                  >
                    <td className="p-2 border border-gray-200 font-semibold text-blue-700">
                      {row.wsvPo}
                    </td>
                    <td className="p-2 border border-gray-200">{row.factoryPo}</td>
                    <td className="p-2 border border-gray-200">{row.buyerItem}</td>
                    <td className="p-2 border border-gray-200">{row.colorWay}</td>
                    {activeSizeColumns.map((sz) => (
                      <td key={sz} className="p-2 border border-gray-200 text-center">
                        {row.sizeBreakdown[sz] || ''}
                      </td>
                    ))}
                    <td className="p-2 border border-gray-200 text-right font-semibold">
                      {row.totalCartons}
                    </td>
                    <td className="p-2 border border-gray-200 text-right font-semibold">
                      {row.totalPairs}
                    </td>
                    <td className="p-2 border border-gray-200 text-gray-500">
                      {row.sourceFile}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}