// Wayback uses Esri's official Apache-2.0 library; imagery retains Esri's terms.
export const currentImageryURL = (z, row, col) =>
  `https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${row}/${col}`;

export function historicalTileURL(item, z, row, col) {
  const url = new URL(item.itemURL.replace('{level}', z).replace('{row}', row).replace('{col}', col));
  if (url.protocol !== 'https:' || !/^wayback(?:-[ab])?\.maptiles\.arcgis\.com$/.test(url.hostname)) {
    throw new Error('La dirección de la imagen histórica no corresponde a Esri Wayback.');
  }
  return url.href;
}

export function viewTile({longitude, latitude, zoom}) {
  const size = 2 ** zoom;
  const y = (1 - Math.asinh(Math.tan(Math.max(-85.05, Math.min(85.05, latitude)) * Math.PI / 180)) / Math.PI) / 2;
  return `${zoom}/${Math.floor(y * size)}/${Math.floor((longitude + 180) / 360 * size)}`;
}

export function captureDate(timestamp) {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return 'No informada';
  return new Intl.DateTimeFormat('es-PE', {day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC'}).format(timestamp);
}

export function officialWaybackURL({longitude, latitude, zoom}, item) {
  const hash = new URLSearchParams({mapCenter: `${longitude.toFixed(6)},${latitude.toFixed(6)},${zoom}`, mode: 'explore'});
  if (item) hash.set('active', item.releaseNum);
  return `https://livingatlas.arcgis.com/wayback/#${hash}`;
}

export function createWaybackClient() {
  let library, catalog;
  const changes = new Map();
  const metadata = new Map();
  const core = () => library ??= import('./vendor/wayback-core/dist/index.js');
  return {
    async catalog() {
      if (catalog) return catalog;
      const esri = await core();
      const request = esri.getWaybackItems();
      let timeout;
      try {
        const items = await Promise.race([request, new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error('El catálogo de Wayback tardó demasiado en responder.')), 15000);
        })]);
        catalog = items.filter(item => Number.isInteger(item.releaseNum) && /^\d{4}-\d{2}-\d{2}$/.test(item.releaseDateLabel))
          .sort((a, b) => b.releaseDateLabel.localeCompare(a.releaseDateLabel));
        if (!catalog.length) throw new Error('El catálogo de Wayback no contiene fechas disponibles.');
        return catalog;
      } finally { clearTimeout(timeout); }
    },
    async changes(view, signal) {
      const key = viewTile(view);
      if (changes.has(key)) return changes.get(key);
      const esri = await core();
      const result = await esri.getWaybackItemsWithLocalChanges(view, view.zoom, {signal});
      signal?.throwIfAborted();
      changes.set(key, result);
      if (changes.size > 40) changes.delete(changes.keys().next().value);
      return result;
    },
    async metadata(view, item, signal) {
      const key = `${item.releaseNum}/${view.zoom}/${view.longitude.toFixed(5)}/${view.latitude.toFixed(5)}`;
      if (metadata.has(key)) return metadata.get(key);
      const esri = await core();
      const result = await esri.getMetadata(view, view.zoom, item.releaseNum, {signal});
      signal?.throwIfAborted();
      metadata.set(key, result);
      if (metadata.size > 120) metadata.delete(metadata.keys().next().value);
      return result;
    },
  };
}
