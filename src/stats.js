'use strict';

function createStats() {
  const s = {
    sourcesTotal: 0,
    sourcesDone: 0,
    candidates: 0,
    unique: 0,
    checkedTotal: 0,
    checkedDone: 0,
    working: 0,
    dead: 0,
    germanyWorking: 0,
    byProtocol: { HTTP: 0, HTTPS: 0, SOCKS4: 0, SOCKS5: 0 },
    byType: { datacenter: 0, residential: 0, mobile: 0, rotating: 0, unknown: 0 },
    latencies: [],
  };

  let timer = null;

  function render() {
    const avgLatency = s.latencies.length
      ? Math.round(s.latencies.reduce((a, b) => a + b, 0) / s.latencies.length)
      : 0;

    const lines = [
      '',
      '=== PROXY SCRAPER — LIVE STATS ==============================',
      `Sources:            ${s.sourcesDone}/${s.sourcesTotal}`,
      `Candidates found:   ${s.candidates}`,
      `Unique:             ${s.unique}`,
      `Checked:            ${s.checkedDone}/${s.checkedTotal}`,
      `Working:            ${s.working}`,
      `Dead:               ${s.dead}`,
      `Germany (working):  ${s.germanyWorking}`,
      `HTTP:  ${s.byProtocol.HTTP}   HTTPS: ${s.byProtocol.HTTPS}   SOCKS4: ${s.byProtocol.SOCKS4}   SOCKS5: ${s.byProtocol.SOCKS5}`,
      `Mobile: ${s.byType.mobile}   Residential: ${s.byType.residential}   Rotating: ${s.byType.rotating}   Unknown: ${s.byType.unknown}`,
      `Average latency:    ${avgLatency} ms`,
      '==============================================================',
    ];
    process.stdout.write(lines.join('\n') + '\n');
  }

  return {
    setSourcesTotal: (n) => { s.sourcesTotal = n; },
    setSourcesDone: (n) => { s.sourcesDone = n; },
    incCandidates: (n) => { s.candidates += n; },
    setUnique: (n) => { s.unique = n; },
    setCheckedTotal: (n) => { s.checkedTotal = n; },
    incCheckedDone: () => { s.checkedDone += 1; },
    recordCheck: (working, protocol) => {
      if (working) { s.working += 1; if (protocol) s.byProtocol[protocol] = (s.byProtocol[protocol] || 0) + 1; }
      else s.dead += 1;
    },
    setGermanyWorking: (n) => { s.germanyWorking = n; },
    recordType: (type) => { s.byType[type] = (s.byType[type] || 0) + 1; },
    recordLatency: (ms) => { if (typeof ms === 'number') s.latencies.push(ms); },
    snapshot: () => ({ ...s }),
    render,
    startAutoRender: (intervalMs = 3000) => {
      if (timer) clearInterval(timer);
      timer = setInterval(render, intervalMs);
      timer.unref?.();
    },
    stopAutoRender: () => { if (timer) clearInterval(timer); timer = null; },
  };
}

module.exports = { createStats };
