// 진동(햅틱)
// - 안드로이드: navigator.vibrate로 패턴 배열을 그대로 써요.
// - 아이폰(사파리 18 이상): vibrate가 없어서 숨긴 스위치를 눌러 '톡' 한 번만 내요.
//   이 방법은 터치 처리 중에 바로 눌러야만 울려서, 박자 패턴은 못 내고 단일 틱만 돼요.
// 설정에서 끌 수 있어요 (S.settings.haptic === false).
import { S } from './state.js';

// 이름별 패턴: [울림, 쉼, 울림, ...] (ms)
export const HAPTIC = {
  tap: [12],             // 몸 터치
  pat: [10, 35, 10],     // 머리 쓰다듬기
  chest1: [16],          // 특수 1단계
  chest2: [18, 40, 14],  // 특수 2단계
  chest3: [22, 45, 16],  // 특수 3단계
};

let sw = null;
function iosTick() {
  if (!sw) {
    const l = document.createElement('label'), i = document.createElement('input');
    i.type = 'checkbox'; i.setAttribute('switch', ''); l.appendChild(i);
    // 화면 밖으로 빼지 않고 크기 0으로 숨겨요 (눌러도 스크롤이 튀지 않게)
    l.style.cssText = 'position:fixed;inset:0 auto auto 0;width:0;height:0;overflow:hidden;opacity:0;pointer-events:none';
    l.setAttribute('aria-hidden', 'true'); i.tabIndex = -1;
    document.body.appendChild(l); sw = l;
  }
  sw.click();
}
const nav = typeof navigator !== 'undefined' ? navigator : {};
const canVibrate = typeof nav.vibrate === 'function';
const isIOS = /iP(hone|ad|od)/.test(nav.userAgent || '') || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);

// 꼭 클릭·터치 처리 안에서 바로(동기로) 불러 주세요
export function haptic(name) {
  if (S?.settings?.haptic === false) return;
  const p = HAPTIC[name]; if (!p) return;
  try {
    if (canVibrate) navigator.vibrate(p);
    else if (isIOS) iosTick();
  } catch { }
}
