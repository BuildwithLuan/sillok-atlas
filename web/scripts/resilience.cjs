// 빌드한 앱을 로컬에서 띄운 뒤 실행. 실제 진입점과 정적 JSON을 쓰고, 장애만 가로챈다.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const root = process.env.TEST_URL || 'http://127.0.0.1:4173/';
assert.match(root, /^http:\/\/127\.0\.0\.1:\d+\//);
const noGL = () => {
  const get = HTMLCanvasElement.prototype.getContext;
  window.restoreGL = () => { HTMLCanvasElement.prototype.getContext = get; };
  HTMLCanvasElement.prototype.getContext = function (type, ...args) {
    return type.includes('webgl') ? null : get.call(this, type, ...args);
  };
};
let pass = 0, fail = 0;
async function check(browser, title, run, { gl = false, mobile = false } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', ...mobile && { viewport: {width: 375, height: 760}, isMobile: true, hasTouch: true } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(4000);
  await ctx.route(/^https:/, r => r.abort());
  if (!gl) await page.addInitScript(noGL);
  try {
    await run(page);
    assert.deepEqual(errors, []);
    console.log('PASS', title);
    pass++;
  } catch (e) {
    console.error('FAIL', title, e.message.slice(0, 280), errors);
    fail++;
  } finally { await ctx.close(); }
}
const find = async (p, query) => {
  await p.fill('#q', query);
  await p.waitForSelector('#sug button');
  await p.press('#q', 'Enter');
};
const heading = async (p, name) => {
  await p.locator('.ph h2').filter({ hasText: name }).waitFor();
  await p.waitForSelector('.ev');
};
async function run(b) {
  await check(b, 'WebGL 없이 금천현 검색, 오늘, 닫기', async p => {
    await p.goto(root);
    await find(p, '금천현');
    await heading(p, '금천현');
    await p.waitForSelector('#retry-map');
    await p.click('#btn-today');
    await heading(p, '오늘');
    await p.keyboard.press('Escape');
    assert.equal(await p.isVisible('#panel'), false);
  }, { mobile: true });
  await check(b, '지도 지연 중 직접 링크·검색·오늘, 늦은 지도는 마지막 선택 표시', async p => {
    let release;
    const hold = new Promise(resolve => release = resolve);
    await p.route('**/basemap/*.geojson', async r => { await hold; await r.continue(); });
    await p.goto(root + '?c=c-hoedeok', {waitUntil:'domcontentloaded'});
    await heading(p, '회덕현');
    await p.click('#btn-today');
    await heading(p, '오늘');
    await find(p, '금천');
    await heading(p, '금천현');
    assert.equal(await p.getAttribute('#map','data-state'), 'loading');
    release();
    await p.locator('.lbl.sel').filter({ hasText:'금천' }).waitFor({timeout:15000});
    await p.waitForSelector('#map[data-state="fallback"]');
  }, {gl:true});
  await check(b, '자료 전부 실패 후 목록·오늘·직접 링크 복구', async p => {
    await p.route('**/data/**', r => r.fulfill({status:503,body:''}));
    await p.goto(root + '?c=c-geumcheon');
    await p.waitForSelector('#retry-data');
    await p.waitForSelector('#panel .retry');
    await p.unroute('**/data/**');
    await p.click('#panel .retry');
    await p.waitForSelector('.ev');
    await p.click('#retry-data');
    await heading(p, '금천현');
    await p.click('#btn-today');
    await heading(p, '오늘');
    await p.click('#btn-list');
    await p.click('#panel summary:has-text("충청도")');
    await p.click('#panel button:has-text("충청도 기록")');
    await heading(p, '충청도');
    assert(new URL(p.url()).searchParams.get('p') === 'p-chungcheong');
  });
  await check(b, '목록 장애에도 색인 검색 · 직접 링크 · 오늘 독립', async p => {
    await p.route('**/counties.json', r => r.abort());
    await p.goto(root + '?p=p-chungcheong');
    await heading(p, '충청도');
    await find(p, '금천현');
    await heading(p, '금천현');
    await p.click('#btn-today');
    await heading(p, '오늘');
  });
  await check(b, '오류 재시도와 실제 빈 결과 구분', async p => {
    let requests = 0;
    await p.route('**/county/c-hoedeok.json', r => ++requests === 1
      ? r.fulfill({status:503,body:''}) : r.fulfill({json: requests === 2 ? {events:[null]} : {events:[]}}));
    await p.goto(root + '?c=c-hoedeok');
    await p.click('#panel .retry');
    await p.click('#panel .retry');
    await p.locator('#panel .none').filter({hasText:'기록이 없'}).waitFor();
    assert.equal(requests, 3);
    assert.equal(await p.locator('#panel .retry').count(), 0);
  });
  await check(b, '느린 응답이 새 선택·닫기를 덮지 않음', async p => {
    let late;
    await p.route('**/county/c-hoedeok.json', r => { late = r; });
    await p.goto(root + '?c=c-hoedeok');
    await p.waitForSelector('#panel [aria-busy="true"]');
    await find(p, '금천현');
    await heading(p, '금천현');
    await late.fulfill({json:{ events:[] }});
    await p.waitForLoadState('networkidle');
    await heading(p, '금천현');
    await p.route('**/today/*.json', r => { late = r; });
    await p.click('#btn-today');
    await p.waitForSelector('#panel [aria-busy="true"]');
    await p.click('#close');
    await late.fulfill({json:{ events:[] }});
    await p.waitForLoadState('networkidle');
    assert.equal(await p.isVisible('#panel'), false);
  });
  await check(b, '색인 실패 시 옛 이름·도·한양 설명과 키보드', async p => {
    await p.route('**/search-index.json', r => r.abort());
    await p.goto(root);
    await p.fill('#q','한양');
    await p.locator('#sug').filter({hasText:'제외'}).waitFor();
    await p.fill('#q','한성');
    await p.locator('#sug button').filter({hasText:/간성군.*별칭.*한성/}).waitFor();
    await p.press('#q', 'ArrowDown');
    await p.keyboard.press('Escape');
    assert.equal(await p.isVisible('#sug'),false);
    await find(p, '한성');
    await heading(p, '간성군');
    assert.match(await p.innerText('.ph'), /별칭 ‘한성’/);
    await find(p,'경기도');
    await heading(p,'경기');
    await find(p,'검천');
    await heading(p,'금천현');
    await p.focus('#grip');
    const height = (await p.locator('#panel').boundingBox()).height;
    await p.keyboard.press('Space');
    await p.waitForSelector('#panel.tall');
    await p.waitForFunction(h=>document.querySelector('#panel').offsetHeight>h+5, height);
    await p.keyboard.press('Escape');
    assert.equal(await p.isVisible('#panel'),false);
  }, {mobile:true});
  await check(b, '단일 분류·전체·조건 초기화·기사 근거', async p => {
    await p.goto(root + '?c=c-hoedeok');
    await heading(p,'회덕현');
    const expected = await p.locator('.ev').count();
    const card = p.locator('.ev').filter({hasText:'懷德縣'}).first();
    await card.waitFor();
    assert.match(await card.innerText(),/발생/);
    assert.match(await card.innerText(),/AI 요약.*검수 전/);
    await p.click('.chip:has-text("재해")');
    await p.waitForFunction(() => document.querySelectorAll('.ev .cat').length && [...document.querySelectorAll('.ev .cat')].every(c=>c.textContent==='재해'));
    await p.click('#all-cats');
    await p.click('#btn-rel');
    await p.waitForSelector('.ev:has-text("보고")');
    await p.press('#y1','End');
    await p.click('#reset');
    await p.waitForFunction(()=>document.querySelector('#yl').textContent==='1392–1863');
    assert.equal(await p.getAttribute('#btn-rel','aria-pressed'),'false');
    assert.equal(await p.locator('.ev').count(), expected);
  });
  await check(b, 'WebGL 복구 후 지도 재시도 · 옛 지도', async p => {
    await p.goto(root + '?c=c-geumcheon');
    await heading(p, '금천현');
    await p.waitForSelector('#retry-map');
    await p.evaluate(() => window.restoreGL());
    await p.click('#retry-map');
    await p.waitForSelector('#map[data-state="fallback"] .lbl.sel', {timeout:15000});
    await p.click('#btn-style');
    assert.equal(await p.getAttribute('html','data-theme'), 'old');
    assert.equal(await p.locator('#map canvas').count(), 1);
    await heading(p, '금천현');
  });
  await check(b, '오늘의 도 기사 → 경상도 · 도 직접 링크', async p => {
    await p.clock.setFixedTime(new Date(2026, 0, 2, 12));
    await p.goto(root);
    await p.click('#btn-today');
    await heading(p,'오늘 01-02');
    await p.click('.place:has-text("경상도")');
    await heading(p,'경상도');
    assert.equal(new URL(p.url()).searchParams.get('p'), 'p-gyeongsang');
    await p.reload();
    await heading(p,'경상도');
  });
  await check(b, '정적 사건의 지역별 근거 분리와 도·보고 링크', async p => {
    await p.goto(root + 'event/wda_11710013_001/');
    const text = await p.innerText('main');
    assert.match(text, /음력 1435-10-13 · 양력 1435-11-12/);
    assert.match(text, /AI 요약 · 검수 전/);
    assert.match(text, /금천현 · 발생.*衿川縣/);
    assert.match(text, /과천현 · 보고.*果川縣/);
    assert.doesNotMatch(await p.locator('li').filter({hasText:'수원도호부'}).innerText(),/지명 색인/);
    await p.click('a:has-text("과천현")');
    await heading(p,'과천현');
    assert.equal(await p.getAttribute('#btn-rel','aria-pressed'), 'true');
    await p.goto(root + 'goeul/c-geumcheon/');
    await p.click('a:has-text("경기 기록")');
    await heading(p,'경기');
  }, {mobile:true});
  await check(b, '집계와 왕대 지연 중 목록 선택 · 빈 조건 초기화', async p => {
    await p.route(/\/data\/(counts|stats)\.json$/, () => {});
    await p.goto(root, {waitUntil:'domcontentloaded'});
    await p.click('#btn-list');
    await p.click('.group summary:has-text("경기")');
    await p.click('.towns button:has-text("금천현")');
    await heading(p, '금천현');
    await p.press('#y2', 'Home');
    await p.waitForSelector('#panel .retry');
    await p.click('#panel .retry');
    await heading(p, '금천현');
  }, { mobile: true });
}
(async()=>{
  const b = await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  try { await run(b); } finally { await b.close(); }
  console.log('통과',pass,'실패',fail);
  process.exitCode = fail ? 1 : 0;
})().catch(e=>{ console.error(e); process.exitCode=1; });
