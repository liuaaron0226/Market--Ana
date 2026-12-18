import json
import unittest
from datetime import datetime, timezone
from unittest.mock import Mock
from tempfile import TemporaryDirectory
from pathlib import Path

import research_positions as rp
from state_sync import DirectoryStore

from research_positions import compare, read_report, read_supplement


DAY = '2026-12-17'
SESSIONS = ['2026-12-14', '2026-12-15', '2026-12-16', DAY]
CODE = '00981A'
NAMES = {CODE: '測試基金'}


def snapshot(day, quantities, units=None, source='report'):
    return dict(day=day, source=source, units=units,
                stocks={code: (code+'股', shares, 10.0) for code, shares in quantities.items()})


class Release(unittest.TestCase):
    def setUp(self):
        self.files = {rp.CATALOG: [{'基金類型':rp.CATEGORY, '基金代號':CODE, '基金簡稱':NAMES[CODE], '出表日期':'1151217'},
                                   {'基金類型':'國外股票', '基金代號':'00988A'}],
            rp.calendar_url(DAY): dict(stat='OK', fields=['日期','','','','收盤指數'],
                data=[[f'115/12/{i}','','','','100'] for i in [10,11,14,15,16,17]])}
        for day in SESSIONS:
            stocks=[dict(stock_code=str(1000+i), stock_name='股票', market='TW', lots=2.125 if day==DAY else 2, weight=8) for i in range(10)]
            self.files[rp.REPORT.format(day)]=dict(date=day,report_schema_version=2,etf_holdings=[dict(etf_code=CODE,etf_name=NAMES[CODE],data_date=day,holdings=stocks)])

    def run_release(self,store=None):
        def fetch(url):
            if url not in self.files:raise FileNotFoundError()
            return json.dumps(self.files[url]).encode()
        return rp.collect(DAY,fetch,lambda:datetime(2026,12,17,14,tzinfo=timezone.utc),store)

    def test_publication_uses_its_own_day_and_preserves_verified_pairs(self):
        with TemporaryDirectory() as directory:
            store=DirectoryStore(Path(directory))
            release=self.run_release(store)
            self.assertEqual(release['count'],1)
            self.assertEqual(release['funds'][0]['items'][0]['delta'],125)
            key=rp.PREFIX+'/'+DAY+'.json'
            previous=store.get(key)
            self.assertEqual(rp._read_release(store,DAY),release)
            self.files.pop(rp.REPORT.format(DAY))
            self.assertEqual(self.run_release()['funds'][0]['day'],SESSIONS[-2])
            self.assertEqual(self.run_release(store)['funds'][0]['day'],DAY)
            self.assertEqual(previous,store.get(key))
            store.put(key,b'{}')
            with self.assertRaises(ValueError):self.run_release(store)

    def test_changed_raw_object_or_tampered_release_is_never_reused(self):
        with TemporaryDirectory() as directory:
            store=DirectoryStore(Path(directory))
            self.run_release(store)
            key=rp.PREFIX+'/'+DAY+'.json'
            original=store.get(key)
            digest=json.loads(original)['sha256']
            data_key=rp.PREFIX+'/versions/'+digest+'.json'
            stored=store.get(data_key)
            store.put(data_key,stored+b' ')
            with self.assertRaises(ValueError):self.run_release(store)
            store.put(data_key,stored)
            sha=json.loads(stored)['funds'][0]['evidence'][0]['sha256']
            store.put(rp.PREFIX+'/raw/'+sha+'.gz',b'corrupt')
            with self.assertRaises((ValueError,OSError)):self.run_release(store)
            self.assertEqual(store.get(key),original)

    def test_latest_session_before_open_never_uses_today(self):
        clock=datetime(2026,12,17,0,tzinfo=timezone.utc)
        self.assertEqual(rp.latest_session(clock,lambda url:json.dumps(self.files[url]).encode()),'2026-12-16')

    def test_holiday_or_missing_source_cannot_publish_zero_changes(self):
        self.files[rp.calendar_url(DAY)]['data'].pop()
        store=Mock()
        with self.assertRaises(ValueError):self.run_release(store)
        store.put.assert_not_called()


class DailyChanges(unittest.TestCase):
    def setUp(self):
        self.before = snapshot(SESSIONS[-2], {'1001': 2500, '2002': 1000, '3003': 2000})
        self.after = snapshot(DAY, {'1001': 3000, '2002': 900, '4004': 50})

    def test_shares_are_not_manager_trades(self):
        change = compare(self.before, self.after, SESSIONS)
        moves = {r['code']:r for r in change['items']}
        self.assertEqual((moves['1001']['delta'], moves['2002']['delta']), (500, -100))
        self.assertEqual((moves['3003']['delta'], moves['3003']['kind']), (-2000, 'exit'))
        self.assertEqual((moves['4004']['delta'], moves['4004']['kind']), (50, 'new'))
        self.assertTrue(all(r['adjusted'] is None for r in change['items']))
        self.before['units'], self.after['units'] = 10000, 12000
        changed = {r['code']:r for r in compare(self.before, self.after, SESSIONS)['items']}
        self.assertEqual(changed['1001']['adjusted'], 0)
        self.assertEqual(changed['2002']['adjusted'], -300)

    def test_skip_unrelated_or_non_adjacent_days(self):
        for invalid in [dict(day=SESSIONS[0]), dict(day=DAY), dict(source='other'), dict(stocks={})]:
            self.assertIsNone(compare({**self.before, **invalid}, self.after, SESSIONS))
        self.assertIsNone(compare(self.before, self.after, SESSIONS[:-1]))

    def test_source_date_lots_and_whole_fund_validation(self):
        entries = [dict(stock_code=str(1000+i), stock_name='股票', market='TW', lots=2.125, weight=8) for i in range(10)]
        def read():
            return read_report(dict(date=DAY, report_schema_version=2, previous_trading_date=SESSIONS[-2],
                etf_holdings=[dict(etf_code=CODE, etf_name=NAMES[CODE], data_date=SESSIONS[-2], holdings=entries)]), DAY, NAMES)
        self.assertEqual(read()[CODE]['stocks']['1000'][1], 2125)
        self.assertEqual(read()[CODE]['day'], SESSIONS[-2])
        for field, bad in [('stock_code','1001'),('lots',None),('lots',-1),('lots',float('nan')),('market','US')]:
            first=entries[0].copy();entries[0][field]=bad
            self.assertNotIn(CODE,read());entries[0]=first
        entries.pop()
        self.assertNotIn(CODE,read())

    def test_crawl_day_is_not_holding_day(self):
        row=dict(股票代號='2330', 股票名稱='台積電', ETF股票代號='00413A', 股數='1200', 持股比例='8%', 數量單位='股',
                 _source_kind='backup', _date_basis='source')
        fund=dict(name='測試基金', source_url='https://www.etfinfo.tw/etf/00413A/holdings',source_kind='backup',
                  date_basis='source',date='20261216',status='fresh',stocks=[{**row,'股票代號':str(1000+i)} for i in range(10)])
        def read():
            return read_supplement(dict(date='20261217',etfs={'00413A':fund}),DAY,{'00413A':'測試基金'})
        self.assertEqual(read()['00413A']['day'],SESSIONS[-2])
        for field,bad in [('date_basis','crawl_date'),('status','failed'),('date','20261218'),('source_url','https://example.invalid/')]:
            original=fund[field];fund[field]=bad;self.assertNotIn('00413A',read());fund[field]=original
        fund['stocks'][0]['數量單位']='口'
        self.assertNotIn('00413A',read())
