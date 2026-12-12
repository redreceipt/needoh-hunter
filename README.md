# NeeDoh Hunter
Restock radar for NeeDoh at the Target stores nearest you, with web-push alerts. No accounts: your location stays in your browser, and each device's alerts follow its own stores.

Live: https://needoh-hunter.exe.xyz

## How it works
- Location: **Use my location** (rounded to ~1 km) or a ZIP code finds the 3 nearest Targets within 25 miles via Target's `nearby_stores_v1`. It's remembered in `localStorage` and refreshed on open once location access is allowed.
- The server watches every store with an alert subscriber or a viewer in the last 24 hours, up to 40 stores. Past that, new stores show as not tracked.
- `core.js`: check interval (10 min per store), capacity, seed products, per-store restock detection and alert routing.
- `discovery.js`: once a day, scans Target's product sitemap for NeeDoh listings and tracks them alongside the seed list. Listings Target never reports for a store stay polled but hidden.
- `target.js` / `server.js`: checks each store via Target's fulfillment API (30 products per request), falling back to Jina Reader when PerimeterX blocks the VM. If Target refuses outright, checks pause for 30 minutes.
- A store's first check is a silent baseline. Later out-of-stock → in-stock changes alert devices watching that store. Failed or stale (>30 min) readings show as unverified.
- Guardrails: 20 uncached store lookups a minute (lookups are cached a day), 500 alert devices.

## Deploy
Copy the code to the VM, then run `bash install.sh` there:

```sh
rsync -a --exclude .git --exclude node_modules --exclude data ./ needoh-hunter.exe.xyz:needoh-hunter/
```

`install.sh` installs dependencies and the `needoh-hunter` systemd user service on port 8000. Set `VAPID_SUBJECT` (a `mailto:` contact for web push) in `~/.config/needoh-hunter.env` (mode 0600).

Restart with `systemctl --user restart needoh-hunter`. Keep `data/`; it holds state, subscriptions and VAPID keys.

## Alerts on iPhone
In Safari, Share → Add to Home Screen. Open it from the icon, pick a location, then use **Enable alerts** and **Test alert**.

## Tests
`npm test`

## License

MIT
