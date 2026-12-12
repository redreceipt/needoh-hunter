export const interval = 600_000; // per-store check cadence
export const capacity = 40; // most stores watched at once
export const viewTtl = 86_400_000; // keep watching a store this long after its last view
export const seed = [
  {id:'95288403', title:'NeeDoh Gummy Bear'},
  {id:'94619824', title:'NeeDoh Nice Cube Glitter & Glow'},
  {id:'1012454167', title:'NeeDoh Gumdrop'},
  {id:'95271189', title:'NeeDoh Nice Cube Candy Swirl'},
  {id:'95256948', title:'NeeDoh Nice Cube Wow Flake'},
  {id:'1006861561', title:'NeeDoh Nice Cube Pink'},
  {id:'1010168949', title:'NeeDoh Advent Calendar'},
  {id:'94619823', title:'NeeDoh Fuzz Ball'},
  {id:'95290432', title:'NeeDoh Teenie Fuzz Ball 3-Pack'},
  {id:'95290430', title:'NeeDoh Teenie 3-Pack'},
  {id:'1006861558', title:'NeeDoh Teenie Cool Cats 3-Pack'},
  {id:'94856729', title:'NeeDoh Teenie Funky Pups'},
  {id:'95290431', title:'NeeDoh Super Groovy Glob'}
];
export function aggregate(statuses) {
  if (statuses.includes('in_stock')) return 'in_stock';
  return statuses.some(s => s === 'unknown') ? 'unknown' : 'out_of_stock';
}
// Stores with an alert subscriber or a recent viewer.
export function watched(stores, subs, now) {
  const subscribed = new Set(subs.flatMap(s => s.stores ?? []));
  return Object.values(stores).filter(s => subscribed.has(s.id) || now - (s.lastViewed ?? 0) < viewTtl);
}
// Apply one store's reading. Returns items newly back in stock; a store's first reading is a silent baseline.
export function recordStore(store, items, at) {
  const fresh = [], known = store.lastKnown ??= {};
  for (const x of items) if (x.status !== 'unknown') {
    if (store.checkedAt && x.status === 'in_stock' && known[x.id] !== 'in_stock') fresh.push(x);
    known[x.id] = x.status;
  }
  store.items = Object.fromEntries(items.map(x => [x.id, {status: x.status, qty: x.quantity}]));
  store.checkedAt = at;
  return fresh;
}
// One push per subscriber, covering only restocks at that subscriber's stores.
export function alertsFor(subs, fresh, stores) {
  return subs.flatMap(sub => {
    const mine = fresh.filter(x => sub.stores?.includes(x.store));
    if (!mine.length) return [];
    const titles = [...new Set(mine.map(x => x.title))], where = [...new Set(mine.map(x => stores[x.store]?.short).filter(Boolean))];
    return [{sub, payload: {title: titles.length === 1 ? titles[0] + ' is in stock' : titles.length + ' NeeDoh restocks', body: [...where, titles.slice(0, 3).join(', ')].join(' · '), url: '/', tag: 'restock-' + mine[0].at}}];
  });
}
