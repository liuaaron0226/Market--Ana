"""Offline V2 journey. No server, external requests, login or database."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
WEB = ROOT / 'web/v2'
OUT = ROOT / '.scratch/research-desk-v2'
BASE = 'https://desk.test/'


def journey(engine, width):
    packed = (ROOT/'cloud/functions/_market-pack.js').read_text(encoding='utf8').split('export default ', 1)[1]
    pack = json.JSONDecoder().raw_decode(packed)[0]
    overview = pack['overview']
    day = overview['analysis']['meta']['cutoff_date']
    rows = [r for r in overview['analysis']['daily'] if r['date'] <= day][-20:]
    picks = [dict(code=str(1100+i), name=f'合成公司{i}', close=100+i, volume=1.2, support=98+i,
                  resistance=108+i, ma5=99+i, grade='qualified' if not i else 'pending',
                  wait=['收復月線'] if i else [], trend=[[r['date'],81+j+i] for j,r in enumerate(rows)]) for i in range(3)]
    groups = {k:{'items':picks} for k in ['swing','short','mid','long']}
    groups['day'] = {'items':[], 'weak':False}
    market = dict(day=day, groups=groups, index_close=rows[-1]['close'], covered=121, universe=121)
    nav = dict(day=day, frequency='daily', fetched_at=day+'T08:00:00Z', count=6, ranks={'3m':[dict(code='00999A',name='合成主動',pct=4.5)]})
    payload = dict(day=day, schema='research-daily/v1', market=market, nav=nav)
    errors = []
    browser = engine.launch(headless=True)
    try:
        p = browser.new_page(viewport={'width':width, 'height':844}, has_touch=width<500)
        p.clock.set_fixed_time(day+'T09:00:00Z')
        p.set_default_timeout(4000)
        p.on('pageerror', lambda e: errors.append(str(e)))
        def respond(route):
            url = route.request.url
            if url == BASE+'api/features':
                return route.fulfill(json={'features':{'research_desk_v2':True}})
            if url == BASE+'api/market/overview':
                return route.fulfill(json=overview)
            if url.startswith(BASE+'api/market/detail?'):
                from urllib.parse import parse_qs, urlsplit
                args=parse_qs(urlsplit(url).query)
                stamp,kind=args['date'][0],args['kind'][0]
                if args['v'][0]!=pack['version']:
                    return route.fulfill(status=409,json={})
                return route.fulfill(json=dict(date=stamp,kind=kind,version=pack['version'],tables=pack['details'][stamp][kind]))
            if url == BASE+'api/research-desk/daily':
                return route.fulfill(json=payload)
            if url.startswith(BASE+'v2/') and url.split('/')[-1] in ('','style.css','stock.css','app.js','version.js','positions.js','quotes.js','quotes.css','funds.js','funds.css'):
                return route.fulfill(path=WEB/(url.split('/')[-1] or 'index.html'))
            route.abort()
        p.route('**/*', respond)
        p.goto(BASE+'v2/', wait_until='networkidle')
        p.locator('#close').wait_for()
        p.locator('nav a[href="#ideas"]').click()
        loc = p.locator
        loc('#ideas').filter(has_text='合成公司0').wait_for()
        assert '合成公司1' not in loc('#ideas').inner_text()
        active=loc('#navRanks .fundPage:not([inert])')
        assert '合成主動' in active.inner_text()
        assert '1～6 個月' in loc('#picks').inner_text() and '產業鏈行情' not in loc('#picks').inner_text()
        assert '支撐' in loc('#picks .priceFigure').inner_text() and '五日線' in loc('#picks .priceFigure').inner_text()
        assert '量比' in loc('#picks .priceFigure').inner_text() and '收盤' in loc('#picks .priceFigure').inner_text()
        p.wait_for_timeout(650)
        loc('#ideas').screenshot(path=OUT/f'daily-{engine.name}-{width}.png', animations='disabled')
        assert not loc('#ideas [aria-label="下一檔"],#ideas [aria-label="上一檔"]').count()
        card = loc('#ideas article')
        card.press('ArrowRight')
        assert '合成公司1' in loc('#ideas').inner_text() and '待確認' in loc('#ideas').inner_text()
        assert '合成公司0' not in loc('#ideas').inner_text()
        card.scroll_into_view_if_needed()
        box=card.bounding_box()
        p.mouse.move(box['x']+box['width']*.8,box['y']+105)
        p.mouse.down()
        p.mouse.move(box['x']+box['width']*.2,box['y']+108,steps=6)
        p.mouse.up()
        assert '合成公司2' in loc('#ideas').inner_text() and '100.00' in loc('#ideas article').inner_text()
        choice=loc('[data-choice=kind]');choice.scroll_into_view_if_needed();mid=choice.bounding_box()
        p.mouse.move(mid['x']+20,mid['y']+18);p.mouse.down()
        p.mouse.move(mid['x']+100,mid['y']+18,steps=5)
        assert loc('[data-kind=short]').get_attribute('aria-pressed')=='true'
        assert '順勢波段' in loc('#ideas').inner_text()
        p.mouse.up()
        loc('[data-choice=kind]').click();loc('[data-kind=day]').click()
        assert '非弱市' in loc('#ideas').inner_text()
        for key in ['short','long','swing','mid']:
            loc('[data-choice=kind]').click();loc(f'[data-kind={key}]').click()
            assert loc('#ideas [data-pick="1100"]').count()==1
        loc('[data-choice=period]').click();loc('[data-period=ytd]').click()
        assert '不排名' in active.inner_text() and '合成主動' not in active.inner_text()
        assert not active.locator('.row').count() and loc('#navRanks [aria-pressed=true]').get_attribute('data-period')=='ytd'
        loc('[data-choice=period]').click();loc('[data-period="3m"]').click();assert '合成主動' in active.inner_text()
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
        if os.getenv('RESEARCH_MARKET_CHECK'):
            actual = json.loads(Path(os.environ['RESEARCH_MARKET_CHECK']).read_bytes())
            assert actual['day']==day and actual['index_close']==rows[-1]['close']
            payload.update(market=actual, nav=None)
            p.reload(wait_until='networkidle')
            loc('#navRanks').filter(has_text='尚未就緒').wait_for()
            for key,group in actual['groups'].items():
                loc('[data-choice=kind]').click();loc(f'[data-kind={key}]').click()
                for i,item in enumerate(group['items']):
                    if i:
                        loc('#ideas article').press('ArrowRight')
                    assert loc('#ideas article').get_attribute('data-pick')==item['code']
                    assert item['name'] in loc('#ideas article').inner_text()
                    assert len(loc('#ideas article svg').all())==1
        payload['day']='2000-01-01'
        p.reload(wait_until='networkidle')
        loc('#ideas').filter(has_text='尚無同日').wait_for()
        assert '合成公司' not in loc('#ideas').inner_text()
        if loc('#deskHandle').is_visible():loc('#deskHandle').click()
        loc('nav a[href="#market"]').click()
        loc('#close').wait_for()
        assert loc('#market .links').count()==0
        for kind, keys in [('foreign',['foreign_buy','foreign_sell']), ('trust',['trust_buy','trust_sell']),
                           ('volume',['turnover_top']), ('margin',['margin_up','margin_down']),
                           ('short',['short_up','short_down']), ('futures',['foreign_sell'])]:
            loc(f'#signals [data-chip={kind}]').click()
            for j,key in enumerate(keys):
                if len(keys)>1:
                    loc(f'#chipDetail [data-side="{j}"]').click()
                expected=overview['current'][key][:5]
                rows=loc('#chipDetail tbody tr')
                assert rows.count()==len(expected),(key,rows.count())
                assert all(r['code'] in rows.nth(i).inner_text() for i,r in enumerate(expected))
                assert '60 日數值' not in loc('#chipDetail').inner_text()
                if len(overview['current'][key])>5:
                    loc('#chipDetail .rankDeck').press('ArrowRight')
                    assert overview['current'][key][5]['code'] in rows.first.inner_text()
                    loc('#chipDetail .rankDeck').press('ArrowLeft')
                assert loc('#chipDetail').evaluate('d=>d.scrollWidth<=d.clientWidth+1')
            if kind=='foreign':
                p.wait_for_timeout(650)
                p.screenshot(path=OUT/f'viewport-chips-{engine.name}-{width}.png')
                def check_bounds():
                    gaps = loc('#chipDetail').evaluate('''d=>{
                        const r=d.getBoundingClientRect();
                        return [r.left,innerWidth-r.right,innerHeight-r.bottom,document.documentElement.scrollWidth-innerWidth];
                    }''')
                    assert abs(gaps[0]-gaps[1])<1 and gaps[3]<=1,(width,gaps)
                    if width<=480:
                        assert all(abs(v)<1 for v in gaps[:3]),(width,gaps)
                check_bounds()
                if width<=480:
                    p.set_viewport_size({'width':width,'height':650})
                    p.wait_for_timeout(100)
                    check_bounds()
                    loc('#chipDetail').evaluate('d=>d.scrollTop=d.scrollHeight')
                    assert loc('#chipDetail form button').bounding_box()['y'] >= 0
                    assert loc('#chipDetail tbody tr').last.bounding_box()['y'] < 650
                    loc('#chipDetail').evaluate('d=>d.scrollTop=0')
                    p.set_viewport_size({'width':width,'height':844})
                stamp=sorted(pack['details'])[-2]
                bars=loc('.chipBars button')
                end=bars.last.bounding_box();target=loc(f'#chipDetail [data-day="{stamp}"]').bounding_box()
                p.evaluate('window.oldTable=document.querySelector("#chipDetail tbody")')
                p.mouse.move(end['x']+4,end['y']+10);p.mouse.down()
                p.mouse.move(target['x']+4,target['y']+10,steps=5)
                assert loc('.chipSummary small').inner_text()==stamp
                old=pack['details'][stamp][kind]['foreign_sell'][0]
                loc('#chipDetail tbody tr').first.filter(has_text='張').wait_for()
                assert old['code'] in loc('#chipDetail tbody tr').first.inner_text()
                assert p.evaluate('window.oldTable===document.querySelector("#chipDetail tbody")')
                p.mouse.up()
            loc('#chipDetail form button').click()
        assert not errors, errors
        print(engine.name,width,'passed')
    finally:
        browser.close()


def rollover(engine):
    day='2027-01-04'
    nav=dict(frequency='monthly',day='2026-12-31',fetched_at='2026-12-31T16:00:00Z',count=1,
             ranks={'3m':[dict(code='00999A',name='跨年測試基金',pct=1.2)]})
    def respond(route):
        url=route.request.url
        if url==BASE+'api/features':
            return route.fulfill(json={'features':{'research_desk_v2':True}})
        if url==BASE+'api/market/overview':
            return route.fulfill(json={'analysis':{'meta':{'cutoff_date':day},'daily':[{'date':day,'close':100}]}})
        if url==BASE+'api/research-desk/daily':
            return route.fulfill(json={'schema':'research-daily/v1','day':day,'nav':nav})
        if url.startswith(BASE+'v2/') and url.split('/')[-1] in ('','style.css','stock.css','app.js','version.js','positions.js','quotes.js','quotes.css','funds.js','funds.css'):
            return route.fulfill(path=WEB/(url.split('/')[-1] or 'index.html'))
        route.abort()
    b=engine.launch(headless=True)
    try:
        p=b.new_page(viewport={'width':390,'height':758},is_mobile=True,has_touch=True)
        p.set_default_timeout(4300);p.clock.set_fixed_time(day+'T09:00:00Z');p.route('**/*',respond)
        p.goto(BASE+'v2/#ideas',wait_until='networkidle')
        ranks=p.locator('#navRanks')
        assert '跨年測試基金' in ranks.inner_text() and '2026-12-31' in ranks.inner_text(),ranks.inner_text()
        for period,stamp in [('2026-12-31','2026-12-31T15:59:59Z'),('2026-11-30','2026-12-14T15:38:33Z'),
                             ('2026-11-30','2027-01-02T10:00:00+08:00'),('2026-12-31','2027-01-04T16:00:00Z')]:
            nav.update(day=period,fetched_at=stamp)
            p.reload(wait_until='networkidle')
            assert '尚未就緒' in ranks.inner_text() and '跨年測試基金' not in ranks.inner_text()
        print(engine.name,'Taipei NAV rollover OK')
    finally:b.close()


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        for engine in [pw.webkit,pw.chromium]:rollover(engine)
        for target in [(pw.webkit,430),(pw.chromium,390),(pw.chromium,768),(pw.chromium,1440),(pw.webkit,390)]:
            journey(*target)
