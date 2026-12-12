const q=id=>document.getElementById(id);
let data,reg,sub,only=true,pushSetup=false;
const when=t=>new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(t);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n};
const shelfLabel={in_stock:'In stock',out_of_stock:'Sold out',unknown:'Unverified'};
const town=s=>s.short.replace(/^Target /,'');
function row(x,event=false) {
  const n=el('article',null,'row'),info=el('div'),a=el('a',x.title);
  a.href='https://www.target.com/p/-/A-'+x.id;a.target='_blank';a.rel='noopener';info.append(a);
  const badges=el('div',null,'badges');
  if(event){
    info.append(el('small',[when(x.at),...data.stores.filter(s=>x.stores?.[s.id]==='in_stock').map(town)].join(' · ')));
    badges.append(el('span','Restocked','badge in_stock'));
  } else for(const s of data.stores){
    const st=x.stores?.[s.id]??'unknown',c=x.qty?.[s.id];
    badges.append(el('span',s.short+' · '+shelfLabel[st]+(st==='in_stock'&&c?' · '+(c>=10?'10+':c):''),'badge '+st));
  }
  n.append(info,badges);return n;
}
function draw() {
  q('filter').setAttribute('aria-pressed',String(only));
  const stale=data.checkedAt&&Date.now()-data.checkedAt>30*60000;
  q('health').textContent=data.blocked?'Monitor paused':data.error?'Inventory check failed':stale?'Inventory is stale':data.checkedAt?'Monitoring every 10 minutes':'Waiting for first stock check';
  q('detail').textContent=data.error??'Target shelf stock · '+data.stores.map(town).join(' + ');
  q('checked').textContent=data.checkedAt?when(data.checkedAt):'No live reading';
  q('next').textContent=data.nextCheck?'Next scheduled: '+when(data.nextCheck):'';
  // Listings Target never reports for any store (marketplace items, gifts with purchase) stay polled but hidden.
  const items=data.items.filter(x=>Object.values(x.stores??{}).some(s=>s!=='unknown'))
    .map(x=>(stale||data.error)?{...x,status:'unknown',stores:{}}:x).filter(x=>!only||x.status==='in_stock');
  items.sort((a,b)=>Number(b.status==='in_stock')-Number(a.status==='in_stock')||a.title.localeCompare(b.title));
  q('items').replaceChildren(...(items.length?items.map(x=>row(x)):[el('p',only?'No confirmed in-stock items.':'No products tracked yet.','empty')]));
  q('history').replaceChildren(...(data.events.length?data.events.slice(0,15).map(x=>row(x,true)):[el('p','No restocks recorded yet.','empty')]));
}
async function load(){try{const r=await fetch('/api/status');if(!r.ok)throw Error();data=await r.json();draw();
  q('alerts').hidden=!(data.publicKey||data.ownerUrl);
  if(data.ownerUrl) {
    q('ownerLink').href=data.ownerUrl;
    q('ownerLink').hidden=false;
    q('enable').hidden=true;
    q('alertHint').textContent='Restock alerts are managed by the dashboard owner.';
  }
  if(data.publicKey&&!pushSetup){pushSetup=true;void init()}}catch{q('health').textContent='Dashboard unavailable';q('items').replaceChildren(el('p','Could not load inventory.','empty'))}}
q('filter').onclick=()=>{only=!only;q('filter').setAttribute('aria-pressed',only);if(data)draw()};
function reflect(){q('enable').textContent=sub?'Turn off alerts':'Enable alerts';q('test').hidden=!sub}
async function post(action,value){const r=await fetch('/api/'+action,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(value)});const out=await r.json();if(!r.ok)throw Error(out.error)}
const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
async function init(){
  if(ios&&!standalone){q('enable').disabled=true;q('alertHint').textContent='On iPhone: Safari → Share → Add to Home Screen. Open it from the Home Screen, then enable alerts.';return}
  if(!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window)){q('enable').disabled=true;q('alertHint').textContent='This browser can’t receive web push alerts.';return}
  q('alertHint').textContent='Enable push on this device. The first stock check won’t send alerts.';
  try{reg=await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;sub=await reg.pushManager.getSubscription();reflect()}
  catch{q('alertHint').textContent='Push setup could not start in this browser.';q('enable').disabled=true}
}
q('enable').onclick=async()=>{
  if(!reg||!data)return;
  q('enable').disabled=true;
  try {
    if(sub){await post('unsubscribe',sub);await sub.unsubscribe();sub=null}
    else {
      if(await Notification.requestPermission()!=='granted')throw Error('Notifications weren’t allowed.');
      const k=Uint8Array.from(atob(data.publicKey.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0));
      const pending=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:k});
      try{await post('subscribe',pending);sub=pending}catch(e){await pending.unsubscribe();throw e;}
    }
    reflect();q('alertMessage').textContent=sub?'Alerts enabled on this device.':'Alerts turned off.';
  }catch(e){q('alertMessage').textContent=e.message}finally{q('enable').disabled=false}
};
q('test').onclick=async()=>{if(!sub)return;q('test').disabled=true;try{await post('test',sub);q('alertMessage').textContent='The push service accepted your test alert.'}catch(e){q('alertMessage').textContent=e.message}finally{q('test').disabled=false}};
void load();setInterval(load,30000);