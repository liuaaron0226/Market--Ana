import hashlib
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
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
            (dest/doc['sources'][0]['file']).write_bytes(b'changed')
            with self.assertRaises(ValueError):state_sync._pack(Path(tmp),item,Path(tmp))
