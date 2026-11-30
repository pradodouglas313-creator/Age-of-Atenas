import re, sys, os
D = sys.argv[1]
def rd(f): return open(os.path.join(D,f), encoding='utf-8').read()
def wr(f,s): open(os.path.join(D,f),'w',encoding='utf-8').write(s)
def rep(s, old, new, count=1, name=''):
    n = s.count(old)
    assert n == count, f'{name}: expected {count} got {n} for {old[:80]!r}'
    return s.replace(old, new)

# ---------- code0: title (start handled by enhancements) ----------
s = rd('code0.js')
s = rep(s, 'isConditionTrue_0 = gdjs.evtTools.input.isMouseButtonPressed(runtimeScene, "Left");',
           'isConditionTrue_0 = false; /* AGE: start handled by age-enhancements.js */', 1, 'title')
s = s.replace('isConditionTrue_0 = gdjs.evtTools.input.cursorOnObject(', 'isConditionTrue_0 = false && gdjs.evtTools.input.cursorOnObject(')
assert s.count('false && gdjs.evtTools.input.cursorOnObject(') == 2
wr('code0.js', s)

# ---------- code1: village ----------
s = rd('code1.js')
P = 'gdjs.jogo_95MaraCode.'
# death -> handled by enhancements
s = rep(s, '{gdjs.evtTools.runtimeScene.pushScene(runtimeScene, "morte");', '{/* AGE: death handled by enhancements */', 1, 'mara death')
# talking: don't restart the dialogue while it is already running
s = rep(s, '''isConditionTrue_0 = gdjs.evtTools.input.isKeyPressed(runtimeScene, "e");
if (isConditionTrue_0) {

{ //Subevents
gdjs.jogo_95MaraCode.eventsList10(runtimeScene);}''',
'''isConditionTrue_0 = gdjs.evtTools.input.isKeyPressed(runtimeScene, "e") && !gdjs.dialogueTree.isRunning();
if (isConditionTrue_0) {

{ //Subevents
gdjs.jogo_95MaraCode.eventsList10(runtimeScene);}''', 1, 'dialog')
# NPC talk zone: dialogue now handled by enhancements (new dialogue box)
s = rep(s, """{ //Subevents
gdjs.jogo_95MaraCode.eventsList16(runtimeScene);} //End of subevents""", """{ //Subevents
/* AGE: NPC dialogue handled by age-enhancements.js */} //End of subevents""", 1, 'npc talk')
# temple: needs the quest done, single press, no stack growth
s = rep(s, '''isConditionTrue_0 = gdjs.evtTools.input.isKeyPressed(runtimeScene, "e");
if (isConditionTrue_0) {
{gdjs.evtTools.runtimeScene.pushScene(runtimeScene, "dentro_do_templo");''',
'''isConditionTrue_0 = gdjs.evtTools.input.wasKeyJustPressed(runtimeScene, "e") && gdjs.__age.canEnterTemple(runtimeScene);
if (isConditionTrue_0) {
{gdjs.evtTools.runtimeScene.replaceScene(runtimeScene, "dentro_do_templo", true);''', 1, 'temple')
# old enemy AI (pathfinding chase) replaced by enhancements AI
lines = s.split('\n'); n1 = n2 = n3 = 0
for i,l in enumerate(lines):
    if l.startswith('isConditionTrue_0 = gdjs.evtTools.object.distanceTest(') and 'GDinimigo' in l:
        lines[i] = 'isConditionTrue_0 = false; /* AGE: old enemy AI disabled */'; n1 += 1
    elif re.match(r'\s+if \( '+re.escape(P)+r'GDGladiadorObjects1\[i\]\.getX\(\) [<>] \(\( '+re.escape(P)+r'GDinimigo', l):
        lines[i] = l.replace('if ( ', 'if ( false && ', 1); n2 += 1
    elif re.match(r'\s+if \( '+re.escape(P)+r'GDinimigo\d?Objects1\[i\]\.getBehavior\("Health"\)\.IsDead\(null\) \)', l):
        lines[i] = l.replace('if ( ', 'if ( false && ', 1); n3 += 1
s = '\n'.join(lines)
assert (n1, n2, n3) == (9, 6, 3), (n1, n2, n3)
wr('code1.js', s)

# ---------- code2: death screen (handled by enhancements) ----------
s = rd('code2.js')
s = rep(s, 'isConditionTrue_0 = gdjs.evtTools.input.isKeyPressed(runtimeScene, "f");', 'isConditionTrue_0 = false;', 1, 'morte1')
s = rep(s, 'isConditionTrue_1 = gdjs.evtTools.input.isKeyPressed(runtimeScene, "f");', 'isConditionTrue_1 = false;', 1, 'morte2')
wr('code2.js', s)

# ---------- code5: temple -> boss without growing the stack ----------
s = rd('code5.js')
s = rep(s, 'gdjs.evtTools.runtimeScene.pushScene(runtimeScene, "boss_figth");', 'gdjs.evtTools.runtimeScene.replaceScene(runtimeScene, "boss_figth", true);', 1, 'temple->boss')
wr('code5.js', s)

# ---------- code6: boss ----------
s = rd('code6.js')
s = rep(s, '{gdjs.evtTools.runtimeScene.pushScene(runtimeScene, "morte");', '{/* AGE: death handled by enhancements */', 1, 'boss death')
s = rep(s, '''{ //Subevents
gdjs.boss_95figthCode.eventsList18(runtimeScene);} //End of subevents''', '''{ //Subevents
gdjs.__age.bossAttacks(runtimeScene);} //End of subevents (AGE: new boss AI)''', 1, 'boss ai')
s = rep(s, 'gdjs.evtTools.runtimeScene.pushScene(runtimeScene, "Sala_info");', 'gdjs.evtTools.runtimeScene.replaceScene(runtimeScene, "Sala_info", true);', 1, 'portal')
wr('code6.js', s)

# ---------- helmet icon was re-created every single frame ----------
for f in ['code1.js','code3.js','code4.js','code5.js','code6.js']:
    s = rd(f)
    i = s.rfind('{isConditionTrue_0 = runtimeScene.getGame().getVariables().getFromIndex(0).getAsBoolean();')
    j = s.find('GDIron_95959595HelmetObjects1Objects, ', i)
    assert i > 0 and 0 < j - i < 600, f
    old = '{isConditionTrue_0 = runtimeScene.getGame().getVariables().getFromIndex(0).getAsBoolean();'
    s = s[:i] + '{isConditionTrue_0 = runtimeScene.getGame().getVariables().getFromIndex(0).getAsBoolean() && gdjs.__age.needHelmetIcon(runtimeScene);' + s[i+len(old):]
    wr(f, s)

# ---------- index.html: load enhancements before the scene code ----------
s = rd('index.html')
s = rep(s, '<script src="code0.js" crossorigin="anonymous"></script>', '<script src="age-enhancements.js" crossorigin="anonymous"></script>\n\t<script src="code0.js" crossorigin="anonymous"></script>', 1, 'index')
s = s.replace('<title>Jogo_atenas2</title>', '<title>Age of Atenas</title>')
wr('index.html', s)
print('code patched OK')
