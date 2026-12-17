export interface MasterPORecord {
  wsvPo: string;
  factoryPo: string;
  buyerItem: string;
  colorWay: string;
  totalCtns: number;
  totalPairs: number;
  packingPlanNo?: string;
  country?: string;
  sourceFile: string;
}

export interface PPDatabaseRow {
  id: string;
  wsvPo: string;
  factoryPo: string;
  buyerItem: string;
  colorWay: string;
  totalCtns: number;
  totalPairs: number;
  emptyCount: number;
  sequenceValid: boolean;
  sizeQty: Record<string, number>;
  sourceFile: string;
  importedAt: string;
  masterCtns?: number;
  masterPairs?: number;
  masterBuyerItem?: string;
  masterColorWay?: string;
}

export interface PPCartonRow {
  wsvPo: string;
  factoryPo: string;
  cartonNo: number;
  size: string;
  qty: number;
  isMix: boolean;
  capacity?: number;
}

export interface PPWorkspaceState {
  masterRecords: MasterPORecord[];
  activeMasterRecords?: MasterPORecord[];
  databaseRows: PPDatabaseRow[];
  cartonRowsByPo: Record<string, PPCartonRow[]>;
  standaloneDatabaseRows?: PPDatabaseRow[];
  standaloneCartonRowsByPo?: Record<string, PPCartonRow[]>;
  primaryProductLabel?: string;
  secondaryProductLabel?: string;
  selectedWsvPo: string;
  selectedFactoryPo: string;
  updatedAt: string;
}

export const STANDARD_SIZES: string[] = [
  '1',
  '1.5',
  '2',
  '2.5',
  '3',
  '3.5',
  '4',
  '4.5',
  '5',
  '5.5',
  '6',
  '6.5',
  '7',
  '7.5',
  '8',
  '8.5',
  '9',
  '9.5',
  '10',
  '10.5',
  '11',
  '11.5',
  '12',
  '12.5',
  '13',
  '13.5',
  '14',
  '14.5',
  '15',
];

export const EMPTY_PP_WORKSPACE: PPWorkspaceState = {
  masterRecords: [],
  activeMasterRecords: [],
  databaseRows: [],
  cartonRowsByPo: {},
  standaloneDatabaseRows: [],
  standaloneCartonRowsByPo: {},
  primaryProductLabel: 'LightSpray Cloudmonster 3 Hyper',
  secondaryProductLabel: 'Tango',
  selectedWsvPo: '',
  selectedFactoryPo: '',
  updatedAt: '',
};