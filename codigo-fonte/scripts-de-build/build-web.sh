set -e
cd /home/claude && bash work/build.sh | tail -1 && python3 work/make_web.py build/app/app web | tail -1 && python3 work/compact_web.py web w2 | tail -1 && mkdir -p w2/Extensions/Physics2Behavior && mv w2/r*.wasm w2/Extensions/Physics2Behavior/Box2D_v2.3.1_min.wasm.wasm && sed -i 's|<meta charset="UTF-8"/>|<meta charset="UTF-8"/>\n    <title>Age of Atenas</title>|' w2/index.html
python3 - <<'PY'
p='/home/claude/w2/game.js'; s=open(p,encoding='utf-8').read()
a='"properties":{"adaptGameResolutionAtRuntime"'
assert s.count(a)==1
s=s.replace(a,'"properties":{"sceneResourcesPreloading":"never","sceneResourcesUnloading":"at-scene-exit","adaptGameResolutionAtRuntime"')
open(p,'w',encoding='utf-8').write(s); print('web: carregamento por cena')
PY
