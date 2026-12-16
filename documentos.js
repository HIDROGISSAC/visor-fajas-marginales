export function safeDocumentURL(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && (url.hostname === 'gob.pe' || url.hostname.endsWith('.gob.pe')) ? url.href : null;
  } catch { return null; }
}

const documentNumber = value => String(value || '').match(/(\d{1,4})\s*[-/]\s*((?:19|20)\d{2})/)?.slice(1).map((v,i)=>i ? v : v.padStart(4,'0')).join('-');

export function resolutionEntries(study, properties, registry = {}) {
  const ids = properties?.RESOLUCIONES ?? study.resoluciones ?? [];
  const entries = [...new Set(ids)].map(id => registry[id] ? {...registry[id]} : {
    id, rotulo: `Resolución ${documentNumber(id) || ''}`, estado: 'cargando', url: null});
  // Keep supplied links usable if the shared registry cannot be loaded.
  const mainNumber = documentNumber(study.resolucion);
  if (!entries.length) entries.push({rotulo: `${study.tipo_resolucion || 'R.D.'} ${study.resolucion}`, numero: mainNumber, url: study.enlace});
  for (const entry of entries) {
    if (!entry.url && (entry.numero === mainNumber || documentNumber(entry.id) === mainNumber) && study.enlace) {
      entry.url = study.enlace;
    }
  }
  for (const document of study.documentos || []) {
    const number = documentNumber(document.nombre);
    if (entries.some(entry => entry.url === document.url || entry.numero === number || documentNumber(entry.id) === number)) continue;
    // A supplied additional document must never spill into unrelated hitos.
    if (properties?.RESOLUCIONES && number && !properties.RESOLUCIONES.some(id => documentNumber(id) === number)) continue;
    entries.push({rotulo: document.nombre, numero: number, url: document.url});
  }
  return entries.map((entry,index) => ({...entry, url: safeDocumentURL(entry.url), consulta: safeDocumentURL(entry.consulta),
    referencia: entry.referencia && safeDocumentURL(entry.referencia.url) ? {...entry.referencia, url: safeDocumentURL(entry.referencia.url)} : null,
    principal: index === 0}));
}

export function renderResolutionLinks(entries, context) {
  const root = document.createElement('div');
  root.className = 'resolution-links';
  if (context) {
    const note = document.createElement('p');note.className = 'document-context';note.textContent = context;root.append(note);
  }
  for (const entry of entries) {
    const row = document.createElement('div');row.className = 'resolution-row';
    const label = document.createElement(entry.url ? 'a' : 'span');
    label.className = 'resolution-link';label.textContent = entry.rotulo + (entry.url ? ' ↗' : '');
    if (entry.url) { label.href = entry.url;label.target = '_blank';label.rel = 'noopener noreferrer'; }
    row.append(label);
    const note = document.createElement('span');note.className = 'resolution-note';
    note.textContent = [entry.principal ? 'Principal registrada' : 'Complementaria / antecedente',
      entry.tipo_enlace === 'ficha' ? 'Ficha oficial' : '', entry.nota,
      !entry.url ? (entry.estado === 'cargando' ? 'Enlace no disponible en esta carga' : 'Documento aún no localizado') : ''].filter(Boolean).join(' · ');
    row.append(note);
    if (!entry.url && entry.referencia) {
      const reference = document.createElement('a');reference.href = entry.referencia.url;reference.target = '_blank';reference.rel = 'noopener noreferrer';
      reference.className = 'resolution-search';reference.textContent = entry.referencia.rotulo + ' ↗';row.append(reference);
    } else if (!entry.url && entry.consulta) {
      const search = document.createElement('a');search.href = entry.consulta;search.target = '_blank';search.rel = 'noopener noreferrer';
      search.className = 'resolution-search';search.textContent = 'Buscar en ANA ↗';row.append(search);
    }
    root.append(row);
  }
  return root;
}
