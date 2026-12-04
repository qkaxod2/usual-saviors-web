// 비주얼 노벨식 스토리 재생기
import { $, esc, sfx, bgm, sleep, confirmBox } from './util.js';
import { G, charByName, upper, standing, img, libImg, bgCss, fill, playerName } from './data.js';
import { S as SAVE } from './state.js';

const CMD = /^\[(배경|소품|효과음|효과|사진|음악|톡|CG|cg)\s*[:：]\s*(.+?)\]$/;
export function parseScript(t) {
  return String(t || '').split('\n').map(l => l.trim()).filter(Boolean).map(raw => {
    let l = raw, cond = 0, m, o;
    if ((m = l.match(/^(\d)\)\s*(.+)$/))) { cond = +m[1]; l = m[2]; }
    if (l[0] === '\\') o = { type: 'nar', text: l.slice(1) }; // '\'로 시작하면 그대로 지문
    else if (/^\[소품\s*끝\]$/.test(l)) o = { type: 'cmd', cmd: '소품끝' };
    else if (/^\[음악\s*끝\]$/.test(l)) o = { type: 'cmd', cmd: '음악끝' };
    else if (/^\[톡\s*끝\]$/.test(l)) o = { type: 'cmd', cmd: '톡끝' };
    else if (/^\[(CG|사진)\s*끝\]$/i.test(l)) o = { type: 'cmd', cmd: 'CG끝' };
    else if ((m = l.match(CMD))) o = { type: 'cmd', cmd: m[1].toUpperCase() === 'CG' ? 'CG' : m[1], arg: m[2].trim() };
    else if ((m = l.match(/^\[(.+?)\]/))) o = { type: 'place', text: m[1].trim() };
    else if ((m = l.match(/^선택\s*[:：]\s*(.+)$/))) o = { type: 'choice', opts: m[1].split('|').map(s => s.trim()).filter(Boolean) };
    else if ((m = l.match(/^([^:：\s][^:：]{0,20})[:：]\s*(.+)$/))) {
      let who = m[1].trim(), face = ''; const fm = who.match(/^(.+?)\s*\[(.+?)\]$/); if (fm) { who = fm[1].trim(); face = fm[2].trim(); }
      const cm = m[2].trim().match(CMD);
      o = cm ? { type: 'cmd', cmd: cm[1], arg: cm[2].trim(), who } : { type: 'say', who, face, text: m[2] };
    } else o = { type: 'nar', text: l };
    o.cond = cond; return o;
  });
}

// CG/사진 이름 → 그림 (라이브러리 cg·사진 → 캐릭터 일러스트/승진CG 이름 → 캐릭터 이름)
function findCG(name) {
  const u = libImg('cg', name) || libImg('photo', name) || libImg(null, name); if (u) return u;
  for (const c of G.chars) {
    for (const k of ['lbcg', 'illust', 'pose', 'upper']) if (c[k] && c[k].name === name && img(c[k].id)) return img(c[k].id);
  }
  const c = charByName(name); if (c) return img(c.illust?.id) || img(c.lbcg?.id) || standing(c);
  return null;
}
function charImg(c, face) {
  const f = face && (c.faces || []).find(x => x.name === face); if (f && img(f.id)) return img(f.id);
  return upper(c) || standing(c);
}

function emoClass(face) {
  if (!face) return '';
  if (/당황|놀람|경악|충격|다급|얼어붙음/.test(face)) return 'emo-shock';
  if (/한숨|피곤|슬픔|쓸쓸|울먹|씁쓸|고통|불안|걱정|고민/.test(face)) return 'emo-sink';
  if (/전투|분노|화남|개안|서늘|냉정|결의|경계|폭주|심각|긴장|짜증/.test(face)) return 'emo-sharp';
  if (/부끄럼|속삭임/.test(face)) return 'emo-shy';
  if (/미소|웃음|기쁨|활짝|감동|안도|안심|여유|장난|온화|평온/.test(face)) return 'emo-warm';
  return '';
}

export function playStory(title, script) {
  const lines = parseScript(script);
  if (!lines.length) return Promise.resolve();
  if (!lines.some(l => l.type === 'say' || l.type === 'nar' || l.type === 'choice')) {
    for (const l of lines) if (l.type === 'cmd') { if (l.cmd === '음악') bgm(l.arg || ''); else if (l.cmd === '음악끝') bgm(''); }
    return Promise.resolve();
  }
  return new Promise(done => {
    const ov = $('#ov');
    ov.innerHTML = `<div class="vn" id="vn">
      <div class="vn-bg" id="vnBg"></div><div class="vn-char dim" id="vnChar"></div>
      <div class="vn-cg" id="vnCG" hidden></div><div class="vn-prop" id="vnProp" hidden></div><div class="vn-flash" id="vnFlash"></div>
      <div class="vn-phone" id="vnPhone" hidden><div class="pt" id="vnPhName"></div><div class="pb" id="vnPhBody"></div></div>
      <div class="vn-top"><span class="ttl">${esc(title)}</span><button id="vnAuto">자동</button><button id="vnFF">빨리 감기</button><button id="vnLog">로그</button><button id="vnSkip">건너뛰기</button></div>
      <div class="vn-place" id="vnPlace" hidden></div>
      <div class="vn-box" id="vnBox"><div class="vn-name" id="vnName"></div><div class="vn-text" id="vnText"></div><div class="vn-choices" id="vnCh"></div><span class="vn-next" id="vnNext" hidden>▼</span></div>
    </div>`;
    ov.hidden = false;
    const st = { i: 0, pick: 0, typing: false, full: '', timer: null, auto: !!SAVE.settings.autoText, ff: false, autoT: null, choice: false, phone: false, log: [], ended: false };
    const el = id => $('#' + id, ov);
    const setBg = n => { const b = el('vnBg'); b.setAttribute('style', bgCss(n)); b.classList.remove('dark'); };
    const first = lines.find(l => l.type === 'cmd' && l.cmd === '배경'); setBg(first ? first.arg : (SAVE && G.prog?.lobbyBg) || '');

    const finish = () => {
      if (st.ended) return; st.ended = true;
      clearTimeout(st.autoT); clearInterval(st.timer);
      ov.hidden = true; ov.innerHTML = ''; done();
    };
    // 스탠딩 교체: 앞 그림은 그 크기 그대로 겹쳐 두고 흐리게 빼요
    const swapImg = (box, u) => {
      const old = box.querySelector('img:not(.out)');
      box.querySelectorAll('img.out').forEach(x => x.remove());
      if (old && old.complete && old.naturalWidth && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const k = box.getBoundingClientRect().height / (box.offsetHeight || 1) || 1;
        old.style.height = (old.getBoundingClientRect().height / k).toFixed(1) + 'px';
        old.style.marginBottom = getComputedStyle(old).marginBottom;
        old.classList.add('out'); setTimeout(() => old.remove(), 240);
      } else old?.remove();
      box.querySelectorAll(':scope > :not(img.out)').forEach(x => x.remove());
      if (u) box.insertAdjacentHTML('beforeend', `<img src="${u}" alt="">`);
    };
    const pulseEmo = (box, rawFace) => {
      const cls = emoClass(rawFace);
      box.classList.remove('emo-shock', 'emo-sink', 'emo-sharp', 'emo-shy', 'emo-warm');
      if (cls && !st.ff && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        void box.offsetWidth;
        box.classList.add(cls);
      }
    };
    const showChar = (c, face, listener) => {
      const box = el('vnChar');
      if (!c) { box.style.opacity = box.dataset.id ? (listener ? '.68' : '.35') : '0'; return; }
      const rawFace = face || '';
      if (c.npc) {
        box.style.opacity = '1'; box.className = 'vn-char';
        if (box.dataset.id !== 'npc:' + c.npc) { box.dataset.id = 'npc:' + c.npc; swapImg(box, c.url); }
        if (box.dataset.face !== rawFace) { box.dataset.face = rawFace; pulseEmo(box, rawFace); }
        return;
      }
      // 표정 그림이 없으면 기본 스탠딩을 쓰되 감정 모션으로 표현해요
      if (face && !(c.faces || []).some(x => x.name === face && img(x.id))) face = '';
      const u = charImg(c, face); const isUp = !!(c.upper && img(c.upper.id) && !face);
      box.style.opacity = '1'; box.className = 'vn-char' + (isUp ? '' : ' up');
      if (box.dataset.id !== c.id + face) { box.dataset.id = c.id + face; swapImg(box, u); }
      if (box.dataset.face !== rawFace) { box.dataset.face = rawFace; pulseEmo(box, rawFace); }
    };
    const type = (text, cls) => {
      const t = el('vnText'); t.className = 'vn-text ' + (cls || ''); st.full = text; st.typing = true; el('vnNext').hidden = true;
      let n = 0; const speed = Math.max(8, 60 - (SAVE.settings.text || 28));
      clearInterval(st.timer);
      if (st.ff) { endType(); return; } // 빨리 감기: 글자를 한 번에
      st.timer = setInterval(() => { n += 1; t.textContent = text.slice(0, n); if (n >= text.length) endType(); }, speed);
    };
    const endType = () => {
      clearInterval(st.timer); st.typing = false; el('vnText').textContent = st.full; el('vnNext').hidden = false;
      if (st.ff) { clearTimeout(st.autoT); st.autoT = setTimeout(step, 110); }
      else if (st.auto) { clearTimeout(st.autoT); st.autoT = setTimeout(step, 900 + st.full.length * 35); }
    };
    const phoneMsg = (who, text, me) => {
      const b = el('vnPhBody'); b.insertAdjacentHTML('beforeend', `<div class="msg ${me ? 'me' : ''}">${who && !me ? `<span class="who">${esc(who)}</span>` : ''}${esc(text)}</div>`); b.scrollTop = 1e6;
    };
    const step = async () => {
      if (st.ended) return;
      if (st.typing) { endType(); return; }
      if (st.choice) return;
      clearTimeout(st.autoT);
      while (st.i < lines.length) {
        const L = lines[st.i++];
        if (L.cond && L.cond !== st.pick) continue;
        if (L.type === 'cmd') {
          const a = L.arg || '';
          switch (L.cmd) {
            case '배경': setBg(a); break;
            case '음악': bgm(a); break;
            case '음악끝': bgm(''); break;
            case '효과음': if (!st.ff) sfx(a); break;
            case '효과':
              if (st.ff && !/암전|크게|큰\s*글씨|외침/.test(a)) break; // 빨리 감기 중엔 흔들림·섬광 생략
              if (/흔들/.test(a)) { const v = el('vn'); v.classList.remove('shake'); void v.offsetWidth; v.classList.add('shake'); }
              else if (/플래시|섬광/.test(a)) { const f = el('vnFlash'); f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); }
              else if (/암전/.test(a)) el('vnBg').classList.add('dark');
              else if (/크게|큰\s*글씨|외침/.test(a)) st.big = true;
              break;
            case '소품': case '사진': {
              const u = libImg('prop', a) || libImg(null, a) || (L.cmd === '사진' ? findCG(a) : null);
              const p = el('vnProp'); p.innerHTML = (u ? `<img src="${u}" alt="">` : '') + esc(a); p.hidden = false; break;
            }
            case '소품끝': el('vnProp').hidden = true; break;
            case 'CG': { const u = findCG(a); const c = el('vnCG'); if (u) { c.innerHTML = `<img src="${u}" alt="">`; c.hidden = false; } break; }
            case 'CG끝': el('vnCG').hidden = true; break;
            case '톡': st.phone = true; el('vnPhName').textContent = '💬 ' + a; el('vnPhBody').innerHTML = ''; el('vnPhone').hidden = false; sfx('noti'); break;
            case '톡끝': st.phone = false; el('vnPhone').hidden = true; break;
          }
          continue;
        }
        if (L.type === 'place') { const p = el('vnPlace'); p.textContent = L.text; p.hidden = false; continue; }
        if (L.type === 'choice') {
          st.choice = true; el('vnNext').hidden = true;
          const ch = el('vnCh');
          ch.innerHTML = L.opts.map((o, i) => `<button data-c="${i + 1}">${esc(fill(o, SAVE))}</button>`).join('');
          ch.onclick = e => {
            const b = e.target.closest('[data-c]'); if (!b) return; e.stopPropagation();
            st.pick = +b.dataset.c; st.choice = false; ch.innerHTML = ''; sfx('ok');
            const text = L.opts[st.pick - 1]; st.log.push({ who: playerName(SAVE), text });
            if (st.phone) phoneMsg('', fill(text, SAVE), true);
            step();
          };
          return;
        }
        const text = fill(L.text, SAVE);
        const big = st.big ? ' big' : ''; st.big = false;
        if (L.type === 'nar') {
          showChar(null); el('vnName').className = 'vn-name'; el('vnName').textContent = ''; st.log.push({ who: '', text }); type(text, 'nar' + big); return;
        }
        // say
        const isMe = L.who === '관리관' || L.who === G.meta.terms?.player || L.who === playerName(SAVE);
        const dispWho = isMe ? playerName(SAVE) : fill(L.who, SAVE);
        const c = isMe ? null : (charByName(L.who) || (/\(무전\)/.test(L.who) ? null : null));
        st.log.push({ who: dispWho, text });
        if (st.phone) {
          phoneMsg(dispWho, text, isMe);
          el('vnName').className = 'vn-name' + (isMe ? ' me' : ''); el('vnName').textContent = dispWho; type(text, big); return;
        }
        // 사원이 아닌 조연은 라이브러리 'npc' 그림이 있으면 그걸 보여 주고, 관리관 발화 시에는 대화 상대를 은은히 남겨 둬요
        const npcU = !c && !isMe && libImg('npc', L.who);
        showChar(c || (npcU ? { npc: L.who, url: npcU } : null), L.face, isMe);
        el('vnName').className = 'vn-name' + (isMe ? ' me' : ''); el('vnName').textContent = dispWho; type(text, big); return;
      }
      await sleep(150); finish();
    };
    el('vn').addEventListener('click', e => { if (e.target.closest('.vn-top') || e.target.closest('.vn-choices') || e.target.closest('.vlog')) return; step(); });
    el('vnAuto').onclick = e => { e.stopPropagation(); st.auto = !st.auto; e.target.classList.toggle('on', st.auto); if (st.auto && !st.typing && !st.choice) step(); };
    el('vnAuto').classList.toggle('on', st.auto);
    // 빨리 감기: 글자를 바로 띄우고 빠르게 넘겨요. 선택지에서는 멈춰서 고르게 해요
    const setFF = on => { st.ff = on; el('vnFF').classList.toggle('on', on); el('vn').classList.toggle('ff', on); if (on && !st.choice) step(); else if (!on) clearTimeout(st.autoT); };
    el('vnFF').onclick = e => { e.stopPropagation(); setFF(!st.ff); };
    el('vnSkip').onclick = async e => {
      e.stopPropagation();
      const was = st.ff; clearTimeout(st.autoT); st.ff = false;
      const left = lines.slice(st.i).filter(l => l.type === 'choice').length + (st.choice ? 1 : 0);
      const ok = await confirmBox(`<h3>남은 이야기를 건너뛸까요?</h3><p class="muted">${left ? `남은 선택지 ${left}개는 첫 번째 답으로 넘어가요. ` : ''}건너뛴 대사는 로그와 기록실에서 다시 볼 수 있어요.</p>`, '건너뛰기');
      if (!ok) { if (was) setFF(true); return; }
      skipAll();
    };
    el('vnLog').onclick = e => {
      e.stopPropagation();
      const d = document.createElement('div'); d.className = 'vlog';
      d.innerHTML = st.log.map(x => `<p>${x.who ? `<b>${esc(x.who)}</b><br>` : ''}${esc(x.text)}</p>`).join('') + '<p class="muted">탭하면 닫혀요</p>';
      d.onclick = ev => { ev.stopPropagation(); d.remove(); };
      el('vn').append(d); d.scrollTop = 1e6;
    };
    // 건너뛰기: 끝까지 넘겨요. 선택지는 첫 번째 답을 고른 것으로 하고, 대사는 로그에 남겨요
    const skipAll = () => {
      clearInterval(st.timer); clearTimeout(st.autoT); st.typing = false;
      if (st.choice) { st.choice = false; st.pick = 1; el('vnCh').innerHTML = ''; }
      while (st.i < lines.length) {
        const L = lines[st.i++];
        if (L.cond && L.cond !== st.pick) continue;
        if (L.type === 'choice') { st.pick = 1; st.log.push({ who: playerName(SAVE), text: fill(L.opts[0], SAVE) }); continue; }
        if (L.type === 'say' || L.type === 'nar') st.log.push({ who: L.who || '', text: fill(L.text, SAVE) });
      }
      const v = el('vn'); v.classList.add('out');
      setTimeout(finish, 260);
    };
    step();
  });
}

// 짧은 대사 연출 (오프닝 문구)
export function playLines(lines) {
  return new Promise(done => {
    const ov = $('#ov'); ov.hidden = false;
    ov.innerHTML = `<div class="opening" id="op"><p id="opl"></p><button class="op-skip" id="opSkip">건너뛰기</button></div>`;
    let i = 0, t = null, t2 = null, ended = false;
    const p = $('#opl', ov);
    const next = () => {
      if (ended) return;
      clearTimeout(t); clearTimeout(t2);
      if (i >= lines.length) { ended = true; ov.hidden = true; ov.innerHTML = ''; done(); return; }
      p.classList.remove('on');
      t2 = setTimeout(() => { if (ended) return; p.textContent = lines[i++]; p.classList.add('on'); t = setTimeout(next, 3200); }, 350);
    };
    $('#op', ov).onclick = next;
    $('#opSkip', ov).onclick = e => { e.stopPropagation(); i = lines.length; next(); };
    next();
  });
}
