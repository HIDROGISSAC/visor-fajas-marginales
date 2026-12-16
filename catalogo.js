export const hasHydraulics = study => Boolean(study?.escenarios?.some(plan => Object.values(plan.capas || {}).some(Boolean)));

export function searchText(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es').replace(/\s+/g, ' ').trim();
}

export function filterCatalog(catalog, {basin = '', query = '', mode = ''} = {}) {
  const terms = searchText(query).split(' ').filter(Boolean);
  return catalog.filter(study => (!basin || study.cuenca === basin) &&
    (!mode || (mode === 'model' ? hasHydraulics(study) : !hasHydraulics(study))) &&
    terms.every(term => searchText([study.nombre, study.resolucion, study.ubicacion, study.cuenca, study.ala].join(' ')).includes(term)));
}

export function indexFeatures(collection) {
  const index = new Map();
  for (const feature of collection?.features || []) {
    const id = feature.properties?.FM_ID;
    if (!index.has(id)) index.set(id, []);
    index.get(id).push(feature);
  }
  return index;
}

export function clusterMarkers(markers, cellSize = 24) {
  const groups = new Map();
  for (const marker of markers) {
    const key = `${Math.floor(marker.x / cellSize)}:${Math.floor(marker.y / cellSize)}`;
    if (!groups.has(key)) groups.set(key, {x: 0, y: 0, markers: []});
    const group = groups.get(key);
    group.x += marker.x; group.y += marker.y; group.markers.push(marker);
  }
  return [...groups.values()].map(group => ({...group, x: group.x / group.markers.length, y: group.y / group.markers.length}));
}
