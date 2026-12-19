"""Run after cloud/build.mjs. Loopback only, isolated accounts, no real quote requests."""
import json
import os
import socket
import subprocess
from contextlib import contextmanager
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / '.scratch' / 'research-desk-v2'
SEED = """
INSERT INTO users(email,nickname,status,applied_at) VALUES ('viewer@example.test','Test','approved','2026-10-01');
INSERT INTO user_watchlist(email,code,name,market,horizon,in_universe,created_at,updated_at)
VALUES ('owner@example.com','2330','觀察測試','上市','none',0,'2026-10-01','2026-10-01'),
       ('viewer@example.test','6223','另一個帳戶','上市','none',0,'2026-10-01','2026-10-01');
INSERT INTO user_holdings(email,code,name,market,shares,average_cost,note,in_universe,source,last_price,price_as_of,price_source,created_at,updated_at)
VALUES ('owner@example.com','2330','持股測試','上市',1000,35,'',0,'manual',39.5,'2026-10-30','測試','2026-10-01','2026-10-01');
"""


@contextmanager
def server(on=True, replay=None):
    OUT.mkdir(parents=True, exist_ok=True)
    seed = OUT / 'test-seed.sql'
    packed = (ROOT / 'cloud/functions/_market-pack.js').read_text(encoding='utf8').split('export default ',1)[1]
    cutoff = json.JSONDecoder().raw_decode(packed)[0]['overview']['analysis']['meta']['cutoff_date']
    brief_day = cutoff if replay else '2020-01-02'
    payload = json.dumps({'schema':'market-brief/v1','trade_date':brief_day,'one_line':'合成盤勢判讀',
                          'cats':[{'key':'tech','say':'合成技術判讀','data_date':brief_day},
                                  {'key':'chips','say':'不可混入未來','data_date':'2099-12-31'}]})
    seed.write_text(SEED + f"INSERT INTO market_brief_runs(trade_date,slot,generated_at,source,payload) VALUES ('{brief_day}','close','{brief_day}T06:00:00Z','template','{payload}');",encoding='utf8')
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    env = {k:v for k,v in os.environ.items() if k.upper() in ('PATH','SYSTEMROOT','TEMP','TMP','WINDIR')}
    env.update(JOURNEY_SEED_SQL=str(seed), MARKET_ANA_RESEARCH_V2='owner' if on else 'off', MARKET_ANA_MARKET_BRIEF='owner',MARKET_ANA_MARKET_NEWS='owner')
    if replay:
        env['JOURNEY_RESEARCH_REPLAY'] = str(replay)
    proc = subprocess.Popen(['node','--no-warnings','cloud/test/journey-server.mjs',str(port),'relaxed'], cwd=ROOT, env=env, stdout=subprocess.PIPE)
    try:
        assert b'journey server' in proc.stdout.readline(), 'test server did not start'
        yield f'http://127.0.0.1:{port}'
    finally:
        if proc.poll() is None:
            proc.terminate()
        proc.wait(timeout=8)


def journey(browser, base, width, replay=False):
    phone = width < 960
    ctx = browser.new_context(viewport={'width':width,'height':860}, is_mobile=phone, has_touch=phone)
    ctx.add_cookies([{'name':'test_as','value':'owner@example.com','url':base}])
    p = ctx.new_page()
    packed = (ROOT/'cloud/functions/_screens-pack.js').read_text(encoding='utf8').split('export default ',1)[1]
    screen_day = json.JSONDecoder().raw_decode(packed)[0]['data_date']
    p.clock.set_fixed_time(screen_day+'T10:00:00Z')
    p.set_default_timeout(5500)
    loc = p.locator
    errors = []
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') else r.abort())
    def hit(sel):
        if sel.startswith('nav a') and loc('#deskHandle').is_visible():loc('#deskHandle').click()
        for key in ('lens','screen'):
            if sel.startswith('[data-'+key+'='):loc('[data-choice='+key+']').click()
        loc(sel).first.click()
        p.wait_for_timeout(250)
    def shot(name):
        assert not errors,errors
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),name
        p.screenshot(path=str(OUT / f'{name}-{width}.png'))
    try:
        assert p.goto(base+'/v2',wait_until='networkidle',timeout=25000).status == 200
        assert loc('#close').inner_text().strip(), 'missing shared closing price'
        assert loc('#signals .row').count() == 6
        assert loc('#panel svg').count() == 1
        assert loc('#panel [data-average]').count()==2
        shot('market')
        hit('[data-lens=flow]');loc('[data-choice=screen]').filter(has_text='外資').wait_for()
        loc('#screenRows a').first.wait_for()
        hit('[data-screen=trust_net_rank]');loc('#screenRows a').first.wait_for()
        shot('flows')
        hit('[data-screen=rotation_etf_constituent]');assert 'ETF' in loc('#panel').inner_text()
        hit('[data-lens=price]')
        hit('#signals button');loc('#chipDetail[open] tbody tr').first.wait_for()
        shot('expanded');hit('#chipDetail form button')
        hit('[data-lens=brief]')
        if replay:
            loc('#panel summary').first.wait_for();hit('#panel summary')
            assert '合成技術判讀' in loc('#panel').inner_text()
            assert '不可混入未來' not in loc('#panel').text_content()
        else:
            loc('#panel').filter(has_text='尚無同一交易日').wait_for()
            assert '合成盤勢判讀' not in loc('#panel').text_content()
        hit('[data-lens=news]'); assert loc('#panel').inner_text().strip()
        hit('nav a[href="#portfolio"]');loc('#positions .row').first.wait_for()
        assert '持股測試' in loc('#positions').inner_text()
        assert '1,000 股' in loc('#positions').inner_text()
        shot('holdings')
        hit('[data-list=watchlist]');loc('#positions .row').first.wait_for()
        assert '觀察測試' in loc('#positions').inner_text() and '另一個帳戶' not in loc('#positions').inner_text()
        assert '尚未查價' in loc('#positions').inner_text()
        hit('#positions [data-quote]')
        loc('#positions [data-quote]').filter(has_text='尚未查價').wait_for(state='hidden')
        assert '缺報價' in loc('#positions').inner_text() or '收盤' in loc('#positions').inner_text()
        assert not p.evaluate('JSON.stringify(localStorage).includes("2330")')
        hit('nav a[href="#settings"]');loc('#start').select_option('v2');hit('#classicLink')
        loc('#settingsOpen').wait_for();assert 'classic=1' in p.url
        hit('#settingsOpen');loc('a[href="/v2/"]').first.wait_for()
        p.goto(base+'/',wait_until='domcontentloaded',timeout=20000);p.wait_for_url('**/v2/',timeout=20000)
        loc('#close').wait_for();hit('nav a[href="#settings"]');loc('#start').select_option('last');hit('#classicLink')
        p.wait_for_function("localStorage.getItem('market-last-version')==='v1'")
        p.goto(base+'/',wait_until='networkidle',timeout=20000);assert p.url == base+'/'
        assert not errors,errors
        if replay:
            # The original V1 build predates daily research. Only the two newer market inputs are fixtures;
            # identity, the private replay download, account isolation and the version gate use the server.
            from research_month_fixture import DAILY, DAY, OVERVIEW
            p.clock.set_fixed_time(DAY+'T10:00:00Z')
            p.route(base+'/api/research-desk/daily',lambda route:route.fulfill(json=DAILY))
            p.route(base+'/api/market/overview',lambda route:route.fulfill(json=OVERVIEW))
            p.goto(base+'/v2/replay/?research=1#ideas',wait_until='domcontentloaded',timeout=26000)
            loc('.selection:visible').first.wait_for(timeout=15000)
            assert p.evaluate("localStorage.getItem('market-last-version')==='v2'")
            assert loc('.selection:visible').get_attribute('data-candidate')=='3044'
            hit('[data-horizon=swing]')
            assert loc('.selection:visible').count()==1 and loc('.selection').count()>=3
            candidates=DAILY['market']['groups']['swing']['items']
            assert loc('.selection:visible').get_attribute('data-candidate')==candidates[0]['code']
            shot('ideas');loc('.ideaDeck .briefPages').press('ArrowRight');p.wait_for_timeout(450)
            second=loc('.selection:visible').get_attribute('data-candidate');assert second==candidates[1]['code']
            hit('.selection:visible [data-view]');hit('#tabs button:nth-child(2)')
            assert loc('#pricePane canvas').first.is_visible();shot('chart');hit('#return')
            assert loc('.selection:visible').get_attribute('data-candidate')==second
            hit('[data-route=watch]');hit('#importAccount');loc('[data-record="2330"]').wait_for()
            assert not loc('[data-record="6223"]').count()
            hit('[data-route=market]');loc('.marketVerdict').wait_for();shot('history')
            assert DAY[:7] in loc('#dateKey').inner_text() and '36,866.52' in loc('#desk').inner_text()
            hit('[data-route=atlas]');assert loc('#cv').is_visible();shot('map')
            hit('#replayBar a');loc('#close').wait_for();assert not p.evaluate('JSON.stringify(localStorage).includes("2330")')
        else:
            p.goto(base+'/v2/replay/?research=1',wait_until='domcontentloaded',timeout=20000)
            loc('#loadMessage').filter(has_text='本月研究資料尚未齊備').wait_for()
            assert not loc('#cv').is_visible()
        assert not errors,errors
        print(width,'V1/V2 switch, market, portfolio, watchlist and replay passed',flush=True)
    finally:
        ctx.close()


if __name__ == '__main__':
    archive = OUT / 'objects'
    with sync_playwright() as pw:
        with server(on=False) as base:
            browser=pw.chromium.launch()
            try:
                ctx=browser.new_context()
                ctx.add_cookies([{'name':'test_as','value':'owner@example.com','url':base},{'name':'market-entry','value':'v2','url':base}])
                page=ctx.new_page();page.set_default_timeout(7500)
                page.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') else r.abort())
                assert page.goto(base+'/',wait_until='networkidle',timeout=20000).status==200
                page.locator('#settingsOpen').click();page.wait_for_timeout(500)
                assert page.url==base+'/' and not page.locator('a[href="/v2/"]').count()
                assert page.goto(base+'/v2/').status==404
                print('V1 rollback and old preferences passed',flush=True)
            finally:browser.close()
        with server() as base:
            browser = pw.chromium.launch()
            try:journey(browser,base,390)
            finally:browser.close()
        if archive.is_dir():
            with server(replay=archive) as base:
                for engine,width in [(pw.chromium,390),(pw.webkit,390),(pw.chromium,1440)]:
                    browser=engine.launch()
                    try:journey(browser,base,width,replay=True)
                    finally:browser.close()
        else:print('No local archive: tested missing-data behavior only.')
