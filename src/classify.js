'use strict';

// Known hosting/cloud providers -> datacenter, high confidence.
const DATACENTER_PATTERNS = [
  'amazon', 'aws', 'google cloud', 'google llc', 'microsoft', 'azure', 'digitalocean',
  'ovh', 'hetzner', 'linode', 'akamai', 'cloudflare', 'contabo', 'scaleway', 'vultr',
  'alibaba', 'tencent', 'oracle corp', 'leaseweb', 'choopa', 'm247', 'datacamp',
  'server', 'hosting', 'colocation', 'data center', 'datacenter', 'vps',
];

// Known mobile carriers -> mobile, medium confidence.
const MOBILE_PATTERNS = [
  'vodafone', 't-mobile', 'telekom deutschland', 'verizon wireless', 'at&t mobility',
  'orange sa', 'telefonica', 'vimpelcom', 'mtn ', 'mobile', 'wireless', 'cellular',
  'lte', 'o2 ', '3g', '4g', '5g',
  // German mobile-network operators specifically (helps DE mobile classification;
  // still requires the ASN/org string to actually say so — never inferred from
  // the scrape source name).
  'telefonica germany', 'telefonica deutschland', 'o2 germany', 'o2 deutschland',
  'vodafone gmbh mobilfunk', 'vodafone germany mobile', 'telekom deutschland mobilfunk',
  't-mobile deutschland', 'drillisch', '1&1 mobilfunk', 'congstar', 'freenet mobile',
  'deutsche telekom mobilfunk',
];

// Known consumer/residential ISPs -> residential, medium confidence.
const RESIDENTIAL_PATTERNS = [
  'comcast', 'deutsche telekom ag', 'telekom deutschland gmbh', 'vodafone gmbh',
  'virgin media', 'bt group', 'kabel deutschland', '1&1', 'unitymedia', 'telia',
  'kpn', 'sky broadband', 'charter communications', 'cox communications', 'spectrum',
  'residential', 'broadband', 'dsl', 'cable',
];

function matchAny(haystack, patterns) {
  return patterns.some((p) => haystack.includes(p));
}

/**
 * Classify proxy `type` strictly from ASN/ISP/organization strings returned
 * by GeoIP — never from the name of the source it was scraped from.
 * Returns { type, typeConfidence } where typeConfidence in [0, 1].
 * Insufficient data -> { type: 'unknown', typeConfidence: 0 }.
 */
function classifyType({ isp, organization, asn }) {
  const haystack = `${isp || ''} ${organization || ''} ${asn || ''}`.toLowerCase().trim();
  if (!haystack) return { type: 'unknown', typeConfidence: 0 };

  if (matchAny(haystack, DATACENTER_PATTERNS)) {
    return { type: 'datacenter', typeConfidence: 0.85 };
  }
  if (matchAny(haystack, MOBILE_PATTERNS)) {
    return { type: 'mobile', typeConfidence: 0.6 };
  }
  if (matchAny(haystack, RESIDENTIAL_PATTERNS)) {
    return { type: 'residential', typeConfidence: 0.55 };
  }

  return { type: 'unknown', typeConfidence: 0 };
}

/**
 * Rotation detection from repeated external-IP samples across checks.
 * `samples` is an array of externalIp strings observed for the SAME
 * proxy:port over time (deep-check second sample, and/or later re-checks).
 */
function classifyRotation(samples) {
  const distinct = new Set(samples.filter(Boolean));
  if (samples.length < 2) return { rotationDetected: false, rotationConfidence: 0 };
  if (distinct.size <= 1) return { rotationDetected: false, rotationConfidence: Math.min(0.3, samples.length * 0.05) };

  const confidence = Math.min(0.95, 0.5 + (distinct.size - 1) / samples.length);
  return { rotationDetected: true, rotationConfidence: Number(confidence.toFixed(2)) };
}

module.exports = { classifyType, classifyRotation };
