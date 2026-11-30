'use strict';

const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS proxies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip TEXT NOT NULL,
  port INTEGER NOT NULL,
  protocol TEXT NOT NULL,
  country TEXT,
  asn TEXT,
  isp TEXT,
  organization TEXT,
  type TEXT DEFAULT 'unknown',
  typeConfidence REAL DEFAULT 0,
  anonymity TEXT DEFAULT 'unknown',
  sources TEXT DEFAULT '[]',
  firstSeen INTEGER,
  lastSeen INTEGER,
  lastChecked INTEGER,
  lastWorking INTEGER,
  responseTime INTEGER,
  successfulChecks INTEGER DEFAULT 0,
  failedChecks INTEGER DEFAULT 0,
  working INTEGER DEFAULT 0,
  rotationDetected INTEGER DEFAULT 0,
  rotationConfidence REAL DEFAULT 0,
  lastExternalIp TEXT,
  UNIQUE(protocol, ip, port)
);

CREATE INDEX IF NOT EXISTS idx_proxies_country ON proxies(country);
CREATE INDEX IF NOT EXISTS idx_proxies_protocol ON proxies(protocol);
CREATE INDEX IF NOT EXISTS idx_proxies_type ON proxies(type);
CREATE INDEX IF NOT EXISTS idx_proxies_working ON proxies(working);
CREATE INDEX IF NOT EXISTS idx_proxies_lastChecked ON proxies(lastChecked);
CREATE INDEX IF NOT EXISTS idx_proxies_responseTime ON proxies(responseTime);

CREATE TABLE IF NOT EXISTS run_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  candidates INTEGER,
  unique_count INTEGER,
  checked INTEGER,
  working INTEGER,
  working_de INTEGER
);
`;

function openDb(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  return db;
}

/**
 * Insert-or-update every deduped candidate. ALL discovered proxies are
 * stored here, not just the ones that end up working — `working` simply
 * flips to 0/1 as check results come in later.
 */
function upsertCandidates(db, candidates) {
  const insert = db.prepare(`
    INSERT INTO proxies (ip, port, protocol, sources, firstSeen, lastSeen, country)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(protocol, ip, port) DO UPDATE SET
      lastSeen = excluded.lastSeen,
      sources = excluded.sources
  `);
  const getExisting = db.prepare(`SELECT sources FROM proxies WHERE protocol=? AND ip=? AND port=?`);

  db.exec('BEGIN');
  try {
    for (const r of candidates) {
      const existing = getExisting.get(r.protocol, r.ip, r.port);
      let mergedSources = r.sources;
      if (existing) {
        try {
          const prev = JSON.parse(existing.sources || '[]');
          mergedSources = Array.from(new Set([...prev, ...r.sources]));
        } catch (e) { /* ignore malformed prior data */ }
      }
      insert.run(r.ip, r.port, r.protocol, JSON.stringify(mergedSources), r.firstSeen, r.lastSeen, r.countryHint || null);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

function updateCheckResult(db, rec) {
  db.prepare(`
    UPDATE proxies SET
      working = ?,
      lastChecked = ?,
      lastWorking = COALESCE(?, lastWorking),
      responseTime = ?,
      successfulChecks = successfulChecks + ?,
      failedChecks = failedChecks + ?,
      anonymity = COALESCE(?, anonymity),
      lastExternalIp = COALESCE(?, lastExternalIp)
    WHERE protocol=? AND ip=? AND port=?
  `).run(
    rec.working, rec.lastChecked, rec.lastWorking, rec.responseTime,
    rec.successInc, rec.failInc, rec.anonymity, rec.lastExternalIp,
    rec.protocol, rec.ip, rec.port
  );
}

function updateGeoAndType(db, rec) {
  db.prepare(`
    UPDATE proxies SET
      country = ?,
      asn = ?,
      isp = ?,
      organization = ?,
      type = ?,
      typeConfidence = ?,
      rotationDetected = ?,
      rotationConfidence = ?
    WHERE protocol=? AND ip=? AND port=?
  `).run(
    rec.country, rec.asn, rec.isp, rec.organization, rec.type, rec.typeConfidence,
    rec.rotationDetected, rec.rotationConfidence, rec.protocol, rec.ip, rec.port
  );
}

function getAll(db) {
  return db.prepare('SELECT * FROM proxies').all();
}

function getWorking(db, filters = {}) {
  const clauses = ['working = 1'];
  const params = [];
  if (filters.country) { clauses.push('country = ?'); params.push(filters.country); }
  if (filters.protocol) { clauses.push('protocol = ?'); params.push(filters.protocol); }
  if (filters.type) { clauses.push('type = ?'); params.push(filters.type); }
  if (filters.maxAgeMs) { clauses.push('lastChecked >= ?'); params.push(Date.now() - filters.maxAgeMs); }
  const sql = `SELECT * FROM proxies WHERE ${clauses.join(' AND ')} ORDER BY responseTime ASC`;
  return db.prepare(sql).all(...params);
}

function getUnchecked(db, limit) {
  return db.prepare('SELECT * FROM proxies WHERE lastChecked IS NULL LIMIT ?').all(limit);
}

function getStale(db, maxAgeMs, limit) {
  const since = Date.now() - maxAgeMs;
  return db.prepare('SELECT * FROM proxies WHERE lastChecked IS NOT NULL AND lastChecked < ? LIMIT ?').all(since, limit);
}

function recordSnapshot(db, snap) {
  db.prepare(`
    INSERT INTO run_snapshots (ts, candidates, unique_count, checked, working, working_de)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(snap.ts, snap.candidates, snap.unique_count, snap.checked, snap.working, snap.working_de);
}

function getSnapshots(db, limit = 500) {
  return db.prepare('SELECT * FROM run_snapshots ORDER BY ts DESC LIMIT ?').all(limit);
}

function counts(db) {
  const row = (sql) => db.prepare(sql).get();
  return {
    total: row('SELECT COUNT(*) c FROM proxies').c,
    working: row('SELECT COUNT(*) c FROM proxies WHERE working=1').c,
    germanyWorking: row("SELECT COUNT(*) c FROM proxies WHERE working=1 AND country='DE'").c,
    byProtocolWorking: db.prepare("SELECT protocol, COUNT(*) c FROM proxies WHERE working=1 GROUP BY protocol").all(),
    byTypeWorking: db.prepare("SELECT type, COUNT(*) c FROM proxies WHERE working=1 GROUP BY type").all(),
  };
}

module.exports = {
  openDb,
  upsertCandidates,
  updateCheckResult,
  updateGeoAndType,
  getAll,
  getWorking,
  getUnchecked,
  getStale,
  recordSnapshot,
  getSnapshots,
  counts,
};
