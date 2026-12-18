"""國內主動股票 ETF 實持：資料日期與觀察時間分開，不由淨值或申贖清單推算。"""
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
import hashlib
import json
import math
import re

from research_nav import TAIPEI, normalized, require, rows

CATALOG = 'https://openapi.twse.com.tw/v1/opendata/t187ap47_L'
CATEGORY = '國內成分證券主動式交易所交易基金(股票)'
PREFIX = 'research-desk/holdings/v1'
REPORT = 'https://raw.githubusercontent.com/SheenArtem/TWActiveETFCrawler/main/docs/data_{}.json'
SUPPLEMENT = 'https://raw.githubusercontent.com/wangdriver1-lgtm/Crawler_ETF/main/etf/all_stocks_{}.json'
# 只接受來源自行標示的基準日。相同代號改走備援頁時不能接續相減。
SUPPORT = {
    '00404A': ('official', 'issuer', 'https://www.abfunds.com.tw/zh-tw/etfs/pcf.TW00000404A5.html'),
    '00413A': ('backup', 'source', 'https://www.etfinfo.tw/etf/00413A/holdings'),
    '00419A': ('official', 'issuer', 'https://www.schroders.com/zh-tw/tw/individual/fund-centre/etf/?language=zh-tw&location=tw&channel=etf&clientId=schdr&clientVersion=v1&externalId=SCHDR_F00002KHVY&r=%2Ffund%2FSCHDR_F00002KHVY%2F'),
}
BAD_ROW = (KeyError, ValueError, TypeError, InvalidOperation, OverflowError, AttributeError)


def _stock(stocks, code, name, shares, weight, *, lots=False):
    require(re.fullmatch('[0-9]{4}', code) and code not in stocks, '重複或非股票代號')
    require(isinstance(name, str) and 0 < len(name.strip()) <= 80 and not any(c in name for c in '<>'), '股票名稱異常')
    qty = Decimal(str(shares).replace(',', '')) * (1000 if lots else 1)
    require(qty.is_finite() and 0 < qty <= 10**12 and qty == int(qty), '持股非正整股')
    pct = float(str(weight).strip().removesuffix('%'))
    require(math.isfinite(pct) and 0 <= pct <= 100, '持股權重異常')
    stocks[code] = (name.strip(), int(qty), round(pct, 6))


def _snapshot(day, report_date, source, stocks):
    require(date.fromisoformat(day).isoformat() == day and day <= report_date, '實持日期異常')
    # 低於覆蓋下限的表不能用「沒出現」判斷退出；不是用權重篩選股票。
    require(10 <= len(stocks) <= 500 and 75 <= sum(row[2] for row in stocks.values()) <= 102, '無法核對完整股票表')
    return dict(day=day, source=source, stocks=stocks, units=None, report=report_date)


def read_report(doc, report_date, names):
    require(doc['date'] == report_date and doc['report_schema_version'] == 2, '彙整日期或版本不符')
    result, seen = {}, set()
    for fund in doc['etf_holdings']:
        code = fund['etf_code']
        if code not in names:
            continue
        if code in seen:
            result.pop(code, None)
            continue
        seen.add(code)
        try:
            require(normalized(fund['etf_name']) == normalized(names[code]), '基金名稱不符')
            stocks = {}
            for h in fund['holdings']:
                require(h['market'] == 'TW', '持股市場不符')
                _stock(stocks, h['stock_code'], h['stock_name'], h['lots'], h['weight'], lots=True)
            result[code] = _snapshot(fund['data_date'], report_date, 'report', stocks)
        except BAD_ROW:
            continue
    return result


def read_supplement(doc, report_date, names):
    require(doc['date'] == report_date.replace('-', ''), '補充檔日期不符')
    result = {}
    for code, (kind, basis, url) in SUPPORT.items():
        if code not in names:
            continue
        try:
            fund = doc['etfs'][code]
            require(fund['source_url'] == url and fund['status'] == 'fresh' and
                    (fund['source_kind'], fund['date_basis']) == (kind, basis) and
                    normalized(fund['name']) == normalized(names[code]), '持股來源或代號不符')
            stocks = {}
            for h in fund['stocks']:
                require(h['ETF股票代號'] == code and (h['_source_kind'], h['_date_basis']) == (kind, basis), '持股混入其他來源')
                if code == '00404A' and h.get('股數') is None and re.fullmatch(
                        r'(?:未提供代碼：(?:台指選擇權|臺股期貨).+|TWSE \d\d/\d\d/\d\d [CP]\d+ Index)', h['股票代號']):
                    continue
                require(h.get('數量單位', '股') == '股', '非股數')
                _stock(stocks, h['股票代號'], h['股票名稱'], h['股數'], h['持股比例'])
            day = datetime.strptime(fund['date'], '%Y%m%d').date().isoformat()
            result[code] = _snapshot(day, report_date, 'supplement', stocks)
        except BAD_ROW:
            continue
    return result


def compare(before, after, sessions):
    if not before or not after or not before['stocks'] or not after['stocks'] or before['source'] != after['source']:
        return None
    if (before['day'], after['day']) not in zip(sessions, sessions[1:]):
        return None
    old, current = before['stocks'], after['stocks']
    if min(len(old), len(current)) < max(len(old), len(current)) * .7:
        return None
    ratio = after['units'] / before['units'] if before.get('units') and after.get('units') else None
    items = []
    for code in sorted(old.keys() | current.keys()):
        name = (current.get(code) or old[code])[0]
        _, first, prior = old.get(code, (name, 0, 0))
        _, last, weight = current.get(code, (name, 0, 0))
        delta = last-first
        kind = 'new' if not first else 'exit' if not last else 'up' if delta > 0 else 'down' if delta < 0 else 'same'
        items.append(dict(code=code, name=name, before=first, shares=last, delta=delta, prior=prior, weight=weight,
                          adjusted=round(last-first*ratio, 2) if ratio else None, kind=kind))
    items.sort(key=lambda h: (-abs(h['delta']), -h['weight'], h['code']))
    return dict(day=after['day'], previous=before['day'], source=after['source'], items=items)


FUBON = 'https://websys.fsit.com.tw/FubonETF/Trade/Assets.aspx?stkId=00405A&ddate={}&lan=TW'
SCHEMA = 'etf-positions/v1'


def calendar_url(day):
    return 'https://www.twse.com.tw/indicesReport/MI_5MINS_HIST?response=json&date='+day[:7].replace('-', '')+'01'


def read_fubon(body, day):
    text = body.decode('utf-8-sig')
    require('00405A 主動富邦台灣龍耀' in text and re.findall(r'資料日期：\s*([\d/]+)', text) == [day.replace('-', '/')], '富邦基金或日期不符')
    units = re.search(r'基金在外流通單位數\(單位\)</p>\s*<p>\s*([\d,]+)\s*</p>', text)
    start = text.index('股票代碼')
    table = text[start:text.index('</table>', start)]
    stocks, total, amount = {}, None, 0
    for cells in rows(table):
        if not cells:
            continue
        code, name, qty, value, weight = cells
        if code == '股票合計':
            require(total is None and amount == int(value.replace(',', '')), '持股市值合計不符')
            total = float(weight)
            continue
        require(total is None, '合計後仍有持股')
        _stock(stocks, code, name, qty, weight)
        amount += int(value.replace(',', ''))
    require(total is not None and abs(total-sum(v[2] for v in stocks.values())) <= len(stocks)*.0001, '持股權重合計不符')
    snap = _snapshot(day, day, 'fubon', stocks)
    if units:
        snap['units'] = int(units.group(1).replace(',', ''))
        require(snap['units'] > 0, '在外流通單位錯誤')
    return {'00405A':snap}


def _encode(obj):
    return json.dumps(obj, ensure_ascii=False, allow_nan=False, sort_keys=True, separators=(',', ':')).encode()


def _sha(body):
    return hashlib.sha256(body).hexdigest()


def _save(store, key, body):
    store.put(key, body)
    require(store.get(key) == body, '持股封存讀回不符')


def _read_release(store, day):
    raw = store.get(f'{PREFIX}/{day}.json')
    if raw is None:
        return None
    pointer = json.loads(raw)
    digest = pointer.get('sha256', '')
    require(pointer.get('asOf')==day and re.fullmatch('[a-f0-9]{64}',digest), '持股索引不符')
    data = store.get(f'{PREFIX}/versions/{digest}.json')
    require(data and _sha(data)==digest, '持股版本指紋不符')
    doc = json.loads(data)
    require(doc.get('schema') == SCHEMA and doc.get('asOf') == day and isinstance(doc.get('funds'), list)
            and doc.get('digest') == _sha(_encode(doc.get('funds'))), '持股版本校驗失敗')
    return doc


def collect(day, fetch, clock, store=None):
    """store=None 只乾跑。任何原件或版本讀回不符都要在更新日期入口前停止。"""
    import gzip
    from daily_ingest import _month_rows

    cutoff = date.fromisoformat(day)
    observed = clock()
    require(observed.tzinfo and cutoff.isoformat() == day and cutoff <= observed.astimezone(TAIPEI).date(), '資料日異常')
    receipts, bodies = {}, {}

    def read(url):
        body = fetch(url)
        require(0 < len(body) <= 4*1024*1024, '原件長度異常')
        digest = _sha(body)
        receipts[url] = {'url':url, 'sha256':digest, 'received':clock().isoformat()}
        bodies[digest] = body
        return body

    def month(d):
        return sorted(_month_rows(json.loads(read(calendar_url(d))), d[:7], '收盤指數'))

    sessions = [s for s in month(day) if s <= day]
    require(sessions and sessions[-1] == day, '非已公布交易日')
    if len(sessions) < 5:
        sessions = month((cutoff.replace(day=1)-timedelta(days=1)).isoformat()) + sessions
    sessions = sessions[-5:]
    registry = [f for f in json.loads(read(CATALOG)) if f['基金類型'] == CATEGORY]
    names = {f['基金代號']:f['基金簡稱'] for f in registry}
    require(names and len(names)==len(registry) and all(re.fullmatch('[0-9]{5}A', c) and isinstance(n,str) and 0<len(n)<=50 for c,n in names.items()), '主動名錄異常')
    dates = {f['出表日期'] for f in registry}
    require(len(dates)==1, '名錄日期不同')
    stamp = dates.pop()
    catalog_day = date(int(stamp[:-4])+1911, int(stamp[-4:-2]), int(stamp[-2:]))
    require(cutoff-timedelta(days=8) <= catalog_day <= observed.astimezone(TAIPEI).date(), '名錄過期或未來')
    history = {code:{} for code in names}
    failures = 0

    def add(url, parse, report_day):
        nonlocal failures
        try:
            raw = read(url)
            found = parse(raw,report_day) if parse is read_fubon else parse(json.loads(raw),report_day,names)
        except (OSError, *BAD_ROW):
            failures += 1
            return
        for code, snap in found.items():
            if snap['day'] not in sessions:
                continue
            snap['receipt'] = receipts[url]
            history[code].setdefault(snap['source'], {})[snap['day']] = snap

    for s in sessions[-4:]:
        add(REPORT.format(s), read_report, s)
    if set(names).intersection(SUPPORT):
        for d in [cutoff-timedelta(days=i) for i in range(6,-1,-1)]+[cutoff+timedelta(days=1)]:
            if sessions[0] <= d.isoformat() and d <= observed.astimezone(TAIPEI).date():
                add(SUPPLEMENT.format(d.strftime('%Y%m%d')), read_supplement, d.isoformat())
    if '00405A' in names:
        for s in sessions[-3:]:
            add(FUBON.format(s.replace('-', '/')),read_fubon,s)

    old = None
    if store is not None:
        old = _read_release(store,day)
        if old is None:
            for s in reversed(sessions[:-1]):
                old = _read_release(store,s)
                if old:
                    break
    prior = {f['code']:f for f in old['funds']} if old else {}
    funds = []
    for code, name in sorted(names.items()):
        previous = prior.get(code)
        best = previous if previous and previous['name']==name and previous.get('day') in sessions[1:] else None
        for source in ['fubon','report','supplement']:
            series = history[code].get(source,{})
            for first, last in reversed(list(zip(sessions,sessions[1:]))):
                if best and best['day'] > last:
                    break
                result = compare(series.get(first),series.get(last),sessions)
                if result and (not best or best['day'] < last or (best['source'] == source or source=='fubon')):
                    best = dict(code=code, name=name, **result, evidence=[series[d]['receipt'] for d in (first,last)])
                    break
        funds.append(best or dict(code=code,name=name,items=[],day=None))
    count = sum(bool(f['day']) for f in funds)
    require(count, '沒有可驗證的雙日持股')
    digest = _sha(_encode(funds))
    def identity(f):
        return {**f,'evidence':[e['sha256'] for e in f.get('evidence',[])]}
    unchanged = bool(old and old['asOf']==day and [identity(f) for f in old['funds']]==[identity(f) for f in funds])
    report = dict(schema=SCHEMA,asOf=day,observedAt=clock().isoformat(),catalogDay=catalog_day.isoformat(),
                  count=count, current=sum(f['day']==day for f in funds), universe=len(names),funds=funds,
                  digest=digest,sourceFailures=failures,calendar=[r for url,r in receipts.items() if url.startswith('https://www.twse.com.tw/')],
                  catalog=receipts[CATALOG])
    payload = _encode(report)
    require(len(payload)<=2*1024*1024, '持股資料超出預算')
    if store is not None:
        version = old if unchanged else report
        refs = [version['catalog'], *version['calendar'], *(e for fund in version['funds'] for e in fund.get('evidence', []))]
        for sha in {e['sha256'] for e in refs}:
            key = f'{PREFIX}/raw/{sha}.gz'
            saved = store.get(key)
            if saved is None:
                require(not unchanged and sha in bodies, '前期引用的原件遺失')
                saved = gzip.compress(bodies[sha],mtime=0)
                _save(store,key,saved)
            require(_sha(gzip.decompress(saved))==sha, '原件雜湊不符')
        if unchanged:
            return old
        _save(store,f'{PREFIX}/versions/{_sha(payload)}.json',payload)
        _save(store,f'{PREFIX}/{day}.json',_encode({'asOf':day,'sha256':_sha(payload)}))
    return report


def latest_session(now, fetch):
    from daily_ingest import _month_rows
    local = now.astimezone(TAIPEI)
    limit = local.date() - timedelta(days=int(local.hour < 15))
    for _ in range(2):
        month = limit.isoformat()[:7]
        doc = json.loads(fetch(calendar_url(limit.isoformat())))
        if doc.get('stat') == 'OK':
            days = [s for s in _month_rows(doc, month, '收盤指數') if s <= limit.isoformat()]
            if days:
                return max(days)
        limit = limit.replace(day=1)-timedelta(days=1)
    raise ValueError('交易日未就緒')


def refresh(*, day=None, store=None):
    import time
    import urllib.request
    cache = {}
    deadline = time.monotonic()+150
    def fetch(url):
        if url not in cache:
            if time.monotonic() > deadline:
                raise TimeoutError()
            time.sleep(1)
            with urllib.request.urlopen(url,timeout=10) as res:
                require(res.status==200 and res.url==url, '來源轉址或未成功')
                cache[url] = res.read(4*1024*1024+1)
        return cache[url]
    def clock():
        return datetime.now(timezone.utc)
    if not day:
        day = latest_session(clock(),fetch)
    return collect(day,fetch,clock,store)


def main():
    import argparse
    import os
    from state_sync import R2Store
    parser = argparse.ArgumentParser()
    parser.add_argument('--publish',action='store_true')
    parser.add_argument('--date',help='僅限近期已收盤交易日；留白選最新交易日')
    args = parser.parse_args()
    if args.publish and (os.getenv('GITHUB_REF')!='refs/heads/main' or os.getenv('MARKET_ANA_RESEARCH_HOLDINGS')!='on'
                         or os.getenv('DRY_RUN')!='false'):
        parser.error('未啟用正式持股更新')
    try:
        if args.date:
            local = datetime.now(TAIPEI)
            age = (local.date()-date.fromisoformat(args.date)).days
            require(int(local.hour<15) <= age <= 7, '日期超出近期收盤範圍')
        result = refresh(day=args.date, store=R2Store.from_env() if args.publish else None)
        print(json.dumps({key:result[key] for key in ('asOf','universe','current','count','sourceFailures')}))
        return 0 if result['count']==result['universe'] else 1
    except Exception as error:
        print('ETF 持股更新未完成：'+type(error).__name__)
        return 1


if __name__=='__main__':
    raise SystemExit(main())
