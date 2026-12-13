import test from 'node:test';
import assert from 'node:assert/strict';
import { evidence, compareRecords, lunarDate, sourceLink } from '../src/records.mjs';

test('연월 → 평달·윤달 → 일자 미상 → 기사 ID', () => {
  const rows = [['1501-03-01'],['1500-04-01'],['1500-03-01',true],['1500-03-??'],['1500-03-28'],['1500-03-01'],['1500-03-01']]
    .map(([date,leap=false],i)=>({date,leap,id:String(i)})).reverse();
  assert.deepEqual(rows.sort(compareRecords).map(r=>r.id), ['5','6','4','3','2','1','0']);
  assert.match(lunarDate(rows[4]),/윤달/);
  assert.match(lunarDate(rows[3]),/일자 미상/);
});
test('지명 색인과 지역 한자가 정확히 일치할 때만 표시', () => {
  const place = {hanja:'懷德縣'};
  assert.equal(evidence({place_text:'懷德縣'},place),'懷德縣');
  for (const place_text of ['', undefined,'懷德','懷德縣·衿川縣','<b>懷德縣</b>','衿川縣'])
    assert.equal(evidence({place_text},place),'');
  assert.equal(evidence({place_text:'懷德縣'},undefined),'');
});
test('원문 누리집 링크만 허용', () => {
  const url='https://sillok.history.go.kr/id/kda_11710013_001';
  assert.equal(sourceLink(url),url);
  assert.equal(sourceLink('javascript:alert(1)'),'');
});
