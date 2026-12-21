'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileSpreadsheet,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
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
  generateSelectedPOListWorkbook,
  mergeCartonListsSafely,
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

interface MainPORow {
  key: string;
  wsvPo: string;
  factoryPo: string;
  buyerItem: string;
  country: string;
  colorWay: string;
  totalCtns: number;
  totalPairs: number;
  emptyCount: number;
  sequenceValid: boolean;
  sizeQty: Record<string, number>;
  checkStatus: '' | 'CHECK';
  checkReason?: string;
  packingPlanNo: string;
  sourceFile: string;
  ppSourceFile: string;
  hasPp: boolean;
}

interface GroupedModalCarton {
  cartonNo: number;
  sizeDisplay: string;
  totalQty: number;
  isMix: boolean;
  capacity: number;
}

interface PpImportSummaryItem {
  id: string;
  sourceFile: string;
  wsvPo: string;
  factoryPo: string;
  totalCtns: number;
  totalPairs: number;
  linkedPoCount: number;
  linkedStatus: string;
}

interface AlertModalState {
  title: string;
  message: string;
  items?: string[];
  hint?: string;
}

interface POFieldDiff {
  field: string;
  oldVal: string;
  newVal: string;
}

interface POChangeItem {
  key: string;
  wsvPo: string;
  factoryPo: string;
  locationType: 'main' | 'master' | 'secondary';
  location: string;
  diffs: POFieldDiff[];
}

interface PendingMasterImportState {
  allRecords: MasterPORecord[];
  newOnlyRecords: MasterPORecord[];
  changedItems: POChangeItem[];
}

type ProductLineKey = 'primary' | 'secondary';

type ColumnKey =
  | 'wsvPo'
  | 'factoryPo'
  | 'buyerItem'
  | 'country'
  | 'colorWay'
  | 'totalCtns'
  | 'totalPairs'
  | 'checkStatus'
  | 'packingPlanNo';

type StandaloneColumnKey =
  | 'wsvPo'
  | 'factoryPo'
  | 'buyerItem'
  | 'colorWay'
  | 'totalCtns'
  | 'totalPairs'
  | 'checkStatus'
  | 'ppSourceFile';

type MasterColumnKey =
  | 'wsvPo'
  | 'factoryPo'
  | 'buyerItem'
  | 'country'
  | 'colorWay'
  | 'totalCtns'
  | 'totalPairs'
  | 'packingPlanNo';

type PpColumnKey =
  | 'sourceFile'
  | 'wsvPo'
  | 'factoryPo'
  | 'totalCtns'
  | 'totalPairs'
  | 'linkedStatus';

const DEFAULT_PRIMARY_LABEL = 'LightSpray Cloudmonster 3 Hyper';
const DEFAULT_SECONDARY_LABEL = 'Tango';
const ACTIVE_PRODUCT_LINE_STORAGE_KEY = 'pp_active_product_line';

function normalizePoText(val: unknown): string {
  return String(val ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function cleanWsvPo(raw: unknown): string {
  return normalizePoText(raw);
}

function cleanOnPo(raw: unknown): string {
  return normalizePoText(raw);
}

const normPoKey = (wsvPo: unknown, factoryPo: unknown) =>
  `${cleanWsvPo(wsvPo)}__${cleanOnPo(factoryPo)}`;

function extractOnPoFromFileName(sourceFile: string, wsvPo: string): string {
  const base = String(sourceFile || '')
    .replace(/\.(xlsx|xls)$/i, '')
    .trim();
  if (!base) return '';

  const tokens = base
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((t) => normalizePoText(t));

  // Prioritize ON PO pattern (e.g., 3100ONWSV1, 3100ONWSV1FG)
  const onToken = tokens.find((t) => /^\d+ON[A-Z0-9]+$/.test(t));
  if (onToken) return onToken;

  // Fallback: take the token right after WSV PO if it is not a carton count (e.g., 137CTNS)
  const cleanW = cleanWsvPo(wsvPo);
  if (cleanW) {
    const idx = tokens.indexOf(cleanW);
    if (idx >= 0 && idx + 1 < tokens.length) {
      const nextTok = tokens[idx + 1];
      if (nextTok && !/^\d+CTNS?$/.test(nextTok)) {
        return nextTok;
      }
    }
  }
  return '';
}

function getEffectiveStandaloneOnPo(row: PPDatabaseRow): string {
  return (
    cleanOnPo(row.factoryPo) ||
    extractOnPoFromFileName(row.sourceFile, row.wsvPo)
  );
}

function buildStandaloneLookup(rows: PPDatabaseRow[]) {
  const byExactKey = new Map<string, PPDatabaseRow>();
  const byFallbackKey = new Map<string, PPDatabaseRow>();
  const byWsvOnly = new Map<string, PPDatabaseRow[]>();

  for (const d of rows) {
    const w = cleanWsvPo(d.wsvPo);
    if (!w) continue;
    byExactKey.set(normPoKey(w, d.factoryPo), d);

    const effOn = getEffectiveStandaloneOnPo(d);
    if (effOn) {
      byFallbackKey.set(normPoKey(w, effOn), d);
    }

    const list = byWsvOnly.get(w) || [];
    list.push(d);
    byWsvOnly.set(w, list);
  }

  return (wsvPo: unknown, factoryPo: unknown): PPDatabaseRow | undefined => {
    const w = cleanWsvPo(wsvPo);
    const f = cleanOnPo(factoryPo);
    const exact = byExactKey.get(normPoKey(w, f));
    if (exact) return exact;

    const fb = byFallbackKey.get(normPoKey(w, f));
    if (fb) return fb;

    // Match by WSV PO alone only when there is a single row and neither cell nor filename has ON PO
    const sameWsv = byWsvOnly.get(w) || [];
    if (sameWsv.length === 1 && !getEffectiveStandaloneOnPo(sameWsv[0])) {
      return sameWsv[0];
    }
    return undefined;
  };
}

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

function extractFieldByKeys(
  row: Record<string, unknown>,
  patterns: RegExp[]
): string {
  const entries = Object.entries(row);
  for (const pat of patterns) {
    for (const [k, v] of entries) {
      const normK = k.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (pat.test(normK)) {
        const text = String(v ?? '')
          .replace(/[\r\n\t]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (text && text !== '-' && text !== '—') return text;
      }
    }
  }
  return '';
}

function buildEffectiveMasterRecord(
  existing: MasterPORecord,
  fresh: MasterPORecord
): MasterPORecord {
  return {
    ...existing,
    wsvPo: cleanWsvPo(fresh.wsvPo || existing.wsvPo),
    factoryPo: cleanOnPo(fresh.factoryPo || existing.factoryPo),
    buyerItem: normalizePoText(fresh.buyerItem)
      ? fresh.buyerItem.trim()
      : existing.buyerItem || '',
    colorWay: normalizePoText(fresh.colorWay)
      ? fresh.colorWay.trim()
      : existing.colorWay || '',
    totalCtns:
      Number(fresh.totalCtns || 0) > 0
        ? Math.round(Number(fresh.totalCtns))
        : Math.round(Number(existing.totalCtns || 0)),
    totalPairs:
      Number(fresh.totalPairs || 0) > 0
        ? Math.round(Number(fresh.totalPairs))
        : Math.round(Number(existing.totalPairs || 0)),
    packingPlanNo:
      normalizePoText(fresh.packingPlanNo) !== ''
        ? String(fresh.packingPlanNo).trim()
        : existing.packingPlanNo || '',
    country:
      normalizePoText(fresh.country) !== ''
        ? String(fresh.country).trim()
        : existing.country || '',
    sourceFile: fresh.sourceFile || existing.sourceFile,
  };
}

function getMasterRecordDiffs(
  existing: MasterPORecord,
  effective: MasterPORecord,
  vi: boolean
): POFieldDiff[] {
  const diffs: POFieldDiff[] = [];

  const oldPp = normalizePoText(existing.packingPlanNo);
  const newPp = normalizePoText(effective.packingPlanNo);
  if (oldPp !== newPp) {
    diffs.push({
      field: 'PACKING PLAN NO',
      oldVal: existing.packingPlanNo?.trim() || (vi ? '(Trống)' : '(Empty)'),
      newVal: effective.packingPlanNo?.trim() || (vi ? '(Trống)' : '(Empty)'),
    });
  }

  const oldCountry = normalizePoText(existing.country);
  const newCountry = normalizePoText(effective.country);
  if (oldCountry !== newCountry) {
    diffs.push({
      field: 'COUNTRY',
      oldVal: existing.country?.trim() || (vi ? '(Trống)' : '(Empty)'),
      newVal: effective.country?.trim() || (vi ? '(Trống)' : '(Empty)'),
    });
  }

  const oldCtns = Math.round(Number(existing.totalCtns || 0));
  const newCtns = Math.round(Number(effective.totalCtns || 0));
  if (oldCtns !== newCtns) {
    diffs.push({
      field: 'CTNS',
      oldVal: oldCtns.toLocaleString(),
      newVal: newCtns.toLocaleString(),
    });
  }

  const oldPairs = Math.round(Number(existing.totalPairs || 0));
  const newPairs = Math.round(Number(effective.totalPairs || 0));
  if (oldPairs !== newPairs) {
    diffs.push({
      field: 'PAIRS',
      oldVal: oldPairs.toLocaleString(),
      newVal: newPairs.toLocaleString(),
    });
  }

  const oldItem = normalizePoText(existing.buyerItem);
  const newItem = normalizePoText(effective.buyerItem);
  if (oldItem !== newItem) {
    diffs.push({
      field: 'BUYER ITEM',
      oldVal: existing.buyerItem?.trim() || (vi ? '(Trống)' : '(Empty)'),
      newVal: effective.buyerItem?.trim() || (vi ? '(Trống)' : '(Empty)'),
    });
  }

  const oldColor = normalizePoText(existing.colorWay);
  const newColor = normalizePoText(effective.colorWay);
  if (oldColor !== newColor) {
    diffs.push({
      field: 'COLOR WAY',
      oldVal: existing.colorWay?.trim() || (vi ? '(Trống)' : '(Empty)'),
      newVal: effective.colorWay?.trim() || (vi ? '(Trống)' : '(Empty)'),
    });
  }

  return diffs;
}

function getEffectiveStandaloneValues(
  existing: PPDatabaseRow,
  fresh: MasterPORecord
) {
  const curBuyerItem = existing.masterBuyerItem || existing.buyerItem || '';
  const curColorWay = existing.masterColorWay || existing.colorWay || '';
  const curCtns =
    Number(existing.masterCtns || 0) > 0
      ? Math.round(Number(existing.masterCtns))
      : Math.round(Number(existing.totalCtns || 0));
  const curPairs =
    Number(existing.masterPairs || 0) > 0
      ? Math.round(Number(existing.masterPairs))
      : Math.round(Number(existing.totalPairs || 0));

  const nextBuyerItem = normalizePoText(fresh.buyerItem)
    ? fresh.buyerItem.trim()
    : curBuyerItem;
  const nextColorWay = normalizePoText(fresh.colorWay)
    ? fresh.colorWay.trim()
    : curColorWay;
  const nextCtns =
    Number(fresh.totalCtns || 0) > 0
      ? Math.round(Number(fresh.totalCtns))
      : curCtns;
  const nextPairs =
    Number(fresh.totalPairs || 0) > 0
      ? Math.round(Number(fresh.totalPairs))
      : curPairs;

  return {
    curBuyerItem,
    curColorWay,
    curCtns,
    curPairs,
    nextBuyerItem,
    nextColorWay,
    nextCtns,
    nextPairs,
  };
}

function getStandaloneRecordDiffs(
  existing: PPDatabaseRow,
  fresh: MasterPORecord,
  vi: boolean
): POFieldDiff[] {
  const {
    curBuyerItem,
    curColorWay,
    curCtns,
    curPairs,
    nextBuyerItem,
    nextColorWay,
    nextCtns,
    nextPairs,
  } = getEffectiveStandaloneValues(existing, fresh);

  const diffs: POFieldDiff[] = [];

  if (curCtns !== nextCtns) {
    diffs.push({
      field: 'CTNS',
      oldVal: curCtns.toLocaleString(),
      newVal: nextCtns.toLocaleString(),
    });
  }

  if (curPairs !== nextPairs) {
    diffs.push({
      field: 'PAIRS',
      oldVal: curPairs.toLocaleString(),
      newVal: nextPairs.toLocaleString(),
    });
  }

  if (normalizePoText(curBuyerItem) !== normalizePoText(nextBuyerItem)) {
    diffs.push({
      field: 'BUYER ITEM',
      oldVal: curBuyerItem.trim() || (vi ? '(Trống)' : '(Empty)'),
      newVal: nextBuyerItem.trim() || (vi ? '(Trống)' : '(Empty)'),
    });
  }

  if (normalizePoText(curColorWay) !== normalizePoText(nextColorWay)) {
    diffs.push({
      field: 'COLOR WAY',
      oldVal: curColorWay.trim() || (vi ? '(Trống)' : '(Empty)'),
      newVal: nextColorWay.trim() || (vi ? '(Trống)' : '(Empty)'),
    });
  }

  return diffs;
}

function buildUpdatedStandaloneRecord(
  existing: PPDatabaseRow,
  fresh: MasterPORecord
): PPDatabaseRow {
  const { nextBuyerItem, nextColorWay, nextCtns, nextPairs } =
    getEffectiveStandaloneValues(existing, fresh);
  const ppCtns = Math.round(Number(existing.totalCtns || 0));
  const ppPairs = Math.round(Number(existing.totalPairs || 0));
  const ppBuyerItem = existing.buyerItem || '';
  const ppColorWay = existing.colorWay || '';

  const next: PPDatabaseRow = { ...existing };
  if (normalizePoText(nextBuyerItem) !== normalizePoText(ppBuyerItem)) {
    next.masterBuyerItem = nextBuyerItem;
  } else {
    delete next.masterBuyerItem;
  }
  if (normalizePoText(nextColorWay) !== normalizePoText(ppColorWay)) {
    next.masterColorWay = nextColorWay;
  } else {
    delete next.masterColorWay;
  }
  if (nextCtns !== ppCtns) {
    next.masterCtns = nextCtns;
  } else {
    delete next.masterCtns;
  }
  if (nextPairs !== ppPairs) {
    next.masterPairs = nextPairs;
  } else {
    delete next.masterPairs;
  }
  return next;
}

function CenteredLeftAlignedNumber({
  value,
  minCh = 5,
  showZero = false,
}: {
  value: number;
  minCh?: number;
  showZero?: boolean;
}) {
  const num = Number(value || 0);
  const text = num > 0 || showZero ? num.toLocaleString() : '—';
  return (
    <div className="flex w-full justify-center tabular-nums leading-none">
      <span
        className="inline-block text-left tabular-nums leading-none"
        style={{ minWidth: `${minCh}ch` }}
      >
        {text}
      </span>
    </div>
  );
}

function ButtonCountSlot({ count }: { count: number }) {
  return (
    <span
      aria-hidden={count <= 0}
      className={`inline-block shrink-0 text-left tabular-nums leading-none select-none ${
        count > 0 ? 'opacity-100' : 'opacity-0'
      }`}
      style={{ minWidth: '4.5ch' }}
    >
      {count > 0 ? `(${count})` : '(0)'}
    </span>
  );
}

export default function PPPackingWorkspace({
  ppWorkspace,
  masterRows = [],
  onSavePPWorkspace,
  onRefreshWorkspace,
  isAdmin = false,
  language = 'EN',
}: PPPackingWorkspaceProps) {
  const masterInputRef = useRef<HTMLInputElement | null>(null);
  const ppInputRef = useRef<HTMLInputElement | null>(null);
  const standalonePpInputRef = useRef<HTMLInputElement | null>(null);

  // Product Line Switcher ('primary' | 'secondary') - persisted across F5
  const [activeProductLine, setActiveProductLine] =
    useState<ProductLineKey>('primary');
  const [isRenameModalOpen, setIsRenameModalOpen] = useState(false);
  const [draftLabelText, setDraftLabelText] = useState('');

  const [activeTab, setActiveTab] = useState<'main' | 'master' | 'pp'>('main');
  const [isImporting, setIsImporting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  // Small popup modals (Alert, Confirm Clear All & Pending Master Diffs)
  const [alertModal, setAlertModal] = useState<AlertModalState | null>(null);
  const [confirmClearTarget, setConfirmClearTarget] = useState<
    'main' | 'master' | 'standalone' | null
  >(null);
  const [pendingMasterImport, setPendingMasterImport] =
    useState<PendingMasterImportState | null>(null);

  // --- Product Line 1 (Primary) Tab 1: Packing List ---
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [filter, setFilter] = useState<Record<string, string[]>>({});

  // --- Product Line 1 (Primary) Tab 2: Master File ---
  const [masterSearchQuery, setMasterSearchQuery] = useState('');
  const [masterSelectedKeys, setMasterSelectedKeys] = useState<string[]>([]);
  const [masterFilter, setMasterFilter] = useState<Record<string, string[]>>({});

  // --- Product Line 1 (Primary) Tab 3: Import PP ---
  const [ppSearchQuery, setPpSearchQuery] = useState('');
  const [ppSelectedIds, setPpSelectedIds] = useState<string[]>([]);
  const [ppFilter, setPpFilter] = useState<Record<string, string[]>>({});

  // --- Product Line 2 (Secondary - PP Only) ---
  const [standaloneSearchQuery, setStandaloneSearchQuery] = useState('');
  const [standaloneSelectedKeys, setStandaloneSelectedKeys] = useState<
    string[]
  >([]);
  const [standaloneFilter, setStandaloneFilter] = useState<
    Record<string, string[]>
  >({});

  // Modal Show (shared across both product lines)
  const [isShowModalOpen, setIsShowModalOpen] = useState(false);
  const [modalSourceLine, setModalSourceLine] =
    useState<ProductLineKey>('primary');
  const [modalPoKeys, setModalPoKeys] = useState<string[]>([]);
  const [activeModalKey, setActiveModalKey] = useState<string>('');

  const vi = language === 'VI';

  const primaryButtonLabel =
    (ppWorkspace.primaryProductLabel || '').trim() || DEFAULT_PRIMARY_LABEL;
  const secondaryButtonLabel =
    (ppWorkspace.secondaryProductLabel || '').trim() || DEFAULT_SECONDARY_LABEL;

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(
        ACTIVE_PRODUCT_LINE_STORAGE_KEY
      );
      if (saved === 'primary' || saved === 'secondary') {
        setActiveProductLine(saved);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const handleSelectProductLine = (nextLine: ProductLineKey) => {
    setAlertModal(null);
    setActiveProductLine(nextLine);
    try {
      window.localStorage.setItem(ACTIVE_PRODUCT_LINE_STORAGE_KEY, nextLine);
    } catch {
      // Ignore storage access errors
    }
  };

  useEffect(() => {
    if (!isAdmin && activeTab !== 'main') {
      setActiveTab('main');
    }
    if (!isAdmin && isRenameModalOpen) {
      setIsRenameModalOpen(false);
    }
  }, [isAdmin, activeTab, isRenameModalOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isRenameModalOpen) {
          setIsRenameModalOpen(false);
          return;
        }
        if (pendingMasterImport) {
          setPendingMasterImport(null);
          return;
        }
        if (alertModal) {
          setAlertModal(null);
          return;
        }
        if (confirmClearTarget) {
          setConfirmClearTarget(null);
          return;
        }
        setIsShowModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isRenameModalOpen, pendingMasterImport, alertModal, confirmClearTarget]);

  useEffect(() => {
    if (!isShowModalOpen || !activeModalKey) return;
    const el = document.querySelector(
      `[data-modal-po-key="${CSS.escape(activeModalKey)}"]`
    );
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [isShowModalOpen, activeModalKey]);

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

  const handleOpenRenameModal = () => {
    if (!isAdmin) return;
    setDraftLabelText(
      activeProductLine === 'primary'
        ? primaryButtonLabel
        : secondaryButtonLabel
    );
    setIsRenameModalOpen(true);
  };

  const handleSaveButtonRename = async () => {
    if (!isAdmin) return;
    const cleaned = draftLabelText.replace(/\s+/g, ' ').trim();
    const finalLabel =
      cleaned ||
      (activeProductLine === 'primary'
        ? DEFAULT_PRIMARY_LABEL
        : DEFAULT_SECONDARY_LABEL);

    setIsRenameModalOpen(false);

    const currentVal =
      activeProductLine === 'primary'
        ? primaryButtonLabel
        : secondaryButtonLabel;
    if (finalLabel === currentVal) return;

    try {
      await onSavePPWorkspace({
        ...ppWorkspace,
        standaloneDatabaseRows: ppWorkspace.standaloneDatabaseRows || [],
        standaloneCartonRowsByPo: ppWorkspace.standaloneCartonRowsByPo || {},
        primaryProductLabel:
          activeProductLine === 'primary' ? finalLabel : primaryButtonLabel,
        secondaryProductLabel:
          activeProductLine === 'secondary' ? finalLabel : secondaryButtonLabel,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      setAlertModal({
        title: vi ? 'Lỗi lưu tên mục' : 'Save Section Name Error',
        message:
          err instanceof Error
            ? err.message
            : vi
            ? 'Không thể lưu tên nút mới.'
            : 'Failed to save button name.',
      });
    }
  };

  // =========================================================================
  // PRODUCT LINE 1 (PRIMARY): MASTER PLAN + PP DATA
  // =========================================================================

  const parentMasterCountryMap = useMemo(() => {
    const byPair = new Map<string, string>();
    const byWsv = new Map<string, string>();
    for (const row of masterRows || []) {
      if (!row || typeof row !== 'object') continue;
      const w = cleanWsvPo(
        extractFieldByKeys(row, [/^wsvpo$/, /^wsvpono$/, /wsvpo/])
      );
      const f = cleanOnPo(
        extractFieldByKeys(row, [
          /^onpo$/,
          /^onpono$/,
          /^customerpo$/,
          /^buyerpo$/,
          /onpo/,
          /customerpo/,
        ])
      );
      const country = extractFieldByKeys(row, [
        /^country$/,
        /^countryname$/,
        /^shiptocountry$/,
        /^destinationcountry$/,
        /^deliverycountry$/,
        /^customercountry$/,
        /^countryregion$/,
        /country/,
        /^destination$/,
        /^finaldestination$/,
        /^dest$/,
        /^shipto$/,
        /^market$/,
      ]);
      if (!country) continue;
      const pairKey = normPoKey(w, f);
      if (pairKey !== '__' && !byPair.has(pairKey)) {
        byPair.set(pairKey, country);
      }
      if (w && !byWsv.has(w)) {
        byWsv.set(w, country);
      }
    }
    return { byPair, byWsv };
  }, [masterRows]);

  const parentMasterColorMap = useMemo(() => {
    const byPair = new Map<string, string>();
    const byWsv = new Map<string, string>();
    for (const row of masterRows || []) {
      if (!row || typeof row !== 'object') continue;
      const w = cleanWsvPo(
        extractFieldByKeys(row, [/^wsvpo$/, /^wsvpono$/, /wsvpo/])
      );
      const f = cleanOnPo(
        extractFieldByKeys(row, [
          /^onpo$/,
          /^onpono$/,
          /^customerpo$/,
          /^buyerpo$/,
          /onpo/,
          /customerpo/,
        ])
      );
      const color = extractFieldByKeys(row, [
        /^colorway$/,
        /^color$/,
        /^colour$/,
        /^colordescription$/,
        /colorway/,
        /color/,
      ]);
      if (!color) continue;
      const pairKey = normPoKey(w, f);
      if (pairKey !== '__' && !byPair.has(pairKey)) {
        byPair.set(pairKey, color);
      }
      if (w && !byWsv.has(w)) {
        byWsv.set(w, color);
      }
    }
    return { byPair, byWsv };
  }, [masterRows]);

  const resolveCountryForPo = (
    wsvPo: string,
    factoryPo: string,
    storedCountry?: string
  ): string => {
    const direct = String(storedCountry || '').trim();
    if (direct && direct !== '—' && direct !== '-') return direct;
    const key = normPoKey(wsvPo, factoryPo);
    return (
      parentMasterCountryMap.byPair.get(key) ||
      parentMasterCountryMap.byWsv.get(cleanWsvPo(wsvPo)) ||
      ''
    );
  };

  const resolveColorForPo = (
    wsvPo: string,
    factoryPo: string,
    storedColor?: string
  ): string => {
    const direct = String(storedColor || '').trim();
    if (direct && direct !== '—' && direct !== '-') return direct;
    const key = normPoKey(wsvPo, factoryPo);
    return (
      parentMasterColorMap.byPair.get(key) ||
      parentMasterColorMap.byWsv.get(cleanWsvPo(wsvPo)) ||
      ''
    );
  };

  const stagingMasterRecords = useMemo(() => {
    const list: (MasterPORecord & { key: string; country: string })[] = [];
    const seen = new Set<string>();
    for (const m of ppWorkspace.masterRecords || []) {
      const w = cleanWsvPo(m.wsvPo);
      const f = cleanOnPo(m.factoryPo);
      const key = normPoKey(w, f);
      if (key === '__' || seen.has(key)) continue;
      seen.add(key);
      list.push({
        ...m,
        wsvPo: w,
        factoryPo: f,
        country: resolveCountryForPo(w, f, m.country),
        colorWay: resolveColorForPo(w, f, m.colorWay),
        key,
      });
    }
    return list;
  }, [ppWorkspace.masterRecords, parentMasterCountryMap, parentMasterColorMap]);

  const activeMasterList = useMemo(() => {
    const map = new Map<
      string,
      MasterPORecord & { key: string; country: string }
    >();
    for (const m of ppWorkspace.activeMasterRecords || []) {
      const w = cleanWsvPo(m.wsvPo);
      const f = cleanOnPo(m.factoryPo);
      const key = normPoKey(w, f);
      if (key === '__') continue;
      map.set(key, {
        ...m,
        wsvPo: w,
        factoryPo: f,
        country: resolveCountryForPo(w, f, m.country),
        colorWay: resolveColorForPo(w, f, m.colorWay),
        key,
      });
    }
    return Array.from(map.values());
  }, [ppWorkspace.activeMasterRecords, parentMasterCountryMap, parentMasterColorMap]);

  const ppDataByPoKey = useMemo(() => {
    const map = new Map<string, PPDatabaseRow>();
    for (const d of ppWorkspace.databaseRows || []) {
      const w = cleanWsvPo(d.wsvPo);
      const f = cleanOnPo(d.factoryPo);
      const key = normPoKey(w, f);
      if (key === '__') continue;
      map.set(key, {
        ...d,
        wsvPo: w,
        factoryPo: f,
        sizeQty: { ...(d.sizeQty || {}) },
      });
    }
    return map;
  }, [ppWorkspace.databaseRows]);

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

  const mainPackingRows = useMemo<MainPORow[]>(() => {
    return activeMasterList.map((m) => {
      const pp = ppDataByPoKey.get(m.key);
      const masterCtns = Number(m.totalCtns || 0);
      const masterPairs = Number(m.totalPairs || 0);

      let checkStatus: '' | 'CHECK' = '';
      let checkReason = '';
      if (!pp) {
        checkStatus = 'CHECK';
        checkReason = vi
          ? 'Chưa có dữ liệu PP tương ứng ở mục Nhập PP'
          : 'Missing matching PP in Import PP';
      } else {
        const ppCtns = Number(pp.totalCtns || 0);
        const ppPairs = Number(pp.totalPairs || 0);
        const reasons: string[] = [];
        if (pp.sequenceValid === false) {
          reasons.push(
            vi ? 'Số thứ tự thùng (CTN) không liên tục' : 'Invalid carton sequence'
          );
        }
        if (masterCtns > 0 && ppCtns > 0 && ppCtns !== masterCtns) {
          reasons.push(
            vi
              ? `Lệch số thùng (Master: ${masterCtns.toLocaleString()} / PP: ${ppCtns.toLocaleString()})`
              : `Carton mismatch (Master: ${masterCtns.toLocaleString()} / PP: ${ppCtns.toLocaleString()})`
          );
        }
        if (masterPairs > 0 && ppPairs > 0 && ppPairs !== masterPairs) {
          reasons.push(
            vi
              ? `Lệch số đôi (Master: ${masterPairs.toLocaleString()} / PP: ${ppPairs.toLocaleString()})`
              : `Pairs mismatch (Master: ${masterPairs.toLocaleString()} / PP: ${ppPairs.toLocaleString()})`
          );
        }
        if (reasons.length > 0) {
          checkStatus = 'CHECK';
          checkReason = reasons.join(' · ');
        }
      }

      return {
        key: m.key,
        wsvPo: m.wsvPo,
        factoryPo: m.factoryPo,
        buyerItem: m.buyerItem || pp?.buyerItem || '',
        country: m.country || '',
        colorWay: resolveColorForPo(m.wsvPo, m.factoryPo, m.colorWay || pp?.colorWay || ''),
        totalCtns: masterCtns > 0 ? masterCtns : Number(pp?.totalCtns || 0),
        totalPairs: masterPairs > 0 ? masterPairs : Number(pp?.totalPairs || 0),
        emptyCount: Number(pp?.emptyCount || 0),
        sequenceValid: pp?.sequenceValid !== false,
        sizeQty: pp?.sizeQty || {},
        checkStatus,
        checkReason,
        packingPlanNo: m.packingPlanNo || '',
        sourceFile: m.sourceFile || 'Master Plan',
        ppSourceFile: pp?.sourceFile || '',
        hasPp: Boolean(pp),
      };
    });
  }, [activeMasterList, ppDataByPoKey, parentMasterColorMap, vi]);

  // =========================================================================
  // PRODUCT LINE 2 (SECONDARY - PP ONLY, NO MASTER PLAN)
  // =========================================================================

  const standaloneCartonsMap = useMemo(() => {
    const map = new Map<string, PPCartonRow[]>();
    const rawMap = ppWorkspace.standaloneCartonRowsByPo || {};
    for (const [rawKey, rows] of Object.entries(rawMap)) {
      const [w = '', f = ''] = rawKey.split('__');
      const key = normPoKey(w, f);
      if (key !== '__') {
        map.set(key, rows || []);
      }
    }
    return map;
  }, [ppWorkspace.standaloneCartonRowsByPo]);

  const standalonePackingRows = useMemo<MainPORow[]>(() => {
    const map = new Map<string, MainPORow>();
    for (const d of ppWorkspace.standaloneDatabaseRows || []) {
      const w = cleanWsvPo(d.wsvPo);
      const f = cleanOnPo(d.factoryPo);
      const key = normPoKey(w, f);
      if (key === '__') continue;

      const cartons = standaloneCartonsMap.get(key) || [];
      const hasCartons = cartons.some((c) => Number(c.qty || 0) > 0);
      const ppCtns = Number(d.totalCtns || 0);
      const ppPairs = Number(d.totalPairs || 0);
      const masterCtns = Number(d.masterCtns || 0);
      const masterPairs = Number(d.masterPairs || 0);

      const reasons: string[] = [];
      if (d.sequenceValid === false) {
        reasons.push(
          vi ? 'Số thứ tự thùng (CTN) không liên tục' : 'Invalid carton sequence'
        );
      }
      if (masterCtns > 0 && ppCtns > 0 && ppCtns !== masterCtns) {
        reasons.push(
          vi
            ? `Lệch số thùng (Master: ${masterCtns.toLocaleString()} / PP: ${ppCtns.toLocaleString()})`
            : `Carton mismatch (Master: ${masterCtns.toLocaleString()} / PP: ${ppCtns.toLocaleString()})`
        );
      }
      if (masterPairs > 0 && ppPairs > 0 && ppPairs !== masterPairs) {
        reasons.push(
          vi
            ? `Lệch số đôi (Master: ${masterPairs.toLocaleString()} / PP: ${ppPairs.toLocaleString()})`
            : `Pairs mismatch (Master: ${masterPairs.toLocaleString()} / PP: ${ppPairs.toLocaleString()})`
        );
      }
      const checkStatus: '' | 'CHECK' = reasons.length > 0 ? 'CHECK' : '';
      const checkReason = reasons.join(' · ');

      const effFactoryPo = f || extractOnPoFromFileName(d.sourceFile, w);

      map.set(key, {
        key,
        wsvPo: w,
        factoryPo: effFactoryPo,
        buyerItem: d.masterBuyerItem || d.buyerItem || '',
        country: '',
        colorWay: resolveColorForPo(w, effFactoryPo, d.masterColorWay || d.colorWay || ''),
        totalCtns: masterCtns > 0 ? masterCtns : ppCtns,
        totalPairs: masterPairs > 0 ? masterPairs : ppPairs,
        emptyCount: Number(d.emptyCount || 0),
        sequenceValid: d.sequenceValid !== false,
        sizeQty: { ...(d.sizeQty || {}) },
        checkStatus,
        checkReason,
        packingPlanNo: '',
        sourceFile: d.sourceFile || '',
        ppSourceFile: d.sourceFile || '',
        hasPp: hasCartons || ppPairs > 0,
      });
    }
    return Array.from(map.values());
  }, [ppWorkspace.standaloneDatabaseRows, standaloneCartonsMap, parentMasterColorMap, vi]);

  const standaloneByPoKey = useMemo(() => {
    const map = new Map<string, MainPORow>();
    for (const r of standalonePackingRows) {
      map.set(r.key, r);
    }
    return map;
  }, [standalonePackingRows]);

  // =========================================================================
  // FILTERS & SELECTIONS: PRIMARY PRODUCT LINE
  // =========================================================================

  const columns: [ColumnKey, string][] = [
    ['wsvPo', 'WSV PO'],
    ['factoryPo', 'ON PO'],
    ['buyerItem', 'BUYER ITEM'],
    ['country', 'COUNTRY'],
    ['colorWay', 'COLOR WAY'],
    ['totalCtns', 'CTNS'],
    ['totalPairs', 'PAIRS'],
    ['checkStatus', 'CHECK'],
    ['packingPlanNo', 'PACKING PLAN NO'],
  ];

  const cellFilterDisplayValue = (
    row: MainPORow,
    key: ColumnKey
  ): string => {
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
          new Set(mainPackingRows.map((row) => cellFilterDisplayValue(row, key)))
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
  }, [mainPackingRows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mainPackingRows.filter((d) => {
      if (q) {
        const matchSearch = [
          d.wsvPo,
          d.factoryPo,
          d.buyerItem,
          d.country,
          d.colorWay,
          d.packingPlanNo,
          d.sourceFile,
          d.ppSourceFile,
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
  }, [mainPackingRows, searchQuery, filter]);

  const filteredMainTotals = useMemo(() => {
    let totalCtns = 0;
    let totalPairs = 0;
    for (const r of filteredRows) {
      totalCtns += Number(r.totalCtns || 0);
      totalPairs += Number(r.totalPairs || 0);
    }
    return { totalCtns, totalPairs };
  }, [filteredRows]);

  const validSelectedKeys = useMemo(
    () =>
      selectedKeys.filter((k) => mainPackingRows.some((d) => d.key === k)),
    [selectedKeys, mainPackingRows]
  );

  const selectedKeySet = useMemo(
    () => new Set(validSelectedKeys),
    [validSelectedKeys]
  );

  const selectedRows = useMemo(
    () => mainPackingRows.filter((d) => selectedKeySet.has(d.key)),
    [mainPackingRows, selectedKeySet]
  );

  const orderedSelectedRows = useMemo(() => {
    const visibleSelected = filteredRows.filter((d) =>
      selectedKeySet.has(d.key)
    );
    const visibleSet = new Set(visibleSelected.map((d) => d.key));
    const hiddenSelected = selectedRows.filter((d) => !visibleSet.has(d.key));
    return [...visibleSelected, ...hiddenSelected];
  }, [filteredRows, selectedRows, selectedKeySet]);

  const selectedRowsWithPp = useMemo(
    () =>
      selectedRows.filter(
        (d) =>
          d.hasPp &&
          (normalizedCartonsMap.get(d.key) || []).some(
            (c) => Number(c.qty || 0) > 0
          )
      ),
    [selectedRows, normalizedCartonsMap]
  );

  const allSelectedHavePp = useMemo(
    () =>
      validSelectedKeys.length > 0 &&
      selectedRowsWithPp.length === validSelectedKeys.length,
    [validSelectedKeys.length, selectedRowsWithPp.length]
  );

  // =========================================================================
  // FILTERS & SELECTIONS: SECONDARY PRODUCT LINE (PP ONLY)
  // =========================================================================

  const standaloneColumns: [StandaloneColumnKey, string][] = [
    ['wsvPo', 'WSV PO'],
    ['factoryPo', 'ON PO'],
    ['buyerItem', 'BUYER ITEM'],
    ['colorWay', 'COLOR WAY'],
    ['totalCtns', 'CTNS'],
    ['totalPairs', 'PAIRS'],
    ['checkStatus', 'CHECK'],
    ['ppSourceFile', 'PP FILE'],
  ];

  const standaloneCellDisplayValue = (
    row: MainPORow,
    key: StandaloneColumnKey
  ): string => {
    if (key === 'totalCtns' || key === 'totalPairs') {
      const num = Number(row[key] ?? 0);
      return num > 0 ? String(num) : '—';
    }
    return String(row[key] || '—');
  };

  const standaloneFilterOptions = useMemo(() => {
    return Object.fromEntries(
      standaloneColumns.map(([key]) => {
        const distinct = Array.from(
          new Set(
            standalonePackingRows.map((row) =>
              standaloneCellDisplayValue(row, key)
            )
          )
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
    ) as Record<StandaloneColumnKey, string[]>;
  }, [standalonePackingRows]);

  const filteredStandaloneRows = useMemo(() => {
    const q = standaloneSearchQuery.trim().toLowerCase();
    return standalonePackingRows.filter((d) => {
      if (q) {
        const matchSearch = [
          d.wsvPo,
          d.factoryPo,
          d.buyerItem,
          d.colorWay,
          d.ppSourceFile,
          d.checkStatus,
        ]
          .join(' ')
          .toLowerCase()
          .includes(q);
        if (!matchSearch) return false;
      }

      return standaloneColumns.every(([k]) => {
        const sel = standaloneFilter[k];
        if (!sel || sel.length === 0) return true;
        return sel.includes(standaloneCellDisplayValue(d, k));
      });
    });
  }, [standalonePackingRows, standaloneSearchQuery, standaloneFilter]);

  const filteredStandaloneTotals = useMemo(() => {
    let totalCtns = 0;
    let totalPairs = 0;
    for (const r of filteredStandaloneRows) {
      totalCtns += Number(r.totalCtns || 0);
      totalPairs += Number(r.totalPairs || 0);
    }
    return { totalCtns, totalPairs };
  }, [filteredStandaloneRows]);

  const validStandaloneSelectedKeys = useMemo(
    () =>
      standaloneSelectedKeys.filter((k) =>
        standalonePackingRows.some((d) => d.key === k)
      ),
    [standaloneSelectedKeys, standalonePackingRows]
  );

  const standaloneSelectedKeySet = useMemo(
    () => new Set(validStandaloneSelectedKeys),
    [validStandaloneSelectedKeys]
  );

  const standaloneSelectedRows = useMemo(
    () =>
      standalonePackingRows.filter((d) => standaloneSelectedKeySet.has(d.key)),
    [standalonePackingRows, standaloneSelectedKeySet]
  );

  const orderedStandaloneSelectedRows = useMemo(() => {
    const visibleSelected = filteredStandaloneRows.filter((d) =>
      standaloneSelectedKeySet.has(d.key)
    );
    const visibleSet = new Set(visibleSelected.map((d) => d.key));
    const hiddenSelected = standaloneSelectedRows.filter(
      (d) => !visibleSet.has(d.key)
    );
    return [...visibleSelected, ...hiddenSelected];
  }, [
    filteredStandaloneRows,
    standaloneSelectedRows,
    standaloneSelectedKeySet,
  ]);

  const standaloneSelectedWithCartons = useMemo(
    () =>
      standaloneSelectedRows.filter((d) =>
        (standaloneCartonsMap.get(d.key) || []).some(
          (c) => Number(c.qty || 0) > 0
        )
      ),
    [standaloneSelectedRows, standaloneCartonsMap]
  );

  const allStandaloneSelectedReady = useMemo(
    () =>
      validStandaloneSelectedKeys.length > 0 &&
      standaloneSelectedWithCartons.length ===
        validStandaloneSelectedKeys.length,
    [validStandaloneSelectedKeys.length, standaloneSelectedWithCartons.length]
  );

  // =========================================================================
  // MASTER FILE & IMPORT PP (PRIMARY PRODUCT LINE)
  // =========================================================================

  const masterColumns: [MasterColumnKey, string][] = [
    ['wsvPo', 'WSV PO'],
    ['factoryPo', 'ON PO'],
    ['buyerItem', 'BUYER ITEM'],
    ['country', 'COUNTRY'],
    ['colorWay', 'COLOR WAY'],
    ['totalCtns', 'CTNS'],
    ['totalPairs', 'PAIRS'],
    ['packingPlanNo', 'PACKING PLAN NO'],
  ];

  const masterCellDisplayValue = (
    row: MasterPORecord & { key: string; country: string },
    key: MasterColumnKey
  ): string => {
    if (key === 'totalCtns' || key === 'totalPairs') {
      const num = Number(row[key] ?? 0);
      return num > 0 ? String(num) : '—';
    }
    return String(row[key] || '—');
  };

  const masterFilterOptions = useMemo(() => {
    return Object.fromEntries(
      masterColumns.map(([key]) => {
        const distinct = Array.from(
          new Set(
            stagingMasterRecords.map((row) => masterCellDisplayValue(row, key))
          )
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
    ) as Record<MasterColumnKey, string[]>;
  }, [stagingMasterRecords]);

  const filteredMasterRows = useMemo(() => {
    const q = masterSearchQuery.trim().toLowerCase();
    return stagingMasterRecords.filter((m) => {
      if (q) {
        const matchSearch = [
          m.wsvPo,
          m.factoryPo,
          m.buyerItem,
          m.country,
          m.colorWay,
          m.packingPlanNo || '',
          m.sourceFile,
        ]
          .join(' ')
          .toLowerCase()
          .includes(q);
        if (!matchSearch) return false;
      }

      return masterColumns.every(([k]) => {
        const sel = masterFilter[k];
        if (!sel || sel.length === 0) return true;
        return sel.includes(masterCellDisplayValue(m, k));
      });
    });
  }, [stagingMasterRecords, masterSearchQuery, masterFilter]);

  const filteredMasterTotals = useMemo(() => {
    let totalCtns = 0;
    let totalPairs = 0;
    for (const r of filteredMasterRows) {
      totalCtns += Number(r.totalCtns || 0);
      totalPairs += Number(r.totalPairs || 0);
    }
    return { totalCtns, totalPairs };
  }, [filteredMasterRows]);

  const validMasterSelectedKeys = useMemo(
    () =>
      masterSelectedKeys.filter((k) =>
        stagingMasterRecords.some((m) => m.key === k)
      ),
    [masterSelectedKeys, stagingMasterRecords]
  );

  const masterSelectedSet = useMemo(
    () => new Set(validMasterSelectedKeys),
    [validMasterSelectedKeys]
  );

  const activePoKeySet = useMemo(
    () => new Set(activeMasterList.map((m) => m.key)),
    [activeMasterList]
  );

  const ppSummaryRows = useMemo<PpImportSummaryItem[]>(() => {
    const byFile = new Map<
      string,
      {
        id: string;
        sourceFile: string;
        wsvPos: Set<string>;
        factoryPos: Set<string>;
        poKeys: Set<string>;
        totalCtns: number;
        totalPairs: number;
      }
    >();

    for (const d of ppWorkspace.databaseRows || []) {
      const cleanW = cleanWsvPo(d.wsvPo);
      const cleanF = cleanOnPo(d.factoryPo);
      const fileKey = d.sourceFile || `${cleanW}__${cleanF}`;
      let group = byFile.get(fileKey);
      if (!group) {
        group = {
          id: fileKey,
          sourceFile: d.sourceFile || '—',
          wsvPos: new Set<string>(),
          factoryPos: new Set<string>(),
          poKeys: new Set<string>(),
          totalCtns: 0,
          totalPairs: 0,
        };
        byFile.set(fileKey, group);
      }

      if (cleanW) group.wsvPos.add(cleanW);
      if (cleanF) group.factoryPos.add(cleanF);
      const poK = normPoKey(cleanW, cleanF);
      if (poK !== '__') group.poKeys.add(poK);
      group.totalCtns += Number(d.totalCtns || 0);
      group.totalPairs += Number(d.totalPairs || 0);
    }

    return Array.from(byFile.values()).map((g) => {
      const linkedCount = Array.from(g.poKeys).filter((k) =>
        activePoKeySet.has(k)
      ).length;
      const linkedStatus =
        linkedCount > 0
          ? vi
            ? 'Đã link'
            : 'Linked'
          : vi
          ? 'Chưa link'
          : 'Not linked';

      return {
        id: g.id,
        sourceFile: g.sourceFile,
        wsvPo: Array.from(g.wsvPos).join(', ') || '—',
        factoryPo: Array.from(g.factoryPos).join(', ') || '—',
        totalCtns: g.totalCtns,
        totalPairs: g.totalPairs,
        linkedPoCount: linkedCount,
        linkedStatus,
      };
    });
  }, [ppWorkspace.databaseRows, activePoKeySet, vi]);

  const ppColumns: [PpColumnKey, string][] = [
    ['sourceFile', 'PP FILE'],
    ['wsvPo', 'WSV PO'],
    ['factoryPo', 'ON PO'],
    ['totalCtns', 'CTNS'],
    ['totalPairs', 'PAIRS'],
    ['linkedStatus', vi ? 'TRẠNG THÁI LINK' : 'LINK STATUS'],
  ];

  const ppCellDisplayValue = (
    row: PpImportSummaryItem,
    key: PpColumnKey
  ): string => {
    if (key === 'totalCtns' || key === 'totalPairs') {
      const num = Number(row[key] ?? 0);
      return num > 0 ? String(num) : '—';
    }
    return String(row[key] || '—');
  };

  const ppFilterOptions = useMemo(() => {
    return Object.fromEntries(
      ppColumns.map(([key]) => {
        const distinct = Array.from(
          new Set(ppSummaryRows.map((row) => ppCellDisplayValue(row, key)))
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
    ) as Record<PpColumnKey, string[]>;
  }, [ppSummaryRows]);

  const filteredPpRows = useMemo(() => {
    const q = ppSearchQuery.trim().toLowerCase();
    return ppSummaryRows.filter((d) => {
      if (q) {
        const matchSearch = [
          d.sourceFile,
          d.wsvPo,
          d.factoryPo,
          d.linkedStatus,
        ]
          .join(' ')
          .toLowerCase()
          .includes(q);
        if (!matchSearch) return false;
      }

      return ppColumns.every(([k]) => {
        const sel = ppFilter[k];
        if (!sel || sel.length === 0) return true;
        return sel.includes(ppCellDisplayValue(d, k));
      });
    });
  }, [ppSummaryRows, ppSearchQuery, ppFilter]);

  const filteredPpTotals = useMemo(() => {
    let totalCtns = 0;
    let totalPairs = 0;
    for (const r of filteredPpRows) {
      totalCtns += Number(r.totalCtns || 0);
      totalPairs += Number(r.totalPairs || 0);
    }
    return { totalCtns, totalPairs };
  }, [filteredPpRows]);

  const validPpSelectedIds = useMemo(
    () => ppSelectedIds.filter((id) => ppSummaryRows.some((d) => d.id === id)),
    [ppSelectedIds, ppSummaryRows]
  );

  const ppSelectedSet = useMemo(
    () => new Set(validPpSelectedIds),
    [validPpSelectedIds]
  );

  const toggleSelectRow = (key: string) => {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const toggleSelectStandaloneRow = (key: string) => {
    setStandaloneSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  // =========================================================================
  // SHOW MODAL (SHARED FOR PRIMARY & SECONDARY)
  // =========================================================================

  const handleOpenShowModal = (
    overrideKeys?: string[],
    sourceLine: ProductLineKey = activeProductLine
  ) => {
    const sourceRows =
      sourceLine === 'secondary' ? standalonePackingRows : mainPackingRows;
    const sourceCartonsMap =
      sourceLine === 'secondary' ? standaloneCartonsMap : normalizedCartonsMap;

    if (!overrideKeys) {
      const isReady =
        sourceLine === 'secondary'
          ? allStandaloneSelectedReady
          : allSelectedHavePp;
      if (!isReady) return;
    }

    const defaultSelectedKeys =
      sourceLine === 'secondary'
        ? standaloneSelectedWithCartons.map((r) => r.key)
        : selectedRowsWithPp.map((r) => r.key);

    const keysToOpen =
      overrideKeys && overrideKeys.length > 0
        ? overrideKeys.filter((k) =>
            sourceRows.some(
              (r) =>
                r.key === k &&
                r.hasPp &&
                (sourceCartonsMap.get(r.key) || []).some(
                  (c) => Number(c.qty || 0) > 0
                )
            )
          )
        : defaultSelectedKeys;

    if (!keysToOpen.length) {
      setAlertModal({
        title: vi ? 'Chưa thể hiển thị' : 'Cannot Show Packing List',
        message: vi
          ? 'Vui lòng chọn ít nhất 1 PO đã có dữ liệu PP.'
          : 'Please select at least 1 PO with PP carton data.',
      });
      return;
    }

    setAlertModal(null);
    setModalSourceLine(sourceLine);
    setModalPoKeys(keysToOpen);
    setActiveModalKey(keysToOpen[0]);
    setIsShowModalOpen(true);
  };

  const modalSourceRows =
    modalSourceLine === 'secondary' ? standalonePackingRows : mainPackingRows;

  const activeModalRow = useMemo(
    () => modalSourceRows.find((d) => d.key === activeModalKey) || null,
    [modalSourceRows, activeModalKey]
  );

  const activeModalIndex = useMemo(() => {
    const idx = modalPoKeys.indexOf(activeModalKey);
    return idx >= 0 ? idx : 0;
  }, [modalPoKeys, activeModalKey]);

  const activeModalCartons = useMemo(() => {
    if (!activeModalKey) return [];
    const map =
      modalSourceLine === 'secondary'
        ? standaloneCartonsMap
        : normalizedCartonsMap;
    return map.get(activeModalKey) || [];
  }, [
    modalSourceLine,
    standaloneCartonsMap,
    normalizedCartonsMap,
    activeModalKey,
  ]);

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

  const groupedModalCartons = useMemo<GroupedModalCarton[]>(() => {
    const byCarton = new Map<number, Map<string, number>>();
    const capacityByCarton = new Map<number, number>();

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

      const cap = Number(c.capacity || 0);
      if (cap > (capacityByCarton.get(cNo) || 0)) {
        capacityByCarton.set(cNo, cap);
      }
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
          capacity: capacityByCarton.get(cNo) || 0,
        };
      });
  }, [activeModalCartons]);

  const activeModalEmptyCount = useMemo(() => {
    if (!groupedModalCartons.length) {
      return Number(activeModalRow?.emptyCount || 0);
    }
    const fallbackCapacity = groupedModalCartons.reduce(
      (max, r) => Math.max(max, r.totalQty),
      0
    );
    return groupedModalCartons.reduce((sum, r) => {
      const cap = r.capacity > 0 ? r.capacity : fallbackCapacity;
      return sum + Math.max(0, cap - r.totalQty);
    }, 0);
  }, [groupedModalCartons, activeModalRow]);

  // =========================================================================
  // HANDLERS: PRIMARY PRODUCT LINE
  // =========================================================================

  const preserveExtraWorkspaceFields = (
    next: PPWorkspaceState
  ): PPWorkspaceState => ({
    ...ppWorkspace,
    ...next,
    standaloneDatabaseRows:
      next.standaloneDatabaseRows ?? ppWorkspace.standaloneDatabaseRows ?? [],
    standaloneCartonRowsByPo:
      next.standaloneCartonRowsByPo ??
      ppWorkspace.standaloneCartonRowsByPo ??
      {},
    primaryProductLabel: primaryButtonLabel,
    secondaryProductLabel: secondaryButtonLabel,
    updatedAt: new Date().toISOString(),
  });

  const applyMasterImportRecords = async (
    recordsToApply: MasterPORecord[],
    cleanAllMatchedStandalone = true
  ) => {
    if (!recordsToApply.length) return;

    const importedByKey = new Map<string, MasterPORecord>();
    for (const rec of recordsToApply) {
      importedByKey.set(normPoKey(rec.wsvPo, rec.factoryPo), rec);
    }

    const syncedActiveMaster = (ppWorkspace.activeMasterRecords || []).map(
      (existing) => {
        const k = normPoKey(existing.wsvPo, existing.factoryPo);
        const fresh = importedByKey.get(k);
        if (!fresh) return existing;
        return buildEffectiveMasterRecord(existing, fresh);
      }
    );

    const activeKeySet = new Set(
      syncedActiveMaster.map((m) => normPoKey(m.wsvPo, m.factoryPo))
    );

    const rawStandaloneRows = ppWorkspace.standaloneDatabaseRows || [];
    const findStandalone = buildStandaloneLookup(rawStandaloneRows);
    const matchedStandaloneFresh = new Map<PPDatabaseRow, MasterPORecord>();

    for (const rec of recordsToApply) {
      const k = normPoKey(rec.wsvPo, rec.factoryPo);
      if (activeKeySet.has(k)) continue;
      const matched = findStandalone(rec.wsvPo, rec.factoryPo);
      if (matched) {
        matchedStandaloneFresh.set(matched, rec);
      }
    }

    const syncedStandaloneRows = rawStandaloneRows.map((existing) => {
      const fresh = matchedStandaloneFresh.get(existing);
      if (!fresh) return existing;
      if (getStandaloneRecordDiffs(existing, fresh, vi).length === 0) {
        return existing;
      }
      return buildUpdatedStandaloneRecord(existing, fresh);
    });

    const findSyncedStandalone = buildStandaloneLookup(syncedStandaloneRows);

    // Clean POs that belong to Secondary (Tango) out of Master File staging
    const cleanedExistingStaging = (ppWorkspace.masterRecords || []).filter(
      (m) => {
        const matched = findSyncedStandalone(m.wsvPo, m.factoryPo);
        if (!matched) return true;
        if (cleanAllMatchedStandalone) return false;
        return getStandaloneRecordDiffs(matched, m, vi).length > 0;
      }
    );

    const stagingRecordsToMerge = recordsToApply.filter((rec) => {
      const k = normPoKey(rec.wsvPo, rec.factoryPo);
      return (
        !activeKeySet.has(k) &&
        !findSyncedStandalone(rec.wsvPo, rec.factoryPo)
      );
    });

    const merged = mergePPWorkspace(
      {
        ...ppWorkspace,
        masterRecords: cleanedExistingStaging,
        activeMasterRecords: syncedActiveMaster,
        standaloneDatabaseRows: syncedStandaloneRows,
      },
      {
        masterRecords: stagingRecordsToMerge,
      }
    );

    await onSavePPWorkspace({
      ...preserveExtraWorkspaceFields(merged),
      activeMasterRecords: syncedActiveMaster,
      standaloneDatabaseRows: syncedStandaloneRows,
    });
  };

  const handleImportMasterFiles = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length || !isAdmin) return;

    setIsImporting(true);
    setAlertModal(null);
    setPendingMasterImport(null);

    try {
      const dedupedByKey = new Map<string, MasterPORecord>();
      for (const file of files) {
        const buf = await file.arrayBuffer();
        const records = await parseMasterPlanBuffer(
          buf,
          file.name,
          vi ? 'vi' : 'en'
        );
        for (const rec of records) {
          const cleanRec: MasterPORecord = {
            ...rec,
            wsvPo: cleanWsvPo(rec.wsvPo),
            factoryPo: cleanOnPo(rec.factoryPo),
          };
          const k = normPoKey(cleanRec.wsvPo, cleanRec.factoryPo);
          if (k !== '__') {
            dedupedByKey.set(k, cleanRec);
          }
        }
      }

      const importedMasterRecords = Array.from(dedupedByKey.values());
      if (!importedMasterRecords.length) {
        throw new Error(
          vi
            ? 'Không tìm thấy dữ liệu PO hợp lệ trong file Master Excel.'
            : 'No valid PO rows found in the selected Master Excel file.'
        );
      }

      const activeByKey = new Map<string, MasterPORecord>();
      for (const m of ppWorkspace.activeMasterRecords || []) {
        activeByKey.set(normPoKey(m.wsvPo, m.factoryPo), m);
      }

      const stagingByKey = new Map<string, MasterPORecord>();
      for (const m of ppWorkspace.masterRecords || []) {
        stagingByKey.set(normPoKey(m.wsvPo, m.factoryPo), m);
      }

      const findStandalone = buildStandaloneLookup(
        ppWorkspace.standaloneDatabaseRows || []
      );

      const changedItems: POChangeItem[] = [];
      const newOnlyRecords: MasterPORecord[] = [];

      for (const fresh of importedMasterRecords) {
        const k = normPoKey(fresh.wsvPo, fresh.factoryPo);

        // Priority 1: Already moved to Packing List (Primary)
        const existingActive = activeByKey.get(k);
        if (existingActive) {
          const effective = buildEffectiveMasterRecord(existingActive, fresh);
          const diffs = getMasterRecordDiffs(existingActive, effective, vi);
          if (diffs.length > 0) {
            changedItems.push({
              key: k,
              wsvPo: fresh.wsvPo,
              factoryPo: fresh.factoryPo,
              locationType: 'main',
              location: 'Packing List',
              diffs,
            });
          }
          continue;
        }

        // Priority 2: Already imported under Secondary (Tango) — check BEFORE staging
        // so POs stuck in Master File from earlier imports still trigger the Tango diff popup
        const existingStandalone = findStandalone(fresh.wsvPo, fresh.factoryPo);
        if (existingStandalone) {
          const diffs = getStandaloneRecordDiffs(existingStandalone, fresh, vi);
          if (diffs.length > 0) {
            changedItems.push({
              key: k,
              wsvPo: fresh.wsvPo,
              factoryPo: fresh.factoryPo,
              locationType: 'secondary',
              location: secondaryButtonLabel,
              diffs,
            });
          }
          continue;
        }

        // Priority 3: Already sitting in Master File staging
        const existingStaging = stagingByKey.get(k);
        if (existingStaging) {
          const effective = buildEffectiveMasterRecord(existingStaging, fresh);
          const diffs = getMasterRecordDiffs(existingStaging, effective, vi);
          if (diffs.length > 0) {
            changedItems.push({
              key: k,
              wsvPo: fresh.wsvPo,
              factoryPo: fresh.factoryPo,
              locationType: 'master',
              location: 'Master File',
              diffs,
            });
          }
          continue;
        }

        newOnlyRecords.push(fresh);
      }

      if (changedItems.length > 0) {
        setPendingMasterImport({
          allRecords: importedMasterRecords,
          newOnlyRecords,
          changedItems,
        });
        return;
      }

      await applyMasterImportRecords(importedMasterRecords, true);
    } catch (err) {
      setAlertModal({
        title: vi ? 'Lỗi nhập Master File' : 'Master File Import Error',
        message:
          err instanceof Error
            ? err.message
            : vi
            ? 'Không thể đọc dữ liệu từ file Master.'
            : 'Failed to import Master file.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  const handleConfirmPendingMasterImport = async (
    mode: 'update_all' | 'new_only'
  ) => {
    const pending = pendingMasterImport;
    if (!pending) return;

    setPendingMasterImport(null);
    const recordsToApply =
      mode === 'update_all' ? pending.allRecords : pending.newOnlyRecords;

    if (!recordsToApply.length) return;

    setIsImporting(true);
    setAlertModal(null);
    try {
      await applyMasterImportRecords(recordsToApply, mode === 'update_all');
    } catch (err) {
      setAlertModal({
        title: vi ? 'Lỗi cập nhật Master File' : 'Master File Update Error',
        message:
          err instanceof Error
            ? err.message
            : vi
            ? 'Không thể lưu dữ liệu cập nhật.'
            : 'Failed to save updated Master records.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  const handleTransferSelectedToMain = async () => {
    if (!isAdmin || validMasterSelectedKeys.length === 0) return;

    setIsImporting(true);
    setAlertModal(null);

    try {
      const moveSet = new Set(validMasterSelectedKeys);
      const recordsToMove: MasterPORecord[] = [];
      const remainingStaging: MasterPORecord[] = [];

      for (const m of ppWorkspace.masterRecords || []) {
        const w = cleanWsvPo(m.wsvPo);
        const f = cleanOnPo(m.factoryPo);
        const key = normPoKey(w, f);
        if (moveSet.has(key)) {
          recordsToMove.push({
            ...m,
            wsvPo: w,
            factoryPo: f,
            country: resolveCountryForPo(w, f, m.country),
            colorWay: resolveColorForPo(w, f, m.colorWay),
          });
        } else {
          remainingStaging.push(m);
        }
      }

      const activeMap = new Map<string, MasterPORecord>();
      for (const existing of ppWorkspace.activeMasterRecords || []) {
        const w = cleanWsvPo(existing.wsvPo);
        const f = cleanOnPo(existing.factoryPo);
        activeMap.set(normPoKey(w, f), { ...existing, wsvPo: w, factoryPo: f });
      }
      for (const moved of recordsToMove) {
        activeMap.set(normPoKey(moved.wsvPo, moved.factoryPo), moved);
      }

      await onSavePPWorkspace(
        preserveExtraWorkspaceFields({
          ...ppWorkspace,
          masterRecords: remainingStaging,
          activeMasterRecords: Array.from(activeMap.values()),
        })
      );

      setMasterSelectedKeys([]);
    } catch (err) {
      setAlertModal({
        title: vi ? 'Lỗi chuyển PO' : 'Move PO Error',
        message:
          err instanceof Error
            ? err.message
            : vi
            ? 'Không thể chuyển các PO đã chọn.'
            : 'Failed to transfer selected POs.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  const handleDeleteSelectedMasterPOs = async () => {
    if (!isAdmin || validMasterSelectedKeys.length === 0) return;

    setIsImporting(true);
    setAlertModal(null);

    try {
      const removeSet = new Set(validMasterSelectedKeys);
      const nextMasterRecords = (ppWorkspace.masterRecords || []).filter(
        (m) => !removeSet.has(normPoKey(m.wsvPo, m.factoryPo))
      );

      await onSavePPWorkspace(
        preserveExtraWorkspaceFields({
          ...ppWorkspace,
          masterRecords: nextMasterRecords,
        })
      );

      setMasterSelectedKeys([]);
    } catch (err) {
      setAlertModal({
        title: vi ? 'Lỗi xóa PO' : 'Delete Error',
        message:
          err instanceof Error
            ? err.message
            : vi
            ? 'Không thể xóa các PO đã chọn.'
            : 'Failed to delete selected Master POs.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  const handleClearMasterData = async () => {
    if (!isAdmin) return;
    setIsImporting(true);
    setAlertModal(null);
    setMasterSelectedKeys([]);
    try {
      await onSavePPWorkspace(
        preserveExtraWorkspaceFields({
          ...ppWorkspace,
          masterRecords: [],
        })
      );
    } catch (err) {
      setAlertModal({
        title: vi ? 'Lỗi xóa dữ liệu' : 'Clear Error',
        message:
          err instanceof Error
            ? err.message
            : vi
            ? 'Không thể xóa dữ liệu Master File.'
            : 'Failed to clear Master File data.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  const handleImportPPFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length || !isAdmin) return;

    setIsImporting(true);
    setAlertModal(null);

    try {
      const batchDbRows: PPDatabaseRow[] = [];
      const batchCartonsByPo: Record<string, PPCartonRow[]> = {};
      const duplicateOnWebLabels: string[] = [];
      const duplicateInBatchLabels: string[] = [];
      const seenInBatch = new Set<string>();

      for (const file of files) {
        const buf = await file.arrayBuffer();
        const parsed = await parseSinglePPBuffer(
          buf,
          file.name,
          vi ? 'vi' : 'en'
        );
        for (const dbRow of parsed.databaseRows) {
          const cleanW = cleanWsvPo(dbRow.wsvPo);
          const cleanF = cleanOnPo(dbRow.factoryPo);
          const cleanKey = normPoKey(cleanW, cleanF);
          const poLabel = cleanF ? `${cleanW} · ${cleanF}` : cleanW;

          if (ppDataByPoKey.has(cleanKey)) {
            if (!duplicateOnWebLabels.includes(poLabel)) {
              duplicateOnWebLabels.push(poLabel);
            }
          } else if (seenInBatch.has(cleanKey)) {
            if (!duplicateInBatchLabels.includes(poLabel)) {
              duplicateInBatchLabels.push(poLabel);
            }
          }
          seenInBatch.add(cleanKey);

          batchDbRows.push({
            ...dbRow,
            wsvPo: cleanW,
            factoryPo: cleanF,
            id: `${cleanKey}__${file.name}`,
          });
        }
        for (const [poKey, cartons] of Object.entries(parsed.cartonRowsByPo)) {
          const [rawW = '', rawF = ''] = poKey.split('__');
          const cleanW = cleanWsvPo(rawW);
          const cleanF = cleanOnPo(rawF);
          const cleanKey = normPoKey(cleanW, cleanF);
          const normalizedCartons = (cartons || []).map((c) => ({
            ...c,
            wsvPo: cleanW,
            factoryPo: cleanF,
          }));
          batchCartonsByPo[cleanKey] = mergeCartonListsSafely(
            batchCartonsByPo[cleanKey] || [],
            normalizedCartons
          );
        }
      }

      if (duplicateOnWebLabels.length > 0) {
        setAlertModal({
          title: vi ? 'Không thể nhập PP' : 'Cannot Import PP',
          message: vi
            ? `Có ${duplicateOnWebLabels.length} PO đã tồn tại trên web. Toàn bộ lần nhập đã bị hủy.`
            : `${duplicateOnWebLabels.length} PO(s) already exist on the web. The entire batch was cancelled.`,
          items: duplicateOnWebLabels,
          hint: vi
            ? 'Xóa PP cũ trên web trước rồi nhập lại.'
            : 'Delete existing PP records first, then re-import.',
        });
        return;
      }

      if (duplicateInBatchLabels.length > 0) {
        setAlertModal({
          title: vi ? 'File chọn bị trùng PO' : 'Duplicate POs Selected',
          message: vi
            ? `Có ${duplicateInBatchLabels.length} PO bị trùng giữa các file vừa chọn. Toàn bộ lần nhập đã bị hủy.`
            : `${duplicateInBatchLabels.length} PO(s) are duplicated across the selected files. The entire batch was cancelled.`,
          items: duplicateInBatchLabels,
          hint: vi
            ? 'Chỉ chọn 1 file PP duy nhất cho mỗi PO.'
            : 'Select only one PP file per PO.',
        });
        return;
      }

      const merged = mergePPWorkspace(ppWorkspace, {
        databaseRows: batchDbRows,
        cartonRowsByPo: batchCartonsByPo,
      });

      await onSavePPWorkspace(preserveExtraWorkspaceFields(merged));
    } catch (err) {
      setAlertModal({
        title: vi ? 'Lỗi nhập file PP' : 'PP Import Error',
        message:
          err instanceof Error
            ? err.message
            : vi
            ? 'Không thể đọc dữ liệu từ file PP đã chọn.'
            : 'Failed to import PP files.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  const handleDeleteSelectedPpFiles = async () => {
    if (!isAdmin || validPpSelectedIds.length === 0) return;

    setIsImporting(true);
    setAlertModal(null);

    try {
      const removeFileSet = new Set(validPpSelectedIds);
      const removedPoKeys = new Set<string>();
      const remainingDbRows: PPDatabaseRow[] = [];

      for (const d of ppWorkspace.databaseRows || []) {
        const cleanW = cleanWsvPo(d.wsvPo);
        const cleanF = cleanOnPo(d.factoryPo);
        const fKey = d.sourceFile || `${cleanW}__${cleanF}`;
        if (removeFileSet.has(fKey)) {
          removedPoKeys.add(normPoKey(cleanW, cleanF));
        } else {
          remainingDbRows.push(d);
        }
      }

      const stillUsedPoKeys = new Set(
        remainingDbRows.map((d) => normPoKey(d.wsvPo, d.factoryPo))
      );

      const nextCartonRowsByPo: Record<string, PPCartonRow[]> = {};
      for (const [rawKey, rows] of Object.entries(
        ppWorkspace.cartonRowsByPo || {}
      )) {
        const [w = '', f = ''] = rawKey.split('__');
        const k = normPoKey(w, f);
        if (!removedPoKeys.has(k) || stillUsedPoKeys.has(k)) {
          nextCartonRowsByPo[rawKey] = rows;
        }
      }

      await onSavePPWorkspace(
        preserveExtraWorkspaceFields({
          ...ppWorkspace,
          databaseRows: remainingDbRows,
          cartonRowsByPo: nextCartonRowsByPo,
        })
      );

      setPpSelectedIds([]);
    } catch (err) {
      setAlertModal({
        title: vi ? 'Lỗi xóa file PP' : 'Delete PP Error',
        message:
          err instanceof Error
            ? err.message
            : vi
            ? 'Không thể xóa các file PP đã chọn.'
            : 'Failed to delete selected PP files.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  const handleDeleteSelectedPOs = async () => {
    if (!isAdmin || validSelectedKeys.length === 0) return;

    setIsImporting(true);
    setAlertModal(null);

    try {
      const removeSet = new Set(validSelectedKeys);
      const nextActiveMaster = (ppWorkspace.activeMasterRecords || []).filter(
        (m) => !removeSet.has(normPoKey(m.wsvPo, m.factoryPo))
      );

      await onSavePPWorkspace(
        preserveExtraWorkspaceFields({
          ...ppWorkspace,
          activeMasterRecords: nextActiveMaster,
        })
      );

      setSelectedKeys([]);
    } catch (err) {
      setAlertModal({
        title: vi ? 'Lỗi xóa PO' : 'Delete Error',
        message:
          err instanceof Error
            ? err.message
            : vi
            ? 'Không thể xóa các PO đã chọn.'
            : 'Failed to delete selected POs.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  const handleClearData = async () => {
    if (!isAdmin) return;
    setIsImporting(true);
    setAlertModal(null);
    setSelectedKeys([]);
    try {
      await onSavePPWorkspace(
        preserveExtraWorkspaceFields({
          ...EMPTY_PP_WORKSPACE,
          masterRecords: ppWorkspace.masterRecords || [],
          activeMasterRecords: [],
          databaseRows: ppWorkspace.databaseRows || [],
          cartonRowsByPo: ppWorkspace.cartonRowsByPo || {},
        })
      );
    } catch (err) {
      setAlertModal({
        title: vi ? 'Lỗi xóa dữ liệu' : 'Clear Error',
        message:
          err instanceof Error
            ? err.message
            : vi
            ? 'Không thể xóa danh sách Packing List.'
            : 'Failed to clear Packing List data.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  // =========================================================================
  // HANDLERS: SECONDARY PRODUCT LINE (PP ONLY)
  // =========================================================================

  const handleImportStandalonePPFiles = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length || !isAdmin) return;

    setIsImporting(true);
    setAlertModal(null);

    try {
      const batchDbRows: PPDatabaseRow[] = [];
      const batchCartonsByPo: Record<string, PPCartonRow[]> = {};
      const duplicateOnWebLabels: string[] = [];
      const duplicateInBatchLabels: string[] = [];
      const seenInBatch = new Set<string>();

      for (const file of files) {
        const buf = await file.arrayBuffer();
        const parsed = await parseSinglePPBuffer(
          buf,
          file.name,
          vi ? 'vi' : 'en'
        );
        for (const dbRow of parsed.databaseRows) {
          const cleanW = cleanWsvPo(dbRow.wsvPo);
          const cleanF = cleanOnPo(dbRow.factoryPo);
          const cleanKey = normPoKey(cleanW, cleanF);
          const poLabel = cleanF ? `${cleanW} · ${cleanF}` : cleanW;

          if (standaloneByPoKey.has(cleanKey)) {
            if (!duplicateOnWebLabels.includes(poLabel)) {
              duplicateOnWebLabels.push(poLabel);
            }
          } else if (seenInBatch.has(cleanKey)) {
            if (!duplicateInBatchLabels.includes(poLabel)) {
              duplicateInBatchLabels.push(poLabel);
            }
          }
          seenInBatch.add(cleanKey);

          batchDbRows.push({
            ...dbRow,
            wsvPo: cleanW,
            factoryPo: cleanF,
            id: `${cleanKey}__${file.name}`,
          });
        }
        for (const [poKey, cartons] of Object.entries(parsed.cartonRowsByPo)) {
          const [rawW = '', rawF = ''] = poKey.split('__');
          const cleanW = cleanWsvPo(rawW);
          const cleanF = cleanOnPo(rawF);
          const cleanKey = normPoKey(cleanW, cleanF);
          const normalizedCartons = (cartons || []).map((c) => ({
            ...c,
            wsvPo: cleanW,
            factoryPo: cleanF,
          }));
          batchCartonsByPo[cleanKey] = mergeCartonListsSafely(
            batchCartonsByPo[cleanKey] || [],
            normalizedCartons
          );
        }
      }

      if (duplicateOnWebLabels.length > 0) {
        setAlertModal({
          title: vi ? 'Không thể nhập PP' : 'Cannot Import PP',
          message: vi
            ? `Có ${duplicateOnWebLabels.length} PO đã tồn tại trong mục ${secondaryButtonLabel}. Toàn bộ lần nhập đã bị hủy.`
            : `${duplicateOnWebLabels.length} PO(s) already exist in ${secondaryButtonLabel}. The entire batch was cancelled.`,
          items: duplicateOnWebLabels,
          hint: vi
            ? 'Xóa PO cũ trước rồi nhập lại.'
            : 'Delete existing PO records first, then re-import.',
        });
        return;
      }

      if (duplicateInBatchLabels.length > 0) {
        setAlertModal({
          title: vi ? 'File chọn bị trùng PO' : 'Duplicate POs Selected',
          message: vi
            ? `Có ${duplicateInBatchLabels.length} PO bị trùng giữa các file vừa chọn. Toàn bộ lần nhập đã bị hủy.`
            : `${duplicateInBatchLabels.length} PO(s) are duplicated across the selected files. The entire batch was cancelled.`,
          items: duplicateInBatchLabels,
          hint: vi
            ? 'Chỉ chọn 1 file PP duy nhất cho mỗi PO.'
            : 'Select only one PP file per PO.',
        });
        return;
      }

      const dbMap = new Map<string, PPDatabaseRow>();
      for (const existing of ppWorkspace.standaloneDatabaseRows || []) {
        dbMap.set(normPoKey(existing.wsvPo, existing.factoryPo), existing);
      }
      for (const added of batchDbRows) {
        dbMap.set(normPoKey(added.wsvPo, added.factoryPo), added);
      }

      const nextCartons: Record<string, PPCartonRow[]> = {
        ...(ppWorkspace.standaloneCartonRowsByPo || {}),
      };
      for (const [k, rows] of Object.entries(batchCartonsByPo)) {
        nextCartons[k] = mergeCartonListsSafely(nextCartons[k] || [], rows);
      }

      await onSavePPWorkspace({
        ...ppWorkspace,
        standaloneDatabaseRows: Array.from(dbMap.values()),
        standaloneCartonRowsByPo: nextCartons,
        primaryProductLabel: primaryButtonLabel,
        secondaryProductLabel: secondaryButtonLabel,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      setAlertModal({
        title: vi ? 'Lỗi nhập file PP' : 'PP Import Error',
        message:
          err instanceof Error
            ? err.message
            : vi
            ? 'Không thể đọc dữ liệu từ file PP đã chọn.'
            : 'Failed to import PP files.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  const handleDeleteSelectedStandalonePOs = async () => {
    if (!isAdmin || validStandaloneSelectedKeys.length === 0) return;

    setIsImporting(true);
    setAlertModal(null);

    try {
      const removeSet = new Set(validStandaloneSelectedKeys);
      const nextDbRows = (ppWorkspace.standaloneDatabaseRows || []).filter(
        (d) => !removeSet.has(normPoKey(d.wsvPo, d.factoryPo))
      );

      const nextCartons: Record<string, PPCartonRow[]> = {};
      for (const [rawKey, rows] of Object.entries(
        ppWorkspace.standaloneCartonRowsByPo || {}
      )) {
        const [w = '', f = ''] = rawKey.split('__');
        const k = normPoKey(w, f);
        if (!removeSet.has(k)) {
          nextCartons[rawKey] = rows;
        }
      }

      await onSavePPWorkspace({
        ...ppWorkspace,
        standaloneDatabaseRows: nextDbRows,
        standaloneCartonRowsByPo: nextCartons,
        primaryProductLabel: primaryButtonLabel,
        secondaryProductLabel: secondaryButtonLabel,
        updatedAt: new Date().toISOString(),
      });

      setStandaloneSelectedKeys([]);
    } catch (err) {
      setAlertModal({
        title: vi ? 'Lỗi xóa PO' : 'Delete Error',
        message:
          err instanceof Error
            ? err.message
            : vi
            ? 'Không thể xóa các PO đã chọn.'
            : 'Failed to delete selected POs.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  const handleClearStandaloneData = async () => {
    if (!isAdmin) return;
    setIsImporting(true);
    setAlertModal(null);
    setStandaloneSelectedKeys([]);
    try {
      await onSavePPWorkspace({
        ...ppWorkspace,
        standaloneDatabaseRows: [],
        standaloneCartonRowsByPo: {},
        primaryProductLabel: primaryButtonLabel,
        secondaryProductLabel: secondaryButtonLabel,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      setAlertModal({
        title: vi ? 'Lỗi xóa dữ liệu' : 'Clear Error',
        message:
          err instanceof Error
            ? err.message
            : vi
            ? `Không thể xóa danh sách ${secondaryButtonLabel}.`
            : `Failed to clear ${secondaryButtonLabel} data.`,
      });
    } finally {
      setIsImporting(false);
    }
  };

  const handleConfirmClearAll = async () => {
    const target = confirmClearTarget;
    setConfirmClearTarget(null);
    if (target === 'main') {
      await handleClearData();
    } else if (target === 'master') {
      await handleClearMasterData();
    } else if (target === 'standalone') {
      await handleClearStandaloneData();
    }
  };

  // =========================================================================
  // EXPORT HANDLERS (SHARED ACROSS BOTH PRODUCT LINES)
  // =========================================================================

  const handleExportPackingList = async (
    overrideRows?: MainPORow[],
    sourceLine: ProductLineKey = activeProductLine
  ) => {
    const cartonsSourceMap =
      sourceLine === 'secondary' ? standaloneCartonsMap : normalizedCartonsMap;

    if (!overrideRows) {
      const ready =
        sourceLine === 'secondary'
          ? allStandaloneSelectedReady
          : allSelectedHavePp;
      if (!ready) return;
    }

    const candidateRows =
      overrideRows && overrideRows.length > 0
        ? overrideRows
        : sourceLine === 'secondary'
        ? orderedStandaloneSelectedRows
        : orderedSelectedRows;

    const targetRows = candidateRows.filter(
      (d) =>
        d.hasPp &&
        (cartonsSourceMap.get(d.key) || []).some(
          (c) => Number(c.qty || 0) > 0
        )
    );

    if (
      !targetRows.length ||
      (!overrideRows && targetRows.length !== candidateRows.length)
    ) {
      setAlertModal({
        title: vi ? 'Chưa thể xuất file' : 'Cannot Export',
        message: vi
          ? 'Vui lòng chọn ít nhất 1 PO đã có dữ liệu PP.'
          : 'Please select at least 1 PO with PP carton data.',
      });
      return;
    }

    setIsExporting(true);
    setAlertModal(null);
    try {
      const items = targetRows.map((row) => ({
        wsvPo: row.wsvPo,
        factoryPo: row.factoryPo,
        buyerItem: row.buyerItem,
        colorWay: row.colorWay,
        country: row.country || '',
        cartons: cartonsSourceMap.get(row.key) || [],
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

  const handleExportSelectedPOExcel = async (
    sourceLine: ProductLineKey = activeProductLine
  ) => {
    const rowsToExport =
      sourceLine === 'secondary'
        ? orderedStandaloneSelectedRows
        : orderedSelectedRows;
    if (rowsToExport.length === 0) return;

    setIsExporting(true);
    setAlertModal(null);
    try {
      const buffer = await generateSelectedPOListWorkbook(
        rowsToExport.map((row) => ({
          wsvPo: row.wsvPo,
          factoryPo: row.factoryPo,
          buyerItem: row.buyerItem,
          country: row.country || '',
          colorWay: row.colorWay,
          totalCtns: row.totalCtns,
          totalPairs: row.totalPairs,
          packingPlanNo: row.packingPlanNo || '',
        }))
      );
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        rowsToExport.length === 1
          ? `PO_List_${rowsToExport[0].wsvPo}_${rowsToExport[0].factoryPo}.xlsx`
          : `PO_List_${rowsToExport.length}_POs.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setAlertModal({
        title: vi ? 'Lỗi xuất file Excel' : 'Excel Export Error',
        message:
          err instanceof Error
            ? err.message
            : vi
            ? 'Không thể xuất danh sách PO.'
            : 'Failed to export PO list.',
      });
    } finally {
      setIsExporting(false);
    }
  };

  // =========================================================================
  // RENDERERS: PRODUCT LINE 1 (PRIMARY)
  // =========================================================================

  const renderMainPackingListPanel = () => (
    <section className="panel">
      <div className="panel-body">
        <div className="row wrap items-center">
          {isAdmin && (
            <>
              <button
                type="button"
                className="danger shrink-0 whitespace-nowrap"
                disabled={isImporting || validSelectedKeys.length === 0}
                onClick={handleDeleteSelectedPOs}
              >
                <Trash2 size={16} />
                <span>{vi ? 'Xóa mục đã chọn' : 'Delete selected'}</span>
                <ButtonCountSlot count={validSelectedKeys.length} />
              </button>

              <button
                type="button"
                className="danger shrink-0 whitespace-nowrap"
                disabled={isImporting || mainPackingRows.length === 0}
                onClick={() => setConfirmClearTarget('main')}
              >
                <Trash2 size={16} />
                <span>{vi ? 'Xóa toàn bộ' : 'Clear All'}</span>
              </button>
            </>
          )}

          <button
            type="button"
            className="primary shrink-0 whitespace-nowrap"
            disabled={!allSelectedHavePp}
            onClick={() => handleOpenShowModal(undefined, 'primary')}
          >
            <Eye size={16} />
            <span>Show</span>
            <ButtonCountSlot count={validSelectedKeys.length} />
          </button>

          <button
            type="button"
            className="export-usage shrink-0 whitespace-nowrap"
            disabled={isExporting || !allSelectedHavePp}
            onClick={() => handleExportPackingList(undefined, 'primary')}
          >
            <Download size={16} />
            <span>{vi ? 'Xuất Packing List' : 'Export Packing List'}</span>
            <ButtonCountSlot count={validSelectedKeys.length} />
          </button>

          <button
            type="button"
            className="orange shrink-0 whitespace-nowrap"
            disabled={isExporting || validSelectedKeys.length === 0}
            onClick={() => handleExportSelectedPOExcel('primary')}
          >
            <FileSpreadsheet size={16} />
            <span>{vi ? 'Xuất danh sách PO' : 'Export PO List'}</span>
            <ButtonCountSlot count={validSelectedKeys.length} />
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
                  ? 'Tìm WSV PO, ON PO, Buyer Item, Country, Color, Packing Plan No...'
                  : 'Search WSV PO, ON PO, Buyer Item, Country, Color, Packing Plan No...'
              }
            />
          </div>
        </div>
      </div>

      <div className="toolbar">
        <span className="tabular-nums whitespace-nowrap">
          {vi ? 'Tổng PO' : 'Total POs'}:{' '}
          <b className="inline-block min-w-[3ch] text-left tabular-nums">
            {mainPackingRows.length}
          </b>{' '}
          · {vi ? 'PO đã chọn' : 'Selected POs'}:{' '}
          <b className="inline-block min-w-[3ch] text-left tabular-nums">
            {validSelectedKeys.length}
          </b>{' '}
          · {vi ? 'PO đang hiện' : 'Visible POs'}:{' '}
          <b className="inline-block min-w-[3ch] text-left tabular-nums">
            {filteredRows.length}
          </b>
        </span>
        <div className="row shrink-0">
          <button
            type="button"
            className="shrink-0 whitespace-nowrap"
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
            className="shrink-0 whitespace-nowrap"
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
            className="shrink-0 whitespace-nowrap"
            onClick={() => {
              setFilter({});
              setSearchQuery('');
            }}
          >
            {vi ? 'Xóa bộ lọc' : 'Clear Filter'}
          </button>
        </div>
      </div>

      <div className="po-scroll full-po-list overflow-x-auto">
        <Table className="w-full table-fixed border-collapse">
          <colgroup>
            {[3, 11, 11, 12, 11, 13, 7, 8, 7, 17].map((width, i) => (
              <col key={i} style={{ width: width + '%' }} />
            ))}
          </colgroup>
          <TableHeader>
            <TableRow className="h-11 box-border">
              <TableHead className="h-11 box-border overflow-hidden py-0 align-middle">
                <div className="po-column-heading po-select-heading">✓</div>
                <div className="po-filter-space" aria-hidden="true" />
              </TableHead>
              {columns.map(([key, label]) => {
                const isNumCol = key === 'totalCtns' || key === 'totalPairs';
                return (
                  <TableHead
                    key={key}
                    className="h-11 box-border overflow-hidden py-0 align-middle"
                  >
                    <div
                      className={
                        isNumCol
                          ? 'po-column-heading truncate text-center'
                          : 'po-column-heading truncate'
                      }
                    >
                      {label}
                    </div>
                    <ColumnFilter
                      label={label}
                      values={filterOptions[key] || []}
                      numeric={isNumCol}
                      selected={filter[key] || []}
                      language={language}
                      display={(value) =>
                        isNumCol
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
                );
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {!filteredRows.length && (
              <TableRow className="h-11 box-border">
                <TableCell
                  colSpan={columns.length + 1}
                  className="po-empty-result h-11 box-border py-0 align-middle"
                >
                  {vi
                    ? 'Chưa có PO nào được chuyển sang Packing List.'
                    : 'No POs moved to Packing List yet.'}
                </TableCell>
              </TableRow>
            )}
            {filteredRows.map((d) => {
              const isChecked = selectedKeySet.has(d.key);
              const hasCartons =
                d.hasPp &&
                (normalizedCartonsMap.get(d.key) || []).some(
                  (c) => Number(c.qty || 0) > 0
                );

              return (
                <TableRow
                  key={d.key}
                  className="selectable-po-row h-11 box-border"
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
                      handleOpenShowModal([d.key], 'primary');
                    }
                  }}
                >
                  <TableCell className="h-11 box-border overflow-hidden py-0 align-middle">
                    <div className="flex items-center justify-center">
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
                    </div>
                  </TableCell>
                  <TableCell className="h-11 box-border truncate py-0 align-middle">
                    <span className="po-number">{d.wsvPo || '—'}</span>
                  </TableCell>
                  <TableCell className="h-11 box-border truncate py-0 align-middle">
                    {d.factoryPo || '—'}
                  </TableCell>
                  <TableCell className="h-11 box-border truncate py-0 align-middle">
                    {d.buyerItem || '—'}
                  </TableCell>
                  <TableCell className="h-11 box-border truncate py-0 align-middle">
                    {d.country || '—'}
                  </TableCell>
                  <TableCell
                    className="h-11 box-border truncate py-0 align-middle"
                    title={d.colorWay || ''}
                  >
                    {d.colorWay || '—'}
                  </TableCell>
                  <TableCell className="h-11 box-border overflow-hidden py-0 align-middle">
                    <CenteredLeftAlignedNumber value={d.totalCtns} minCh={4} />
                  </TableCell>
                  <TableCell className="h-11 box-border overflow-hidden py-0 align-middle">
                    <CenteredLeftAlignedNumber value={d.totalPairs} minCh={5} />
                  </TableCell>
                  <TableCell className="h-11 box-border truncate py-0 align-middle">
                    {d.checkStatus === 'CHECK' && (
                      <span
                        title={d.checkReason || undefined}
                        className="badge status-Cancelled inline-flex items-center leading-none"
                      >
                        CHECK
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="h-11 box-border truncate py-0 align-middle tabular-nums">
                    {d.packingPlanNo || '—'}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
          <tfoot className="sticky bottom-0 z-10 border-t-2 border-slate-300 bg-slate-100/95 font-bold text-[#14263D] backdrop-blur-[1px]">
            <TableRow className="h-11 box-border hover:bg-slate-100/95">
              <TableCell
                colSpan={6}
                className="h-11 box-border px-4 py-0 text-right align-middle text-xs tracking-wider uppercase tabular-nums"
              >
                {vi
                  ? `TỔNG (${filteredRows.length.toLocaleString()} PO)`
                  : `TOTAL (${filteredRows.length.toLocaleString()} POs)`}
              </TableCell>
              <TableCell className="h-11 box-border overflow-hidden py-0 align-middle">
                <CenteredLeftAlignedNumber
                  value={filteredMainTotals.totalCtns}
                  minCh={4}
                  showZero
                />
              </TableCell>
              <TableCell className="h-11 box-border overflow-hidden py-0 align-middle">
                <CenteredLeftAlignedNumber
                  value={filteredMainTotals.totalPairs}
                  minCh={5}
                  showZero
                />
              </TableCell>
              <TableCell
                colSpan={2}
                className="h-11 box-border py-0 align-middle"
              />
            </TableRow>
          </tfoot>
        </Table>
      </div>
    </section>
  );

  const renderMasterFilePanel = () => (
    <section className="panel">
      <div className="panel-body">
        <div className="row wrap items-center">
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
            className="primary shrink-0 whitespace-nowrap"
            disabled={isImporting}
            onClick={() => masterInputRef.current?.click()}
          >
            <Upload size={16} />
            <span>{vi ? 'Nhập Master File' : 'Import Master File'}</span>
          </button>

          <button
            type="button"
            className="orange shrink-0 whitespace-nowrap"
            disabled={isImporting || validMasterSelectedKeys.length === 0}
            onClick={handleTransferSelectedToMain}
          >
            <ArrowRight size={16} />
            <span>
              {vi ? 'Chuyển sang Packing List' : 'Move to Packing List'}
            </span>
            <ButtonCountSlot count={validMasterSelectedKeys.length} />
          </button>

          <button
            type="button"
            className="danger shrink-0 whitespace-nowrap"
            disabled={isImporting || validMasterSelectedKeys.length === 0}
            onClick={handleDeleteSelectedMasterPOs}
          >
            <Trash2 size={16} />
            <span>{vi ? 'Xóa mục đã chọn' : 'Delete selected'}</span>
            <ButtonCountSlot count={validMasterSelectedKeys.length} />
          </button>

          <button
            type="button"
            className="danger shrink-0 whitespace-nowrap"
            disabled={isImporting || stagingMasterRecords.length === 0}
            onClick={() => setConfirmClearTarget('master')}
          >
            <Trash2 size={16} />
            <span>{vi ? 'Xóa toàn bộ' : 'Clear All'}</span>
          </button>

          <div className="row grow" style={{ minWidth: '220px' }}>
            <Search size={16} />
            <input
              className="grow"
              type="text"
              value={masterSearchQuery}
              onChange={(e) => setMasterSearchQuery(e.target.value)}
              placeholder={
                vi
                  ? 'Tìm WSV PO, ON PO, Buyer Item, Country, Color, Packing Plan No...'
                  : 'Search WSV PO, ON PO, Buyer Item, Country, Color, Packing Plan No...'
              }
            />
          </div>
        </div>
      </div>

      <div className="toolbar">
        <span className="tabular-nums whitespace-nowrap">
          {vi ? 'Tổng PO' : 'Total POs'}:{' '}
          <b className="inline-block min-w-[3ch] text-left tabular-nums">
            {stagingMasterRecords.length}
          </b>{' '}
          · {vi ? 'PO đã chọn' : 'Selected POs'}:{' '}
          <b className="inline-block min-w-[3ch] text-left tabular-nums">
            {validMasterSelectedKeys.length}
          </b>{' '}
          · {vi ? 'PO đang hiện' : 'Visible POs'}:{' '}
          <b className="inline-block min-w-[3ch] text-left tabular-nums">
            {filteredMasterRows.length}
          </b>
        </span>
        <div className="row shrink-0">
          <button
            type="button"
            className="shrink-0 whitespace-nowrap"
            onClick={() =>
              setMasterSelectedKeys([
                ...new Set([
                  ...validMasterSelectedKeys,
                  ...filteredMasterRows.map((o) => o.key),
                ]),
              ])
            }
          >
            {vi ? 'Chọn tất cả đang hiện' : 'Select all shown'}
          </button>
          <button
            type="button"
            className="shrink-0 whitespace-nowrap"
            onClick={() =>
              setMasterSelectedKeys(
                validMasterSelectedKeys.filter(
                  (id) => !filteredMasterRows.some((o) => o.key === id)
                )
              )
            }
          >
            {vi ? 'Bỏ chọn tất cả' : 'Unselect all shown'}
          </button>
          <button
            type="button"
            className="shrink-0 whitespace-nowrap"
            onClick={() => {
              setMasterFilter({});
              setMasterSearchQuery('');
            }}
          >
            {vi ? 'Xóa bộ lọc' : 'Clear Filter'}
          </button>
        </div>
      </div>

      <div className="po-scroll full-po-list overflow-x-auto">
        <Table className="w-full table-fixed border-collapse">
          <colgroup>
            {[3, 12, 12, 13, 12, 14, 8, 8, 18].map((width, i) => (
              <col key={i} style={{ width: width + '%' }} />
            ))}
          </colgroup>
          <TableHeader>
            <TableRow className="h-11 box-border">
              <TableHead className="h-11 box-border overflow-hidden py-0 align-middle">
                <div className="po-column-heading po-select-heading">✓</div>
                <div className="po-filter-space" aria-hidden="true" />
              </TableHead>
              {masterColumns.map(([key, label]) => {
                const isNumCol = key === 'totalCtns' || key === 'totalPairs';
                return (
                  <TableHead
                    key={key}
                    className="h-11 box-border overflow-hidden py-0 align-middle"
                  >
                    <div
                      className={
                        isNumCol
                          ? 'po-column-heading truncate text-center'
                          : 'po-column-heading truncate'
                      }
                    >
                      {label}
                    </div>
                    <ColumnFilter
                      label={label}
                      values={masterFilterOptions[key] || []}
                      numeric={isNumCol}
                      selected={masterFilter[key] || []}
                      language={language}
                      display={(value) =>
                        isNumCol
                          ? value === '—'
                            ? '—'
                            : Number(value).toLocaleString()
                          : value
                      }
                      onChange={(values) =>
                        setMasterFilter((current) => ({
                          ...current,
                          [key]: values,
                        }))
                      }
                    />
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {!filteredMasterRows.length && (
              <TableRow className="h-11 box-border">
                <TableCell
                  colSpan={masterColumns.length + 1}
                  className="po-empty-result h-11 box-border py-0 align-middle"
                >
                  {vi
                    ? 'Chưa có PO nào trong Master File.'
                    : 'No POs in Master File.'}
                </TableCell>
              </TableRow>
            )}
            {filteredMasterRows.map((m) => {
              const isChecked = masterSelectedSet.has(m.key);
              return (
                <TableRow
                  key={m.key}
                  className="selectable-po-row h-11 box-border"
                  data-selected={isChecked}
                  onClick={(e) => {
                    if (
                      (e.target as HTMLElement).closest(
                        'button,a,input,[role=checkbox]'
                      )
                    ) {
                      return;
                    }
                    setMasterSelectedKeys((prev) =>
                      prev.includes(m.key)
                        ? prev.filter((k) => k !== m.key)
                        : [...prev, m.key]
                    );
                  }}
                >
                  <TableCell className="h-11 box-border overflow-hidden py-0 align-middle">
                    <div className="flex items-center justify-center">
                      <Checkbox
                        aria-label={'Select ' + m.wsvPo}
                        checked={isChecked}
                        onCheckedChange={(c) =>
                          setMasterSelectedKeys((prev) =>
                            c
                              ? [...new Set([...prev, m.key])]
                              : prev.filter((k) => k !== m.key)
                          )
                        }
                      />
                    </div>
                  </TableCell>
                  <TableCell className="h-11 box-border truncate py-0 align-middle">
                    <span className="po-number">{m.wsvPo || '—'}</span>
                  </TableCell>
                  <TableCell className="h-11 box-border truncate py-0 align-middle">
                    {m.factoryPo || '—'}
                  </TableCell>
                  <TableCell className="h-11 box-border truncate py-0 align-middle">
                    {m.buyerItem || '—'}
                  </TableCell>
                  <TableCell className="h-11 box-border truncate py-0 align-middle">
                    {m.country || '—'}
                  </TableCell>
                  <TableCell
                    className="h-11 box-border truncate py-0 align-middle"
                    title={m.colorWay || ''}
                  >
                    {m.colorWay || '—'}
                  </TableCell>
                  <TableCell className="h-11 box-border overflow-hidden py-0 align-middle">
                    <CenteredLeftAlignedNumber value={m.totalCtns} minCh={4} />
                  </TableCell>
                  <TableCell className="h-11 box-border overflow-hidden py-0 align-middle">
                    <CenteredLeftAlignedNumber value={m.totalPairs} minCh={5} />
                  </TableCell>
                  <TableCell className="h-11 box-border truncate py-0 align-middle tabular-nums">
                    {m.packingPlanNo || '—'}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
          <tfoot className="sticky bottom-0 z-10 border-t-2 border-slate-300 bg-slate-100/95 font-bold text-[#14263D] backdrop-blur-[1px]">
            <TableRow className="h-11 box-border hover:bg-slate-100/95">
              <TableCell
                colSpan={6}
                className="h-11 box-border px-4 py-0 text-right align-middle text-xs tracking-wider uppercase tabular-nums"
              >
                {vi
                  ? `TỔNG (${filteredMasterRows.length.toLocaleString()} PO)`
                  : `TOTAL (${filteredMasterRows.length.toLocaleString()} POs)`}
              </TableCell>
              <TableCell className="h-11 box-border overflow-hidden py-0 align-middle">
                <CenteredLeftAlignedNumber
                  value={filteredMasterTotals.totalCtns}
                  minCh={4}
                  showZero
                />
              </TableCell>
              <TableCell className="h-11 box-border overflow-hidden py-0 align-middle">
                <CenteredLeftAlignedNumber
                  value={filteredMasterTotals.totalPairs}
                  minCh={5}
                  showZero
                />
              </TableCell>
              <TableCell className="h-11 box-border py-0 align-middle" />
            </TableRow>
          </tfoot>
        </Table>
      </div>
    </section>
  );

  const renderImportPpPanel = () => (
    <section className="panel">
      <div className="panel-body">
        <div className="row wrap items-center">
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
            className="primary shrink-0 whitespace-nowrap"
            disabled={isImporting}
            onClick={() => ppInputRef.current?.click()}
          >
            <FileSpreadsheet size={16} />
            <span>{vi ? 'Nhập PP' : 'Import PP'}</span>
          </button>

          <button
            type="button"
            className="danger shrink-0 whitespace-nowrap"
            disabled={isImporting || validPpSelectedIds.length === 0}
            onClick={handleDeleteSelectedPpFiles}
          >
            <Trash2 size={16} />
            <span>{vi ? 'Xóa PP đã chọn' : 'Delete selected'}</span>
            <ButtonCountSlot count={validPpSelectedIds.length} />
          </button>

          <div className="row grow" style={{ minWidth: '220px' }}>
            <Search size={16} />
            <input
              className="grow"
              type="text"
              value={ppSearchQuery}
              onChange={(e) => setPpSearchQuery(e.target.value)}
              placeholder={
                vi
                  ? 'Tìm tên file PP, WSV PO, ON PO...'
                  : 'Search PP file, WSV PO, ON PO...'
              }
            />
          </div>
        </div>
      </div>

      <div className="toolbar">
        <span className="tabular-nums whitespace-nowrap">
          {vi ? 'Tổng file PP' : 'Total PP files'}:{' '}
          <b className="inline-block min-w-[3ch] text-left tabular-nums">
            {ppSummaryRows.length}
          </b>{' '}
          · {vi ? 'Đã chọn' : 'Selected'}:{' '}
          <b className="inline-block min-w-[3ch] text-left tabular-nums">
            {validPpSelectedIds.length}
          </b>{' '}
          · {vi ? 'Đang hiện' : 'Visible'}:{' '}
          <b className="inline-block min-w-[3ch] text-left tabular-nums">
            {filteredPpRows.length}
          </b>
        </span>
        <div className="row shrink-0">
          <button
            type="button"
            className="shrink-0 whitespace-nowrap"
            onClick={() =>
              setPpSelectedIds([
                ...new Set([
                  ...validPpSelectedIds,
                  ...filteredPpRows.map((o) => o.id),
                ]),
              ])
            }
          >
            {vi ? 'Chọn tất cả đang hiện' : 'Select all shown'}
          </button>
          <button
            type="button"
            className="shrink-0 whitespace-nowrap"
            onClick={() =>
              setPpSelectedIds(
                validPpSelectedIds.filter(
                  (id) => !filteredPpRows.some((o) => o.id === id)
                )
              )
            }
          >
            {vi ? 'Bỏ chọn tất cả' : 'Unselect all shown'}
          </button>
          <button
            type="button"
            className="shrink-0 whitespace-nowrap"
            onClick={() => {
              setPpFilter({});
              setPpSearchQuery('');
            }}
          >
            {vi ? 'Xóa bộ lọc' : 'Clear Filter'}
          </button>
        </div>
      </div>

      <div className="po-scroll full-po-list overflow-x-auto">
        <Table className="w-full table-fixed border-collapse">
          <colgroup>
            {[3, 28, 16, 16, 9, 9, 19].map((width, i) => (
              <col key={i} style={{ width: width + '%' }} />
            ))}
          </colgroup>
          <TableHeader>
            <TableRow className="h-11 box-border">
              <TableHead className="h-11 box-border overflow-hidden py-0 align-middle">
                <div className="po-column-heading po-select-heading">✓</div>
                <div className="po-filter-space" aria-hidden="true" />
              </TableHead>
              {ppColumns.map(([key, label]) => {
                const isNumCol = key === 'totalCtns' || key === 'totalPairs';
                return (
                  <TableHead
                    key={key}
                    className="h-11 box-border overflow-hidden py-0 align-middle"
                  >
                    <div
                      className={
                        isNumCol
                          ? 'po-column-heading truncate text-center'
                          : 'po-column-heading truncate'
                      }
                    >
                      {label}
                    </div>
                    <ColumnFilter
                      label={label}
                      values={ppFilterOptions[key] || []}
                      numeric={isNumCol}
                      selected={ppFilter[key] || []}
                      language={language}
                      display={(value) =>
                        isNumCol
                          ? value === '—'
                            ? '—'
                            : Number(value).toLocaleString()
                          : value
                      }
                      onChange={(values) =>
                        setPpFilter((current) => ({
                          ...current,
                          [key]: values,
                        }))
                      }
                    />
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {!filteredPpRows.length && (
              <TableRow className="h-11 box-border">
                <TableCell
                  colSpan={ppColumns.length + 1}
                  className="po-empty-result h-11 box-border py-0 align-middle"
                >
                  {vi
                    ? 'Chưa có dữ liệu PP nào được nhập.'
                    : 'No PP data imported yet.'}
                </TableCell>
              </TableRow>
            )}
            {filteredPpRows.map((d) => {
              const isChecked = ppSelectedSet.has(d.id);

              return (
                <TableRow
                  key={d.id}
                  className="selectable-po-row h-11 box-border"
                  data-selected={isChecked}
                  onClick={(e) => {
                    if (
                      (e.target as HTMLElement).closest(
                        'button,a,input,[role=checkbox]'
                      )
                    ) {
                      return;
                    }
                    setPpSelectedIds((prev) =>
                      prev.includes(d.id)
                        ? prev.filter((k) => k !== d.id)
                        : [...prev, d.id]
                    );
                  }}
                >
                  <TableCell className="h-11 box-border overflow-hidden py-0 align-middle">
                    <div className="flex items-center justify-center">
                      <Checkbox
                        aria-label={'Select ' + d.sourceFile}
                        checked={isChecked}
                        onCheckedChange={(c) =>
                          setPpSelectedIds((prev) =>
                            c
                              ? [...new Set([...prev, d.id])]
                              : prev.filter((k) => k !== d.id)
                          )
                        }
                      />
                    </div>
                  </TableCell>
                  <TableCell className="h-11 box-border truncate py-0 align-middle">
                    <span className="po-number">{d.sourceFile}</span>
                  </TableCell>
                  <TableCell className="h-11 box-border truncate py-0 align-middle">
                    {d.wsvPo}
                  </TableCell>
                  <TableCell className="h-11 box-border truncate py-0 align-middle">
                    {d.factoryPo}
                  </TableCell>
                  <TableCell className="h-11 box-border overflow-hidden py-0 align-middle">
                    <CenteredLeftAlignedNumber value={d.totalCtns} minCh={4} />
                  </TableCell>
                  <TableCell className="h-11 box-border overflow-hidden py-0 align-middle">
                    <CenteredLeftAlignedNumber value={d.totalPairs} minCh={5} />
                  </TableCell>
                  <TableCell className="h-11 box-border truncate py-0 align-middle">
                    <span
                      className={`badge inline-flex items-center leading-none ${
                        d.linkedPoCount > 0 ? 'status-Active' : ''
                      }`}
                    >
                      {d.linkedStatus}
                    </span>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
          <tfoot className="sticky bottom-0 z-10 border-t-2 border-slate-300 bg-slate-100/95 font-bold text-[#14263D] backdrop-blur-[1px]">
            <TableRow className="h-11 box-border hover:bg-slate-100/95">
              <TableCell
                colSpan={4}
                className="h-11 box-border px-4 py-0 text-right align-middle text-xs tracking-wider uppercase tabular-nums"
              >
                {vi
                  ? `TỔNG (${filteredPpRows.length.toLocaleString()} FILE)`
                  : `TOTAL (${filteredPpRows.length.toLocaleString()} FILES)`}
              </TableCell>
              <TableCell className="h-11 box-border overflow-hidden py-0 align-middle">
                <CenteredLeftAlignedNumber
                  value={filteredPpTotals.totalCtns}
                  minCh={4}
                  showZero
                />
              </TableCell>
              <TableCell className="h-11 box-border overflow-hidden py-0 align-middle">
                <CenteredLeftAlignedNumber
                  value={filteredPpTotals.totalPairs}
                  minCh={5}
                  showZero
                />
              </TableCell>
              <TableCell className="h-11 box-border py-0 align-middle" />
            </TableRow>
          </tfoot>
        </Table>
      </div>
    </section>
  );

  // =========================================================================
  // RENDERER: PRODUCT LINE 2 (SECONDARY - PP ONLY)
  // =========================================================================

  const renderStandalonePackingListPanel = () => (
    <section className="panel">
      <div className="panel-body">
        <div className="row wrap items-center">
          {isAdmin && (
            <>
              <input
                ref={standalonePpInputRef}
                type="file"
                accept=".xlsx,.xls"
                multiple
                hidden
                onChange={handleImportStandalonePPFiles}
              />
              <button
                type="button"
                className="primary shrink-0 whitespace-nowrap"
                disabled={isImporting}
                onClick={() => standalonePpInputRef.current?.click()}
              >
                <FileSpreadsheet size={16} />
                <span>{vi ? 'Nhập PP' : 'Import PP'}</span>
              </button>

              <button
                type="button"
                className="danger shrink-0 whitespace-nowrap"
                disabled={isImporting || validStandaloneSelectedKeys.length === 0}
                onClick={handleDeleteSelectedStandalonePOs}
              >
                <Trash2 size={16} />
                <span>{vi ? 'Xóa mục đã chọn' : 'Delete selected'}</span>
                <ButtonCountSlot count={validStandaloneSelectedKeys.length} />
              </button>

              <button
                type="button"
                className="danger shrink-0 whitespace-nowrap"
                disabled={isImporting || standalonePackingRows.length === 0}
                onClick={() => setConfirmClearTarget('standalone')}
              >
                <Trash2 size={16} />
                <span>{vi ? 'Xóa toàn bộ' : 'Clear All'}</span>
              </button>
            </>
          )}

          <button
            type="button"
            className="primary shrink-0 whitespace-nowrap"
            disabled={!allStandaloneSelectedReady}
            onClick={() => handleOpenShowModal(undefined, 'secondary')}
          >
            <Eye size={16} />
            <span>Show</span>
            <ButtonCountSlot count={validStandaloneSelectedKeys.length} />
          </button>

          <button
            type="button"
            className="export-usage shrink-0 whitespace-nowrap"
            disabled={isExporting || !allStandaloneSelectedReady}
            onClick={() => handleExportPackingList(undefined, 'secondary')}
          >
            <Download size={16} />
            <span>{vi ? 'Xuất Packing List' : 'Export Packing List'}</span>
            <ButtonCountSlot count={validStandaloneSelectedKeys.length} />
          </button>

          <button
            type="button"
            className="orange shrink-0 whitespace-nowrap"
            disabled={isExporting || validStandaloneSelectedKeys.length === 0}
            onClick={() => handleExportSelectedPOExcel('secondary')}
          >
            <FileSpreadsheet size={16} />
            <span>{vi ? 'Xuất danh sách PO' : 'Export PO List'}</span>
            <ButtonCountSlot count={validStandaloneSelectedKeys.length} />
          </button>

          <div className="row grow" style={{ minWidth: '220px' }}>
            <Search size={16} />
            <input
              className="grow"
              type="text"
              value={standaloneSearchQuery}
              onChange={(e) => setStandaloneSearchQuery(e.target.value)}
              placeholder={
                vi
                  ? 'Tìm WSV PO, ON PO, Buyer Item, Color, PP File...'
                  : 'Search WSV PO, ON PO, Buyer Item, Color, PP File...'
              }
            />
          </div>
        </div>
      </div>

      <div className="toolbar">
        <span className="tabular-nums whitespace-nowrap">
          {vi ? 'Tổng PO' : 'Total POs'}:{' '}
          <b className="inline-block min-w-[3ch] text-left tabular-nums">
            {standalonePackingRows.length}
          </b>{' '}
          · {vi ? 'PO đã chọn' : 'Selected POs'}:{' '}
          <b className="inline-block min-w-[3ch] text-left tabular-nums">
            {validStandaloneSelectedKeys.length}
          </b>{' '}
          · {vi ? 'PO đang hiện' : 'Visible POs'}:{' '}
          <b className="inline-block min-w-[3ch] text-left tabular-nums">
            {filteredStandaloneRows.length}
          </b>
        </span>
        <div className="row shrink-0">
          <button
            type="button"
            className="shrink-0 whitespace-nowrap"
            onClick={() =>
              setStandaloneSelectedKeys([
                ...new Set([
                  ...validStandaloneSelectedKeys,
                  ...filteredStandaloneRows.map((o) => o.key),
                ]),
              ])
            }
          >
            {vi ? 'Chọn tất cả đang hiện' : 'Select all shown'}
          </button>
          <button
            type="button"
            className="shrink-0 whitespace-nowrap"
            onClick={() =>
              setStandaloneSelectedKeys(
                validStandaloneSelectedKeys.filter(
                  (id) => !filteredStandaloneRows.some((o) => o.key === id)
                )
              )
            }
          >
            {vi ? 'Bỏ chọn tất cả' : 'Unselect all shown'}
          </button>
          <button
            type="button"
            className="shrink-0 whitespace-nowrap"
            onClick={() => {
              setStandaloneFilter({});
              setStandaloneSearchQuery('');
            }}
          >
            {vi ? 'Xóa bộ lọc' : 'Clear Filter'}
          </button>
        </div>
      </div>

      <div className="po-scroll full-po-list overflow-x-auto">
        <Table className="w-full table-fixed border-collapse">
          <colgroup>
            {[3, 13, 13, 14, 15, 8, 9, 7, 18].map((width, i) => (
              <col key={i} style={{ width: width + '%' }} />
            ))}
          </colgroup>
          <TableHeader>
            <TableRow className="h-11 box-border">
              <TableHead className="h-11 box-border overflow-hidden py-0 align-middle">
                <div className="po-column-heading po-select-heading">✓</div>
                <div className="po-filter-space" aria-hidden="true" />
              </TableHead>
              {standaloneColumns.map(([key, label]) => {
                const isNumCol = key === 'totalCtns' || key === 'totalPairs';
                return (
                  <TableHead
                    key={key}
                    className="h-11 box-border overflow-hidden py-0 align-middle"
                  >
                    <div
                      className={
                        isNumCol
                          ? 'po-column-heading truncate text-center'
                          : 'po-column-heading truncate'
                      }
                    >
                      {label}
                    </div>
                    <ColumnFilter
                      label={label}
                      values={standaloneFilterOptions[key] || []}
                      numeric={isNumCol}
                      selected={standaloneFilter[key] || []}
                      language={language}
                      display={(value) =>
                        isNumCol
                          ? value === '—'
                            ? '—'
                            : Number(value).toLocaleString()
                          : value
                      }
                      onChange={(values) =>
                        setStandaloneFilter((current) => ({
                          ...current,
                          [key]: values,
                        }))
                      }
                    />
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {!filteredStandaloneRows.length && (
              <TableRow className="h-11 box-border">
                <TableCell
                  colSpan={standaloneColumns.length + 1}
                  className="po-empty-result h-11 box-border py-0 align-middle"
                >
                  {vi
                    ? `Chưa có dữ liệu PP nào trong mục ${secondaryButtonLabel}.`
                    : `No PP files imported in ${secondaryButtonLabel} yet.`}
                </TableCell>
              </TableRow>
            )}
            {filteredStandaloneRows.map((d) => {
              const isChecked = standaloneSelectedKeySet.has(d.key);
              const hasCartons = (standaloneCartonsMap.get(d.key) || []).some(
                (c) => Number(c.qty || 0) > 0
              );

              return (
                <TableRow
                  key={d.key}
                  className="selectable-po-row h-11 box-border"
                  data-selected={isChecked}
                  onClick={(e) => {
                    if (
                      (e.target as HTMLElement).closest(
                        'button,a,input,[role=checkbox]'
                      )
                    ) {
                      return;
                    }
                    toggleSelectStandaloneRow(d.key);
                  }}
                  onDoubleClick={() => {
                    if (hasCartons) {
                      handleOpenShowModal([d.key], 'secondary');
                    }
                  }}
                >
                  <TableCell className="h-11 box-border overflow-hidden py-0 align-middle">
                    <div className="flex items-center justify-center">
                      <Checkbox
                        aria-label={'Select ' + d.wsvPo}
                        checked={isChecked}
                        onCheckedChange={(c) =>
                          setStandaloneSelectedKeys((prev) =>
                            c
                              ? [...new Set([...prev, d.key])]
                              : prev.filter((k) => k !== d.key)
                          )
                        }
                      />
                    </div>
                  </TableCell>
                  <TableCell className="h-11 box-border truncate py-0 align-middle">
                    <span className="po-number">{d.wsvPo || '—'}</span>
                  </TableCell>
                  <TableCell className="h-11 box-border truncate py-0 align-middle">
                    {d.factoryPo || '—'}
                  </TableCell>
                  <TableCell className="h-11 box-border truncate py-0 align-middle">
                    {d.buyerItem || '—'}
                  </TableCell>
                  <TableCell
                    className="h-11 box-border truncate py-0 align-middle"
                    title={d.colorWay || ''}
                  >
                    {d.colorWay || '—'}
                  </TableCell>
                  <TableCell className="h-11 box-border overflow-hidden py-0 align-middle">
                    <CenteredLeftAlignedNumber value={d.totalCtns} minCh={4} />
                  </TableCell>
                  <TableCell className="h-11 box-border overflow-hidden py-0 align-middle">
                    <CenteredLeftAlignedNumber value={d.totalPairs} minCh={5} />
                  </TableCell>
                  <TableCell className="h-11 box-border truncate py-0 align-middle">
                    {d.checkStatus === 'CHECK' && (
                      <span
                        title={d.checkReason || undefined}
                        className="badge status-Cancelled inline-flex items-center leading-none"
                      >
                        CHECK
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="h-11 box-border truncate py-0 align-middle text-slate-600">
                    {d.ppSourceFile || '—'}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
          <tfoot className="sticky bottom-0 z-10 border-t-2 border-slate-300 bg-slate-100/95 font-bold text-[#14263D] backdrop-blur-[1px]">
            <TableRow className="h-11 box-border hover:bg-slate-100/95">
              <TableCell
                colSpan={5}
                className="h-11 box-border px-4 py-0 text-right align-middle text-xs tracking-wider uppercase tabular-nums"
              >
                {vi
                  ? `TỔNG (${filteredStandaloneRows.length.toLocaleString()} PO)`
                  : `TOTAL (${filteredStandaloneRows.length.toLocaleString()} POs)`}
              </TableCell>
              <TableCell className="h-11 box-border overflow-hidden py-0 align-middle">
                <CenteredLeftAlignedNumber
                  value={filteredStandaloneTotals.totalCtns}
                  minCh={4}
                  showZero
                />
              </TableCell>
              <TableCell className="h-11 box-border overflow-hidden py-0 align-middle">
                <CenteredLeftAlignedNumber
                  value={filteredStandaloneTotals.totalPairs}
                  minCh={5}
                  showZero
                />
              </TableCell>
              <TableCell
                colSpan={2}
                className="h-11 box-border py-0 align-middle"
              />
            </TableRow>
          </tfoot>
        </Table>
      </div>
    </section>
  );

  return (
    <>
      {/* Top Product Line Switcher: Equal dynamic width buttons matching label length */}
      <div className="mb-3 flex flex-wrap items-center">
        <div
          className={`inline-grid max-w-full items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-xs ${
            isAdmin ? 'grid-cols-[1fr_1fr_auto]' : 'grid-cols-[1fr_1fr]'
          }`}
        >
          <button
            type="button"
            className={
              activeProductLine === 'primary'
                ? 'primary !border-transparent !shadow-none w-full justify-center whitespace-nowrap'
                : '!border-transparent !bg-transparent !shadow-none w-full justify-center whitespace-nowrap text-slate-700 hover:!bg-slate-100'
            }
            onClick={() => handleSelectProductLine('primary')}
          >
            {primaryButtonLabel}
          </button>

          <button
            type="button"
            className={
              activeProductLine === 'secondary'
                ? 'primary !border-transparent !shadow-none w-full justify-center whitespace-nowrap'
                : '!border-transparent !bg-transparent !shadow-none w-full justify-center whitespace-nowrap text-slate-700 hover:!bg-slate-100'
            }
            onClick={() => handleSelectProductLine('secondary')}
          >
            {secondaryButtonLabel}
          </button>

          {isAdmin && (
            <button
              type="button"
              className="!border-transparent !bg-transparent !shadow-none !px-2.5 justify-center text-slate-600 hover:!bg-slate-100 hover:text-slate-900"
              onClick={handleOpenRenameModal}
              title={vi ? 'Đổi tên mục đang chọn' : 'Rename active section'}
              aria-label={vi ? 'Đổi tên mục đang chọn' : 'Rename active section'}
            >
              <Pencil size={14} className="shrink-0" />
            </button>
          )}
        </div>
      </div>

      {/* Active Product Line Content */}
      {activeProductLine === 'primary' ? (
        isAdmin ? (
          <Tabs
            value={activeTab}
            onValueChange={(v) => {
              setAlertModal(null);
              setActiveTab(v as 'main' | 'master' | 'pp');
            }}
          >
            <TabsList className="workspace-tabs">
              <TabsTrigger value="main" className="tabular-nums">
                {vi ? 'Packing List' : 'Packing List'} ({mainPackingRows.length})
              </TabsTrigger>
              <TabsTrigger value="master" className="tabular-nums">
                Master File ({stagingMasterRecords.length})
              </TabsTrigger>
              <TabsTrigger value="pp" className="tabular-nums">
                {vi ? 'Nhập PP' : 'Import PP'} ({ppSummaryRows.length})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="main">{renderMainPackingListPanel()}</TabsContent>
            <TabsContent value="master">{renderMasterFilePanel()}</TabsContent>
            <TabsContent value="pp">{renderImportPpPanel()}</TabsContent>
          </Tabs>
        ) : (
          renderMainPackingListPanel()
        )
      ) : (
        renderStandalonePackingListPanel()
      )}

      {/* Rename Section Modal (Matches WSV / CTC Edit Modal) */}
      {isAdmin && isRenameModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
          onClick={() => setIsRenameModalOpen(false)}
        >
          <div
            className="w-[92vw] max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
              <span className="text-sm font-bold text-slate-900">Save</span>
              <button
                type="button"
                className="!border-transparent !bg-transparent !shadow-none !p-1.5 shrink-0 text-slate-400 hover:text-slate-700"
                onClick={() => setIsRenameModalOpen(false)}
                aria-label="Close"
              >
                <X size={15} className="shrink-0" />
              </button>
            </div>

            <div className="space-y-3 px-5 py-4">
              <input
                type="text"
                className="w-full"
                value={draftLabelText}
                autoFocus
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setDraftLabelText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleSaveButtonRename();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setIsRenameModalOpen(false);
                  }
                }}
                placeholder={
                  activeProductLine === 'primary'
                    ? DEFAULT_PRIMARY_LABEL
                    : DEFAULT_SECONDARY_LABEL
                }
              />

              <button
                type="button"
                className="primary w-full justify-center"
                onClick={handleSaveButtonRename}
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Changed POs Modal on Master Import */}
      {pendingMasterImport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px]"
          onClick={() => setPendingMasterImport(null)}
        >
          <div
            className="flex max-h-[85vh] w-[94vw] max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 bg-amber-50/70 px-5 py-3.5">
              <div className="flex items-center gap-2.5 text-sm font-bold text-slate-900">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                  <RefreshCw size={15} />
                </span>
                <span>
                  {vi
                    ? `Phát hiện ${pendingMasterImport.changedItems.length} PO thay đổi thông tin`
                    : `${pendingMasterImport.changedItems.length} PO(s) Have Updated Information`}
                </span>
              </div>
              <button
                type="button"
                className="shrink-0"
                style={{ padding: '6px' }}
                onClick={() => setPendingMasterImport(null)}
                aria-label="Close"
              >
                <X size={15} className="shrink-0" />
              </button>
            </div>

            <div className="space-y-3 overflow-y-auto px-5 py-4 text-xs">
              <p className="text-[13px] leading-relaxed text-slate-700">
                {vi
                  ? 'Các PO dưới đây có thông tin khác với dữ liệu đang lưu trên web (các PO giống hệt sẽ tự động giữ nguyên). Bạn muốn cập nhật theo file mới không?'
                  : 'The following POs differ from existing data on the web (identical POs remain unchanged). Would you like to update them?'}
              </p>

              <div className="space-y-2.5">
                {pendingMasterImport.changedItems.map((item) => (
                  <div
                    key={item.key}
                    className="rounded-xl border border-slate-200 bg-slate-50/80 p-3"
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-bold text-[#14263D] tabular-nums">
                        <span>{item.wsvPo}</span>
                        {item.factoryPo && (
                          <>
                            <span className="text-slate-400">·</span>
                            <span className="text-slate-700">
                              {item.factoryPo}
                            </span>
                          </>
                        )}
                      </div>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          item.locationType === 'main'
                            ? 'bg-sky-100 text-sky-800'
                            : item.locationType === 'secondary'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {item.location}
                      </span>
                    </div>

                    <div className="space-y-1">
                      {item.diffs.map((d) => (
                        <div
                          key={d.field}
                          className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 tabular-nums"
                        >
                          <span className="font-bold text-slate-600">
                            {d.field}:
                          </span>
                          <span className="rounded bg-red-50 px-1.5 py-0.5 font-medium text-red-700 line-through">
                            {d.oldVal}
                          </span>
                          <ArrowRight
                            size={12}
                            className="shrink-0 text-slate-400"
                          />
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-bold text-emerald-700">
                            {d.newVal}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
              <button
                type="button"
                onClick={() => setPendingMasterImport(null)}
              >
                {vi ? 'Hủy' : 'Cancel'}
              </button>

              {pendingMasterImport.newOnlyRecords.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleConfirmPendingMasterImport('new_only')}
                >
                  {vi
                    ? `Chỉ thêm ${pendingMasterImport.newOnlyRecords.length} PO mới`
                    : `Import ${pendingMasterImport.newOnlyRecords.length} New Only`}
                </button>
              )}

              <button
                type="button"
                className="primary"
                onClick={() => handleConfirmPendingMasterImport('update_all')}
              >
                {vi
                  ? `Cập nhật (${pendingMasterImport.changedItems.length} PO đổi)`
                  : `Update All (${pendingMasterImport.changedItems.length} Changed)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Clear All Modal */}
      {confirmClearTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
          onClick={() => setConfirmClearTarget(null)}
        >
          <div
            className="w-[92vw] max-w-sm overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-red-50 text-red-600">
                  <AlertTriangle size={15} />
                </span>
                <span>
                  {vi ? 'Xác nhận xóa toàn bộ' : 'Confirm Clear All'}
                </span>
              </div>
              <button
                type="button"
                className="shrink-0"
                style={{ padding: '6px' }}
                onClick={() => setConfirmClearTarget(null)}
                aria-label="Close"
              >
                <X size={15} className="shrink-0" />
              </button>
            </div>

            <div className="px-5 py-4 text-[13px] leading-relaxed text-slate-700">
              {confirmClearTarget === 'main'
                ? vi
                  ? `Bạn có chắc muốn xóa toàn bộ ${mainPackingRows.length} PO khỏi Packing List không?`
                  : `Are you sure you want to clear all ${mainPackingRows.length} POs from Packing List?`
                : confirmClearTarget === 'master'
                ? vi
                  ? `Bạn có chắc muốn xóa toàn bộ ${stagingMasterRecords.length} PO khỏi Master File không?`
                  : `Are you sure you want to clear all ${stagingMasterRecords.length} POs from Master File?`
                : vi
                ? `Bạn có chắc muốn xóa toàn bộ ${standalonePackingRows.length} PO khỏi mục ${secondaryButtonLabel} không?`
                : `Are you sure you want to clear all ${standalonePackingRows.length} POs from ${secondaryButtonLabel}?`}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-2.5">
              <button
                type="button"
                onClick={() => setConfirmClearTarget(null)}
              >
                {vi ? 'Hủy' : 'Cancel'}
              </button>
              <button
                type="button"
                className="danger"
                onClick={handleConfirmClearAll}
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Compact Alert / Error Modal */}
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
                <X size={15} className="shrink-0" />
              </button>
            </div>

            <div className="space-y-3 px-5 py-4 text-xs">
              <p className="text-[13px] font-medium leading-relaxed text-slate-800">
                {alertModal.message}
              </p>

              {alertModal.items && alertModal.items.length > 0 && (
                <div className="max-h-32 overflow-y-auto rounded-lg border border-red-100 bg-red-50/60 p-2">
                  <div className="flex flex-wrap gap-1.5 tabular-nums">
                    {alertModal.items.map((item) => (
                      <span
                        key={item}
                        className="rounded border border-red-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-red-700"
                      >
                        {item}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {alertModal.hint && (
                <p className="text-xs text-slate-500">{alertModal.hint}</p>
              )}
            </div>

            <div className="flex items-center justify-end border-t border-slate-100 bg-slate-50 px-5 py-2.5">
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

      {/* Show Carton Detail Modal */}
      {isShowModalOpen && activeModalRow && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-5 backdrop-blur-[1px]"
          onClick={() => setIsShowModalOpen(false)}
        >
          <div
            className="flex h-[90vh] max-h-[92vh] w-[96vw] max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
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
                    onClick={() =>
                      handleExportPackingList([activeModalRow], modalSourceLine)
                    }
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
                    <X size={16} className="shrink-0" />
                  </button>
                </div>
              </div>
            </div>

            {/* Compact Uniform PO Switcher */}
            {modalPoKeys.length > 1 && (
              <div className="border-b border-slate-200 bg-slate-50/90 px-6 py-2.5">
                <div className="mb-2 flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-600 tabular-nums">
                    {vi ? 'Danh sách PO đã chọn' : 'Selected POs'}:{' '}
                    <b className="text-[#14263D]">
                      {activeModalIndex + 1} / {modalPoKeys.length}
                    </b>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      className="inline-flex h-7 items-center gap-1 px-2.5 text-xs"
                      disabled={activeModalIndex <= 0}
                      onClick={() =>
                        setActiveModalKey(modalPoKeys[activeModalIndex - 1])
                      }
                    >
                      <ChevronLeft size={14} />
                      <span>{vi ? 'Trước' : 'Prev'}</span>
                    </button>
                    <button
                      type="button"
                      className="inline-flex h-7 items-center gap-1 px-2.5 text-xs"
                      disabled={activeModalIndex >= modalPoKeys.length - 1}
                      onClick={() =>
                        setActiveModalKey(modalPoKeys[activeModalIndex + 1])
                      }
                    >
                      <span>{vi ? 'Sau' : 'Next'}</span>
                      <ChevronRight size={14} />
                    </button>
                  </div>
                </div>

                <div className="max-h-[116px] overflow-y-auto pr-1">
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                    {modalPoKeys.map((k) => {
                      const po = modalSourceRows.find((r) => r.key === k);
                      if (!po) return null;
                      const active = k === activeModalKey;
                      return (
                        <button
                          key={k}
                          type="button"
                          data-modal-po-key={k}
                          title={`${po.wsvPo} (${po.factoryPo})`}
                          onClick={() => setActiveModalKey(k)}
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

            {/* Metadata & Summary */}
            <div className="space-y-2.5 border-b border-slate-200 bg-white px-6 py-3 text-xs">
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                <div className="rounded-lg bg-slate-100 px-3 py-1.5">
                  <div className="text-[10px] font-bold text-slate-500">
                    CUSTOMER PO
                  </div>
                  <div className="font-bold text-slate-900">
                    {activeModalRow.factoryPo || '—'}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-100 px-3 py-1.5">
                  <div className="text-[10px] font-bold text-slate-500">
                    FACTORY PO
                  </div>
                  <div className="font-bold text-slate-900">
                    {activeModalRow.wsvPo || '—'}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-100 px-3 py-1.5">
                  <div className="text-[10px] font-bold text-slate-500">
                    COLOR
                  </div>
                  <div className="font-bold text-slate-900">
                    {activeModalRow.colorWay || '—'}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-100 px-3 py-1.5">
                  <div className="text-[10px] font-bold text-slate-500">
                    BUYER ITEM
                  </div>
                  <div className="font-bold text-slate-900">
                    {activeModalRow.buyerItem || '—'}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-100 px-3 py-1.5">
                  <div className="text-[10px] font-bold text-slate-500">
                    COUNTRY
                  </div>
                  <div className="font-bold text-slate-900">
                    {activeModalRow.country || '—'}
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
                  PP Source: <b>{activeModalRow.ppSourceFile || '—'}</b>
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

            {/* Carton Breakdown Table */}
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
    </>
  );
}