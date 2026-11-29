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

// 전장: 림버스식 교전. 각자 고정 진형에서 대기하다가 돌진 → 타격 → 백스텝으로 돌아와요
const FIELD = { x0: 34, x1: 926, y0: 298, y1: 408 }; // 발이 설 수 있는 범위
// 사선 진형 칸 (아군 기준, 앞줄부터). 적은 좌우를 뒤집어 써요
const SLOTS = [[330, 334], [312, 398], [250, 356], [184, 316], [166, 404], [118, 360]];
const BOSS_SLOTS = [[322, 322], [310, 400], [262, 360], [350, 362]]; // 보스(오른쪽 x 775)가 있을 때 졸개 자리
function formation(list, side) {
  const rank = side === 'a' ? (u => (u.role === 'def' ? 3 : u.melee ? 2 : u.role === 'sup' ? 0 : 1)) : (u => (u.boss ? -1 : 0));
  const order = list.map((u, i) => ({ u, i })).sort((p, q) => rank(q.u) - rank(p.u) || p.i - q.i);
  const boss = side === 'e' && list.some(u => u.boss);
  let si = 0;
  for (const { u } of order) {
    let x, y;
    if (u.boss) { x = 185; y = 360; }
    else {
      const tbl = boss ? BOSS_SLOTS : SLOTS, sl = tbl[si % tbl.length];
      x = sl[0] - Math.floor(si / tbl.length) * 24; y = sl[1]; si++;
    }
    u.homeX = side === 'a' ? x : 960 - x; u.homeY = y; u.y = y; u.laneY = y;
  }
}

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
    state: 'idle', stT: 0, cd: rand(0.25, 0.7), flashT: 0, kbX: 0, hopT: idx * 0.4,
    lungeX: 0, lungeY: 0,
    range: melee ? rand(84, 96) : (c.role === 'def' ? rand(150, 190) : c.role === 'sup' ? rand(300, 350) : rand(230, 280)),
    face: 1, laneY: laneY, wob: rand(0, 6.28), tgt: null, retT: 0, dashV: 0, kbV: 0, jumpT: 0, jumpD: 0.3, jumpH: 0,
    vx: 0, vy: 0, sepX: 0, sepY: 0, backT: 0, animT: 0, spdNow: 0, trail: [],
    ph: 'idle', phT: 0, phD: 1, fx: 0, fy: 0, spot: null, clash: null,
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
    state: 'idle', stT: 0, cd: rand(0.9, 1.5), flashT: 0, kbX: 0, hopT: idx * 0.6,
    lungeX: 0, lungeY: 0, img: null,
    range: e.boss ? 112 : rand(80, 90), face: -1, laneY: laneY, wob: rand(0, 6.28), tgt: null, retT: 0, dashV: 0, kbV: 0, jumpT: 0, jumpD: 0.3, jumpH: 0,
    vx: 0, vy: 0, sepX: 0, sepY: 0, backT: 0, animT: 0, spdNow: 0, trail: [],
    ph: 'idle', phT: 0, phD: 1, fx: 0, fy: 0, spot: null, clash: null,
  };
}

// 점프 높이 (스킬 도약 · 돌진 깡충)
const jumpY = u => (u.jumpT > 0 ? Math.sin(Math.PI * (1 - u.jumpT / u.jumpD)) * u.jumpH : 0);

// 단계별 몸 자세 (발바닥 기준 기울기·스쿼시&스트레치)
function pose(u, t) {
  let sx = 1, sy = 1, rot = 0;
  const k = u.phD ? Math.min(1, u.phT / u.phD) : 1;
  if (u.state === 'hit') rot = 0.16 * Math.max(0, 1 - u.animT / 0.18);
  else if (u.state === 'skill') { sy = 1 + 0.06 * Math.max(0, 1 - u.animT / 0.2); sx = 2 - sy; }
  else if (u.ph === 'dash') { rot = -0.16 * (1 - k * 0.5); sx = 1.1 - 0.06 * k; sy = 0.92 + 0.05 * k; }
  else if (u.ph === 'step') rot = -0.06;
  else if (u.ph === 'windup') { rot = 0.07 * k; sx = 1 + 0.06 * k; sy = 1 - 0.06 * k; }
  else if (u.ph === 'strike') { const q = Math.min(1, u.phT / 0.06); rot = -0.14 * (1 - q * 0.6); sx = 1.12 - 0.1 * q; sy = 0.92 + 0.07 * q; }
  else if (u.ph === 'recover') rot = -0.04;
  else if (u.ph === 'back') rot = 0.1 * Math.sin(Math.PI * k);
  else { const sn = Math.sin(t * 4.2 + u.hopT); sx = 1 - 0.025 * sn; sy = 1 + 0.03 * sn; }
  return { sx, sy, rot };
}

// 픽셀 적(청소부 / 청소부 킹 / 일반 이형) 프로시저럴 도트 렌더러 (이미지가 없을 때 사용)
function drawPixelFoe(ctx, u, t) {
  const s = u.boss ? 2.4 : 1.55;
  ctx.save();
  ctx.translate(u.x + u.kbX + u.lungeX, u.y + u.lungeY - jumpY(u));
  const bob = Math.sin(t * 7 + u.hopT) * 2.5;
  ctx.scale(s * -u.face, s);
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
    formation(A, 'a'); formation(E, 'e');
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
    let lastCrit = false, clashCd = 0;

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
      lastCrit = crit;
      d = Math.max(1, Math.round(d * rand(0.92, 1.08) * (crit ? 1.5 : 1)));
      let left = d;
      if (dst.shield > 0 && !pierce) {
        const blk = Math.min(dst.shield, left);
        dst.shield -= blk; left -= blk;
      }
      dst.hp = Math.max(0, dst.hp - left);
      dst.flashT = 0.16;
      dst.kbX = dst.side === 'e' ? 14 : -14;
      if (dst.state !== 'skill' && (dst.ph === 'idle' || dst.ph === 'recover')) setState(dst, 'hit', 0.18);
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
      shakeT = speed === 3 ? 0.12 : 0.22; hitStop(0.07);
      camPunch(primary.x, primary.y - 40, 1.07, 0.14);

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
      shakeT = speed === 3 ? 0.16 : 0.32;
      camPunch(480, 300, 1.08, 0.18);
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

    // 노릴 대상: 근접은 덜 붙은 가까운 적, 원거리는 맨 앞 적, 적은 도발·약한 아군·가까운 아군 순
    function pickTarget(u) {
      const targets = u.side === 'a' ? alive(E) : alive(A);
      if (!targets.length) return null;
      const dist = x => Math.hypot(x.x - u.x, (x.y - u.y) * 1.6);
      if (u.side === 'a') {
        if (!u.melee) return targets.sort((x, y) => x.x - y.x)[0];
        const crowd = x => alive(A).filter(a => a !== u && a.melee && a.tgt === x && a.ph !== 'idle').length;
        return targets.sort((x, y) => (crowd(x) - crowd(y)) * 140 + dist(x) - dist(y))[0];
      }
      const tt = targets.find(x => x.tauntT > 0);
      if (tt) return tt;
      if (u.ai === 'swarm') return targets.sort((x, y) => x.hp / x.mhp - y.hp / y.mhp)[0];
      return Math.random() < 0.75 ? targets.sort((x, y) => dist(x) - dist(y))[0] : pick(targets);
    }
    const ranged = u => u.side === 'a' && !u.melee;
    const easeOut = k => 1 - Math.pow(1 - k, 3);
    const easeInOut = k => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
    const ENGAGED = new Set(['dash', 'windup', 'strike', 'recover']);
    const cdOf = u => Math.max(0.42, 0.95 * (100 / Math.max(60, u.spd))) * rand(0.9, 1.1);
    const dustAt = u => addBurst(u.x - u.face * 14, u.y - 3, '#c8c8d2', 4);

    // 한쪽에서 동시에 달려드는 근접은 둘까지 (보스는 둘 몫). 우르르 몰려 겹치지 않고 한 합씩 또렷하게 보여요
    function canEngage(u) {
      if (ranged(u)) return true;
      const busy = (u.side === 'a' ? A : E).filter(m => m.hp > 0 && !ranged(m) && m.ph !== 'idle')
        .reduce((n, m) => n + (m.boss ? 2 : 1), 0);
      return busy + (u.boss ? 2 : 1) <= 2;
    }
    // 행동 단계: idle → dash → windup → strike → recover → back (원거리는 step → windup → strike → recover → back)
    function setPh(u, ph, dur) { u.ph = ph; u.phT = 0; u.phD = dur; u.fx = u.x; u.fy = u.y; }

    // 근접이 서는 자리: 대상 바로 앞. 여럿이 한 대상을 노리면 위아래로 나눠 서요
    function strikeSpot(u, d) {
      const k = [...A, ...E].filter(m => m !== u && m.hp > 0 && m.tgt === d && ENGAGED.has(m.ph) && !m.clash).length;
      const offY = [0, -30, 30, -54, 54][k % 5];
      const gap = 72 + (d.boss ? 30 : 0) + (u.boss ? 30 : 0) + (k ? 10 : 0);
      return { x: d.x - u.face * gap, y: Math.max(FIELD.y0, Math.min(FIELD.y1, d.y + offY)) };
    }

    function startAction(u) {
      const d = pickTarget(u);
      if (!d) return;
      u.tgt = d;
      if (ranged(u)) { setPh(u, 'step', 0.1); u.spot = { x: u.homeX + u.face * 22, y: u.homeY }; return; }
      // 합: 서로 근접인데 상대도 곧 공격하려던 참이면 둘이 전장 중앙에서 정면 충돌해요
      if (!ranged(d) && d.ph === 'idle' && !d.broken && d.cd <= 0.25 && d.state !== 'skill' && clashCd <= 0) {
        const midX = (u.x + d.x) / 2, midY = (u.y + d.y) / 2;
        const half = 30 + (u.boss || d.boss ? 24 : 0);
        d.tgt = u;
        u.clash = { mate: d, lead: true }; d.clash = { mate: u, lead: false };
        const dur = rand(0.17, 0.2);
        setPh(u, 'dash', dur); setPh(d, 'dash', dur);
        u.spot = { x: midX - u.face * half, y: midY }; d.spot = { x: midX - d.face * half, y: midY };
        clashCd = 1.4;
        dustAt(u); dustAt(d);
        return;
      }
      u.spot = null;
      setPh(u, 'dash', rand(0.16, 0.22) * (u.boss ? 1.25 : 1));
      dustAt(u);
    }

    // 적을 바라본 채 포물선을 그리며 자기 진형으로 백스텝
    function toBack(u) {
      u.clash = null;
      const far = Math.hypot(u.homeX - u.x, u.homeY - u.y);
      if (ranged(u) || far < 30) { setPh(u, 'back', 0.16); return; }
      setPh(u, 'back', rand(0.22, 0.28));
      u.jumpT = u.jumpD = u.phD; u.jumpH = u.boss ? 10 : rand(18, 24);
    }

    function doStrike(u, d) {
      sfx('hit');
      u.cd = cdOf(u);
      if (ranged(u)) {
        const cols = PROJ_COLOR[u.id] || [ELEM_COL[u.elem] || '#ffd166', '#ffffff'];
        projs.push({ src: u, dst: d, x: u.x + 28 * u.face, y: u.y - 46 - jumpY(u), spd: 1100, c1: cols[0], c2: cols[1], mult: 1.0 });
        u.kbX = -u.face * 10;   // 쏘고 살짝 반동
        return;
      }
      u.lungeX = u.face * 16;   // 전방으로 살짝 파고들며
      addFx('slash', d.x + (u.side === 'a' ? -10 : 10), d.y - 52, { color: u.side === 'a' ? (ELEM_COL[u.elem] || '#ffffff') : '#ff8c66', scale: u.boss ? 3 : 2, flip: u.side === 'e', dur: 0.24 });
      calcDmg(u, d, u.boss ? 1.15 : 1.0, u.ai === 'swarm');
      hitStop(lastCrit ? 0.075 : 0.045);
      if (lastCrit) camPunch(d.x, d.y - 40, 1.05, 0.08);
    }

    // 합 판정: 금빛 스파크 → 서로 튕김 → 우위 쪽이 바로 후속 일격
    function resolveClash(p, q) {
      const cx = (p.x + q.x) / 2, cy = (p.y + q.y) / 2 - 50;
      addFx('hit', cx, cy, { color: '#ffd166', scale: 4, dur: 0.32 });
      addFx('ring', cx, cy, { color: '#ffe27a', start: 2, frames: 4, scale: 3, dur: 0.32 });
      addBurst(cx, cy, '#ffd166', 18);
      addFloat(cx, cy - 34, '합!', '#ffd166', true);
      sfx('hit');
      hitStop(0.07); shakeT = Math.max(shakeT, speed === 3 ? 0.1 : 0.16);
      camPunch(cx, cy + 40, 1.08, 0.12);
      p.kbX = -p.face * 24; q.kbX = -q.face * 24;
      const pow = u => u.atk * (1 + (u.buf || 0)) * (u.spd || 100) / 100 * (u.side === 'a' ? 1.2 : 1) * rand(0.85, 1.15);
      const [w, l] = pow(p) >= pow(q) ? [p, q] : [q, p];
      w.clash = null; l.clash = null;
      w.tgt = l;
      setPh(w, 'windup', 0.07);
      setPh(l, 'recover', 0.24); setState(l, 'hit', 0.24);
      l.cd = cdOf(l);
    }

    function updatePhase(u, dt) {
      if (u.jumpT > 0) u.jumpT = Math.max(0, u.jumpT - dt);
      if (u.ph === 'idle') {
        // 진형에서 숨만 골라요 (배회·떨림 없음)
        const k = Math.min(1, dt * 10);
        u.x += (u.homeX - u.x) * k; u.y += (u.homeY - u.y) * k;
        return;
      }
      u.phT += dt;
      const k = Math.min(1, u.phT / u.phD);
      const d = u.tgt, lost = !d || d.hp <= 0;
      switch (u.ph) {
        case 'dash': {
          if (u.clash ? u.clash.mate.hp <= 0 || (!u.clash.lead && u.phT > u.phD + 0.3) : lost) { toBack(u); return; }
          const to = u.spot || strikeSpot(u, d), e = easeOut(k);
          u.x = u.fx + (to.x - u.fx) * e; u.y = u.fy + (to.y - u.fy) * e;
          if (k < 1 && Math.random() < dt * 40) addBurst(u.x - u.face * 12, u.y - 2, '#b8b8c4', 1);
          if (k >= 1) {
            if (!u.clash) setPh(u, 'windup', rand(0.08, 0.11));
            else if (u.clash.lead) resolveClash(u, u.clash.mate);
          }
          break;
        }
        case 'step':
          u.x = u.fx + (u.spot.x - u.fx) * easeOut(k);
          if (k >= 1) setPh(u, 'windup', 0.1);
          break;
        case 'windup':
          if (lost) { toBack(u); return; }
          if (k >= 1) { setPh(u, 'strike', rand(0.14, 0.18)); doStrike(u, d); }
          break;
        case 'strike':
          if (k >= 1) setPh(u, 'recover', 0.08);
          break;
        case 'recover':
          if (k >= 1) toBack(u);
          break;
        case 'back': {
          const e = easeInOut(k);
          u.x = u.fx + (u.homeX - u.fx) * e; u.y = u.fy + (u.homeY - u.fy) * e;
          if (k >= 1) { u.ph = 'idle'; u.x = u.homeX; u.y = u.homeY; }
          break;
        }
      }
    }

    // 동적 카메라: 합·크리티컬·필살기·인장 때 살짝 줌인했다가 0.25초 만에 원복 (x3에선 절반)
    const cam = { x: 480, y: 270, z: 1, tx: 480, ty: 270, tz: 1, hold: 0 };
    function camPunch(x, y, z, hold = 0.1) {
      const s = speed === 3 ? 0.5 : 1, zz = 1 + (z - 1) * s;
      if (cam.hold > 0 && zz < cam.tz) return;
      cam.tx = 480 + (x - 480) * 0.35 * s; cam.ty = 270 + (y - 270) * 0.35 * s; cam.tz = zz; cam.hold = hold;
    }
    function updateCam(rawDt) {
      let k;
      if (cam.hold > 0) { cam.hold -= rawDt; k = 1 - Math.exp(-rawDt * 40); }
      else { cam.tx = 480; cam.ty = 270; cam.tz = 1; k = 1 - Math.exp(-rawDt * 14); }
      cam.x += (cam.tx - cam.x) * k; cam.y += (cam.ty - cam.y) * k; cam.z += (cam.tz - cam.z) * k;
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
        A.forEach(a => { a.x = (-70) + (a.homeX + 70) * ease; a.ph = introT > 0.05 ? 'dash' : 'idle'; a.phT = 0.03; a.phD = 0.2; });
        E.forEach(e => { e.x = 1040 + (e.homeX - 1040) * ease; e.ph = introT > 0.05 ? 'dash' : 'idle'; e.phT = 0.03; e.phD = 0.2; });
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
          if (!u.broken) u.cd -= dt;
          updatePhase(u, dt);
          if (!u.broken && u.ph === 'idle' && u.cd <= 0 && u.state !== 'skill' && canEngage(u)) startAction(u);
        }
        clashCd -= dt;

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
      updateCam(rawDt);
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
        const mag = shakeT * (speed === 3 ? 13 : 26);
        ctx.translate(rand(-mag, mag), rand(-mag, mag));
      }
      ctx.translate(480, 270); ctx.scale(cam.z, cam.z); ctx.translate(-cam.x, -cam.y);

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
            // 단계별 자세: 돌진·힘 모으기 = 공격 첫 프레임, 타격·여운 = 공격 둘째 프레임, 백스텝·대기 = 대기
            const at = meta.anims.attack || meta.anims.idle;
            let fi;
            if (u.state === 'skill' || u.state === 'hit') {
              const anim = meta.anims[u.state] || meta.anims.idle;
              const st = Math.floor(u.animT * 1000 / anim.ms);
              fi = anim.start + (anim.loop ? st % anim.count : Math.min(anim.count - 1, st));
            } else if (u.ph === 'dash' || u.ph === 'windup' || u.ph === 'step') fi = at.start;
            else if (u.ph === 'strike' || u.ph === 'recover') fi = at.start + Math.min(1, at.count - 1);
            else { const anim = meta.anims.idle; fi = anim.start + Math.floor(u.animT * 1000 / anim.ms) % anim.count; }
            const { sx, sy, rot } = pose(u, t);
            const drawSz = 112, srcX = fi * meta.frameW;
            const px = Math.round(ux), py = Math.round(uy - jy);
            // 돌진할 때 반투명 잔상 2개
            u.trail.unshift({ x: px, y: py, fi: srcX });
            if (u.trail.length > 6) u.trail.length = 6;
            if (u.ph === 'dash') {
              for (const [k, al] of [[2, 0.34], [4, 0.17]]) {
                const g = u.trail[k]; if (!g) continue;
                ctx.save(); ctx.globalAlpha = al; ctx.translate(g.x, g.y); ctx.scale(u.face, 1);
                ctx.filter = 'brightness(1.6)';
                ctx.drawImage(im, g.fi, 0, meta.frameW, meta.frameH, -drawSz / 2, -drawSz + 6, drawSz, drawSz);
                ctx.restore();
              }
            }
            ctx.save();
            ctx.translate(px, py);
            ctx.scale(u.face, 1);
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
            const bob = u.ph === 'idle' ? Math.sin(t * 5 + u.hopT) * 3 : 0;
            const { sx, sy, rot } = pose(u, t);
            u.trail.unshift({ x: ux, y: uy + bob - jy });
            if (u.trail.length > 6) u.trail.length = 6;
            if (u.ph === 'dash') {
              for (const [k, al] of [[2, 0.32], [4, 0.16]]) {
                const g = u.trail[k]; if (!g) continue;
                ctx.save(); ctx.globalAlpha = al; ctx.translate(g.x, g.y); ctx.scale(-u.face, 1);
                ctx.filter = 'brightness(1.6)'; ctx.drawImage(u.img, -w / 2, -h, w, h); ctx.restore();
              }
            }
            ctx.save();
            ctx.translate(ux, uy + bob - jy);
            ctx.scale(-u.face, 1);
            ctx.rotate(rot); ctx.scale(sx, sy);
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
