'use strict';

const axios = require('axios');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * GET a URL with a hard timeout (AbortController), retrying on failure
 * with exponential backoff + jitter. Never throws for "expected" failures —
 * callers get { ok: false, error } instead of exceptions.
 */
async function fetchWithRetry(url, {
  timeout = 10000,
  retries = 2,
  baseDelay = 300,
  headers = {},
  agent = null,
  responseType = 'text',
} = {}) {
  let lastError = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    try {
      const axiosConfig = {
        signal: controller.signal,
        timeout,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; ProxyScraper/1.0; +https://github.com/constverum/ProxyBroker)',
          ...headers,
        },
        responseType: responseType === 'json' ? 'json' : 'text',
        validateStatus: (s) => s >= 200 && s < 400,
      };

      if (agent) {
        axiosConfig.httpAgent = agent;
        axiosConfig.httpsAgent = agent;
        axiosConfig.proxy = false; // prevent axios from also reading env proxy vars
      }

      const res = await axios.get(url, axiosConfig);
      clearTimeout(timer);
      return { ok: true, status: res.status, data: res.data, headers: res.headers };
    } catch (err) {
      clearTimeout(timer);
      lastError = err;

      if (attempt < retries) {
        const jitter = Math.random() * baseDelay;
        const delay = baseDelay * Math.pow(2, attempt) + jitter;
        await sleep(delay);
        continue;
      }
    }
  }

  return { ok: false, error: lastError ? (lastError.message || String(lastError)) : 'unknown error' };
}

module.exports = { fetchWithRetry, sleep };
