"use strict";
/**
 * analyzer.js
 * Takes an array of parsed log entries and computes all statistics
 * needed by the reporter. Pure functions — no I/O, no side effects.
 */

// ── Helpers ────────────────────────────────────────────────────────────────

function isError(entry) {
  return entry.status != null && entry.status >= 400;
}

function is5xx(entry) {
  return entry.status != null && entry.status >= 500;
}

function is4xx(entry) {
  return entry.status != null && entry.status >= 400 && entry.status < 500;
}

function avg(arr) {
  if (!arr.length) return 0;
  return arr.reduce((s, v) => s + v, 0) / arr.length;
}

function pct(count, total) {
  if (!total) return "0.0";
  return ((count / total) * 100).toFixed(1);
}

// ── Core analysis ──────────────────────────────────────────────────────────

function analyze(entries, malformedLines) {
  const valid = entries.filter((e) => !e.malformed);
  const total = valid.length;

  // ── Status code distribution ─────────────────────────────────────────────
  const statusCount = {};
  for (const e of valid) {
    const key = e.status != null ? String(e.status) : "unknown";
    statusCount[key] = (statusCount[key] || 0) + 1;
  }

  // ── Per-endpoint stats ───────────────────────────────────────────────────
  // key: "METHOD /path"
  const endpointMap = {};
  for (const e of valid) {
    if (!e.method || !e.path) continue;
    const key = `${e.method} ${e.path}`;
    if (!endpointMap[key]) {
      endpointMap[key] = { key, requests: 0, errors: 0, times: [] };
    }
    const ep = endpointMap[key];
    ep.requests++;
    if (isError(e)) ep.errors++;
    if (e.responseMs != null) ep.times.push(e.responseMs);
  }

  const endpoints = Object.values(endpointMap).map((ep) => ({
    endpoint:    ep.key,
    requests:    ep.requests,
    errors:      ep.errors,
    errorPct:    pct(ep.errors, ep.requests),
    avgMs:       ep.times.length ? Math.round(avg(ep.times)) : null,
    maxMs:       ep.times.length ? Math.max(...ep.times) : null,
    p95Ms:       ep.times.length ? percentile(ep.times, 95) : null,
  }));

  // Top 10 slowest by average response time
  const slowest = [...endpoints]
    .filter((ep) => ep.avgMs != null)
    .sort((a, b) => b.avgMs - a.avgMs)
    .slice(0, 10);

  // Top 10 highest error rate (min 5 requests to be meaningful)
  const errorProne = [...endpoints]
    .filter((ep) => ep.requests >= 5 && ep.errors > 0)
    .sort((a, b) => parseFloat(b.errorPct) - parseFloat(a.errorPct))
    .slice(0, 10);

  // ── Per-IP stats ─────────────────────────────────────────────────────────
  const ipMap = {};
  for (const e of valid) {
    if (!e.ip) continue;
    if (!ipMap[e.ip]) ipMap[e.ip] = { ip: e.ip, requests: 0, errors: 0 };
    ipMap[e.ip].requests++;
    if (isError(e)) ipMap[e.ip].errors++;
  }
  const topIPs = Object.values(ipMap)
    .sort((a, b) => b.requests - a.requests)
    .slice(0, 10);

  // ── Traffic over time (per-minute buckets) ───────────────────────────────
  const minuteMap = {};
  for (const e of valid) {
    if (!e.timestamp) continue;
    // Round down to the minute
    const bucket = new Date(Math.floor(e.timestamp.getTime() / 60000) * 60000);
    const key = bucket.toISOString().slice(0, 16); // "YYYY-MM-DDTHH:MM"
    if (!minuteMap[key]) minuteMap[key] = { time: key, requests: 0, errors: 0 };
    minuteMap[key].requests++;
    if (isError(e)) minuteMap[key].errors++;
  }
  const timeline = Object.values(minuteMap).sort((a, b) =>
    a.time.localeCompare(b.time)
  );

  // ── Overall numbers ───────────────────────────────────────────────────────
  const allTimes = valid.filter((e) => e.responseMs != null).map((e) => e.responseMs);
  const errorCount  = valid.filter(isError).length;
  const fiveXxCount = valid.filter(is5xx).length;
  const fourXxCount = valid.filter(is4xx).length;
  const nullStatus  = valid.filter((e) => e.status == null).length;

  // ── Slowest individual requests ───────────────────────────────────────────
  const slowestRequests = [...valid]
    .filter((e) => e.responseMs != null)
    .sort((a, b) => b.responseMs - a.responseMs)
    .slice(0, 10)
    .map((e) => ({
      timestamp: e.timestamp ? e.timestamp.toISOString() : "unknown",
      method:    e.method,
      path:      e.path,
      status:    e.status,
      responseMs: e.responseMs,
    }));

  return {
    totals: {
      totalLines:    total + malformedLines.length,
      validLines:    total,
      malformedLines: malformedLines.length,
      errorCount,
      fiveXxCount,
      fourXxCount,
      nullStatusCount: nullStatus,
      errorPct:      pct(errorCount, total),
      avgResponseMs: allTimes.length ? Math.round(avg(allTimes)) : null,
      p95ResponseMs: allTimes.length ? percentile(allTimes, 95) : null,
      maxResponseMs: allTimes.length ? Math.max(...allTimes) : null,
    },
    statusCount,
    slowest,
    errorProne,
    topIPs,
    timeline,
    slowestRequests,
    malformedSamples: malformedLines.slice(0, 5),
  };
}

// ── Percentile ────────────────────────────────────────────────────────────

function percentile(arr, p) {
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, idx)];
}

module.exports = { analyze };
