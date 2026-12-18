import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle } from '../lib/gate.js';
import { WEB_FILES } from '../lib/build-page.js';
import { fakeD1, makeIssuer, claims, fetchJwks, TEAM, MAIN_AUD, OWNER } from './helpers.js';

const friend = 'viewer@example.test';
let deps, env;
const tokens = new Map();
before(async () => {
  const issuer = await makeIssuer();
  for (const name of [OWNER, friend]) tokens.set(name, await issuer.sign(claims(name)));
  env = { DB: fakeD1(), TEAM_DOMAIN: TEAM, MAIN_AUD, OWNER_EMAIL: OWNER };
  await env.DB.prepare('INSERT INTO users (email, nickname, status, applied_at) VALUES (?, ?, ?, ?)').bind(friend, 'n', 'approved', '2026-11-07T00:00:00Z').run();
  deps = { fetchImpl: fetchJwks(issuer.jwks) };
});
function visit(path, user, mode, extra = {}) {
  const headers = user ? {'cf-access-jwt-assertion': tokens.get(user)} : {};
  if (extra.cookie) headers.cookie = extra.cookie;
  const request = new Request(`https://example.test${path}`, {headers});
  return handle(request, {...env, MARKET_ANA_RESEARCH_V2: mode, ...extra}, () => new Response('static'), deps);
}

test('V1 remains available; V2 defaults off and cannot be widened to all', async () => {
  for (const mode of [undefined, 'off', 'owner', 'all', 'true']) {
    for (const user of [OWNER, friend]) {
      assert.equal(await (await visit('/', user, mode)).text(), 'static');
      const allowed = user === OWNER && mode === 'owner';
      for (const path of ['/v2/', '/v2/index.html', '/v2/app.js?v=1', '/v2/funds.js', '/v2/funds.css', '/v2/replay/', '/v2/replay/app.js', '/v2/style.css']) {
        const result = await visit(path, user, mode);
        assert.equal(result.status, allowed ? 200 : 404, `${path} ${mode}`);
        if (allowed) assert.match(result.headers.get('cache-control'), /no-store/);
      }
      const {features} = await (await visit('/api/features', user, mode)).json();
      assert.equal(Boolean(features.research_desk_v2), allowed);
    }
  }
});
test('approved rollout rechecks the existing account on every V2 request and grants no admin role',async()=>{
  const mode='approved',prefs={cookie:'market-entry=v2'};
  assert.equal((await visit('/v2/',null,mode)).status,401);
  for(const who of [OWNER,friend]){
    for(const path of ['/v2/','/v2/stock.html','/v2/positions.js','/v2/quotes.js','/v2/funds.js','/v2/funds.css','/v2/replay/app.js']){
      const result=await visit(path,who,mode);
      assert.equal(result.status,200,path);
      assert.match(result.headers.get('cache-control'),/no-store/);
    }
    assert.equal((await (await visit('/api/features',who,mode)).json()).features.research_desk_v2,true);
    assert.equal((await visit('/',who,mode,prefs)).headers.get('location'),'/v2/');
    assert.equal((await visit('/?classic=1',who,mode,prefs)).status,200);
  }
  assert.equal((await visit('/admin/',friend,mode)).status,403);
  assert.equal((await visit('//v2/index.html',friend,mode)).status,404);
  assert.equal((await visit('/api/research-desk/replay',friend,mode)).status,503);
  const change=state=>env.DB.prepare('UPDATE users SET status = ? WHERE email = ?').bind(state,friend).run();
  try{
    for(const state of ['pending','rejected','disabled']){
      await change(state);
      for(const path of ['/','/v2/'])assert.equal((await visit(path,friend,mode,prefs)).headers.get('location'),'/apply/');
      for(const path of ['/v2/app.js','/v2/funds.js','/v2/funds.css','/api/research-desk/daily','/api/research-desk/replay'])assert.equal((await visit(path,friend,mode,prefs)).status,403);
    }
  }finally{await change('approved');}
});

test('V2 routes require the normal authentication and keep a canonical entry', async () => {
  for (const path of ['/v2', '/v2/', '/api/research-desk/replay']) assert.equal((await visit(path,null,'owner')).status,401);
  assert.equal((await visit('/v2',friend,'owner')).status,404);
  const redirect = await visit('/v2', OWNER, 'owner');
  assert.equal(redirect.status,302);
  assert.equal(redirect.headers.get('location'),'/v2/');
  assert.equal((await visit('/v2/replay',OWNER,'owner')).headers.get('location'),'/v2/replay/');
});
test('non-canonical V2 page spellings never fall through to general static assets', async () => {
  for (const path of ['/%76%32/app.js','/v2%2freplay/','//v2/index.html','/V2/style.css','/v2.html']) {
    for (const user of [OWNER,friend]) assert.equal((await visit(path,user,'off')).status,404,path);
    assert.equal((await visit(path,friend,'owner')).status,404,path);
  }
});

test('preferred V2 entry requires the owner and a bare homepage, never credentials alone', async () => {
  const prefs={cookie:'other=0; market-entry=v2'};
  const redirect=await visit('/', OWNER, 'owner', prefs);
  assert.equal(redirect.status,302);
  assert.equal(redirect.headers.get('location'),'/v2/');
  assert.match(redirect.headers.get('cache-control'),/no-store/);
  assert.equal((await visit('/',null,'owner',prefs)).status,401);
  for (const [path,user,mode] of [['/',friend,'owner'],['/',OWNER,'off'],['/?classic=1',OWNER,'owner'],['/?q=abc',OWNER,'owner'],['/minimal.html',OWNER,'owner']]) {
    assert.equal((await visit(path,user,mode,prefs)).status,200);
  }
});

test('replay is a private pinned object and fails closed on missing or altered content', async () => {
  let reads=0;
  const path='/api/research-desk/replay';
  const STATE={get:async key=>{
    reads++;
    assert.match(key,/^research-desk\/replay\/[0-9a-f]{64}\.json$/);
    return {size:2,arrayBuffer:async()=>new TextEncoder().encode('{}').buffer};
  }};
  for (const [user,mode] of [[friend,'owner'],[OWNER,'off']]) {
    assert.equal((await visit(path,user,mode,{STATE})).status,404);
  }
  assert.equal(reads,0);
  assert.equal((await visit(path,OWNER,'owner')).status,503);
  assert.equal((await visit(path,OWNER,'owner',{STATE:{get:async()=>null}})).status,503);
  const response=await visit(path,OWNER,'owner',{STATE});
  assert.equal(reads,1);
  assert.equal(response.status,503);
  assert.match(response.headers.get('cache-control'),/no-store/);
});

test('ETF comparisons require approved access, verified private bytes and consecutive market sessions',async()=>{
  const path='/api/research-desk/holdings', day='2026-12-17';
  const days=['2026-12-15','2026-12-16',day];
  deps.marketPack={overview:{analysis:{meta:{cutoff_date:day},daily:days.map(date=>({date,close:100}))}}};
  const item={code:'1001',name:'測試股',shares:9,before:8,delta:1,weight:10,prior:8,kind:'up',adjusted:null};
  const fund={code:'00981A',name:'測試基金',day,previous:days[1],source:'report',items:[item],evidence:[{url:'not for clients'}]};
  const data={schema:'etf-positions/v1',asOf:day,count:1,universe:1,current:1,observedAt:'2026-12-17T12:00:00Z',funds:[fund]};
  const encode=obj=>new TextEncoder().encode(JSON.stringify(obj));
  let reads=0,corrupt=false;
  const STATE={get:async key=>{
    reads++;
    const bytes=encode(data),sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
    const rel=key.split('/').at(-1);
    if(rel!==day+'.json'&&rel!==sha256+'.json')return null;
    const value=rel===day+'.json'?encode({asOf:day,sha256}):corrupt?encode({}):bytes;
    return {size:value.byteLength,arrayBuffer:async()=>value.buffer};
  }};
  try{
    assert.equal((await visit(path,friend,'owner',{STATE})).status,404);
    assert.equal((await visit(path,null,'approved',{STATE})).status,401);
    assert.equal(reads,0);
    const res=await visit(path,friend,'approved',{STATE});assert.equal(res.status,200);
    assert.match(res.headers.get('cache-control'),/no-store/);
    const value=await res.json();assert.equal(value.funds[0].items[0].delta,1);assert.equal(value.funds[0].evidence,undefined);
    for(const previous of [days[0],day,'2026-12-18']){
      fund.previous=previous;assert.equal((await visit(path,OWNER,'approved',{STATE})).status,503);
    }
    fund.previous=days[1];item.delta=5;assert.equal((await visit(path,OWNER,'approved',{STATE})).status,503);
    item.delta=1;corrupt=true;assert.equal((await visit(path,OWNER,'approved',{STATE})).status,503);
  }finally{delete deps.marketPack;}
});

test('daily research checks roles and isolates mismatched prices, dates and future NAV', async () => {
  const path='/api/research-desk/daily', day='2026-11-09';
  for (const [user,mode,status] of [[null,'owner',401],[friend,'owner',404],[OWNER,'off',404],[OWNER,'owner',503]]) {
    assert.equal((await visit(path,user,mode)).status,status);
  }
  const market={day,index_close:100,groups:{day:{items:[]}}};
  const nav={day:'2026-10-31',frequency:'monthly',ranks:{},fetched_at:'2026-11-09T00:00:00Z'};
  const research={schema:'research-daily/v1',day,market,nav};
  deps.screensPack={schema:'market-screens-pack/v1',data_date:day,research};
  deps.marketPack={overview:{analysis:{meta:{cutoff_date:day},daily:[{date:day,close:100}]}}};
  try {
    const res=await visit(path,OWNER,'owner');
    assert.match(res.headers.get('cache-control'),/no-store/);
    assert.deepEqual(await res.json(),research);
    const approved=await visit(path,friend,'approved');
    assert.match(approved.headers.get('cache-control'),/no-store/);
    assert.deepEqual(await approved.json(),research);
    market.screener_v2={version:'screener-v2',day,strategies:{}};
    const ownerOnly={MARKET_ANA_ACTION_PLAN_V2:'owner'};
    assert.equal((await (await visit(path,friend,'approved',ownerOnly)).json()).market.screener_v2,undefined);
    assert.equal((await (await visit(path,OWNER,'approved')).json()).market.screener_v2,undefined);
    assert.deepEqual((await (await visit(path,OWNER,'approved',ownerOnly)).json()).market.screener_v2,market.screener_v2);
    delete market.screener_v2;
    market.index_close=101;
    assert.equal((await (await visit(path,OWNER,'owner')).json()).market,null);
    nav.fetched_at='2026-11-09T16:00:00Z';
    assert.equal((await (await visit(path,OWNER,'owner')).json()).nav,null);
    deps.marketPack.overview.analysis.meta.cutoff_date='2026-11-06';
    assert.equal((await visit(path,OWNER,'owner')).status,503);
  } finally {
    delete deps.screensPack; delete deps.marketPack;
  }
});

test('NAV uses Taipei calendar boundaries without hiding a good same-day stock pack', async () => {
  const day='2027-01-04', market={day,index_close:100};
  const nav={day:'2026-11-30',frequency:'monthly',fetched_at:'2026-12-14T15:38:33Z'};
  const research={schema:'research-daily/v1',day,market,nav};
  deps.screensPack={schema:'market-screens-pack/v1',data_date:day,research};
  deps.marketPack={overview:{analysis:{meta:{cutoff_date:day},daily:[{date:day,close:100}]}}};
  async function check(expected) {
    const data=await (await visit('/api/research-desk/daily',OWNER,'owner')).json();
    assert.deepEqual(data.market,market);
    assert.deepEqual(data.nav,expected);
  }
  try {
    await check(null);
    nav.fetched_at='2027-01-02T10:00:00+08:00';
    await check(null);
    nav.day='2026-12-31';
    nav.fetched_at='2026-12-31T16:00:00Z';
    await check(nav);
    for(const time of ['2026-12-31T15:59:59Z','2027-01-04T16:00:00Z','2027-01-03T12:00:00']) {
      nav.fetched_at=time;
      await check(null);
    }
    Object.assign(nav,{day,frequency:'daily',fetched_at:'2027-01-03T16:00:00Z'});
    await check(nav);
  } finally {
    delete deps.screensPack; delete deps.marketPack;
  }
});

test('V2 stock page reuses the original research book, not the classic template', async () => {
  const { researchStockPage } = await import('../lib/build-page.js');
  const html=readFileSync(new URL('../../web/v2/replay/index.html',import.meta.url),'utf8');
  const page=researchStockPage(html);
  assert.match(page,/id="book"/);
  assert.match(page,/id="quickFacts"/);
  assert.match(page,/href="\/v2\/replay\/style.css"/);
  assert.match(page,/src="\/v2\/replay\/app.js"/);
  assert.doesNotMatch(page,/<iframe|bundles\/stock|href="minimal.html"/);
  for (const path of ['/v2/stock','/v2/stock.html']) {
    for (const [user,mode,status] of [[null,'owner',401],[friend,'owner',404],[OWNER,'off',404],[OWNER,'owner',200]]) {
      assert.equal((await visit(path+'?code=2330',user,mode)).status,status);
    }
  }
});

test('the deploy allowlist contains only V2 code and no archived data', () => {
  for (const file of ['v2/index.html','v2/style.css','v2/app.js','v2/funds.js','v2/funds.css']) assert.ok(WEB_FILES.includes(file),file);
  for (const file of WEB_FILES.filter(x=>x.startsWith('v2/'))) {
    assert.match(file,/\.(html|js|css)$/);
    const source=readFileSync(new URL('../../web/'+file,import.meta.url),'utf8');
    assert.doesNotMatch(source,/const (?:BOOK|FLOWS|PACK|FOCUS|LEVELS)\s*=\s*\{|[A-Z]:[\\/]Users[\\/]/);
  }
});
