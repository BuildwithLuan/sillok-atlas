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
  `:root{color-scheme:light dark;--bg:#fff;--ink:#1d1d1f;--mute:#6e6e73;--line:rgba(60,60,67,.13);--ac:#c2452d}@media(prefers-color-scheme:dark){:root{--bg:#1c1c1e;--ink:#f2f2f7;--mute:#a1a1a6;--line:rgba(255,255,255,.12);--ac:#ef6a4f}}body{margin:0;font:16px/1.6 -apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Pretendard','Noto Sans KR','Malgun Gothic',sans-serif;background:var(--bg);color:var(--ink);-webkit-font-smoothing:antialiased}main{max-width:720px;margin:0 auto;padding:24px 18px}a{color:var(--ac);text-decoration:none}h1{margin:0 0 4px;letter-spacing:-.01em}.sub{color:var(--mute);font-size:14px}ol{padding:0;list-style:none}li{padding:12px 0;border-top:1px solid var(--line)}.m{font-size:12px;color:var(--mute)}.go{display:inline-block;margin:12px 0;padding:8px 18px;border-radius:18px;background:var(--ac);color:#fff;font-weight:600}`,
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

const when = (e) => `${esc(e.date)}${e.leap ? ' 閏' : ''}${e.solar ? ` · 양력 ${esc(e.solar)}` : ''} · ${esc(e.king)} ${e.reign_year}년 · ${esc(e.category)}${e.confidence < 0.6 ? ' · 추정' : ''}`;
const summary = (e) => (e.summary ? `<p>${esc(e.summary)}</p>` : '');
const evItem = (e) =>
  `<li><div class="m">${when(e)}</div><div><b><a href="${B}event/${esc(e.id)}/">${esc(e.title)}</a></b></div>${summary(e)}</li>`;

const { counties } = read('counties.json');
const urls = [`${ORIGIN}/`];
const articles = new Map();
const t0 = Date.now();

for (const c of counties) {
  const occurred = read(`county/${c.id}.json`).events.filter((e) => e.role === 'occurred');
  for (const e of occurred) {
    const a = articles.get(e.id);
    if (a) {
      a.cs.push(c);
      if (e.confidence > a.e.confidence) a.e = e;
    } else articles.set(e.id, { e, cs: [c] });
  }
  const shown = occurred.length > COUNTY_LIST_MAX ? [...occurred].sort((a, b) => b.confidence - a.confidence).slice(0, COUNTY_LIST_MAX).sort((a, b) => a.year - b.year || a.date.localeCompare(b.date)) : occurred;
  const path = `/goeul/${c.id}/`;
  const desc = `${c.name}(${c.hanja}, ${c.modern})에서 조선왕조실록에 기록된 사건 ${occurred.length}건`;
  write(
    `goeul/${c.id}`,
    page({
      title: `${c.name} ${c.hanja}`,
      desc,
      path,
      ld: { '@context': 'https://schema.org', '@type': 'Place', name: c.name, alternateName: c.hanja, description: desc, geo: { '@type': 'GeoCoordinates', latitude: c.lat, longitude: c.lon } },
      body: `<h1>${esc(c.name)} <small>${esc(c.hanja)}</small></h1><div class="sub">${esc(c.province)} · ${esc(c.modern)}</div>
<a class="go" href="${B}?c=${esc(c.id)}">지도</a>${occurred.length > shown.length ? `<div class="m">${occurred.length}건 중 ${shown.length}건</div>` : ''}<ol>${shown.map(evItem).join('') || '<li>없음</li>'}</ol>`,
    }),
  );
  urls.push(`${ORIGIN}${path}`);
}

for (const { e, cs } of articles.values()) {
  const path = `/event/${e.id}/`;
  const desc = e.summary || `${e.king} ${e.reign_year}년 ${e.date} · ${e.category}`;
  const ld = { '@context': 'https://schema.org', '@type': 'Article', headline: e.title, about: cs.map((c) => ({ '@type': 'Place', name: c.name })), url: `${ORIGIN}${path}` };
  if (e.summary) ld.description = e.summary;
  if (e.solar) ld.datePublished = e.solar;
  write(
    `event/${e.id}`,
    page({
      title: e.title,
      desc,
      path,
      ld,
      body: `<h1>${esc(e.title)}</h1><div class="sub">${when(e)} · ${cs.map((c) => `<a href="${B}goeul/${esc(c.id)}/">${esc(c.name)}</a>`).join(', ')}</div>
${summary(e)}<p><a href="${esc(e.url)}" rel="noopener noreferrer">원문</a> · <a href="${B}?c=${esc(cs[0].id)}">지도</a></p>`,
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
