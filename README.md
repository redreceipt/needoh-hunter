# NeeDoh Hunter
An exe.dev dashboard that watches NeeDoh shelf stock at the 3 Target stores nearest the owner (within 25 miles), and sends web-push alerts on restocks.

## How it works
- Location: the signed-in owner taps **Use my location** (refreshed automatically on open once allowed). The server looks up the nearest stores via Target's `nearby_stores_v1` and keeps them in `data/state.json`. Moving to a different set of stores starts a new silent baseline.
- `core.js`: check interval (10 min), seed products, restock detection.
- `discovery.js`: once a day, scans Target's product sitemap for NeeDoh listings and tracks them alongside the seed list. Listings Target never reports for any store stay polled but hidden.
- `target.js` / `server.js`: checks every product at every store via Target's fulfillment API (30 products per request), falling back to Jina Reader when PerimeterX blocks the VM.
- The first check is a silent baseline. Later out-of-stock → in-stock changes alert subscribed devices. Failed or stale (>30 min) readings show as unverified.

## Deploy
Copy the code to the VM, then run `bash install.sh` there:

```sh
rsync -a --exclude .git --exclude node_modules --exclude data ./ needoh-hunter.exe.xyz:needoh-hunter/
```

`install.sh` installs dependencies and the `needoh-hunter` systemd user service on port 8000. Configure `~/.config/needoh-hunter.env` (mode 0600):
- `EXE_OWNER_EMAIL`: the only exe.dev user who can manage alerts.
- `VAPID_SUBJECT`: `mailto:` contact for web push.

Restart with `systemctl --user restart needoh-hunter`. Keep `data/`; it holds state, subscriptions and VAPID keys.

## Alerts on iPhone
In Safari, Share → Add to Home Screen. Open it from the icon, sign in via **Owner alert settings**, then use **Enable alerts** and **Test alert**.

## Tests
`npm test`

## License

MIT
