// 전투: 2D 횡스크롤 실시간 SD 픽셀 풀오토 배틀러 + 관리관 「存」 인장 개입
// - 기존 runBattle(opt) API 100% 호환: Promise<{ win, rounds, why, alive }>
// - 4인 SD 픽셀 스쿼드가 실시간으로 자동 이동·공격·스킬·투사체 교전 (15~25초 컷)
// - 기본 AUTO ON + x1 / x2 / x3 배속 지원, 원할 때 하단 카드 1탭 필살기 & 「存」 인장 결재 개입
import { $, esc, sfx, bgm, sleep, rand, pick, confirmBox } from './util.js';
import { G, libImg, upper, small, standing, elemMult, bgCss } from './data.js';
import { S, stats, save } from './state.js';

const n0 = n => Math.round(n).toLocaleString('ko-KR');
const SPEED_MULT = { 1: 1, 2: 1.75, 3: 2.8 };
const ULT_MAX = 100;
const STAMP_MAX = 100;

// 근접 돌진형 vs 원거리 투사체형 구분
const MELEE_IDS = new Set(['5zvh4iqz', 'wapg2t2s', 'am2t6k8s', 'hadi261011', 'garm261014']);
const PROJ_COLOR = {
  hk7c2a9t: ['#ffe27a', '#b0e0ff'], vfxeutvu: ['#fff099', '#ffffff'], kz9n4h2a: ['#ffaa44', '#ffe088'],
  al8c3e5x: ['#b87cff', '#66d9ff'], er4l7a1z: ['#ffe680', '#ffffff'], zm5e1l4r: ['#c47aff', '#ff6699'],
  hz3x8m2q: ['#66e0ff', '#d8f8ff'], bart261011: ['#ff88c2', '#ffd6ea'], makina261011: ['#60e6ff', '#ffe066'],
  xiao261011: ['#ff5a4e', '#ffd466'], cululu261012: ['#b8ecff', '#fff6cc'], mirkalla261013: ['#d6334c', '#ff7a8a'],
  shun261016: ['#a855f7', '#e11d48'], otina261016: ['#ffd466', '#92dac6'],
};
const ELEM_COL = { '신앙': '#f2c14e', '망각': '#a27cff', '해석': '#4fc3ff' };

// 전장 이동: 사원·적이 실제로 달려들고, 거리를 재고, 서로 밀어내며 싸워요
const FIELD = { x0: 34, x1: 926, y0: 298, y1: 408 }; // 발이 설 수 있는 범위
const RUN_SPD = 330; const DASH_K = 7.5;     // 속도 100 기준 초당 최고 달리기 px
const ACCEL = 2200;      // 초당 속도 변화 한도 (클수록 날렵)
const ARRIVE = 70;       // 이 거리 안에서 감속
const SEP_FORCE = 1000;  // 겹칠 때 벌어지는 속도

// 스프라이트 시트 매니페스트 & 이미지 캐시 (최초 1회 로드)
let _spriteMeta = null;
const _spriteImgs = new Map();
async function loadSprites(charIds) {
  if (!_spriteMeta) {
    try {
      const r = await fetch('data/sprites.json');
      if (r.ok) _spriteMeta = await r.json();
      else _spriteMeta = {};
    } catch { _spriteMeta = {}; }
  }
  await Promise.all(charIds.map(id => {
    const m = _spriteMeta[id];
    if (!m || _spriteImgs.has(id)) return Promise.resolve();
    return new Promise(res => {
      const im = new Image();
      im.onload = () => { _spriteImgs.set(id, im); res(); };
      im.onerror = () => res();
      im.src = m.sheet;
    });
  }));
}

// 도트 연출 시트 (img/fx/fx.png, 만드는 스크립트: scripts/fx/make_fx.py)
// 32px 칸 이펙트 6줄(타격·베기·회복·보호막·브레이크·투사체/착탄) + 16px 상태 아이콘 1줄 + 96px 「存」 인장
const FX_ROW = { hit: 0, slash: 1, heal: 2, shield: 3, brk: 4, bolt: 5, ring: 5 };
const FX_ICON = { shield: 0, atk: 1, heal: 2, mark: 3, bleed: 4, curse: 5, charm: 6, taunt: 7, brk: 8, crit: 9 };
const FX_PLAIN = new Set(['heal', 'brk']); // 원래 색 그대로 쓰는 줄 (나머지는 속성 색으로 물들여요)
let _fxImg = null;
const _fxTint = new Map();
function loadFx() {
  if (_fxImg) return Promise.resolve();
  return new Promise(res => {
    const im = new Image();
    im.onload = () => { _fxImg = im; res(); };
    im.onerror = () => res();
    im.src = 'img/fx/fx.png';
  });
}
// 흰색으로 그린 이펙트 줄을 색으로 물들인 캔버스 (색마다 한 번만 만들어요)
function fxRow(row, color) {
  const key = row + '|' + color;
  if (_fxTint.has(key)) return _fxTint.get(key);
  const c = document.createElement('canvas'); c.width = 192; c.height = 32;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.drawImage(_fxImg, 0, row * 32, 192, 32, 0, 0, 192, 32);
  g.globalCompositeOperation = 'multiply'; g.fillStyle = color; g.fillRect(0, 0, 192, 32);
  g.globalCompositeOperation = 'destination-in'; g.drawImage(_fxImg, 0, row * 32, 192, 32, 0, 0, 192, 32);
  _fxTint.set(key, c);
  return c;
}

// 컷인 헬퍼 (기존 페르소나식 눈 띠 컷인 유지)
const CUT0 = { x: .5, y: .28, w: .3, ar: .684 };
const cutArt = c => upper(c) || standing(c);
const cutPos = (cut, fw, cx, cy) => {
  const w = fw / cut.w, h = w / cut.ar;
  return `width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;left:${(cx - cut.x * w).toFixed(1)}px;top:${(cy - cut.y * h).toFixed(1)}px`;
};

const NAME_AI = { '청소부': 'swarm', '청소부 킹': 'king' };

function makeAlly(c, idx, total) {
  const s = stats(c);
  const ult = c.skill || { kind: 'dmg', power: 1.6, name: '필살기' };
  const pas = ult.passive ? ult : null;
  const melee = MELEE_IDS.has(c.id);
  const roleX = c.role === 'def' ? 355 : (melee ? 305 : (c.role === 'sup' ? 195 : 245));
  const laneY = 338 + (idx - (total - 1) / 2) * 32;
  return {
    side: 'a', id: c.id, c, name: c.name, label: c.name, elem: c.elem, role: c.role,
    melee, ...s, mhp: s.hp, ult, pas,
    en: pas ? 0 : 40, shield: 0, buf: 0, bufT: 0, tauntT: 0,
    x: -70 - idx * 45, y: laneY, homeX: roleX - idx * 14, homeY: laneY,
    state: 'walk', stT: 0, cd: rand(0.25, 0.7), flashT: 0, kbX: 0, hopT: idx * 0.4,
    lungeX: 0, lungeY: 0,
    range: melee ? rand(84, 96) : (c.role === 'def' ? rand(150, 190) : c.role === 'sup' ? rand(300, 350) : rand(230, 280)),
    face: 1, laneY: laneY, wob: rand(0, 6.28), tgt: null, retT: 0, dashV: 0, kbV: 0, jumpT: 0, jumpD: 0.3, jumpH: 0,
    vx: 0, vy: 0, sepX: 0, sepY: 0, backT: 0, animT: 0, spdNow: 0, trail: [],
  };
}

function makeFoe(e, idx, total, scale) {
  const k = scale || 1;
  const ai = e.ai || NAME_AI[e.name] || (e.boss ? 'boss' : 'basic');
  const tough = e.tough || (e.boss ? 6 : 3);
  const homeX = e.boss ? 740 : 650 + (idx % 2) * 75 + Math.floor(idx / 2) * 40;
  const laneY = 342 + (idx - (total - 1) / 2) * 34;
  return {
    side: 'e', src: e, name: e.name, label: e.name, elem: e.elem || '망각',
    boss: !!e.boss, ai,
    hp: Math.round(e.hp * k), mhp: Math.round(e.hp * k),
    atk: Math.round(e.atk * Math.sqrt(k)), def: Math.round(e.def * Math.sqrt(k)),
    spd: e.spd || 100,
    tough, mtough: tough, broken: false, breakT: 0,
    buf: 0, bufT: 0, mark: 0, markT: 0, bleed: 0, bleedT: 0, bleedTick: 0,
    x: 1030 + idx * 55, y: laneY, homeX, homeY: laneY,
    state: 'walk', stT: 0, cd: rand(0.9, 1.5), flashT: 0, kbX: 0, hopT: idx * 0.6,
    lungeX: 0, lungeY: 0, img: null,
    range: e.boss ? 112 : rand(80, 90), face: -1, laneY: laneY, wob: rand(0, 6.28), tgt: null, retT: 0, dashV: 0, kbV: 0, jumpT: 0, jumpD: 0.3, jumpH: 0,
    vx: 0, vy: 0, sepX: 0, sepY: 0, backT: 0, animT: 0, spdNow: 0, trail: [],
  };
}

// 점프 높이 (스킬 도약 · 돌진 깡충)
const jumpY = u => (u.jumpT > 0 ? Math.sin(Math.PI * (1 - u.jumpT / u.jumpD)) * u.jumpH : 0);

// 픽셀 적(청소부 / 청소부 킹 / 일반 이형) 프로시저럴 도트 렌더러 (이미지가 없을 때 사용)
function drawPixelFoe(ctx, u, t) {
  const s = u.boss ? 2.4 : 1.55;
  ctx.save();
  ctx.translate(u.x + u.kbX + u.lungeX, u.y + u.lungeY - jumpY(u));
  const bob = Math.sin(t * 7 + u.hopT) * 2.5;
  ctx.scale(s * -(u.face || -1), s);
  const flash = u.flashT > 0;
  const bodyCol = flash ? '#ffffff' : (u.ai === 'king' ? '#6c7282' : (u.ai === 'swarm' ? '#7e8494' : '#6c5a8a'));
  const darkCol = flash ? '#ffe0e0' : '#262230';
  const segCol  = flash ? '#ffffff' : (u.ai === 'king' ? '#505666' : '#5e6474');

  // 다리(꿈틀거림)
  ctx.fillStyle = darkCol;
  for (let i = -2; i <= 2; i++) {
    const legOff = Math.sin(t * 16 + i * 1.4) * 2;
    ctx.fillRect(i * 6 - 1, -4 + legOff, 2, 5);
  }
  // 몸통 마디 (좀벌레/이형 실루엣)
  ctx.fillStyle = darkCol;
  ctx.fillRect(-20, -18 + bob, 40, 16);
  ctx.fillStyle = bodyCol;
  ctx.fillRect(-18, -16 + bob, 36, 12);
  ctx.fillStyle = segCol;
  for (let sx = -10; sx <= 10; sx += 7) ctx.fillRect(sx, -16 + bob, 2, 12);
  // 턱 & 더듬이 (왼쪽을 향해 아군을 봄)
  ctx.fillStyle = darkCol;
  ctx.fillRect(-24, -12 + bob, 5, 4);
  ctx.fillRect(-28, -18 + bob + Math.sin(t * 12) * 1.5, 8, 2);
  ctx.fillRect(-26, -8 + bob - Math.sin(t * 12) * 1.5, 6, 2);
  // 청소부 킹 전용: 머리 뒤 '빈자리' 약점 (브레이크 시 붉게 빛남)
  if (u.boss) {
    ctx.fillStyle = u.broken ? '#ff5c6c' : '#2a2434';
    ctx.fillRect(-12, -14 + bob, 6, 6);
    if (u.broken) {
      ctx.fillStyle = '#fff0f2';
      ctx.fillRect(-10, -12 + bob, 2, 2);
    }
  }
  ctx.restore();
}

// opt: { title, bg, enemies, squad(chars), scale, music, limit }
export function runBattle(opt) {
  return new Promise(async resolve => {
    const A = opt.squad.map((c, i) => makeAlly(c, i, opt.squad.length));
    const E = opt.enemies.map((e, i) => makeFoe(e, i, opt.enemies.length, opt.scale));
    const cnt = {}; E.forEach(e => { cnt[e.name] = (cnt[e.name] || 0) + 1; });
    const seen = {};
    E.forEach(e => {
      if (cnt[e.name] > 1) { seen[e.name] = (seen[e.name] || 0) + 1; e.label = `${e.name} ${'ABCDEFGH'[seen[e.name] - 1]}`; }
      const u = libImg('enemy', e.name);
      if (u) { const im = new Image(); im.onload = () => { e.img = im; }; im.src = u; }
    });

    await Promise.all([loadSprites(A.map(a => a.id)), loadFx()]);

    const ov = $('#ov'); ov.hidden = false;
    // 기본값: 조작 최소화를 위해 auto 기본 ON (유저가 명시적으로 끈 적 없으면 true)
    let auto = S.settings.auto !== false;
    let speed = SPEED_MULT[S.settings.speed] ? S.settings.speed : 2;
    let over = false, elapsed = 0, stampEn = 45, shakeT = 0, stampFxT = 0, cutinBusy = false;
    const limitSec = opt.limit ? Math.max(25, Math.round(opt.limit * 1.8)) : 0;

    const particles = [];
    const projs = [];
    const floats = [];
    const fxs = [];

    bgm(opt.music || (E.some(e => e.boss) ? (G.prog?.scene?.boss || '보스전') : (G.prog?.scene?.battle || '전투')));

    ov.innerHTML = `<div class="battle pxb ${speed === 3 ? 'fast' : ''}" style='${bgCss(opt.bg)}'>
      <div class="bt-top">
        <button class="back" id="btRun">후퇴</button>
        <span class="ttl">${esc(opt.title || '')}</span>
        <span class="bt-round" id="btTimer">00:00</span>
        <button class="btn sub sm" id="btSpd">x${speed}</button>
        <button class="btn sub sm ${auto ? 'on' : ''}" id="btAuto">${auto ? 'AUTO ON' : 'AUTO OFF'}</button>
      </div>
      <canvas id="btCanvas" width="960" height="540"></canvas>
      <div class="bt-banner" id="btBanner"></div>
      <div class="px-hud">
        <div class="px-dock" id="pxDock"></div>
        <button class="px-stamp" id="pxStamp" disabled>
          <span class="st-ch">存</span>
          <span class="st-lb">결재 인장</span>
          <span class="st-bar"><i id="pxStampBar" style="width:45%"></i></span>
        </button>
      </div>
      <div class="cutin" id="cutin"></div>
    </div>`;

    const canvas = $('#btCanvas', ov);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;

    const alive = arr => arr.filter(u => u.hp > 0);
    const banner = (html, big) => {
      const b = $('#btBanner', ov);
      if (!b) return;
      b.className = 'bt-banner' + (big ? ' big' : '');
      b.innerHTML = html;
      void b.offsetWidth;
      b.classList.add('on');
    };
    const hideBanner = () => $('#btBanner', ov)?.classList.remove('on');

    function addFloat(x, y, text, color = '#fff', big = false, icon = null) {
      floats.push({ x: x + rand(-14, 14), y: y + rand(-8, 6), vy: big ? -52 : -38, text, color, big, icon, life: 0.95, max: 0.95 });
    }
    // 도트 이펙트 한 번 재생: kind = hit/slash/heal/shield/brk/bolt/ring
    function addFx(kind, x, y, o = {}) {
      if (!_fxImg) return;
      fxs.push({ kind, x, y, t: 0, dur: o.dur || 0.32, start: o.start || 0, frames: o.frames || 6, color: o.color || '#ffffff', scale: o.scale || 2, flip: !!o.flip });
    }
    function addBurst(x, y, color, count = 10) {
      for (let i = 0; i < count; i++) {
        const ang = rand(0, Math.PI * 2), spd = rand(40, 170);
        particles.push({ x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd - 35, size: rand(3, 6), color, life: rand(0.25, 0.55), max: 0.55 });
      }
    }

    // 하단 아군 필살기 도크 초기 렌더
    function renderDock() {
      const dock = $('#pxDock', ov);
      if (!dock) return;
      dock.innerHTML = A.map((a, i) => {
        const full = a.hp > 0 && !a.pas && a.en >= ULT_MAX;
        const face = small(a.c);
        return `<button class="px-card ${a.hp <= 0 ? 'dead' : ''} ${full ? 'ult' : ''}" data-a="${i}">
          <div class="pc-art">${face ? `<img src="${face}" alt="">` : `<span>${esc(a.name[0])}</span>`}</div>
          <div class="pc-info">
            <div class="pc-nm"><span class="el el-${esc(a.elem)}">${esc(String(a.elem || '')[0])}</span>${esc(a.name)}</div>
            <div class="pc-bar hp"><i style="width:${Math.max(0, a.hp / a.mhp * 100)}%"></i></div>
            ${a.shield > 0 ? `<div class="pc-bar sh"><i style="width:${Math.min(100, a.shield / a.mhp * 100)}%"></i></div>` : ''}
            ${a.pas ? `<div class="pc-pas">${esc(a.pas.tag || '패시브')}</div>` : `<div class="pc-bar en ${full ? 'full' : ''}"><i style="width:${Math.min(100, a.en)}%"></i></div>`}
          </div>
          ${full ? '<span class="pc-ult">필살!</span>' : ''}
        </button>`;
      }).join('');
      const stBtn = $('#pxStamp', ov);
      const stBar = $('#pxStampBar', ov);
      if (stBtn && stBar) {
        stBar.style.width = `${Math.min(100, stampEn)}%`;
        const ready = stampEn >= STAMP_MAX && !over;
        stBtn.disabled = !ready;
        stBtn.classList.toggle('ready', ready);
      }
    }

    function calcDmg(src, dst, mult, pierce = false) {
      let d = src.atk * (1 + (src.buf || 0)) * mult * elemMult(src.elem, dst.elem) * (120 / (120 + dst.def));
      if (dst.side === 'a') {
        if (dst.role === 'def') d *= 0.85;
        if (dst.pas?.cut) d *= 1 - dst.pas.cut;
      } else {
        if (dst.broken) d *= dst.boss ? 2.0 : 1.5;
        if (dst.buf < 0) d *= 1 - dst.buf * 0.75;
        if (dst.markT > 0) d *= 1 + (dst.mark || 0.25);
      }
      const crit = Math.random() < 0.14;
      d = Math.max(1, Math.round(d * rand(0.92, 1.08) * (crit ? 1.5 : 1)));
      let left = d;
      if (dst.shield > 0 && !pierce) {
        const blk = Math.min(dst.shield, left);
        dst.shield -= blk; left -= blk;
      }
      dst.hp = Math.max(0, dst.hp - left);
      dst.flashT = 0.16;
      dst.kbX = dst.side === 'e' ? 14 : -14;
      if (dst.state !== 'skill' && dst.state !== 'attack') setState(dst, 'hit', 0.18);
      if (src.side === 'a' && src.pas?.drain && left > 0) {
        const heal = Math.max(1, Math.round(left * src.pas.drain));
        src.hp = Math.min(src.mhp, src.hp + heal);
        addFloat(src.x, src.y - 86, `+${n0(heal)}`, '#7dffb5', false, 'heal');
      }
      if (dst.side === 'e' && dst.hp > 0 && !dst.broken) {
        const tDrop = (mult >= 1.5 ? 2 : 1) + (dst.markT > 0 ? 1 : 0);
        dst.tough = Math.max(0, dst.tough - tDrop);
        if (dst.tough === 0) {
          dst.broken = true; dst.breakT = 4.5; hitStop(0.08);
          addFloat(dst.x, dst.y - 108, 'BREAK!', '#ffd166', true, 'brk');
          addFx('brk', dst.x, dst.y - 50, { scale: 3, dur: 0.5 });
          shakeT = 0.18; sfx('break');
        }
      }
      const adv = elemMult(src.elem, dst.elem) > 1;
      addFloat(dst.x, dst.y - 84, `${n0(d)}${crit ? '!' : ''}`, crit ? '#ffd166' : (adv ? '#7dd3fc' : '#ffffff'), crit, crit ? 'crit' : null);
      addBurst(dst.x, dst.y - 46, ELEM_COL[src.elem] || '#ffffff', crit ? 14 : 7);
      addFx('hit', dst.x + rand(-8, 8), dst.y - 46 + rand(-10, 6), { color: src.side === 'e' ? '#ff8c66' : (ELEM_COL[src.elem] || '#ffffff'), scale: crit ? 3 : 2, dur: 0.26 });
      if (dst.side === 'a' && !dst.pas) dst.en = Math.min(ULT_MAX, dst.en + 8);
      if (src.side === 'a' && !src.pas) src.en = Math.min(ULT_MAX, src.en + (dst.hp <= 0 ? 18 : 14));
      stampEn = Math.min(STAMP_MAX, stampEn + (src.side === 'a' ? 5 : 2));
      return d;
    }

    // 페르소나식 필살기 컷인 (x3 배속 시 0.35초 초고속)
    async function showCutin(a) {
      if (speed === 3) {
        addFloat(a.x, a.y - 115, a.ult.name, ELEM_COL[a.elem] || '#ffd166', true);
        return;
      }
      cutinBusy = true;
      const ci = $('#cutin', ov);
      if (ci) {
        const art = cutArt(a.c);
        const cut = a.c.cut || CUT0;
        ci.className = `cutin on c-${esc(a.elem)}`;
        ci.innerHTML = `<div class="ci-dim"></div>
          <div class="ci-eye"><div class="ci-eyein">${art ? `<img src="${art}" style="${cutPos(cut, 210, 560, 66)}">` : ''}</div></div>
          <div class="ci-txt"><span class="ci-who"><span class="el el-${esc(a.elem)}">${esc(a.elem)}</span>${esc(a.name)}</span>
          <b class="${a.ult.name.length > 9 ? 'long' : ''}">${esc(a.ult.name)}</b></div>`;
        sfx('skill');
        await sleep(speed === 2 ? 420 : 620);
        ci.classList.add('off');
        await sleep(140);
        ci.className = 'cutin'; ci.innerHTML = '';
      }
      cutinBusy = false;
    }

    async function castUlt(a) {
      if (over || a.hp <= 0 || a.pas || a.en < ULT_MAX || cutinBusy) return;
      a.en = 0; setState(a, 'skill', 0.55);
      a.jumpT = a.jumpD = 0.55; a.jumpH = 46;
      await showCutin(a);
      if (over) return;
      const foes = alive(E), allies = alive(A);
      if (!foes.length) return;
      const sk = a.ult, p = sk.power || 1.8;
      const primary = foes.sort((x, y) => x.hp - y.hp)[0];
      shakeT = 0.22; hitStop(0.07);

      if (sk.selfCost) {
        a.hp = Math.max(1, Math.round(a.hp - a.mhp * sk.selfCost));
      }
      switch (sk.kind) {
        case 'dmg':
          calcDmg(a, primary, p);
          break;
        case 'aoe':
          foes.forEach(f => calcDmg(a, f, p * 0.85));
          break;
        case 'rend':
          foes.forEach(f => {
            calcDmg(a, f, p * 0.8);
            f.bleed = Math.round(a.atk * (sk.bleed || 0.45)); f.bleedT = 6; f.bleedTick = 1.5;
            addFx('slash', f.x, f.y - 50, { color: '#ff5c6c', scale: 3, flip: true });
          });
          break;
        case 'curse':
          foes.forEach(f => {
            calcDmg(a, f, p * 0.85);
            f.buf = -0.25; f.bufT = 5.5; f.debuff = 'curse';
            addFloat(f.x, f.y - 102, '공포', '#c496ff', false, 'curse');
          });
          break;
        case 'debuff':
          foes.forEach(f => {
            calcDmg(a, f, p * 0.65);
            f.buf = -0.3; f.bufT = 6.0; f.debuff = 'charm';
            addFloat(f.x, f.y - 102, '매료!', '#ff88c2', false, 'charm');
          });
          break;
        case 'mark':
          calcDmg(a, primary, p * 0.75);
          primary.mark = 0.35; primary.markT = 6.5;
          addFloat(primary.x, primary.y - 104, sk.markLabel || '조준!', '#60e6ff', false, 'mark');
          addFx('ring', primary.x, primary.y - 50, { color: '#60e6ff', start: 2, frames: 4, scale: 3, dur: 0.4 });
          break;
        case 'heal':
        case 'mend':
          allies.forEach(al => {
            const h = Math.round(a.atk * p * 1.15);
            al.hp = Math.min(al.mhp, al.hp + h);
            addFloat(al.x, al.y - 90, `+${n0(h)}`, '#7dffb5', true, 'heal');
            addBurst(al.x, al.y - 45, '#7dffb5', 8);
            addFx('heal', al.x, al.y - 50, { scale: 2, dur: 0.6 });
          });
          break;
        case 'shield':
          allies.forEach(al => {
            const sh = Math.round(a.mhp * 0.28 + a.atk * p * 0.6);
            al.shield = Math.max(al.shield, sh);
            addFloat(al.x, al.y - 90, n0(sh), '#7dd3fc', false, 'shield');
            addBurst(al.x, al.y - 45, '#7dd3fc', 8);
            addFx('shield', al.x, al.y - 46, { color: '#7dd3fc', scale: 3, dur: 0.45 });
          });
          if (a.role === 'def') a.tauntT = 5.0;
          break;
        case 'scale':
          allies.forEach(al => {
            const sh = Math.round(a.atk * p * 0.85);
            al.shield = Math.max(al.shield, sh);
            al.buf = Math.max(al.buf, 0.28); al.bufT = 6.0;
            addFloat(al.x, al.y - 92, '홍린↑', '#ff8870', false, 'atk');
            addFx('shield', al.x, al.y - 46, { color: '#ff8870', scale: 3, dur: 0.45 });
          });
          break;
        case 'buff':
        default:
          allies.forEach(al => {
            al.buf = Math.max(al.buf, 0.32); al.bufT = 6.0;
            al.cd = Math.max(0.05, al.cd - 0.55);
            addFloat(al.x, al.y - 92, '공격↑ 가속!', '#ffd166', false, 'atk');
            addFx('ring', al.x, al.y - 46, { color: '#ffd166', start: 2, frames: 4, scale: 3, dur: 0.4 });
            addBurst(al.x, al.y - 45, '#ffd166', 6);
          });
          break;
      }
      renderDock();
    }

    // 시그니처 기믹: 관리관의 「存」 결재 인장!
    function castStamp() {
      if (over || stampEn < STAMP_MAX) return;
      stampEn = 0;
      stampFxT = 0.85;
      shakeT = 0.32;
      sfx('skill');
      alive(A).forEach(al => {
        const sh = Math.round(al.mhp * 0.18);
        al.shield = Math.max(al.shield, sh);
        al.buf = Math.max(al.buf, 0.35); al.bufT = 6.0;
        addFloat(al.x, al.y - 96, '「存」 확인!', '#ff6b6b', true, 'shield');
        addFx('shield', al.x, al.y - 46, { color: '#ff6b6b', scale: 3, dur: 0.5 });
      });
      alive(E).forEach(f => {
        f.tough = 0; f.broken = true; f.breakT = 5.0;
        f.flashT = 0.22; f.kbX = 20;
        addFloat(f.x, f.y - 108, '빈자리 노출!', '#ffd166', true, 'brk');
        addFx('brk', f.x, f.y - 50, { scale: 3, dur: 0.55 });
        addBurst(f.x, f.y - 45, '#e63946', 14);
      });
      renderDock();
    }

    // 상태가 바뀌면 애니메이션을 처음 프레임부터 재생해요
    function setState(u, st, t) {
      if (u.state !== st) u.animT = 0;
      u.state = st;
      if (t != null) u.stT = t;
    }
    // 히트스톱: 강한 타격 순간 아주 잠깐 멈춰서 손맛을 줘요
    let stopT = 0;
    const hitStop = s => { stopT = Math.max(stopT, s); };

    // 노릴 대상: 근접은 가까운 적, 원거리는 맨 앞 적, 적은 도발·약한 아군·가까운 아군 순
    function pickTarget(u) {
      const targets = u.side === 'a' ? alive(E) : alive(A);
      if (!targets.length) return null;
      const dist = x => Math.hypot(x.x - u.x, (x.y - u.y) * 1.6);
      if (u.side === 'a') {
        if (!u.melee) return targets.sort((x, y) => x.x - y.x)[0];
        // 근접끼리 한 적에 몰리지 않게, 덜 붙은 적을 먼저 노려요
        const crowd = x => alive(A).filter(a => a !== u && a.melee && a.tgt === x).length;
        return targets.sort((x, y) => (crowd(x) - crowd(y)) * 140 + dist(x) - dist(y))[0];
      }
      const tt = targets.find(x => x.tauntT > 0);
      if (tt) return tt;
      if (u.ai === 'swarm') return targets.sort((x, y) => x.hp / x.mhp - y.hp / y.mhp)[0];
      return Math.random() < 0.75 ? targets.sort((x, y) => dist(x) - dist(y))[0] : pick(targets);
    }
    const ranged = u => u.side === 'a' && !u.melee;
    function inReach(u, d) {
      if (ranged(u)) return Math.abs(d.x - u.x) < u.range + 90;
      return Math.abs(d.x - u.x) < u.range + (d.boss ? 34 : 10) && Math.abs(d.y - u.y) < 36;
    }

    // 이동: 목표 지점으로 걷고, 돌진·넉백을 물리로 처리하고, 서로 겹치지 않게 밀어내요
    // 이동: 목표 지점을 향해 가속·감속하며 달리고(속도 기반), 돌진·넉백·밀어내기도 속도로 합쳐서 부드럽게 움직여요
    function moveUnits(dt) {
      const L = [...alive(A), ...alive(E)];
      // 1) 밀어내기 힘: 겹치면 서로 벌어지는 속도를 줘요 (순간이동 없이 미끄러지듯)
      for (const u of L) { u.sepX = 0; u.sepY = 0; }
      for (let i = 0; i < L.length; i++) {
        for (let j = i + 1; j < L.length; j++) {
          const a = L[i], b = L[j];
          const big = a.boss || b.boss, same = a.side === b.side;
          const minX = same ? (big ? 100 : 70) : (big ? 108 : 76);
          const minY = same ? (big ? 80 : 66) : (big ? 46 : 40);
          const dx = b.x - a.x, dy = b.y - a.y;
          if (Math.abs(dx) >= minX || Math.abs(dy) >= minY) continue;
          const ox = (minX - Math.abs(dx)) / minX, oy = (minY - Math.abs(dy)) / minY;
          const sx = (dx === 0 ? (i % 2 ? 1 : -1) : Math.sign(dx)) * ox * SEP_FORCE;
          const sy = same ? (dy === 0 ? (i % 2 ? 1 : -1) : Math.sign(dy)) * Math.min(ox, oy) * SEP_FORCE * 0.35 : 0;
          const wa = a.boss ? 0.25 : 1, wb = b.boss ? 0.25 : 1;
          a.sepX -= sx * wa; b.sepX += sx * wb; a.sepY -= sy * wa; b.sepY += sy * wb;
        }
      }
      for (const u of L) {
        if (u.jumpT > 0) u.jumpT = Math.max(0, u.jumpT - dt);
        if (u.backT > 0) u.backT = Math.max(0, u.backT - dt);
        const locked = u.broken || u.state === 'skill' || u.state === 'hit' || u.state === 'attack';
        if (!locked) {
          u.retT -= dt;
          if (!u.tgt || u.tgt.hp <= 0 || u.retT <= 0) {
            u.tgt = pickTarget(u); u.retT = rand(1.6, 2.8);
            // 근접은 대상의 앞·뒤 중 비어 있는 쪽으로 돌아 들어가요 (협공)
            if (u.tgt && !ranged(u)) {
              const mates = (u.side === 'a' ? alive(A) : alive(E)).filter(m => m !== u && m.tgt === u.tgt && !ranged(m));
              const near = Math.sign(u.x - u.tgt.x) || (u.side === 'a' ? -1 : 1);
              const used = mates.filter(m => m.flank === near).length;
              const room = near === 1 ? u.tgt.x < FIELD.x1 - 90 : u.tgt.x > FIELD.x0 + 90;
              u.flank = used >= 1 && mates.filter(m => m.flank === -near).length < used && room ? -near : near;
            }
          }
          const d = u.tgt;
          if (d) {
            const dir = Math.sign(d.x - u.x) || u.face;
            let tx, ty;
            if (ranged(u)) {
              // 원거리: 사거리를 유지하며 위아래로 자리를 옮기고, 적이 붙으면 뒤로 빠져요
              tx = d.x - dir * u.range;
              ty = u.laneY + Math.sin(elapsed * 0.7 + u.wob) * 28;
              if (alive(E).some(f => Math.abs(f.x - u.x) < 120 && Math.abs(f.y - u.y) < 50)) tx = u.x - dir * 140;
            } else {
              // 근접: 대상 앞·뒤로 붙고, 치고 나면 잠깐 뒤로 빠졌다가 다시 파고들어요 (치고 빠지기)
              const gap = (u.side === 'a' && u.role === 'def' ? u.range * 0.75 : u.range * 0.85) + (u.backT > 0 ? 70 : 0);
              const side = u.flank || -dir;
              tx = d.x + side * gap;
              ty = d.y + Math.sin(elapsed * 1.2 + u.wob) * 12;
              if (Math.sign(u.x - d.x) !== side && Math.abs(u.x - d.x) < gap + 20) ty = d.y + (u.y <= d.y ? -50 : 50);
            }
            const dx = tx - u.x, dy = ty - u.y, dist = Math.hypot(dx, dy);
            // 걷지 않아요. 자세를 잡은 채 순간 돌진 → 미끄러지며 멈춤 → 잠깐 숨 고르기를 반복해요
            u.dashCd = (u.dashCd || 0) - dt;
            if (dist > (ranged(u) ? 44 : 26) && u.dashCd <= 0 && Math.hypot(u.vx, u.vy) < 110) {
              const go = Math.min(dist, u.boss ? 150 : 280);
              const v0 = go * DASH_K * (u.boss ? 0.8 : 1);
              u.vx = dx / dist * v0; u.vy = dy / dist * v0 * 0.85;
              u.dashing = true;
              u.dashCd = rand(0.16, 0.34) * Math.min(1.4, Math.max(0.7, 100 / (u.spd || 100))) + (u.boss ? 0.35 : 0);
              setState(u, 'dash');
              addBurst(u.x - Math.sign(dx || u.face) * 16, u.y - 3, '#c8c8d2', 4);   // 박차고 나가는 먼지
            }
            // 달리는 방향이 아니라 노리는 대상을 바라봐요 (뒤로 빠질 때도 상대를 보고 미끄러져요)
            if (Math.abs(d.x - u.x) > 6) u.face = Math.sign(d.x - u.x);
          }
        }
        // 돌진 속도는 지수 감속 → 처음엔 휙, 끝은 쓱 미끄러지며 멈춰요
        const fr = Math.exp(-DASH_K * dt);
        u.vx *= fr; u.vy *= fr;
        if (u.dashing && Math.hypot(u.vx, u.vy) < 70) {
          u.dashing = false; u.vx = 0; u.vy = 0;
          addBurst(u.x + u.face * 10, u.y - 2, '#a8a8b6', 3);   // 멈출 때 발밑 마찰 먼지
          if (u.state === 'dash') setState(u, 'skid', 0.16);
        }
        // 돌진 · 넉백은 따로 빠르게 줄어드는 속도
        u.dashV *= Math.pow(0.0006, dt); if (Math.abs(u.dashV) < 10) u.dashV = 0;
        u.kbV *= Math.pow(0.002, dt); if (Math.abs(u.kbV) < 10) u.kbV = 0;
        // 겹침 밀어내기는 발을 떼지 않고 스르륵 밀리는 느낌으로
        u.x += (u.vx + u.dashV + u.kbV + u.sepX * 0.35) * dt;
        u.y += (u.vy + u.sepY * 0.35) * dt;
        u.x = Math.max(FIELD.x0, Math.min(FIELD.x1, u.x));
        u.y = Math.max(FIELD.y0, Math.min(FIELD.y1, u.y));
        if (!locked && u.state === 'walk') setState(u, 'idle');
        u.spdNow = Math.hypot(u.vx + u.dashV + u.kbV, u.vy);
      }
    }

    function performAttack(u, dst) {
      if (!dst) return;
      u.face = Math.sign(dst.x - u.x) || u.face;
      setState(u, 'attack', 0.26);
      sfx('hit');

      if (u.side === 'a' && !u.melee) {
        // 원거리 투사체 발사
        const cols = PROJ_COLOR[u.id] || [ELEM_COL[u.elem] || '#ffd166', '#ffffff'];
        projs.push({ src: u, dst, x: u.x + 28 * u.face, y: u.y - 46 - jumpY(u), spd: 1100, c1: cols[0], c2: cols[1], mult: 1.0 });
        u.kbV = -u.face * 120; // 쏘고 살짝 밀려나요
      } else {
        // 근접 돌진 타격
        u.lungeX = (dst.x - u.x) * 0.2;
        u.lungeY = (dst.y - u.y) * 0.3;
        u.dashV = u.face * (u.boss ? 380 : 760);   // 순식간에 파고들기
        u.jumpT = u.jumpD = 0.22; u.jumpH = u.boss ? 6 : 12;
        u.backT = 0.45;                             // 치고 나면 잠깐 뒤로 빠져요
        addBurst(u.x - u.face * 18, u.y - 4, '#c8c8d2', 5);   // 발밑 먼지
        dst.kbV = u.face * (u.boss ? 380 : 260) * (dst.boss ? 0.3 : 1);   // 맞은 쪽은 뒤로 밀려나요
        hitStop(0.035);
        addFx('slash', dst.x + (u.side === 'a' ? -10 : 10), dst.y - 52, { color: u.side === 'a' ? (ELEM_COL[u.elem] || '#ffffff') : '#ff8c66', scale: u.boss ? 3 : 2, flip: u.side === 'e', dur: 0.24 });
        calcDmg(u, dst, u.boss ? 1.15 : 1.0, u.ai === 'swarm');
      }
      u.cd = Math.max(0.42, 0.95 * (100 / Math.max(60, u.spd))) * rand(0.9, 1.1);
    }

    // ---- 메인 60fps 루프 ----
    let introT = 0.75;
    let lastTs = performance.now();
    let dockTick = 0;

    banner(E.some(e => e.boss) ? '<span class="sk">강적 출현!</span>' : '<span class="sk">작전 개시</span>', true);
    setTimeout(hideBanner, 750);
    renderDock();

    function step(now) {
      if (over) return;
      const rawDt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      let dt = cutinBusy ? 0 : rawDt * SPEED_MULT[speed];
      if (stopT > 0) { stopT = Math.max(0, stopT - rawDt); dt *= 0.08; }
      elapsed += dt;

      // 타이머 업데이트
      const tm = $('#btTimer', ov);
      if (tm) {
        if (limitSec) {
          const left = Math.max(0, Math.ceil(limitSec - elapsed));
          tm.textContent = `남은 ${left}s`;
          tm.classList.toggle('low', left <= 10);
          if (left <= 0) { finish(false, '시간 초과…'); return; }
        } else {
          const mm = String(Math.floor(elapsed / 60)).padStart(2, '0');
          const ss = String(Math.floor(elapsed % 60)).padStart(2, '0');
          tm.textContent = `${mm}:${ss}`;
        }
      }

      if (introT > 0) {
        introT = Math.max(0, introT - dt);
        const k = 1 - introT / 0.75;
        const ease = 1 - Math.pow(1 - k, 3);
        A.forEach(a => { a.x = (-70) + (a.homeX + 70) * ease; a.state = introT > 0.05 ? 'dash' : 'idle'; a.spdNow = introT > 0.05 ? 900 : 0; });
        E.forEach(e => { e.x = 1040 + (e.homeX - 1040) * ease; e.state = introT > 0.05 ? 'dash' : 'idle'; e.spdNow = introT > 0.05 ? 900 : 0; });
      } else if (!cutinBusy) {
        // 전투 시뮬레이션 틱
        stampEn = Math.min(STAMP_MAX, stampEn + dt * 6.5);
        for (const u of [...alive(A), ...alive(E)]) {
          u.hopT += dt;
          if (u.flashT > 0) u.flashT = Math.max(0, u.flashT - dt);
          u.animT += dt;
          if (u.stT > 0) { u.stT = Math.max(0, u.stT - dt); if (u.stT === 0) setState(u, 'idle'); }
          u.kbX *= Math.pow(0.02, dt);
          u.lungeX *= Math.pow(0.008, dt);
          u.lungeY *= Math.pow(0.008, dt);
          if (u.bufT > 0) { u.bufT -= dt; if (u.bufT <= 0) u.buf = 0; }
          if (u.tauntT > 0) u.tauntT = Math.max(0, u.tauntT - dt);
          if (u.markT > 0) { u.markT -= dt; if (u.markT <= 0) u.mark = 0; }
          if (u.broken) {
            u.breakT -= dt;
            if (u.breakT <= 0) { u.broken = false; u.tough = u.mtough; }
          }
          if (u.bleedT > 0) {
            u.bleedT -= dt; u.bleedTick -= dt;
            if (u.bleedTick <= 0 && u.hp > 0) {
              u.bleedTick = 1.4;
              u.hp = Math.max(0, u.hp - u.bleed);
              addFloat(u.x, u.y - 72, `-${n0(u.bleed)}`, '#ff5c6c');
            }
          }
          if (u.broken) continue;
          u.cd -= dt;
          if (u.cd <= 0) {
            const d = u.tgt && u.tgt.hp > 0 ? u.tgt : pickTarget(u);
            if (d && inReach(u, d)) performAttack(u, d);
          }
        }
        moveUnits(dt);

        // 투사체 업데이트
        for (let i = projs.length - 1; i >= 0; i--) {
          const p = projs[i];
          const tx = p.dst.x, ty = p.dst.y - 46;
          const dx = tx - p.x, dy = ty - p.y, dist = Math.hypot(dx, dy);
          if (dist < p.spd * dt + 18 || p.dst.hp <= 0) {
            if (p.dst.hp > 0) { calcDmg(p.src, p.dst, p.mult); addFx('ring', p.x, p.y, { color: p.c1, start: 2, frames: 4, scale: 2, dur: 0.22 }); }
            projs.splice(i, 1);
          } else {
            p.x += (dx / dist) * p.spd * dt;
            p.y += (dy / dist) * p.spd * dt;
          }
        }

        // AUTO ON일 때 필살기 & 「存」 인장 자동 사용
        if (auto && !cutinBusy) {
          if (stampEn >= STAMP_MAX) castStamp();
          const ready = alive(A).find(a => !a.pas && a.en >= ULT_MAX);
          if (ready) castUlt(ready);
        }

        if (!alive(E).length) { finish(true); return; }
        if (!alive(A).length) { finish(false); return; }
      }

      // 파티클 & 데미지 숫자 업데이트
      if (shakeT > 0) shakeT = Math.max(0, shakeT - rawDt);
      if (stampFxT > 0) stampFxT = Math.max(0, stampFxT - rawDt);
      for (let i = particles.length - 1; i >= 0; i--) {
        const pt = particles[i];
        pt.x += pt.vx * rawDt; pt.y += pt.vy * rawDt; pt.vy += 260 * rawDt; pt.life -= rawDt;
        if (pt.life <= 0) particles.splice(i, 1);
      }
      for (let i = fxs.length - 1; i >= 0; i--) {
        fxs[i].t += rawDt * (speed === 3 ? 1.5 : 1);
        if (fxs[i].t >= fxs[i].dur) fxs.splice(i, 1);
      }
      for (let i = floats.length - 1; i >= 0; i--) {
        const fl = floats[i];
        fl.y += fl.vy * rawDt; fl.vy *= 0.94; fl.life -= rawDt;
        if (fl.life <= 0) floats.splice(i, 1);
      }

      dockTick += rawDt;
      if (dockTick >= 0.12) { dockTick = 0; renderDock(); }

      drawCanvas(elapsed);
      requestAnimationFrame(step);
    }

    function drawCanvas(t) {
      ctx.clearRect(0, 0, 960, 540);
      ctx.save();
      if (shakeT > 0) {
        const mag = shakeT * 26;
        ctx.translate(rand(-mag, mag), rand(-mag, mag));
      }

      // 반투명 지면 밴드 (배경 이미지 위에 자연스럽게 녹아듦)
      const grd = ctx.createLinearGradient(0, 275, 0, 445);
      grd.addColorStop(0, 'rgba(14,12,22,0)');
      grd.addColorStop(0.35, 'rgba(16,14,26,0.42)');
      grd.addColorStop(1, 'rgba(10,9,18,0.72)');
      ctx.fillStyle = grd;
      ctx.fillRect(0, 275, 960, 175);

      // Y-정렬해서 깊이감 있게 렌더
      const all = [...A, ...E].sort((a, b) => a.y - b.y);
      for (const u of all) {
        if (u.hp <= 0) continue;
        const ux = u.x + u.kbX + u.lungeX;
        const uy = u.y + u.lungeY;
        const jy = jumpY(u);

        // 바닥 그림자
        ctx.fillStyle = 'rgba(0,0,0,0.42)';
        ctx.beginPath();
        ctx.ellipse(ux, uy + 2, u.boss ? 42 : 24, u.boss ? 10 : 6, 0, 0, Math.PI * 2);
        ctx.fill();

        if (u.side === 'a') {
          const im = _spriteImgs.get(u.id);
          const meta = _spriteMeta?.[u.id];
          if (im && meta) {
            // 돌진·미끄러짐 중엔 공격 준비 자세(공격 첫 프레임)를 그대로 유지해요
            const posed = u.state === 'dash' || u.state === 'skid';
            const anim = posed ? { start: meta.anims.attack.start, count: 1, ms: 1000, loop: false } : (meta.anims[u.state] || meta.anims.idle);
            const run = Math.min(1, (u.spdNow || 0) / RUN_SPD);
            // 유닛마다 애니메이션 시계를 따로 돌려요. 달릴수록 걷기 프레임이 빨라지고, 한 번만 도는 동작은 마지막 프레임에서 멈춰요
            const rate = u.state === 'walk' ? 1 + run * 1.4 : 1;
            const step = Math.floor(u.animT * 1000 * rate / anim.ms);
            const fi = anim.start + (anim.loop ? step % anim.count : Math.min(anim.count - 1, step));
            // 발바닥 기준 스쿼시&스트레치 · 달리기 앞기울기 · 반동
            let sx = 1, sy = 1, hop = 0, rot = 0;
            if (u.state === 'idle') {
              const sn = Math.sin(t * 4.2 + u.hopT);
              sx = 1 - 0.025 * sn; sy = 1 + 0.03 * sn;
            } else if (u.state === 'walk') {
              const ph = u.animT * (9 + run * 9) + u.hopT;
              hop = -Math.abs(Math.sin(ph)) * (5 + run * 7);
              rot = -0.04 - run * 0.12;
              sy = 1 + Math.abs(Math.cos(ph)) * 0.04; sx = 2 - sy;
            } else if (u.state === 'dash') {
              // 몸을 낮추고 진행 방향으로 쭉 늘어나요. 뒤로 빠질 땐 뒤로 젖혀요
              const fwd = Math.sign(u.vx || 1) === (u.face || 1) ? 1 : -1;
              const r = Math.min(1, (u.spdNow || 0) / 900);
              rot = fwd > 0 ? -0.08 - r * 0.16 : 0.06 + r * 0.1;
              sx = 1 + r * 0.1; sy = 1 - r * 0.08;
            } else if (u.state === 'skid') {
              // 멈출 때 반대로 살짝 젖혔다가 돌아와요
              const k = Math.min(1, u.animT / 0.16);
              rot = 0.07 * (1 - k); sx = 1 - 0.05 * (1 - k); sy = 1 + 0.05 * (1 - k);
            } else if (u.state === 'attack') {
              const k = Math.min(1, u.animT / 0.08);
              sx = 1 + 0.12 * (1 - k); sy = 1 - 0.08 * (1 - k); rot = -0.12 * (1 - k * 0.5);
            } else if (u.state === 'hit') {
              rot = 0.16 * Math.max(0, 1 - u.animT / 0.18);
            } else if (u.state === 'skill') {
              sy = 1 + 0.06 * Math.max(0, 1 - u.animT / 0.2); sx = 2 - sy;
            }
            const drawSz = 112, srcX = fi * meta.frameW;
            const px = Math.round(ux), py = Math.round(uy + hop - jy);
            // 빠르게 파고들 때 잔상
            u.trail.unshift({ x: px, y: py, fi: srcX, f: u.face || 1 });
            if (u.trail.length > 6) u.trail.length = 6;
            if ((u.spdNow || 0) > 380) {
              for (const [k, al] of [[1, 0.4], [2, 0.28], [3, 0.18], [5, 0.1]]) {
                const g = u.trail[k]; if (!g) continue;
                ctx.save(); ctx.globalAlpha = al; ctx.translate(g.x, g.y); ctx.scale(g.f, 1);
                ctx.filter = 'brightness(1.6)';
                ctx.drawImage(im, g.fi, 0, meta.frameW, meta.frameH, -drawSz / 2, -drawSz + 6, drawSz, drawSz);
                ctx.restore();
              }
            }
            ctx.save();
            ctx.translate(px, py);
            ctx.scale(u.face || 1, 1);
            ctx.rotate(rot);
            ctx.scale(sx, sy);
            if (u.flashT > 0) ctx.filter = 'brightness(2.2)';
            ctx.drawImage(im, srcX, 0, meta.frameW, meta.frameH, -drawSz / 2, -drawSz + 6, drawSz, drawSz);
            ctx.restore();
          } else {
            ctx.fillStyle = ELEM_COL[u.elem] || '#fff';
            ctx.fillRect(ux - 18, uy - 58, 36, 56);
          }
          // 보호막 오라
          if (u.shield > 0) {
            ctx.strokeStyle = 'rgba(125,211,252,0.75)';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.ellipse(ux, uy - 44 - jy, 34, 44, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
        } else {
          if (u.img) {
            const h = u.boss ? 124 : 84, w = h * (u.img.width / u.img.height);
            const bob = Math.sin(t * 5 + u.hopT) * 3;
            ctx.save();
            ctx.translate(ux, uy + bob - jy);
            ctx.scale(-(u.face || -1), 1);
            if (u.flashT > 0) ctx.filter = 'brightness(2.4)';
            ctx.drawImage(u.img, -w / 2, -h, w, h);
            ctx.restore();
          } else {
            drawPixelFoe(ctx, u, t);
          }
        }

        // 머리 위 미니 HP바 & 브레이크 게이지
        const bw = u.boss ? 86 : 54, bx = ux - bw / 2, by = uy - jy - (u.boss ? 128 : 104);
        ctx.fillStyle = 'rgba(10,10,16,0.78)';
        ctx.fillRect(bx - 1, by - 1, bw + 2, 7);
        ctx.fillStyle = u.side === 'a' ? '#58e396' : (u.boss ? '#ff5c6c' : '#ff8c66');
        ctx.fillRect(bx, by, bw * Math.max(0, u.hp / u.mhp), 5);
        // 머리 위 상태 아이콘 (16px 도트)
        if (_fxImg) {
          const ic = [];
          if (u.side === 'a') {
            if (u.shield > 0) ic.push('shield');
            if (u.buf > 0) ic.push('atk');
            if (u.tauntT > 0) ic.push('taunt');
          } else {
            if (u.broken) ic.push('brk');
            if (u.markT > 0) ic.push('mark');
            if (u.bleedT > 0) ic.push('bleed');
            if (u.buf < 0) ic.push(u.debuff || 'curse');
          }
          ic.forEach((k, i) => {
            const ix = Math.round(ux - ic.length * 8 + i * 16), iy = Math.round(by - 19 + (u.side === 'e' && u.broken && k === 'brk' ? Math.sin(t * 14) * 1.5 : 0));
            ctx.drawImage(_fxImg, FX_ICON[k] * 16, 192, 16, 16, ix, iy, 16, 16);
          });
        }
        if (u.side === 'e') {
          const pw = bw / u.mtough;
          for (let k = 0; k < u.mtough; k++) {
            ctx.fillStyle = u.broken ? '#ffd166' : (k < u.tough ? '#e2e8f0' : 'rgba(255,255,255,0.18)');
            ctx.fillRect(bx + k * pw, by + 7, pw - 1.5, 3);
          }
        }
      }

      // 투사체 렌더
      for (const p of projs) {
        if (_fxImg) {
          const fr = Math.floor(t * 14) % 2;
          ctx.save();
          ctx.translate(Math.round(p.x), Math.round(p.y));
          ctx.rotate(Math.atan2(p.dst.y - 46 - p.y, p.dst.x - p.x));
          ctx.drawImage(fxRow(FX_ROW.bolt, p.c1), fr * 32, 0, 32, 32, -48, -32, 64, 64);
          ctx.globalAlpha = 0.55;
          ctx.drawImage(_fxImg, fr * 32, FX_ROW.bolt * 32, 32, 32, -48, -32, 64, 64);
          ctx.restore();
        } else {
          ctx.fillStyle = p.c1;
          ctx.fillRect(p.x - 10, p.y - 4, 20, 8);
          ctx.fillStyle = p.c2;
          ctx.fillRect(p.x - 6, p.y - 2, 14, 4);
        }
      }

      // 도트 이펙트 (타격·베기·회복·보호막·브레이크·착탄)
      for (const fx of fxs) {
        const fr = fx.start + Math.min(fx.frames - 1, Math.floor(fx.t / fx.dur * fx.frames));
        const row = FX_ROW[fx.kind], sz = 32 * fx.scale;
        ctx.save();
        ctx.translate(Math.round(fx.x), Math.round(fx.y));
        if (fx.flip) ctx.scale(-1, 1);
        if (FX_PLAIN.has(fx.kind)) {
          ctx.drawImage(_fxImg, fr * 32, row * 32, 32, 32, -sz / 2, -sz / 2, sz, sz);
        } else {
          ctx.drawImage(fxRow(row, fx.color), fr * 32, 0, 32, 32, -sz / 2, -sz / 2, sz, sz);
          ctx.globalAlpha = 0.45; // 가운데 흰 심지를 살려요
          ctx.drawImage(_fxImg, fr * 32, row * 32, 32, 32, -sz / 2, -sz / 2, sz, sz);
        }
        ctx.restore();
      }

      // 파티클 렌더
      for (const pt of particles) {
        ctx.globalAlpha = Math.max(0, pt.life / pt.max);
        ctx.fillStyle = pt.color;
        ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
      }
      ctx.globalAlpha = 1;

      // 관리관 「存」 거대 붉은 도장 스탬프 이펙트
      if (stampFxT > 0) {
        const prog = 1 - stampFxT / 0.85;
        const sc = prog < 0.18 ? (2.2 - prog * 6.5) : 1.0;
        const alpha = prog > 0.65 ? (1 - (prog - 0.65) / 0.35) : 0.92;
        ctx.save();
        ctx.translate(480, 265);
        ctx.scale(sc, sc);
        ctx.globalAlpha = Math.max(0, alpha);
        if (_fxImg) {
          ctx.fillStyle = 'rgba(217,56,58,0.16)';
          ctx.beginPath(); ctx.arc(0, 0, 84, 0, Math.PI * 2); ctx.fill();
          ctx.rotate(-0.12);
          ctx.drawImage(_fxImg, 0, 208, 96, 96, -96, -96, 192, 192);
        } else {
          ctx.strokeStyle = '#d9383a';
          ctx.lineWidth = 8;
          ctx.beginPath(); ctx.arc(0, 0, 74, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = 'rgba(217,56,58,0.18)';
          ctx.fill();
          ctx.fillStyle = '#e63946';
          ctx.font = '900 84px "MaruBuri", serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText('存', 0, 4);
        }
        ctx.restore();
      }

      // 떠오르는 데미지/회복/상태 텍스트
      for (const fl of floats) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, fl.life / fl.max * 1.4);
        ctx.font = fl.big ? '900 22px "Pretendard", sans-serif' : '800 16px "Pretendard", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(12,10,18,0.9)';
        ctx.strokeText(fl.text, fl.x, fl.y);
        ctx.fillStyle = fl.color;
        ctx.fillText(fl.text, fl.x, fl.y);
        if (fl.icon && _fxImg) {
          const tw = ctx.measureText(fl.text).width;
          ctx.drawImage(_fxImg, FX_ICON[fl.icon] * 16, 192, 16, 16, Math.round(fl.x - tw / 2 - 19), Math.round(fl.y - (fl.big ? 18 : 14)), 16, 16);
        }
        ctx.restore();
      }

      ctx.restore();
    }

    async function finish(win, why) {
      if (over) return;
      over = true;
      sfx(win ? 'win' : 'lose');
      renderDock();
      banner(`<span class="sk">${win ? '작전 성공!' : why || '작전 실패…'}</span>`, true);
      await sleep(speed === 3 ? 650 : 1150);
      ov.hidden = true; ov.innerHTML = '';
      resolve({ win, rounds: Math.max(1, Math.round(elapsed)), why, alive: alive(A).map(a => a.id) });
    }

    // UI 이벤트
    $('#pxDock', ov).onclick = e => {
      const btn = e.target.closest('[data-a]');
      if (!btn || over) return;
      castUlt(A[+btn.dataset.a]);
    };
    $('#pxStamp', ov).onclick = () => castStamp();
    $('#btAuto', ov).onclick = e => {
      auto = !auto; S.settings.auto = auto; save();
      e.target.textContent = auto ? 'AUTO ON' : 'AUTO OFF';
      e.target.classList.toggle('on', auto);
    };
    $('#btSpd', ov).onclick = e => {
      speed = speed === 1 ? 2 : speed === 2 ? 3 : 1;
      S.settings.speed = speed; save();
      e.target.textContent = 'x' + speed;
      $('.battle', ov).classList.toggle('fast', speed === 3);
    };
    $('#btRun', ov).onclick = async () => {
      if (await confirmBox('<h3>후퇴할까요?</h3><p class="muted">이번 전투는 패배로 처리돼요.</p>', '후퇴')) finish(false);
    };

    requestAnimationFrame(step);
  });
}
