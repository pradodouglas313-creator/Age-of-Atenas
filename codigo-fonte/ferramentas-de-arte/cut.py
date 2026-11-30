import sys, json
from PIL import Image
import numpy as np
from collections import deque
def cutout(img, box, thr=38, keep='all', min_area=60, bgcol=None):
    im = img.crop(box).convert('RGB'); a = np.asarray(im).astype(int); H, W, _ = a.shape
    if bgcol is None:
        border = np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]]); bgcol = np.median(border, axis=0)
    d = np.sqrt(((a - np.array(bgcol)) ** 2).sum(-1))
    bg = np.zeros((H, W), bool); q = deque()
    for y in range(H):
        for x in (0, W - 1):
            if d[y, x] < thr and not bg[y, x]: bg[y, x] = True; q.append((y, x))
    for x in range(W):
        for y in (0, H - 1):
            if d[y, x] < thr and not bg[y, x]: bg[y, x] = True; q.append((y, x))
    while q:
        y, x = q.popleft()
        for yy, xx in ((y+1,x),(y-1,x),(y,x+1),(y,x-1)):
            if 0 <= yy < H and 0 <= xx < W and not bg[yy, xx] and d[yy, xx] < thr:
                bg[yy, xx] = True; q.append((yy, xx))
    fg = ~bg
    # componentes
    lab = np.zeros((H, W), int); comps = []; n = 0
    for y in range(H):
        for x in range(W):
            if fg[y, x] and not lab[y, x]:
                n += 1; lab[y, x] = n; q = deque([(y, x)]); pts = 0; ys = [y, y]; xs = [x, x]
                while q:
                    cy, cx = q.popleft(); pts += 1
                    ys[0] = min(ys[0], cy); ys[1] = max(ys[1], cy); xs[0] = min(xs[0], cx); xs[1] = max(xs[1], cx)
                    for yy, xx in ((cy+1,cx),(cy-1,cx),(cy,cx+1),(cy,cx-1)):
                        if 0 <= yy < H and 0 <= xx < W and fg[yy, xx] and not lab[yy, xx]:
                            lab[yy, xx] = n; q.append((yy, xx))
                comps.append((pts, n, ys, xs))
    comps.sort(reverse=True)
    if not comps: return None
    big = comps[0][0]
    keepn = [c[1] for c in comps if c[0] >= max(min_area, 0.03 * big) and (c[2][1]-c[2][0]) > 5 and (c[3][1]-c[3][0]) > 5 and not (c[0] / ((c[2][1]-c[2][0]+1)*(c[3][1]-c[3][0]+1)) < 0.12 and c[0] != big)] if keep == 'all' else [comps[0][1]]
    m = np.isin(lab, keepn)
    alpha = (m * 255).astype(np.uint8)
    out = Image.fromarray(np.dstack([np.asarray(im), alpha]).astype(np.uint8), 'RGBA')
    bb = out.getbbox(); return out.crop(bb)
if __name__ == '__main__':
    spec = json.load(open(sys.argv[1]))
    for name, s in spec.items():
        img = Image.open('/tmp/gdd/img/' + s['img'])
        o = cutout(img, tuple(s['box']), s.get('thr', 38), s.get('keep', 'all'), s.get('min', 60), s.get('bg'))
        o.save('/home/claude/gdd/cut/' + name + '.png'); print(name, o.size)
