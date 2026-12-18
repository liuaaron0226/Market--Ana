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
        if part=='advanced':
            if key=='/api/features':
                flags=json.loads(files[key].read_bytes());flags['features']['level_advice']=True
                return route.fulfill(json=flags)
            if key=='/api/holdings/level':
                return route.fulfill(json={'current':{'level':50,'complete':True,'cash_twd':mode.get('cash',12000)},'advice':None})
            if key=='/api/holdings/cash':
                assert req.method=='POST' and req.post_data_json=={'amount_twd':0}
                if mode['fail']:return route.fulfill(status=403,json={})
                mode['cash']=0
                return route.fulfill(json={'amount_twd':0,'version':2})
            if key=='/api/watchlist/groups':
                assert req.method=='POST' and req.post_data_json=={'from':'原組','to':'新組'}
                watch[0]['group']='新組'
                return route.fulfill(json={'from':'原組','to':'新組','changed':1})
            if key=='/api/watch/1101':
                assert req.method in ('POST','DELETE') and req.post_data_json=={}
                mode['watching']=req.method=='POST'
                return route.fulfill(json={'watching':mode['watching']})
            if key=='/api/watch':
                return route.fulfill(json={'available':True,'items':[{'code':'1101'}] if mode.get('watching') else [],'limit':5})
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
        if key == '/api/stocks/1101/analysis':
            quote=dict(close=23.15)
            candles=[dict(date='2026-12-16',open=23,high=23.2,low=22.8,close=23,volume=500),
                     dict(date='2026-12-17',open=23.1,high=23.3,low=23,close=23.15,volume=700)]
            return route.fulfill(json=dict(code='1101',name='測試公司',schema='stock-analysis/v2',bars=candles,quote=quote,
                                           as_of='2026-12-17',qa={'blocking':mode['fail']}))
        if key == '/api/stocks/2330/analysis':
            return route.fulfill(json=dict(code='2330',name='測試公司',schema='stock-analysis/v2',quote={'close':2090},as_of='2026-12-17'))
        if key == '/api/market-news':
            entry=dict(title='測試關稅',tone='down',kind='policy',impact=3,source='測試來源',published_at='2026-12-17T12:30:00+08:00',
                       effect='成本異動',conditions=['觀察下季毛利'],prepare=['核對公司公告'])
            return route.fulfill(json={'available':True,'run':{'trade_date':'2026-12-17'},'groups':{'tw':[entry],
                'us':[dict(title='未分類',published_at=entry['published_at'])]},'mine':{'items':[dict(entry,code='1101',kind='earnings',tone='up')]}})
        if key == '/api/watch':
            return route.fulfill(json={'available':True,'items':[],'limit':5})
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
            p.goto(BASE+'#ideas');l('#navRanks .fundPage:not([inert]) .row').first.tap();l('#holdingFund').wait_for()
            assert l('#holdingFund').input_value()=='00404A' and '/api/research-desk/replay' not in reads
            assert l('.holdingRows .fundPage:not([inert]) a.row').count()==5 and '+600' in l('.holdingRows').inner_text()
            first=l('.holdingRows .fundPage:not([inert]) a.row').first
            assert '調整估計' not in l('.holdingRows').inner_text() and '+50.00%' in first.inner_text()
            assert first.locator('.weightMeter').count() and 'code=1101' in first.get_attribute('href')
            l('.holdingRows').press('ArrowRight');assert l('.holdingRows .fundPage:not([inert]) a.row').count()==4
            back=l('.holdingRows .fundPage:not([inert]) a.row').first
            target=back.get_attribute('href');back.tap();p.wait_for_url('**/stock.html?*');p.go_back()
            l('#holdingFund').wait_for();assert l('#holdingFund').input_value()=='00404A'
            assert l('.holdingRows').get_attribute('data-page')=='1' and back.get_attribute('href')==target
            for kind,label in [('exit','1300'),('new','1200')]:
                l('[data-move='+kind+']').tap();assert label in l('.holdingRows').inner_text()
            assert 'Infinity' not in l('.holdingRows').inner_text() and 'NaN' not in l('.holdingRows').inner_text()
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
            assert not l('#ideas [data-study=changes],#ideas [data-study=funds]').count()
            l('#navRanks .fundPage:not([inert]) .row').first.tap();l('.holdingFoot').get_by_text('月報前十').tap()
            l('#chipBody').get_by_text('新進前十',exact=False).first.wait_for()
            assert '2026-11-30' in l('#chipBody').inner_text() and '2026-10-31' in l('#chipBody').inner_text()
            shot('changes')
            l('#chipBody select').select_option('00985A')
            assert '2026-12-10 至 2026-12-11' in l('#chipBody').inner_text()
            daily=l('#chipBody .archiveRows').first
            assert daily.locator('.fundPage:not([inert]) a.row').count()==5
            assert daily.locator('.fundPage').count()==10
            for _ in range(9):daily.press('ArrowRight')
            assert daily.get_attribute('data-page')=='9' and daily.locator('.fundPage').first.get_attribute('inert') is not None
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
            assert not l('#openMarkets,dialog#quotes,#market select').count()
            l('#panel .priceFigure').wait_for()
            l('[data-span=ts]').tap();l('[data-ts-chart] svg').wait_for();shot('index')
            assert not l('#panel .priceFigure').is_visible() and not l('dialog[open]').count()
            def choose(key):
                l('#marketPicker summary').tap();l(f'#marketSymbol [data-market="{key}"]').tap()
            assert l('#quotes [data-ts-chart]').evaluate('node=>node.scrollWidth<=node.clientWidth+1'), '分時右側被裁切'
            assert not l('#quotes .ts-vlabel').count()
            assert l('#quotes .ts-mark-hi circle').count() and '38,411.45' in l('#quotes .ts-ohlc').inner_text()
            assert l('#quotes').evaluate('''root=>{
              const labels=[...root.querySelectorAll('.ts-pct,.ts-mark text,.ts-chip text')].map(el=>el.getBoundingClientRect());
              return labels.every((a,i)=>labels.slice(i+1).every(b=>a.bottom<=b.top||a.top>=b.bottom||a.right<=b.left||a.left>=b.right));
            }''')
            for key in ['dji','ixic','gspc','sox','n225','ks11','nq_fut']:
                choose(key);l('#quotes [data-ts-chart] svg').wait_for()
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
            mode['fail']=True;choose('dji');l('#quoteNotice').filter(has_text='無法').wait_for();assert not l('#quotes svg').is_visible();mode['fail']=False
            choose('twii');l('#panel .priceFigure').wait_for()
            for span in ('daily','weekly','monthly'):
                l('[data-span='+span+']').tap();l('#quotes canvas').first.wait_for()
            l('[data-lens=flow]').tap();assert not l('#quotes').is_visible()
            l('[data-lens=price]').tap();l('#panel .priceFigure').wait_for()
        if part=='advanced':
            watch.append(dict(code='1101',name='測試公司',group='原組'))
            p.goto(BASE+'#portfolio');l('#advanced>summary').tap()
            cash=l('[name=amount_twd]');assert cash.input_value()=='12000'
            mode['fail']=True;cash.fill('0');cash.press('Enter')
            l('#advancedBody [role=status]').filter(has_text='未確認').wait_for();assert 'cash' not in mode
            mode['fail']=False;cash.press('Enter');l('#advancedBody [role=status]').filter(has_text='未確認').wait_for(state='hidden')
            l('.levelSummary').wait_for();assert mode['cash']==0 and cash.input_value()=='0'
            for expected in [True,False]:
                l('.watchControls input').tap();l('.watchControls h3').filter(has_text='1／5' if expected else '0／5').wait_for()
                assert mode['watching']==expected and l('.watchControls input').is_checked()==expected
            group=l('#advancedBody details').filter(has_text='管理自選分組');group.locator('summary').tap()
            group.locator('input').fill('新組');group.locator('button').tap();l('#advanced:not([open])').wait_for()
            l('[data-list=watchlist]').tap();l('#positions').filter(has_text='新組').wait_for()
            assert watch[0]['group']=='新組' and urlsplit(p.url).path=='/v2/' and not l('#advancedBody input').count()
        if part in ('parity','all'):
            p.goto(BASE+'#market');l('#panel .priceFigure').wait_for();reads.clear()
            for _ in range(3):
                l('nav a[href="#ideas"]').tap();l('#picks article').first.wait_for()
                l('nav a[href="#market"]').tap();l('#panel .priceFigure').wait_for()
            assert reads.count('/api/research-desk/daily')<=1
            l('[data-lens=news]').tap();l('.newsLabels').first.wait_for()
            assert all(value in l('#panel').inner_text() for value in ('利空','政策','影響大'))
            l('.newsEntry summary').first.tap();assert '觀察下季毛利' in l('#panel').inner_text()
            l('[data-region=us]').tap();assert '未分類' in l('#panel').inner_text() and '中性' not in l('#panel').inner_text()
            l('[data-region=mine]').tap();assert '財報營收' in l('#panel').inner_text() and '利多' in l('#panel').inner_text()
            l('nav a[href="#portfolio"]').tap();l('#advanced>summary').tap();l('#advancedBody details').first.wait_for()
            assert not l('[href="/portfolio.html"]').count() and '/api/holdings/level' not in reads
            reads.clear();p.goto(BASE+'stock.html?code=1101#portfolio');l('.singleChart canvas').first.wait_for()
            assert '23.15' in l('#pulse').inner_text() and '/api/research-desk/replay' not in reads
            mode['fail']=True;p.reload();l('#pulse[open]').wait_for()
            assert not l('.singleChart').count() and '23.15' not in l('#pulse').inner_text();mode['fail']=False
        if part in ('stock','all'):
            reads.clear()
            p.add_init_script('''window.atlasDraws=0;
              const proto=CanvasRenderingContext2D.prototype,clear=proto.clearRect;
              proto.clearRect=function(...args){if(this.canvas.id==='cv'&&document.querySelector('#book[open]'))atlasDraws++;return clear.apply(this,args)}''')
            p.goto(BASE+'stock.html?code=2330#portfolio');l('#more').wait_for();prior=len(writes)
            assert '/api/research-desk/replay' not in reads and '2,090' in l('#price').inner_text()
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
