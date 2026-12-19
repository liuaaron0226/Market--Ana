"""Offline V2 mobile follow-up, using the same builds and fixtures as periods."""
from browser_research_periods import ROOT, BASE, serve, sync_playwright

OUT=ROOT/'.scratch/research-desk-v2/finish21'


def tools(p):
    loc=p.locator
    p.goto(BASE+'/v2/stock.html?code=6223',wait_until='networkidle')
    loc('#more').click();loc('#tabs button').nth(1).click()
    for key in ['foreign','trust']:
        loc('[data-study='+key+']').click()
    loc('#toolsButton').click();p.wait_for_timeout(400)
    p.screenshot(path=OUT/f'tools-{p.viewport_size["width"]}.png')
    blocked=loc('#toolRail').evaluate('''rail=>{
      const r=rail.getBoundingClientRect(), hidden=new Set();
      for(let y=r.top+5;y<r.bottom-5;y+=3){
        const el=document.elementFromPoint(r.left+r.width/2,y);
        if(!rail.contains(el))hidden.add(el?.id||el?.textContent.slice(0,12));
      }
      return [...hidden];
    }''')
    assert not blocked,('工具選單被遮住',blocked)
    loc('[data-ma="240"]').tap()
    assert loc('[data-ma="240"]').get_attribute('aria-pressed')=='true'
    loc('#toolsBox [data-back]').tap();loc('#osc .kc-study-pane:visible .dropPane').last.tap()
    assert loc('#osc .kc-study-pane:visible').count()==2


def news(p):
    def source(route):
        kind=route.request.url.rsplit('/',1)[-1]
        data={'available':True,'code':'6223'}
        if kind=='analysis':
            data.update(as_of='2026-12-16',facts={'industry':'測試產業','data_date':'2026-12-16'})
        elif kind=='headlines':
            data['sources']=[dict(ok=False,label='測試來源',last_attempt_at='2026-12-17T00:10:00Z')]
            data['items']=[dict(title=f'新聞{i}',publisher='測試社',summary='新聞摘要',link='https://example.org/a' if i==0 else 'javascript:alert(1)',published_at=f'2026-12-16T1{6-i}:20:00Z') for i in range(6)]
            data['items']+=[dict(title='別檔',code='0000',published_at='2026-12-16T11:12:00Z'),dict(title='上月',published_at='2026-11-12T02:00:00Z')]
        else:
            data['items']=[dict(subject='董事會決議',date='2026-12-14',time='14:30:16',body='公告全文',clause='第14款',fact_date='2026-12-13'),dict(subject='尚未發布',date='2026-12-17',time='20:00:00')]
        route.fulfill(json=data)
    p.route('**/api/stocks/6223/*',source)
    loc=p.locator
    p.goto(BASE+'/v2/stock.html?code=6223',wait_until='networkidle')
    loc('#more').click();loc('#tabs button').last.click()
    pane=loc('#stockEvents');pane.filter(has_text='董事會決議').wait_for()
    assert '測試產業' in pane.inner_text() and '公告全文' not in pane.inner_text()
    pane.locator('summary').first.tap()
    assert all(s in pane.inner_text() for s in ['14:30','第14款','事實發生日 2026-12-13','公告全文','新聞摘要','12-17 00:20','測試社','測試來源 今日無資料'])
    assert not any(s in pane.inner_text() for s in ['上月','別檔','尚未發布','新聞5'])
    assert pane.locator('a[href="https://example.org/a"][rel~="noreferrer"]').count()==1
    assert not pane.locator('a[href^="javascript:"]').count()
    p.screenshot(path=OUT/f'news-{p.viewport_size["width"]}.png')
    pane.locator('button').filter(has_text='更多').tap();assert '新聞5' in pane.inner_text()


def palettes(p):
    loc=p.locator
    p.goto(BASE+'/v2/',wait_until='networkidle');loc('nav a[href="#settings"]').tap()
    buttons=loc('#palettes button[aria-pressed]')
    assert buttons.count()>=4,'缺少配色選擇'
    backgrounds=set();fills=set()
    for i in range(buttons.count()):
        buttons.nth(i).tap()
        assert buttons.nth(i).get_attribute('aria-pressed')=='true'
        p.screenshot()
        bg=loc('body').evaluate('e=>getComputedStyle(e).backgroundColor');backgrounds.add(bg)
        assert bg!='rgba(0, 0, 0, 0)'
        fills.add(loc('nav').evaluate("e=>getComputedStyle(e).getPropertyValue('--active')"))
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
    assert len(backgrounds)==len(fills)==buttons.count()
    p.screenshot(path=OUT/f'palette-{p.viewport_size["width"]}.png')
    for path in ['','replay/','stock.html?code=6223']:
        p.goto(BASE+'/v2/'+path,wait_until='networkidle')
        p.screenshot()
        assert loc('body').evaluate('e=>getComputedStyle(e).backgroundColor')==bg,path
        assert loc('html').get_attribute('data-layout')=='soft'
    assert loc('#book[open]').count()==1


def atlas(p):
    loc=p.locator
    p.goto(BASE+'/v2/',wait_until='networkidle')
    if loc('#deskHandle').is_visible():loc('#deskHandle').click()
    loc('#mapRoute').click();loc('#cv').wait_for();p.wait_for_timeout(1100)
    assert '2026-12-16' in loc('#top').inner_text()
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
    p.screenshot(path=OUT/f'atlas-{p.viewport_size["width"]}.png')
    for key in ['foreign','trust','us','tw']:
        choice=loc('#seg [data-m='+key+']');choice.tap()
        assert choice.get_attribute('aria-selected')=='true'
        if key=='us':assert '缺' in loc('#top').inner_text()
        if key=='foreign':assert '外資' in loc('#basis').inner_text()
    p.wait_for_timeout(600)
    loc('#cv').tap(position={'x':80,'y':40});p.wait_for_timeout(600)
    p.screenshot(path=OUT/f'layer-{p.viewport_size["width"]}.png')
    if p.viewport_size['width']==430:
        loc('#cv').tap(position={'x':180,'y':100});p.wait_for_timeout(600)
        assert '散熱' in loc('.detail').inner_text() and loc('.detail').is_visible()


def run(engine,width,height,test):
    b=engine.launch(headless=True)
    try:
        p=b.new_page(viewport=dict(width=width,height=height),has_touch=True,is_mobile=width<700)
        p.route('**/*',serve);p.set_default_timeout(4000)
        p.clock.set_fixed_time('2026-12-17T02:00:00Z')
        errors=[];p.on('pageerror',lambda e:errors.append(str(e)[:160]))
        test(p)
        assert not errors,errors
        print(engine.name,width,test.__name__,'OK',flush=True)
    finally:b.close()


if __name__=='__main__':
    OUT.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as w:
        for engine,width,height in [(w.webkit,430,758),(w.chromium,390,744),(w.webkit,320,568),(w.chromium,1440,900)]:
            for test in [atlas,tools,news,palettes]:run(engine,width,height,test)
