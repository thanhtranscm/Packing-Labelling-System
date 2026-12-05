export interface MasterPORecord {
  wsvPo: string;
  factoryPo: string;
  buyerItem: string;
  colorWay: string;
  model?: string;
  etd?: string;
  reroute?: string;
  totalPairs: number;
  totalCtns: number;
  sourceFile?: string;
}

export interface PPDatabaseRow {
  id: string;
  wsvPo: string;
  factoryPo: string;
  buyerItem: string;
  colorWay: string;
  sizeQty: Record<string, number>;
  totalPairs: number;
  totalCtns: number;
  emptyCount: number;
  sequenceValid: boolean;
  firstCarton: number;
  lastCarton: number;
  sourceFile: string;
}

export interface PPCartonRow {
  cartonNo: number;
  size: string;
  qty: number;
}

export interface PPWorkspaceState {
  masterRecords: MasterPORecord[];
  databaseRows: PPDatabaseRow[];
  cartonRowsByPo: Record<string, PPCartonRow[]>;
  selectedWsvPo?: string;
  selectedFactoryPo?: string;
  updatedAt?: string;
}

export const STANDARD_SIZES: string[] = [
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
];

export const EMPTY_PP_WORKSPACE: PPWorkspaceState = {
  masterRecords: [],
  databaseRows: [],
  cartonRowsByPo: {},
  selectedWsvPo: '',
  selectedFactoryPo: '',
  updatedAt: '',
};