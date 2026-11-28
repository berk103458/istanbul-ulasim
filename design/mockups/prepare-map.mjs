import { writeFile } from 'node:fs/promises';

const zoom = 13;
const count = 2 ** zoom;
const snapshot = '20261122_124456_pt';
const origin = (lon, lat) => [
  (lon + 180) / 360 * count,
  (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * count,
];
const [left, top] = origin(28.958, 41.054);
const [right, bottom] = origin(29.055, 40.969);
const included = new Set(['water', 'landuse', 'landcover', 'park', 'transportation']);

function* fields(bytes) {
  let i = 0;
  function readVarint() {
    let result = 0;
    let factor = 1;
    while (i < bytes.length) {
      const byte = bytes[i++];
      result += (byte & 127) * factor;
      if (byte < 128) return result;
      factor *= 128;
    }
    throw new Error('Incomplete protobuf varint');
  }
  while (i < bytes.length) {
    const tag = readVarint();
    const field = tag >> 3;
    const wire = tag & 7;
    if (wire === 0) yield [field, readVarint()];
    else if (wire === 2) {
      const size = readVarint();
      yield [field, bytes.subarray(i, i + size)];
      i += size;
    } else if (wire === 1 || wire === 5) i += wire === 1 ? 8 : 4;
    else throw new Error('Unsupported protobuf field');
  }
}

function packed(bytes) {
  const result = [];
  let value = 0;
  let shift = 0;
  for (const byte of bytes) {
    value |= (byte & 127) << shift;
    if (byte < 128) {
      result.push(value);
      value = shift = 0;
    } else shift += 7;
  }
  return result;
}

function decodeGeometry(commands, extent, tileX, tileY) {
  const paths = [];
  let x = 0;
  let y = 0;
  let path;
  const unzig = n => (n >>> 1) ^ -(n & 1);
  for (let i = 0; i < commands.length;) {
    const command = commands[i++];
    const id = command & 7;
    const repeat = command >>> 3;
    if (id === 7) continue;
    for (let j = 0; j < repeat; j++) {
      if (id === 1) {
        path = [];
        paths.push(path);
      }
      x += unzig(commands[i++]);
      y += unzig(commands[i++]);
      path.push(Math.round((tileX + x / extent - left) * 1024),
        Math.round((tileY + y / extent - top) * 1024));
    }
  }
  return paths;
}

function layerGeometry(bytes, x, y) {
  const data = [...fields(bytes)];
  const name = Buffer.from(data.find(([key]) => key === 1)[1]).toString();
  if (!included.has(name)) return [];
  const extent = data.find(([key]) => key === 5)?.[1] ?? 4096;
  const keys = data.filter(([key]) => key === 3).map(([, value]) => Buffer.from(value).toString());
  const values = data.filter(([key]) => key === 4).map(([, value]) => {
    const entry = [...fields(value)].find(([key]) => key === 1);
    return entry && Buffer.from(entry[1]).toString();
  });
  return data.filter(([key]) => key === 2).flatMap(([, value]) => {
    const detail = new Map(fields(value));
    if (detail.get(3) !== (name === 'transportation' ? 2 : 3)) return [];
    const tags = packed(detail.get(2) ?? []);
    const properties = new Map();
    for (let i = 0; i < tags.length; i += 2) properties.set(keys[tags[i]], values[tags[i + 1]]);
    const type = properties.get('class');
    let group = name;
    if (name === 'transportation') {
      if (properties.get('brunnel') === 'tunnel') return [];
      if (['motorway', 'trunk', 'primary', 'secondary'].includes(type)) group = 'main';
      else if (['tertiary', 'minor', 'service'].includes(type)) group = 'street';
      else return [];
    } else if (['landcover', 'landuse'].includes(name)) {
      if (!['grass', 'wood', 'forest', 'cemetery', 'recreation_ground', 'village_green', 'garden'].includes(type)) return [];
      group = 'park';
    }
    return [[group, decodeGeometry(packed(detail.get(4)), extent, x, y)]];
  });
}

const requests = [];
for (let x = Math.floor(left); x <= Math.floor(right); x++) {
  for (let y = Math.floor(top); y <= Math.floor(bottom); y++) {
    const url = `https://tiles.openfreemap.org/backup_planet/${snapshot}/${zoom}/${x}/${y}.pbf`;
    requests.push(fetch(url, { signal: AbortSignal.timeout(15000) }).then(async response => {
      if (!response.ok) throw new Error(`Tile ${x}/${y}: ${response.status}`);
      return [...fields(new Uint8Array(await response.arrayBuffer()))]
        .filter(([key]) => key === 3)
        .flatMap(([, bytes]) => layerGeometry(bytes, x, y));
    }));
  }
}
const shapes = Object.groupBy((await Promise.all(requests)).flat(), ([group]) => group);
const geometry = Object.fromEntries(Object.entries(shapes).map(([key, entries]) =>
  [key, entries.map(([, paths]) => paths)]));
await writeFile(new URL('map-data.js', import.meta.url),
  `// OpenFreeMap ${snapshot}, © OpenMapTiles, © OpenStreetMap contributors.\nwindow.mapData = ${JSON.stringify({ left, top, count, geometry })};\n`);
console.log(`Collected ${requests.length} tiles. Layers: ${Object.keys(geometry).join(', ')}`);
