import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import webpush from 'web-push';
import {interval, capacity, seed, aggregate, watched, recordStore, alertsFor} from './core.js';
import {targetStockUrl, targetApiKey, parseTarget, nearbyStoresUrl, parseStores} from './target.js';
import {discoverNeedoh} from './discovery.js';
const root = path.dirname(fileURLToPath(import.meta.url));
const data = path.resolve(process.env.DATA_DIR || path.join(root, 'data'));
const port = Number(process.env.PORT || 8000);
fs.mkdirSync(data, {recursive: true, mode: 0o700});
function read(name, fallback) {try { return JSON.parse(fs.readFileSync(path.join(data, name), 'utf8')) } catch (e) {if (e.code === 'ENOENT') return fallback; throw e}}
function save(name, obj) {const f = path.join(data, name); fs.writeFileSync(f + '.tmp', JSON.stringify(obj), {mode: 0o600}); fs.renameSync(f + '.tmp', f)}
const keys = read('vapid.json', null) ?? webpush.generateVAPIDKeys();
save('vapid.json', keys);
webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@example.com', keys.publicKey, keys.privateKey);
// stores: {[storeId]: {id, short, city, region, lastViewed, attemptAt, checkedAt, error, items, lastKnown}}
const state = read('state.json', {stores: {}, events: []});
const version = String(Date.now()); // open pages reload when this changes (i.e. after a deploy)
let subs = read('subscriptions.json', []), running = false, pausedUntil = 0, discoveryTried = 0;
const products = () => [...seed, ...(state.discovered ?? []).filter(d => !seed.some(s => s.id === d.id))];
function prune() {
  const live = new Set(watched(state.stores, subs, Date.now()).map(s => s.id));
  for (const id of Object.keys(state.stores)) if (!live.has(id)) delete state.stores[id];
}
function safeSub(p) {
  const u = new URL(p?.endpoint);
  const allowed = u.hostname === 'web.push.apple.com' || u.hostname.endsWith('.push.apple.com') || u.hostname === 'fcm.googleapis.com' || u.hostname === 'updates.push.services.mozilla.com' || u.hostname.endsWith('.notify.windows.com');
  if (u.protocol !== 'https:' || !allowed || u.port || u.username || u.password || u.hash || u.href.length > 2000 || !(/^[\w-]{80,100}$/.test(p?.keys?.p256dh ?? '')) || !(/^[\w-]{20,28}$/.test(p?.keys?.auth ?? ''))) throw Error('Unsupported push subscription');
  return {endpoint: u.href, keys: {p256dh: p.keys.p256dh, auth: p.keys.auth}};
}
async function push(s, payload) {
  try {await webpush.sendNotification(s, JSON.stringify(payload), {TTL: 900, timeout: 8000}); return true}
  catch (e) {if ([404, 410].includes(e.statusCode)) {subs = subs.filter(x => x.endpoint !== s.endpoint); save('subscriptions.json', subs)} return false}
}
// Redsky intermittently answers with a PerimeterX captcha page for datacenter IPs,
// so validate the JSON body and fall back to Jina Reader (which passes the key as
// a query param, since Jina can't forward request headers). If both refuse outright,
// pause all Target calls for 30 minutes.
async function getJson(u) {
  const withKey = new URL(u); withKey.searchParams.set('key', targetApiKey);
  const urls = [u, 'https://r.jina.ai/' + withKey];
  for (let i = 0; i < 3; i++) {
    let denied = 0;
    for (const url of urls) {
      const r = await fetch(url, {redirect: 'error', signal: AbortSignal.timeout(22000), headers: url === u ? {accept: 'application/json', 'x-api-key': targetApiKey, 'user-agent': 'NeeDoh Hunter/1.0 (+https://github.com/redreceipt/needoh-hunter)'} : undefined}).catch(() => null);
      if (!r?.ok) {if ([401, 403].includes(r?.status)) denied++; continue}
      const text = await r.text();
      try {return JSON.parse(text)} catch {}
      const i = text.indexOf('{');
      if (i >= 0) {try {return JSON.parse(text.slice(i))} catch {}}
    }
    if (denied === urls.length) {pausedUntil = Date.now() + 1_800_000; throw Error('Target is refusing requests; pausing for 30 minutes')}
    await new Promise(res => setTimeout(res, 5000 * (i + 1)));
  }
  throw Error('Target stock API is blocked (PerimeterX captcha)');
}
async function checkStore(s, list) {
  s.attemptAt = Date.now();
  try {
    const items = [];
    for (let i = 0; i < list.length; i += 30) {const c = list.slice(i, i + 30); items.push(...parseTarget(await getJson(targetStockUrl(s.id, c)), s.id, c).items)}
    s.error = null;
    const at = Date.now();
    return recordStore(s, items, at).map(x => ({id: x.id, title: x.title, store: s.id, at}));
  } catch (e) {s.error = /^Target/.test(e.message) ? e.message : 'Stock check could not be reached or read'; console.warn(e); return []}
}
// Every 30 s, check watched stores whose last attempt is over 10 minutes old, three at a time.
async function tick() {
  if (running || Date.now() < pausedUntil) return;
  running = true;
  try {
    if (Date.now() - (state.discoveredAt ?? 0) > 86400000 && Date.now() - discoveryTried > 3600000) {
      discoveryTried = Date.now();
      try {state.discovered = await discoverNeedoh(); state.discoveredAt = Date.now()} catch (e) {console.warn(e)}
    }
    prune();
    const list = products(), due = Object.values(state.stores).filter(s => Date.now() - (s.attemptAt ?? 0) >= interval), fresh = [];
    for (let i = 0; i < due.length && Date.now() >= pausedUntil; i += 3) fresh.push(...(await Promise.all(due.slice(i, i + 3).map(s => checkStore(s, list)))).flat());
    state.events = [...fresh, ...(state.events ?? [])].slice(0, 300);
    save('state.json', state);
    await Promise.all(alertsFor(subs, fresh, state.stores).map(({sub, payload}) => push(sub, payload)));
  } catch (e) {console.warn(e)}
  finally {running = false}
}
// Nearby-store lookups are cached for a day per place and capped at 20 uncached lookups a minute.
const lookups = new Map();
let lookupTimes = [];
async function nearby(place) {
  let hit = lookups.get(place);
  if (!hit || Date.now() - hit.at > 86400000) {
    lookupTimes = lookupTimes.filter(t => Date.now() - t < 60000);
    if (lookupTimes.length >= 20) throw Object.assign(Error('Busy right now. Try again in a minute.'), {status: 429});
    lookupTimes.push(Date.now());
    hit = {at: Date.now(), stores: parseStores(await getJson(nearbyStoresUrl(place)))};
    if (lookups.size >= 2000) lookups.clear();
    lookups.set(place, hit);
  }
  if (!hit.stores.length) throw Object.assign(Error('No Target stores within 25 miles.'), {status: 404});
  prune();
  let added = false;
  const out = hit.stores.map(({miles, ...s}) => {
    let known = state.stores[s.id];
    if (!known && Object.keys(state.stores).length < capacity) {known = state.stores[s.id] = s; added = true}
    if (known) known.lastViewed = Date.now();
    return {...s, miles, tracked: !!known};
  });
  if (added) {save('state.json', state); void tick()}
  return out;
}
function status(ids) {
  const now = Date.now(), mine = [...new Set(ids)].map(id => state.stores[id]).filter(Boolean).slice(0, 5);
  for (const s of mine) s.lastViewed = now;
  // Failed or stale (>30 min) readings count as unverified.
  const fresh = new Set(mine.filter(s => !s.error && now - (s.checkedAt ?? 0) < 1_800_000).map(s => s.id));
  const items = products().map(p => {
    const st = {}, qty = {};
    for (const s of mine) {const r = fresh.has(s.id) ? s.items?.[p.id] : null; st[s.id] = r?.status ?? 'unknown'; if (r?.qty) qty[s.id] = r.qty}
    return {...p, status: aggregate(Object.values(st)), stores: st, qty};
  }).filter(x => Object.values(x.stores).some(v => v !== 'unknown'));
  return {version, paused: pausedUntil > now, stores: mine.map(({id, short, checkedAt, attemptAt, error}) => ({id, short, checkedAt, attemptAt, error})), items, events: state.events.filter(e => mine.some(s => s.id === e.store)).slice(0, 15), publicKey: keys.publicKey};
}
const assets = {'/': 'index.html', '/app.js': 'app.js', '/style.css': 'style.css', '/sw.js': 'sw.js', '/manifest.webmanifest': 'manifest.webmanifest', '/icon.png': 'icon.png', '/apple.png': 'apple.png'};
const mime = {html: 'text/html', js: 'text/javascript', css: 'text/css', webmanifest: 'application/manifest+json', png: 'image/png'};
function json(res, code, obj) {res.writeHead(code, {'content-type': 'application/json'}); res.end(JSON.stringify(obj))}
const lastTest = new Map();
async function body(req) {
  let b = ''; for await (const chunk of req) {b += chunk; if (b.length > 8000) throw Error('Request too large')}
  return JSON.parse(b);
}
const handler = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  const u = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && assets[u.pathname]) {const file = assets[u.pathname]; res.writeHead(200, {'content-type': mime[file.split('.').at(-1)]}); fs.createReadStream(path.join(root, 'public', file)).pipe(res); return}
  if (req.method === 'GET' && u.pathname === '/api/status') return json(res, 200, status((u.searchParams.get('stores') ?? '').split(',')));
  if (req.method === 'GET' && u.pathname === '/api/nearby') {
    const zip = u.searchParams.get('zip'), [lat, lng] = ['lat', 'lng'].map(k => u.searchParams.get(k) ? Number(u.searchParams.get(k)) : NaN);
    let place;
    if (zip) {if (!/^\d{5}$/.test(zip)) return json(res, 400, {error: 'Enter a 5-digit ZIP code.'}); place = zip}
    else if ([lat, lng].every(Number.isFinite) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) place = lat.toFixed(2) + ',' + lng.toFixed(2);
    else return json(res, 400, {error: 'Share your location or a ZIP code.'});
    try {return json(res, 200, {stores: await nearby(place)})}
    catch (e) {return json(res, e.status ?? 502, {error: e.status ? e.message : 'Could not look up nearby Targets. Try again soon.'})}
  }
  if (req.method === 'POST' && ['/api/subscribe', '/api/unsubscribe', '/api/test'].includes(u.pathname)) {
    if (req.headers['sec-fetch-site'] !== 'same-origin' || !req.headers['content-type']?.startsWith('application/json')) return json(res, 403, {error: 'Open the dashboard to manage alerts.'});
    let b, s;
    try {b = await body(req); s = safeSub(b?.subscription)} catch {return json(res, 400, {error: 'Unable to use that notification subscription.'})}
    const found = subs.some(x => x.endpoint === s.endpoint);
    if (u.pathname === '/api/subscribe') {
      const stores = (Array.isArray(b.stores) ? b.stores : []).map(String).filter(id => state.stores[id]).slice(0, 5);
      if (!stores.length) return json(res, 409, {error: 'None of your stores are being tracked right now.'});
      if (!found && subs.length >= 500) return json(res, 409, {error: 'Alert sign-ups are full right now.'});
      subs = [...subs.filter(x => x.endpoint !== s.endpoint), {...s, stores}]; save('subscriptions.json', subs);
    }
    if (u.pathname === '/api/unsubscribe') {subs = subs.filter(x => x.endpoint !== s.endpoint); save('subscriptions.json', subs)}
    if (u.pathname === '/api/test') {
      if (!found) return json(res, 409, {error: 'Enable alerts on this device first.'});
      if (Date.now() - (lastTest.get(s.endpoint) || 0) < 15000) return json(res, 429, {error: 'Wait a few seconds before testing again.'});
      lastTest.set(s.endpoint, Date.now());
      if (!await push(s, {title: 'NeeDoh Hunter test', body: 'This device is set up for NeeDoh restock alerts.', url: '/', tag: 'needoh-test'})) return json(res, 502, {error: "The browser’s push service did not accept the test."});
    }
    return json(res, 200, {ok: true});
  }
  return json(res, 404, {error: 'Not found'});
};
http.createServer(handler).listen(port, process.env.HOST || '127.0.0.1', () => {console.log('NeeDoh Hunter listening on ' + port); void tick(); setInterval(tick, 30000)});
