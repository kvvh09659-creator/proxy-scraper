'use strict';

const { parsePlainList, parseCsv, parseJson, parseHtmlTable } = require('./parsers');

/**
 * Each entry is a fully public, unauthenticated endpoint:
 *   - name:      identifier stored in the proxy's `sources` array
 *   - url:       public URL (no login, no API key, no paywall)
 *   - format:    'txt' | 'csv' | 'json' | 'html'
 *   - protocolHint: protocol to assume when the source doesn't state one
 *   - parse(body): -> [{ ip, port, protocol, countryHint? }]
 *
 * This list is intentionally extensible: add more entries here (GitHub raw
 * lists, mirrors, aggregator APIs, HTML tables, ...) to widen discovery.
 * Nothing here bypasses CAPTCHA, login walls or paywalls — every URL is a
 * plain public list/API/raw file.
 *
 * NOTE on volume vs. mobile/residential proxies: adding more sources raises
 * the total candidate count and therefore the odds of stumbling on any
 * genuine mobile-carrier IP, but there is no public, free "mobile proxy
 * list" category — mobile IPs are scarce in these feeds by nature (carriers
 * don't publish them; commercial mobile-proxy providers sell access rather
 * than list it for free). More sources = more total volume, not a
 * manufactured mobile count.
 */
const SOURCES = [
  // ---- Public GitHub raw lists (community-maintained, updated periodically) ----
  { name: 'github-TheSpeedX-http', url: 'https://raw.githubusercontent.com/TheSpeedX/PROXY-List/master/http.txt', format: 'txt', protocolHint: 'HTTP' },
  { name: 'github-TheSpeedX-socks4', url: 'https://raw.githubusercontent.com/TheSpeedX/PROXY-List/master/socks4.txt', format: 'txt', protocolHint: 'SOCKS4' },
  { name: 'github-TheSpeedX-socks5', url: 'https://raw.githubusercontent.com/TheSpeedX/PROXY-List/master/socks5.txt', format: 'txt', protocolHint: 'SOCKS5' },
  { name: 'github-clarketm-proxy-list', url: 'https://raw.githubusercontent.com/clarketm/proxy-list/master/proxy-list-raw.txt', format: 'txt', protocolHint: 'HTTP' },
  { name: 'github-monosans-http', url: 'https://raw.githubusercontent.com/monosans/proxy-list/main/proxies/http.txt', format: 'txt', protocolHint: 'HTTP' },
  { name: 'github-monosans-socks4', url: 'https://raw.githubusercontent.com/monosans/proxy-list/main/proxies/socks4.txt', format: 'txt', protocolHint: 'SOCKS4' },
  { name: 'github-monosans-socks5', url: 'https://raw.githubusercontent.com/monosans/proxy-list/main/proxies/socks5.txt', format: 'txt', protocolHint: 'SOCKS5' },
  { name: 'github-ShiftyTR-http', url: 'https://raw.githubusercontent.com/ShiftyTR/Proxy-List/master/http.txt', format: 'txt', protocolHint: 'HTTP' },
  { name: 'github-ShiftyTR-https', url: 'https://raw.githubusercontent.com/ShiftyTR/Proxy-List/master/https.txt', format: 'txt', protocolHint: 'HTTPS' },
  { name: 'github-ShiftyTR-socks4', url: 'https://raw.githubusercontent.com/ShiftyTR/Proxy-List/master/socks4.txt', format: 'txt', protocolHint: 'SOCKS4' },
  { name: 'github-ShiftyTR-socks5', url: 'https://raw.githubusercontent.com/ShiftyTR/Proxy-List/master/socks5.txt', format: 'txt', protocolHint: 'SOCKS5' },
  { name: 'github-jetkai-http', url: 'https://raw.githubusercontent.com/jetkai/proxy-list/main/online-proxies/txt/proxies-http.txt', format: 'txt', protocolHint: 'HTTP' },
  { name: 'github-jetkai-socks4', url: 'https://raw.githubusercontent.com/jetkai/proxy-list/main/online-proxies/txt/proxies-socks4.txt', format: 'txt', protocolHint: 'SOCKS4' },
  { name: 'github-jetkai-socks5', url: 'https://raw.githubusercontent.com/jetkai/proxy-list/main/online-proxies/txt/proxies-socks5.txt', format: 'txt', protocolHint: 'SOCKS5' },
  { name: 'github-hookzof-socks5', url: 'https://raw.githubusercontent.com/hookzof/socks5_list/master/proxy.txt', format: 'txt', protocolHint: 'SOCKS5' },
  { name: 'github-mmpx12-http', url: 'https://raw.githubusercontent.com/mmpx12/proxy-list/master/http.txt', format: 'txt', protocolHint: 'HTTP' },
  { name: 'github-mmpx12-socks4', url: 'https://raw.githubusercontent.com/mmpx12/proxy-list/master/socks4.txt', format: 'txt', protocolHint: 'SOCKS4' },
  { name: 'github-mmpx12-socks5', url: 'https://raw.githubusercontent.com/mmpx12/proxy-list/master/socks5.txt', format: 'txt', protocolHint: 'SOCKS5' },
  { name: 'github-roosterkid-openproxylist', url: 'https://raw.githubusercontent.com/roosterkid/openproxylist/main/HTTPS_RAW.txt', format: 'txt', protocolHint: 'HTTPS' },
  { name: 'github-prxchk-proxy-list', url: 'https://raw.githubusercontent.com/prxchk/proxy-list/main/http.txt', format: 'txt', protocolHint: 'HTTP' },
  { name: 'github-zloi-proxy-list', url: 'https://raw.githubusercontent.com/zloi-user/hideip.me/main/https.txt', format: 'txt', protocolHint: 'HTTPS' },
  { name: 'github-B4RC0DE-TM', url: 'https://raw.githubusercontent.com/B4RC0DE-TM/proxy-list/main/HTTP.txt', format: 'txt', protocolHint: 'HTTP' },
  { name: 'github-officialputuid', url: 'https://raw.githubusercontent.com/officialputuid/KangProxy/KangProxy/http/http.txt', format: 'txt', protocolHint: 'HTTP' },

  // ---- Extra GitHub raw lists (added to widen the candidate pool) ----
  { name: 'github-Zaeem20-http', url: 'https://raw.githubusercontent.com/Zaeem20/FREE_PROXIES_LIST/master/http.txt', format: 'txt', protocolHint: 'HTTP' },
  { name: 'github-Zaeem20-socks4', url: 'https://raw.githubusercontent.com/Zaeem20/FREE_PROXIES_LIST/master/socks4.txt', format: 'txt', protocolHint: 'SOCKS4' },
  { name: 'github-Zaeem20-socks5', url: 'https://raw.githubusercontent.com/Zaeem20/FREE_PROXIES_LIST/master/socks5.txt', format: 'txt', protocolHint: 'SOCKS5' },
  { name: 'github-saisuiu-lion-http', url: 'https://raw.githubusercontent.com/saisuiu/Lionkings-Http-Proxys/main/free.txt', format: 'txt', protocolHint: 'HTTP' },
  { name: 'github-sunny9577-http', url: 'https://raw.githubusercontent.com/sunny9577/proxy-scraper/master/proxies.txt', format: 'txt', protocolHint: 'HTTP' },
  { name: 'github-fyvri-generated-http', url: 'https://raw.githubusercontent.com/fyvri/fresh-proxy-list/main/type/http.txt', format: 'txt', protocolHint: 'HTTP' },
  { name: 'github-fyvri-generated-socks4', url: 'https://raw.githubusercontent.com/fyvri/fresh-proxy-list/main/type/socks4.txt', format: 'txt', protocolHint: 'SOCKS4' },
  { name: 'github-fyvri-generated-socks5', url: 'https://raw.githubusercontent.com/fyvri/fresh-proxy-list/main/type/socks5.txt', format: 'txt', protocolHint: 'SOCKS5' },
  { name: 'github-r00tee-http', url: 'https://raw.githubusercontent.com/r00tee/Proxy-List/main/Http.txt', format: 'txt', protocolHint: 'HTTP' },
  { name: 'github-r00tee-socks4', url: 'https://raw.githubusercontent.com/r00tee/Proxy-List/main/Socks4.txt', format: 'txt', protocolHint: 'SOCKS4' },
  { name: 'github-r00tee-socks5', url: 'https://raw.githubusercontent.com/r00tee/Proxy-List/main/Socks5.txt', format: 'txt', protocolHint: 'SOCKS5' },
  { name: 'github-elliottophellia-http', url: 'https://raw.githubusercontent.com/elliottophellia/proxylist/master/results/http/global/http_checked.txt', format: 'txt', protocolHint: 'HTTP' },
  { name: 'github-elliottophellia-socks4', url: 'https://raw.githubusercontent.com/elliottophellia/proxylist/master/results/socks4/global/socks4_checked.txt', format: 'txt', protocolHint: 'SOCKS4' },
  { name: 'github-elliottophellia-socks5', url: 'https://raw.githubusercontent.com/elliottophellia/proxylist/master/results/socks5/global/socks5_checked.txt', format: 'txt', protocolHint: 'SOCKS5' },
  { name: 'github-vakhov-http', url: 'https://raw.githubusercontent.com/vakhov/fresh-proxy-list/master/http.txt', format: 'txt', protocolHint: 'HTTP' },
  { name: 'github-vakhov-socks4', url: 'https://raw.githubusercontent.com/vakhov/fresh-proxy-list/master/socks4.txt', format: 'txt', protocolHint: 'SOCKS4' },
  { name: 'github-vakhov-socks5', url: 'https://raw.githubusercontent.com/vakhov/fresh-proxy-list/master/socks5.txt', format: 'txt', protocolHint: 'SOCKS5' },
  { name: 'github-MuRongPIG-http', url: 'https://raw.githubusercontent.com/MuRongPIG/Proxy-Master/main/http.txt', format: 'txt', protocolHint: 'HTTP' },
  { name: 'github-MuRongPIG-socks4', url: 'https://raw.githubusercontent.com/MuRongPIG/Proxy-Master/main/socks4.txt', format: 'txt', protocolHint: 'SOCKS4' },
  { name: 'github-MuRongPIG-socks5', url: 'https://raw.githubusercontent.com/MuRongPIG/Proxy-Master/main/socks5.txt', format: 'txt', protocolHint: 'SOCKS5' },
  { name: 'github-proxifly-http', url: 'https://raw.githubusercontent.com/proxifly/free-proxy-list/main/proxies/protocols/http/data.txt', format: 'txt', protocolHint: 'HTTP' },
  { name: 'github-proxifly-socks4', url: 'https://raw.githubusercontent.com/proxifly/free-proxy-list/main/proxies/protocols/socks4/data.txt', format: 'txt', protocolHint: 'SOCKS4' },
  { name: 'github-proxifly-socks5', url: 'https://raw.githubusercontent.com/proxifly/free-proxy-list/main/proxies/protocols/socks5/data.txt', format: 'txt', protocolHint: 'SOCKS5' },

  // ---- Public aggregator APIs ----
  {
    name: 'proxyscrape-api-http',
    url: 'https://api.proxyscrape.com/v3/free-proxy-list/get?request=displayproxies&protocol=http&timeout=10000&format=textplain',
    format: 'txt',
    protocolHint: 'HTTP',
  },
  {
    name: 'proxyscrape-api-socks4',
    url: 'https://api.proxyscrape.com/v3/free-proxy-list/get?request=displayproxies&protocol=socks4&timeout=10000&format=textplain',
    format: 'txt',
    protocolHint: 'SOCKS4',
  },
  {
    name: 'proxyscrape-api-socks5',
    url: 'https://api.proxyscrape.com/v3/free-proxy-list/get?request=displayproxies&protocol=socks5&timeout=10000&format=textplain',
    format: 'txt',
    protocolHint: 'SOCKS5',
  },
  {
    name: 'geonode-api',
    url: 'https://proxylist.geonode.com/api/proxy-list?limit=500&page=1&sort_by=lastChecked&sort_type=desc',
    format: 'json',
    parse: (body) =>
      parseJson(body, (data) =>
        (data.data || []).map((p) => ({
          ip: p.ip,
          port: p.port,
          protocol: (p.protocols && p.protocols[0]) || 'HTTP',
          countryHint: p.country,
        }))
      ),
  },
  {
    name: 'geonode-api-page2',
    url: 'https://proxylist.geonode.com/api/proxy-list?limit=500&page=2&sort_by=lastChecked&sort_type=desc',
    format: 'json',
    parse: (body) =>
      parseJson(body, (data) =>
        (data.data || []).map((p) => ({
          ip: p.ip,
          port: p.port,
          protocol: (p.protocols && p.protocols[0]) || 'HTTP',
          countryHint: p.country,
        }))
      ),
  },
  {
    name: 'geonode-api-de',
    url: 'https://proxylist.geonode.com/api/proxy-list?limit=500&page=1&country=DE&sort_by=lastChecked&sort_type=desc',
    format: 'json',
    parse: (body) =>
      parseJson(body, (data) =>
        (data.data || []).map((p) => ({
          ip: p.ip,
          port: p.port,
          protocol: (p.protocols && p.protocols[0]) || 'HTTP',
          countryHint: p.country,
        }))
      ),
  },
  {
    name: 'proxy-list-download-http',
    url: 'https://www.proxy-list.download/api/v1/get?type=http',
    format: 'txt',
    protocolHint: 'HTTP',
  },
  {
    name: 'proxy-list-download-https',
    url: 'https://www.proxy-list.download/api/v1/get?type=https',
    format: 'txt',
    protocolHint: 'HTTPS',
  },
  {
    name: 'proxy-list-download-socks4',
    url: 'https://www.proxy-list.download/api/v1/get?type=socks4',
    format: 'txt',
    protocolHint: 'SOCKS4',
  },
  {
    name: 'proxy-list-download-socks5',
    url: 'https://www.proxy-list.download/api/v1/get?type=socks5',
    format: 'txt',
    protocolHint: 'SOCKS5',
  },

  // ---- Public HTML-table list sites ----
  { name: 'free-proxy-list-net', url: 'https://free-proxy-list.net/', format: 'html', protocolHint: 'HTTP' },
  { name: 'sslproxies-org', url: 'https://www.sslproxies.org/', format: 'html', protocolHint: 'HTTPS' },
  { name: 'us-proxy-org', url: 'https://www.us-proxy.org/', format: 'html', protocolHint: 'HTTP' },
  { name: 'socks-proxy-net', url: 'https://www.socks-proxy.net/', format: 'html', protocolHint: 'SOCKS5' },
  { name: 'free-proxy-list-de', url: 'https://free-proxy-list.net/de-proxy.html', format: 'html', protocolHint: 'HTTP' },
  { name: 'free-proxy-list-anonymous', url: 'https://free-proxy-list.net/anonymous-proxy.html', format: 'html', protocolHint: 'HTTP' },
  { name: 'proxy-daily-http', url: 'https://www.proxy-list.download/HTTP', format: 'html', protocolHint: 'HTTP' },
  { name: 'proxy-daily-socks5', url: 'https://www.proxy-list.download/SOCKS5', format: 'html', protocolHint: 'SOCKS5' },
];

function parseSourceBody(source, body) {
  if (source.parse) return source.parse(body);
  switch (source.format) {
    case 'txt':
      return parsePlainList(body, source.protocolHint);
    case 'csv':
      return parseCsv(body, source.protocolHint);
    case 'json':
      return parseJson(body, source.extract || ((d) => d));
    case 'html':
      return parseHtmlTable(body, source.protocolHint);
    default:
      return [];
  }
}

module.exports = { SOURCES, parseSourceBody };
