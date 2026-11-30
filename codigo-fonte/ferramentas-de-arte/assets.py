import os, math
from PIL import Image, ImageOps
C='/home/claude/gdd/cut/'; O='/home/claude/work/npcs/'
I2=Image.open('/tmp/gdd/img/image2.png').convert('RGB'); I3=Image.open('/tmp/gdd/img/image3.png').convert('RGB'); I4=Image.open('/tmp/gdd/img/image4.png').convert('RGB')
# 1) NPCs do mundo: quadros em alta resolução (o jogo ajusta a resolução para 44 "pontos" de altura)
LOOKS={'socrates':'socrates','agata':'agata','dafne':'dafne','hermon':'hermon','teano':'teano','ferreiro':'brontes','soldado':'demos','caronte':'caronte','pericles':'pericles','fidias':'fidias','leandros':'leandros','temistocles':'temistocles'}
for look,src in LOOKS.items():
    a=Image.open(C+src+'.png')
    Hc=44*math.ceil((a.height+4)/43); W=a.width+8
    def frame(img,dy=0):
        f=Image.new('RGBA',(W,Hc),(0,0,0,0)); f.paste(img,((W-img.width)//2, round(Hc*43/44)-img.height-dy),img); return f
    frame(a).save(O+look+'_Down.png')
    for i,dy in ((1,0),(2,3),(3,0)):
        fr=frame(a,dy); fr.save(O+look+'_Right%d.png'%i); ImageOps.mirror(fr).save(O+look+'_Left%d.png'%i)
# 2) criaturas, chefes, deuses (recortes)
for n in ['cao_hades','centauro','gorgona','medusa','cerbero','espartano','arqueiro','hoplita','lobo','harpia','esqueleto','quimera','corrompido','ciclope','minotauro_d','poseidon_c','hades_d','ares_d','ares_a','atena_full','zeus_full','hera_p','hefesto_c','hermes_c','glauke','hades_a','esqueleto4','lobo4']:
    Image.open(C+n+'.png').save(O+'gdd_'+n+'.png')
# 3) retratos de diálogo (moldura original) — deuses principais (image4) 
k4=1024/933
PT={'atena':(105,370,184,445),'ares':(194,370,274,445),'zeus':(283,370,364,445),'poseidon':(373,370,453,445),'hades':(462,370,543,445),'artemis':(549,370,631,445),'afrodite':(638,370,718,445)}
for n,b in PT.items(): I4.crop(b).resize(((b[2]-b[0])*3,(b[3]-b[1])*3),Image.NEAREST).save(O+'gdd_pt_'+n+'.png')
# 4) cenários (fundos)
def bg(im,b,name,inset=3):
    c=im.crop((b[0]+inset,b[1]+inset,b[2]-inset,b[3]-inset)); f=4 if c.width>150 else 6
    c.resize((c.width*f,c.height*f),Image.LANCZOS).save(O+'gdd_bg_'+name+'.png')
BG4={'atenas':(315,592,499,675),'floresta':(505,592,690,675),'costa':(315,695,499,767),'labirinto':(505,695,690,767),'afrodite':(315,792,499,865),'olimpo':(505,792,690,865),'submundo':(315,889,499,953),'arena_ares':(505,889,690,953)}
for n,b in BG4.items(): bg(I4,b,n)
BG2={'templo_poseidon':(87,1083,293,1145),'inferno':(87,1152,293,1215),'atenas2':(87,870,293,933),'labirinto2':(87,942,293,1007),'floresta2':(87,1013,293,1077),'olimpo2':(87,1221,293,1283)}
for n,b in BG2.items(): bg(I2,b,n,4)
BG3={'costas_atenas':(326,787,422,829),'licia':(618,737,706,779),'ilhas_titas':(618,835,706,875),'caminho_olimpo':(618,882,706,922),'creta':(1050,744,1185,809)}
for n,b in BG3.items(): bg(I3,b,n,2)
print(sorted(f for f in os.listdir(O) if f.startswith('gdd_')).__len__())
