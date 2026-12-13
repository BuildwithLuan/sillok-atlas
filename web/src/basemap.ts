// 배경지도: OpenFreeMap(OpenStreetMap) 벡터 타일 + 오프라인일 때 쓰는 자체 해안선·강(Natural Earth).
// 테마 셋: light·dark(현재 지도), old(옛 지도: 도로·경계·현재 지명을 숨긴 한지 색).
import type { StyleSpecification, LayerSpecification, Map as MLMap } from 'maplibre-gl';

export type Theme = 'light' | 'dark' | 'old';

const OFM = 'https://tiles.openfreemap.org';
export const TILE_HOST = 'tiles.openfreemap.org';
export const FONT_STACK = "'Pretendard Variable', Pretendard, -apple-system, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif";

interface Palette {
  sea: string; land: string; wood: string; park: string; urban: string;
  river: string; coast: string;
  motorway: string; motorwayCase: string; road: string; roadCase: string; rail: string;
  b2: string; b4: string; b6: string;
  label: string; labelMinor: string; halo: string; water: string;
  area: string; dot: string; dotEmpty: string; dotStroke: string; sel: string;
}

export const PALETTE: Record<Theme, Palette> = {
  light: {
    sea: '#cfe0ea', land: '#f4f3ef', wood: '#e3ecd9', park: '#dcebd2', urban: '#ebe9e4',
    river: '#a9c8db', coast: '#b9c9d2',
    motorway: '#f6d48f', motorwayCase: '#e3b867', road: '#ffffff', roadCase: '#dedbd3', rail: '#b4b4b8',
    b2: '#8e8e96', b4: '#a3a3ab', b6: '#c6c6cc',
    label: '#55575c', labelMinor: '#808287', halo: '#f4f3ef', water: '#5f8ca6',
    area: '#b5402a', dot: '#c2452d', dotEmpty: '#c4c4c8', dotStroke: '#ffffff', sel: '#1d1d1f',
  },
  dark: {
    sea: '#1b2731', land: '#26282c', wood: '#29302a', park: '#2a332b', urban: '#2c2e33',
    river: '#33526a', coast: '#3a4a56',
    motorway: '#6a5a3a', motorwayCase: '#4d4230', road: '#3c3f45', roadCase: '#303237', rail: '#55585e',
    b2: '#7b7f88', b4: '#666a73', b6: '#4b4e55',
    label: '#b7bac1', labelMinor: '#8c9097', halo: '#1d1f22', water: '#7fa7c2',
    area: '#ff7a5c', dot: '#ef6a4f', dotEmpty: '#55575d', dotStroke: '#1d1f22', sel: '#ffffff',
  },
  old: {
    sea: '#c5d0d2', land: '#efe4c6', wood: '#efe4c6', park: '#efe4c6', urban: '#efe4c6',
    river: '#7b9db4', coast: '#a38e5c',
    motorway: '#efe4c6', motorwayCase: '#efe4c6', road: '#efe4c6', roadCase: '#efe4c6', rail: '#efe4c6',
    b2: '#a38e5c', b4: '#efe4c6', b6: '#efe4c6',
    label: '#4a3f2a', labelMinor: '#7a705a', halo: '#f6eed6', water: '#5a7486',
    area: '#8a5a2a', dot: '#a8432f', dotEmpty: '#b8ad8f', dotStroke: '#fff8e6', sel: '#2a2a2a',
  },
};

// 옛 지도에서 숨기는 현재 시설·경계·지명
const MODERN = ['urban', 'park', 'wood', 'rail', 'rail-dash', 'road-case', 'road', 'motorway-case', 'motorway',
  'b4', 'b6', 'city', 'town', 'peak', 'airport', 'river-name'];

const name = ['coalesce', ['get', 'name:ko'], ['get', 'name']];
const ROAD_MAJOR = ['match', ['get', 'class'], ['trunk', 'primary'], true, false];

function layers(p: Palette): LayerSpecification[] {
  const v = 'openmaptiles';
  const L = (l: Record<string, unknown>) => l as unknown as LayerSpecification;
  return [
    L({ id: 'bg', type: 'background', paint: { 'background-color': p.sea } }),
    // 오프라인 대체: 자체 육지·강. 온라인이면 육지는 배경색으로, 바다는 OSM 물로 그린다
    L({ id: 'fb-land', type: 'fill', source: 'land', paint: { 'fill-color': p.land } }),
    L({ id: 'fb-coast', type: 'line', source: 'land', paint: { 'line-color': p.coast, 'line-width': 1 } }),
    L({ id: 'fb-rivers', type: 'line', source: 'rivers', paint: { 'line-color': p.river, 'line-width': 0.9 } }),
    L({ id: 'urban', type: 'fill', source: v, 'source-layer': 'landuse', minzoom: 8,
      filter: ['match', ['get', 'class'], ['residential', 'commercial', 'industrial'], true, false],
      paint: { 'fill-color': p.urban } }),
    L({ id: 'wood', type: 'fill', source: v, 'source-layer': 'landcover', minzoom: 7,
      filter: ['==', ['get', 'class'], 'wood'], paint: { 'fill-color': p.wood, 'fill-opacity': 0.7 } }),
    L({ id: 'park', type: 'fill', source: v, 'source-layer': 'park', minzoom: 7, paint: { 'fill-color': p.park, 'fill-opacity': 0.8 } }),
    L({ id: 'water', type: 'fill', source: v, 'source-layer': 'water', paint: { 'fill-color': p.sea } }),
    L({ id: 'waterway', type: 'line', source: v, 'source-layer': 'waterway', minzoom: 6,
      filter: ['match', ['get', 'class'], ['river', 'canal'], true, false],
      paint: { 'line-color': p.river, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.6, 11, 2] } }),
    L({ id: 'rail', type: 'line', source: v, 'source-layer': 'transportation', minzoom: 7,
      filter: ['all', ['==', ['get', 'class'], 'rail'], ['!', ['has', 'service']]],
      paint: { 'line-color': p.rail, 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.8, 11, 1.6] } }),
    L({ id: 'rail-dash', type: 'line', source: v, 'source-layer': 'transportation', minzoom: 9,
      filter: ['all', ['==', ['get', 'class'], 'rail'], ['!', ['has', 'service']]],
      paint: { 'line-color': p.land, 'line-width': 0.8, 'line-dasharray': [3, 3] } }),
    L({ id: 'road-case', type: 'line', source: v, 'source-layer': 'transportation', minzoom: 8, filter: ROAD_MAJOR,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': p.roadCase, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.4, 11, 4] } }),
    L({ id: 'road', type: 'line', source: v, 'source-layer': 'transportation', minzoom: 8, filter: ROAD_MAJOR,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': p.road, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.7, 11, 2.6] } }),
    L({ id: 'motorway-case', type: 'line', source: v, 'source-layer': 'transportation', minzoom: 6,
      filter: ['==', ['get', 'class'], 'motorway'], layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': p.motorwayCase, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1, 11, 5] } }),
    L({ id: 'motorway', type: 'line', source: v, 'source-layer': 'transportation', minzoom: 6,
      filter: ['==', ['get', 'class'], 'motorway'], layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': p.motorway, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.5, 11, 3.4] } }),
    // 현재 행정 경계: 시·도(4) 점선, 시·군·구(6) 가는 점선
    L({ id: 'b6', type: 'line', source: v, 'source-layer': 'boundary', minzoom: 8,
      filter: ['all', ['==', ['get', 'admin_level'], 6], ['!=', ['get', 'maritime'], 1]],
      paint: { 'line-color': p.b6, 'line-width': 0.8, 'line-dasharray': [2, 2] } }),
    L({ id: 'b4', type: 'line', source: v, 'source-layer': 'boundary', minzoom: 5,
      filter: ['all', ['==', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]],
      paint: { 'line-color': p.b4, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.6, 10, 1.2], 'line-dasharray': [3, 2] } }),
    L({ id: 'b2', type: 'line', source: v, 'source-layer': 'boundary',
      filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
      paint: { 'line-color': p.b2, 'line-width': 1.2 } }),
    L({ id: 'river-name', type: 'symbol', source: v, 'source-layer': 'waterway', minzoom: 9,
      filter: ['==', ['get', 'class'], 'river'],
      layout: { 'symbol-placement': 'line', 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': 11 },
      paint: { 'text-color': p.water, 'text-halo-color': p.halo, 'text-halo-width': 1.2 } }),
    L({ id: 'sea-name', type: 'symbol', source: v, 'source-layer': 'water_name',
      filter: ['==', ['geometry-type'], 'Point'],
      layout: { 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-letter-spacing': 0.2 },
      paint: { 'text-color': p.water, 'text-halo-color': p.sea, 'text-halo-width': 1 } }),
    L({ id: 'peak', type: 'symbol', source: v, 'source-layer': 'mountain_peak', minzoom: 9,
      filter: ['<=', ['get', 'rank'], 3],
      layout: { 'text-field': ['concat', '▲ ', name], 'text-font': ['Noto Sans Regular'], 'text-size': 10, 'text-anchor': 'top', 'text-offset': [0, 0.4] },
      paint: { 'text-color': p.labelMinor, 'text-halo-color': p.halo, 'text-halo-width': 1.2 } }),
    L({ id: 'airport', type: 'symbol', source: v, 'source-layer': 'aerodrome_label', minzoom: 9,
      filter: ['==', ['get', 'class'], 'international'],
      layout: { 'text-field': ['concat', '✈ ', name], 'text-font': ['Noto Sans Regular'], 'text-size': 10 },
      paint: { 'text-color': p.labelMinor, 'text-halo-color': p.halo, 'text-halo-width': 1.2 } }),
    // 현재 지명은 작게·회색으로(조선 고을 이름이 먼저)
    L({ id: 'town', type: 'symbol', source: v, 'source-layer': 'place', minzoom: 9.5,
      filter: ['==', ['get', 'class'], 'town'],
      layout: { 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': 10, 'text-anchor': 'bottom', 'text-offset': [0, -0.6] },
      paint: { 'text-color': p.labelMinor, 'text-halo-color': p.halo, 'text-halo-width': 1.2 } }),
    L({ id: 'city', type: 'symbol', source: v, 'source-layer': 'place', minzoom: 7,
      filter: ['==', ['get', 'class'], 'city'],
      layout: { 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': ['interpolate', ['linear'], ['zoom'], 6, 10, 10, 12],
        'text-anchor': 'bottom', 'text-offset': [0, -0.7] },
      paint: { 'text-color': p.labelMinor, 'text-halo-color': p.halo, 'text-halo-width': 1.4, 'text-opacity': 0.85 } }),
  ];
}

export function baseStyle(theme: Theme, basemap: (f: string) => string): StyleSpecification {
  return {
    version: 8,
    glyphs: `${OFM}/fonts/{fontstack}/{range}.pbf`,
    sources: {
      land: { type: 'geojson', data: basemap('korea_peninsula.geojson') },
      rivers: { type: 'geojson', data: basemap('korea_rivers.geojson') },
    },
    layers: layers(PALETTE[theme]).filter(l => !('source' in l) || l.source !== 'openmaptiles'),
  } as StyleSpecification;
}

// 외부 타일 서버가 응답하지 않아도 먼저 해안선과 치소를 그린다.
export function addTiles(map: MLMap, theme: Theme) {
  map.addSource('openmaptiles', { type: 'vector', url: `${OFM}/planet`, attribution: '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' });
  for (const l of layers(PALETTE[theme])) {
    if ('source' in l && l.source === 'openmaptiles') map.addLayer(l, 'area-fill');
  }
}

// 색만 바꾼다(소스·사건 레이어는 그대로)
export function applyTheme(map: MLMap, theme: Theme, online: boolean) {
  const fresh = layers(PALETTE[theme]);
  for (const l of fresh) {
    if (!map.getLayer(l.id)) continue;
    const paint = (l as { paint?: Record<string, unknown> }).paint ?? {};
    for (const [k, val] of Object.entries(paint)) (map.setPaintProperty as (id: string, k: string, v: unknown) => void).call(map, l.id, k, val);
  }
  for (const id of MODERN) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', theme === 'old' ? 'none' : 'visible');
  setOnline(map, theme, online);
}

// 온라인: 육지=배경, 바다=OSM 물. 오프라인: 바다=배경, 육지=자체 다각형
export function setOnline(map: MLMap, theme: Theme, online: boolean) {
  const p = PALETTE[theme];
  map.setPaintProperty('bg', 'background-color', online ? p.land : p.sea);
  for (const id of ['fb-land', 'fb-coast', 'fb-rivers']) map.setLayoutProperty(id, 'visibility', online ? 'none' : 'visible');
}
