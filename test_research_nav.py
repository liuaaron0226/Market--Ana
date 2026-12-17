import os
import unittest
from pathlib import Path

from research_nav import from_archive, daily


class ActiveETF(unittest.TestCase):
    def test_public_archive_when_available(self):
        if not os.getenv('RESEARCH_NAV_ROOT'):
            self.skipTest('需要已驗公會原件與收據')
        root = Path(os.environ['RESEARCH_NAV_ROOT'])
        self.assertIsNone(from_archive(root, '2026-12-13'))
        result = from_archive(root, '2026-12-16')
        self.assertEqual((result['frequency'], result['day'], result['count']), ('monthly', '2026-11-30', 27))
        self.assertEqual([r['code'] for r in result['ranks']['3m']], ['00404A','00985A','00401A','00984A','00403A'])
        self.assertEqual(result['ranks']['3m'][0]['pct'], -13.43)
        self.assertEqual(result['ranks']['1m'][0]['code'], '00985A')

    def test_collect_against_pinned_sources_without_network(self):
        if not os.getenv('RESEARCH_NAV_ROOT'):
            self.skipTest('需要公會封存')
        import json
        import tempfile
        from datetime import datetime, timezone
        from research_nav import collect
        root = Path(os.environ['RESEARCH_NAV_ROOT'])
        manifest = json.loads((root/'manifest-202611-1b2a60ad5d00.json').read_bytes())
        sources = {r['url']:root/r['file'] for r in manifest['sources']}
        sources[manifest['method']['url']] = root/manifest['method']['localOriginal']
        def read(url):
            if url not in sources:
                raise OSError('日榜來源無法使用')
            return sources[url].read_bytes()
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp)
            when = datetime(2026,12,16,10,tzinfo=timezone.utc)
            collect(dest, '2026-12-16', read, lambda:when)
            data = from_archive(dest, '2026-12-16')
            self.assertEqual(data['frequency'], 'monthly')
            self.assertEqual(data['ranks']['3m'][0]['code'], '00404A')
            source = next(dest.glob('*.raw'))
            source.write_bytes(b'invalid')
            with self.assertRaises(ValueError):
                from_archive(dest, '2026-12-16')

    def test_daily_only_accepts_same_day_nav_with_complete_eligible_returns(self):
        import json
        codes = [f'00{i:03d}A' for i in range(1, 7)]
        base = {'day':'2026-10-31','funds':[dict(code=c,name=c,fullName=c,inceptionDay='2023-01-01') for c in codes]}
        catalog = [{'基金類型':'國內成分證券主動式交易所交易基金(股票)', '基金代號':c, '成立日期':'1120101'} for c in codes]
        def row(values):
            return '<tr>'+''.join('<td>'+v+'</td>' for v in values)+'</tr>'
        stamps = dict.fromkeys(codes, '11/09')
        def read(url):
            if 'twse' in url:
                return json.dumps(catalog)
            c = next(code for code in codes if code in url)
            if '0003.x' in url:
                return f'<title>{c}</title>'+row(['淨值(2026/'+stamps[c]+')'])
            return (f'<title>{c}</title>績效計算為原幣別報酬，且皆有考慮配息情況'+
                    row('項目(單位:%) 一日 一週 一個月 三個月 六個月 一年 三年 五年 十年 成立日'.split())+
                    row([f'淨值({stamps[c]})','0','0','1',str(codes.index(c)),'N/A','1','0','0','0','0']))
        result = daily(base, read, '2026-11-09')
        self.assertEqual(result['ranks']['3m'], codes[::-1][:5])
        self.assertIsNone(result['ranks']['6m'])
        self.assertIsNone(result['ranks']['ytd'])
        stamps[codes[-1]] = '11/06'
        with self.assertRaises(ValueError):
            daily(base, read, '2026-11-09')
