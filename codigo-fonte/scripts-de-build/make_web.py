# Copia o build e troca nomes de arquivo com acentos/espaços por nomes ASCII (para hospedar na web)
import os, re, sys, json, shutil, unicodedata
src, dst = sys.argv[1], sys.argv[2]
shutil.rmtree(dst, ignore_errors=True); shutil.copytree(src, dst)
ren = {}
for f in os.listdir(dst):
    if os.path.isfile(os.path.join(dst, f)):
        a = unicodedata.normalize('NFKD', f).encode('ascii', 'ignore').decode()
        a = re.sub(r'[^A-Za-z0-9._-]', '_', a)
        if a != f:
            assert not os.path.exists(os.path.join(dst, a)), a
            os.rename(os.path.join(dst, f), os.path.join(dst, a)); ren[f] = a
p = os.path.join(dst, 'data.js'); s = open(p, encoding='utf-8').read()
i = s.index('{'); j = s.index(';\ngdjs.runtimeGameOptions')
d = json.loads(s[i:j]); n = 0
for r in d['resources']['resources']:
    if r.get('file') in ren: r['file'] = ren[r['file']]; n += 1
s = s[:i] + json.dumps(d, ensure_ascii=False, separators=(',', ':')) + s[j:]
open(p, 'w', encoding='utf-8').write(s)
# other text files that may reference renamed files
for f in os.listdir(dst):
    if f.endswith(('.js', '.html', '.css', '.json')) and f != 'data.js':
        fp = os.path.join(dst, f); t = open(fp, encoding='utf-8', errors='ignore').read(); t2 = t
        for k, v in ren.items(): t2 = t2.replace(k, v)
        if t2 != t: open(fp, 'w', encoding='utf-8').write(t2); print('updated refs in', f)
print('renamed', len(ren), 'resources updated', n)
