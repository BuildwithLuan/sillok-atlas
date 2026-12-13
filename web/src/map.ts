import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { County, Province } from './types';
import { addTiles, applyTheme, baseStyle, FONT_STACK, PALETTE, setOnline, TILE_HOST, type Theme } from './basemap';

maplibregl.setWorkerUrl(workerUrl);

const abs = (p: string) => new URL(import.meta.env.BASE_URL + 'basemap/' + p, location.href).href;

const barH = () => document.getElementById('bar')?.offsetHeight ?? 120;

function ring(c: County): number[][] {
  const dLat = c.radius_km / 111.32;
  const dLon = dLat / Math.cos((c.lat * Math.PI) / 180);
  return Array.from({ length: 49 }, (_, i) => {
    const a = (i / 48) * 2 * Math.PI;
    return [c.lon + dLon * Math.cos(a), c.lat + dLat * Math.sin(a)];
  });
}

export interface AtlasMap {
  map: maplibregl.Map;
  setCounts(counties: Map<string, number>, provinces: Map<string, number>, cap: number): void;
  setTheme(t: Theme): void;
  select(id: string | null): void;
  fly(lat: number, lon: number): void;
  onSelect: (id: string) => void;
  onProvince: (id: string) => void;
}

export function createMap(el: HTMLElement, counties: County[], provinces: Province[], theme: Theme,
  signal: AbortSignal, onBackground: (online: boolean) => void): Promise<AtlasMap> {
  const map = new maplibregl.Map({
    container: el,
    style: baseStyle(theme, abs),
    localIdeographFontFamily: FONT_STACK,
    // 첫 화면은 한반도 전체(제주~함경)가 들어오게. 위 검색줄·아래 연도/분류 칸만큼 띄운다
    bounds: [[124.4, 33.1], [130.8, 42.9]],
    fitBoundsOptions: { padding: { top: 86, bottom: barH() + 64, left: 8, right: 8 } },
    minZoom: 4,
    maxZoom: 11,
    maxBounds: [[106, 22], [150, 51]],
    attributionControl: false,
    dragRotate: false,
    pitchWithRotate: false,
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
  map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');

  // 지도 타일을 못 받으면(오프라인·서버 장애) 자체 해안선·강으로 그린다
  let online = false;
  let gotTile = false;
  const net = (on: boolean) => {
    if (on === online || signal.aborted) return;
    online = on;
    setOnline(map, theme, on);
    onBackground(on);
  };
  map.on('data', (e) => {
    if ((e as { sourceId?: string; tile?: unknown }).sourceId === 'openmaptiles' && (e as { tile?: unknown }).tile) {
      gotTile = true;
      net(true);
    }
  });
  map.on('error', (e) => {
    const msg = String((e as unknown as { error?: { message?: string } }).error?.message ?? '');
    if (!gotTile || msg.includes(TILE_HOST) || (e as unknown as { sourceId?: string }).sourceId === 'openmaptiles') net(false);
  });
  addEventListener('offline', () => net(false), { signal });

  const pts = (n: Map<string, number>, cap: number) => ({
    type: 'FeatureCollection' as const,
    features: counties.map((c) => ({
      type: 'Feature' as const,
      properties: { id: c.id, n: n.get(c.id) ?? 0, r: (n.get(c.id) ?? 0) > 0 ? 4 + 14 * Math.sqrt(Math.min(n.get(c.id) ?? 0, cap) / cap) : 3 },
      geometry: { type: 'Point' as const, coordinates: [c.lon, c.lat] },
    })),
  });
  const areas = {
    type: 'FeatureCollection' as const,
    features: counties.map((c) => ({
      type: 'Feature' as const,
      properties: { id: c.id },
      geometry: { type: 'Polygon' as const, coordinates: [ring(c)] },
    })),
  };

  const root = el.closest('#app') as HTMLElement;
  const api = { map, onSelect: (_: string) => {}, onProvince: (_: string) => {} } as AtlasMap;
  let selected: string | null = null;
  const labels = new Map<string, HTMLElement>();
  const badges = new Map<string, HTMLElement>();

  for (const c of counties) {
    const b = document.createElement('button');
    b.className = 'lbl';
    b.type = 'button';
    b.textContent = c.short;
    b.setAttribute('aria-label', c.province + ' ' + c.name);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      api.onSelect(c.id);
    });
    labels.set(c.id, b);
    new maplibregl.Marker({ element: b, anchor: 'top', offset: [0, 9] }).setLngLat([c.lon, c.lat]).addTo(map);
  }
  for (const p of provinces) {
    const b = document.createElement('button');
    b.className = 'badge';
    b.hidden = true;
    b.type = 'button';
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      api.onProvince(p.id);
    });
    badges.set(p.id, b);
    new maplibregl.Marker({ element: b, anchor: 'bottom', offset: [0, -22] }).setLngLat([p.lon, p.lat]).addTo(map);
  }

  const zoomClass = () => root.classList.toggle('zoom-near', map.getZoom() > 8.5);
  map.on('zoom', zoomClass);
  zoomClass();

  let current = new Map<string, number>();
  const placeLabels = () => {
    const w = el.clientWidth;
    const hgt = el.clientHeight;
    const order = counties.filter((c) => c.id === selected).concat(counties.filter((c) => c.id !== selected).sort((a, b) => (current.get(b.id) ?? 0) - (current.get(a.id) ?? 0)));
    const boxes: number[][] = [];
    for (const c of order) {
      const b = labels.get(c.id)!;
      const p = map.project([c.lon, c.lat]);
      const lw = c.short.length * 12.5 + 8;
      const x1 = p.x - lw / 2;
      const y1 = p.y + 9;
      const box = [x1, y1, x1 + lw, y1 + 16];
      const off = p.x < -40 || p.y < -20 || p.x > w + 40 || p.y > hgt + 20;
      const hit = !off && boxes.some((o) => box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1]);
      b.classList.toggle('hide', hit && c.id !== selected);
      b.tabIndex = off ? -1 : 0;
      if (!hit && !off) boxes.push(box);
    }
  };
  let queued = false;
  map.on('move', () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (!signal.aborted) placeLabels();
    });
  });

  return new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => {
      map.remove();
      reject(new Error('지도 준비 중단'));
    }, { once: true });
    map.once('load', () => {
      try {
        setup();
      } catch (error) {
        reject(error);
      }
    });
    function setup() {
      map.addSource('areas', { type: 'geojson', data: areas });
      map.addSource('pts', { type: 'geojson', data: pts(new Map(), 1) });
      const P = PALETTE[theme];
      applyTheme(map, theme, online);
      map.addLayer({ id: 'area-fill', type: 'fill', source: 'areas', paint: { 'fill-color': P.area, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0.03, 9, 0.07, 11, 0.04] } });
      map.addLayer({ id: 'area-line', type: 'line', source: 'areas', paint: { 'line-color': P.area, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0.12, 9, 0.4], 'line-width': 0.8, 'line-dasharray': [2, 2] } });
      map.addLayer({
        id: 'dots',
        type: 'circle',
        source: 'pts',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, ['*', ['get', 'r'], 0.5], 7, ['*', ['get', 'r'], 0.8], 9, ['*', ['get', 'r'], 1.3], 11, ['*', ['get', 'r'], 1.8]],
          'circle-color': ['case', ['>', ['get', 'n'], 0], P.dot, P.dotEmpty],
          'circle-opacity': 0.82,
          'circle-stroke-color': P.dotStroke,
          'circle-stroke-width': 1.2,
        },
      });
      map.addLayer({
        id: 'sel',
        type: 'circle',
        source: 'pts',
        filter: ['==', ['get', 'id'], ''],
        paint: { 'circle-radius': 12, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': P.sel, 'circle-stroke-width': 2 },
      });
      map.on('click', 'dots', (e) => {
        const id = e.features?.[0]?.properties?.id as string | undefined;
        if (id) api.onSelect(id);
      });
      map.on('mouseenter', 'dots', () => (map.getCanvas().style.cursor = 'pointer'));
      map.on('mouseleave', 'dots', () => (map.getCanvas().style.cursor = ''));

      api.setCounts = (cn, pn, cap) => {
        current = cn;
        (map.getSource('pts') as maplibregl.GeoJSONSource).setData(pts(cn, cap));
        for (const p of provinces) {
          const b = badges.get(p.id)!;
          const n = pn.get(p.id) ?? 0;
          b.hidden = n === 0;
          b.textContent = `${p.name} ${n}`;
        }
        for (const [id, b] of labels) b.classList.toggle('empty', !(cn.get(id) ?? 0));
        placeLabels();
      };
      api.setTheme = (t) => {
        theme = t;
        applyTheme(map, t, online);
        const Q = PALETTE[t];
        map.setPaintProperty('area-fill', 'fill-color', Q.area);
        map.setPaintProperty('area-line', 'line-color', Q.area);
        map.setPaintProperty('dots', 'circle-color', ['case', ['>', ['get', 'n'], 0], Q.dot, Q.dotEmpty]);
        map.setPaintProperty('dots', 'circle-stroke-color', Q.dotStroke);
        map.setPaintProperty('sel', 'circle-stroke-color', Q.sel);
      };
      api.select = (id) => {
        selected = id;
        map.setFilter('sel', ['==', ['get', 'id'], id ?? '']);
        for (const [k, b] of labels) b.classList.toggle('sel', k === selected);
      };
      api.fly = (lat, lon) => {
        const wide = innerWidth >= 800;
        map.flyTo({
          center: [lon, lat],
          zoom: Math.max(map.getZoom(), 8),
          padding: wide
            ? { left: 404, top: 0, bottom: barH(), right: 0 }
            : { bottom: barH() + (document.getElementById('panel')?.offsetHeight ?? innerHeight * 0.4), top: 56, left: 0, right: 0 },
          essential: false,
        });
      };
      placeLabels();
      onBackground(false);
      addTiles(map, theme);
      resolve(api);
    }
  });
}
