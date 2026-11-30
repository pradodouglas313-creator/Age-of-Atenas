import glob, os, json
import numpy as np
from PIL import Image
from collections import deque
SRC='/tmp/sprz/x/03_Criaturas/'; O='/home/claude/work/npcs/'
def isbg(px): r,g,b=px; return min(r,g,b) > 205 and max(r,g,b)-min(r,g,b) < 18
def clean(im):
    a=np.asarray(im.convert('RGB')).astype(int); H,W,_=a.shape
    a=a[3:H-3,3:W-3]; H,W,_=a.shape
    bright=(a.min(-1)>205)&((a.max(-1)-a.min(-1))<18)
    bg=np.zeros((H,W),bool); q=deque()
    for y in range(H):
        for x in (0,W-1):
            if bright[y,x] and not bg[y,x]: bg[y,x]=True; q.append((y,x))
    for x in range(W):
        for y in (0,H-1):
            if bright[y,x] and not bg[y,x]: bg[y,x]=True; q.append((y,x))
    while q:
        y,x=q.popleft()
        for yy,xx in ((y+1,x),(y-1,x),(y,x+1),(y,x-1)):
            if 0<=yy<H and 0<=xx<W and not bg[yy,xx] and bright[yy,xx]: bg[yy,xx]=True; q.append((yy,xx))
    alpha=np.where(bg,0,255).astype(np.uint8)
    # remove poeira solta (componentes pequenos) não é necessário; limpa linhas de grade escuras na borda
    return Image.fromarray(np.dstack([a.astype(np.uint8),alpha]),'RGBA')
meta={}
for d in sorted(glob.glob(SRC+'*')):
    name=os.path.basename(d).lower()
    frs=[clean(Image.open('%s/%s_frame_%02d.png'%(d,os.path.basename(d),i))) for i in range(1,9)]
    boxes=[f.getbbox() for f in frs]
    U=(min(b[0] for b in boxes),min(b[1] for b in boxes),max(b[2] for b in boxes),max(b[3] for b in boxes))
    b1=boxes[0]
    for i,f in enumerate(frs): f.crop(U).save(O+'gdd_c_%s_%d.png'%(name,i+1))
    meta[name]={'w':U[2]-U[0],'h':U[3]-U[1],'bh':b1[3]-b1[1],'by':U[3]-b1[3]}
print(json.dumps(meta))
json.dump(meta,open('/home/claude/gdd/anim_meta.json','w'))
