export function mergePPWorkspace(
  current: PPWorkspaceState,
  incoming: Partial<PPWorkspaceState>
): PPWorkspaceState {
  const masterMap = new Map<string, MasterPORecord>();
  for (const m of current.masterRecords || []) {
    masterMap.set(normPoKey(m.wsvPo, m.factoryPo), m);
  }
  for (const m of incoming.masterRecords || []) {
    const key = normPoKey(m.wsvPo, m.factoryPo);
    const prev = masterMap.get(key);
    masterMap.set(key, {
      ...m,
      buyerItem: m.buyerItem || prev?.buyerItem || '',
      colorWay: m.colorWay || prev?.colorWay || '',
      totalCtns:
        Number(m.totalCtns || 0) > 0
          ? Number(m.totalCtns)
          : Number(prev?.totalCtns || 0),
      totalPairs:
        Number(m.totalPairs || 0) > 0
          ? Number(m.totalPairs)
          : Number(prev?.totalPairs || 0),
      packingPlanNo: m.packingPlanNo || prev?.packingPlanNo || '',
    });
  }

  const activeMasterMap = new Map<string, MasterPORecord>();
  for (const m of current.activeMasterRecords || []) {
    activeMasterMap.set(normPoKey(m.wsvPo, m.factoryPo), m);
  }
  for (const m of incoming.activeMasterRecords || []) {
    const key = normPoKey(m.wsvPo, m.factoryPo);
    const prev = activeMasterMap.get(key);
    activeMasterMap.set(key, {
      ...m,
      buyerItem: m.buyerItem || prev?.buyerItem || '',
      colorWay: m.colorWay || prev?.colorWay || '',
      totalCtns:
        Number(m.totalCtns || 0) > 0
          ? Number(m.totalCtns)
          : Number(prev?.totalCtns || 0),
      totalPairs:
        Number(m.totalPairs || 0) > 0
          ? Number(m.totalPairs)
          : Number(prev?.totalPairs || 0),
      packingPlanNo: m.packingPlanNo || prev?.packingPlanNo || '',
    });
  }

  const dbMap = new Map<string, PPDatabaseRow>();
  for (const d of current.databaseRows || []) {
    dbMap.set(normPoKey(d.wsvPo, d.factoryPo), d);
  }
  for (const d of incoming.databaseRows || []) {
    dbMap.set(normPoKey(d.wsvPo, d.factoryPo), d);
  }

  const nextCartons: Record<string, PPCartonRow[]> = {
    ...(current.cartonRowsByPo || {}),
  };
  for (const [rawKey, rows] of Object.entries(incoming.cartonRowsByPo || {})) {
    const [w = '', f = ''] = rawKey.split('__');
    const cleanKey = normPoKey(w, f);
    nextCartons[cleanKey] = mergeCartonListsSafely(
      nextCartons[cleanKey] || [],
      rows || []
    );
  }

  return {
    masterRecords: Array.from(masterMap.values()),
    activeMasterRecords: Array.from(activeMasterMap.values()),
    databaseRows: Array.from(dbMap.values()),
    cartonRowsByPo: nextCartons,
    selectedWsvPo: incoming.selectedWsvPo ?? current.selectedWsvPo ?? '',
    selectedFactoryPo:
      incoming.selectedFactoryPo ?? current.selectedFactoryPo ?? '',
    updatedAt: new Date().toISOString(),
  };
}