import json, numpy as np
from PIL import Image
from collections import deque
A=Image.open('/tmp/sprz/x/04_Atlas/atlas_criaturas_14_linhas_8_frames.png').convert('RGB')
O='/home/claude/work/npcs/'
COLS=[(2,160),(166,325),(329,488),(492,651),(655,815),(819,945),(948,1075),(1079,1197)]
ROWS=[(2,102),(105,195),(198,289),(292,393),(396,479),(482,562),(565,655),(658,752),(755,847),(850,933),(936,1008),(1012,1095),(1098,1200),(1203,1310)]
NAMES=['espartano','arqueiro','pirata','harpia','esqueleto','lobo','centauro','gorgona','ciclope','minotauro','cerbero','medusa','talos','quimera']
def clean(im):
    a=np.asarray(im).astype(int); H,W,_=a.shape
    bright=(a.min(-1)>200)&((a.max(-1)-a.min(-1))<20)
    gray=((a.max(-1)-a.min(-1))<16)&(a.mean(-1)>90)
    bright[:2,:]|=gray[:2,:]; bright[-2:,:]|=gray[-2:,:]; bright[:,:2]|=gray[:,:2]; bright[:,-2:]|=gray[:,-2:]
    bg=np.zeros((H,W),bool); q=deque()
    for y in range(H):
        for x in (0,W-1):
            if bright[y,x]: bg[y,x]=True; q.append((y,x))
    for x in range(W):
        for y in (0,H-1):
            if bright[y,x] and not bg[y,x]: bg[y,x]=True; q.append((y,x))
    while q:
        y,x=q.popleft()
        for yy,xx in ((y+1,x),(y-1,x),(y,x+1),(y,x-1)):
            if 0<=yy<H and 0<=xx<W and not bg[yy,xx] and bright[yy,xx]: bg[yy,xx]=True; q.append((yy,xx))
    fg=~bg
    # remove componentes minúsculos (sujeira)
    lab=np.zeros((H,W),int); n=0; sizes={}
    for y in range(H):
        for x in range(W):
            if fg[y,x] and not lab[y,x]:
                n+=1; lab[y,x]=n; q=deque([(y,x)]); c=0
                while q:
                    cy,cx=q.popleft(); c+=1
                    for yy,xx in ((cy+1,cx),(cy-1,cx),(cy,cx+1),(cy,cx-1)):
                        if 0<=yy<H and 0<=xx<W and fg[yy,xx] and not lab[yy,xx]: lab[yy,xx]=n; q.append((yy,xx))
                sizes[n]=c
    big=max(sizes.values()) if sizes else 0
    keep=[k for k,v in sizes.items() if v>=max(25,0.01*big)]
    alpha=np.where(np.isin(lab,keep),255,0).astype(np.uint8)
    return Image.fromarray(np.dstack([a.astype(np.uint8),alpha]),'RGBA')
meta={}
for r,(name,(y0,y1)) in enumerate(zip(NAMES,ROWS)):
    CW=172; CH=y1-y0
    frames=[]
    for (x0,x1) in COLS:
        c=clean(A.crop((x0,y0,x1,y1)))
        canvas=Image.new('RGBA',(CW,CH),(0,0,0,0)); canvas.paste(c,((CW-c.width)//2,CH-c.height),c); frames.append(canvas)
    bbs=[f.getbbox() for f in frames]
    U=(min(b[0] for b in bbs),min(b[1] for b in bbs),max(b[2] for b in bbs),max(b[3] for b in bbs))
    for i,f in enumerate(frames): f.crop(U).save(O+'gdd_c_%s_%d.png'%(name,i+1))
    b1=bbs[0]; meta[name]={'w':U[2]-U[0],'h':U[3]-U[1],'bh':b1[3]-b1[1],'ax':round(((b1[0]+b1[2])/2-U[0])/(U[2]-U[0]),3),'by':U[3]-b1[3]}
print(json.dumps(meta)); json.dump(meta,open('/home/claude/gdd/anim_meta.json','w'))
