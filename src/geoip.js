'use strict';

const axios = require('axios');
const { sleep } = require('./utils/httpClient');

const BATCH_URL = 'http://ip-api.com/batch?fields=status,message,query,countryCode,isp,org,as';

/**
 * Resolve country/ASN/ISP/org for a list of IPs using ip-api.com's free
 * batch endpoint (up to 100 IPs per call, rate-limited to ~45 req/min).
 * We space batches out with geoipBatchDelayMs to stay under that limit.
 *
 * Returns a Map keyed by ip -> { country, asn, isp, organization }.
 */
async function resolveGeoIp(ips, config) {
  const unique = Array.from(new Set(ips));
  const batchSize = config.geoipBatchSize || 100;
  const result = new Map();

  for (let i = 0; i < unique.length; i += batchSize) {
    const batch = unique.slice(i, i + batchSize);
    try {
      const res = await axios.post(
        BATCH_URL,
        batch.map((q) => ({ query: q })),
        { timeout: config.requestTimeout, proxy: false }
      );
      for (const entry of res.data || []) {
        if (entry.status !== 'success') continue;
        result.set(entry.query, {
          country: entry.countryCode || null,
          asn: entry.as || null,
          isp: entry.isp || null,
          organization: entry.org || null,
        });
      }
    } catch (e) {
      // A failed batch just means those IPs stay unresolved (country=null);
      // they are not dropped from the pipeline.
    }

    if (i + batchSize < unique.length) {
      await sleep(config.geoipBatchDelayMs || 1500);
    }
  }

  return result;
}

module.exports = { resolveGeoIp };
