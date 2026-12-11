"""獨立籌碼發布：只寫 chips/，不重建市場、不寫 D1、不呼叫 AI。

CLI: python -X utf8 chips_update.py --date YYYY-MM-DD [--dry-run] [--result-file PATH]
run_update 使用 store.get/put 與 fetcher(kind, day) 接縫；排程須以 chips-state-write 序列化。
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import io
import json
import math
import re
import tempfile
from contextlib import redirect_stdout
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

from cloud.market_pack_daily import _run_script
from foreign_futures import NotContractsCsv, parse_contracts_csv
from listed_institutional import parse_t86_json
from logs.build_analysis_data import parse_institutional
from state_sync import R2Store, StateIntegrityError, require_iso_date
from trading_days import is_trading_day, known_holidays

ROOT = Path(__file__).resolve().parent
CURRENT = "chips/current.json"
SOURCES = ("foreign", "futures", "margin", "details")
MAX_RAW_BYTES = 8 * 1024 * 1024
KEEP_DAYS = 60


class NotPublished(ValueError):
    pass


class StopRequests(RuntimeError):
    def __init__(self, kind, day, reason):
        super().__init__(reason)
        self.summary = {"request": kind, "data_date": day, "reason": reason}


def _json(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")


def _sha(content):
    return hashlib.sha256(content).hexdigest()


def load_snapshot(store):
    content = store.get(CURRENT)
    if content is None:
        return None
    pointer = json.loads(content)
    sha = pointer.get("sha256", "")
    if (pointer.get("schema") != "chips-current/v1" or len(sha) != 64 or
            any(c not in "0123456789abcdef" for c in sha) or pointer.get("key") != f"chips/snapshots/{sha}.json"):
        raise StateIntegrityError("籌碼指標格式不符")
    content = store.get(pointer["key"])
    if content is None or _sha(content) != sha:
        raise StateIntegrityError("籌碼快照 SHA 不符")
    snapshot = json.loads(content)
    require_iso_date(snapshot.get("data_date"), "快照日期")
    if snapshot.get("schema") != "chips-snapshot/v1" or snapshot["data_date"] != pointer.get("data_date"):
        raise StateIntegrityError("籌碼快照日期不符")
    if not isinstance(snapshot.get("records"), dict) or set(snapshot["records"]) != set(SOURCES):
        raise StateIntegrityError("籌碼來源紀錄格式不符")
    for records in snapshot["records"].values():
        if not isinstance(records, dict) or len(records) > KEEP_DAYS:
            raise StateIntegrityError("籌碼來源紀錄數不符")
        for day, record in records.items():
            require_iso_date(day, "來源日期")
            if day > snapshot["data_date"] or not isinstance(record.get("raw"), list) or not record["raw"]:
                raise StateIntegrityError("籌碼來源紀錄日期不符")
            for ref in record["raw"]:
                sha = ref.get("sha256", "")
                if len(sha) != 64 or any(c not in "0123456789abcdef" for c in sha) or ref.get("key") != f"chips/raw/{sha}":
                    raise StateIntegrityError("籌碼原件索引不符")
    return snapshot


def _immutable(store, key, content):
    old = store.get(key)
    if old is not None:
        if old != content:
            raise StateIntegrityError("不可變籌碼物件內容不符")
        return
    store.put(key, content)
    if store.get(key) != content:
        raise StateIntegrityError("籌碼物件讀回驗證失敗")


class OfficialFetcher:
    """沿既有官方 client 的限流／403、429及驗證頁即停；每請求至少5秒。"""
    def __init__(self):
        from logs.fetch_analysis_data import OfficialClient
        self.client = OfficialClient(5)

    def __call__(self, kind, day):
        compact = day.replace("-", "")
        urls = {"foreign": "https://www.twse.com.tw/fund/BFI82U",
                "margin": "https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN",
                "t86": "https://www.twse.com.tw/rwd/zh/fund/T86",
                "quotes": "https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX"}
        if kind == "futures":
            response = self.client.request("POST", "https://www.taifex.com.tw/cht/3/futContractsDateDown",
                                           data={"queryStartDate": day.replace("-", "/"), "queryEndDate": day.replace("-", "/"), "commodityId": "TXF"})
        else:
            params = {"date": compact, "response": "json"}
            if kind == "foreign":
                params = {"dayDate": compact, "type": "day", "response": "json"}
            elif kind in ("margin", "t86"):
                params["selectType"] = "ALL" if kind == "margin" else "ALLBUT0999"
            elif kind == "quotes":
                params["type"] = "ALLBUT0999"
            response = self.client.request("GET", urls[kind], params=params)
        return SimpleNamespace(status=response.status_code, content=response.content, url=response.url)


def _response(fetcher, kind, day):
    try:
        response = fetcher(kind, day)
    except (OSError, RuntimeError) as error:
        # OfficialClient 的例外含 URL／遠端訊息，公開回執只准輸出固定分類。
        from logs.fetch_analysis_data import FetchStopped
        from requests.exceptions import Timeout
        reason = "request-failed"
        if isinstance(error, (TimeoutError, Timeout)) or isinstance(error.__cause__, (TimeoutError, Timeout)):
            reason = "timeout"
        elif isinstance(error, FetchStopped):
            if match := re.match(r"官方端點回傳 HTTP ([45][0-9]{2})，", str(error)):
                reason = f"http-{match[1]}"
            elif str(error).startswith("官方端點出現驗證要求，"):
                reason = "verification-required"
        raise StopRequests(kind, day, reason) from error
    if response.status in (403, 429) or response.status >= 500:
        raise StopRequests(kind, day, f"http-{response.status}")
    if response.status != 200 or not isinstance(response.content, bytes) or len(response.content) > MAX_RAW_BYTES:
        raise ValueError("官方回應狀態／大小不符")
    prefix = response.content[:10000].decode("utf-8", errors="ignore").lower()
    if any(mark in prefix for mark in ("captcha", "驗證碼", "人機驗證", "access denied", "robot check")):
        raise StopRequests(kind, day, "verification-required")
    return response


def _payload(response, day):
    value = json.loads(response.content)
    if not isinstance(value, dict):
        raise ValueError("官方JSON格式不符")
    if value.get("stat") != "OK":
        if any(mark in str(value.get("stat", "")) for mark in ("沒有符合條件", "無資料", "查無")):
            raise NotPublished("尚未公布")
        raise ValueError("官方stat非OK")
    if value.get("date") != day.replace("-", ""):
        raise ValueError("來源日期不符")
    return value


def _ref(response):
    sha = _sha(response.content)
    return {"key": f"chips/raw/{sha}", "sha256": sha, "url": response.url,
            "fetched_at_utc": datetime.now(timezone.utc).isoformat()}


def _read_raw(ref, store, new_raw):
    content = new_raw.get(ref["key"])
    if content is None:
        content = store.get(ref["key"])
    if content is None or _sha(content) != ref["sha256"]:
        raise StateIntegrityError("籌碼原件 SHA 不符")
    return content


def _finite_or_missing(value):
    text = str(value).replace(",", "").strip()
    if text in ("", "--", "X", "-"):
        return True
    try:
        return math.isfinite(float(text))
    except ValueError:
        return False


def _fetch_source(kind, day, fetcher, raw, observations):
    def capture(response):
        ref = _ref(response)
        raw[ref["key"]] = response.content
        observations.setdefault(ref["key"], ref)
        return ref
    request_kind = "t86" if kind == "details" else kind
    response = _response(fetcher, request_kind, day)
    refs = [capture(response)]
    if kind == "futures":
        try:
            parsed = parse_contracts_csv(response.content, "TXF")
        except NotContractsCsv as error:
            # 期交所的無資料頁／空CSV不是零口。JSON假來源也可表達未公布。
            prefix = response.content[:100].decode("utf-8", errors="ignore")
            if prefix.startswith(("<", "{")):
                raise NotPublished("期貨尚未公布") from error
            raise
        except AttributeError as error:
            # csv.DictReader的截斷列會給None；舊parser對None.replace拋AttributeError。
            # 在來源adapter轉成可隔離的格式錯誤，不讓有效法人合計也整批失敗。
            raise ValueError("期貨CSV數值欄缺失") from error
        if day not in parsed:
            raise NotPublished("期貨尚未公布")
        row = {"date": day, "foreign_oi_net_contracts": parsed[day]}
    else:
        payload = _payload(response, day)
        if kind == "foreign":
            row = parse_institutional(payload, day)
        elif kind == "margin":
            summary = {r[0]: r for r in payload["tables"][0]["data"]}
            for label in ("融資金額(仟元)", "融資(交易單位)", "融券(交易單位)"):
                if len(summary[label]) < 6 or not str(summary[label][5]).replace(",", "").isdigit():
                    raise ValueError("信用交易合計欄位不符")
            table = next((t for t in payload.get("tables", []) if "融資融券彙總" in str(t.get("title"))), None)
            if table and (not isinstance(table.get("data"), list) or any(len(r) < 13 or any(not _finite_or_missing(r[i]) for i in (5, 6, 11, 12)) for r in table["data"])):
                raise ValueError("信用交易明細欄位不符")
            row = None
        else:
            if not parse_t86_json(response.content, day.replace("-", "")):
                raise NotPublished("逐檔法人尚未公布")
            quotes = _response(fetcher, "quotes", day)
            refs.append(capture(quotes))
            quote_payload = _payload(quotes, day)
            table = next((t for t in quote_payload.get("tables", []) if "每日收盤行情" in str(t.get("title"))), None)
            if not table or not table.get("data"):
                raise NotPublished("同日收盤行情尚未公布")
            required = {"證券代號", "證券名稱", "成交金額", "收盤價", "漲跌(+/-)", "漲跌價差"}
            if not required <= set(table.get("fields", [])) or any(len(r) < len(table["fields"]) for r in table["data"]):
                raise ValueError("同日行情欄位不符")
            numeric_indices = [table["fields"].index(name) for name in ("成交金額", "收盤價", "漲跌價差")]
            if any(not _finite_or_missing(r[i]) for r in table["data"] for i in numeric_indices):
                raise ValueError("同日行情數值不符")
            row = None
    return {"raw": refs, **({"row": row} if row is not None else {})}


def _save_wrapper(stage, folder, name, day, content):
    target = stage / folder / f"{name}-{day.replace('-', '')}.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(_json({"data": json.loads(content)}))


def _build_snapshot(records, store, raw, day):
    # 沿每日發布的原建置器：億元、仟元、股轉張、名單估值及連續天數不另寫算式。
    with tempfile.TemporaryDirectory(prefix="chips-stage-") as directory:
        stage = Path(directory)
        (stage / "web").mkdir()
        analysis = {"institutional": [records["foreign"][d]["row"] for d in sorted(records["foreign"])],
                    "futures": [records["futures"][d]["row"] for d in sorted(records["futures"])], "daily": [], "meta": {"cutoff_date": day}}
        (stage / "web/analysis-data.js").write_text("window.MARKET_ANALYSIS = " + _json(analysis).decode() + ";", encoding="utf-8")
        for kind, by_day in records.items():
            for stamp, record in by_day.items():
                contents = [_read_raw(ref, store, raw) for ref in record["raw"]]
                if kind == "margin":
                    _save_wrapper(stage, "data/market-snapshots/margin", "mi-margn", stamp, contents[0])
                    _save_wrapper(stage, "data/market-snapshots/stock-detail/margin", "margin", stamp, contents[0])
                elif kind == "details":
                    for name, content in zip(("t86", "quotes"), contents):
                        _save_wrapper(stage, f"data/market-snapshots/stock-detail/{name}", name, stamp, content)
        with redirect_stdout(io.StringIO()):
            _run_script(ROOT / "logs/build_chips_data.py", stage)
            _run_script(ROOT / "logs/build_stock_detail.py", stage)
        def read(name):
            text = (stage / "web" / name).read_text(encoding="utf-8")
            return json.loads(text.partition("=")[2].strip().rstrip(";"))
        chips, detail = read("chips-data.js"), read("detail-data.js")
    # 生成時間不參與內容版本；官方raw自身取得時間保留於 records。
    chips.pop("generated_at", None)
    detail.pop("generated_at", None)
    if not detail["days"]:
        detail["current"] = None
    return {"schema": "chips-snapshot/v1", "data_date": day, "records": records,
            "sources": {kind: {"latest_success_date": max(records[kind], default=None)} for kind in SOURCES},
            "chips": chips, "detail": detail}


def run_update(day, store, *, fetcher=None, dry_run=False, recent_days=5):
    """獨立來源更新；目前日每次再查以接同日修訂，最近缺源最多回看7曆日／5個平日。"""
    require_iso_date(day, "查詢日")
    if not 1 <= recent_days <= 5:
        raise ValueError("追補範圍必須是1到5")
    before = store.get(CURRENT)
    previous = load_snapshot(store)
    if previous and day < previous["data_date"]:
        raise StateIntegrityError("不能以舊查詢日回退籌碼快照")
    records = copy.deepcopy(previous["records"]) if previous else {kind: {} for kind in SOURCES}
    verified_raw = {}
    for by_day in records.values():
        for record in by_day.values():
            for ref in record["raw"]:
                if ref["key"] not in verified_raw:
                    verified_raw[ref["key"]] = _read_raw(ref, store, verified_raw)
    result = {"data_date": day, "status": "waiting", "published": False, "changed": False, "sources": {}, "catchup": []}
    fetcher = fetcher or OfficialFetcher()
    holidays = known_holidays(day)
    targets = [day]
    for offset in range(1, 10):
        earlier = date.fromisoformat(day) - timedelta(days=offset)
        if is_trading_day(earlier.isoformat(), holidays) and len(targets) < recent_days:
            targets.append(earlier.isoformat())
    raw, observations, stopped = {}, {}, False
    for stamp in targets:
        for kind in SOURCES:
            if stamp != day and stamp in records[kind]:
                continue
            status = {"data_date": stamp, "last_success_date": max(records[kind], default=None)}
            if stopped:
                status["status"] = "not-attempted"
            else:
                try:
                    record = _fetch_source(kind, stamp, fetcher, raw, observations)
                    old = records[kind].get(stamp)
                    # 相同官方bytes不改取得時間、不重發指標。
                    if not old or [r["sha256"] for r in old["raw"]] != [r["sha256"] for r in record["raw"]]:
                        records[kind][stamp] = record
                    status.update(status="ready", last_success_date=max(records[kind]))
                except NotPublished:
                    status["status"] = "waiting"
                except StopRequests as error:
                    stopped = True
                    result["stop"] = error.summary
                    status["status"] = "stopped"
                except (ValueError, KeyError, IndexError, TypeError, AssertionError):
                    status["status"] = "invalid"
            if stamp == day:
                result["sources"][kind] = status
            else:
                result["catchup"].append({"source": kind, **status})
    for kind in SOURCES:
        records[kind] = {d: records[kind][d] for d in sorted(records[kind])[-KEEP_DAYS:]}
    old_records = previous["records"] if previous else {kind: {} for kind in SOURCES}
    result["changed"] = records != old_records
    ready = all(day in records[kind] for kind in SOURCES)
    result["status"] = "ready" if ready else "partial" if any(day in records[kind] for kind in SOURCES) else "waiting"
    if stopped:
        result["status"] = "stopped"
    elif all(source['status'] == 'invalid' for source in result['sources'].values()):
        result['status'] = 'invalid'
    elif dry_run:
        result["status"] = "dry-run"
    result["observations"] = list(observations.values())
    if not dry_run:
        # 即使T86已到但同日價格還沒到，原件與來源證據也保留；不冒稱已發布名單。
        for key, content in raw.items():
            _immutable(store, key, content)
            meta_key = key + ".meta.json"
            meta = store.get(meta_key)
            if meta is None:
                _immutable(store, meta_key, _json(observations[key]))
            elif json.loads(meta).get("sha256") != _sha(content):
                raise StateIntegrityError("籌碼原件來源紀錄不符")
    if not result["changed"]:
        return result
    snapshot = _build_snapshot(records, store, {**verified_raw, **raw}, day)
    if previous and snapshot["chips"] == previous["chips"] and snapshot["detail"] == previous["detail"]:
        # 官方註記／格式換了但可發布內容相同，只留新原件，不重發內容版本。
        return {**result, "changed": False}
    if dry_run:
        return result
    # 任何既有raw損毀、內容寫入或讀回失敗均在current切換前停止。
    content = _json(snapshot)
    sha = _sha(content)
    key = f"chips/snapshots/{sha}.json"
    _immutable(store, key, content)
    if store.get(CURRENT) != before:
        raise StateIntegrityError("籌碼指標已由其他寫入者更新，保留新版並等待下輪")
    pointer = _json({"schema": "chips-current/v1", "key": key, "sha256": sha, "data_date": day})
    store.put(CURRENT, pointer)
    if store.get(CURRENT) != pointer:
        raise StateIntegrityError("籌碼指標讀回不符")
    return {**result, "published": True}


def main(argv=None, *, store=None, fetcher=None):
    parser = argparse.ArgumentParser(description="獨立更新已公布的籌碼來源")
    parser.add_argument("--date", required=True)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--result-file", type=Path)
    args = parser.parse_args(argv)
    try:
        report = run_update(args.date, store if store is not None else R2Store.from_env(), fetcher=fetcher, dry_run=args.dry_run)
        code = 1 if report["status"] in {"stopped", "invalid"} else 0
    except Exception as error:
        report = {"data_date": args.date, "status": "error", "published": False, "changed": False, "sources": {}, "error_type": type(error).__name__}
        code = 1
    if args.result_file:
        args.result_file.parent.mkdir(parents=True, exist_ok=True)
        args.result_file.write_bytes(_json(report) + b"\n")
    print(json.dumps(report, ensure_ascii=False))
    return code


if __name__ == "__main__":
    raise SystemExit(main())
