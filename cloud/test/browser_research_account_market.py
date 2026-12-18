"""Run on the isolated 12/17 publication fixture. No request reaches a real account."""
import json
import sys
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
LAB = ROOT/'.scratch/research-desk-v2'
FIXTURE = LAB/'owner-1218/mobile-check'
OUT = LAB/'round2'
BASE = 'https://v2.test/v2/'


def run(engine, width, part):
    source = Path(sys.argv[4]).resolve() if len(sys.argv)>4 else ROOT/'web'
    files = {'/api/features': FIXTURE/'features.json', '/api/research-desk/daily': FIXTURE/'daily.json',
             '/api/market/overview': FIXTURE/'overview.json', '/api/research-desk/replay': next((LAB/'objects/research-desk/replay').glob('*.json'))}
    watch = []
    held = [dict(code='2330', name='測試股票', shares=100, average_cost=100, note='原有備註', price_as_of='2026-12-17', latest_price=120, cost_basis=10000, market_value=12000, unrealized_pnl=2000, return_pct=20)]
    errors, writes, reads = [], [], []
    mode = {'fail': False}
    bars = json.loads(files['/api/market/overview'].read_text('utf8'))['analysis']['daily'][-90:]
    minute = '2026-12-17T09:01:00+08:00'

    def serve(route):
        req = route.request
        url = urlsplit(req.url)
        if url.netloc != 'v2.test':
            errors.append('external request')
            return route.abort()
        key = url.path
        if req.method == 'GET':
            reads.append(key)
        else:
            if req.headers.get('origin')!='https://v2.test':
                errors.append('missing account origin')
                return route.fulfill(status=403,json={})
            writes.append(key)
        if key == '/api/research-desk/holdings' and part=='etf':
            entry=dict(code='1101',name='測試公司',before=1200,shares=1800,prior=3,weight=2,delta=600,adjusted=None,kind='up')
            records=[dict(entry,code=str(1101+i)) for i in range(7)]
            records.extend([dict(entry,code='1200',before=0,prior=0,delta=1800,kind='new'),dict(entry,code='1300',shares=0,weight=0,delta=-1200,kind='exit')])
            funds=[dict(code='00404A',name='測試基金',day='2026-12-17',previous='2026-12-16',source='report',items=records),
                   dict(code='00985A',name='延後揭露',day='2026-12-16',previous='2026-12-15',source='report',items=[dict(entry,before=1800,delta=0,kind='same')]),
                   dict(code='00980A',name='缺件基金',day=None,items=[])]
            return route.fulfill(json={'asOf':'2026-12-17','cutoff':'2026-12-17','current':1,'universe':3,'count':2,'funds':funds})
        if key in files:
            return route.fulfill(path=files[key])
        if key == '/api/stocks/search':
            return route.fulfill(json={'items':[{'code':'2330','name':'測試股票','security_type':'股票'}]})
        if key.startswith(('/api/holdings','/api/watchlist')):
            items = watch if 'watchlist' in key else held
            if req.method == 'GET':
                return route.fulfill(json={'items':items})
            if mode['fail']:
                return route.fulfill(status=409,json={'message':'未儲存'})
            if req.method == 'DELETE':
                items.clear()
                return route.fulfill(json={'deleted':True})
            data = req.post_data_json
            if items:
                items[0].update(data)
            else:
                items.append(dict(name='測試股票', **data))
            return route.fulfill(json=items[0])
        if key == '/api/live':
            points=[{'timestamp':minute,'price':37487.85},{'timestamp':minute.replace('09:01','13:21'),'price':38411.45},
                    {'timestamp':minute.replace('09:01','13:30'),'price':38267.23}]
            return route.fulfill(json={'data':{'previous_close':36866.52},'data_time':points[-1]['timestamp'],'series':points})
        if key.endswith('/timeshare'):
            return route.fulfill(json={'code':key.split('/')[3],'minutes':[{'t':minute,'close':100,'volume':100},{'t':minute.replace('09:01','09:02'),'close':99.5,'volume':900}], 'quote':{'previous_close':99,'data_date':minute[:10]}})
        if key.startswith('/api/indices/'):
            if mode['fail']:
                return route.fulfill(json={'available':False})
            symbol = key.split('/')[3]
            if key.endswith('/intraday'):
                return route.fulfill(json={'key':symbol,'available':True,'previous_close':100,'interval':300,'date':'2026-12-17','points':[[1797517800,101],[1797518100,102]]})
            candles=[*bars[:-1],dict(bars[-1],provisional=symbol=='ixic')]
            return route.fulfill(json={'key':symbol,'available':True,'candles':candles})
        if key.startswith('/api/'):
            return route.fulfill(status=404,json={})
        if key == '/v2/stock.html' and source==ROOT/'web':
            html = (source/'v2/replay/index.html').read_text('utf8').replace('href="style.css"','href="/v2/replay/style.css"').replace('src="app.js"','src="/v2/replay/app.js"')
            return route.fulfill(content_type='text/html',body=html)
        path = (source/key.lstrip('/')).resolve()
        if path.is_dir():
            path /= 'index.html'
        if path.is_relative_to(source) and path.is_file():
            return route.fulfill(path=path)
        return route.fulfill(status=404,json={})

    browser = engine.launch(headless=True)
    try:
        p = browser.new_page(viewport={'width':width,'height':758 if width>330 else 568},has_touch=True,is_mobile=width<700)
        p.clock.set_fixed_time('2026-12-18T02:00:00Z')
        p.set_default_timeout(4800)
        p.on('pageerror',lambda e: errors.append(str(e)[:120]))
        p.route('**/*',serve)
        l = p.locator
        def shot(label):
            p.wait_for_timeout(350)
            assert not errors, errors
            assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
            OUT.mkdir(exist_ok=True)
            p.screenshot(path=OUT/f'{engine.name}-{width}-{label}.png')
        if part=='etf':
            p.goto(BASE+'#ideas');l('#navRanks .fundBoard .row').first.tap();l('#holdingFund').wait_for()
            assert l('#holdingFund').input_value()=='00404A' and '/api/research-desk/replay' not in reads
            assert l('.holdingRows .row:visible').count()==5 and '+600' in l('.holdingRows').inner_text()
            assert '調整估計' not in l('.holdingRows').inner_text()
            l('.holdingRows').press('ArrowRight');assert l('.holdingRows .row:visible').count()==4
            for kind,label in [('exit','1300'),('new','1200')]:
                l('[data-move='+kind+']').tap();assert label in l('.holdingRows').inner_text()
            shot('fund-changes')
            l('#holdingFund').select_option('00985A');assert '尚未更新' in l('#chipBody').inner_text() and '股數沒有變化' in l('#chipBody').inner_text()
            top=l('#chipDetail').bounding_box()['y'];l('[data-move=new]').tap();p.wait_for_timeout(280)
            assert l('#chipDetail').is_visible() and abs(l('#chipDetail').bounding_box()['y']-top)<1
            l('#holdingFund').select_option('00980A');assert '尚缺' in l('#chipBody').inner_text() and not l('.holdingRows').count()
        if part in ('feedback','all'):
            p.goto(BASE+'#settings');l('#motion').wait_for()
            assert l('#sound').count() and not l('#sound').is_checked(), '缺少預設靜音的音效偏好'
            audio=p.evaluate('typeof AudioContext==="function"')
            if audio:
                p.evaluate('''() => {window.taps=0;const prototype=OscillatorNode.prototype;const old=prototype.start;
                    prototype.start=function(...args){window.taps++;return old.apply(this,args)};}''')
                l('#sound').tap();p.wait_for_function('taps>0');l('#sound').tap();n=p.evaluate('taps')
            else:
                assert l('#sound').is_disabled() and '不支援' in l('#soundStatus').inner_text()
                print(engine.name,'no Web Audio; fallback only')
            l('#palettes button').nth(1).tap();p.wait_for_timeout(300)
            if audio:assert p.evaluate('taps')==n
            l('#palettes button').first.tap();p.reload();l('#motion').wait_for();assert not l('#sound').is_checked()
        if part in ('ideas','all'):
            p.goto(BASE+'#ideas');l('[data-kind=day]').tap()
            assert '收盤' in l('#ideaDay').locator('..').inner_text() and '下一交易日' in l('.pickTerm').inner_text(), '當沖時點不清楚'
            l('[data-study=changes]').tap();l('#chipBody').get_by_text('新進前十',exact=False).first.wait_for()
            assert '2026-11-30' in l('#chipBody').inner_text() and '2026-10-31' in l('#chipBody').inner_text()
            shot('changes')
            l('#chipBody select').select_option('00985A')
            assert '2026-12-10 至 2026-12-11' in l('#chipBody').inner_text()
            daily=l('#chipBody .flowPages').first
            assert daily.locator('.row:visible').count()==5
            assert l('#chipBody .rankPosition').first.locator('button').count()==10
            for _ in range(9):daily.press('ArrowRight')
            assert daily.locator('.row').last.is_visible() and not daily.locator('.row').first.is_visible()
            l('#chipDetail form button').tap();l('#chipDetail').wait_for(state='hidden')
        if part in ('account','all'):
            p.goto(BASE+'#portfolio');l('#positions .row').first.wait_for()
            assert '2,000' in l('#positions').inner_text(), '庫存未列未實現損益'
            l('[data-edit-position]').first.tap();l('[name=shares]').fill('105');l('#positionForm button[type=submit]').tap()
            l('#positions').get_by_text('105 股',exact=False).first.wait_for()
            assert held[0]['note']=='原有備註' and held[0]['shares']==105
            assert '原有備註' not in p.evaluate('JSON.stringify(localStorage)')
            l('#newPosition').tap();l('#positionQuery').fill('2330');l('#positionResults button').first.wait_for()
            assert l('#positionResults button').first.is_disabled();l('#closeEditor').tap()
            l('[data-list=watchlist]').tap();l('#newPosition').tap();l('#positionQuery').fill('2330');l('#positionResults button').first.tap()
            l('[name=group]').fill('研究');l('#positionForm button[type=submit]').tap();l('#positions').get_by_text('研究',exact=False).first.wait_for()
            assert watch[0]['group']=='研究'
            shot('watch')
            l('[data-edit-position]').tap();mode['fail']=True;l('[name=group]').fill('未存');l('#positionForm button[type=submit]').tap()
            l('#positionError').filter(has_text='未儲存').wait_for();assert watch[0]['group']=='研究'
            mode['fail']=False;p.on('dialog',lambda d:d.accept());l('#removePosition').tap();l('#positions').filter(has_text='尚未加入').wait_for();assert not watch
        if part in ('market','all'):
            reads.clear();p.goto(BASE);l('#close').wait_for();l('nav a[href="#ideas"]').tap();l('#picks article').wait_for();l('nav a[href="#market"]').tap();l('#market:not([hidden])').wait_for()
            assert reads.count('/api/market/overview')==1, ('重複整包讀取',reads.count('/api/market/overview'))
            l('#openMarkets').tap();l('[data-ts-chart] svg').wait_for();shot('index')
            assert not l('#quotes .ts-vlabel').count()
            assert l('#quotes .ts-mark-hi circle').count() and '38,411.45' in l('#quotes .ts-ohlc').inner_text()
            assert l('#quotes').evaluate('''root=>{
              const labels=[...root.querySelectorAll('.ts-pct,.ts-mark text,.ts-chip text')].map(el=>el.getBoundingClientRect());
              return labels.every((a,i)=>labels.slice(i+1).every(b=>a.bottom<=b.top||a.top>=b.bottom||a.right<=b.left||a.left>=b.right));
            }''')
            for key in ['dji','ixic','gspc','sox','n225','ks11','nq_fut']:
                l('#marketSymbol').select_option(key);l('#quotes [data-ts-chart] svg').wait_for()
                assert '/api/indices/'+key+'/intraday' in reads
                if key=='nq_fut':
                    assert not l('[data-span=daily]').is_visible();break
                for span in ('daily','weekly','monthly','ts'):
                    l('[data-span='+span+']').tap();l('#quotes '+('svg' if span=='ts' else 'canvas')).first.wait_for()
                    if span!='ts':
                        label=l('#quoteNotice').inner_text()
                        if key=='ixic':assert '盤中' in label and '收盤' not in label, (span,label)
                        else:assert '收盤' in label
                    if span=='daily' and key=='ixic':shot('nasdaq')
            mode['fail']=True;l('#marketSymbol').select_option('dji');l('#quoteNotice').filter(has_text='無法').wait_for();assert not l('#quotes svg').is_visible();mode['fail']=False
        if part in ('stock','all'):
            p.add_init_script('''window.atlasDraws=0;
              const proto=CanvasRenderingContext2D.prototype,clear=proto.clearRect;
              proto.clearRect=function(...args){if(this.canvas.id==='cv'&&document.querySelector('#book[open]'))atlasDraws++;return clear.apply(this,args)}''')
            p.goto(BASE+'stock.html?code=2330#portfolio');l('#more').wait_for();prior=len(writes)
            l('#follow').tap();l('#follow').filter(has_text='已自選').wait_for();assert watch and len(writes)==prior+1
            l('#more').tap();l('#tabs button').nth(1).tap();l('#pricePane canvas').first.wait_for();shot('chart')
            assert p.evaluate('atlasDraws')==0,'個股快覽後仍在重繪版圖'
            assert l('.kc-study-head').first.bounding_box()['x']-l('.kc-study-pane').first.bounding_box()['x']>=8
            l('#stockMinutes').tap();l('#quotes [data-ts-chart] svg').wait_for();shot('minutes');l('#quotes [data-dismiss]').tap();l('#pricePane canvas').first.wait_for()
        if part in ('other','all'):
            p.goto(BASE+'stock.html?code=0050#portfolio');l('#pulse[open]').wait_for()
            l('#pulseBody [data-minutes]').tap();l('#quotes [data-ts-chart] svg').wait_for()
            assert '/api/stocks/0050/timeshare' in reads
        assert not errors,errors
        print(engine.name,width,part,'OK')
    finally:
        browser.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        run(getattr(pw,sys.argv[1]),int(sys.argv[2]),sys.argv[3])
