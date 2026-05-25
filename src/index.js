#!/usr/bin/env node
"use strict";
/**
 * index.js — Log Analyzer entry point
 *
 * Usage:
 *   node src/index.js <path-to-log-file>
 *
 * Streams the file line-by-line so even very large files (100k+ lines)
 * run without loading everything into memory at once.
 */

const fs      = require("fs");
const path    = require("path");
const readline = require("readline");

const { parseLine } = require("./parser");
const { analyze }   = require("./analyzer");
const { report }    = require("./reporter");

// ── CLI argument ───────────────────────────────────────────────────────────

const filePath = process.argv[2];

if (!filePath) {
  console.error("Usage: node src/index.js <path-to-log-file>");
  process.exit(1);
}

const resolvedPath = path.resolve(filePath);

if (!fs.existsSync(resolvedPath)) {
  console.error(`Error: File not found — ${resolvedPath}`);
  process.exit(1);
}

const stat = fs.statSync(resolvedPath);
if (!stat.isFile()) {
  console.error(`Error: Not a file — ${resolvedPath}`);
  process.exit(1);
}

// ── Stream & parse ─────────────────────────────────────────────────────────

const entries       = [];
const malformedLines = [];
let   lineNumber     = 0;

const rl = readline.createInterface({
  input:    fs.createReadStream(resolvedPath, { encoding: "utf8" }),
  crlfDelay: Infinity,
});

process.stderr.write(`Parsing ${path.basename(resolvedPath)} …\n`);

rl.on("line", (raw) => {
  lineNumber++;
  const entry = parseLine(raw);

  if (entry.malformed) {
    malformedLines.push({ lineNumber, raw });
  } else {
    entries.push(entry);
  }
});

rl.on("close", () => {
  process.stderr.write(`Parsed ${lineNumber} lines. Analyzing…\n\n`);

  const stats = analyze(entries, malformedLines);
  report(stats, path.basename(resolvedPath));
});

rl.on("error", (err) => {
  console.error(`Read error: ${err.message}`);
  process.exit(1);
});
