# ANSWERS.md

---

## 1. How to run

**Requirements:** Node.js ≥ 14. No `npm install` needed — zero external dependencies.

```bash
# Check Node version
node --version

# Generate a test log file (optional — you can also use your own)
node scripts/generate-logs.js 10000 test.log

# Run the analyzer
node src/index.js path/to/logfile.log
```

Full end-to-end in one command:
```bash
node scripts/generate-logs.js 10000 test.log && node src/index.js test.log
```

To disable ANSI colour output (e.g. piping to a file):
```bash
NO_COLOR=1 node src/index.js path/to/logfile.log
```

---

## 2. Stack choice

**Chosen stack: Node.js, stdlib only (no dependencies)**

Reasons:
- `readline` streams the file line-by-line, so a 500k-line file never fully loads into memory. A solution that does `fs.readFileSync` and splits on `\n` would work fine at 5k lines and OOM at 500k.
- `fs`, `readline`, `path` — everything needed is in Node's standard library. No `package-lock.json` drift, no install step, no version conflicts on the grader's machine.
- Node.js runs everywhere a JS runtime is expected, which is almost everywhere.

**Worse choice: Python with pandas**

Pandas would make the aggregation code shorter, but it would require `pip install`, pulls in numpy as a transitive dependency, and — more importantly — `pd.read_csv` assumes a uniform delimiter. This log file isn't uniform. You'd end up writing the same per-line parsing logic anyway, but now wrapped in a dataframe abstraction that fights you on malformed rows.

**Also a worse choice: A web app (Express + frontend)**

The task asks for a tool that accepts a path as input and produces useful output. Spinning up an HTTP server, opening a browser, uploading a file — that's three extra steps that add friction without adding insight. A CLI is the right shape for this job.

---

## 3. One real edge case

**Edge case: response time with no unit (`142` instead of `142ms` or `0.142s`)**

**File:** `src/parser.js`
**Function:** `parseResponseTime`, lines 60–79

The spec states that response time appears as `142ms`, `0.142s`, or bare `142`. The bare-integer case is easy to overlook because it has no unit to regex on.

```js
// bare integer: "142"
if (/^\d+$/.test(token)) return parseInt(token, 10);
```

Without this branch, every log line with a bare integer response time returns `null` for `responseMs`. That's roughly 20% of lines in the generated test data (the `weightedPick` in the generator gives bare integers a 20% share). Those nulls propagate silently into the analyzer: `avg()` and `percentile()` both filter for `e.responseMs != null`, so 20% of data simply vanishes from every slowest-endpoint ranking and every response-time percentile — with no warning to the user. The numbers would be wrong, and nothing would tell you why.

With the handling in place, all three formats normalise to milliseconds and the stats are computed over the full dataset.

---

## 4. AI usage

**Tool used: Claude (Anthropic)**

### Where AI was used

1. **Initial project scaffolding** — Asked for a breakdown of how to structure a Node.js log analyzer (which files, what each one does). The output was a high-level plan with file names and responsibilities. Used as the starting skeleton.

2. **Regex patterns for timestamp variants** — Asked Claude to generate regexes for ISO-8601, `YYYY/MM/DD HH:MM:SS`, `DD-Mon-YYYY HH:MM:SS`, and Unix epoch. It produced four patterns.

3. **ANSI colour helper boilerplate** — Asked for a minimal ANSI colour helper without pulling in `chalk`. Got a set of wrapper functions using escape codes.

### What I changed and why

For the timestamp parsing (item 2 above), Claude's original output used a single large regex with named capture groups that tried to match all four formats in one pass using alternation (`|`). I replaced it with the sequential `parseTimestamp` function that tries each format in order and returns early on the first match.

The reason: the combined regex was fragile. The Unix epoch branch (`\d{10}`) would greedily match the numeric portion of an ISO date string (`20240315`) if the alternation order was wrong. Splitting into explicit sequential checks made the priority order obvious, made each branch independently testable, and made it trivial to add a fifth format later without risking interference with the others.

---

## 5. Honest gap

**The gap: the reporter's timeline section downsample is lossy**

When a log spans many hours, the per-minute bucket count can exceed 20, and the reporter calls `downsample()` which groups buckets by summing their request counts. This means the displayed bar chart shows aggregated chunks, not actual per-minute values — and the label still says the start time of the first bucket in the chunk, which is misleading. A spike that lasted 30 seconds inside a 3-minute chunk looks like a 3-minute spike.

**What I'd do with another day:**

Replace the fixed-width downsample with an adaptive one that picks a bucket granularity (per-minute, per-5-minutes, per-hour) based on the total time span of the log, and labels each bar with the correct aggregation label (e.g. `14:00–14:05`). I'd also add a `--json` output flag so the raw stats can be piped into other tools or saved, which would make the timeline data inspectable at full resolution without the terminal-width constraint.
