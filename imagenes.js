import {createWaybackClient, currentImageryURL, historicalTileURL, captureDate, officialWaybackURL, viewTile} from './wayback.js?v=1b5622d9b00d';

export function createImageryControls({getView, onChange}) {
  const $ = id => document.getElementById(id);
  const client = createWaybackClient();
  let items = [], shown = [], localItems, localKey, selected, revision = 0, timer, loading;
  let contextKey, controller, provider;
  const isHistory = () => $('imagery-mode').value === 'historical';
  const isVisible = () => $('satellite').checked;
  const isCompare = () => isHistory() && Boolean(selected) && $('imagery-compare').checked;
  const cancel = () => { clearTimeout(timer); controller?.abort(); ++revision; contextKey = null; };
  const status = message => { $('imagery-status').textContent = message; };
  const localStatus = () => `${localItems.length} versiones con cambios en el centro, a esta escala.${localItems.some(item => item.releaseNum === selected.releaseNum) ? '' : ' Se conserva la fecha seleccionada.'}`;
  const updateCredit = () => {
    $('credit').textContent = `Imágenes © Esri, Vantor, Earthstar Geographics y comunidad GIS${isHistory() && selected ? ` · Wayback ${selected.releaseDateLabel}${provider ? ` · ${provider}` : ''}` : ''}`;
  };

  function populate() {
    const list = $('imagery-local').checked && localItems ? localItems : items;
    shown = [...list];
    if (selected && !shown.some(item => item.releaseNum === selected.releaseNum)) shown.push(selected);
    shown.sort((a, b) => a.releaseDateLabel.localeCompare(b.releaseDateLabel));
    $('imagery-date').replaceChildren(...shown.toReversed().map(item => new Option(
      item.releaseDateLabel + (localItems && $('imagery-local').checked && !localItems.some(local => local.releaseNum === item.releaseNum) ? ' · conservada' : ''),
      String(item.releaseNum))));
    if (selected) $('imagery-date').value = String(selected.releaseNum);
    $('imagery-date').disabled = !shown.length;
    const index = shown.findIndex(item => item.releaseNum === selected?.releaseNum);
    $('imagery-time').max = Math.max(0, shown.length - 1);
    $('imagery-time').value = Math.max(0, index);
    $('imagery-time').disabled = shown.length < 2;
    $('imagery-older').disabled = index <= 0;
    $('imagery-newer').disabled = index < 0 || index >= shown.length - 1;
  }

  function summary() {
    $('imagery-options').hidden = !isHistory();
    $('imagery-comparison').hidden = !isCompare();
    $('imagery-map-label').hidden = !isHistory() || !selected || !isVisible();
    $('imagery-divider').hidden = !isCompare() || !isVisible();
    $('imagery-map-label').textContent = selected ? `Wayback · publicación ${selected.releaseDateLabel}${isCompare() ? ' a la izquierda · imagen actual a la derecha' : ''}` : '';
    $('imagery-official').href = officialWaybackURL(getView(), selected);
    updateCredit();
    $('imagery-position').textContent = `${$('imagery-swipe').value} % histórico`;
    syncSwipe();
  }

  function syncSwipe(dx = 0) {
    const value = Number($('imagery-swipe').value);
    // The imagery moves during a pan, while the comparison boundary stays fixed.
    $('tiles-history').style.clipPath = isCompare() ? `inset(-100vh calc(${100 - value}% + ${dx}px) -100vh -100vw)` : '';
    $('imagery-divider').style.left = `${value}%`;
  }

  function setSelected(value) {
    const item = items.find(item => item.releaseNum === Number(value));
    if (!item) return;
    selected = item;
    cancel();
    populate();
    summary();
    onChange();
  }

  async function loadCatalog() {
    if (items.length) return;
    if (loading) return loading;
    status('Cargando el catálogo de imágenes históricas…');
    $('imagery-refresh').disabled = true;
    loading = client.catalog().then(result => {
      items = result;
      selected ??= items[0];
      populate();
      status(`${items.length} publicaciones disponibles, de ${items.at(-1).releaseDateLabel} a ${items[0].releaseDateLabel}.`);
    }).finally(() => { loading = null; $('imagery-refresh').disabled = false; });
    return loading;
  }

  async function updateContext(view, currentRevision) {
    controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(45000)]);
    if (view.zoom < 10) {
      status(`${items.length} publicaciones. Acércate para buscar cambios y consultar la captura en el centro.`);
      $('imagery-metadata').textContent = 'La información de captura se consulta al acercarse a la zona.';
      return;
    }
    const key = viewTile(view);
    const chosen = selected;
    $('imagery-metadata').textContent = 'Consultando la imagen en el centro del mapa…';
    const tasks = [client.metadata(view, chosen, signal).then(data => {
      if (revision !== currentRevision) return;
      $('imagery-metadata').replaceChildren();
      const heading = document.createElement('strong');
      heading.textContent = 'Imagen en el centro del mapa';
      const detail = document.createElement('span');
      detail.textContent = data ? `Captura: ${captureDate(data.date)} · ${data.provider || data.source || 'Proveedor no informado'}${Number.isFinite(data.resolution) && data.resolution > 0 ? ` · píxel ${new Intl.NumberFormat('es-PE', {maximumFractionDigits: 2}).format(data.resolution)} m` : ''}` : 'La fecha de captura no está informada para este lugar y escala.';
      $('imagery-metadata').append(heading, detail);
      provider = data?.provider;
      updateCredit();
    }).catch(() => {
      if (revision === currentRevision) $('imagery-metadata').textContent = 'No se pudo consultar la captura. La fecha elegida corresponde a la publicación del fondo.';
    })];
    if ($('imagery-local').checked && localKey !== key) {
      status('Buscando publicaciones con cambios en el centro del mapa…');
      tasks.push(client.changes(view, signal).then(result => {
        if (revision !== currentRevision) return;
        localItems = result;
        localKey = key;
        populate();
        status(localStatus());
      }).catch(() => {
        if (revision !== currentRevision) return;
        localItems = undefined;
        localKey = undefined;
        populate();
        status('No se pudieron filtrar los cambios locales. Se muestran todas las publicaciones; pulsa Actualizar fechas para reintentar.');
      }));
    } else if ($('imagery-local').checked && localItems) {
      status(localStatus());
    } else if (!$('imagery-local').checked) {
      status(`${items.length} publicaciones del catálogo. Algunas pueden mostrar la misma imagen en esta zona.`);
    }
    await Promise.all(tasks);
  }

  function viewChanged() {
    summary();
    if (!isHistory() || !selected || !isVisible()) { cancel(); return; }
    const view = getView();
    const key = `${selected.releaseNum}/${view.zoom}/${view.longitude.toFixed(5)}/${view.latitude.toFixed(5)}/${$('imagery-local').checked}`;
    if (key === contextKey) return;
    cancel();
    contextKey = key;
    provider = undefined;
    updateCredit();
    $('imagery-metadata').textContent = 'Consultando la imagen en el centro del mapa…';
    $('imagery-tile-warning').hidden = true;
    const currentRevision = revision;
    timer = setTimeout(() => updateContext(view, currentRevision), 650);
  }

  $('imagery-mode').onchange = async () => {
    cancel();
    summary();
    if (isHistory()) {
      $('satellite').checked = true;
      try { await loadCatalog(); }
      catch (error) { status(`${error.message} Puedes volver a Imagen actual o pulsar Actualizar fechas.`); }
    }
    summary();
    onChange();
  };
  $('imagery-date').onchange = event => setSelected(event.target.value);
  $('imagery-time').oninput = event => setSelected(shown[Number(event.target.value)]?.releaseNum);
  $('imagery-older').onclick = () => setSelected(shown[Number($('imagery-time').value) - 1]?.releaseNum);
  $('imagery-newer').onclick = () => setSelected(shown[Number($('imagery-time').value) + 1]?.releaseNum);
  $('imagery-compare').onchange = () => { summary(); onChange(); };
  $('imagery-swipe').oninput = () => { summary(); };
  $('imagery-local').onchange = () => { cancel(); populate(); onChange(); };
  $('imagery-refresh').onclick = async () => {
    cancel(); localKey = undefined; localItems = undefined;
    try { await loadCatalog(); populate(); onChange({retry: true}); }
    catch (error) { status(error.message); }
  };
  summary();
  return {
    viewChanged, syncSwipe,
    sources() {
      if (!isHistory() || !selected) return [{key: 'current', container: 'tiles-current', url: currentImageryURL}];
      const history = {key: `wayback-${selected.releaseNum}`, container: 'tiles-history', url: (z, row, col) => historicalTileURL(selected, z, row, col)};
      return isCompare() ? [{key: 'current', container: 'tiles-current', url: currentImageryURL}, history] : [history];
    },
    tileError() {
      if (!isHistory()) return;
      $('imagery-tile-warning').hidden = false;
      $('imagery-tile-warning').textContent = 'No se pudo cargar parte de la imagen. Prueba otra fecha o pulsa Actualizar fechas.';
    },
  };
}
