const q=id=>document.getElementById(id);
let data,reg,sub,only=true,pushSetup=false;
const when=t=>new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(t);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n};
const shelfLabel={in_stock:'In stock',out_of_stock:'Sold out',unknown:'Unverified'};
const town=s=>s.short.replace(/^Target /,'');
function row(x,event=false) {
  const n=el('article',null,'row'),info=el('div'),a=el('a',x.title);
  a.href='https://www.target.com/p/-/A-'+x.id;a.target='_blank';a.rel='noopener';info.append(a);
  const badges=el('div',null,'badges');
  if(event){
    info.append(el('small',[when(x.at),...(x.where??data.stores.filter(s=>x.stores?.[s.id]==='in_stock').map(s=>s.short)).map(s=>s.replace(/^Target /,''))].join(' · ')));
    badges.append(el('span','Restocked','badge in_stock'));
  } else for(const s of data.stores){
    const st=x.stores?.[s.id]??'unknown',c=x.qty?.[s.id];
    badges.append(el('span',s.short+' · '+shelfLabel[st]+(st==='in_stock'&&c?' · '+(c>=10?'10+':c):''),'badge '+st));
  }
  n.append(info,badges);return n;
}
function draw() {
  q('filter').setAttribute('aria-pressed',String(only));
  const stale=data.checkedAt&&Date.now()-data.checkedAt>30*60000,near=data.stores[0];
  q("place").textContent=near?`NEAR ${near.city}, ${near.region}`.toUpperCase():"NEAR YOU";
  q('health').textContent=data.blocked?'Monitor paused':!near?'Waiting for a location':data.error?'Inventory check failed':stale?'Inventory is stale':data.checkedAt?'Monitoring every 10 minutes':'Waiting for first stock check';
  q('detail').textContent=data.error??(near?'Target shelf stock · '+data.stores.map(s=>town(s)+(s.miles!=null?` (${s.miles.toFixed(1)} mi)`:'')).join(' + '):'Share a location to watch the nearest Targets.');
  q('checked').textContent=data.checkedAt?when(data.checkedAt):'No live reading';
  q('next').textContent=data.nextCheck?'Next scheduled: '+when(data.nextCheck):'';
  // Listings Target never reports for any store (marketplace items, gifts with purchase) stay polled but hidden.
  const items=!near?[]:data.items.filter(x=>Object.values(x.stores??{}).some(s=>s!=='unknown'))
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
  q('locate').hidden=!data.publicKey||!('geolocation' in navigator);
  if(data.publicKey&&!pushSetup){pushSetup=true;void init();
    // Follow the owner's device when location access is already granted.
    navigator.permissions?.query({name:'geolocation'}).then(p=>{if(p.state==='granted')void locate()},()=>{})}}catch{q('health').textContent='Dashboard unavailable';q('items').replaceChildren(el('p','Could not load inventory.','empty'))}}
q('filter').onclick=()=>{only=!only;q('filter').setAttribute('aria-pressed',only);if(data)draw()};
async function locate(){
  q('locate').disabled=true;q('locMessage').textContent='Finding nearby Targets…';
  try{
    const {coords}=await new Promise((ok,no)=>navigator.geolocation.getCurrentPosition(ok,no,{maximumAge:600000,timeout:20000}));
    await post('location',{lat:coords.latitude,lng:coords.longitude});
    q('locMessage').textContent='';await load();
  }catch(e){q('locMessage').textContent=e.message||'Location unavailable.'}finally{q('locate').disabled=false}
}
q('locate').onclick=locate;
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