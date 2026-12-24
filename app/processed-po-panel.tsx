'use client';
import { CountryLabel } from './country-tone';
import { useState, useMemo, useEffect, useRef } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Trash2,
  X,
} from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import PoInformation from './po-information';
import { detailResult } from '@/lib/po-details';
import { calculate, norm } from '@/lib/model';
import { existingSelection } from '@/lib/render-state';
import { noticeKey } from '@/lib/po-month-notices';
import { generatePhieuInWorkbook } from '@/lib/pp-manager';
import {
  EMPTY_PP_WORKSPACE,
  PPCartonRow,
  PPDatabaseRow,
  PPWorkspaceState,
  STANDARD_SIZES,
} from '@/types/pp';

const emptyOrders: any[] = [];

function normalizePoText(val: unknown): string {
  return String(val ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

const normPoKey = (wsvPo: unknown, factoryPo: unknown) =>
  `${normalizePoText(wsvPo)}__${normalizePoText(factoryPo)}`;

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

interface MatchedPPData {
  orderId: string;
  key: string;
  wsvPo: string;
  factoryPo: string;
  buyerItem: string;
  colorWay: string;
  country: string;
  ppSourceFile: string;
  emptyCount: number;
  sizeQty: Record<string, number>;
  cartons: PPCartonRow[];
}

interface GroupedModalCarton {
  cartonNo: number;
  sizeDisplay: string;
  totalQty: number;
  isMix: boolean;
  capacity: number;
}

export default function ProcessedPoPanel({
  month,
  ws,
  company,
  language,
  onImage,
  highlight,
  onExportProduction,
  ppWorkspace = EMPTY_PP_WORKSPACE,
}: any) {
  const [selection, setSelection] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [shownIds, setShown] = useState<string[]>([]);
  const [isExporting, setIsExporting] = useState(false);
  const [isShowModalOpen, setIsShowModalOpen] = useState(false);
  const [modalPoIds, setModalPoIds] = useState<string[]>([]);
  const [activeModalId, setActiveModalId] = useState<string>('');
  const [alertModal, setAlertModal] = useState<{
    title: string;
    message: string;
  } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (highlight?.monthId !== month.id) return;
    setQuery('');
    const frame = requestAnimationFrame(() => {
      const row = listRef.current?.querySelector<HTMLElement>(
        '[data-po-highlight=true]'
      );
      if (row && listRef.current)
        listRef.current.scrollTop = Math.max(
          0,
          row.offsetTop - (listRef.current.clientHeight - row.clientHeight) / 2
        );
    });
    return () => cancelAnimationFrame(frame);
  }, [highlight?.nonce, month.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (alertModal) {
          setAlertModal(null);
          return;
        }
        setIsShowModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [alertModal]);

  const vi = language === 'VI';
  const orders = month.latest || emptyOrders;
  const noticeMap = useMemo(
    () =>
      new Map(
        (ws.poMonthNotices || [])
          .filter((n: any) => n.sourceMonthId === month.id)
          .map((n: any) => [noticeKey(n.sourceMonthId, n.poId), n.newMonth])
      ),
    [ws.poMonthNotices, month.id]
  );
  const orderIds = useMemo(
    () => new Set<string>(orders.map((o: any) => o.id)),
    [orders]
  );
  const selected = useMemo(
    () => existingSelection(selection, orderIds),
    [selection, orderIds]
  );
  const shown = useMemo(
    () => existingSelection(shownIds, orderIds),
    [shownIds, orderIds]
  );
  const selectedIds = useMemo(() => new Set(selected), [selected]);

  useEffect(() => {
    setSelected((current) => existingSelection(current, orderIds));
    setShown((current) => existingSelection(current, orderIds));
  }, [orderIds]);

  const searchable = useMemo(
    () =>
      orders.map((o: any) => ({
        o,
        text: norm(
          [
            o.factoryPo,
            o.onPo,
            o.sku,
            o.color,
            o.country,
            o.mos,
            String(o.total ?? 0),
          ].join(' ')
        ),
      })),
    [orders]
  );
  const visible = useMemo(() => {
    const q = norm(query);
    return searchable
      .filter((row: any) => row.text.includes(q))
      .map((row: any) => row.o);
  }, [searchable, query]);
  const visibleIds = useMemo(
    () => new Set<string>(visible.map((o: any) => o.id)),
    [visible]
  );
  const totalQty = useMemo(
    () => visible.reduce((sum: number, o: any) => sum + (o.total || 0), 0),
    [visible]
  );

  // Liên kết dữ liệu PP từ cả Primary và Secondary của PP & Packing List
  const ppLookup = useMemo(() => {
    const safePp: PPWorkspaceState = ppWorkspace || EMPTY_PP_WORKSPACE;
    const primaryDb = new Map<string, PPDatabaseRow>();
    for (const d of safePp.databaseRows || []) {
      const k = normPoKey(d.wsvPo, d.factoryPo);
      if (k !== '__') primaryDb.set(k, d);
    }
    const primaryCartons = new Map<string, PPCartonRow[]>();
    for (const [rawKey, rows] of Object.entries(safePp.cartonRowsByPo || {})) {
      const [w = '', f = ''] = rawKey.split('__');
      const k = normPoKey(w, f);
      if (k !== '__') primaryCartons.set(k, rows || []);
    }
    const standaloneDb = new Map<string, PPDatabaseRow>();
    for (const d of safePp.standaloneDatabaseRows || []) {
      const k = normPoKey(d.wsvPo, d.factoryPo);
      if (k !== '__') standaloneDb.set(k, d);
    }
    const standaloneCartons = new Map<string, PPCartonRow[]>();
    for (const [rawKey, rows] of Object.entries(
      safePp.standaloneCartonRowsByPo || {}
    )) {
      const [w = '', f = ''] = rawKey.split('__');
      const k = normPoKey(w, f);
      if (k !== '__') standaloneCartons.set(k, rows || []);
    }

    const byOrderId = new Map<string, MatchedPPData>();
    for (const o of orders) {
      const k = normPoKey(o.factoryPo, o.onPo);
      if (k === '__') continue;
      const pDb = primaryDb.get(k);
      const pCartons = primaryCartons.get(k) || [];
      if (pDb && pCartons.some((c) => Number(c.qty || 0) > 0)) {
        byOrderId.set(o.id, {
          orderId: o.id,
          key: k,
          wsvPo: normalizePoText(o.factoryPo || pDb.wsvPo),
          factoryPo: normalizePoText(o.onPo || pDb.factoryPo),
          buyerItem: String(o.sku || pDb.buyerItem || '').trim(),
          colorWay: String(o.color || pDb.colorWay || '').trim(),
          country: String(o.country || '').trim(),
          ppSourceFile: pDb.sourceFile || '',
          emptyCount: Number(pDb.emptyCount || 0),
          sizeQty: { ...(pDb.sizeQty || {}) },
          cartons: pCartons,
        });
        continue;
      }
      const sDb = standaloneDb.get(k);
      const sCartons = standaloneCartons.get(k) || [];
      if (sDb && sCartons.some((c) => Number(c.qty || 0) > 0)) {
        byOrderId.set(o.id, {
          orderId: o.id,
          key: k,
          wsvPo: normalizePoText(o.factoryPo || sDb.wsvPo),
          factoryPo: normalizePoText(o.onPo || sDb.factoryPo),
          buyerItem: String(
            o.sku || sDb.masterBuyerItem || sDb.buyerItem || ''
          ).trim(),
          colorWay: String(
            o.color || sDb.masterColorWay || sDb.colorWay || ''
          ).trim(),
          country: String(o.country || '').trim(),
          ppSourceFile: sDb.sourceFile || '',
          emptyCount: Number(sDb.emptyCount || 0),
          sizeQty: { ...(sDb.sizeQty || {}) },
          cartons: sCartons,
        });
      }
    }
    return byOrderId;
  }, [orders, ppWorkspace]);

  const selectedWithPp = useMemo(
    () =>
      selected
        .map((id) => ppLookup.get(id))
        .filter((item): item is MatchedPPData => Boolean(item)),
    [selected, ppLookup]
  );

  // Chỉ bật nút Show & Export khi toàn bộ PO đang chọn đều có dữ liệu PP (y chang PP & Packing List)
  const allSelectedHavePp =
    selected.length > 0 && selectedWithPp.length === selected.length;

  const handleOpenShowModal = (overrideIds?: string[]) => {
    const ids = overrideIds
      ? overrideIds.filter((id) => ppLookup.has(id))
      : selected.filter((id) => ppLookup.has(id));
    if (!ids.length) {
      setAlertModal({
        title: vi ? 'Chưa thể hiển thị' : 'Cannot Show Packing List',
        message: vi
          ? 'Vui lòng chọn các PO đã có dữ liệu PP bên mục PP & Packing List.'
          : 'Please select POs that have PP carton data in PP & Packing List.',
      });
      return;
    }
    setModalPoIds(ids);
    setActiveModalId(ids[0]);
    setIsShowModalOpen(true);
  };

  const handleExportPackingList = async (overrideItems?: MatchedPPData[]) => {
    const targets = overrideItems
      ? overrideItems
      : allSelectedHavePp
      ? selectedWithPp
      : [];
    if (!targets.length) {
      setAlertModal({
        title: vi ? 'Chưa thể xuất file' : 'Cannot Export',
        message: vi
          ? 'Vui lòng chọn các PO đã có dữ liệu PP bên mục PP & Packing List.'
          : 'Please select POs that have PP carton data in PP & Packing List.',
      });
      return;
    }
    setIsExporting(true);
    try {
      const buffer = await generatePhieuInWorkbook(
        targets.map((row) => ({
          wsvPo: row.wsvPo,
          factoryPo: row.factoryPo,
          buyerItem: row.buyerItem,
          colorWay: row.colorWay,
          country: row.country,
          cartons: row.cartons,
        }))
      );
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        targets.length === 1
          ? `Packing_List_${targets[0].wsvPo}_${targets[0].factoryPo}.xlsx`
          : `Packing_List_${targets.length}_POs.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setAlertModal({
        title: vi ? 'Lỗi xuất file' : 'Export Error',
        message:
          err instanceof Error
            ? err.message
            : vi
            ? 'Không thể xuất file Packing List.'
            : 'Failed to export Packing List.',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const activeModalData = activeModalId ? ppLookup.get(activeModalId) || null : null;
  const activeModalIndex = Math.max(0, modalPoIds.indexOf(activeModalId));

  const activeModalSizeSummary = useMemo(() => {
    if (!activeModalData) return [];
    const bySize = new Map<string, number>();
    for (const c of activeModalData.cartons) {
      const sz = String(c.size ?? '').trim();
      const qty = Number(c.qty || 0);
      if (sz && qty > 0) bySize.set(sz, (bySize.get(sz) || 0) + qty);
    }
    if (bySize.size === 0 && activeModalData.sizeQty) {
      for (const [sz, qty] of Object.entries(activeModalData.sizeQty)) {
        if (Number(qty) > 0) bySize.set(sz, Number(qty));
      }
    }
    return Array.from(bySize.entries()).sort(([a], [b]) =>
      compareSizes(a, b)
    );
  }, [activeModalData]);

  const groupedModalCartons = useMemo<GroupedModalCarton[]>(() => {
    if (!activeModalData) return [];
    const byCarton = new Map<number, Map<string, number>>();
    const capByCarton = new Map<number, number>();
    for (const c of activeModalData.cartons) {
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
      const cap = Number(c.capacity || 0);
      if (cap > (capByCarton.get(cNo) || 0)) capByCarton.set(cNo, cap);
    }
    return Array.from(byCarton.keys())
      .sort((a, b) => a - b)
      .map((cNo) => {
        const entries = Array.from(byCarton.get(cNo)!.entries()).sort(
          ([a], [b]) => compareSizes(a, b)
        );
        const totalQty = entries.reduce((s, [, q]) => s + q, 0);
        const isMix = entries.length > 1;
        return {
          cartonNo: cNo,
          sizeDisplay: isMix
            ? entries.map(([sz, q]) => `${sz}(${q})`).join(', ')
            : entries[0]?.[0] || '',
          totalQty,
          isMix,
          capacity: capByCarton.get(cNo) || 0,
        };
      });
  }, [activeModalData]);

  const activeModalEmptyCount = useMemo(() => {
    if (!groupedModalCartons.length)
      return Number(activeModalData?.emptyCount || 0);
    const fallbackCap = groupedModalCartons.reduce(
      (max, r) => Math.max(max, r.totalQty),
      0
    );
    return groupedModalCartons.reduce((sum, r) => {
      const cap = r.capacity > 0 ? r.capacity : fallbackCap;
      return sum + Math.max(0, cap - r.totalQty);
    }, 0);
  }, [groupedModalCartons, activeModalData]);

  const details = useMemo(() => {
    if (!shown.length) return [];
    const latestVersions = (month.versions || []).filter(
      (v: any) => v.id === month.latestVersion
    );
    const shownSet = new Set(shown);
    return latestVersions.flatMap((version: any) => {
      const matching = (version.orders || []).filter((o: any) =>
        shownSet.has(o.id)
      );
      if (!matching.length) return [];
      const baseResult = version.result || calculate(ws, month, matching, true);
      return [
        {
          type: 'po',
          orders: matching,
          m: month,
          ws,
          result: detailResult(baseResult, matching, month, ws),
          version,
          versionNumber: (month.versions || []).indexOf(version) + 1,
          isLatest: true,
        },
      ];
    });
  }, [month, ws, shown]);

  const rowGridStyle = {
    gridTemplateColumns: '28px 1.1fr 1.1fr 1fr 1.4fr 1fr 0.7fr 0.7fr',
  };

  return (
    <div className="processed-po-panel">
      <div className="panel-body">
        <div className="row spread wrap">
          <h3>{vi ? 'Chọn PO đã xử lý' : 'Select processed POs'}</h3>
          <div className="row wrap" style={{ gap: '8px' }}>
            <button
              type="button"
              className="shrink-0 whitespace-nowrap tabular-nums"
              style={{ minWidth: '140px', justifyContent: 'center' }}
              disabled={!visible.length}
              onClick={() =>
                setSelected((current) => [
                  ...new Set([...current, ...visibleIds]),
                ])
              }
            >
              {vi ? 'Chọn tất cả đang hiện' : 'Select all shown'}
            </button>
            <button
              type="button"
              className="shrink-0 whitespace-nowrap tabular-nums"
              style={{ minWidth: '155px', justifyContent: 'center' }}
              disabled={!selected.length}
              onClick={() =>
                setSelected((current) =>
                  current.filter((id) => !visibleIds.has(id))
                )
              }
            >
              {vi ? 'Bỏ chọn tất cả đang hiện' : 'Unselect all shown'}
            </button>
            <button
              type="button"
              className="primary shrink-0 whitespace-nowrap tabular-nums"
              style={{ minWidth: '108px', justifyContent: 'center' }}
              disabled={!allSelectedHavePp}
              onClick={() => handleOpenShowModal()}
            >
              <Eye size={16} />
              <span>
                Show{selected.length > 0 ? ` (${selected.length})` : ''}
              </span>
            </button>
            <button
              type="button"
              className="export-usage shrink-0 whitespace-nowrap tabular-nums"
              style={{ minWidth: '195px', justifyContent: 'center' }}
              disabled={isExporting || !allSelectedHavePp}
              onClick={() => handleExportPackingList()}
            >
              <Download size={16} />
              <span>
                {vi ? 'Xuất Packing List' : 'Export Packing List'}
                {selected.length > 0 ? ` (${selected.length})` : ''}
              </span>
            </button>
            <button
              type="button"
              className="primary shrink-0 whitespace-nowrap tabular-nums"
              style={{ minWidth: '148px', justifyContent: 'center' }}
              disabled={!selected.length}
              onClick={() => setShown([...selected])}
            >
              {vi ? 'Xem thông tin PO' : 'PO Information'} ({selected.length})
            </button>
            <button
              type="button"
              className="danger shrink-0 whitespace-nowrap tabular-nums"
              style={{ minWidth: '120px', justifyContent: 'center' }}
              disabled={!shown.length}
              onClick={() => setShown([])}
            >
              <Trash2 size={16} />
              <span>{vi ? 'Xóa chi tiết' : 'Clear detail'}</span>
            </button>
          </div>
        </div>
        {noticeMap.size > 0 && (
          <div className="processed-notice-legend">
            <span aria-hidden="true" />{' '}
            {vi ? 'PO có thay đổi EXGO' : 'PO with an EXGO change'}
          </div>
        )}
        <input
          className="processed-po-filter"
          aria-label="Filter processed POs"
          placeholder={
            vi
              ? 'Tìm theo PO, SKU, màu, quốc gia, MOS hoặc QTY'
              : 'Filter by ' +
                company +
                ' PO, ON PO, SKU, color, country, MOS or QTY'
          }
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div
          className="processed-po-list processed-po-six-columns"
          ref={listRef}
        >
          <div
            className="processed-po-row processed-po-heading"
            style={rowGridStyle}
          >
            <span aria-hidden="true" />
            <b>{company} PO</b>
            <b>ON PO</b>
            <b>SKU</b>
            <b>COLOR</b>
            <b>{vi ? 'QUỐC GIA' : 'COUNTRY'}</b>
            <b>{vi ? 'VẬN CHUYỂN' : 'MOS'}</b>
            <b className="processed-qty">QTY</b>
          </div>
          {visible.map((o: any) => (
            <div
              data-po-highlight={
                highlight?.monthId === month.id && highlight.ids.includes(o.id)
              }
              className={
                'processed-po-row ' +
                (noticeMap.has(noticeKey(month.id, o.id))
                  ? 'processed-exgo-changed '
                  : '') +
                (highlight?.monthId === month.id && highlight.ids.includes(o.id)
                  ? 'po-search-highlight'
                  : '')
              }
              style={rowGridStyle}
              key={o.id + (highlight?.nonce || 0)}
              onClick={(e) => {
                if ((e.target as HTMLElement).closest('[role=checkbox]')) return;
                setSelected((current) =>
                  current.includes(o.id)
                    ? current.filter((id) => id !== o.id)
                    : [...current, o.id]
                );
              }}
              onDoubleClick={() => {
                if (ppLookup.has(o.id)) handleOpenShowModal([o.id]);
              }}
            >
              <Checkbox
                aria-label={'Select ' + (o.factoryPo || o.onPo)}
                checked={selectedIds.has(o.id)}
                onCheckedChange={(v) =>
                  setSelected((current) =>
                    v
                      ? [...new Set([...current, o.id])]
                      : current.filter((id) => id !== o.id)
                  )
                }
              />
              <b>
                {o.factoryPo || '—'}
                {noticeMap.has(noticeKey(month.id, o.id)) && (
                  <small className="processed-exgo-label">
                    {vi ? 'EXGO mới: ' : 'New EXGO: '}
                    {String(noticeMap.get(noticeKey(month.id, o.id)))}
                  </small>
                )}
              </b>
              <span>{o.onPo}</span>
              <span>{o.sku || '—'}</span>
              <span
                style={{
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
                title={o.color || ''}
              >
                {o.color || '—'}
              </span>
              <CountryLabel value={o.country} />
              <span>{o.mos || '—'}</span>
              <span className="processed-qty">
                {(o.total ?? 0).toLocaleString()}
              </span>
            </div>
          ))}
          {!visible.length && (
            <p className="empty">
              {vi ? 'Không có PO phù hợp.' : 'No matching POs.'}
            </p>
          )}
          {visible.length > 0 && (
            <div className="processed-po-total">
              <b>{vi ? 'TỔNG SỐ LƯỢNG' : 'TOTAL QTY'}</b>
              <strong className="processed-qty">
                {totalQty.toLocaleString()}
              </strong>
            </div>
          )}
        </div>
      </div>

      {details.map((detail: any) => (
        <div className="processed-version" key={detail.version.id}>
          <PoInformation
            onExportProduction={onExportProduction}
            detail={detail}
            company={company}
            language={language}
            showSummary={false}
            onImage={(im: any) => onImage(im, detail)}
          />
        </div>
      ))}

      {alertModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
          onClick={() => setAlertModal(null)}
        >
          <div
            className="w-[92vw] max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
                  <AlertTriangle size={15} />
                </span>
                <span>{alertModal.title}</span>
              </div>
              <button
                type="button"
                className="shrink-0"
                style={{ padding: '6px' }}
                onClick={() => setAlertModal(null)}
                aria-label="Close"
              >
                <X size={15} />
              </button>
            </div>
            <div className="px-5 py-4 text-[13px] text-slate-800">
              {alertModal.message}
            </div>
            <div className="flex justify-end border-t border-slate-100 bg-slate-50 px-5 py-2.5">
              <button
                type="button"
                className="primary"
                onClick={() => setAlertModal(null)}
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}

      {isShowModalOpen && activeModalData && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-5 backdrop-blur-[1px]"
          onClick={() => setIsShowModalOpen(false)}
        >
          <div
            className="flex h-[90vh] max-h-[92vh] w-[96vw] max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#14263D] px-6 py-3 text-white">
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                <div />
                <div className="text-center">
                  <h2 className="text-lg font-bold tracking-wide">
                    PACKING LIST
                  </h2>
                  <p className="mt-0.5 text-[11px] font-semibold tracking-wider text-[#7CE0EC]">
                    CARTON DETAIL • SHIPMENT PACKING RECORD
                  </p>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={() => handleExportPackingList([activeModalData])}
                  >
                    <Download size={14} />
                    {vi ? 'Xuất PO này' : 'Export'}
                  </button>
                  <button
                    type="button"
                    className="shrink-0"
                    style={{ padding: '6px' }}
                    onClick={() => setIsShowModalOpen(false)}
                    aria-label="Close modal"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>
            </div>

            {modalPoIds.length > 1 && (
              <div className="border-b border-slate-200 bg-slate-50/90 px-6 py-2.5">
                <div className="mb-2 flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-600 tabular-nums">
                    {vi ? 'Danh sách PO đã chọn' : 'Selected POs'}:{' '}
                    <b className="text-[#14263D]">
                      {activeModalIndex + 1} / {modalPoIds.length}
                    </b>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      className="inline-flex h-7 items-center gap-1 px-2.5 text-xs"
                      disabled={activeModalIndex <= 0}
                      onClick={() =>
                        setActiveModalId(modalPoIds[activeModalIndex - 1])
                      }
                    >
                      <ChevronLeft size={14} />
                      <span>{vi ? 'Trước' : 'Prev'}</span>
                    </button>
                    <button
                      type="button"
                      className="inline-flex h-7 items-center gap-1 px-2.5 text-xs"
                      disabled={activeModalIndex >= modalPoIds.length - 1}
                      onClick={() =>
                        setActiveModalId(modalPoIds[activeModalIndex + 1])
                      }
                    >
                      <span>{vi ? 'Sau' : 'Next'}</span>
                      <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
                <div className="max-h-[116px] overflow-y-auto pr-1">
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                    {modalPoIds.map((id) => {
                      const po = ppLookup.get(id);
                      if (!po) return null;
                      const active = id === activeModalId;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setActiveModalId(id)}
                          className={`flex h-8 w-full items-center justify-between gap-1.5 rounded-lg border px-2.5 text-[11px] tabular-nums transition-colors ${
                            active
                              ? 'border-[#14263D] bg-[#14263D] text-white shadow-xs'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          <span className="truncate font-bold">{po.wsvPo}</span>
                          <span
                            className={`shrink-0 truncate text-[10px] ${
                              active ? 'text-[#7CE0EC]' : 'text-slate-500'
                            }`}
                          >
                            {po.factoryPo}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-2.5 border-b border-slate-200 bg-white px-6 py-3 text-xs">
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                <div className="rounded-lg bg-slate-100 px-3 py-1.5">
                  <div className="text-[10px] font-bold text-slate-500">
                    CUSTOMER PO
                  </div>
                  <div className="font-bold text-slate-900">
                    {activeModalData.factoryPo || '—'}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-100 px-3 py-1.5">
                  <div className="text-[10px] font-bold text-slate-500">
                    FACTORY PO
                  </div>
                  <div className="font-bold text-slate-900">
                    {activeModalData.wsvPo || '—'}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-100 px-3 py-1.5">
                  <div className="text-[10px] font-bold text-slate-500">
                    COLOR
                  </div>
                  <div className="font-bold text-slate-900">
                    {activeModalData.colorWay || '—'}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-100 px-3 py-1.5">
                  <div className="text-[10px] font-bold text-slate-500">
                    BUYER ITEM
                  </div>
                  <div className="font-bold text-slate-900">
                    {activeModalData.buyerItem || '—'}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-100 px-3 py-1.5">
                  <div className="text-[10px] font-bold text-slate-500">
                    COUNTRY
                  </div>
                  <div className="font-bold text-slate-900">
                    {activeModalData.country || '—'}
                  </div>
                </div>
              </div>

              <div className="row spread wrap">
                <div className="row wrap tabular-nums">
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
                    EMPTY: {activeModalEmptyCount.toLocaleString()}
                  </span>
                </div>
                <span className="text-slate-500">
                  PP Source: <b>{activeModalData.ppSourceFile || '—'}</b>
                </span>
              </div>

              {activeModalSizeSummary.length > 0 && (
                <div className="row wrap tabular-nums">
                  <b>{vi ? 'Tổng theo size:' : 'Size Breakdown:'}</b>
                  {activeModalSizeSummary.map(([sz, qty]) => (
                    <span key={sz} className="badge">
                      Size {sz}: <strong>{qty.toLocaleString()}</strong>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="flex-1 overflow-auto px-6 py-4">
              <div className="overflow-hidden rounded-xl border border-[#14263D]">
                <div className="bg-[#14263D] py-2 text-center text-xs font-bold tracking-wider text-white">
                  CARTON BREAKDOWN
                </div>
                <table className="w-full table-fixed border-collapse text-xs">
                  <colgroup>
                    <col style={{ width: '25%' }} />
                    <col style={{ width: '50%' }} />
                    <col style={{ width: '25%' }} />
                  </colgroup>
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
                        <td className="border-t border-r border-slate-300 px-3 py-2 text-center font-medium text-[#24364B] tabular-nums">
                          {row.cartonNo}
                        </td>
                        <td
                          className={`border-t border-r border-slate-300 px-3 py-2 text-center text-[#24364B] tabular-nums ${
                            row.isMix ? 'font-semibold' : ''
                          }`}
                        >
                          {row.sizeDisplay}
                        </td>
                        <td className="border-t border-slate-300 px-3 py-2 text-center font-medium text-[#24364B] tabular-nums">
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
    </div>
  );
}