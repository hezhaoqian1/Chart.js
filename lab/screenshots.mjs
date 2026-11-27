import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {withBrowser} from './browser.mjs';
import {BASE_URL, withServer} from './server.mjs';
import {parseCliArgs, roundTo, timestampTag} from './stats.mjs';

const LAB_DIR = path.dirname(fileURLToPath(import.meta.url));
const SCREENS_DIR = path.join(LAB_DIR, 'screens');

function logLine(text) {
  process.stdout.write(`${text}\n`);
}

function sanitizeTag(rawTag) {
  const cleaned = String(rawTag || 'capture').replace(/[^a-zA-Z0-9_-]/g, '');
  return cleaned.length > 0 ? cleaned : 'capture';
}

async function captureSamples(tag) {
  const safeTag = sanitizeTag(tag);
  const fileName = `${timestampTag()}-${safeTag}.png`;
  const outputPath = path.join(SCREENS_DIR, fileName);
  fs.mkdirSync(SCREENS_DIR, {recursive: true});

  const info = await withServer(async(serverHandle) => {
    return withBrowser(async(ctx) => {
      const url = `${serverHandle.baseUrl}/lab/pages/samples.html`;
      await ctx.page.goto(url, {waitUntil: 'load'});
      await ctx.page.waitForFunction(() => window.__samplesReady === true, null, {timeout: 30000});
      await ctx.page.evaluate(() => document.fonts ? document.fonts.ready : Promise.resolve());

      const meta = await ctx.page.evaluate(() => window.__samplesMeta);
      if (ctx.pageErrors.length > 0) {
        throw new Error(`Page errors during screenshot capture:\n${ctx.pageErrors.join('\n')}`);
      }

      await ctx.page.screenshot({
        path: outputPath,
        fullPage: true,
        animations: 'disabled',
      });

      return {
        url,
        meta,
        browser: ctx.browserInfo,
      };
    }, {
      viewport: {width: 1220, height: 900},
      deviceScaleFactor: 1,
      enableCdp: false,
      exposeGC: false,
      extraArgs: ['--disable-accelerated-2d-canvas'],
    });
  });

  const stats = fs.statSync(outputPath);
  logLine(`Screenshot captured: ${outputPath}`);
  logLine(`  Source: ${info.url} (${BASE_URL})`);
  logLine(`  Browser: ${info.browser.executablePath} (${info.browser.version})`);
  logLine(`  Chart.js: v${info.meta.chartVersion} | Charts: ${info.meta.chartCount} | LTTB pts: ${info.meta.lttbRenderedPoints} | MinMax pts: ${info.meta.minMaxRenderedPoints}`);
  logLine(`  File size: ${stats.size} bytes`);
  return outputPath;
}

function toPngDataUrl(filePath) {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Image file not found: ${resolved}`);
  }
  const base64 = fs.readFileSync(resolved).toString('base64');
  return {resolved, dataUrl: `data:image/png;base64,${base64}`};
}

async function compareImages(imgPathA, imgPathB, diffOutPath) {
  const imgA = toPngDataUrl(imgPathA);
  const imgB = toPngDataUrl(imgPathB);

  const result = await withBrowser(async(ctx) => {
    await ctx.page.setContent('<!DOCTYPE html><html><body></body></html>');
    return ctx.page.evaluate(async({urlA, urlB, wantDiff}) => {
      async function loadImage(src) {
        const img = new Image();
        img.src = src;
        await img.decode();
        return img;
      }

      function extractPixels(img) {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const context = canvas.getContext('2d', {willReadFrequently: true});
        context.drawImage(img, 0, 0);
        return context.getImageData(0, 0, canvas.width, canvas.height).data;
      }

      function writeDiffPixel(diffData, offset, srcData, isChanged) {
        if (isChanged) {
          diffData[offset] = 255;
          diffData[offset + 1] = 0;
          diffData[offset + 2] = 255;
          diffData[offset + 3] = 255;
        } else {
          diffData[offset] = Math.round(srcData[offset] * 0.3 + 178);
          diffData[offset + 1] = Math.round(srcData[offset + 1] * 0.3 + 178);
          diffData[offset + 2] = Math.round(srcData[offset + 2] * 0.3 + 178);
          diffData[offset + 3] = 255;
        }
      }

      function diffBuffers(dataA, dataB, width, height, buildDiff) {
        const totalPixels = width * height;
        const diffCanvas = buildDiff ? document.createElement('canvas') : null;
        let diffCtx = null;
        let diffImage = null;
        if (diffCanvas) {
          diffCanvas.width = width;
          diffCanvas.height = height;
          diffCtx = diffCanvas.getContext('2d');
          diffImage = diffCtx.createImageData(width, height);
        }

        let diffPixels = 0;
        let maxChannelDiff = 0;
        for (let i = 0; i < totalPixels; i++) {
          const p = i * 4;
          const maxDelta = Math.max(
            Math.abs(dataA[p] - dataB[p]),
            Math.abs(dataA[p + 1] - dataB[p + 1]),
            Math.abs(dataA[p + 2] - dataB[p + 2]),
            Math.abs(dataA[p + 3] - dataB[p + 3])
          );
          if (maxDelta > 0) {
            diffPixels++;
            maxChannelDiff = Math.max(maxChannelDiff, maxDelta);
          }
          if (diffImage) {
            writeDiffPixel(diffImage.data, p, dataA, maxDelta > 0);
          }
        }

        let diffDataUrl = null;
        if (diffImage && diffCtx && diffCanvas) {
          diffCtx.putImageData(diffImage, 0, 0);
          diffDataUrl = diffCanvas.toDataURL('image/png');
        }
        return {totalPixels, diffPixels, maxChannelDiff, diffDataUrl};
      }

      const [a, b] = await Promise.all([loadImage(urlA), loadImage(urlB)]);
      if (a.naturalWidth !== b.naturalWidth || a.naturalHeight !== b.naturalHeight) {
        const total = a.naturalWidth * a.naturalHeight;
        return {
          dimensionMismatch: true,
          widthA: a.naturalWidth,
          heightA: a.naturalHeight,
          widthB: b.naturalWidth,
          heightB: b.naturalHeight,
          totalPixels: total,
          diffPixels: total,
          maxChannelDiff: 255,
          diffDataUrl: null,
        };
      }

      const diff = diffBuffers(extractPixels(a), extractPixels(b), a.naturalWidth, a.naturalHeight, wantDiff);
      return Object.assign({
        dimensionMismatch: false,
        widthA: a.naturalWidth,
        heightA: a.naturalHeight,
        widthB: b.naturalWidth,
        heightB: b.naturalHeight,
      }, diff);
    }, {
      urlA: imgA.dataUrl,
      urlB: imgB.dataUrl,
      wantDiff: Boolean(diffOutPath),
    });
  }, {
    viewport: {width: 800, height: 600},
    deviceScaleFactor: 1,
    enableCdp: false,
    exposeGC: false,
  });

  if (diffOutPath && result.diffDataUrl) {
    const resolvedDiff = path.resolve(diffOutPath);
    fs.mkdirSync(path.dirname(resolvedDiff), {recursive: true});
    const rawBase64 = result.diffDataUrl.replace(/^data:image\/png;base64,/, '');
    fs.writeFileSync(resolvedDiff, Buffer.from(rawBase64, 'base64'));
    logLine(`Visual diff saved: ${resolvedDiff}`);
  }

  const diffRatioPct = result.totalPixels > 0
    ? roundTo((result.diffPixels / result.totalPixels) * 100, 6)
    : 0;
  const identical = !result.dimensionMismatch && result.diffPixels === 0;

  logLine('=== Zero-Tolerance Pixel Comparison ===');
  logLine(`  Image A: ${imgA.resolved} (${result.widthA}x${result.heightA})`);
  logLine(`  Image B: ${imgB.resolved} (${result.widthB}x${result.heightB})`);
  logLine(`  Total pixels:     ${result.totalPixels}`);
  logLine(`  Diff pixels:      ${result.diffPixels} (${diffRatioPct}%)`);
  logLine(`  Max channel diff: ${result.maxChannelDiff}`);
  logLine(`  Identical:        ${identical ? 'YES (0 pixel diff)' : 'NO'}`);

  if (!identical) {
    process.exitCode = 1;
  }
}

function parseCompareArgs(argv) {
  const usage = 'Usage: node lab/screenshots.mjs --compare <imgA.png> <imgB.png> [--diff-out=<path.png>]';
  const badInline = argv.find((arg) => arg.startsWith('--compare='));
  if (badInline) {
    throw new Error(`Invalid option "${badInline}". ${usage}`);
  }
  const idx = argv.indexOf('--compare');
  if (idx === -1) {
    return null;
  }
  const imgA = argv[idx + 1];
  const imgB = argv[idx + 2];
  if (!imgA || !imgB || imgA.startsWith('--') || imgB.startsWith('--')) {
    throw new Error(usage);
  }
  return {imgA, imgB};
}

async function main() {
  const rawArgv = process.argv.slice(2);
  const comparePair = parseCompareArgs(rawArgv);
  const {flags} = parseCliArgs(rawArgv);

  if (comparePair) {
    const diffOut = typeof flags['diff-out'] === 'string' ? flags['diff-out'] : null;
    await compareImages(comparePair.imgA, comparePair.imgB, diffOut);
    return;
  }

  const tag = typeof flags.tag === 'string' ? flags.tag : 'capture';
  await captureSamples(tag);
}

main().catch((err) => {
  if (!process.exitCode) {
    process.stderr.write(`${err.stack || err.message || String(err)}\n`);
    process.exitCode = 1;
  }
});
