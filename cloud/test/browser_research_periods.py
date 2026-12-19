"""Offline V2 periods, news, controls and current-month guard. Uses only built files and fixtures."""
import json
import sys
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
from research_month_fixture import DAY, respond_month

ROOT=Path(__file__).resolve().parents[2]
CLOUD=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else ROOT/'cloud'
DIST=CLOUD/'dist'
BASE='https://periods.test'
OUT=ROOT/'.scratch/research-desk-v2/studies-goal'
REPLAY=next((ROOT/'.scratch/research-desk-v2/objects/research-desk/replay').glob('*.json'))


def serve(route):
    u=urlsplit(route.request.url)
    if u.netloc!='periods.test' or route.request.method!='GET':return route.abort()
    if u.path=='/api/research-desk/replay':return route.fulfill(path=REPLAY)
    if u.path.endswith('/headlines'):
        return route.fulfill(json={'code':'6223','items':[dict(title='公司發表新產品',published_at='2026-12-12T02:00:00Z',publisher='合成來源'),dict(title='未來消息',published_at='2099-12-12T02:00:00Z')]})
    if u.path.endswith('/announcements'):
        return route.fulfill(json={'available':True,'code':'6223','items':[dict(subject='董事會決議',date='2026-12-14',time='14:30',body='合成公告')]})
    if u.path=='/api/features':return route.fulfill(json={'features':{'research_desk_v2':True,'stock_facts_v1':True}})
    if respond_month(route,u.path):return
    f=(DIST/u.path[1:]).resolve()
    if f.is_dir():f/='index.html'
    if f.is_relative_to(DIST) and f.is_file():return route.fulfill(path=f)
    route.fulfill(status=404,json={})


def run(engine,width,height):
    b=engine.launch(headless=True)
    try:
        p=b.new_page(viewport=dict(width=width,height=height),has_touch=True,is_mobile=True)
        p.route('**/*',serve);p.set_default_timeout(8000)
        p.clock.set_fixed_time('2026-12-17T02:00:00Z')
        errors=[];p.on('pageerror',lambda e:errors.append(str(e)[:160]));loc=p.locator
        def shot(tag):
            p.wait_for_timeout(320)
            assert not errors,errors
            assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
            p.screenshot(path=OUT/f'{engine.name}-{width}-{tag}.png')
        p.goto(BASE+'/v2/stock.html?code=6223&layout=focus',wait_until='networkidle')
        aggregate=p.evaluate('''() => {
          const tape=['2026-11-26','2026-11-27','2026-11-30','2026-12-01'].map((t,i)=>
            ({t,label:t,open:10+i,high:15+i,low:9+i,close:11+i,volume:100*(i+1),foreign:i+1,trust:i===1?null:20}));
          return ['週','月'].map(u=>researchPeriod.aggregate(tape,u).map(b=>[b.volume,b.foreign,b.trust]));
        }''')
        assert aggregate==[[[300,3,None],[700,7,40]],[[600,6,None],[400,4,20]]]
        loc('#more').click();loc('#tabs button').nth(1).click();p.wait_for_timeout(450)
        for i,unit in enumerate(['日','週','月']):
            loc('[data-choice=cycle]').click();loc('[data-cycle]').nth(i).click();p.wait_for_timeout(150)
            loc('[data-choice=panes]').click()
            assert loc('#studyMenu button:visible').count()==6,unit+' K: studies missing'
            p.keyboard.press('Escape')
            assert loc('#pricePane canvas').first.bounding_box()['height']>loc('#osc .kc-study-pane:visible').first.bounding_box()['height']*3
            for study in ['macd','kd','rsi','foreign','trust']:
                loc('[data-choice=panes]').click();loc('[data-study='+study+']').click()
                assert loc('#osc .kc-study-pane:visible canvas').count()>=2
                loc('#osc .kc-study-pane:visible .dropPane').last.click()
            shot('chart'+str(i))
        assert not loc('[data-zoom],#verify,[data-step],[data-layout-choice]').count()
        assert loc('#refLegend').filter(has_text='成交密集').count()
        loc('#toolsButton').click();shot('tools')
        box=loc('#toolRail').bounding_box()
        assert box['height']>box['width'] and box['x']+box['width']<=width
        loc('[data-ma="10"]').click();assert loc('[data-ma="10"]').get_attribute('aria-pressed')=='true'
        loc('[data-shape=trend]').click();assert loc('#toolsBox').is_hidden()
        loc('[data-stop]').click();loc('#tabs button').filter(has_text='消息').click()
        loc('#page').filter(has_text='董事會決議').wait_for();shot('news')
        assert '公司發表新產品' in loc('#page').inner_text() and '未來消息' not in loc('#page').inner_text()
        assert DAY in loc('#ticker').inner_text()
        p.goto(BASE+'/v2/',wait_until='networkidle');shot('market')
        assert loc('.priceFigure').filter(has_text='成交密集').count()
        loc('[data-chip=volume]').click();shot('volume');loc('#chipDetail form button').click();loc('#chipDetail').wait_for(state='hidden')
        loc('[data-choice=lens]').click();loc('[data-lens=news]').click();shot('world')
        assert not loc('[data-layout-choice]').count()
        print(engine.name,width,'periods, tools, stock news, market OK')
    finally:b.close()


if __name__=='__main__':
    OUT.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as w:
        for item in [(w.webkit,430,758),(w.chromium,390,744),(w.webkit,320,568)]:run(*item)
