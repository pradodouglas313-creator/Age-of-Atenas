import sys, glob
from PIL import Image
names = sys.argv[2:]; out = sys.argv[1]
ims = [Image.open('cut/%s.png' % n) for n in names]
cw = max(i.width for i in ims) + 10; ch = max(i.height for i in ims) + 10
cols = min(7, len(ims)); rows = (len(ims) + cols - 1) // cols
S = Image.new('RGB', (cw * cols, ch * rows), (255, 0, 255))
for k, i in enumerate(ims): S.paste(i, ((k % cols) * cw + 5, (k // cols) * ch + 5), i)
S.save(out); print(S.size)
