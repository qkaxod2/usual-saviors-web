// 메인 스토리 밖의 이야기: 캐릭터 스토리 · 이벤트 스토리
// 데이터는 data/game.json의 game.stories 한 곳에 모여요. 한 묶음(캐릭터 한 명의 이야기, 이벤트 하나)마다
//   { id, kind: 'char' | 'event', title, desc, charId(캐릭터), banner(그림 이름), need, eps: [화…] }
// 이벤트만 쓰는 칸: period {start, end}, reruns [{start, end}], after 'archive' | 'open'
// 화: { id, title, need, pre, post, enemies, reward } (pre·post·enemies는 메인 스토리 스테이지와 같아요)
// 클리어 기록은 메인 스토리와 같은 S.cleared[화 id]에 남아서, 메신저 trigger {type:'clear', value: 화 id}도 그대로 써요.
import { G, charById } from './data.js';
import { S } from './state.js';

// 원고 확인용: 주소에 ?draft를 붙이면 draft: true인 묶음도 보여요 (배포본에서도 플레이어에게는 안 보여요)
const DRAFT = typeof location !== 'undefined' && /[?&]draft\b/.test(location.search);
export const stories = kind => (G.stories || []).filter(c => (!kind || c.kind === kind) && (!c.draft || DRAFT));
export const storyById = id => (G.stories || []).find(c => c.id === id);
export function epById(id) {
  for (const col of G.stories || []) { const ep = (col.eps || []).find(e => e.id === id); if (ep) return { col, ep }; }
  return null;
}
export const charStories = charId => stories('char').filter(c => c.charId === charId);

// ---- 날짜 ----
// '2026-12-01'처럼 날짜만 적으면 시작은 그날 0시, 끝은 그날 밤 23:59:59 (기기 시간 기준)
// 시각까지 정하려면 '2026-12-01T10:00+09:00'처럼 적어요
export function parseDate(s, end) {
  if (!s) return end ? Infinity : -Infinity;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) { const [y, m, d] = s.split('-').map(Number); return end ? new Date(y, m - 1, d, 23, 59, 59, 999).getTime() : new Date(y, m - 1, d).getTime(); }
  const t = Date.parse(s); return isNaN(t) ? (end ? Infinity : -Infinity) : t;
}
const within = (w, now) => now >= parseDate(w.start) && now <= parseDate(w.end, true);

// 이벤트 상태
//   soon: 시작 전 (목록에 '곧 시작'으로만 떠요) · live: 기간 중 · rerun: 복각 기간 중
//   perm: 기간이 끝났지만 상시 개방(after: 'open') · ended: 끝남(after: 'archive', 읽은 화만 기록실에서 다시 보기)
export function eventState(col, now = Date.now()) {
  if (col.kind !== 'event') return 'perm';
  const p = col.period || {};
  if (within(p, now)) return 'live';
  const rr = (col.reruns || []).find(w => within(w, now));
  if (rr) return 'rerun';
  if (now < parseDate(p.start)) return 'soon';
  return col.after === 'open' ? 'perm' : 'ended';
}
// 지금 열려 있는 기간의 끝 (남은 시간 표시용). 끝이 없으면 Infinity
export function eventEnd(col, now = Date.now()) {
  const st = eventState(col, now);
  if (st === 'live') return parseDate(col.period?.end, true);
  if (st === 'rerun') return parseDate((col.reruns || []).find(w => within(w, now)).end, true);
  return Infinity;
}
export const eventPlayable = col => ['live', 'rerun', 'perm'].includes(eventState(col));

// ---- 해금 조건 ----
// need: { own: true | 사원 id, aff: 숫자, lv: 숫자, limit: 숫자, clear: 화/스테이지 id 또는 목록, prev: false }
//   own: true · aff · lv · limit은 묶음의 사원(charId) 기준이에요. 이벤트는 own에 사원 id를 적어요.
//   prev: 기본으로 앞 화를 끝내야 다음 화가 열려요. false면 순서 없이 열려요.
// 반환: 못 채운 조건 설명 목록 (비어 있으면 열림)
export function needLeft(need = {}, charId) {
  const out = [];
  const ownId = need.own === true ? charId : need.own;
  const o = charId ? S.owned[charId] : null;
  if (ownId && !S.owned[ownId]) out.push(`${charById(ownId)?.name || ownId} 보유`);
  if (need.aff && !(o && o.aff >= +need.aff)) out.push(`호감도 ${need.aff}`);
  if (need.lv && !(o && o.lv >= +need.lv)) out.push(`레벨 ${need.lv}`);
  if (need.limit && !(o && o.limit >= +need.limit)) out.push(`승진 ${need.limit}단계`);
  for (const id of [].concat(need.clear || [])) if (!S.cleared[id]) out.push(`${clearName(id)} 클리어`);
  return out;
}
// 스테이지/화 id → 보여 줄 이름 ('3-10' 같은 앞 번호, 없으면 화 제목)
function clearName(id) {
  for (const ch of G.chapters || []) { const s = (ch.stages || []).find(x => x.id === id); if (s) return s.title.split(/\.\s|\s/)[0]; }
  const e = epById(id); return e ? `「${e.ep.title}」` : id;
}
// 묶음 자체가 열렸는지 (캐릭터 스토리는 기본으로 그 사원을 가지고 있어야 열려요)
export function colLeft(col) {
  const need = col.need || (col.kind === 'char' ? { own: true } : {});
  const left = needLeft(need, col.charId);
  if (col.kind === 'event') {
    const st = eventState(col);
    if (st === 'soon') left.unshift('기간 전');
    else if (st === 'ended') left.unshift('기간 종료');
  }
  return left;
}
// 화가 열렸는지: 묶음 조건 + 앞 화 + 화 조건
export function epLeft(col, ep) {
  const left = colLeft(col);
  const i = col.eps.indexOf(ep), need = ep.need || {};
  if (need.prev !== false && i > 0 && !S.cleared[col.eps[i - 1].id]) left.push('앞 화 클리어');
  left.push(...needLeft(need, col.charId));
  return left;
}
export const epOpen = (col, ep) => !epLeft(col, ep).length;
export const colDone = col => (col.eps || []).filter(e => S.cleared[e.id]).length;
// 보상: 숫자면 보석, 객체면 그대로 (없으면 보석 50 · 크레딧 3,000)
export const epReward = ep => typeof ep.reward === 'object' && ep.reward ? ep.reward : { gems: +ep.reward || 50, gold: 3000 };
// 새로 읽을 수 있는 화가 있는 묶음 (빨간 점)
export const colNew = col => (col.eps || []).some(e => !S.cleared[e.id] && epOpen(col, e));
export const sideBadge = () => stories().some(colNew);
