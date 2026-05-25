"use strict";
/**
 * reporter.js
 * Renders analysis results as a readable terminal report.
 * No dependencies — uses only ANSI escape codes for colour.
 */

// ── ANSI colour helpers ────────────────────────────────────────────────────

const NO_COLOR = process.env.NO_COLOR || !process.stdout.isTTY;

function c(code, text) {
  if (NO_COLOR) return text;
  return `\x1b[${code}m${text}\x1b[0m`;
}

const bold    = (t) => c("1",    t);
const dim     = (t) => c("2",    t);
const red     = (t) => c("31",   t);
const green   = (t) => c("32",   t);
const yellow  = (t) => c("33",   t);
const cyan    = (t) => c("36",   t);
const magenta = (t) => c("35",   t);
const bgRed   = (t) => c("41;1", t);

// ── Formatting helpers ─────────────────────────────────────────────────────

function pad(str, len, right = false) {
  const s = String(str ?? "—");
  if (right) return s.slice(0, len).padStart(len);
  return s.slice(0, len).padEnd(len);
}

function ms(val) {
  if (val == null) return dim("—");
  if (val >= 2000) return red(`${val}ms`);
  if (val >= 500)  return yellow(`${val}ms`);
  return green(`${val}ms`);
}

function statusColor(code) {
  if (code == null)      return dim("null");
  if (code >= 500)       return red(String(code));
  if (code >= 400)       return yellow(String(code));
  if (code >= 300)       return cyan(String(code));
  return green(String(code));
}

function bar(count, max, width = 20) {
  const filled = max ? Math.round((count / max) * width) : 0;
  return green("█".repeat(filled)) + dim("░".repeat(width - filled));
}

function divider(char = "─", width = 72) {
  return dim(char.repeat(width));
}

function section(title) {
  console.log();
  console.log(divider("═"));
  console.log(bold(cyan(`  ${title}`)));
  console.log(divider("═"));
}

// ── Sections ───────────────────────────────────────────────────────────────

function printSummary(stats, filename) {
  const { totals } = stats;

  console.log();
  console.log(bold("  ┌─────────────────────────────────────────────────────┐"));
  console.log(bold("  │           LOG ANALYZER — SUMMARY REPORT             │"));
  console.log(bold("  └─────────────────────────────────────────────────────┘"));
  console.log();
  console.log(`  File        : ${cyan(filename)}`);
  console.log(`  Total lines : ${bold(totals.totalLines)}`);
  console.log(`  Valid lines : ${green(totals.validLines)}`);

  const malLabel = totals.malformedLines > 0
    ? red(String(totals.malformedLines))
    : green("0");
  console.log(`  Malformed   : ${malLabel}`);
  console.log();
  console.log(`  Requests    : ${bold(totals.validLines)}`);
  console.log(`  Errors (4xx): ${yellow(String(totals.fourXxCount))}`);
  console.log(`  Errors (5xx): ${red(String(totals.fiveXxCount))}`);
  console.log(`  Error rate  : ${parseFloat(totals.errorPct) > 10
    ? bgRed(` ${totals.errorPct}% `)
    : yellow(`${totals.errorPct}%`)}`);

  if (totals.nullStatusCount > 0) {
    console.log(`  No-status   : ${dim(String(totals.nullStatusCount))} ${dim("(status field was missing or '-')")}`);
  }

  console.log();
  console.log(`  Avg response: ${ms(totals.avgResponseMs)}`);
  console.log(`  p95 response: ${ms(totals.p95ResponseMs)}`);
  console.log(`  Max response: ${ms(totals.maxResponseMs)}`);
}

function printStatusBreakdown(stats) {
  section("STATUS CODE BREAKDOWN");
  const entries = Object.entries(stats.statusCount)
    .sort((a, b) => parseInt(b[1]) - parseInt(a[1]));
  const max = entries[0]?.[1] ?? 1;

  for (const [code, count] of entries) {
    const pct = stats.totals.validLines
      ? ((count / stats.totals.validLines) * 100).toFixed(1)
      : "0.0";
    console.log(
      `  ${pad(statusColor(code === "unknown" ? null : parseInt(code)), 8)} ` +
      `${bar(count, max)} ` +
      `${pad(count, 7, true)} ${dim(`(${pct}%)`)}`
    );
  }
}

function printSlowest(stats) {
  section("TOP 10 SLOWEST ENDPOINTS (by avg response time)");
  if (!stats.slowest.length) { console.log(dim("  No data.")); return; }

  console.log(dim(
    `  ${"ENDPOINT".padEnd(38)} ${"REQS".padStart(6)} ${"AVG".padStart(8)} ${"p95".padStart(8)} ${"MAX".padStart(8)} ${"ERR%".padStart(6)}`
  ));
  console.log(divider());

  for (const ep of stats.slowest) {
    console.log(
      `  ${pad(ep.endpoint, 38)} ` +
      `${pad(ep.requests, 6, true)} ` +
      `${pad(ms(ep.avgMs), 8, true)} ` +
      `${pad(ms(ep.p95Ms), 8, true)} ` +
      `${pad(ms(ep.maxMs), 8, true)} ` +
      `${pad(ep.errorPct + "%", 6, true)}`
    );
  }
}

function printErrorProne(stats) {
  section("TOP 10 ERROR-PRONE ENDPOINTS (≥5 requests)");
  if (!stats.errorProne.length) { console.log(green("  No error-prone endpoints found.")); return; }

  console.log(dim(
    `  ${"ENDPOINT".padEnd(38)} ${"REQS".padStart(6)} ${"ERRORS".padStart(7)} ${"ERR%".padStart(7)}`
  ));
  console.log(divider());

  for (const ep of stats.errorProne) {
    const errPctNum = parseFloat(ep.errorPct);
    const errDisplay = errPctNum >= 50 ? red(`${ep.errorPct}%`) : yellow(`${ep.errorPct}%`);
    console.log(
      `  ${pad(ep.endpoint, 38)} ` +
      `${pad(ep.requests, 6, true)} ` +
      `${pad(ep.errors, 7, true)} ` +
      `${String(errDisplay).padStart(7)}`
    );
  }
}

function printTopIPs(stats) {
  section("TOP 10 IPs BY REQUEST VOLUME");
  if (!stats.topIPs.length) { console.log(dim("  No data.")); return; }

  const max = stats.topIPs[0]?.requests ?? 1;
  console.log(dim(
    `  ${"IP ADDRESS".padEnd(18)} ${"REQS".padStart(7)}   ${"SHARE".padEnd(22)} ${"ERRORS".padStart(7)}`
  ));
  console.log(divider());

  for (const ip of stats.topIPs) {
    const pct = ((ip.requests / stats.totals.validLines) * 100).toFixed(1);
    console.log(
      `  ${pad(ip.ip, 18)} ` +
      `${pad(ip.requests, 7, true)}   ` +
      `${bar(ip.requests, max)} ` +
      `${pad(ip.errors, 7, true)} ${dim(`(${pct}%)`)}`
    );
  }
}

function printTimeline(stats) {
  section("TRAFFIC TIMELINE (requests per minute)");
  if (!stats.timeline.length) { console.log(dim("  No timestamp data.")); return; }

  const maxReq = Math.max(...stats.timeline.map((b) => b.requests));
  const SHOW   = 20; // show at most 20 buckets in the terminal
  const buckets = stats.timeline.length <= SHOW
    ? stats.timeline
    : downsample(stats.timeline, SHOW);

  for (const b of buckets) {
    const errMark = b.errors > 0 ? red(` !${b.errors}err`) : "";
    console.log(
      `  ${dim(b.time)} ${bar(b.requests, maxReq, 30)} ${pad(b.requests, 5, true)}${errMark}`
    );
  }
  if (stats.timeline.length > SHOW) {
    console.log(dim(`  (showing ${SHOW} of ${stats.timeline.length} minute-buckets)`));
  }
}

function downsample(arr, target) {
  const step = Math.ceil(arr.length / target);
  const out = [];
  for (let i = 0; i < arr.length; i += step) {
    const chunk = arr.slice(i, i + step);
    out.push({
      time:     chunk[0].time,
      requests: chunk.reduce((s, b) => s + b.requests, 0),
      errors:   chunk.reduce((s, b) => s + b.errors, 0),
    });
  }
  return out;
}

function printSlowestRequests(stats) {
  section("TOP 10 SLOWEST INDIVIDUAL REQUESTS");
  if (!stats.slowestRequests.length) { console.log(dim("  No data.")); return; }

  console.log(dim(
    `  ${"TIMESTAMP".padEnd(22)} ${"METHOD".padEnd(8)} ${"PATH".padEnd(28)} ${"STATUS".padStart(7)} ${"TIME".padStart(8)}`
  ));
  console.log(divider());

  for (const r of stats.slowestRequests) {
    const ts = r.timestamp.slice(0, 19).replace("T", " ");
    console.log(
      `  ${pad(ts, 22)} ` +
      `${pad(r.method, 8)} ` +
      `${pad(r.path, 28)} ` +
      `${String(statusColor(r.status)).padStart(7)} ` +
      `${String(ms(r.responseMs)).padStart(8)}`
    );
  }
}

function printMalformed(stats) {
  section("MALFORMED / SKIPPED LINES");
  const count = stats.totals.malformedLines;
  if (!count) {
    console.log(green("  No malformed lines detected."));
    return;
  }
  console.log(`  ${red(String(count))} line(s) could not be parsed and were skipped.`);
  console.log(dim("  Samples (up to 5):"));
  for (const line of stats.malformedSamples) {
    const preview = line.raw.slice(0, 80);
    console.log(`    ${dim("›")} ${yellow(preview)}${line.raw.length > 80 ? dim("…") : ""}`);
  }
}

// ── Main entry point ───────────────────────────────────────────────────────

function report(stats, filename) {
  printSummary(stats, filename);
  printStatusBreakdown(stats);
  printSlowest(stats);
  printErrorProne(stats);
  printTopIPs(stats);
  printTimeline(stats);
  printSlowestRequests(stats);
  printMalformed(stats);
  console.log();
  console.log(divider("═"));
  console.log(bold(green("  Analysis complete.")));
  console.log(divider("═"));
  console.log();
}

module.exports = { report };
