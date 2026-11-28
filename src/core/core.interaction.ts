import {_lookupByKey, _rlookupByKey} from '../helpers/helpers.collection.js';
import {getRelativePosition} from '../helpers/helpers.dom.js';
import {_angleBetween, getAngleFromPoint} from '../helpers/helpers.math.js';
import {_isPointInArea, isFinite, isNullOrUndef} from '../helpers/index.js';
import type PrivateChart from './core.controller.js';
import type Element from './core.element.js';
import type {
  ChartEvent,
  ChartMeta,
  InteractionItem,
  InteractionOptions,
  Point,
  VisualElement
} from '../types/index.js';

export type Chart = PrivateChart;
export type {ChartEvent, InteractionItem, InteractionOptions, Point};

type InteractionElement = Element & VisualElement & {skip?: boolean};

/** The data elements, read by the lookup helpers through their axis keys. */
type LookupTable = Record<string, number>[];

type AxisScale = ChartMeta['iScale'] & {_reversePixels?: boolean};

type InteractionController = ChartMeta['controller'] & {
  _sharedOptions?: Record<string, number>;
  _cachedDataOpts?: Record<string, Record<string, number> | false>;
  dataElementType?: {id?: string};
  options?: {barThickness?: unknown, skipNull?: boolean};
};

const abs = Math.abs;

function getSortedScale(metaset: ChartMeta & {_hu?: boolean}, position: Point): AxisScale | null {
  const data = metaset.data as unknown as LookupTable;
  const len = data.length;
  const iScale = metaset.iScale as AxisScale;
  const axis = iScale && iScale.axis;
  return metaset._sorted && !metaset._hu && len && axis !== 'r'
    && isFinite(position[axis]) && isFinite(data[0][axis]) && isFinite(data[len - 1][axis])
    ? iScale : null;
}

function expand(data: LookupTable, key: string, idx: number, step: -1 | 1): number {
  const end = step < 0 ? 0 : data.length - 1;
  while (idx !== end && data[idx + step][key] === data[idx][key]) {
    idx += step;
  }
  return idx;
}

function findDefined(metaset: ChartMeta, start: number, step: -1 | 1): number {
  const ds = metaset.dataset;
  if (ds && ds.options && ds.options.spanGaps) {
    const parsed = metaset._parsed as Record<string, unknown>[];
    const vAxis = metaset.vScale.axis;
    for (let i = start, ilen = parsed.length; i >= 0 && i < ilen; i += step) {
      if (!isNullOrUndef(parsed[i][vAxis])) {
        return i;
      }
    }
  }
  return start;
}

function pointRange(o: Record<string, number> | undefined): number {
  return o ? Math.max(abs(o.radius || 0), abs(o.hoverRadius || 0)) + abs(o.hitRadius || 0) : 0;
}

function activePointRange(c: InteractionController, st?: {size?: number} | false): number {
  const active = c._cachedDataOpts && c._cachedDataOpts['point-active'];
  return active === false || st === false || (!active && st && st.size) ? NaN : pointRange(active);
}

const isNonUniformBar = (o: InteractionController['options']) => o && (o.barThickness === 'flex' || o.skipNull);

function getSharedRange(
  metaset: ChartMeta & {_st?: {size?: number} | false},
  el: InteractionElement,
  axis: 'x' | 'y',
  isXY: boolean
): number {
  const c = metaset.controller as InteractionController;
  const shared = c._sharedOptions;
  if (!shared) {
    return -1;
  }
  const id = c.dataElementType && c.dataElementType.id;
  if (id === 'point') {
    return Math.max(pointRange(shared), activePointRange(c, metaset._st));
  }
  if (isXY || (id === 'bar' && isNonUniformBar(c.options))) {
    return -1;
  }
  const base = typeof el.getRange === 'function' ? el.getRange(axis) : 0;
  return base > 0 ? base + 1e-6 : -1;
}

/**
 * Helper function to do binary search when possible
 * @param metaset - the dataset meta
 * @param axis - the axis mode. x|y|xy|r
 * @param position - the point to find, in relative coordinates
 * @param [intersect] - should the element intersect
 * @param [useFinalPosition] - use the element's animation target instead of current position
 * @returns indices to search data array between
 */
function binarySearch(
  metaset: ChartMeta,
  axis: string,
  position: Point,
  intersect?: boolean,
  useFinalPosition?: boolean
): {lo: number, hi: number} {
  const data = metaset.data as unknown as LookupTable;
  const iScale = getSortedScale(metaset, position);
  if (iScale) {
    const searchAxis = iScale.axis as 'x' | 'y';
    const value = position[searchAxis];
    const reverse = iScale._reversePixels;

    if (!intersect) {
      if (axis === searchAxis) {
        const {lo, hi} = (reverse ? _rlookupByKey : _lookupByKey)(data, searchAxis, value);
        return {
          lo: expand(data, searchAxis, findDefined(metaset, lo, -1), -1),
          hi: expand(data, searchAxis, findDefined(metaset, hi, 1), 1)
        };
      }
    } else if (!useFinalPosition && (axis === searchAxis || axis === 'xy')) {
      const range = getSharedRange(metaset, data[0] as unknown as InteractionElement, searchAxis, axis === 'xy');
      if (range >= 0) {
        return reverse
          ? {lo: expand(data, searchAxis, _rlookupByKey(data, searchAxis, value + range).lo, -1), hi: _rlookupByKey(data, searchAxis, value - range).hi}
          : {lo: _lookupByKey(data, searchAxis, value - range).lo, hi: _lookupByKey(data, searchAxis, value + range, true).hi};
      }
    }
  }
  return {lo: 0, hi: data.length - 1};
}

function evaluateRange(
  data: InteractionElement[],
  datasetIndex: number,
  lo: number,
  hi: number,
  handler: (element: Element & VisualElement, datasetIndex: number, index: number) => void
): void {
  for (let j = lo; j <= hi; ++j) {
    const element = data[j];
    if (!element.skip) {
      handler(element, datasetIndex, j);
    }
  }
}

/**
 * Helper function to select candidate elements for interaction
 * @param chart - the chart
 * @param axis - the axis mode. x|y|xy|r
 * @param position - the point to be nearest to, in relative coordinates
 * @param handler - the callback to execute for each visible item
 * @param [intersect] - consider intersecting items
 * @param [useFinalPosition] - use the element's animation target instead of current position
 */
function evaluateInteractionItems(
  chart: Chart,
  axis: string,
  position: Point,
  handler: (element: Element & VisualElement, datasetIndex: number, index: number) => void,
  intersect?: boolean,
  useFinalPosition?: boolean
): void {
  const metasets = chart.getSortedVisibleDatasetMetas() as ChartMeta[];
  for (let i = 0, ilen = metasets.length; i < ilen; ++i) {
    const {index, data} = metasets[i];
    const {lo, hi} = binarySearch(metasets[i], axis, position, intersect, useFinalPosition);
    evaluateRange(data as InteractionElement[], index, lo, hi, handler);
  }
}

/**
 * Helper function to get the items that intersect the event position
 * @param chart - the chart
 * @param position - the point to be nearest to, in relative coordinates
 * @param axis - the axis mode. x|y|xy|r
 * @param [useFinalPosition] - use the element's animation target instead of current position
 * @param [includeInvisible] - include invisible points that are outside of the chart area
 * @return the nearest items
 */
function getIntersectItems(
  chart: Chart,
  position: Point,
  axis: string,
  useFinalPosition?: boolean,
  includeInvisible?: boolean
): InteractionItem[] {
  const items: InteractionItem[] = [];

  if (!includeInvisible && !chart.isPointInArea(position)) {
    return items;
  }

  const evaluationFunc = function(element: InteractionElement, datasetIndex: number, index: number) {
    if (!includeInvisible && !_isPointInArea(element, chart.chartArea, 0)) {
      return;
    }
    if (element.inRange(position.x, position.y, useFinalPosition)) {
      items.push({element, datasetIndex, index});
    }
  };

  evaluateInteractionItems(chart, axis, position, evaluationFunc, true, useFinalPosition);
  return items;
}

/**
 * Helper function to get the items nearest to the event position for a radial chart
 * @param chart - the chart to look at elements from
 * @param position - the point to be nearest to, in relative coordinates
 * @param axis - the axes along which to measure distance
 * @param [useFinalPosition] - use the element's animation target instead of current position
 * @return the nearest items
 */
function getNearestRadialItems(chart: Chart, position: Point, axis: string, useFinalPosition?: boolean): InteractionItem[] {
  let items: InteractionItem[] = [];

  function evaluationFunc(element: InteractionElement, datasetIndex: number, index: number) {
    const {startAngle, endAngle} = element.getProps(['startAngle', 'endAngle'], useFinalPosition) as {
      startAngle: number;
      endAngle: number;
    };
    const {angle} = getAngleFromPoint(element, {x: position.x, y: position.y});

    if (_angleBetween(angle, startAngle, endAngle)) {
      items.push({element, datasetIndex, index});
    }
  }

  evaluateInteractionItems(chart, axis, position, evaluationFunc);
  return items;
}

function searchNearestXY(
  metaset: ChartMeta,
  position: Point,
  getMinDist: () => number,
  evaluate: (element: InteractionElement, datasetIndex: number, index: number) => void
): void {
  const {index, data} = metaset;
  const iScale = getSortedScale(metaset, position);
  const elType = (metaset.controller as InteractionController).dataElementType;
  if (!iScale || !elType || elType.id !== 'point') {
    evaluateRange(data as InteractionElement[], index, 0, data.length - 1, evaluate);
    return;
  }

  const axis = iScale.axis as 'x' | 'y';
  const target = position[axis];
  const {lo} = (iScale._reversePixels ? _rlookupByKey : _lookupByKey)(data as unknown as LookupTable, axis, target);
  const len = data.length;
  const step = (idx: number) => {
    if (idx < 0 || idx >= len) {
      return false;
    }
    const el = data[idx] as InteractionElement;
    if (el.skip) {
      return true;
    }
    if (abs(target - (el as unknown as Record<string, number>)[axis]) > getMinDist()) {
      return false;
    }
    evaluate(el, index, idx);
    return true;
  };

  for (let left = lo, right = lo + 1; left >= 0 || right < len;) {
    left = step(left) ? left - 1 : -1;
    right = step(right) ? right + 1 : len;
  }
}

/**
 * Helper function to get the items nearest to the event position considering all visible items in the chart
 * @param chart - the chart to look at elements from
 * @param position - the point to be nearest to, in relative coordinates
 * @param axis - the axes along which to measure distance
 * @param [intersect] - if true, only consider items that intersect the position
 * @param [useFinalPosition] - use the element's animation target instead of current position
 * @param [includeInvisible] - include invisible points that are outside of the chart area
 * @return the nearest items
 */
function getNearestItems(
  chart: Chart,
  position: Point,
  axis: string,
  intersect?: boolean,
  useFinalPosition?: boolean,
  includeInvisible?: boolean
): InteractionItem[] {
  if (!includeInvisible && !chart.isPointInArea(position)) {
    return [];
  }
  if (axis === 'r' && !intersect) {
    return getNearestRadialItems(chart, position, axis, useFinalPosition);
  }

  let items: InteractionItem[] = [];
  let minDistance = Infinity;
  let dsStart = 0;
  const useX = axis.includes('x');
  const useY = axis.includes('y');

  function evaluationFunc(element: InteractionElement, datasetIndex: number, index: number) {
    const inRange = element.inRange(position.x, position.y, useFinalPosition);
    if (intersect && !inRange) {
      return;
    }
    const center = element.getCenterPoint(useFinalPosition);
    if (!includeInvisible && !chart.isPointInArea(center) && !inRange) {
      return;
    }

    const dx = useX ? position.x - center.x : 0;
    const dy = useY ? position.y - center.y : 0;
    const distance = Math.sqrt(dx * dx + dy * dy);
    if (distance < minDistance) {
      items = [{element, datasetIndex, index}];
      minDistance = distance;
      dsStart = 0;
    } else if (distance === minDistance) {
      // Can have multiple items at the same distance in which case we sort by size
      items.push({element, datasetIndex, index});
    }
  }

  if (axis !== 'xy' || intersect || useFinalPosition) {
    evaluateInteractionItems(chart, axis, position, evaluationFunc, intersect, useFinalPosition);
    return items;
  }

  const getMinDist = () => minDistance;
  for (const metaset of chart.getSortedVisibleDatasetMetas() as ChartMeta[]) {
    dsStart = items.length;
    searchNearestXY(metaset, position, getMinDist, evaluationFunc);
    if (items.length - dsStart > 1) {
      items.push(...items.splice(dsStart).sort((a, b) => a.index - b.index));
    }
  }
  return items;
}

/**
 * Helper function to get the items matching along the given X or Y axis
 * @param chart - the chart to look at elements from
 * @param position - the point to be nearest to, in relative coordinates
 * @param axis - the axis to match
 * @param [intersect] - if true, only consider items that intersect the position
 * @param [useFinalPosition] - use the element's animation target instead of current position
 * @return the nearest items
 */
function getAxisItems(
  chart: Chart,
  position: Point,
  axis: 'x' | 'y',
  intersect?: boolean,
  useFinalPosition?: boolean
): InteractionItem[] {
  const items: InteractionItem[] = [];
  const rangeMethod = axis === 'x' ? 'inXRange' : 'inYRange';
  let intersectsItem = false;

  evaluateInteractionItems(chart, axis, position, (element: InteractionElement, datasetIndex: number, index: number) => {
    if (element[rangeMethod] && element[rangeMethod](position[axis], useFinalPosition)) {
      items.push({element, datasetIndex, index});
      intersectsItem = intersectsItem || element.inRange(position.x, position.y, useFinalPosition);
    }
  }, true, useFinalPosition);

  // If we want to trigger on an intersect and we don't have any items
  // that intersect the position, return nothing
  if (intersect && !intersectsItem) {
    return [];
  }
  return items;
}

/**
 * Contains interaction related functions
 */
export default {
  // Part of the public API to facilitate developers creating their own modes
  evaluateInteractionItems,

  // Helper function for different modes
  modes: {
    /**
		 * Returns items at the same index. If the options.intersect parameter is true, we only return items if we intersect something
		 * If the options.intersect mode is false, we find the nearest item and return the items at the same index as that item
		 * @since v2.4.0
		 * @param chart - the chart we are returning items from
		 * @param e - the event we are find things at
		 * @param options - options to use
		 * @param [useFinalPosition] - use final element position (animation target)
		 * @return - items that are found
		 */
    index(chart: Chart, e: Event, options: InteractionOptions, useFinalPosition?: boolean): InteractionItem[] {
      const position = getRelativePosition(e, chart);
      // Default axis for index mode is 'x' to match old behaviour
      const axis = options.axis || 'x';
      const includeInvisible = options.includeInvisible || false;
      const items = options.intersect
        ? getIntersectItems(chart, position, axis, useFinalPosition, includeInvisible)
        : getNearestItems(chart, position, axis, false, useFinalPosition, includeInvisible);
      const elements: InteractionItem[] = [];

      if (!items.length) {
        return [];
      }

      (chart.getSortedVisibleDatasetMetas() as ChartMeta[]).forEach((meta) => {
        const index = items[0].index;
        const element = meta.data[index] as InteractionElement;

        // don't count items that are skipped (null data)
        if (element && !element.skip) {
          elements.push({element, datasetIndex: meta.index, index});
        }
      });

      return elements;
    },

    /**
		 * Returns items in the same dataset. If the options.intersect parameter is true, we only return items if we intersect something
		 * If the options.intersect is false, we find the nearest item and return the items in that dataset
		 * @param chart - the chart we are returning items from
		 * @param e - the event we are find things at
		 * @param options - options to use
		 * @param [useFinalPosition] - use final element position (animation target)
		 * @return - items that are found
		 */
    dataset(chart: Chart, e: Event, options: InteractionOptions, useFinalPosition?: boolean): InteractionItem[] {
      const position = getRelativePosition(e, chart);
      const axis = options.axis || 'xy';
      const includeInvisible = options.includeInvisible || false;
      let items = options.intersect
        ? getIntersectItems(chart, position, axis, useFinalPosition, includeInvisible) :
        getNearestItems(chart, position, axis, false, useFinalPosition, includeInvisible);

      if (items.length > 0) {
        const datasetIndex = items[0].datasetIndex;
        const data = chart.getDatasetMeta(datasetIndex).data;
        items = [];
        for (let i = 0; i < data.length; ++i) {
          items.push({element: data[i], datasetIndex, index: i});
        }
      }

      return items;
    },

    /**
		 * Point mode returns all elements that hit test based on the event position
		 * of the event
		 * @param chart - the chart we are returning items from
		 * @param e - the event we are find things at
		 * @param options - options to use
		 * @param [useFinalPosition] - use final element position (animation target)
		 * @return - items that are found
		 */
    point(chart: Chart, e: Event, options: InteractionOptions, useFinalPosition?: boolean): InteractionItem[] {
      const position = getRelativePosition(e, chart);
      const axis = options.axis || 'xy';
      const includeInvisible = options.includeInvisible || false;
      return getIntersectItems(chart, position, axis, useFinalPosition, includeInvisible);
    },

    /**
		 * nearest mode returns the element closest to the point
		 * @param chart - the chart we are returning items from
		 * @param e - the event we are find things at
		 * @param options - options to use
		 * @param [useFinalPosition] - use final element position (animation target)
		 * @return - items that are found
		 */
    nearest(chart: Chart, e: Event, options: InteractionOptions, useFinalPosition?: boolean): InteractionItem[] {
      const position = getRelativePosition(e, chart);
      const axis = options.axis || 'xy';
      const includeInvisible = options.includeInvisible || false;
      return getNearestItems(chart, position, axis, options.intersect, useFinalPosition, includeInvisible);
    },

    /**
		 * x mode returns the elements that hit-test at the current x coordinate
		 * @param chart - the chart we are returning items from
		 * @param e - the event we are find things at
		 * @param options - options to use
		 * @param [useFinalPosition] - use final element position (animation target)
		 * @return - items that are found
		 */
    x(chart: Chart, e: Event, options: InteractionOptions, useFinalPosition?: boolean): InteractionItem[] {
      const position = getRelativePosition(e, chart);
      return getAxisItems(chart, position, 'x', options.intersect, useFinalPosition);
    },

    /**
		 * y mode returns the elements that hit-test at the current y coordinate
		 * @param chart - the chart we are returning items from
		 * @param e - the event we are find things at
		 * @param options - options to use
		 * @param [useFinalPosition] - use final element position (animation target)
		 * @return - items that are found
		 */
    y(chart: Chart, e: Event, options: InteractionOptions, useFinalPosition?: boolean): InteractionItem[] {
      const position = getRelativePosition(e, chart);
      return getAxisItems(chart, position, 'y', options.intersect, useFinalPosition);
    }
  }
};
