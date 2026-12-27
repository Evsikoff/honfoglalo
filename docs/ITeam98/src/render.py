from pathlib import Path
import sys,shutil,zipfile,re
from playwright.sync_api import sync_playwright
base=Path(__file__).parent.resolve()
icons={}; out=base.parent/'PNG'
for f in sorted((base/'icons').glob('*.png')):
    if '_32x32' in f.stem or '_16x16' in f.stem:
        k=f.stem.split('_')[0]
        if k not in icons or '_32x32' in f.stem: icons[k]=f.name
if icons:
    import json
    (base/'icons.js').write_text('const files='+json.dumps(icons))
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True,args=['--allow-file-access-from-files'])
    def page(scale):
        p=browser.new_page(viewport={'width':1280,'height':720},device_scale_factor=scale)
        p.on('pageerror',lambda e: print(e))
        return p
    if 'icons' in sys.argv:
        names='Logo Explorer100 Explorer101 Explorer102 Explorer103 Computer Computer2 Computer3 Computer4 Computer5 Iexplore32528 Iexplore32529 Iexplore32537 Iexplore32542 Iexplore32548 Iexplore32549 Iexplore32550 Iexplore32554 Network Network2 Network3 Globe Mic HelpBook Mail Mail2 Sol1 Joy102 Mspaint Mspaint3 MsDos Addrbook Warning User User1 User2 User3 User4 User5 User6 Printer Phone Textchat MediaAudio Brush FileFind FolderOpen Folder'.split()
        names+= [x for x in icons if x.lower().startswith(('snd','audio','mmsys','shell32','web','vol','loud'))][:30]
        html='<body style="background:#c0c0c0;font:13px Tahoma;text-align:center">'+''.join(f'<div style="display:inline-block;width:110px;height:60px"><img width=32 src="icons/{icons[x]}"><br>{x}</div>' for x in names if x in icons)+'<br><img width=450 src="../../presentation/assets/iTeam_Lead-clean.png">'
        (base/'test.html').write_text(html)
        p=page(1);p.goto((base/'test.html').as_uri());p.screenshot(path='icons.png',full_page=True)
        sys.exit()
    p=page(1.5)
    p.goto((base/'index.html').as_uri())
    p.evaluate('document.fonts.ready')
    print(p.evaluate('Array.from(document.images).filter(i=>!i.naturalWidth).map(i=>i.src)'))
    names=p.evaluate("Array.from(document.images).filter(i=>i.src.includes('/icons/')).map(i=>i.src.split('/').pop())")
    (base/'used.txt').write_text('\n'.join(sorted(set(names))))
    for sel in ['#s8 .btn.focus','#s8 .fields u','#s8 .qrcode','#s6 .stat','#s8 .buttons','#s7 .lower .stack:last-child .face']:
        print(sel,p.locator(sel).evaluate('(el)=>{let b=el.getBoundingClientRect();return [b.x,b.y-el.closest("section").getBoundingClientRect().y,b.width,b.height]}'))
    print('overflow',p.evaluate('Array.from(document.querySelectorAll("section *:not(svg *)")).filter(x=>x.scrollWidth>x.clientWidth+3 && x.clientWidth>0 && x.tagName!="svg").map(x=>[x.tagName,x.className,x.scrollWidth-x.clientWidth])'))
    for i in ([6] if "six" in sys.argv else range(2,9)):
        loc=p.locator('#s'+str(i))
        if loc.count():loc.screenshot(path=str(out/f'{i:02}.png'))
    q=page(1)
    for i in range(1,9,2):
        paths=[out/f'{j:02}.png' for j in [i,i+1]]
        sheet='<body style="margin:0">'+''.join('<img style="display:block;width:960px" src="'+f.as_uri()+'">' for f in paths if f.exists())
        (base/'peek.html').write_text(sheet)
        q.set_viewport_size({'width':960,'height':1080})
        q.goto((base/'peek.html').as_uri());q.screenshot(path=f'p{i}.png')
    q.set_viewport_size({'width':1440,'height':1620})
    (base/'peek.html').write_text('<body style="margin:0;display:grid;grid-template-columns:720px 720px">'+''.join(f'<img style="width:720px" src="../PNG/{i:02}.png">' for i in range(1,9)))
    q.goto((base/'peek.html').as_uri());q.screenshot(path='../Обзор.png')
    browser.close()



