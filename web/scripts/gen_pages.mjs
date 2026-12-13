import { compareRecords, evidence, lunarDate, relationNote, roles, sourceLink, summaryLabel } from '../src/records.mjs';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const ORIGIN = (process.env.SITE_ORIGIN || 'http://localhost').replace(/\/$/, '');
const B = (process.env.BASE_PATH || '/').replace(/\/?$/, '/'); // GitHub Pages 등 하위 경로 배포
const COUNTY_LIST_MAX = 300;
const SITEMAP_MAX = 50000;
const read = (p) => JSON.parse(readFileSync(join(dist, 'data', p), 'utf8'));

const esc = (s) =>
  String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');

writeFileSync(
  join(dist, 'page.css'),
  `:root{color-scheme:light dark;--bg:#fff;--ink:#1d1d1f;--mute:#595960;--line:rgba(60,60,67,.13);--ac:#c2452d}@media(prefers-color-scheme:dark){:root{--bg:#1c1c1e;--ink:#f2f2f7;--mute:#a1a1a6;--line:rgba(255,255,255,.12);--ac:#ef6a4f}}body{margin:0;font:16px/1.6 -apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Pretendard','Noto Sans KR','Malgun Gothic',sans-serif;background:var(--bg);color:var(--ink);-webkit-font-smoothing:antialiased}main{max-width:720px;margin:0 auto;padding:24px 18px}a{color:var(--ac);text-underline-offset:3px}h1{font-size:clamp(22px,4.5vw,32px);line-height:1.4;overflow-wrap:anywhere;margin:0 0 4px;letter-spacing:-.01em}.sub{color:var(--mute);font-size:14px}ol,ul{padding:0;list-style:none}li{padding:12px 0;border-top:1px solid var(--line)}.m{font-size:14px;color:var(--mute)}.go{display:inline-block;margin:12px 0;padding:8px 18px;border-radius:18px;background:var(--ac);color:var(--bg);text-decoration:none;font-weight:600}`,
);

function page({ title, desc, path, body, ld }) {
  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · 실록지도</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${ORIGIN}${path}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:type" content="article"><meta property="og:url" content="${ORIGIN}${path}">
<link rel="icon" href="${B}icons/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${B}page.css">
<script type="application/ld+json">${json(ld)}</script>
</head><body><main>${body}</main></body></html>`;
}

const write = (rel, html) => {
  const dir = join(dist, rel);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'index.html'), html);
};

const when = (e) => `${esc(lunarDate(e))}${e.solar ? ` · 양력 ${esc(e.solar)}` : ''} · ${esc(e.king)} ${esc(e.reign_year)}년 · ${esc(e.category)}`;
const summary = (e) => e.summary?.trim() ? `<p><span class="m">${summaryLabel}</span><br>${esc(e.summary)}</p>` : '';
const relation = (e, place) => {
  const term = evidence(e, place);
  return `${roles[e.role]} · 지역 판정 신뢰도 ${Math.round(e.confidence * 100)}%${e.confidence < 0.6 ? ' · 위치 추정' : ''}${term ? ` · 지명 색인 ‘${esc(term)}’` : ''}`;
};
const evItem = (e, c) =>
  `<li><div class="m">${when(e)}</div><div><b><a href="${B}event/${encodeURIComponent(e.id)}/">${esc(e.title)}</a></b></div><div class="m">${relation(e, c)}</div>${summary(e)}</li>`;

const { counties, provinces } = read('counties.json');
const urls = [ORIGIN + '/'];
const articles = new Map();
const t0 = Date.now();

for (const c of counties) {
  const occurred = read(`county/${c.id}.json`).events.filter((e) => e.role === 'occurred');
  for (const e of occurred) {
    if (!articles.has(e.id)) articles.set(e.id, { e, links: [] });
    articles.get(e.id).links.push({ place: c, record: e });
  }
  const shown = (occurred.length > COUNTY_LIST_MAX
    ? occurred.sort((a, b) => b.confidence - a.confidence).slice(0, COUNTY_LIST_MAX)
    : occurred).sort(compareRecords);
  const path = `/goeul/${c.id}/`;
  const desc = `${c.name}(${c.hanja}, ${c.modern}) 발생으로 분류한 조선왕조실록 기사 ${occurred.length}건`;
  const province = provinces.find(p => p.name === c.province);
  const region = province ? `<a href="${B}?p=${esc(province.id)}">${esc(c.province)} 기록</a>` : esc(c.province);
  write(
    `goeul/${c.id}`,
    page({
      title: `${c.name} ${c.hanja}`,
      desc,
      path,
      ld: { '@context': 'https://schema.org', '@type': 'Place', name: c.name, alternateName: c.hanja, description: desc, geo: { '@type': 'GeoCoordinates', latitude: c.lat, longitude: c.lon } },
      body: `<h1>${esc(c.name)} <small>${esc(c.hanja)}</small></h1><div class="sub">${region} · ${esc(c.modern)}</div>
<a class="go" href="${B}?c=${esc(c.id)}">고을 지도</a><div class="m">지도 점은 치소(관아), 원은 추정 범위입니다.</div>
<div class="m">발생 ${occurred.length}건${occurred.length > shown.length ? ` 중 신뢰도 상위 ${shown.length}건` : ''} · 오래된 순</div><ol>${shown.map(e => evItem(e, c)).join('') || '<li>발생으로 분류한 기록이 없습니다.</li>'}</ol>`,
    }),
  );
  urls.push(`${ORIGIN}${path}`);
}

// 정적 페이지 대상은 그대로 두고 같은 기사 안의 지역별 관계만 보충한다.
for (const place of [...counties, ...provinces]) {
  const county = place.id.startsWith('c-');
  for (const record of read(`${county ? 'county' : 'province'}/${place.id}.json`).events) {
    if (county && record.role === 'occurred') continue;
    articles.get(record.id)?.links.push({ place, record });
  }
}

for (const { e, links } of articles.values()) {
  const path = `/event/${encodeURIComponent(e.id)}/`;
  const desc = e.summary?.trim() ? summaryLabel + ' · ' + e.summary : `${e.king} ${e.reign_year}년 ${lunarDate(e)} · ${e.category}`;
  const ld = { '@context': 'https://schema.org', '@type': 'Article', headline: e.title,
    about: links.map(({ place }) => ({ '@type': 'Place', name: place.name })), url: ORIGIN + path, description: desc };
  const rows = links.map(({ place, record }) => {
    const county = place.id.startsWith('c-');
    const key = county ? 'c' : 'p';
    const href = county && record.role === 'occurred'
      ? `${B}goeul/${esc(place.id)}/`
      : `${B}?${key}=${esc(place.id)}${record.role === 'occurred' ? '' : '&amp;rel=1'}`;
    return `<li><a href="${href}">${esc(place.name)}</a> · ${relation(record, place)}</li>`;
  });
  const url = sourceLink(e.url);
  const source = url ? `<a href="${esc(url)}" rel="noopener noreferrer">국사편찬위원회 조선왕조실록 원문</a>` : '조선왕조실록';
  write(
    `event/${e.id}`,
    page({
      title: e.title,
      desc,
      path,
      ld,
      body: `<h1>${esc(e.title)}</h1><div class="sub">${when(e)}</div>
${summary(e)}<p>${source}</p><h2>기사와 지역</h2><div class="m">${relationNote}</div>
<ul>${rows.join('')}</ul><a class="go" href="${B}?c=${esc(links[0].place.id)}">${esc(links[0].place.name)} 지도</a>`,
    }),
  );
  urls.push(`${ORIGIN}${path}`);
}

const xml = (list) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${list.map((u) => `<url><loc>${esc(u)}</loc></url>`).join('\n')}\n</urlset>\n`;
if (urls.length <= SITEMAP_MAX) writeFileSync(join(dist, 'sitemap.xml'), xml(urls));
else {
  const parts = [];
  for (let i = 0; i < urls.length; i += SITEMAP_MAX) {
    const name = `sitemap-${parts.length + 1}.xml`;
    writeFileSync(join(dist, name), xml(urls.slice(i, i + SITEMAP_MAX)));
    parts.push(`${ORIGIN}/${name}`);
  }
  writeFileSync(
    join(dist, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${parts.map((u) => `<sitemap><loc>${esc(u)}</loc></sitemap>`).join('\n')}\n</sitemapindex>\n`,
  );
}
console.log(`pages: ${counties.length} goeul, ${articles.size} event, ${urls.length} urls, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
