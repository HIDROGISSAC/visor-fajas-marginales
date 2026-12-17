import * as web from './web-backend.js?v=1447cbbcab8c';
import {hydrographContent} from './hidrograma.js?v=7';
import {hasHydraulics, filterCatalog, indexFeatures, clusterMarkers} from './catalogo.js?v=1';
import {createImageryControls} from './imagenes.js?v=1b5622d9b00d';
import {resolutionEntries, renderResolutionLinks} from './documentos.js?v=7668a53a7515';
import {createReferenceControls} from './referencias.js?v=ee90f29f461c';

const $ = (id) => document.getElementById(id);
const map = $('map');
const mapLayers = $('map-layers');
const svg = $('vectors');
const selector = $('study');
const scenarios = $('scenario');
const subbasinToggle = $('subbasins');
const displayMode = $('display-mode');
const variables = {
  depth: { label: 'Tirante máximo', unit: 'm', colors: ['#bcf0ed','#4cc2d8','#2693d3','#1f5cb1','#2b2e83'], stops: ['0', '0,25', '0,50', '1', '1,50+'] },
  velocity: { label: 'Velocidad máxima', unit: 'm/s', colors: ['#fce4a6','#fab458','#f0833a','#d03f37','#7b1c47'], stops: ['0', '0,50', '1', '2', '4+'] },
};
const number = new Intl.NumberFormat('es-PE', {maximumFractionDigits: 2});
const pointNumber = new Intl.NumberFormat('es-PE', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const coordinates = new Intl.NumberFormat('es-PE', {maximumFractionDigits: 6, useGrouping: false});
const worldMeters = 40075016.68557849;
const tileSize = 256;
const project = ([lon, lat]) => [(lon + 180) / 360, (1 - Math.asinh(Math.tan(Math.max(-85.05, Math.min(85.05, lat)) * Math.PI / 180)) / Math.PI) / 2];
const unproject = ([x, y]) => [x * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI];
let studies = [], focus, center = [0, 0], zoom = 14;
let availability = new Map(), variable = null, drag, viewChange = 0, selection = 0, query = 0;
let rasterView, rasterDelay;
let samplePoint, hydroPath, hydroRevision = 0;
let timeline = [], frameIndex = 0, playback = null, scrubTimer, maximumVariable;
const tileCache = new Map();
const studyScenarios = new Map();
const vectorFiles = new Map();
const importedLayers = [];
let resolutionRegistry = {};
const importColors = ['#ff91e8', '#ffad67', '#c5abff', '#a5edff'];
let nextImportColor = 0;
const imagery = createImageryControls({getView: () => {
  const [longitude, latitude] = unproject(center);
  return {longitude, latitude, zoom};
}, onChange: ({retry = false} = {}) => {
  if (retry) for (const [key, image] of tileCache) {
    if (image.hidden) { image.remove(); tileCache.delete(key); }
  }
  draw(false);
}});
const references = createReferenceControls({onChange: () => draw(false), onFit: ([west, south, east, north]) => {
  loadStudy('', false);
  const [xmin, ymax] = project([west, south]);
  const [xmax, ymin] = project([east, north]);
  fitBounds([[xmin, ymin, xmax, ymax]]);
}});

async function json(path, params) {
  if (path.startsWith('/api/')) return web.json(path, params);
  const response = await fetch(params ? `${path}?${new URLSearchParams(params)}` : path, {
    cache: 'no-store',
    signal: AbortSignal.timeout(30000),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Error al cargar los datos.');
  return data;
}

function field(tag, text, css) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (css) node.className = css;
  return node;
}

function graphic(tag, attrs, parent = svg) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  parent.append(node);
  return node;
}

function params(target, plan = scenarioFor(target)) { return {study: target.study.id, scenario: plan?.id || ''}; }
function scenarioFor(target) {
  if (!target) return;
  const plans = target.study.escenarios || [];
  return plans.find(entry => entry.id === studyScenarios.get(target.study.id)) ?? plans[0];
}

function activeFrame() {
  return displayMode?.value === 'time' ? timeline[frameIndex] : null;
}

function viewport() {
  const width = map.clientWidth;
  const height = map.clientHeight;
  const size = tileSize * 2 ** zoom;
  return {width, height, size, left: center[0] * size - width / 2, top: center[1] * size - height / 2};
}

function polygonRings({type, coordinates}) {
  return type === 'Polygon' ? coordinates : coordinates.flat();
}

function* positions({type, coordinates, geometries}) {
  switch (type) {
    case 'Point': yield coordinates; break;
    case 'MultiPoint':
    case 'LineString': yield* coordinates; break;
    case 'MultiLineString':
    case 'Polygon':
      for (const part of coordinates) yield* part;
      break;
    case 'MultiPolygon':
      for (const ring of coordinates.flat()) yield* ring;
      break;
    case 'GeometryCollection':
      for (const geometry of geometries) yield* positions(geometry);
      break;
  }
}

function fit(includeSubbasins = true) {
  const span = (b) => b ? Math.max(b[2] - b[0], b[3] - b[1]) : 0;
  fitBounds((focus ? [focus] : studies).map(layer => {
    const wideBasin = !focus && span(layer.bounds) > 4 * span(layer.tramo);
    return includeSubbasins && !wideBasin ? layer.bounds : layer.tramo;
  }));
}

function boundsOf(features) {
  let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
  for (const {geometry} of features) {
    for (const position of positions(geometry)) {
      const [x, y] = project(position);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      xmin = Math.min(xmin, x); xmax = Math.max(xmax, x);
      ymin = Math.min(ymin, y); ymax = Math.max(ymax, y);
    }
  }
  return Number.isFinite(xmin) ? [xmin, ymin, xmax, ymax] : null;
}

function basinLabelPosition(features) {
  let largest = 0, position;
  for (const {geometry} of features) {
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    for (const [outer] of polygons) {
      const [x0, y0] = project(outer[0]);
      const ring = outer.map(project);
      let area = 0, cx = 0, cy = 0;
      for (let i = 1; i < ring.length; i++) {
        const [ax, ay] = [ring[i - 1][0] - x0, ring[i - 1][1] - y0];
        const [bx, by] = [ring[i][0] - x0, ring[i][1] - y0];
        const cross = ax * by - bx * ay;
        area += cross;
        cx += (ax + bx) * cross;
        cy += (ay + by) * cross;
      }
      if (Math.abs(area) > largest) {
        largest = Math.abs(area);
        position = unproject([x0 + cx / (3 * area), y0 + cy / (3 * area)]);
      }
    }
  }
  return position;
}

function fitFeatures(features) { fitBounds([boundsOf(features)]); }

function fitBounds(bounds) {
  bounds = bounds.filter(Boolean);
  if (!bounds.length || !map.clientWidth || !map.clientHeight) return;
  const xmin = Math.min(...bounds.map(b => b[0])), ymin = Math.min(...bounds.map(b => b[1]));
  const xmax = Math.max(...bounds.map(b => b[2])), ymax = Math.max(...bounds.map(b => b[3]));
  center = [(xmin + xmax) / 2, (ymin + ymax) / 2];
  const size = Math.min((map.clientWidth - 70) / (xmax - xmin), (map.clientHeight - 125) / (ymax - ymin));
  zoom = Math.min(19, Math.max(1, Math.floor(Math.log2(size / tileSize))));
  draw();
}

function drawTiles({width, height, left, top}, anchor = {left, top}) {
  const visible = new Set();
  if ($('satellite').checked) {
    const limit = 2 ** zoom;
    for (const source of imagery.sources()) {
    for (let y = Math.floor(top / tileSize) - 1; y <= Math.floor((top + height) / tileSize) + 1; y++) {
      for (let x = Math.floor(left / tileSize) - 1; x <= Math.floor((left + width) / tileSize) + 1; x++) {
        if (x < 0 || y < 0 || x >= limit || y >= limit) continue;
        const key = `${source.key}/${zoom}/${y}/${x}`;
        visible.add(key);
        let image = tileCache.get(key);
        if (!image) {
          image = document.createElement('img');
          image.alt = '';
          image.draggable = false;
          image.referrerPolicy = 'no-referrer';
          image.addEventListener('error', () => { image.hidden = true; if (image.isConnected) imagery.tileError(); });
          image.src = source.url(zoom, y, x);
          image.dataset.imagery = source.key;
          tileCache.set(key, image);
          $(source.container).append(image);
        }
        const position = `translate(${x * tileSize - anchor.left}px,${y * tileSize - anchor.top}px)`;
        if (image.style.transform !== position) image.style.transform = position;
      }
    }
    }
  }
  for (const [key, image] of tileCache) {
    if (!visible.has(key)) { image.remove(); tileCache.delete(key); }
  }
  $('credit').hidden = !$('satellite').checked;
  imagery.syncSwipe(anchor.left - left);
}

function drawHitoLabels(markers, width, height) {
  if (zoom < 14) return;
  const group = graphic('g', {'aria-hidden': 'true'});
  const ordered = [...markers].sort((a, b) => Number(b.study.id === focus?.study.id) - Number(a.study.id === focus?.study.id));
  const labels = ordered.slice(0, 300).map(({x, y, hito}) => {
    const node = graphic('text', {class: 'hito-label', visibility: 'hidden'}, group);
    node.textContent = hito.properties.COD_HITO;
    return {x, y, node};
  });
  const bounds = labels.map(({node}) => node.getBBox());
  const occupied = markers.map(({x, y}) => ({left: x - 5, right: x + 5, top: y - 5, bottom: y + 5}));
  for (const label of svg.querySelectorAll('.basin-label, .unit-label')) {
    const {x, y, width, height} = label.getBBox();
    occupied.push({left: x - 3, top: y - 3, right: x + width + 3, bottom: y + height + 3});
  }
  const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

  labels.forEach(({x, y, node}, index) => {
    const box = bounds[index];
    // Prefer a label above and to the right, as in the reference map.
    const offsets = [[7, -4], [-7 - box.width, -4], [7, 14], [-7 - box.width, 14]];
    for (const [dx, dy] of offsets) {
      const left = x + dx + box.x - 2;
      const top = y + dy + box.y - 2;
      const rect = {left, top, right: left + box.width + 4, bottom: top + box.height + 4};
      if (left < 2 || top < 2 || rect.right > width - 2 || rect.bottom > height - 2
          || occupied.some(item => overlaps(rect, item))) continue;
      node.setAttribute('x', x + dx);
      node.setAttribute('y', y + dy);
      node.removeAttribute('visibility');
      occupied.push(rect);
      break;
    }
  });
}

function polygonPath(geometry, screen) {
  return polygonRings(geometry).map(ring => `M${ring.map(coord => screen(coord).join(',')).join(' L')} Z`).join(' ');
}

function drawImportedGeometry(geometry, screen, group) {
  const {type, coordinates} = geometry;
  switch (type) {
    case 'Point':
    case 'MultiPoint': {
      for (const position of positions(geometry)) {
        const [cx, cy] = screen(position);
        graphic('circle', {cx, cy, r: 4.5, class: 'import-point'}, group);
      }
      break;
    }
    case 'LineString':
    case 'MultiLineString':
      for (const line of type === 'LineString' ? [coordinates] : coordinates) {
        graphic('polyline', {points: line.map(point => screen(point).join(',')).join(' '), class: 'import-line'}, group);
      }
      break;
    case 'Polygon':
    case 'MultiPolygon':
      graphic('path', {d: polygonPath(geometry, screen), class: 'import-area', 'fill-rule': 'evenodd'}, group);
      break;
    case 'GeometryCollection':
      for (const part of geometry.geometries) drawImportedGeometry(part, screen, group);
      break;
  }
}

function drawVectors({size, left, top, width, height}) {
  svg.replaceChildren();
  const screen = (coord) => project(coord).map((value, i) => value * size - (i ? top : left));
  const viewBounds = [left / size, top / size, (left + width) / size, (top + height) / size];
  const visibleStudies = studies.filter(layer => intersects(layer.bounds, viewBounds));
  if (subbasinToggle?.checked) {
    for (const layer of visibleStudies) {
      const {study, labelPosition, tramo, basinBoundary, subbasins} = layer;
      for (const {geometry} of basinBoundary.length ? basinBoundary : subbasins) {
        const d = polygonPath(geometry, screen);
        graphic('path', {d, class: 'basin-halo', 'aria-hidden': 'true'});
        graphic('path', {d, class: 'basin-edge', 'data-study': study.id, 'fill-rule': 'evenodd', 'aria-hidden': 'true'});
      }
      if (basinBoundary.length) for (const {geometry, properties} of subbasins) {
        const name = properties?.nombre;
        graphic('path', {d: polygonPath(geometry, screen), class: name ? 'subbasin named-unit' : 'subbasin',
          'data-study': study.id, 'data-unit': name || '', 'fill-rule': 'evenodd', 'aria-hidden': 'true'});
      }
      const unitLabels = [];
      for (const {properties} of subbasins) {
        if (zoom < 12 || !properties?.nombre || !properties.etiqueta) continue;
        const [x, y] = screen(properties.etiqueta);
        if (x >= 0 && x <= width && y >= 0 && y <= height) {
          const label = graphic('text', {x, y, class: 'unit-label', 'text-anchor': 'middle'});
          label.textContent = properties.nombre;
          unitLabels.push(label);
        }
      }
      if (labelPosition && zoom >= 11) {
        let [x, y] = screen(labelPosition);
        if (tramo && (x < 55 || x > width - 55 || y < 35 || y > height - 35)) {
          [x, y] = screen(unproject([(tramo[0] + tramo[2]) / 2, (tramo[1] + tramo[3]) / 2]));
          y -= 16;
        }
        if (x < 0 || x > width || y < 0 || y > height) continue;
        const label = graphic('text', {x, y, class: 'basin-label', 'text-anchor': 'middle', 'data-study': study.id,
          tabindex: 0, role: 'button', 'aria-label': `Ver ficha e hidrograma · ${study.nombre}`});
        label.textContent = study.nombre;
        if (unitLabels.length) {
          const box = label.getBBox();
          const occupied = unitLabels.map(unitLabel => unitLabel.getBBox());
          const shift = [0, -18, 18, -36, 36].find(dy => box.y + dy >= 0 && box.y + dy + box.height <= height &&
            !occupied.some(b => box.x < b.x + b.width + 4 && box.x + box.width + 4 > b.x &&
              box.y + dy < b.y + b.height + 4 && box.y + dy + box.height + 4 > b.y));
          if (shift === undefined) { label.remove(); continue; }
          label.setAttribute('y', y + shift);
        }
        label.onkeydown = event => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); loadStudy(study.id, false); }
        };
        label.onclick = event => { if (event.detail === 0) loadStudy(study.id, false); };
      }
    }
  }
  for (const layer of importedLayers) {
    if (layer.visible) {
      const group = graphic('g', {class: 'import-layer', 'aria-label': layer.name});
      group.style.color = layer.color;
      for (const {geometry} of layer.features) drawImportedGeometry(geometry, screen, group);
    }
  }
  if ($('lines').checked) {
    for (const {study, lines} of visibleStudies) for (const {geometry} of lines) {
      const paths = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates;
      for (const path of paths) {
        const points = path.map((coord) => screen(coord).join(',')).join(' ');
        graphic('polyline', {points, fill: 'none', class: 'lindero-outline', 'stroke-width': 3.4, 'stroke-linejoin': 'round'});
        const line = graphic('polyline', {points, fill: 'none', class: 'lindero', 'data-study': study.id, 'stroke-width': 2, 'stroke-linejoin': 'round',
          role: 'button', tabindex: 0, 'aria-label': `Ver delimitación · ${study.nombre}`});
        line.onkeydown = event => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); loadStudy(study.id, false); showFaja(study); }
        };
      }
    }
  }
  if ($('points').checked) {
    const markers = visibleStudies.flatMap(({study, hits}) => hits.map(hito => {
      const [x, y] = screen(hito.geometry.coordinates);
      return {hito, study, x, y};
    })).filter(({x, y}) => x >= -5 && x <= width + 5 && y >= -5 && y <= height + 5);
    const grouped = zoom < 14 || markers.length > 1800;
    $('point-display-note').textContent = grouped ? 'Los círculos agrupan hitos cercanos. Haz clic para acercarte y ver sus etiquetas.' : '';
    if (grouped) for (const group of clusterMarkers(markers)) {
      const circle = graphic('circle', {cx: group.x, cy: group.y, r: Math.min(15, 6 + Math.log2(group.markers.length + 1)), class: 'hito-cluster',
        role: 'button', tabindex: 0, 'data-count': group.markers.length, 'aria-label': `Acercar a ${group.markers.length} hitos`});
      const activate = () => fitFeatures(group.markers.map(marker => marker.hito));
      circle.onclick = event => { event.stopPropagation(); activate(); };
      circle.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activate(); } };
      graphic('text', {x: group.x, y: group.y, class: 'cluster-label'}, svg).textContent = group.markers.length;
    }
    for (const {hito, study, x, y} of grouped ? [] : markers) {
      const {COD_HITO, MARGEN} = hito.properties;
      const points = `${x},${y - 5} ${x + 4.6},${y + 3.6} ${x - 4.6},${y + 3.6}`;
      const point = graphic('polygon', {points, class: 'hito', 'stroke-width': 1, tabindex: 0, role: 'button', 'aria-label': `Hito ${COD_HITO}, margen ${String(MARGEN || 'no registrada').toLowerCase()}`});
      graphic('title', {}, point).textContent = COD_HITO;
      point.onclick = (event) => { event.stopPropagation(); showHito(hito, study); };
      point.onkeydown = (event) => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); showHito(hito, study); }
      };
    }
    if (!grouped) drawHitoLabels(markers, width, height);
  } else {
    $('point-display-note').textContent = '';
  }
}

function intersects(a, b) {
  return !a || (a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1]);
}

function alignHydraulic(view) {
  if (!rasterView) return;
  const scale = view.size / rasterView.size;
  $('hydraulic').style.transform = `translate(${rasterView.left * scale - view.left}px,${rasterView.top * scale - view.top}px) scale(${scale})`;
}

function clearHydraulic() {
  clearTimeout(rasterDelay);
  ++viewChange;
  rasterView = undefined;
  const container = $('hydraulic');
  container.replaceChildren();
  container.removeAttribute('style');
}

async function drawHydraulic(view) {
  clearTimeout(rasterDelay);
  const frame = activeFrame();
  if (!variable || frame?.dry) {
    clearHydraulic();
    return Boolean(frame?.dry);
  }
  if (drag?.moved) return false;
  const revision = ++viewChange;
  const {width, height, size, left, top} = view;
  const bbox = [left / size - 0.5, 0.5 - (top + height) / size,
    (left + width) / size - 0.5, 0.5 - top / size].map(value => value * worldMeters);
  if (!width || !height || bbox[0] >= bbox[2] || bbox[1] >= bbox[3]) return false;
  const visible = frame ? [focus] : studies.filter(layer => {
    const raster = availability.get(layer.study.id)?.[variable];
    return raster?.ready && intersects(raster.bounds, bbox);
  });
  const images = await Promise.all(visible.map(async layer => {
    const requestParams = {...params(layer), variable, bbox: bbox.join(','), width: Math.min(width, 1800), height: Math.min(height, 1400)};
    let mapUrl;
    try { mapUrl = await web.mapURL(requestParams); } catch (error) { console.error(error); if (revision === viewChange) $('raster-status').textContent = `No se pudo dibujar ${layer.study.nombre}. Actualiza para reintentar.`; return null; }
    return new Promise(resolve => {
    if (frame) requestParams.minute = frame.minute;
    const request = new Image();
    request.className = 'hydraulic-raster';
    request.dataset.study = layer.study.id;
    request.alt = '';
    request.draggable = false;
    request.onload = () => { URL.revokeObjectURL(mapUrl); resolve(request); };
    request.onerror = () => {
      URL.revokeObjectURL(mapUrl);
      if (revision === viewChange) $('raster-status').textContent = `No se pudo dibujar ${layer.study.nombre}. Actualiza para reintentar.`;
      resolve(null);
    };
    request.src = mapUrl;
  });
  }));
  if (revision !== viewChange) return false;
  const container = $('hydraulic');
  rasterView = view;
  container.style.width = `${width}px`;
  container.style.height = `${height}px`;
  alignHydraulic(viewport());
  container.replaceChildren(...images.filter(Boolean));
  return images.every(Boolean);
}

function draw(redrawRaster = true, deferRaster = false) {
  if (!studies.length || drag?.moved) return;
  const view = viewport();
  drawTiles(view);
  references.draw(view, zoom);
  drawVectors(view);
  positionPoint(view);
  alignHydraulic(view);
  if (redrawRaster && deferRaster) {
    clearTimeout(rasterDelay);
    ++viewChange;
    rasterDelay = setTimeout(() => drawHydraulic(viewport()), 120);
  } else if (redrawRaster) drawHydraulic(view);
  const metersPerPixel = worldMeters * Math.cos(unproject(center)[1] * Math.PI / 180) / view.size;
  const scale = [5, 10, 25, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 25000].findLast(meters => meters / metersPerPixel < 102) || 5;
  $('scale').style.minWidth = `${scale / metersPerPixel}px`;
  $('scale').textContent = scale >= 1000 ? `${scale / 1000} km` : `${scale} m`;
  imagery.viewChanged();
}

function changeZoom(delta, anchor) {
  const target = Math.max(1, Math.min(19, zoom + delta));
  if (target === zoom || !studies.length) return;
  if (anchor) {
    const {width, height, size} = viewport();
    const scale = 1 - 2 ** (zoom - target);
    center = [center[0] + (anchor[0] - width / 2) / size * scale, center[1] + (anchor[1] - height / 2) / size * scale];
  }
  zoom = target;
  draw(true, true);
}

function showVariable(next) {
  if (next !== variable) clearHydraulic();
  variable = next;
  for (const key of Object.keys(variables)) $(key).setAttribute('aria-pressed', String(key === next));
  const ramp = $('ramp');
  ramp.replaceChildren();
  ramp.hidden = !next;
  if (next) {
    const {colors, stops, unit} = variables[next];
    const colorRow = field('div', '', 'ramp-colors');
    for (const color of colors) {
      const swatch = field('span', '');
      Object.assign(swatch.style, {background: color, flex: '1'});
      colorRow.append(swatch);
    }
    const labels = field('div', '', 'ramp-labels');
    labels.append(...stops.map((stop, i) => field('span', i === stops.length - 1 ? `${stop} ${unit}` : stop)));
    ramp.append(colorRow, labels);
  }
  draw();
}

function elapsed(frame) {
  return `${Math.floor(frame.minute / 60)} h ${String(frame.minute % 60).padStart(2, '0')} min`;
}

function showFrame(index) {
  frameIndex = index;
  const frame = activeFrame();
  const time = elapsed(frame);
  $('time-slider').value = index;
  $('time-slider').setAttribute('aria-valuetext', time);
  $('time-value').textContent = time;
  $('raster-status').textContent = frame.dry
    ? 'Sin inundación cartografiada en este instante.'
    : 'Toca el mapa para consultar el tirante de este instante.';
  closePopup();
  return drawHydraulic(viewport());
}

function pausePlayback() {
  playback = null;
  if ($('play')) $('play').textContent = 'Reproducir';
}

async function playFrames() {
  if (playback) {
    pausePlayback();
    return;
  }
  const run = {};
  playback = run;
  $('play').textContent = 'Pausar';
  if (frameIndex === timeline.length - 1) await showFrame(0);
  while (playback === run && frameIndex < timeline.length - 1) {
    await new Promise(resolve => setTimeout(resolve, 350));
    if (playback !== run) return;
    if (!await showFrame(frameIndex + 1)) break;
  }
  if (playback === run) pausePlayback();
}

function switchDisplay() {
  pausePlayback();
  clearTimeout(scrubTimer);
  const timeMode = Boolean(activeFrame());
  $('time-player').hidden = !timeMode;
  for (const key of Object.keys(variables)) $(key).disabled = timeMode || ![...availability.values()].some(layers => layers[key]?.ready);
  if (timeMode) {
    maximumVariable = variable;
    showVariable('depth');
    showFrame(frameIndex);
  } else {
    refresh();
  }
}

async function refresh() {
  const revision = ++selection;
  closePopup();
  $('raster-status').textContent = 'Comprobando archivos del escenario…';
  const targets = studies.filter(layer => hasHydraulics(layer.study));
  try {
    const [results, clock] = await Promise.all([
      Promise.allSettled(targets.map(layer => json('/api/capas', params(layer)))),
      displayMode && scenarioFor(focus)?.tiempos ? json('/api/tiempos', params(focus)).catch(error => {
        console.error(error);
        return null;
      }) : null,
    ]);
    if (revision !== selection) return;
    availability = new Map(results.flatMap((result, index) => result.status === 'fulfilled'
      ? [[targets[index].study.id, result.value]] : []));
    const ready = Object.keys(variables).filter(key => [...availability.values()].some(layers => layers[key]?.ready));
    if (displayMode) {
      timeline = clock?.frames || [];
      $('time-controls').hidden = !timeline.length;
      $('time-slider').max = Math.max(0, timeline.length - 1);
      $('time-step').textContent = clock?.step_minutes ? `Cada ${clock.step_minutes} min` : '';
      if (!timeline.length) {
        displayMode.value = 'max';
        $('time-player').hidden = true;
      }
    }
    const timeMode = Boolean(activeFrame());
    for (const key of Object.keys(variables)) $(key).disabled = timeMode || !ready.includes(key);
    const partial = results.some(result => result.status === 'rejected' ||
      Object.keys(variables).some(key => !result.value[key]?.ready));
    $('raster-status').textContent = ready.length ? (partial ? 'Algunos tramos no tienen ambas capas hidráulicas.' :
      'Haz clic sobre el ráster para consultar tirante y velocidad.') : 'No hay capas hidráulicas disponibles.';
    if (focus && !hasHydraulics(focus.study)) $('raster-status').textContent = 'Esta delimitación aún no tiene resultados hidráulicos incorporados.';
    if (timeMode) {
      showFrame(frameIndex);
      return;
    }
    const preferred = maximumVariable ?? variable;
    maximumVariable = undefined;
    showVariable(ready.includes(preferred) ? preferred : ready[0] || null);
  } catch (error) {
    if (revision !== selection) return;
    availability = new Map();
    for (const key of Object.keys(variables)) $(key).disabled = true;
    $('raster-status').textContent = error.message;
    showVariable(null);
  }
}

function positionPoint(view = viewport()) {
  if (!samplePoint) return;
  const [px, py] = project(samplePoint);
  const x = px * view.size - view.left, y = py * view.size - view.top;
  const card = $('popup'), marker = $('sample-point');
  const outside = x < 0 || x > view.width || y < 0 || y > view.height;
  card.classList.toggle('outside', outside);
  marker.classList.toggle('outside', outside);
  if (outside) return;
  marker.style.left = `${x}px`;
  marker.style.top = `${y}px`;
  const w = card.offsetWidth, h = card.offsetHeight;
  const clamp = (value, max) => Math.max(12, Math.min(value, max - 12));
  let left = x + 16, top = y - 34;
  if (x + w + 28 > view.width) {
    if (x >= w + 28) left = x - w - 16;
    else {
      left = x - w / 2;
      top = y >= h + 26 ? y - h - 14 : y + 14;
    }
  }
  card.style.left = `${clamp(left, view.width - w)}px`;
  card.style.top = `${clamp(top, view.height - h)}px`;
}

function closePopup() {
  ++query;
  samplePoint = undefined;
  $('popup').hidden = true;
  $('sample-point').hidden = true;
}

function popup(...nodes) {
  $('popup-body').replaceChildren(...nodes);
  const card = $('popup');
  card.classList.toggle('point-popup', Boolean(samplePoint));
  card.classList.remove('outside');
  card.removeAttribute('style');
  card.hidden = false;
  $('sample-point').hidden = !samplePoint;
  if (samplePoint) positionPoint();
}

async function showSidebarHydrograph() {
  const target = focus || studies.find(layer => hasHydraulics(layer.study)) || studies[0];
  const content = $('hydro-content');
  if (!target) return;
  const plan = scenarioFor(target);
  const withHydro = studies.filter(layer => layer.study.escenarios?.some(entry => entry.hidrograma));
  $('hydro-study').replaceChildren(...withHydro.map(({study}) => new Option(study.nombre, study.id)));
  if (!plan?.hidrograma) {
    const pending = new Option(`${target.study.nombre} · Sin hidrograma`, target.study.id);
    pending.disabled = true;
    $('hydro-study').prepend(pending);
  }
  $('hydro-study').value = target.study.id;
  $('hydro-study').disabled = !withHydro.length;
  $('hydro-context').textContent = plan ? `${plan.nombre} · Caudal en m³/s` : 'Delimitación del inventario';
  const path = plan?.hidrograma || '';
  if (path === hydroPath) return;
  hydroPath = path;
  const revision = ++hydroRevision;
  if (!plan?.hidrograma) {
    content.replaceChildren(field('p', 'Aún no se han incorporado hidrogramas, tirantes ni velocidades para esta delimitación.', 'note'));
    content.setAttribute('aria-busy', 'false');
    return;
  }
  content.setAttribute('aria-busy', 'true');
  content.replaceChildren(field('p', 'Cargando hidrograma…', 'note'));
  try {
    const data = await json(path);
    if (revision === hydroRevision) content.replaceChildren(hydrographContent(data));
  } catch (error) {
    if (revision === hydroRevision) {
      hydroPath = undefined;
      content.replaceChildren(field('p', 'No se pudo cargar el hidrograma.', 'note'));
    }
    console.error(error);
  } finally {
    if (revision === hydroRevision) content.setAttribute('aria-busy', 'false');
  }
}

function showDocuments(study, properties) {
  const entries = study ? resolutionEntries(study, properties, resolutionRegistry) : [];
  $('resolution-links').replaceChildren(renderResolutionLinks(entries, properties ? `Documentos del hito ${properties.COD_HITO}` : ''));
  $('resolution').hidden = true;
  $('additional-documents').replaceChildren();
}

async function loadDocuments() {
  const response = await fetch('resoluciones.json', {cache: 'no-cache', signal: AbortSignal.timeout(8000)});
  if (!response.ok) throw new Error('No se pudieron cargar los enlaces de las resoluciones.');
  resolutionRegistry = (await response.json()).documentos || {};
}

function showHito(hito, study) {
  if (focus?.study.id !== study.id) loadStudy(study.id, false);
  closePopup();
  const {COD_HITO, MARGEN, X_WGS84, Y_WGS84, NRO_RESOL} = hito.properties;
  const location = Number.isFinite(X_WGS84) && Number.isFinite(Y_WGS84)
    ? `UTM 18S · E ${number.format(X_WGS84)} m · N ${number.format(Y_WGS84)} m`
    : `Longitud ${coordinates.format(hito.geometry.coordinates[0])}° · Latitud ${coordinates.format(hito.geometry.coordinates[1])}°`;
  showDocuments(study, hito.properties);
  popup(field('strong', `Hito ${COD_HITO} · ${study.nombre}`), field('p', `Margen ${String(MARGEN || 'No registrada').toLowerCase()}`),
    field('p', location), renderResolutionLinks(resolutionEntries(study, hito.properties, resolutionRegistry)));
}

function showFaja(study) {
  popup(field('strong', study.nombre), renderResolutionLinks(resolutionEntries(study, null, resolutionRegistry)),
    field('p', hasHydraulics(study) ? 'Selecciona una zona del ráster para consultar sus valores.' : 'Delimitación del inventario. Resultados hidráulicos pendientes de incorporación.'),
    field('p', study.nota_cartografia || '', 'note'));
}

function inspect(event, basinStudy, unit) {
  const rect = map.getBoundingClientRect();
  const {left, top, size} = viewport();
  const [lon, lat] = unproject([(left + event.clientX - rect.left) / size, (top + event.clientY - rect.top) / size]);
  const target = studies.find(layer => layer.study.id === basinStudy);
  if (target && !hasHydraulics(target.study)) {
    loadStudy(target.study.id, false);
    showFaja(target.study);
    return;
  }
  inspectPoint(lon, lat, target, unit);
}

function pointTable(rows, frame) {
  const table = field('table', '', 'point-results');
  table.setAttribute('aria-label', frame ? 'Tirante del modelo en el punto' : 'Máximos hidráulicos en el punto');
  const keys = frame ? ['depth'] : ['depth', 'velocity'];
  const header = table.createTHead().insertRow();
  for (const name of ['Escenario', 'Tirante (m)', ...(frame ? [] : ['Velocidad (m/s)'])]) {
    const th = field('th', name);
    th.scope = 'col';
    header.append(th);
  }
  const body = table.createTBody();
  for (const {plan, response, failed} of rows) {
    const row = body.insertRow();
    const name = field('th', plan.nombre);
    name.scope = 'row';
    row.append(name);
    for (const key of keys) {
      const item = response?.[key];
      const value = Number.isFinite(item?.value);
      const label = failed ? 'No disponible' : !item?.ready ? 'Pendiente' : 'Sin dato';
      row.append(field('td', value ? pointNumber.format(item.value) : label, value ? '' : 'no-reading'));
    }
  }
  return table;
}

async function inspectPoint(lon, lat, target, unit) {
  const revision = ++query;
  samplePoint = [lon, lat];
  const frame = activeFrame();
  const [x, y] = project([lon, lat]);
  const px = (x - 0.5) * worldMeters, py = (0.5 - y) * worldMeters;
  const candidates = frame ? [focus] : studies.filter(layer =>
    Object.values(availability.get(layer.study.id) || {}).some(raster => raster.ready && intersects(raster.bounds, [px, py, px, py]))).reverse();
  const heading = field('strong', frame ? `Tirante · ${elapsed(frame)}` : 'Resultados en este punto');
  const coord = field('p', `${coordinates.format(lat)}°, ${coordinates.format(lon)}°`, 'note');
  if (frame?.dry) {
    popup(heading, field('p', 'Sin inundación cartografiada en este instante.'), coord);
    return;
  }
  popup(heading, field('p', 'Consultando las celdas del modelo…'), coord);
  async function reading(layer, plan = scenarioFor(layer)) {
    const request = {...params(layer, plan), lon, lat};
    if (frame) request.minute = frame.minute;
    try { return {layer, plan, response: await json('/api/punto', request)}; }
    catch { return {layer, plan, failed: true}; }
  }
  const results = await Promise.all(candidates.map(layer => reading(layer)));
  if (revision !== query) return;
  const best = results.find(row => row.response?.[variable]?.value > 0) ||
    results.find(row => Object.values(row.response || {}).some(item => item.value > 0)) ||
    results.find(row => Object.values(row.response || {}).some(item => Number.isFinite(item.value)));
  const chosen = best?.layer || target || (frame ? focus : undefined);
  if (!chosen) {
    const message = results.length && results.every(row => row.failed) ? 'No se pudo consultar este punto.' :
      focus && !hasHydraulics(focus.study) ? 'Esta delimitación aún no tiene resultados hidráulicos incorporados.' : 'Sin dato hidráulico en este punto.';
    popup(heading, field('p', message), coord);
    return;
  }
  if (focus !== chosen && !frame) loadStudy(chosen.study.id, false, true);
  const plan = scenarioFor(chosen);
  if (!plan) { showFaja(chosen.study); return; }
  const current = results.find(row => row.layer === chosen) || {plan, response: availability.get(chosen.study.id)};
  const rows = frame ? [current] : await Promise.all(chosen.study.escenarios.map(entry => entry === plan ? current : reading(chosen, entry)));
  if (revision !== query) return;
  const studyName = field('p', chosen.study.nombre, 'point-context');
  const subtitle = unit && chosen === target ? [field('p', `Subunidad · ${unit}`, 'note')] : [];
  const note = !frame ? [field('p', 'Máximos del modelo por escenario.', 'note')] : [];
  popup(heading, studyName, ...subtitle, pointTable(rows, frame), ...note, coord);
}

function showScenarioDetails() {
  const plan = scenarioFor(focus);
  showSidebarHydrograph();
  if (focus) {
    if (!plan) {
      scenarios.replaceChildren(new Option('Sin resultados incorporados', ''));
      scenarios.disabled = true;
      $('details').textContent = 'La delimitación está disponible. Los escenarios y resultados hidráulicos se incorporarán cuando estén disponibles.';
      return;
    }
    scenarios.replaceChildren(...focus.study.escenarios.map(entry => new Option(entry.nombre, entry.id)));
    scenarios.value = plan.id;
    scenarios.disabled = scenarios.options.length === 1;
    $('details').textContent = plan.detalle || '';
    return;
  }
  const names = [...new Set(studies.map(layer => scenarioFor(layer)?.nombre).filter(Boolean))];
  scenarios.replaceChildren(new Option('Según la delimitación seleccionada'));
  scenarios.disabled = true;
  $('details').textContent = `${studies.length} delimitaciones · ${studies.filter(layer => hasHydraulics(layer.study)).length} con resultados hidráulicos incorporados.`;
}

function resetDisplayMode() {
  pausePlayback();
  clearTimeout(scrubTimer);
  frameIndex = 0;
  if (displayMode) {
    displayMode.value = 'max';
    $('time-controls').hidden = true;
    $('time-player').hidden = true;
  }
}

function loadScenario(id) {
  if (!focus || !focus.study.escenarios.some(entry => entry.id === id)) return;
  studyScenarios.set(focus.study.id, id);
  resetDisplayMode();
  showScenarioDetails();
  availability.clear();
  clearHydraulic();
  refresh();
}

async function vectorFeatures(path, group) {
  if (!path) return [];
  if (!vectorFiles.has(path)) {
    vectorFiles.set(path, json(path).then(data => ({data, index: indexFeatures(data)})).catch(error => {
      vectorFiles.delete(path);
      throw error;
    }));
  }
  const {data, index} = await vectorFiles.get(path);
  return group ? index.get(group) || [] : data.features || [];
}

async function loadVectors(study) {
  const [lines, hits, subbasins, basinBoundary] = await Promise.all([
    vectorFeatures(study.linderos, study.grupo_cartografia), vectorFeatures(study.hitos, study.grupo_cartografia),
    vectorFeatures(study.subcuencas), vectorFeatures(study.limite_cuenca),
  ]);
  const basinFeatures = basinBoundary.length ? basinBoundary : subbasins;
  const tramoFeatures = [...lines, ...hits];
  const bounds = boundsOf([...tramoFeatures, ...basinFeatures]);
  return {study, lines, hits, subbasins, basinBoundary, basin: boundsOf(basinFeatures),
    labelPosition: basinLabelPosition(basinFeatures), tramo: boundsOf(tramoFeatures) || bounds, bounds};
}

function filteredStudies() {
  const matches = new Set(filterCatalog(studies.map(layer => layer.study), {
    basin: $('basin-filter').value, query: $('study-search').value, mode: $('model-filter').value,
  }).map(study => study.id));
  return studies.filter(layer => matches.has(layer.study.id));
}

function resetCatalogFilters() {
  $('basin-filter').value = '';
  $('study-search').value = '';
  $('model-filter').value = '';
}

function updateStudySelector() {
  const filtered = filteredStudies();
  const groups = new Map();
  for (const {study} of filtered) {
    const basin = study.cuenca || 'No registrada';
    if (!groups.has(basin)) groups.set(basin, []);
    groups.get(basin).push(study);
  }
  const options = [...groups].sort(([a], [b]) => a.localeCompare(b, 'es')).map(([basin, entries]) => {
    const group = document.createElement('optgroup');
    group.label = basin;
    group.append(...entries.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')).map(study => new Option(study.nombre, study.id)));
    return group;
  });
  selector.replaceChildren(new Option('Todas las delimitaciones', ''), ...options);
  selector.value = focus?.study.id || '';
  $('filter-count').textContent = `${filtered.length} de ${studies.length} delimitaciones en la lista.`;
}

function applyCatalogFilters(recenter = false) {
  const filtered = filteredStudies();
  if (focus && !filtered.includes(focus)) loadStudy('', false);
  else updateStudySelector();
  if (recenter && filtered.length) fitBounds(filtered.map(layer => layer.tramo || layer.bounds));
}

function loadStudy(id, recenter = true, preservePoint = false) {
  const oldFocus = focus;
  focus = studies.find(layer => layer.study.id === id);
  if (focus && !filteredStudies().includes(focus)) resetCatalogFilters();
  updateStudySelector();
  const study = focus?.study;
  const basins = [...new Set(studies.map(layer => layer.study.cuenca))];
  if (!preservePoint) closePopup();
  $('fit-basin').hidden = !focus?.basin;
  $('location').textContent = study?.ubicacion || `${studies.length} delimitaciones en el mapa. Busca o selecciona una para acercarte.`;
  $('map-study').textContent = study?.nombre || 'Todas las delimitaciones';
  $('basin-prefix').textContent = study ? 'CUENCA' : 'ÁMBITO';
  $('basin').textContent = study?.nombre_cuenca || study?.cuenca || 'AAA Cañete - Fortaleza';
  $('model-status').textContent = study ? hasHydraulics(study) ? 'Con resultados hidráulicos incorporados' : 'Delimitación sin resultados hidráulicos incorporados' :
    `${studies.filter(layer => hasHydraulics(layer.study)).length} delimitaciones con resultados hidráulicos incorporados`;
  if (study && !hasHydraulics(study)) $('raster-status').textContent = 'Esta delimitación aún no tiene resultados hidráulicos incorporados.';
  else if ([...availability.values()].some(layers => Object.values(layers).some(raster => raster.ready))) $('raster-status').textContent = 'Haz clic sobre el ráster para consultar tirante y velocidad.';
  $('source').hidden = !study;
  $('summary').textContent = study ? `${study.longitud ? study.longitud + ' de tramo · ' : focus.lines.length + ' linderos · '}${focus.hits.length} hitos` : '';
  showDocuments(study);
  const report = $('report');
  report.hidden = !study?.informe;
  if (study?.informe) report.href = study.informe;
  else report.removeAttribute('href');
  $('cartography-note').hidden = !study?.nota_cartografia;
  $('cartography-note').textContent = study?.nota_cartografia || '';
  showScenarioDetails();
  if (!preservePoint && focus !== oldFocus && (scenarioFor(oldFocus)?.tiempos || scenarioFor(focus)?.tiempos)) {
    resetDisplayMode();
    refresh();
  }
  if (recenter) fit(!focus && subbasinToggle.checked);
}

function listImportedLayers() {
  const list = $('imported-layers');
  list.replaceChildren();
  for (const layer of importedLayers) {
    const row = field('div', '', 'imported-row');
    const label = field('label', '');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = layer.visible;
    checkbox.onchange = () => { layer.visible = checkbox.checked; draw(false); };
    const swatch = field('span', '', 'imported-swatch');
    swatch.style.backgroundColor = layer.color;
    swatch.setAttribute('aria-hidden', 'true');
    label.append(checkbox, swatch, field('span', layer.name));
    const zoomTo = field('button', 'Centrar', 'plain');
    zoomTo.setAttribute('aria-label', `Centrar ${layer.name}`);
    zoomTo.onclick = () => {
      layer.visible = true;
      checkbox.checked = true;
      fitFeatures(layer.features);
    };
    const remove = field('button', 'Quitar', 'plain');
    remove.setAttribute('aria-label', `Quitar ${layer.name}`);
    remove.onclick = () => {
      importedLayers.splice(importedLayers.indexOf(layer), 1);
      listImportedLayers();
      $('import-status').textContent = `Capa quitada · ${layer.name}`;
      draw(false);
    };
    row.append(label, zoomTo, remove);
    list.append(row);
  }
}

async function importFile(file) {
  const status = $('import-status');
  const button = $('import-vector');
  if (!file) return;
  if (!file.size || file.size > 30 * 1024 * 1024) {
    status.textContent = 'Selecciona un archivo de hasta 30 MB.';
    return;
  }
  button.disabled = true;
  status.textContent = `Leyendo ${file.name}…`;
  try {
    const data = await web.importFile(file);
    for (const layer of data.layers) {
      const color = importColors[nextImportColor++ % importColors.length];
      importedLayers.push({...layer, color, visible: true});
    }
    listImportedLayers();
    fitFeatures(data.layers.flatMap(layer => layer.features));
    status.textContent = data.layers.length === 1 ? `Capa importada · ${data.layers[0].name}` : `${data.layers.length} capas importadas`;
  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

function failure(error) {
  console.error(error);
  $('raster-status').textContent = 'No se pudo cargar el estudio. Pulsa Actualizar capas para reintentar.';
}
selector.onchange = () => loadStudy(selector.value);
$('basin-filter').onchange = () => applyCatalogFilters(true);
$('study-search').oninput = () => applyCatalogFilters();
$('model-filter').onchange = () => applyCatalogFilters();
$('hydro-study').onchange = event => loadStudy(event.target.value, false);
scenarios.onchange = () => loadScenario(scenarios.value);
if (displayMode) {
  displayMode.onchange = switchDisplay;
  $('play').onclick = playFrames;
  $('time-slider').oninput = event => {
    pausePlayback();
    clearTimeout(scrubTimer);
    const index = Number(event.target.value);
    scrubTimer = setTimeout(() => showFrame(index), 80);
  };
}
$('reload').onclick = () => {
  if (studies.length && $('catalog-status').hidden) {
    loadDocuments().then(() => showDocuments(focus?.study)).catch(console.warn);
    showSidebarHydrograph();
    refresh();
  } else loadCatalog().catch(failure);
};
for (const key of Object.keys(variables)) $(key).onclick = () => showVariable(variable === key ? null : key);
for (const id of ['lines', 'points', 'satellite']) $(id).onchange = () => draw(false);
subbasinToggle?.addEventListener('change', () => draw(false));
$('fit-basin')?.addEventListener('click', () => {
  subbasinToggle.checked = true;
  fit(true);
});
$('import-vector')?.addEventListener('click', () => $('vector-file').click());
$('vector-file')?.addEventListener('change', event => {
  const file = event.target.files[0];
  event.target.value = '';
  importFile(file);
});
$('plus').onclick = () => changeZoom(1);
$('minus').onclick = () => changeZoom(-1);
$('home').onclick = () => { resetCatalogFilters(); loadStudy(''); };
$('dismiss').onclick = closePopup;
map.addEventListener('wheel', (event) => {
  if (event.target.closest('.popup')) return;
  event.preventDefault();
  const rect = map.getBoundingClientRect();
  changeZoom(event.deltaY < 0 ? 1 : -1, [event.clientX - rect.left, event.clientY - rect.top]);
}, {passive: false});
map.addEventListener('pointerdown', (event) => {
  if (!studies.length || drag || !event.isPrimary || event.button !== 0 || event.target.closest('button, .popup, .hito, .hito-cluster')) return;
  const view = viewport();
  const context = event.target.closest('.basin-edge, .named-unit, .basin-label, .lindero')?.dataset;
  drag = {id: event.pointerId, x: event.clientX, y: event.clientY, center, view, tilesView: view, dx: 0, dy: 0,
    basinStudy: context?.study, unit: context?.unit};
  map.setPointerCapture(event.pointerId);
});
map.addEventListener('pointermove', (event) => {
  if (drag?.id !== event.pointerId) return;
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 4) return;
  drag.dx = dx;
  drag.dy = dy;
  drag.moved = true;
  map.classList.add('dragging');
  if (drag.frame) return;
  drag.frame = requestAnimationFrame(() => {
    if (!drag) return;
    drag.frame = null;
    const {dx, dy, view, tilesView} = drag;
    mapLayers.style.transform = `translate3d(${dx}px,${dy}px,0)`;
    imagery.syncSwipe(dx);
    const next = {...view, left: view.left - dx, top: view.top - dy};
    if (Math.abs(next.left - tilesView.left) > tileSize * 0.7 || Math.abs(next.top - tilesView.top) > tileSize * 0.7) {
      drawTiles(next, view);
      drag.tilesView = next;
    }
  });
});

function finishDrag(event) {
  if (drag?.id !== event.pointerId) return;
  const {moved, basinStudy, unit, frame, view, center: start, dx, dy} = drag;
  if (frame) cancelAnimationFrame(frame);
  drag = null;
  map.classList.remove('dragging');
  mapLayers.style.transform = '';
  if (moved) {
    center = [start[0] - dx / view.size, start[1] - dy / view.size];
    draw(true, true);
  } else if (event.type === 'pointerup') inspect(event, basinStudy, unit);
}
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) map.addEventListener(event, finishDrag);
map.addEventListener('keydown', (event) => {
  if (event.target !== map) return;
  if (event.key === '+' || event.key === '-') changeZoom(event.key === '+' ? 1 : -1);
  const offsets = {ArrowUp: [0, -72], ArrowDown: [0, 72], ArrowLeft: [-72, 0], ArrowRight: [72, 0]};
  if (!offsets[event.key]) return;
  event.preventDefault();
  const {size} = viewport();
  center = center.map((value, i) => value + offsets[event.key][i] / size);
  draw(true, true);
});
new ResizeObserver(() => draw()).observe(map);

async function loadCatalog() {
  $('raster-status').textContent = 'Cargando estudios…';
  vectorFiles.clear();
  const [catalogData] = await Promise.all([json('/api/catalogo'), loadDocuments().catch(console.warn)]);
  const catalog = catalogData.filter(entry => entry.linderos || entry.hitos || entry.subcuencas || entry.limite_cuenca);
  const results = await Promise.allSettled(catalog.map(loadVectors));
  studies = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
  for (const result of results) if (result.status === 'rejected') console.error(result.reason);
  if (!studies.length) throw new Error('No se encontró cartografía de delimitaciones.');
  const missing = catalog.length - studies.length;
  $('catalog-status').textContent = missing ? `No se pudo cargar la cartografía de ${missing} ${missing === 1 ? 'tramo' : 'tramos'}.` : '';
  $('catalog-status').hidden = !missing;
  $('basin-layer').hidden = !studies.some(layer => layer.basin);
  const basins = [...new Set(studies.map(layer => layer.study.cuenca))].sort((a, b) => a.localeCompare(b, 'es'));
  $('basin-filter').replaceChildren(new Option('Todas las cuencas', ''), ...basins.map(basin => new Option(basin, basin)));
  availability.clear();
  loadStudy('');
  await refresh();
}

loadCatalog().catch(failure);
