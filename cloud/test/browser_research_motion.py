"""Complete viewport and transition checks against the built V2. Only fixture data is served."""
import json
import os
import sys
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
CLOUD = Path(sys.argv[1]).resolve() if len(sys.argv)>1 else ROOT/'cloud'
DIST = CLOUD/'dist'
OUT = ROOT/'.scratch/research-desk-v2/motion-11'
BASE = 'https://desk.test'


def serve(route):
    url = urlsplit(route.request.url)
    if url.netloc != 'desk.test' or route.request.method != 'GET':
        return route.abort()
    if url.path == '/api/features':
        return route.fulfill(json={'features':{'research_desk_v2':True}})
    if url.path == '/api/market/overview':
        text = (CLOUD/'functions/_market-pack.js').read_text(encoding='utf8')
        pack = json.JSONDecoder().raw_decode(text.split('export default ',1)[1])[0]
        return route.fulfill(json=pack['overview'])
    if url.path.startswith('/v2/'):
        file=(DIST/url.path[1:]).resolve()
        if file.is_dir():
            file /= 'index.html'
        if file.is_file() and file.is_relative_to(DIST):
            return route.fulfill(path=file)
    route.abort()


def inspect(engine, width, height, reduced=False):
    browser=engine.launch(headless=True)
    size=dict(width=width,height=height)
    record=os.environ.get('RECORD_MOTION')=='1' and width==430 and not reduced
    video=dict(record_video_dir=str(OUT), record_video_size=size) if record else {}
    ctx=browser.new_context(viewport=size,is_mobile=True,has_touch=True,
                            reduced_motion='reduce' if reduced else 'no-preference',**video)
    page=ctx.new_page()
    text=(CLOUD/'functions/_market-pack.js').read_text(encoding='utf8')
    day=json.JSONDecoder().raw_decode(text.split('export default ',1)[1])[0]['overview']['analysis']['meta']['cutoff_date']
    page.clock.set_fixed_time(day+'T09:00:00Z')
    page.set_default_timeout(5500)
    errors=[]
    page.on('pageerror',lambda err:errors.append(str(err)))
    page.route('**/*',serve)
    loc=page.locator
    panel=loc('#chipDetail')
    name=f'{engine.name}-{width}-'+('still' if reduced else 'motion')
    def shot(tag):
        page.screenshot(path=OUT/f'{name}-{tag}.png')
    def drag(offset):
        box=loc('#chipDetail>.line').bounding_box()
        x,y=width/2,box['y']+12
        page.mouse.move(x,y);page.mouse.down();page.mouse.move(x,y+offset,steps=8);page.mouse.up()
    try:
        page.goto(BASE+'/v2/',wait_until='networkidle')
        shot('market')
        button=loc('[data-chip=foreign]')
        button.evaluate("b=>b.scrollIntoView({block:'center'})")
        y=page.evaluate('scrollY')
        button.evaluate('''b=>b.addEventListener('click',()=>{
          const d=document.querySelector('#chipDetail');
          window.tops=[];
          const start=performance.now();
          function sample(){
            window.tops.push(Math.round(d.getBoundingClientRect().top));
            if(performance.now()-start<570)requestAnimationFrame(sample);
          }
          requestAnimationFrame(sample);
        },{once:true})''')
        button.tap()
        panel.wait_for()
        page.wait_for_timeout(650)
        timeline=page.evaluate('[...new Set(window.tops)]')
        if reduced:
            assert len(timeline)==1,timeline
        else:
            assert len(timeline)>3 and timeline[0]>timeline[1]>timeline[-1],timeline
        gaps=panel.evaluate('d=>{const r=d.getBoundingClientRect();return [r.left,innerWidth-r.right,innerHeight-r.bottom]}')
        assert max(map(abs,gaps))<1,gaps
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
        shot('open')
        loc('[data-side="1"]').tap()
        page.wait_for_timeout(430)
        assert '外資賣超' in loc('#chipBody h3').inner_text()
        assert loc('#chipDetail tbody tr').count()==5
        deck=loc('#chipDetail .rankDeck')
        deck.press('ArrowRight')
        assert loc('#chipDetail tbody tr').first.locator('td').first.inner_text()=='6'
        assert panel.locator('.chipBars').bounding_box()['y'] >= 0
        loc('[data-side="0"]').tap()
        page.wait_for_timeout(320)
        assert '外資買超' in loc('#chipBody h3').inner_text()
        drag(23);page.wait_for_timeout(350)
        assert panel.is_visible()
        drag(195);panel.wait_for(state='hidden')
        assert abs(page.evaluate('scrollY')-y)<2
        button.tap();page.wait_for_timeout(510)
        page.keyboard.press('Escape');panel.wait_for(state='hidden')
        assert not errors,errors
        print(name,'top:',timeline,'gaps:',gaps,'passed')
    finally:
        ctx.close()
        if record:
            print('recording:',Path(page.video.path()).name)
        browser.close()


if __name__=='__main__':
    OUT.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as pw:
        inspect(pw.webkit,430,758)
        inspect(pw.chromium,390,710)
        inspect(pw.webkit,320,568,True)
