// 진동(햅틱): 안드로이드는 navigator.vibrate로 패턴을 그대로 쓰고,
// 아이폰(사파리 18 이상)은 vibrate가 없어서 숨긴 스위치를 눌러 '톡' 한 번씩을 패턴 박자에 맞춰 내요.
// 설정에서 끌 수 있어요 (S.settings.haptic === false).
import { S } from './state.js';

// 이름별 패턴: [울림, 쉼, 울림, ...] (ms)
export const HAPTIC = {
  tap: [14],                              // 머리·몸 터치: 가볍게 톡
  pat: [10, 40, 10],                      // 머리 쓰다듬기: 토독
  chest1: [22],                           // 특수 1단계: 말랑하게 한 번
  chest2: [26, 50, 14],                   // 특수 2단계: 퉁-통
  chest3: [32, 46, 18, 46, 10],           // 특수 3단계: 출렁-출-렁
};

let sw = null;
function iosTick() {
  if (!sw) {
    const l = document.createElement('label'), i = document.createElement('input');
    i.type = 'checkbox'; i.setAttribute('switch', ''); l.appendChild(i);
    l.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;pointer-events:none';
    l.setAttribute('aria-hidden', 'true'); document.body.appendChild(l); sw = l;
  }
  sw.click();
}
const canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
const isIOS = typeof navigator !== 'undefined' && /iP(hone|ad|od)/.test(navigator.userAgent || '') ||
  (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function haptic(name) {
  if (S?.settings?.haptic === false) return;
  const p = HAPTIC[name] || (Array.isArray(name) ? name : null); if (!p) return;
  try {
    if (canVibrate) { navigator.vibrate(p); return; }
    if (isIOS) { let t = 0; p.forEach((ms, k) => { if (k % 2 === 0) { if (t === 0) iosTick(); else setTimeout(iosTick, t); } t += ms; }); }
  } catch { }
}
