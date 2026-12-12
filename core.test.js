import test from 'node:test';
import assert from 'node:assert/strict';
import {recordStore, aggregate, watched, alertsFor, viewTtl} from './core.js';
const base = Date.parse('2026-12-06T14:30:00Z');
const item = (status, id = '94619824') => ({id, title: 'NeeDoh ' + id, status, quantity: status === 'in_stock' ? 4 : null});
test('first store reading is silent, later restocks alert once', () => {
  const store = {id: '1870'};
  assert.deepEqual(recordStore(store, [item('out_of_stock'), item('unknown', '95288403')], base), []);
  assert.deepEqual(recordStore(store, [item('in_stock'), item('in_stock', '95288403')], base + 1).map(x => x.id), ['94619824', '95288403']);
  assert.equal(recordStore(store, [item('in_stock'), item('unknown', '95288403')], base + 2).length, 0);
  assert.equal(recordStore(store, [item('in_stock'), item('in_stock', '95288403')], base + 3).length, 0);
  assert.deepEqual(store.items['94619824'], {status: 'in_stock', qty: 4});
  assert.equal(store.checkedAt, base + 3);
});
test('aggregate picks the best shelf status across stores', () => {
  assert.equal(aggregate(['unknown', 'in_stock']), 'in_stock');
  assert.equal(aggregate(['unknown', 'out_of_stock']), 'unknown');
  assert.equal(aggregate(['out_of_stock']), 'out_of_stock');
});
test('stores stay watched while subscribed or recently viewed', () => {
  const stores = {a: {id: 'a', lastViewed: base}, b: {id: 'b', lastViewed: base - viewTtl}, c: {id: 'c'}};
  assert.deepEqual(watched(stores, [{stores: ['c']}], base).map(s => s.id), ['a', 'c']);
});
test('alerts go only to subscribers of the restocked store', () => {
  const stores = {'1870': {short: 'Target Simpsonville'}, '1182': {short: 'Target Greenville'}};
  const fresh = [{id: '1', title: 'NeeDoh Gumdrop', store: '1870', at: base}, {id: '2', title: 'NeeDoh Fuzz Ball', store: '1182', at: base}];
  const out = alertsFor([{endpoint: 'x', stores: ['1870']}, {endpoint: 'y', stores: ['1870', '1182']}, {endpoint: 'z', stores: ['9']}], fresh, stores);
  assert.deepEqual(out.map(x => [x.sub.endpoint, x.payload.title, x.payload.body]), [
    ['x', 'NeeDoh Gumdrop is in stock', 'Target Simpsonville · NeeDoh Gumdrop'],
    ['y', '2 NeeDoh restocks', 'Target Simpsonville · Target Greenville · NeeDoh Gumdrop, NeeDoh Fuzz Ball']
  ]);
});
