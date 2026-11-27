export function roundTo(value, decimals = 3) {
  if (!Number.isFinite(value)) {
    return null;
  }
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

export function percentile(sortedValues, ratio) {
  const len = sortedValues.length;
  if (len === 0) {
    return null;
  }
  if (len === 1) {
    return sortedValues[0];
  }
  const index = (len - 1) * ratio;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) {
    return sortedValues[lower];
  }
  const weight = index - lower;
  return sortedValues[lower] * (1 - weight) + sortedValues[upper] * weight;
}

export function summarize(values) {
  const clean = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (clean.length === 0) {
    return {
      count: 0,
      min: null,
      median: null,
      p95: null,
      max: null,
      mean: null,
    };
  }

  const sorted = clean.slice().sort((a, b) => a - b);
  let sum = 0;
  for (let i = 0; i < sorted.length; i++) {
    sum += sorted[i];
  }

  return {
    count: sorted.length,
    min: roundTo(sorted[0], 3),
    median: roundTo(percentile(sorted, 0.5), 3),
    p95: roundTo(percentile(sorted, 0.95), 3),
    max: roundTo(sorted[sorted.length - 1], 3),
    mean: roundTo(sum / sorted.length, 3),
  };
}

export function bytesToMB(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes)) {
    return null;
  }
  return roundTo(bytes / (1024 * 1024), 2);
}

export function formatNumber(value, decimals = 2) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '-';
  }
  return value.toFixed(decimals);
}

export function padCell(text, width, alignRight) {
  const str = String(text);
  if (str.length >= width) {
    return str;
  }
  const padding = ' '.repeat(width - str.length);
  return alignRight ? `${padding}${str}` : `${str}${padding}`;
}

export function formatTable(rows, columns) {
  const widths = columns.map((col) => {
    let maxLen = col.label.length;
    for (const row of rows) {
      const cell = String(row[col.key] === undefined ? '-' : row[col.key]);
      if (cell.length > maxLen) {
        maxLen = cell.length;
      }
    }
    return maxLen;
  });

  const header = columns
    .map((col, idx) => padCell(col.label, widths[idx], col.align === 'right'))
    .join(' | ');
  const separator = widths.map((w) => '-'.repeat(w)).join('-+-');
  const body = rows.map((row) =>
    columns
      .map((col, idx) => {
        const val = row[col.key] === undefined ? '-' : row[col.key];
        return padCell(val, widths[idx], col.align === 'right');
      })
      .join(' | ')
  );

  return [header, separator, ...body].join('\n');
}

export function parseCliArgs(argv) {
  const flags = {};
  const positional = [];

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) {
      positional.push(token);
      continue;
    }

    const eqIndex = token.indexOf('=');
    if (eqIndex !== -1) {
      const key = token.slice(2, eqIndex);
      flags[key] = token.slice(eqIndex + 1);
      continue;
    }

    const key = token.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags[key] = next;
      i++;
    } else {
      flags[key] = true;
    }
  }

  return {flags, positional};
}

function twoDigits(num) {
  return num < 10 ? `0${num}` : String(num);
}

export function timestampTag(date = new Date()) {
  const yyyy = date.getFullYear();
  const mm = twoDigits(date.getMonth() + 1);
  const dd = twoDigits(date.getDate());
  const hh = twoDigits(date.getHours());
  const mi = twoDigits(date.getMinutes());
  const ss = twoDigits(date.getSeconds());
  return `${yyyy}${mm}${dd}-${hh}${mi}${ss}`;
}
