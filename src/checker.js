'use strict';

const axios = require('axios');
const { HttpProxyAgent } = require('http-proxy-agent');
const { HttpsProxyAgent } = require('https-proxy-agent');
const { SocksProxyAgent } = require('socks-proxy-agent');

const IP_ECHO_URL = 'https://api.ipify.org?format=json';
const HEADER_ECHO_URL = 'https://httpbin.org/headers';

let realIpCache = null;

async function getRealIp(timeout) {
  if (realIpCache) return realIpCache;
  try {
    const res = await axios.get(IP_ECHO_URL, { timeout, proxy: false });
    realIpCache = res.data && res.data.ip;
  } catch (e) {
    realIpCache = null;
  }
  return realIpCache;
}

function buildAgent(protocol, ip, port, timeout) {
  const proto = protocol.toLowerCase();
  if (proto === 'http') {
    return new HttpProxyAgent(`http://${ip}:${port}`, { timeout });
  }
  if (proto === 'https') {
    return new HttpsProxyAgent(`http://${ip}:${port}`, { timeout });
  }
  if (proto === 'socks4' || proto === 'socks5') {
    return new SocksProxyAgent(`${proto}://${ip}:${port}`, { timeout });
  }
  throw new Error(`Unsupported protocol: ${protocol}`);
}

async function timedRequest(url, agent, timeout) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  const start = Date.now();
  try {
    const res = await axios.get(url, {
      httpAgent: agent,
      httpsAgent: agent,
      proxy: false,
      timeout,
      signal: controller.signal,
      validateStatus: (s) => s >= 200 && s < 500,
    });
    return { ok: true, ms: Date.now() - start, data: res.data, status: res.status };
  } catch (err) {
    return { ok: false, ms: Date.now() - start, error: err.message || String(err) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Determine anonymity level by inspecting what the target sees.
 * transparent: real client IP leaks through (X-Forwarded-For/Via reveals it)
 * anonymous:   proxy identifies itself (Via/Proxy-Connection) but hides real IP
 * elite:       no proxy-revealing headers at all
 * unknown:     couldn't determine (request failed, ambiguous response)
 */
async function detectAnonymity(agent, timeout, realIp) {
  const res = await timedRequest(HEADER_ECHO_URL, agent, timeout);
  if (!res.ok || !res.data) return 'unknown';

  let headers;
  try {
    headers = (typeof res.data === 'string' ? JSON.parse(res.data) : res.data).headers || {};
  } catch (e) {
    return 'unknown';
  }

  const flat = JSON.stringify(headers).toLowerCase();
  const revealsProxy = /via|x-forwarded-for|proxy-connection|forwarded/.test(flat);
  const revealsRealIp = realIp && flat.includes(realIp.toLowerCase());

  if (revealsRealIp) return 'transparent';
  if (revealsProxy) return 'anonymous';
  return 'elite';
}

/**
 * quick: single connection + timeout, no external validation beyond status.
 * normal: connection + external-IP round trip (also gives us latency + a
 *         sample for GeoIP) + anonymity check.
 * deep: normal, plus a second, later round trip to catch instability and
 *       gather a rotation-detection sample.
 */
async function checkProxy(proxy, mode, config, realIp) {
  const { protocol, ip, port } = proxy;
  let agent;
  try {
    agent = buildAgent(protocol, ip, port, config.checkTimeout);
  } catch (e) {
    return { working: false, error: e.message };
  }

  if (mode === 'quick') {
    const res = await timedRequest(IP_ECHO_URL, agent, config.checkTimeout);
    return { working: res.ok, responseTime: res.ok ? res.ms : null, error: res.ok ? null : res.error };
  }

  const first = await timedRequest(IP_ECHO_URL, agent, config.checkTimeout);
  if (!first.ok) {
    return { working: false, error: first.error };
  }

  let externalIp = null;
  try {
    externalIp = (typeof first.data === 'string' ? JSON.parse(first.data) : first.data).ip;
  } catch (e) { /* ignore */ }

  const anonymity = await detectAnonymity(agent, config.checkTimeout, realIp);

  const result = {
    working: true,
    responseTime: first.ms,
    externalIp,
    anonymity,
  };

  if (mode === 'deep') {
    await new Promise((r) => setTimeout(r, 500));
    const second = await timedRequest(IP_ECHO_URL, agent, config.checkTimeout);
    let externalIp2 = null;
    try {
      externalIp2 = second.ok && (typeof second.data === 'string' ? JSON.parse(second.data) : second.data).ip;
    } catch (e) { /* ignore */ }

    result.stable = second.ok;
    result.secondResponseTime = second.ok ? second.ms : null;
    result.rotationSample = externalIp2 && externalIp2 !== externalIp;
  }

  return result;
}

module.exports = { checkProxy, getRealIp, buildAgent };
