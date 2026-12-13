import type { County, Province, SearchItem } from './types';

export type Place = Pick<Province, 'id' | 'name' | 'hanja'> & Partial<County>;

// counties.json과 검색 색인은 서로의 장애 시에도 탐색 경로를 제공한다.
export function indexedPlace({ id, t }: SearchItem): Place {
  const [name, hanja = '', short, ...rest] = t;
  const modern = rest.at(-1)?.includes(' ') ? rest.pop() : undefined;
  return { id, name, hanja, short, aliases: rest, modern };
}

const clean = (s: string) => s.toLowerCase().replace(/\s/g, '');
function match(place: Place, term: string) {
  const { name, short, hanja, aliases, modern } = place;
  const names = [name, short ?? '', hanja].map(clean);
  if (name === '경기') names.push('경기도');
  if (names.includes(term)) return { place, rank: 0 };
  if (names.some(n => n.startsWith(term))) return { place, rank: 1 };
  const alias = aliases?.filter(a => !/\s/.test(a)).find(a => clean(a).includes(term));
  if (alias) return { place, rank: clean(alias) === term ? 2 : 3, alias };
  if (names.some(n => n.includes(term)) || clean(modern ?? '').includes(term)) return { place, rank: 4 };
}

export function setupSearch(places: Map<string, Place>, pick: (id: string, alias?: string) => void, unavailable: () => string) {
  const q = document.querySelector<HTMLInputElement>('#q')!;
  const sug = document.getElementById('sug')!;
  const box = document.getElementById('searchbox')!;
  const status = document.getElementById('search-status')!;
  const close = () => {
    sug.hidden = true;
    sug.replaceChildren();
    status.textContent = '';
    q.setAttribute('aria-expanded', 'false');
  };
  function draw() {
    const term = clean(q.value);
    close();
    if (!term) return;
    const hits = Array.from(places.values(), p => match(p, term))
      .filter(hit => !!hit).sort((a, b) => a.rank - b.rank).slice(0, 10);
    const capital = ['한양', '한성', '한성부', '漢城', '漢陽', '漢城府'].includes(term) && !hits.some(x => x.rank === 0);
    const message = unavailable() || (capital ? '한양(한성부)은 도성으로 분류해 고을 목록에서 제외했습니다.'
      : hits.length ? '' : '일치하는 지역이 없습니다. 지금의 지명으로도 찾아보세요.');
    status.textContent = message || '검색 결과 ' + hits.length + '개';
    if (message) {
      const note = document.createElement('li');
      note.className = 'none';
      note.textContent = message;
      sug.append(note);
    }
    for (const {place, alias} of hits) {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = place.name;
      const detail = document.createElement('small');
      detail.textContent = [alias && '별칭 ‘' + alias + '’', place.hanja,
        place.id.startsWith('p-') ? '도 단위 기록' : place.modern || place.province].filter(Boolean).join(' · ');
      b.append(detail);
      b.onclick = () => {
        close();
        q.blur();
        pick(place.id, alias);
      };
      li.append(b);
      sug.append(li);
    }
    sug.hidden = false;
    q.setAttribute('aria-expanded', 'true');
  }
  q.addEventListener('input', draw);
  box.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.key === 'Escape' && !sug.hidden) {
      e.preventDefault();
      e.stopPropagation();
      close();
      q.focus();
      return;
    }
    if (sug.hidden && ['ArrowDown','ArrowUp'].includes(e.key)) draw();
    const buttons = [...sug.querySelectorAll('button')];
    if (!buttons.length) return;
    if (e.key === 'Enter' && e.target === q) {
      e.preventDefault();
      buttons[0].click();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const i = buttons.findIndex(b => b === e.target);
      const next = e.key === 'ArrowDown' ? i + 1 : i === -1 ? buttons.length - 1 : i - 1;
      (buttons[next] ?? q).focus();
    }
  });
  document.addEventListener('click', e => { if (!box.contains(e.target as Node)) close(); });
  box.addEventListener('focusout', e => { if (e.relatedTarget && !box.contains(e.relatedTarget as Node)) close(); });
  return () => { if (!sug.hidden && document.activeElement === q) draw(); };
}
