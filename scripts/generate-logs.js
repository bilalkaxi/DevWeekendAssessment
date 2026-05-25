#!/usr/bin/env node
/**
 * generate-logs.js
 * Generates a representative server log file including normal lines,
 * alternate timestamp formats, missing status codes, JSON-format lines,
 * and totally malformed lines.
 *
 * Usage: node scripts/generate-logs.js [lineCount] [outputFile]
 *   node scripts/generate-logs.js 5000 test.log
 */

const fs = require("fs");
const path = require("path");

const LINE_COUNT = parseInt(process.argv[2]) || 5000;
const OUTPUT_FILE = process.argv[3] || "test.log";

// ── Helpers ────────────────────────────────────────────────────────────────

function rand(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
function pick(arr) {
  return arr[rand(0, arr.length - 1)];
}
function weightedPick(items) {
  // items: [{value, weight}, ...]
  const total = items.reduce((s, i) => s + i.weight, 0);
  let r = Math.random() * total;
  for (const item of items) {
    r -= item.weight;
    if (r <= 0) return item.value;
  }
  return items[items.length - 1].value;
}

// ── Data pools ─────────────────────────────────────────────────────────────

const IPS = [
  "192.168.1.42", "10.0.0.7", "172.16.0.3", "203.0.113.5",
  "198.51.100.12", "192.0.2.88", "10.10.10.1", "185.220.101.9",
];

const METHODS = ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"];

const PATHS = [
  "/api/users", "/api/users/12", "/api/users/99", "/api/login",
  "/api/logout", "/api/products", "/api/products/5", "/api/orders",
  "/api/orders/77", "/health", "/metrics", "/api/auth/refresh",
  "/api/search", "/api/admin/stats", "/static/app.js", "/static/style.css",
];

const STATUS_CODES = [
  200, 200, 200, 200, 201, 204,   // 2xx heavy
  301, 304,                        // 3xx
  400, 401, 403, 404, 422,         // 4xx
  500, 502, 503,                   // 5xx
];

const USER_AGENTS = [
  '"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"',
  '"curl/7.88.1"',
  '"python-requests/2.31.0"',
  '"Go-http-client/2.0"',
];

const REFERRERS = [
  '"https://example.com/dashboard"',
  '"-"',
  '"https://google.com/search?q=api+docs"',
];

// ── Timestamp formatters ───────────────────────────────────────────────────

function isoTimestamp(d) {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function slashTimestamp(d) {
  const Y = d.getUTCFullYear();
  const M = String(d.getUTCMonth() + 1).padStart(2, "0");
  const D = String(d.getUTCDate()).padStart(2, "0");
  const h = String(d.getUTCHours()).padStart(2, "0");
  const m = String(d.getUTCMinutes()).padStart(2, "0");
  const s = String(d.getUTCSeconds()).padStart(2, "0");
  return `${Y}/${M}/${D} ${h}:${m}:${s}`;
}

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
function humanTimestamp(d) {
  const day = String(d.getUTCDate()).padStart(2, "0");
  const mon = MONTHS[d.getUTCMonth()];
  const Y = d.getUTCFullYear();
  const h = String(d.getUTCHours()).padStart(2, "0");
  const m = String(d.getUTCMinutes()).padStart(2, "0");
  const s = String(d.getUTCSeconds()).padStart(2, "0");
  return `${day}-${mon}-${Y} ${h}:${m}:${s}`;
}

function unixTimestamp(d) {
  return String(Math.floor(d.getTime() / 1000));
}

// ── Response time formatters ───────────────────────────────────────────────

function formatMs(ms) {
  return weightedPick([
    { value: `${ms}ms`,                weight: 60 },
    { value: `${(ms / 1000).toFixed(3)}s`, weight: 20 },
    { value: `${ms}`,                  weight: 20 },
  ]);
}

// ── Line generators ────────────────────────────────────────────────────────

function normalLine(d) {
  const ts   = isoTimestamp(d);
  const ip   = pick(IPS);
  const meth = pick(METHODS);
  const path = pick(PATHS);
  const code = pick(STATUS_CODES);
  const ms   = rand(5, 4000);
  const time = formatMs(ms);

  // ~15% chance of extra trailing fields
  const extra = Math.random() < 0.15
    ? ` ${pick(USER_AGENTS)} ${pick(REFERRERS)}`
    : "";

  return `${ts} ${ip} ${meth} ${path} ${code} ${time}${extra}`;
}

function altTimestampLine(d) {
  const tsFn = pick([slashTimestamp, humanTimestamp, unixTimestamp]);
  const ts   = tsFn(d);
  const ip   = pick(IPS);
  const meth = pick(METHODS);
  const p    = pick(PATHS);
  const code = pick(STATUS_CODES);
  const ms   = rand(5, 4000);
  return `${ts} ${ip} ${meth} ${p} ${code} ${ms}ms`;
}

function missingStatusLine(d) {
  const ts   = isoTimestamp(d);
  const ip   = pick(IPS);
  const meth = pick(METHODS);
  const p    = pick(PATHS);
  const ms   = rand(5, 4000);
  return `${ts} ${ip} ${meth} ${p} - ${ms}ms`;
}

function jsonLine(d) {
  const obj = {
    timestamp: d.toISOString(),
    ip:        pick(IPS),
    method:    pick(METHODS),
    path:      pick(PATHS),
    status:    pick(STATUS_CODES),
    duration:  `${rand(5, 4000)}ms`,
    level:     pick(["info", "warn", "error"]),
  };
  return JSON.stringify(obj);
}

const GARBAGE = [
  "",
  "   ",
  "java.lang.NullPointerException: null",
  "\tat com.example.Server.handle(Server.java:142)",
  "WARN [pool-1-thread-3] Connection reset by peer",
  "��������",
  "2024-03-15T14:23:01Z INCOMPLETE",
  "GET /api/users 200",
  "not a log line at all",
  "------- ROTATING LOG -------",
];

function malformedLine() {
  return pick(GARBAGE);
}

// ── Main ───────────────────────────────────────────────────────────────────

const START_TIME = new Date("2024-03-15T12:00:00Z").getTime();
const END_TIME   = new Date("2024-03-15T18:00:00Z").getTime();

const lines = [];
for (let i = 0; i < LINE_COUNT; i++) {
  const d = new Date(rand(START_TIME, END_TIME));

  const lineType = weightedPick([
    { value: "normal",      weight: 82 },
    { value: "altTs",       weight:  7 },
    { value: "missingCode", weight:  4 },
    { value: "json",        weight:  4 },
    { value: "malformed",   weight:  3 },
  ]);

  switch (lineType) {
    case "normal":      lines.push(normalLine(d));      break;
    case "altTs":       lines.push(altTimestampLine(d)); break;
    case "missingCode": lines.push(missingStatusLine(d)); break;
    case "json":        lines.push(jsonLine(d));         break;
    case "malformed":   lines.push(malformedLine());     break;
  }
}

fs.writeFileSync(OUTPUT_FILE, lines.join("\n") + "\n", "utf8");
console.log(`✓ Generated ${LINE_COUNT} lines → ${OUTPUT_FILE}`);
