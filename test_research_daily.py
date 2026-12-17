import unittest
from datetime import date, timedelta

from research_daily import screen


DAY = '2026-11-09'
DATES = [(date.fromisoformat(DAY) - timedelta(days=n)).isoformat() for n in range(99, -1, -1)]
INDEX = {d: 1100-i for i, d in enumerate(DATES)}


def stock(**changes):
    return dict(dict(name='測試', days=DATES[-20:], closes=[91]*15+[99, 98, 99, 100, 101],
                     support=100, resistance=107, atr14=2, ma20=95, ma60=90, relative_volume=1.5,
                     flows=[(d, 1, 1) for d in DATES[-5:]], pe=[12]*12+[9],
                     growth=[1, 2, 4], margin=1, eps=2, cash=1), **changes)


class Screens(unittest.TestCase):
    def test_missing_days_and_future_facts_cannot_be_used(self):
        from research_daily import fundamentals
        rows = [{'period': f'{y}-{m:02}', 'available_on': DAY, 'revenue_thousand_twd': n}
                for y, m, n in [(2025, 7, 100), (2025, 8, 100), (2025, 9, 100),
                                (2026, 7, 110), (2026, 8, 120), (2026, 9, 150)]]
        rows[-1]['available_on'] = '2026-11-10'
        facts = fundamentals(DAY, rows, [])
        self.assertEqual(facts['growth'], [10, 20, None])
        groups = screen(DAY, INDEX, {'1111': stock(**facts), '2222': stock(flows=[]),
                                     '3333': stock(days=DATES[-21:-1])})
        self.assertEqual(groups['mid']['items'], [])
        self.assertEqual([r['code'] for r in groups['long']['items']], ['2222'])
        self.assertEqual([r['code'] for r in groups['swing']['items']], ['1111'])
        with self.assertRaises(ValueError):
            screen('2026-11-10', INDEX, {})

    def test_existing_market_sources(self):
        import os
        from pathlib import Path
        if not os.getenv('RESEARCH_TEST_ROOT'):
            self.skipTest('需要已還原的本機市場工作集')
        from cloud.build_screens_pack import build_pack
        root = Path(os.environ['RESEARCH_TEST_ROOT']).resolve()
        import live_server
        from unittest.mock import patch
        listed = root/'data/stock-history/stock-history.sqlite'
        otc = root/'data/otc-history/otc_history.sqlite'
        import market_screens_publish as publish
        from functools import partial
        core = partial(publish.core_holdings, listed, root/'data/corporate-actions/events.json')
        with (patch.multiple(live_server, STOCK_HISTORY_DB=listed, OTC_HISTORY_DB=otc, _HISTORY_STATE=None),
              patch.multiple(live_server.cloud_build_module(), HISTORY_DB=listed, OTC_HISTORY_DB=otc),
              patch.object(publish, 'core_holdings', core)):
            pack = build_pack(root/'data/market-screen-snapshots', research_root=root)
        self.assertEqual(pack['data_date'], DAY)
        self.assertEqual(pack['research']['schema'], 'research-daily/v1')
        self.assertIsNone(pack['research']['nav'])
        data = pack['research']['market']
        self.assertEqual(data['day'], DAY)
        self.assertEqual(data['index_close'], 41661.70)
        self.assertGreater(data['covered'], 100)
        self.assertEqual(len(data['period']['stocks']), data['covered'])
        self.assertEqual(data['period']['index'][-1], [DAY, 41661.70])
        for code, book in data['period']['stocks'].items():
            self.assertEqual(book['daily'][-1][0], DAY, code)
            self.assertTrue(all(r[0]<=DAY for r in book['revenue']+book['profit']))
        self.assertTrue(any(g['items'] for g in data['groups'].values()))
        for group in data['groups'].values():
            for item in group['items']:
                self.assertEqual(len(item['ma20line']),20)
                self.assertEqual(len(item['ma5line']),20)
                self.assertAlmostEqual(item['ma5line'][-1],item['ma5'],places=2)
                for zone in item['heavy_zones']:
                    self.assertLessEqual(zone['low'],zone['high'])
                    self.assertTrue(all(day<=DAY for day in zone['days']))
        self.assertNotIn('2026-11-10', str(data))

    def test_separate_grades_and_only_fill_to_three(self):
        stocks = {'1001': stock(relative_volume=.7), '1002': stock(),
                  '1003': stock(relative_volume=.9), '1004': stock(relative_volume=.6)}
        groups = screen(DAY, INDEX, stocks)
        self.assertEqual(set(groups), {'day', 'swing', 'short', 'mid', 'long'})
        self.assertEqual([r['code'] for r in groups['mid']['items']], ['1002', '1001', '1003'])
        self.assertEqual(groups['mid']['items'][1]['wait'], ['成交量回到月均量'])
        self.assertEqual([r['code'] for r in groups['day']['items']], ['1002'])
        self.assertEqual(groups['day']['items'][0]['grade'], 'prior')
        self.assertEqual(groups['swing']['items'][0]['grade'], 'qualified')
        self.assertEqual(groups['short']['items'][1]['code'], '1003')
        self.assertEqual(len(groups['long']['items']), 4)
        self.assertEqual(len(screen(DAY, INDEX, {str(1000+i): stock() for i in range(8)})['mid']['items']), 5)
