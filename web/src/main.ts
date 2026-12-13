import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { ADS_ENABLED, GEOLOCATION_ENABLED, YEAR_MAX, YEAR_MIN } from './config';
import { loadCounties, loadCounts, loadEvents, loadSearch, loadStats, validId } from './data';
import type { AtlasMap } from './map';
import { indexedPlace, setupSearch, type Place } from './search';
import { evidence, lunarDate, relationNote, roles, sourceLink, summaryLabel } from './records.mjs';
import type { Theme } from './basemap';
import { AdSlot, AffiliateLayer } from './monetize';
import { CATEGORIES, CAT_COLOR, type Category, type Counts, type County, type King, type Province, type SillokEvent } from './types';

registerSW({ immediate: true });

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function h(tag: string, cls = '', text = ''): HTMLElement {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
}

type RecordView = {
  kind: 'county' | 'province' | 'today';
  id: string;
  fly?: boolean;
  alias?: string;
  events?: SillokEvent[];
  failed?: boolean;
};
type View = RecordView | { kind: 'list' };

const state = {
  y1: YEAR_MIN,
  y2: YEAR_MAX,
  category: null as Category | null,
  rel: false,
  view: null as View | null,
};

let counties: County[] = [];
let provinces: Province[] = [];
let kings: King[] = [];
const places = new Map<string, Place>();
let counts: Counts = { cats: [], c: {}, p: {} };
let atlas: AtlasMap | undefined;
let haveCounts = false;

const passes = (e: SillokEvent) =>
  e.year >= state.y1 && e.year <= state.y2 && (!state.category || state.category === e.category) && (state.rel || e.role === 'occurred');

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
  if (!atlas || !haveCounts) return;
  const filter = state.category ? counts.cats.indexOf(state.category) : null;
  const sum = (rows: Counts['c'][string] | undefined) => {
    let n = 0;
    for (const [y, c, occ, k] of rows ?? []) if (y >= state.y1 && y <= state.y2 && (filter === null || filter === c) && (state.rel || occ)) n += k;
    return n;
  };
  const cn = new Map(counties.map((c) => [c.id, sum(counts.c[c.id])]));
  try {
    atlas.setCounts(cn, new Map(provinces.map((p) => [p.id, sum(counts.p[p.id])])), cap());
  } catch {
    stopMap();
  }
}

let pending = false;
function refresh() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    shown = PAGE;
    if (state.view?.kind !== 'list') {
      renderPanel();
      $('panel-body').scrollTop = 0;
    }
    renderYearLabel();
    recount();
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

function buildEra() {
  const strip = $('era');
  const span = YEAR_MAX - YEAR_MIN;
  strip.replaceChildren();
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
  renderYearLabel();
}

function buildBar() {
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
    const b = button(c, () => chooseCategory(c), 'chip');
    b.style.setProperty('--c', CAT_COLOR[c]);
    b.setAttribute('aria-pressed', 'false');
    cats.appendChild(b);
  }
  $('all-cats').onclick = () => chooseCategory(null);
  $('reset').onclick = resetFilters;
}

function button(label: string, click: () => void, cls = '') {
  const b = h('button', cls, label) as HTMLButtonElement;
  b.type = 'button';
  b.onclick = click;
  return b;
}

function chooseCategory(c: Category | null) {
  state.category = c;
  $('cats').querySelectorAll('button').forEach(b => {
    const on = c ? b.textContent === c : b.id === 'all-cats';
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  refresh();
}

function resetFilters() {
  stopPlay();
  state.y1 = YEAR_MIN;
  state.y2 = YEAR_MAX;
  state.rel = false;
  $('btn-rel').setAttribute('aria-pressed', 'false');
  syncUrl();
  syncSliders();
  chooseCategory(null);
  $('cats').scrollLeft = 0;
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
    state.y1 = Math.min(YEAR_MAX, state.y1 + 2);
    state.y2 = Math.min(YEAR_MAX, state.y2 + 2);
    syncSliders();
    refresh();
  }, 350);
  syncSliders();
  refresh();
}

function eventNode(e: SillokEvent, place?: Place, linkPlace = false): HTMLElement {
  const li = h('li', 'ev');
  const head = h('div', 'ev-h');
  head.append(h('span', 'ev-d', lunarDate(e)), h('span', 'ev-k', `${e.king} ${e.reign_year}년`));
  if (e.solar) head.append(h('span', 'ev-sol', '양력 ' + e.solar));
  const cat = h('span', 'cat', e.category);
  cat.style.setProperty('--c', CAT_COLOR[e.category]);
  const tags = h('div', 'ev-tags');
  tags.append(cat, h('span', 'rel', roles[e.role]));
  if (e.confidence < 0.6) tags.append(h('span', 'guess', '위치 추정'));
  if (linkPlace && place) tags.append(button(place.name + ' ›', () => selectPlace(place.id), 'place'));
  li.append(head, tags, h('div', 'ev-t', e.title));
  const term = evidence(e, place);
  if (term && place) li.append(h('p', 'evidence', `지명 색인 ‘${term}’ · ${place.name}`));
  if (e.summary?.trim()) {
    li.append(h('div', 'ai', summaryLabel), h('p', 'ev-s', e.summary));
  }
  const foot = h('div', 'ev-f');
  foot.append(h('span', 'conf', `지역 판정 신뢰도 ${Math.round(e.confidence * 100)}%`));
  const url = sourceLink(e.url);
  if (url) {
    const a = h('a', '', '조선왕조실록 원문 ↗') as HTMLAnchorElement;
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.setAttribute('aria-label', e.title + ' · 조선왕조실록 원문 (새 창)');
    foot.append(a);
  }
  li.append(foot);
  return li;
}

const PAGE = 100;
let shown = PAGE;
function directory(body: HTMLElement) {
  const all = [...places.values()];
  if (!all.length) {
    body.append(h('p', 'none', unavailable() || '목록에 등록된 지역이 없습니다.'));
    return;
  }
  body.append(h('p', 'sub', '도 이름을 펼쳐 고을을 고르거나 도 단위 기록을 보세요.'));
  const group = (name: string, members: Place[], province?: Place) => {
    const section = h('details', 'group');
    section.append(h('summary', '', name + ' · 고을 ' + members.length));
    if (province) section.append(button(name + ' 기록 보기', () => selectPlace(province.id), 'province'));
    const grid = h('div', 'towns');
    for (const c of members) grid.append(button(c.name, () => selectPlace(c.id)));
    section.append(grid);
    body.append(section);
  };
  const towns = all.filter(p => p.id.startsWith('c-'));
  for (const p of all.filter(p => p.id.startsWith('p-'))) {
    if (!counties.length) body.append(button(p.name + ' 기록 보기', () => selectPlace(p.id), 'province'));
    else group(p.name, towns.filter(c => c.province === p.name), p);
  }
  const other = towns.filter(c => !provinces.some(p => p.name === c.province));
  if (other.length) group('전체', other);
}

function renderPanel() {
  const panel = $('panel');
  const body = $('panel-body');
  const v = state.view;
  panel.hidden = !v;
  const feedback = $('result-status');
  feedback.textContent = '';
  body.replaceChildren();
  if (!v) return;
  const head = h('div', 'ph');
  body.append(head);
  body.setAttribute('aria-busy', 'false');
  if (v.kind === 'list') {
    head.append(h('h2', '', '고을과 도'));
    directory(body);
    return;
  }
  const meta = places.get(v.id);
  const title = v.kind === 'today' ? '오늘 ' + v.id : meta?.name ?? (v.kind === 'county' ? '고을 기록' : '도 기록');
  head.append(h('h2', '', title));
  if (v.kind === 'today') head.append(h('small', '', '양력 기준 · 선정 기사'));
  if (meta) {
    head.append(h('small', '', meta.hanja));
    if (v.alias) head.append(h('small', '', '검색 별칭 ‘' + v.alias + '’'));
    if (meta.province) head.append(h('div', 'sub', [meta.province, meta.modern].filter(Boolean).join(' · ')));
    if (v.kind === 'province') head.append(h('div', 'sub', '도 단위로 분류한 기록만 보여 줍니다.'));
  }
  function message(text: string) {
    feedback.textContent = title + ' ' + text;
    body.append(h('p', 'none', text));
  }
  if (v.failed) {
    message('기록을 불러오지 못했습니다.');
    body.append(button('기록 다시 불러오기', () => openRecords(v), 'retry'));
    return;
  }
  if (!v.events) {
    body.setAttribute('aria-busy', 'true');
    message('기록을 불러오는 중입니다.');
    return;
  }
  const events = v.events.filter(passes);
  if (!events.length) {
    message(v.events.length ? '선택한 조건에 맞는 기록이 없습니다.' : '등록된 기록이 없습니다.');
    if (v.events.length) body.append(button('조건 초기화', () => {
      resetFilters();
      $('panel-body').focus();
    }, 'retry'));
    return;
  }
  const total = events.length;
  const count = `${total}건 · 오래된 순`;
  feedback.textContent = title + ' ' + count;
  const details = h('details', 'help');
  details.append(h('summary', '', '지역 판정 안내'), h('p', '', relationNote + ' 신뢰도는 기사와 지역을 연결한 판정의 추정치입니다.'));
  const info = h('div', 'cnt');
  info.append(h('span', '', count), details);
  body.append(info);
  const list = h('ol', 'evs');
  events.slice(0, shown).forEach((e, i) => {
    const place = meta ?? places.get(e.county_id ?? e.province_id ?? '');
    list.append(eventNode(e, place, v.kind === 'today'));
    if (ADS_ENABLED && (i + 1) % 10 === 0) {
      const ad = AdSlot('list');
      if (ad) list.append(ad);
    }
  });
  body.append(list);
  if (total > shown) {
    body.append(button('더보기', () => {
      const start = shown;
      shown += PAGE;
      renderPanel();
      const next = body.querySelectorAll<HTMLElement>('.ev')[start];
      next.tabIndex = -1;
      next.focus();
    }, 'more'));
  }
  const foot = AdSlot('footer');
  if (foot) body.append(foot);
}

function setView(v: View | null, focus = true) {
  stopPlay();
  state.view = v;
  shown = PAGE;
  $('panel').classList.remove('tall', 'peek');
  $('grip').setAttribute('aria-label', '펼치기');
  renderPanel();
  $('panel-body').scrollTop = 0;
  if (focus) (v ? $('panel') : $('btn-list')).focus({ preventScroll: true });
  if (v?.kind === 'today' || v?.kind === 'list') $<HTMLInputElement>('q').value = '';
  syncUrl();
}

function syncUrl() {
  const v = state.view;
  const q = new URLSearchParams();
  if (v?.kind === 'county') q.set('c', v.id);
  if (v?.kind === 'province') q.set('p', v.id);
  if (q.size && state.rel) q.set('rel', '1');
  history.replaceState(null, '', q.size ? '?' + q : location.pathname);
}

function syncMap() {
  if (!atlas) return;
  try {
    updateSelection(atlas);
  } catch {
    stopMap();
  }
}

function updateSelection(map: AtlasMap) {
  const v = state.view;
  const id = v?.kind === 'county' ? v.id : null;
  map.select(id);
  const c = id && counties.find(c => c.id === id);
  if (c && v?.kind === 'county' && v.fly) map.fly(c.lat, c.lon);
}

async function openRecords({ kind, id, fly, alias }: RecordView, focus = true) {
  const view: RecordView = { kind, id, fly, alias };
  setView(view, focus);
  // 지도가 느리거나 사라져도 기록 요청과 화면 갱신은 독립적이다.
  try {
    const pending = loadEvents(kind, id);
    syncMap();
    view.events = await pending;
  } catch {
    view.failed = true;
  }
  // 이전 응답은 캐시에만 남긴다. 닫거나 다른 곳을 선택한 뒤의 화면은 건드리지 않는다.
  if (state.view === view) renderPanel();
}

function selectPlace(id: string, { fly = true, focus = true, alias }: { fly?: boolean; focus?: boolean; alias?: string } = {}) {
  if (!validId(id)) return;
  if (fly && focus) $<HTMLInputElement>('q').value = places.get(id)?.name ?? '';
  void openRecords({ kind: id.startsWith('c-') ? 'county' : 'province', id, fly, alias }, focus);
}

function openToday() {
  const d = new Date();
  const id = `${String(d.getMonth()+1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  void openRecords({ kind: 'today', id });
}

// 지도 색: 옛 지도(사용자 선택) > 기기 다크 모드 > 밝은 지도
const STYLE_KEY = 'sillok-map-style';
const dark = matchMedia('(prefers-color-scheme: dark)');
let old = false;
try { old = localStorage.getItem(STYLE_KEY) === 'old'; } catch { /* 저장을 차단한 브라우저 */ }
const theme = (): Theme => (old ? 'old' : dark.matches ? 'dark' : 'light');
const THEME_COLOR: Record<Theme, string> = { light: '#f4f3ef', dark: '#1c1c1e', old: '#efe4c6' };
function paintTheme() {
  const t = theme();
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[t]);
  try { atlas?.setTheme(t); } catch { stopMap(); }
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
  let dragged = false;
  grip.addEventListener('click', e => {
    if (!dragged || !e.detail) go(stage() === 1 ? 2 : 1);
  });
  grip.addEventListener('pointercancel', () => { y0 = null; });
  grip.addEventListener('pointerdown', (e) => {
    dragged = false;
    y0 = e.clientY;
    grip.setPointerCapture(e.pointerId);
  });
  grip.addEventListener('pointerup', (e) => {
    if (y0 === null) return;
    const dy = e.clientY - y0;
    y0 = null;
    if (dy < -30) go(Math.min(2, stage() + 1));
    else if (dy > 30) go(Math.max(0, stage() - 1));
    dragged = Math.abs(dy) > 30;
  });
}

// 지도 없이도 도별 기록이나 전체 목록으로 바로 들어갈 수 있다.
function showGuide() {
  const guide = $('guide');
  const actions = $('guide-actions');
  guide.hidden = !['error', 'unavailable'].includes($('map').dataset.state ?? '');
  if (guide.hidden) return;
  $('guide-text').textContent = places.size ? '도 단위 기록을 보거나 목록에서 고을을 골라 보세요.'
    : unavailable() || '등록된 지역이 없습니다.';
  actions.replaceChildren();
  for (const p of places.values()) {
    if (p.id.startsWith('p-')) actions.append(button(p.name, () => selectPlace(p.id), 'province'));
  }
  if (places.size) actions.append(button('전체 고을 목록', () => $('btn-list').click(), 'province'));
}

function mapStatus(status: 'loading' | 'error' | 'ready' | 'fallback' | 'unavailable') {
  $('map').dataset.state = status;
  $('map-notice').hidden = status === 'unavailable';
  $('retry-map').hidden = status !== 'error';
  $('btn-style').hidden = status === 'error' || status === 'unavailable';
  $('map-status').textContent = {
    loading: '지도 준비 중 · 검색과 목록을 먼저 이용하세요.',
    error: '지도를 열지 못했습니다. 목록에서 고을을 고르세요.',
    ready: '점은 치소(관아) · 크기는 기록 수 · 원은 추정 범위',
    fallback: '기본 지도 · 점은 치소(관아) · 원은 추정 범위',
    unavailable: '',
  }[status];
  showGuide();
}

let activeMap: AbortController | undefined;
function stopMap() {
  atlas = undefined;
  activeMap?.abort();
  $('map').replaceChildren();
  mapStatus('error');
}

async function startMap() {
  const root = $('map');
  const controller = new AbortController();
  activeMap = controller;
  mapStatus('loading');
  const timeout = setTimeout(stopMap, 15000);
  try {
    const { createMap } = await import('./map');
    if (controller.signal.aborted) return;
    const map = await createMap(root, counties, provinces, theme(), controller.signal,
      online => mapStatus(online ? 'ready' : 'fallback'));
    if (controller.signal.aborted) return;
    atlas = map;
    map.onSelect = map.onProvince = id => selectPlace(id);
    AffiliateLayer(map.map, $('app'));
    map.setTheme(theme());
    recount();
    syncMap();
  } catch {
    if (!controller.signal.aborted) stopMap();
  } finally {
    clearTimeout(timeout);
  }
}

const failed = new Set<string>();
const loading = new Set<string>();
function unavailable() {
  if (places.size) return '';
  if (loading.has('지역 목록') || loading.has('검색 색인')) return '지역 목록을 불러오는 중입니다.';
  if (failed.size) return '지역 목록을 불러오지 못했습니다. 자료를 다시 불러오세요.';
  return '';
}

function setupData() {
  const redrawSearch = setupSearch(places, (id, alias) => selectPlace(id, { alias }), unavailable);
  const resources: Record<string, () => Promise<void>> = {
    '지역 목록': async () => {
      ({ counties, provinces } = await loadCounties());
      for (const c of [...counties, ...provinces]) places.set(c.id, c);
      if (counties.length || provinces.length) void startMap();
      else mapStatus('unavailable');
    },
    '검색 색인': async () => {
      const index = await loadSearch();
      if (!counties.length) for (const item of index) places.set(item.id, indexedPlace(item));
    },
    '지도 집계': async () => {
      counts = await loadCounts();
      haveCounts = true;
      recount();
    },
    '재위 연도': async () => {
      kings = (await loadStats()).kings;
      buildEra();
    },
  };
  async function load(name: string) {
    if (loading.has(name)) return;
    failed.delete(name);
    loading.add(name);
    try {
      await resources[name]();
    } catch {
      failed.add(name);
      if (name === '지역 목록') mapStatus('unavailable');
    } finally {
      loading.delete(name);
      $('data-notice').hidden = !failed.size;
      $('data-status').textContent = failed.size ? [...failed].join(' · ') + ' 불러오기 실패' : '';
      if (name === '지역 목록' || (name === '검색 색인' && !counties.length)) {
        showGuide();
        redrawSearch();
        if (state.view) renderPanel();
      }
    }
  }
  $('retry-data').onclick = () => {
    $('data-notice').hidden = true;
    [...failed].forEach(load);
    showGuide();
    redrawSearch();
    if (state.view?.kind === 'list') renderPanel();
  };
  Object.keys(resources).forEach(load);
}

function init() {
  paintTheme();
  buildBar();
  buildEra();
  setupSheet();
  $('play').onclick = togglePlay;
  $('btn-today').onclick = openToday;
  $('btn-list').onclick = () => {
    setView({ kind: 'list' });
    syncMap();
  };
  $('btn-rel').onclick = () => {
    state.rel = !state.rel;
    $('btn-rel').setAttribute('aria-pressed', String(state.rel));
    syncUrl();
    refresh();
  };
  $('retry-map').onclick = startMap;
  $('close').onclick = () => {
    setView(null);
    syncMap();
  };
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !e.isComposing && state.view) $('close').click();
  });
  const styleBtn = $('btn-style');
  styleBtn.setAttribute('aria-pressed', String(old));
  styleBtn.onclick = () => {
    old = !old;
    try { localStorage.setItem(STYLE_KEY, old ? 'old' : 'now'); } catch { /* 현재 탭에만 적용 */ }
    styleBtn.setAttribute('aria-pressed', String(old));
    paintTheme();
  };
  dark.addEventListener('change', paintTheme);

  if (GEOLOCATION_ENABLED) {
    const b = button('내 위치', async () => {
      const { nearestCounty } = await import('./locate');
      const c = await nearestCounty(counties);
      if (c) selectPlace(c.id, { fly: false });
    }, 'pill glass');
    b.id = 'btn-loc';
    b.title = '위치는 이 기기에서만 쓰며 저장·전송하지 않음(지도도 옮기지 않음)';
    $('top').appendChild(b);
  }

  const bar = $('bar');
  const setBar = () => document.documentElement.style.setProperty('--bar-h', bar.offsetHeight + 'px');
  new ResizeObserver(setBar).observe(bar);
  setBar();
  const notices = $('notices');
  const sizeNotices = () => document.documentElement.style.setProperty('--notice-h', notices.offsetHeight + 'px');
  new ResizeObserver(sizeNotices).observe(notices);
  sizeNotices();
  setupData();
  const params = new URLSearchParams(location.search);
  if (params.get('rel') === '1') {
    state.rel = true;
    $('btn-rel').setAttribute('aria-pressed', 'true');
  }
  const first = params.get('c') || params.get('p');
  if (first) selectPlace(first, { focus: false });
  document.documentElement.dataset.ready = '';
}

init();
