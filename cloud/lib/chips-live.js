// 獨立籌碼覆層；只在已通過 gate 認證與限流的市場 API 接縫讀 STATE。
import { buildMarketPack } from "./market-data.js";
const CURRENT = "chips/current.json";
const digest = async (bytes) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (n) => n.toString(16).padStart(2, "0")).join("");
async function bytesOf(object) { return new Uint8Array(await object.arrayBuffer()); }
const decode = (bytes) => JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
const validDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const objectLike = (value) => value && typeof value === "object" && !Array.isArray(value);
function validateSnapshot(snapshot) {
  if (!objectLike(snapshot) || snapshot.schema !== "chips-snapshot/v1" || !validDate(snapshot.data_date) || !objectLike(snapshot.chips) || !objectLike(snapshot.detail)) throw new Error("籌碼快照格式不符");
  const checkDate = (d) => { if (!validDate(d) || d > snapshot.data_date) throw new Error("籌碼來源日期不符"); };
  for (const [kind, columns] of Object.entries({ foreign: ["net_billion", "trust_billion"], futures: ["net_contracts"], margin: ["margin_balance_billion", "short_units"] })) {
    const rows = snapshot.chips[kind];
    if (!Array.isArray(rows) || rows.length > 120) throw new Error("籌碼序列格式不符");
    const seen = new Set();
    for (const row of rows) {
      checkDate(row?.date);
      if (seen.has(row.date) || columns.some((key) => typeof row[key] !== "number" || !Number.isFinite(row[key]))) throw new Error("籌碼數值不符");
      seen.add(row.date);
    }
  }
  const detail = snapshot.detail;
  if (!Array.isArray(detail.days) || !objectLike(detail.by_date) || detail.days.length > 120) throw new Error("籌碼明細格式不符");
  for (const day of detail.days) {
    checkDate(day);
    if (!objectLike(detail.by_date[day])) throw new Error("籌碼明細日期不符");
    for (const rows of Object.values(detail.by_date[day])) {
      if (!Array.isArray(rows) || rows.length > 10000 || rows.some((r) => !objectLike(r) || typeof r.code !== "string" || typeof r.name !== "string" || Object.values(r).some((v) => typeof v === "number" && !Number.isFinite(v)))) throw new Error("籌碼明細欄位不符");
    }
  }
  if (Object.keys(detail.by_date).some((d) => !detail.days.includes(d))) throw new Error("籌碼明細索引不符");
  if (detail.current != null) {
    if (!objectLike(detail.current) || !objectLike(detail.current.dates)) throw new Error("籌碼目前名單格式不符");
    for (const [kind, day] of Object.entries(detail.current.dates)) {
      if (day === null) continue;
      checkDate(day);
      const tables = TABLES[kind];
      if (!tables || !tables.every((table) => Array.isArray(detail.by_date[day]?.[table]))) throw new Error("籌碼目前名單日期不符");
      for (const table of tables) {
        const rows = detail.current[table];
        if (!Array.isArray(rows) || rows.some((r) => typeof r.code !== "string" || typeof r.name !== "string" || !Number.isFinite(r.value) || !Number.isInteger(r.streak) || typeof r.capped !== "boolean")) throw new Error("籌碼目前名單欄位不符");
      }
    }
  }
}

const snapshotCache = new WeakMap();

export async function loadChipsSnapshot(store) {
  if (!store) return null;
  const object = await store.get(CURRENT);
  if (object === null) return null;
  const pointer = decode(await bytesOf(object));
  if (pointer.schema !== "chips-current/v1" || !/^[a-f0-9]{64}$/.test(pointer.sha256) ||
      pointer.key !== `chips/snapshots/${pointer.sha256}.json`) throw new Error("籌碼指標格式不符");
  const cached = snapshotCache.get(store);
  if (cached && cached.sha === pointer.sha256 && cached.dataDate === pointer.data_date) {
    return cached.snapshot;
  }
  const content = await store.get(pointer.key);
  if (!content) throw new Error("籌碼快照不存在");
  const bytes = await bytesOf(content);
  if (await digest(bytes) !== pointer.sha256) throw new Error("籌碼快照 SHA 不符");
  const snapshot = decode(bytes);
  if (snapshot.data_date !== pointer.data_date) throw new Error("籌碼快照日期不符");
  validateSnapshot(snapshot);
  snapshotCache.set(store, { sha: pointer.sha256, dataDate: pointer.data_date, snapshot });
  return snapshot;
}

const latest = (rows) => (rows || []).reduce((d, r) => r.date > d ? r.date : d, "");
const TABLES = { foreign: ["foreign_buy", "foreign_sell"], trust: ["trust_buy", "trust_sell"], margin: ["margin_up", "margin_down"], short: ["short_up", "short_down"], amount: ["turnover_top"] };
const DETAIL_SOURCE = { foreign: "details", trust: "details", margin: "margin", short: "margin", volume: "details", futures: "details", amount: "details" };
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const revisionTime = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value)) ? Date.parse(value) : null;
function sourceTime(snapshot, source, day) {
  const refs = snapshot.records?.[source]?.[day]?.raw;
  if (!Array.isArray(refs) || !refs.length) return null;
  const times = refs.map((ref) => revisionTime(ref?.fetched_at_utc));
  // 合成名單的每份依賴都須證明較新，不能拿新價格的時間替舊T86背書。
  return times.some((t) => t === null) ? null : Math.min(...times);
}

export async function mergeChipsPack(base, snapshot) {
  if (!snapshot) return base;
  // 重用既有市場包的欄位允許清單，不把原件、來源全文或內部 records 外送。
  const clean = buildMarketPack({ analysis: {}, dashboard: {}, plain: {}, chips: snapshot.chips || {}, detail: snapshot.detail || {} }, () => "");
  const baseTime = revisionTime(base.overview.analysis?.meta?.generated_at);
  const canRevise = (source, day) => {
    const fetched = sourceTime(snapshot, source, day);
    return baseTime !== null && fetched !== null && fetched > baseTime;
  };
  let changed = false;
  const chips = { ...base.overview.chips };
  for (const kind of ["foreign", "futures", "margin"]) {
    const rows = new Map((chips[kind] || []).map((r) => [r.date, r]));
    for (const row of clean.overview.chips[kind]) {
      // 缺日可補；已有同一天（含歷史）的值只有來源時間確定較新才修訂。
      if (!rows.has(row.date) || canRevise(kind, row.date)) {
        if (!equal(rows.get(row.date), row)) changed = true;
        rows.set(row.date, row);
      }
    }
    chips[kind] = [...rows.values()].sort((a, b) => a.date.localeCompare(b.date));
  }
  const details = structuredClone(base.details);
  for (const [day, kinds] of Object.entries(clean.details)) {
    for (const [kind, tables] of Object.entries(kinds)) {
      if (!Object.keys(tables).length) continue;
      if (!Object.keys(details[day]?.[kind] || {}).length || canRevise(DETAIL_SOURCE[kind], day)) {
        if (!equal(details[day]?.[kind], tables)) changed = true;
        (details[day] ||= {})[kind] = tables;
      }
    }
  }
  const days = [...new Set([...(base.overview.detailIndex?.days || []), ...Object.keys(details)])].sort();
  let current = base.overview.current ? structuredClone(base.overview.current) : null;
  const incoming = clean.overview.current;
  if (incoming) {
    let accepted = false;
    for (const [kind, tables] of Object.entries(TABLES)) {
      const day = incoming.dates?.[kind];
      const cutoff = current?.dates ? current.dates[kind] || "" : current?.as_of || "";
      if (day && (day > cutoff || (day === cutoff && canRevise(DETAIL_SOURCE[kind], day)))) {
        current ||= { dates: {} };
        current.dates ||= {};
        for (const table of tables) {
          if (!equal(current[table], incoming[table])) changed = true;
          current[table] = incoming[table];
        }
        if (current.dates[kind] !== day) changed = true;
        current.dates[kind] = day;
        accepted = true;
      }
    }
    if (accepted) {
      current.as_of = Object.values(current.dates).filter(Boolean).sort().at(-1) || current.as_of;
      current.days_available = days.length;
    }
  }
  if (current && JSON.stringify(chips.futures) !== JSON.stringify(base.overview.chips?.futures || [])) {
    let growing = 0;
    for (let i = chips.futures.length - 1; i > 0 && chips.futures[i].net_contracts < chips.futures[i - 1].net_contracts; i--) growing++;
    current.futures_short_growing_days = growing;
    current.futures_days_available = Math.max(0, chips.futures.length - 1);
  }
  // 全部覆層都被拒絕、或可見內容相同：保留base原版本及內容，不製造空換版。
  if (!changed) return base;
  const by_kind = Object.fromEntries(["foreign", "trust", "margin", "short", "volume", "futures"].map((kind) => [kind,
    days.filter((day) => Object.values(details[day]?.[kind] || {}).some(Array.isArray)),
  ]));
  const overview = { ...base.overview, chips, current, detailIndex: { ...base.overview.detailIndex, days, by_kind } };
  if (overview.plain && ["foreign", "futures", "margin"].some((kind) =>
    JSON.stringify(chips[kind]) !== JSON.stringify(base.overview.chips?.[kind] || []) ||
    latest(chips[kind]) > (overview.plain.data_dates?.[kind] || overview.plain.data_dates?.price_and_foreign || ""))) {
    overview.plain = { ...overview.plain, stale: true };
  }
  const content = JSON.stringify({ chips, current, details });
  const version = `${base.version}.${(await digest(new TextEncoder().encode(content))).slice(0, 24)}`;
  return { ...base, version, overview: { ...overview, version }, details };
}
