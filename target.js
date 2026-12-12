import {seed} from './core.js';
export const targetApiKey = process.env.TARGET_API_KEY || '9f36aeafbe60771e321a7cc95a78140772ab3e96';
const apiKey = targetApiKey;
export function targetStockUrl(storeId = '1870', products = seed) {
  const u = new URL('https://redsky.target.com/redsky_aggregations/v1/compare_similar_items/product_fulfillment_v1');
  u.searchParams.set('api_key', apiKey);
  u.searchParams.set('tcins', products.map(x => x.id).join(','));
  u.searchParams.set('store_id', storeId);
  return u;
}
export function parseTarget(data, storeId = '1870', products = seed) {
  const rows = data?.data?.product_summaries;
  if (!Array.isArray(rows)) throw Error('Target stock response missing product summaries');
  const byTcin = new Map(rows.map(x => [String(x?.item?.tcin), x?.fulfillment]));
  const items = products.map(({id, title}) => {
    const f = byTcin.get(id);
    if (!f) return {id, title, status: 'unknown', quantity: null};
    const so = (f.store_options ?? []).find(x => x?.location_id === storeId);
    const qty = so?.location_available_to_promise_quantity;
    const pickup = so?.order_pickup?.availability_status;
    let status = 'unknown';
    if (Number.isFinite(qty) && qty > 0) status = 'in_stock';
    else if (so && ['IN_STOCK', 'OUT_OF_STOCK', 'UNAVAILABLE'].includes(pickup)) status = pickup === 'IN_STOCK' ? 'in_stock' : 'out_of_stock';
    else if (f.shipping_options?.availability_status === 'OUT_OF_STOCK') status = 'out_of_stock';
    return {id, title, status, quantity: Number.isFinite(qty) && qty > 0 ? Math.floor(qty) : null};
  });
  return {captured: Date.now(), items};
}