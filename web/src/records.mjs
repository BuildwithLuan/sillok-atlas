// @ts-check
/** @typedef {import('./types').SillokEvent} RecordItem */
export const roles = { occurred: '발생', reported: '보고', mentioned: '언급' };
export const summaryLabel = 'AI 요약 · 검수 전';
export const relationNote = '발생은 이 지역에서 일어난 것으로 분류한 기록입니다. 보고·언급은 사건이 일어난 곳과 다를 수 있습니다.';

/** @param {RecordItem} a @param {RecordItem} b */
export function compareRecords(a, b) {
  // 같은 달의 평달 전체 뒤에 윤달. 물음표(미상)는 숫자보다 뒤에 둔다.
  return a.date.slice(0, 7).localeCompare(b.date.slice(0, 7))
    || Number(a.leap) - Number(b.leap)
    || (a.date.slice(8) > b.date.slice(8) ? 1 : a.date.slice(8) < b.date.slice(8) ? -1 : 0)
    || a.id.localeCompare(b.id);
}

/** @param {RecordItem} e */
export const lunarDate = e => '음력 ' + e.date.replace('-??', ' (일자 미상)') + (e.leap ? ' 윤달' : '');

/** @param {RecordItem} e @param {{hanja:string} | undefined} place */
export function evidence(e, place) {
  // 지명 색인의 일치만 표현한다. 별칭·부분 일치·모델 요약으로 발생 장소를 추론하지 않는다.
  const term = e.place_text;
  return term && term === place?.hanja && /^\p{Script=Han}{2,10}$/u.test(term) ? term : '';
}

/** @param {string} url */
export const sourceLink = url => /^https:\/\/sillok\.history\.go\.kr\/id\/[a-zA-Z0-9_?%-]+$/.test(url) ? url.replaceAll('?', '%3F') : '';
