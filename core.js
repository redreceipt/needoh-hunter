export const stores = [
  {id:'1870', short:'Target Simpsonville'},
  {id:'1182', short:'Target Woodruff'},
  {id:'1937', short:'Target Taylors'}
];
export const interval = 600_000;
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
export function record(state,snapshot) {
  if(state.checkedAt && snapshot.captured<=state.checkedAt) return [];
  const fresh=[],old=state.lastKnown??{},next={...old};
  const visible=new Map([...seed,...(state.items??[])].map(x=>[x.id,{...x,status:'unknown',stores:{},qty:{}}]));
  for(const item of snapshot.items) {
    visible.set(item.id,{...visible.get(item.id),...item});
    if(item.status!=='unknown') {
      if(state.checkedAt && item.status==='in_stock' && old[item.id]!=='in_stock') fresh.push(item);
      next[item.id]=item.status;
    }
  }
  state.lastKnown=next;
  state.items=[...visible.values()];
  state.checkedAt=snapshot.captured;
  state.events=[...fresh.map(x=>({...x,at:snapshot.captured})),...(state.events??[])].slice(0,80);
  return fresh;
}