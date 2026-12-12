// Target has no public search API reachable from this VM (PX-captcha'd, and the
// search page is client-rendered), so the live catalog comes from Target's product
// sitemap: scan the PDP sitemap children for NeeDoh product URLs. Throttled to
// once a day by the caller, so new releases get picked up automatically.
const IDX = 'https://www.target.com/sitemap_pdp-index.xml.gz';
const PDP = /<loc>https:\/\/www\.target\.com\/p\/([^/]+)\/-\/A-(\d+)/g;
const title = slug => slug.split('-').map(w => w === 'Needoh' ? 'NeeDoh' : w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
export async function discoverNeedoh() {
  const idx = await fetch(IDX, {signal: AbortSignal.timeout(30000)}).then(r => r.text());
  const kids = [...idx.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].trim());
  const found = new Map();
  for (let i = 0; i < kids.length; i += 6) {
    const xmls = await Promise.all(kids.slice(i, i + 6).map(u => fetch(u, {signal: AbortSignal.timeout(60000)}).then(r => r.text())));
    for (const xml of xmls) for (const m of xml.matchAll(PDP)) if (/needoh|nee-doh/i.test(m[1])) found.set(m[2], m[1]);
  }
  return [...found].map(([id, slug]) => ({id, title: title(slug)}));
}