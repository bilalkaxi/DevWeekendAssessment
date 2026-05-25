# Log Analyzer

A CLI tool that takes a server log file and produces a useful terminal report — error rates, slowest endpoints, traffic timeline, top IPs, and a clear count of skipped/malformed lines.

Handles mixed log formats gracefully: alternate timestamp styles, missing status codes, JSON log lines, extra trailing fields, and completely garbled lines are all accounted for.

---

## Requirements

- **Node.js ≥ 14** (no npm install needed — zero external dependencies)

Check your version:
```bash
node --version
```

---

## How to Run

### Analyze a log file

```bash
node src/index.js path/to/your/logfile.log
```

### Generate a test log file

```bash
node scripts/generate-logs.js [lineCount] [outputFile]

# Examples:
node scripts/generate-logs.js               # → 5000 lines in test.log
node scripts/generate-logs.js 50000         # → 50 000 lines in test.log
node scripts/generate-logs.js 1000 my.log   # → 1000 lines in my.log
```

### Quick end-to-end test

```bash
node scripts/generate-logs.js 10000 test.log && node src/index.js test.log
```

Or with the npm shorthand:

```bash
npm test
```

---

## What the report shows

| Section | What it tells you |
|---|---|
| **Summary** | Total/valid/malformed lines, error rate, response-time percentiles |
| **Status code breakdown** | Distribution of every HTTP status code seen |
| **Top 10 slowest endpoints** | Ranked by average response time, with p95 and max |
| **Top 10 error-prone endpoints** | Ranked by error percentage (≥5 requests threshold) |
| **Top 10 IPs by volume** | Busiest clients, with error counts |
| **Traffic timeline** | Requests-per-minute bar chart across the log's time range |
| **Top 10 slowest individual requests** | The single worst outlier hits |
| **Malformed / skipped lines** | Count + samples of lines that couldn't be parsed |

---

## Project Structure

```
log-analyzer/
├── src/
│   ├── index.js      Entry point — streams file, wires everything together
│   ├── parser.js     Per-line parser — normalizes all format variants
│   ├── analyzer.js   Aggregation — computes all stats from parsed entries
│   └── reporter.js   Terminal renderer — ANSI-coloured report
├── scripts/
│   └── generate-logs.js   Test data generator (5 line variants, weighted)
├── package.json
├── README.md
└── ANSWERS.md
```

---

## Disable colour output

```bash
NO_COLOR=1 node src/index.js path/to/logfile.log
```

---

## Supported log formats

**Standard (primary)**
```
2024-03-15T14:23:01Z 192.168.1.42 GET /api/users 200 142ms
```

**Alternate timestamp formats**
```
2024/03/15 14:23:01 10.0.0.7 POST /api/login 401 89ms
15-Mar-2024 14:23:01 10.0.0.7 DELETE /api/users/5 204 12ms
1710512581 192.168.1.1 GET /health 200 5ms
```

**Response time variants**
```
… 200 0.142s          ← seconds, converted to ms
… 200 142             ← bare integer, assumed ms
```

**Missing status**
```
2024-03-15T14:23:04Z 192.168.1.42 GET /api/users/12 - 53ms
```

**Extra trailing fields**
```
2024-03-15T14:23:01Z 10.0.0.7 GET /api/users 200 88ms "Mozilla/5.0 …" "-"
```

**JSON lines**
```json
{"timestamp":"2024-03-15T14:23:01Z","ip":"10.0.0.7","method":"GET","path":"/api/users","status":200,"duration":"142ms"}
```

**Malformed lines** (blank, partial writes, stack traces, garbage) — counted and sampled, never crash the tool.
