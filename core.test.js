import test from 'node:test';
import assert from 'node:assert/strict';
import {record, aggregate} from './core.js';
const base=Date.parse('2026-12-06T14:30:00Z');
const item=(status,id='94619824',stores={'1870':status})=>({id,title:'NeeDoh Nice Cube',status,quantity:null,stores});
const snap=(t,items)=>({captured:t,items});
test('baseline silent, later restock alerts once',()=>{
  const state={};
  assert.deepEqual(record(state,snap(base,[item('out_of_stock')])),[]);
  const a=base+900000;
  assert.deepEqual(record(state,snap(a,[item('in_stock'),item('in_stock','95288403')])).map(x=>x.id),['94619824','95288403']);
  assert.equal(record(state,snap(a,[item('out_of_stock')])).length,0);
  assert.equal(record(state,snap(a+900000,[item('in_stock')])).length,0);
  assert.equal(state.events.length,2);
});
test('aggregate picks the best shelf status across stores',()=>{
  assert.equal(aggregate(['unknown','in_stock']),'in_stock');
  assert.equal(aggregate(['unknown','out_of_stock']),'unknown');
  assert.equal(aggregate(['out_of_stock']),'out_of_stock');
});
test('per-store statuses merge and persist',()=>{
  const state={};
  record(state,snap(base,[item('in_stock','94619824',{'1870':'out_of_stock','2265':'in_stock','3628':'unknown'})]));
  const x=state.items.find(i=>i.id==='94619824');
  assert.equal(x.status,'in_stock');
  assert.deepEqual(x.stores,{'1870':'out_of_stock','2265':'in_stock','3628':'unknown'});
});