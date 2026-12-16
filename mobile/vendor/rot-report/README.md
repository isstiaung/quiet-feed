# Copied from Rot Report

These files come from the Rot Report project (codename info-diet). Don't edit
them here. To update them:

```
node scripts/update-rot-report.js <path to the info-diet repo>
npm run sync
```

| File | What it is |
|---|---|
| `collector.iife.js` | The collector that runs inside a site's page when reporting is on. Built in that repo with `RELEASE=1 npm run build -w @info-diet/core`. |
| `x.site.json`, `instagram.site.json` | How the collector reads each site. The fallback, and the floor: an update from the server may never drop a private page listed here. |
| `definitions-public-key.txt` | Public key. An update from the server must be signed with the matching private key, which only the user holds. |
| `SOURCE.json` | The commit these came from and each file's SHA-256. `npm run sync` refuses to run if a file no longer matches. |
