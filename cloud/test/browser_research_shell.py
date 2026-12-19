"""One V2 navigation, time travel only on the atlas, per-device settings."""
from browser_research_periods import BASE, ROOT, serve, sync_playwright

OUT=ROOT/'.scratch/research-desk-v2/shell'

def journey(engine,width,height):
    b=engine.launch(headless=True)
    try:
        p=b.new_page(viewport=dict(width=width,height=height),has_touch=True,is_mobile=width<700)
        p.clock.set_fixed_time('2026-12-17T02:00:00Z');p.set_default_timeout(5500)
        errors=[];p.on('pageerror',lambda e:errors.append(str(e)[:150]))
        def source(route):
            url=route.request.url
            if url.endswith('/api/features'):return route.fulfill(json={'features':{'research_desk_v2':True,'chain_map_v1':True,'watchlist_watch_v1':True}})
            if url.endswith('/api/holdings'):return route.fulfill(json={'items':[]})
            if url.endswith('/api/me'):return route.fulfill(json={'owner':True})
            if url.endswith('/api/settings/data-health'):return route.fulfill(json={'available':True,'items':[{'label':'每日行情','state':'ok','last_ok_at':'2026-12-16T09:30:00Z'}]})
            return serve(route)
        p.route('**/*',source);l=p.locator
        def shot(name):
            p.wait_for_timeout(400);assert not errors,errors
            assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
            p.screenshot(path=OUT/f'{width}-{name}.png')
        def go(section):
            if l('#deskHandle').is_visible():l('#deskHandle').tap()
            l(f'nav a[href="#{section}"]').tap()
            l('nav a[aria-current=page][href="#'+section+'"]').wait_for()
            assert p.evaluate('window.sameShell===document.querySelector("nav")')
        p.goto(BASE+'/v2/',wait_until='networkidle');p.evaluate('window.sameShell=document.querySelector("nav");void 0')
        l('#mapRoute').tap();p.wait_for_timeout(350)
        assert p.url==BASE+'/v2/#atlas',p.url
        l('#cv').wait_for();assert l('nav:visible').count()==1
        assert l('nav[data-desk-nav] a').all_inner_texts()==['產業鏈','機會','市場','持股','設定']
        assert l('#month').inner_text()=='2026-12'
        p.wait_for_timeout(700);shot('atlas')
        view=l('#view').bounding_box();dock=l('#dock').bounding_box()
        assert view['y']+view['height']<=dock['y']+1,(view,dock)
        if width<960:assert dock['y']+dock['height']<=l('nav[data-desk-nav]').bounding_box()['y']
        assert l('#track').get_attribute('aria-valuetext')=='2026-12'
        if width<960:
            l('#deskHandle').wait_for(timeout=6500);shot('atlas-rest')
            dock=l('#dock').bounding_box()
            assert dock['y']+dock['height']<=l('#deskHandle').bounding_box()['y']
        l('#seg [data-m=foreign]').tap();p.wait_for_timeout(320)
        view=l('#view').bounding_box()
        assert view['y']+view['height']<=dock['y']+1,(view,dock)
        l('#seg [data-m=tw]').tap()
        l('#play').tap();p.wait_for_timeout(870);l('#play').tap();paused=l('#month').inner_text()
        assert '2021-01'<paused<'2026-12',paused
        p.wait_for_timeout(600);assert l('#month').inner_text()==paused
        l('#play').tap();p.wait_for_timeout(670);assert l('#month').inner_text()>paused
        track=l('#trackIn').bounding_box();x=track['x'];y=track['y']+10
        p.mouse.move(x+track['width']*.3,y);p.mouse.down();p.mouse.move(x+track['width']*.7,y,steps=5)
        assert '2024-01'<l('#month').inner_text()<'2025-12';p.mouse.up();shot('history')
        l('#currentMonth').tap();assert l('#month').inner_text()=='2026-12'
        l('#prev').tap();l('#play').tap();p.wait_for_timeout(1200)
        assert l('#month').inner_text()=='2026-12' and l('#play').get_attribute('aria-label')=='播放'
        l('#play').tap();p.wait_for_timeout(500);go('ideas');l('#picks article').first.wait_for()
        assert l('#ideaDay').inner_text()=='2026-12-16'
        go('market');l('#close').wait_for();assert '36,866.52' in l('#close').inner_text()
        go('portfolio');l('#positions').filter(has_text='尚未建立持股').wait_for()
        go('atlas');assert l('#month').inner_text()=='2026-12'
        go('settings');l('#settings').wait_for();l('#settings').filter(has_text='每日行情').wait_for()
        assert l('#settings a[href="/admin/"]').is_visible() and l('#settings a[href*="#notify"]').is_visible()
        l('#palettes button').nth(1).tap();l('#motion').check();l('#start').select_option('v2')
        l('#settings input[value="10"]').check()
        for k in ['foreign','kd']:l(f'#settings input[value="{k}"]').check()
        assert l('#settings input[value="trust"]').is_disabled();shot('settings')
        go('atlas');l('#cv').wait_for();shot('coast')
        l('#prev').tap()
        if width<960:l('#searchKey').tap()
        l('#q').fill('6223');l('#results button').first.tap()
        l('#book[open]').wait_for();assert '2026-12-16' in l('#ticker').inner_text()
        l('#more').tap();l('#tabs button').nth(1).tap();l('#toolsButton').tap()
        assert l('[data-ma="10"]').get_attribute('aria-pressed')=='true'
        assert l('#osc .kc-study-pane:visible').count()==3 and not l('#dock').is_visible()
        assert l('html').get_attribute('data-motion')=='reduce';assert not errors,errors
        l('#toolsBox [data-back]').tap();l('#return').tap();l('#play').wait_for()
        assert p.url==BASE+'/v2/#atlas' and l('#month').inner_text()=='2026-12'
        assert not errors,errors
        print(engine.name,width,'unified route, playback, drag, return, settings, chart OK',flush=True)
    finally:b.close()

if __name__=='__main__':
    OUT.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as w:
        for args in [(w.webkit,430,758),(w.chromium,390,744),(w.webkit,320,568),(w.chromium,1440,900)]:journey(*args)
