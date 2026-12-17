import hashlib
import json
import sqlite3
import tempfile
import unittest
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch
from types import SimpleNamespace

import daily_ingest
from state_sync import MARKET_SNAPSHOT


class ClosedMonth(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)
        db = self.root / 'data/stock-history/stock-history.sqlite'
        db.parent.mkdir(parents=True)
        conn = sqlite3.connect(db)
        conn.execute('CREATE TABLE source_days (date TEXT PRIMARY KEY)')
        conn.executemany('INSERT INTO source_days VALUES (?)', [('2026-11-27',), ('2026-11-30',), ('2026-12-01',)])
        conn.commit()
        conn.close()
        self.files = [self.root / MARKET_SNAPSHOT / name for name in ['index-monthly/taiex-202611.json','turnover-monthly/fmtqik-202611.json']]
        self.responses = []
        for i, path in enumerate(self.files):
            path.parent.mkdir(parents=True)
            data = {'stat':'OK', 'fields':['日期','','','','發行量加權股價指數' if i else '收盤指數'],
                    'data':[['115/11/27','1','2','3','39,308.08']], 'total':1}
            path.write_text(json.dumps({'data':data}), encoding='utf8')
            data['data'].append(['115/11/30','4','5','6','41,119.55'])
            data['total'] = 2
            self.responses.append(data)

    def repair(self):
        def get(url, params):
            self.assertEqual(params['date'], '20261101')
            data = self.responses[int('FMTQIK' in url)]
            return SimpleNamespace(status=200, url=url, content=json.dumps(data).encode())
        return daily_ingest.repair_closed_months(self.root, '2026-12-16', get=get, sleep=lambda _:None)

    def test_missing_last_session_restored_as_pair_once(self):
        self.assertEqual(self.repair()['requests'], 2)
        for path in self.files:
            doc = json.loads(path.read_bytes())
            self.assertEqual(doc['data']['data'][-1][0], '115/11/30')
            raw = (path.parent / 'receipts' / (doc['sha256'][:24]+'.raw')).read_bytes()
            self.assertEqual(hashlib.sha256(raw).hexdigest(), doc['sha256'])
        self.assertEqual(self.repair()['requests'], 0)
        receipt = next((self.files[0].parent/'receipts').glob('*.raw'))
        receipt.write_bytes(b'changed')
        with self.assertRaises(ValueError):
            self.repair()

    def test_timeout_does_not_stop_current_quotes_or_publish_broken_history(self):
        from cloud.build_screens_pack import _research
        import daily_update
        day = '2026-12-16'
        ok = {'status':'already-present'}
        with ExitStack() as stack:
            stack.enter_context(patch('otc_history.load_default_catalog', return_value={}))
            stack.enter_context(patch('etf_history.refresh', return_value=ok))
            stack.enter_context(patch.object(daily_ingest, 'otc_market_day', return_value={'index':ok,'institutional':ok}))
            calls = {}
            for name in ('refresh_taiex_month','listed_quotes_day','listed_institutional_day','twse_valuation_day',
                         'otc_quotes_day','tpex_valuation_day','otc_corporate_actions_day','listed_corporate_actions_day',
                         'capital_supplement_day','tdcc_holders_day','listed_chip_detail_day','otc_credit_day',
                         'foreign_futures_day','fundamentals_day'):
                calls[name] = stack.enter_context(patch.object(daily_ingest, name, return_value=ok))
            stack.enter_context(patch('requests.get', side_effect=TimeoutError('private test detail')))
            result = daily_ingest.fetch_day(day, root=self.root, sleep=lambda _:None)
            self.assertEqual((result['status'],result['blocking']), ('ok',[]))
            calls['listed_quotes_day'].assert_called_once()
            calls['otc_quotes_day'].assert_called_once()
            self.assertEqual(result['datasets']['closed_months']['status'], 'error')
            self.assertNotIn('private test detail', str(result))
            with patch.object(daily_update,'_ingest_fetch',return_value=result):
                step = next(s for s in daily_update.real_steps() if s.name=='fetch_incremental')
                self.assertEqual(step.fn(daily_update.RunContext(day,False,self.root))['status'],'ok')
            research = _research(self.root,day,False)
            self.assertIsNone(research['market'])
            self.assertIn('market:calendar_incomplete',research['errors'])
            with patch.object(daily_ingest,'listed_quotes_day',return_value={'status':'not_published'}):
                result = daily_ingest.fetch_day(day,root=self.root,sleep=lambda _:None)
                self.assertEqual(result['blocking'],['listed_quotes'])
                self.assertEqual(result['status'],'incomplete')

    def test_bad_pair_cannot_overwrite_originals(self):
        before = [p.read_bytes() for p in self.files]
        for bad in ['41,119.56', 'nan']:
            self.responses[1]['data'][-1][4] = bad
            with self.assertRaises(ValueError):self.repair()
            self.assertEqual([p.read_bytes() for p in self.files], before)
        self.responses[1]['data'].pop()
        self.responses[1]['total'] = 1
        with self.assertRaises(ValueError):self.repair()
        self.assertEqual([p.read_bytes() for p in self.files], before)


class ReleaseGate(unittest.TestCase):
    def test_dry_run_rejects_silent_fallback(self):
        from daily_update import research_check
        data = {'schema':'research-daily/v1','day':'2026-12-16', 'market':None,'nav':None,
                'errors':['market:ValueError']}
        report = research_check(data,'2026-12-16',None,{'status':'failed'})
        self.assertEqual(report['status'],'failed')
        self.assertEqual(set(report['missing']),{'market','nav','index','chips'})

    def test_incomplete_dry_run_is_not_success(self):
        from daily_update import run, RunConfig, Step
        with tempfile.TemporaryDirectory() as tmp:
            config = RunConfig('2026-12-16', Path(tmp), dry_run=True)
            steps = [Step('build_dist', lambda _: {'research':{'status':'failed','missing':['market']}})]
            result = run(config, steps=steps, probe=lambda _:True, ready_check=lambda:True)
            self.assertEqual((result['status'],result['failed_step']), ('failed','build_dist'))
            self.assertEqual(result['steps'][-1]['output']['research']['missing'], ['market'])

    def test_current_top_level_day_cannot_mask_stale_credit_or_stock(self):
        from daily_update import research_check
        day = '2026-12-16'
        market = dict(day=day, covered=1, universe=1, index_close=100,
                      period={'stocks':{'EX':{'daily':[[day]]}},'index':[[day,100]]},
                      groups={k:{'items':[]} for k in ('day','swing','short','mid','long')})
        nav = dict(count=1, day='2026-11-30',frequency='monthly',fetched_at='2026-12-14T06:00:00Z', ranks={'3m':[{}]})
        pack = dict(schema='research-daily/v1',day=day,market=market,nav=nav)
        dates = dict.fromkeys(['foreign','trust','amount','short','margin'],day)
        chips = dict(data_date=day,status='ok',dates=dates)
        self.assertEqual(research_check(pack,day,100,chips)['status'],'ok')
        dates['margin']='2026-12-15'
        self.assertEqual(research_check(pack,day,100,chips)['missing'],['chips'])
        market['period']['stocks']['EX']['daily']=[['2026-11-30']]
        nav['fetched_at']='2026-12-17T00:00:00Z'
        self.assertEqual(set(research_check(pack,day,101,chips)['missing']),{'market','index','chips','nav'})

    def test_nav_receipt_month_is_taipei_and_matches_the_market_cutoff(self):
        from daily_update import research_check
        nav = dict(day='2026-11-30', frequency='monthly', count=27, ranks={'3m':[{}]},
                   fetched_at='2026-12-14T15:38:33+00:00')
        def accepted(day):
            return 'nav' not in research_check({'nav':nav}, day, None, {})['missing']
        self.assertTrue(accepted('2026-12-17'))
        self.assertFalse(accepted('2027-01-04'))
        nav.update(day='2026-12-31', fetched_at='2026-12-31T16:00:00Z')
        self.assertTrue(accepted('2027-01-04'))
        for bad in ['2026-12-31T15:59:59Z','2027-01-04T16:00:00Z','2027-01-02T12:00:00']:
            nav['fetched_at'] = bad
            self.assertFalse(accepted('2027-01-04'))
        nav.update(day='2026-11-30', fetched_at='2027-01-02T01:00:00+08:00')
        self.assertFalse(accepted('2027-01-04'))
        nav.update(day='2027-01-04',frequency='daily',fetched_at='2027-01-03T16:00:00Z')
        self.assertTrue(accepted('2027-01-04'))
        self.assertFalse(accepted('2027-01-05'))

    def test_nav_receipts_can_be_restored_without_unrelated_files(self):
        import os, shutil, state_sync
        from research_nav import from_archive
        if not os.getenv('RESEARCH_NAV_ROOT'):
            self.skipTest('需要已驗公會封存')
        source=Path(os.environ['RESEARCH_NAV_ROOT'])
        item=next(i for i in state_sync.WORKING_SET if i.path=='data/research-nav')
        with tempfile.TemporaryDirectory() as tmp:
            dest=Path(tmp)/item.path
            dest.mkdir(parents=True)
            self.assertIsNone(state_sync._pack(Path(tmp),item,Path(tmp)))
            m=source/'manifest-202611-1b2a60ad5d00.json'
            doc=json.loads(m.read_bytes())
            for name in [m.name,doc['method']['localOriginal'],*[s['file'] for s in doc['sources']]]:
                shutil.copyfile(source/name,dest/name)
            (dest/'unrelated.txt').write_text('not an input')
            packed=state_sync._pack(Path(tmp),item,Path(tmp))
            from unittest.mock import patch
            store = state_sync.DirectoryStore(Path(tmp)/'store')
            restored = Path(tmp)/'restored'
            restored.mkdir()
            with patch.object(state_sync, 'NAV_BASELINE_SHA256', hashlib.sha256(packed).hexdigest()):
                key = 'research-desk/nav/'+state_sync.NAV_BASELINE_SHA256+'.tar.gz'
                self.assertEqual(state_sync.restore_nav(restored, store), 'missing')
                store.put(key, b'changed')
                with self.assertRaises(state_sync.StateIntegrityError):state_sync.restore_nav(restored, store)
                self.assertFalse((restored/item.path).exists())
                store.put(key, packed)
                self.assertEqual(state_sync.restore_nav(restored, store), 'restored')
                self.assertEqual(state_sync.restore_nav(restored, store), 'existing')
            self.assertEqual(len(list((restored/item.path).glob('*'))),7)
            self.assertFalse((restored/item.path/'unrelated.txt').exists())
            nav=from_archive(restored/item.path,'2026-12-16')
            self.assertEqual((nav['day'],nav['frequency'],nav['count']),('2026-11-30','monthly',27))
            self.assertEqual(len(nav['ranks']['3m']),5)
            self.assertIsNone(from_archive(restored/item.path,'2027-01-04'))
            (dest/doc['sources'][0]['file']).write_bytes(b'changed')
            with self.assertRaises(ValueError):state_sync._pack(Path(tmp),item,Path(tmp))
