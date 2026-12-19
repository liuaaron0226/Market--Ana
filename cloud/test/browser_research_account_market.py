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
        if key=='/api/market/overview' and part=='automatic':
            pack=json.loads(files[key].read_bytes())
            if mode.get('today'):
                pack['version']='today'
                pack['analysis']['meta']['cutoff_date']='2026-12-18'
                pack['analysis']['daily'].append(dict(date='2026-12-18',open=38000,high=39000,low=37000,close=38888,amount=123456,volume=6000000))
            return route.fulfill(json=pack)
        if key=='/api/market/overview' and part=='studies':
            pack=json.loads(files[key].read_bytes())
            for row in pack['analysis']['daily']:
                row['volume']=1000000
            pack['analysis']['daily'][-1]['volume']=2500000
            return route.fulfill(json=pack)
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
        if key == '/api/stocks/2330/live' and part in ('prices','closing'):
            stamp=mode.get('stamp','2026-12-18T10:00:00+08:00')
            return route.fulfill(json=dict(ok=True,live=True,market_open=True,code=mode.get('code','2330'),
                quote=dict(price=mode.get('price',135),data_date=stamp[:10],data_time=stamp)))
        if key == '/api/stocks/2330/analysis':
            return route.fulfill(json=dict(code='2330',name='測試公司',schema='stock-analysis/v2',quote={'close':2090},as_of='2026-12-17'))
        if key == '/api/market-news' and part=='dates':
            dates=['2026-12-%02d'%d for d in range(1,19) if d!=17]+['2026-11-30','2026-12-19']
            day='2026-12-18' if mode['fail'] or not url.query else url.query.split('=')[-1]
            entry=dict(title=mode.get('headline','當日報導')+' '+day,kind='policy',tone='down',impact=3,published_at=day+'T08:00:00+08:00')
            return route.fulfill(json={'available':True,'dates':dates,'run':{'trade_date':day},'groups':{'tw':[entry],'us':[entry]}})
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
        if part in ('prices','closing','dates','automatic','dock'):p.clock.install(time='2026-12-18T02:00:00Z')
        else:p.clock.set_fixed_time('2026-12-18T02:00:00Z')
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
        def select(key,value):
            trigger=l(f'[data-choice="{key}"]:visible')
            trigger.tap()
            button=l(f'.deskOptions:visible [data-{key}="{value}"]')
            button.wait_for()
            assert button.evaluate('b=>b.offsetHeight>=44 && parseFloat(getComputedStyle(b).fontSize)>=16')
            button.tap();button.wait_for(state='hidden')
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
                select('move',kind);assert label in l('.holdingRows').inner_text()
            assert 'Infinity' not in l('.holdingRows').inner_text() and 'NaN' not in l('.holdingRows').inner_text()
            shot('fund-changes')
            l('#holdingFund').select_option('00985A');assert '尚未更新' in l('#chipBody').inner_text() and '股數沒有變化' in l('#chipBody').inner_text()
            top=l('#chipDetail').bounding_box()['y'];select('move','new');p.wait_for_timeout(280)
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
            p.goto(BASE+'#ideas');select('kind','day')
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
        if part=='dock':
            p.goto(BASE+'#market',wait_until='networkidle')
            nav=l('nav[data-desk-nav]');mini=p.get_by_role('button',name='展開主導覽',exact=False)
            assert nav.locator('a:visible').count()==5
            select('span','weekly');select('study','institutions');shot('bar-full')
            start=p.evaluate('scrollY');box=nav.bounding_box();before=len(reads)
            p.clock.fast_forward(5000);shot('bar-idle')
            if width>=960:
                assert nav.is_visible() and nav.bounding_box()==box and not mini.is_visible()
            else:
                assert mini.is_visible() and not nav.is_visible(),'閒置後仍佔滿整排'
                assert '市場' in mini.get_attribute('aria-label') and 44<=mini.bounding_box()['height']<box['height']
                if width==320:
                    assert mini.evaluate("b=>parseFloat(getComputedStyle(b,'::before').height)<=20"),'矮螢幕仍遮住副圖柱'
                else:assert '市場' in mini.inner_text()
                assert mini.bounding_box()['width']<box['width']*.5 and p.evaluate('scrollY')==start
                mini.tap();nav.wait_for();p.wait_for_timeout(300)
                assert len(reads)==before and p.url.endswith('#market') and '週 K' in l('[data-choice=span]').inner_text()
                p.evaluate('window.scrollBy(0,120)');mini.wait_for();shot('bar-scrolled')
                p.evaluate('window.scrollBy(0,-45)');nav.wait_for();p.wait_for_timeout(300)
                p.evaluate('window.scrollBy(0,90)');mini.wait_for();mini.press('Enter')
                assert nav.locator('a[aria-current]:focus').count()==1
                p.clock.fast_forward(5000);assert nav.is_visible()
                nav.locator('[href="#ideas"]').tap();l('#picks article').first.wait_for();assert p.url.endswith('#ideas')
                p.clock.fast_forward(5000);p.wait_for_timeout(250)
                assert mini.is_visible(),nav.evaluate("n=>[n.className,n.matches(':focus-within'),n.matches(':has(:focus-visible)'),scrollY]")
                assert '機會' in mini.get_attribute('aria-label')
                mini.tap();nav.wait_for();p.wait_for_timeout(300)
                first=nav.locator('[href="#ideas"]').bounding_box();last=nav.locator('[href="#portfolio"]').bounding_box()
                y=first['y']+18;p.mouse.move(first['x']+20,y);p.mouse.down();p.mouse.move(last['x']+20,y,steps=6)
                p.clock.fast_forward(5500);assert nav.is_visible() and l('#portfolio').is_visible()
                p.mouse.up();p.wait_for_url('**/#portfolio');assert not writes
        if part=='compact':
            p.goto(BASE+'#market',wait_until='networkidle');l('#panel .priceFigure').wait_for()
            assert l('.marketMain [data-choice]:visible').count()==2,'市場仍然攤開整排按鈕'
            select('span','weekly');select('study','institutions');shot('compact-week')
            assert '+104.4 億元' in l('.kc-study-readout:visible').inner_text()
            assert l('.marketMain [data-choice]:visible').count()==3
            assert not l('[data-span]:visible,[data-lens]:visible,#quotes [data-study]:visible').count()
            trigger=l('[data-choice=span]');trigger.tap();shot('compact-open')
            assert l('.deskOptions:visible button:visible').count()==5
            p.keyboard.press('Escape');assert not l('.deskOptions:visible').count()
            trigger.press('ArrowRight');l('[data-choice=span]').filter(has_text='月 K').wait_for()
            assert '三大法人' in l('[data-choice=study]').inner_text()
            select('span','ts');l('[data-ts-chart] svg').wait_for();assert not l('[data-choice=study]').is_visible()
            select('lens','news');l('.newsFeed').wait_for();shot('compact-news')
            assert not l('[data-choice=span]:visible,[data-choice=study]:visible').count()
            select('region','us');assert '未分類' in l('.newsFeed').inner_text()
            select('lens','flow');select('screen','trust_net_rank');assert l('[data-choice=screen]').inner_text()=='投信'
            select('lens','price');l('.priceFigure').wait_for()
        if part=='automatic':
            p.goto(BASE+'#market',wait_until='networkidle');select('span','weekly')
            select('study','trust');mode['today']=True
            p.clock.fast_forward(310000);p.wait_for_timeout(700)
            assert '38,888' in l('#quoteNotice').inner_text(),'新的收盤包未自動接上'
            assert l('[data-span=weekly][aria-pressed=true]').count() and l('[data-study=trust][aria-pressed=true]').count()
            assert '資料不足' in l('.kc-study-readout:visible').inner_text(),'週末缺一日法人不應顯示部分合計'
            select('study','volume');assert '資料不足' in l('.kc-study-readout:visible').inner_text()
        if part in ('studies','oldpack'):
            p.goto(BASE+'#market',wait_until='networkidle');l('#panel .priceFigure').wait_for()
            text=l('#quotes .kc-study-readout:visible')
            for span,volume,net in [('daily','2,500',['+129.5','−96.2','+168.8','+56.9']),
                                    ('weekly','5,500',['+104.4','+63.6','−56.8','+97.6']),
                                    ('monthly','14,500',['−1,152.7','−1,269.1','+195.7','−79.2'])]:
                select('span',span);l('#indexCandles canvas').first.wait_for()
                assert l('[data-choice=study]').is_visible(),'大盤無成交量副圖選項'
                select('study','volume')
                assert ('資料不足' if part=='oldpack' else volume+' 張') in text.inner_text(),text.inner_text()
                if span=='daily':shot('volume')
                for key,number in zip(['institutions','foreign','trust','dealer'],net):
                    select('study',key)
                    assert number+' 億元' in text.inner_text(),(span,key,text.inner_text())
                    assert l('#quotes .kc-study-pane:visible canvas').count()==1
                    if key=='institutions':shot(span)
            select('span','ts');l('[data-ts-chart] svg').wait_for()
            assert not l('#quotes .kc-study-pane:visible').count()
            l('#marketPicker summary').tap();l('[data-market=ixic]').tap();select('span','daily')
            l('#indexCandles canvas').first.wait_for();assert not l('#quotes [data-study]:visible').count()
        if part=='dates':
            p.goto(BASE+'#market',wait_until='networkidle');select('lens','news');l('.newsDates').wait_for()
            select('region','us');shot('dates')
            assert not l('header .brand,#refresh,[data-reload]').count(), '頂部品牌或手動更新仍在'
            def pick(label):l('.newsDates').get_by_role('button',name=label,exact=True).tap()
            pick('上一個消息日');l('.newsFeed').filter(has_text='2026-12-16').wait_for()
            assert l('[data-region=us]').get_attribute('aria-pressed')=='true'
            height=l('.newsDates').bounding_box()['height'];assert height<=64
            pick('選擇消息日期');shot('calendar')
            assert l('.newsDates').bounding_box()['height']==height
            assert not l('.newsDates [data-day="2026-12-17"],.newsDates [data-day="2026-11-30"],.newsDates [data-day="2026-12-19"]').count()
            l('.newsDates [data-day="2026-12-01"]').tap();l('.newsFeed').filter(has_text='2026-12-01').wait_for()
            mode['headline']='午間消息';p.clock.fast_forward(310000);p.wait_for_timeout(200)
            assert '2026-12-01' in l('.newsFeed').inner_text()
            mode['fail']=True;pick('下一個消息日');l('.newsDates').filter(has_text='未更新').wait_for()
            assert '2026-12-01' in l('.newsFeed').inner_text();mode['fail']=False
            pick('最新');l('.newsFeed').filter(has_text='2026-12-18').wait_for();shot('latest')
            mode['headline']='午後消息';p.clock.fast_forward(310000);l('.newsFeed').filter(has_text='午後消息').wait_for()
            assert l('[data-region=us]').get_attribute('aria-pressed')=='true'
        if part=='closing':
            held.append(dict(held[0],code='FUNDTEST',kind='fund',name='測試基金',price_session='fund',total_cost_twd=10000))
            p.goto(BASE+'#portfolio',wait_until='networkidle')
            assert '盤中' in l('.positionEntry').first.inner_text() and '總市值' not in l('.positionTotals').inner_text()
            assert [s for s in reads if s.endswith('/live')]==['/api/stocks/2330/live']
            p.evaluate("Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'))")
            p.clock.fast_forward(60000);p.wait_for_timeout(100);assert reads.count('/api/stocks/2330/live')==1
            mode.update(stamp='2026-12-18T10:01:00+08:00',price=136)
            p.evaluate("delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))")
            l('.positionEntry').first.filter(has_text='136.00').wait_for()
            held[0].update(price_session='close',price_as_of='2026-12-18',latest_price=137,market_value=13700,unrealized_pnl=3700,return_pct=37)
            p.clock.fast_forward(4*3600000);l('.positionEntry').first.filter(has_text='137.00').wait_for()
            assert '盤中' not in l('#positions').inner_text() and not writes
        if part=='prices':
            p.goto(BASE+'#portfolio',wait_until='networkidle');shot('portfolio')
            row=l('.positionEntry').first
            assert '135.00' in row.inner_text() and '盤中' in row.inner_text(), '盤中仍顯示昨日收盤'
            assert '35.00%' in row.inner_text() and '13,500.00' in l('.positionTotals').inner_text()
            l('[data-edit-position]').tap();l('[name=shares]').fill('105')
            mode.update(price=132,stamp='2026-12-18T10:00:15+08:00');p.clock.fast_forward(16000)
            l('.positionTotals').filter(has_text='13,200.00').wait_for()
            assert l('[name=shares]').input_value()=='105' and '3,200.00' in row.inner_text()
            l('#closeEditor').tap()
            for code,stamp in [('1101','2026-12-18T10:00:31+08:00'),('2330','2026-12-17T10:00:31+08:00'),('2330','2026-12-18T09:00:00+08:00')]:
                mode.update(price=999,code=code,stamp=stamp);p.clock.fast_forward(16000);p.wait_for_timeout(160)
                assert '999.00' not in row.inner_text() and '盤中' not in row.inner_text()
                assert '總市值' not in l('.positionTotals').inner_text()
            l('[data-list=watchlist]').tap();count=len(reads);p.clock.fast_forward(60000);p.wait_for_timeout(120)
            assert not any(path.endswith('/live') for path in reads[count:]) and not writes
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
            select('span','ts');l('[data-ts-chart] svg').wait_for();shot('index')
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
                    select('span',span);l('#quotes '+('svg' if span=='ts' else 'canvas')).first.wait_for()
                    if span!='ts':
                        label=l('#quoteNotice').inner_text()
                        if key=='ixic':assert '盤中' in label and '收盤' not in label, (span,label)
                        else:assert '收盤' in label
                    if span=='daily' and key=='ixic':shot('nasdaq')
            mode['fail']=True;choose('dji');l('#quoteNotice').filter(has_text='無法').wait_for();assert not l('#quotes svg').is_visible();mode['fail']=False
            choose('twii');l('#panel .priceFigure').wait_for()
            for span in ('daily','weekly','monthly'):
                select('span',span);l('#quotes canvas').first.wait_for()
            select('lens','flow');assert not l('#quotes').is_visible()
            select('lens','price');l('#panel .priceFigure').wait_for()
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
            select('lens','news');l('.newsLabels').first.wait_for()
            assert all(value in l('#panel').inner_text() for value in ('利空','政策','影響大'))
            l('.newsEntry summary').first.tap();assert '觀察下季毛利' in l('#panel').inner_text()
            select('region','us');assert '未分類' in l('#panel').inner_text() and '中性' not in l('#panel').inner_text()
            select('region','mine');assert '財報營收' in l('#panel').inner_text() and '利多' in l('#panel').inner_text()
            if l('#deskHandle').is_visible():l('#deskHandle').tap()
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
            l('#more').tap();l('.pbChart').first.wait_for();shot('stock-overview')
            select('pb-cycle','週');select('pb-cycle','月');select('pb-cycle','日')
            l('#tabs button').nth(1).tap();l('#pricePane canvas').first.wait_for();shot('chart')
            assert not l('#studyMenu button:visible,[data-cycle]:visible,#stockMinutes:visible').count()
            select('cycle','週');select('cycle','月');select('cycle','日')
            for key in ('foreign','trust'):
                l('[data-choice=panes]').tap();l(f'#studyMenu [data-study={key}]').tap()
            assert l('#osc .kc-study-pane:visible').count()==3
            l('[data-choice=panes]').tap();assert l('#studyMenu [data-study=macd]').is_disabled();p.keyboard.press('Escape')
            p.wait_for_timeout(120)
            assert l('#book[open]').count() and not l('#studyMenu:visible').count(),'Escape 只應關閉副圖選單'
            l('#osc .kc-study-pane:visible .dropPane').last.tap();assert l('#osc .kc-study-pane:visible').count()==2
            assert p.evaluate('atlasDraws')==0,'個股快覽後仍在重繪版圖'
            for pane in l('#osc .kc-study-pane:visible').all():
                assert pane.locator('.kc-study-head').bounding_box()['x']-pane.bounding_box()['x']>=8
            l('[data-choice=cycle]').tap();l('[data-tech-minutes]').tap();l('#quotes [data-ts-chart] svg').wait_for();shot('minutes');l('#quotes [data-dismiss]').tap();l('#pricePane canvas').first.wait_for()
        if part in ('other','all'):
            p.goto(BASE+'stock.html?code=0050#portfolio');l('#pulse[open]').wait_for()
            if l('#pulseBody [data-choice=unit]').count():l('#pulseBody [data-choice=unit]').tap()
            l('#pulseBody [data-minutes]').tap();l('#quotes [data-ts-chart] svg').wait_for()
            assert '/api/stocks/0050/timeshare' in reads
        assert not errors,errors
        print(engine.name,width,part,'OK')
    finally:
        browser.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        run(getattr(pw,sys.argv[1]),int(sys.argv[2]),sys.argv[3])
