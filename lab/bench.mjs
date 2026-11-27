import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {withBrowser} from './browser.mjs';
import {BASE_URL, withServer} from './server.mjs';
import {
  bytesToMB,
  formatNumber,
  formatTable,
  parseCliArgs,
  roundTo,
  summarize,
} from './stats.mjs';

const LAB_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_OUT_PATH = path.resolve(LAB_DIR, '..', '..', '.tmp', 'chartjs-bench-latest.json');
const DEFAULT_ALL_SUITES = ['large', 'decimation', 'interaction', 'streaming', 'memory', 'resize'];
const VALID_SUITES = ['all', ...DEFAULT_ALL_SUITES, 'scatter1m', 'extra'];

function resolveSuites(suiteArg) {
  if (!suiteArg || suiteArg === 'all') {
    return DEFAULT_ALL_SUITES.slice();
  }
  const requested = String(suiteArg)
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  for (const name of requested) {
    if (!VALID_SUITES.includes(name)) {
      throw new Error(`Unknown suite "${name}". Valid values: ${VALID_SUITES.join('|')}`);
    }
  }
  const expanded = [];
  for (const name of requested) {
    if (name === 'all') {
      expanded.push(...DEFAULT_ALL_SUITES);
    } else {
      expanded.push(name);
    }
  }
  return Array.from(new Set(expanded));
}

function logLine(text) {
  process.stdout.write(`${text}\n`);
}

function buildZoomWindows(pointCount, count) {
  const windows = [];
  const spans = [0.5, 0.25, 0.15, 0.35, 0.6, 0.2, 0.4, 0.1, 0.3, 0.45, 0.55];
  for (let i = 0; i < count; i++) {
    const spanRatio = spans[i % spans.length];
    const span = Math.max(100, Math.floor(pointCount * spanRatio));
    const maxStart = Math.max(1, pointCount - span - 1);
    const startRatio = ((i * 37) % 100) / 100;
    const minX = Math.floor(maxStart * startRatio);
    windows.push({minX, maxX: minX + span});
  }
  return windows;
}

async function sampleHeapMB(cdpTools) {
  const metrics = await cdpTools.getMetrics();
  return bytesToMB(metrics.JSHeapUsedSize);
}

function makeResultRow(suite, scenario, metric, values, heapMB, longTasks, extra = {}) {
  const stats = summarize(values);
  return {
    suite,
    scenario,
    metric,
    count: stats.count,
    minMs: stats.min,
    medianMs: stats.median,
    p95Ms: stats.p95,
    maxMs: stats.max,
    meanMs: stats.mean,
    jsHeapUsedMB: heapMB,
    longTasksCount: longTasks ? longTasks.count : 0,
    longTasksMaxMs: longTasks ? longTasks.maxMs : 0,
    extra,
  };
}

async function measureChartCreate(ctx, spec, warmupCount, iterCount) {
  const {page, cdpTools} = ctx;
  for (let w = 0; w < warmupCount; w++) {
    await page.evaluate((s) => window.__bench.createChart(s), spec);
    await page.evaluate(() => window.__bench.destroyActiveChart());
  }

  await page.evaluate(() => window.__bench.resetLongTasks());
  const samples = [];
  let peakHeapMB = 0;
  let lastMeta = null;

  for (let i = 0; i < iterCount; i++) {
    const res = await page.evaluate((s) => window.__bench.createChart(s), spec);
    samples.push(res.elapsedMs);
    lastMeta = res;
    const heapMB = await sampleHeapMB(cdpTools);
    if (heapMB !== null && heapMB > peakHeapMB) {
      peakHeapMB = heapMB;
    }
    if (i < iterCount - 1) {
      await page.evaluate(() => window.__bench.destroyActiveChart());
    }
  }

  const longTasks = await page.evaluate(() => window.__bench.getLongTasks());
  return {
    samples,
    peakHeapMB: roundTo(peakHeapMB, 2),
    longTasks,
    renderedPoints: lastMeta ? lastMeta.renderedPoints : 0,
    decimatedActive: lastMeta ? lastMeta.decimatedActive : false,
  };
}

async function measureUpdateNone(ctx, warmupCount, iterCount) {
  const {page, cdpTools} = ctx;
  for (let w = 0; w < warmupCount; w++) {
    await page.evaluate(() => window.__bench.updateNone());
  }

  await page.evaluate(() => window.__bench.resetLongTasks());
  const samples = [];
  let peakHeapMB = 0;

  for (let i = 0; i < iterCount; i++) {
    const res = await page.evaluate(() => window.__bench.updateNone());
    samples.push(res.elapsedMs);
    const heapMB = await sampleHeapMB(cdpTools);
    if (heapMB !== null && heapMB > peakHeapMB) {
      peakHeapMB = heapMB;
    }
  }

  const longTasks = await page.evaluate(() => window.__bench.getLongTasks());
  return {samples, peakHeapMB: roundTo(peakHeapMB, 2), longTasks};
}

async function measureZoomPan(ctx, pointCount, warmupCount, iterCount) {
  const {page, cdpTools} = ctx;
  const warmupWindows = buildZoomWindows(pointCount, warmupCount);
  for (const win of warmupWindows) {
    await page.evaluate((w) => window.__bench.zoomPanUpdate(w.minX, w.maxX), win);
  }

  await page.evaluate(() => window.__bench.resetLongTasks());
  const windows = buildZoomWindows(pointCount, iterCount);
  const samples = [];
  let peakHeapMB = 0;

  for (const win of windows) {
    const res = await page.evaluate((w) => window.__bench.zoomPanUpdate(w.minX, w.maxX), win);
    samples.push(res.elapsedMs);
    const heapMB = await sampleHeapMB(cdpTools);
    if (heapMB !== null && heapMB > peakHeapMB) {
      peakHeapMB = heapMB;
    }
  }

  const longTasks = await page.evaluate(() => window.__bench.getLongTasks());
  return {samples, peakHeapMB: roundTo(peakHeapMB, 2), longTasks};
}

async function measureHover(ctx, positionsCount, warmupCount, sweepOptions = {}) {
  const {page, cdpTools} = ctx;
  await page.evaluate(() => window.__bench.resetLongTasks());
  const res = await page.evaluate(
    ({pos, warm, opts}) => window.__bench.runHoverSweep(pos, warm, opts),
    {pos: positionsCount, warm: warmupCount, opts: sweepOptions}
  );
  const heapMB = await sampleHeapMB(cdpTools);
  const longTasks = await page.evaluate(() => window.__bench.getLongTasks());
  return {
    samples: res.samples,
    peakHeapMB: heapMB,
    longTasks,
    activeHits: res.activeHits,
    tooltipVisible: res.tooltipVisible,
    drawHits: res.drawHits,
  };
}

function buildScenarioSpec(config) {
  return {
    dataKey: config.dataKey,
    chartType: config.chartType,
    label: config.scenario,
    parsing: config.parsing,
    normalized: config.normalized,
    spanGaps: config.spanGaps,
    decimation: config.decimation,
    interaction: config.interaction,
    pointRadius: config.pointRadius,
    pointHitRadius: config.pointHitRadius,
    animation: config.animation,
    transitions: config.transitions,
    tension: config.tension,
    dynamicSegment: config.dynamicSegment,
    xScaleType: config.xScaleType,
    stacked: config.stacked,
  };
}

async function runScenarioCreatePhase(ctx, config, spec, results) {
  if (config.measureCreate === false) {
    await ctx.page.evaluate((s) => window.__bench.createChart(s), spec);
    return;
  }
  const createRes = await measureChartCreate(ctx, spec, config.createWarmup, config.createIters);
  if (config.decimation && !createRes.decimatedActive) {
    throw new Error(`Expected decimation active for ${config.scenario}, but _decimated was false`);
  }
  results.push(makeResultRow(
    config.suite,
    config.scenario,
    'createAndFirstFrame',
    createRes.samples,
    createRes.peakHeapMB,
    createRes.longTasks,
    {renderedPoints: createRes.renderedPoints, decimatedActive: createRes.decimatedActive}
  ));
}

function assertHoverIntegrity(config, positionsCount, hoverRes) {
  const {activeHits, tooltipVisible, drawHits} = hoverRes;
  const minCount = Math.min(activeHits, tooltipVisible, drawHits);
  if (minCount <= 0) {
    throw new Error(
      `Hover integrity failed for ${config.scenario}: ` +
      `activeHits=${activeHits}, tooltipVisible=${tooltipVisible}, drawHits=${drawHits} (positions=${positionsCount})`
    );
  }
  const isNonIntersect = !config.interaction || config.interaction.intersect === false;
  const isTargeted = Boolean(config.hoverOptions && config.hoverOptions.targetPoints);
  const minRequired = (isNonIntersect || isTargeted) ? Math.ceil(positionsCount * 0.5) : 1;
  if (minCount < minRequired) {
    throw new Error(
      `Hover hit-rate below threshold (${minRequired}/${positionsCount}) for ${config.scenario}: ` +
      `activeHits=${activeHits}, tooltipVisible=${tooltipVisible}, drawHits=${drawHits}`
    );
  }
}

async function runScenarioHoverPhase(ctx, config, results) {
  const positionsCount = config.hoverPositions || 20;
  const hoverRes = await measureHover(
    ctx,
    positionsCount,
    config.hoverWarmup || 3,
    config.hoverOptions || {}
  );
  assertHoverIntegrity(config, positionsCount, hoverRes);
  results.push(makeResultRow(
    config.suite,
    config.scenario,
    'hoverLatency',
    hoverRes.samples,
    hoverRes.peakHeapMB,
    hoverRes.longTasks,
    {
      positionsCount,
      activeHits: hoverRes.activeHits,
      tooltipVisible: hoverRes.tooltipVisible,
      drawHits: hoverRes.drawHits,
    }
  ));
}

async function runChartScenario(ctx, config) {
  const {page, cdpTools} = ctx;
  const results = [];
  logLine(`  [run] ${config.suite} :: ${config.scenario} (${config.pointCount} pts)`);

  const datasetKind = config.dataKind || (config.chartType === 'scatter' ? 'scatter' : 'line');
  await page.evaluate(
    ({key, kind, count, seed, gapEvery, seriesCount}) => window.__bench.prepareDataset(
      key,
      kind,
      count,
      seed,
      {gapEvery, seriesCount}
    ),
    {
      key: config.dataKey,
      kind: datasetKind,
      count: config.pointCount,
      seed: config.seed,
      gapEvery: config.gapEvery || 0,
      seriesCount: config.seriesCount || 3,
    }
  );
  await cdpTools.collectGarbage();

  const spec = buildScenarioSpec(config);
  await runScenarioCreatePhase(ctx, config, spec, results);

  if (config.measureUpdate) {
    const updRes = await measureUpdateNone(ctx, config.updateWarmup, config.updateIters);
    results.push(makeResultRow(
      config.suite,
      config.scenario,
      'updateNone',
      updRes.samples,
      updRes.peakHeapMB,
      updRes.longTasks
    ));
  }

  if (config.measureZoom) {
    const zoomRes = await measureZoomPan(ctx, config.pointCount, config.zoomWarmup, config.zoomIters);
    results.push(makeResultRow(
      config.suite,
      config.scenario,
      'zoomPanUpdate',
      zoomRes.samples,
      zoomRes.peakHeapMB,
      zoomRes.longTasks
    ));
    if (config.measureHover) {
      await page.evaluate(() => window.__bench.resetZoom());
    }
  }

  if (config.measureHover) {
    await runScenarioHoverPhase(ctx, config, results);
  }

  await page.evaluate(() => window.__bench.clearDatasets());
  await cdpTools.collectGarbage();
  return results;
}

function getLargeConfigs() {
  return [
    {
      suite: 'large',
      scenario: 'line-100k-raw',
      dataKey: 'line-100k-raw',
      chartType: 'line',
      pointCount: 100000,
      seed: 1001,
      parsing: true,
      normalized: false,
      createWarmup: 2,
      createIters: 9,
      measureUpdate: true,
      updateWarmup: 2,
      updateIters: 9,
      measureHover: true,
    },
    {
      suite: 'large',
      scenario: 'line-100k-normalized',
      dataKey: 'line-100k-norm',
      chartType: 'line',
      pointCount: 100000,
      seed: 1001,
      parsing: false,
      normalized: true,
      createWarmup: 2,
      createIters: 9,
      measureUpdate: true,
      updateWarmup: 2,
      updateIters: 9,
      measureHover: true,
    },
    {
      suite: 'large',
      scenario: 'line-500k-normalized',
      dataKey: 'line-500k-norm',
      chartType: 'line',
      pointCount: 500000,
      seed: 2002,
      parsing: false,
      normalized: true,
      createWarmup: 1,
      createIters: 7,
      measureZoom: true,
      zoomWarmup: 2,
      zoomIters: 9,
      measureHover: true,
    },
    {
      suite: 'large',
      scenario: 'line-1m-decimated-minmax',
      dataKey: 'line-1m-dec',
      chartType: 'line',
      pointCount: 1000000,
      seed: 3003,
      parsing: false,
      normalized: true,
      decimation: {algorithm: 'min-max'},
      createWarmup: 1,
      createIters: 7,
      measureZoom: true,
      zoomWarmup: 2,
      zoomIters: 9,
      measureHover: true,
    },
    {
      suite: 'large',
      scenario: 'line-1m-normalized',
      dataKey: 'line-1m-norm',
      chartType: 'line',
      pointCount: 1000000,
      seed: 3003,
      parsing: false,
      normalized: true,
      createWarmup: 1,
      createIters: 7,
      measureZoom: true,
      zoomWarmup: 1,
      zoomIters: 7,
      measureHover: true,
    },
    {
      suite: 'large',
      scenario: 'scatter-100k-normalized',
      dataKey: 'scatter-100k',
      chartType: 'scatter',
      pointCount: 100000,
      seed: 4004,
      parsing: false,
      normalized: true,
      pointRadius: 2,
      pointHitRadius: 6,
      interaction: {mode: 'point', intersect: true},
      createWarmup: 1,
      createIters: 7,
      measureUpdate: true,
      updateWarmup: 2,
      updateIters: 9,
      measureHover: true,
      hoverOptions: {targetPoints: true},
    },
    {
      suite: 'large',
      scenario: 'scatter-200k-normalized',
      dataKey: 'scatter-200k',
      chartType: 'scatter',
      pointCount: 200000,
      seed: 4005,
      parsing: false,
      normalized: true,
      pointRadius: 1.5,
      pointHitRadius: 6,
      interaction: {mode: 'point', intersect: true},
      createWarmup: 1,
      createIters: 7,
      measureUpdate: true,
      updateWarmup: 1,
      updateIters: 7,
      measureHover: true,
      hoverOptions: {targetPoints: true},
    },
  ];
}

function getDecimationConfigs() {
  return [
    {
      suite: 'decimation',
      scenario: 'decimation-100k-lttb',
      dataKey: 'dec-100k-lttb',
      chartType: 'line',
      pointCount: 100000,
      seed: 5001,
      parsing: false,
      normalized: true,
      decimation: {algorithm: 'lttb', samples: 500},
      createWarmup: 2,
      createIters: 9,
      measureZoom: true,
      zoomWarmup: 2,
      zoomIters: 9,
    },
    {
      suite: 'decimation',
      scenario: 'decimation-100k-minmax',
      dataKey: 'dec-100k-mm',
      chartType: 'line',
      pointCount: 100000,
      seed: 5001,
      parsing: false,
      normalized: true,
      decimation: {algorithm: 'min-max'},
      createWarmup: 2,
      createIters: 9,
      measureZoom: true,
      zoomWarmup: 2,
      zoomIters: 9,
    },
    {
      suite: 'decimation',
      scenario: 'decimation-500k-lttb',
      dataKey: 'dec-500k-lttb',
      chartType: 'line',
      pointCount: 500000,
      seed: 5002,
      parsing: false,
      normalized: true,
      decimation: {algorithm: 'lttb', samples: 500},
      createWarmup: 1,
      createIters: 7,
      measureZoom: true,
      zoomWarmup: 2,
      zoomIters: 9,
    },
    {
      suite: 'decimation',
      scenario: 'decimation-500k-minmax',
      dataKey: 'dec-500k-mm',
      chartType: 'line',
      pointCount: 500000,
      seed: 5002,
      parsing: false,
      normalized: true,
      decimation: {algorithm: 'min-max'},
      createWarmup: 1,
      createIters: 7,
      measureZoom: true,
      zoomWarmup: 2,
      zoomIters: 9,
    },
  ];
}

function getInteractionConfigs() {
  return [
    {
      suite: 'interaction',
      scenario: 'line-100k-hover-nearest-xy',
      dataKey: 'int-100k-xy',
      chartType: 'line',
      pointCount: 100000,
      seed: 6001,
      parsing: false,
      normalized: true,
      pointHitRadius: 12,
      interaction: {mode: 'nearest', axis: 'xy', intersect: true},
      measureCreate: false,
      measureHover: true,
      hoverPositions: 20,
      hoverWarmup: 3,
      hoverOptions: {targetPoints: true},
    },
    {
      suite: 'interaction',
      scenario: 'line-100k-hover-index-spangaps',
      dataKey: 'int-100k-span',
      chartType: 'line',
      pointCount: 100000,
      seed: 6001,
      parsing: false,
      normalized: true,
      spanGaps: true,
      gapEvery: 500,
      interaction: {mode: 'index', intersect: false},
      measureCreate: false,
      measureHover: true,
      hoverPositions: 20,
      hoverWarmup: 3,
    },
    {
      suite: 'interaction',
      scenario: 'line-100k-hover-animated-idle',
      dataKey: 'int-100k-anim',
      chartType: 'line',
      pointCount: 100000,
      seed: 6001,
      parsing: false,
      normalized: true,
      animation: {duration: 20},
      transitions: {active: {animation: {duration: 0}}},
      interaction: {mode: 'nearest', axis: 'x', intersect: false},
      measureCreate: false,
      measureHover: true,
      hoverPositions: 20,
      hoverWarmup: 3,
    },
  ];
}

async function runStreamingSuite(ctx) {
  const {page, cdpTools} = ctx;
  const results = [];

  logLine('  [run] streaming :: streaming-20k-60frames');
  await page.evaluate(() => window.__bench.setupStreamingSession(20000, 10, 7001));
  await cdpTools.collectGarbage();
  const heapBefore = await sampleHeapMB(cdpTools);
  const streamRes = await page.evaluate(() => window.__bench.runStreamingFrames(60));
  const heapAfter = await sampleHeapMB(cdpTools);
  await cdpTools.collectGarbage();
  const heapAfterGC = await sampleHeapMB(cdpTools);
  await page.evaluate(() => window.__bench.teardownStreamingSession());
  await cdpTools.collectGarbage();

  results.push(makeResultRow(
    'streaming',
    'streaming-20k-60frames',
    'frameUpdateNone',
    streamRes.frameTimes,
    heapAfter,
    streamRes.longTasks,
    {
      heapBeforeMB: heapBefore,
      heapAfterMB: heapAfter,
      heapAfterGCMB: heapAfterGC,
      heapDeltaAfterGCMB: roundTo(heapAfterGC - heapBefore, 2),
    }
  ));

  logLine('  [run] streaming :: streaming-stacked-10k-100frames');
  const stackedInit = await page.evaluate(() => window.__bench.setupStackedStreamingSession(5000, 2, 10, 7002));
  await cdpTools.collectGarbage();
  const stackHeapBefore = await sampleHeapMB(cdpTools);
  const stackRes = await page.evaluate(() => window.__bench.runStreamingFrames(100));
  const stackHeapAfter = await sampleHeapMB(cdpTools);
  await cdpTools.collectGarbage();
  const stackHeapAfterGC = await sampleHeapMB(cdpTools);
  await page.evaluate(() => window.__bench.teardownStreamingSession());
  await cdpTools.collectGarbage();

  results.push(makeResultRow(
    'streaming',
    'streaming-stacked-10k-100frames',
    'stackedFrameUpdateNone',
    stackRes.frameTimes,
    stackHeapAfter,
    stackRes.longTasks,
    {
      heapBeforeMB: stackHeapBefore,
      heapAfterMB: stackHeapAfter,
      heapAfterGCMB: stackHeapAfterGC,
      heapDeltaAfterGCMB: roundTo(stackHeapAfterGC - stackHeapBefore, 2),
      stackBucketsBefore: stackedInit.stackBucketsBefore,
      stackBucketsAfter: stackRes.stackBucketsAfter,
      stackBucketsDelta: stackRes.stackBucketsAfter - stackedInit.stackBucketsBefore,
    }
  ));

  return results;
}

async function runMemoryScenario(ctx, scenarioName, mode, cycles) {
  const {page, cdpTools} = ctx;
  logLine(`  [run] memory :: ${scenarioName} (${cycles} cycles)`);
  await page.evaluate(() => window.__bench.prepareMemorySourceData(5000, 8001));

  for (let w = 0; w < 5; w++) {
    await page.evaluate((m) => window.__bench.runMemoryCycle(m), 'normal');
  }
  await cdpTools.collectGarbage();
  const initialMetrics = await cdpTools.getMetrics();
  await page.evaluate(() => window.__bench.resetLongTasks());

  const cycleTimes = [];
  const heapSeriesMB = [];
  let finalArrayListeners = 0;
  let lastMetrics = initialMetrics;

  for (let i = 0; i < cycles; i++) {
    const res = await page.evaluate((m) => window.__bench.runMemoryCycle(m), mode);
    cycleTimes.push(res.elapsedMs);
    finalArrayListeners = res.arrayListenersCount;
    await cdpTools.collectGarbage();
    lastMetrics = await cdpTools.getMetrics();
    heapSeriesMB.push(bytesToMB(lastMetrics.JSHeapUsedSize));
  }

  const longTasks = await page.evaluate(() => window.__bench.getLongTasks());
  await page.evaluate(() => window.__bench.clearMemorySourceData());
  await cdpTools.collectGarbage();

  const initialHeapMB = bytesToMB(initialMetrics.JSHeapUsedSize);
  const finalHeapMB = bytesToMB(lastMetrics.JSHeapUsedSize);
  const heapDeltaMB = roundTo(finalHeapMB - initialHeapMB, 2);
  const perCycleDeltaKB = roundTo(((lastMetrics.JSHeapUsedSize - initialMetrics.JSHeapUsedSize) / 1024) / cycles, 2);

  return makeResultRow(
    'memory',
    scenarioName,
    'createHoverDestroyCycle',
    cycleTimes,
    finalHeapMB,
    longTasks,
    {
      cycles,
      mode,
      initialHeapMB,
      finalHeapMB,
      heapDeltaMB,
      perCycleDeltaKB,
      initialListeners: initialMetrics.JSEventListeners,
      finalListeners: lastMetrics.JSEventListeners,
      listenersDelta: lastMetrics.JSEventListeners - initialMetrics.JSEventListeners,
      initialNodes: initialMetrics.Nodes,
      finalNodes: lastMetrics.Nodes,
      nodesDelta: lastMetrics.Nodes - initialMetrics.Nodes,
      arrayListenersFinal: finalArrayListeners,
      heapMidpointMB: heapSeriesMB[Math.floor(heapSeriesMB.length / 2)],
    }
  );
}

async function runMemorySuite(ctx) {
  const normalRow = await runMemoryScenario(ctx, 'lifecycle-50x-create-destroy', 'normal', 50);
  const spaRow = await runMemoryScenario(ctx, 'lifecycle-50x-spa-clear-before-destroy', 'spa-clear', 50);
  return [normalRow, spaRow];
}

async function runResizeSuite(ctx) {
  const {page, cdpTools} = ctx;
  logLine('  [run] resize :: resize-30x-responsive (20k pts)');
  await cdpTools.collectGarbage();
  const res = await page.evaluate(() => window.__bench.runResizeStress(20000, 3, 30, 9001));
  const heapMB = await sampleHeapMB(cdpTools);
  await cdpTools.collectGarbage();

  return [makeResultRow(
    'resize',
    'resize-30x-responsive',
    'containerResizeRedraw',
    res.samples,
    heapMB,
    res.longTasks
  )];
}

async function runConfigList(ctx, configs) {
  const rows = [];
  for (const cfg of configs) {
    const scenarioRows = await runChartScenario(ctx, cfg);
    rows.push(...scenarioRows);
  }
  return rows;
}

function getScatter1mConfigs() {
  return [
    {
      suite: 'scatter1m',
      scenario: 'scatter-1m-normalized',
      dataKey: 'scatter-1m',
      chartType: 'scatter',
      pointCount: 1000000,
      seed: 4100,
      parsing: false,
      normalized: true,
      pointRadius: 1,
      pointHitRadius: 4,
      interaction: {mode: 'point', intersect: true},
      createWarmup: 1,
      createIters: 5,
      measureUpdate: true,
      updateWarmup: 1,
      updateIters: 5,
      measureHover: true,
      hoverPositions: 10,
      hoverWarmup: 2,
      hoverOptions: {targetPoints: true, timeoutMs: 30000},
    },
  ];
}

function getExtraConfigs() {
  return [
    {
      suite: 'extra',
      scenario: 'category-10k-objects',
      dataKey: 'extra-cat-10k',
      dataKind: 'category-objects',
      chartType: 'line',
      xScaleType: 'category',
      pointCount: 10000,
      seed: 6101,
      parsing: true,
      normalized: false,
      pointRadius: 0,
      createWarmup: 1,
      createIters: 5,
    },
    {
      suite: 'extra',
      scenario: 'line-100k-tension',
      dataKey: 'extra-tension-100k',
      chartType: 'line',
      pointCount: 100000,
      seed: 6102,
      parsing: false,
      normalized: true,
      tension: 0.4,
      pointRadius: 0,
      createWarmup: 1,
      createIters: 7,
      measureUpdate: true,
      updateWarmup: 1,
      updateIters: 7,
    },
    {
      suite: 'extra',
      scenario: 'line-100k-segment',
      dataKey: 'extra-segment-100k',
      chartType: 'line',
      pointCount: 100000,
      seed: 6103,
      parsing: false,
      normalized: true,
      dynamicSegment: true,
      pointRadius: 0,
      createWarmup: 1,
      createIters: 5,
    },
    {
      suite: 'extra',
      scenario: 'stacked-100k-3ds',
      dataKey: 'extra-stacked-100k',
      dataKind: 'stacked-multi',
      chartType: 'line',
      pointCount: 100002,
      seriesCount: 3,
      seed: 6104,
      parsing: true,
      normalized: false,
      stacked: true,
      pointRadius: 0,
      createWarmup: 1,
      createIters: 5,
      measureUpdate: true,
      updateWarmup: 1,
      updateIters: 5,
    },
  ];
}

const SUITE_RUNNERS = {
  large: (ctx) => runConfigList(ctx, getLargeConfigs()),
  decimation: (ctx) => runConfigList(ctx, getDecimationConfigs()),
  interaction: (ctx) => runConfigList(ctx, getInteractionConfigs()),
  streaming: runStreamingSuite,
  memory: runMemorySuite,
  resize: runResizeSuite,
  scatter1m: (ctx) => runConfigList(ctx, getScatter1mConfigs()),
  extra: (ctx) => runConfigList(ctx, getExtraConfigs()),
};

async function executeSuites(ctx, suites) {
  const allRows = [];
  for (const suite of suites) {
    const runner = SUITE_RUNNERS[suite];
    if (runner) {
      const rows = await runner(ctx);
      allRows.push(...rows);
    }
  }
  return allRows;
}

function printHoverIntegrityTable(results) {
  const hoverRows = results.filter((r) => r.metric === 'hoverLatency');
  if (hoverRows.length === 0) {
    return;
  }
  const hoverCols = [
    {key: 'scenario', label: 'Hover Scenario', align: 'left'},
    {key: 'active', label: 'ActiveHits', align: 'right'},
    {key: 'tooltip', label: 'TooltipVisible', align: 'right'},
    {key: 'draw', label: 'DrawHits', align: 'right'},
  ];
  const formatted = hoverRows.map((r) => {
    const total = r.extra.positionsCount || r.count;
    return {
      scenario: r.scenario,
      active: `${r.extra.activeHits}/${total}`,
      tooltip: `${r.extra.tooltipVisible}/${total}`,
      draw: `${r.extra.drawHits}/${total}`,
    };
  });
  logLine('');
  logLine('=== Hover Integrity Verification ===');
  logLine(formatTable(formatted, hoverCols));
}

function printSummaryTables(report) {
  const mainColumns = [
    {key: 'scenario', label: 'Scenario', align: 'left'},
    {key: 'metric', label: 'Metric', align: 'left'},
    {key: 'median', label: 'Median(ms)', align: 'right'},
    {key: 'p95', label: 'P95(ms)', align: 'right'},
    {key: 'min', label: 'Min(ms)', align: 'right'},
    {key: 'max', label: 'Max(ms)', align: 'right'},
    {key: 'heap', label: 'JSHeap(MB)', align: 'right'},
    {key: 'lt', label: 'LongTasks', align: 'right'},
  ];

  const mainRows = report.results.map((r) => ({
    scenario: r.scenario,
    metric: r.metric,
    median: formatNumber(r.medianMs, 2),
    p95: formatNumber(r.p95Ms, 2),
    min: formatNumber(r.minMs, 2),
    max: formatNumber(r.maxMs, 2),
    heap: formatNumber(r.jsHeapUsedMB, 2),
    lt: r.longTasksCount,
  }));

  logLine('');
  logLine('=== Real Browser Performance Benchmark Summary ===');
  logLine(formatTable(mainRows, mainColumns));
  printHoverIntegrityTable(report.results);

  const streamRows = report.results.filter((r) => r.suite === 'streaming');
  if (streamRows.length > 0) {
    const streamCols = [
      {key: 'scenario', label: 'Streaming Scenario', align: 'left'},
      {key: 'before', label: 'HeapBefore(MB)', align: 'right'},
      {key: 'afterGC', label: 'HeapAfterGC(MB)', align: 'right'},
      {key: 'delta', label: 'HeapDeltaGC(MB)', align: 'right'},
      {key: 'buckets', label: 'StackBuckets', align: 'right'},
    ];
    const formatted = streamRows.map((r) => ({
      scenario: r.scenario,
      before: formatNumber(r.extra.heapBeforeMB, 2),
      afterGC: formatNumber(r.extra.heapAfterGCMB, 2),
      delta: formatNumber(r.extra.heapDeltaAfterGCMB, 2),
      buckets: r.extra.stackBucketsAfter !== undefined
        ? `${r.extra.stackBucketsBefore}->${r.extra.stackBucketsAfter} (+${r.extra.stackBucketsDelta})`
        : '-',
    }));
    logLine('');
    logLine('=== Streaming Heap & Stack Diagnostics ===');
    logLine(formatTable(formatted, streamCols));
  }

  const memRows = report.results.filter((r) => r.suite === 'memory');
  if (memRows.length > 0) {
    const memCols = [
      {key: 'scenario', label: 'Memory Lifecycle', align: 'left'},
      {key: 'heapInit', label: 'InitHeap(MB)', align: 'right'},
      {key: 'heapEnd', label: 'EndHeap(MB)', align: 'right'},
      {key: 'heapDelta', label: 'Delta(MB)', align: 'right'},
      {key: 'perCycle', label: 'KB/Cycle', align: 'right'},
      {key: 'listeners', label: 'ListenersDelta', align: 'right'},
      {key: 'nodes', label: 'NodesDelta', align: 'right'},
      {key: 'arrListeners', label: '_chartjs.listeners', align: 'right'},
    ];
    const formatted = memRows.map((r) => ({
      scenario: r.scenario,
      heapInit: formatNumber(r.extra.initialHeapMB, 2),
      heapEnd: formatNumber(r.extra.finalHeapMB, 2),
      heapDelta: formatNumber(r.extra.heapDeltaMB, 2),
      perCycle: formatNumber(r.extra.perCycleDeltaKB, 2),
      listeners: r.extra.listenersDelta,
      nodes: r.extra.nodesDelta,
      arrListeners: r.extra.arrayListenersFinal,
    }));
    logLine('');
    logLine('=== Memory Leak Lifecycle Diagnostics (50 Cycles + CDP GC) ===');
    logLine(formatTable(formatted, memCols));
  }
}

async function main() {
  const {flags} = parseCliArgs(process.argv.slice(2));
  const suites = resolveSuites(flags.suite);
  const outPath = typeof flags.out === 'string' && flags.out.length > 0
    ? path.resolve(flags.out)
    : DEFAULT_OUT_PATH;

  logLine(`Chart.js Real Browser Benchmark | suites=${suites.join(',')} | url=${BASE_URL}`);

  const startedAt = new Date().toISOString();
  const report = await withServer(async(serverHandle) => {
    return withBrowser(async(ctx) => {
      const targetUrl = `${serverHandle.baseUrl}/lab/pages/bench.html`;
      await ctx.page.goto(targetUrl, {waitUntil: 'load'});
      const chartVersion = await ctx.page.evaluate(() => window.__bench.chartVersion);
      logLine(`Browser: ${ctx.browserInfo.executablePath} (${ctx.browserInfo.version}) | Chart.js v${chartVersion}`);

      const results = await executeSuites(ctx, suites);
      if (ctx.pageErrors.length > 0) {
        throw new Error(`Page errors encountered during benchmark:\n${ctx.pageErrors.join('\n')}`);
      }

      return {
        timestamp: startedAt,
        chartVersion,
        browser: ctx.browserInfo,
        suites,
        results,
      };
    });
  });

  fs.mkdirSync(path.dirname(outPath), {recursive: true});
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  printSummaryTables(report);
  logLine('');
  logLine(`JSON report saved to: ${outPath}`);
}

main().catch((err) => {
  if (!process.exitCode) {
    process.stderr.write(`${err.stack || err.message || String(err)}\n`);
    process.exitCode = 1;
  }
});
