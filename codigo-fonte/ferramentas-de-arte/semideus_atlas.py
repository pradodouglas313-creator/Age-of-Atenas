import numpy as np, json
from PIL import Image
from scipy import ndimage as ndi
SRC = '/mnt/user-data/uploads/ffcd2957-image.png'
OUT = '/home/claude/semideus/'
im = np.array(Image.open(SRC).convert('RGB')).astype(float)
# painel: x0, x1, y0, y1, cortes (x relativos) — só as figuras
P = {
 'parado': (346, 800, 128, 232, [0, 100, 205, 305, 460]),
 'andar': (815, 1518, 128, 232, None),
 'pulo': (858, 1172, 268, 384, [0, 85, 155, 210, 314]),
 'queda': (1186, 1520, 290, 382, [0, 85, 165, 250, 339]),
 'ataque': (338, 1522, 432, 526, [0, 90, 175, 258, 342, 430, 525, 618, 728, 832, 915, 1005, 1095, 1184]),
 'forte': (84, 610, 586, 671, [0, 85, 175, 290, 430, 532]),
 'defesa': (630, 916, 588, 672, [0, 72, 140, 210, 292]),
 'esquiva': (936, 1226, 590, 672, [0, 90, 190, 296]),
 'dano': (1246, 1522, 590, 672, [0, 72, 140, 210, 276]),
 'transformar': (22, 1050, 730, 834, [0, 115, 225, 340, 455, 575, 720, 875, 1036]),
 'efeitos': (1070, 1515, 730, 834, [0, 130, 215, 330, 445]),
}
def masks(a, soft=False):
    mx = a.max(-1); mn = a.min(-1); sat = (mx - mn) / np.maximum(mx, 1)
    core = (mx > 112) | ((sat > 0.55) & (mx > 72))
    core = ndi.binary_opening(core, iterations=1) | ((mx > 150))
    lab, n = ndi.label(core); sizes = ndi.sum(core, lab, range(1, n + 1))
    core = np.isin(lab, [i + 1 for i, s in enumerate(sizes) if s >= 10])
    # tira linhas de moldura e enfeites de canto (componentes finos/compridos ou minúsculos)
    lab, n = ndi.label(core); keep = np.zeros_like(core)
    for i, sl in enumerate(ndi.find_objects(lab)):
        h = sl[0].stop - sl[0].start; w = sl[1].stop - sl[1].start; area = (lab[sl] == i + 1).sum()
        if area < 25 or (h <= 4 and w > 12) or (w <= 4 and h > 12): continue
        keep[sl] |= lab[sl] == i + 1
    core = keep
    m = ndi.binary_fill_holes(ndi.binary_dilation(core, iterations=1))   # contorno escuro de 1 px + miolo
    if soft:   # efeitos: alfa pelo brilho (brilho dourado translúcido)
        al = np.clip((mx - 45) / 120, 0, 1) * ndi.binary_dilation(core, iterations=2)
        return al
    return m.astype(float)
frames = {}
for name, (x0, x1, y0, y1, cuts) in P.items():
    a = im[y0:y1, x0:x1].copy()
    if name == 'pulo': a[:18, :130] = 0          # faixa do título "PULAR"
    if cuts is None:
        m = masks(a); cols = np.where(m.any(0))[0]; R = a[..., 0]; crest = (m > 0) & (R > 150) & (a[..., 1] < 70)
        cx = np.where(crest.any(0))[0]; groups = []
        for x in cx:
            if groups and x - groups[-1][-1] <= 6: groups[-1].append(x)
            else: groups.append([x])
        cent = [int(np.mean(g)) for g in groups if len(g) >= 3]
        cuts = [0] + [int(cent[i] + 0.55 * (cent[i + 1] - cent[i])) for i in range(len(cent) - 1)] + [a.shape[1]]
    frames[name] = []
    for i in range(len(cuts) - 1):
        sub = a[:, cuts[i]:cuts[i + 1]]
        al = masks(sub, soft=(name == 'efeitos'))
        ys, xs = np.where(al > 0.05)
        if not len(ys): continue
        sub = sub[ys.min():ys.max() + 1, xs.min():xs.max() + 1]; al = al[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
        frames[name].append((sub, al))
# escala: crista→sola do 'parado' = 57 px (escala de pixel do Nikias no jogo)
s0, a0 = frames['parado'][0]
red = (a0 > 0) & (s0[..., 0] > 150) & (s0[..., 1] < 70)
crest_top = np.where(red.any(1))[0].min(); K = (a0.shape[0] - crest_top) / 57.0
print('fator', round(K, 3))
def shrink(sub, al, soft):
    h, w = al.shape; W, H = max(1, round(w / K)), max(1, round(h / K))
    c = np.array(Image.fromarray((sub * al[..., None]).astype('uint8')).resize((W, H), Image.BOX)).astype(float)
    A = np.array(Image.fromarray((al * 255).astype('uint8')).resize((W, H), Image.BOX)).astype(float) / 255
    c = np.where(A[..., None] > 0.01, c / np.maximum(A[..., None], 0.01), 0)
    if soft: return np.dstack([np.clip(c, 0, 255), np.clip(A * 255, 0, 255)]).astype('uint8')
    return np.dstack([np.clip(c, 0, 255), (A > 0.45) * 255]).astype('uint8')
small = {n: [shrink(s, a, n == 'efeitos') for s, a in v] for n, v in frames.items()}
# paleta única (pixel art consistente) para os quadros do personagem
allpx = np.concatenate([f[..., :3][f[..., 3] > 0] for n, v in small.items() if n != 'efeitos' for f in v])
pal = Image.fromarray(allpx.reshape(-1, 1, 3)).quantize(colors=40, method=Image.MEDIANCUT)
def quant(f):
    q = np.array(Image.fromarray(f[..., :3]).quantize(palette=pal, dither=Image.NONE).convert('RGB'))
    return np.dstack([q, f[..., 3]])
for n in small:
    if n != 'efeitos': small[n] = [quant(f) for f in small[n]]
# âncora de cada quadro: pés (linha mais baixa do corpo, sem poeira) e centro do capacete
def anchor(f, name):
    al = f[..., 3] > 0; R, G, B = [f[..., i].astype(int) for i in range(3)]
    gray = (abs(R - G) < 22) & (abs(G - B) < 22) & (R > 70)           # poeira/fumaça
    body = al & ~gray
    rows = np.where(body.any(1))[0]; fy = int(rows.max()) if len(rows) else f.shape[0] - 1
    gold = al & (R > 170) & (G > 120) & (B < 110)
    top = int(np.where(al.any(1))[0].min()) if al.any() else 0
    gy, gx = np.where(gold[:top + 22]) if name != 'efeitos' else (None, None)
    hx = float(np.median(gx)) if name != 'efeitos' and len(gx) else f.shape[1] / 2
    return [round(hx, 1), fy + 1]
# atlas: uma linha por animação
rowsH = [max(f.shape[0] for f in small[n]) + 2 for n in small]
Wt = max(sum(f.shape[1] + 2 for f in small[n]) for n in small)
atlas = np.zeros((sum(rowsH), Wt, 4), np.uint8); meta = {}
y = 0
for (n, fs), rh in zip(small.items(), rowsH):
    x = 0; meta[n] = []
    for f in fs:
        h, w = f.shape[:2]; atlas[y:y + h, x:x + w] = f
        meta[n].append([x, y, w, h] + anchor(f, n)); x += w + 2
    y += rh
Image.fromarray(atlas, 'RGBA').save(OUT + 'gdd_semideus.png', optimize=True)
json.dump(meta, open(OUT + 'semideus_atlas.json', 'w'))
print(atlas.shape, {n: len(v) for n, v in meta.items()})
