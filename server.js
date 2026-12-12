import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import webpush from 'web-push';
import {interval, seed, record, aggregate} from './core.js';
import {targetStockUrl, targetApiKey, parseTarget, nearbyStoresUrl, parseStores} from './target.js';
import {discoverNeedoh} from './discovery.js';
const root = path.dirname(fileURLToPath(import.meta.url));
const data = path.resolve(process.env.DATA_DIR || path.join(root, 'data'));
const port = Number(process.env.PORT || 8000);
const ownerEmail = process.env.EXE_OWNER_EMAIL?.trim().toLowerCase();
const ownerUrl = ownerEmail ? '/__exe.dev/login?redirect=%2F' : null;
fs.mkdirSync(data, {recursive: true, mode: 0o700});
function read(name, fallback) {try { return JSON.parse(fs.readFileSync(path.join(data, name), 'utf8')) } catch (e) {if (e.code === 'ENOENT') return fallback; throw e}}
function save(name, obj) {const f = path.join(data, name); fs.writeFileSync(f + '.tmp', JSON.stringify(obj), {mode: 0o600}); fs.renameSync(f + '.tmp', f)}
const keys = read('vapid.json', null) ?? webpush.generateVAPIDKeys();
save('vapid.json', keys);
webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@example.com', keys.publicKey, keys.privateKey);
const state = read('state.json', {items: seed.map(x => ({...x, status: 'unknown', stores: {}})), lastKnown: {}, events: [], checkedAt: null});
state.stores ??= [];
let subs = read('subscriptions.json', []), running = false, error = null, lastAttempt = null, nextCheck = null, blocked = false, timer;
function schedule(ms) {clearTimeout(timer); timer = setTimeout(check, ms); timer.unref()}
const storeKey = (stores = state.stores) => stores.map(s => s.id).join();
const miles = (a, b) => {
  const r = Math.PI / 180, h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2;
  return 7917.6 * Math.asin(Math.sqrt(h));
};
// Watch the Targets nearest the owner's device. A new store set starts a fresh silent baseline.
async function locate({lat, lng}) {
  if (![lat, lng].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw Error('Invalid location.');
  const here = {lat: +lat.toFixed(3), lng: +lng.toFixed(3)};
  if (state.location && state.stores.length && miles(state.location, here) < 1) return;
  const found = parseStores(await getJson(nearbyStoresUrl(here)));
  if (!found.length) throw Error('No Target stores within 25 miles.');
  const changed = storeKey(found) !== storeKey();
  Object.assign(state, {location: here, stores: found});
  if (changed) Object.assign(state, {items: [], lastKnown: {}, checkedAt: null});
  save('state.json', state);
  if (changed && !running && !blocked) schedule(0);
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
// a query param, since Jina can't forward request headers).
async function getJson(u) {
  const withKey = new URL(u); withKey.searchParams.set('key', targetApiKey);
  const jina = 'https://r.jina.ai/' + withKey;
  for (let i = 0; i < 3; i++) {
    for (const url of [u, jina]) {
      const r = await fetch(url, {redirect: 'error', signal: AbortSignal.timeout(22000), headers: url === u ? {accept: 'application/json', 'x-api-key': targetApiKey, 'user-agent': 'NeeDoh Hunter/1.0 (+https://needoh-hunter.exe.xyz)'} : undefined});
      if ([401, 403].includes(r.status)) blocked = true;
      if (!r.ok) continue;
      const text = await r.text();
      try {return JSON.parse(text)} catch {}
      const i = text.indexOf('{');
      if (i >= 0) {try {return JSON.parse(text.slice(i))} catch {}}
    }
    await new Promise(res => setTimeout(res, 5000 * (i + 1)))
  }
  throw Error('Target stock API is blocked (PerimeterX captcha)');
}
async function check() {
  if (running || blocked) return;
  running = true; lastAttempt = Date.now(); nextCheck = lastAttempt + interval;
  const stores = state.stores, key = storeKey();
  try {
    if (!stores.length) return;
    if (!state.discoveredAt || Date.now() - state.discoveredAt > 86400000) {
      state.discovered = await discoverNeedoh();
      state.discoveredAt = Date.now();
      save('state.json', state);
    }
    const products = [...seed, ...(state.discovered ?? []).filter(d => !seed.some(s => s.id === d.id))];
    // Redsky caps a request at 30 tcins, so fan out per store and per chunk.
    const chunks = [];
    for (let i = 0; i < products.length; i += 30) chunks.push(products.slice(i, i + 30));
    const perStore = await Promise.all(stores.map(async s => {
      const out = [];
      for (const c of chunks) out.push(...parseTarget(await getJson(targetStockUrl(s.id, c)), s.id, c).items);
      return out;
    }));
    const items = products.map(p => {
      const st = {}, qty = {};
      stores.forEach((s, si) => {
        const r = perStore[si].find(x => x.id === p.id);
        st[s.id] = r?.status ?? 'unknown';
        if (r?.quantity) qty[s.id] = r.quantity;
      });
      return {...p, status: aggregate(Object.values(st)), stores: st, qty, where: stores.filter(s => st[s.id] === 'in_stock').map(s => s.short)};
    });
    if (storeKey() !== key) return; // moved mid-check
    const fresh = record(state, {captured: Date.now(), items});
    for (const x of state.items) for (const k of Object.keys(x.stores)) if (!stores.some(s => s.id === k)) delete x.stores[k];
    save('state.json', state); error = null;
    if (fresh.length) {
      const first = fresh[0];
      const where = [...new Set(fresh.flatMap(x => x.where))];
      const payload = {title: fresh.length === 1 ? first.title + ' is in stock' : fresh.length + ' NeeDoh restocks', body: (where.length ? where.join(' · ') + ' · ' : '') + fresh.map(x => x.title).slice(0, 3).join(', '), url: '/', tag: 'restock-' + Date.now()};
      await Promise.all(subs.map(s => push(s, payload)));
    }
  } catch (e) {error = /^Target/.test(e.message) ? e.message : 'Stock check could not be reached or read'; console.warn(e)}
  finally {running = false; if (blocked) nextCheck = null; else schedule(storeKey() !== key ? 0 : Math.max(500, nextCheck - Date.now()))}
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
  const canManage = ownerEmail ? !!req.headers['x-exedev-userid'] && req.headers['x-exedev-email']?.toLowerCase() === ownerEmail : process.env.DEV_ALLOW_PUSH === '1' && req.socket.localAddress === '127.0.0.1';
  res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  const u = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && assets[u.pathname]) {const file = assets[u.pathname]; res.writeHead(200, {'content-type': mime[file.split('.').at(-1)]}); fs.createReadStream(path.join(root, 'public', file)).pipe(res); return}
  if (req.method === 'GET' && u.pathname === '/api/status') return json(res, 200, {blocked, error, lastAttempt, nextCheck, checkedAt: state.checkedAt, items: state.items, events: state.events, stores: state.stores, publicKey: canManage ? keys.publicKey : null, ownerUrl: canManage ? null : ownerUrl});
  if (req.method === 'POST' && ['/api/subscribe', '/api/unsubscribe', '/api/test', '/api/location'].includes(u.pathname)) {
    if (!canManage) return json(res, 404, {error: 'Not found'});
    if (req.headers['sec-fetch-site'] !== 'same-origin' || !req.headers['content-type']?.startsWith('application/json')) return json(res, 403, {error: 'Open the dashboard to manage alerts.'});
    if (u.pathname === '/api/location') {
      try {await locate(await body(req)); return json(res, 200, {ok: true})}
      catch (e) {return json(res, 400, {error: e.message})}
    }
    try {
      const s = safeSub(await body(req)), found = subs.some(x => x.endpoint === s.endpoint);
      if (u.pathname === '/api/subscribe') {if (!found && subs.length >= 12) return json(res, 409, {error: 'Device limit reached.'}); subs = [...subs.filter(x => x.endpoint !== s.endpoint), s]; save('subscriptions.json', subs);}
      if (u.pathname === '/api/unsubscribe') {subs = subs.filter(x => x.endpoint !== s.endpoint); save('subscriptions.json', subs);}
      if (u.pathname === '/api/test') {
        if (!found) return json(res, 409, {error: 'Enable alerts on this device first.'});
        if (Date.now() - (lastTest.get(s.endpoint) || 0) < 15000) return json(res, 429, {error: 'Wait a few seconds before testing again.'});
        lastTest.set(s.endpoint, Date.now());
        if (!await push(s, {title: 'NeeDoh Hunter test', body: 'This device is set up for NeeDoh restock alerts.', url: '/', tag: 'needoh-test'})) return json(res, 502, {error: "The browser’s push service did not accept the test."});
      }
      return json(res, 200, {ok: true});
    } catch {return json(res, 400, {error: 'unable to use that notification subscription.'})}
  }
  return json(res, 404, {error: 'Not found'});
};
const host = process.env.HOST || '127.0.0.1';
if (ownerEmail && host !== '127.0.0.1') throw Error('exe.dev authenticated mode requires a loopback listener.');
http.createServer(handler).listen(port, host, () => {console.log('NeeDoh Hunter listening on ' + port); void check()});