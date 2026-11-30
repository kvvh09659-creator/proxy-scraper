'use strict';

/**
 * Merge raw candidates into unique records keyed by protocol+ip+port.
 * The same proxy found in 20 different sources becomes ONE record whose
 * `sources` array lists every contributing source name — never 20 records.
 *
 * A hard `maxCandidates` ceiling is applied here (after full discovery),
 * to bound memory/DB usage on very large scans. It is a technical safety
 * valve, not a target: raising MAX_CANDIDATES simply raises the ceiling.
 */
function dedupeCandidates(candidates, maxCandidates) {
  const now = Date.now();
  const map = new Map();

  for (const c of candidates) {
    if (!c.ip || !c.port || !c.protocol) continue;
    const key = `${c.protocol}|${c.ip}|${c.port}`;

    if (!map.has(key)) {
      if (map.size >= maxCandidates) continue; // ceiling reached, keep scanning list for existing keys' extra sources
      map.set(key, {
        ip: c.ip,
        port: c.port,
        protocol: c.protocol,
        countryHint: c.countryHint || null,
        anonymityHint: c.anonymityHint || null,
        sources: new Set([c.source]),
        firstSeen: now,
        lastSeen: now,
      });
    } else {
      const rec = map.get(key);
      rec.sources.add(c.source);
      rec.lastSeen = now;
      if (!rec.countryHint && c.countryHint) rec.countryHint = c.countryHint;
      if (!rec.anonymityHint && c.anonymityHint) rec.anonymityHint = c.anonymityHint;
    }
  }

  return Array.from(map.values()).map((r) => ({ ...r, sources: Array.from(r.sources) }));
}

module.exports = { dedupeCandidates };
