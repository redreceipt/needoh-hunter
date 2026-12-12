# NeeDoh Hunter
Private exe.dev dashboard that watches NeeDoh shelf stock at Target Simpsonville (#1870), Woodruff Rd (#1182) and Taylors (#1937), and sends web-push alerts on restocks.

## How it works
- `core.js`: stores, check interval (10 min), seed products, restock detection.
- `discovery.js`: once a day, scans Target's product sitemap for NeeDoh listings and tracks them alongside the seed list. Listings Target never reports for any store stay polled but hidden.
- `target.js` / `server.js`: checks every product at every store via Target's fulfillment API (30 products per request), falling back to Jina Reader when PerimeterX blocks the VM.
- The first check is a silent baseline. Later out-of-stock → in-stock changes alert subscribed devices. Failed or stale (>30 min) readings show as unverified.

## Deploy
On the VM, run `bash install.sh`. It installs dependencies and the `needoh-hunter` systemd user service on port 8000. Configure `~/.config/needoh-hunter.env` (mode 0600):
- `EXE_OWNER_EMAIL`: the only exe.dev user who can manage alerts.
- `VAPID_SUBJECT`: `mailto:` contact for web push.

Restart with `systemctl --user restart needoh-hunter`. Keep `data/`; it holds state, subscriptions and VAPID keys.

## Alerts on iPhone
In Safari, Share → Add to Home Screen. Open it from the icon, sign in via **Owner alert settings**, then use **Enable alerts** and **Test alert**.

## Tests
`npm test`
