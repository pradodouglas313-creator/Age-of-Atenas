import sys, json, os
root = sys.argv[1]; D = os.path.join(root, 'app')
s = open(os.path.join(D,'data.js'), encoding='utf-8').read()
i = s.index('{'); j = s.index(';\ngdjs.runtimeGameOptions')
d = json.loads(s[i:j])
d['properties']['name'] = 'Age of Atenas'
d['properties']['version'] = '1.2.0'
for l in d['layouts']:
    for o in l['objects']:
        if l['name']=='morte' and o['name']=='NewText2':
            o['content']['text'] = 'ENTER: TENTAR DE NOVO     ESC: MENU'
        if l['name']=='tela_inicio' and o['name']=='NewText2':
            o['content']['text'] = 'Jogar'
out = s[:i] + json.dumps(d, ensure_ascii=False, separators=(',',':')) + s[j:]
open(os.path.join(D,'data.js'),'w',encoding='utf-8').write(out)
m = open(os.path.join(root,'main.js'), encoding='utf-8').read()
assert m.count('title: "Jogo_atenas2"') == 1
m = m.replace('title: "Jogo_atenas2"', 'title: "Age of Atenas"')
open(os.path.join(root,'main.js'),'w',encoding='utf-8').write(m)
print('data patched OK')

# ---------------- v1.6: fases de memória (cenas novas clonadas da vila, lógica toda no age-enhancements.js)
import copy
s = open(os.path.join(D,'data.js'), encoding='utf-8').read()
i = s.index('{'); j = s.index(';\ngdjs.runtimeGameOptions')
d = json.loads(s[i:j])
base = [l for l in d['layouts'] if l['name'] == 'jogo_Mara'][0]
KEEP_HUD = {'Gladiador', 'coracao', 'cabeca_guerreiro', 'NewSprite7'}
def mk(name, keep_city, walls):
    L = copy.deepcopy(base); L['name'] = name; L['mangledName'] = name.replace('_', '_95')
    inst = []
    for it in L['instances']:
        n = it['name']
        if n in KEEP_HUD: inst.append(it)
        elif n == 'contato':
            if it['y'] > 900: inst.append(it)          # chão
        elif keep_city and n in ('NewTiledSprite', 'NewPanelSprite'): inst.append(it)
    for (x, w) in walls:
        wall = copy.deepcopy([it for it in base['instances'] if it['name'] == 'contato' and it['x'] < -1000][0])
        wall['x'] = x; wall['width'] = w; wall['persistentUuid'] = name + str(x)
        inst.append(wall)
    L['instances'] = inst
    L['events'] = []
    return L
names = [l['name'] for l in d['layouts']]
if 'memoria_maratona' not in names:
    d['layouts'].append(mk('memoria_maratona', False, [(-600, 270), (14200, 270)]))
    d['layouts'].append(mk('memoria_salamina', False, [(130, 270), (2300, 200)]))
    d['layouts'].append(mk('memoria_partenon', True, [(-1545, 270), (8340, 140)]))
out = s[:i] + json.dumps(d, ensure_ascii=False, separators=(',',':')) + s[j:]
open(os.path.join(D,'data.js'),'w',encoding='utf-8').write(out)
print('memory scenes added')
# ---------------- v1.8: mais três memórias (teatro, assembleia, pireu)
s = open(os.path.join(D,'data.js'), encoding='utf-8').read()
i = s.index('{'); j = s.index(';\ngdjs.runtimeGameOptions')
d = json.loads(s[i:j])
names = [l['name'] for l in d['layouts']]
if 'memoria_teatro' not in names:
    d['layouts'].append(mk('memoria_teatro', True, [(-700, 270), (2600, 270)]))
    d['layouts'].append(mk('memoria_assembleia', False, [(-700, 270), (4300, 270)]))
    d['layouts'].append(mk('memoria_pireu', False, [(-500, 270), (2800, 270)]))
out = s[:i] + json.dumps(d, ensure_ascii=False, separators=(',',':')) + s[j:]
open(os.path.join(D,'data.js'),'w',encoding='utf-8').write(out)
print('v1.8 scenes added')
# ---------------- v2.0: os reinos dos deuses
s = open(os.path.join(D,'data.js'), encoding='utf-8').read()
i = s.index('{'); j = s.index(';\ngdjs.runtimeGameOptions')
d = json.loads(s[i:j])
names = [l['name'] for l in d['layouts']]
if 'caminho_deuses' not in names:
    d['layouts'].append(mk('caminho_deuses', False, [(-700, 270), (4400, 270)]))
    d['layouts'].append(mk('reino_labirinto', False, [(-700, 270), (4800, 270)]))
    d['layouts'].append(mk('reino_hades', False, [(-700, 270), (5200, 270)]))
    d['layouts'].append(mk('reino_poseidon', False, [(-700, 270), (4900, 270)]))
    d['layouts'].append(mk('monte_olimpo', False, [(-700, 270), (2700, 270)]))
out = s[:i] + json.dumps(d, ensure_ascii=False, separators=(',',':')) + s[j:]
open(os.path.join(D,'data.js'),'w',encoding='utf-8').write(out)
print('v2.0 scenes added')

# ---------------- v2.1: Ártemis e Afrodite
s = open(os.path.join(D,'data.js'), encoding='utf-8').read()
i = s.index('{'); j = s.index(';\ngdjs.runtimeGameOptions')
d = json.loads(s[i:j])
names = [l['name'] for l in d['layouts']]
if 'reino_artemis' not in names:
    d['layouts'].append(mk('reino_artemis', False, [(-700, 270), (4600, 270)]))
    d['layouts'].append(mk('reino_afrodite', False, [(-700, 270), (4400, 270)]))
out = s[:i] + json.dumps(d, ensure_ascii=False, separators=(',',':')) + s[j:]
open(os.path.join(D,'data.js'),'w',encoding='utf-8').write(out)
print('v2.1 scenes added')

# ---------------- v2.2: Arena dos Heróis
s = open(os.path.join(D,'data.js'), encoding='utf-8').read()
i = s.index('{'); j = s.index(';\ngdjs.runtimeGameOptions')
d = json.loads(s[i:j])
if 'arena_coliseu' not in [l['name'] for l in d['layouts']]:
    d['layouts'].append(mk('arena_coliseu', False, [(-700, 270), (2700, 270)]))
out = s[:i] + json.dumps(d, ensure_ascii=False, separators=(',',':')) + s[j:]
open(os.path.join(D,'data.js'),'w',encoding='utf-8').write(out)
print('v2.2 arena added')

# ---------------- v2.4: Montanhas da Lícia (Quimera)
s = open(os.path.join(D,'data.js'), encoding='utf-8').read()
i = s.index('{'); j = s.index(';\ngdjs.runtimeGameOptions')
d = json.loads(s[i:j])
if 'reino_licia' not in [l['name'] for l in d['layouts']]:
    d['layouts'].append(mk('reino_licia', False, [(-700, 270), (4400, 270)]))
out = s[:i] + json.dumps(d, ensure_ascii=False, separators=(',',':')) + s[j:]
open(os.path.join(D,'data.js'),'w',encoding='utf-8').write(out)
print('v2.4 licia added')
