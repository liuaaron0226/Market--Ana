// 每日更新的可靠觸發器：GitHub Actions 的 schedule 會延遲或略過（11-09、11-10 實際發生），
// 改由 Cloudflare Workers Cron Trigger 準時呼叫 GitHub workflow_dispatch。
// 每日更新只做觸發，不碰網站資料；GitHub token 只需要本 repo 的 Actions: write。
// 2026-11-16 起另外負責自選股關注的每分鐘雲端盯價（WATCH_CRON），那一段才綁網站的資料庫與報價、推播金鑰。
import { runWatchTick } from "../cloud/lib/watch-tick.js";
import { runDataHealthAlert, notifySchedulerFailure } from "../cloud/lib/data-health-alert.js";

const REPO = "liuaaron0226/Market--Ana";

// 自選股關注 F 票（本人 2026-11-16 選「加進 cron-trigger」）：台北 09:00–13:59 每分鐘一次（UTC 1–5 點），
// 交給 cloud/lib/watch-tick.js 盯關注股的觸發線、觸價就推播；13:30 之後與國定休市由那邊自己判斷不動作。
// 同一時段擴到 UTC 13 點，避免多佔第六個 Cron：盤中照舊盯價，盤後15:00–21:50每十分鐘只觸發籌碼薄更新。
// 只有盤中讀寫網站資料庫與 Fugle、推播；盤後不跑盯價或資料庫提醒。
export const WATCH_CRON = "* 1-13 * * MON-FRI";

// UTC「分 時」→ 要觸發的 workflow 與參數（台北時間＝UTC+8）。
// Workers 免費方案整個帳號最多 5 個時段，所以 wrangler.toml 把同一分的合成一行（30 3,7,8,10,12,22 與 0 6,10,15），
// 實際是哪一個小時由觸發時間決定，觸發時間和合併前完全相同。
// 星期欄位不放進鍵：Cloudflare 的星期是 1＝週日…7＝週六（和 GitHub／一般 cron 的 1＝週一不同），
// wrangler.toml 一律寫 MON-FRI；原本寫 1-5 實際是週日到週四，11-13（週五）整天沒觸發。
// slot 是送給 daily_update.py 的時段識別字串，必須和它的 RETRY_SLOTS 一字不差（那邊沿用 GitHub 的寫法）。
export const JOBS = {
  "30 7": { workflow: "daily-update.yml", slot: "30 7 * * 1-5", inputs: { dry_run: "false" } },    // 15:30
  "30 8": { workflow: "daily-update.yml", slot: "30 8 * * 1-5", inputs: { dry_run: "false" } },    // 16:30
  "0 10": { workflow: "daily-update.yml", slot: "0 10 * * 1-5", inputs: { dry_run: "false" } },    // 18:00
  "30 12": { workflow: "daily-update.yml", slot: "30 12 * * 1-5", inputs: { dry_run: "false" } },  // 20:30
  // 首頁「消息」（本人 2026-11-19）：午盤 11:30、收盤後 14:00。正式寫入仍要 MARKET_ANA_MARKET_NEWS_SCHEDULE=on。
  // 盤前 08:00 那一輪由 market-news.yml 接在公司重大訊息後面跑，不在這裡。
  "30 3": { workflow: "market-news.yml", slot: "30 3 * * 1-5", weekday: "MON-FRI", inputs: { slot: "midday", dry_run: "false" } }, // 11:30
  "0 6": { workflow: "market-news.yml", slot: "0 6 * * 1-5", weekday: "MON-FRI", inputs: { slot: "close", dry_run: "false" } },   // 14:00
  // 首頁「消息」加開三班（本人 2026-11-24，.scratch/market-news-night 票 01）：盤後 18:30、美股開盤 23:00 是台北週一到週五；
  // 美股收盤 06:30 是台北週二到週六＝UTC 前一天 22:30 的週一到週五（送出的日期是台北當天）。不另佔時段：併進「30 …」「0 …」那兩行。
  // 美股那兩班不看台股休市（market_news.py 的 --skip-closed 對它們不作用）；盤後那一班台股休市不跑。
  "30 10": { workflow: "market-news.yml", slot: "30 10 * * 1-5", weekday: "MON-FRI", inputs: { slot: "evening", dry_run: "false" } },  // 18:30
  "0 15": { workflow: "market-news.yml", slot: "0 15 * * 1-5", weekday: "MON-FRI", inputs: { slot: "us_open", dry_run: "false" } },    // 23:00
  "30 22": { workflow: "market-news.yml", slot: "30 22 * * 1-5", weekday: "MON-FRI", inputs: { slot: "us_close", dry_run: "false" } }, // 隔天 06:30
  // 公司重大訊息的每日原件（個股頁事實區塊 D 票，本人 2026-11-16）：官方快照只留前一天，所以每天都抓、含週末。
  "0 0": { workflow: "announcements.yml", slot: "0 0 * * *", inputs: {} },                         // 08:00
  // 晨間版大盤預測（本人 11-18 回報 K 線一直「漏記」）：GitHub 的 schedule 晚了 4～5 小時才跑，都過了 08:45 的期限，
  // 改由這裡準時觸發。台北週一至週五 07:20＝UTC 前一天 23:20（週日到週四）；送出的日期是台北的開盤日。
  // 休市日由 forecast_run.py 依證交所休市日曆判斷，不寫。自選股關注的晨間判斷接在它後面（watch-ledger 的 workflow_run）。
  "20 23": { workflow: "forecast-morning.yml", slot: "20 23 * * 0-4", weekday: "SUN-THU", inputs: { dry_run: "false" } },
};

// 台北日期（YYYY-MM-DD）：dispatch 一律帶日期，不讓 runner 自己猜。
export function taipeiDate(ms) {
  return new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

export async function dispatch(cron, scheduledTime, env, fetcher = fetch) {
  const [minute, hours] = String(cron).trim().split(/\s+/);
  const hour = hours?.includes(",") ? String(new Date(scheduledTime).getUTCHours()) : hours;
  const at = new Date(scheduledTime);
  const chipsTick = String(cron).trim() === WATCH_CRON
    && at.getUTCDay() >= 1 && at.getUTCDay() <= 5
    && at.getUTCHours() >= 7 && at.getUTCHours() <= 13 && at.getUTCMinutes() % 10 === 0;
  const job = chipsTick
    ? { workflow: "chips-update.yml", slot: "*/10 7-13 * * 1-5", inputs: { dry_run: "false" } }
    : JOBS[`${minute} ${hour}`];
  if (!job) return { skipped: cron };
  // Rollout: deploy the workflow input schema first, then this Worker (old schema rejects new inputs with 422).
  const body = { ref: "main", inputs: { ...job.inputs, date: taipeiDate(scheduledTime),
    trigger_source: "cloudflare-cron", trigger_slot: job.slot } };
  const response = await fetcher(
    `https://api.github.com/repos/${REPO}/actions/workflows/${job.workflow}/dispatches`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "market-ana-cron-trigger",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (response.status !== 204) {
    throw new Error(`GitHub dispatch ${job.workflow} 回 ${response.status}`);
  }
  return { dispatched: job.workflow, date: body.inputs.date };
}

// 資料更新狀態的推播提醒（2026-11-24）：搭在每一個觸發 GitHub 的時段上跑（免費方案 5 個時段都用完了，不另開），
// 和觸發互不影響——GitHub 回錯、權杖過期時照樣檢查，所以 GitHub 那邊整個停擺也會提醒。每分鐘盯價那一段不跑。
// 兩邊都跑完才看結果：任何一邊失敗（含資料庫寫不進去）都記成錯誤並丟出去，讓這次排程在 Cloudflare 上標成失敗，不當成功收掉。
export async function runScheduled(cron, scheduledTime, env, { fetcher = fetch, watchTick = runWatchTick, healthAlert = runDataHealthAlert } = {}) {
  // Cron 設定傳播期間可能仍送舊字串，盤中盯價不能因此中斷。
  if ([WATCH_CRON, "* 1-5 * * MON-FRI"].includes(String(cron).trim())) {
    const hour = new Date(scheduledTime).getUTCHours();
    if (hour >= 1 && hour <= 5) return watchTick(env, { now: () => scheduledTime });
    return dispatch(cron, scheduledTime, env, fetcher);
  }
  const [sent, health] = await Promise.allSettled([
    dispatch(cron, scheduledTime, env, fetcher),
    healthAlert(env, { now: () => scheduledTime }),
  ]);
  if (health.status === "rejected") console.error(JSON.stringify({ health_error: String(health.reason?.message || health.reason) }));
  if (sent.status === "rejected") throw sent.reason;
  if (health.status === "rejected") throw health.reason;
  return { ...sent.value, health: health.value };
}

export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runScheduled(controller.cron, controller.scheduledTime, env).then(
      result => console.log(JSON.stringify(result)),
      async error => {
        try { await notifySchedulerFailure(env, controller.scheduledTime); }
        catch { console.error("排程失敗通知無法送出"); }
        throw error;
      }
    ));
  },
};
