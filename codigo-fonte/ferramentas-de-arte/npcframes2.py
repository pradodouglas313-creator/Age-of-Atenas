import numpy as np, json
from PIL import Image
SRC='/tmp/sprz/x/01_NPCs/'
LOOKS={'leandros':'Leandros','hermon':'Hermon','socrates':'Socrates','agata':'Agata','dafne':'Dafne','teano':'Teano','ferreiro':'Brontes','soldado':'Demos','caronte':'Caronte','pericles':'Pericles','fidias':'Fidias','temistocles':'Temistocles'}
def bands(prof, minlen, gap=1):
    out=[]; s=None; empty=0
    for i,v in enumerate(prof):
        if v>0:
            if s is None: s=i
            empty=0; e=i
        elif s is not None:
            empty+=1
            if empty>gap: out.append((s,e)); s=None; empty=0
    if s is not None: out.append((s,e))
    return [b for b in out if b[1]-b[0]+1>=minlen]
res={}
for look,fn in LOOKS.items():
    a=np.asarray(Image.open(SRC+fn+'_movimentos.png').convert('RGB')).astype(int); H,W,_=a.shape
    bg=np.median(a[H//2:, W-14:W-5].reshape(-1,3),axis=0)
    d=np.sqrt(((a-bg)**2).sum(-1)); mask=d>70
    mask[:, :54]=False; mask[:, W-6:]=False; mask[:44,:]=False
    # remove linhas horizontais longas (bordas douradas)
    for y in range(H):
        if mask[y].sum()>W*0.6: mask[y]=False
    rb=bands(mask.sum(1), 10, gap=1)
    rows=[]
    for (y0,y1) in rb[:2]:
        cb=bands(mask[y0:y1+1].sum(0), 5, gap=1)
        rows.append([(x0,y0,x1,y1) for (x0,x1) in cb])
    res[look]={'bg':bg.tolist(),'rows':rows}
    print(look, [len(r) for r in rows], [r[0][3]-r[0][1]+1 for r in rows], [[x1-x0+1 for (x0,_,x1,_) in r] for r in rows])
json.dump(res,open('/home/claude/gdd/npcframes.json','w'))
