const { chromium } = require('playwright')  // 전역 설치면 NODE_PATH로 찾는다;
const { execFileSync, spawn } = require('node:child_process');
const { readFileSync } = require('node:fs');
const vite = 'node_modules/vite/bin/vite.js';
const R = 'http://127.0.0.1:4173';
const G = 'http://127.0.0.1:4174';
const TILES = /^https:\/\/tiles\.openfreemap\.org\//; // 배경지도(OpenFreeMap)
const LAUNCH = { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] };
const servers = [];

async function serve(outDir, port) {
  const url = `http://127.0.0.1:${port}`;
  const expected = readFileSync(outDir + '/index.html', 'utf8');
  async function ready() {
    const r = await fetch(url).catch(() => null);
    if (!r) return false;
    if (!r.ok || (await r.text()) !== expected) throw new Error('다른 빌드가 사용 중인 포트 ' + port);
    return true;
  }
  if (await ready()) return;
  // Vite를 직접 실행해야 시험 종료 시 래퍼의 자식 서버가 남지 않는다.
  servers.push(spawn(process.execPath, [vite, 'preview', '--outDir', outDir, '--host', '127.0.0.1', '--port', String(port), '--strictPort', '--bypass-lock'], { stdio: 'ignore' }));
  for (let i = 0; i < 50; i++) {
    if (await ready()) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`서버 시작 실패 ${port}`);
}
const out = [];
const ok = (n, c, x = '') => { out.push(`${c ? 'PASS' : 'FAIL'} ${n} ${x}`); };

async function run(name, ctxOpts) {
  const b = await chromium.launch(LAUNCH);
  const ctx = await b.newContext({ ...ctxOpts, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errs = [];
  const ext = [];
  page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('request', (r) => { const u = r.url(); if (!/^(http:\/\/(127\.0\.0\.1|localhost):4173|data:|blob:)/.test(u) && !(TILES.test(u) && r.method() === 'GET')) ext.push(u); });
  await page.goto(R, { waitUntil: 'load' });
  await page.waitForSelector('html[data-ready]', { state: 'attached' });
  await page.waitForSelector('#map:is([data-state="ready"], [data-state="fallback"]) .lbl', { state: 'attached' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `test-shots/${name}-map.png` });
  ok(`${name} 첫 화면 콘솔오류 0`, errs.length === 0, errs.join(' | '));
  ok(`${name} 내 위치 버튼 없음`, (await page.locator('#btn-loc').count()) === 0);

  await page.fill('#q', '회덕');
  await page.waitForSelector('#sug button');
  await page.click('#sug button');
  await page.waitForSelector('#panel:not([hidden]) .ev');
  ok(`${name} 검색→패널`, (await page.textContent('.ph h2')) === '회덕현');
  const n0 = await page.locator('.ev').count();
  ok(`${name} 사건 목록`, n0 > 0, `n=${n0}`);
  const nsum = await page.locator('.ev .ev-s').count();
  const emptySum = (await page.locator('.ev .ev-s').allTextContents()).filter((t) => !t.trim()).length;
  ok(`${name} 빈 요약 미표시`, nsum <= n0 && emptySum === 0, `요약 ${nsum}/${n0}`);
  ok(`${name} 양력 표시`, (await page.locator('.ev .ev-sol').first().textContent()).startsWith('양력 '));
  await page.waitForTimeout(1200);

  await page.click('.chip:has-text("재해")');
  await page.waitForTimeout(300);
  const n1 = await page.locator('.ev').count();
  const only = await page.locator('.ev .cat').allTextContents();
  ok(`${name} 분류 필터`, only.length > 0 && only.every((t) => t === '재해') && n1 <= n0, `${n0}->${n1}`);
  await page.click('#all-cats');

  await page.$eval('#y1', (e) => { e.value = '1500'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.$eval('#y2', (e) => { e.value = '1600'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.waitForTimeout(300);
  const yrs = await page.locator('.ev .ev-d').allTextContents();
  ok(`${name} 연도 슬라이더`, yrs.length > 0 && yrs.every(d => /^음력 1(5[0-9]{2}|600)-/.test(d)), `n=${yrs.length}, label=${await page.textContent('#yl')}`);

  await page.click('#play');
  await page.waitForTimeout(1200);
  const lab = await page.textContent('#yl');
  await page.click('#play');
  ok(`${name} 재생`, lab !== '1500–1600', lab);
  await page.$eval('#y1', (e) => { e.value = '1392'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.$eval('#y2', (e) => { e.value = '1863'; e.dispatchEvent(new Event('input', { bubbles: true })); });

  await page.click('#btn-rel');
  ok(`${name} 관련 토글`, (await page.getAttribute('#btn-rel', 'aria-pressed')) === 'true');
  await page.click('#btn-rel');

  await page.click('#btn-today');
  await page.waitForFunction(() => document.querySelector('.ph h2')?.textContent.startsWith('오늘'));
  await page.waitForSelector('.ev');
  const th = await page.textContent('.ph');
  ok(`${name} 오늘의 실록`, /오늘 \d\d-\d\d/.test(th) && th.includes('양력'), th);
  await page.screenshot({ path: `test-shots/${name}-today.png` });

  await page.fill('#q', '회덕');
  await page.click('#sug button');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `test-shots/${name}-county.png` });

  await page.click('#close');
  await page.waitForTimeout(800);
  await page.screenshot({ path: `test-shots/${name}-zoom.png` });

  const p2 = await ctx.newPage();
  p2.on('request', (r) => { const u = r.url(); if (!/^(http:\/\/127\.0\.0\.1:4173|data:|blob:)/.test(u) && !(TILES.test(u) && r.method() === 'GET')) ext.push(u); });
  await p2.goto(`${R}/goeul/c-hoedeok/`);
  ok(`${name} 정적 고을 페이지`, (await p2.title()).includes('회덕현') && (await p2.locator('li').count()) > 0 && (await p2.locator('script[type="application/ld+json"]').count()) === 1);
  const evLink = await p2.getAttribute('ol a', 'href');
  if (evLink) {
    await p2.goto(R + evLink);
    ok(`${name} 정적 사건 페이지`, (await p2.locator('a[href^="https://sillok"]').count()) === 1);
  }
  await p2.goto(`${R}/?c=c-hoedeok`);
  await p2.waitForSelector('.ev');
  ok(`${name} 정적→앱 딥링크`, (await p2.textContent('.ph h2')) === '회덕현');

  ok(`${name} 외부 요청은 지도 타일(GET)만`, ext.length === 0, ext.join(' '));
  await b.close();
}
async function offline() {
  const b = await chromium.launch(LAUNCH);
  const ctx = await b.newContext({ viewport: { width: 1000, height: 700 } });
  const page = await ctx.newPage();
  await page.goto(R, { waitUntil: 'load' });
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('html[data-ready]', { state: 'attached' });
  await page.fill('#q', '회덕');
  await page.click('#sug button');
  await page.waitForSelector('.ev');
  const version = await page.evaluate(async () => (await (await fetch('data/counties.json')).json()).version);
  const names = await page.evaluate(() => caches.keys());
  ok('사건 캐시 버전', names.includes('sillok-data-v2-' + version));
  await ctx.setOffline(true);
  await page.reload({ waitUntil: 'load' }).catch(() => {});
  await page.waitForSelector('html[data-ready]', { state: 'attached', timeout: 10000 });
  await page.waitForSelector('#map[data-state="fallback"] .lbl', { state: 'attached', timeout: 10000 });
  ok('오프라인 앱 셸', (await page.locator('.lbl').count()) > 0);
  await page.goto(`${R}/?c=c-hoedeok`, { waitUntil: 'load' });
  await page.waitForSelector('.ev', { timeout: 10000 });
  ok('오프라인 본 고을', (await page.textContent('.ph h2')) === '회덕현' && (await page.locator('.ev').count()) > 0);
  await b.close();
}

async function geo() {
  const b = await chromium.launch(LAUNCH);
  const ctx = await b.newContext({ viewport: { width: 1000, height: 700 }, permissions: ['geolocation'], geolocation: { latitude: 36.35, longitude: 127.38 } });
  const page = await ctx.newPage();
  const reqs = [];
  page.on('request', (r) => reqs.push({ u: r.url(), m: r.method(), d: r.postData() ?? '' }));
  await page.goto(G, { waitUntil: 'load' });
  await page.waitForSelector('html[data-ready]', { state: 'attached' });
  ok('위치 켬 버튼 있음', (await page.locator('#btn-loc').count()) === 1);
  await page.waitForTimeout(3000);
  const tilesBefore = reqs.filter((r) => TILES.test(r.u)).length;
  await page.click('#btn-loc');
  await page.waitForSelector('.ph h2');
  ok('내 위치→회덕', (await page.textContent('.ph h2')) === '회덕현');
  await page.waitForTimeout(500);
  const coord = /36\.3|127\.3/;
  const store = await page.evaluate(async () => ({
    ls: JSON.stringify({ ...localStorage }),
    ss: JSON.stringify({ ...sessionStorage }),
    cache: (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)))).flat().join(' '),
    idb: ((await indexedDB.databases()) ?? []).filter((d) => !d.name.startsWith('workbox')).length,
  }));
  const bad = reqs.filter((r) => !r.u.startsWith(G) && !r.u.startsWith('data:') && !r.u.startsWith('blob:') && !TILES.test(r.u));
  ok('위치 외부 요청은 지도 타일만', bad.length === 0, bad.map((r) => r.u).join(' '));
  ok('위치 후 지도 요청 0', reqs.filter((r) => TILES.test(r.u)).length === tilesBefore, `${tilesBefore}->${reqs.filter((r) => TILES.test(r.u)).length}`);
  ok('위치 비GET·좌표 전송 0', reqs.every((r) => r.m === 'GET' && !coord.test(r.u) && !coord.test(r.d)));
  ok('위치 저장 0', !coord.test(store.ls + store.ss + store.cache) && store.idb === 0, `ls=${store.ls}`);
  await b.close();
}

(async () => {
  execFileSync(process.execPath, [vite, 'build', '--outDir', 'dist-geo', '--no-emptyOutDir'], { env: { ...process.env, VITE_GEO: '1' }, stdio: 'ignore' });
  await serve('dist', 4173);
  await serve('dist-geo', 4174);
  await offline();
  await geo();
  await run('mobile', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await run('desktop', { viewport: { width: 1440, height: 900 } });
  console.log(out.join('\n'));
  const fail = out.filter((l) => l.startsWith('FAIL')).length;
  console.log(`통과 ${out.length - fail} / 실패 ${fail}`);
  servers.forEach((p) => p.kill());
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log(out.join('\n')); console.error('ERR', e); servers.forEach((p) => p.kill()); process.exit(1); });
