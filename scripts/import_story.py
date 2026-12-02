#!/usr/bin/env python3
"""메인 스토리 원고(md)를 dist/data/game.json의 chapters·스토리 메신저로 옮겨요.

사용법: python3 scripts/import_story.py 원고.md

- 원고 문장은 그대로 두고, 표시용 마크다운(**, `, 바깥 큰따옴표)과 연출 태그만 게임 문법으로 바꿔요.
- 화자 없는 큰따옴표 대사(주인공 대사 등)는 따옴표째 지문으로 넣어요.
- 게임 문법으로 잘못 읽힐 수 있는 지문은 앞에 '\\'를 붙여 지문으로 고정해요.
- 프롤로그(0장) 스테이지 id는 예전과 같은 p01~p11을 써서 세이브 진행이 이어지게 해요.
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GAME = ROOT / 'dist' / 'data' / 'game.json'

# ---- 연출 태그 → 지금 있는 에셋 ----
BG_MAP = [
    (r'^bg_branch_office', '새벽등대 사무소'),
    (r'^bg_bar_devils_tongue', '바 악마의 혀'),
    (r'^bg_yukihana', '여관 유키하나'),
    (r'^bg_convenience_store', '회색구 편의점'),
    (r'^bg_(station_arcade|old_town_street|overpass|bakery_street|phonebooth)', '회색구 거리'),
    (r'^bg_(old_town_alley|red_wall|stone_stairs)', '회색구 골목'),
    (r'^bg_(abandoned_station|tunnel|iron_bridge)', '폐선로'),
    (r'^bg_newtown_(street|exit6)', '출근길 버스정류장'),
]
def bg_name(x):
    for p, n in BG_MAP:
        if re.search(p, x): return n
    return x  # 아직 그림이 없는 배경은 원고 id 그대로 (라이브러리에 같은 이름으로 넣으면 바로 떠요)

def bgm_name(x):
    if x == 'bgm_stop': return None
    if re.search(r'boss|king|climax', x): return '보스전'
    if re.search(r'battle', x): return '전투'
    if re.search(r'tension|eerie|fog|mystery|underground|creep|neon|suspense|hollow|standoff|omen|sniper|server|investigation|patrol', x): return '긴장'
    if re.search(r'warm|memory|emotional|heart|resolution|restoration|heroic|ending|waltz', x): return '감성'
    return '일상'

def sfx_name(x):
    if re.search(r'stamp|seal', x): return '계약진'
    if re.search(r'flash', x): return '섬광'
    if re.search(r'gunshot|gun_fire|sniper_shot|impact|thud|smash|slash|blade|crash|hit|clash|strike|boom|shatter', x): return '타격'
    if re.search(r'terminal|phone|alarm|beep|chime|bell|automatic_door|ping', x): return '알림'
    return None

def fx_cmd(x):
    if re.search(r'shake|흔들|진동', x): return '흔들림'
    if re.search(r'flash|섬광', x): return '플래시'
    if re.search(r'대형 텍스트', x): return '크게'
    return None

# ---- 게임 parseScript와 같은 규칙 (지문이 다른 줄로 읽히지 않게 확인용) ----
CMD = re.compile(r'^\[(배경|소품|효과음|효과|사진|음악|톡|CG|cg)\s*[:：]\s*(.+?)\]$')
def parses_as_nar(t):
    if re.match(r'^\d\)\s*', t): return False
    if t.startswith('\\'): return False
    if re.match(r'^\[(.+?)\]', t): return False
    if re.match(r'^선택\s*[:：]', t): return False
    if re.match(r'^([^:：\s][^:：]{0,20})[:：]\s*(.+)$', t): return False
    return True

def clean(t):
    """표시용 마크다운만 벗겨요 (문장은 그대로)."""
    return t.replace('**', '').replace('`', '').strip()

def unquote(t):
    t = t.strip()
    if len(t) >= 2 and t[0] in '"“' and t[-1] in '"”' and t.count('"') == 2: return t[1:-1]
    return t

def nar(t):
    return t if parses_as_nar(t) else '\\' + t

TAG = re.compile(r'^`\[(BG|BGM|SFX|FX|CHAR|CHAR_DIM|BATTLE): ([^\]]*)\]`$')

class Conv:
    def __init__(self):
        self.face = {}
        self.out = []

    def tag(self, k, v, pre=''):
        if k == 'BG': self.out.append(f'{pre}[배경: {bg_name(v)}]')
        elif k == 'BGM':
            n = bgm_name(v); self.out.append(f'{pre}[음악: {n}]' if n else f'{pre}[음악 끝]')
        elif k == 'SFX':
            n = sfx_name(v)
            if n: self.out.append(f'{pre}[효과음: {n}]')
        elif k == 'FX':
            n = fx_cmd(v)
            if n: self.out.append(f'{pre}[효과: {n}]')
        elif k == 'CHAR':
            for part in re.split(r',\s*', v):
                m = re.match(r'^(.+?)\s*\((.+)\)$', part.strip())
                if m: self.face[m.group(1).strip()] = m.group(2).strip()
                else: self.face[part.strip()] = ''

    def say(self, who, text, pre=''):
        f = self.face.get(who, '')
        self.out.append(f'{pre}{who}{" [" + f + "]" if f else ""}: {unquote(clean(text))}')

    def line(self, l, pre=''):
        """본문 한 줄 (선택지 분기 안의 줄이면 pre='1) ' 같은 접두어)."""
        s = l.strip()
        m = TAG.match(s)
        if m: self.tag(m.group(1), m.group(2), pre); return
        m = re.match(r'^\*\*([^*]+)\*\*\s*[:：]\s*(.+)$', s)
        if m: self.say(m.group(1).strip(), m.group(2), pre); return
        self.out.append(pre + nar(clean(s)))

def convert_block(lines):
    """에피소드/메신저 본문 → (스크립트 줄 목록, 전투 위치 index 또는 None, 전투 태그)"""
    c = Conv(); battle_at = None; battle = None
    i = 0; n = len(lines)
    while i < n:
        s = lines[i].strip()
        if not s or s == '---': i += 1; continue
        if s.startswith('>'):
            # 선택지 묶음: 연속된 '>' 줄
            blk = []
            while i < n and lines[i].strip().startswith('>'):
                blk.append(lines[i].strip()[1:].strip()); i += 1
            opts = []; plain = []
            for b in blk:
                m = re.match(r'^\*\*(선택지|답장)(?: ([A-Z]))?\*\*\s*[:：]\s*(.+)$', b)
                if m: opts.append({'text': unquote(clean(m.group(3))), 'items': []}); continue
                if not b: continue
                if b.startswith('- '):
                    opts[-1]['items'].append(b[2:].strip()); continue
                if opts: raise ValueError('선택지 사이 알 수 없는 줄: ' + b)
                plain.append(b)
            for p in plain:  # 메신저 본문 (> **이름**: 대사)
                c.line(p)
            if opts:
                for o in opts:
                    if '|' in o['text']: raise ValueError('선택지에 | 가 있어요: ' + o['text'])
                c.out.append('선택: ' + ' | '.join(o['text'] for o in opts))
                base = dict(c.face)
                for k, o in enumerate(opts, 1):
                    c.face = dict(base)
                    for it in o['items']:
                        if TAG.match(it) and TAG.match(it).group(1) in ('BG', 'BGM'):
                            raise ValueError('분기 안 배경/음악: ' + it)
                        c.line(it, f'{k}) ')
                c.face = base
            continue
        m = TAG.match(s)
        if m and m.group(1) == 'BATTLE':
            if battle_at is not None: raise ValueError('전투가 두 번: ' + s)
            battle_at = len(c.out); battle = m.group(2); i += 1; continue
        if re.fullmatch(r'\*\*[^*]+\*\*', s) and not s.startswith('**`'):
            who = s[2:-2].strip(); i += 1
            while i < n and not lines[i].strip(): i += 1
            c.say(who, lines[i]); i += 1; continue
        c.line(s); i += 1
    return c.out, battle_at, battle

# ---- 전투 편성 ----
def foe(name, ch, elem='망각', boss=False, ai=None, hpk=1.0):
    k = 1 + 0.5 * ch
    if boss: e = {'name': name, 'elem': elem, 'hp': round(3000 * k * hpk / 10) * 10, 'atk': round(200 * (1 + 0.35 * ch)), 'def': 30 + 10 * ch, 'spd': 80, 'boss': True}
    else: e = {'name': name, 'elem': elem, 'hp': round(380 * k * hpk / 10) * 10, 'atk': round(120 * (1 + 0.35 * ch)), 'def': 20 + 8 * ch, 'spd': 95, 'boss': False}
    e['ai'] = ai or ('swarm' if '청소부' in name else ('boss' if boss else 'basic'))
    return e

def battle_enemies(slug):
    ch = int(re.match(r'ch(\d)', slug).group(1))
    T = {
        'ch0_04_scavengers': [foe('청소부', 0)] * 3,
        'ch0_05_scavenger_king': [foe('청소부', 0), foe('청소부 킹', 0, boss=True, ai='king'), foe('청소부', 0)],
        'ch1_03_scavengers_vanguard': [foe('청소부', 1)] * 3,
        'ch1_06_underpass_ambush': [foe('변이 청소부', 1, hpk=1.2)] * 3,
        'ch1_09_last_bus_boss': [foe('변이 청소부', 1, hpk=1.2), foe('폭주한 막차지기', 1, '해석', boss=True), foe('변이 청소부', 1, hpk=1.2)],
        'ch2_03_drunk_anomalies': [foe('취객 이형', 2, '망각')] * 3,
        'ch2_07_rose_familiars': [foe('장미 사역마', 2, '신앙')] * 3,
        'ch2_09_rose_guardian_boss': [foe('장미 사역마', 2, '신앙'), foe('폭주한 장미 수호 사역마', 2, '신앙', boss=True), foe('장미 사역마', 2, '신앙')],
        'ch3_03_scavenger_ambush': [foe('청소부', 3)] * 3,
        'ch3_06_scavenger_wave': [foe('변이 청소부', 3, hpk=1.2)] * 4,
        'ch3_09_road_guardian_boss': [foe('변이 청소부', 3, hpk=1.2), foe('폭주한 당산 길지기', 3, '신앙', boss=True), foe('변이 청소부', 3, hpk=1.2)],
        'ch4_03_alley_scavengers': [foe('청소부', 4)] * 3,
        'ch4_06_crypt_stairs_scavengers': [foe('변이 청소부', 4, hpk=1.2)] * 3,
        'ch4_09_word_devourer_boss': [foe('변이 청소부', 4, hpk=1.2), foe('서고의 단어 포식자', 4, '망각', boss=True), foe('변이 청소부', 4, hpk=1.2)],
        'ch5_03_film_shadows': [foe('그림자 이형', 5, '해석')] * 3,
        'ch5_06_screen_shadows': [foe('스크린 경호원 그림자', 5, '해석', hpk=1.2)] * 3,
        'ch5_09_projector_boss': [foe('스크린 경호원 그림자', 5, '해석', hpk=1.2), foe('폭주한 35mm 영사기 이형', 5, '해석', boss=True), foe('스크린 경호원 그림자', 5, '해석', hpk=1.2)],
        'ch6_03_tunnel_vanguard': [foe('변이 청소부', 6, hpk=1.2)] * 3,
        'ch6_06_shelter_defense': [foe('변이 청소부', 6, hpk=1.2)] * 4,
        'ch6_08_predator_skirmish': [foe('변이 청소부', 6, hpk=1.2), foe('경계의 포식자', 6, boss=True, hpk=0.7), foe('변이 청소부', 6, hpk=1.2)],
        'ch6_09_border_predator_boss': [foe('변이 청소부', 6, hpk=1.2), foe('경계의 포식자 완전체', 6, boss=True, hpk=1.2), foe('변이 청소부', 6, hpk=1.2)],
        'ch7_03_snow_imps': [foe('설동자', 7, '신앙')] * 3,
        'ch7_07_fox_fire_decoys': [foe('여우불 분신', 7, '망각')] * 3,
        'ch7_09_amatsuki_spar_boss': [foe('여우불 분신', 7, '망각'), foe('아마츠키 (모의전)', 7, '망각', boss=True), foe('여우불 분신', 7, '망각')],
    }
    if slug not in T: raise ValueError('전투 편성이 없어요: ' + slug)
    return [dict(e) for e in T[slug]]

def main(src):
    raw = Path(src).read_text(encoding='utf-8').replace('\r\n', '\n').replace('\r', '\n')
    L = raw.split('\n')
    # 덩어리 나누기: '# ' 제목 기준
    secs = []; cur = None
    for l in L:
        if l.startswith('# '):
            cur = {'h': l[2:].strip(), 'body': []}; secs.append(cur)
        elif cur is not None: cur['body'].append(l)
    G = json.loads(GAME.read_text(encoding='utf-8'))
    g = G['game']
    names = {c['name']: c['id'] for c in g['chars']}
    chapters = []; threads = []
    for sec in secs:
        h = sec['h']
        m_ch = re.match(r'^(\d)장(?: 프롤로그)?\s*[:：]\s*(.+)$', h)
        m_ep = re.match(r'^(\d)-(\d+)\.\s*(.+)$', h)
        m_msg = re.match(r'^(\d)장 사내 메신저', h)
        if m_msg:
            chn = int(m_msg.group(1)); last = chapters[-1]['stages'][-1]['id']
            # ### 로 나뉜 메신저
            parts = []; p = None
            for l in sec['body']:
                mm = re.match(r'^###\s*(\S)\s*(.+?)\s*\((msg_[a-z0-9_]+)\)\s*$', l)
                if mm: p = {'title': mm.group(2), 'id': mm.group(3), 'body': []}; parts.append(p)
                elif p is not None: p['body'].append(l)
            for p in parts:
                out, b, _ = convert_block(p['body'])
                assert b is None
                who = [re.match(r'^(.+?)(?: \[.+?\])?: ', x).group(1) for x in out if re.match(r'^[^\\\[\d선][^:]{0,20}: ', x)]
                matched_cid = next((names[w] for w in who if w in names), None)
                cid = matched_cid or names['클레이']
                th = {'id': p['id'], 'charId': cid, 'title': f'{chn}장 · {p["title"]}', 'story': True,
                      'trigger': {'type': 'clear', 'value': last}, 'needOwn': False, 'script': '\n'.join(out)}
                if not matched_cid and who:
                    npc_who = next((w for w in who if w not in ('관리관', '{관리관}')), None)
                    if npc_who: th['npc'] = npc_who
                threads.append(th)
            continue
        if m_ch:
            chapters.append({'id': f'c{m_ch.group(1)}', 'ord': int(m_ch.group(1)) - 1, 'kind': 'main', 'title': h, 'stages': []}); continue
        if m_ep:
            chn, ep = int(m_ep.group(1)), int(m_ep.group(2))
            out, b, btag = convert_block(sec['body'])
            sid = f'p{ep:02d}' if chn == 0 else f's{chn}-{ep:02d}'
            st = {'id': sid, 'title': h, 'reward': 100, 'pre': '\n'.join(out), 'post': '', 'enemies': []}
            if b is not None:
                slug = btag.split(' ')[0]
                st['pre'] = '\n'.join(out[:b]); st['post'] = '\n'.join(out[b:])
                st['enemies'] = battle_enemies(slug)
                st['reward'] = 300 if any(e['boss'] for e in st['enemies']) else 200
                st['battle'] = btag
                # 전투 뒤 이야기가 배경 없이 시작하면, 전투 전 마지막 배경을 이어 받아요
                if st['post'] and not st['post'].startswith('[배경:'):
                    lastbg = [x for x in out[:b] if x.startswith('[배경:')]
                    if lastbg: st['post'] = lastbg[-1] + '\n' + st['post']
            chapters[-1]['stages'].append(st)
            continue
    g['chapters'] = chapters
    keep = [t for t in g['threads'] if not t.get('story')]
    g['threads'] = threads + keep
    GAME.write_text(json.dumps(G, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'chapters {len(chapters)}, stages {sum(len(c["stages"]) for c in chapters)}, story threads {len(threads)}')

if __name__ == '__main__':
    main(sys.argv[1])
