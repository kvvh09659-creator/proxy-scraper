'use strict';

const { SOURCES, parseSourceBody } = require('./sources');
const { fetchWithRetry } = require('./utils/httpClient');
const { runPool } = require('./utils/concurrency');

/**
 * Fetch every registered source, in parallel (bounded by
 * config.discoveryConcurrency), and return the union of all candidates.
 *
 * This function does NOT deduplicate and does NOT stop early once "enough"
 * candidates have been found — every source in SOURCES is queried exactly
 * once per run, regardless of how many candidates have already accumulated.
 * The only ceiling applied is config.maxCandidates, and even that is applied
 * only after all sources have been processed (see index.js), never mid-scan.
 */
async function discoverAll(config, stats) {
  stats.setSourcesTotal(SOURCES.length);

  const candidates = [];
  const perSourceCounts = {};

  await runPool(
    SOURCES,
    config.discoveryConcurrency,
    async (source) => {
      const res = await fetchWithRetry(source.url, {
        timeout: config.requestTimeout,
        retries: config.retryCount,
        baseDelay: config.retryBaseDelay,
      });

      if (!res.ok) {
        perSourceCounts[source.name] = { ok: false, count: 0, error: res.error };
        return;
      }

      let parsed = [];
      try {
        parsed = parseSourceBody(source, res.data) || [];
      } catch (e) {
        perSourceCounts[source.name] = { ok: false, count: 0, error: e.message };
        return;
      }

      for (const p of parsed) {
        candidates.push({
          ip: p.ip,
          port: p.port,
          protocol: String(p.protocol || source.protocolHint || 'HTTP').toUpperCase(),
          countryHint: p.countryHint || null,
          anonymityHint: p.anonymityHint || null,
          source: source.name,
        });
      }

      perSourceCounts[source.name] = { ok: true, count: parsed.length };
      stats.incCandidates(parsed.length);
    },
    (done) => stats.setSourcesDone(done)
  );

  return { candidates, perSourceCounts };
}

module.exports = { discoverAll };
