import type { Counts, County, Province, SearchItem, SillokEvent, Stats } from './types';

const base = import.meta.env.BASE_URL + 'data/';

async function get<T>(path: string): Promise<T | null> {
  try {
    const r = await fetch(base + path);
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

export const loadCounties = () => get<{ counties: County[]; provinces: Province[] }>('counties.json');
export const loadCounts = () => get<Counts>('counts.json');
export const loadStats = () => get<Stats>('stats.json');
export const loadSearch = async () => (await get<{ items: SearchItem[] }>('search-index.json'))?.items ?? [];
export const loadToday = async (md: string) => (await get<{ events: SillokEvent[] }>(`today/${md}.json`))?.events ?? [];

const cache = new Map<string, Promise<SillokEvent[]>>();

export function loadEvents(kind: 'county' | 'province', id: string): Promise<SillokEvent[]> {
  const key = `${kind}/${id}`;
  let p = cache.get(key);
  if (!p) {
    p = get<{ events: SillokEvent[] }>(`${key}.json`).then((d) => d?.events ?? []);
    cache.set(key, p);
  }
  return p;
}
