import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import daily_ingest as di
import daily_update as du
import otc_history as oh
from test_daily_ingest import FakeCatalog, OTC_6488, csv_bytes


class ProbeReuseTest(unittest.TestCase):
    def test_validated_csv_survives_second_request_failure(self):
        day = '2026-12-10'
        cache = {}
        good = oh.Response(200, 'text/csv', csv_bytes(OTC_6488, day='115/12/10'), 'official')
        with patch.object(oh, 'http_get', side_effect=[good, oh.Response(520, 'text/html', b'', 'official')]) as network:
            result = du._official_probes(cache)['otc_quotes'](day)
            self.assertTrue(result['ready'])
            with tempfile.TemporaryDirectory() as folder:
                out = Path(folder)
                result = di.otc_quotes_day(out, out/'quotes.sqlite', day, FakeCatalog({'6488'}),
                                           checked_response=cache.pop(day), sleep=lambda _: None)
                self.assertEqual(result['status'], 'appended')
                self.assertEqual((out/'raw/20261210.csv').read_bytes(), good.content)
            self.assertEqual(network.call_count, 1)

    def test_stale_response_does_not_enter_cache(self):
        cache = {}
        stale = oh.Response(200, 'text/csv', csv_bytes(OTC_6488), 'official')
        with patch.object(oh, 'http_get', return_value=stale):
            du._official_probes(cache)['otc_quotes']('2026-12-10')
        self.assertFalse(cache)
