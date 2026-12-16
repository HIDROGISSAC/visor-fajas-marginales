// Static transport: map tiles are pictures; point readings use native Float32 cells.
const base = new URL('./', import.meta.url);
const WORLD = 40075016.68557849;
const cache = new Map();
const metadataCache = new Map();
const chunkCache = new Map();
const imageCache = new Map();
let inFlight = 0;
const waiting = [];

async function limited(task) {
  if (inFlight >= 8) await new Promise(resolve => waiting.push(resolve));
  inFlight++;
  try { return await task(); }
  finally { inFlight--; waiting.shift()?.(); }
}

function memo(map, key, task, max) {
  if (map.has(key)) {
    const result = map.get(key);
    map.delete(key);
    map.set(key,result);
    return result;
  }
  const result = Promise.resolve().then(task).catch(error => { map.delete(key); throw error; });
  map.set(key,result);
  while (map.size > max) map.delete(map.keys().next().value);
  return result;
}

async function response(path) {
  const result = await limited(() => fetch(new URL(path,base), {cache:'no-cache',signal: AbortSignal.timeout(30000)}));
  if (!result.ok) throw new Error(`No se pudo cargar ${path} (${result.status}).`);
  return result;
}

function data(path) {
  return memo(cache,path,async () => (await response(path)).json(),6);
}

async function plan(params) {
  const all = await data('capas.json');
  const result = all[`${params.study}/${params.scenario}`];
  if (!result) throw new Error('Escenario desconocido.');
  return result;
}

async function metadata(entry) {
  return memo(metadataCache,entry.metadata,async () => {
    const value = await (await response(entry.metadata)).json();
    value.chunkSet = new Set(value.chunks);
    value.tileSets = Object.fromEntries(Object.entries(value.tiles).map(([z,keys]) => [z,new Set(keys)]));
    value.project = globalThis.proj4('EPSG:4326',value.projection);
    value.folder = entry.metadata.slice(0,entry.metadata.lastIndexOf('/'));
    return value;
  },24);
}

async function pixel(entry,lon,lat) {
  if (!entry?.ready) return {ready:false,value:null};
  const info = await metadata(entry);
  const [x,y] = info.project.forward([lon,lat]);
  const m = info.inverse_transform;
  const col = Math.floor(m[0]+m[1]*x+m[2]*y);
  const row = Math.floor(m[3]+m[4]*x+m[5]*y);
  if (col < 0 || row < 0 || col >= info.width || row >= info.height) return {ready:true,value:null};
  const side = info.chunk_size;
  const key = `${Math.floor(col/side)}_${Math.floor(row/side)}`;
  if (!info.chunkSet.has(key)) return {ready:true,value:null};
  const path = `${info.folder}/${key}.bin`;
  const bytes = await memo(chunkCache,path,async () => {
    const compressed = new Uint8Array(await (await response(path)).arrayBuffer());
    const raw = globalThis.fflate.gunzipSync(compressed);
    if (raw.byteLength !== side*side*4) throw new Error('Bloque numérico incompleto.');
    return new DataView(raw.buffer,raw.byteOffset,raw.byteLength);
  },64);
  const raw = bytes.getFloat32(((row%side)*side+col%side)*4,true);
  const value = raw*info.scale+info.offset;
  return {ready:true,value:Number.isFinite(value) && value >= 0 ? value : null};
}

export async function json(path,params={}) {
  if (path === '/api/catalogo') return data('catalogo.json');
  if (path === '/api/tiempos') return {frames:[]};
  if (path === '/api/estado') return {aplicacion:'visor-fajas-marginales',edition:'static'};
  let layers;
  if (!params.scenario) {
    const catalog = await data('catalogo.json');
    const study = catalog.find(entry => entry.id === params.study);
    if (study && !study.escenarios.length) layers = {depth:{ready:false},velocity:{ready:false}};
  }
  layers ??= await plan(params);
  if (path === '/api/capas') return layers;
  if (path === '/api/punto') {
    const lon = Number(params.lon), lat = Number(params.lat);
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon)>180 || Math.abs(lat)>85.06) throw new Error('Coordenadas fuera de rango.');
    return Object.fromEntries(await Promise.all(Object.entries(layers).map(async ([key,entry]) => [key,await pixel(entry,lon,lat)])));
  }
  throw new Error('Consulta no disponible.');
}

async function tileImage(path) {
  return memo(imageCache,path,async () => {
    const blob = await (await response(path)).blob();
    return createImageBitmap(blob);
  },192);
}

export async function mapURL(params) {
  const entries = await plan(params);
  const entry = entries[params.variable];
  if (!entry) throw new Error('Capa no disponible.');
  const info = await metadata(entry);
  const [xmin,ymin,xmax,ymax] = params.bbox.split(',').map(Number);
  const width = Number(params.width), height = Number(params.height);
  const resolution = Math.max((xmax-xmin)/width,(ymax-ymin)/height);
  const levels = Object.keys(info.tiles).map(Number).sort((a,b)=>a-b);
  const canvas = document.createElement('canvas');
  canvas.width=width;
  canvas.height=height;
  const context = canvas.getContext('2d');
  context.imageSmoothingEnabled=false;
  if (levels.length) {
    const desired = Math.round(Math.log2(WORLD/(256*resolution)));
    const z = levels.reduce((best,level)=>Math.abs(level-desired)<Math.abs(best-desired)?level:best,levels[0]);
    const step = WORLD/2**z;
    const paths = [];
    for (const key of info.tileSets[z]) {
      const [x,y]=key.split('_').map(Number);
      const left = -WORLD/2+x*step, top = WORLD/2-y*step;
      if (left>xmax || left+step<xmin || top<ymin || top-step>ymax) continue;
      paths.push({key,left,top});
    }
    await Promise.all(paths.map(async ({key,left,top})=>{
      const image=await tileImage(`mapas/${params.study}/${params.scenario}/${params.variable}/${z}/${key}.png`);
      context.drawImage(image,(left-xmin)/(xmax-xmin)*width,(ymax-top)/(ymax-ymin)*height,
                        step/(xmax-xmin)*width,step/(ymax-ymin)*height);
    }));
  }
  const blob = await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  if (!blob) throw new Error('No se pudo preparar la imagen del mapa.');
  return URL.createObjectURL(blob);
}

function unzip(bytes) {
  let expanded=0, count=0;
  return globalThis.fflate.unzipSync(bytes,{filter(entry){
    if (++count>1000 || (expanded+=entry.originalSize)>100*1024*1024) throw new Error('El ZIP supera 100 MB descomprimido o contiene demasiados archivos.');
    return /\.(shp|shx|dbf|prj|cpg|kml)$/i.test(entry.name);
  }});
}

function parseKML(bytes) {
  const text = new TextDecoder().decode(bytes);
  if (/<!DOCTYPE/i.test(text.replaceAll('\0',''))) throw new Error('El KML contiene una declaración XML no admitida.');
  const doc=new DOMParser().parseFromString(text,'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('El KML no contiene XML válido.');
  return globalThis.toGeoJSON.kml(doc);
}

function verifyGeometry(geometry) {
  if (!geometry) return false;
  if (geometry.type==='GeometryCollection') return geometry.geometries.length>0 && geometry.geometries.every(verifyGeometry);
  if (!['Point','MultiPoint','LineString','MultiLineString','Polygon','MultiPolygon'].includes(geometry.type)) return false;
  let positions=0;
  function walk(coordinates) {
    if (!Array.isArray(coordinates) || !coordinates.length) return false;
    if (typeof coordinates[0]==='number') {
      positions++;
      return coordinates.length>=2 && Number.isFinite(coordinates[0]) && Number.isFinite(coordinates[1]) && Math.abs(coordinates[0])<=180 && Math.abs(coordinates[1])<=90;
    }
    return coordinates.every(walk);
  }
  return walk(geometry.coordinates) && positions>0;
}

export async function importFile(file) {
  if (!file.size || file.size>30*1024*1024) throw new Error('Selecciona un archivo de hasta 30 MB.');
  const suffix=file.name.split('.').at(-1).toLowerCase();
  if (!['zip','kml','kmz'].includes(suffix)) throw new Error('Selecciona un SHP en ZIP, un KML o un KMZ.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  const collections=[];
  if (suffix==='kml') collections.push({name:file.name.replace(/\.kml$/i,''),collection:parseKML(bytes)});
  else {
    let contents;
    try { contents=unzip(bytes); } catch(error) { throw new Error(error.message || 'No se pudo leer el ZIP.'); }
    if (suffix==='kmz') {
      for (const [name,content] of Object.entries(contents)) {
        if (/\.kml$/i.test(name)) collections.push({name:name.split('/').at(-1).replace(/\.kml$/i,''),collection:parseKML(content)});
      }
      if (!collections.length) throw new Error('El KMZ no contiene ningún archivo KML.');
    } else {
      const groups=new Map();
      for (const [name,content] of Object.entries(contents)) {
        const match=name.match(/^(.*)\.(shp|shx|dbf|prj|cpg)$/i);
        if (!match) continue;
        const key=match[1].toLowerCase();
        if (!groups.has(key)) groups.set(key,{name:match[1].split('/').at(-1)});
        groups.get(key)[match[2].toLowerCase()]=content;
      }
      for (const group of groups.values()) {
        if (!group.shp) continue;
        const missing=['shx','dbf','prj'].filter(part=>!group[part]);
        if (missing.length) throw new Error(`Faltan componentes de ${group.name}: ${missing.map(part=>'.'+part).join(', ')}.`);
        const projection=new TextDecoder().decode(group.prj);
        try { globalThis.proj4(projection); }
        catch { throw new Error(`El archivo .prj de «${group.name}» no define un sistema de coordenadas reconocido.`); }
        const input={shp:group.shp,dbf:group.dbf,prj:projection};
        if (group.cpg) input.cpg=new TextDecoder().decode(group.cpg).trim();
        collections.push({name:group.name,collection:await globalThis.shp(input)});
      }
      if (!collections.length) throw new Error('El ZIP no contiene un shapefile.');
    }
  }
  let total=0, geometryBytes=0;
  const layers=[];
  for (const {name,collection} of collections) {
    const features=[];
    for (const feature of collection.features || []) {
      if (!feature.geometry) continue;
      if (!verifyGeometry(feature.geometry)) throw new Error(`La capa «${name}» contiene coordenadas o geometrías no admitidas.`);
      total++;
      geometryBytes+=JSON.stringify(feature.geometry).length;
      if (total>12000 || geometryBytes>8*1024*1024) throw new Error('La capa es demasiado detallada para el visor. Recórtala o simplifícala.');
      features.push({geometry:feature.geometry});
    }
    if (features.length) layers.push({name,features});
  }
  if (!layers.length) throw new Error('El archivo no contiene puntos, líneas o polígonos para mostrar.');
  return {layers};
}
