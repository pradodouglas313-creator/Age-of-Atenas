# Junta todos os <script src> num só arquivo e renomeia os recursos para nomes curtos (r0.png, r1.png...)
import os, re, sys, json, shutil
src, dst = sys.argv[1], sys.argv[2]
shutil.rmtree(dst, ignore_errors=True); os.makedirs(dst)
html = open(os.path.join(src, 'index.html'), encoding='utf-8').read()
srcs = re.findall(r'<script src="([^"]+)"[^>]*></script>', html)
bundle = []
for s in srcs:
    bundle.append('\n;/* ---- %s ---- */\n' % s + open(os.path.join(src, s), encoding='utf-8').read())
first = True
def sub(m):
    global first
    if first: first = False; return '<script src="game.js"></script>'
    return ''
html = re.sub(r'<script src="[^"]+"[^>]*></script>\s*', sub, html)
# data.js is inside the bundle; resource renames below must be applied to the bundle text
B = ''.join(bundle)
used_js = set(srcs)
ren = {}; n = 0
for root, _, files in os.walk(src):
    for f in files:
        rel = os.path.relpath(os.path.join(root, f), src)
        if rel in used_js or rel == 'index.html': continue
        if f.startswith('age-npc-'): shutil.copy(os.path.join(src, rel), os.path.join(dst, f)); continue  # nomes dinâmicos: mantém o nome
        ext = os.path.splitext(f)[1].lower()
        new = 'r%d%s' % (n, ext); n += 1
        shutil.copy(os.path.join(src, rel), os.path.join(dst, new)); ren[rel] = new
# rename references (longest first) in bundle (data.js resources, font file in enhancements, age-*.png) and html
for old in sorted(ren, key=len, reverse=True):
    B = B.replace('"' + old + '"', '"' + ren[old] + '"').replace("'" + old + "'", "'" + ren[old] + "'")
    html = html.replace('"' + old + '"', '"' + ren[old] + '"')
open(os.path.join(dst, 'game.js'), 'w', encoding='utf-8').write(B)
open(os.path.join(dst, 'index.html'), 'w', encoding='utf-8').write(html)
missing = [o for o in ren if ('"' + ren[o] + '"') not in B and ("'" + ren[o] + "'") not in B and ren[o] not in html]
print('scripts', len(srcs), 'assets', len(ren), 'unreferenced', len(missing), missing[:15])
