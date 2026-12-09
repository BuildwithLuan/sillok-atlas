const { chromium } = require('playwright')  // 전역 설치면 NODE_PATH로 찾는다;
const { spawn } = require('node:child_process');
const { gzipSync } = require('node:zlib');
const R = 'http://127.0.0.1:4173';
const kb = (n) => `${(n / 1024).toFixed(0)}KB`;

(async () => {
  const srv = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort', '--bypass-lock'], { stdio: 'ignore' });
  for (let i = 0; i < 50 && !(await fetch(R).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 200));
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  let got = [];
  page.on('response', async (r) => {
    const body = await r.body().catch(() => null);
    if (body) got.push({ u: r.url().replace(R, ''), raw: body.length, gz: gzipSync(body).length });
  });
  const sum = (list) => ({ n: list.length, raw: list.reduce((a, x) => a + x.raw, 0), gz: list.reduce((a, x) => a + x.gz, 0) });
  const show = (label, list) => {
    const s = sum(list);
    console.log(`${label}: ${s.n}개 ${kb(s.raw)} (gzip ${kb(s.gz)})`);
  };

  const t0 = Date.now();
  await page.goto(R, { waitUntil: 'load' });
  await page.waitForSelector('html[data-ready]', { state: 'attached' });
  const tFirst = Date.now() - t0;
  await page.waitForTimeout(500);
  console.log(`첫 화면 준비 ${tFirst}ms`);
  show('첫 화면 전체', got);
  show('  데이터(JSON)', got.filter((x) => x.u.includes('/data/') && x.u.endsWith('.json')));
  show('  지도 배경', got.filter((x) => x.u.endsWith('.geojson')));
  show('  앱 코드', got.filter((x) => /\/assets\//.test(x.u)));
  console.log('  큰 순: ' + [...got].sort((a, b) => b.raw - a.raw).slice(0, 5).map((x) => `${x.u} ${kb(x.raw)}`).join(', '));

  const cs = JSON.parse(require('node:fs').readFileSync('dist/data/counties.json', 'utf8')).counties.sort((a, b) => b.event_count - a.event_count);
  for (const name of [cs[0].name, cs[Math.floor(cs.length / 2)].name, cs[5].name]) {
    got = [];
    await page.fill('#q', name);
    await page.waitForSelector('#sug button');
    const t = Date.now();
    await page.click('#sug button');
    await page.waitForFunction((n) => document.querySelector('.ph h2')?.textContent === n && document.querySelector('.ev'), name);
    const ms = Date.now() - t;
    const cnt = await page.textContent('.cnt');
    show(`${name} 열기 ${ms}ms (${cnt}) 받은 데이터`, got.filter((x) => x.u.includes('/data/county/')));
  }

  const slide = async (panelOpen) => {
    if (!panelOpen) await page.click('#close');
    return page.evaluate(async () => {
    const r = document.getElementById('y1');
    const t = performance.now();
    for (let y = 1392; y < 1700; y += 6) {
      r.value = String(y);
      r.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((f) => requestAnimationFrame(f));
    }
    return (performance.now() - t) / 52;
    });
  };
  console.log(`슬라이더 1회 갱신 평균 패널 열림 ${(await slide(true)).toFixed(1)}ms, 닫힘 ${(await slide(false)).toFixed(1)}ms`);
  await b.close();
  srv.kill();
})();
