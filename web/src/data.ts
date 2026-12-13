import { CATEGORIES, type Counts, type County, type Province, type SearchItem, type SillokEvent, type Stats } from './types';
import { compareRecords } from './records.mjs';

const base = import.meta.env.BASE_URL + 'data/';
export const validId = (id: string) => /^[cp]-[a-z0-9-]+$/.test(id);

// 오류 응답이 브라우저나 기존 서비스 워커에 남았으면 재시도는 새 요청으로 보낸다.
const retry = new Set<string>();
async function get<T>(path: string, valid: (data: T) => boolean): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 10000);
  try {
    const again = retry.has(path);
    const metadata = !path.includes('/');
    const r = await fetch(base + path + (again && metadata ? '?retry=1' : ''), {
      signal: controller.signal, cache: again ? 'reload' : 'default',
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const data: T = await r.json();
    if (!data || !valid(data)) throw new Error('자료 형식 오류');
    retry.delete(path);
    return data;
  } catch (error) {
    retry.add(path);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

const strings = (xs: string[]) => Array.isArray(xs) && xs.every(x => typeof x === 'string');
const place = (p: Province) => p && validId(p.id) && !!p.name && strings([p.name, p.hanja])
  && Number.isFinite(p.lat) && Number.isFinite(p.lon);
export const loadCounties = () => get<{ counties: County[]; provinces: Province[] }>('counties.json', d =>
  Array.isArray(d.counties) && d.counties.every(c => place(c) && c.id.startsWith('c-') && strings(c.aliases)
    && strings([c.short, c.modern, c.province]) && Number.isFinite(c.radius_km))
  && Array.isArray(d.provinces) && d.provinces.every(p => place(p) && p.id.startsWith('p-')));
const countRows = (group: Counts['c']) => group && typeof group === 'object' && !Array.isArray(group)
  && Object.values(group).every(rows => Array.isArray(rows) && rows.every(r => Array.isArray(r) && r.length === 4 && r.every(Number.isFinite)));
export const loadCounts = () => get<Counts>('counts.json', d => strings(d.cats) && countRows(d.c) && countRows(d.p));
export const loadStats = () => get<Stats>('stats.json', d => Array.isArray(d.kings) && d.kings.every(k =>
  k && typeof k.name === 'string' && Number.isFinite(k.start) && Number.isFinite(k.end)));
export const loadSearch = async () => (await get<{ items: SearchItem[] }>('search-index.json', d =>
  Array.isArray(d.items) && d.items.every(s => s && validId(s.id) && strings(s.t) && !!s.t[0]))).items;

const cache = new Map<string, Promise<SillokEvent[]>>();
const event = (e: SillokEvent) => e && strings([e.id, e.date, e.king, e.title, e.url]) && Number.isFinite(e.year)
  && typeof e.leap === 'boolean' && Number.isFinite(e.confidence) && CATEGORIES.includes(e.category)
  && ['occurred', 'reported', 'mentioned'].includes(e.role) && (e.summary == null || typeof e.summary === 'string');

export function loadEvents(kind: 'county' | 'province' | 'today', id: string) {
  const key = kind + '/' + id;
  let promise = cache.get(key);
  if (!promise) {
    promise = get<{ events: SillokEvent[]; id?: string; md?: string }>(key + '.json', d =>
      (d.id ?? d.md ?? id) === id && Array.isArray(d.events) && d.events.every(event))
      .then(d => d.events.sort(compareRecords))
      .catch(error => {
        cache.delete(key);
        throw error;
      });
    cache.set(key, promise);
  }
  return promise;
}
