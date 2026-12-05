export const STANDARD_SIZES: string[] = [
  '3', '3.5', '4', '4.5', '5', '5.5', '6', '6.5', '7', '7.5',
  '8', '8.5', '9', '9.5', '10', '10.5', '11', '11.5', '12', '12.5', '13.5', '14',
];

export interface PPCartonRow {
  cartonNo: number;
  size: string;
  qty: number;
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
  firstCarton: number;
  lastCarton: number;
  sourceFile: string;
}

export interface MasterPORecord {
  wsvPo: string;
  factoryPo: string;
  buyerItem: string;
  colorWay: string;
  model: string;
  etd: string;
  totalPairs: number;
  totalCtns: number;
  sourceFile: string;
}

export interface PPWorkspaceState {
  databaseRows: PPDatabaseRow[];
  cartonRowsByPo: Record<string, PPCartonRow[]>;
  masterRecords?: MasterPORecord[];
  selectedWsvPo?: string;
  selectedFactoryPo?: string;
  updatedAt?: string;
}

export const EMPTY_PP_WORKSPACE: PPWorkspaceState = {
  databaseRows: [],
  cartonRowsByPo: {},
  masterRecords: [],
  selectedWsvPo: '',
  selectedFactoryPo: '',
};