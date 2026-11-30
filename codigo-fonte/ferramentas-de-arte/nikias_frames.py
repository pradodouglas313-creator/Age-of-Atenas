# Gera as células alinhadas do Nikias (originais + quadros novos derivados dos pixels originais)
import numpy as np, os, json
from PIL import Image, ImageDraw
SRC = '/home/claude/godot/src_nik/'
OUT = '/home/claude/godot/nik_cells/'
os.makedirs(OUT, exist_ok=True)
CW, CH, AX, FY = 96, 80, 48, 72          # célula 96x80, âncora nos pés (48,72)

def load(n): return np.array(Image.open(SRC + n).convert('RGBA'))
def visor(a):
    blk = (a[..., 3] > 0) & (a[..., :3].max(-1) < 20); best = None
    for y in range(a.shape[0]):
        x = 0
        while x < a.shape[1]:
            if blk[y, x]:
                s = x
                while x < a.shape[1] and blk[y, x]: x += 1
                if best is None or x - s > best[2]: best = (s, y, x - s)
            x += 1
    return best
def feet(a):
    R, G, B, A = [a[..., i].astype(int) for i in range(4)]
    gray = (abs(R - G) < 16) & (abs(G - B) < 16) & (A > 0)
    body = (A > 0) & ~gray
    return np.where(body.any(1))[0].max()
def place(a, ox, oy):
    c = np.zeros((CH, CW, 4), np.uint8); h, w = a.shape[:2]
    for y in range(h):
        for x in range(w):
            if a[y, x, 3] and 0 <= y + oy < CH and 0 <= x + ox < CW: c[y + oy, x + ox] = a[y, x]
    return c
def ground(a):  # pés no chão, cabeça (viseira) no eixo
    v = visor(a); return place(a, AX - (v[0] + 2), FY - feet(a))
def air(a):
    v = visor(a); return place(a, AX - (v[0] + 2), (FY - 40) - v[1])
def save(name, c): Image.fromarray(c).save(OUT + name + '.png')

cells = {}
orig = {'parado': ['parado.png'], 'andar': ['guerreiro_walk1.png', 'guerreiro_walk2.png', 'guerreiro_walk3.png'],
        'lanca': ['guerreiro_atacando_img4.png', 'guerreiro_atacando_img5.png'],
        'pulo': ['guerreiro_pulando_img.png'], 'queda': ['guerreiro_caindo0.png', 'guerreiro_caindo1.png', 'guerreiro_caindo2.png']}
for an, fs in orig.items():
    for i, f in enumerate(fs):
        a = load(f); c = air(a) if an in ('pulo', 'queda') else ground(a)
        cells[an + '_%d' % i] = c
# morte: deitado — base no chão, centro do corpo no eixo
m = load('Morte.png'); op = np.where(m[..., 3] > 0)
cells['morte_0'] = place(m, AX - (op[1].min() + op[1].max()) // 2, FY - op[0].max())

# ---------------------------------------------------------------- quadros novos (a partir do 'parado')
I = load('parado.png')                       # 46x57
P = {k: tuple(v) + (255,) for k, v in {
    'a': (121, 8, 8), 'b': (81, 6, 6), 'c': (93, 83, 0), 'd': (190, 171, 9), 'e': (149, 133, 0), 'f': (224, 206, 54), 'g': (115, 103, 0),
    'h': (112, 70, 20), 'i': (0, 0, 0), 'j': (96, 62, 2), 'k': (112, 72, 2), 'l': (154, 11, 11), 'm': (70, 57, 36), 'n': (127, 81, 1),
    'o': (168, 139, 90), 'p': (198, 165, 109), 'q': (74, 43, 6), 'r': (63, 38, 8), 's': (96, 54, 3), 't': (85, 49, 7),
    'u': (78, 83, 89), 'v': (49, 53, 59), 'w': (58, 67, 78), 'x': (70, 51, 19)}.items()}
def is_col(px, k): return px[3] > 0 and tuple(px[:3]) == P[k][:3]
IOX, IOY = AX - 28, FY - 56                  # posição do 'parado' na célula (20,16)
def blank(): return np.zeros((CH, CW, 4), np.uint8)
def from_idle(): return place(I, IOX, IOY)
def fill_from_left(c, holes):
    for (y, x) in sorted(holes, key=lambda t: t[1]):
        xx = x - 1
        while xx >= 0 and (c[y, xx, 3] == 0 or (y, xx) in holes and not c[y, xx, 3]): xx -= 1
        if xx >= 0: c[y, x] = c[y, xx]
def remove_spear(c):
    """tira a lança (cabo 'h' e ponta cinza) e tapa o que estava atrás com a cor vizinha do corpo"""
    h = c.shape[0]; holes = []
    body = c[..., 3] > 0
    for y in range(h):
        for x in range(CW):
            px = c[y, x]
            if px[3] and (is_col(px, 'h') or is_col(px, 'u') or is_col(px, 'v') or is_col(px, 'w')):
                c[y, x] = 0
                # dentro da silhueta? (há corpo à esquerda e à direita na mesma linha)
                L = any(body[y, x + 1:x + 8]) and any(body[y, max(0, x - 8):x])
                if L and IOY + 33 <= y < IOY + 48: holes.append((y, x))
    for (y, x) in holes: c[y, x] = P['b'] if y < IOY + 44 else P['o']
    return c

# 1) ESCUDO (defesa): o escudo sobe até a viseira e avança 2 px; corpo abaixa 1 px
def shield_mask(x, y):  # coords do 'parado'
    return (26 <= y <= 47 and x >= 34) or (23 <= y <= 25 and x >= 37)
def make_shield():
    base = I.copy(); sh = np.zeros_like(base); holes = []
    for y in range(57):
        for x in range(46):
            if base[y, x, 3] and shield_mask(x, y): sh[y, x] = base[y, x]; base[y, x] = 0; holes.append((y, x))
    c = place(base, IOX, IOY)
    low = [(y, x) for (y, x) in holes if y >= 44]; up = [(y, x) for (y, x) in holes if y < 44]
    fill_from_left(c, set((y + IOY, x + IOX) for (y, x) in up))
    for y in sorted(set(y for y, _ in low)):          # abaixo do escudo: só o contorno da perna da frente
        xs = sorted(x for yy, x in low if yy == y); c[y + IOY, xs[0] + IOX] = P['m']
    s = place(sh, IOX + 2, IOY - 3)
    m = s[..., 3] > 0; c[m] = s[m]
    return c

# 2) ARCO: segura o arco à frente do escudo e puxa a corda até o queixo; a lança fica pendurada nas costas
def draw_bow(c, bx, by, pull, arrow=True):
    """bx,by = topo do arco (coords da célula); pull = x da mão que puxa (None = corda solta)"""
    H = 28
    stave = []  # curva convexa para a frente
    for k in range(H + 1):
        t = k / H; off = int(round(5 * (1 - (2 * t - 1) ** 2)))
        stave.append((bx + off, by + k))
    for i, (x, y) in enumerate(stave):
        c[y, x] = P['n']; c[y, x + 1] = P['k']
        c[y, x - 1] = P['r'] if c[y, x - 1, 3] == 0 else c[y, x - 1]
    # empunhadura dourada no meio
    my = by + H // 2
    for y in range(my - 2, my + 3):
        x = stave[y - by][0]
        c[y, x - 1] = P['d']; c[y, x] = P['f']; c[y, x + 1] = P['d']
    # ponta das extremidades
    c[by - 1, bx] = P['r']; c[by + H + 1, bx] = P['r']
    top, bot = (bx - 1, by), (bx - 1, by + H)
    hand = (pull, my) if pull is not None else None
    def line(p0, p1):
        x0, y0 = p0; x1, y1 = p1; n = max(abs(x1 - x0), abs(y1 - y0))
        for s in range(n + 1):
            x = round(x0 + (x1 - x0) * s / n); y = round(y0 + (y1 - y0) * s / n)
            c[y, x] = P['p']
    if hand: line(top, hand); line(hand, bot)
    else: line(top, bot)
    if arrow and hand:
        ax0 = hand[0]; ax1 = bx + 9
        for x in range(ax0, ax1): c[my, x] = P['h']
        c[my - 1, ax1] = P['w']; c[my, ax1] = P['u']; c[my, ax1 + 1] = P['u']; c[my + 1, ax1] = P['v']; c[my, ax1 + 2] = P['w']
        c[my - 1, ax0] = P['a']; c[my + 1, ax0] = P['a']           # penas
    if hand:   # mão que puxa
        hx, hy = hand
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1): c[hy + dy, hx + dx] = P['p'] if (dx, dy) != (-1, 1) else P['o']
        c[hy - 2, hx] = P['m']; c[hy + 2, hx - 1] = P['m']; c[hy, hx - 2] = P['m']
def make_bow(stage):
    c = from_idle()
    # a mão de trás (que segurava a lança) vai para a corda: some do quadril, a lança fica nas costas
    for y in range(32, 42):
        for x in range(15, 22):
            if I[y, x, 3] == 0 or is_col(I[y, x], 'h'): continue
            c[y + IOY, x + IOX] = (P['b'] if x >= 17 else (0, 0, 0, 0)) if not (x >= 18 and y in (33, 37)) else P['l']
    bx, by = 47 + IOX, 12 + IOY
    pull = {'puxar': bx - 6, 'mirar': bx - 10, 'soltar': None}[stage]
    draw_bow(c, bx, by, pull, arrow=stage != 'soltar')
    return c

# 3) PULO DUPLO: o próprio quadro de pulo girando (90° sem perder pixel)
def make_flip():
    a = load('guerreiro_pulando_img.png'); v = visor(a)
    out = []
    for k in range(4):
        r = np.rot90(a, -k)                       # sentido horário = cambalhota para a frente
        op = np.where(r[..., 3] > 0); cy = (op[0].min() + op[0].max()) // 2; cx = (op[1].min() + op[1].max()) // 2
        out.append(place(r, AX - cx, (FY - 30) - cy))
    return out

# 4) DANO: tronco recua (cisalhamento de 1 px a cada faixa, sem misturar cores)
def make_hurt():
    a = I.copy(); b = np.zeros_like(a)
    for y in range(57):
        sh = -3 if y < 14 else -2 if y < 26 else -1 if y < 40 else 0
        for x in range(46):
            if a[y, x, 3] and 0 <= x + sh < 46: b[y, x + sh] = a[y, x]
    return place(b, IOX + 1, IOY)

# 5) PODER DIVINO: lança erguida na vertical, ponta para o céu
def make_power():
    c = remove_spear(from_idle())
    sx = 17 + IOX            # passa pela mão de trás (x16-18, linha 40)
    top = 2
    for y in range(top + 6, 46 + IOY):
        for x in (sx, sx + 1):
            if c[y, x, 3] == 0: c[y, x] = P['h'] if x == sx else P['x']
    tip = ['.u.', 'uwv', 'uwv', 'uwv', 'uwv', '.wv', '.v.']
    for j, row in enumerate(tip):
        for i, ch in enumerate(row):
            if ch != '.': c[top + j, sx - 1 + i] = P[ch]
    # mão por cima do cabo
    for y in (40, 41):        # a mão de trás (linha 40-41) fica por cima do cabo
        for x in range(15, 20):
            if I[y, x, 3] and not is_col(I[y, x], 'h'): c[y + IOY, x + IOX] = I[y, x]
    return c

cells['escudo_0'] = make_shield()
for i, s in enumerate(['puxar', 'mirar', 'soltar']): cells['arco_%d' % i] = make_bow(s)
for i, f in enumerate(make_flip()): cells['pulo_duplo_%d' % i] = f
cells['dano_0'] = make_hurt()
cells['poder_0'] = make_power()
for k, c in cells.items(): save(k, c)
json.dump({'cell': [CW, CH], 'anchor': [AX, FY], 'frames': sorted(cells)}, open(OUT + 'meta.json', 'w'), indent=1)

# prévia: originais em cima, novos embaixo, com linha do chão
def sheet(names, z=4):
    W = len(names) * (CW * z + 8); img = Image.new('RGBA', (W, CH * z + 26), (52, 54, 74, 255)); d = ImageDraw.Draw(img)
    for i, n in enumerate(names):
        x0 = i * (CW * z + 8)
        d.rectangle([x0, 22, x0 + CW * z - 1, 22 + CH * z - 1], fill=(64, 68, 92, 255))
        d.line([x0, 22 + FY * z, x0 + CW * z, 22 + FY * z], fill=(120, 200, 120, 255), width=1)
        im = Image.fromarray(cells[n]).resize((CW * z, CH * z), Image.NEAREST); img.alpha_composite(im, (x0, 22))
        d.text((x0 + 4, 4), n, fill=(255, 240, 200, 255))
    return img
A = sheet(['parado_0', 'andar_0', 'andar_1', 'andar_2', 'lanca_0', 'lanca_1'], 3)
B = sheet(['pulo_0', 'queda_0', 'queda_1', 'queda_2', 'morte_0'], 3)
C = sheet(['escudo_0', 'arco_0', 'arco_1', 'arco_2', 'dano_0', 'poder_0'], 3)
D = sheet(['pulo_duplo_0', 'pulo_duplo_1', 'pulo_duplo_2', 'pulo_duplo_3'], 3)
W = max(x.width for x in (A, B, C, D)); out = Image.new('RGBA', (W, A.height + B.height + C.height + D.height + 30), (30, 30, 40, 255))
y = 0
for part in (A, B, C, D): out.alpha_composite(part, (0, y)); y += part.height + 10
out.convert('RGB').save('/home/claude/godot/nik_preview.png'); print('ok', len(cells))
