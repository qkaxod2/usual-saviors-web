// 사원 대사 음성: data/voice.json에 적힌 파일을, 같은 자리의 대사가 나올 때 틀어요.
// voice.json은 game.json의 대사(intro, lines, affLines, touch.head/body/chest, lvLines, dupLines)와 같은 모양이에요.
// 음성이 없는 대사는 조용히 넘어가요. 새 대사가 나오면 앞 대사 음성은 멈춰요.
import { audio } from './util.js';
import { S } from './state.js';

let V = null, loading = null;
const MAP = {};      // 사원 id → (대사 글 → 파일 경로)
let cur = null;      // 지금 나오는 음성

export function loadVoices() {
  return loading ||= fetch('data/voice.json', { cache: 'no-cache' })
    .then(r => r.ok ? r.json() : {}).catch(() => ({})).then(j => (V = j));
}
loadVoices();

function mapFor(c) {
  if (!V || !c) return null;
  if (MAP[c.id]) return MAP[c.id];
  const v = V[c.id]; if (!v) return (MAP[c.id] = {});
  const m = {}, dir = v.dir || '';
  // 대사 자리와 파일 자리를 나란히 훑어서 글 → 파일을 이어요
  const walk = (t, f) => {
    if (typeof t === 'string' && typeof f === 'string') { if (f) m[t] = dir + f; return; }
    if (Array.isArray(t) && Array.isArray(f)) t.forEach((x, i) => walk(x, f[i]));
    else if (t && f && typeof t === 'object' && typeof f === 'object') for (const k of Object.keys(t)) walk(t[k], f[k]);
  };
  walk(c.intro, v.intro); walk(c.lines, v.lines); walk(c.affLines, v.affLines);
  walk(c.touch?.head, v.head); walk(c.touch?.body, v.body); walk(c.touch?.chest, v.chest);
  walk(c.lvLines, v.lvLines); walk(c.dupLines, v.dupLines);
  if (c.skill?.name && v.skill) m['skill:' + c.skill.name] = dir + v.skill;
  return (MAP[c.id] = m);
}

export const hasVoice = (c, text) => !!mapFor(c)?.[text];
export function stopVoice() { if (cur) { cur.pause(); cur = null; } }

// c: 사원, text: game.json에 적힌 그대로의 대사 (이름 바꾸기 전 글)
export function voice(c, text) {
  const f = mapFor(c)?.[text];
  const vol = S?.settings?.voice ?? .8;
  if (!f || audio.muted || !vol) return null;
  stopVoice();
  const a = new Audio(f); a.volume = vol; cur = a;
  a.addEventListener('ended', () => { if (cur === a) cur = null; });
  a.play().catch(() => { });
  return a;
}
export const skillVoice = c => c?.skill?.name ? voice(c, 'skill:' + c.skill.name) : null;
