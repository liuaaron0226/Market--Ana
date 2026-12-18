import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const stock = readFileSync(new URL('../../web/v2/replay/app.js', import.meta.url), 'utf8');

async function openConstituent() {
  const window = new EventTarget(), reads = [], frames = [];
  window.navigation = new EventTarget();
  const context = {
    window, URLSearchParams, AbortController,
    location: { pathname: '/v2/stock.html', search: '?code=1101&fundView=1m~00400A~all~1', hash: '#ideas' },
    document: { getElementById: id => id === 'loadMessage' ? {} : null },
    requestAnimationFrame: fn => frames.push(fn),
    fetch: async (path, {signal}) => {
      reads.push({path, signal});
      if (path.endsWith('/analysis')) return {ok: false, status: 503};
      if (path.endsWith('/daily')) return {ok: true, json: async () => ({market: {period: {stocks: {'1101': {}}}}})};
      return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    }
  };
  const job = runInNewContext(stock, context);
  const tick = () => new Promise(resolve => setImmediate(resolve));
  await tick();
  return {
    reads, job,
    navigate(sameDocument = false) {
      const controller = new AbortController();
      window.navigation.dispatchEvent(Object.assign(new Event('navigate'), {destination: {sameDocument}, signal: controller.signal}));
      return () => controller.abort();
    },
    leave() { window.dispatchEvent(new Event('pagehide')); },
    async paint() {
      for (let i = 0; i < 2; i++) {
        frames.splice(0).forEach(fn => fn());
        await tick();
      }
    }
  };
}

test('immediate return from a constituent does not start a second wave of reads', async () => {
  const page = await openConstituent();
  page.leave();
  await page.paint();
  await page.job;
  assert.deepEqual(page.reads.map(r => r.path), ['/api/stocks/1101/analysis', '/api/research-desk/daily']);
});

test('staying on a constituent loads research and leaving cancels pending reads', async () => {
  const page = await openConstituent();
  await page.paint();
  assert.deepEqual(page.reads.slice(2).map(r => r.path), ['/api/market/overview', '/api/research-desk/replay']);
  page.leave();
  assert.ok(page.reads.every(r => r.signal.aborted));
  await page.job;
});

test('back navigation blocks new reads before pagehide; cancelling resumes research', async () => {
  const page = await openConstituent();
  const cancel = page.navigate();
  await page.paint();
  assert.equal(page.reads.length, 2);
  cancel();
  await page.paint();
  assert.equal(page.reads.length, 4);
  page.leave();
  await page.job;
});

test('in-page navigation does not suspend research', async () => {
  const page = await openConstituent();
  page.navigate(true);
  await page.paint();
  assert.equal(page.reads.length, 4);
  page.leave();
  await page.job;
});
