// Fixed research baseline; this object must never be used as the current market feed.
const SHA256 = 'b9031e8ee8b2394dff21c84dd54c97d433d8cc7faf1e195e69de17cffd5e5b2c';
export const RESEARCH_OBJECT = `research-desk/replay/${SHA256}.json`;
const headers = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex, nofollow',
};
const unavailable = () => new Response('{"available":false}', { status: 503, headers });

export async function researchReplay(store) {
  const obj = await store?.get(RESEARCH_OBJECT);
  if (!obj || !Number.isSafeInteger(obj.size) || obj.size < 1 || obj.size > 16 * 1024 * 1024) return unavailable();
  const bytes = await obj.arrayBuffer();
  if (obj.size !== bytes.byteLength) return unavailable();
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const actual = Array.from(hash, v => v.toString(16).padStart(2, '0')).join('');
  return actual === SHA256 ? new Response(bytes, { headers }) : unavailable();
}
