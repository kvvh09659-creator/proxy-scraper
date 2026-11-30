'use strict';

const pLimit = require('p-limit');

/**
 * Run `items` through `worker` with bounded concurrency, collecting results
 * via Promise.allSettled semantics (a single item's failure never aborts
 * the batch). Supports an optional onProgress callback fired after each
 * settled item, so callers can drive live stats.
 */
async function runPool(items, concurrency, worker, onProgress = null) {
  const limit = pLimit(Math.max(1, concurrency));
  let done = 0;

  const tasks = items.map((item, idx) =>
    limit(async () => {
      const settled = await Promise.allSettled([worker(item, idx)]);
      done += 1;
      if (onProgress) onProgress(done, items.length);
      const outcome = settled[0];
      if (outcome.status === 'fulfilled') {
        return { ok: true, value: outcome.value, item };
      }
      return { ok: false, error: outcome.reason, item };
    })
  );

  return Promise.allSettled(tasks).then((results) =>
    results.map((r) => (r.status === 'fulfilled' ? r.value : { ok: false, error: r.reason }))
  );
}

module.exports = { runPool };
