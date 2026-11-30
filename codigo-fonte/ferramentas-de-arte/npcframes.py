import numpy as np, json
from PIL import Image
from collections import deque
SRC='/tmp/sprz/x/01_NPCs/'
LOOKS={'leandros':'Leandros','hermon':'Hermon','socrates':'Socrates','agata':'Agata','dafne':'Dafne','teano':'Teano','ferreiro':'Brontes','soldado':'Demos','caronte':'Caronte','pericles':'Pericles','fidias':'Fidias','temistocles':'Temistocles'}
def comps(mask):
    H,W=mask.shape; lab=np.zeros((H,W),int); out=[]; n=0
    for y in range(H):
        for x in range(W):
            if mask[y,x] and not lab[y,x]:
                n+=1; q=deque([(y,x)]); lab[y,x]=n; ys=[y,y]; xs=[x,x]; c=0
                while q:
                    cy,cx=q.popleft(); c+=1; ys[0]=min(ys[0],cy); ys[1]=max(ys[1],cy); xs[0]=min(xs[0],cx); xs[1]=max(xs[1],cx)
                    for yy,xx in ((cy+1,cx),(cy-1,cx),(cy,cx+1),(cy,cx-1),(cy+1,cx+1),(cy-1,cx-1),(cy+1,cx-1),(cy-1,cx+1)):
                        if 0<=yy<H and 0<=xx<W and mask[yy,xx] and not lab[yy,xx]: lab[yy,xx]=n; q.append((yy,xx))
                out.append((c,ys,xs,n))
    return lab,out
res={}
for look,fn in LOOKS.items():
    im=Image.open(SRC+fn+'_movimentos.png').convert('RGB'); a=np.asarray(im).astype(int); H,W,_=a.shape
    bg=np.median(a[H//2:, W-12:W-4].reshape(-1,3),axis=0)
    d=np.sqrt(((a-bg)**2).sum(-1)); mask=d>60
    mask[:, :52]=False; mask[:46,:]=False
    lab,cs=comps(mask)
    cs=[c for c in cs if c[0]>=12]
    # agrupa por linha (centro y)
    cs.sort(key=lambda c:(c[1][0]+c[1][1])/2)
    rows=[]
    for c in cs:
        cy=(c[1][0]+c[1][1])/2
        if rows and abs(rows[-1]['cy']-cy)<9: rows[-1]['c'].append(c); rows[-1]['cy']=(rows[-1]['cy']+cy)/2
        else: rows.append({'cy':cy,'c':[c]})
    rows=[r for r in rows if sum(c[0] for c in r['c'])>120]
    info=[]
    for r in rows[:2]:
        # junta componentes que se sobrepõem em x (lança separada etc.)
        boxes=sorted([[c[2][0],c[1][0],c[2][1],c[1][1]] for c in r['c']])
        merged=[]
        for b in boxes:
            if merged and b[0]<=merged[-1][2]+2: m=merged[-1]; m[0]=min(m[0],b[0]); m[1]=min(m[1],b[1]); m[2]=max(m[2],b[2]); m[3]=max(m[3],b[3])
            else: merged.append(list(b))
        merged=[m for m in merged if (m[2]-m[0])>=6 and (m[3]-m[1])>=10]
        info.append(merged)
    res[look]={'bg':bg.tolist(),'rows':info}
    print(look, [len(r) for r in info], [ (m[2]-m[0]+1, m[3]-m[1]+1) for m in info[0][:2]] if info else None)
json.dump(res,open('/home/claude/gdd/npcframes.json','w'))
