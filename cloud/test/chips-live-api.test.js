// 公開 gate.handle 接縫：合計先到，T86 名單晚到，不能受完整市場發布門阻擋。
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { handle } from "../lib/gate.js";
import { buildMarketPack } from "../lib/market-data.js";
import { mergeChipsPack } from "../lib/chips-live.js";
import { fakeD1, makeIssuer, claims, fetchJwks, TEAM, MAIN_AUD, APPLY_AUD, OWNER } from "./helpers.js";

const OLD = "2026-11-25", TODAY = "2026-11-26";
const BASE = {
  version: "base-25",
  overview: { version: "base-25", analysis: { meta: { generated_at: "2026-11-25T16:35:00+08:00" }, daily: [{ date: OLD, close: 27000 }] },
    chips: { foreign: [{ date: OLD, net_billion: 1, trust_billion: 2 }], futures: [], margin: [] },
    plain: { one_line: "昨日解讀", data_dates: { foreign: OLD } },
    current: { as_of: OLD, dates: { foreign: OLD, trust: OLD }, foreign_buy: [{ code: "2330", name: "測試", value: 1, streak: 1, capped: true }] },
    detailIndex: { days: [OLD] } },
  details: { [OLD]: { foreign: { foreign_buy: [{ code: "2330", name: "測試", foreign_billion: 1 }] }, trust: {} } },
};
function snapshot(extra = {}) {
  return { schema: "chips-snapshot/v1", data_date: TODAY,
    chips: { foreign: [{ date: TODAY, net_billion: -491.81, trust_billion: 230.51 }], futures: [], margin: [] },
    detail: { days: [], by_date: {}, current: null }, sources: {},
    // 原同日修訂行為的前置證據：來源16:30，比預設昨日base的新版本較晚。
    records: Object.fromEntries(["foreign", "futures", "margin", "details"].map((kind) => [kind,
      { [TODAY]: { raw: [{ fetched_at_utc: "2026-11-26T16:30:00+08:00" }] } },
    ])), ...extra };
}
function storeFor(body) {
  const bytes = Buffer.from(JSON.stringify(body));
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const key = `chips/snapshots/${sha256}.json`;
  const entries = new Map([["chips/current.json", Buffer.from(JSON.stringify({ schema: "chips-current/v1", key, sha256, data_date: body.data_date }))], [key, bytes]]);
  return { entries, reads: [], async get(key) {
    this.reads.push(key);
    const value = entries.get(key);
    return value === undefined ? null : { async arrayBuffer() { return Uint8Array.from(value).buffer; } };
  } };
}
let env, deps, issuer;
beforeEach(async () => {
  issuer = await makeIssuer();
  env = { DB: fakeD1(), TEAM_DOMAIN: TEAM, MAIN_AUD, APPLY_AUD, OWNER_EMAIL: OWNER, STATE: storeFor(snapshot()) };
  deps = { fetchImpl: fetchJwks(issuer.jwks), marketPack: structuredClone(BASE), now: () => Date.parse("2026-11-26T08:30:00Z") };
});
async function req(path, signed = true) {
  const headers = signed ? { "cf-access-jwt-assertion": await issuer.sign(claims(OWNER)) } : {};
  return handle(new Request(`https://market-ana.pages.dev${path}`, { headers }), env, async () => new Response("static"), deps);
}

// 與review短fixture相同時序：base 16:35，舊snapshot來源16:00；四種來源均覆蓋。
function revisionFixture(fetchedAt = "2026-11-26T16:00:00+08:00") {
  const chips = (value) => ({ foreign: [OLD, TODAY].map((date) => ({ date, net_billion: value, trust_billion: 2 })),
    futures: [OLD, TODAY].map((date) => ({ date, net_contracts: -value })),
    margin: [OLD, TODAY].map((date) => ({ date, margin_balance_billion: value, short_units: value })) });
  const detail = (value) => {
    const row = (field) => [{ code: "2330", name: "測試", [field]: value }];
    const by_date = Object.fromEntries([OLD, TODAY].map((date) => [date, {
      foreign_buy: row("foreign_billion"), foreign_sell: row("foreign_billion"), trust_buy: row("trust_billion"), trust_sell: row("trust_billion"),
      margin_up: row("margin_change"), margin_down: row("margin_change"), short_up: row("short_change"), short_down: row("short_change"), turnover_top: row("amount_billion"),
    }]));
    const current = { as_of: TODAY, days_available: 2, dates: { foreign: TODAY, trust: TODAY, margin: TODAY, short: TODAY, amount: TODAY } };
    for (const table of Object.keys(by_date[TODAY])) current[table] = [{ code: "2330", name: "測試", value, streak: 2, capped: true }];
    return { days: [OLD, TODAY], by_date, current };
  };
  const base = buildMarketPack({ analysis: { meta: { generated_at: "2026-11-26T16:35:00+08:00", cutoff_date: TODAY } },
    dashboard: {}, plain: {}, chips: chips(100), detail: detail(100) }, () => "base-1635");
  const records = Object.fromEntries(["foreign", "futures", "margin", "details"].map((kind) => [kind,
    Object.fromEntries([OLD, TODAY].map((date) => [date, { raw: [{ fetched_at_utc: fetchedAt }] }]))]));
  return { base, overlay: snapshot({ chips: chips(1), detail: detail(1), records }) };
}

test("16:35新base不能被16:00舊snapshot蓋回同日或歷史修訂，且版本穩定", async () => {
  const { base, overlay } = revisionFixture();
  deps.marketPack = base;
  env.STATE = storeFor(overlay);
  const response = await req("/api/market/overview");
  const body = await response.json();
  assert.deepEqual(body.chips, base.overview.chips);
  assert.deepEqual(body.current, base.overview.current);
  assert.equal(body.version, base.version);
  assert.equal(response.headers.get("x-data-version"), base.version);
  for (const kind of ["foreign", "trust", "margin", "short", "volume", "futures"]) {
    for (const date of [OLD, TODAY]) {
      const result = await req(`/api/market/detail?kind=${kind}&date=${date}&v=${base.version}`);
      assert.equal(result.status, 200);
      assert.deepEqual((await result.json()).tables, base.details[date][kind]);
    }
  }
});

test("來源或base修訂先後未知／相同時不覆寫已有同日資料", async () => {
  for (const missing of ["source", "base", "equal"]) {
    const { base, overlay } = revisionFixture(missing === "equal" ? "2026-11-26T16:35:00+08:00" : "2026-11-26T17:00:00+08:00");
    if (missing === "source") delete overlay.records;
    if (missing === "base") delete base.overview.analysis.meta.generated_at;
    const merged = await mergeChipsPack(base, overlay);
    assert.deepEqual(merged, base, missing);
  }
});

test("有來源證據較新的同日及歷史修訂仍可更新合計、details與current", async () => {
  const { base, overlay } = revisionFixture("2026-11-26T17:00:00+08:00");
  deps.marketPack = base;
  env.STATE = storeFor(overlay);
  const response = await req("/api/market/overview");
  const body = await response.json();
  assert.deepEqual(body.chips, overlay.chips);
  assert.equal(body.current.foreign_buy[0].value, 1);
  assert.equal(body.current.margin_up[0].value, 1);
  assert.notEqual(body.version, base.version);
  const old = await req(`/api/market/detail?kind=foreign&date=${OLD}&v=${body.version}`);
  assert.equal((await old.json()).tables.foreign_buy[0].foreign_billion, 1);
  const stale = await req(`/api/market/detail?kind=margin&date=${TODAY}&v=${base.version}`);
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).version, body.version);
});

test("先後未知仍可填缺日，但details有一份較舊依賴不可蓋已有同日名單", async () => {
  const { base, overlay } = revisionFixture("2026-11-26T17:00:00+08:00");
  overlay.records.details[TODAY].raw.push({ fetched_at_utc: "2026-11-26T16:00:00+08:00" });
  delete overlay.records.foreign;
  base.overview.chips.foreign = base.overview.chips.foreign.filter((r) => r.date !== OLD);
  delete base.details[OLD];
  base.overview.detailIndex.days = [TODAY];
  const merged = await mergeChipsPack(base, overlay);
  assert.equal(merged.overview.chips.foreign.find((r) => r.date === OLD).net_billion, 1);
  assert.equal(merged.overview.chips.foreign.find((r) => r.date === TODAY).net_billion, 100);
  assert.equal(merged.details[OLD].foreign.foreign_buy[0].foreign_billion, 1);
  assert.equal(merged.details[TODAY].foreign.foreign_buy[0].foreign_billion, 100);
  assert.equal(merged.overview.current.foreign_buy[0].value, 100);
  assert.notEqual(merged.version, base.version);
});

test("Python producer的真實snapshot/pointer bytes可以直接供公開API讀取", async () => {
  const code = "import json; from test_chips_update import Store, Network, complete, DAY; from chips_update import run_update; s=Store(); run_update(DAY,s,fetcher=Network(complete()),recent_days=1); p=s.get('chips/current.json'); print(json.dumps({'pointer':p.decode('utf-8'),'snapshot':s.get(json.loads(p)['key']).decode('utf-8')},ensure_ascii=False))";
  const produced = JSON.parse(execFileSync("python", ["-X", "utf8", "-c", code], { cwd: fileURLToPath(new URL("../../", import.meta.url)), encoding: "utf8" }));
  const pointer = JSON.parse(produced.pointer);
  env.STATE.entries.clear();
  env.STATE.entries.set("chips/current.json", Buffer.from(produced.pointer));
  env.STATE.entries.set(pointer.key, Buffer.from(produced.snapshot));
  const response = await req("/api/market/overview");
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.chips.foreign.at(-1).net_billion, -491.81);
  assert.equal(body.chips.margin.at(-1).margin_balance_billion, 2000);
  assert.equal(body.chips.futures.at(-1).net_contracts, -30000);
  assert.deepEqual(body.detailIndex.by_kind.foreign, [OLD, TODAY]);
  const detail = await req(`/api/market/detail?kind=foreign&date=${TODAY}&v=${body.version}`);
  assert.equal(detail.status, 200);
  assert.equal((await detail.json()).tables.foreign_buy[0].foreign_billion, 50);
  assert.doesNotMatch(JSON.stringify(body), /fetched_at_utc|chips\/raw\/|\"records\"/);
});

test("合計今日已公布、T86未公布：公開overview先回今日合計，保留昨日名單與行情", async () => {
  const response = await req("/api/market/overview");
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.chips.foreign.at(-1), { date: TODAY, net_billion: -491.81, trust_billion: 230.51 });
  assert.equal(body.current.dates.foreign, OLD);
  assert.deepEqual(body.analysis.daily, BASE.overview.analysis.daily);
  assert.equal(body.plain.one_line, "昨日解讀");
  assert.equal(body.plain.data_dates.foreign, OLD);
  assert.notEqual(body.version, BASE.version);
  assert.equal(response.headers.get("x-data-version"), body.version);
});

test("同日名單晚到與再修訂：overview、detail與409版本一致且欄位白名單不洩漏raw", async () => {
  const first = await (await req("/api/market/overview")).json();
  const detail = { days: [TODAY], by_date: { [TODAY]: { foreign_buy: [{ code: "2330", name: "測試", foreign_billion: 5, foreign_lots: 100, raw: "不公開" }], foreign_sell: [] } },
    current: { as_of: TODAY, dates: { foreign: TODAY }, foreign_buy: [{ code: "2330", name: "測試", value: 5, streak: 2, capped: true, secret: "不公開" }], foreign_sell: [] } };
  env.STATE = storeFor(snapshot({ detail, raw: "不公開" }));
  const response = await req("/api/market/overview");
  const body = await response.json();
  assert.notEqual(body.version, first.version);
  assert.equal(body.current.dates.foreign, TODAY);
  assert.deepEqual(body.detailIndex.days, [OLD, TODAY]);
  assert.equal(body.current.foreign_buy[0].value, 5);
  const stale = await req(`/api/market/detail?kind=foreign&date=${TODAY}&v=${first.version}`);
  assert.equal(stale.status, 409);
  assert.equal(stale.headers.get("x-data-version"), body.version);
  assert.equal((await stale.json()).version, body.version);
  const responseDetail = await req(`/api/market/detail?kind=foreign&date=${TODAY}&v=${body.version}`);
  assert.equal(responseDetail.headers.get("x-data-version"), body.version);
  assert.deepEqual((await responseDetail.json()).tables.foreign_buy, [{ code: "2330", name: "測試", foreign_billion: 5, foreign_lots: 100 }]);
  assert.doesNotMatch(JSON.stringify(body), /不公開|secret/);
  detail.by_date[TODAY].foreign_buy[0].foreign_billion = 6;
  detail.current.foreign_buy[0].value = 6;
  env.STATE = storeFor(snapshot({ detail }));
  const revised = await (await req("/api/market/overview")).json();
  assert.notEqual(revised.version, body.version);
  assert.equal(revised.current.foreign_buy[0].value, 6);
});

test("同日數字修訂也讓舊plain失效；日期相同不代表內容仍匹配", async () => {
  deps.marketPack.overview.chips.foreign = [{ date: TODAY, net_billion: 1, trust_billion: 2 }];
  deps.marketPack.overview.plain.data_dates = { foreign: TODAY, futures: TODAY, margin: TODAY };
  const body = await (await req("/api/market/overview")).json();
  assert.equal(body.plain.stale, true);
  assert.equal(body.plain.one_line, "昨日解讀", "保留原文字但明確標失效，不偽造新解讀");
});

test("期貨同日修訂也重算淨口數連續天數，不沿用舊current", async () => {
  deps.marketPack.overview.chips.futures = [{ date: OLD, net_contracts: -20000 }, { date: TODAY, net_contracts: -10000 }];
  deps.marketPack.overview.current.futures_short_growing_days = 0;
  env.STATE = storeFor(snapshot({ chips: { foreign: [], margin: [], futures: [{ date: TODAY, net_contracts: -30000 }] } }));
  const body = await (await req("/api/market/overview")).json();
  assert.equal(body.current.futures_short_growing_days, 1);
  assert.equal(body.current.futures_days_available, 1);
});

test("每日各kind索引獨立：融資/成交額已到，不能假稱外資名單可取", async () => {
  const detail = { days: [TODAY], by_date: { [TODAY]: { margin_up: [], margin_down: [], turnover_top: [{ code: "2330", name: "測試", amount_billion: 5, change_pct: 1 }] } }, current: null };
  env.STATE = storeFor(snapshot({ detail }));
  const body = await (await req("/api/market/overview")).json();
  assert.deepEqual(body.detailIndex.by_kind.foreign, [OLD]);
  assert.deepEqual(body.detailIndex.by_kind.margin, [TODAY]);
  assert.deepEqual(body.detailIndex.by_kind.volume, [TODAY]);
  assert.equal((await req(`/api/market/detail?kind=foreign&date=${TODAY}&v=${body.version}`)).status, 404);
});

test("無pointer回base；指標存在但讀取失敗、SHA/日期/格式毀損一律503，不默默回昨日", async () => {
  env.STATE = storeFor(snapshot());
  env.STATE.entries.delete("chips/current.json");
  assert.equal((await (await req("/api/market/overview")).json()).version, BASE.version);
  const cases = [
    () => ({ async get() { throw new Error("storage secret"); } }),
    () => { const s = storeFor(snapshot()); const k = [...s.entries.keys()][1]; s.entries.set(k, Buffer.from("{}")); return s; },
    () => { const s = storeFor(snapshot()); s.entries.delete([...s.entries.keys()][1]); return s; },
    () => storeFor(snapshot({ chips: { foreign: [{ date: "2026-02-30", net_billion: 1, trust_billion: 1 }] } })),
    () => storeFor(snapshot({ chips: { foreign: [{ date: TODAY, net_billion: "錯誤", trust_billion: 1 }] } })),
    () => storeFor(snapshot({ detail: { days: ["2026-13-01"], by_date: {}, current: null } })),
  ];
  for (const make of cases) {
    env.STATE = make();
    const r = await req("/api/market/overview");
    assert.equal(r.status, 503);
    assert.doesNotMatch(await r.text(), /storage secret|net_billion/);
  }
});

test("新部署base不被較舊快照壓回；拒絕存取者不讀R2", async () => {
  deps.marketPack.overview.chips.foreign.push({ date: "2026-11-27", net_billion: 90, trust_billion: 1 });
  deps.marketPack.overview.analysis.meta.generated_at = "2026-11-27T16:35:00+08:00";
  env.STATE = storeFor(snapshot());
  let response = await req("/api/market/overview", false);
  assert.equal(response.status, 401);
  assert.equal(env.STATE.reads.length, 0);
  response = await req("/api/market/overview");
  const body = await response.json();
  assert.equal(body.chips.foreign.at(-1).net_billion, 90);
  // 舊快照不是當日修訂來源，不能篡改新版base中已包含的同一天。
  deps.marketPack.overview.chips.foreign.splice(0, 0, { date: TODAY, net_billion: 100, trust_billion: 1 });
  const again = await (await req("/api/market/overview")).json();
  assert.equal(again.chips.foreign.find((r) => r.date === TODAY).net_billion, 100);
});
