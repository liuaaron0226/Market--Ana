"""研究台：沿用發行日與產業鏈名錄，只算觀察條件，不推定成交。"""
import hashlib
import json
import sqlite3
from collections import defaultdict
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path
from statistics import mean, median

from daily_ingest import due_fundamentals
from fundamentals_history import load_history
from twon_analysis.analyze_v2 import indicators_v2, price_levels_v2
from twon_analysis.indicators import Bar, ma
from twon_analysis.signals import _heavy_zones
from twon_analysis.price_adjustment import apply_factors, default_capital_events, price_factors


SCHEMA = 'research-daily/v1'


def _prior_weak(day, index):
    # 弱市是已結束月份的狀態，不把本月截至今日的漲跌當整月。
    last = date.fromisoformat(day).replace(day=1) - timedelta(days=1)
    prior = last.replace(day=1) - timedelta(days=1)
    past = sorted(d for d in index if d <= last.isoformat())[-60:]
    before = [d for d in past if d[:7] == prior.isoformat()[:7]]
    if len(past) < 60 or not before or past[-1][:7] != last.isoformat()[:7]:
        return None
    return index[past[-1]] < min(index[before[-1]], mean(index[d] for d in past))


def screen(day, index, stocks):
    dates = sorted(d for d in index if d <= day)[-20:]
    if len(dates) != 20 or dates[-1] != day:
        raise ValueError('加權指數未齊')
    weak = _prior_weak(day, index)
    ranked = {key: [] for key in ('day', 'swing', 'short', 'mid', 'long')}
    for code, v in stocks.items():
        p = v['closes']
        if len(p) != 20 or v['days'] != dates:
            continue
        price, vol, atr = p[-1], v['relative_volume'], v['atr14']
        ma5, ma20, ma60 = mean(p[-5:]), v['ma20'], v['ma60']
        lift = price / p[-2] - 1
        base = dict(code=code, name=v['name'], close=price, ma5=round(ma5, 2), volume=vol,
                    support=v['support'], resistance=v['resistance'], trend=list(zip(dates, p)),
                    ma5line=v.get('ma5line'), ma20line=v.get('ma20line'), volumes=v.get('volumes'),
                    heavy_zones=v.get('heavy_zones', []))

        def add(key, score, waits=(), secondary=0):
            wait = [label for missing, label in waits if missing]
            if len(wait) > (2 if key == 'mid' else 1):
                return
            grade = 'prior' if key == 'day' else ('pending' if wait else 'qualified')
            order = (len(wait), -score, -secondary, code)
            ranked[key].append((order, dict(base, grade=grade, wait=wait)))

        if weak and vol >= 1 and price > ma5 and lift > 0:
            add('day', vol, secondary=lift)
        if not (v['support'] and v['resistance'] and v['support'] < price < v['resistance']):
            continue
        growth, pe = v['growth'], v['pe']
        quality = (v['margin'] is not None and v['margin'] >= 0 and (v['eps'] or 0) > 0
                   and (v['cash'] or 0) > 0)
        if (quality and len(growth) == 3 and all((x or 0) > 0 for x in growth) and ma60
                and len(pe) >= 12 and 0 < pe[-1] <= median(pe)):
            add('long', 1 - pe[-1]/median(pe), [(price < ma60, '收復季線')])
        flows = v['flows']
        if not (atr and vol and ma20 and ma60 and [r[0] for r in flows] == dates[-5:]):
            continue
        if any(a is None or b is None for _, a, b in flows):
            continue
        funds = [sum(r[k] for r in flows) for k in (1, 2)]
        floor, room = price - v['support'], v['resistance'] - price
        if room <= floor:
            continue
        if price > ma5 and lift > 0 and max(funds) > 0 and floor <= atr:
            add('swing', lift * price / atr, [(ma5 < mean(p[-6:-1]), '五日線走平'),
                (min(p[-5:-1]) > ma5, '回測五日線'), (vol < 1, '成交量回到月均量')])
        edge = price/p[0] - index[day]/index[dates[0]]
        if price > ma20 and edge > 0 and floor <= 2*atr and sum(funds) > 0:
            add('short', edge, [(ma20 <= ma60, '月線站上季線'), (vol < .8, '量比回到 0.8 倍')])
        if (quality and v['margin'] > 0 and min(funds) > 0 and floor <= atr and len(growth) >= 2
                and None not in growth[-2:] and growth[-1] > max(0, growth[-2])):
            add('mid', room/atr, [(price <= ma20, '收復月線'), (ma20 <= ma60, '月線站上季線'),
                (vol < 1, '成交量回到月均量')], growth[-1]-growth[-2])
    groups = {}
    for key, candidates in ranked.items():
        candidates.sort(key=lambda pair: pair[0])
        qualified = sum(not row['wait'] for _, row in candidates)
        groups[key] = {'items': [r for _, r in candidates[:min(5, max(3, qualified))]]}
    groups['day']['weak'] = weak
    return groups


def fundamentals(day, monthly, quarterly):
    due = due_fundamentals(date.fromisoformat(day), monthly_lookback=3)
    revenue = {r['period']: r.get('revenue_thousand_twd') for r in monthly if r['available_on'] <= day}
    reports = {r['period']: r for r in quarterly if r['available_on'] <= day
               and r.get('value_basis') == 'fiscal_year_to_date'}

    def last_year(period):
        return str(int(period[:4])-1) + period[4:]

    def margin(row):
        gross, sales = row.get('gross_profit_thousand_twd'), row.get('revenue_thousand_twd')
        return round(100*gross/sales, 2) if gross is not None and sales else None

    growth = []
    for month in due['monthly']:
        old, new = revenue.get(last_year(month)), revenue.get(month)
        growth.append(round(100*(new/old-1), 2) if new is not None and (old or 0) > 0 else None)
    quarter = due['quarters'][-1]
    report = reports.get(quarter, {})
    now, then = margin(report), margin(reports.get(last_year(quarter), {}))
    cash = report.get('operating_cash_flow_thousand_twd')
    return dict(growth=growth, margin=None if None in (now, then) else now-then,
                eps=report.get('eps_twd'), cash=round(cash/100000, 2) if cash is not None else None)


def _index(data, day):
    directory = data / 'market-snapshots/analysis-20261106-close/index-monthly'
    month = date.fromisoformat(day).replace(day=1)
    result = {}
    for _ in range(6):
        raw = json.loads((directory / f'taiex-{month:%Y%m}.json').read_text(encoding='utf-8-sig'))['data']
        if raw['stat'] != 'OK' or raw['fields'][4] != '收盤指數' or raw['total'] != len(raw['data']):
            raise ValueError('指數表不完整')
        for row in raw['data']:
            y, m, d = map(int, row[0].split('/'))
            stamp = date(y+1911, m, d).isoformat()
            if stamp[:7] != month.isoformat()[:7] or stamp in result:
                raise ValueError('指數日期異常')
            if stamp <= day:
                result[stamp] = float(row[4].replace(',', ''))
        month = (month - timedelta(days=1)).replace(day=1)
    return result


def _rows(path, query, args):
    if Path(str(path)+'-wal').exists():
        raise ValueError('工作集尚未封存')
    with closing(sqlite3.connect(path.as_uri()+'?mode=ro&immutable=1', uri=True)) as db:
        yield from db.execute(query, args)


def _technical(bars, events):
    factors, unresolved = price_factors(bars, events)
    if unresolved:
        return None
    adjusted = apply_factors(bars, factors)
    indicators = indicators_v2(adjusted)
    if not indicators['atr14'] or not indicators['relative_volume']:
        return None
    levels = price_levels_v2(adjusted, indicators)
    close = adjusted[-1].close
    closes = [b.close for b in adjusted[-39:]]
    zones = _heavy_zones(adjusted)
    return dict(days=[b.date for b in adjusted[-20:]], closes=closes[-20:],
                ma5line=[ma(closes[:stop], 5) for stop in range(20, 40)],
                ma20line=[ma(closes[:stop], 20) for stop in range(20, 40)],
                volumes=[b.volume for b in adjusted[-20:]], heavy_zones=zones['zones'] if zones else [],
                support=next((r['tick'] for r in levels['support'] if r['tick'] and r['tick'] < close), None),
                resistance=next((r['tick'] for r in levels['resistance'] if r['tick'] and r['tick'] > close), None),
                **{key: indicators[key] for key in ('atr14', 'ma20', 'ma60', 'relative_volume')})


def period_start(day):
    first = date.fromisoformat(day).replace(day=1)
    return (first-timedelta(days=1)).replace(day=1).isoformat()


def period_record(day, candles, flows, ratios, reports, technical):
    """Carry the previous month for chart continuity and the current month for display."""
    first = period_start(day)
    trades = {d: (foreign, trust) for d, foreign, trust in flows}
    daily = [[d, o, h, low, close, volume, *trades.get(d, (None, None)), turnover]
             for d, o, h, low, close, volume, turnover in candles if first <= d <= day]
    if not daily or daily[-1][0] != day or any(a[0] >= b[0] for a, b in zip(daily, daily[1:])):
        raise ValueError('當月日線未對齊')
    sales = {r['period']: r for r in reports['monthly'] if r['available_on'] <= day}
    revenue, profit = [], []
    for period in sorted(sales)[-12:]:
        row = sales[period]
        amount = row.get('revenue_thousand_twd')
        prior = sales.get(str(int(period[:4])-1)+period[4:], {}).get('revenue_thousand_twd')
        if amount is not None:
            revenue.append([row['available_on'], period, round(amount/100000,3),
                            round(100*(amount/prior-1),2) if prior and prior>0 else None])
    for row in reports['quarterly']:
        if row['available_on']>day or row.get('value_basis')!='fiscal_year_to_date':
            continue
        gross, amount = row.get('gross_profit_thousand_twd'), row.get('revenue_thousand_twd')
        cash = row.get('operating_cash_flow_thousand_twd')
        profit.append([row['available_on'], row['period'], row.get('eps_twd'),
                       round(100*gross/amount,2) if gross is not None and amount else None,
                       round(cash/100000,2) if cash is not None else None, row.get('debt_ratio_pct')])
    levels = {k:technical[k] for k in ('ma20','ma60','atr14','relative_volume','support','resistance')}
    return dict(daily=daily, revenue=revenue, profit=sorted(profit)[-8:], levels=levels,
                pe={k:list(pair) for k,pair in ratios.items() if first[:7]<=k<=day[:7] and pair[0]<=day})


def publication(day,index,stocks,records,universe):
    if not stocks or set(stocks)!=set(records):
        raise ValueError('選股和個股名錄未對齊')
    period = {'stocks':records, 'index':[[d,index[d]] for d in sorted(index) if period_start(day)<=d<=day]}
    fingerprint = hashlib.sha256(json.dumps([SCHEMA,day,index,stocks,period],sort_keys=True,
                                           allow_nan=False).encode()).hexdigest()
    return dict(day=day,index_close=index[day],covered=len(stocks),universe=universe,
                inputs_sha256=fingerprint,groups=screen(day,index,stocks),period=period)


def from_market(root, day):
    from daily_ingest import closed_month_gaps
    root = root.resolve()
    if next(closed_month_gaps(root, day), None) is not None:
        raise ValueError('歷史交易日不完整')
    data = root / 'data'
    roster = json.loads((Path(__file__).parent/'seeds/ai-chain-map.json').read_text(encoding='utf-8'))
    names = roster['tw']
    index = _index(data, day)
    dates = sorted(index)[-20:]
    if len(dates) != 20 or dates[-1] != day or not (data/'corporate-actions/events.json').is_file():
        raise ValueError('行情或還原事件未就緒')
    events = default_capital_events(root)
    stocks, inputs = {}, {}
    markets = [('stock-history/stock-history', 'listed-institutional/listed_institutional'),
               ('otc-history/otc_history', 'otc-history/otc_market')]
    for market, inst in markets:
        codes = [c for c in names if (c in roster['otc']) == market.startswith('otc')]
        marks = ','.join('?' for _ in codes)
        flows = defaultdict(list)
        query = f'SELECT code,date,foreign_net,trust_net FROM institutional WHERE date BETWEEN ? AND ? AND code IN ({marks}) ORDER BY date'
        for code, d, a, b in _rows(data/(inst+'.sqlite'), query, [period_start(day), day, *codes]):
            flows[code].append((d, a, b))
        query = '''SELECT date,open,high,low,close,volume_shares,turnover FROM daily WHERE code=? AND date<=?
                   AND open>0 AND high>0 AND low>0 AND close>0 ORDER BY date DESC LIMIT 300'''
        for code in codes:
            daily = list(_rows(data/(market+'.sqlite'), query, (code, day)))[::-1]
            bars = [Bar(*row[:6]) for row in daily]
            if len(bars) < 60 or [r.date for r in bars[-20:]] != dates:
                continue
            technical = _technical(bars, events.get(code, []))
            if technical:
                inputs[code] = ([r for r in daily if r[0]>=period_start(day)],flows[code])
                stocks[code] = dict(name=names[code], flows=flows[code][-5:], pe=[], **technical)
    if not stocks:
        raise ValueError('無同日行情')
    cutoff = date.fromisoformat(day)
    start = cutoff.replace(year=cutoff.year-3, day=1)
    marks = ','.join('?' for _ in stocks)
    query = f'SELECT code,date,pe FROM valuation WHERE code IN ({marks}) AND date BETWEEN ? AND ? ORDER BY date'
    ratios = defaultdict(dict)
    for code, d, pe in _rows(data/'valuation-history/valuation.sqlite', query, [*stocks, start.isoformat(), day]):
        if d[:7] > start.isoformat()[:7]:
            ratios[code][d[:7]] = (d, pe)
    history = load_history(data/'fundamentals-history')
    records = {}
    for code, v in stocks.items():
        if ratios[code].get(day[:7], (None,))[0] == day and (ratios[code][day[:7]][1] or 0) > 0:
            v['pe'] = [pe for _, pe in ratios[code].values() if pe and pe > 0]
        reports = history.as_of(code, day)
        v.update(fundamentals(day, **reports))
        records[code] = period_record(day, *inputs[code], ratios[code], reports, v)
    return publication(day,index,stocks,records,len(names))
