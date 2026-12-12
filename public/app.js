const q=id=>document.getElementById(id);
let data,stores=[],reg,sub,only=true,pushSetup=false,version;
const when=t=>new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(t);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n};
const shelfLabel={in_stock:'In stock',out_of_stock:'Sold out',unknown:'Unverified'};
const town=s=>s.short.replace(/^Target /,'');
const tracked=()=>stores.filter(s=>s.tracked).map(s=>s.id);
function row(x,event=false) {
  const n=el('article',null,'row'),info=el('div'),a=el('a',x.title);
  a.href='https://www.target.com/p/-/A-'+x.id;a.target='_blank';a.rel='noopener';info.append(a);
  const badges=el('div',null,'badges');
  if(event){
    const s=stores.find(s=>s.id===x.store);
    info.append(el('small',[when(x.at),s&&town(s)].filter(Boolean).join(' · ')));
    badges.append(el('span','Restocked','badge in_stock'));
  } else for(const s of data.stores){
    const st=x.stores?.[s.id]??'unknown',c=x.qty?.[s.id];
    badges.append(el('span',s.short+' · '+shelfLabel[st]+(st==='in_stock'&&c?' · '+(c>=10?'10+':c):''),'badge '+st));
  }
  n.append(info,badges);return n;
}
function draw() {
  const near=stores[0];
  q('place').textContent=near?`NEAR ${near.city}, ${near.region}`.toUpperCase():'NEAR YOU';
  q('filter').setAttribute('aria-pressed',String(only));
  if(!near||!data){
    q('health').textContent=near?'Loading stock…':'Choose a location';
    q('detail').textContent='Use your location or a ZIP code to watch the nearest Targets.';
    q('checked').textContent='—';q('next').textContent='';
    q('items').replaceChildren(el('p','Pick a location to see stock.','empty'));q('history').replaceChildren();return;
  }
  const mine=data.stores,err=mine.find(s=>s.error)?.error,done=mine.every(s=>s.checkedAt);
  const oldest=mine.length&&done?Math.min(...mine.map(s=>s.checkedAt)):null,stale=oldest&&Date.now()-oldest>30*60000;
  q('health').textContent=data.paused?'Monitor paused':!mine.length?'Tracker is full':err?'Inventory check failed':stale?'Inventory is stale':oldest?'Monitoring every 10 minutes':'Waiting for first stock check';
  q('detail').textContent=err??'Target shelf stock · '+stores.map(s=>town(s)+(s.miles!=null?` (${s.miles.toFixed(1)} mi)`:'')+(s.tracked?'':' · not tracked, tracker is full')).join(' + ');
  q('checked').textContent=oldest?when(oldest):'No live reading';
  q('next').textContent=mine.length?'Next scheduled: '+when(Math.min(...mine.map(s=>s.attemptAt??Date.now()))+600000):'';
  const items=data.items.filter(x=>!only||x.status==='in_stock');
  items.sort((a,b)=>Number(b.status==='in_stock')-Number(a.status==='in_stock')||a.title.localeCompare(b.title));
  q('items').replaceChildren(...(items.length?items.map(x=>row(x)):[el('p',only?'No confirmed in-stock items.':'No stock readings yet.','empty')]));
  q('history').replaceChildren(...(data.events.length?data.events.map(x=>row(x,true)):[el('p','No restocks recorded yet.','empty')]));
}
async function load(){
  if(!stores.length)return draw();
  try{const r=await fetch('/api/status?stores='+tracked().join(','));if(!r.ok)throw Error();data=await r.json();
    if(version&&data.version!==version)return location.reload();version=data.version;draw();
    q('alerts').hidden=!data.publicKey;
    if(data.publicKey&&!pushSetup){pushSetup=true;void init()}}
  catch{q('health').textContent='Dashboard unavailable';q('items').replaceChildren(el('p','Could not load inventory.','empty'))}
}
// Location: device location (rounded to ~1 km) or a ZIP code, remembered in this browser only.
async function choose(place){
  q('locMessage').textContent='Finding nearby Targets…';
  const r=await fetch('/api/nearby?'+new URLSearchParams(place)),out=await r.json();
  if(!r.ok)throw Error(out.error);
  stores=out.stores;data=null;localStorage.setItem('place',JSON.stringify(place));q('locMessage').textContent='';
  await load();void syncAlerts();
}
async function here(){
  const {coords}=await new Promise((ok,no)=>navigator.geolocation.getCurrentPosition(ok,no,{maximumAge:600000,timeout:20000}));
  return {lat:coords.latitude.toFixed(2),lng:coords.longitude.toFixed(2)};
}
const tryChoose=async place=>{try{await choose(await place())}catch(e){q('locMessage').textContent=e.message||'Location unavailable.'}};
q('locate').hidden=!('geolocation' in navigator);
q('locate').onclick=async()=>{q('locate').disabled=true;await tryChoose(here);q('locate').disabled=false};
q('zipForm').onsubmit=e=>{e.preventDefault();const zip=q('zip').value.trim();void tryChoose(async()=>{if(!/^\d{5}$/.test(zip))throw Error('Enter a 5-digit ZIP code.');return {zip}})};
async function start(){
  const saved=JSON.parse(localStorage.getItem('place')||'null');
  let granted=false;try{granted=(await navigator.permissions?.query({name:'geolocation'}))?.state==='granted'}catch{}
  // Follow the device when location access is already granted; otherwise use the last choice.
  if(granted)try{return await choose(await here())}catch{}
  if(saved)return tryChoose(async()=>saved);
  draw();
}
q('filter').onclick=()=>{only=!only;q('filter').setAttribute('aria-pressed',only);if(data)draw()};
function reflect(){q('enable').textContent=sub?'Turn off alerts':'Enable alerts';q('test').hidden=!sub}
async function post(action,value){const r=await fetch('/api/'+action,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(value)});const out=await r.json();if(!r.ok)throw Error(out.error)}
// Alerts follow this device's current stores.
async function syncAlerts(){if(sub&&tracked().length)try{await post('subscribe',{subscription:sub,stores:tracked()})}catch(e){q('alertMessage').textContent=e.message}}
const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
async function init(){
  if(ios&&!standalone){q('enable').disabled=true;q('alertHint').textContent='On iPhone: Safari → Share → Add to Home Screen. Open it from the Home Screen, then enable alerts.';return}
  if(!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window)){q('enable').disabled=true;q('alertHint').textContent='This browser can’t receive web push alerts.';return}
  q('alertHint').textContent='Get a push alert when NeeDoh restocks at your stores.';
  try{reg=await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;sub=await reg.pushManager.getSubscription();reflect();void syncAlerts()}
  catch{q('alertHint').textContent='Push setup could not start in this browser.';q('enable').disabled=true}
}
q('enable').onclick=async()=>{
  if(!reg||!data)return;
  q('enable').disabled=true;
  try {
    if(sub){await post('unsubscribe',{subscription:sub});await sub.unsubscribe();sub=null}
    else {
      if(!tracked().length)throw Error('None of your stores are being tracked right now.');
      if(await Notification.requestPermission()!=='granted')throw Error('Notifications weren’t allowed.');
      const k=Uint8Array.from(atob(data.publicKey.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0));
      const pending=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:k});
      try{await post('subscribe',{subscription:pending,stores:tracked()});sub=pending}catch(e){await pending.unsubscribe();throw e;}
    }
    reflect();q('alertMessage').textContent=sub?'Alerts enabled on this device.':'Alerts turned off.';
  }catch(e){q('alertMessage').textContent=e.message}finally{q('enable').disabled=false}
};
q('test').onclick=async()=>{if(!sub)return;q('test').disabled=true;try{await post('test',{subscription:sub});q('alertMessage').textContent='The push service accepted your test alert.'}catch(e){q('alertMessage').textContent=e.message}finally{q('test').disabled=false}};
void start();setInterval(load,30000);
