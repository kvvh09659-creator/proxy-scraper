'use strict';

const path = require('path');

/**
 * Central configuration. Values come from environment variables first,
 * and are then overridden by CLI flags (see src/index.js) via buildConfig().
 *
 * Nothing in here enforces "stop after N working proxies" — MAX_CANDIDATES is
 * strictly a technical ceiling on how many *candidates* (unchecked, deduped)
 * the pipeline will hold in memory / persist, to keep the run bounded on
 * machines with limited resources. It intentionally has nothing to do with
 * how many *working* proxies get returned.
 */
function int(val, def) {
  const n = parseInt(val, 10);
  return Number.isFinite(n) ? n : def;
}

function float(val, def) {
  const n = parseFloat(val);
  return Number.isFinite(n) ? n : def;
}

const defaults = {
  discoveryConcurrency: int(process.env.DISCOVERY_CONCURRENCY, 50),
  checkConcurrency: int(process.env.CHECK_CONCURRENCY, 200),

  requestTimeout: int(process.env.REQUEST_TIMEOUT, 10000),
  checkTimeout: int(process.env.CHECK_TIMEOUT, 8000),
  retryCount: int(process.env.RETRY_COUNT, 2),
  retryBaseDelay: int(process.env.RETRY_BASE_DELAY, 300),

  maxCandidates: int(process.env.MAX_CANDIDATES, 100000),

  geoipBatchSize: int(process.env.GEOIP_BATCH_SIZE, 100),
  geoipBatchDelayMs: int(process.env.GEOIP_BATCH_DELAY_MS, 1500),

  dbPath: process.env.DB_PATH || path.join(process.cwd(), 'data', 'proxies.db'),
  exportDir: process.env.EXPORT_DIR || path.join(process.cwd(), 'exports'),

  dashboardPort: int(process.env.DASHBOARD_PORT, 3000),

  // CLI-driven, no env default:
  country: null,        // e.g. 'DE'
  protocol: null,        // HTTP | HTTPS | SOCKS4 | SOCKS5
  minWorking: null,      // soft target, NOT a stop condition
  fresh: false,
  maxAgeMs: null,        // parsed from --max-age (e.g. "30m")
  checkMode: 'normal',   // quick | normal | deep
  startDashboard: false,
};

/**
 * Parse strings like "30m", "2h", "45s" into milliseconds.
 */
function parseDuration(str) {
  if (!str) return null;
  const m = String(str).trim().match(/^(\d+)\s*(ms|s|m|h|d)?$/i);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  const unit = (m[2] || 'ms').toLowerCase();
  const mult = { ms: 1, s: 1000, m: 60000, h: 3600000, d: 86400000 }[unit];
  return n * mult;
}

function buildConfig(cliOptions = {}) {
  const cfg = { ...defaults };

  if (cliOptions.country) cfg.country = cliOptions.country.toUpperCase();
  if (cliOptions.protocol) cfg.protocol = cliOptions.protocol.toUpperCase();
  if (cliOptions.minWorking != null) cfg.minWorking = int(cliOptions.minWorking, null);
  if (cliOptions.fresh) cfg.fresh = true;
  if (cliOptions.maxAge) cfg.maxAgeMs = parseDuration(cliOptions.maxAge);
  if (cliOptions.check) cfg.checkMode = cliOptions.check;
  if (cliOptions.maxCandidates) cfg.maxCandidates = int(cliOptions.maxCandidates, cfg.maxCandidates);
  if (cliOptions.output) cfg.exportDir = cliOptions.output;
  if (cliOptions.db) cfg.dbPath = cliOptions.db;
  if (cliOptions.discoveryConcurrency) cfg.discoveryConcurrency = int(cliOptions.discoveryConcurrency, cfg.discoveryConcurrency);
  if (cliOptions.checkConcurrency) cfg.checkConcurrency = int(cliOptions.checkConcurrency, cfg.checkConcurrency);
  if (cliOptions.dashboard) cfg.startDashboard = true;

  return cfg;
}

module.exports = { buildConfig, parseDuration };
