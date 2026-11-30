import asyncio, sys, json
from playwright.async_api import async_playwright
# usage: run.py script.json ; steps: ["wait",ms] ["key",k,ms] ["down",k] ["up",k] ["shot",name] ["click",x,y] ["eval",js] ["scene",name]
async def main():
    steps=json.load(open(sys.argv[1]))
    root=sys.argv[2] if len(sys.argv)>2 else 'http://localhost:8765/index.html'
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'])
        import os
        vp=os.environ.get('VP')
        if vp:
            w,h=map(int,vp.split(',')); ctx=await b.new_context(viewport={'width':w,'height':h},device_scale_factor=2,is_mobile=True,has_touch=True); pg=await ctx.new_page()
        else: pg=await b.new_page(viewport={'width':1280,'height':720})
        errs=[]
        pg.on('console', lambda m: errs.append(f'[{m.type}] {m.text}') if m.type in ('error','warning') or 'LOG' in m.text else None)
        pg.on('response', lambda r: errs.append(f'[{r.status}] {r.url}') if r.status>=400 else None)
        pg.on('requestfailed', lambda r: errs.append(f'[reqfail] {r.url}') if 'gdevelop-app' not in r.url else None)
        pg.on('pageerror', lambda e: errs.append(f'[pageerror] {e}'))
        await pg.goto(root)
        for s in steps:
            c=s[0]
            if c=='wait': await pg.wait_for_timeout(s[1])
            elif c=='key':
                await pg.keyboard.down(s[1]); await pg.wait_for_timeout(s[2] if len(s)>2 else 100); await pg.keyboard.up(s[1])
            elif c=='down': await pg.keyboard.down(s[1])
            elif c=='up': await pg.keyboard.up(s[1])
            elif c=='shot': await pg.screenshot(path=f'/home/claude/shots/{s[1]}.png')
            elif c=='click': await pg.mouse.click(s[1],s[2],delay=120)
            elif c=='tap': await pg.touchscreen.tap(s[1],s[2])
            elif c=='hook': await pg.evaluate("gdjs.registerRuntimeScenePreEventsCallback(rs=>{window.__rs=rs;window.__g=rs.getGame()})")
            elif c=='goto': await pg.evaluate(f"window.__g._sceneStack.replace('{s[1]}', true)")
            elif c=='eval':
                try:
                    r=await pg.evaluate(s[1]); print('EVAL',json.dumps(r)[:3000])
                except Exception as ex: print('EVALERR', str(ex)[:300])
        for e in errs[:60]: print(e)
        await b.close()
asyncio.run(main())
