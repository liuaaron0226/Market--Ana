"""V1 stays independent. V2 opens the original research book with the offline replay object."""
import json
import sys
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
from research_month_fixture import DAY, respond_month

CLOUD = Path(sys.argv[1]).resolve() if len(sys.argv)>1 else Path(__file__).resolve().parents[1]
DIST = CLOUD/'dist'
BASE = 'https://research.test'
STOCK = json.loads((CLOUD/'.stock-pack.json').read_bytes())['results']['2330']


def run(engine, width):
    browser = engine.launch(headless=True)
    try:
        page = browser.new_page(viewport={'width':width,'height':844},has_touch=width<500)
        page.clock.set_fixed_time(DAY+'T15:00:00Z')
        page.set_default_timeout(5000)
        errors, writes = [], []
        page.on('pageerror',lambda err:errors.append(str(err)))

        def respond(route):
            req = route.request
            if not req.url.startswith(BASE+'/'):
                return route.abort()
            if req.method != 'GET':
                writes.append(req.method)
                return route.abort()
            path = urlsplit(req.url).path
            if respond_month(route,path):return
            if path == '/api/features':
                return route.fulfill(json={'features':{'research_desk_v2':True}})
            if path == '/api/research-desk/replay':
                objects=Path(__file__).resolve().parents[2]/'.scratch/research-desk-v2/objects/research-desk/replay'
                return route.fulfill(path=next(objects.glob('*.json')))
            if path == '/api/stocks/2330/analysis':
                return route.fulfill(json=STOCK)
            if path in ('/api/holdings','/api/watchlist'):
                return route.fulfill(json={'items':[dict(code='2330', name=STOCK['name'], shares=10, average_cost=100)]})
            if path.startswith('/api/'):
                return route.fulfill(status=404,json={'error':'unavailable'})
            asset = (DIST/path.lstrip('/')).resolve()
            if asset.is_dir():
                asset /= 'index.html'
            if asset.is_relative_to(DIST) and asset.is_file():
                return route.fulfill(path=asset)
            return route.abort()

        page.route('**/*',respond)
        loc = page.locator
        def view():
            loc('#stockCode').filter(has_text='2330').wait_for()
            loc('#chartHost > *').first.wait_for()
            assert loc('#stockName').inner_text()==STOCK['name']
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
            result = [loc('#'+key).inner_text() for key in ['stockCode','stockName','close','asOf']]
            for key in ('levelsPanel','chipsPanel'):
                button = loc(f'[aria-controls="{key}"]').first
                if button.is_visible() and button.get_attribute('aria-expanded')!='true':
                    button.click()
                result.append(loc('#'+key).text_content())
            return result

        page.goto(BASE+'/stock.html?code=2330',wait_until='networkidle')
        assert view()[0]=='2330'
        page.goto(BASE+'/v2/#portfolio',wait_until='networkidle')
        loc('#positions a').first.click()
        page.wait_for_url('**/v2/stock.html?code=2330#portfolio')
        page.wait_for_load_state('networkidle')
        loc('#book[open] #quickFacts').wait_for(timeout=15000)
        assert loc('#stockCode').count()==0 and '2330' in loc('#ticker').inner_text()
        assert loc('#company').inner_text()==STOCK['name']
        loc('#more').click()
        loc('#tabs button').filter(has_text='技術').click()
        loc('#study').wait_for()
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
        loc('#return').click()
        loc('[data-list=watchlist]').click()
        loc('#positions a[href="/v2/stock.html?code=2330#portfolio"]').first.wait_for()
        assert not errors and not writes,(errors,writes)
        print(engine.name,width,'V1 and original V2 research, holdings, watchlist and return passed')
    finally:
        browser.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        for target in [(pw.chromium,390),(pw.chromium,1440),(pw.webkit,390)]:
            run(*target)
