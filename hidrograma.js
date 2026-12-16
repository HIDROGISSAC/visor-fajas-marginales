const svgNS = 'http://www.w3.org/2000/svg';
const flowFormat = new Intl.NumberFormat('es-PE', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const percentFormat = new Intl.NumberFormat('es-PE', {style: 'percent', maximumFractionDigits: 1});
const factorFormat = new Intl.NumberFormat('es-PE', {maximumFractionDigits: 3});

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function svgElement(parent, tag, attributes, text = '') {
  const node = document.createElementNS(svgNS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (text) node.textContent = text;
  parent.append(node);
  return node;
}

function elapsed(minute) {
  const seconds = Math.round(minute * 60);
  const remainder = seconds % 60;
  return `${Math.floor(seconds / 3600)} h ${String(Math.floor(seconds / 60) % 60).padStart(2, '0')} min${remainder ? ` ${String(remainder).padStart(2, '0')} s` : ''}`;
}

// Iber reports actual output times, which need not be uniformly spaced.
export function prepareHydroSeries(items) {
  return items.map(item => {
    const times = item.times_minutes || item.flows.map((_, i) => i * item.step_minutes);
    if (!times.length || times.length !== item.flows.length || times[0] !== 0 ||
        times.some((t, i) => !Number.isFinite(t) || (i > 0 && t <= times[i - 1])) ||
        item.flows.some(q => !Number.isFinite(q))) throw new Error('Serie de caudal o tiempos inválida.');
    const peak = Math.max(...item.flows);
    return {...item, times, peak, endMinute: times.at(-1), peakMinute: times[item.flows.indexOf(peak)]};
  });
}

export function hydroFlowAt(item, minute) {
  if (minute < 0 || minute > item.endMinute) return null;
  let lo = 0, hi = item.times.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (item.times[mid] <= minute) lo = mid;
    else hi = mid - 1;
  }
  const end = Math.min(lo + 1, item.times.length - 1);
  if (end === lo) return item.flows[lo];
  const fraction = (minute - item.times[lo]) / (item.times[end] - item.times[lo]);
  return item.flows[lo] + (item.flows[end] - item.flows[lo]) * fraction;
}

export function hydrographContent(data) {
  const block = element('div', '', 'hydrograph');
  const metrics = element('dl', '', 'hydro-metrics');
  const values = data.cv == null ? [] : [
    ['Cv constante', percentFormat.format(data.cv)],
    ['Factor de bulking', factorFormat.format(data.bulking)],
    ['Cv máximo configurado', percentFormat.format(data.max_cv)],
  ];
  for (const [label, value] of values) {
    const metric = element('div');
    metric.append(element('dt', label), element('dd', value));
    metrics.append(metric);
  }
  const method = element('p', data.description || (data.method ? `Método no newtoniano · ${data.method}` : 'El modelo no aplica concentración de sólidos.'), 'note');

  const width = 310, height = 160, left = 29, right = 299, top = 20, bottom = 133;
  const series = prepareHydroSeries(data.series);
  const duration = Math.max(...series.map(item => item.endMinute));
  const scaleStep = Math.max(1, Math.ceil(Math.max(...series.map(item => item.peak)) / 5));
  const x = minute => left + minute * (right - left) / duration;
  const y = flow => bottom - flow * (bottom - top) / (scaleStep * 5);
  const chart = document.createElementNS(svgNS, 'svg');
  chart.setAttribute('viewBox', `0 0 ${width} ${height}`);
  chart.setAttribute('role', 'img');
  chart.setAttribute('aria-label', `Hidrograma · ${series.map(item => item.label).join(', ')}`);
  chart.classList.add('hydro-chart');
  svgElement(chart, 'text', {x: left, y: 12}, 'm³/s');
  for (let flow = 0; flow <= scaleStep * 5; flow += scaleStep) {
    svgElement(chart, 'line', {x1: left, y1: y(flow), x2: right, y2: y(flow), class: 'hydro-grid'});
    svgElement(chart, 'text', {x: left - 5, y: y(flow) + 3, 'text-anchor': 'end'}, String(flow));
  }
  const tickMinutes = duration < 60 ? Math.max(1, Math.ceil(duration / 25)) * 5 : Math.max(1, Math.ceil(duration / 300)) * 60;
  for (let minute = 0; minute <= duration; minute += tickMinutes) {
    svgElement(chart, 'text', {x: x(minute), y: bottom + 15, 'text-anchor': 'middle'}, duration < 60 ? `${minute} min` : `${minute / 60} h`);
  }
  for (const item of series) {
    const points = item.flows.map((q, i) => `${x(item.times[i]).toFixed(2)},${y(q).toFixed(2)}`).join(' ');
    svgElement(chart, 'polyline', {points, class: `hydro-curve hydro-${item.id}`});
  }
  const cursor = svgElement(chart, 'line', {y1: top, y2: bottom, class: 'hydro-cursor'});
  const legend = element('ul', '', 'hydro-legend');
  const readings = series.map(item => {
    const row = element('li', '', `hydro-${item.id}`);
    const swatch = element('span', '', 'hydro-swatch');
    swatch.setAttribute('aria-hidden', 'true');
    const value = element('b');
    const peak = element('span', `Pico ${flowFormat.format(item.peak)} m³/s`, 'hydro-peak');
    peak.title = elapsed(item.peakMinute);
    row.append(swatch, element('span', item.label), value, peak);
    legend.append(row);
    return {
      item,
      value,
      dot: svgElement(chart, 'circle', {r: 3, class: `hydro-dot hydro-${item.id}`}),
    };
  });
  const timeLabel = element('label', 'Tiempo transcurrido', 'hydro-time');
  const clock = element('output');
  const slider = element('input');
  slider.id = 'hydrograph-time';
  slider.type = 'range';
  slider.min = '0';
  slider.max = String(duration);
  slider.step = data.series.some(item => item.times_minutes) ? 'any' : '1';
  timeLabel.htmlFor = slider.id;
  timeLabel.append(clock, slider);
  function sample(minute) {
    // Range inputs may round a decimal maximum a few ulps above the actual end.
    minute = Math.max(0, Math.min(duration, minute));
    const label = elapsed(minute);
    slider.value = minute;
    slider.setAttribute('aria-valuetext', label);
    clock.textContent = label;
    cursor.setAttribute('x1', x(minute));
    cursor.setAttribute('x2', x(minute));
    for (const {item, value, dot} of readings) {
      if (minute > item.endMinute) {
        value.textContent = 'Sin dato';
        dot.setAttribute('visibility', 'hidden');
        continue;
      }
      dot.removeAttribute('visibility');
      const flow = hydroFlowAt(item, minute);
      value.textContent = `${flowFormat.format(flow)} m³/s`;
      dot.setAttribute('cx', x(minute));
      dot.setAttribute('cy', y(flow));
    }
  }
  slider.addEventListener('input', () => sample(Number(slider.value)));
  const pickTime = event => {
    const rect = chart.getBoundingClientRect();
    const position = (event.clientX - rect.left) * width / rect.width;
    const minute = Math.round((position - left) * duration / (right - left));
    sample(Math.max(0, Math.min(duration, minute)));
  };
  chart.addEventListener('pointermove', event => {
    if (event.pointerType === 'mouse') pickTime(event);
  });
  chart.addEventListener('click', pickTime);
  sample(series.find(item => item.id === 'total')?.peakMinute ?? series[0].peakMinute);
  block.append(chart, timeLabel, legend);
  if (values.length) block.append(metrics);
  block.append(method, element('p', `Fuente · ${data.source}`, 'note'));
  return block;
}
