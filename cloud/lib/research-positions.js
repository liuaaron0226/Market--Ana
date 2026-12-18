const PREFIX = 'research-desk/holdings/v1';
const session = day => typeof day === 'string' && /^\d{4}-\d\d-\d\d$/.test(day);
const weight = n => Number.isFinite(n) && n >= 0 && n <= 100;
const shares = n => Number.isSafeInteger(n) && n >= 0 && n <= 1e12;
const label = name => typeof name === 'string' && name.length > 0 && name.length <= 80 && !/[<>]/.test(name);

function itemView({code,name,before,shares:now,delta,prior,weight:pct,adjusted,kind}) {
  if (!/^[0-9]{4}$/.test(code) || !label(name) || !shares(before) || !shares(now) || !(before || now) ||
      delta !== now-before || !weight(prior) || !weight(pct) || (adjusted !== null && !Number.isFinite(adjusted)) ||
      kind !== (!before ? 'new' : !now ? 'exit' : delta > 0 ? 'up' : delta < 0 ? 'down' : 'same')) throw new Error('holding');
  return {code,name,before,shares:now,delta,prior,weight:pct,adjusted,kind};
}

function fundView({code,name,day,previous,source,items}, days) {
  if (!/^[0-9]{5}A$/.test(code) || !label(name) || !Array.isArray(items)) throw new Error('fund');
  if (day === null && !items.length) return {code,name,day:null,items:[]};
  const at = days.indexOf(day);
  if (at < 1 || days[at-1] !== previous || !['report','supplement','fubon'].includes(source) ||
      !items.length || items.length > 1000 || new Set(items.map(r=>r.code)).size !== items.length) throw new Error('session');
  return {code,name,day,previous,source,items:items.map(itemView)};
}

async function bytes(obj, limit) {
  if (!obj || !Number.isSafeInteger(obj.size) || obj.size < 1 || obj.size > limit) throw new Error('size');
  const data = await obj.arrayBuffer();
  if (data.byteLength !== obj.size) throw new Error('incomplete');
  return data;
}

export async function researchPositions(store, analysis) {
  const cutoff = analysis?.meta?.cutoff_date;
  if (!session(cutoff) || !store || !Array.isArray(analysis.daily)) return null;
  const days = analysis.daily.slice(-8).map(r=>r.date);
  if (days.at(-1) !== cutoff || days.some((d,i)=>!session(d) || (i && days[i-1]>=d))) return null;
  const decoder = new TextDecoder();
  for (const asOf of days.slice(-3).reverse()) {
    const index = await store.get(`${PREFIX}/${asOf}.json`);
    if (!index) continue;
    const pointer = JSON.parse(decoder.decode(await bytes(index,512)));
    const hash = pointer.sha256;
    if (pointer.asOf !== asOf || !/^[0-9a-f]{64}$/.test(hash)) return null;
    const data = await bytes(await store.get(`${PREFIX}/versions/${hash}.json`), 2*1024*1024);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',data));
    if (Array.from(digest, n=>n.toString(16).padStart(2,'0')).join('') !== hash) return null;
    const doc = JSON.parse(decoder.decode(data));
    const stamp = Date.parse(doc.observedAt);
    if (doc.schema !== 'etf-positions/v1' || doc.asOf !== asOf || !Array.isArray(doc.funds) ||
        !Number.isFinite(stamp) || stamp > Date.now()+60000 || !/(Z|[+-]\d\d:\d\d)$/.test(doc.observedAt) ||
        new Date(stamp+8*3600000).toISOString().slice(0,10)<asOf ||
        !doc.funds.length || doc.universe !== doc.funds.length || new Set(doc.funds.map(r=>r.code)).size!==doc.universe) return null;
    const eligible = days.slice(0,days.indexOf(asOf)+1);
    const funds = doc.funds.map(f=>fundView(f,eligible));
    if (funds.filter(f=>f.day).length!==doc.count || funds.filter(f=>f.day===asOf).length!==doc.current) return null;
    return {asOf,cutoff,observedAt:doc.observedAt,universe:funds.length,count:doc.count,current:funds.filter(f=>f.day===cutoff).length,funds};
  }
  return null;
}
