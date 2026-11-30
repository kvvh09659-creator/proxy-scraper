# Proxy Scraper (ProxyBroker-style pipeline)

Mass discovery, verification, classification and export of **publicly published**
proxy endpoints. Architecture inspired by [ProxyBroker](https://github.com/constverum/ProxyBroker),
reimplemented in Node.js.

Pipeline:

```
PUBLIC SOURCES → DISCOVERY → CANDIDATES → DEDUPLICATION → PARALLEL CHECK →
GEOIP → PROTOCOL DETECTION → ANONYMITY → TYPE CLASSIFICATION → FRESHNESS →
COUNTRY FILTER → SQLite + JSON + TXT + CSV → WEB DASHBOARD
```

## What this does — and doesn't — do

- Only reads plain, unauthenticated public lists/APIs/raw files/HTML tables.
- Never bypasses CAPTCHA, login walls, or paywalls.
- Never uses private or leaked proxy databases.
- Does **not** artificially cap results at 1000, or at any round number —
  `MAX_CANDIDATES` is a technical safety ceiling on the candidate pool
  (default 100k, configurable), not a target.
- Does **not** claim a proxy is German, mobile, residential, or rotating
  without actual evidence (GeoIP/ASN data, repeated-sample IP changes).
  Where evidence is insufficient, fields are honestly reported as `unknown`
  with `typeConfidence: 0`.
- Cannot and does not guarantee 1000+ working DE proxies — if public sources
  don't have that many, the tool reports the real number.

## Install

```bash
npm install
cp .env.example .env   # tweak concurrency/timeouts if you want
```

## Run

```bash
node src/index.js --country DE
node src/index.js --country DE --min-working 1000
node src/index.js --country DE --protocol SOCKS5
node src/index.js --country DE --fresh --max-age 30m
node src/index.js --country DE --check deep
node src/index.js --country DE --max-candidates 50000
node src/index.js --country DE --output exports/ --dashboard
```

`--min-working` is a **soft target**, not a stop condition: the pipeline
keeps discovering and checking the full candidate pool regardless of when
(or whether) that number is reached. Only after every source has been
scanned and every candidate checked does the run report final counts.

## Dashboard

```bash
node src/server.js
# or: node src/index.js --country DE --dashboard
```

Open http://localhost:3000 for live totals, historical charts (candidates /
working / Germany-working over time), and a filterable proxy table
(country, protocol, type, anonymity, working, latency, freshness).

## Extending sources

Add entries to `src/sources/index.js`. Each source just needs a public URL
and a `format` (`txt` | `csv` | `json` | `html`) or a custom `parse(body)`
function — the more sources you add, the larger the candidate pool.

## Notes on classification honesty

- **Anonymity** (`transparent` / `anonymous` / `elite` / `unknown`) is derived
  by comparing headers a public echo endpoint sees through the proxy against
  your real IP — not guessed.
- **Type** (`datacenter` / `residential` / `mobile` / `unknown`) is derived
  from the ASN/ISP/organization string returned by GeoIP, matched against
  known hosting-provider / carrier / consumer-ISP patterns — never from the
  name of the source the candidate came from. `typeConfidence` reflects how
  strong that match was.
- **Rotation** is flagged only when repeated external-IP samples for the
  same proxy actually differ, with a confidence score based on sample count.
