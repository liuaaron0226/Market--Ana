import assert from "node:assert/strict";
import test from "node:test";
import { runScheduled } from "./worker.js";

const TICK = "* 1-13 * * MON-FRI";
const env = { GITHUB_DISPATCH_TOKEN: "test-token" };

test("Cron設定傳播期間舊盯價時段仍可正常運作", async () => {
  let watched = 0;
  await runScheduled("* 1-5 * * MON-FRI", Date.parse("2026-11-26T02:00:00Z"), env, {
    watchTick: async () => { watched += 1; return { checked: 1 }; },
    healthAlert: async () => ({}),
    fetcher: async () => { throw new Error("unexpected dispatch"); },
  });
  assert.equal(watched, 1);
});

test("盤後十五點十分會獨立觸發籌碼補抓，不等十六點半整批日更", async () => {
  const calls = [];
  let watched = false;
  await runScheduled(TICK, Date.parse("2026-11-26T07:10:00Z"), env, {
    fetcher: async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return { status: 204 }; },
    watchTick: async () => { watched = true; return {}; },
    healthAlert: async () => ({}),
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /workflows\/chips-update\.yml\/dispatches$/);
  assert.equal(calls[0].body.inputs.date, "2026-11-26");
  assert.equal(calls[0].body.inputs.dry_run, "false");
  assert.equal(watched, false);
});

test("盤後每十分鐘只有薄更新，其他分鐘不跑盯價或提醒，收盤後不碰正式資料庫", async () => {
  for (const [time, expected] of [["06:59", 0], ["07:00", 1], ["07:09", 0], ["07:20", 1], ["13:50", 1], ["14:00", 0]]) {
    const calls = [];
    let sideEffects = 0;
    await runScheduled(TICK, Date.parse(`2026-11-26T${time}:00Z`), env, {
      fetcher: async (url) => { calls.push(url); return { status: 204 }; },
      watchTick: async () => { sideEffects += 1; return {}; },
      healthAlert: async () => { sideEffects += 1; return {}; },
    });
    assert.equal(calls.length, expected, time);
    assert.equal(sideEffects, 0, time);
    for (const url of calls) assert.match(url, /chips-update\.yml/);
  }
});

test("盤中盯價照舊，週末不補抓，dispatch失敗不可當成功", async () => {
  let watched = 0, calls = 0;
  const deps = {
    fetcher: async () => { calls += 1; return { status: 204 }; },
    watchTick: async () => { watched += 1; return { checked: 1 }; },
    healthAlert: async () => { throw new Error("unexpected health"); },
  };
  for (const time of ["01:00", "05:59"]) await runScheduled(TICK, Date.parse(`2026-11-26T${time}:00Z`), env, deps);
  assert.equal(watched, 2);
  assert.equal(calls, 0);
  await runScheduled(TICK, Date.parse("2026-11-28T07:10:00Z"), env, deps);
  assert.equal(calls, 0);
  await assert.rejects(runScheduled(TICK, Date.parse("2026-11-26T07:10:00Z"), env, {
    fetcher: async () => ({ status: 403 }),
  }), /403/);
});
