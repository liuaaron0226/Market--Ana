import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { actionPlanV2Visible, policyForViewer, releasePolicy } from "../lib/release-policy.js";
import { handle } from "../lib/gate.js";
import { fakeD1, makeIssuer, claims, fetchJwks, TEAM, MAIN_AUD, APPLY_AUD, OWNER } from "./helpers.js";

const EXAMPLE = JSON.parse(readFileSync(new URL("./fixtures/stock-analysis-v2.example.json", import.meta.url), "utf8"));
const SAMPLE_PLAN = {
  version: "action-plan/v2",
  as_of: "2026-11-06",
  close: 1050,
  day_chg_pct: 2.4,
  score: 84,
  regime: { code: "BULL_TREND", label: "多頭主升", tone: "bull", exposure_min_pct: 80, exposure_max_pct: 100, risk_per_trade_pct: 2.0, stop_mode: "close_confirm", stop_mode_label: "收盤確認（防盤中洗盤）", reentry_enabled: true },
  flat: { action_code: "BREAKOUT_BUY", action_label: "突破買進", tone: "buy", headline: "帶量突破強勢格局", position_pct: 22 },
  holding: { action_code: "HOLD_TRAIL", action_label: "續抱・移動停利", tone: "hold", headline: "續抱讓利潤奔跑", trailing_stop: 1015 },
  levels: { entry_low: 1035, entry_high: 1060, breakout_trigger: 1065, stop_loss: 990, stop_risk_pct: 5.7, emergency_stop: 960, reentry_trigger: 1005, target1: 1150, target2: 1230, trailing_stop: 1015, no_resistance_above: true, target_mode: "blue_sky_trailing", target_note: "藍天移動停利", rr_ratio: 1.8, atr14: 28, atr_pct: 2.6 },
  scenarios: [],
  pillars: [],
};

test("未核定的新策略不跟著會員版自動開放，個股與策略選股共用關卡", () => {
  const env = { MARKET_ANA_RESEARCH_V2: "approved" };
  for (const role of [false, true]) {
    assert.equal(actionPlanV2Visible(env, role), false);
    assert.equal(actionPlanV2Visible({MARKET_ANA_ACTION_PLAN_V2: "owner"}, role), false);
    assert.equal(actionPlanV2Visible({...env, MARKET_ANA_ACTION_PLAN_V2: "all"}, role), false);
  }
  const review = {...env, MARKET_ANA_ACTION_PLAN_V2: "owner"};
  assert.equal(actionPlanV2Visible(review,true), true);
  assert.equal(actionPlanV2Visible(review,false), false);
  assert.equal(releasePolicy(env).features.action_plan_v2, undefined);
  assert.equal(policyForViewer(releasePolicy(review),false,review).features.action_plan_v2, undefined);
});

test("gate.js 依 actionPlanV2Visible 保留或移除 /api/stocks/:code/analysis 的 action_plan", async () => {
  const issuer = await makeIssuer();
  const baseEnv = { DB: fakeD1(), TEAM_DOMAIN: TEAM, MAIN_AUD, APPLY_AUD, OWNER_EMAIL: OWNER };
  const stockPack = {
    as_of: "2026-11-06",
    analysis_schema: "stock-analysis/v2",
    results: { "2330": { ...EXAMPLE, code: "2330", name: "台積電", action_plan: SAMPLE_PLAN } },
  };
  const deps = { fetchImpl: fetchJwks(issuer.jwks), marketPack: { version: "v1", overview: {}, details: {} }, stockPack, now: () => Date.parse("2026-11-07T10:00:05Z") };
  const h = new Headers({ "cf-access-jwt-assertion": await issuer.sign(claims(OWNER)) });

  const openRes = await handle(new Request("https://market-ana.pages.dev/api/stocks/2330/analysis", { headers: h }), { ...baseEnv, MARKET_ANA_RESEARCH_V2: "approved", MARKET_ANA_ACTION_PLAN_V2: "owner" }, async () => new Response("ok"), deps);
  assert.equal(openRes.status, 200);
  const openJson = await openRes.json();
  assert.equal(openJson.action_plan?.version, "action-plan/v2");
  assert.equal(openJson.action_plan?.flat?.action_code, "BREAKOUT_BUY");

  const offRes = await handle(new Request("https://market-ana.pages.dev/api/stocks/2330/analysis", { headers: h }), { ...baseEnv, MARKET_ANA_RESEARCH_V2: "approved", MARKET_ANA_ACTION_PLAN_V2: "off" }, async () => new Response("ok"), deps);
  const offJson = await offRes.json();
  assert.equal(offJson.action_plan, undefined);
});

test("stock-playbook.js 盤中即時觸發判定邏輯涵蓋停損、斷路、進場區、突破與達標", () => {
  const code = readFileSync(new URL("../../web/v2/stock-playbook.js", import.meta.url), "utf8");
  const sandbox = { window: {}, document: {}, fetch: () => Promise.resolve({ ok: false }) };
  vm.runInNewContext(code, sandbox);
  const { evaluateIntradayStatus } = sandbox.window.stockPlaybook;

  assert.equal(evaluateIntradayStatus(SAMPLE_PLAN, 955, 1.5).tone, "danger");
  assert.match(evaluateIntradayStatus(SAMPLE_PLAN, 955, 1.5).text, /斷路警戒/);
  assert.equal(evaluateIntradayStatus(SAMPLE_PLAN, 988, 1.2).tone, "danger");
  assert.match(evaluateIntradayStatus(SAMPLE_PLAN, 988, 1.2).text, /停損警戒/);
  assert.equal(evaluateIntradayStatus(SAMPLE_PLAN, 1045, 1.1).tone, "buy");
  assert.match(evaluateIntradayStatus(SAMPLE_PLAN, 1045, 1.1).text, /進入進場區/);
  assert.equal(evaluateIntradayStatus(SAMPLE_PLAN, 1070, 1.8).tone, "buy");
  assert.match(evaluateIntradayStatus(SAMPLE_PLAN, 1070, 1.8).text, /突破觸發/);
  assert.equal(evaluateIntradayStatus(SAMPLE_PLAN, 1160, 1.6).tone, "warn");
  assert.match(evaluateIntradayStatus(SAMPLE_PLAN, 1160, 1.6).text, /達標提示/);
});
