import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data');
const big = process.argv.includes('--big');
if (existsSync(join(out, 'counties.json')) && !process.argv.includes('--force')) {
  const v = JSON.parse(readFileSync(join(out, 'counties.json'), 'utf8')).version ?? '';
  if (!v.includes('mock')) {
    console.error('실데이터가 있어 중단함 (덮어쓰려면 --force)');
    process.exit(1);
  }
}
let seed = 20261208;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (a) => a[int(0, a.length - 1)];

const PROV = [
  ['p-gyeonggi', '경기도', '京畿道', 37.5, 127.2],
  ['p-chungcheong', '충청도', '忠淸道', 36.6, 127.0],
  ['p-jeolla', '전라도', '全羅道', 35.3, 127.0],
  ['p-gyeongsang', '경상도', '慶尙道', 35.9, 128.7],
  ['p-gangwon', '강원도', '江原道', 37.7, 128.3],
  ['p-hwanghae', '황해도', '黃海道', 38.4, 125.9],
  ['p-pyeongan', '평안도', '平安道', 39.8, 125.6],
  ['p-hamgyeong', '함경도', '咸鏡道', 41.0, 128.5],
];

const C = [
  ['hoedeok', '회덕현', '懷德縣', '충청도', 36.346, 127.416, '대전광역시 대덕구 일대'],
  ['gongju', '공주목', '公州牧', '충청도', 36.456, 127.125, '충청남도 공주시'],
  ['gyeongju', '경주부', '慶州府', '경상도', 35.84, 129.21, '경상북도 경주시'],
  ['jeju', '제주목', '濟州牧', '전라도', 33.51, 126.52, '제주특별자치도 제주시'],
  ['uiju', '의주부', '義州府', '평안도', 40.2, 124.53, '평안북도 의주군'],
  ['dongnae', '동래부', '東萊府', '경상도', 35.2, 129.08, '부산광역시 동래구 일대'],
  ['hanseong', '한성부', '漢城府', '경기도', 37.57, 126.98, '서울특별시 종로구 일대'],
  ['gaeseong', '개성부', '開城府', '경기도', 37.97, 126.55, '황해북도 개성시'],
  ['suwon', '수원부', '水原府', '경기도', 37.26, 127.03, '경기도 수원시'],
  ['ganghwa', '강화부', '江華府', '경기도', 37.75, 126.49, '인천광역시 강화군'],
  ['cheongju', '청주목', '淸州牧', '충청도', 36.64, 127.49, '충청북도 청주시'],
  ['chungju', '충주목', '忠州牧', '충청도', 36.99, 127.93, '충청북도 충주시'],
  ['jeonju', '전주부', '全州府', '전라도', 35.82, 127.15, '전북특별자치도 전주시'],
  ['naju', '나주목', '羅州牧', '전라도', 35.02, 126.71, '전라남도 나주시'],
  ['namwon', '남원부', '南原府', '전라도', 35.41, 127.39, '전북특별자치도 남원시'],
  ['gwangju', '광주목', '光州牧', '전라도', 35.16, 126.85, '광주광역시'],
  ['suncheon', '순천부', '順天府', '전라도', 34.95, 127.49, '전라남도 순천시'],
  ['jindo', '진도군', '珍島郡', '전라도', 34.49, 126.26, '전라남도 진도군'],
  ['daegu', '대구부', '大邱都護府', '경상도', 35.87, 128.6, '대구광역시'],
  ['andong', '안동부', '安東府', '경상도', 36.57, 128.73, '경상북도 안동시'],
  ['sangju', '상주목', '尙州牧', '경상도', 36.41, 128.16, '경상북도 상주시'],
  ['jinju', '진주목', '晋州牧', '경상도', 35.19, 128.08, '경상남도 진주시'],
  ['ulsan', '울산부', '蔚山府', '경상도', 35.54, 129.31, '울산광역시'],
  ['gimhae', '김해부', '金海府', '경상도', 35.23, 128.88, '경상남도 김해시'],
  ['gangneung', '강릉부', '江陵府', '강원도', 37.75, 128.9, '강원특별자치도 강릉시'],
  ['wonju', '원주목', '原州牧', '강원도', 37.34, 127.95, '강원특별자치도 원주시'],
  ['chuncheon', '춘천부', '春川府', '강원도', 37.88, 127.73, '강원특별자치도 춘천시'],
  ['pyeongyang', '평양부', '平壤府', '평안도', 39.02, 125.75, '평양직할시'],
  ['anju', '안주목', '安州牧', '평안도', 39.61, 125.65, '평안남도 안주시'],
  ['yeongbyeon', '영변부', '寧邊府', '평안도', 40.2, 125.78, '평안북도 영변군'],
  ['hamheung', '함흥부', '咸興府', '함경도', 39.92, 127.54, '함경남도 함흥시'],
  ['gyeongseong', '경성부', '鏡城府', '함경도', 41.59, 129.66, '함경북도 김책시'],
  ['gyeongwon', '경원부', '慶源府', '함경도', 42.82, 129.74, '함경북도 경원군'],
  ['hoeryeong', '회령부', '會寧府', '함경도', 42.54, 129.74, '함경북도 회령시'],
  ['haeju', '해주목', '海州牧', '황해도', 38.04, 125.71, '황해남도 해주시'],
  ['hwangju', '황주목', '黃州牧', '황해도', 38.65, 125.78, '황해북도 황주군'],
  ['haenam', '해남현', '海南縣', '전라도', 34.57, 126.6, '전라남도 해남군'],
  ['yeongam', '영암군', '靈巖郡', '전라도', 34.8, 126.7, '전라남도 영암군'],
  ['hongju', '홍주목', '洪州牧', '충청도', 36.6, 126.66, '충청남도 홍성군'],
  ['samcheok', '삼척부', '三陟府', '강원도', 37.45, 129.17, '강원특별자치도 삼척시'],
];

const KINGS = [
  ['태조', 1392, 1398], ['정종', 1399, 1400], ['태종', 1401, 1418], ['세종', 1418, 1450],
  ['문종', 1450, 1452], ['단종', 1452, 1455], ['세조', 1455, 1468], ['예종', 1468, 1469],
  ['성종', 1469, 1494], ['연산군', 1494, 1506], ['중종', 1506, 1544], ['인종', 1544, 1545],
  ['명종', 1545, 1567], ['선조', 1567, 1608], ['광해군', 1608, 1623], ['인조', 1623, 1649],
  ['효종', 1649, 1659], ['현종', 1659, 1674], ['숙종', 1674, 1720], ['경종', 1720, 1724],
  ['영조', 1724, 1776], ['정조', 1776, 1800], ['순조', 1800, 1834], ['헌종', 1834, 1849],
  ['철종', 1849, 1863],
];
const kingAt = (y) => {
  let k = KINGS[0];
  for (const x of KINGS) if (x[1] <= y) k = x;
  return k;
};
const CATS = ['재해', '군사', '사법', '보건', '경제', '행정', '천문', '외교', '생활', '기타'];
const pad = (n) => String(n).padStart(2, '0');
const DIM = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const solarOf = (year, m, d) => new Date(Date.UTC(year, m - 1, d) + int(20, 50) * 864e5).toISOString().slice(0, 10);

let nid = 0;
function mkArticle() {
  const year = int(1392, 1863);
  const [king, start] = kingAt(year);
  const m = int(1, 12);
  const d = int(1, DIM[m - 1]);
  const n = ++nid;
  const code = `${String(n).padStart(8, '0')}_001`;
  return {
    id: `waa_${code}`,
    date: `${year}-${pad(m)}-${pad(d)}`,
    leap: rnd() < 0.03,
    solar: rnd() < 0.05 ? '' : solarOf(year, m, d),
    year,
    king,
    reign_year: year - start + 1,
    title: `(목업) ${king} ${year - start + 1}년 ${m}월 ${d}일의 기사 ${n}`,
    summary: rnd() < 0.4 ? '' : `(목업) ${king} 때 있었던 일을 한 줄로 옮긴 가상의 요약 ${n}번입니다.`,
    category: pick(CATS),
    tags: rnd() < 0.3 ? [pick(['역병', '가뭄', '홍수', '반란', '진휼', '축성'])] : [],
    url: `https://sillok.history.go.kr/id/kaa_${code}`,
  };
}
const place = (a, placeText, role) => ({
  ...a,
  role,
  confidence: Math.round((0.3 + rnd() * 0.68) * 100) / 100,
  place_text: placeText,
});
const byYear = (a, b) => a.year - b.year || a.date.localeCompare(b.date);
const randRole = () => (rnd() < 0.7 ? 'occurred' : rnd() < 0.65 ? 'reported' : 'mentioned');

const SYL = ['가', '고', '금', '나', '단', '대', '덕', '동', '마', '명', '무', '미', '밀', '보', '부', '산', '서', '선', '성', '수', '순', '안', '양', '여', '영', '예', '옥', '용', '음', '이', '인', '장', '정', '진', '창', '청', '평', '하', '함', '홍'];
const HANJA = ['可', '高', '金', '羅', '丹', '大', '德', '東', '馬', '明', '武', '美', '密', '保', '扶', '山', '西', '善', '城', '水', '順', '安', '陽', '礪', '永', '禮', '沃', '龍', '陰', '利', '仁', '長', '定', '鎭', '昌', '淸', '平', '河', '咸', '洪'];
const GRADES = [['현', '縣'], ['현', '縣'], ['군', '郡'], ['군', '郡'], ['목', '牧'], ['부', '府']];

const base = C.map(([k, name, hanja, province, lat, lon, modern]) => ({ id: `c-${k}`, name, hanja, province, lat, lon, modern }));
if (big) {
  const used = new Set(base.map((c) => c.name));
  while (base.length < 350) {
    const i = int(0, SYL.length - 1);
    const j = int(0, SYL.length - 1);
    const [g, gh] = pick(GRADES);
    const name = `${SYL[i]}${SYL[j]}${g}`;
    if (used.has(name)) continue;
    used.add(name);
    const [, pn, , plat, plon] = pick(PROV);
    base.push({ id: `c-m${base.length}`, name, hanja: `${HANJA[i]}${HANJA[j]}${gh}`, province: pn, lat: Math.round((plat + (rnd() - 0.5) * 2.2) * 1000) / 1000, lon: Math.round((plon + (rnd() - 0.5) * 2.2) * 1000) / 1000, modern: `${pn} ${SYL[j]}${SYL[i]} 일대(목업)` });
  }
}
const HEAVY = ['hanseong', 'gaeseong', 'pyeongyang', 'gyeongju', 'dongnae', 'jeju'];
const weight = base.map((c, i) => {
  const h = HEAVY.indexOf(c.id.slice(2));
  return 1 / (1 + (h >= 0 ? h : 6 + i)) ** 0.85;
});
const wsum = weight.reduce((a, b) => a + b, 0);
const pickCounty = () => {
  let r = rnd() * wsum;
  for (let i = 0; i < base.length; i++) if ((r -= weight[i]) < 0) return i;
  return base.length - 1;
};

const rows = base.map(() => []);
const provRows = PROV.map(() => []);
const total = big ? 80000 : 1500;
for (let n = 0; n < total; n++) {
  const a = mkArticle();
  const i = pickCounty();
  rows[i].push(place(a, base[i].hanja, randRole()));
  if (rnd() < 0.2) {
    for (let k = int(1, 2); k > 0; k--) {
      const j = pickCounty();
      if (j !== i && !rows[j].some((e) => e.id === a.id)) rows[j].push(place(a, base[j].hanja, randRole()));
    }
  }
}
const provN = big ? 300 : 12;
PROV.forEach(([, , hanja], i) => {
  for (let n = int(Math.floor(provN / 4), provN); n > 0; n--) provRows[i].push(place(mkArticle(), hanja, randRole()));
});
const hoedeok = rows[base.findIndex((c) => c.id === 'c-hoedeok')];
while (hoedeok.length < 30) hoedeok.push(place(mkArticle(), '懷德縣', 'occurred'));
rows.forEach((r) => r.sort(byYear));
provRows.forEach((r) => r.sort(byYear));

rmSync(out + '/county', { recursive: true, force: true });
rmSync(out + '/province', { recursive: true, force: true });
rmSync(out + '/today', { recursive: true, force: true });
for (const d of ['county', 'province', 'today']) mkdirSync(join(out, d), { recursive: true });
const w = (p, o) => writeFileSync(join(out, p), JSON.stringify(o));

const tally = (events) => {
  const m = new Map();
  for (const e of events) {
    const k = `${e.year},${CATS.indexOf(e.category)},${e.role === 'occurred' ? 1 : 0}`;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m].map(([k, n]) => [...k.split(',').map(Number), n]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
};
const counts = { cats: CATS, c: {}, p: {} };
const all = [];

const counties = base.map((c, i) => {
  const events = rows[i];
  w(`county/${c.id}.json`, { id: c.id, events });
  counts.c[c.id] = tally(events);
  for (const e of events) all.push({ ...e, county_id: c.id });
  const grade = c.name.slice(-1);
  const short = c.name.slice(0, -1);
  return {
    ...c,
    short,
    grade,
    radius_km: grade === '현' ? 6 : grade === '군' ? 8 : 12,
    aliases: [short],
    event_count: events.length,
    first_year: events[0]?.year ?? null,
    last_year: events.at(-1)?.year ?? null,
  };
});

const provinces = PROV.map(([id, name, hanja, lat, lon], i) => {
  const events = provRows[i];
  w(`province/${id}.json`, { id, events });
  counts.p[id] = tally(events);
  for (const e of events) all.push({ ...e, province_id: id });
  return { id, name, hanja, lat, lon, event_count: events.length };
});

w('counties.json', { version: '2026-12-08-mock', counties, provinces });
w('counts.json', counts);
w('search-index.json', {
  items: counties.map((c) => ({ id: c.id, t: [c.name, c.hanja, ...c.aliases, c.modern] })),
});

const by_year = {};
const by_category = {};
for (const e of all) {
  by_year[e.year] = (by_year[e.year] ?? 0) + 1;
  by_category[e.category] = (by_category[e.category] ?? 0) + 1;
}
w('stats.json', {
  by_year, by_category, total_events: all.length,
  kings: KINGS.map(([name, start, end]) => ({ name, start, end })),
});

const byMd = new Map();
for (const e of all) if (e.role === 'occurred' && e.solar) {
  const md = e.solar.slice(5);
  if (!byMd.has(md)) byMd.set(md, new Map());
  const cur = byMd.get(md).get(e.id);
  if (!cur || e.confidence > cur.confidence) byMd.get(md).set(e.id, e);
}
let days = 0;
for (let m = 1; m <= 12; m++) {
  for (let d = 1; d <= DIM[m - 1]; d++) {
    const md = `${pad(m)}-${pad(d)}`;
    const events = [...(byMd.get(md)?.values() ?? [])].sort((a, b) => b.confidence - a.confidence).slice(0, 30);
    if (events.length) days++;
    w(`today/${md}.json`, { md, events });
  }
}
console.log(`mock${big ? ' (big)' : ''}: ${counties.length} counties, ${all.length} rows, ${nid} articles, today ${days}/366 days with events`);
