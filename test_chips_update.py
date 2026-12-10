"""獨立籌碼發布的 producer 公開接縫；假來源與記憶體store，絕不連遠端。"""
from __future__ import annotations
import hashlib
import json
import unittest
from pathlib import Path
from types import SimpleNamespace

from chips_update import run_update, main
from state_sync import StateIntegrityError
import tempfile
from unittest.mock import patch
from datetime import date, timedelta
from contextlib import redirect_stdout
import io
from test_chip_detail_pack import mi_index, quote_row, t86_row, margin_payload, margin_row
from test_listed_institutional import t86_json

DAY = "2026-11-26"
REPO = Path(__file__).resolve().parent

class Store:
    def __init__(self):
        self.items = {}
        self.puts = []
    def get(self, key):
        return self.items.get(key)
    def put(self, key, data):
        self.puts.append(key)
        self.items[key] = data


def foreign(day=DAY, net=-49_181_133_625):
    # 與保存的 11-26 BFI82U 官方原件相同單位（元）。
    return {"stat": "OK", "date": day.replace("-", ""), "fields": ["單位名稱", "買進金額", "賣出金額", "買賣差額"],
            "data": [["外資及陸資(不含外資自營商)", "301865511101", "351046644726", str(net)],
                     ["投信", "45318608514", "22267915245", "23050693269"],
                     ["自營商(自行買賣)", "9785920561", "5782476440", "4003444121"],
                     ["自營商(避險)", "41520039093", "32658333433", "8861705660"]]}

class Network:
    def __init__(self, bodies=None):
        self.bodies = bodies or {}
        self.calls = []
    def __call__(self, kind, day):
        self.calls.append((kind, day))
        value = self.bodies.get((kind, day), {"stat": "很抱歉，沒有符合條件的資料!"})
        if isinstance(value, Exception):
            raise value
        if isinstance(value, bytes):
            content = value
        else:
            content = json.dumps(value, ensure_ascii=False).encode("utf-8")
        return SimpleNamespace(status=200, content=content, url="https://official.test/" + kind)


def current(store):
    pointer = json.loads(store.get("chips/current.json"))
    content = store.get(pointer["key"])
    assert hashlib.sha256(content).hexdigest() == pointer["sha256"]
    return json.loads(content)

def complete(day=DAY):
    compact = day.replace("-", "")
    margin = margin_payload(compact, [margin_row("2330", "測試", 30000, 30500, 100, 90)])
    margin["tables"][0]["data"] = [["融資金額(仟元)", "0", "0", "0", "0", "200000000"],
                                   ["融資(交易單位)", "0", "0", "0", "0", "5000000"],
                                   ["融券(交易單位)", "0", "0", "0", "0", "200000"]]
    futures = ("日期,商品名稱,身份別,多空未平倉口數淨額\n" + day.replace("-", "/") + ",臺股期貨,外資,-30000\n" + day.replace("-", "/") + ",小型臺指期貨,外資,-99999\n").encode("cp950")
    return {("foreign", day): foreign(day), ("futures", day): futures, ("margin", day): margin,
            ("t86", day): t86_json(day=compact, rows=[t86_row("2330", "測試", 5_000_000, -300_000)]),
            ("quotes", day): mi_index(compact, [quote_row("2330", "測試", 50_000_000_000, "1000.00")])}


class IndependentChipsTest(unittest.TestCase):
    def test_aggregate_can_publish_before_t86_without_touching_market_state(self):
        store = Store()
        store.items["state/manifest.json"] = b"market must stay identical"
        network = Network({("foreign", DAY): foreign()})
        result = run_update(DAY, store, fetcher=network, recent_days=1)
        self.assertTrue(result["published"])
        self.assertTrue(result["changed"])
        self.assertEqual(result["sources"]["foreign"]["status"], "ready")
        self.assertEqual(result["sources"]["details"]["status"], "waiting")
        snap = current(store)
        self.assertEqual(snap["chips"]["foreign"], [{"date": DAY, "net_billion": -491.81, "trust_billion": 230.51}])
        self.assertEqual(snap["detail"]["days"], [])
        self.assertTrue(all(key.startswith("chips/") for key in store.puts))
        self.assertEqual(store.puts[-1], "chips/current.json")
        self.assertEqual(store.get("state/manifest.json"), b"market must stay identical")
        ref = snap["records"]["foreign"][DAY]["raw"][0]
        self.assertEqual(hashlib.sha256(store.get(ref["key"])).hexdigest(), ref["sha256"])
        self.assertTrue(ref["fetched_at_utc"])
        self.assertEqual(ref["url"], "https://official.test/foreign")

    def test_all_current_sources_malformed_is_not_a_successful_run(self):
        for dry in ([], ['--dry-run']):
            store = Store()
            network = Network({key: b'broken' for key in complete()})
            with redirect_stdout(io.StringIO()) as output:
                code = main(['--date', DAY, *dry], store=store, fetcher=network)
            self.assertEqual(code, 1)
            report = json.loads(output.getvalue())
            self.assertEqual(report['status'], 'invalid')
            self.assertFalse(report['published'])
            self.assertIsNone(store.get('chips/current.json'))

    def test_truncated_futures_csv_isolated_at_cli_so_valid_aggregate_still_publishes(self):
        # 獨立Standards審查短fixture：欄名完整，末列少淨口數，不得整批變成sources={}。
        truncated = ("日期,商品名稱,身份別,多空未平倉口數淨額\n"
                     "2026/11/26,臺股期貨,外資\n").encode("cp950")
        for dry_run in (False, True):
            with self.subTest(dry_run=dry_run):
                store = Store()
                network = Network({("foreign", DAY): foreign(), ("futures", DAY): truncated})
                with redirect_stdout(io.StringIO()) as output:
                    code = main(["--date", DAY, *(["--dry-run"] if dry_run else [])], store=store, fetcher=network)
                report = json.loads(output.getvalue())
                self.assertEqual(code, 0)
                self.assertEqual(report["sources"]["foreign"]["status"], "ready")
                self.assertEqual(report["sources"]["futures"]["status"], "invalid")
                self.assertEqual(report["published"], not dry_run)
                self.assertEqual(report["status"], "dry-run" if dry_run else "partial")
                self.assertGreater(len(network.calls), 2, "壞期貨不能截斷獨立來源檢查")
                if dry_run:
                    self.assertEqual(store.puts, [])
                else:
                    self.assertEqual(current(store)["chips"]["foreign"][-1]["net_billion"], -491.81)
                    self.assertEqual(current(store)["chips"]["futures"], [])

    def test_same_day_details_margin_and_txf_can_arrive_later_with_existing_units(self):
        store = Store()
        run_update(DAY, store, fetcher=Network({("foreign", DAY): foreign()}), recent_days=1)
        first = store.get("chips/current.json")
        result = run_update(DAY, store, fetcher=Network(complete()), recent_days=1)
        self.assertTrue(result["published"])
        self.assertEqual(result["status"], "ready")
        self.assertNotEqual(store.get("chips/current.json"), first)
        snap = current(store)
        self.assertEqual(snap["chips"]["futures"], [{"date": DAY, "net_contracts": -30000}], "空單只用TXF淨口數，不加小台")
        self.assertEqual(snap["chips"]["margin"][0]["margin_balance_billion"], 2000.0)
        self.assertEqual(snap["chips"]["margin"][0]["short_units"], 200000)
        detail = snap["detail"]["by_date"][DAY]
        self.assertEqual(detail["foreign_buy"][0]["foreign_billion"], 50.0)
        self.assertEqual(detail["foreign_buy"][0]["foreign_lots"], 5000)
        self.assertEqual(detail["trust_sell"][0]["trust_billion"], -3.0)
        self.assertEqual(detail["margin_up"][0]["margin_change"], 500)
        self.assertEqual(snap["detail"]["current"]["dates"]["foreign"], DAY)

    def test_retries_are_idempotent_revisions_replace_same_day_and_failed_sources_keep_success(self):
        store, network = Store(), Network(complete())
        run_update(DAY, store, fetcher=network, recent_days=1)
        first = store.get("chips/current.json")
        puts = len(store.puts)
        repeat = run_update(DAY, store, fetcher=network, recent_days=1)
        self.assertFalse(repeat["published"])
        self.assertFalse(repeat["changed"])
        self.assertEqual(len(store.puts), puts)
        bodies = complete()
        bodies[("foreign", DAY)] = foreign(net=-50_000_000_000)
        revision = run_update(DAY, store, fetcher=Network(bodies), recent_days=1)
        self.assertTrue(revision["published"])
        self.assertNotEqual(store.get("chips/current.json"), first)
        self.assertEqual(current(store)["chips"]["foreign"][-1]["net_billion"], -500)
        last = store.get("chips/current.json")
        failure = run_update(DAY, store, fetcher=Network(), recent_days=1)
        self.assertFalse(failure["published"])
        self.assertEqual(store.get("chips/current.json"), last)
        self.assertEqual(failure["sources"]["foreign"]["status"], "waiting")
        self.assertEqual(failure["sources"]["foreign"]["last_success_date"], DAY)

    def test_changed_official_metadata_without_content_change_does_not_republish(self):
        store = Store()
        run_update(DAY, store, fetcher=Network(complete()), recent_days=1)
        before = store.get("chips/current.json")
        bodies = complete()
        bodies[("foreign", DAY)]["notes"] = ["同數字的新來源註記"]
        report = run_update(DAY, store, fetcher=Network(bodies), recent_days=1)
        self.assertFalse(report["published"])
        self.assertFalse(report["changed"])
        self.assertEqual(store.get("chips/current.json"), before)

    def test_corrupt_retained_raw_blocks_publication_even_when_retries_are_unchanged(self):
        store = Store()
        run_update(DAY, store, fetcher=Network(complete()), recent_days=1)
        snap = current(store)
        before = store.get("chips/current.json")
        raw_key = snap["records"]["foreign"][DAY]["raw"][0]["key"]
        store.items[raw_key] = b"corrupt"
        puts = len(store.puts)
        with self.assertRaises(StateIntegrityError):
            run_update(DAY, store, fetcher=Network(complete()), recent_days=1)
        self.assertEqual(store.get("chips/current.json"), before)
        self.assertEqual(len(store.puts), puts)

    def test_malformed_margin_detail_cannot_block_valid_aggregate_and_futures(self):
        store = Store()
        bodies = complete()
        bodies[("margin", DAY)]["tables"][1]["data"] = [["2330", "缺欄位"]]
        bodies[("quotes", DAY)]["tables"][1]["data"] = [["2330", "缺欄位"]]
        report = run_update(DAY, store, fetcher=Network(bodies), recent_days=1)
        self.assertTrue(report["published"])
        self.assertEqual(report["sources"]["margin"]["status"], "invalid")
        self.assertEqual(report["sources"]["details"]["status"], "invalid")
        self.assertEqual(current(store)["chips"]["foreign"][-1]["net_billion"], -491.81)
        self.assertEqual(current(store)["chips"]["futures"][-1]["net_contracts"], -30000)

    def test_nonfinite_price_or_margin_cannot_poison_other_ready_sources(self):
        store = Store()
        bodies = complete()
        bodies[("margin", DAY)]["tables"][1]["data"][0][6] = "NaN"
        bodies[("quotes", DAY)]["tables"][1]["data"][0][8] = "Infinity"
        report = run_update(DAY, store, fetcher=Network(bodies), recent_days=1)
        self.assertTrue(report["published"])
        self.assertEqual(report["sources"]["margin"]["status"], "invalid")
        self.assertEqual(report["sources"]["details"]["status"], "invalid")
        self.assertEqual(current(store)["chips"]["foreign"][-1]["net_billion"], -491.81)

    def test_valid_t86_raw_is_retained_even_when_same_day_quotes_are_not_ready(self):
        store = Store()
        bodies = {("t86", DAY): complete()[("t86", DAY)]}
        report = run_update(DAY, store, fetcher=Network(bodies), recent_days=1)
        self.assertFalse(report["published"])
        self.assertIsNone(store.get("chips/current.json"))
        sha = hashlib.sha256(bodies[("t86", DAY)]).hexdigest()
        self.assertEqual(store.get(f"chips/raw/{sha}"), bodies[("t86", DAY)])
        meta = json.loads(store.get(f"chips/raw/{sha}.meta.json"))
        self.assertEqual(meta["sha256"], sha)
        self.assertEqual(meta["url"], "https://official.test/t86")
        self.assertTrue(meta["fetched_at_utc"])
        puts = len(store.puts)
        run_update(DAY, store, fetcher=Network(bodies), recent_days=1)
        self.assertEqual(len(store.puts), puts)

    def test_wrong_dates_and_yesterday_prices_do_not_promote_but_txf_can_publish(self):
        store = Store()
        bodies = complete()
        bodies[("foreign", DAY)] = foreign("2026-11-25")
        bodies[("quotes", DAY)]["date"] = "20261125"
        bodies[("margin", DAY)]["date"] = "20261125"
        report = run_update(DAY, store, fetcher=Network(bodies), recent_days=1)
        self.assertTrue(report["published"])
        self.assertEqual(report["sources"]["foreign"]["status"], "invalid")
        self.assertEqual(report["sources"]["details"]["status"], "invalid")
        self.assertEqual(report["sources"]["margin"]["status"], "invalid")
        snap = current(store)
        self.assertEqual(snap["chips"]["foreign"], [])
        self.assertEqual(snap["chips"]["margin"], [])
        self.assertEqual(snap["chips"]["futures"][-1]["net_contracts"], -30000)
        self.assertFalse(snap["detail"]["by_date"].get(DAY, {}).get("foreign_buy"))

    def test_dry_run_cli_has_zero_puts_and_machine_readable_result_file(self):
        store = Store()
        with tempfile.TemporaryDirectory() as directory, redirect_stdout(io.StringIO()) as output:
            path = Path(directory) / "result.json"
            with patch("chips_update.R2Store.from_env", side_effect=AssertionError("不可讀正式設定")):
                code = main(["--date", DAY, "--dry-run", "--result-file", str(path)], store=store, fetcher=Network(complete()))
            self.assertEqual(code, 0)
            result = json.loads(path.read_bytes())
            self.assertEqual(result["status"], "dry-run")
            self.assertFalse(result["published"])
            self.assertTrue(result["changed"])
            self.assertEqual(json.loads(output.getvalue()), result)
        self.assertEqual(store.puts, [])
        self.assertEqual(store.items, {})

    def test_pointer_and_snapshot_write_failures_preserve_last_success(self):
        for failing in ("snapshot", "pointer", "readback"):
            with self.subTest(failing=failing):
                store = Store()
                run_update(DAY, store, fetcher=Network(complete()), recent_days=1)
                before = store.get("chips/current.json")
                original_put = store.put
                def fail(key, content):
                    if (failing == "snapshot" and key.startswith("chips/snapshots/")) or (failing == "pointer" and key == "chips/current.json"):
                        raise OSError("fake write failure")
                    original_put(key, b"corrupt" if failing == "readback" and key.startswith("chips/snapshots/") else content)
                store.put = fail
                bodies = complete()
                bodies[("foreign", DAY)] = foreign(net=-50_000_000_000)
                with self.assertRaises((OSError, StateIntegrityError)):
                    run_update(DAY, store, fetcher=Network(bodies), recent_days=1)
                self.assertEqual(store.get("chips/current.json"), before)
                self.assertEqual(current(store)["chips"]["foreign"][-1]["net_billion"], -491.81)

    def test_recent_late_source_is_recovered_without_refetching_completed_old_sources(self):
        store = Store()
        yesterday = "2026-11-25"
        run_update(yesterday, store, fetcher=Network({("foreign", yesterday): foreign(yesterday)}), recent_days=1)
        bodies = {**complete(), **complete(yesterday)}
        network = Network(bodies)
        result = run_update(DAY, store, fetcher=network, recent_days=2)
        self.assertTrue(result["published"])
        self.assertNotIn(("foreign", yesterday), network.calls)
        self.assertIn(("t86", yesterday), network.calls)
        self.assertIn(yesterday, current(store)["detail"]["days"])
        self.assertEqual(current(store)["detail"]["current"]["dates"]["foreign"], DAY)
        puts = len(store.puts)
        with self.assertRaises(StateIntegrityError):
            run_update(yesterday, store, fetcher=Network(complete(yesterday)), recent_days=1)
        self.assertEqual(len(store.puts), puts)

    def test_dry_run_stop_is_failure_with_safe_origin_and_skipped_sources(self):
        from logs.fetch_analysis_data import FetchStopped
        for preexisting in (False, True):
            with self.subTest(preexisting=preexisting):
                store = Store()
                if preexisting:
                    run_update(DAY, store, fetcher=Network(complete()), recent_days=1)
                previous = dict(store.items)
                network = Network(complete())
                calls = []
                def fetch(kind, day):
                    calls.append((kind, day))
                    if kind == "futures":
                        raise FetchStopped("官方端點回傳 HTTP 429，依規則停止：https://official.test/?sensitive=123")
                    return network(kind, day)
                with redirect_stdout(io.StringIO()) as output:
                    code = main(["--date", DAY, "--dry-run"], store=store, fetcher=fetch)
                report = json.loads(output.getvalue())
                self.assertEqual((code, report["status"]), (1, "stopped"))
                self.assertEqual(report["stop"], {"request": "futures", "data_date": DAY, "reason": "http-429"})
                self.assertEqual(report["sources"]["margin"]["status"], "not-attempted")
                self.assertEqual(calls, [("foreign", DAY), ("futures", DAY)])
                self.assertNotIn("sensitive", output.getvalue())
                self.assertEqual(store.items, previous)

    def test_rate_limit_stops_further_requests_preserving_prior_data(self):
        store = Store()
        run_update(DAY, store, fetcher=Network(complete()), recent_days=1)
        before = store.get("chips/current.json")
        calls = []
        def limited(kind, day):
            calls.append((kind, day))
            return SimpleNamespace(status=429, content=b"rate limited", url="https://official.test/")
        report = run_update(DAY, store, fetcher=limited)
        self.assertEqual(report["status"], "stopped")
        self.assertEqual(len(calls), 1)
        self.assertEqual(store.get("chips/current.json"), before)
        self.assertFalse(report["published"])


class SharedInstitutionalParserTest(unittest.TestCase):
    def test_single_day_preserves_twd_units_and_refuses_wrong_or_missing_source_date(self):
        from logs.build_analysis_data import parse_institutional
        row = parse_institutional(foreign(), DAY)
        self.assertEqual(row["foreign"]["net"], -49_181_133_625)
        self.assertEqual(row["trust"]["net"], 23_050_693_269)
        self.assertEqual(row["dealer"]["net"], 12_865_149_781)
        for invalid in (foreign("2026-11-25"), {k: v for k, v in foreign().items() if k != "date"}):
            with self.assertRaises(AssertionError):
                parse_institutional(invalid, DAY)

    def test_original_120_day_loader_keeps_its_historical_assertions(self):
        from logs import build_analysis_data as ba
        cutoff = date(2026, 11, 5)
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            folder = root / "institutional"
            folder.mkdir()
            for offset in range(120):
                stamp = cutoff - timedelta(days=offset)
                body = foreign(stamp.isoformat(), net=-102460621838 if stamp == cutoff else -100000000)
                (folder / f"bfi82u-{stamp:%Y%m%d}.json").write_text(json.dumps({"data": body}), encoding="utf-8")
            with patch.object(ba, "SNAPSHOT_ROOT", root), patch.object(ba, "CUTOFF", cutoff):
                rows, paths = ba.load_institutional()
                self.assertEqual(len(rows), 120)
                self.assertEqual(len(paths), 120)
                self.assertEqual(rows[-1]["date"], "2026-11-05")
                self.assertEqual(rows[-1]["foreign"]["net"], -102460621838)
                (folder / "bfi82u-20261105.json").write_text(json.dumps({"data": foreign("2026-11-05")}), encoding="utf-8")
                with self.assertRaisesRegex(AssertionError, "外資淨額不符"):
                    ba.load_institutional()

if __name__ == "__main__":
    unittest.main()
