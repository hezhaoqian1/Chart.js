import fs from 'node:fs';
import path from 'node:path';
import {formatNumber, formatTable, parseCliArgs, roundTo} from './stats.mjs';

function logLine(text) {
  process.stdout.write(`${text}\n`);
}

function loadReport(filePath) {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Benchmark report not found: ${resolved}`);
  }
  const parsed = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  if (!parsed || !Array.isArray(parsed.results)) {
    throw new Error(`Invalid benchmark report format (missing results array): ${resolved}`);
  }
  return {path: resolved, data: parsed};
}

function formatPctDelta(before, after) {
  if (typeof before !== 'number' || typeof after !== 'number' || !Number.isFinite(before) || !Number.isFinite(after)) {
    return '-';
  }
  if (before === 0) {
    if (after === 0) {
      return '0.0%';
    }
    return after > 0 ? '+inf' : '-inf';
  }
  const pct = roundTo(((after - before) / before) * 100, 1);
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(1)}%`;
}

function formatSignedDelta(before, after, decimals = 2) {
  if (typeof before !== 'number' || typeof after !== 'number' || !Number.isFinite(before) || !Number.isFinite(after)) {
    return '-';
  }
  const diff = roundTo(after - before, decimals);
  const sign = diff > 0 ? '+' : '';
  return `${sign}${diff.toFixed(decimals)}`;
}

function formatIntDelta(before, after) {
  if (typeof before !== 'number' || typeof after !== 'number') {
    return '-';
  }
  const diff = after - before;
  const sign = diff > 0 ? '+' : '';
  return `${before}->${after} (${sign}${diff})`;
}

function parseSuiteFilter(suiteFlag) {
  if (!suiteFlag || suiteFlag === 'all') {
    return null;
  }
  const items = String(suiteFlag)
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return items.length > 0 ? new Set(items) : null;
}

function buildComparisonRows(beforeResults, afterResults, suiteFilter) {
  const afterMap = new Map();
  for (const row of afterResults) {
    afterMap.set(`${row.scenario}::${row.metric}`, row);
  }

  const matched = [];
  for (const before of beforeResults) {
    if (suiteFilter && !suiteFilter.has(before.suite)) {
      continue;
    }
    const key = `${before.scenario}::${before.metric}`;
    const after = afterMap.get(key);
    if (!after) {
      continue;
    }
    matched.push({
      suite: before.suite,
      scenario: before.scenario,
      metric: before.metric,
      beforeMedian: formatNumber(before.medianMs, 2),
      afterMedian: formatNumber(after.medianMs, 2),
      medianDelta: formatPctDelta(before.medianMs, after.medianMs),
      beforeP95: formatNumber(before.p95Ms, 2),
      afterP95: formatNumber(after.p95Ms, 2),
      p95Delta: formatPctDelta(before.p95Ms, after.p95Ms),
      heapDelta: `${formatNumber(before.jsHeapUsedMB, 1)}->${formatNumber(after.jsHeapUsedMB, 1)} (${formatSignedDelta(before.jsHeapUsedMB, after.jsHeapUsedMB, 1)})`,
      ltDelta: formatIntDelta(before.longTasksCount, after.longTasksCount),
      rawBefore: before,
      rawAfter: after,
    });
  }

  return matched;
}

function formatMarkdownTable(rows, columns) {
  const header = `| ${columns.map((c) => c.label).join(' | ')} |`;
  const alignRow = `| ${columns.map((c) => (c.align === 'right' ? '---:' : ':---')).join(' | ')} |`;
  const body = rows.map((row) => `| ${columns.map((c) => row[c.key]).join(' | ')} |`);
  return [header, alignRow, ...body].join('\n');
}

function printMemoryComparisons(matched) {
  const memRows = matched.filter((m) => m.suite === 'memory');
  if (memRows.length === 0) {
    return;
  }
  const cols = [
    {key: 'scenario', label: 'Memory Scenario', align: 'left'},
    {key: 'heapDelta', label: 'HeapDelta(MB)', align: 'right'},
    {key: 'nodesDelta', label: 'NodesDelta', align: 'right'},
    {key: 'arrListeners', label: '_chartjs.listeners', align: 'right'},
  ];
  const rows = memRows.map((m) => {
    const b = m.rawBefore.extra || {};
    const a = m.rawAfter.extra || {};
    return {
      scenario: m.scenario,
      heapDelta: `${formatNumber(b.heapDeltaMB, 2)} -> ${formatNumber(a.heapDeltaMB, 2)}`,
      nodesDelta: `${b.nodesDelta} -> ${a.nodesDelta}`,
      arrListeners: `${b.arrayListenersFinal} -> ${a.arrayListenersFinal}`,
    };
  });
  logLine('');
  logLine('=== Memory Leak Delta Summary ===');
  logLine(formatTable(rows, cols));
}

const COMPARISON_COLUMNS = [
  {key: 'scenario', label: 'Scenario', align: 'left'},
  {key: 'metric', label: 'Metric', align: 'left'},
  {key: 'beforeMedian', label: 'Before Med(ms)', align: 'right'},
  {key: 'afterMedian', label: 'After Med(ms)', align: 'right'},
  {key: 'medianDelta', label: 'Med Delta', align: 'right'},
  {key: 'beforeP95', label: 'Before P95(ms)', align: 'right'},
  {key: 'afterP95', label: 'After P95(ms)', align: 'right'},
  {key: 'p95Delta', label: 'P95 Delta', align: 'right'},
  {key: 'heapDelta', label: 'JSHeap(MB)', align: 'right'},
  {key: 'ltDelta', label: 'LongTasks', align: 'right'},
];

function parseFormatFlag(rawFormat) {
  const format = typeof rawFormat === 'string' ? rawFormat.toLowerCase() : 'both';
  if (!['both', 'table', 'markdown'].includes(format)) {
    throw new Error(`Invalid --format "${format}". Valid values: both|table|markdown`);
  }
  return format;
}

function main() {
  const {flags, positional} = parseCliArgs(process.argv.slice(2));
  if (positional.length < 2) {
    throw new Error('Usage: node lab/compare.mjs <before.json> <after.json> [--suite=large,interaction] [--format=both|table|markdown]');
  }

  const before = loadReport(positional[0]);
  const after = loadReport(positional[1]);
  const suiteFilter = parseSuiteFilter(flags.suite);
  const format = parseFormatFlag(flags.format);

  const matched = buildComparisonRows(before.data.results, after.data.results, suiteFilter);
  if (matched.length === 0) {
    throw new Error('No matching (scenario, metric) entries found between the two reports.');
  }

  logLine(`Before: ${before.path} (${before.data.timestamp || 'unknown'})`);
  logLine(`After:  ${after.path} (${after.data.timestamp || 'unknown'})`);
  logLine(`Matched entries: ${matched.length}`);

  if (format !== 'markdown') {
    logLine('');
    logLine('=== Benchmark Comparison Table ===');
    logLine(formatTable(matched, COMPARISON_COLUMNS));
    printMemoryComparisons(matched);
  }

  if (format !== 'table') {
    logLine('');
    logLine('=== Markdown Comparison Table ===');
    logLine(formatMarkdownTable(matched, COMPARISON_COLUMNS));
  }
}

try {
  main();
} catch (err) {
  process.stderr.write(`${err.stack || err.message || String(err)}\n`);
  process.exitCode = 1;
}
