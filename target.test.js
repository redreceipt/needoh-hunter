import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTarget, parseStores, nearbyStoresUrl} from './target.js';
import {seed} from './core.js';
const row = (tcin, pickup, qty) => ({item: {tcin}, fulfillment: {shipping_options: {availability_status: 'OUT_OF_STOCK'}, store_options: [{location_id: '1870', order_pickup: {availability_status: pickup}, location_available_to_promise_quantity: qty}]}});
const seedRows = rows => ({data: {product_summaries: rows}});
test('maps Target fulfillment to per-store shelf status', () => {
  const rows = seed.map((s, i) => row(s.id, i === 0 ? 'IN_STOCK' : 'UNAVAILABLE', i === 0 ? 10 : 0));
  const snap = parseTarget(seedRows(rows));
  assert.equal(snap.items.length, seed.length);
  assert.deepEqual(snap.items.map(x => [x.id, x.status, x.quantity]).slice(0, 2), [['95288403', 'in_stock', 10], ['94619824', 'out_of_stock', null]]);
});
test('missing products fail closed as unknown', () => {
  const snap = parseTarget(seedRows([row('95288403', 'UNAVAILABLE', 0)]));
  assert.equal(snap.items[0].status, 'out_of_stock');
  assert.equal(snap.items[1].status, 'unknown');
  assert.throws(() => parseTarget({}), /missing product summaries/);
});test('maps nearby stores and skips test locations', () => {
  const store = (id, name, test = false) => ({store_id: id, location_name: name, is_test_location: test, distance: 2.19, mailing_address: {city: 'Simpsonville', region: 'SC'}});
  assert.deepEqual(parseStores({data: {nearby_stores: {stores: [store('1870', 'Simpsonville'), store('9999', 'Lab', true)]}}}), [{id: '1870', short: 'Target Simpsonville', city: 'Simpsonville', region: 'SC', miles: 2.19}]);
  assert.throws(() => parseStores({}), /missing stores/);
});
test('nearby lookup takes a ZIP or lat,lng place', () => {
  assert.equal(nearbyStoresUrl('29681').searchParams.get('place'), '29681');
  assert.equal(nearbyStoresUrl('34.74,-82.25').searchParams.get('place'), '34.74,-82.25');
});
