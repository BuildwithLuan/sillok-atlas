import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { ADS_ENABLED, GEOLOCATION_ENABLED, YEAR_MAX, YEAR_MIN } from './config';
import { loadCounties, loadCounts, loadEvents, loadSearch, loadStats, loadToday } from './data';
import { createMap, type AtlasMap } from './map';
import type { Theme } from './basemap';
import { AdSlot, AffiliateLayer } from './monetize';
import { CATEGORIES, CAT_COLOR, type Category, type Counts, type County, type King, type Province, type SearchItem, type SillokEvent } from './types';

registerSW({ immediate: true });

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function h(tag: string, cls = '', text = ''): HTMLElement {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
}

const state = {
  y1: YEAR_MIN,
  y2: YEAR_MAX,
  cats: new Set<Category>(CATEGORIES),
  rel: false,
  view: null as { kind: 'county' | 'province'; id: string } | { kind: 'today' } | null,
};

let counties: County[] = [];
let provinces: Province[] = [];
let kings: King[] = [];
let search: SearchItem[] = [];
let counts: Counts = { cats: [], c: {}, p: {} };
let atlas: AtlasMap;
const countyById = new Map<string, County>();
const provinceById = new Map<string, Province>();
const loaded = new Map<string, SillokEvent[]>();

const passes = (e: SillokEvent) =>
  e.year >= state.y1 && e.year <= state.y2 && state.cats.has(e.category) && (state.rel || e.role === 'occurred');

let capRel: boolean | null = null;
let capVal = 1;
function cap(): number {
  if (capRel === state.rel) return capVal;
  capRel = state.rel;
  const v = counties
    .map((c) => (counts.c[c.id] ?? []).reduce((a, r) => a + (state.rel || r[2] ? r[3] : 0), 0))
    .filter((n) => n > 0)
    .sort((a, b) => a - b);
  capVal = v[Math.floor(v.length * 0.95)] ?? 1;
  return capVal;
}

function recount() {
  const cats = new Set(counts.cats.map((c, i) => (state.cats.has(c) ? i : -1)));
  const sum = (rows: Counts['c'][string] | undefined) => {
    let n = 0;
    for (const [y, c, occ, k] of rows ?? []) if (y >= state.y1 && y <= state.y2 && cats.has(c) && (state.rel || occ)) n += k;
    return n;
  };
  const cn = new Map(counties.map((c) => [c.id, sum(counts.c[c.id])]));
  atlas.setCounts(cn, new Map(provinces.map((p) => [p.id, sum(counts.p[p.id])])), cap());
}

let pending = false;
function refresh() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    recount();
    renderPanel();
    renderYearLabel();
  });
}

const kingAt = (y: number) => kings.findLast((k) => y >= k.start)?.name ?? '';

function renderYearLabel() {
  const a = kingAt(state.y1);
  const b = kingAt(state.y2);
  $('yl').textContent = `${state.y1}–${state.y2}`;
  $('yl').title = a === b ? a : `${a}~${b}`;
  const strip = $('era');
  const span = YEAR_MAX - YEAR_MIN;
  strip.querySelectorAll<HTMLElement>('i').forEach((el) => {
    const s = Number(el.dataset.s);
    const e = Number(el.dataset.e);
    el.classList.toggle('on', e >= state.y1 && s <= state.y2);
  });
  const win = strip.querySelector<HTMLElement>('b');
  if (win) {
    win.style.left = `${((state.y1 - YEAR_MIN) / span) * 100}%`;
    win.style.width = `${((state.y2 - state.y1) / span) * 100}%`;
  }
  const kn = $('kn');
  kn.textContent = a === b ? a : `${a}~${b}`;
}

function buildBar() {
  const strip = $('era');
  const span = YEAR_MAX - YEAR_MIN;
  for (const k of kings) {
    const i = h('i');
    i.dataset.s = String(k.start);
    i.dataset.e = String(k.end);
    i.title = `${k.name} ${k.start}–${k.end}`;
    i.style.left = `${((k.start - YEAR_MIN) / span) * 100}%`;
    i.style.width = `${((k.end - k.start) / span) * 100}%`;
    strip.appendChild(i);
  }
  strip.appendChild(h('b'));
  const kn = h('span', '');
  kn.id = 'kn';
  $('years').appendChild(kn);

  for (const id of ['y1', 'y2']) {
    const r = $<HTMLInputElement>(id);
    r.min = String(YEAR_MIN);
    r.max = String(YEAR_MAX);
    r.value = String(id === 'y1' ? state.y1 : state.y2);
    r.addEventListener('input', () => {
      stopPlay();
      if (id === 'y1') state.y1 = Math.min(Number(r.value), state.y2);
      else state.y2 = Math.max(Number(r.value), state.y1);
      syncSliders();
      refresh();
    });
  }

  const cats = $('cats');
  for (const c of CATEGORIES) {
    const b = h('button', 'chip on', c) as HTMLButtonElement;
    b.type = 'button';
    b.style.setProperty('--c', CAT_COLOR[c]);
    b.setAttribute('aria-pressed', 'true');
    b.addEventListener('click', () => {
      if (state.cats.has(c)) state.cats.delete(c);
      else state.cats.add(c);
      const on = state.cats.has(c);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
      refresh();
    });
    cats.appendChild(b);
  }
}

function syncSliders() {
  $<HTMLInputElement>('y1').value = String(state.y1);
  $<HTMLInputElement>('y2').value = String(state.y2);
}

let timer = 0;
function stopPlay() {
  if (!timer) return;
  clearInterval(timer);
  timer = 0;
  $('play').textContent = '▶';
  $('play').setAttribute('aria-label', '재생');
}
function togglePlay() {
  if (timer) return stopPlay();
  const width = state.y2 - state.y1 >= 400 ? 30 : state.y2 - state.y1;
  if (state.y2 - state.y1 >= 400 || state.y2 >= YEAR_MAX) {
    state.y1 = YEAR_MIN;
    state.y2 = YEAR_MIN + width;
  }
  $('play').textContent = '❚❚';
  $('play').setAttribute('aria-label', '정지');
  timer = window.setInterval(() => {
    if (state.y2 >= YEAR_MAX) return stopPlay();
    state.y1 += 2;
    state.y2 = Math.min(YEAR_MAX, state.y2 + 2);
    syncSliders();
    refresh();
  }, 350);
  syncSliders();
  refresh();
}

function eventNode(e: SillokEvent, withPlace?: string): HTMLElement {
  const low = e.confidence < 0.6;
  const li = h('li', 'ev' + (low ? ' low' : ''));
  const head = h('div', 'ev-h');
  head.appendChild(h('span', 'ev-d', `${e.date}${e.leap ? ' 閏' : ''}`));
  if (e.solar) head.appendChild(h('span', 'ev-sol', `양력 ${e.solar}`));
  head.appendChild(h('span', 'ev-k', `${e.king} ${e.reign_year}년`));
  const cat = h('span', 'cat', e.category);
  cat.style.setProperty('--c', CAT_COLOR[e.category]);
  head.appendChild(cat);
  if (low) head.appendChild(h('span', 'guess', '추정'));
  if (e.role !== 'occurred') head.appendChild(h('span', 'rel', e.role === 'reported' ? '보고' : '언급'));
  li.appendChild(head);
  if (withPlace) {
    const b = h('button', 'place', withPlace) as HTMLButtonElement;
    b.type = 'button';
    b.addEventListener('click', () => selectCounty(e.county_id!));
    li.appendChild(b);
  }
  li.appendChild(h('div', 'ev-t', e.title));
  if (e.summary) {
    const sm = h('p', 'ev-s', e.summary);
    sm.title = '원문을 모델이 요약(검수 전)';
    li.appendChild(sm);
  }
  const foot = h('div', 'ev-f');
  foot.appendChild(h('span', 'conf', `신뢰도 ${Math.round(e.confidence * 100)}`));
  const a = h('a', '', '원문') as HTMLAnchorElement;
  a.href = e.url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  foot.appendChild(a);
  li.appendChild(foot);
  return li;
}

const PAGE = 100;
let shown = PAGE;

function renderPanel() {
  const panel = $('panel');
  const body = $('panel-body');
  const v = state.view;
  if (!v) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;
  body.replaceChildren();
  let events: SillokEvent[] = [];
  const head = h('div', 'ph');
  if (v.kind === 'today') {
    const md = todayMd();
    head.appendChild(h('h2', '', `오늘 ${md}`));
    head.appendChild(h('small', '', '양력'));
    events = todayEvents;
  } else {
    const loadedEv = loaded.get(v.id);
    const meta = v.kind === 'county' ? countyById.get(v.id) : provinceById.get(v.id);
    if (!meta) return;
    head.appendChild(h('h2', '', meta.name));
    head.appendChild(h('small', '', meta.hanja));
    if (v.kind === 'county') {
      const c = meta as County;
      head.appendChild(h('div', 'sub', `${c.province} · ${c.modern}`));
    }
    events = (loadedEv ?? []).filter(passes);
  }
  body.appendChild(head);
  if (!events.length) {
    body.appendChild(h('p', 'none', '없음'));
    return;
  }
  const total = events.length;
  body.appendChild(h('div', 'cnt', `${total}건`));
  const list = h('ol', 'evs');
  events.slice(0, shown).forEach((e, i) => {
    const place = v.kind === 'today' && e.county_id ? countyById.get(e.county_id)?.name : v.kind === 'today' ? provinceById.get(e.province_id ?? '')?.name : undefined;
    list.appendChild(eventNode(e, place));
    if (ADS_ENABLED && (i + 1) % 10 === 0) {
      const ad = AdSlot('list');
      if (ad) list.appendChild(ad);
    }
  });
  body.appendChild(list);
  if (total > shown) {
    const more = h('button', 'more', '더보기') as HTMLButtonElement;
    more.type = 'button';
    more.addEventListener('click', () => {
      shown += PAGE;
      renderPanel();
    });
    body.appendChild(more);
  }
  const foot = AdSlot('footer');
  if (foot) body.appendChild(foot);
}

let todayEvents: SillokEvent[] = [];
const todayMd = () => {
  const d = new Date();
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function setView(v: typeof state.view) {
  state.view = v;
  shown = PAGE;
  $('panel').classList.remove('tall', 'peek');
  renderPanel();
  $('panel-body').scrollTop = 0;
  const q = new URLSearchParams();
  if (v?.kind === 'county') q.set('c', v.id);
  history.replaceState(null, '', q.size ? `?${q}` : location.pathname);
}

// fly=false: 지도를 움직이지 않는다(내 위치로 고를 때 지도 서버에 지역이 드러나지 않게)
async function selectCounty(id: string, fly = true) {
  const c = countyById.get(id);
  if (!c) return;
  stopPlay();
  if (!loaded.has(id)) loaded.set(id, await loadEvents('county', id));
  atlas.select(id);
  setView({ kind: 'county', id });
  if (fly) atlas.fly(c.lat, c.lon);
}

async function selectProvince(id: string) {
  const p = provinceById.get(id);
  if (!p) return;
  if (!loaded.has(id)) loaded.set(id, await loadEvents('province', id));
  atlas.select(null);
  setView({ kind: 'province', id });
}

async function openToday() {
  todayEvents = await loadToday(todayMd());
  atlas.select(null);
  setView({ kind: 'today' });
}

function setupSearch() {
  const q = $<HTMLInputElement>('q');
  const sug = $('sug');
  let items: County[] = [];
  const close = () => {
    sug.hidden = true;
  };
  const pick = (c: County) => {
    q.value = c.name;
    close();
    q.blur();
    selectCounty(c.id);
  };
  q.addEventListener('input', () => {
    const t = q.value.trim().toLowerCase();
    sug.replaceChildren();
    if (!t) return close();
    const hits = search
      .map((s) => {
        const terms = s.t.map((x) => x.toLowerCase());
        const rank = terms.some((x) => x.startsWith(t)) ? 0 : terms.some((x) => x.includes(t)) ? 1 : 2;
        return { id: s.id, rank };
      })
      .filter((x) => x.rank < 2)
      .sort((a, b) => a.rank - b.rank)
      .slice(0, 8);
    items = hits.map((x) => countyById.get(x.id)).filter((c): c is County => !!c);
    for (const c of items) {
      const li = h('li');
      const b = h('button', '', c.name) as HTMLButtonElement;
      b.type = 'button';
      b.appendChild(h('small', '', ` ${c.hanja} · ${c.modern}`));
      b.addEventListener('click', () => pick(c));
      li.appendChild(b);
      sug.appendChild(li);
    }
    if (!items.length) sug.appendChild(h('li', 'none', '없음'));
    sug.hidden = false;
  });
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && items[0]) pick(items[0]);
    if (e.key === 'Escape') close();
  });
  document.addEventListener('click', (e) => {
    if (!(e.target as HTMLElement).closest('#searchbox')) close();
  });
}

// 지도 색: 옛 지도(사용자 선택) > 기기 다크 모드 > 밝은 지도
const STYLE_KEY = 'sillok-map-style';
const dark = matchMedia('(prefers-color-scheme: dark)');
const oldMap = () => localStorage.getItem(STYLE_KEY) === 'old';
const theme = (): Theme => (oldMap() ? 'old' : dark.matches ? 'dark' : 'light');
const THEME_COLOR: Record<Theme, string> = { light: '#f4f3ef', dark: '#1c1c1e', old: '#efe4c6' };
function paintTheme() {
  const t = theme();
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[t]);
  atlas?.setTheme(t);
}

// 시트 3단: 접힘(peek)·보통·펼침(tall). 손잡이를 끌거나 누른다
function setupSheet() {
  const panel = $('panel');
  const grip = $('grip');
  const stages = ['peek', '', 'tall'];
  const stage = () => (panel.classList.contains('tall') ? 2 : panel.classList.contains('peek') ? 0 : 1);
  const go = (i: number) => {
    panel.classList.remove('tall', 'peek');
    if (stages[i]) panel.classList.add(stages[i]);
    grip.setAttribute('aria-label', i === 2 ? '줄이기' : '펼치기');
  };
  let y0: number | null = null;
  grip.addEventListener('pointerdown', (e) => {
    y0 = e.clientY;
    grip.setPointerCapture(e.pointerId);
  });
  grip.addEventListener('pointerup', (e) => {
    if (y0 === null) return;
    const dy = e.clientY - y0;
    y0 = null;
    if (dy < -30) go(Math.min(2, stage() + 1));
    else if (dy > 30) go(Math.max(0, stage() - 1));
    else go(stage() === 1 ? 2 : 1);
  });
}

async function init() {
  paintTheme();
  const [cdata, stats, idx, cn] = await Promise.all([loadCounties(), loadStats(), loadSearch(), loadCounts()]);
  if (!cdata) {
    $('map').textContent = '데이터 없음';
    return;
  }
  ({ counties, provinces } = cdata);
  kings = stats?.kings ?? [];
  search = idx;
  if (cn) counts = cn;
  counties.forEach((c) => countyById.set(c.id, c));
  provinces.forEach((p) => provinceById.set(p.id, p));

  buildBar();
  syncSliders();
  setupSearch();
  atlas = await createMap($('map'), counties, provinces, theme());
  atlas.onSelect = selectCounty;
  atlas.onProvince = selectProvince;
  AffiliateLayer(atlas.map, $('app'));
  recount();
  renderYearLabel();

  $('play').addEventListener('click', togglePlay);
  $('btn-today').addEventListener('click', openToday);
  $('btn-rel').addEventListener('click', () => {
    state.rel = !state.rel;
    $('btn-rel').setAttribute('aria-pressed', String(state.rel));
    refresh();
  });
  $('close').addEventListener('click', () => {
    atlas.select(null);
    setView(null);
  });
  setupSheet();
  const styleBtn = $('btn-style');
  styleBtn.setAttribute('aria-pressed', String(oldMap()));
  styleBtn.addEventListener('click', () => {
    localStorage.setItem(STYLE_KEY, oldMap() ? 'now' : 'old');
    styleBtn.setAttribute('aria-pressed', String(oldMap()));
    paintTheme();
  });
  dark.addEventListener('change', paintTheme);

  if (GEOLOCATION_ENABLED) {
    const { nearestCounty } = await import('./locate');
    const b = h('button', '', '내 위치') as HTMLButtonElement;
    b.id = 'btn-loc';
    b.type = 'button';
    b.title = '위치는 이 기기에서만 쓰며 저장·전송하지 않음(지도도 옮기지 않음)';
    b.addEventListener('click', async () => {
      const c = await nearestCounty(counties);
      if (c) selectCounty(c.id, false);
    });
    b.className = 'pill glass';
    $('top').appendChild(b);
  }

  const bar = $('bar');
  const setBar = () => document.documentElement.style.setProperty('--bar-h', `${bar.offsetHeight}px`);
  new ResizeObserver(setBar).observe(bar);
  setBar();

  const first = new URLSearchParams(location.search).get('c');
  if (first) selectCounty(first);
  document.documentElement.dataset.ready = '';
}

init();
