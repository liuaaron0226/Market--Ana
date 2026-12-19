"""End-to-end month contract: identical day for screen, quote, K chart, institutional and index."""
import json
import sys
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
from research_month_fixture import DAY, respond_month

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'.scratch/research-desk-v2/month-guard'
CLOUD=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else ROOT/'cloud'
DIST=CLOUD/'dist'
REPLAY=next((OUT.parent/'objects/research-desk/replay').glob('*.json'))
from research_month_fixture import MARKET
BASE='https://month.test/v2/'


def journey(engine,width,stale=False):
    browser=engine.launch(headless=True)
    try:
        p=browser.new_page(viewport={'width':width,'height':758},has_touch=True,is_mobile=True)
        p.set_default_timeout(9500)
        p.clock.set_fixed_time('2027-01-04T10:00:00Z' if stale else '2026-12-17T02:00:00Z')
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)[:125]))
        def stub(route):
            u=urlsplit(route.request.url)
            if u.netloc!='month.test' or route.request.method!='GET':return route.abort()
            if u.path=='/api/features':return route.fulfill(json={'features':{'research_desk_v2':True}})
            if respond_month(route,u.path):return
            if u.path=='/api/research-desk/replay':return route.fulfill(path=REPLAY)
            if u.path=='/api/stocks/6223/analysis':return route.fulfill(json={'schema':'stock-analysis/v2','name':'跨月測試','code':'6223','as_of':'2026-11-09','bars':[{'date':'2026-11-09','open':3700,'high':3800,'low':3640,'close':3705,'volume':1000}]})
            path=(DIST/u.path[1:]).resolve()
            if path.is_dir():path/='index.html'
            if path.is_relative_to(DIST) and path.is_file():return route.fulfill(path=path)
            return route.fulfill(status=404,json={})
        p.route('**/*',stub)
        loc=p.locator
        def goto(path):p.goto(BASE+path,wait_until='networkidle')
        def shot(name):
            p.wait_for_timeout(450);assert not errors,errors
            assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
            if width==430:p.screenshot(path=OUT/(name+'.png'))
        if stale:
            goto('');assert not loc('#close').is_visible()
            goto('#ideas');assert not loc('[data-pick]').count()
            goto('stock.html?code=6223');assert not loc('#book[open]').count()
            assert '本月' in loc('body').inner_text()
            print('next month stale bundle blocked',flush=True);return
        goto('stock.html?code=6223#ideas')
        print('quote',loc('#ticker').text_content(),loc('#price').text_content(),flush=True)
        assert DAY in loc('#ticker').text_content() and loc('#price').text_content()=='3,810'
        loc('#more').click();shot('overview')
        assert DAY in loc('#studyStamp').inner_text()
        loc('#tabs button').nth(1).click()
        for i in range(3):
            loc('[data-choice=cycle]').click();loc('[data-cycle]').nth(i).tap();shot('K'+str(i))
            assert DAY in loc('#studyStamp').inner_text()
            assert DAY in loc('#pricePane').get_attribute('aria-label')
            assert '3810' in loc('#prices').text_content().replace(',','')
            loc('[data-choice=panes]').click()
            assert loc('#studyMenu button:visible').count()==6
            p.keyboard.press('Escape')
        loc('#tabs button').nth(2).tap();shot('financial');assert '2026-11' in loc('#revMonth').inner_text() and '2026-Q3' in loc('#page').inner_text()
        loc('#tabs button').nth(3).tap();shot('chips');assert '12 個交易日' in loc('#page').inner_text()
        loc('#tabs button').nth(4).tap();shot('peers');assert '2026-12' in loc('#page').inner_text()
        goto('');shot('market');assert DAY in loc('#asOf').text_content() and '36,866.52' in loc('#close').inner_text()
        loc('[data-chip=volume]').click();shot('volume');assert DAY in loc('.chipSummary').inner_text()
        loc('#chipDetail form button').click();loc('#chipDetail').wait_for(state='hidden')
        if loc('#deskHandle').is_visible():loc('#deskHandle').click()
        loc('a[href="#ideas"]').first.click();loc('#picks article').first.wait_for();assert loc('#ideaDay').inner_text()==DAY
        shot('ideas')
        assert loc('#navRanks .fundPage:not([inert]) .row').count()==5
        loc('[data-study=stock]').click();loc('#chipBody .studyMonths').wait_for()
        assert DAY in loc('#chipBody').inner_text() and '2026-10' not in loc('#chipBody').inner_text()
        loc('#chipDetail form button').click();loc('#chipDetail').wait_for(state='hidden')
        for key,group in MARKET['groups'].items():
            loc('[data-choice=kind]').click();loc(f'[data-kind={key}]').click()
            if group['items']:
                assert loc('#picks article').get_attribute('data-pick')==group['items'][0]['code']
        loc('[data-choice=kind]').click();loc('[data-kind=mid]').click();target=MARKET['groups']['mid']['items'][0]
        loc('#picks article a').click();loc('#book[open]').wait_for()
        assert DAY in loc('#ticker').text_content() and target['code'] in loc('#ticker').text_content()
        assert abs(float(loc('#price').inner_text().replace(',',''))-target['close'])<.005
        goto('replay/?research=1#market');shot('desk');assert '36,866.52' in loc('#desk').inner_text()
        assert not errors,errors
        print(engine.name,width,DAY,'5 strategies + direct + selection roundtrip + monthly views OK',flush=True)
    finally:browser.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        journey(pw.webkit,430)
        journey(pw.chromium,390)
        journey(pw.webkit,390,True)
