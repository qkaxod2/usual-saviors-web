# 전투 연출용 도트 이펙트 · 상태 아이콘 시트 생성기
# ※ 지금 게임에 들어간 fx.png는 Aseprite로 다시 그린 art/aseprite/fx.aseprite에서 내보낸 거예요. 이 스크립트를 다시 돌리면 그 작업을 덮어써요.
# 출력: dist/img/fx/fx.png  (32px 칸 · 이펙트 6줄 × 6프레임, 아이콘 16px 1줄, 「存」 인장 96px)
# 이펙트 줄(hit/slash/bolt/ring)은 흰색 계열로 그려서 게임에서 속성 색으로 물들여 써요.
import math, os, random, sys
from PIL import Image, ImageDraw, ImageFont

C = 32
OUT = sys.argv[1] if len(sys.argv) > 1 else 'dist/img/fx/fx.png'
sheet = Image.new('RGBA', (C * 6, C * 6 + 16 + 96), (0, 0, 0, 0))
W = (255, 255, 255, 255); L = (214, 220, 232, 255); M = (150, 160, 182, 255); D = (88, 96, 122, 255)

def cell(r, f): return Image.new('RGBA', (C, C), (0, 0, 0, 0))
def put(img, x, y, col):
    if 0 <= x < img.width and 0 <= y < img.height: img.putpixel((int(x), int(y)), col)
def paste(img, r, f): sheet.alpha_composite(img, (f * C, r * C))

# 0: 타격 불꽃 (별 모양으로 퍼졌다 사라짐)
for f in range(6):
    im = cell(0, f); cx = cy = 15.5
    k = [0.25, 0.55, 0.85, 1.0, 1.0, 0.9][f]; fade = f >= 4
    arms = 8
    for a in range(arms):
        ang = a * math.pi / 4 + (0.39 if a % 2 else 0)
        ln = (12 if a % 2 == 0 else 7) * k
        start = 0 if f < 3 else (f - 2) * 3
        for t in range(int(start), int(ln) + 1):
            x, y = cx + math.cos(ang) * t, cy + math.sin(ang) * t
            col = W if t < ln * 0.5 else (L if t < ln * 0.8 else M)
            if fade: col = M if t < ln * 0.7 else D
            put(im, x, y, col)
            if a % 2 == 0 and t < ln * 0.45 and f < 4: put(im, x + 1, y, col); put(im, x, y + 1, col)
    if f < 3:
        r = 3 - f
        for y in range(-r, r + 1):
            for x in range(-r, r + 1):
                if x * x + y * y <= r * r: put(im, cx + x, cy + y, W)
    paste(im, 0, f)

# 1: 베기 궤적 (초승달이 휘둘러지며 얇아짐)
for f in range(6):
    im = cell(1, f); cx, cy = 10, 16
    a0, a1 = -1.25, -1.25 + 0.55 * (f + 1)
    thick = [4, 5, 5, 4, 3, 2][f]
    for i in range(80):
        a = a0 + (a1 - a0) * i / 79
        if a > 1.3: break
        for t in range(thick):
            rr = 18 - t
            x, y = cx + math.cos(a) * rr, cy + math.sin(a) * rr
            edge = (i / 79)
            col = W if t == 0 else (L if t < thick - 1 else M)
            if f >= 4 and edge < 0.5: col = M if t == 0 else D
            put(im, x, y, col)
    paste(im, 1, f)

# 2: 회복 (초록 십자가 떠오름)
G1, G2, G3 = (232, 255, 236, 255), (125, 255, 181, 255), (40, 170, 100, 255)
def plus(im, x, y, s):
    for i in range(-s, s + 1):
        for j in (-1, 0, 1):
            put(im, x + i, y + j, G3); put(im, x + j, y + i, G3)
    for i in range(-s + 1, s):
        put(im, x + i, y, G2); put(im, x, y + i, G2)
    put(im, x, y, G1)
random.seed(7)
pts = [(9, 26, 3), (21, 28, 2), (15, 22, 4), (25, 20, 2), (6, 18, 2)]
for f in range(6):
    im = cell(2, f)
    for k, (x, y, s) in enumerate(pts):
        yy = y - f * 3 - k
        if 2 < yy < 30 and not (f >= 4 and k % 2): plus(im, x, yy, s if f < 4 else max(1, s - 1))
    paste(im, 2, f)

# 3: 보호막 (육각 결계가 번쩍이며 펼쳐짐) - 물들임용
for f in range(6):
    im = cell(3, f); cx = cy = 15.5; r = [5, 9, 12, 14, 14, 14][f]
    pts6 = [(cx + math.cos(math.pi / 6 + i * math.pi / 3) * r, cy + math.sin(math.pi / 6 + i * math.pi / 3) * r) for i in range(6)]
    d = ImageDraw.Draw(im)
    col = W if f < 3 else (L if f < 5 else M)
    d.polygon(pts6, outline=col)
    if f >= 2:
        r2 = r - 3
        p2 = [(cx + math.cos(math.pi / 6 + i * math.pi / 3) * r2, cy + math.sin(math.pi / 6 + i * math.pi / 3) * r2) for i in range(6)]
        d.polygon(p2, outline=M if f < 5 else D)
        for i in range(0, 6, 2): d.line([pts6[i], p2[i]], fill=M)
    if f in (2, 3):
        for y in range(-2, 3):
            for x in range(-2, 3):
                if abs(x) + abs(y) <= 2: put(im, cx + x, cy + y, W)
    paste(im, 3, f)

# 4: 브레이크 (금빛 파편이 사방으로 튐)
Y1, Y2, Y3 = (255, 246, 214, 255), (255, 209, 102, 255), (190, 120, 30, 255)
random.seed(3)
shards = [(random.uniform(0, 6.28), random.uniform(5, 13), random.choice([2, 3])) for _ in range(9)]
for f in range(6):
    im = cell(4, f); cx = cy = 15.5
    if f == 0:
        for y in range(-4, 5):
            for x in range(-4, 5):
                if abs(x) + abs(y) <= 4: put(im, cx + x, cy + y, Y1 if abs(x) + abs(y) < 3 else Y2)
    for a, dist, s in shards:
        dd = dist * min(1, (f + 1) / 3) + f
        x, y = cx + math.cos(a) * dd, cy + math.sin(a) * dd
        for i in range(s):
            put(im, x + i, y - i, Y2 if f < 4 else Y3)
            put(im, x + i, y - i + 1, Y3)
        if f < 3: put(im, x, y, Y1)
    paste(im, 4, f)

# 5: 투사체 (빛 덩어리 + 꼬리, 2프레임 깜빡임) - 물들임용 / 3~5: 착탄 링
for f in range(2):
    im = cell(5, f)
    for i in range(16):
        x = 22 - i; w = max(0, 3 - i // 5)
        col = W if i < 3 else (L if i < 8 else (M if i < 12 else D))
        for j in range(-w, w + 1): put(im, x, 16 + j, col)
    for y in range(-3, 4):
        for x in range(-3, 4):
            if x * x + y * y <= (9 if f == 0 else 7): put(im, 24 + x, 16 + y, W if x * x + y * y <= 3 else L)
    if f == 1: put(im, 28, 13, W); put(im, 27, 20, L)
    paste(im, 5, f)
for k, f in enumerate(range(2, 6)):
    im = cell(5, f); r = 4 + k * 3
    d = ImageDraw.Draw(im); d.ellipse([16 - r, 16 - r, 16 + r, 16 + r], outline=W if k < 2 else M)
    if k < 3: d.ellipse([16 - r + 2, 16 - r + 2, 16 + r - 2, 16 + r - 2], outline=M)
    paste(im, 5, f)

# 아이콘 16px (y = 192): 보호막, 공격↑, 회복, 조준, 출혈, 공포, 매료, 도발, 브레이크, 치명
IY = C * 6
ICONS = {}
def icon(name, idx, rows, pal):
    ICONS[name] = idx
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch != '.': sheet.putpixel((idx * 16 + x, IY + y), pal[ch])
K = (16, 14, 24, 255)
icon('shield', 0, [
 '................', '..kkkkkkkkkkkk..', '.kbbbbbbbbbbccck', '.kbwwbbbbbbbbcck', '.kbwbbbbbbbbbcck', '.kbbbbbbbbbbbcck',
 '.kbbbbbbbbbbbcck', '..kbbbbbbbbbcck.', '..kbbbbbbbbbcck.', '...kbbbbbbbcck..', '....kbbbbbcck...', '.....kbbbcck....',
 '......kbcck.....', '.......kkk......', '................', '................'],
 {'k': K, 'b': (125, 211, 252, 255), 'c': (56, 140, 200, 255), 'w': (240, 250, 255, 255)})
icon('atk', 1, [
 '.............kk.', '............kwwk', '...........kwwk.', '..........kwwk..', '.........kwwk...', '........kwwk....',
 '...kk..kwwk.....', '...kgkkwwk......', '....kggwk.......', '....kggk........', '...kgkkgk.......', '..kgk..kgk......',
 '.kgk....kk..kk..', '.kk........krrk.', '..........krrrrk', '...........kkkk.'],
 {'k': K, 'w': (226, 232, 240, 255), 'g': (255, 209, 102, 255), 'r': (255, 120, 90, 255)})
icon('heal', 2, [
 '................', '...kkk....kkk...', '..kgggk..kgggk..', '.kgwggkkkggggck.', '.kgwgggggggggck.', '.kggggggggggggck',
 '.kgggggggggggck.', '..kggggggggggck.', '...kggggggggck..', '....kgggggggk...', '.....kgggggk....', '......kgggk.....',
 '.......kgk......', '........k.......', '................', '................'],
 {'k': K, 'g': (90, 230, 150, 255), 'c': (40, 150, 95, 255), 'w': (230, 255, 240, 255)})
icon('mark', 3, [
 '.......kk.......', '.......cc.......', '....kkkcckkk....', '...kccccccccck..', '..kcck.cc.kcck..', '..kck..cc..kck..',
 '.kcck......kcck.', 'kccccccwwcccccck', 'kccccccwwcccccck', '.kcck......kcck.', '..kck..cc..kck..', '..kcck.cc.kcck..',
 '...kccccccccck..', '....kkkcckkk....', '.......cc.......', '.......kk.......'],
 {'k': K, 'c': (96, 230, 255, 255), 'w': (255, 255, 255, 255)})
icon('bleed', 4, [
 '.......k........', '......krk.......', '......krk.......', '.....krrrk......', '.....krrrk......', '....krrrrrk.....',
 '...krrrrrrrk....', '...krwrrrrrk....', '..krwrrrrrrrk...', '..krwrrrrrrrk...', '..krrrrrrrrdk...', '..krrrrrrrddk...',
 '...krrrrrddk....', '....kkdddkk.....', '......kkk.......', '................'],
 {'k': K, 'r': (230, 50, 70, 255), 'd': (140, 20, 40, 255), 'w': (255, 180, 190, 255)})
icon('curse', 5, [
 '................', '....kkkkkkk.....', '...kpppppppk....', '..kpppppppppk...', '..kpkkpppkkpk...', '..kpkkpppkkpk...',
 '..kppppkppppk...', '...kppppppppk...', '....kpkpkpk.....', '....kpkpkpk.....', '.....kkkkk......', '..p.......p.....',
 '.p.p.....p.p....', '................', '................', '................'],
 {'k': K, 'p': (196, 150, 255, 255)})
icon('charm', 6, [
 '................', '..kkk...kkk.....', '.kpppk.kpppk....', 'kpwpppkpppppk...', 'kpwppppppppppk..', 'kppppppppppppk..',
 '.kpppppppppppk..', '..kpppppppppk..p', '...kpppppppk.ppp', '....kpppppk...p.', '.....kpppk......', '......kpk.......',
 '.......k........', '................', '................', '................'],
 {'k': K, 'p': (255, 136, 194, 255), 'w': (255, 230, 242, 255)})
icon('taunt', 7, [
 '......kkkk......', '.....kyyyyk.....', '.....kyyyyk.....', '.....kyyyyk.....', '.....kyyyyk.....', '.....kyyyyk.....',
 '......kyyk......', '......kyyk......', '......kyyk......', '.......kk.......', '......kkkk......', '......kyyk......',
 '......kyyk......', '.......kk.......', '................', '................'],
 {'k': K, 'y': (255, 110, 110, 255)})
icon('break', 8, [
 'y......k......y.', '.y....kgk....y..', '......kgk.......', '.....kgggk......', '..kkkgg.ggkkk...', '.kgggg...ggggk..',
 '..kkgg...ggkk...', '....kgg.ggk.....', '....kg.k.gk.....', '...kg.k.k.gk....', '...kgk...kgk....', '...kk.....kk....',
 '.y..........y...', 'y............y..', '................', '................'],
 {'k': K, 'g': (255, 209, 102, 255), 'y': (255, 246, 214, 255)})
icon('crit', 9, [
 '.......k........', '......kwk.......', '......kwk.......', '.....kwwwk......', 'kkkkkkwwwkkkkkk.', '.kwwwwwwwwwwwk..',
 '..kwwwwwwwwwk...', '...kwwwwwwwk....', '...kwwwkwwwk....', '..kwwwk.kwwwk...', '..kwwk...kwwk...', '.kwk.......kwk..',
 '.kk.........kk..', '................', '................', '................'],
 {'k': K, 'w': (255, 222, 120, 255)})

# 「存」 결재 인장 96px (y = 208): 번진 붉은 테두리 + 도트 글자 + 먹 튐
SY = IY + 16
seal = Image.new('RGBA', (96, 96), (0, 0, 0, 0))
R1, R2, R3 = (230, 57, 70, 255), (178, 28, 40, 255), (255, 140, 140, 255)
random.seed(11)
for y in range(96):
    for x in range(96):
        d = math.hypot(x - 47.5, y - 47.5)
        if 38 <= d <= 45 and random.random() > 0.07: seal.putpixel((x, y), R1 if d < 43 else R2)
        elif 33 <= d < 36 and random.random() > 0.25: seal.putpixel((x, y), R2)
fp = '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc'
g = Image.new('L', (48, 48), 0)
ImageDraw.Draw(g).text((24, 25), '存', font=ImageFont.truetype(fp, 42), fill=255, anchor='mm', stroke_width=2, stroke_fill=255)
# 글자: 28px로 줄였다가 2배로 키워 도트 느낌을 내요
glyph = Image.new('RGBA', (48, 48), (0, 0, 0, 0))
for y in range(48):
    for x in range(48):
        if g.getpixel((x, y)) > 60: glyph.putpixel((x, y), R1)
small = glyph.resize((28, 28), Image.NEAREST).resize((56, 56), Image.NEAREST)
seal2 = seal
seal2.alpha_composite(small, (20, 20))
for _ in range(14):
    a = random.uniform(0, 6.28); r = random.uniform(44, 47)
    x, y = 47.5 + math.cos(a) * r, 47.5 + math.sin(a) * r
    if 0 <= x < 95 and 0 <= y < 95: seal2.putpixel((int(x), int(y)), R2)
# 하이라이트 몇 점
for x, y in ((30, 22), (31, 22), (22, 33)): seal2.putpixel((x, y), R3)
sheet.alpha_composite(seal2, (0, SY))

os.makedirs(os.path.dirname(OUT), exist_ok=True)
sheet.save(OUT)
print(OUT, sheet.size, ICONS)
