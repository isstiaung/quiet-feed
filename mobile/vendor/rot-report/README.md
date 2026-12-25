# Copied from Rot Report

These files come from the [Rot Report](https://github.com/isstiaung/rot-report)
project. Don't edit them here. To update
them:

```
node scripts/update-rot-report.js <path to the Rot Report repo>
npm run sync
```

| File | What it is |
|---|---|
| `collector.iife.js` | The collector that runs inside a site's page when reporting is on. Built in that repo with `RELEASE=1 npm run build -w @rot-report/core`. |
| `x.site.json`, `instagram.site.json` | How the collector reads each site. The fallback, and the floor: an update from the server may never drop a private page listed here. |
| `definitions-public-key.txt`, `definitions-public-key-next.txt` | Public keys: the current one and a standby. An update from the server must be signed with the private half of one of them, which only the user holds. The standby exists so a lost key can be retired without everyone reinstalling. |
| `SOURCE.json` | The commit these came from and each file's SHA-256. `npm run sync` refuses to run if a file no longer matches. |
