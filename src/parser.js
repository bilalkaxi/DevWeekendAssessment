"use strict";
/**
 * parser.js
 * Parses a single raw log line into a normalized entry object, or returns
 * a malformed-marker if the line cannot be understood.
 *
 * Normalized entry shape:
 * {
 *   timestamp : Date | null
 *   ip        : string | null
 *   method    : string | null
 *   path      : string | null
 *   status    : number | null
 *   responseMs: number | null
 *   raw       : string
 *   malformed : false
 * }
 *
 * Malformed marker shape:
 * { malformed: true, raw: string }
 */

// ── Timestamp parsers ──────────────────────────────────────────────────────

const MONTH_MAP = {
  jan:1, feb:2, mar:3, apr:4, may:5, jun:6,
  jul:7, aug:8, sep:9, oct:10, nov:11, dec:12,
};

/**
 * Attempts to parse a timestamp token using several known formats.
 * Returns a Date on success, or null if nothing matched.
 *
 * Formats tried (in order):
 *   1. ISO-8601         2024-03-15T14:23:01Z  (or with offset)
 *   2. Slash date+time  2024/03/15 14:23:01
 *   3. Human date+time  15-Mar-2024 14:23:01
 *   4. Unix epoch       1710512581  (10-digit integer)
 */
function parseTimestamp(token, rest) {
  // 1. ISO-8601 — JS handles this natively
  if (/^\d{4}-\d{2}-\d{2}T/.test(token)) {
    const d = new Date(token);
    return isNaN(d) ? null : { date: d, consumed: 0 };
  }

  // 2. Slash format: YYYY/MM/DD — needs next token for time
  if (/^\d{4}\/\d{2}\/\d{2}$/.test(token) && rest.length) {
    const timeToken = rest[0];
    if (/^\d{2}:\d{2}:\d{2}$/.test(timeToken)) {
      const d = new Date(`${token.replace(/\//g, "-")}T${timeToken}Z`);
      return isNaN(d) ? null : { date: d, consumed: 1 };
    }
  }

  // 3. Human format: DD-Mon-YYYY — needs next token for time
  const humanMatch = token.match(/^(\d{2})-([A-Za-z]{3})-(\d{4})$/);
  if (humanMatch && rest.length) {
    const timeToken = rest[0];
    if (/^\d{2}:\d{2}:\d{2}$/.test(timeToken)) {
      const [, day, monStr, year] = humanMatch;
      const mon = MONTH_MAP[monStr.toLowerCase()];
      if (mon) {
        const d = new Date(`${year}-${String(mon).padStart(2,"0")}-${day}T${timeToken}Z`);
        return isNaN(d) ? null : { date: d, consumed: 1 };
      }
    }
  }

  // 4. Unix epoch: exactly 10 digits
  if (/^\d{10}$/.test(token)) {
    const d = new Date(parseInt(token, 10) * 1000);
    return isNaN(d) ? null : { date: d, consumed: 0 };
  }

  return null;
}

// ── Response-time normalizer ───────────────────────────────────────────────

/**
 * Converts a response-time token into milliseconds.
 *
 * Handles:
 *   "142ms"   → 142
 *   "0.142s"  → 142
 *   "142"     → 142   (bare integer, assumed ms)
 *   anything else → null
 *
 * EDGE CASE: bare numbers with no unit could technically be anything,
 * but the spec says "142" means ms, so we treat all bare integers as ms.
 * Without this branch, ~20% of generated lines would show null response
 * times, skewing every slowest-endpoint and average calculation.
 * (See analyzer.js for where nulls are excluded from averages.)
 */
function parseResponseTime(token) {
  if (!token) return null;

  // milliseconds: "142ms"
  const msMatch = token.match(/^(\d+(?:\.\d+)?)ms$/i);
  if (msMatch) return parseFloat(msMatch[1]);

  // seconds: "0.142s"
  const sMatch = token.match(/^(\d+(?:\.\d+)?)s$/i);
  if (sMatch) return Math.round(parseFloat(sMatch[1]) * 1000);

  // bare integer: "142"
  if (/^\d+$/.test(token)) return parseInt(token, 10);

  return null;
}

// ── JSON-line parser ───────────────────────────────────────────────────────

const VALID_METHODS = new Set(["GET","POST","PUT","DELETE","PATCH","OPTIONS","HEAD"]);

function parseJsonLine(raw) {
  try {
    const obj = JSON.parse(raw);
    if (typeof obj !== "object" || obj === null) return null;

    // Must have at least path or method to be considered a log entry
    if (!obj.path && !obj.method) return null;

    const ts = obj.timestamp || obj.time || obj.ts || null;
    const date = ts ? new Date(ts) : null;

    return {
      timestamp:  date && !isNaN(date) ? date : null,
      ip:         obj.ip || obj.remoteAddr || obj.remote_addr || null,
      method:     obj.method ? String(obj.method).toUpperCase() : null,
      path:       obj.path || obj.url || obj.uri || null,
      status:     obj.status != null ? parseInt(obj.status, 10) : null,
      responseMs: obj.duration ? parseResponseTime(String(obj.duration)) :
                  obj.responseTime ? parseResponseTime(String(obj.responseTime)) :
                  obj.ms != null ? parseInt(obj.ms, 10) : null,
      raw,
      malformed: false,
    };
  } catch {
    return null;
  }
}

// ── Main parser ────────────────────────────────────────────────────────────

/**
 * Parses one raw log line.
 * @param {string} raw
 * @returns {{ malformed: boolean, ... }}
 */
function parseLine(raw) {
  const trimmed = raw.trim();

  // Blank / whitespace-only
  if (!trimmed) return { malformed: true, raw };

  // JSON log line
  if (trimmed.startsWith("{")) {
    const result = parseJsonLine(trimmed);
    if (result) return result;
    return { malformed: true, raw };
  }

  // Split on whitespace for field-based parsing
  const tokens = trimmed.split(/\s+/);
  if (tokens.length < 4) return { malformed: true, raw };

  // ── Timestamp ────────────────────────────────────
  const tsResult = parseTimestamp(tokens[0], tokens.slice(1));
  if (!tsResult) return { malformed: true, raw };

  const { date: timestamp, consumed } = tsResult;
  let idx = 1 + consumed; // index of next token after timestamp

  // ── IP ───────────────────────────────────────────
  const ip = tokens[idx];
  // Basic IP validation — must look like an IP (v4)
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return { malformed: true, raw };
  idx++;

  // ── HTTP Method ──────────────────────────────────
  const method = tokens[idx] ? tokens[idx].toUpperCase() : null;
  if (!method || !VALID_METHODS.has(method)) return { malformed: true, raw };
  idx++;

  // ── Path ─────────────────────────────────────────
  const path = tokens[idx] || null;
  if (!path || !path.startsWith("/")) return { malformed: true, raw };
  idx++;

  // ── Status code (may be "-" or missing) ──────────
  let status = null;
  const statusToken = tokens[idx];
  if (statusToken === "-") {
    status = null;
    idx++;
  } else if (/^\d{3}$/.test(statusToken)) {
    status = parseInt(statusToken, 10);
    idx++;
  }
  // If status token doesn't match anything, leave status null and don't advance

  // ── Response time ─────────────────────────────────
  const responseMs = parseResponseTime(tokens[idx]) ;
  // (remaining tokens beyond this are extra fields — intentionally ignored)

  return {
    timestamp,
    ip,
    method,
    path,
    status,
    responseMs,
    raw,
    malformed: false,
  };
}

module.exports = { parseLine };
