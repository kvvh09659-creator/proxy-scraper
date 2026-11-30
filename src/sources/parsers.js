'use strict';

const cheerio = require('cheerio');

const IP_PORT_RE = /(\d{1,3}(?:\.\d{1,3}){3})\s*[:,\s]\s*(\d{2,5})/g;
const PROTO_IP_PORT_RE = /(https?|socks[45])\s*:\/\/\s*(\d{1,3}(?:\.\d{1,3}){3})\s*:\s*(\d{2,5})/gi;

function isValidIp(ip) {
  return ip.split('.').every((o) => {
    const n = Number(o);
    return n >= 0 && n <= 255;
  });
}

function isValidPort(port) {
  const n = Number(port);
  return n > 0 && n <= 65535;
}

/**
 * Plain text lists of "ip:port" (one per line), optionally prefixed with a
 * scheme (http://, socks5://, ...). If no scheme is present, `protocolHint`
 * (from the source definition) is used.
 */
function parsePlainList(text, protocolHint) {
  const out = [];
  if (!text) return out;

  let m;
  PROTO_IP_PORT_RE.lastIndex = 0;
  const withScheme = new Set();
  while ((m = PROTO_IP_PORT_RE.exec(text)) !== null) {
    const [, scheme, ip, port] = m;
    if (!isValidIp(ip) || !isValidPort(port)) continue;
    const protocol = scheme.toUpperCase();
    out.push({ ip, port: Number(port), protocol });
    withScheme.add(`${ip}:${port}`);
  }

  if (protocolHint) {
    IP_PORT_RE.lastIndex = 0;
    while ((m = IP_PORT_RE.exec(text)) !== null) {
      const [, ip, port] = m;
      if (!isValidIp(ip) || !isValidPort(port)) continue;
      const key = `${ip}:${port}`;
      if (withScheme.has(key)) continue; // already captured with explicit scheme
      out.push({ ip, port: Number(port), protocol: protocolHint.toUpperCase() });
    }
  }

  return out;
}

/**
 * CSV with columns that may include ip, port, protocol, country in any order.
 * Falls back to plain ip:port scanning if headers aren't recognized.
 */
function parseCsv(text, protocolHint) {
  if (!text) return [];
  const lines = text.split(/\r?\n/).filter(Boolean);
  if (lines.length === 0) return [];

  const header = lines[0].toLowerCase().split(',').map((h) => h.trim());
  const ipIdx = header.indexOf('ip');
  const portIdx = header.indexOf('port');

  if (ipIdx === -1 || portIdx === -1) {
    return parsePlainList(text, protocolHint);
  }

  const protoIdx = header.indexOf('protocol');
  const countryIdx = header.indexOf('country');
  const out = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    const ip = cols[ipIdx];
    const port = cols[portIdx];
    if (!ip || !port || !isValidIp(ip) || !isValidPort(port)) continue;
    const protocol = (protoIdx !== -1 && cols[protoIdx]) ? cols[protoIdx].toUpperCase() : (protocolHint || 'HTTP').toUpperCase();
    const countryHint = countryIdx !== -1 ? cols[countryIdx] : null;
    out.push({ ip, port: Number(port), protocol, countryHint });
  }
  return out;
}

/**
 * JSON API responses. `extract` is a per-source function mapping the parsed
 * JSON body to an array of { ip, port, protocol, countryHint }.
 */
function parseJson(rawOrParsed, extract) {
  try {
    const data = typeof rawOrParsed === 'string' ? JSON.parse(rawOrParsed) : rawOrParsed;
    const items = extract(data) || [];
    return items
      .filter((it) => it && it.ip && it.port && isValidIp(it.ip) && isValidPort(it.port))
      .map((it) => ({
        ip: it.ip,
        port: Number(it.port),
        protocol: String(it.protocol || 'HTTP').toUpperCase(),
        countryHint: it.countryHint || null,
      }));
  } catch (e) {
    return [];
  }
}

/**
 * Generic HTML-table scraper for sites like free-proxy-list.net / sslproxies.org
 * that render a <table> with IP / Port / Country / ... columns.
 */
function parseHtmlTable(html, protocolHint) {
  const out = [];
  if (!html) return out;
  const $ = cheerio.load(html);

  $('table').each((_, table) => {
    const headers = $(table)
      .find('thead th, tr:first-child th, tr:first-child td')
      .map((__, th) => $(th).text().trim().toLowerCase())
      .get();

    const ipCol = headers.findIndex((h) => h.includes('ip'));
    const portCol = headers.findIndex((h) => h.includes('port'));
    if (ipCol === -1 || portCol === -1) return;

    const countryCol = headers.findIndex((h) => h.includes('country') || h.includes('code'));
    const httpsCol = headers.findIndex((h) => h.includes('https'));
    const anonCol = headers.findIndex((h) => h.includes('anon'));

    $(table)
      .find('tbody tr, tr')
      .each((__, tr) => {
        const cells = $(tr)
          .find('td')
          .map((___, td) => $(td).text().trim())
          .get();
        if (cells.length === 0) return;

        const ip = cells[ipCol];
        const port = cells[portCol];
        if (!ip || !port || !isValidIp(ip) || !isValidPort(port)) return;

        let protocol = protocolHint ? protocolHint.toUpperCase() : 'HTTP';
        if (httpsCol !== -1) {
          const isHttps = /yes|true/i.test(cells[httpsCol] || '');
          protocol = isHttps ? 'HTTPS' : 'HTTP';
        }

        const countryHint = countryCol !== -1 ? cells[countryCol] : null;
        const anonymityHint = anonCol !== -1 ? cells[anonCol] : null;

        out.push({ ip, port: Number(port), protocol, countryHint, anonymityHint });
      });
  });

  return out;
}

module.exports = { parsePlainList, parseCsv, parseJson, parseHtmlTable, isValidIp, isValidPort };
