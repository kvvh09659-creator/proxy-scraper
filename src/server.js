'use strict';

const path = require('path');
const express = require('express');
const { buildConfig } = require('./config');
const db = require('./db');

function startServer(config) {
  const app = express();
  const database = db.openDb(config.dbPath);

  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.get('/api/summary', (req, res) => {
    const counts = db.counts(database);
    const all = db.getAll(database);
    const working = all.filter((p) => p.working === 1);

    const byProto = (proto) => working.filter((p) => p.protocol === proto).length;
    const byType = (type) => working.filter((p) => p.type === type).length;

    res.json({
      totalCandidates: all.length,
      unique: all.length,
      working: working.length,
      germany: working.filter((p) => p.country === 'DE').length,
      http: byProto('HTTP'),
      https: byProto('HTTPS'),
      socks4: byProto('SOCKS4'),
      socks5: byProto('SOCKS5'),
      mobile: byType('mobile'),
      residential: byType('residential'),
      rotating: working.filter((p) => p.rotationDetected === 1).length,
      unknown: byType('unknown'),
    });
  });

  app.get('/api/history', (req, res) => {
    res.json(db.getSnapshots(database, 500).reverse());
  });

  app.get('/api/proxies', (req, res) => {
    const { country, protocol, type, anonymity, working, maxLatency, freshMinutes } = req.query;
    let rows = db.getAll(database);
    if (country) rows = rows.filter((p) => p.country === country);
    if (protocol) rows = rows.filter((p) => p.protocol === protocol);
    if (type) rows = rows.filter((p) => p.type === type);
    if (anonymity) rows = rows.filter((p) => p.anonymity === anonymity);
    if (working != null) rows = rows.filter((p) => String(p.working) === String(working));
    if (maxLatency) rows = rows.filter((p) => p.responseTime != null && p.responseTime <= Number(maxLatency));
    if (freshMinutes) {
      const since = Date.now() - Number(freshMinutes) * 60000;
      rows = rows.filter((p) => p.lastChecked != null && p.lastChecked >= since);
    }
    res.json(rows.slice(0, 2000));
  });

  const port = config.dashboardPort;
  app.listen(port, () => {
    console.log(`\nWeb dashboard running at http://localhost:${port}`);
  });
}

if (require.main === module) {
  const config = buildConfig({});
  startServer(config);
}

module.exports = { startServer };
