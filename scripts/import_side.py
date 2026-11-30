#!/usr/bin/env python3
"""캐릭터 스토리 · 이벤트 스토리 원고(md)를 dist/data/game.json의 stories로 옮겨요.

사용법: python3 scripts/import_side.py 원고.md [원고2.md …]
         python3 scripts/import_side.py --check 원고.md   (game.json은 그대로 두고 읽은 결과만 보여 줘요)

원고 형식은 scripts/side_story_template.md를 보세요. 본문 표기(대사, 지문, `[BG: ]` 같은 태그, > 선택지)는
메인 스토리 원고와 같고, 변환도 import_story.py의 규칙을 그대로 써요.
같은 id의 묶음이 이미 있으면 새 원고로 바꾸고, 다른 묶음은 그대로 둬요.
"""
import json, re, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from import_story import GAME, convert_block, battle_enemies, foe  # noqa: E402

META = re.compile(r'^(id|조건|설명|배너|기간|복각|종료 후|임시|보상)\s*[:：]\s*(.*)$')
REWARD = [(r'보석|신앙 ?토큰', 'gems'), (r'크레딧|골드', 'gold'), (r'경험|업무 ?일지', 'exp'), (r'합금|무기 ?재료', 'wmat'), (r'증명핵|돌파 ?재료', 'core')]
ELEMS = ('신앙', '망각', '해석')


def stage_id(x):
    """'3-10' → 's3-10', '0-5' → 'p05'. 그 밖의 id는 그대로."""
    m = re.fullmatch(r'(\d)-(\d+)', x)
    if not m: return x
    return f'p{int(m.group(2)):02d}' if m.group(1) == '0' else f's{m.group(1)}-{int(m.group(2)):02d}'


def parse_need(text, names, col_id):
    need = {}
    for tok in re.split(r'\s*[,/]\s*', text.strip()):
        if not tok: continue
        if tok == '보유': need['own'] = True; continue
        if tok == '순서 무관': need['prev'] = False; continue
        m = re.fullmatch(r'보유\s+(.+)', tok)
        if m:
            if m.group(1) not in names: raise ValueError('없는 사원: ' + m.group(1))
            need['own'] = names[m.group(1)]; continue
        m = re.fullmatch(r'(호감도|레벨|승진)\s*(\d+)(?:단계)?', tok)
        if m: need[{'호감도': 'aff', '레벨': 'lv', '승진': 'limit'}[m.group(1)]] = int(m.group(2)); continue
        m = re.fullmatch(r'클리어\s+(.+)', tok)
        if m:
            v = m.group(1).strip()
            mm = re.fullmatch(r'(\d+)화', v)  # 같은 묶음의 n화
            need.setdefault('clear', []).append(f'{col_id}-{int(mm.group(1)):02d}' if mm else stage_id(v)); continue
        raise ValueError('알 수 없는 조건: ' + tok)
    return need


def parse_reward(text):
    out = {}
    for tok in re.split(r'\s*[,/]\s*', text.strip()):
        if not tok: continue
        m = re.fullmatch(r'(.+?)\s*([\d,]+)', tok)
        key = m and next((k for p, k in REWARD if re.fullmatch(p, m.group(1).strip())), None)
        if not key: raise ValueError('알 수 없는 보상: ' + tok)
        out[key] = int(m.group(2).replace(',', ''))
    return out


def parse_span(text):
    m = re.fullmatch(r'(\S+)\s*~\s*(\S+)', text.strip())
    if not m: raise ValueError('기간은 "2026-12-01 ~ 2026-12-25"처럼 적어요: ' + text)
    return {'start': m.group(1), 'end': m.group(2)}


def side_battle(tag):
    """[BATTLE: 메인 표 이름] 또는 [BATTLE: 청소부, 청소부 킹(보스, 신앙), 청소부 / 3장]"""
    slug = tag.split(' ')[0]
    try: return battle_enemies(slug)
    except (ValueError, AttributeError): pass
    body, _, lv = tag.partition('/')
    m = re.search(r'(\d+)', lv); ch = int(m.group(1)) if m else 1
    out = []
    for part in re.split(r',\s*(?![^()]*\))', body.strip()):
        mm = re.fullmatch(r'(.+?)\s*(?:\((.+)\))?', part.strip())
        opts = [o.strip() for o in (mm.group(2) or '').split(',')]
        elem = next((o for o in opts if o in ELEMS), '망각')
        out.append(foe(mm.group(1).strip(), ch, elem, boss='보스' in opts))
    if not out: raise ValueError('전투 편성을 읽지 못했어요: ' + tag)
    return out


def split_meta(body):
    meta = {}; i = 0
    while i < len(body):
        s = body[i].strip()
        if not s: i += 1; continue
        m = META.match(s)
        if not m: break
        meta[m.group(1)] = m.group(2).strip(); i += 1
    return meta, body[i:]


def make_ep(col_id, n, title, body, names):
    meta, rest = split_meta(body)
    out, b, btag = convert_block(rest)
    ep = {'id': f'{col_id}-{n:02d}', 'title': title, 'pre': '\n'.join(out), 'post': '', 'enemies': []}
    if b is not None:
        ep['pre'] = '\n'.join(out[:b]); ep['post'] = '\n'.join(out[b:])
        ep['enemies'] = side_battle(btag); ep['battle'] = btag
        if ep['post'] and not ep['post'].startswith('[배경:'):
            lastbg = [x for x in out[:b] if x.startswith('[배경:')]
            if lastbg: ep['post'] = lastbg[-1] + '\n' + ep['post']
    if '조건' in meta: ep['need'] = parse_need(meta['조건'], names, col_id)
    if '보상' in meta: ep['reward'] = parse_reward(meta['보상'])
    return ep


def parse(src, names):
    raw = Path(src).read_text(encoding='utf-8').replace('\r\n', '\n').replace('\r', '\n')
    cols = []; col = None; ep = None
    def close_ep():
        nonlocal ep
        if ep: col['eps'].append(make_ep(col['id'], len(col['eps']) + 1, ep['title'], ep['body'], names)); ep = None
    def close_col():
        nonlocal col
        close_ep()
        if col: cols.append(col)
        col = None
    pending = None  # 묶음 머리 (첫 화가 나오기 전까지 meta를 모아요)
    for l in raw.split('\n'):
        m_col = re.match(r'^#\s+(캐릭터|이벤트) 스토리\s*[:：]\s*(.+)$', l)
        m_ep = re.match(r'^##\s+(\d+)화\.?\s*(.+)$', l)
        if m_col:
            close_col()
            kind = 'char' if m_col.group(1) == '캐릭터' else 'event'
            head = m_col.group(2).strip()
            if kind == 'char':
                who, _, title = head.partition('|')
                who = who.strip()
                if who not in names: raise ValueError('없는 사원: ' + who)
                col = {'kind': 'char', 'charId': names[who], 'title': title.strip() or f'{who}의 이야기', 'eps': [], '_head': []}
            else:
                col = {'kind': 'event', 'title': head, 'eps': [], '_head': []}
            pending = col; continue
        if col is None: continue
        if m_ep:
            if pending is not None: finish_head(pending, names); pending = None
            close_ep()
            if int(m_ep.group(1)) != len(col['eps']) + 1: raise ValueError(f'화 번호가 순서대로가 아니에요: {l}')
            ep = {'title': m_ep.group(2).strip(), 'body': []}; continue
        if ep is not None: ep['body'].append(l)
        else: col['_head'].append(l)
    if pending is not None: finish_head(pending, names)
    close_col()
    return cols


def finish_head(col, names):
    meta, rest = split_meta(col.pop('_head'))
    if any(x.strip() for x in rest): raise ValueError(f'{col["title"]}: 머리말에 알 수 없는 줄이 있어요: {next(x for x in rest if x.strip())}')
    cid = meta.get('id') or (f'cs-{col["charId"]}' if col['kind'] == 'char' else None)
    if not cid: raise ValueError(f'이벤트 스토리 {col["title"]}에 id가 없어요 (id: ev-이름)')
    if not re.fullmatch(r'[a-z0-9_-]+', cid): raise ValueError('id는 영문 소문자·숫자·-·_만 써요: ' + cid)
    col['id'] = cid
    if '설명' in meta: col['desc'] = meta['설명']
    if '배너' in meta: col['banner'] = meta['배너']
    if '조건' in meta: col['need'] = parse_need(meta['조건'], names, cid)
    if '임시' in meta and meta['임시'] in ('예', '네', 'true', 'O', 'o'): col['draft'] = True
    if col['kind'] == 'event':
        if '기간' not in meta: raise ValueError(f'이벤트 스토리 {col["title"]}에 기간이 없어요')
        col['period'] = parse_span(meta['기간'])
        if '복각' in meta: col['reruns'] = [parse_span(x) for x in re.split(r'\s*;\s*', meta['복각']) if x.strip()]
        col['after'] = 'open' if meta.get('종료 후', '기록실').strip() == '상시' else 'archive'
    # 키 순서를 보기 좋게
    order = ['id', 'kind', 'charId', 'title', 'desc', 'banner', 'draft', 'need', 'period', 'reruns', 'after', 'eps']
    tmp = dict(col); col.clear(); col.update({k: tmp[k] for k in order if k in tmp})


def main(args):
    check = '--check' in args
    files = [a for a in args if a != '--check']
    if not files: sys.exit(__doc__)
    G = json.loads(GAME.read_text(encoding='utf-8'))
    g = G['game']
    names = {}
    for c in g['chars']:
        names[c['name']] = c['id']; names.setdefault(c['name'].split(' ')[0], c['id'])
    cols = [c for f in files for c in parse(f, names)]
    ids = [c['id'] for c in cols]
    if len(ids) != len(set(ids)): sys.exit('같은 id의 묶음이 두 번 나와요: ' + ', '.join(sorted({i for i in ids if ids.count(i) > 1})))
    for c in cols:
        n_bt = sum(1 for e in c['eps'] if e['enemies'])
        print(f'{c["id"]} ({"캐릭터" if c["kind"] == "char" else "이벤트"}) {c["title"]}: {len(c["eps"])}화{f", 전투 {n_bt}화" if n_bt else ""}{" [임시]" if c.get("draft") else ""}')
    if check: print('--check: game.json은 바꾸지 않았어요'); return
    old = g.get('stories', [])
    new_ids = set(ids)
    merged = []
    for c in old:
        if c['id'] in new_ids: merged.append(next(x for x in cols if x['id'] == c['id'])); new_ids.discard(c['id'])
        else: merged.append(c)
    merged += [c for c in cols if c['id'] in new_ids]
    g['stories'] = merged
    GAME.write_text(json.dumps(G, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'stories {len(merged)}묶음 저장')


if __name__ == '__main__':
    main(sys.argv[1:])
