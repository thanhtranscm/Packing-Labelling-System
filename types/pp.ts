export interface PPCartonRow {
  id: string;
  wsvPo: string;
  factoryPo: string;
  buyerItem: string;
  colorWay: string;
  style: string;
  gender: string;
  orderType: string;
  cartonNo: number;
  size: string;
  qtyPairs: number;
  sourceFile: string;
}

export interface PPDatabaseRow {
  id: string;
  wsvPo: string;
  factoryPo: string;
  buyerItem: string;
  colorWay: string;
  style: string;
  gender: string;
  orderType: string;
  totalCartons: number;
  totalPairs: number;
  sizeBreakdown: Record<string, number>;
  sourceFile: string;
  importedAt: string;
}

export interface PPWorkspaceState {
  databaseRows: PPDatabaseRow[];
  cartonRows: PPCartonRow[];
  selectedWsvPo: string;
  selectedFactoryPo: string;
}

export const STANDARD_SIZES: string[] = [
  '3', '3.5', '4', '4.5', '5', '5.5', '6', '6.5',
  '7', '7.5', '8', '8.5', '9', '9.5', '10', '10.5',
  '11', '11.5', '12', '12.5', '13', '13.5', '14', '15',
];

export const EMPTY_PP_WORKSPACE: PPWorkspaceState = {
  databaseRows: [],
  cartonRows: [],
  selectedWsvPo: '',
  selectedFactoryPo: '',
};