const project = ([lon, lat]) => [(lon + 180) / 360, (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2];
const ns = 'http://www.w3.org/2000/svg';
const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

export function referencePath(geometry) {
  const lines = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates;
  return lines.filter(line => line.length > 1).map(line => 'M' + line.map(point => project(point).join(',')).join(' L')).join(' ');
}

export function createReferenceControls({onChange, onFit}) {
  const svg = document.getElementById('reference-vectors');
  const controls = document.getElementById('reference-controls');
  const status = document.getElementById('reference-status');
  const names = document.getElementById('reference-names');
  const retry = document.getElementById('reference-retry');
  const fit = document.getElementById('reference-fit');
  const layers = new Map();
  let manifest, signature = '', lastView;
  const node = (tag, attrs, parent) => {
    const element = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
    parent?.append(element);
    return element;
  };
  const paths = node('g', {class: 'reference-paths'}, svg);
  const labels = node('g', {class: 'reference-labels'}, svg);
  const updateStatus = () => {
    const failed = [...layers.values()].filter(layer => layer.visible && layer.error);
    const loading = [...layers.values()].some(layer => layer.loading);
    status.textContent = failed.length ? 'No se pudo cargar: ' + failed.map(layer => layer.nombre).join(', ') + '. Pulsa Reintentar.'
      : loading ? 'Cargando cartografía de referencia…' : 'Ámbito recortado a la AAA Cañete–Fortaleza. Nombres según la escala.';
    retry.hidden = !failed.length;
  };
  async function load(layer) {
    if (layer.data || layer.loading) return;
    layer.loading = true;
    layer.error = false;
    updateStatus();
    try {
      const response = await fetch(layer.archivo + (layer.sha256 ? '?v=' + layer.sha256.slice(0, 12) : ''), {signal: AbortSignal.timeout(30000)});
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const data = await response.json();
      if (data.type !== 'FeatureCollection' || data.features.length !== layer.elementos) throw new Error('Cartografía incompleta');
      layer.data = data.features.map(feature => ({...feature,
        paths: Object.fromEntries(Object.entries(feature.bordes).map(([lod, geometry]) => [lod, referencePath(geometry)])),
        anchor: project(feature.properties.etiqueta)}));
      signature = '';
    } catch (error) {
      layer.error = true;
      console.warn('Referencia ' + layer.id + ': ' + error.message);
    } finally {
      layer.loading = false;
      updateStatus();
      onChange();
    }
  }
  function render(view, zoom) {
    lastView = {view, zoom};
    const {size, left, top, width, height} = view;
    const lod = zoom < 11 ? 'general' : 'detalle';
    const order = ['distritos', 'provincias', 'departamentos', 'cuencas', 'ala', 'aaa'];
    const visible = order.map(id => layers.get(id)).filter(layer => layer?.visible && layer.data);
    const nextSignature = lod + ':' + visible.map(layer => layer.id).join(',');
    if (nextSignature !== signature) {
      paths.replaceChildren();
      for (const layer of visible) {
        const group = node('g', {'data-reference': layer.id, class: 'reference-layer reference-' + layer.id}, paths);
        group.style.color = layer.color;
        for (const feature of layer.data) {
          if (!feature.paths[lod]) continue;
          const attrs = {d: feature.paths[lod], 'vector-effect': 'non-scaling-stroke', fill: 'none'};
          node('path', {...attrs, class: 'reference-halo'}, group);
          node('path', {...attrs, class: 'reference-border', 'data-code': feature.properties.codigo}, group);
        }
      }
      signature = nextSignature;
    }
    paths.setAttribute('transform', `matrix(${size} 0 0 ${size} ${-left} ${-top})`);
    labels.replaceChildren();
    if (!names.checked) return;
    const occupied = [{left: 0, top: 0, right: Math.min(330, width - 50), bottom: 90}];
    // Label priority goes from the broadest jurisdiction to the smallest unit.
    for (const layer of [...visible].reverse()) {
      if (zoom < layer.zoom_nombres) continue;
      for (const feature of [...layer.data].sort((a, b) => b.properties.area_visible_km2 - a.properties.area_visible_km2)) {
        const [x, y] = feature.anchor.map((value, i) => value * size - (i ? top : left));
        if (x < 25 || x > width - 25 || y < 30 || y > height - 30) continue;
        const areaPixels = feature.properties.area_visible_km2 * 1e6 / (40075016.68557849 / size) ** 2;
        if (areaPixels < 7000) continue;
        const text = node('text', {x, y, 'text-anchor': 'middle', class: 'reference-label', 'data-reference-label': layer.id}, labels);
        text.textContent = layer.id === 'aaa' ? 'AAA Cañete–Fortaleza' : layer.id === 'ala' ? 'ALA ' + feature.properties.nombre : feature.properties.nombre;
        const box = text.getBBox();
        const rect = {left: box.x - 5, right: box.x + box.width + 5, top: box.y - 4, bottom: box.y + box.height + 4};
        if (rect.left < 4 || rect.right > width - 4 || occupied.some(other => overlaps(other, rect))) text.remove();
        else occupied.push(rect);
      }
    }
  }
  async function init() {
    try {
      const response = await fetch('referencias.json', {cache: 'no-cache', signal: AbortSignal.timeout(15000)});
      if (!response.ok) throw new Error('HTTP ' + response.status);
      manifest = await response.json();
      controls.replaceChildren();
      layers.clear();
      for (const entry of manifest.capas) {
        const layer = {...entry, visible: entry.activa};
        layers.set(layer.id, layer);
        const label = document.createElement('label');
        label.className = 'reference-row';
        const content = document.createElement('span');
        const swatch = document.createElement('i');
        swatch.className = 'reference-swatch';
        swatch.style.backgroundColor = layer.color;
        const text = document.createElement('span');
        text.textContent = `${layer.nombre} (${layer.elementos})`;
        content.append(swatch, text);
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.id = 'reference-' + layer.id;
        checkbox.checked = layer.visible;
        checkbox.onchange = () => {
          layer.visible = checkbox.checked;
          if (layer.visible) load(layer);
          updateStatus();
          onChange();
        };
        label.append(content, checkbox);
        controls.append(label);
        if (layer.visible) load(layer);
      }
      names.disabled = false;
      fit.disabled = false;
      updateStatus();
      onChange();
    } catch (error) {
      status.textContent = 'No se pudo cargar el catálogo de referencias. Pulsa Reintentar.';
      retry.hidden = false;
      console.warn(error);
    }
  }
  names.onchange = () => { if (lastView) render(lastView.view, lastView.zoom); };
  fit.onclick = () => { if (manifest) onFit(manifest.bbox); };
  retry.onclick = () => {
    if (!manifest) init();
    else for (const layer of layers.values()) if (layer.visible && layer.error) load(layer);
  };
  init();
  return {draw: render};
}
