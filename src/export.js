'use strict';

const fs = require('fs');
const path = require('path');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function writeTxt(filePath, lines) {
  fs.writeFileSync(filePath, lines.join('\n') + (lines.length ? '\n' : ''), 'utf8');
}

function toTxtLine(p, withProtocol) {
  return withProtocol ? `${p.protocol.toLowerCase()}://${p.ip}:${p.port}` : `${p.ip}:${p.port}`;
}

/**
 * Write every export artifact the spec calls for. `all` = every stored
 * candidate (working or not); `working` = only working proxies.
 */
function exportAll(exportDir, { all, working }) {
  ensureDir(exportDir);

  writeJson(path.join(exportDir, 'all.json'), all);
  writeJson(path.join(exportDir, 'working.json'), working);

  const germany = working.filter((p) => p.country === 'DE');
  writeJson(path.join(exportDir, 'germany.json'), germany);

  const byProto = (proto) => germany.filter((p) => p.protocol === proto);
  writeTxt(path.join(exportDir, 'germany-http.txt'), byProto('HTTP').map((p) => toTxtLine(p, false)));
  writeTxt(path.join(exportDir, 'germany-https.txt'), byProto('HTTPS').map((p) => toTxtLine(p, false)));
  writeTxt(path.join(exportDir, 'germany-socks4.txt'), byProto('SOCKS4').map((p) => toTxtLine(p, false)));
  writeTxt(path.join(exportDir, 'germany-socks5.txt'), byProto('SOCKS5').map((p) => toTxtLine(p, false)));

  writeJson(path.join(exportDir, 'mobile.json'), working.filter((p) => p.type === 'mobile'));
  writeJson(path.join(exportDir, 'residential.json'), working.filter((p) => p.type === 'residential'));
  writeJson(path.join(exportDir, 'rotating.json'), working.filter((p) => p.rotationDetected));

  // Bonus: full CSV of working proxies (mentioned in the pipeline summary).
  const csvHeader = 'ip,port,protocol,country,type,typeConfidence,anonymity,responseTime,rotationDetected,sources';
  const csvRows = working.map((p) =>
    [p.ip, p.port, p.protocol, p.country || '', p.type, p.typeConfidence, p.anonymity, p.responseTime || '', p.rotationDetected ? 1 : 0, `"${(JSON.parse(p.sources || '[]')).join('|')}"`].join(',')
  );
  fs.writeFileSync(path.join(exportDir, 'working.csv'), [csvHeader, ...csvRows].join('\n'), 'utf8');
}

module.exports = { exportAll };
