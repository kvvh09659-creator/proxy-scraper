#!/usr/bin/env node
'use strict';

const { Command } = require('commander');
const { buildConfig } = require('./config');
const { createStats } = require('./stats');
const { discoverAll } = require('./discovery');
const { dedupeCandidates } = require('./dedupe');
const db = require('./db');
const { checkProxy, getRealIp } = require('./checker');
const { resolveGeoIp } = require('./geoip');
const { classifyType, classifyRotation } = require('./classify');
const { exportAll } = require('./export');
const { runPool } = require('./utils/concurrency');
const { SOURCES } = require('./sources');

const BANNER = String.raw`
____                      ,
          /---.'.__             ____//
               '--.\           /.---'
          _______  \\         //
        /.------.\  \|      .'/  ______
       //  ___  \ \ ||/|\  //  _/_----.\__
      |/  /.-.\  \ \:|< >|// _/.'..\   '--'
         //   \'. | \'.|.'/ /_/ /  \\
        //     \ \_\/" ' ~\-'.-'    \\
       //       '-._| :H: |'-.__     \\
      //           (/'==='\)'-._\     ||
      ||                        \\    \|
      ||   Proxy - Scraper       \\    '
      |/                          \\
                                   ||
                                   ||
                                   \\
                                    '
`;

function printBanner() {
  // Печатаем арт только если stdout — TTY (не в пайпах/логах),
  // чтобы не засорять machine-readable вывод. Уберите условие, если не нужно.
  if (process.stdout.isTTY) {
    process.stdout.write(BANNER + '\n');
  }
}

function parseSourcesJson(row) {
  try { return JSON.parse(row.sources || '[]'); } catch (e) { return []; }
}

function prioritizeProxies(rows, config) {
  const now = Date.now();
  const score = (r) => {
    let s = 0;
    const sources = parseSourcesJson(r);
    s += Math.min(sources.length, 10) * 5;
    s += Math.max(0, 10 - (now - (r.firstSeen || now)) / 3600000);
    if (config.country && r.country === config.country) s += 8;
    if (r.protocol === 'SOCKS5') s += 3;
    if (r.protocol === 'HTTP' || r.protocol === 'HTTPS') s += 2;
    return s;
  };
  return rows
    .map((r) => ({ row: r, score: score(r) }))
    .sort((a, b) => b.score - a.score)
    .map((x) => x.row);
}

function selectCheckPool(database, config) {
  if (config.fresh && config.maxAgeMs) {
    const unchecked = db.getUnchecked(database, config.maxCandidates);
    const stale = db.getStale(database, config.maxAgeMs, config.maxCandidates);
    const seen = new Set();
    const combined = [];
    for (const r of [...unchecked, ...stale]) {
      const key = `${r.protocol}|${r.ip}|${r.port}`;
      if (seen.has(key)) continue;
      seen.add(key);
      combined.push(r);
    }
    return combined;
  }
  return db.getAll(database);
}

async function runChecks(database, config, stats, realIp) {
  const pool = selectCheckPool(database, config);
  const prioritized = prioritizeProxies(pool, config);
  stats.setCheckedTotal(prioritized.length);

  const quickResults = await runPool(
    prioritized,
    config.checkConcurrency,
    async (row) => {
      const result = await checkProxy(row, 'quick', config, realIp);
      if (!result.working) {
        db.updateCheckResult(database, {
          protocol: row.protocol, ip: row.ip, port: row.port,
          working: 0, lastChecked: Date.now(), lastWorking: null,
          responseTime: null, successInc: 0, failInc: 1,
          anonymity: null, lastExternalIp: null,
        });
      }
      stats.incCheckedDone();
      return { row, alive: result.working };
    }
  );

  const alive = quickResults.filter((r) => r.ok && r.value.alive).map((r) => r.value.row);
  const fullMode = config.checkMode === 'quick' ? 'normal' : config.checkMode;
  const workingRecords = [];

  await runPool(
    alive,
    config.checkConcurrency,
    async (row) => {
      const result = await checkProxy(row, fullMode, config, realIp);
      const now = Date.now();

      db.updateCheckResult(database, {
        protocol: row.protocol, ip: row.ip, port: row.port,
        working: result.working ? 1 : 0,
        lastChecked: now,
        lastWorking: result.working ? now : null,
        responseTime: result.responseTime || null,
        successInc: result.working ? 1 : 0,
        failInc: result.working ? 0 : 1,
        anonymity: result.anonymity || null,
        lastExternalIp: result.externalIp || null,
      });

      stats.recordCheck(result.working, row.protocol);
      if (result.responseTime) stats.recordLatency(result.responseTime);

      if (result.working) {
        workingRecords.push({
          row,
          externalIp: result.externalIp,
          samples: [result.externalIp, result.rotationSample ? 'DIFFERENT' : result.externalIp].filter(Boolean),
        });
      }
    }
  );

  return workingRecords;
}

async function runGeoAndClassify(database, config, workingRecords, stats) {
  const ipsToResolve = workingRecords.map((w) => w.externalIp || w.row.ip);
  const geo = await resolveGeoIp(ipsToResolve, config);

  for (const w of workingRecords) {
    const key = w.externalIp || w.row.ip;
    const geoInfo = geo.get(key) || { country: null, asn: null, isp: null, organization: null };
    const { type, typeConfidence } = classifyType(geoInfo);
    const rotation = classifyRotation(w.samples);

    db.updateGeoAndType(database, {
      protocol: w.row.protocol, ip: w.row.ip, port: w.row.port,
      country: geoInfo.country,
      asn: geoInfo.asn,
      isp: geoInfo.isp,
      organization: geoInfo.organization,
      type,
      typeConfidence,
      rotationDetected: rotation.rotationDetected ? 1 : 0,
      rotationConfidence: rotation.rotationConfidence,
    });

    stats.recordType(type);
    if (geoInfo.country === 'DE') {
      stats.setGermanyWorking((stats.snapshot().germanyWorking || 0) + 1);
    }
  }
}

async function main() {
  printBanner();

  const program = new Command();
  program
    .option('--country <code>', 'Filter/prioritize by ISO country code, e.g. DE')
    .option('--min-working <n>', 'Soft target for working proxies (does NOT stop discovery early)')
    .option('--protocol <proto>', 'HTTP | HTTPS | SOCKS4 | SOCKS5')
    .option('--fresh', 'Only (re)check unchecked or stale proxies')
    .option('--max-age <duration>', 'Max age before a proxy is considered stale, e.g. 30m, 2h')
    .option('--check <mode>', 'quick | normal | deep', 'normal')
    .option('--max-candidates <n>', 'Hard ceiling on the candidate pool')
    .option('--output <dir>', 'Export directory')
    .option('--db <path>', 'SQLite database path')
    .option('--discovery-concurrency <n>')
    .option('--check-concurrency <n>')
    .option('--dashboard', 'Start the web dashboard after the run');

  program.parse(process.argv);
  const config = buildConfig(program.opts());

  const database = db.openDb(config.dbPath);
  const stats = createStats();
  stats.startAutoRender(3000);

  console.log(`Loaded ${SOURCES.length} public sources. MAX_CANDIDATES=${config.maxCandidates}. Check mode=${config.checkMode}.`);

  const { candidates } = await discoverAll(config, stats);

  const unique = dedupeCandidates(candidates, config.maxCandidates);
  stats.setUnique(unique.length);
  db.upsertCandidates(database, unique);

  console.log(`\nDISCOVERY complete. Sources: ${SOURCES.length}. Candidates found: ${candidates.length}. Unique: ${unique.length}.`);

  const realIp = await getRealIp(config.requestTimeout);

  console.log(`\nCHECKING ${unique.length + 0} known proxies (mode=${config.checkMode})...`);
  const workingRecords = await runChecks(database, config, stats, realIp);

  if (config.minWorking && workingRecords.length >= config.minWorking) {
    console.log(`\n[info] Reached --min-working target of ${config.minWorking}; continuing to process the full candidate pool rather than stopping.`);
  }

  console.log(`\nResolving GeoIP / ASN / classifying types for ${workingRecords.length} working proxies...`);
  await runGeoAndClassify(database, config, workingRecords, stats);

  const finalCounts = db.counts(database);
  db.recordSnapshot(database, {
    ts: Date.now(),
    candidates: candidates.length,
    unique_count: unique.length,
    checked: workingRecords.length + (unique.length - workingRecords.length),
    working: finalCounts.working,
    working_de: finalCounts.germanyWorking,
  });

  const all = db.getAll(database);
  const workingAll = db.getWorking(database, {});
  exportAll(config.exportDir, { all, working: workingAll });

  stats.stopAutoRender();
  stats.render();

  const workingDe = db.getWorking(database, { country: 'DE' });
  const byProto = (list, p) => list.filter((x) => x.protocol === p).length;
  const mobileDe = workingDe.filter((x) => x.type === 'mobile');
  const residentialDe = workingDe.filter((x) => x.type === 'residential');

  console.log(`
============================== SUMMARY ==============================
DISCOVERY
  Sources:          ${SOURCES.length}
  Candidates found: ${candidates.length}
  Unique:           ${unique.length}

CHECKING
  Checked:          ${unique.length}
  Working:          ${finalCounts.working}
  Dead:             ${unique.length - finalCounts.working}

GERMANY
  Working DE:       ${workingDe.length}
  SOCKS5 DE:        ${byProto(workingDe, 'SOCKS5')}
  SOCKS4 DE:        ${byProto(workingDe, 'SOCKS4')}
  HTTP DE:          ${byProto(workingDe, 'HTTP')}
  HTTPS DE:         ${byProto(workingDe, 'HTTPS')}
  Mobile DE:        ${mobileDe.length}
  Residential DE:   ${residentialDe.length}

Exports written to: ${config.exportDir}
=======================================================================
`);

  if (config.minWorking && finalCounts.working < config.minWorking) {
    console.log(`[note] Only ${finalCounts.working} working proxies were found — below the requested --min-working ${config.minWorking}. This reflects actual public availability, not an artificial cap.`);
  }

  if (mobileDe.length < 500) {
    console.log(`[note] Mobile DE: ${mobileDe.length} (target: 500+). Public free proxy sources almost never contain genuine mobile-carrier IPs — mobile access is normally sold by dedicated providers, not published in open lists. This number reflects real classified evidence (ASN/ISP match), not a quota, and will not be padded with unverified guesses.`);
  }

  if (config.startDashboard) {
    require('./server').startServer(config);
  } else {
    database.close();
  }
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});