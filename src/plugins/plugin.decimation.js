import {_limitValue, _lookupByKey, isArray, isFinite, resolve} from '../helpers/index.js';

const isFinitePoint = (pt) => pt && isFinite(pt.x) && isFinite(pt.y);

function lttbNextIndex(data, a, rangeOffs, rangeTo, avgEnd) {
  let avgX = 0;
  let avgY = 0;
  let avgCount = 0;
  for (let j = rangeTo; j < avgEnd; j++) {
    const pt = data[j];
    if (isFinitePoint(pt)) {
      avgX += pt.x;
      avgY += pt.y;
      avgCount++;
    }
  }

  const pointA = data[a];
  let validRef = false;
  if (avgCount) {
    avgX /= avgCount;
    avgY /= avgCount;
    validRef = isFinitePoint(pointA);
  }

  let maxArea = -1;
  let nextA = rangeOffs;
  for (let j = rangeOffs; j < rangeTo; j++) {
    const pt = data[j];
    if (isFinitePoint(pt)) {
      const area = validRef
        ? Math.abs((pointA.x - avgX) * (pt.y - pointA.y) - (pointA.x - pt.x) * (avgY - pointA.y))
        : 0;
      if (area > maxArea) {
        maxArea = area;
        nextA = j;
      }
    }
  }

  return nextA;
}

function lttbDecimation(data, start, count, availableWidth, options) {
  /**
   * Implementation of the Largest Triangle Three Buckets algorithm.
   *
   * This implementation is based on the original implementation by Sveinn Steinarsson
   * in https://github.com/sveinn-steinarsson/flot-downsample/blob/master/jquery.flot.downsample.js
   *
   * The original implementation is MIT licensed.
   */
  const samples = Math.floor(options.samples || availableWidth);
  // There are less points than the threshold, returning the whole array
  if (samples >= count || count <= 2) {
    return data.slice(start, start + count);
  }

  const decimated = [data[start]];
  if (samples > 2) {
    const bucketWidth = (count - 2) / (samples - 2);
    let a = start;
    let rangeOffs = start + 1;
    let rangeTo = Math.floor(bucketWidth) + 1 + start;
    for (let i = 2; i < samples; i++) {
      const avgEnd = Math.min(Math.floor(i * bucketWidth) + 1, count) + start;
      a = lttbNextIndex(data, a, rangeOffs, rangeTo, avgEnd);
      decimated.push(data[a]);
      rangeOffs = rangeTo;
      rangeTo = avgEnd;
    }
  }

  // Include the last point
  decimated.push(data[start + count - 1]);

  return decimated;
}

function pushMinMaxBucket(decimated, data, startIndex, lastIndex, minIndex, maxIndex, avgX) {
  // The interval is defined by 4 points: start, min, max, end.
  // The starting point is already considered at this point, so we need to determine which
  // of the other points to add. We need to sort these points to ensure the decimated data
  // is still sorted and then ensure there are no duplicates.
  const push = (idx) => idx !== startIndex && idx !== lastIndex && decimated.push({...data[idx], x: avgX});
  push(Math.min(minIndex, maxIndex));
  push(Math.max(minIndex, maxIndex));

  // lastIndex === startIndex will occur when a range has only 1 point which could
  // happen with very uneven data
  if (lastIndex !== startIndex) {
    // Last point in the previous interval
    decimated.push(data[lastIndex]);
  }
}

function minMaxDecimation(data, start, count, availableWidth) {
  const decimated = [];
  if (count <= 0) {
    return decimated;
  }
  let avgX = 0;
  let countX = 0;
  let i, point, y, prevX, minIndex, maxIndex, startIndex, minY, maxY;
  const endIndex = start + count - 1;

  const xMin = data[start].x;
  const dx = data[endIndex].x - xMin;

  for (i = start; i <= endIndex; ++i) {
    point = data[i];
    y = point.y;
    const truncX = ((point.x - xMin) / dx * availableWidth) | 0;

    if (truncX === prevX) {
      // Determine `minY` / `maxY` and `avgX` while we stay within same x-position
      if (y < minY) {
        minY = y;
        minIndex = i;
      } else if (y > maxY) {
        maxY = y;
        maxIndex = i;
      }
      // For first point in group, countX is `0`, so average will be `x` / 1.
      // Use point.x here because we're computing the average data `x` value
      avgX = (countX * avgX + point.x) / ++countX;
    } else {
      // Push up to 4 points, 3 for the last interval and the first point for this interval
      if (i > start) {
        pushMinMaxBucket(decimated, data, startIndex, i - 1, minIndex, maxIndex, avgX);
      }

      // Start of the new interval
      decimated.push(point);
      prevX = truncX;
      countX = 0;
      minY = maxY = y;
      minIndex = maxIndex = startIndex = i;
    }
  }

  pushMinMaxBucket(decimated, data, startIndex, endIndex, minIndex, maxIndex, avgX);

  return decimated;
}

function cleanDecimatedDataset(dataset) {
  if (dataset._decimated && !Object.isSealed(dataset)) {
    const data = dataset._data;
    delete dataset._decimated;
    delete dataset._data;
    Object.defineProperty(dataset, 'data', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: data,
    });
  }
}

function cleanDecimatedData(chart) {
  chart.data.datasets.forEach((dataset) => {
    cleanDecimatedDataset(dataset);
  });
}

function getStartAndCountOfVisiblePointsSimplified(meta, points) {
  const pointCount = points.length;

  let start = 0;
  let count;

  const {iScale} = meta;
  const {min, max, minDefined, maxDefined} = iScale.getUserBounds();

  if (minDefined) {
    start = _limitValue(_lookupByKey(points, iScale.axis, min).lo, 0, pointCount - 1);
  }
  if (maxDefined) {
    count = _limitValue(_lookupByKey(points, iScale.axis, max).hi + 1, start, pointCount) - start;
  } else {
    count = pointCount - start;
  }

  return {start, count};
}

function canDecimate(chart, dataset, meta, data) {
  const xAxis = chart.scales[meta.xAxisID];
  return isArray(data)
    && meta.controller.supportsDecimation
    && resolve([dataset.indexAxis, chart.options.indexAxis]) !== 'y'
    && !resolve([dataset.parsing, chart.options.parsing])
    && xAxis && (xAxis.type === 'linear' || xAxis.type === 'time');
}

export default {
  id: 'decimation',

  defaults: {
    algorithm: 'min-max',
    enabled: false,
  },

  beforeElementsUpdate: (chart, args, options) => {
    if (!options.enabled) {
      // The decimation plugin may have been previously enabled. Need to remove old `dataset._data` handlers
      cleanDecimatedData(chart);
      return;
    }

    // Assume the entire chart is available to show a few more points than needed
    const availableWidth = chart.width;

    chart.data.datasets.forEach((dataset, datasetIndex) => {
      if (!Object.isExtensible(dataset)) {
        return;
      }

      const {_data, _decimated} = dataset;
      const data = _decimated ? _data : dataset.data;
      const meta = chart.getDatasetMeta(datasetIndex);

      if (!canDecimate(chart, dataset, meta, data)) {
        cleanDecimatedDataset(dataset);
        return;
      }

      const {start, count} = getStartAndCountOfVisiblePointsSimplified(meta, data);
      const threshold = options.threshold || 4 * availableWidth;
      if (count <= threshold) {
        // No decimation is required until we are above this threshold
        cleanDecimatedDataset(dataset);
        return;
      }

      // Point the chart to the decimated data
      let decimated;
      switch (options.algorithm) {
      case 'lttb':
        decimated = lttbDecimation(data, start, count, availableWidth, options);
        break;
      case 'min-max':
        decimated = minMaxDecimation(data, start, count, availableWidth);
        break;
      default:
        throw new Error(`Unsupported decimation algorithm '${options.algorithm}'`);
      }

      if (!_decimated) {
        // First time we are seeing this dataset
        // We override the 'data' property with a setter that stores the
        // raw data in _data, but reads the decimated data from _decimated
        dataset._data = data;
        delete dataset.data;
        Object.defineProperty(dataset, 'data', {
          configurable: true,
          enumerable: true,
          get: function() {
            return this._decimated;
          },
          set: function(d) {
            this._data = d;
          }
        });
      }

      dataset._decimated = decimated;
    });
  },

  stop(chart) {
    cleanDecimatedData(chart);
  }
};
