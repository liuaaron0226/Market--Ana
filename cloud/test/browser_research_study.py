"""Exercise the stock study drawer in the built site without live accounts or external requests."""
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
import json
import os
import sys
from playwright.sync_api import sync_playwright
from research_month_fixture import DAY, respond_month

ROOT=Path(__file__).resolve().parents[2]
CLOUD=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else ROOT/'cloud'
DIST=CLOUD/'dist'
BASE='https://research.test'
OUT=ROOT/'.scratch/research-desk-v2/study-17'
REPLAY=next((ROOT/'.scratch/research-desk-v2/objects/research-desk/replay').glob('*.json'))


def serve(route):
    url=urlsplit(route.request.url)
    if url.netloc!='research.test' or route.request.method!='GET':
        return route.abort()
    if url.path=='/api/research-desk/replay':
        return route.fulfill(path=REPLAY)
    if url.path=='/api/features':
        return route.fulfill(json={'features':{'research_desk_v2':True}})
    if url.path=='/api/screens':
        args=parse_qs(url.query)
        key='|'.join([args['key'][0],args['days'][0],args['side'][0],'0'])
        return route.fulfill(json=json.loads(json.loads((CLOUD/'.screens-pack.json').read_bytes())['screens'][key]))
    if respond_month(route,url.path):return
    path=(DIST/url.path[1:]).resolve()
    if path.is_dir(): path/='index.html'
    if path.is_relative_to(DIST) and path.is_file(): return route.fulfill(path=path)
    route.fulfill(status=404,json={})


def inspect(engine,width,height,layout='soft',code='6223'):
    b=engine.launch(headless=True)
    try:
        mobile=width<600
        p=b.new_page(viewport=dict(width=width,height=height),has_touch=mobile,is_mobile=mobile)
        p.clock.set_fixed_time(DAY+'T15:00:00Z')
        p.route('**/*',serve);p.set_default_timeout(10000)
        errors=[]
        p.on('pageerror',lambda e: errors.append(str(e)[:120]))
        loc=p.locator
        key=f'{engine.name}-{width}-{layout}'
        def shot(tag):
            assert not errors,errors
            assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
            if width==430 or os.getenv('RESEARCH_CAPTURE_ALL'):
                p.screenshot(path=OUT/f'{key}-{tag}.png')
        p.goto(BASE+f'/v2/stock.html?code={code}&layout={layout}#market',wait_until='networkidle')
        loc('#book[open] #quickFacts').wait_for();shot('quick')
        p.evaluate('''() => {
            window.loads=0;window.overviewLoads=0;
            const load=KChart.prototype.setData;
            KChart.prototype.setData=function(...args){
                if(this.host.matches('.pbGraph'))window.overviewLoads++;
                else window.loads++;
                return load.apply(this,args);
            };
        }''')
        loc('#more').click();p.wait_for_timeout(480)
        tabs=loc('#tabs button');positions=[]
        for i in [0,1,2,3,4,1,0]:
            tabs.nth(i).click();p.wait_for_timeout(300)
            assert tabs.nth(i).get_attribute('aria-pressed')=='true'
            positions.append(round(loc('#tabs').bounding_box()['y']))
            if i==1: loc('#pricePane canvas').first.wait_for()
            shot(str(i))
        print(key, 'tab tops', positions, 'K loads',p.evaluate('loads'), flush=True)
        assert max(positions)-min(positions)<=1,positions
        assert p.evaluate('overviewLoads')<=1,'unnecessary overview chart data reload'
        assert p.evaluate('loads')==1,'unnecessary chart data reload'
        assert loc('#studyScroll').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        def drag(start,end):
            a=tabs.nth(start).bounding_box();z=tabs.nth(end).bounding_box()
            p.mouse.move(a['x']+a['width']/2,a['y']+a['height']/2);p.mouse.down()
            p.mouse.move(z['x']+z['width']/2,z['y']+z['height']/2,steps=16)
            assert tabs.nth(end).get_attribute('aria-pressed')=='true'
            assert loc('#page').get_attribute('data-view')==str(end)
            p.mouse.up()
        drag(0,4);drag(4,1)
        assert p.evaluate('loads')==1
        loc('[data-choice=cycle]').click();loc('[data-cycle="週"]').click();assert p.evaluate('loads')==2
        loc('#enlarge').click();loc('#book.focused').wait_for();loc('#enlarge').click()
        tabs.nth(2).click();assert not loc('[data-step],#verify,[data-layout-choice]').count()
        tabs.nth(1).click();loc('#pricePane canvas').first.wait_for();assert p.evaluate('loads')==2
        loc('#return').click();loc('#close').wait_for();p.wait_for_timeout(550);shot('market')
        assert p.evaluate('document.documentElement.dataset.layout')=='soft'
        assert loc('#dailyRange').is_visible()
        assert '日低' in loc('#dailyRange').inner_text() and '日高' in loc('#dailyRange').inner_text()
        for lens in ['flow','brief','news']:
            loc('[data-choice=lens]').click();loc(f'[data-lens={lens}]').click()
            if lens=='flow':
                loc('#screenRows a').first.wait_for()
                assert loc('#screenRows a:visible').count()==5
                loc('[data-choice=flow-side]').click();loc('[data-flow-side=sell]').click()
                loc('#screenRows').filter(has_text='賣超').wait_for()
            if lens=='brief':
                loc('#panel details').first.wait_for();loc('#panel summary').first.click()
                assert DAY in loc('#panel').inner_text()
            if lens=='news':
                assert loc('#panel .newsEntry').count()>0
            shot(lens)
            assert loc('#panel').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        if loc('#deskHandle').is_visible():loc('#deskHandle').click()
        loc('nav a[href="#settings"]').click()
        assert not loc('[data-layout-choice]').count()
        assert not errors,errors
    finally:
        b.close()


if __name__=='__main__':
    OUT.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as pw:
        inspect(pw.webkit,430,758)
        inspect(pw.webkit,430,758,'focus')
        inspect(pw.chromium,390,710,'soft','2330')
        inspect(pw.webkit,320,568,'focus','2330')
        inspect(pw.chromium,1440,900,'soft','2330')
